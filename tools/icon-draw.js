// painterly 512px scene; render step pixelates it to a 128px pixel-art icon
function drawIcon(x, layer) {
  const S = 512, rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const P = (pts, fill) => { x.beginPath(); x.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) x.lineTo(pts[i], pts[i + 1]); x.closePath(); x.fillStyle = fill; x.fill(); };
  const R = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
  const E = (a, b, rx, ry, c, rot) => { x.beginPath(); x.ellipse(a, b, rx, ry, rot || 0, 0, 7); x.fillStyle = c; x.fill(); };
  const lg = (x0, y0, x1, y1, stops) => { const g = x.createLinearGradient(x0, y0, x1, y1); stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c)); return g; };
  if (layer === 'bg') {
  // --- sky: smoky dusk
  R(0, 0, S, S, lg(0, 0, 0, 330, ['#24183e', '#5e2a52', '#c4463a', '#f08a40', '#ffc866']));
  // sun disc behind haze
  let g = x.createRadialGradient(330, 250, 10, 330, 250, 170); g.addColorStop(0, 'rgba(255,230,150,1)'); g.addColorStop(0.25, 'rgba(255,170,80,0.7)'); g.addColorStop(1, 'rgba(255,120,60,0)'); R(0, 0, S, S, g);
  // smoke clouds
  for (let i = 0; i < 40; i++) { const cx = rnd() * S, cy = 40 + rnd() * 140; E(cx, cy, 40 + rnd() * 60, 10 + rnd() * 14, `rgba(${30 + rnd() * 30|0},${15 + rnd() * 15|0},${35 + rnd() * 20|0},${0.25 + rnd() * 0.3})`); }
  // smoke column from distant fire
  for (let i = 0; i < 14; i++) E(450 - i * 6 + rnd() * 10, 280 - i * 18, 18 + i * 3, 14 + i * 2, `rgba(40,30,40,${0.5 - i * 0.025})`);
  // --- far skyline
  const bld = (a, top, w, base, col, win, ruined) => {
    x.fillStyle = col; x.beginPath(); x.moveTo(a, base); x.lineTo(a, top);
    if (ruined) { for (let k = 0; k <= 6; k++) x.lineTo(a + (w * k) / 6, top + (k % 2 ? 6 + rnd() * 18 : -rnd() * 6)); } else x.lineTo(a + w, top);
    x.lineTo(a + w, base); x.fill();
    if (win) for (let yy = top + 12; yy < base - 6; yy += 10) for (let xx = a + 4; xx < a + w - 5; xx += 8) { const r = rnd(); if (r < 0.06) R(xx, yy, 4, 6, '#ffb24a'); else if (r < 0.7) R(xx, yy, 4, 6, win); }
  };
  [[0,175,34],[30,150,30],[58,190,26],[80,120,36],[118,165,28],[146,100,40],[188,150,30],[216,85,36],[254,140,26],[278,175,34],[310,110,40],[352,160,30],[384,95,38],[424,150,30],[452,125,36],[488,170,30]]
    .forEach(([a, t, w]) => bld(a, t + 20, w, 330, '#5a2a3c', 'rgba(30,10,25,0.5)', rnd() < 0.5));
  // near skyline with overgrowth
  const near = [[-6,205,64],[56,175,52],[110,230,44],[392,190,58],[452,220,64]];
  for (const [a, t, w] of near) {
    bld(a, t, w, 340, '#2a1f2e', '#170f1a', true);
    R(a + w - 6, t, 6, 340 - t, 'rgba(255,140,70,0.25)'); // sun-side rim
    // ivy: clusters of leaves running down
    for (let k = 0; k < w / 6; k++) {
      const vx = a + rnd() * w; let vy = t - 4; const len = 30 + rnd() * 110;
      for (let l = 0; l < len; l += 5) { E(vx + Math.sin(l / 9) * 3, vy + l, 3 + rnd() * 2, 2.5, ['#2f5e2a', '#3f7a32', '#5a9a3c'][(rnd() * 3) | 0]); }
    }
    for (let k = 0; k < w; k += 5) E(a + k, t + rnd() * 6, 6, 5, ['#365f2c', '#4c8a38', '#6aac46'][(rnd() * 3) | 0]);
  }
  // --- helicopter with searchlight
  x.save(); x.globalAlpha = 0.22; P([96, 112, 30, 345, 200, 345], '#fff4c8'); x.restore();
  x.save(); x.translate(112, 96); x.rotate(-0.12);
  const hc = '#120c18';
  E(0, 0, 40, 17, hc); R(28, -6, 66, 7, hc); P([90, -6, 100, -24, 106, -24, 100, 2], hc);
  R(-4, -22, 8, 8, hc); R(-80, -25, 160, 3, 'rgba(18,12,24,0.8)');
  R(-22, 17, 3, 8, hc); R(16, 17, 3, 8, hc); R(-30, 24, 58, 3, hc);
  E(-20, -3, 13, 8, '#3a3550'); E(-22, -5, 6, 3, '#8a90b0');
  E(-34, 8, 4, 4, '#fff8d0');
  x.restore();
  // --- street
  R(0, 330, S, 182, lg(0, 330, 0, S, ['#4a3a44', '#2a2028', '#141016']));
  for (let k = 0; k < S; k += 3) { const h = 6 + rnd() * 14; P([k, 340, k + 2, 340 - h, k + 4, 340], ['#3c6e2e', '#4f8a38', '#6aa846'][(rnd() * 3) | 0]); }
  R(0, 336, S, 6, '#3c6e2e');
  x.save(); x.globalAlpha = 0.8; for (let i = 0; i < 8; i++) R(i * 72 - 10, 420 - i * 3.5, 40, 5, '#c8a040'); x.restore();
  // light pool on the street
  g = x.createRadialGradient(300, 360, 10, 300, 360, 220); g.addColorStop(0, 'rgba(255,170,90,0.35)'); g.addColorStop(1, 'rgba(255,170,90,0)'); R(0, 300, S, 212, g);
  }
  // --- figures: shaded body parts
  const limb = (x0, y0, x1, y1, w, c, cl) => { x.lineCap = 'round'; x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke(); if (cl) { x.strokeStyle = cl; x.lineWidth = w * 0.35; x.beginPath(); x.moveTo(x0 + w * 0.25, y0 - w * 0.2); x.lineTo(x1 + w * 0.25, y1 - w * 0.2); x.stroke(); } };
  const zombie = (zx, zy, s, tint) => {
    x.save(); x.translate(zx, zy); x.scale(s, s);
    E(0, 128, 34, 7, 'rgba(0,0,0,0.45)');
    limb(-8, 70, -14, 124, 15, '#2c2832', '#4a4250'); limb(9, 70, 16, 122, 15, '#2c2832');
    P([-22, 0, 20, -4, 24, 74, -20, 76], '#4b4058'); P([10, -2, 20, -4, 24, 74, 14, 74], '#6d5a7a');   // torn shirt
    P([-10, 20, 4, 24, -2, 44, -14, 40], '#6e1a1a');
    limb(-16, 8, -62, 14, 13, '#5f7f45', '#89a862'); limb(14, 6, -46, 0, 12, '#6a8c4d', '#93b46a');  // reaching arms
    E(0, -20, 19, 22, '#6d8f50'); E(6, -24, 9, 14, '#8daf68'); E(-6, -10, 12, 8, '#56733f');
    E(-8, -22, 4, 3.5, '#ff4a3a'); E(-8, -22, 1.5, 1.5, '#fff0c0'); E(-22 + 18, -22, 3, 3, '#e03a30');
    R(-12, -8, 12, 4, '#2a0c0c'); R(-10, -8, 2, 3, '#ddd'); R(-5, -8, 2, 3, '#ddd');
    R(-18, -38, 30, 6, '#2a2026'); // stringy hair
    x.restore();
  };
  if (layer !== 'fg') return;
  zombie(470, 300, 0.75); zombie(420, 292, 0.95); 
  const surv = (sx, sy, s, jacket, jl, hair, skin) => {
    x.save(); x.translate(sx, sy); x.scale(s, s);
    E(0, 132, 34, 7, 'rgba(0,0,0,0.45)');
    limb(-8, 72, -12, 126, 16, '#26314a', '#3c4a6a'); limb(9, 72, 14, 126, 16, '#26314a', '#3c4a6a');
    P([-22, 0, 22, 0, 24, 76, -24, 76], jacket); P([8, 0, 22, 0, 24, 76, 12, 76], jl);
    R(-24, 60, 48, 6, '#2a1a12');                                     // belt
    limb(10, 10, 52, 8, 13, jacket, jl); limb(-14, 12, 40, 14, 12, jacket);   // two-handed aim
    E(52, 10, 7, 6, skin); R(54, 0, 30, 9, '#2a2a30'); R(56, 9, 7, 12, '#1d1d22'); R(56, 1, 26, 2, '#5a5a66');
    E(0, -20, 17, 20, skin); E(6, -18, 8, 14, 'rgba(255,190,140,0.6)');
    P([-18, -24, -16, -44, 12, -44, 19, -26, 6, -34], hair);
    E(8, -22, 2.5, 2.5, '#1a1010');
    x.restore();
  };
  surv(256, 268, 0.66, '#2b6f74', '#4aa0a0', '#2a1a12', '#c88a62');
  surv(330, 276, 0.62, '#8a6a2a', '#d0a248', '#e6c060', '#e0a880');
  // --- hero, close-up, lower left, rim-lit by the sunset
  x.save(); x.translate(130, 370);
  // jacket body
  P([-130, 170, -100, 40, -52, 6, 52, 6, 104, 40, 128, 170], '#4a3026');
  P([30, 6, 52, 6, 104, 40, 128, 170, 70, 170], '#7a4c34');               // lit side
  P([96, 36, 106, 42, 128, 170, 116, 170], '#e08a50');                    // rim
  P([-40, 6, 0, 76, 40, 6, 22, 0, 0, 30, -22, 0], '#5e6a44');              // olive shirt
  P([-52, 6, -76, 28, -30, 100, 0, 76, -40, 6], '#2a1e1a'); P([52, 6, 76, 28, 30, 100, 0, 76, 40, 6], '#4a3226'); // lapels
  R(-60, 50, 22, 14, '#6a5a40'); // patch
  // neck + head
  P([-18, -24, 18, -24, 20, 10, -20, 10], '#9a6448');
  x.beginPath(); x.ellipse(0, -70, 40, 46, 0.04, 0, 7); x.fillStyle = '#c98a5e'; x.fill(); P([-38, -62, 38, -62, 24, -26, 0, -18, -24, -26], '#c98a5e');
  E(16, -64, 24, 42, '#e6a676', 0.05);                                    // lit cheek
  E(38, -62, 6, 34, '#f0b080', 0.1);                                      // rim
  P([-34, -50, 34, -50, 22, -24, 0, -16, -22, -24], 'rgba(50,28,20,0.7)');                             // stubble
  P([-42, -84, -46, -112, -30, -104, -26, -132, -10, -114, 2, -138, 14, -116, 30, -132, 34, -110, 48, -116, 42, -86, 10, -100, -20, -96], '#1c130e');    // hair
  P([14, -116, 30, -132, 34, -110, 48, -116, 42, -94, 30, -104], '#4a2e1a');
  P([-44, -98, 44, -94, 44, -84, -44, -88], '#c0302a'); P([-44, -92, -62, -80, -58, -72, -42, -86], '#a02822'); P([-44, -98, 44, -94, 44, -92, -44, -96], '#ff5a4a');
  P([-36, -84, -4, -84, -6, -66, -32, -68], '#0c0a10'); P([4, -84, 36, -84, 34, -68, 8, -66], '#0c0a10'); R(-6, -82, 12, 5, '#0c0a10');        // shades
  R(-30, -81, 14, 5, '#ffb070'); R(10, -81, 16, 5, '#ffb070'); R(-30, -76, 6, 3, '#ff6a8a'); R(12, -76, 6, 3, '#ff6a8a');
  P([-14, -38, 14, -40, 10, -34, -10, -33], '#2a120c');                   // mouth
  R(-36, -54, 3, 14, '#7a1a14'); R(-33, -50, 3, 4, '#7a1a14');            // scar
  P([0, -66, 8, -50, -4, -50], '#8a5438'); R(-4, -52, 12, 3, '#f0b888');                                            // nose shade
  // arm stretched out to the right, pistol aimed at the zombies, muzzle flash
  limb(86, 40, 150, 0, 36, '#4a3026', '#6a4634');
  limb(150, 0, 200, -18, 30, '#4a3026', '#7a5040');
  E(206, -20, 16, 15, '#c88a5e'); E(210, -24, 7, 6, '#eab080');
  R(200, -42, 64, 16, '#2c2c34'); R(202, -40, 60, 4, '#9a9aaa'); R(256, -42, 8, 16, '#1d1d22');   // slide
  P([200, -28, 218, -28, 214, 0, 198, -2], '#24242a');                                              // grip
  // flash
  P([266, -46, 300, -52, 282, -38, 316, -34, 282, -28, 300, -14, 266, -24], '#ffe27a');
  P([266, -40, 286, -40, 276, -34, 290, -30, 266, -30], '#fff8e0');
  x.restore(); }
function drawTop(x) {
  const S = 512, R = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
  let g;
  const lg = (x0, y0, x1, y1, stops) => { const g = x.createLinearGradient(x0, y0, x1, y1); stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c)); return g; };
  // ground fog + vignette
  g = lg(0, 300, 0, 380, ['rgba(255,150,90,0)', 'rgba(255,150,90,0.18)', 'rgba(255,150,90,0)']); R(0, 300, S, 80, g);
  g = x.createRadialGradient(280, 250, 150, 256, 256, 380); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(8,0,16,0.6)'); R(0, 0, S, S, g);
}
if (false) {}
if (typeof module !== 'undefined') module.exports = drawIcon;
