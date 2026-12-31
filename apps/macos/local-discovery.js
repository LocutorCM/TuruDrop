const bonjourFactory = require("bonjour-service");
let bonjour, browser, published;
const peers = new Map();
function getBonjour() {
 if (!bonjour) { const Bonjour = bonjourFactory.Bonjour || bonjourFactory.default || bonjourFactory; bonjour = new Bonjour(); }
 return bonjour;
}
function startDiscovery(onChange) {
 stopDiscovery();
 browser = getBonjour().find({ type: "turudrop", protocol: "tcp" });
 browser.on("up", service => { const d={name:service.name,host:service.referer?.address||service.host,port:service.port};peers.set(service.name,d);onChange({type:"deviceFound",device:d}); });
 browser.on("down", service => { peers.delete(service.name);onChange({type:"deviceLost",device:{name:service.name}}); });
 return Array.from(peers.values());
}
function stopDiscovery(){if(browser){browser.stop();browser=null;}peers.clear();}
function advertise(name,port){if(!Number.isInteger(port)||port<1||port>65535)throw new Error("Puerto local inválido");if(published)published.stop();published=getBonjour().publish({name,type:"turudrop",protocol:"tcp",port});return true;}
function stopAdvertising(){if(published){published.stop();published=null;}}
function close(){stopDiscovery();stopAdvertising();if(bonjour){bonjour.destroy();bonjour=null;}}
module.exports={startDiscovery,stopDiscovery,advertise,stopAdvertising,close};
