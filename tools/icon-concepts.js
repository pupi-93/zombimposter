// four icon concepts sharing the pixel-art sunset city; drawIcon(x, layer, variant)
function H(x) {
  const h = {};
  let s = 7; h.rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  h.P = (pts, fill) => { x.beginPath(); x.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) x.lineTo(pts[i], pts[i + 1]); x.closePath(); x.fillStyle = fill; x.fill(); };
  h.R = (a, b, w, h2, c) => { x.fillStyle = c; x.fillRect(a, b, w, h2); };
  h.E = (a, b, rx, ry, c, rot) => { x.beginPath(); x.ellipse(a, b, rx, ry, rot || 0, 0, 7); x.fillStyle = c; x.fill(); };
  h.lg = (x0, y0, x1, y1, stops) => { const g = x.createLinearGradient(x0, y0, x1, y1); stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c)); return g; };
  h.limb = (x0, y0, x1, y1, w, c, cl) => { x.lineCap = 'round'; x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke(); if (cl) { x.strokeStyle = cl; x.lineWidth = w * 0.35; x.beginPath(); x.moveTo(x0 + w * 0.25, y0); x.lineTo(x1 + w * 0.25, y1); x.stroke(); } };
  return h;
}
function sky(x, o) {
  const { rnd, P, R, E, lg } = H(x), S = 512, hz = o.hz || 330;
  R(0, 0, S, S, lg(0, 0, 0, hz, ['#24183e', '#5e2a52', '#c4463a', '#f08a40', '#ffc866']));
  let g = x.createRadialGradient(o.sx, o.sy, 10, o.sx, o.sy, 190); g.addColorStop(0, 'rgba(255,236,160,1)'); g.addColorStop(0.3, 'rgba(255,170,80,0.7)'); g.addColorStop(1, 'rgba(255,120,60,0)'); R(0, 0, S, S, g);
  for (let i = 0; i < 30; i++) { const cx = rnd() * S, cy = 30 + rnd() * (hz - 200); E(cx, cy, 40 + rnd() * 60, 9 + rnd() * 12, `rgba(${30 + rnd() * 30 | 0},${15 + rnd() * 15 | 0},${35 + rnd() * 20 | 0},${0.25 + rnd() * 0.3})`); }
  const bld = (a, top, w, base, col, win, ruined) => {
    x.fillStyle = col; x.beginPath(); x.moveTo(a, base); x.lineTo(a, top);
    if (ruined) { for (let k = 0; k <= 6; k++) x.lineTo(a + (w * k) / 6, top + (k % 2 ? 6 + rnd() * 18 : -rnd() * 6)); } else x.lineTo(a + w, top);
    x.lineTo(a + w, base); x.fill();
    if (win) for (let yy = top + 12; yy < base - 6; yy += 11) for (let xx = a + 5; xx < a + w - 6; xx += 10) { const r = rnd(); if (r < 0.07) R(xx, yy, 5, 6, '#ffb24a'); else if (r < 0.7) R(xx, yy, 5, 6, win); }
  };
  const k = (hz - 130) / 200;
  [[0,175,40],[36,140,36],[70,190,30],[98,110,44],[140,165,32],[170,90,48],[216,150,34],[248,75,44],[290,140,30],[318,170,40],[356,100,46],[400,155,34],[432,85,44],[474,160,40]]
    .forEach(([a, t, w]) => bld(a, hz - 210 + t * k * 0.9, w, hz, '#5a2a3c', 'rgba(30,10,25,0.5)', rnd() < 0.5));
  for (const [a, t, w] of o.near || []) {
    bld(a, t, w, hz + 10, '#2a1f2e', '#170f1a', true);
    R(a + w - 7, t, 7, hz + 10 - t, 'rgba(255,140,70,0.25)');
    for (let q = 0; q < w / 7; q++) { const vx = a + rnd() * w, len = 30 + rnd() * 110; for (let l = 0; l < len; l += 6) E(vx + Math.sin(l / 9) * 3, t - 4 + l, 4 + rnd() * 2, 3, ['#2f5e2a', '#3f7a32', '#5a9a3c'][(rnd() * 3) | 0]); }
    for (let q = 0; q < w; q += 6) E(a + q, t + rnd() * 6, 7, 6, ['#365f2c', '#4c8a38', '#6aac46'][(rnd() * 3) | 0]);
  }
  if (o.street !== false) {
    R(0, hz, S, S - hz, lg(0, hz, 0, S, ['#4a3a44', '#2a2028', '#141016']));
    for (let q = 0; q < S; q += 4) { const h = 6 + rnd() * 16; P([q, hz + 10, q + 2, hz + 10 - h, q + 5, hz + 10], ['#3c6e2e', '#4f8a38', '#6aa846'][(rnd() * 3) | 0]); }
    R(0, hz + 6, S, 6, '#3c6e2e');
    g = x.createRadialGradient(o.sx, hz + 40, 10, o.sx, hz + 40, 240); g.addColorStop(0, 'rgba(255,170,90,0.35)'); g.addColorStop(1, 'rgba(255,170,90,0)'); R(0, hz - 30, S, S, g);
  }
}
function heli(x, hx, hy, s, beam) {
  const { P, R, E } = H(x);
  if (beam) { x.save(); x.globalAlpha = 0.22; P([hx - 12 * s, hy + 14 * s, beam[0], beam[1], beam[2], beam[3]], '#fff4c8'); x.restore(); }
  x.save(); x.translate(hx, hy); x.scale(s, s); x.rotate(-0.12);
  const hc = '#120c18';
  E(0, 0, 40, 17, hc); R(28, -6, 66, 7, hc); P([90, -6, 100, -24, 106, -24, 100, 2], hc);
  R(-4, -22, 8, 8, hc); R(-84, -26, 168, 4, hc);
  R(-22, 17, 4, 8, hc); R(16, 17, 4, 8, hc); R(-30, 24, 58, 4, hc);
  E(-20, -3, 13, 8, '#3a3550'); E(-22, -5, 6, 3, '#8a90b0'); E(-34, 8, 5, 5, '#fff8d0');
  x.restore();
}
function vign(x) {
  const g = x.createRadialGradient(256, 240, 170, 256, 256, 380); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(8,0,16,0.6)'); x.fillStyle = g; x.fillRect(0, 0, 512, 512);
}
// --- figures
function survivorBack(x, sx, sy, s, o) {
  const { P, R, E, limb } = H(x); o = o || {};
  x.save(); x.translate(sx, sy); x.scale(s, s);
  E(0, 150, 46, 9, 'rgba(0,0,0,0.5)');
  limb(-10, 80, -16, 146, 17, '#263048', '#3c4a6a'); limb(10, 80, 18, 146, 17, '#263048', '#4a5a80');   // legs, wide stance
  R(-26, 142, 16, 8, '#1a1418'); R(10, 142, 18, 8, '#1a1418');                                        // boots
  P([-24, 0, 24, 0, 22, 84, -22, 84], o.jacket || '#5a3a2a'); P([10, 0, 24, 0, 22, 84, 12, 84], o.lit || '#8a5a3a');  // jacket
  R(-22, 70, 44, 6, '#2a1a12');
  R(18, 4, 6, 76, 'rgba(255,160,90,0.55)');                                                           // rim light
  limb(-22, 8, -30, 70, 13, o.jacket || '#5a3a2a');                                                   // left arm hangs
  limb(22, 8, 30, 66, 13, o.lit || '#8a5a3a');                                                        // right arm, pistol down
  E(31, 72, 7, 7, '#c88a5e');
  R(26, 72, 9, 26, '#24242a'); R(33, 72, 6, 10, '#24242a'); R(28, 74, 3, 22, '#5a5a66');              // pistol pointing down
  R(-7, -6, 14, 8, '#9a6448'); E(0, -22, 17, 19, o.hair || '#1c130e'); E(-17, -20, 4, 6, '#b07a52'); E(17, -20, 4, 6, '#d09a6a');  // back of head
  R(12, -34, 4, 20, 'rgba(255,170,100,0.45)');
  if (o.band) { R(-17, -32, 34, 5, '#c0302a'); P([-2, -30, -10, -14, -4, -14, 3, -28], '#a02822'); }
  x.restore();
}
function survivorAim(x, sx, sy, s, dir, jacket, lit, hair, skin) {
  const { P, R, E, limb } = H(x);
  x.save(); x.translate(sx, sy); x.scale(s * dir, s);
  E(0, 132, 34, 7, 'rgba(0,0,0,0.45)');
  limb(-8, 72, -14, 126, 16, '#26314a', '#3c4a6a'); limb(9, 72, 16, 126, 16, '#26314a', '#3c4a6a');
  P([-20, 0, 20, 0, 22, 76, -22, 76], jacket); P([6, 0, 20, 0, 22, 76, 10, 76], lit);
  R(-22, 60, 44, 6, '#2a1a12');
  limb(10, 10, 54, 6, 13, jacket, lit); limb(-12, 12, 44, 12, 12, jacket);
  E(54, 8, 7, 6, skin); R(56, -2, 32, 9, '#2a2a30'); R(58, 7, 7, 12, '#1d1d22'); R(58, -1, 28, 2, '#7a7a88');
  E(2, -20, 17, 20, skin); E(8, -18, 8, 14, 'rgba(255,190,140,0.6)');
  P([-18, -24, -16, -44, 12, -44, 19, -26, 6, -34], hair);
  R(6, -26, 12, 5, '#0c0a10');
  x.restore();
}
function zombie(x, zx, zy, s, dir) {
  const { P, R, E, limb } = H(x);
  x.save(); x.translate(zx, zy); x.scale(s * (dir || 1), s);
  E(0, 128, 34, 7, 'rgba(0,0,0,0.45)');
  limb(-8, 70, -14, 124, 15, '#2c2832', '#4a4250'); limb(9, 70, 16, 122, 15, '#2c2832');
  P([-22, 0, 20, -4, 24, 74, -20, 76], '#4b4058'); P([10, -2, 20, -4, 24, 74, 14, 74], '#6d5a7a');
  P([-10, 20, 4, 24, -2, 44, -14, 40], '#6e1a1a');
  limb(-16, 8, -62, 14, 13, '#5f7f45', '#89a862'); limb(14, 6, -46, 0, 12, '#6a8c4d', '#93b46a');
  E(0, -20, 19, 22, '#6d8f50'); E(6, -24, 9, 14, '#8daf68');
  E(-8, -22, 4, 3.5, '#ff4a3a'); E(4, -22, 3, 3, '#e03a30');
  R(-12, -8, 12, 4, '#2a0c0c');
  R(-18, -38, 30, 6, '#2a2026');
  x.restore();
}
function hand(x, hx, hy, s, rot) {
  const { P, E, limb } = H(x);
  x.save(); x.translate(hx, hy); x.rotate(rot); x.scale(s, s);
  limb(0, 80, 0, 0, 22, '#5f7f45', '#89a862');
  P([-12, 70, 12, 70, 16, 110, -16, 110], '#4b4058');           // sleeve
  E(0, -8, 14, 12, '#6d8f50');
  for (let f = -2; f <= 2; f++) limb(f * 6, -10, f * 9, -34 - (2 - Math.abs(f)) * 6, 6, '#6d8f50', '#8daf68');
  x.restore();
}
function drawIcon(x, layer, v) {
  const { P, R, E, rnd } = H(x);
  if (v === 'A') {
    if (layer === 'bg') { sky(x, { sx: 256, sy: 250, hz: 330, near: [[-10, 200, 80], [440, 190, 80]] }); heli(x, 370, 110, 0.9, [300, 330, 440, 330]);
      // horde silhouettes far down the road
      for (let i = 0; i < 9; i++) { const zx = 150 + i * 26 + rnd() * 10, zy = 312 + rnd() * 6; E(zx, zy - 22, 6, 7, '#2a1a26'); P([zx - 7, zy - 16, zx + 7, zy - 16, zx + 8, zy + 8, zx - 8, zy + 8], '#2a1a26'); R(zx - 16, zy - 14, 12, 4, '#2a1a26'); }
      return; }
    survivorBack(x, 250, 300, 1.25, { band: 1 });
  }
  if (v === 'B') {
    if (layer === 'bg') { sky(x, { sx: 256, sy: 220, hz: 300, near: [[-10, 170, 80], [440, 160, 80]] }); heli(x, 120, 90, 0.75, null); return; }
    survivorAim(x, 150, 270, 0.95, -1, '#2b6f74', '#4aa0a0', '#2a1a12', '#c88a5e');
    survivorAim(x, 362, 270, 0.95, 1, '#8a6a2a', '#d0a248', '#e6c060', '#e0a880');
    survivorBack(x, 256, 250, 1.1, { band: 1 });
    for (const [hx, r] of [[40, 0.2], [120, -0.15], [400, 0.15], [475, -0.2]]) hand(x, hx, 470, 1.15, r);
  }
  if (v === 'C') {
    if (layer === 'bg') { sky(x, { sx: 330, sy: 230, hz: 330, near: [[-10, 210, 90], [430, 200, 90]] }); heli(x, 380, 90, 0.8, [330, 120, 470, 120]); return; }
    x.save(); x.translate(256, 330);
    P([-170, 190, -150, 90, -80, 50, 80, 50, 150, 90, 170, 190], '#4b4058'); P([40, 50, 80, 50, 150, 90, 170, 190, 90, 190], '#6d5a7a');
    P([-60, 70, -20, 120, -40, 190, -80, 190], '#6e1a1a');
    P([-36, 10, 36, 10, 40, 60, -40, 60], '#56733f');                         // neck
    E(0, -60, 92, 100, '#6d8f50'); E(30, -70, 46, 76, '#8daf68'); E(70, -60, 14, 60, '#b0d084');
    P([-90, -110, -60, -160, 0, -168, 60, -158, 92, -110, 70, -130, 30, -120, 0, -140, -30, -120, -60, -130], '#2a2026');  // stringy hair
    E(-50, -20, 20, 34, '#56733f'); E(-30, -64, 26, 22, '#2a1410'); E(34, -64, 26, 22, '#2a1410');  // sockets
    E(-30, -64, 13, 11, '#ff3a2a'); E(34, -64, 13, 11, '#ff3a2a'); E(-27, -67, 4, 4, '#fff0c0'); E(37, -67, 4, 4, '#fff0c0');
    P([4, -40, 18, -8, -8, -8], '#3e5a2c');
    P([-50, 10, 50, 10, 40, 44, -40, 44], '#2a0c0c');                         // mouth
    for (let t = -40; t <= 30; t += 14) { R(t, 10, 9, 12, '#d8cfa8'); R(t + 3, 34, 8, 10, '#c8bf98'); }
    R(-70, -30, 8, 40, '#7a1a14'); R(50, 20, 8, 30, '#7a1a14');
    x.restore();
  }
  if (v === 'D') {
    if (layer === 'bg') { sky(x, { sx: 300, sy: 200, hz: 300, street: false }); heli(x, 330, 120, 1.25, [300, 150, 150, 300]);
      // the roof top
      R(0, 300, 512, 120, '#2a1f2e'); R(0, 300, 512, 10, '#4a3a44');
      for (let q = 0; q < 512; q += 6) E(q, 302 + rnd() * 4, 8, 6, ['#365f2c', '#4c8a38', '#6aac46'][(rnd() * 3) | 0]);
      R(380, 250, 60, 52, '#3a2c36'); R(380, 250, 60, 6, '#5a4a54');   // roof hut
      // street far below, packed with the horde
      R(0, 420, 512, 92, '#141016');
      for (let i = 0; i < 46; i++) { const zx = rnd() * 520, zy = 430 + rnd() * 80; E(zx, zy, 9, 10, ['#4f6a3c', '#5f7f45', '#3e5530'][(rnd() * 3) | 0]); E(zx - 3, zy - 2, 2, 2, '#ff3a2a'); }
      return; }
    survivorAim(x, 130, 210, 0.85, -1, '#2b6f74', '#4aa0a0', '#2a1a12', '#c88a5e');
    survivorBack(x, 225, 200, 0.9, { band: 1 });
    survivorAim(x, 300, 214, 0.8, 1, '#8a6a2a', '#d0a248', '#e6c060', '#e0a880');
  }
}
function drawTop(x) { vign(x); }
