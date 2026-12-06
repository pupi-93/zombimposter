// ZOMBIMPOSTER – Cloudflare Worker + Durable Object game server.
// One Durable Object ("global") holds the lobby and all rooms, so the room list and
// the protocol are exactly the same as with the Node server.
import hubModule from '../server/hub.js';

const { createHub } = hubModule;
const MAX_BODY = 200000, MAX_ROUNDS = 20000;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };

export class GameHub {
  constructor(state, env) {
    this.state = state;
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS rounds (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, host TEXT, data TEXT)');
    this.hub = createHub({ host: 'server', onStats: (s) => this.saveRound(s) });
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
    if (url.pathname === '/healthz') return Response.json({ ok: true, ...this.hub.stats() });
    if (url.pathname === '/stats') return this.stats(request, url);
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('ZOMBIMPOSTER game server', { headers: { 'content-type': 'text/plain' } });

    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    const conn = this.hub.connect((msg) => { try { server.send(JSON.stringify(msg)); } catch (e) { /* socket gone */ } });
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
    const stub = env.HUB.get(env.HUB.idFromName('global'));
    return stub.fetch(request);
  },
};
