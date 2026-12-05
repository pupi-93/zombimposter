// redesigns of "Last Stand": silhouette(s) against a big striped disc
function bgDisc(p, o) {
  p.rect(0, 0, N, N, p.grad(o.sky));
  p.circ(o.cx, o.cy, o.r, p.grad(o.disc));
  for (const [y, h] of o.stripes) p.rect(o.cx - o.r, y, o.r * 2, h, o.stripe);
  for (const [y, x0, w] of o.smoke || []) p.rect(x0, y, w, 1, o.smokeCol);
}
function ruins(p, base, col, vine, seed, tall) {
  let sd = seed; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let x = -1; x < N;) { const w = 3 + ((r() * 5) | 0), h = 3 + ((r() * (tall || 9)) | 0); p.rect(x, base - h, w, 30, col);
    if (r() < 0.6) p.rect(x + ((r() * w) | 0), base - h, 1, 1 + ((r() * 4) | 0), vine); p.rect(x, base - h - 1, w, 1, r() < 0.5 ? vine : col);
    if (r() < 0.4) p.set(x + 1, base - h + 2, '#ffb04a'); x += w; }
}
// rifle survivor, feet at (fx, fy), s = scale
function rifleman(p, fx, fy, s, col, band) {
  const X = (v) => fx + v * s, Y = (v) => fy + v * s;
  p.poly([X(-5), Y(-28), X(5), Y(-28), X(6), Y(-14), X(-6), Y(-14)], col);
  p.poly([X(-6), Y(-15), X(-1), Y(-15), X(-4), Y(0), X(-8), Y(0)], col); p.poly([X(1), Y(-15), X(6), Y(-15), X(9), Y(0), X(5), Y(0)], col);
  p.rect(Math.round(X(-10)), Math.round(Y(-1)), Math.round(6 * s), Math.max(1, Math.round(2 * s)), col); p.rect(Math.round(X(5)), Math.round(Y(-1)), Math.round(6 * s), Math.max(1, Math.round(2 * s)), col);
  p.circ(X(0), Y(-33), 4.2 * s, col); p.rect(Math.round(X(-2)), Math.round(Y(-30)), Math.round(4 * s), Math.round(3 * s), col);
  p.line(X(-4), Y(-26), X(-6), Y(-19), col, 3 * s); p.line(X(4), Y(-26), X(9), Y(-22), col, 3 * s);
  p.line(X(-9), Y(-17), X(16), Y(-29), col, 2.2 * s); p.rect(Math.round(X(14)), Math.round(Y(-31)), Math.round(4 * s), Math.max(1, Math.round(2 * s)), col); p.rect(Math.round(X(-8)), Math.round(Y(-18)), Math.max(1, Math.round(2 * s)), Math.round(5 * s), col);
  if (band) { p.rect(Math.round(X(-4)), Math.round(Y(-35)), Math.round(8 * s), Math.max(1, Math.round(2 * s)), band); p.poly([X(-4), Y(-35), X(-10), Y(-37), X(-13), Y(-34), X(-9), Y(-33), X(-4), Y(-33)], band); }
}
// pistol survivor aiming to the side (dir ±1)
function gunner(p, fx, fy, s, col, dir, hair) {
  const X = (v) => fx + v * s * dir, Y = (v) => fy + v * s;
  p.poly([X(-4), Y(-26), X(4), Y(-26), X(5), Y(-13), X(-5), Y(-13)], col);
  p.poly([X(-5), Y(-14), X(0), Y(-14), X(-3), Y(0), X(-7), Y(0)], col); p.poly([X(0), Y(-14), X(5), Y(-14), X(7), Y(0), X(3), Y(0)], col);
  p.circ(X(0), Y(-30), 3.8 * s, col);
  if (hair) p.poly([X(-3), Y(-32), X(-9), Y(-27), X(-7), Y(-25), X(-3), Y(-29)], col);  // ponytail
  p.line(X(2), Y(-24), X(14), Y(-25), col, 2.4 * s); p.rect(Math.round(Math.min(X(13), X(18))), Math.round(Y(-27)), Math.round(5 * s), Math.max(1, Math.round(2 * s)), col);
}
function zom(p, x, y, dir, col, eye) { p.circ(x, y - 4, 2.6, col); p.poly([x - 3, y - 2, x + 3, y - 2, x + 3 + dir, y + 6, x - 3 + dir, y + 6], col); p.line(x, y - 1, x + dir * 8, y - 2, col, 1.6); p.line(x, y + 1, x + dir * 7, y + 1, col, 1.4); p.set(x + dir, y - 5, eye); }
function hand(p, x, y, col, dark) {
  // clawing zombie hand: forearm, palm, four spread fingers, thumb out to the side
  p.rect(x - 2, y + 2, 4, 12, col); p.rect(x - 3, y - 2, 7, 5, col);
  for (const [fx, len] of [[-3, 4], [-1, 6], [1, 6], [3, 4]]) p.rect(x + fx, y - 2 - len, 1, len, col);
  p.rect(x + 4, y, 2, 1, col); p.rect(x + 5, y - 2, 1, 2, col);
  if (dark) { p.rect(x - 2, y + 2, 1, 12, dark); p.rect(x - 3, y - 2, 1, 5, dark); p.set(x, y + 6, '#7a1a14'); }
}

const variants = {
  // 1 · original
  orig(p) { designs.sun(p); },
  // A · toxic green moon, cold night
  toxic(p) {
    bgDisc(p, { sky: [[0, '#050a10'], [20, '#0c1e22'], [44, '#1e4a3a']], cx: 32, cy: 30, r: 21, disc: [[10, '#e8ffb0'], [30, '#9ae05a'], [50, '#3a9a3a']], stripes: [[36, 1], [40, 1], [43, 2], [47, 2]], stripe: '#1e5a32', smoke: [[6, 2, 16], [10, 42, 18]], smokeCol: '#122a2a' });
    heliSide(p, 14, 14, 1.0, K); p.set(10, 16, '#e8ffb0');
    ruins(p, 52, '#08140f', '#2f7a3a', 5);
    p.rect(0, 54, N, 10, K);
    rifleman(p, 32, 58, 1, K, '#d8303a');
    for (const [x, d, h] of [[6, 1, 9], [14, 1, 6], [58, -1, 9], [51, -1, 6]]) zom(p, x, 62 - h, d, K, '#ff2a1a');
  },
  // B · the squad: three silhouettes back to back in front of the sun
  squad(p) {
    bgDisc(p, { sky: [[0, '#1a0f2e'], [16, '#4a1838'], [32, '#b8323a'], [48, '#ff7a3a']], cx: 32, cy: 30, r: 22, disc: [[8, '#fff3a0'], [30, '#ffc24a'], [52, '#ff6a2a']], stripes: [[37, 1], [41, 1], [44, 2], [48, 2]], stripe: '#d03c3a', smoke: [[6, 2, 14], [9, 44, 16]], smokeCol: '#2e1430' });
    // heli: silhouetted against the sun, searchlight + nav lights so it reads at icon size
    heliSide(p, 43, 13, 0.95, K);
    p.set(39, 15, '#fffbe0'); p.set(40, 15, '#fffbe0');
    p.set(57, 9, '#ff2a2a'); p.set(43, 9, '#ff2a2a');
    ruins(p, 52, '#2a0f24', '#3f7a32', 11);
    p.rect(0, 54, N, 10, K);
    gunner(p, 17, 58, 0.9, K, -1, false);
    gunner(p, 47, 58, 0.9, K, 1, true);
    rifleman(p, 32, 58, 1.05, K, '#d8303a');
    for (const [x, y] of [[5, 64], [58, 64]]) hand(p, x, y - 8, '#5a8a40', '#3a5a2a');
  },
  // C · blood moon, survivor fires at a zombie, muzzle flash
  blood(p) {
    bgDisc(p, { sky: [[0, '#0e0610'], [24, '#2a0a14'], [48, '#6a1a1a']], cx: 34, cy: 28, r: 20, disc: [[8, '#ff8a6a'], [28, '#e02a2a'], [48, '#8a0e1a']], stripes: [[34, 1], [38, 1], [41, 2], [45, 2]], stripe: '#3a0a14', smoke: [[8, 2, 18], [13, 44, 18]], smokeCol: '#1a0810' });
    heliSide(p, 42, 14, 1.0, K); p.set(38, 16, '#ffe8c0');
    ruins(p, 56, '#14060c', '#3f7a32', 23, 5);
    p.rect(0, 54, N, 10, K);
    gunner(p, 22, 58, 1.15, K, 1, false);
    p.rect(22 - 4, 58 - 41, 9, 2, '#e8e8e8');                                 // white bandana for contrast
    p.poly([42, 26, 48, 24, 44, 28, 49, 30, 43, 30], '#ffe27a');              // muzzle flash
    p.line(44, 28, 52, 30, '#ffe27a', 1);
    zom(p, 45, 48, -1, K, '#ffe27a'); zom(p, 53, 50, -1, K, '#ffe27a');
  },
  // D · close-up hero, the sun as a halo behind the head, heli above, hands grabbing from below
  hero(p) {
    bgDisc(p, { sky: [[0, '#1a0f2e'], [18, '#5a1a3a'], [36, '#d0442e'], [52, '#ffa040']], cx: 30, cy: 26, r: 18, disc: [[8, '#fff3a0'], [26, '#ffc24a'], [44, '#ff6a2a']], stripes: [[30, 1], [34, 1], [37, 2], [41, 2]], stripe: '#d03c3a', smoke: [[6, 40, 20]], smokeCol: '#2e1430' });
    heliSide(p, 50, 9, 0.85, K); p.set(46, 11, '#fff4b0');
    ruins(p, 46, '#2a0f24', '#3f7a32', 41, 12);
    // head + shoulders silhouette
    p.ell(30, 26, 8, 9.5, K); p.rect(26, 33, 8, 6, K);
    p.poly([6, 64, 9, 44, 20, 38, 40, 38, 51, 44, 54, 64], K);
    p.rect(22, 22, 16, 3, '#d8303a'); p.poly([22, 22, 14, 19, 11, 23, 16, 25, 22, 25], '#d8303a');
    // shotgun over the shoulder
    p.line(40, 46, 60, 14, K, 3); p.rect(58, 11, 3, 4, K);
    // rim light along the shoulders
    for (let x = 10; x < 52; x++) for (let y = 37; y < 50; y++) if (p.get(x, y) === K && p.get(x, y - 1) !== K) { p.set(x, y, '#ff9a4a'); break; }
    for (const x of [4, 16, 46, 58]) hand(p, x, 56, '#2a3a24');
  },
};
