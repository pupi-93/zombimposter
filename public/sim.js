/*
 * ZOMBIMPOSTER – shared simulation
 * Runs on the server (authoritative, multiplayer), in the P2P host's browser and in
 * solo mode; the client also uses movePlayer() for prediction. No DOM access in here.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ZSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- tuning
  const C = {
    TICK: 1 / 30,
    W: 6000,
    H: 4000,
    PR: 14, // player radius
    ZR: 15, // walker radius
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
    ROUND: 300, // seconds until the horde
    Z_START: 24,
    Z_MAX: 110,
    Z_WANDER: 32,
    Z_SEARCH: 80,
    Z_CHASE: 108,
    Z_ATK_CD: 0.9,
    Z_SIGHT: 300, // sees you in the dark within this range (with line of sight)
    Z_HEAR: 105, // notices you no matter what
    Z_LIGHT: 470, // notices a flashlight pointed at it
    Z_SHOT_HEAR: 620, // walks towards gunshots
    Z_FORGET: 5,
    COLORS: ['#4fd1ff', '#ffb547', '#c77dff', '#5dff9b', '#ff6b8b', '#f4f1de'],
  };

  // zombie types (index = kind):
  // 0 walker · 1 runner (wave 3+) · 2 brute (wave 4+) · 3 crawler (from the start: lies still like a
  // corpse, only notices you up close) · 4 spitter (wave 2+: acid from range) · 5 bloater (wave 4+:
  // bursts next to you – or when shot, taking its friends with it) · 6 screamer (wave 2+: shrieks and
  // calls every zombie around, then keeps its distance)
  const KINDS = [
    { name: 'Walker', r: 15, hp: 3, speed: 1, dmg: 14, push: 9 },
    { name: 'Renner', r: 13, hp: 2, speed: 1.7, dmg: 9, push: 12 },
    { name: 'Brecher', r: 21, hp: 12, speed: 0.72, dmg: 30, push: 2 },
    { name: 'Kriecher', r: 12, hp: 2, speed: 0.6, dmg: 12, push: 6, sight: 0.35, still: true },
    { name: 'Spucker', r: 14, hp: 3, speed: 0.85, dmg: 8, push: 8 },
    { name: 'Platzer', r: 19, hp: 4, speed: 0.7, dmg: 0, push: 3 },
    { name: 'Schreier', r: 13, hp: 2, speed: 1.15, dmg: 6, push: 11 },
  ];
  const Z = {
    SPIT_RANGE: 330, SPIT_WIND: 0.55, SPIT_CD: 2.6, SPIT_SPEED: 360, SPIT_LIFE: 1.3, SPIT_DMG: 16,
    FUSE: 0.75, FUSE_DIST: 62, BOOM_R: 135, BOOM_DMG: 45, BOOM_ZDMG: 5,
    SCREAM_T: 1.1, SCREAM_CD: 9, SCREAM_R: 950, RAGE_T: 5, RAGE: 1.3, SCREAMER_KEEP: 280,
  };
  // what a zombie is doing right now (sent to clients so they can animate the telegraph)
  const ACT = { NONE: 0, SPIT: 1, FUSE: 2, SCREAM: 3 };

  const WAVES = [
    { title: 'WELLE 1', sub: 'Bleib im Licht. Nicht jede Leiche ist tot.' },
    { title: 'WELLE 2', sub: 'Spucker und Schreier! Schalt sie zuerst aus.' },
    { title: 'WELLE 3', sub: 'Renner gesichtet!' },
    { title: 'WELLE 4', sub: 'Brecher und Platzer im Anmarsch.' },
    { title: 'WELLE 5', sub: 'Die Stadt kippt.' },
  ];

  // difficulty curve over the round (f: 0 → 1 at the horde)
  function difficulty(t) {
    const f = Math.min(1, t / C.ROUND);
    const horde = t >= C.ROUND;
    return {
      f, horde,
      wave: horde ? 5 : Math.min(4, Math.floor(t / 60)),
      target: horde ? C.Z_MAX : Math.round(C.Z_START + 50 * Math.pow(f, 1.3)),
      spawnEvery: horde ? 0.12 : 3 - 2.5 * f,
      speed: horde ? 1.45 : 1 + 0.35 * f,
      hpBonus: f > 0.6 ? 1 : 0,
      dmg: 1 + 0.5 * f,
      sight: 1 + 0.35 * f,
      hunt: horde ? 1 : 0.15 + 0.6 * f, // chance a new zombie already hunts a player
      runner: t >= 120 ? Math.min(0.4, 0.15 + 0.4 * (f - 0.4)) : 0,
      brute: t >= 180 ? Math.min(0.15, 0.06 + 0.2 * (f - 0.6)) : 0,
      crawler: horde ? 0.06 : 0.12,
      spitter: t >= 60 ? Math.min(0.12, 0.07 + 0.1 * (f - 0.2)) : 0,
      screamer: t >= 60 ? (horde ? 0.03 : 0.05) : 0,
      bloater: t >= 180 ? Math.min(0.1, 0.06 + 0.1 * (f - 0.6)) : 0,
      respawn: C.RESPAWN + 5 * f,
    };
  }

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
  // "Ash District": a dark neighbourhood – main road (Ash Street), cross streets,
  // building blocks with back alleys, a park and a supermarket parking lot.
  function buildMap() {
    const W = C.W, H = C.H, SW = 90; // sidewalk width
    const rnd = mulberry32(4242);
    const solids = [], lights = [], zones = [], alleys = [];
    const S = (x, y, w, h, kind, extra) => { const s = Object.assign({ x, y, w, h, kind }, extra || {}); solids.push(s); return s; };

    S(-200, -200, W + 400, 200, 'border'); S(-200, H, W + 400, 200, 'border');
    S(-200, 0, 200, H, 'border'); S(W, 0, 200, H, 'border');

    const roads = [
      { x: 0, y: 1500, w: W, h: 400, o: 'h', lanes: 4 }, // Ash Street
      { x: 0, y: 3000, w: W, h: 260, o: 'h', lanes: 2 },
      { x: 1800, y: 0, w: 260, h: H, o: 'v', lanes: 2 },
      { x: 4000, y: 0, w: 260, h: H, o: 'v', lanes: 2 },
    ];
    const hRoads = roads.filter((r) => r.o === 'h'), vRoads = roads.filter((r) => r.o === 'v');
    const crossings = [];
    for (const h of hRoads) for (const v of vRoads) crossings.push({ x: v.x, y: h.y, w: v.w, h: h.h });
    const nearCrossing = (x, y, pad) => crossings.some((c) => x > c.x - pad && x < c.x + c.w + pad && y > c.y - pad && y < c.y + c.h + pad);

    const xs = [[0, 1800 - SW], [2060 + SW, 4000 - SW], [4260 + SW, W]];
    const ys = [[0, 1500 - SW], [1900 + SW, 3000 - SW], [3260 + SW, H]];

    function dumpster(x, y) { if (rnd() < 0.5) S(x - 22, y - 35, 44, 70, 'dumpster'); else S(x - 35, y - 22, 70, 44, 'dumpster'); }

    function buildingBlock(x0, y0, x1, y1) {
      const h = y1 - y0, rows = h > 900 ? 2 : 1, back = 150, pad = 14;
      const rowH = rows === 2 ? (h - pad * 2 - back) / 2 : h - pad * 2;
      for (let r = 0; r < rows; r++) {
        const ry = y0 + pad + r * (rowH + back);
        const faceTop = rows === 2 ? r === 0 : true;
        let x = x0 + (x0 === 0 ? 0 : pad);
        const xe = x1 - (x1 === W ? 0 : pad);
        while (x < xe - 160) {
          let bw = 320 + rnd() * 380;
          if (x + bw > xe - 260) bw = xe - x;
          const bh = rowH - rnd() * 60;
          S(x, faceTop ? ry : ry + rowH - bh, bw, bh, 'building');
          x += bw;
          if (x >= xe - 10) break;
          const aw = 120 + rnd() * 60;
          const ax = x + aw / 2, ay = ry + rowH / 2;
          alleys.push({ x: ax, y: ay });
          if (rnd() < 0.45) dumpster(ax + (rnd() - 0.5) * 30, ay + (rnd() - 0.5) * rowH * 0.5);
          x += aw;
        }
        if (rows === 2) alleys.push({ x: (x0 + x1) / 2, y: ry + rowH + back / 2 });
      }
    }

    function park(x0, y0, x1, y1) {
      zones.push({ kind: 'park', x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      S(cx - 90, cy - 90, 180, 180, 'fountain');
      const trees = [];
      for (let i = 0; i < 200 && trees.length < 30; i++) {
        const x = x0 + 60 + rnd() * (x1 - x0 - 120), y = y0 + 60 + rnd() * (y1 - y0 - 120);
        if (Math.hypot(x - cx, y - cy) < 240) continue;
        if (Math.abs(x - cx) < 70 || Math.abs(y - cy) < 70) continue; // keep paths free
        if (trees.some((t) => Math.hypot(t.x - x, t.y - y) < 150)) continue;
        trees.push({ x, y });
        S(x - 18, y - 18, 36, 36, 'tree', { s: rnd() });
      }
      for (const [bx, by, w, h] of [[cx - 200, cy - 150, 70, 22], [cx + 130, cy - 150, 70, 22], [cx - 200, cy + 128, 70, 22], [cx + 130, cy + 128, 70, 22]]) S(bx, by, w, h, 'bench');
      lights.push({ x: cx - 160, y: cy - 160, r: 220, kind: 'lamp', post: 1 }, { x: cx + 160, y: cy + 160, r: 220, kind: 'lamp', post: 1, flicker: true });
      lights.push({ x: x0 + 140, y: y1 - 140, r: 230, kind: 'fire' }); S(x0 + 125, y1 - 155, 30, 30, 'barrel');
      alleys.push({ x: x0 + 120, y: y0 + 120 }, { x: x1 - 120, y: y0 + 120 }, { x: x1 - 120, y: y1 - 120 });
    }

    function parkingLot(x0, y0, x1, y1) {
      zones.push({ kind: 'lot', x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      S(x0 + 14, y0 + 14, 560, 300, 'building', { store: 1 }); // supermarket
      const cols = ['#5b3a2e', '#38455c', '#6b6b63', '#3e5a43', '#702b2b', '#4a4a52', '#2f3d4f'];
      for (const ry of [y0 + 420, y0 + 650]) {
        for (let x = x0 + 80; x < x1 - 120; x += 110) {
          if (rnd() < 0.55) S(x, ry, 82, 170, 'car', { color: cols[(rnd() * cols.length) | 0], parked: 1 });
        }
      }
      for (const lx of [x0 + 700, x0 + 1200]) lights.push({ x: lx, y: y0 + 610, r: 260, kind: 'lamp', post: 1, broken: rnd() < 0.3 });
      lights.push({ x: x1 - 160, y: y0 + 170, r: 230, kind: 'fire' }); S(x1 - 175, y0 + 155, 30, 30, 'barrel');
      alleys.push({ x: x1 - 200, y: y0 + 100 }, { x: x0 + 900, y: y0 + 120 });
    }

    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const [x0, x1] = xs[i], [y0, y1] = ys[j];
      if (i === 0 && j === 1) park(x0, y0, x1, y1);
      else if (i === 1 && j === 1) parkingLot(x0, y0, x1, y1);
      else buildingBlock(x0, y0, x1, y1);
    }

    // wrecks on the roads (crossings stay passable)
    const cols = ['#5b3a2e', '#38455c', '#6b6b63', '#3e5a43', '#702b2b', '#4a4a52'];
    const spawnArea = { x: 2950, y: 1700 };
    for (const r of roads) {
      const len = r.o === 'h' ? r.w : r.h, n = Math.round(len / 520);
      for (let k = 0; k < n; k++) {
        const along = 200 + rnd() * (len - 400);
        const lane = (rnd() - 0.5) * (r.o === 'h' ? r.h : r.w) * 0.6;
        const cx = r.o === 'h' ? along : r.x + r.w / 2 + lane, cy = r.o === 'h' ? r.y + r.h / 2 + lane : along;
        if (nearCrossing(cx, cy, 160) || Math.hypot(cx - spawnArea.x, cy - spawnArea.y) < 350) continue;
        const sideways = rnd() < 0.3;
        const horiz = (r.o === 'h') !== sideways;
        const w = horiz ? 176 : 82, h = horiz ? 82 : 176;
        const box = { x: cx - w / 2, y: cy - h / 2, w, h };
        if (solids.some((s) => s.kind !== 'border' && box.x < s.x + s.w + 40 && box.x + w + 40 > s.x && box.y < s.y + s.h + 40 && box.y + h + 40 > s.y)) continue;
        S(box.x, box.y, w, h, 'car', { color: cols[(rnd() * cols.length) | 0] });
      }
    }
    S(3300, 1745, 330, 100, 'bus', { color: '#8a7a2c' });
    lights.push({ x: 3690, y: 1820, r: 260, kind: 'fire' }); S(3675, 1805, 30, 30, 'barrel');
    for (const [x, y, w, h] of [[2380, 1525, 26, 110], [2380, 1765, 26, 110], [4520, 3020, 26, 90], [1550, 3150, 26, 90]]) S(x, y, w, h, 'barrier');

    // street lamps along every road (pole points away from the road)
    for (const r of roads) {
      if (r.o === 'h') {
        for (let x = 250 + rnd() * 100; x < W - 150; x += 520 + rnd() * 120) {
          for (const [y, dy] of [[r.y - 15, -1], [r.y + r.h + 15, 1]]) {
            if (nearCrossing(x, y, 120)) continue;
            lights.push({ x, y, r: 240, kind: 'lamp', dx: 0, dy, broken: rnd() < 0.25, flicker: rnd() < 0.2 });
          }
        }
      } else {
        for (let y = 250 + rnd() * 100; y < H - 150; y += 520 + rnd() * 120) {
          for (const [x, dx] of [[r.x - 15, -1], [r.x + r.w + 15, 1]]) {
            if (nearCrossing(x, y, 120)) continue;
            lights.push({ x, y, r: 240, kind: 'lamp', dx, dy: 0, broken: rnd() < 0.25, flicker: rnd() < 0.2 });
          }
        }
      }
    }
    // burning barrels in some alleys
    for (let i = 0; i < 7; i++) {
      const a = alleys[Math.floor(rnd() * alleys.length)];
      if (lights.some((l) => l.kind === 'fire' && Math.hypot(l.x - a.x, l.y - a.y) < 400)) continue;
      if (blocked(a.x, a.y, 30)) continue;
      lights.push({ x: a.x, y: a.y, r: 210, kind: 'fire' }); S(a.x - 15, a.y - 15, 30, 30, 'barrel');
    }

    function blocked(x, y, pad) { return solids.some((s) => x > s.x - pad && x < s.x + s.w + pad && y > s.y - pad && y < s.y + s.h + pad); }

    // decoration (same on every client)
    const decals = [];
    for (let i = 0; i < 1600; i++) {
      const r = roads[Math.floor(rnd() * roads.length)];
      const x = r.o === 'h' ? rnd() * W : r.x - SW + rnd() * (r.w + SW * 2);
      const y = r.o === 'h' ? r.y - SW + rnd() * (r.h + SW * 2) : rnd() * H;
      const k = rnd();
      decals.push({ x, y, k: k < 0.35 ? 'crack' : k < 0.6 ? 'debris' : k < 0.8 ? 'paper' : k < 0.93 ? 'oil' : 'blood', r: 6 + rnd() * 26, a: rnd() * Math.PI * 2, s: rnd() });
    }
    for (const a of alleys) for (let i = 0; i < 5; i++) decals.push({ x: a.x + (rnd() - 0.5) * 120, y: a.y + (rnd() - 0.5) * 200, k: rnd() < 0.5 ? 'debris' : 'paper', r: 5 + rnd() * 14, a: rnd() * 6.28, s: rnd() });

    const playerSpawns = [
      { x: 2900, y: 1660 }, { x: 2900, y: 1740 }, { x: 2960, y: 1620 },
      { x: 2960, y: 1780 }, { x: 2840, y: 1700 }, { x: 3020, y: 1700 },
    ];
    // zombie spawn candidates: alleys, road ends, random free spots
    const zombieSpawns = alleys.filter((a) => !blocked(a.x, a.y, 22));
    for (const r of roads) {
      if (r.o === 'h') zombieSpawns.push({ x: 60, y: r.y + r.h / 2 }, { x: W - 60, y: r.y + r.h / 2 });
      else zombieSpawns.push({ x: r.x + r.w / 2, y: 60 }, { x: r.x + r.w / 2, y: H - 60 });
    }
    for (let i = 0; i < 400 && zombieSpawns.length < 140; i++) {
      const r = roads[Math.floor(rnd() * roads.length)];
      const x = r.o === 'h' ? rnd() * W : r.x + rnd() * r.w, y = r.o === 'h' ? r.y + rnd() * r.h : rnd() * H;
      if (!blocked(x, y, 22)) zombieSpawns.push({ x, y });
    }
    return { solids, lights, decals, roads, zones, crossings, playerSpawns, zombieSpawns, SW };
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

  // buildings block sight, cars/trees/barriers don't
  const BUILDINGS = MAP.solids.filter((s) => s.kind === 'building');
  function lineOfSight(x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const minX = Math.min(x1, x2), maxX = Math.max(x1, x2), minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
    for (const s of BUILDINGS) {
      if (s.x > maxX || s.x + s.w < minX || s.y > maxY || s.y + s.h < minY) continue;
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

  // pick a zombie kind for a spawn from the current difficulty mix
  function pickKind(d, r) {
    const mix = [[2, d.brute], [5, d.bloater], [1, d.runner], [4, d.spitter], [6, d.screamer], [3, d.crawler]];
    for (const [k, w] of mix) { if (r < w) return k; r -= w; }
    return 0;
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
      this.spits = [];
      this.events = [];
      this.nextId = 1;
      this.spawnT = 0;
      this.wave = 0;
      this.horde = false;
      this.over = false;
      this.rnd = opts.random || Math.random;
      const spawns = MAP.zombieSpawns.filter((s) => MAP.playerSpawns.every((p) => Math.hypot(p.x - s.x, p.y - s.y) > 700));
      for (let i = 0; i < C.Z_START && spawns.length; i++) {
        const sp = spawns.splice(Math.floor(this.rnd() * spawns.length), 1)[0];
        // a few of the "corpses" lying around at the start are crawlers waiting for you
        this.spawnZombie(sp.x, sp.y, this.rnd() < 0.2 ? 3 : 0, difficulty(0));
      }
    }

    spawnZombie(x, y, kind, d) {
      const K = KINDS[kind || 0];
      d = d || difficulty(this.time);
      const z = {
        id: this.nextId++, x, y, a: this.rnd() * Math.PI * 2, kind: kind || 0, r: K.r,
        hp: K.hp + (kind === 0 ? d.hpBonus : 0),
        state: 0, // 0 idle, 1 chase, 2 search
        target: null, lx: x, ly: y, searchT: 0, wanderT: 0, wx: 0, wy: 0,
        atkCd: 0, side: this.rnd() < 0.5 ? 1 : -1, speedMul: (0.85 + this.rnd() * 0.3) * K.speed,
        act: ACT.NONE, actT: 0, abilityCd: 0, rage: 0,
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
        hp: C.P_HP, ammo: C.MAG, reloadT: 0, fireCd: 0, dead: this.horde, respawnT: this.horde ? 1e9 : 0,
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
      const d = difficulty(this.time);
      if (!this.over) {
        if (d.horde && !this.horde) {
          this.horde = true; this.wave = 5; this.emit({ t: 'horde' });
          // last stand: everybody who is down comes back once more
          for (const p of this.players.values()) if (p.dead) {
            const sp = this.safeSpawn();
            Object.assign(p, { dead: false, hp: C.P_HP, ammo: C.MAG, reloadT: 0, x: sp.x, y: sp.y, inv: C.SPAWN_INVULN });
            this.emit({ t: 'spawn', id: p.id, x: p.x, y: p.y });
          }
        }
        else if (d.wave > this.wave) { this.wave = d.wave; this.emit({ t: 'wave', n: d.wave }); }
      }
      for (const p of this.players.values()) this.stepPlayer(p, dt, d);
      this.stepBullets(dt);
      this.stepSpits(dt, d);
      this.stepZombies(dt, d);
      if (!this.over) this.spawnWaves(dt, d);
      // overrun: during the horde nobody respawns – when everyone is down, the round ends
      if (this.horde && !this.over && this.players.size && [...this.players.values()].every((p) => p.dead)) {
        this.over = true;
        this.emit({ t: 'gameover', time: Math.round(this.time), stats: [...this.players.values()].map((p) => ({ id: p.id, n: p.name, c: p.ci, k: p.kills, d: p.deaths })) });
      }
    }

    spawnWaves(dt, d) {
      this.spawnT -= dt;
      if (this.spawnT > 0 || this.zombies.length >= d.target) return;
      this.spawnT = d.spawnEvery;
      const alive = [...this.players.values()].filter((p) => !p.dead);
      if (!alive.length) return;
      // spawn out of sight but not too far away, so pressure finds the players on a big map
      const near = d.horde ? [500, 1100] : [700, 1800];
      const cands = MAP.zombieSpawns.filter((s) => {
        let min = 1e9;
        for (const p of alive) min = Math.min(min, Math.hypot(p.x - s.x, p.y - s.y));
        return min > near[0] && min < near[1];
      });
      const pool = cands.length ? cands : MAP.zombieSpawns;
      const s = pool[Math.floor(this.rnd() * pool.length)];
      const kind = pickKind(d, this.rnd());
      const z = this.spawnZombie(s.x + (this.rnd() - 0.5) * 20, s.y + (this.rnd() - 0.5) * 20, kind, d);
      if (this.rnd() < d.hunt) {
        const target = alive[Math.floor(this.rnd() * alive.length)];
        z.state = 2; z.lx = target.x; z.ly = target.y; z.searchT = 30;
      }
    }

    stepPlayer(p, dt, d) {
      // consume one queued input per tick (two when the client runs ahead), so the
      // client can replay exactly the same movement for prediction/reconciliation
      const batch = p.inputs.length > 2 ? p.inputs.splice(0, 2) : p.inputs.length ? [p.inputs.shift()] : [p.last];
      const inp = batch[batch.length - 1];
      p.last = inp;
      p.ack = inp.seq;
      if (p.dead) {
        if (this.horde) return; // no respawn during the horde
        p.respawnT -= dt;
        if (p.respawnT <= 0) {
          const sp = this.safeSpawn();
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

    // respawn next to a living teammate if possible, else at the start
    safeSpawn() {
      const mates = [...this.players.values()].filter((p) => !p.dead);
      if (mates.length) {
        const m = mates[Math.floor(this.rnd() * mates.length)];
        for (let i = 0; i < 12; i++) {
          const a = this.rnd() * Math.PI * 2, x = m.x + Math.cos(a) * 60, y = m.y + Math.sin(a) * 60;
          if (!pointBlocked(x, y, C.PR + 2)) return { x, y };
        }
      }
      return MAP.playerSpawns[Math.floor(this.rnd() * MAP.playerSpawns.length)];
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
        const dx = z.x - p.x, dy = z.y - p.y;
        if (dx * dx + dy * dy < C.Z_SHOT_HEAR * C.Z_SHOT_HEAR) { z.state = 2; z.lx = p.x; z.ly = p.y; z.searchT = C.Z_FORGET; }
      }
      if (p.ammo === 0) this.startReload(p);
    }

    stepBullets(dt) {
      const out = [];
      for (const b of this.bullets) {
        const dx = b.vx * dt, dy = b.vy * dt;
        let bestT = 2, hitZ = null, hitWall = false;
        const minX = Math.min(b.x, b.x + dx) - 30, maxX = Math.max(b.x, b.x + dx) + 30;
        const minY = Math.min(b.y, b.y + dy) - 30, maxY = Math.max(b.y, b.y + dy) + 30;
        for (const s of MAP.solids) {
          if (s.kind === 'bench' || s.x > maxX || s.x + s.w < minX || s.y > maxY || s.y + s.h < minY) continue;
          const t = segRect(b.x, b.y, dx, dy, s);
          if (t >= 0 && t < bestT) { bestT = t; hitWall = true; }
        }
        for (const z of this.zombies) {
          if (z.x < minX || z.x > maxX || z.y < minY || z.y > maxY) continue;
          const t = segCircle(b.x, b.y, dx, dy, z.x, z.y, z.r + 2);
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
      const a = Math.atan2(b.vy, b.vx);
      const shooter = this.players.get(b.owner);
      if (z.state !== 1 && shooter && !shooter.dead) { z.state = 1; z.target = shooter.id; z.lx = shooter.x; z.ly = shooter.y; this.emit({ t: 'alert', id: z.id, x: z.x, y: z.y, k: z.kind }); }
      this.emit({ t: 'hit', id: z.id, x: hx, y: hy, a });
      this.damageZombie(z, 1, a, b.owner);
    }

    damageZombie(z, dmg, a, by) {
      if (z.hp <= 0) return;
      z.hp -= dmg;
      const push = KINDS[z.kind].push * Math.min(3, dmg);
      z.x += Math.cos(a) * push; z.y += Math.sin(a) * push;
      collideCircle(z, z.r);
      if (z.act === ACT.SPIT) { z.act = ACT.NONE; z.abilityCd = 1; } // a hit interrupts the spit
      if (z.hp > 0) return;
      const i = this.zombies.indexOf(z);
      if (i >= 0) this.zombies.splice(i, 1);
      const shooter = this.players.get(by);
      if (shooter) shooter.kills++;
      this.emit({ t: 'zdie', id: z.id, x: z.x, y: z.y, a, by, k: z.kind });
      if (z.kind === 5) this.explode(z, by);
    }

    // bloater bursts: hurts players and tears apart zombies around it (chains into other bloaters)
    explode(z, by) {
      this.emit({ t: 'boom', x: Math.round(z.x), y: Math.round(z.y) });
      const R = Z.BOOM_R, d = difficulty(this.time);
      for (const p of this.players.values()) {
        if (p.dead) continue;
        const dist = Math.hypot(p.x - z.x, p.y - z.y);
        if (dist < R && lineOfSight(z.x, z.y, p.x, p.y)) this.hurtPlayer(p, Math.round(Z.BOOM_DMG * (1 - 0.6 * dist / R) * (0.8 + 0.2 * d.dmg)), d);
      }
      const victims = this.zombies.filter((o) => Math.hypot(o.x - z.x, o.y - z.y) < R + o.r);
      for (const o of victims) this.damageZombie(o, Z.BOOM_ZDMG, Math.atan2(o.y - z.y, o.x - z.x), by);
    }

    hurtPlayer(p, dmg, d) {
      if (p.dead || p.inv > 0 || dmg <= 0) return;
      p.hp -= dmg;
      this.emit({ t: 'phurt', id: p.id, x: p.x, y: p.y });
      if (p.hp <= 0) {
        p.hp = 0; p.dead = true; p.respawnT = d.respawn; p.deaths++;
        this.emit({ t: 'pdie', id: p.id, x: p.x, y: p.y, a: Math.round(p.a * 100) / 100 });
      }
    }

    // acid globs from spitters: fly straight, burst on players, walls or after their range
    stepSpits(dt, d) {
      const out = [];
      for (const s of this.spits) {
        s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
        let hit = null;
        for (const p of this.players.values()) {
          if (!p.dead && Math.hypot(p.x - s.x, p.y - s.y) < C.PR + 7) { hit = p; break; }
        }
        if (hit) { this.hurtPlayer(hit, Math.round(Z.SPIT_DMG * d.dmg), d); this.emit({ t: 'acid', x: Math.round(s.x), y: Math.round(s.y), p: 1 }); continue; }
        if (s.life <= 0 || pointBlocked(s.x, s.y, 3)) { this.emit({ t: 'acid', x: Math.round(s.x), y: Math.round(s.y) }); continue; }
        out.push(s);
      }
      this.spits = out;
    }

    stepZombies(dt, d) {
      const players = [...this.players.values()].filter((p) => !p.dead);
      const sight = C.Z_SIGHT * d.sight;
      for (const z of [...this.zombies]) {
        if (z.hp <= 0) continue; // burst by a chain explosion this tick
        const K = KINDS[z.kind];
        z.atkCd -= dt; z.abilityCd -= dt; z.rage -= dt;
        // ---- perception (crawlers lie low: they barely see, but hear and feel you up close)
        const zs = sight * (K.sight || 1);
        let best = null, bd = 1e9;
        for (const p of players) {
          const dist = Math.hypot(p.x - z.x, p.y - z.y);
          if (dist > Math.max(C.Z_LIGHT, zs * 1.6)) continue;
          let seen = dist < C.Z_HEAR * (K.still ? 1.5 : 1);
          if (!seen) {
            const chasingThis = z.state === 1 && z.target === p.id;
            const range = chasingThis || d.horde ? Math.max(sight, zs * 1.6) : zs;
            const lit = !K.still && dist < C.Z_LIGHT && Math.abs(angDiff(Math.atan2(z.y - p.y, z.x - p.x), p.a)) < 0.42;
            if ((dist < range || lit) && lineOfSight(z.x, z.y, p.x, p.y)) seen = true;
          }
          if (seen && dist < bd) { bd = dist; best = p; }
        }
        if (best) {
          if (z.state !== 1) {
            this.emit({ t: 'alert', id: z.id, x: z.x, y: z.y, k: z.kind });
            if (z.kind === 6 && z.abilityCd <= 0 && z.act === ACT.NONE) { z.act = ACT.SCREAM; z.actT = Z.SCREAM_T; }
          }
          z.state = 1; z.target = best.id; z.lx = best.x; z.ly = best.y;
        } else if (z.state === 1) {
          z.state = 2; z.searchT = C.Z_FORGET; // run to last known position
          if (d.horde && players.length) { const p = players[Math.floor(this.rnd() * players.length)]; z.lx = p.x; z.ly = p.y; z.searchT = 30; }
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
            if (this.rnd() < 0.35 || K.still) { z.wx = 0; z.wy = 0; }
            else { const a = this.rnd() * Math.PI * 2; z.wx = Math.cos(a); z.wy = Math.sin(a); }
          }
          tx = z.x + z.wx * 50; ty = z.y + z.wy * 50; spd = z.wx || z.wy ? C.Z_WANDER : 0;
        }
        spd *= z.speedMul * (z.state === 0 ? 1 : d.speed) * (z.rage > 0 ? Z.RAGE : 1);
        let flee = false;

        // ---- special abilities (each has a telegraph the clients animate via z.act)
        if (z.act !== ACT.NONE) {
          z.actT -= dt; spd = 0;
          if (best) z.a += angDiff(Math.atan2(best.y - z.y, best.x - z.x), z.a) * Math.min(1, dt * 10);
          if (z.actT <= 0) {
            const act = z.act;
            z.act = ACT.NONE;
            if (act === ACT.SPIT) {
              z.abilityCd = Z.SPIT_CD * (0.8 + this.rnd() * 0.4);
              const tgt = best || this.players.get(z.target);
              if (tgt && !tgt.dead) {
                // lead the target a little, but keep it dodgeable
                const ta = Math.atan2(tgt.y - z.y, tgt.x - z.x) + (this.rnd() - 0.5) * 0.12;
                const sx = z.x + Math.cos(ta) * (z.r + 4), sy = z.y + Math.sin(ta) * (z.r + 4);
                this.spits.push({ id: this.nextId++, x: sx, y: sy, vx: Math.cos(ta) * Z.SPIT_SPEED, vy: Math.sin(ta) * Z.SPIT_SPEED, life: Z.SPIT_LIFE });
                this.emit({ t: 'spit', id: z.id, x: Math.round(sx), y: Math.round(sy), a: Math.round(ta * 100) / 100 });
              }
            } else if (act === ACT.FUSE) {
              z.hp = 0;
              this.zombies.splice(this.zombies.indexOf(z), 1);
              this.emit({ t: 'zdie', id: z.id, x: z.x, y: z.y, a: z.a, by: 0, k: z.kind });
              this.explode(z, 0);
              continue;
            } else if (act === ACT.SCREAM) {
              z.abilityCd = Z.SCREAM_CD;
              this.emit({ t: 'scream', id: z.id, x: Math.round(z.x), y: Math.round(z.y) });
              for (const o of this.zombies) {
                if (o === z || Math.hypot(o.x - z.x, o.y - z.y) > Z.SCREAM_R) continue;
                o.rage = Z.RAGE_T;
                if (o.state !== 1) { o.state = 2; o.lx = z.lx; o.ly = z.ly; o.searchT = 12; }
              }
            }
          }
        } else if (z.state === 1 && best) {
          if (z.kind === 4 && z.abilityCd <= 0 && bd < Z.SPIT_RANGE && bd > 70 && lineOfSight(z.x, z.y, best.x, best.y)) { z.act = ACT.SPIT; z.actT = Z.SPIT_WIND; spd = 0; }
          else if (z.kind === 4 && bd < Z.SPIT_RANGE * 0.8 && bd > 90) spd *= 0.25; // hangs back between spits
          else if (z.kind === 5 && bd < Z.FUSE_DIST + z.r) { z.act = ACT.FUSE; z.actT = Z.FUSE; spd = 0; this.emit({ t: 'fuse', id: z.id }); }
          else if (z.kind === 6 && bd < Z.SCREAMER_KEEP) { flee = true; spd = C.Z_SEARCH * z.speedMul; }
        }

        if (spd > 0) {
          let a = flee ? Math.atan2(z.y - ty, z.x - tx) : Math.atan2(ty - z.y, tx - z.x);
          // simple obstacle avoidance: probe ahead, swing around blockers
          const probe = 30 + z.r;
          if (pointBlocked(z.x + Math.cos(a) * probe, z.y + Math.sin(a) * probe, z.r - 4)) {
            let found = false;
            for (const off of [0.5, 1.0, 1.5, 2.0]) {
              for (const sgn of [z.side, -z.side]) {
                const na = a + off * sgn;
                if (!pointBlocked(z.x + Math.cos(na) * probe, z.y + Math.sin(na) * probe, z.r - 4)) { a = na; z.side = sgn; found = true; break; }
              }
              if (found) break;
            }
            if (!found && z.state === 0) z.wanderT = 0;
          }
          z.x += Math.cos(a) * spd * dt;
          z.y += Math.sin(a) * spd * dt;
          z.a += angDiff(flee ? a + Math.PI : a, z.a) * Math.min(1, dt * 8);
        }

        // ---- attack
        if (z.state === 1 && best && z.act === ACT.NONE && K.dmg > 0 && bd < C.PR + z.r + 8 && z.atkCd <= 0) {
          z.atkCd = C.Z_ATK_CD;
          this.emit({ t: 'zatk', id: z.id, k: z.kind });
          this.hurtPlayer(best, Math.round(K.dmg * d.dmg), d);
        }
      }
      // separation (no zombie stacking) + walls
      for (let i = 0; i < this.zombies.length; i++) {
        const a = this.zombies[i];
        for (let j = i + 1; j < this.zombies.length; j++) {
          const b = this.zombies[j];
          const dx = b.x - a.x, dy = b.y - a.y, min = a.r + b.r;
          if (dx > min || dx < -min || dy > min || dy < -min) continue;
          const dd = Math.hypot(dx, dy);
          if (dd < min && dd > 0.01) {
            const wa = b.r / min, wb = a.r / min, push = min - dd; // bigger ones get pushed less
            a.x -= (dx / dd) * push * wa; a.y -= (dy / dd) * push * wa; b.x += (dx / dd) * push * wb; b.y += (dy / dd) * push * wb;
          }
        }
        // don't overlap players (zombies get pushed, players stay deterministic)
        for (const p of players) {
          const dx = a.x - p.x, dy = a.y - p.y, dd = Math.hypot(dx, dy), min = a.r + C.PR;
          if (dd < min && dd > 0.01) { a.x += (dx / dd) * (min - dd); a.y += (dy / dd) * (min - dd); }
        }
        collideCircle(a, a.r);
      }
    }

    snapshot() {
      const r = (v) => Math.round(v * 10) / 10;
      const snap = {
        t: r(this.time),
        g: { w: this.wave, h: this.horde ? 1 : 0, o: this.over ? 1 : 0, n: this.zombies.length },
        p: [...this.players.values()].map((p) => ({
          id: p.id, n: p.name, c: p.ci, x: r(p.x), y: r(p.y), a: Math.round(p.a * 100) / 100, hp: p.hp,
          am: p.ammo, rl: p.reloadT > 0 ? 1 : 0, d: p.dead ? 1 : 0, rs: this.horde ? -1 : Math.ceil(p.respawnT), k: p.kills, inv: p.inv > 0 ? 1 : 0, ack: p.ack,
        })),
        // compact: [id, x, y, angle*100, state, kind, act]
        z: this.zombies.map((z) => [z.id, Math.round(z.x), Math.round(z.y), Math.round(z.a * 100), z.state, z.kind, z.act]),
        s: this.spits.map((s) => [Math.round(s.x), Math.round(s.y), Math.round(s.vx), Math.round(s.vy)]),
        b: this.bullets.map((b) => ({ id: b.id, x: r(b.x), y: r(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy) })),
        e: this.events,
      };
      this.events = [];
      return snap;
    }
  }

  return { C, Z, ACT, MAP, KINDS, WAVES, difficulty, pickKind, Game, movePlayer, collideCircle, lineOfSight, pointBlocked, sanitizeInput, mulberry32, angDiff, clamp };
});
