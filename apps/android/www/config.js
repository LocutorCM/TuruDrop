/* Secure WebSocket endpoint for the no-storage signaling service. */
window.TURUDROP_SIGNAL_URL = "wss://turudrop-signaling.onrender.com";
(() => {
  const fs = window.Capacitor?.Plugins?.Filesystem;
  if (!fs) return;
  const directory = "DOCUMENTS";
  const clean = name => String(name || "archivo").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 180);
  window.TuruDropNative = {
    async beginReceive(name) {
      const path = "TuruDrop/" + Date.now() + "-" + clean(name);
      await fs.writeFile({ path, data: "", directory, recursive: true });
      return path;
    },
    async appendReceive(path, bytes) {
      let binary = "";
      const view = new Uint8Array(bytes);
      for (let i = 0; i < view.length; i++) binary += String.fromCharCode(view[i]);
      await fs.appendFile({ path, data: btoa(binary), directory });
    },
    async finishReceive(path) {
      const result = await fs.getUri({ path, directory });
      return result.uri || path;
    }
  };
})();
