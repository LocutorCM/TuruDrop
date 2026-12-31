const http = require("node:http");
const MAX_SIGNAL = 64 * 1024;
const PORT = 47831;
let server;
const inbox = [];
let onReceived = () => {};
function start(callback = () => {}) {
  onReceived = callback;
  if (server) return Promise.resolve(PORT);
  server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, transport: "webrtc-signaling-only", fileStorage: false }));
    }
    if (req.method === "GET" && req.url === "/poll") {
      const batch = inbox.splice(0, 100);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(batch));
    }
    if (req.method === "POST" && req.url === "/signal") {
      let body = "";
      let tooLarge = false;
      req.on("data", chunk => {
        body += chunk.toString("utf8");
        if (Buffer.byteLength(body, "utf8") > MAX_SIGNAL) { tooLarge = true; req.destroy(); }
      });
      req.on("end", () => {
        if (tooLarge) return;
        try {
          const message = JSON.parse(body);
          if (!message || typeof message.type !== "string" || !["offer", "answer", "ice", "transfer-request", "transfer-response", "cancel"].includes(message.type)) {
            res.writeHead(400); return res.end("Invalid signal");
          }
          const host = String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
          const port = Number(message._replyPort);
          const senderId = String(message._fromId || 'TuruDrop local').slice(0, 80);
          if (!Number.isInteger(port) || port < 1 || port > 65535) { res.writeHead(400); return res.end("Invalid reply port"); }
          delete message._replyPort;
          delete message._fromId;
          message.from = senderId;
          message._sourceHost = host;
          message._sourcePort = port;
          if (inbox.length >= 500) { res.writeHead(429); return res.end("Signal queue full"); }
          inbox.push(message);
          res.writeHead(202, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        } catch { res.writeHead(400); res.end("Invalid JSON"); }
      });
      return;
    }
    res.writeHead(404); res.end("Not found");
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, "0.0.0.0", () => resolve(PORT));
  });
}
function stop() {
  inbox.length = 0;
  return new Promise(resolve => {
    if (!server) return resolve();
    server.close(() => { server = null; resolve(); });
  });
}
module.exports = { start, stop, PORT };
