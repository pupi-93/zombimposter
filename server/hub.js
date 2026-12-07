// ZOMBIMPOSTER – lobby hub: room list + message protocol, independent of the transport.
// Used by the Node server (ws) and the Cloudflare Worker (Durable Object).
const { Room, makeCode } = require('../public/lobby.js');

function createHub(opts) {
  opts = opts || {};
  const rooms = new Map(); // code -> Room
  const clients = new Set();
  let nextId = 1;

  const roomList = () => ({ t: 'rooms', list: [...rooms.values()].map((r) => r.summary()) });
  const broadcastList = () => { const list = roomList(); for (const c of clients) if (!c.room) c.send(list); };
  const setName = (c, name) => { if (name) c.name = String(name).trim().slice(0, 14) || c.name; };
  // device id (random, kept by the browser tab): a reconnect takes over its old seat (lobby.js join)
  const setCid = (c, cid) => { if (typeof cid === 'string' && cid.length >= 8) c.cid = cid.slice(0, 40); };

  function newRoom() {
    const code = makeCode((c) => rooms.has(c));
    const room = new Room(code, { onChange: broadcastList, onEmpty: () => rooms.delete(code), onStats: opts.onStats, snapHz: opts.snapHz, statsMeta: { host: opts.host || 'server' } });
    rooms.set(code, room);
    return room;
  }

  // send(msg) delivers one message object to this client, kick() closes its connection
  function connect(send, kick) {
    const c = { id: nextId++, name: 'Survivor', room: null, ready: false, ci: 0, send, kick, seen: Date.now() };
    clients.add(c);
    send({ t: 'hello', id: c.id });
    send(roomList());
    return {
      client: c,
      message(msg) {
        if (!msg || typeof msg !== 'object') return;
        c.seen = Date.now();
        const room = c.room;
        switch (msg.t) {
          case 'ping': // heartbeat + round-trip time, also outside a room
            c.send({ t: 'pong', c: msg.c });
            break;
          case 'create':
            if (room) room.leave(c);
            setName(c, msg.name);
            setCid(c, msg.cid);
            newRoom().join(c);
            break;
          case 'join': {
            const r = rooms.get(String(msg.code || '').toUpperCase().trim());
            if (!r) return c.send({ t: 'error', msg: 'Raum nicht gefunden.', code: 'noroom' });
            if (room === r) return;
            if (room) room.leave(c);
            setName(c, msg.name);
            setCid(c, msg.cid);
            r.join(c);
            break;
          }
          case 'leave':
            if (room) room.leave(c);
            c.send(roomList());
            break;
          case 'name':
            setName(c, msg.name);
            if (room) room.handle(c, msg);
            break;
          default:
            if (room) room.handle(c, msg);
        }
      },
      close() {
        clients.delete(c);
        if (c.room) c.room.drop(c); // keeps the seat a moment for a reconnect
      },
    };
  }

  // drop connections that went silent (phone lost signal, tab killed): clients send something at
  // least every few seconds, a dead TCP connection would otherwise leave a ghost player behind
  function sweep(maxIdle) {
    const now = Date.now();
    for (const c of clients) if (now - c.seen > (maxIdle || 15000)) {
      clients.delete(c);
      const kick = c.kick;
      if (c.room) c.room.drop(c, 8000); // silent for 15 s already: a shorter last chance
      if (kick) try { kick(); } catch (e) { /* gone */ }
    }
  }

  const stats = () => ({
    rooms: rooms.size, players: clients.size,
    games: [...rooms.values()].filter((r) => r.game || r.lastPerf).map((r) => ({ code: r.code, n: r.members.size, state: r.state, perf: r.perfInfo() || r.lastPerf })),
  });
  return { connect, sweep, stats, rooms };
}

module.exports = { createHub };
