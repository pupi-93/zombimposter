/*
 * ZOMBIMPOSTER – round statistics.
 * Hooks into a running Sim.Game (wherever it runs: Cloudflare server, P2P host, solo) and builds one
 * JSON summary per round: kills and damage per weapon, card offers and picks, every time a player
 * goes down (cause, weapon state, level, crowd around them …), exposure time per state so death
 * *rates* can be compared, and a timeline of the pressure. No names, no ids that leave the round.
 * The summary goes to the server (/stats) and into localStorage; stats.html shows the results.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'));
  else root.ZStats = factory(root.ZSim);
})(typeof self !== 'undefined' ? self : this, function (Sim) {
  'use strict';
  const VERSION = 1;
  const BUCKET = 15; // seconds of game time per timeline row
  const POST_SHORT = 15, POST_LONG = 60; // "shortly after a weapon": windows for the death-rate comparison
  const NEAR_R = 260; // zombies this close count as "on you"
  const LOW_HP = 0.25;

  const inc = (o, k, n) => { o[k] = (o[k] || 0) + (n == null ? 1 : n); };
  const r1 = (x) => Math.round(x * 10) / 10;
  const cardId = (ci) => (Sim.CARDS[ci] ? Sim.CARDS[ci].id : '?' + ci);
  const wpnId = (w) => (Sim.WEAPONS[w] ? Sim.WEAPONS[w].id : null);

  // weapon state of a player right now: what the death-rate comparison is keyed on
  function wpnState(p, ps, now) {
    if (p.wpn >= 0) return 'wpn';
    if (ps.wpnEnd != null && now - ps.wpnEnd < POST_SHORT) return 'post15';
    if (ps.wpnEnd != null && now - ps.wpnEnd < POST_LONG) return 'post60';
    if (p.weapon >= 0) return 'slot';
    return 'none';
  }

  class Collector {
    constructor(game, meta) {
      this.g = game;
      this.meta = meta || {};
      this.done = null;
      this.t0 = Date.now();
      this.slots = new Map(); // player id → anonymous slot
      this.ps = new Map(); // per-player running state
      this.paused = 0; // seconds frozen in the card picker
      this.s = {
        kills: {}, killsKind: {}, dmg: {}, shots: {}, crits: {}, hurt: {}, hurtKind: {},
        ev: {}, offer: {}, pick: {}, auto: {}, pickPos: [0, 0, 0],
        wGot: {}, wUsed: {}, wKills: {}, wWasted: {}, wUses: [],
        downs: [], deaths: 0, revives: 0, bleed: 0, picks: [],
        expo: {}, expoDowns: {}, expoWave: {}, downsWave: {}, expoLvl: {}, downsLvl: {},
        tl: [], firstHurt: null, firstDown: null, zMax: 0, stageT: [0, 0, 0], maxPlayers: 0,
      };
      this.bucket = null;
      game.tracker = (e) => this.onEvent(e);
      const step = game.step.bind(game);
      game.step = (dt) => { step(dt); this.tick(dt || Sim.C.TICK); };
    }

    slot(id) {
      if (!this.slots.has(id)) this.slots.set(id, this.slots.size);
      return this.slots.get(id);
    }
    pstate(id) {
      let ps = this.ps.get(id);
      if (!ps) {
        ps = { slot: this.slot(id), kills: 0, downs: 0, deaths: 0, hurt: 0, healed: 0, shots: 0, dmg: 0, revives: 0, lives: 0, med: 0, crates: 0, lowT: 0, minHp: 1, wpnEnd: null, use: null, downAt: null, cards: 0, alive: 0 };
        this.ps.set(id, ps);
      }
      return ps;
    }

    onEvent(e) {
      if (this.done) return;
      const g = this.g, s = this.s, now = g.time;
      inc(s.ev, e.t);
      switch (e.t) {
        case 'zdmg': inc(s.dmg, e.s, r1(e.n)); if (this.g.players.has(e.by)) this.pstate(e.by).dmg += e.n; break;
        case 'crit': inc(s.crits, e.s || '?'); break;
        case 'zdie': {
          inc(s.kills, e.s || '?'); inc(s.killsKind, (Sim.KINDS[e.k] || {}).name || e.k);
          const p = g.players.get(e.by);
          if (p) {
            const ps = this.pstate(e.by); ps.kills++;
            if (ps.use && p.wpn >= 0) ps.use.kills++;
          }
          if (this.bucket) this.bucket.k++;
          break;
        }
        case 'shot': {
          const p = g.players.get(e.id);
          if (!p) { inc(s.shots, 'mg'); break; }
          inc(s.shots, e.w != null ? wpnId(e.w) : 'pistol');
          this.pstate(e.id).shots++;
          break;
        }
        case 'pdmg': {
          inc(s.hurt, e.s, e.n);
          const kind = /^z\d$/.test(e.s) ? (Sim.KINDS[+e.s[1]] || {}).name : e.s;
          inc(s.hurtKind, kind, e.n);
          this.pstate(e.id).hurt += e.n;
          if (s.firstHurt == null) s.firstHurt = r1(now);
          if (this.bucket) this.bucket.h += e.n;
          break;
        }
        case 'pdown': {
          const p = g.players.get(e.id); if (!p) break;
          const ps = this.pstate(e.id), st = wpnState(p, ps, now);
          ps.downs++; inc(s.expoDowns, st);
          const wave = g.stage === 0 ? g.wave : 'st' + g.stage;
          inc(s.downsWave, wave); inc(s.downsLvl, Math.min(g.lvl, 20));
          let near = 0; for (const z of g.zombies) if (Math.hypot(z.x - p.x, z.y - p.y) < NEAR_R) near++;
          let mate = null;
          for (const q of g.players.values()) if (q !== p && !q.dead && !q.down) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (mate == null || d < mate) mate = d; }
          const kind = /^z\d$/.test(e.s) ? (Sim.KINDS[+e.s[1]] || {}).name : e.s;
          const rec = {
            t: r1(now), st: g.stage, wave, p: ps.slot, cause: kind || '?', state: st,
            wpn: p.wpn >= 0 ? wpnId(p.wpn) : null, slotW: p.weapon >= 0 ? wpnId(p.weapon) : null,
            sinceWpn: ps.wpnEnd != null ? r1(now - ps.wpnEnd) : null,
            lvl: g.lvl, cards: p.cards.reduce((a, b) => a + b, 0), maxHp: p.maxHp, lives: p.lives,
            near, mate: mate == null ? null : Math.round(mate), inside: Sim.interiorAt && Sim.interiorAt(p.x, p.y) ? 1 : 0,
            np: g.players.size, out: null, downT: null,
          };
          s.downs.push(rec); ps.downAt = rec;
          if (s.firstDown == null) s.firstDown = r1(now);
          if (this.bucket) this.bucket.d++;
          break;
        }
        case 'revive': {
          s.revives++;
          const ps = this.pstate(e.id);
          if (ps.downAt) { ps.downAt.out = 'revive'; ps.downAt.downT = r1(now - ps.downAt.t); ps.downAt = null; }
          if (e.by && g.players.has(e.by)) this.pstate(e.by).revives++;
          break;
        }
        case 'pdie': {
          s.deaths++; s.bleed++;
          const ps = this.pstate(e.id); ps.deaths++;
          if (ps.downAt) { ps.downAt.out = e.lv > 0 ? 'death' : 'out'; ps.downAt.downT = r1(now - ps.downAt.t); ps.downAt = null; }
          if (this.bucket) this.bucket.x++;
          break;
        }
        case 'offer': break;
        case 'pick': {
          for (const ci of e.o || []) inc(s.offer, cardId(ci));
          const id = cardId(e.c);
          inc(s.pick, id); if (e.auto) inc(s.auto, id);
          const pos = (e.o || []).indexOf(e.c); if (pos >= 0 && pos < 3) s.pickPos[pos]++;
          const ps = this.pstate(e.id);
          if (Sim.CARDS[e.c] && Sim.CARDS[e.c].w == null) ps.cards++;
          s.picks.push({ t: r1(now), p: ps.slot, c: id, o: (e.o || []).map(cardId), a: e.auto ? 1 : 0, l: g.lvl });
          break;
        }
        case 'card': { const c = Sim.CARDS[e.c]; if (c && c.w != null) { s.wGot[wpnId(c.w)] = s.wGot[wpnId(c.w)] || { card: 0, crate: 0 }; s.wGot[wpnId(c.w)].card++; } break; }
        case 'crate': {
          const id = wpnId(e.w); s.wGot[id] = s.wGot[id] || { card: 0, crate: 0 }; s.wGot[id].crate++;
          if (e.old >= 0) inc(s.wWasted, wpnId(e.old) + ':swap');
          this.pstate(e.id).crates++;
          break;
        }
        case 'wpn': {
          const id = wpnId(e.w); inc(s.wUsed, id);
          const ps = this.pstate(e.id);
          ps.use = { w: id, t: r1(now), kills: 0, end: null, why: null, p: ps.slot };
          s.wUses.push(ps.use);
          break;
        }
        case 'wpnend': this.endUse(e.id, 'time'); break;
        case 'life': this.pstate(e.id).lives++; break;
        case 'med': if (!e.fail) this.pstate(e.id).med++; break;
        case 'stage': break;
      }
    }

    endUse(id, why) {
      const ps = this.pstate(id);
      if (!ps.use) return;
      ps.use.end = r1(this.g.time); ps.use.why = why; ps.use.dur = r1(this.g.time - ps.use.t);
      inc(this.s.wKills, ps.use.w, ps.use.kills);
      ps.use = null; ps.wpnEnd = this.g.time;
    }

    tick(dt) {
      if (this.done) return;
      const g = this.g, s = this.s;
      if (g.paused && g.paused()) { this.paused += dt; return; }
      const now = g.time;
      s.stageT[g.stage] = (s.stageT[g.stage] || 0) + dt;
      s.maxPlayers = Math.max(s.maxPlayers, g.players.size);
      if (g.zombies.length > s.zMax) s.zMax = g.zombies.length;
      // timeline bucket
      const bi = Math.floor(now / BUCKET);
      if (!this.bucket || this.bucket.i !== bi) {
        if (this.bucket) this.flushBucket();
        this.bucket = { i: bi, n: 0, z: 0, hp: 0, hpMin: 1, k: 0, d: 0, x: 0, h: 0, near: 0, st: g.stage, w: g.wave, lvl: g.lvl };
      }
      const B = this.bucket; B.n++; B.z += g.zombies.length;
      let hpSum = 0, nStand = 0;
      for (const p of g.players.values()) {
        const ps = this.pstate(p.id);
        // a death ended the weapon early
        if (ps.use && p.wpn < 0) this.endUse(p.id, p.dead || p.down ? 'death' : 'time');
        if (p.dead || p.down) continue;
        ps.alive += dt;
        const f = p.maxHp ? p.hp / p.maxHp : 0;
        hpSum += f; nStand++;
        if (f < ps.minHp) ps.minHp = f;
        if (f < LOW_HP) ps.lowT += dt;
        if (f < B.hpMin) B.hpMin = f;
        inc(s.expo, wpnState(p, ps, now), dt);
        inc(s.expoWave, g.stage === 0 ? g.wave : 'st' + g.stage, dt);
        inc(s.expoLvl, Math.min(g.lvl, 20), dt);
        if ((Math.floor(now * 2) !== Math.floor((now - dt) * 2))) { // twice a second: crowd around the player
          let near = 0; for (const z of g.zombies) if (Math.abs(z.x - p.x) < NEAR_R && Math.abs(z.y - p.y) < NEAR_R) near++;
          B.near += near; B.nn = (B.nn || 0) + 1;
        }
      }
      if (nStand) B.hp += hpSum / nStand;
      if (g.over && !(g.post && g.post.next)) this.finish(g.won ? 'win' : 'overrun'); // the escape goes on in the nest
    }

    flushBucket() {
      const B = this.bucket; if (!B || !B.n) return;
      this.s.tl.push([B.i * BUCKET, Math.round(B.z / B.n), Math.round(B.hp / B.n * 100) / 100, Math.round(B.hpMin * 100) / 100, B.k, B.d, B.x, Math.round(B.h), B.nn ? r1(B.near / B.nn) : 0, B.st, B.w, B.lvl]);
    }

    // end of the round (or the room closed early): build the summary once
    finish(reason) {
      if (this.done) return this.done;
      const g = this.g, s = this.s;
      this.flushBucket();
      for (const [id, ps] of this.ps) {
        if (ps.use) this.endUse(id, 'end');
        if (ps.downAt) { ps.downAt.out = 'end'; ps.downAt = null; }
        const p = g.players.get(id);
        if (p && p.weapon >= 0) inc(s.wWasted, wpnId(p.weapon) + ':unused');
      }
      const fl = g.flags, F = Sim.FLAGS;
      const players = [...this.ps.values()].map((ps) => {
        const p = [...g.players.values()].find((q) => this.slots.get(q.id) === ps.slot);
        return {
          p: ps.slot, k: ps.kills, dn: ps.downs, dd: ps.deaths, hurt: Math.round(ps.hurt), dmg: Math.round(ps.dmg), shots: ps.shots,
          rev: ps.revives, lives: ps.lives, med: ps.med, crates: ps.crates, lowT: r1(ps.lowT), minHp: Math.round(ps.minHp * 100) / 100,
          alive: r1(ps.alive), combo: p ? p.bestCombo : null, maxHp: p ? p.maxHp : null, left: p ? p.lives : null,
          cards: p ? Object.fromEntries(p.cards.map((n, i) => [cardId(i), n]).filter(([, n]) => n)) : null,
        };
      });
      const R = (o) => { const out = {}; for (const k in o) out[k] = r1(o[k]); return out; };
      this.done = {
        v: VERSION, id: Math.random().toString(36).slice(2, 10), at: Date.now(), host: this.meta.host || '?', build: this.meta.build || null,
        mode: fl & F.ESCAPE ? 'escape' : 'classic', flags: fl, seed: g.seed, weather: g.map.weather,
        np: s.maxPlayers, solo: s.maxPlayers <= 1 ? 1 : 0, end: reason, won: g.won ? 1 : 0,
        dur: r1(g.time), real: Math.round((Date.now() - this.t0) / 1000), paused: r1(this.paused),
        stage: g.stage, wave: g.wave, horde: g.horde ? 1 : 0, lvl: g.lvl, zMax: s.zMax,
        stageT: s.stageT.map(r1), firstHurt: s.firstHurt, firstDown: s.firstDown,
        kills: s.kills, killsKind: s.killsKind, dmg: R(s.dmg), shots: s.shots, crits: s.crits,
        hurt: R(s.hurt), hurtKind: R(s.hurtKind),
        offer: s.offer, pick: s.pick, auto: s.auto, pickPos: s.pickPos, picks: s.picks,
        wGot: s.wGot, wUsed: s.wUsed, wKills: s.wKills, wWasted: s.wWasted, wUses: s.wUses,
        downs: s.downs, deaths: s.deaths, revives: s.revives,
        expo: R(s.expo), expoDowns: s.expoDowns, expoWave: R(s.expoWave), downsWave: s.downsWave, expoLvl: R(s.expoLvl), downsLvl: s.downsLvl,
        tl: s.tl, ev: s.ev, players,
      };
      if (this.meta.onDone) try { this.meta.onDone(this.done); } catch (e) { /* never break the game */ }
      return this.done;
    }
  }

  function attach(game, meta) { return new Collector(game, meta); }

  // ---- browser side: keep a local copy and send it to the stats server
  const LS_KEY = 'zi-stats';
  function statsUrl() {
    if (typeof location === 'undefined') return null;
    const q = new URLSearchParams(location.search);
    let base = (q.get('stats') || q.get('server') || (typeof window !== 'undefined' && window.ZI_SERVER) || '').trim();
    if (!base) { if (/^https?:$/.test(location.protocol) && !/github\.io$/.test(location.hostname)) base = location.origin; else return null; }
    return base.replace(/^ws(s?):\/\//, 'http$1://').replace(/\/+$/, '') + '/stats';
  }
  function local() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch (e) { return []; }
  }
  function send(summary) {
    if (!summary || typeof localStorage === 'undefined') return;
    try { const all = local(); all.push(summary); localStorage.setItem(LS_KEY, JSON.stringify(all.slice(-150))); } catch (e) { /* storage full */ }
    const url = statsUrl();
    if (!url) return;
    const body = JSON.stringify(summary);
    try {
      // text/plain: no CORS preflight; sendBeacon survives closing the tab
      if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' }))) return;
      fetch(url, { method: 'POST', body, keepalive: true, headers: { 'content-type': 'text/plain' } }).catch(() => {});
    } catch (e) { /* offline */ }
  }
  function build() {
    if (typeof document === 'undefined') return null;
    const s = document.querySelector('script[src*="sim.js"]');
    const m = s && /[?&]v=([\w-]+)/.exec(s.getAttribute('src'));
    return m ? m[1] : null;
  }

  return { attach, send, local, statsUrl, build, VERSION, BUCKET, POST_SHORT, POST_LONG, LS_KEY };
});
