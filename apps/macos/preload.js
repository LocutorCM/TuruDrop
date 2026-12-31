const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("TuruDropNative", {
  saveFile: (name, bytes) => ipcRenderer.invoke("turudrop:save-file", { name, bytes }),
  chooseFiles: () => ipcRenderer.invoke("turudrop:choose-files"),
  openPath: filePath => ipcRenderer.invoke("turudrop:open-path", filePath),
  beginReceive: (name, askLocation = true) => ipcRenderer.invoke("turudrop:receive-begin", name, askLocation),
  appendReceive: (token, bytes) => ipcRenderer.invoke("turudrop:receive-append", token, bytes),
  finishReceive: token => ipcRenderer.invoke("turudrop:receive-finish", token),
  cancelReceive: token => ipcRenderer.invoke("turudrop:receive-cancel", token),  finishReceive: token => ipcRenderer.invoke("turudrop:receive-finish", token),
  startLocalDiscovery: () => ipcRenderer.invoke("turudrop:local-discovery-start"),
  startBluetoothDiscovery: () => ipcRenderer.invoke("turudrop:bluetooth-start"),
  stopBluetoothDiscovery: () => ipcRenderer.invoke("turudrop:bluetooth-stop"),
  onBluetoothDevice: callback => { const fn = (_event, data) => callback(data); ipcRenderer.on("turudrop:bluetooth-device", fn); return () => ipcRenderer.removeListener("turudrop:bluetooth-device", fn); },
  onBluetoothError: callback => { const fn = (_event, data) => callback(data); ipcRenderer.on("turudrop:bluetooth-error", fn); return () => ipcRenderer.removeListener("turudrop:bluetooth-error", fn); },
  stopLocalDiscovery: () => ipcRenderer.invoke("turudrop:local-discovery-stop"),
  onLocalDevice: callback => { const fn = (_event, data) => callback(data); ipcRenderer.on("turudrop:local-device", fn); return () => ipcRenderer.removeListener("turudrop:local-device", fn); },
  onLocalFile: callback => { const fn = (_event, data) => callback(data); ipcRenderer.on("turudrop:local-file", fn); return () => ipcRenderer.removeListener("turudrop:local-file", fn); },
  onLocalRequest: callback => { const fn = (_event, data) => callback(data); ipcRenderer.on("turudrop:local-request", fn); return () => ipcRenderer.removeListener("turudrop:local-request", fn); },
  respondLocalRequest: (id, accepted) => ipcRenderer.invoke("turudrop:local-respond", id, accepted)
});
