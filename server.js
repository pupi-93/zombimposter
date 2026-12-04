// ZOMBIMPOSTER – lobby + authoritative game server (WebSocket)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Room, makeCode } = require('./public/lobby.js');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const rooms = new Map(); // code -> Room

// ------------------------------------------------------------ static files + health
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (url === '/healthz') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: wss.clients.size })); }
  if (url === '/') url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ------------------------------------------------------------ lobby
const wss = new WebSocketServer({ server });
let nextClientId = 1;

function roomList() { return { t: 'rooms', list: [...rooms.values()].map((r) => r.summary()) }; }
function broadcastRoomList() {
  const msg = JSON.stringify(roomList());
  for (const ws of wss.clients) if (!ws.client.room && ws.readyState === 1) ws.send(msg);
}
function newRoom() {
  const code = makeCode((c) => rooms.has(c));
  const room = new Room(code, { onChange: broadcastRoomList, onEmpty: () => rooms.delete(code) });
  rooms.set(code, room);
  return room;
}
const setName = (client, name) => { if (name) client.name = String(name).trim().slice(0, 14) || client.name; };

wss.on('connection', (ws) => {
  const client = {
    id: nextClientId++, name: 'Survivor', room: null, ready: false, ci: 0,
    send: (msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); },
  };
  ws.client = client;
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  client.send({ t: 'hello', id: client.id });
  client.send(roomList());

  ws.on('message', (raw) => {
    if (raw.length > 2048) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const room = client.room;
    switch (msg.t) {
      case 'create':
        if (room) room.leave(client);
        setName(client, msg.name);
        newRoom().join(client);
        break;
      case 'join': {
        const r = rooms.get(String(msg.code || '').toUpperCase().trim());
        if (!r) return client.send({ t: 'error', msg: 'Raum nicht gefunden.' });
        if (room === r) return;
        if (room) room.leave(client);
        setName(client, msg.name);
        r.join(client);
        break;
      }
      case 'leave':
        if (room) room.leave(client);
        client.send(roomList());
        break;
      case 'name':
        setName(client, msg.name);
        if (room) room.handle(client, msg);
        break;
      default:
        if (room) room.handle(client, msg);
    }
  });

  ws.on('close', () => { if (client.room) client.room.leave(client); });
});

// drop dead connections
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 10000);

server.listen(PORT, '0.0.0.0', () => console.log(`ZOMBIMPOSTER läuft auf http://localhost:${PORT}`));
