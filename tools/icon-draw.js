// draws the app icon on a 512x512 canvas context
function drawIcon(x) {
  const S = 512;
  const P = (pts, fill, stroke, lw) => { x.beginPath(); x.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) x.lineTo(pts[i], pts[i + 1]); x.closePath(); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.lineWidth = lw || 6; x.strokeStyle = stroke; x.lineJoin = 'round'; x.stroke(); } };
  const R = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(a, b, w, h); };
  const C = (a, b, r, fill, stroke, lw) => { x.beginPath(); x.arc(a, b, r, 0, 7); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.lineWidth = lw || 6; x.strokeStyle = stroke; x.stroke(); } };
  // sky: GTA sunset
  let g = x.createLinearGradient(0, 0, 0, 330);
  g.addColorStop(0, '#2b1748'); g.addColorStop(0.45, '#c2406a'); g.addColorStop(0.8, '#ff8a3d'); g.addColorStop(1, '#ffc65a');
  R(0, 0, S, 340, g);
  // sun with stripes
  x.save(); x.beginPath(); x.arc(300, 225, 100, 0, 7); x.clip();
  g = x.createLinearGradient(0, 125, 0, 325); g.addColorStop(0, '#fff2a8'); g.addColorStop(1, '#ff9a3d'); R(190, 120, 220, 220, g);
  for (let i = 0; i < 6; i++) R(190, 232 + i * 15, 200, 3 + i * 1.6, '#e8566a');
  x.restore();
  // far skyline (hazy purple)
  const far = [[0,210,40],[38,180,34],[70,230,30],[98,160,40],[140,200,30],[168,140,46],[214,190,36],[246,120,40],[284,175,30],[312,215,40],[350,150,44],[392,195,34],[424,135,42],[464,185,48]];
  for (const [a, h, w] of far) R(a, h, w, 340 - h, '#6a2f5e');
  // near skyline: ruined, overgrown
  const near = [[-10,230,70],[56,195,58],[112,250,40],[150,215,52],[400,205,64],[462,240,60]];
  for (const [a, h, w] of near) {
    R(a, h, w, 340 - h, '#2a2236');
    // broken top
    P([a, h, a + w * 0.3, h - 14, a + w * 0.55, h + 6, a + w * 0.8, h - 8, a + w, h], '#2a2236');
    // windows
    for (let yy = h + 14; yy < 320; yy += 22) for (let xx = a + 8; xx < a + w - 10; xx += 16) R(xx, yy, 8, 11, (xx * 7 + yy) % 5 === 0 ? '#ffb347' : '#1a1524');
    // vines and moss
    x.fillStyle = '#4f9a3c';
    for (let k = 0; k < 4; k++) { const vx = a + 6 + ((k * 37 + a) % Math.max(10, w - 12)); const vl = 30 + ((k * 53 + h) % 70); x.fillRect(vx, h - 4, 4, vl); C(vx + 2, h + vl, 5, '#3f8a34'); }
    for (let k = 0; k < w; k += 9) C(a + k, h - 2 + (k % 2) * 3, 7, k % 18 ? '#3f8a34' : '#5fb049');
  }
  // helicopter silhouette
  x.save(); x.translate(110, 92); x.rotate(-0.12);
  x.fillStyle = '#140d1f';
  x.beginPath(); x.ellipse(0, 0, 42, 18, 0, 0, 7); x.fill();
  R(30, -6, 70, 8, '#140d1f'); R(94, -20, 8, 26, '#140d1f');
  R(-6, -24, 8, 8, '#140d1f'); R(-75, -28, 150, 4, '#140d1f');
  R(-20, 18, 4, 10, '#140d1f'); R(16, 18, 4, 10, '#140d1f'); R(-30, 26, 60, 4, '#140d1f');
  x.fillStyle = '#ffe79a'; x.beginPath(); x.ellipse(-22, -2, 12, 8, 0, 0, 7); x.fill();
  x.restore();
  // searchlight beam
  x.save(); x.globalAlpha = 0.18; P([88, 110, 40, 340, 170, 340], '#fff6c0'); x.restore();
  // ground: cracked road with grass
  g = x.createLinearGradient(0, 330, 0, S); g.addColorStop(0, '#3a3440'); g.addColorStop(1, '#1d1922'); R(0, 330, S, 182, g);
  R(0, 330, S, 10, '#3f8a34');
  for (let k = 0; k < S; k += 14) P([k, 340, k + 5, 326 - (k * 13 % 12), k + 10, 340], '#5fb049');
  x.strokeStyle = '#ffcc4d'; x.lineWidth = 6; x.setLineDash([30, 26]); x.beginPath(); x.moveTo(0, 430); x.lineTo(S, 400); x.stroke(); x.setLineDash([]);
  x.strokeStyle = '#141018'; x.lineWidth = 3; x.beginPath(); x.moveTo(300, 360); x.lineTo(330, 390); x.lineTo(318, 420); x.moveTo(330, 390); x.lineTo(370, 396); x.stroke();
  // zombie (mid-right)
  const zombie = (zx, zy, s) => {
    x.save(); x.translate(zx, zy); x.scale(s, s);
    const o = '#120c16', sk = '#7fae5a', cl = '#5a4a6e';
    P([-18, 0, 18, 0, 22, 70, -22, 70], cl, o, 5);           // torso
    P([-16, 70, -4, 70, -6, 120, -20, 120], '#3a3448', o, 5); // legs
    P([4, 70, 16, 70, 20, 120, 6, 120], '#3a3448', o, 5);
    P([-16, 6, -70, 14, -70, 26, -14, 22], sk, o, 5);         // arms reaching
    P([14, 4, -50, -4, -52, 8, 14, 18], sk, o, 5);
    C(0, -18, 20, sk, o, 5);                                 // head
    C(-8, -20, 4, '#ff3b3b'); C(6, -20, 4, '#ff3b3b');
    R(-8, -8, 14, 4, '#3a0d0d');
    R(-4, 20, 6, 16, '#8a1a1a'); R(8, 40, 5, 12, '#8a1a1a'); // blood
    x.restore();
  };
  zombie(438, 300, 0.9);
  zombie(480, 316, 0.7);
  // survivor helper
  const surv = (sx, sy, s, col, hair, aim, flip) => {
    x.save(); x.translate(sx, sy); x.scale(flip ? -s : s, s);
    const o = '#120c16';
    P([-20, 0, 20, 0, 24, 74, -24, 74], col, o, 6);
    P([-20, 74, -4, 74, -6, 130, -22, 130], '#2c3b5a', o, 6);
    P([4, 74, 20, 74, 22, 130, 6, 130], '#2c3b5a', o, 6);
    C(0, -20, 21, '#d9a07a', o, 6);
    P([-22, -24, -18, -44, 18, -44, 22, -26, 4, -34], hair, o, 5);
    // arm + gun
    x.save(); x.translate(16, 12); x.rotate(aim);
    P([0, -7, 46, -7, 46, 7, 0, 7], col, o, 5);
    P([42, -12, 80, -12, 80, -2, 56, -2, 54, 14, 44, 14], '#2a2a30', o, 4);
    x.restore();
    x.restore();
  };
  surv(282, 262, 0.72, '#2f8f8f', '#2a1a12', -0.05, false);
  surv(350, 278, 0.66, '#c9a548', '#f0d070', 0.05, false);
  // foreground hero: big, half-body, pistol up – GTA cover style
  x.save(); x.translate(118, 372);
  const o = '#0d0910';
  // jacket body
  P([-95, 160, -70, 30, -30, 0, 40, 0, 80, 30, 105, 160], '#b02a2a', o, 8);
  P([-30, 0, 0, 60, 40, 0], '#f2e6d0', o, 6);                // shirt
  P([-30, 0, -52, 22, -14, 70, 0, 60], '#8a1c1c', o, 6);       // collar
  P([40, 0, 62, 22, 14, 70, 0, 60], '#8a1c1c', o, 6);
  P([70, 34, 98, 150, 88, 150, 62, 40], '#ff8a5a');             // rim light
  R(-4, 60, 8, 100, o);
  // neck + head
  P([-16, -20, 16, -20, 18, 6, -18, 6], '#c98b62', o, 7);
  x.beginPath(); x.ellipse(0, -62, 44, 52, 0.05, 0, 7); x.fillStyle = '#d99b70'; x.fill(); x.lineWidth = 8; x.strokeStyle = o; x.stroke();
  P([-46, -70, -40, -112, 0, -126, 40, -112, 46, -72, 30, -94, -10, -98], '#1d120c', o, 6); // hair
  R(-30, -70, 60, 16, '#111');                                // shades
  R(-26, -68, 22, 10, '#ff6a8a'); R(4, -68, 22, 10, '#ff6a8a');
  P([-20, -30, 20, -30, 14, -24, -14, -24], '#7a3b2a');       // mouth
  R(-30, -40, 8, 6, '#8a1a1a');                               // scratch
  // raised arm with pistol
  P([60, 40, 110, 26, 150, -50, 124, -66, 88, -4, 50, 10], '#b02a2a', o, 8);
  // pistol held up next to the face, muzzle to the sky
  x.save(); x.translate(112, -60); x.rotate(-1.45);
  P([-6, -14, 78, -14, 78, 6, -6, 6], '#33333b', o, 7);        // slide
  R(4, -10, 60, 4, '#5a5a66');                                 // highlight
  P([-4, 4, 22, 4, 18, 42, -8, 40], '#2a2a30', o, 7);          // grip
  P([22, 6, 32, 6, 30, 18, 20, 18], null, o, 5);               // trigger guard
  x.restore();
  C(136, -62, 20, '#d99b70', o, 7);                            // fist
  x.restore();
  // vignette
  g = x.createRadialGradient(256, 256, 180, 256, 256, 380); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(10,0,20,0.55)'); R(0, 0, S, S, g);
}
if (typeof module !== 'undefined') module.exports = drawIcon;
