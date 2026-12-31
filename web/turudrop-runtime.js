(() => {
  const $ = id => document.getElementById(id), engine = window.TuruDropEngine;
  const MAX = 10 * 1024 * 1024 * 1024;
  let ownId=localStorage.getItem("turudropIdIOS")||makeId(), connected=false, registering=null, incoming=null, activeTarget="";
  let received=[], history=[], reconnectTimer=null, reconnectAttempt=0;
  function makeId(){const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",part=()=>Array.from({length:4},()=>chars[Math.floor(Math.random()*chars.length)]).join("");return "TURU-"+part()+"-"+part();}
  const validId=id=>/^[A-Z0-9][A-Z0-9-]{1,28}[A-Z0-9]$/.test(id);
  const normalize=v=>String(v||"").trim().toUpperCase().replace(/[‐‑‒–—−]/g,"-").replace(/\s+/g,"");
  function status(id,value){const el=$(id);if(el)el.textContent=value;}
  const CONTACTS_KEY = "turudropRecentContactsV1";
  function readContacts(){try{const v=JSON.parse(localStorage.getItem(CONTACTS_KEY)||"[]");return Array.isArray(v)?v:[];}catch{return [];}}
  function drawContacts(){const host=$("recentContactsList");if(!host)return;host.replaceChildren();const list=readContacts();if(!list.length){const p=document.createElement("p");p.className="muted";p.textContent="Todavía no tienes contactos recientes.";host.append(p);return;}for(const item of list){const row=document.createElement("div");row.className="item contact-row";const pick=document.createElement("button");pick.type="button";pick.className="btn secondary";pick.textContent=item.name||item.id;pick.addEventListener("click",()=>{const f=$("remoteId");if(f)f.value=item.id;status("idStatus","Destinatario seleccionado: "+(item.name||item.id));status("sendStatus","Contacto seleccionado. Elige los archivos para enviarlos.");});const rename=document.createElement("button");rename.type="button";rename.className="btn secondary";rename.textContent="Renombrar";rename.addEventListener("click",()=>{const n=prompt("Nombre para este contacto:",item.name||item.id);if(n&&n.trim()){localStorage.setItem(CONTACTS_KEY,JSON.stringify(readContacts().map(x=>x.id===item.id?{...x,name:n.trim()}:x)));drawContacts();}});const del=document.createElement("button");del.type="button";del.className="btn";del.textContent="Eliminar";del.addEventListener("click",()=>{localStorage.setItem(CONTACTS_KEY,JSON.stringify(readContacts().filter(x=>x.id!==item.id)));drawContacts();});row.append(pick,rename,del);host.append(row);}}
  function addRecentContact(id){if(!id)return;id=String(id).trim().toUpperCase();if(!id)return;const list=readContacts(),old=list.find(x=>x.id===id);localStorage.setItem(CONTACTS_KEY,JSON.stringify([{id,name:old?.name||id,lastUsed:Date.now()},...list.filter(x=>x.id!==id)].slice(0,50)));drawContacts();}
  function installRecentContacts(){const f=$("remoteId");if(!f)return;if($("recentContactsCard")){drawContacts();return;}const card=document.createElement("div");card.id="recentContactsCard";card.className="card";const h=document.createElement("h3");h.textContent="Contactos recientes";const hint=document.createElement("p");hint.className="muted";hint.textContent="Selecciona un contacto para reutilizarlo. Puedes cambiar su nombre o eliminarlo.";const list=document.createElement("div");list.id="recentContactsList";list.className="list";card.append(h,hint,list);(f.closest(".card")||f.parentElement).insertAdjacentElement("afterend",card);drawContacts();}
  let cancelButton=null;
  function showCancelButton(show){if(cancelButton){cancelButton.hidden=!show;cancelButton.style.display=show?"block":"none";}}
  function installCancelButton(){const p=$("progress")||$("prog");if(!p||cancelButton)return;cancelButton=document.createElement("button");cancelButton.type="button";cancelButton.className="btn secondary";cancelButton.textContent="Cancelar transferencia";cancelButton.hidden=true;cancelButton.style.display="none";cancelButton.addEventListener("click",()=>{const ok=engine.cancelTransfer();showCancelButton(false);status("sendStatus",ok?"Cancelando transferencia…":"No hay una transferencia activa.");});p.insertAdjacentElement("afterend",cancelButton);}
  function installTransferExtras(){installRecentContacts();installCancelButton();}

  function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
  function render(){ $("receivedList").innerHTML=received.length?received.map(x=>'<div class="item"><b>'+escapeHtml(x.name)+'</b><br><span class="muted">'+escapeHtml(x.detail)+'</span></div>').join(""):"Todavía no recibes archivos."; $("historyList").innerHTML=history.length?history.map(x=>'<div class="item"><b>'+escapeHtml(x.title)+'</b><br><span class="muted">'+escapeHtml(x.detail)+'</span></div>').join(""):"Sin actividad todavía."; }
  function addHistory(title,detail){history.unshift({title,detail});render();}
  function showView(name){document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id==="v-"+name));document.querySelectorAll(".tab").forEach(t=>t.classList.toggle("active",t.dataset.view===name));}
  document.querySelectorAll(".tab").forEach(t=>t.addEventListener("click",()=>showView(t.dataset.view)));
  $("myId").textContent=ownId;localStorage.setItem("turudropIdIOS",ownId);
  $("saveIdBtn").addEventListener("click",async()=>{const next=normalize($("customId").value);if(!validId(next)){status("customIdStatus","ID inválido. Usa de 3 a 30 caracteres: letras, números y guiones; TURU no es obligatorio.");return;}if(next===ownId){status("customIdStatus","Ese ya es tu ID actual.");return;}ownId=next;localStorage.setItem("turudropIdIOS",ownId);$("myId").textContent=ownId;connected=false;status("customIdStatus","Registrando tu nuevo ID…");const ok=await register();status("customIdStatus",ok?"Nuevo ID guardado y conectado: "+ownId:"ID guardado, pero no se pudo conectar. Se reintentará cuando haya conexión.");});
  function scheduleReconnect(){
    if(reconnectTimer || document.visibilityState!=="visible" || !navigator.onLine)return;
    const delay=Math.min(30000,1000*Math.pow(2,Math.min(reconnectAttempt++,5)));
    reconnectTimer=setTimeout(()=>{reconnectTimer=null;register();},delay);
  }
  async function register(){
    if(connected)return true;
    if(registering)return registering;
    if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null;}
    registering=(async()=>{
      try{await engine.connect(ownId);connected=true;reconnectAttempt=0;status("connectionStatus","● En línea · ID registrado");return true;}
      catch(error){connected=false;status("connectionStatus","● Sin conexión: "+error.message+" · Reintentando…");scheduleReconnect();return false;}
    })();
    try{return await registering;}finally{registering=null;}
  }
  function preparePicker(event,kind){
    const id=normalize($("remoteId").value);
    if(!validId(id)){
      event.preventDefault();
      status("sendStatus","Escribe un ID válido (3–30 caracteres: letras, números y guiones).");
      $("remoteId").focus();
      return;
    }
    if(id===ownId){
      event.preventDefault();
      status("sendStatus","Ese es tu propio ID.");
      return;
    }
    activeTarget=id;
    status("sendStatus",kind==="photos"?"Selecciona las fotos o videos que deseas enviar.":"Selecciona los archivos que deseas enviar.");
  }
  // En iOS el usuario toca directamente el input file superpuesto al botón.
  // No se usa input.click() ni un input con display:none/hidden.
  $("filesLabel").addEventListener("click",event=>preparePicker(event,"files"));
  $("photosLabel").addEventListener("click",event=>preparePicker(event,"photos"));
  async function transferSelected(files){
    if(!files.length)return;
    const target=activeTarget;
    if(!target){status("sendStatus","Selecciona primero el ID del destinatario.");return;}
    status("sendStatus","Conectando con "+target+"…");
    if(!await register()){status("sendStatus","No se pudo registrar tu ID. Comprueba tu conexión y vuelve a intentarlo.");return;}
    try{
      await engine.connectTo(target);
      installTransferExtras();
      status("sendStatus","Conectado con "+target+". Iniciando envío…");
      for(const file of files){
        if(file.size>MAX){status("sendStatus",file.name+" supera el límite de 10 GB.");continue;}
        try{
          $("progress").hidden=false;$("bar").style.width="0%";
          showCancelButton(true);
          status("sendStatus","Esperando aceptación de "+target+": "+file.name);
          await engine.sendFile(file,target,fraction=>{const pct=Math.round(fraction*100);$("bar").style.width=pct+"%";status("sendStatus","Enviando "+file.name+" · "+pct+"%");});
          status("sendStatus","Transferencia completada: "+file.name);
          addRecentContact(target);showCancelButton(false);
          addHistory(file.name,"Enviado a "+target);
        }catch(error){showCancelButton(false);status("sendStatus",error.message);break;}
      }
    }catch(error){showCancelButton(false);status("sendStatus",error.message);}
    setTimeout(()=>{$("progress").hidden=true;$("bar").style.width="0%";},1200);
  }
  $("file").addEventListener("change",event=>{const files=Array.from(event.target.files||[]);event.target.value="";transferSelected(files);});
  $("photos").addEventListener("change",event=>{const files=Array.from(event.target.files||[]);event.target.value="";transferSelected(files);});
  $("copyBtn").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(ownId);status("connectionStatus","ID copiado.");}catch{window.prompt("Copia tu TuruDrop ID",ownId);}});
  $("shareBtn").addEventListener("click",async()=>{const data={title:"TuruDrop",text:"Envíame archivos por TuruDrop. Mi ID es "+ownId};try{if(navigator.share)await navigator.share(data);else window.prompt("Comparte tu ID",data.text);}catch{}});
  $("acceptBtn").addEventListener("click",()=>{if(!incoming)return;engine.respondIncoming(true);addHistory("Solicitud aceptada",incoming.name);incoming=null;$("modal").classList.remove("show");status("sendStatus","Recibiendo archivo…");});
  $("rejectBtn").addEventListener("click",()=>{if(!incoming)return;engine.respondIncoming(false);addHistory("Transferencia rechazada",incoming.name);incoming=null;$("modal").classList.remove("show");});
  engine.on("receive-start",()=>showCancelButton(true));engine.on("receive-progress",()=>showCancelButton(true));engine.on("received",()=>showCancelButton(false));engine.on("transfer-cancelled",()=>showCancelButton(false));
  engine.on("incoming-cancelled",()=>{$("modal").classList.remove("show");incoming=null;showCancelButton(false);status("sendStatus","El remitente canceló la solicitud.");});engine.on("cancel",()=>{showCancelButton(false);status("sendStatus","La otra persona canceló la transferencia.");});
  engine.on("incoming",request=>{incoming=request;installTransferExtras();$("incomingText").textContent=request.from+" quiere enviarte "+request.name+" ("+(request.size/1048576).toFixed(2)+" MB). Acepta solo si reconoces al remitente."; $("modal").classList.add("show");});
  async function saveOnDevice(file,fileHandle,fileId){
    try{
      if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
        await navigator.share({files:[file],title:"Guardar archivo recibido"});
        if(fileHandle?.folder?.removeEntry) await fileHandle.folder.removeEntry(fileHandle.name).catch(()=>{});
        if(fileId) await engine.cleanupReceivedFile(fileId).catch(()=>{});
        status("sendStatus","Abre la opción Guardar en Archivos para elegir la carpeta.");
        return;
      }
    }catch(error){if(error&&error.name==="AbortError")return;status("sendStatus","No se abrió el selector del sistema. Usa Descargar para guardar el archivo.");}
    const url=URL.createObjectURL(file),a=document.createElement("a");a.href=url;a.download=file.name||"archivo";a.textContent="Descargar "+(file.name||"archivo");a.click();setTimeout(()=>URL.revokeObjectURL(url),10*60*1000);
  }
  engine.on("received",item=>{
    const file=item.file||new File([item.blob],item.name||"archivo",{type:item.mime||item.blob?.type||"application/octet-stream"});
    const entry={name:file.name,detail:(item.size||file.size)+" bytes · Transferencia directa"};
    received.unshift(entry);render();
    addHistory(entry.name,"Recibido mediante TuruDrop ID");
    const node=document.createElement("div");node.className="item";
    const name=document.createElement("b");name.textContent=file.name;
    const save=document.createElement("button");save.className="btn";save.textContent="Guardar en Archivos / Elegir ubicación";save.addEventListener("click",()=>saveOnDevice(file,item.fileHandle,item.fileId));
    node.append(name,document.createElement("br"),save);$("receivedList").prepend(node);
    status("sendStatus","Archivo recibido. Pulsa Guardar para elegir dónde almacenarlo.");
    showView("received");
  });
  engine.on("offline",()=>{connected=false;status("connectionStatus","● Conexión perdida · Reconectando…");scheduleReconnect();});
  engine.on("error",error=>status("sendStatus",error.message||"Error de transferencia."));
  engine.on("connection",state=>{if(state.state==="failed")status("sendStatus","No se pudo establecer conexión directa. Puede requerirse TURN.");});
  if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));
  installTransferExtras();
  register();
  window.addEventListener("online",()=>{if(!connected)register();});
  window.addEventListener("offline",()=>{connected=false;status("connectionStatus","● Sin Internet · Esperando conexión…");});
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="visible"&&!connected)register();
    else if(document.visibilityState!=="visible"&&reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null;}
  });
})();