/*
 * ZOMBIMPOSTER – one game room (lobby + authoritative game loop).
 * Shared by the Node server (WebSocket) and the browser host (peer-to-peer).
 * A member is any object { id, name, ready, ci, send(msg) }.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'), require('./stats.js'));
  else root.ZLobby = factory(root.ZSim, root.ZStats);
})(typeof self !== 'undefined' ? self : this, function (Sim, Stats) {
  'use strict';
  const MAX_PLAYERS = 6;
  const RESULTS_MS = 12000; // results screen before returning to the lobby

  function makeCode(taken) {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let c;
    do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (taken && taken(c));
    return c;
  }

  class Room {
    constructor(code, opts) {
      opts = opts || {};
      this.code = code;
      this.members = new Map();
      this.host = null;
      this.state = 'lobby';
      this.game = null;
      this.loop = null;
      this.onChange = opts.onChange || (() => {});
      this.onEmpty = opts.onEmpty || (() => {});
      this.onStats = opts.onStats || null; // round summary (stats.js) → storage
      this.statsMeta = opts.statsMeta || {};
      this.flags = Sim.DEFAULT_FLAGS; // feature switches, set by the host in the options menu
      this.level = Sim.DEFAULT_LEVEL; // difficulty, also the host's choice
    }

    info() {
      return {
        t: 'room', code: this.code, state: this.state, host: this.host, f: this.flags, lv: this.level,
        players: [...this.members.values()].map((m) => ({ id: m.id, name: m.name, ready: m.ready, ci: m.ci })),
      };
    }
    summary() {
      return { code: this.code, lv: this.level, n: this.members.size, max: MAX_PLAYERS, state: this.state, host: (this.members.get(this.host) || {}).name || '?' };
    }
    broadcast() { const info = this.info(); for (const m of this.members.values()) m.send(info); }

    freeColor() {
      const used = new Set([...this.members.values()].map((m) => m.ci));
      for (let i = 0; i < Sim.C.COLORS.length; i++) if (!used.has(i)) return i;
      return 0;
    }

    join(m) {
      if (this.members.size >= MAX_PLAYERS) { m.send({ t: 'error', msg: 'Raum ist voll.' }); return false; }
      m.room = this; m.ready = false; m.ci = this.freeColor();
      this.members.set(m.id, m);
      if (this.host == null) this.host = m.id;
      if (this.game) this.game.addPlayer(m.id, m.name, m.ci); // drop-in
      this.broadcast();
      this.onChange();
      return true;
    }

    leave(m) {
      if (!this.members.has(m.id)) return;
      this.members.delete(m.id);
      if (this.game) this.game.removePlayer(m.id);
      m.room = null;
      if (this.members.size === 0) { this.stop(); this.onEmpty(); }
      else {
        if (this.host === m.id) this.host = this.members.keys().next().value;
        this.broadcast();
      }
      this.onChange();
    }

    // messages a member sends while inside the room
    handle(m, msg) {
      switch (msg.t) {
        case 'name':
          m.name = String(msg.name || '').trim().slice(0, 14) || 'Survivor';
          this.broadcast();
          break;
        case 'ready':
          if (this.state !== 'lobby') return;
          m.ready = !!msg.v;
          this.broadcast();
          break;
        case 'opts':
          if (this.host !== m.id || this.state !== 'lobby') return;
          if (msg.f != null) this.flags = (msg.f >>> 0) & Sim.ALL_FLAGS;
          if (Sim.LEVELS[msg.lv]) this.level = msg.lv | 0;
          this.broadcast();
          break;
        case 'start':
          if (this.host === m.id && this.state === 'lobby') this.start();
          break;
        case 'end':
          if (this.host === m.id && this.state === 'game') { this.stop(); this.broadcast(); this.onChange(); }
          break;
        case 'vote':
          if (this.game) this.game.castVote(m.id, msg.id | 0);
          break;
        case 'in':
          if (this.game) this.game.pushInput(m.id, msg);
          break;
        case 'ping':
          m.send({ t: 'pong', c: msg.c });
          break;
      }
    }

    start() {
      this.state = 'game';
      // a new city every round (unless the host wants the same one)
      const seed = this.flags & Sim.FLAGS.RANDOM ? 1 + Math.floor(Math.random() * 2147483646) : Sim.DEFAULT_SEED;
      this.game = new Sim.Game({ seed, flags: this.flags, level: this.level });
      this.stats = Stats && this.onStats ? Stats.attach(this.game, Object.assign({}, this.statsMeta, { onDone: this.onStats })) : null;
      for (const m of this.members.values()) { m.ready = false; this.game.addPlayer(m.id, m.name, m.ci); }
      // imposter mode: one secret imposter, only with enough players (drop-ins never become one)
      if (this.flags & Sim.FLAGS.IMPOSTER && this.members.size >= Sim.IMPOSTER_MIN) {
        const ids = [...this.members.keys()];
        this.game.setImposter(ids[Math.floor(Math.random() * ids.length)]);
      }
      this.loop = setInterval(() => this.tick(), Sim.C.TICK * 1000);
      this.broadcast();
      this.onChange();
    }

    tick() {
      if (!this.game) return;
      this.game.step(Sim.C.TICK);
      // one shared snapshot + each player's private part (card offer, imposter role)
      const s = this.game.snapshot();
      for (const m of this.members.values()) m.send({ t: 'snap', s, me: this.game.privateOf(m.id) });
      // overrun → show results for a moment, then everybody goes back to the lobby
      if (this.game.finished() && !this.endT) {
        this.endT = setTimeout(() => { this.endT = null; if (this.state === 'game') { this.stop(); this.broadcast(); this.onChange(); } }, RESULTS_MS);
      }
    }

    stop() {
      if (this.stats) { this.stats.finish(this.members.size ? 'quit' : 'empty'); this.stats = null; }
      if (this.loop) clearInterval(this.loop);
      if (this.endT) clearTimeout(this.endT);
      this.loop = null; this.endT = null; this.game = null; this.state = 'lobby';
    }
  }

  return { Room, makeCode, MAX_PLAYERS, RESULTS_MS };
});
