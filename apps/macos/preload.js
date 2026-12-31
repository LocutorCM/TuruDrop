const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("TuruDropNative", {
  saveFile: (name, bytes) => ipcRenderer.invoke("turudrop:save-file", { name, bytes }),
  chooseFiles: () => ipcRenderer.invoke("turudrop:choose-files"),
  openPath: filePath => ipcRenderer.invoke("turudrop:open-path", filePath),
  beginReceive: name => ipcRenderer.invoke("turudrop:receive-begin", name),
  appendReceive: (token, bytes) => ipcRenderer.invoke("turudrop:receive-append", token, bytes),
  finishReceive: token => ipcRenderer.invoke("turudrop:receive-finish", token)
});
