// Title art: a hand-made-looking pixel panorama, generated once per screen size.
// Looking out over a mid-sized town just before sunset: empty streets, ivy on the walls,
// trees on the roofs – and a few of them shambling about.
(function () {
  'use strict';
  function rng(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const css = (c, a) => (a == null ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`);
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16);

  // sky: deep golden hour – violet up top, through pink and orange to gold at the horizon
  const SKY = [[0, hex('#2c2f6b')], [0.3, hex('#6b4a8a')], [0.55, hex('#d9667a')], [0.75, hex('#ff9a4a')], [0.9, hex('#ffc35c')], [1, hex('#ffe08a')]];
  function skyAt(v) {
    for (let i = 1; i < SKY.length; i++) if (v <= SKY[i][0]) return mix(SKY[i - 1][1], SKY[i][1], (v - SKY[i - 1][0]) / (SKY[i][0] - SKY[i - 1][0]));
    return SKY[SKY.length - 1][1];
  }
  const HAZE = hex('#d8b8a4');

  const T = { cv: null, g: null, W: 0, H: 0, sky: null, town: null, on: false, raf: 0, last: 0, t: 0 };

  function R(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function disc(g, cx, cy, r, c) { g.fillStyle = c; for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r - y * y + r * 0.5)); g.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1); } }

  function bake() {
    const W = T.W, H = T.H, HY = H - 80, rnd = rng(1337);
    T.HY = HY;
    // ---------- sky + sun (ImageData, ordered dithering into bands)
    const sky = document.createElement('canvas'); sky.width = W; sky.height = H;
    const sg = sky.getContext('2d'), img = sg.createImageData(W, H), d = img.data;
    const sx = Math.round(W * 0.68), sy = HY - 20, BANDS = 22;
    T.sun = { x: sx, y: sy };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = Math.min(1, y / (HY + 6)), b = BAYER[(y & 3) * 4 + (x & 3)];
      const q = Math.min(1, Math.floor(v * BANDS + b) / BANDS);
      let c = skyAt(q);
      // stepped glow rings around the sun
      const dist = Math.hypot((x - sx) * 0.8, y - sy), ring = Math.floor((1 - Math.min(1, dist / 140)) * 7 + b) / 7;
      if (ring > 0) c = mix(c, [255, 200, 110], ring * 0.7);
      const i = (y * W + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
    }
    sg.putImageData(img, 0, 0);
    disc(sg, sx, sy, 18, '#ff9a3a'); disc(sg, sx, sy, 16, '#ffd070'); disc(sg, sx, sy, 12, '#fff0c0'); disc(sg, sx - 3, sy - 3, 5, '#fffbea');
    for (const [oy, w] of [[4, 56], [8, 44], [12, 70]]) R(sg, sx - w / 2, sy + oy, w, 1, 'rgba(255,214,150,0.5)'); // heat streaks
    T.sky = sky;

    // ---------- town + land (transparent, drawn over sky and clouds)
    const town = document.createElement('canvas'); town.width = W; town.height = H;
    const g = town.getContext('2d');
    // far hills with a tree line
    const hill = (x) => HY - 6 - 6 * Math.sin(x * 0.021 + 1) - 4 * Math.sin(x * 0.057 + 3) - 2 * Math.sin(x * 0.13);
    for (let x = 0; x < W; x++) { const top = Math.round(hill(x)); R(g, x, top, 1, H - top, css(mix(hex('#7c8aa0'), HAZE, 0.45))); }
    for (let x = 0; x < W; x += 3 + Math.floor(rnd() * 4)) disc(g, x, Math.round(hill(x)) - 1, 2 + Math.floor(rnd() * 2), css(mix(hex('#5e7a64'), HAZE, 0.35)));
    // far town: hazy silhouettes, a water tower and a church spire
    const farBase = HY + 6;
    const farCol = css(mix(hex('#8a7a86'), HAZE, 0.42)), farLit = css(mix(hex('#ffd0a0'), HAZE, 0.2));
    for (let x = -4; x < W;) {
      const w = 7 + Math.floor(rnd() * 12), h = 8 + Math.floor(rnd() * 16);
      R(g, x, farBase - h, w, h + 40, farCol);
      if (rnd() < 0.4) { R(g, x + 1, farBase - h - 3, w - 2, 3, farCol); } // roof step
      if (x > T.sun.x - 70 && x < T.sun.x + 60) R(g, x, farBase - h, w, 1, farLit);
      x += w + (rnd() < 0.3 ? 2 : 0);
    }
    const tw = Math.round(W * 0.18); // water tower
    R(g, tw - 1, farBase - 30, 1, 14, farCol); R(g, tw + 8, farBase - 30, 1, 14, farCol); R(g, tw - 2, farBase - 38, 12, 8, farCol); R(g, tw, farBase - 40, 8, 2, farCol);
    const ch = Math.round(W * 0.46); // village church: nave with a gable roof, a stubby tower and a short spire
    R(g, ch + 6, farBase - 18, 22, 18, farCol); for (let i = 0; i < 11; i++) R(g, ch + 6 + i, farBase - 18 - Math.floor(i / 2), 22 - i * 2, 1, farCol);
    R(g, ch, farBase - 26, 7, 26, farCol); for (let i = 0; i < 8; i++) R(g, ch + 3 - Math.floor(i / 3), farBase - 34 + i, 1 + Math.floor(i / 3) * 2, 1, farCol); R(g, ch + 3, farBase - 37, 1, 3, farCol);
    R(g, ch + 2, farBase - 22, 2, 3, css(mix(hex('#4a3a40'), HAZE, 0.3)));

    // near town: two rows of houses and blocks, backlit by the sun – rim light on roofs and sun-side walls
    const rows = [{ base: HY + 22, hMin: 16, hMax: 40, wMin: 14, wMax: 30, shade: 1.0 }, { base: HY + 40, hMin: 12, hMax: 30, wMin: 16, wMax: 34, shade: 0.9 }];
    const WALLS = ['#b07a5e', '#c8b090', '#9a8a80', '#8a96a0', '#c09a6c', '#a87a68', '#a49a88', '#d0c0a0'].map(hex);
    const shadeC = (c, k) => mix(c.map((v) => v * k), hex('#6a5a70'), 0.12);
    for (const row of rows) {
      for (let x = -6; x < W;) {
        const w = row.wMin + Math.floor(rnd() * (row.wMax - row.wMin)), h = row.hMin + Math.floor(rnd() * (row.hMax - row.hMin));
        const top = row.base - h, wall = shadeC(WALLS[Math.floor(rnd() * WALLS.length)], row.shade), sunSide = x + w / 2 < T.sun.x ? 1 : -1;
        const gable = h < 26 && rnd() < 0.6, flat = !gable;
        R(g, x, top, w, H - top, css(wall));
        // sun-side rim light + shaded other side
        R(g, sunSide > 0 ? x + w - 1 : x, top, 1, h, css(mix(wall, hex('#ffe0a8'), 0.5)));
        R(g, sunSide > 0 ? x : x + w - 1, top, 1, h, css(mix(wall, hex('#4a3a50'), 0.35)));
        // windows: dark, some broken, a few catching the sun
        const floors = Math.floor((h - 4) / 6);
        for (let f = 0; f < floors; f++) for (let wx = x + 3; wx < x + w - 3; wx += 5) {
          const q = rnd(), wy = top + 4 + f * 6;
          R(g, wx, wy, 2, 3, q < 0.14 ? '#ffe6b0' : q < 0.3 ? '#1e1a24' : css(mix(wall, hex('#3a3a4c'), 0.6)));
          if (q > 0.85) R(g, wx, wy + 3, 2, 1, css(mix(wall, hex('#000000'), 0.3))); // sill stain
        }
        if (rnd() < 0.5) R(g, x + Math.floor(w / 2) - 2, row.base - 6, 4, 6, '#2a2026'); // doorway
        // roof
        if (gable) {
          const rc = css(mix(hex('#9a4a38'), hex('#6a5a70'), 0.15)), rl = css(hex('#ffc890'));
          for (let i = 0; i <= Math.ceil(w / 2); i++) { R(g, x + i, top - Math.min(i, w - i) * 0.6, 1, Math.min(i, w - i) * 0.6 + 1, rc); }
          for (let i = 0; i <= w; i++) R(g, x + i, Math.round(top - Math.min(i, w - i) * 0.6), 1, 1, (i < w / 2) === (sunSide < 0) ? rc : rl);
          if (rnd() < 0.3) { const hx = x + 3 + Math.floor(rnd() * (w - 6)); R(g, hx, top - 2, 3, 3, '#2a2026'); } // caved-in hole
        } else {
          R(g, x - 1, top - 2, w + 2, 2, css(mix(wall, hex('#4a3a50'), 0.3)));
          R(g, x - 1, top - 2, w + 2, 1, css(mix(wall, hex('#ffc890'), 0.5)));
          if (rnd() < 0.4) R(g, x + 2 + Math.floor(rnd() * (w - 6)), top - 6, 3, 4, css(mix(wall, hex('#20182a'), 0.3))); // chimney / vent
          rnd();
        }
        // nature taking it back: ivy from the ground, moss on the roof, a tree on top now and then
        if (rnd() < 0.55) {
          const ix = x + Math.floor(rnd() * Math.max(1, w - 6)), iw = 4 + Math.floor(rnd() * 8), ih = Math.floor(h * (0.3 + rnd() * 0.6));
          for (let yy = 0; yy < ih; yy++) for (let xx = 0; xx < iw; xx++) if (rnd() < 0.75 - yy / ih * 0.5) R(g, ix + xx + Math.round(Math.sin(yy * 0.5) * 1), row.base - yy, 1, 1, rnd() < 0.3 ? '#7a9a44' : '#4e6e34');
        }
        if (flat && rnd() < 0.35) { const tx = x + 3 + Math.floor(rnd() * Math.max(1, w - 6)), tr = 2 + Math.floor(rnd() * 3); R(g, tx, top - tr - 1, 1, tr + 1, '#4a3428'); disc(g, tx, top - tr - 2, tr, '#4a6a32'); disc(g, tx - 1, top - tr - 3, Math.max(1, tr - 1), '#6e9442'); R(g, tx + 1, top - tr * 2 - 1, 1, 1, '#f0d080'); }
        if (rnd() < 0.5) for (let i = 0; i < 4; i++) R(g, x + Math.floor(rnd() * w), top - (gable ? 0 : 2) + Math.floor(rnd() * 3), 2, 1, '#6a8a3e');
        x += w + (rnd() < 0.35 ? 3 + Math.floor(rnd() * 6) : 0);
      }
      // trees between and in front of the houses
      for (let x = 0; x < W; x += 6 + Math.floor(rnd() * 14)) {
        const r = 3 + Math.floor(rnd() * 5), ty = row.base - 2 + Math.floor(rnd() * 3);
        R(g, x, ty - r, 1, r + 2, '#4a3428');
        disc(g, x, ty - r - 1, r, '#3e5c2e'); disc(g, x - 1, ty - r - 2, r - 1, '#5a7e3a'); disc(g, x - 2, ty - r - 3, Math.max(1, r - 3), '#7a9c48');
        R(g, x + 1, ty - r * 2, Math.max(1, r - 1), 1, '#e8d080'); // sunlit crown edge
      }
    }
    // the street in front, cracked and overgrown – the dead walk here
    const st = HY + 46; T.street = st;
    R(g, 0, st, W, 9, '#6e6a70'); R(g, 0, st, W, 1, '#9a948e');
    for (let x = 0; x < W; x += 10) R(g, x, st + 4, 5, 1, '#c8b070');
    for (let i = 0; i < W / 3; i++) R(g, Math.floor(rnd() * W), st + 1 + Math.floor(rnd() * 7), 1 + Math.floor(rnd() * 2), 1, rnd() < 0.5 ? '#6a8a3e' : '#4e4a52');
    // a wreck on the street
    const cx = Math.round(W * 0.3);
    R(g, cx, st - 1, 16, 5, '#8a4a34'); R(g, cx + 3, st - 4, 9, 3, '#6a3628'); R(g, cx + 4, st - 3, 3, 2, '#2a2228'); R(g, cx, st - 1, 16, 1, '#c88a5a'); R(g, cx + 1, st + 4, 3, 2, '#141014'); R(g, cx + 12, st + 4, 3, 2, '#141014');
    // the hill we stand on: grass, a crooked sign, a broken guardrail
    const fg = (x) => st + 12 + Math.round(4 * Math.sin(x * 0.03) + 3 * Math.sin(x * 0.09 + 2));
    for (let x = 0; x < W; x++) { const y0 = fg(x); R(g, x, y0, 1, H - y0, '#4a4a2a'); R(g, x, y0, 1, 1, '#c8b060'); }
    for (let x = 0; x < W; x++) if (rnd() < 0.7) { const y0 = fg(x), h = 2 + Math.floor(rnd() * 6); R(g, x, y0 - h, 1, h, rnd() < 0.25 ? '#e8c060' : rnd() < 0.5 ? '#7a8a36' : '#5a6a2a'); }
    for (let i = 0; i < W / 6; i++) { const x = Math.floor(rnd() * W), y = fg(x) + 3 + Math.floor(rnd() * (H - fg(x))); R(g, x, y, 1, 1, '#5e6434'); }
    const sx2 = Math.round(W * 0.12), sy2 = fg(sx2);
    R(g, sx2, sy2 - 18, 1, 18, '#3a3438'); // town sign, crossed out
    g.save(); g.translate(sx2, sy2 - 20); g.rotate(-0.12); R(g, -9, -6, 19, 8, '#c8a828'); R(g, -8, -5, 17, 6, '#e0c040'); for (let i = 0; i < 17; i++) R(g, -8 + i, -1 - Math.round(i / 4), 1, 1, '#b02a22'); g.restore();
    const gx = Math.round(W * 0.74);
    for (let i = 0; i < 40; i++) { const y = fg(gx + i) - 5; R(g, gx + i, y, 1, 2, i > 22 && i < 27 ? 'rgba(0,0,0,0)' : '#8a8a90'); if (i % 8 === 0) R(g, gx + i, y, 1, 6, '#5a5a60'); }
    T.fg = fg;
    T.town = town;
  }

  // ---------- moving parts
  function setupActors() {
    const W = T.W, rnd = rng(42);
    // the rescue heli: first pass starts right away, then it comes back every now and then
    T.heli = { x: W * 0.9, y: T.HY * 0.42, dir: -1, v: 8, wait: 0 };
    T.clouds = Array.from({ length: 6 }, (_, i) => ({ x: rnd() * W, y: 8 + i * (T.HY * 0.11) + rnd() * 6, w: 30 + rnd() * 60, v: 0.6 + rnd() * 1.2 }));
    T.birds = Array.from({ length: 6 }, (_, i) => ({ x: -20 - i * 9 - rnd() * 10, y: T.HY * 0.35 + rnd() * 14, v: 9 + rnd() * 2, ph: rnd() * 6 }));
    T.zeds = Array.from({ length: 7 }, () => ({ x: rnd() * W, dir: rnd() < 0.5 ? -1 : 1, v: 1.2 + rnd() * 1.4, ph: rnd() * 6, lane: Math.floor(rnd() * 3) }));
    T.motes = Array.from({ length: 24 }, () => ({ x: rnd() * W, y: rnd() * T.H, v: 1 + rnd() * 3, ph: rnd() * 6 }));
  }

  function drawCloud(g, c) {
    const lit = '#ffd27a', body = '#e88a7a', dark = '#6a4070', x = Math.round(c.x), y = Math.round(c.y), w = Math.round(c.w);
    R(g, x, y + 2, w, 3, dark); R(g, x + 4, y, w - 10, 3, body); R(g, x + 10, y - 2, w * 0.4, 3, body);
    R(g, x + 4, y, w - 10, 1, lit); R(g, x + 10, y - 2, w * 0.4, 1, lit);
  }

  // small pixel helicopter, facing f (1 right, -1 left), seen from the side
  function drawHeli(g, x, y, f, t) {
    const P = (dx, dy, w, h, c) => R(g, f > 0 ? x + dx : x - dx - w + 1, y + dy, w, h, c);
    const body = '#4e5e3c', lit = '#7a8e58', dark = '#2a3222';
    P(-12, -2, 8, 1, body); P(-13, -5, 2, 4, body); P(-13, -5, 1, 1, lit); // tail boom + fin
    const tr = Math.floor(t * 20) % 2; // tail rotor
    if (tr) P(-14, -4, 1, 3, '#b8b8a8'); else P(-15, -3, 3, 1, '#b8b8a8');
    P(-3, -3, 6, 1, body); P(-5, -2, 10, 3, body); P(-4, 1, 8, 1, dark); // cabin
    P(-3, -3, 6, 1, lit); P(-5, -2, 1, 2, lit);
    P(2, -2, 3, 2, '#a8d4e8'); P(4, -2, 1, 1, '#e8f6ff'); // windscreen
    P(-1, -1, 2, 1, '#c8a040'); // stripe
    P(-3, 2, 1, 1, dark); P(2, 2, 1, 1, dark); P(-5, 3, 10, 1, '#1e2418'); // skids
    P(0, -4, 1, 1, dark); // mast
    const ph = Math.floor(t * 24) % 3; // main rotor blur
    if (ph === 0) P(-11, -5, 23, 1, 'rgba(40,44,40,0.85)');
    else if (ph === 1) P(-6, -5, 13, 1, 'rgba(40,44,40,0.85)');
    else { P(-11, -5, 8, 1, 'rgba(40,44,40,0.6)'); P(4, -5, 8, 1, 'rgba(40,44,40,0.6)'); }
  }

  function frame(now) {
    if (!T.on) return;
    const dt = Math.min(0.1, (now - (T.last || now)) / 1000); T.last = now; T.t += dt;
    const g = T.g, W = T.W, H = T.H, t = T.t;
    g.drawImage(T.sky, 0, 0);
    for (const c of T.clouds) { c.x += c.v * dt; if (c.x > W + 10) c.x = -c.w - 10; drawCloud(g, c); }
    // birds: a loose flock of crows, wings up / down
    for (const b of T.birds) {
      b.x += b.v * dt; if (b.x > W + 30) b.x = -40 - Math.random() * 60;
      const y = Math.round(b.y + Math.sin(t * 0.8 + b.ph) * 3), x = Math.round(b.x), up = Math.floor(t * 6 + b.ph) % 2;
      R(g, x, y, 1, 1, '#2a1e2e'); R(g, x - 1, y - up, 1, 1, '#2a1e2e'); R(g, x + 1, y - up, 1, 1, '#2a1e2e'); R(g, x - 2, y - up * 2 + 1 - up, 1, 1, '#2a1e2e'); R(g, x + 2, y - up * 2 + 1 - up, 1, 1, '#2a1e2e');
    }
    // the heli – the only sign that someone is still out there
    const hl = T.heli;
    if (hl.wait > 0) { hl.wait -= dt; if (hl.wait <= 0) { hl.dir = Math.random() < 0.5 ? -1 : 1; hl.x = hl.dir < 0 ? W + 16 : -16; hl.y = T.HY * (0.3 + Math.random() * 0.25); } }
    else {
      hl.x += hl.dir * hl.v * dt;
      if (hl.x < -20 || hl.x > W + 20) hl.wait = 14 + Math.random() * 10;
      else drawHeli(g, Math.round(hl.x), Math.round(hl.y + Math.sin(t * 1.3) * 1.5), hl.dir, t);
    }
    g.drawImage(T.town, 0, 0);
    // the dead, shambling down the street
    for (const z of T.zeds) {
      z.x += z.dir * z.v * dt; if (z.x < -6) z.x = W + 4; if (z.x > W + 6) z.x = -4;
      const x = Math.round(z.x), y = T.street + 2 + z.lane * 2, step = Math.floor(t * 3 + z.ph) % 2, lean = z.dir;
      R(g, x, y - 5, 2, 4, '#3a3440'); R(g, x + (lean > 0 ? 1 : 0), y - 7, 2, 2, '#8aae62'); // body, head
      R(g, x + lean * 2, y - 4, 2, 1, '#2a2430'); // arms out
      R(g, x + step, y - 1, 1, 2, '#1e1a22'); R(g, x + 1 - step, y - 1, 1, 1, '#1e1a22');
    }
    // golden dust motes in the low sun
    for (const m of T.motes) { m.y -= m.v * dt; m.x += Math.sin(t + m.ph) * dt * 2; if (m.y < 0) { m.y = H; m.x = Math.random() * W; } const a = 0.35 + 0.35 * Math.sin(t * 2 + m.ph); g.fillStyle = `rgba(255,220,150,${a})`; g.fillRect(Math.round(m.x), Math.round(m.y), 1, 1); }
    // Glow option (same switch as in game): soft bloom on the bright parts + CSS colour grade
    const glowOn = localStorage.getItem('zi-glow') !== '0';
    T.cv.classList.toggle('glow', glowOn);
    if (glowOn) {
      const bw = T.bl.width, bh = T.bl.height, b = T.bg, b2 = T.bg2;
      b.globalCompositeOperation = 'copy'; b.drawImage(T.cv, 0, 0, bw, bh);
      b.globalCompositeOperation = 'multiply'; b.drawImage(T.bl, 0, 0); b.drawImage(T.bl, 0, 0); b.drawImage(T.bl, 0, 0); // ≈ x⁴: only light sources survive
      b2.globalCompositeOperation = 'copy'; b2.imageSmoothingEnabled = true; b2.drawImage(T.bl, 0, 0, T.bl2.width, T.bl2.height);
      g.save(); g.globalCompositeOperation = 'lighter'; g.imageSmoothingEnabled = true;
      g.globalAlpha = 1; g.drawImage(T.bl, -2, -2, W + 4, H + 4);       // tight halo
      g.globalAlpha = 1; g.drawImage(T.bl2, -6, -6, W + 12, H + 12); g.drawImage(T.bl2, -6, -6, W + 12, H + 12);     // wide, soft halo
      g.restore();
    }
    T.raf = requestAnimationFrame(frame);
  }

  function fit() {
    // landscape: 200 px tall; portrait: 160 px wide and taller – keeps pixels square, the town sits low, sky above
    const vw = innerWidth, vh = innerHeight, asp = vw / vh;
    const W = asp >= 1.1 ? Math.min(520, Math.round(200 * asp)) : 160, H = asp >= 1.1 ? 200 : Math.min(420, Math.round(160 / asp));
    if (W === T.W && H === T.H) return;
    T.W = W; T.H = H; T.cv.width = W; T.cv.height = H;
    T.bl.width = Math.ceil(W / 4); T.bl.height = Math.ceil(H / 4); T.bl2.width = Math.ceil(W / 12); T.bl2.height = Math.ceil(H / 12);
    bake(); setupActors();
  }

  window.ZTitle = {
    mount(cv) { T.cv = cv; T.g = cv.getContext('2d'); T.bl = document.createElement('canvas'); T.bg = T.bl.getContext('2d'); T.bl2 = document.createElement('canvas'); T.bg2 = T.bl2.getContext('2d'); fit(); addEventListener('resize', () => { if (T.on) fit(); else T.W = 0; }); },
    run(on) {
      if (on === T.on) return;
      T.on = on; T.cv.classList.toggle('hidden', !on);
      if (on) { fit(); T.last = 0; T.raf = requestAnimationFrame(frame); } else cancelAnimationFrame(T.raf);
    },
  };
})();
