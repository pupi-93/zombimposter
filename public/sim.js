/*
 * ZOMBIMPOSTER – shared simulation
 * Runs on the server (authoritative, multiplayer) and in the browser (solo mode
 * + client-side prediction of the own player). No DOM access in here.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ZSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- tuning
  const C = {
    TICK: 1 / 30,
    W: 3200,
    H: 1600,
    PR: 14, // player radius
    ZR: 15, // zombie radius
    P_SPEED: 175,
    P_HP: 100,
    RESPAWN: 5,
    SPAWN_INVULN: 2,
    FIRE_CD: 0.16,
    MAG: 12,
    RELOAD: 1.3,
    SPREAD: 0.045,
    BULLET_SPEED: 1100,
    BULLET_LIFE: 0.5,
    Z_COUNT: 9,
    Z_MAX: 12,
    Z_RESPAWN: 7,
    Z_HP: 3,
    Z_WANDER: 32,
    Z_SEARCH: 80,
    Z_CHASE: 108,
    Z_DMG: 14,
    Z_ATK_CD: 0.9,
    Z_SIGHT: 300, // sees you in the dark within this range (with line of sight)
    Z_HEAR: 105, // notices you no matter what
    Z_LIGHT: 470, // notices a flashlight pointed at it
    Z_SHOT_HEAR: 620, // walks towards gunshots
    Z_FORGET: 5,
    COLORS: ['#4fd1ff', '#ffb547', '#c77dff', '#5dff9b', '#ff6b8b', '#f4f1de'],
  };

  // ---------------------------------------------------------------- rng
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------------------------------------------------------- map
  // "Ash Street": a dark, abandoned four-lane street, buildings north and south,
  // dead-end alleys between them, wrecked cars on the road.
  function buildMap() {
    const W = C.W, H = C.H;
    const solids = [];
    const S = (x, y, w, h, kind, extra) => solids.push(Object.assign({ x, y, w, h, kind }, extra || {}));

    // world border
    S(-200, -200, W + 400, 200, 'border');
    S(-200, H, W + 400, 200, 'border');
    S(-200, 0, 200, H, 'border');
    S(W, 0, 200, H, 'border');

    // north block (sidewalk starts at y≈510)
    S(0, 0, 560, 500, 'building');
    S(700, 0, 420, 470, 'building');
    S(1260, 0, 560, 505, 'building');
    S(1960, 0, 380, 480, 'building');
    S(2480, 0, 720, 500, 'building');
    // south block (sidewalk ends at y≈1090)
    S(0, 1100, 420, 500, 'building');
    S(560, 1090, 600, 510, 'building');
    S(1300, 1110, 380, 490, 'building');
    S(1820, 1095, 640, 505, 'building');
    S(2600, 1100, 600, 500, 'building');

    // wrecks on the road (road y 600..1000)
    S(470, 655, 176, 82, 'car', { color: '#5b3a2e' });
    S(1000, 800, 82, 176, 'car', { color: '#38455c' });
    S(1530, 700, 176, 82, 'car', { color: '#6b6b63' });
    S(2010, 865, 330, 100, 'bus', { color: '#8a7a2c' });
    S(2700, 630, 82, 176, 'car', { color: '#3e5a43' });
    S(2890, 880, 176, 82, 'car', { color: '#702b2b' });
    // concrete barriers + dumpsters
    S(1330, 925, 26, 110, 'barrier');
    S(1330, 565, 26, 70, 'barrier');
    S(600, 300, 70, 44, 'dumpster');
    S(1990 - 120, 250, 44, 70, 'dumpster'); // alley 1820..1960
    S(460, 1300, 70, 44, 'dumpster'); // alley 420..560
    S(2490, 1380, 70, 44, 'dumpster'); // alley 2460..2600
    S(2245, 935, 30, 30, 'barrel'); // burning barrel next to bus

    const lights = [
      // street lamps (top sidewalk / bottom sidewalk)
      { x: 300, y: 585, r: 230, kind: 'lamp' },
      { x: 900, y: 585, r: 230, kind: 'lamp', broken: true },
      { x: 1500, y: 585, r: 230, kind: 'lamp' },
      { x: 2100, y: 585, r: 230, kind: 'lamp', flicker: true },
      { x: 2780, y: 585, r: 230, kind: 'lamp', broken: true },
      { x: 600, y: 1015, r: 230, kind: 'lamp' },
      { x: 1200, y: 1015, r: 230, kind: 'lamp', flicker: true },
      { x: 1800, y: 1015, r: 230, kind: 'lamp', broken: true },
      { x: 2420, y: 1015, r: 230, kind: 'lamp' },
      { x: 3020, y: 1015, r: 230, kind: 'lamp', flicker: true },
      // fires
      { x: 2260, y: 950, r: 260, kind: 'fire' },
      { x: 1190, y: 220, r: 200, kind: 'fire' },
    ];
    // fire in alley needs a barrel too
    S(1175, 205, 30, 30, 'barrel');

    // decorative, deterministic (same on every client)
    const rnd = mulberry32(1337);
    const decals = [];
    for (let i = 0; i < 260; i++) {
      const x = rnd() * W, y = 480 + rnd() * 640;
      const k = rnd();
      decals.push({ x, y, k: k < 0.35 ? 'crack' : k < 0.6 ? 'debris' : k < 0.8 ? 'paper' : k < 0.93 ? 'oil' : 'blood', r: 6 + rnd() * 26, a: rnd() * Math.PI * 2, s: rnd() });
    }
    for (let i = 0; i < 90; i++) {
      // alleys + gaps
      const x = rnd() * W, y = rnd() < 0.5 ? rnd() * 500 : 1090 + rnd() * 510;
      decals.push({ x, y, k: rnd() < 0.5 ? 'debris' : 'paper', r: 5 + rnd() * 14, a: rnd() * Math.PI * 2, s: rnd() });
    }

    const playerSpawns = [
      { x: 160, y: 760 }, { x: 160, y: 840 }, { x: 220, y: 720 },
      { x: 220, y: 880 }, { x: 100, y: 800 }, { x: 260, y: 800 },
    ];
    const zombieSpawns = [
      { x: 630, y: 120 }, { x: 1190, y: 420 }, { x: 1890, y: 120 }, { x: 2410, y: 300 },
      { x: 490, y: 1500 }, { x: 1230, y: 1450 }, { x: 1750, y: 1500 }, { x: 2530, y: 1520 },
      { x: 1250, y: 820 }, { x: 1800, y: 640 }, { x: 2500, y: 760 }, { x: 3100, y: 760 },
      { x: 2950, y: 560 }, { x: 900, y: 1040 }, { x: 2200, y: 540 },
    ];
    return { solids, lights, decals, playerSpawns, zombieSpawns };
  }

  const MAP = buildMap();

  // ---------------------------------------------------------------- geometry
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const angDiff = (a, b) => {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };

  function collideCircle(e, r) {
    for (let i = 0; i < MAP.solids.length; i++) {
      const s = MAP.solids[i];
      if (e.x + r < s.x || e.x - r > s.x + s.w || e.y + r < s.y || e.y - r > s.y + s.h) continue;
      const cx = clamp(e.x, s.x, s.x + s.w), cy = clamp(e.y, s.y, s.y + s.h);
      const dx = e.x - cx, dy = e.y - cy, d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        e.x += (dx / d) * (r - d);
        e.y += (dy / d) * (r - d);
      } else {
        const l = e.x - s.x, rr = s.x + s.w - e.x, t = e.y - s.y, b = s.y + s.h - e.y;
        const m = Math.min(l, rr, t, b);
        if (m === l) e.x = s.x - r; else if (m === rr) e.x = s.x + s.w + r;
        else if (m === t) e.y = s.y - r; else e.y = s.y + s.h + r;
      }
    }
  }

  function pointBlocked(x, y, pad) {
    for (const s of MAP.solids) {
      if (x > s.x - pad && x < s.x + s.w + pad && y > s.y - pad && y < s.y + s.h + pad) return true;
    }
    return false;
  }

  // segment p + t*d (t in 0..1) vs AABB, returns entry t or -1
  function segRect(x, y, dx, dy, s) {
    let t0 = 0, t1 = 1;
    const p = [-dx, dx, -dy, dy];
    const q = [x - s.x, s.x + s.w - x, y - s.y, s.y + s.h - y];
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) { if (q[i] < 0) return -1; continue; }
      const r = q[i] / p[i];
      if (p[i] < 0) { if (r > t1) return -1; if (r > t0) t0 = r; }
      else { if (r < t0) return -1; if (r < t1) t1 = r; }
    }
    return t0;
  }

  function segCircle(x, y, dx, dy, cx, cy, r) {
    const fx = x - cx, fy = y - cy;
    const a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0 || a === 0) return -1;
    const sq = Math.sqrt(disc);
    const t = (-b - sq) / (2 * a);
    if (t >= 0 && t <= 1) return t;
    if (c < 0) return 0; // starts inside
    return -1;
  }

  // buildings block sight, cars/barriers are low and don't
  function lineOfSight(x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    for (const s of MAP.solids) {
      if (s.kind !== 'building') continue;
      if (segRect(x1, y1, dx, dy, s) >= 0) return false;
    }
    return true;
  }

  // movement of a player for one tick – shared with client prediction
  function movePlayer(p, mx, my, dt) {
    const m = Math.hypot(mx, my);
    if (m > 1) { mx /= m; my /= m; }
    p.x += mx * C.P_SPEED * dt;
    p.y += my * C.P_SPEED * dt;
    collideCircle(p, C.PR);
  }

  function sanitizeInput(i) {
    const n = (v) => (typeof v === 'number' && isFinite(v) ? clamp(v, -1, 1) : 0);
    return { mx: n(i && i.mx), my: n(i && i.my), ax: n(i && i.ax), ay: n(i && i.ay), fire: !!(i && i.fire), reload: !!(i && i.reload), seq: (i && i.seq) | 0 };
  }

  // ---------------------------------------------------------------- game
  class Game {
    constructor(opts) {
      opts = opts || {};
      this.time = 0;
      this.players = new Map();
      this.zombies = [];
      this.bullets = [];
      this.events = [];
      this.nextId = 1;
      this.zRespawnT = C.Z_RESPAWN;
      this.rnd = opts.random || Math.random;
      const spawns = MAP.zombieSpawns.slice();
      for (let i = 0; i < C.Z_COUNT && spawns.length; i++) {
        const sp = spawns.splice(Math.floor(this.rnd() * spawns.length), 1)[0];
        this.spawnZombie(sp.x, sp.y);
      }
    }

    spawnZombie(x, y) {
      const z = {
        id: this.nextId++, x, y, a: this.rnd() * Math.PI * 2, hp: C.Z_HP,
        state: 0, // 0 idle, 1 chase, 2 search
        target: null, lx: x, ly: y, searchT: 0, wanderT: 0, wx: 0, wy: 0,
        atkCd: 0, side: this.rnd() < 0.5 ? 1 : -1, speedMul: 0.85 + this.rnd() * 0.3,
      };
      this.zombies.push(z);
      return z;
    }

    addPlayer(id, name, colorIdx) {
      const used = new Set([...this.players.values()].map((p) => p.ci));
      let ci = colorIdx;
      if (ci == null || used.has(ci)) { ci = 0; while (used.has(ci) && ci < C.COLORS.length - 1) ci++; }
      const sp = MAP.playerSpawns[this.players.size % MAP.playerSpawns.length];
      const p = {
        id, name: String(name || 'Survivor').slice(0, 14), ci, x: sp.x, y: sp.y, a: 0,
        hp: C.P_HP, ammo: C.MAG, reloadT: 0, fireCd: 0, dead: false, respawnT: 0,
        inv: C.SPAWN_INVULN, kills: 0, deaths: 0, inputs: [], last: sanitizeInput(null), ack: 0,
      };
      this.players.set(id, p);
      return p;
    }

    removePlayer(id) { this.players.delete(id); }

    // queued inputs: one is consumed per tick (keeps prediction in sync)
    pushInput(id, input) {
      const p = this.players.get(id);
      if (!p) return;
      p.inputs.push(sanitizeInput(input));
      if (p.inputs.length > 6) p.inputs.splice(0, p.inputs.length - 6);
    }

    emit(e) { this.events.push(e); }

    step(dt) {
      dt = dt || C.TICK;
      this.time += dt;
      for (const p of this.players.values()) this.stepPlayer(p, dt);
      this.stepBullets(dt);
      this.stepZombies(dt);
      // keep the street haunted
      if (this.zombies.length < C.Z_COUNT) {
        this.zRespawnT -= dt;
        if (this.zRespawnT <= 0) {
          this.zRespawnT = C.Z_RESPAWN;
          const far = MAP.zombieSpawns.filter((s) => [...this.players.values()].every((p) => Math.hypot(p.x - s.x, p.y - s.y) > 650));
          if (far.length) {
            const s = far[Math.floor(this.rnd() * far.length)];
            this.spawnZombie(s.x, s.y);
          }
        }
      }
    }

    stepPlayer(p, dt) {
      // consume one queued input per tick (two when the client runs ahead), so the
      // client can replay exactly the same movement for prediction/reconciliation
      const batch = p.inputs.length > 2 ? p.inputs.splice(0, 2) : p.inputs.length ? [p.inputs.shift()] : [p.last];
      const inp = batch[batch.length - 1];
      p.last = inp;
      p.ack = inp.seq;
      if (p.dead) {
        p.respawnT -= dt;
        if (p.respawnT <= 0) {
          const sp = MAP.playerSpawns[Math.floor(this.rnd() * MAP.playerSpawns.length)];
          Object.assign(p, { dead: false, hp: C.P_HP, ammo: C.MAG, reloadT: 0, x: sp.x, y: sp.y, inv: C.SPAWN_INVULN });
          this.emit({ t: 'spawn', id: p.id, x: p.x, y: p.y });
        }
        return;
      }
      if (p.inv > 0) p.inv -= dt;
      for (const b of batch) movePlayer(p, b.mx, b.my, dt);
      const am = Math.hypot(inp.ax, inp.ay);
      if (am > 0.15) p.a = Math.atan2(inp.ay, inp.ax);
      else if (Math.hypot(inp.mx, inp.my) > 0.15) p.a = Math.atan2(inp.my, inp.mx);

      p.fireCd -= dt;
      if (p.reloadT > 0) {
        p.reloadT -= dt;
        if (p.reloadT <= 0) { p.reloadT = 0; p.ammo = C.MAG; this.emit({ t: 'reloaded', id: p.id }); }
      }
      if (inp.reload && p.reloadT <= 0 && p.ammo < C.MAG) this.startReload(p);
      if (inp.fire && p.fireCd <= 0 && p.reloadT <= 0) {
        if (p.ammo > 0) this.shoot(p);
        else this.startReload(p);
      }
    }

    startReload(p) {
      p.reloadT = C.RELOAD;
      this.emit({ t: 'reload', id: p.id });
    }

    shoot(p) {
      p.ammo--;
      p.fireCd = C.FIRE_CD;
      const a = p.a + (this.rnd() - 0.5) * 2 * C.SPREAD;
      const mx = p.x + Math.cos(p.a) * 22, my = p.y + Math.sin(p.a) * 22;
      this.bullets.push({ id: this.nextId++, x: mx, y: my, vx: Math.cos(a) * C.BULLET_SPEED, vy: Math.sin(a) * C.BULLET_SPEED, life: C.BULLET_LIFE, owner: p.id });
      this.emit({ t: 'shot', id: p.id, x: mx, y: my, a });
      // noise attracts the undead
      for (const z of this.zombies) {
        if (z.state === 1) continue;
        if (Math.hypot(z.x - p.x, z.y - p.y) < C.Z_SHOT_HEAR) { z.state = 2; z.lx = p.x; z.ly = p.y; z.searchT = C.Z_FORGET; }
      }
      if (p.ammo === 0) this.startReload(p);
    }

    stepBullets(dt) {
      const out = [];
      for (const b of this.bullets) {
        const dx = b.vx * dt, dy = b.vy * dt;
        let bestT = 2, hitZ = null, hitWall = false;
        for (const s of MAP.solids) {
          const t = segRect(b.x, b.y, dx, dy, s);
          if (t >= 0 && t < bestT) { bestT = t; hitWall = true; }
        }
        for (const z of this.zombies) {
          const t = segCircle(b.x, b.y, dx, dy, z.x, z.y, C.ZR + 2);
          if (t >= 0 && t < bestT) { bestT = t; hitZ = z; hitWall = false; }
        }
        if (bestT <= 1) {
          const hx = b.x + dx * bestT, hy = b.y + dy * bestT;
          if (hitZ) this.hitZombie(hitZ, b, hx, hy);
          else if (hitWall) this.emit({ t: 'spark', x: hx, y: hy });
          continue;
        }
        b.x += dx; b.y += dy; b.life -= dt;
        if (b.life > 0) out.push(b);
      }
      this.bullets = out;
    }

    hitZombie(z, b, hx, hy) {
      z.hp--;
      const a = Math.atan2(b.vy, b.vx);
      z.x += Math.cos(a) * 9; z.y += Math.sin(a) * 9;
      collideCircle(z, C.ZR);
      const shooter = this.players.get(b.owner);
      if (z.state !== 1 && shooter && !shooter.dead) { z.state = 1; z.target = shooter.id; z.lx = shooter.x; z.ly = shooter.y; this.emit({ t: 'alert', id: z.id, x: z.x, y: z.y }); }
      this.emit({ t: 'hit', id: z.id, x: hx, y: hy, a });
      if (z.hp <= 0) {
        this.zombies.splice(this.zombies.indexOf(z), 1);
        if (shooter) shooter.kills++;
        this.emit({ t: 'zdie', id: z.id, x: z.x, y: z.y, a, by: b.owner });
      }
    }

    stepZombies(dt) {
      const players = [...this.players.values()].filter((p) => !p.dead);
      for (const z of this.zombies) {
        z.atkCd -= dt;
        // ---- perception
        let best = null, bd = 1e9;
        for (const p of players) {
          const d = Math.hypot(p.x - z.x, p.y - z.y);
          if (d > C.Z_LIGHT * 1.2) continue;
          let seen = d < C.Z_HEAR;
          if (!seen) {
            const chasingThis = z.state === 1 && z.target === p.id;
            const range = chasingThis ? C.Z_SIGHT * 1.6 : C.Z_SIGHT;
            const lit = d < C.Z_LIGHT && Math.abs(angDiff(Math.atan2(z.y - p.y, z.x - p.x), p.a)) < 0.42;
            if ((d < range || lit) && lineOfSight(z.x, z.y, p.x, p.y)) seen = true;
          }
          if (seen && d < bd) { bd = d; best = p; }
        }
        if (best) {
          if (z.state !== 1) this.emit({ t: 'alert', id: z.id, x: z.x, y: z.y });
          z.state = 1; z.target = best.id; z.lx = best.x; z.ly = best.y;
        } else if (z.state === 1) {
          z.state = 2; z.searchT = C.Z_FORGET; // run to last known position
        }

        // ---- movement goal
        let tx = z.x, ty = z.y, spd = 0;
        if (z.state === 1) { tx = z.lx; ty = z.ly; spd = C.Z_CHASE; }
        else if (z.state === 2) {
          tx = z.lx; ty = z.ly; spd = C.Z_SEARCH; z.searchT -= dt;
          if (z.searchT <= 0 || Math.hypot(tx - z.x, ty - z.y) < 24) { z.state = 0; z.wanderT = 1 + this.rnd() * 2; }
        } else {
          z.wanderT -= dt;
          if (z.wanderT <= 0) {
            z.wanderT = 2 + this.rnd() * 4;
            if (this.rnd() < 0.35) { z.wx = 0; z.wy = 0; }
            else { const a = this.rnd() * Math.PI * 2; z.wx = Math.cos(a); z.wy = Math.sin(a); }
          }
          tx = z.x + z.wx * 50; ty = z.y + z.wy * 50; spd = z.wx || z.wy ? C.Z_WANDER : 0;
        }
        spd *= z.speedMul;

        if (spd > 0) {
          let a = Math.atan2(ty - z.y, tx - z.x);
          // simple obstacle avoidance: probe ahead, swing around blockers
          const probe = 30;
          if (pointBlocked(z.x + Math.cos(a) * probe, z.y + Math.sin(a) * probe, C.ZR - 4)) {
            let found = false;
            for (const off of [0.5, 1.0, 1.5, 2.0]) {
              for (const sgn of [z.side, -z.side]) {
                const na = a + off * sgn;
                if (!pointBlocked(z.x + Math.cos(na) * probe, z.y + Math.sin(na) * probe, C.ZR - 4)) { a = na; z.side = sgn; found = true; break; }
              }
              if (found) break;
            }
            if (!found && z.state === 0) z.wanderT = 0;
          }
          z.x += Math.cos(a) * spd * dt;
          z.y += Math.sin(a) * spd * dt;
          z.a += angDiff(a, z.a) * Math.min(1, dt * 8);
        }

        // ---- attack
        if (z.state === 1 && best && bd < C.PR + C.ZR + 8 && z.atkCd <= 0) {
          z.atkCd = C.Z_ATK_CD;
          this.emit({ t: 'zatk', id: z.id });
          if (best.inv <= 0) {
            best.hp -= C.Z_DMG;
            this.emit({ t: 'phurt', id: best.id, x: best.x, y: best.y });
            if (best.hp <= 0) {
              best.hp = 0; best.dead = true; best.respawnT = C.RESPAWN; best.deaths++;
              this.emit({ t: 'pdie', id: best.id, x: best.x, y: best.y });
            }
          }
        }
      }
      // separation (no zombie stacking) + walls
      for (let i = 0; i < this.zombies.length; i++) {
        const a = this.zombies[i];
        for (let j = i + 1; j < this.zombies.length; j++) {
          const b = this.zombies[j];
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = C.ZR * 2;
          if (d < min && d > 0.01) { const push = (min - d) / 2; a.x -= (dx / d) * push; a.y -= (dy / d) * push; b.x += (dx / d) * push; b.y += (dy / d) * push; }
        }
        // don't overlap players (zombies get pushed, players stay deterministic)
        for (const p of players) {
          const dx = a.x - p.x, dy = a.y - p.y, d = Math.hypot(dx, dy), min = C.ZR + C.PR;
          if (d < min && d > 0.01) { a.x += (dx / d) * (min - d); a.y += (dy / d) * (min - d); }
        }
        collideCircle(a, C.ZR);
      }
    }

    snapshot() {
      const r = (v) => Math.round(v * 10) / 10;
      const snap = {
        t: r(this.time),
        p: [...this.players.values()].map((p) => ({
          id: p.id, n: p.name, c: p.ci, x: r(p.x), y: r(p.y), a: Math.round(p.a * 100) / 100, hp: p.hp,
          am: p.ammo, rl: p.reloadT > 0 ? 1 : 0, d: p.dead ? 1 : 0, rs: Math.ceil(p.respawnT), k: p.kills, inv: p.inv > 0 ? 1 : 0, ack: p.ack,
        })),
        z: this.zombies.map((z) => ({ id: z.id, x: r(z.x), y: r(z.y), a: Math.round(z.a * 100) / 100, s: z.state })),
        b: this.bullets.map((b) => ({ id: b.id, x: r(b.x), y: r(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy) })),
        e: this.events,
      };
      this.events = [];
      return snap;
    }
  }

  return { C, MAP, Game, movePlayer, collideCircle, lineOfSight, sanitizeInput, mulberry32, angDiff, clamp };
});
