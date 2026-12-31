const entries = new Map();

self.addEventListener("message", async event => {
  const { requestId, action, id, name, buffer } = event.data || {};
  try {
    if (action === "open") {
      const root = await navigator.storage.getDirectory();
      const folder = await root.getDirectoryHandle("TuruDrop", { create: true });
      const safeName = String(name || "archivo").replace(/[\\\\/:*?"<>|]/g, "_").slice(0, 160);
      const storedName = Date.now() + "-" + id + "-" + safeName;
      const handle = await folder.getFileHandle(storedName, { create: true });
      const access = await handle.createSyncAccessHandle();
      entries.set(id, { folder, storedName, handle, access });
      self.postMessage({ requestId, ok: true });
      return;
    }
    const entry = entries.get(id);
    if (!entry) throw new Error("El archivo temporal ya no está disponible.");
    if (action === "write") {
      const bytes = new Uint8Array(buffer);
      const written = entry.access.write(bytes, { at: entry.access.getSize() });
      if (written !== bytes.byteLength) throw new Error("No se pudo escribir el bloque completo.");
      self.postMessage({ requestId, ok: true });
      return;
    }
    if (action === "finish") {
      entry.access.flush();
      entry.access.close();
      entry.access = null;
      const file = await entry.handle.getFile();
      self.postMessage({ requestId, ok: true, file });
      return;
    }
    if (action === "remove" || action === "abort") {
      if (entry.access) { try { entry.access.close(); } catch {} }
      await entry.folder.removeEntry(entry.storedName).catch(() => {});
      entries.delete(id);
      self.postMessage({ requestId, ok: true });
      return;
    }
    throw new Error("Acción de almacenamiento desconocida.");
  } catch (error) {
    self.postMessage({ requestId, ok: false, error: error?.message || String(error) });
  }
});
