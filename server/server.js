import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";

const PORT = Number(process.env.PORT || 8787);
const MAX_SIGNAL_BYTES = 64 * 1024;
const HEARTBEAT_MS = 30_000;
// Signaling validates file metadata up to 10 GiB; file bytes stay device-to-device.
// Device IDs are user-defined; the TURU- prefix is optional.
const ID_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,28}[A-Z0-9]$/;
const TURN_URLS = String(process.env.TURN_URLS || "").split(",").map(value => value.trim()).filter(Boolean);
const TURN_SHARED_SECRET = process.env.TURN_SHARED_SECRET || "";
const TURN_USERNAME = process.env.TURN_USERNAME || "";
const TURN_CREDENTIAL = process.env.TURN_CREDENTIAL || "";
const peers = new Map();

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}
function send(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}
function normalizeId(value) {
  return typeof value === "string" ? value.trim().toUpperCase().replace(/[‐‑‒–—−]/g, "-").replace(/\s+/g, "") : "";
}
function validId(value) { return ID_PATTERN.test(value); }

const http = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/ice-servers") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Vary", "Origin");
    const iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
    if (TURN_URLS.length && TURN_SHARED_SECRET) {
      const username = `${Math.floor(Date.now() / 1000) + 3600}:turudrop`;
      const credential = createHmac("sha1", TURN_SHARED_SECRET).update(username).digest("base64");
      iceServers.push({ urls: TURN_URLS, username, credential });
    } else if (TURN_URLS.length && TURN_USERNAME && TURN_CREDENTIAL) {
      iceServers.push({ urls: TURN_URLS, username: TURN_USERNAME, credential: TURN_CREDENTIAL });
    }
    return json(res, 200, { ok: true, iceServers, turnConfigured: iceServers.length > 1, expiresIn: 3600 });
  }
  if (req.method === "GET" && (req.url === "/health" || req.url === "/")) {
    return json(res, 200, {
      ok: true,
      service: "turudrop-signaling",
      protocol: "websocket",
      onlineDevices: peers.size,
      fileStorage: false,
      maxSignalBytes: MAX_SIGNAL_BYTES,
      turnConfigured: TURN_URLS.length > 0 && (!!TURN_SHARED_SECRET || (!!TURN_USERNAME && !!TURN_CREDENTIAL))
    });
  }
  json(res, 404, { ok: false, error: "Not found" });
});
const wss = new WebSocketServer({ server: http, maxPayload: MAX_SIGNAL_BYTES, perMessageDeflate: false });

wss.on("connection", ws => {
  let ownId = null;
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });

  ws.on("message", raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); }
    catch { return send(ws, { type: "error", message: "Mensaje JSON inválido" }); }
    if (!msg || typeof msg.type !== "string") return send(ws, { type: "error", message: "Tipo de mensaje inválido" });

    if (msg.type === "register") {
      const id = normalizeId(msg.id);
      if (!validId(id)) return send(ws, { type: "registered", ok: false, error: "TuruDrop ID inválido" });
      const current = peers.get(id);
      if (current && current !== ws && current.readyState === WebSocket.OPEN) {
        return send(ws, { type: "registered", ok: false, error: "Este TuruDrop ID ya está conectado en otro dispositivo." });
      }
      if (ownId && ownId !== id && peers.get(ownId) === ws) peers.delete(ownId);
      ownId = id;
      peers.set(id, ws);
      return send(ws, { type: "registered", ok: true, id });
    }

    if (!ownId) return send(ws, { type: "error", message: "Registra tu TuruDrop ID primero" });

    if (msg.type === "lookup") {
      const to = normalizeId(msg.to);
      if (!validId(to)) return send(ws, { type: "lookup", to, online: false, error: "ID inválido" });
      const target = peers.get(to);
      return send(ws, { type: "lookup", to, online: !!target && target.readyState === WebSocket.OPEN });
    }

    const relayTypes = new Set(["offer", "answer", "ice", "transfer-request", "transfer-response", "cancel"]);
    if (!relayTypes.has(msg.type)) return send(ws, { type: "error", message: "Operación no permitida" });

    const to = normalizeId(msg.to);
    if (!validId(to) || to === ownId) return send(ws, { type: "error", message: "Destinatario inválido" });
    const target = peers.get(to);
    if (!target || target.readyState !== WebSocket.OPEN) {
      return send(ws, { type: "delivery", ok: false, to, reason: "offline" });
    }

    // The signaling service forwards only negotiation and transfer metadata.
    // File bytes are never accepted or persisted by this server.
    if (msg.type === "transfer-request") {
      if (typeof msg.transferId !== "string" || msg.transferId.length > 80 ||
          typeof msg.name !== "string" || !msg.name.trim() || msg.name.length > 240 ||
          !Number.isSafeInteger(msg.size) || msg.size < 0 || msg.size > 10 * 1024 * 1024 * 1024) {
        return send(ws, { type: "error", message: "Metadatos de transferencia inválidos" });
      }
    }
    if (msg.type === "offer" || msg.type === "answer") {
      if (!msg.sdp || typeof msg.sdp !== "object") return send(ws, { type: "error", message: "Descripción WebRTC inválida" });
    }
    if (msg.type === "ice" && (!msg.candidate || typeof msg.candidate !== "object")) {
      return send(ws, { type: "error", message: "Candidato ICE inválido" });
    }
    send(target, { ...msg, to: undefined, from: ownId });
    if (msg.type === "offer") send(ws, { type: "delivery", ok: true, to });
  });

  ws.on("close", () => {
    if (ownId && peers.get(ownId) === ws) peers.delete(ownId);
  });
  ws.on("error", () => {
    if (ownId && peers.get(ownId) === ws) peers.delete(ownId);
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_MS);
heartbeat.unref();

http.listen(PORT, "0.0.0.0", () => {
  console.log(`TuruDrop signaling listening on ${PORT}; metadata only; no file storage`);
});

function shutdown() {
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.close(1001, "Server shutting down");
  http.close(() => process.exit(0));
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
