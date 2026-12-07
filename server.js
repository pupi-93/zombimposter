// ZOMBIMPOSTER – Node server: static files + WebSocket lobby/game server
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { createHub } = require('./server/hub.js');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
// round statistics (public/stats.js) → data/stats.jsonl, served at /stats like the Cloudflare server
const STATS_FILE = path.join(__dirname, 'data', 'stats.jsonl');
function saveRound(s) {
  try { fs.mkdirSync(path.dirname(STATS_FILE), { recursive: true }); fs.appendFileSync(STATS_FILE, JSON.stringify(s) + '\n'); } catch (e) { console.warn('stats:', e.message); }
}
function readRounds() {
  try { return fs.readFileSync(STATS_FILE, 'utf8').split('\n').filter(Boolean).slice(-20000).reverse(); } catch (e) { return []; }
}
const hub = createHub({ host: 'server', onStats: saveRound, snapHz: Number(process.env.SNAP_HZ) || undefined });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type' };

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (url === '/healthz') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: true, ...hub.stats() })); }
  if (url === '/stats') {
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 200000) req.destroy(); });
      req.on('end', () => {
        let s; try { s = JSON.parse(body); } catch { res.writeHead(400, CORS); return res.end('bad json'); }
        if (!s || typeof s.v !== 'number' || typeof s.dur !== 'number') { res.writeHead(400, CORS); return res.end('bad round'); }
        s.host = s.host === 'solo' ? 'solo' : 'p2p';
        saveRound(s); res.writeHead(200, CORS); res.end('ok');
      });
      return;
    }
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end('{"rounds":[' + readRounds().join(',') + ']}');
  }
  if (url === '/') url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  const conn = hub.connect((msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }, () => ws.terminate());
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  ws.on('message', (raw) => {
    if (raw.length > 2048) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    conn.message(msg);
  });
  ws.on('close', () => conn.close());
});

// drop dead connections (silent clients → hub.sweep, broken TCP → ping/pong)
setInterval(() => hub.sweep(15000), 5000);
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 10000);

server.listen(PORT, '0.0.0.0', () => console.log(`ZOMBIMPOSTER läuft auf http://localhost:${PORT}`));
