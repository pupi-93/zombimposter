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

  function newRoom() {
    const code = makeCode((c) => rooms.has(c));
    const room = new Room(code, { onChange: broadcastList, onEmpty: () => rooms.delete(code), onStats: opts.onStats, statsMeta: { host: opts.host || 'server' } });
    rooms.set(code, room);
    return room;
  }

  // send(msg) delivers one message object to this client
  function connect(send) {
    const c = { id: nextId++, name: 'Survivor', room: null, ready: false, ci: 0, send };
    clients.add(c);
    send({ t: 'hello', id: c.id });
    send(roomList());
    return {
      client: c,
      message(msg) {
        if (!msg || typeof msg !== 'object') return;
        const room = c.room;
        switch (msg.t) {
          case 'create':
            if (room) room.leave(c);
            setName(c, msg.name);
            newRoom().join(c);
            break;
          case 'join': {
            const r = rooms.get(String(msg.code || '').toUpperCase().trim());
            if (!r) return c.send({ t: 'error', msg: 'Raum nicht gefunden.' });
            if (room === r) return;
            if (room) room.leave(c);
            setName(c, msg.name);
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
        if (c.room) c.room.leave(c);
      },
    };
  }

  return { connect, stats: () => ({ rooms: rooms.size, players: clients.size }) };
}

module.exports = { createHub };
