/* Runtime bridge for the supplied Android and macOS HTML interfaces. */
(() => {
  const $ = id => document.getElementById(id);
  const engine = window.TuruDropEngine;
  let activeMode = "local";
  let remoteTarget = "";
  let connected = false;
  let incoming = null;
  let localIncoming = null;
  let localPlugin = null;
  const MAX = 2 * 1024 * 1024 * 1024;
  const signalUrl = window.TURUDROP_SIGNAL_URL || "";

  let nearby = new Map();
  let selectedNearby = null;
  let discoveryStarted = false;
  function localFileReceived(file) {
    const item = { icon: "📥", title: file.name || "Archivo recibido", detail: (file.size || 0) + " bytes · Wi-Fi local" };
    try { received.unshift(item); render(); } catch {}
    addHistory("📡", item.title, "Recibido por Wi-Fi local");
    status("sendStatus", "Archivo recibido por Wi-Fi local: " + item.title);
  }
  function drawNearby() {
    const device = selectedNearby;
    const label = $("search");
    if (label) label.textContent = nearby.size ? (nearby.size + " dispositivo(s) TuruDrop encontrados") : "Buscando dispositivos TuruDrop en la misma Wi-Fi…";
    const card = $("deviceAndroid");
    if (card) {
      if (device) {
        card.style.display = "";
        const name = card.querySelector(".info b") || card.querySelector("b");
        const detail = card.querySelector(".info small") || card.querySelector("small") || card.querySelector(".muted");
        if (name) name.textContent = device.name;
        if (detail) detail.textContent = device.host + ":" + device.port + " · Disponible";
        card.classList.add("selected");
      } else {
        card.style.display = "none";
      }
    }
  }
  function addNearby(device) {
    if (!device || !device.host || !device.port || device.host === "127.0.0.1") return;
    const key = device.host + ":" + device.port;
    nearby.set(key, device);
    if (!selectedNearby) selectedNearby = device;
    drawNearby();
  }
  function removeNearby(device) {
    for (const [key, value] of nearby) if (value.name === device.name) nearby.delete(key);
    if (selectedNearby && !nearby.has(selectedNearby.host + ":" + selectedNearby.port)) selectedNearby = nearby.values().next().value || null;
    drawNearby();
  }
  async function startNearby() {
    if (discoveryStarted) return;
    discoveryStarted = true;
    try {
      if (window.TuruDropNative?.startLocalDiscovery) {
        window.TuruDropNative.onLocalFile?.(localFileReceived);
        window.TuruDropNative.onLocalDevice(event => {
          if (event.type === "deviceFound") addNearby(event.device);
          else if (event.type === "deviceLost") removeNearby(event.device);
        });
        await window.TuruDropNative.startLocalDiscovery();
      } else {
        const cap = window.Capacitor;
        const plugin = cap?.Plugins?.TuruDropLocalDiscovery;
        localPlugin = plugin;
        if (!plugin) throw new Error("No se encontró el módulo nativo Wi-Fi. Instala la versión Android actualizada.");
        await plugin.addListener("fileReceived", localFileReceived);
        await plugin.addListener("incomingLocal", request => {
          localIncoming = request;
          status("incomingText", request.name + " · " + (request.size / 1048576).toFixed(2) + " MB · " + request.host);
          const modal = $("modal");
          if (modal) { const heading = modal.querySelector("h2"); if (heading) heading.textContent = "Solicitud por Wi-Fi local"; modal.classList.add("show"); }
        });
        await plugin.addListener("deviceFound", addNearby);
        await plugin.addListener("deviceLost", removeNearby);
        await plugin.startAdvertising({ name: "TuruDrop-Android", port: 47832 });
        await plugin.startDiscovery();
      }
      status("sendStatus", "Descubrimiento Wi-Fi activado. Los dispositivos aparecerán al encontrarse.");
    } catch (error) {
      discoveryStarted = false;
      status("sendStatus", "No se pudo iniciar TuruDrop Cercano: " + error.message);
    }
  }
  async function sendNearby(files) {
    if (!selectedNearby) throw new Error("No hay otro dispositivo TuruDrop detectado en la misma Wi-Fi.");
    for (const file of files) {
      if (file.size > MAX) throw new Error(file.name + " supera el límite de 2 GB.");
      status("sendStatus", "Enviando por Wi-Fi a " + selectedNearby.name + ": " + file.name);
      $("prog") && ($("prog").style.display = "block");
      const result = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "http://" + selectedNearby.host + ":" + selectedNearby.port + "/upload");
        xhr.setRequestHeader("Content-Type", "application/octet-stream");
        xhr.setRequestHeader("X-TuruDrop-Name", encodeURIComponent(file.name));
        xhr.upload.onprogress = event => {
          if (event.lengthComputable) {
            const percent = Math.round(event.loaded / event.total * 100);
            $("bar") && ($("bar").style.width = percent + "%");
            status("sendStatus", "Enviando por Wi-Fi: " + file.name + " · " + percent + "%");
          }
        };
        xhr.onload = () => {
          if (xhr.status < 200 || xhr.status >= 300) return reject(new Error(xhr.status === 403 ? "El destinatario rechazó la transferencia." : "Error de transferencia local (HTTP " + xhr.status + ")."));
          try { resolve(JSON.parse(xhr.responseText)); } catch { reject(new Error("Respuesta inválida del dispositivo receptor.")); }
        };
        xhr.onerror = () => reject(new Error("No se pudo alcanzar el dispositivo por Wi-Fi."));
        xhr.send(file);
      });
      status("sendStatus", "Archivo enviado por Wi-Fi: " + file.name + " (" + result.size + " bytes).");
      setTimeout(() => { if ($("prog")) $("prog").style.display = "none"; if ($("bar")) $("bar").style.width = "0"; }, 800);
      addHistory("📡", file.name, "Transferencia local a " + selectedNearby.name);
    }
  }


  function status(id, text) { const el = $(id); if (el) el.textContent = text; }
  function addHistory(icon, title, detail) {
    try { history.unshift({ icon, title, detail }); if (typeof render === "function") render(); } catch {}
  }
  function saveReceived(item) {
    if (item.savedPath) {
      status("sendStatus", "Archivo guardado: " + item.savedPath);
    } else if (item.blob) {
      const url = URL.createObjectURL(item.blob);
      const a = document.createElement("a");
      a.href = url; a.download = item.name || "archivo";
      a.style.display = "none"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    try { received.unshift({ icon: "📥", title: item.name, detail: item.size + " bytes · Transferencia directa" }); render(); } catch {}
    addHistory("⬇️", item.name, "Recibido por TuruDrop ID");
  }

  async function register() {
    if (!signalUrl) {
      status("idStatus", "Falta configurar el servidor WSS para activar TuruDrop ID.");
      status("settingsStatus", "TuruDrop ID pendiente: falta el servidor de señalización.");
      document.querySelectorAll(".status").forEach(el => {
        if (el.textContent.includes("En línea por internet")) el.textContent = "● Sin conexión: servicio pendiente de configurar";
      });
      return;
    }
    try {
      const id = $("myId")?.textContent || "";
      await engine.connect(id);
      connected = true;
      document.querySelectorAll(".status").forEach(el => {
        if (el.textContent.includes("En línea por internet")) el.textContent = "● En línea por internet";
      });
    } catch (e) {
      connected = false;
      status("idStatus", e.message);
      status("settingsStatus", e.message);
    }
  }

  engine.on("incoming", request => {
    incoming = request;
    const text = request.from + " quiere enviarte: " + request.name + " · " + (request.size / 1048576).toFixed(2) + " MB";
    if ($("idToggle") && !$("idToggle").checked) {
      engine.respondIncoming(false); incoming = null;
      status("sendStatus", "Solicitud rechazada: TuruDrop ID está desactivado.");
      return;
    }
    if ($("acceptToggle") && !$("acceptToggle").checked) {
      engine.respondIncoming(true); incoming = null;
      status("sendStatus", "Transferencia aceptada automáticamente.");
      return;
    }
    status("incomingText", text);
    const modal = $("modal");
    if (modal) modal.classList.add("show");
    else if (confirm(text + "\\n¿Aceptar?")) engine.respondIncoming(true);
    else engine.respondIncoming(false);
  });
  engine.on("received", saveReceived);
  engine.on("delivery", msg => { if (!msg.ok) status("sendStatus", "El destinatario no está conectado. Abre TuruDrop en su dispositivo."); });
  engine.on("error", msg => status("sendStatus", msg.message || "Error de transferencia"));
  engine.on("offline", () => { connected = false; status("idStatus", "Desconectado del servicio de señalización"); });
  engine.on("connection", state => {
    if (state.state === "failed") status("sendStatus", "No se pudo establecer la conexión directa. Puede requerirse TURN.");
  });

  window.pick = function(mode) {
    activeMode = mode;
    if (mode === "local") {
      if (!discoveryStarted) startNearby();
      $("file")?.click();
      return;
    }
    $("file")?.click();
  };

  window.send = function(files) {
    if (files && files.length) sendNearby(Array.from(files)).catch(error => status("sendStatus", error.message));
  };
  setTimeout(() => {
    if ($("meState")) $("meState").textContent = "TuruDrop ID y Wi-Fi local";
    startNearby();
  }, 500);

  window.sendById = async function() {
    const id = ($("remoteId")?.value || "").trim().toUpperCase().replace(/[‐‑‒–—−]/g, "-").replace(/\s+/g, "");
    if (!/^TURU-[A-Z0-9]{3,12}(?:-[A-Z0-9]{2,12})?$/.test(id)) return status("idStatus", "Escribe un TuruDrop ID válido.");
    if (id === $("myId")?.textContent) return status("idStatus", "Ese es tu propio ID.");
    if (!connected) await register();
    if (!connected) return;
    remoteTarget = id;
    status("idStatus", "Buscando " + id + "...");
    try {
      await engine.connectTo(id);
      activeMode = "id";
      status("idStatus", "Conexión directa establecida con " + id);
      $("file")?.click();
    } catch (e) { status("idStatus", e.message); }
  };

  const fileInput = $("file");
  if (fileInput) fileInput.onchange = async e => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    for (const file of files) {
      if (file.size > MAX) { status("sendStatus", file.name + " supera el límite de 2 GB."); continue; }
      if (activeMode === "local") { try { await sendNearby([file]); } catch (err) { status("sendStatus", err.message); } continue; }
      if (!connected) { status("sendStatus", "Selecciona un destinatario TuruDrop ID conectado."); continue; }
      try {
        $("prog") && ($("prog").style.display = "block");
        status("sendStatus", "Esperando aceptación de " + remoteTarget + ": " + file.name);
        await engine.sendFile(file, remoteTarget, fraction => {
          const percent = Math.round(fraction * 100);
          $("bar") && ($("bar").style.width = percent + "%");
          status("sendStatus", "Enviando " + file.name + " · " + percent + "%");
        });
        status("sendStatus", "Transferencia completada: " + file.name);
        addHistory("🌐", file.name, "Enviado por ID " + remoteTarget);
      } catch (err) { status("sendStatus", err.message); }
    }
    setTimeout(() => { if ($("prog")) $("prog").style.display = "none"; if ($("bar")) $("bar").style.width = "0"; }, 900);
  };

  window.accept = async function() {
    if (localIncoming && localPlugin) {
      const request = localIncoming; localIncoming = null;
      try { await localPlugin.respondToIncoming({ id: request.id, accepted: true }); status("sendStatus", "Aceptaste la transferencia local."); }
      catch (error) { status("sendStatus", error.message); }
      $("modal")?.classList.remove("show"); return;
    }
    if (!incoming) return;
    engine.respondIncoming(true);
    incoming = null;
    $("modal")?.classList.remove("show");
    status("sendStatus", "Transferencia aceptada. Recibiendo archivo...");
  };
  window.reject = async function() {
    if (localIncoming && localPlugin) {
      const request = localIncoming; localIncoming = null;
      try { await localPlugin.respondToIncoming({ id: request.id, accepted: false }); } catch (error) { status("sendStatus", error.message); }
      $("modal")?.classList.remove("show"); status("sendStatus", "Rechazaste la transferencia local."); return;
    }
    if (!incoming) return;
    engine.respondIncoming(false);
    addHistory("🚫", incoming.name || "Transferencia", "Rechazada");
    incoming = null;
    $("modal")?.classList.remove("show");
  };
  window.simulate = function() { alert("La recepción de demostración fue desactivada. Las solicitudes reales llegarán cuando TuruDrop ID esté conectado."); };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", register);
  else setTimeout(register, 0);
})();
