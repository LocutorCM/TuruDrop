const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { spawn } = require("node:child_process");
const os = require("node:os");
let bleProcess = null;
const localDiscovery = require("./local-discovery");
const localTransferServer = require("./local-transfer-server");
const receiveStreams = new Map();
const localApprovals = new Map();

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 900,
    minHeight: 650,
    backgroundColor: "#020617",
    title: "TuruDrop",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
}
app.whenReady().then(() => {
  ipcMain.handle("turudrop:save-file", async (_event, { name, bytes }) => {
    const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: name || "archivo" });
    if (canceled || !filePath) return { canceled: true };
    fs.writeFileSync(filePath, Buffer.from(bytes));
    return { canceled: false, filePath };
  });
  ipcMain.handle("turudrop:choose-files", async () => {
    const result = await dialog.showOpenDialog({ properties: ["openFile", "multiSelections"] });
    return result.canceled ? [] : result.filePaths;
  });
  ipcMain.handle("turudrop:open-path", async (_event, filePath) => shell.openPath(filePath));
  ipcMain.handle("turudrop:local-respond", async (_event, id, accepted) => { const resolve = localApprovals.get(id); if (!resolve) throw new Error("La solicitud local expiró"); localApprovals.delete(id); resolve(!!accepted); return true; });
  ipcMain.handle("turudrop:bluetooth-start", async () => {
    if (bleProcess && !bleProcess.killed) return { started: true };
    const helper = app.isPackaged ? path.join(process.resourcesPath, "turudrop-ble-helper") : path.join(__dirname, "resources", "turudrop-ble-helper");
    bleProcess = spawn(helper, [os.hostname()], { stdio: ["ignore", "pipe", "pipe"] });
    let buffer = "";
    bleProcess.stdout.setEncoding("utf8");
    bleProcess.stdout.on("data", chunk => {
      buffer += chunk;
      const lines = buffer.split(String.fromCharCode(10)); buffer = lines.pop() || "";
      for (const line of lines) {
        try { const event = JSON.parse(line); const win = BrowserWindow.getAllWindows()[0]; if (win && !win.isDestroyed() && event.type === "deviceFound") win.webContents.send("turudrop:bluetooth-device", event.device); if (win && !win.isDestroyed() && event.type === "error") win.webContents.send("turudrop:bluetooth-error", event); } catch {}
      }
    });
    bleProcess.stderr.on("data", data => console.error("TuruDrop BLE:", String(data)));
    bleProcess.on("error", error => console.error("TuruDrop BLE helper:", error));
    return { started: true };
  });
  ipcMain.handle("turudrop:bluetooth-stop", async () => { if (bleProcess && !bleProcess.killed) bleProcess.kill(); bleProcess = null; return { stopped: true }; });
  ipcMain.handle("turudrop:local-discovery-start", async () => {
    const win = BrowserWindow.getAllWindows()[0];
    localDiscovery.startDiscovery(event => { if (win && !win.isDestroyed()) win.webContents.send("turudrop:local-device", event); });
    return { started: true };
  });
  ipcMain.handle("turudrop:local-discovery-stop", async () => { localDiscovery.stopDiscovery(); return { stopped: true }; });
  ipcMain.handle("turudrop:receive-begin", async (_event, name, askLocation = true) => {
    const safe = String(name || "archivo").replace(/[\\\\/:*?"<>|]/g, "_").slice(0, 180);
    let filePath;
    if (askLocation) {
      const result = await dialog.showSaveDialog({
        title: "¿Dónde quieres guardar el archivo recibido?",
        defaultPath: path.join(app.getPath("downloads"), safe),
        buttonLabel: "Guardar"
      });
      if (result.canceled || !result.filePath) throw new Error("Guardado cancelado por el usuario.");
      filePath = result.filePath;
    } else {
      const folder = path.join(app.getPath("downloads"), "TuruDrop");
      fs.mkdirSync(folder, { recursive: true });
      filePath = path.join(folder, Date.now() + "-" + safe);
    }
    const token = randomUUID();
    const stream = fs.createWriteStream(filePath, { flags: askLocation ? "w" : "wx" });
    receiveStreams.set(token, { stream, filePath });
    await new Promise((resolve, reject) => { stream.once("open", resolve); stream.once("error", reject); });
    return token;
  });
  ipcMain.handle("turudrop:receive-append", async (_event, token, bytes) => {
    const entry = receiveStreams.get(token);
    if (!entry) throw new Error("Destino de archivo no encontrado");
    const buffer = Buffer.from(bytes);
    if (!entry.stream.write(buffer)) await new Promise(resolve => entry.stream.once("drain", resolve));
    return true;
  });
  ipcMain.handle("turudrop:receive-cancel", async (_event, token) => {
    const entry = receiveStreams.get(token);
    if (!entry) return true;
    receiveStreams.delete(token);
    await new Promise(resolve => { try { entry.stream.destroy(); } catch {} resolve(); });
    try { fs.unlinkSync(entry.filePath); } catch (error) { if (error.code !== "ENOENT") throw error; }
    return true;
  });
  ipcMain.handle("turudrop:receive-finish", async (_event, token) => {
    const entry = receiveStreams.get(token);
    if (!entry) throw new Error("Destino de archivo no encontrado");
    await new Promise((resolve, reject) => entry.stream.end(error => error ? reject(error) : resolve()));
    receiveStreams.delete(token);
    return entry.filePath;
  });
  localTransferServer.start(file => { const win = BrowserWindow.getAllWindows()[0]; if (win && !win.isDestroyed()) win.webContents.send("turudrop:local-file", file); }, request => new Promise(resolve => { const id = randomUUID(); const win = BrowserWindow.getAllWindows()[0]; if (!win || win.isDestroyed()) return resolve(false); localApprovals.set(id, resolve); win.webContents.send("turudrop:local-request", { ...request, id }); setTimeout(() => { if (localApprovals.has(id)) { localApprovals.delete(id); resolve(false); } }, 120000); })).then(port => localDiscovery.advertise(os.hostname(), port)).catch(error => console.error("TuruDrop LAN server:", error));
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("before-quit", () => { if (bleProcess && !bleProcess.killed) bleProcess.kill(); localDiscovery.close(); localTransferServer.stop(); });
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
