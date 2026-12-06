const N = 64;
const K = '#0d0812';           // silhouette black
function heliSide(p, x, y, s, col, glass) {
  // side view, nose left; s ~ 1 → about 22px long
  p.ell(x, y, 5 * s, 2.6 * s, col);
  p.rect(Math.round(x + 3 * s), Math.round(y - 1 * s), Math.round(10 * s), Math.max(1, Math.round(1.2 * s)), col);
  p.poly([x + 12 * s, y - 0.5 * s, x + 14 * s, y - 3.5 * s, x + 15 * s, y - 3.5 * s, x + 14 * s, y + 0.6 * s], col);
  p.rect(Math.round(x - 0.5 * s), Math.round(y - 3.6 * s), Math.max(1, Math.round(1.2 * s)), Math.round(1.4 * s), col);
  p.line(x - 10 * s, y - 3.8 * s, x + 10 * s, y - 3.8 * s, col, Math.max(1, 0.6 * s));
  p.line(x - 3.5 * s, y + 3.6 * s, x + 3.5 * s, y + 3.6 * s, col, Math.max(1, 0.6 * s));
  p.line(x - 2.2 * s, y + 2 * s, x - 2.2 * s, y + 3.4 * s, col, 1); p.line(x + 2.2 * s, y + 2 * s, x + 2.2 * s, y + 3.4 * s, col, 1);
  if (glass) p.ell(x - 2.6 * s, y - 0.5 * s, 1.6 * s, 1.2 * s, glass);
}
function skyline(p, base, col, seed, vines) {
  let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let x = -2;
  while (x < N) { const w = 4 + ((r() * 6) | 0), h = 6 + ((r() * 16) | 0); p.rect(x, base - h, w, h + 20, col);
    if (r() < 0.5) p.rect(x + 1, base - h - 2, 1 + ((r() * 2) | 0), 2, col);           // broken edge / antenna
    if (vines) for (let k = 0; k < w; k++) if (r() < 0.45) { const len = 1 + ((r() * h * 0.7) | 0); p.rect(x + k, base - h, 1, len, r() < 0.5 ? vines[0] : vines[1]); }
    x += w; }
}
const designs = {
  // 1 · lone survivor against a giant striped sun, heli crossing it, zombies closing in
  sun(p) {
    p.rect(0, 0, N, N, p.grad([[0, '#1a0f2e'], [16, '#4a1838'], [32, '#b8323a'], [48, '#ff7a3a']]));
    p.circ(32, 30, 21, p.grad([[10, '#fff3a0'], [30, '#ffc24a'], [50, '#ff6a2a']]));
    for (const [y, h] of [[36, 1], [40, 1], [43, 2], [47, 2]]) p.rect(8, y, 48, h, '#d03c3a');
    for (const [y, x0, w] of [[6, 2, 16], [9, 40, 20], [14, 50, 12]]) p.rect(x0, y, w, 1, '#2e1430');
    heliSide(p, 14, 14, 1.0, K); p.set(10, 16, '#fff4b0');
    // low ruined skyline, overgrown
    let sd = 5; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let x = -1; x < N;) { const w = 3 + ((r() * 5) | 0), h = 3 + ((r() * 9) | 0); p.rect(x, 52 - h, w, 20, '#2a0f24'); if (r() < 0.6) p.rect(x + ((r() * w) | 0), 52 - h, 1, 1 + ((r() * 3) | 0), '#3f7a32'); p.rect(x, 52 - h - 1, w, 1, r() < 0.5 ? '#3f7a32' : '#2a0f24'); x += w; }
    p.rect(0, 54, N, 10, K);
    for (let x = 0; x < N; x += 3) p.rect(x, 53, 2, 1, '#2f5e2a');
    // survivor: big clean silhouette, rifle held at the ready, bandana flying
    p.poly([27, 30, 37, 30, 38, 44, 26, 44], K);                                     // torso
    p.poly([26, 43, 31, 43, 28, 58, 24, 58], K); p.poly([33, 43, 38, 43, 41, 58, 37, 58], K);
    p.rect(22, 57, 6, 2, K); p.rect(37, 57, 6, 2, K);
    p.circ(32, 25, 4.2, K); p.rect(30, 28, 4, 3, K);
    p.line(28, 32, 26, 39, K, 3); p.line(36, 32, 41, 36, K, 3);                       // arms
    p.line(23, 41, 48, 29, K, 2.2); p.rect(46, 27, 4, 2, K); p.rect(24, 40, 2, 5, K); // rifle
    p.rect(28, 23, 8, 2, '#d8303a'); p.poly([28, 23, 22, 21, 19, 24, 23, 25, 28, 25], '#d8303a');
    // zombies closing in
    const zom = (x, dir, h) => { p.circ(x, 58 - h, 2.6, K); p.poly([x - 3, 60 - h, x + 3, 60 - h, x + 3 + dir, 64, x - 3 + dir, 64], K); p.line(x, 61 - h, x + dir * 8, 60 - h, K, 1.6); p.line(x, 63 - h, x + dir * 7, 63 - h, K, 1.4); p.set(x + dir, 57 - h, '#ff2a1a'); };
    zom(6, 1, 9); zom(14, 1, 6); zom(58, -1, 9); zom(51, -1, 6);
  },
  // 2 · zombie face in the crosshair
  scope(p) {
    p.rect(0, 0, N, N, p.grad([[0, '#140a14'], [40, '#3a0f18'], [64, '#5a1418']]));
    skyline(p, 64, '#1e0a16', 9, ['#2f5e2a', '#24481f']);
    // head
    p.ell(32, 34, 17, 20, '#5e8a3e');
    p.ell(37, 30, 9, 14, '#7aa852'); p.ell(43, 32, 3, 10, '#9cc86a');
    p.ell(20, 40, 5, 9, '#4a6e30');
    p.poly([14, 22, 18, 10, 28, 12, 34, 8, 42, 12, 50, 18, 46, 20, 36, 16, 26, 18], '#1e1418');     // stringy hair
    p.rect(17, 18, 2, 8, '#1e1418'); p.rect(46, 18, 2, 6, '#1e1418');
    // eyes
    p.ell(25, 33, 5, 4, '#1a0a0a'); p.ell(39, 33, 5, 4, '#1a0a0a');
    p.circ(25, 33, 2.4, '#ff2a1a'); p.circ(39, 33, 2.4, '#ff2a1a'); p.set(26, 32, '#ffe0a0'); p.set(40, 32, '#ffe0a0');
    // nose + mouth + teeth
    p.poly([32, 36, 34, 41, 30, 41], '#3a5a26');
    p.poly([22, 45, 42, 45, 39, 51, 25, 51], '#2a0808');
    for (let x = 24; x < 41; x += 3) { p.rect(x, 45, 2, 2, '#e8dcb0'); p.rect(x + 1, 49, 2, 2, '#c8bc90'); }
    // wounds
    p.rect(18, 28, 1, 6, '#8a1a14'); p.rect(44, 40, 2, 5, '#8a1a14'); p.rect(30, 22, 4, 1, '#8a1a14');
    // crosshair on the left eye
    p.shape((c) => { c.lineWidth = 1.6; c.arc(25, 33, 9, 0, 7); c.stroke(); }, '#ff4a3a');
    p.rect(25, 18, 1, 9, '#ff4a3a'); p.rect(25, 40, 1, 9, '#ff4a3a'); p.rect(10, 33, 9, 1, '#ff4a3a'); p.rect(32, 33, 9, 1, '#ff4a3a');
    // heli with spotlight, top right
    p.circ(51, 11, 8, '#e8c890'); p.circ(53, 9, 2, '#d0ac78'); p.circ(48, 14, 1.4, '#d0ac78');
    heliSide(p, 50, 11, 0.85, K, '#4a5070');
  },
  // 3 · the squad – three armed survivors, burning city, heli
  squad(p) {
    p.rect(0, 0, N, N, p.grad([[0, '#160c26'], [16, '#5a1a3a'], [34, '#e0542e'], [44, '#ffb04a']]));
    for (const [x, y, r] of [[52, 34, 6], [48, 28, 5], [55, 24, 4], [50, 18, 4], [54, 12, 3]]) p.circ(x, y, r, '#2e1a26');   // smoke column
    skyline(p, 40, '#3a1a30', 21, ['#3f7a32', '#2f5e2a']);
    p.rect(46, 36, 4, 4, '#ffcc4a'); p.rect(47, 34, 2, 2, '#fff0a0');          // fire
    p.circ(16, 11, 8, '#f0d8a0'); p.circ(13, 9, 1.6, '#d8bc84');
    heliSide(p, 17, 12, 1.0, K, '#4a5070');
    const skin = ['#e0a070', '#a86a44'];
    const person = (cx, top, jacket, jl, hair, hairFn, gun) => {
      // shoulders/chest
      p.poly([cx - 9, 64, cx - 8, top + 16, cx - 4, top + 13, cx + 4, top + 13, cx + 8, top + 16, cx + 9, 64], jacket);
      p.poly([cx + 2, top + 13, cx + 4, top + 13, cx + 8, top + 16, cx + 9, 64, cx + 4, 64], jl);
      p.rect(cx - 2, top + 10, 4, 4, skin[1]);                                // neck
      p.ell(cx, top + 6, 5, 6, skin[0]); p.rect(cx - 5, top + 6, 2, 4, skin[1]); // head + shade
      p.rect(cx - 3, top + 5, 2, 1, '#1a0f0f'); p.rect(cx + 1, top + 5, 2, 1, '#1a0f0f');   // eyes
      p.rect(cx - 1, top + 9, 3, 1, '#7a3a2a');                               // mouth
      hairFn(cx, top, hair);
      gun(cx, top);
    };
    const gunUp = (cx, top) => { p.rect(cx + 6, top - 6, 2, 22, '#1e1e24'); p.rect(cx + 6, top - 6, 1, 20, '#5a5a68'); p.rect(cx + 5, top + 14, 4, 3, skin[0]); };
    const shotgunShoulder = (cx, top) => { p.line(cx - 10, top + 6, cx - 4, top + 24, '#3a2414', 2); p.line(cx - 12, top + 1, cx - 9, top + 9, '#1e1e24', 2); p.rect(cx - 6, top + 20, 3, 3, skin[0]); };
    const pistol = (cx, top) => { p.rect(cx + 4, top + 22, 8, 3, '#1e1e24'); p.rect(cx + 4, top + 22, 8, 1, '#6a6a78'); p.rect(cx + 4, top + 25, 2, 3, '#1e1e24'); p.rect(cx + 2, top + 23, 3, 3, skin[0]); };
    const capHair = (cx, top, c) => { p.rect(cx - 5, top - 1, 10, 3, c); p.rect(cx - 1, top + 1, 8, 1, c); };
    const bandHair = (cx, top, c) => { p.ell(cx, top + 1, 5, 3, '#2a1a10'); p.rect(cx - 5, top + 2, 10, 2, c); p.poly([cx - 5, top + 2, cx - 9, top + 5, cx - 8, top + 7, cx - 5, top + 4], c); };
    const tailHair = (cx, top, c) => { p.ell(cx, top + 2, 6, 4, c); p.rect(cx - 6, top + 2, 2, 8, c); p.poly([cx + 4, top, cx + 9, top + 2, cx + 8, top + 10, cx + 5, top + 4], c); };
    const fig = p.layer(() => {
      person(13, 34, '#2b6f74', '#4aa0a0', '#3a3a20', capHair, gunUp);
      person(51, 34, '#8a6a2a', '#d0a248', '#e8c060', tailHair, pistol);
      person(32, 28, '#7a2420', '#b03a30', '#d8303a', bandHair, shotgunShoulder);
    });
    p.outline(fig, K);
    // re-draw the middle one's outline crisp over the others
  },
  // 4 · rescue: heli spotlight on a survivor on a car roof, red eyes in the dark
  rescue(p) {
    p.rect(0, 0, N, N, p.grad([[0, '#0c0a1a'], [30, '#1e1430'], [64, '#2a1a2a']]));
    skyline(p, 36, '#1a1226', 33, ['#2f5e2a', '#24481f']);
    for (let i = 0; i < 20; i++) p.set((i * 23) % 60 + 2, 26 + (i * 7) % 10, '#ffb04a');            // a few lit windows
    p.rect(0, 36, N, 28, '#120c18');
    // spotlight cone
    p.poly([21, 16, 18, 50, 44, 50], '#3a3448'); p.poly([21, 16, 24, 50, 38, 50], '#575068');
    // heli big, top
    p.circ(44, 12, 10, '#e8d8b0'); p.circ(40, 9, 2, '#c8b890'); p.circ(47, 16, 1.5, '#c8b890');
    heliSide(p, 30, 12, 1.8, K, '#6070a0');
    p.set(21, 14, '#fffbe0'); p.set(22, 14, '#fffbe0');
    // car
    p.poly([18, 52, 22, 46, 38, 46, 42, 52], '#5a2a2a'); p.rect(14, 52, 32, 6, '#7a3434'); p.rect(14, 52, 32, 1, '#c86a5a');
    p.circ(20, 58, 2.5, K); p.circ(40, 58, 2.5, K); p.rect(24, 47, 12, 4, '#3a4a6a');
    // survivor on the roof, aiming right
    const fig = p.layer(() => {
      p.rect(27, 33, 5, 7, '#2a3a5a'); p.rect(27, 40, 2, 6, '#1e2a40'); p.rect(30, 40, 2, 6, '#1e2a40');
      p.circ(29.5, 30, 2.4, '#e0a070'); p.rect(27, 28, 5, 2, '#d8303a');
      p.line(31, 34, 40, 33, '#2a3a5a', 1.6); p.rect(39, 32, 5, 2, '#1e1e24'); p.rect(44, 32, 2, 1, '#ffe27a');
    });
    p.outline(fig, K);
    // muzzle flash
    p.poly([45, 30, 50, 32, 45, 35, 46, 32], '#ffe27a');
    // zombies: dark shapes with red eyes in the gloom
    const z = (x, y, s) => { p.circ(x, y, 2.4 * s, '#2a3a24'); p.rect(Math.round(x - 2 * s), Math.round(y + 2 * s), Math.round(4 * s), Math.round(5 * s), '#22301e'); p.set(x - 1, y, '#ff2a1a'); p.set(x + 1, y, '#ff2a1a'); };
    for (const [x, y, s] of [[5, 44, 1], [10, 50, 1.2], [3, 56, 1.3], [54, 45, 1], [59, 51, 1.2], [50, 56, 1.3], [8, 40, 0.8], [57, 40, 0.8]]) z(x, y, s);
  },
};
