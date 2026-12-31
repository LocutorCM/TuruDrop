/* Runtime bridge for the supplied Android and macOS HTML interfaces. */
(() => {
  const $ = id => document.getElementById(id);
  const engine = window.TuruDropEngine;
  let activeMode = "local";
  let remoteTarget = "";
  let connected = false;
  let registrationTask = null;
  let incoming = null;
  let verificationCode = '';
  let localIncoming = null;
  let localPlugin = null;
  const MAX = 10 * 1024 * 1024 * 1024;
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
  function nearbyKey(name) { return String(name || "").toLowerCase().replace(/^turudrop[\s•:_-]*/,"").replace(/[^a-z0-9]/g,""); }
  function drawNearby() {
    const label = $("search");
    if (label) label.textContent = nearby.size ? (nearby.size + " dispositivo(s) TuruDrop encontrados") : "Buscando por Wi-Fi y Bluetooth…";
    const container = $("nearbyList") || $("deviceAndroid");
    if (!container) return;
    if (container.id === "deviceAndroid") { container.style.display = "none"; return; }
    container.replaceChildren();
    for (const [key, device] of nearby) {
      const card = document.createElement("div"); card.className = "card device";
      const icon = document.createElement("div"); icon.className = "thumb"; icon.textContent = /mac|book|imac/i.test(device.name) ? "💻" : "📱";
      const info = document.createElement("div"); info.className = "info";
      const name = document.createElement("b"); name.textContent = device.name || "Dispositivo TuruDrop";
      const detail = document.createElement("small");
      detail.textContent = device.host && device.port ? (device.bluetooth ? "Detectado por Bluetooth + Wi-Fi" : "Detectado por Wi-Fi") : "Detectado por Bluetooth · Activa Wi-Fi para enviar";
      info.append(name, detail); card.append(icon, info);
      if (selectedNearby && nearbyKey(selectedNearby.name) === key) card.classList.add("selected");
      card.onclick = () => { selectedNearby = device; drawNearby(); };
      container.append(card);
    }
  }
  function addNearby(device) {
    if (!device || !device.host || !device.port || device.host === "127.0.0.1") return;
    const key = nearbyKey(device.name);
    const previous = nearby.get(key) || {};
    const merged = { ...previous, ...device, bluetooth: !!previous.bluetooth };
    nearby.set(key, merged);
    if (!selectedNearby || (!selectedNearby.host && merged.host)) selectedNearby = merged;
    else if (nearbyKey(selectedNearby.name) === key) selectedNearby = merged;
    drawNearby();
  }
  function addBluetoothNearby(device) {
    if (!device || !device.name) return;
    const key = nearbyKey(device.name);
    const previous = nearby.get(key) || {};
    const merged = { ...previous, ...device, name: device.name, bluetooth: true, source: "bluetooth", seenAt: Date.now() };
    nearby.set(key, merged);
    if (!selectedNearby) selectedNearby = merged;
    else if (nearbyKey(selectedNearby.name) === key) selectedNearby = merged;
    drawNearby();
  }
  function removeNearby(device) {
    const key = nearbyKey(device.name);
    const current = nearby.get(key);
    if (current) {
      if (current.bluetooth) { delete current.host; delete current.port; current.source = "bluetooth"; nearby.set(key, current); }
      else nearby.delete(key);
    }
    if (selectedNearby && !nearby.has(nearbyKey(selectedNearby.name))) selectedNearby = nearby.values().next().value || null;
    drawNearby();
  }
  setInterval(() => { let changed = false; for (const [key, device] of nearby) { if (device.bluetooth && Date.now() - (device.seenAt || 0) > 20000) { if (device.host && device.port) { device.bluetooth = false; nearby.set(key, device); } else nearby.delete(key); changed = true; } } if (changed) { if (selectedNearby && !nearby.has(nearbyKey(selectedNearby.name))) selectedNearby = nearby.values().next().value || null; drawNearby(); } }, 5000);
  async function startNearby() {
    drawNearby();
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
          status("incomingText", request.name + " · " + (request.size / 1048576).toFixed(2) + " MB · " + (request.from || "Dispositivo cercano"));
          const modal = $("modal");
          if (modal) { const heading = modal.querySelector("h2"); if (heading) heading.textContent = "Solicitud por Wi-Fi local"; modal.classList.add("show"); }
        });
        await plugin.addListener("deviceFound", addNearby);
        await plugin.addListener("deviceLost", removeNearby);
        await plugin.addListener("bluetoothDeviceFound", addBluetoothNearby);
        await plugin.addListener("bluetoothError", event => status("sendStatus", event.message || "Error Bluetooth"));
        try { await plugin.startBluetoothAdvertising(); await plugin.startBluetoothDiscovery(); }
        catch (bleError) { status("sendStatus", "Bluetooth no disponible o sin permiso; Wi-Fi seguirá activo. " + bleError.message); }
        await plugin.startAdvertising({ name: "TuruDrop-Android", port: 47832 });
        await plugin.startDiscovery();
        engine.listenNearby(47832);
      }
      status("sendStatus", "Descubrimiento Wi-Fi y Bluetooth activado.");
    } catch (error) {
      discoveryStarted = false;
      status("sendStatus", "No se pudo iniciar TuruDrop Cercano: " + error.message);
    }
  }
  async function sendNearby(files) {
    if (!selectedNearby || !selectedNearby.host || !selectedNearby.port) throw new Error("El dispositivo se detectó por Bluetooth, pero para transferir debe estar también disponible por Wi-Fi.");
    await engine.connectNearby(selectedNearby, 47832);
    for (const file of files) {
      if (file.size > MAX) throw new Error(file.name + " supera el límite de 10 GB.");
      $("prog") && ($("prog").style.display = "block");
      installTransferExtras();showCancelButton(true);
      status("sendStatus", "Esperando aceptación por WebRTC cifrado: " + file.name + " · Código: " + (verificationCode || "no disponible"));
      await engine.sendFile(file, selectedNearby.name, fraction => {
        const percent = Math.round(fraction * 100);
        $("bar") && ($("bar").style.width = percent + "%");
        status("sendStatus", "Enviando por Wi-Fi cifrado: " + file.name + " · " + percent + "%");
      });
      status("sendStatus", "Transferencia local cifrada completada: " + file.name);showCancelButton(false);
      addHistory("📡", file.name, "WebRTC/DTLS · " + selectedNearby.name);
      setTimeout(() => { showCancelButton(false); if ($("prog")) $("prog").style.display = "none"; if ($("bar")) $("bar").style.width = "0"; }, 800);
    }
  }


  function status(id, text) { const el = $(id); if (el) el.textContent = text; }
  function addHistory(icon, title, detail) {
    try { history.unshift({ icon, title, detail }); if (typeof render === "function") render(); } catch {}
  }
  const CONTACTS_KEY = "turudropRecentContactsV1";
  function readContacts(){try{const v=JSON.parse(localStorage.getItem(CONTACTS_KEY)||"[]");return Array.isArray(v)?v:[];}catch{return [];}}
  function drawContacts(){const host=$("recentContactsList");if(!host)return;host.replaceChildren();const list=readContacts();if(!list.length){const p=document.createElement("p");p.className="muted";p.textContent="Todavía no tienes contactos recientes.";host.append(p);return;}for(const item of list){const row=document.createElement("div");row.className="item";const pick=document.createElement("button");pick.type="button";pick.className="btn secondary";pick.textContent=item.name||item.id;pick.addEventListener("click",()=>{const f=$("remoteId");if(f)f.value=item.id;status("idStatus","Destinatario seleccionado: "+(item.name||item.id));status("sendStatus","Contacto seleccionado. Elige los archivos para enviarlos.");});const rename=document.createElement("button");rename.type="button";rename.className="btn secondary";rename.textContent="Renombrar";rename.addEventListener("click",()=>{const n=prompt("Nombre para este contacto:",item.name||item.id);if(n&&n.trim()){localStorage.setItem(CONTACTS_KEY,JSON.stringify(readContacts().map(x=>x.id===item.id?{...x,name:n.trim()}:x)));drawContacts();}});const del=document.createElement("button");del.type="button";del.className="btn";del.textContent="Eliminar";del.addEventListener("click",()=>{localStorage.setItem(CONTACTS_KEY,JSON.stringify(readContacts().filter(x=>x.id!==item.id)));drawContacts();});row.append(pick,rename,del);host.append(row);}}
  function addRecentContact(id){if(!id)return;id=String(id).trim().toUpperCase();if(!id)return;const list=readContacts(),old=list.find(x=>x.id===id);localStorage.setItem(CONTACTS_KEY,JSON.stringify([{id,name:old?.name||id,lastUsed:Date.now()},...list.filter(x=>x.id!==id)].slice(0,50)));drawContacts();}
  function installRecentContacts(){const f=$("remoteId");if(!f||$("recentContactsCard"))return;const card=document.createElement("div");card.id="recentContactsCard";card.className="card";const h=document.createElement("h3");h.textContent="Contactos recientes";const hint=document.createElement("p");hint.className="muted";hint.textContent="Selecciona un contacto para reutilizarlo. Puedes cambiar su nombre o eliminarlo.";const list=document.createElement("div");list.id="recentContactsList";list.className="list";card.append(h,hint,list);(f.closest(".card")||f.parentElement).insertAdjacentElement("afterend",card);drawContacts();}
  let cancelButton=null;
  function showCancelButton(show){if(cancelButton){cancelButton.hidden=!show;cancelButton.style.display=show?"block":"none";}}
  function installCancelButton(){const p=$("progress")||$("prog");if(!p||cancelButton)return;cancelButton=document.createElement("button");cancelButton.type="button";cancelButton.className="btn secondary";cancelButton.textContent="Cancelar transferencia";cancelButton.hidden=true;cancelButton.style.display="none";cancelButton.addEventListener("click",()=>{const ok=engine.cancelTransfer();showCancelButton(false);status("sendStatus",ok?"Cancelando transferencia…":"No hay una transferencia activa.");});p.insertAdjacentElement("afterend",cancelButton);}
  function installTransferExtras(){installRecentContacts();installCancelButton();}

  async function saveReceivedFile(file) {
    try {
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "Guardar archivo recibido" });
        status("sendStatus", "Usa la opción Guardar en Archivos para elegir dónde almacenarlo.");
        return;
      }
    } catch (error) {
      if (error && error.name === "AbortError") return;
      status("sendStatus", "No se abrió la hoja del sistema. Pulsa Descargar para guardar el archivo.");
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a"); a.href = url; a.download = file.name || "archivo";
    a.textContent = "Descargar " + a.download; a.className = "btn";
    const list = $("received"); if (list) { const node = document.createElement("div"); node.className = "item"; node.append(a); list.prepend(node); }
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
  }
  function saveReceived(item) {
    try { received.unshift({ icon: "📥", title: item.name, detail: item.size + " bytes · Transferencia directa" }); render(); } catch {}
    addHistory("⬇️", item.name, item.transport === "local" ? "Recibido por Wi-Fi local cifrado" : "Recibido por TuruDrop ID");
    if (item.savedPath) status("sendStatus", "Archivo guardado: " + item.savedPath);
    else if (item.blob) {
      const file = new File([item.blob], item.name || "archivo", { type: item.mime || item.blob.type || "application/octet-stream" });
      const list = $("received");
      if (list) {
        const node = document.createElement("div"); node.className = "item";
        const title = document.createElement("b"); title.textContent = file.name;
        const button = document.createElement("button"); button.className = "btn"; button.textContent = "Guardar / Elegir ubicación";
        button.addEventListener("click", () => saveReceivedFile(file));
        node.append(title, button); list.prepend(node);
      }
      status("sendStatus", "Archivo recibido. Pulsa Guardar / Elegir ubicación.");
    }
    go("recibir");
  }

  async function register() {
    if (connected) return true;
    if (registrationTask) return registrationTask;
    registrationTask = (async () => {
      if (!signalUrl) {
        status("idStatus", "Falta configurar el servidor WSS para activar TuruDrop ID.");
        status("settingsStatus", "TuruDrop ID pendiente: falta el servidor de señalización.");
        const badge = $("v-id")?.querySelector(".status");
        if (badge) badge.textContent = "● Sin conexión: servicio pendiente de configurar";
        return false;
      }
      try {
        const id = $("myId")?.textContent || "";
        await engine.connect(id);
        connected = true;
        const badge = $("v-id")?.querySelector(".status");
        if (badge) badge.textContent = "● En línea por internet · ID registrado";
        status("settingsStatus", "TuruDrop ID conectado y registrado en el servidor.");
        return true;
      } catch (e) {
        connected = false;
        const badge = $("v-id")?.querySelector(".status");
        if (badge) badge.textContent = "● Sin conexión: " + e.message;
        status("idStatus", e.message);
        status("settingsStatus", e.message);
        return false;
      }
    })();
    try { return await registrationTask; }
    finally { registrationTask = null; }
  }

  window.TuruDropIdentityChanged = async function() {
    connected = false;
    status("settingsStatus", "Actualizando registro del nuevo TuruDrop ID…");
    const ok = await register();
    if (ok) status("settingsStatus", "Nuevo TuruDrop ID registrado y conectado.");
    return ok;
  };

  installTransferExtras();
  engine.on("receive-start",()=>showCancelButton(true));engine.on("receive-progress",()=>showCancelButton(true));engine.on("received",()=>showCancelButton(false));engine.on("transfer-cancelled",()=>showCancelButton(false));
  engine.on("incoming-cancelled",()=>{$("modal")?.classList.remove("show");incoming=null;showCancelButton(false);status("sendStatus","El remitente canceló la solicitud.");});engine.on("cancel",()=>{showCancelButton(false);status("sendStatus","La otra persona canceló la transferencia.");});
  engine.on("verification-code", data => { verificationCode = data.code; status("sendStatus", "Código de verificación: " + data.code + " · Debe coincidir en ambos dispositivos."); });
  engine.on("incoming", request => {
    incoming = request;
    const text = request.from + " quiere enviarte: " + request.name + " · " + (request.size / 1048576).toFixed(2) + " MB · Código de verificación: " + (request.verificationCode || "no disponible") + ". Compara el código en ambos dispositivos antes de aceptar.";
    if (request.transport !== "local" && $("idToggle") && !$("idToggle").checked) {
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
  engine.on("offline", () => {
    connected = false;
    const badge = $("v-id")?.querySelector(".status");
    if (badge) badge.textContent = "● Desconectado del servicio de señalización";
    status("idStatus", "Desconectado del servicio de señalización; se intentará reconectar.");
  });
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
    if (!/^[A-Z0-9][A-Z0-9-]{1,28}[A-Z0-9]$/.test(id)) return status("idStatus", "ID inválido. Usa de 3 a 30 caracteres: letras, números y guiones; TURU no es obligatorio.");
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
      if (file.size > MAX) { status("sendStatus", file.name + " supera el límite de 10 GB."); continue; }
      if (activeMode === "local") { try { await sendNearby([file]); } catch (err) { status("sendStatus", err.message); } continue; }
      if (!connected) { status("sendStatus", "Selecciona un destinatario TuruDrop ID conectado."); continue; }
      try {
        $("prog") && ($("prog").style.display = "block");
        installTransferExtras();showCancelButton(true);
        status("sendStatus", "Esperando aceptación de " + remoteTarget + ": " + file.name + " · Código: " + (verificationCode || "no disponible"));
        await engine.sendFile(file, remoteTarget, fraction => {
          const percent = Math.round(fraction * 100);
          $("bar") && ($("bar").style.width = percent + "%");
          status("sendStatus", "Enviando " + file.name + " · " + percent + "%");
        });
        status("sendStatus", "Transferencia completada: " + file.name);showCancelButton(false);
        addHistory("🌐", file.name, "Enviado por ID " + remoteTarget);
        addRecentContact(remoteTarget);
      } catch (err) { showCancelButton(false); status("sendStatus", err.message); }
    }
    setTimeout(() => { if ($("prog")) $("prog").style.display = "none"; if ($("bar")) $("bar").style.width = "0"; }, 900);
  };

  window.accept = async function() {
    if (!incoming) return;
    engine.respondIncoming(true);
    incoming = null;
    $("modal")?.classList.remove("show");
    status("sendStatus", "Transferencia aceptada. Recibiendo archivo...");
  };
  window.reject = async function() {
    if (!incoming) return;
    engine.respondIncoming(false);
    addHistory("🚫", incoming.name || "Transferencia", "Rechazada");
    incoming = null;
    $("modal")?.classList.remove("show");
  };
  window.simulate = function() { alert("La recepción de demostración fue desactivada. Las solicitudes reales llegarán cuando TuruDrop ID esté conectado."); };

  if (signalUrl) setInterval(() => { if (!connected && !registrationTask) register(); }, 20000);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", register);
  else setTimeout(register, 0);
})();
