/* TuruDrop direct transfer engine. Signaling carries metadata only; file bytes travel over a DTLS-encrypted WebRTC data channel. */
(() => {
  const MAX_FILE_SIZE = 10 * 1024 * 1024 * 1024;
  const CHUNK_SIZE = 48 * 1024;
  const SIGNAL_URL = window.TURUDROP_SIGNAL_URL || "";
  let ICE_SERVERS = window.TURUDROP_ICE_SERVERS || [{ urls: "stun:stun.l.google.com:19302" }];
  let socket, socketGeneration = 0, ownId, peer, channel, remoteId, pendingResolve, pendingTransferId, incomingResolve, incomingRequest = null, verificationCode = '', localIdentity = '';
  let pendingIce = [];
  let incomingQueue = Promise.resolve();
  let localTransport = null, localPollTimer = null, localPolling = false, localSendQueue = Promise.resolve(), activeTransport = 'internet', peerTransport = 'internet', registerResolve = null, registerReject = null;
  const listeners = new Map();
  let receiveWorker = null, receiveWorkerSequence = 0;
  const receiveWorkerPending = new Map();
  function requestReceiveWorker(action, id, payload = {}, transfer = []) {
    if (!receiveWorker) {
      receiveWorker = new Worker("/receive-worker.js");
      receiveWorker.onmessage = event => {
        const data = event.data || {}, pending = receiveWorkerPending.get(data.requestId);
        if (!pending) return;
        receiveWorkerPending.delete(data.requestId);
        if (data.ok) pending.resolve(data);
        else pending.reject(new Error(data.error || "Error de almacenamiento local."));
      };
      receiveWorker.onerror = event => {
        for (const pending of receiveWorkerPending.values()) pending.reject(new Error(event.message || "Falló el trabajador de almacenamiento."));
        receiveWorkerPending.clear(); receiveWorker = null;
      };
    }
    const requestId = ++receiveWorkerSequence;
    return new Promise((resolve, reject) => {
      receiveWorkerPending.set(requestId, { resolve, reject });
      try { receiveWorker.postMessage({ requestId, action, id, ...payload }, transfer); }
      catch (error) { receiveWorkerPending.delete(requestId); reject(error); }
    });
  }
  async function cleanupReceivedFile(fileId) {
    if (!fileId || !receiveWorker) return;
    await requestReceiveWorker("remove", fileId);
  }
  async function refreshIceServers() {
    if (!SIGNAL_URL) return;
    const endpoint = SIGNAL_URL.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:").replace(/\/+$/, "") + "/ice-servers";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
      if (!response.ok) return;
      const config = await response.json();
      if (Array.isArray(config.iceServers) && config.iceServers.length) ICE_SERVERS = config.iceServers;
    } catch {} finally { clearTimeout(timer); }
  }
  const emit = (name, data) => (listeners.get(name) || []).forEach(fn => fn(data));
  const on = (name, fn) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return () => listeners.get(name)?.delete(fn); };
  const sendSignal = (data, transport = peerTransport) => {
    if (transport === 'local' && localTransport) {
      if (!localTransport.remoteHost || !localTransport.remotePort) throw new Error("El dispositivo local todavía no está identificado");
      const payload = { ...data, _replyPort: localTransport.ownPort, _fromId: localIdentity || ownId || 'TuruDrop local' };
      const rawHost = String(localTransport.remoteHost).replace(/^\\[|\\]$/g, "");
      const host = rawHost.includes(":") ? "[" + rawHost.replace(/%/g, "%25") + "]" : rawHost;
      const task = localSendQueue.catch(() => {}).then(() => fetch("http://" + host + ":" + localTransport.remotePort + "/signal", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
      })).then(response => { if (!response.ok) throw new Error("Señal local rechazada: HTTP " + response.status); });
      localSendQueue = task.catch(() => {});
      return task;
    }
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error("No hay conexión con el servicio de señalización");
    socket.send(JSON.stringify(data));
    return Promise.resolve();
  };
  function connect(id) {
    activeTransport = 'internet';
    ownId = String(id).trim().toUpperCase();
    if (!SIGNAL_URL) throw new Error("Falta configurar TURUDROP_SIGNAL_URL (WSS) para TuruDrop ID.");
    const generation = ++socketGeneration;
    const previous = socket;
    if (previous && previous.readyState !== WebSocket.CLOSED) { try { previous.close(1000, "Reconnecting"); } catch {} }
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (generation === socketGeneration) { registerResolve = null; registerReject = null; }
        if (error) reject(error); else resolve(value);
      };
      const currentSocket = new WebSocket(SIGNAL_URL);
      socket = currentSocket;
      registerResolve = value => { if (generation === socketGeneration) finish(null, value); };
      registerReject = error => { if (generation === socketGeneration) finish(error); };
      const timeout = setTimeout(() => { try { currentSocket.close(); } catch {} finish(new Error("Tiempo agotado conectando con señalización; se volverá a intentar.")); }, 45000);
      currentSocket.onopen = () => {
        if (generation !== socketGeneration) return;
        try { currentSocket.send(JSON.stringify({ type: "register", id: ownId })); } catch (error) { finish(error); }
      };
      currentSocket.onmessage = event => {
        if (generation !== socketGeneration) return;
        let msg; try { msg = JSON.parse(event.data); } catch { return; }
        processSignal(msg);
      };
      currentSocket.onerror = () => { if (generation === socketGeneration) finish(new Error("No se pudo conectar al servidor de señalización")); };
      currentSocket.onclose = () => {
        if (generation !== socketGeneration) return;
        if (!settled) finish(new Error("Se cerró la conexión con el servidor de señalización"));
        emit("offline", {});
      };
    });
  }
  async function processSignal(msg, viaLocal = false) {
    try {
      activeTransport = viaLocal ? 'local' : 'internet';
      if (viaLocal && localTransport && msg._sourceHost) {
        localTransport.remoteHost = msg._sourceHost;
        localTransport.remotePort = Number(msg._sourcePort || 47831);
      }
      if (msg.type === "registered") {
        if (!msg.ok) {
          const error = new Error(msg.error || "No se pudo registrar el ID");
          emit("error", { message: error.message });
          if (registerReject) { const fail = registerReject; registerReject = null; registerResolve = null; fail(error); }
        } else {
          emit("online", { id: ownId });
          if (registerResolve) { const done = registerResolve; registerResolve = null; registerReject = null; done(msg); }
        }
      } else if (msg.type === "lookup") emit("lookup", msg);
      else if (msg.type === "offer") await receiveOffer(msg);
      else if (msg.type === "answer") {
        if (peer) {
          await peer.setRemoteDescription(msg.sdp);
          await computeVerificationCode();
          for (const candidate of pendingIce.splice(0)) { try { await peer.addIceCandidate(candidate); } catch {} }
        }
      } else if (msg.type === "ice") {
        if (msg.candidate) {
          if (peer?.remoteDescription) { try { await peer.addIceCandidate(msg.candidate); } catch (error) { emit("error", { message: "No se pudo aplicar candidato de red: " + error.message }); } }
          else if (pendingIce.length < 256) pendingIce.push(msg.candidate);
        }
      } else if (msg.type === "transfer-request") { msg.transport = viaLocal ? "local" : "internet"; receiveRequest(msg); }
      else if (msg.type === "transfer-response") {
        if (pendingResolve && msg.transferId === pendingTransferId) { const done = pendingResolve; pendingResolve = null; done(msg); }
      } else if (msg.type === "delivery") emit("delivery", msg);
      else if (msg.type === "cancel") handleRemoteCancel(msg);
      else if (msg.type === "error") emit("error", msg);
    } catch (error) { emit("error", { message: "Error procesando señal: " + error.message }); }
  }
  async function pollLocalSignals() {
    if (!localTransport || localPolling) return;
    localPolling = true;
    try {
      const response = await fetch("http://127.0.0.1:" + localTransport.ownPort + "/poll", { cache: "no-store" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const messages = await response.json();
      for (const msg of messages) await processSignal(msg, true);
    } catch (error) {
      emit("error", { message: "Se perdió el canal de señalización Wi-Fi: " + error.message });
    } finally {
      localPolling = false;
      if (localTransport) localPollTimer = setTimeout(pollLocalSignals, 250);
    }
  }
  function listenNearby(ownPort) {
    localIdentity = Number(ownPort) === 47832 ? 'TuruDrop-Android' : 'TuruDrop-Mac';
    localTransport = { ownPort: Number(ownPort), remoteHost: null, remotePort: null };
    if (localPollTimer) clearTimeout(localPollTimer);
    pollLocalSignals();
  }
  async function connectNearby(device, ownPort) {
    activeTransport = 'local';
    localIdentity = Number(ownPort) === 47832 ? 'TuruDrop-Android' : 'TuruDrop-Mac';
    if (!device || !device.host || !device.port) throw new Error("Dispositivo Wi-Fi inválido");
    if (peer) { try { channel?.close(); peer.close(); } catch {} }
    pendingIce = [];
    localTransport = { ownPort: Number(ownPort), remoteHost: device.host, remotePort: Number(device.port) };
    if (localPollTimer) clearTimeout(localPollTimer);
    pollLocalSignals();
    remoteId = device.name || "TuruDrop local";
    const p = setupPeer(remoteId, true);
    const offer = await p.createOffer();
    await p.setLocalDescription(offer);
    await sendSignal({ type: "offer", to: remoteId, sdp: p.localDescription });
    await new Promise((resolve, reject) => {
      if (p.connectionState === "connected") return resolve();
      const timer = setTimeout(() => reject(new Error("No se pudo establecer el canal cifrado Wi-Fi")), 30000);
      const stop = on("connection", state => {
        if (state.state === "connected") { clearTimeout(timer); stop(); resolve(); }
        if (["failed", "closed"].includes(state.state)) { clearTimeout(timer); stop(); reject(new Error("Falló el canal cifrado Wi-Fi; verifica que ambos estén en la misma red.")); }
      });
    });
    await waitForChannelOpen();
    await computeVerificationCode();
    return true;
  }
  function setupPeer(to, initiator) {
    remoteId = to;
    verificationCode = '';
    peerTransport = activeTransport;
    peer = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const currentPeer = peer;
    currentPeer.onicecandidate = e => { if (e.candidate) sendSignal({ type: "ice", to, candidate: e.candidate }).catch(error => emit("error", { message: error.message })); };
    currentPeer.onconnectionstatechange = () => emit("connection", { state: currentPeer.connectionState });
    currentPeer.ondatachannel = e => attachChannel(e.channel);
    if (initiator) attachChannel(currentPeer.createDataChannel("turudrop-files", { ordered: true }));
    return currentPeer;
  }
  function attachChannel(ch) {
    channel = ch;
    channel.binaryType = "arraybuffer";
    channel.onopen = () => emit("channel-open", {});
    channel.onclose = () => { for (const [id, pending] of pendingCompletions) { clearTimeout(pending.timer); pending.reject(new Error("Se cerró la conexión antes de confirmar el guardado.")); pendingCompletions.delete(id); } emit("channel-close", {}); };
    channel.onerror = () => emit("error", { message: "Error en el canal de transferencia" });
    channel.onmessage = e => { incomingQueue = incomingQueue.then(() => handleData(e.data)).catch(error => emit("error", { message: error.message || "Error recibiendo archivo" })); };
  }
  async function waitForChannelOpen(timeoutMs = 12000) {
    if (channel?.readyState === "open") return true;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { stopOpen(); stopError(); reject(new Error("El canal de archivos no terminó de abrir")); }, timeoutMs);
      const stopOpen = on("channel-open", () => { clearTimeout(timer); stopOpen(); stopError(); resolve(); });
      const stopError = on("error", error => { clearTimeout(timer); stopOpen(); stopError(); reject(new Error(error.message || "Falló el canal de archivos")); });
    });
    return true;
  }
  async function lookup(id) {
    const to = String(id).toUpperCase();
    return new Promise(resolve => {
      const stop = on("lookup", result => { if (result.to === to) { stop(); resolve(result.online); } });
      sendSignal({ type: "lookup", to }, "internet");
      setTimeout(() => { stop(); resolve(false); }, 7000);
    });
  }
  async function connectTo(id) {
    activeTransport = 'internet';
    const to = String(id).toUpperCase();
    if (to === ownId) throw new Error("No puedes enviarte archivos a ti mismo");
    if (!(await lookup(to))) throw new Error("Ese TuruDrop ID no está conectado. El destinatario debe abrir TuruDrop.");
    pendingIce = [];
    await refreshIceServers();
    const p = setupPeer(to, true);
    const offer = await p.createOffer();
    await p.setLocalDescription(offer);
    await sendSignal({ type: "offer", to, sdp: p.localDescription });
    await new Promise((resolve, reject) => {
      if (p.connectionState === "connected") return resolve();
      const timer = setTimeout(() => reject(new Error("No se pudo establecer la conexión directa")), 25000);
      const stop = on("connection", s => {
        if (s.state === "connected") { clearTimeout(timer); stop(); resolve(); }
        if (["failed", "closed"].includes(s.state)) { clearTimeout(timer); stop(); reject(new Error("La conexión directa falló; puede requerirse TURN.")); }
      });
    });
    await waitForChannelOpen();
    return true;
  }
  async function computeVerificationCode() {
    const localSdp = peer?.localDescription?.sdp || "";
    const remoteSdp = peer?.remoteDescription?.sdp || "";
    const extract = sdp => Array.from(new Set(Array.from(sdp.matchAll(/a=fingerprint:sha-256\s+([0-9A-F:]+)/ig), match => match[1].toUpperCase()))).sort();
    const fingerprints = [...extract(localSdp), ...extract(remoteSdp)].sort();
    if (fingerprints.length < 2 || !crypto?.subtle) { verificationCode = ""; return ""; }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprints.join("|")));
    const number = new DataView(digest).getUint32(0) % 1000000;
    verificationCode = String(number).padStart(6, "0");
    emit("verification-code", { code: verificationCode });
    return verificationCode;
  }
  async function receiveOffer(msg) {
    remoteId = msg.from;
    if (activeTransport === "internet") await refreshIceServers();
    const p = setupPeer(msg.from, false);
    await p.setRemoteDescription(msg.sdp);
    for (const candidate of pendingIce.splice(0)) { try { await p.addIceCandidate(candidate); } catch {} }
    const answer = await p.createAnswer();
    await p.setLocalDescription(answer);
    await computeVerificationCode();
    await sendSignal({ type: "answer", to: msg.from, sdp: p.localDescription });
  }
  function receiveRequest(msg) {
    incomingRequest = msg;
    incomingResolve = accepted => { incomingRequest = null; return sendSignal({ type: "transfer-response", to: msg.from, accepted, transferId: msg.transferId }).catch(error => emit("error", { message: error.message })); };
    emit("incoming", { ...msg, verificationCode });
  }
  async function waitForAccept(timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
      const finish = result => result.accepted ? resolve(true) : reject(new Error("El destinatario rechazó la transferencia"));
      const timer = setTimeout(() => { if (pendingResolve) { pendingResolve = null; pendingTransferId = null; reject(new Error("El destinatario no respondió")); } }, timeoutMs);
      pendingResolve = result => { clearTimeout(timer); pendingTransferId = null; finish(result); };
    });
  }
  async function sendFile(file, to, progress = () => {}) {
    if (file.size > MAX_FILE_SIZE) throw new Error("El archivo supera el máximo de 10 GB");
    if (!verificationCode) throw new Error("No se pudo verificar la huella DTLS del dispositivo. No se enviará el archivo.");
    if (!channel || channel.readyState !== "open") throw new Error("No hay conexión directa abierta");
    const transferId = crypto.randomUUID();
    pendingTransferId = transferId;
    const accepted = waitForAccept();
    try {
      await sendSignal({ type: "transfer-request", to, transferId, name: file.name, size: file.size, mime: file.type || "application/octet-stream" });
    } catch (error) {
      if (pendingResolve) { pendingResolve = null; pendingTransferId = null; }
      accepted.catch(() => {});
      throw error;
    }
    await accepted;
    let resolveCompletion, rejectCompletion;
    const completion = new Promise((resolve, reject) => { resolveCompletion = resolve; rejectCompletion = reject; });
    completion.catch(() => {});
    pendingCompletions.set(transferId, { resolve: resolveCompletion, reject: rejectCompletion, timer: null });
    const header = { kind: "file-start", transferId, name: file.name, size: file.size, mime: file.type || "application/octet-stream" };
    channel.send(JSON.stringify(header));
    let offset = 0;
    while (offset < file.size) {
      if (cancelledTransfers.has(transferId)) throw new Error("Transferencia cancelada.");
      while (channel.bufferedAmount > 1024 * 1024) await new Promise(r => setTimeout(r, 30));
      const chunk = await file.slice(offset, Math.min(offset + CHUNK_SIZE, file.size)).arrayBuffer();
      if (cancelledTransfers.has(transferId)) throw new Error("Transferencia cancelada.");
      const digest = await crypto.subtle.digest("SHA-256", chunk);
      const packet = new Uint8Array(4 + 32 + chunk.byteLength);
      new DataView(packet.buffer).setUint32(0, chunk.byteLength);
      packet.set(new Uint8Array(digest), 4);
      packet.set(new Uint8Array(chunk), 36);
      channel.send(packet);
      offset += chunk.byteLength;
      progress(offset / file.size);
    }
    const pending = pendingCompletions.get(transferId);
    pending.timer = setTimeout(() => {
      pendingCompletions.delete(transferId);
      pending.reject(new Error("El archivo salió del dispositivo, pero no se recibió confirmación de guardado. Comprueba el dispositivo receptor."));
    }, 120000);
    channel.send(JSON.stringify({ kind: "file-end", transferId }));
    await completion;
  }
  let receiving = null;
  const pendingCompletions = new Map();
  const cancelledTransfers = new Set();
  function handleRemoteCancel(message) {
    const id = message.transferId;
    if (receiving?.transferId === id) failReceiving("La otra persona canceló la transferencia.");
    if (incomingRequest?.transferId === id) { respondIncoming(false); emit("incoming-cancelled", message); }
    if (pendingTransferId === id && pendingResolve) pendingResolve({ accepted: false });
    const pending = pendingCompletions.get(id);
    if (pending) { clearTimeout(pending.timer); pendingCompletions.delete(id); pending.reject(new Error("La otra persona canceló la transferencia.")); }
    emit("cancel", message);
  }
  function cancelTransfer() {
    const id = receiving?.transferId || incomingRequest?.transferId || pendingTransferId || pendingCompletions.keys().next().value;
    if (!id) return false;
    cancelledTransfers.add(id); setTimeout(() => cancelledTransfers.delete(id), 60000);
    const target = receiving ? remoteId : (incomingRequest?.from || remoteId);
    const transport = receiving?.transport || incomingRequest?.transport || peerTransport;
    try { if (target) sendSignal({ type: "cancel", to: target, transferId: id }, transport); } catch {}
    try { channel?.send(JSON.stringify({ kind: "transfer-cancel", transferId: id })); } catch {}
    if (receiving?.transferId === id) failReceiving("Transferencia cancelada en este dispositivo.");
    if (incomingRequest?.transferId === id) { respondIncoming(false); emit("incoming-cancelled", { transferId: id }); }
    if (pendingTransferId === id && pendingResolve) pendingResolve({ accepted: false });
    const pending = pendingCompletions.get(id);
    if (pending) { clearTimeout(pending.timer); pendingCompletions.delete(id); pending.reject(new Error("Transferencia cancelada en este dispositivo.")); }
    emit("transfer-cancelled", { transferId: id });
    return true;
  }
  function failReceiving(message) {
    const current = receiving;
    const transferId = current?.transferId;
    if (transferId) { try { channel?.send(JSON.stringify({ kind: "transfer-error", transferId, message })); } catch {} }
    receiving = null;
    if (current?.sink) { try { window.TuruDropNative?.cancelReceive?.(current.sink); window.Capacitor?.Plugins?.TuruDropLocalDiscovery?.cancelReceive?.({ token: current.sink.token }); } catch {} }
    if (current?.opfs?.worker) {
      requestReceiveWorker("abort", current.opfs.id).catch(() => {});
    } else if (current?.opfs) {
      Promise.resolve(current.opfs.writable.abort?.()).catch(() => {}).finally(() => current.opfs.folder.removeEntry(current.opfs.storedName).catch(() => {}));
    }
    emit("error", { message });
  }
  function settleCompletion(message) {
    const pending = pendingCompletions.get(message.transferId);
    if (!pending) return;
    pendingCompletions.delete(message.transferId);
    clearTimeout(pending.timer);
    if (message.kind === "transfer-complete") pending.resolve(message);
    else pending.reject(new Error(message.message || "El destinatario no pudo guardar el archivo"));
  }
  async function handleData(data) {
    if (typeof data === "string") {
      let msg; try { msg = JSON.parse(data); } catch { return; }
      if (msg.kind === "transfer-complete" || msg.kind === "transfer-error") { settleCompletion(msg); return; }
      if (msg.kind === "transfer-cancel") { handleRemoteCancel({ transferId: msg.transferId }); return; }
      if (msg.kind === "file-start") {
        if (!Number.isSafeInteger(msg.size) || msg.size < 0 || msg.size > MAX_FILE_SIZE || typeof msg.transferId !== "string") { channel?.send(JSON.stringify({ kind: "transfer-error", transferId: msg.transferId, message: "Metadatos de archivo inválidos" })); return emit("error", { message: "Metadatos de archivo inválidos" }); }
        receiving = { ...msg, transport: activeTransport, chunks: [], expectedSize: msg.size, size: 0, sink: null, opfs: null };
        try {
          if (window.TuruDropNative?.beginReceive) {
            receiving.sink = await window.TuruDropNative.beginReceive(msg.name, msg.mime);
          } else if (navigator.storage?.getDirectory) {
            try {
              const root = await navigator.storage.getDirectory();
              const folder = await root.getDirectoryHandle("TuruDrop", { create: true });
              const safeName = String(msg.name || "archivo").replace(/[\\\\/:*?"<>|]/g, "_").slice(0, 160);
              const storedName = Date.now() + "-" + crypto.randomUUID() + "-" + safeName;
              const handle = await folder.getFileHandle(storedName, { create: true });
              if (typeof handle.createWritable === "function") {
                const writable = await handle.createWritable();
                receiving.opfs = { handle, writable, folder, storedName };
              } else if (typeof Worker === "function") {
                await requestReceiveWorker("open", msg.transferId, { name: msg.name });
                receiving.opfs = { worker: true, id: msg.transferId };
              } else if (msg.size > 2 * 1024 * 1024 * 1024) {
                throw new Error("Este navegador no admite almacenamiento por bloques para archivos de 10 GB.");
              }
            } catch (storageError) {
              if (msg.size > 2 * 1024 * 1024 * 1024) throw storageError;
              receiving.opfs = null;
            }
          } else if (msg.size > 2 * 1024 * 1024 * 1024) {
            throw new Error("Este navegador no ofrece almacenamiento de archivos por bloques. Para archivos mayores de 2 GB se necesita una versión compatible de iOS/Safari.");
          }
        } catch (error) {
          const message = "No se pudo preparar el almacenamiento para recibir el archivo: " + error.message;
          try { channel?.send(JSON.stringify({ kind: "transfer-error", transferId: msg.transferId, message })); } catch {}
          emit("error", { message }); receiving = null; return;
        }
        emit("receive-start", msg);
      } else if (msg.kind === "file-end" && receiving?.transferId === msg.transferId) {
        if (receiving.size !== receiving.expectedSize) {
          failReceiving("La transferencia terminó con un tamaño incompleto. Archivo descartado.");
          return;
        }
        const completed = receiving;
        try {
          if (completed.sink && window.TuruDropNative?.finishReceive) {
            const savedPath = await window.TuruDropNative.finishReceive(completed.sink);
            emit("received", { ...completed, chunks: undefined, sink: undefined, savedPath });
          } else if (completed.opfs?.worker) {
            const result = await requestReceiveWorker("finish", completed.opfs.id);
            emit("received", { ...completed, chunks: undefined, opfs: undefined, file: result.file, fileId: completed.opfs.id });
          } else if (completed.opfs) {
            await completed.opfs.writable.close();
            const file = await completed.opfs.handle.getFile();
            emit("received", { ...completed, chunks: undefined, opfs: undefined, file, fileHandle: { folder: completed.opfs.folder, name: completed.opfs.storedName } });
          } else {
            const blob = new Blob(completed.chunks, { type: completed.mime });
            emit("received", { ...completed, blob });
          }
          channel?.send(JSON.stringify({ kind: "transfer-complete", transferId: completed.transferId, size: completed.size }));
        } catch (error) {
          const message = "No se pudo finalizar el archivo: " + error.message;
          try { channel?.send(JSON.stringify({ kind: "transfer-error", transferId: completed.transferId, message })); } catch {}
          emit("error", { message });
        }
        receiving = null;
      }
      return;
    }
    if (!receiving || !(data instanceof ArrayBuffer) || data.byteLength < 36) return;
    if (receiving.size + data.byteLength - 36 > receiving.expectedSize) {
      failReceiving("Se recibieron más datos de los anunciados. Transferencia cancelada.");
      return;
    }
    const view = new DataView(data);
    const size = view.getUint32(0);
    if (size !== data.byteLength - 36) return failReceiving("Paquete de archivo inválido");
    const expected = new Uint8Array(data.slice(4, 36));
    const chunk = data.slice(36);
    const actual = new Uint8Array(await crypto.subtle.digest("SHA-256", chunk));
    if (expected.some((v, i) => v !== actual[i])) return failReceiving("Falló la verificación de integridad de un bloque");
    const chunkLength = chunk.byteLength;
    try {
      if (receiving.sink && window.TuruDropNative?.appendReceive) await window.TuruDropNative.appendReceive(receiving.sink, chunk);
      else if (receiving.opfs?.worker) await requestReceiveWorker("write", receiving.opfs.id, { buffer: chunk }, [chunk]);
      else if (receiving.opfs) await receiving.opfs.writable.write(chunk);
      else receiving.chunks.push(chunk);
    } catch (error) {
      failReceiving("Error guardando un bloque del archivo: " + error.message);
      return;
    }
    receiving.size += chunkLength;
    emit("receive-progress", { received: receiving.size, total: receiving.expectedSize, fileSize: receiving.expectedSize });
  }
  function respondIncoming(accepted) { if (incomingResolve) { incomingResolve(accepted); incomingResolve = null; } incomingRequest = null; }
  function close() { if (localPollTimer) clearTimeout(localPollTimer); localTransport = null; localPollTimer = null; for (const [id, pending] of pendingCompletions) { clearTimeout(pending.timer); pending.reject(new Error("Transferencia cancelada.")); pendingCompletions.delete(id); } try { channel?.close(); peer?.close(); socket?.close(); } catch {} channel = peer = socket = null; }
  window.TuruDropEngine = { connect, lookup, connectTo, connectNearby, listenNearby, sendFile, respondIncoming, cancelTransfer, close, on, MAX_FILE_SIZE, cleanupReceivedFile };
})();
