// ZOMBIMPOSTER – Cloudflare Worker + Durable Object game server.
// One Durable Object holds the lobby and all rooms, so the room list and the protocol are
// exactly the same as with the Node server. The game object is pinned to Western Europe
// (players are in Germany); round statistics stay in the older "global" object.
import hubModule from '../server/hub.js';
import lobbyModule from '../public/lobby.js';

const { createHub } = hubModule;
const GAME_DO = 'eu-1', STATS_DO = 'global';
const MAX_BODY = 200000, MAX_ROUNDS = 20000;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };

export class GameHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS rounds (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, host TEXT, data TEXT)');
    this.hub = createHub({ host: 'server', onStats: (s) => this.forwardRound(s) });
    this.sweepT = null;
  }

  // rounds played here are stored in the stats object (one table for all rounds)
  forwardRound(s) {
    try {
      const stub = this.env.HUB.get(this.env.HUB.idFromName(STATS_DO));
      this.state.waitUntil(stub.fetch('https://internal/stats-internal', { method: 'POST', body: JSON.stringify(s) }).catch(() => this.saveRound(s)));
    } catch (e) { this.saveRound(s); }
  }

  // where this object really runs (Cloudflare data center code, e.g. FRA, AMS, IAD)
  async colo() {
    if (this.coloName) return this.coloName;
    try {
      const t = await (await fetch('https://www.cloudflare.com/cdn-cgi/trace')).text();
      this.coloName = (t.match(/colo=(\w+)/) || [])[1] || '?';
    } catch (e) { this.coloName = '?'; }
    return this.coloName;
  }

  // load test inside the server: a room with N bot players runs for a few seconds,
  // measures timer jitter, tick cost and snapshot size (GET /bench?n=3&s=10)
  async bench(url) {
    const n = Math.min(6, Math.max(1, Number(url.searchParams.get('n')) || 3)), secs = Math.min(30, Math.max(2, Number(url.searchParams.get('s')) || 10));
    const { Room } = lobbyModule;
    const room = new Room('BNCH', {});
    const bytes = [];
    const bots = Array.from({ length: n }, (_, i) => ({ id: 9000 + i, name: 'Bot' + i, send: (m) => { if (m.t === 'snap') bytes.push(JSON.stringify(m).length); } }));
    bots.forEach((b) => room.join(b));
    room.start();
    let seq = 0;
    const g = room.game;
    for (const b of bots) { const p = g.players.get(b.id); if (p) p.inv = 1e9; } // bots never die: keeps the load up
    const drive = setInterval(() => {
      for (const b of bots) { const a = Date.now() / 900 + b.id; room.handle(b, { t: 'in', mx: Math.cos(a / 3), my: Math.sin(a / 4), ax: Math.cos(a), ay: Math.sin(a), fire: seq % 3 === 0, pick: 1, seq: ++seq }); }
    }, 1000 / 30);
    await new Promise((r) => setTimeout(r, secs * 1000));
    clearInterval(drive);
    const perf = room.perfInfo(), zombies = g.zombies.length;
    room.stop();
    bytes.sort((a, b) => a - b);
    return Response.json({ colo: await this.colo(), bots: n, secs, zombies, perf, snapBytes: { p50: bytes[bytes.length >> 1], p95: bytes[Math.floor(bytes.length * 0.95)], max: bytes[bytes.length - 1] }, kbitPerPlayer: Math.round(bytes.reduce((a, b) => a + b, 0) * 8 / 1000 / secs / n) }, { headers: CORS });
  }

  // round statistics (public/stats.js): one row per round, oldest dropped beyond MAX_ROUNDS
  saveRound(s) {
    try {
      const data = JSON.stringify(s);
      if (data.length > MAX_BODY) return;
      this.sql.exec('INSERT INTO rounds (at, host, data) VALUES (?, ?, ?)', Date.now(), String(s.host || '?').slice(0, 12), data);
      this.sql.exec('DELETE FROM rounds WHERE id <= (SELECT MAX(id) FROM rounds) - ?', MAX_ROUNDS);
    } catch (e) { /* stats must never break the game */ }
  }

  async stats(request, url) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method === 'POST') {
      const body = await request.text();
      if (body.length > MAX_BODY) return new Response('too big', { status: 413, headers: CORS });
      let s;
      try { s = JSON.parse(body); } catch (e) { return new Response('bad json', { status: 400, headers: CORS }); }
      if (!s || typeof s !== 'object' || typeof s.v !== 'number' || typeof s.dur !== 'number') return new Response('bad round', { status: 400, headers: CORS });
      s.host = s.host === 'solo' ? 'solo' : 'p2p'; // rounds run on this server are saved directly, never posted
      this.saveRound(s);
      return new Response('ok', { headers: CORS });
    }
    // GET /stats?since=<ms>&limit=<n> → newest rounds first
    const since = Number(url.searchParams.get('since')) || 0;
    const limit = Math.min(MAX_ROUNDS, Number(url.searchParams.get('limit')) || 3000);
    const rows = this.sql.exec('SELECT data FROM rounds WHERE at >= ? ORDER BY id DESC LIMIT ?', since, limit).toArray();
    const body = '{"rounds":[' + rows.map((r) => r.data).join(',') + ']}';
    return new Response(body, { headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return Response.json({ ok: true, colo: await this.colo(), ...this.hub.stats() }, { headers: CORS });
    if (url.pathname === '/stats') return this.stats(request, url);
    if (url.pathname === '/stats-internal' && request.method === 'POST') { try { this.saveRound(JSON.parse(await request.text())); } catch (e) { /* ignore */ } return new Response('ok'); }
    if (url.pathname === '/bench') return this.bench(url);
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('ZOMBIMPOSTER game server', { headers: { 'content-type': 'text/plain' } });

    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const conn = this.hub.connect((msg) => { try { server.send(JSON.stringify(msg)); } catch (e) { /* socket gone */ } }, () => { try { server.close(4000, 'idle'); } catch (e) { /* gone */ } });
    // silent connections (lost signal) are dropped after 15 s, otherwise they stay in the game as ghosts
    if (!this.sweepT) this.sweepT = setInterval(() => { this.hub.sweep(15000); if (!this.hub.stats().players) { clearInterval(this.sweepT); this.sweepT = null; } }, 5000);
    server.addEventListener('message', (e) => {
      if (typeof e.data !== 'string' || e.data.length > 2048) return;
      let msg;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      conn.message(msg);
    });
    let closed = false;
    const close = () => { if (!closed) { closed = true; conn.close(); } };
    server.addEventListener('close', close);
    server.addEventListener('error', close);
    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const name = path === '/stats' || path === '/stats-internal' ? STATS_DO : GAME_DO;
    // locationHint only matters when the object is created the first time: then it lands in Western Europe
    const stub = env.HUB.get(env.HUB.idFromName(name), name === GAME_DO ? { locationHint: 'weur' } : undefined);
    return stub.fetch(request);
  },
};
