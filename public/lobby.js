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
  const GRACE_MS = 20000; // a dropped player's seat is kept this long for a reconnect
  const VIEW_R = 1150;
  const SNAP_HZ = 15; // snapshots per second sent to players (the simulation itself runs at 30 Hz) // zombies farther than this from a player are not sent to them (view ≈ 880 units wide)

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
      this.snapHz = opts.snapHz || SNAP_HZ;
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
      // same device again (connection dropped, page reloaded): take over the old seat instead of
      // adding a second player – keeps id, color, lives and level, the stale connection is dropped
      if (m.cid) for (const o of this.members.values()) {
        if (o === m || o.cid !== m.cid) continue;
        this.members.delete(o.id);
        o.room = null;
        if (o.graceT) { clearTimeout(o.graceT); o.graceT = null; }
        m.id = o.id; m.ci = o.ci; m.ready = o.ready; m.room = this;
        this.members.set(m.id, m);
        if (this.game) { const gp = this.game.players.get(m.id); if (gp) { gp.name = m.name; gp.inputs.length = 0; } else this.game.addPlayer(m.id, m.name, m.ci); }
        m.send({ t: 'hello', id: m.id });
        if (o.kick) try { o.kick(); } catch (e) { /* already gone */ }
        this.broadcast();
        this.onChange();
        return true;
      }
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
      if (this.members.get(m.id) !== m) return; // a stale connection whose seat was taken over
      this.members.delete(m.id);
      if (m.graceT) { clearTimeout(m.graceT); m.graceT = null; }
      if (this.game) this.game.removePlayer(m.id);
      m.room = null;
      if (this.members.size === 0) { this.stop(); this.onEmpty(); }
      else {
        if (this.host === m.id) this.host = this.members.keys().next().value;
        this.broadcast();
      }
      this.onChange();
    }

    // connection lost (not left on purpose): during a round the seat stays for GRACE_MS so the
    // same device can take it over again (join with the same cid) – then the player keeps lives,
    // level and cards. Without a device id, or in the lobby, the member leaves at once.
    drop(m, graceMs) {
      if (this.members.get(m.id) !== m) return;
      if (!this.game || !m.cid) return this.leave(m);
      m.send = () => {};
      m.kick = null;
      m.graceT = setTimeout(() => { m.graceT = null; this.leave(m); }, graceMs || GRACE_MS);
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
      this.roundT = 0;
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
      const t0 = Date.now();
      this.game.step(Sim.C.TICK);
      this.tickN = (this.tickN || 0) + 1;
      // send only snapHz times a second (events pile up in between and go out with the next one)
      const per = 30 / this.snapHz;
      this.roundT = (this.roundT || 0) + 1;
      if (this.roundT > 1 && Math.floor(this.tickN / per) === Math.floor((this.tickN - 1) / per) && !this.game.over) return this.measure(t0);
      // one shared snapshot + each player's private part (card offer, imposter role);
      // zombies are culled per player to what they can see (the biggest part of a snapshot)
      const s = this.game.snapshot();
      s.k = this.tickN;
      for (const m of this.members.values()) m.send({ t: 'snap', s: this.view(s, m.id), me: this.game.privateOf(m.id) });
      this.measure(t0);
      // overrun → show results for a moment, then everybody goes back to the lobby
      if (this.game.finished() && !this.endT) {
        this.endT = setTimeout(() => { this.endT = null; if (this.state === 'game') { this.stop(); this.broadcast(); this.onChange(); } }, RESULTS_MS);
      }
    }

    // the snapshot as one player needs it: only zombies near them (bosses always);
    // spectators and the helicopter ride get everything (their camera wanders)
    view(s, id) {
      const p = this.game.players.get(id);
      if (!p || p.dead || p.evac || this.game.over || (s.g && s.g.st === 2 && s.g.ph >= 2)) return s;
      const R2 = VIEW_R * VIEW_R, z = s.z.filter((q) => q[5] === 7 || (q[1] - p.x) ** 2 + (q[2] - p.y) ** 2 < R2);
      return z.length === s.z.length ? s : Object.assign({}, s, { z });
    }

    // server health: how evenly the loop really ticks (timer jitter) and how long a tick takes
    measure(t0) {
      const now = Date.now(), st = this.perf || (this.perf = { n: 0, gapMax: 0, gapSum: 0, late: 0, cpuMax: 0, cpuSum: 0, last: 0 });
      if (st.last) { const gap = now - st.last; st.gapSum += gap; if (gap > st.gapMax) st.gapMax = gap; if (gap > 50) st.late++; }
      const cpu = now - t0; st.cpuSum += cpu; if (cpu > st.cpuMax) st.cpuMax = cpu;
      st.n++; st.last = now;
    }
    perfInfo() {
      const st = this.perf; if (!st || st.n < 2) return null;
      return { ticks: st.n, gapAvg: +(st.gapSum / (st.n - 1)).toFixed(1), gapMax: st.gapMax, late: st.late, cpuAvg: +(st.cpuSum / st.n).toFixed(2), cpuMax: st.cpuMax };
    }

    stop() {
      for (const m of [...this.members.values()]) if (m.graceT) { clearTimeout(m.graceT); m.graceT = null; this.members.delete(m.id); m.room = null; }
      if (this.members.size && !this.members.has(this.host)) this.host = this.members.keys().next().value;
      if (this.stats) { this.stats.finish(this.members.size ? 'quit' : 'empty'); this.stats = null; }
      if (this.loop) clearInterval(this.loop);
      if (this.endT) clearTimeout(this.endT);
      this.loop = null; this.endT = null; this.game = null; this.state = 'lobby'; this.lastPerf = this.perfInfo() || this.lastPerf; this.perf = null;
    }
  }

  return { Room, makeCode, MAX_PLAYERS, RESULTS_MS, VIEW_R, GRACE_MS, SNAP_HZ };
});
