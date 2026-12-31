import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "node:http";

const port = Number(process.env.PORT || 8787);
const http = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "turudrop-signaling", fileStorage: false }));
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});
const wss = new WebSocketServer({ server: http, maxPayload: 64 * 1024 });
const peers = new Map();

function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}
function validId(value) {
  return typeof value === "string" && /^TURU-[A-Z0-9]{3,12}(?:-[A-Z0-9]{2,12})?$/.test(value);
}
wss.on("connection", ws => {
  let ownId = null;
  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return send(ws, { type: "error", message: "Invalid message" }); }
    if (!msg || typeof msg.type !== "string") return;
    if (msg.type === "register") {
      const id = String(msg.id || "").toUpperCase();
      if (!validId(id)) return send(ws, { type: "registered", ok: false, error: "ID inválido" });
      const previous = peers.get(id);
      if (previous && previous !== ws && previous.readyState === WebSocket.OPEN) {
        return send(ws, { type: "registered", ok: false, error: "ID ocupado en otro dispositivo. Elige otro ID." });
      }
      ownId = id;
      peers.set(id, ws);
      return send(ws, { type: "registered", ok: true, id });
    }
    if (!ownId) return send(ws, { type: "error", message: "Register an ID first" });
    if (msg.type === "lookup") {
      const to = String(msg.to || "").toUpperCase();
      const target = peers.get(to);
      return send(ws, { type: "lookup", to, online: !!target && target.readyState === WebSocket.OPEN });
    }
    if (["offer", "answer", "ice", "transfer-request", "transfer-response", "cancel"].includes(msg.type)) {
      const to = String(msg.to || "").toUpperCase();
      const target = peers.get(to);
      if (!target || target.readyState !== WebSocket.OPEN) {
        return send(ws, { type: "delivery", ok: false, to, reason: "offline" });
      }
      send(target, { ...msg, from: ownId });
      if (msg.type === "offer") send(ws, { type: "delivery", ok: true, to });
      return;
    }
  });
  ws.on("close", () => {
    if (ownId && peers.get(ownId) === ws) peers.delete(ownId);
  });
});
http.listen(port, "0.0.0.0", () => console.log(`TuruDrop signaling listening on ${port}; no file storage`));
