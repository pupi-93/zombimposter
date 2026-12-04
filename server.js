// ZOMBIMPOSTER – lobby + authoritative game server
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const Sim = require('./public/sim.js');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MAX_PLAYERS = 6;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

// ------------------------------------------------------------ static files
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

// ------------------------------------------------------------ lobby state
const wss = new WebSocketServer({ server });
const rooms = new Map(); // code -> room
let nextClientId = 1;

function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}

const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };

function roomInfo(room) {
  return {
    t: 'room', code: room.code, state: room.state, host: room.host,
    players: [...room.members.values()].map((m) => ({ id: m.id, name: m.name, ready: m.ready, ci: m.ci })),
  };
}
function broadcastRoom(room) { const info = roomInfo(room); for (const m of room.members.values()) send(m.ws, info); }

function roomList() {
  return {
    t: 'rooms',
    list: [...rooms.values()].map((r) => ({ code: r.code, n: r.members.size, max: MAX_PLAYERS, state: r.state, host: (r.members.get(r.host) || {}).name || '?' })),
  };
}
function broadcastRoomList() {
  const msg = JSON.stringify(roomList());
  for (const ws of wss.clients) if (!ws.client.room && ws.readyState === 1) ws.send(msg);
}

function freeColor(room) {
  const used = new Set([...room.members.values()].map((m) => m.ci));
  for (let i = 0; i < Sim.C.COLORS.length; i++) if (!used.has(i)) return i;
  return 0;
}

function joinRoom(client, room) {
  if (room.members.size >= MAX_PLAYERS) return send(client.ws, { t: 'error', msg: 'Raum ist voll.' });
  client.room = room;
  client.ready = false;
  client.ci = freeColor(room);
  room.members.set(client.id, client);
  if (room.state === 'game') room.game.addPlayer(client.id, client.name, client.ci); // drop-in
  broadcastRoom(room);
  broadcastRoomList();
}

function leaveRoom(client) {
  const room = client.room;
  if (!room) return;
  room.members.delete(client.id);
  if (room.game) room.game.removePlayer(client.id);
  client.room = null;
  if (room.members.size === 0) {
    stopGame(room);
    rooms.delete(room.code);
  } else {
    if (room.host === client.id) room.host = room.members.keys().next().value;
    broadcastRoom(room);
  }
  broadcastRoomList();
}

function startGame(room) {
  room.state = 'game';
  room.game = new Sim.Game();
  for (const m of room.members.values()) { m.ready = false; room.game.addPlayer(m.id, m.name, m.ci); }
  room.loop = setInterval(() => {
    room.game.step(Sim.C.TICK);
    const snap = JSON.stringify({ t: 'snap', s: room.game.snapshot() });
    for (const m of room.members.values()) if (m.ws.readyState === 1) m.ws.send(snap);
  }, Sim.C.TICK * 1000);
  broadcastRoom(room);
  broadcastRoomList();
}

function stopGame(room) {
  if (room.loop) clearInterval(room.loop);
  room.loop = null;
  room.game = null;
  room.state = 'lobby';
}

// ------------------------------------------------------------ protocol
wss.on('connection', (ws) => {
  const client = { id: nextClientId++, ws, name: 'Survivor', room: null, ready: false, ci: 0 };
  ws.client = client;
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  send(ws, { t: 'hello', id: client.id });
  send(ws, roomList());

  ws.on('message', (raw) => {
    if (raw.length > 2048) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const room = client.room;
    switch (msg.t) {
      case 'name':
        client.name = String(msg.name || '').trim().slice(0, 14) || 'Survivor';
        if (room) broadcastRoom(room);
        break;
      case 'create': {
        if (room) leaveRoom(client);
        if (msg.name) client.name = String(msg.name).trim().slice(0, 14) || client.name;
        const r = { code: makeCode(), members: new Map(), host: client.id, state: 'lobby', game: null, loop: null };
        rooms.set(r.code, r);
        joinRoom(client, r);
        break;
      }
      case 'join': {
        const r = rooms.get(String(msg.code || '').toUpperCase().trim());
        if (!r) return send(ws, { t: 'error', msg: 'Raum nicht gefunden.' });
        if (room === r) return;
        if (room) leaveRoom(client);
        if (msg.name) client.name = String(msg.name).trim().slice(0, 14) || client.name;
        joinRoom(client, r);
        break;
      }
      case 'leave':
        leaveRoom(client);
        send(ws, roomList());
        break;
      case 'ready':
        if (!room || room.state !== 'lobby') return;
        client.ready = !!msg.v;
        broadcastRoom(room);
        break;
      case 'start':
        if (!room || room.host !== client.id || room.state !== 'lobby') return;
        startGame(room);
        break;
      case 'end':
        if (!room || room.host !== client.id || room.state !== 'game') return;
        stopGame(room);
        broadcastRoom(room);
        broadcastRoomList();
        break;
      case 'in':
        if (room && room.game) room.game.pushInput(client.id, msg);
        break;
      case 'ping':
        send(ws, { t: 'pong', c: msg.c });
        break;
    }
  });

  ws.on('close', () => leaveRoom(client));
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
