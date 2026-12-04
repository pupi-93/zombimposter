// ZOMBIMPOSTER – Cloudflare Worker + Durable Object game server.
// One Durable Object ("global") holds the lobby and all rooms, so the room list and
// the protocol are exactly the same as with the Node server.
import hubModule from '../server/hub.js';

const { createHub } = hubModule;

export class GameHub {
  constructor(state, env) {
    this.state = state;
    this.hub = createHub();
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/healthz') return Response.json({ ok: true, ...this.hub.stats() });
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
