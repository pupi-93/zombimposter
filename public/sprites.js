/*
 * ZOMBIMPOSTER – procedural pixel-art sprites.
 * Every sprite is a shape function f(u, v) in sprite space (u = forward, v = right,
 * 1 unit = 1 art pixel). Rotations are produced by sampling that function per output
 * pixel, so all 16 directions stay crisp, then a 1px dark outline is added.
 */
(function (root) {
  'use strict';
  const OUTLINE = [10, 10, 14];
  const SIZE = 36, C = SIZE / 2;
  const DIRS = 16;
  const cache = new Map();
  const rgbCache = new Map();

  function rgb(hex) {
    let c = rgbCache.get(hex);
    if (!c) { const n = parseInt(hex.slice(1), 16); c = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; rgbCache.set(hex, c); }
    return c;
  }
  function shade(hex, f) {
    const [r, g, b] = rgb(hex);
    const k = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
    return '#' + ((1 << 24) | (k(r) << 16) | (k(g) << 8) | k(b)).toString(16).slice(1);
  }
  function hash(x, y, s) {
    let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const inEll = (u, v, cu, cv, ru, rv) => { const a = (u - cu) / ru, b = (v - cv) / rv; return a * a + b * b < 1; };

  // ------------------------------------------------------------ gait
  // frames 0..7 = walk cycle, 8..9 = idle (breathing / swaying)
  const TAU = Math.PI * 2;
  const FRAMES = 10;
  function gait(frame) {
    if (frame >= 8) return { walk: false, idle: frame - 8, s: 0, c: 0, p: 0 };
    const p = (frame / 8) * TAU;
    return { walk: true, idle: 0, s: Math.sin(p), c: Math.cos(p), p };
  }
  const rot = (u, v, a) => { const c = Math.cos(a), s = Math.sin(a); return [u * c - v * s, u * s + v * c]; };

  // ------------------------------------------------------------ shapes
  const SKIN = '#b98262', SKIN_D = '#8e5f45', HAIR = '#2a1d16', HAIR_L = '#47332a', BOOT = '#5b4330', BOOT_L = '#7d6147';
  function survivor(u, v, o) {
    const g = gait(o.frame);
    // feet plant while the body sways over the stance foot; shoulders counter-rotate the hips
    const st = 3.4 * g.s;
    const sway = 0.6 * g.s;
    const tw = 0.14 * g.s;
    const bob = g.walk ? 0.35 * Math.abs(g.c) : 0; // head pushes forward on each step
    const breathe = g.walk ? 0 : g.idle * 0.35;
    // pistol held with both hands – stays steady
    if (u >= 5 && u < 11 && v >= 0.5 && v < 2.2) return u >= 10 ? '#121317' : v < 1.2 ? '#6b707c' : '#2b2d34';
    if (u >= 3.6 && u < 5.6 && v >= -0.6 && v < 2.6) return u >= 4.8 ? SKIN : SKIN_D;
    const bv = v - sway * 0.5;
    // head (mostly hair from above, face peeks out front)
    if (inEll(u, bv, 0.3 + bob, 0, 2.9, 2.7)) {
      if (u > 1.9 + bob) return SKIN;
      return u < -0.6 && bv < 0 ? HAIR_L : HAIR;
    }
    const [tu, tv] = rot(u, v - sway, tw);
    // sleeves reaching to the gun
    if (tu >= 0.5 && tu < 4 && ((tv >= 1.6 && tv < 3.8) || (tv >= -2.4 && tv < -0.2))) return tv > 0 ? o.t[1] : o.t[0];
    // torso / jacket
    if (inEll(tu, tv, -0.4, 0, 3.6 + breathe * 0.3, 6.3 + breathe)) return tv < -3.2 ? o.t[2] : tv > 3.2 ? o.t[1] : o.t[0];
    // backpack
    if (tu >= -5.4 && tu < -2.6 && tv >= -3 && tv < 3) return tv < -1.5 ? '#4a4836' : '#38362a';
    // boots: the swinging foot is lifted (lighter, a bit longer – closer to the camera)
    const liftL = g.walk && g.c > 0.2, liftR = g.walk && g.c < -0.2;
    if (v >= -4.2 && v < -1.5 && u >= -1 + st && u < 2.6 + st + (liftL ? 0.6 : 0)) return liftL ? BOOT_L : BOOT;
    if (v >= 1.5 && v < 4.2 && u >= -1 - st && u < 2.6 - st + (liftR ? 0.6 : 0)) return liftR ? BOOT_L : BOOT;
    return null;
  }

  // zombie palettes + gait per kind: walker (limping shamble), runner (lean, raw red, long strides),
  // brute (huge, bloated, heavy stomp with big sway)
  const ZPAL = [
    { skin: '#7f9466', skinD: '#5c6e49', shirt: '#4c5040', shirtD: '#373a2e', hi: '#9fb582', sc: 1, stride: 2.8, sway: 1.1, limp: 0.3, lean: 0, arm: 1.2 },
    { skin: '#a08070', skinD: '#7a564a', shirt: '#5a2626', shirtD: '#3e1a1a', hi: '#c49a86', sc: 0.88, stride: 3.9, sway: 0.5, limp: 0.85, lean: 1.3, arm: 2.2 },
    { skin: '#6f7f63', skinD: '#4d5a43', shirt: '#3b3f46', shirtD: '#2a2d33', hi: '#8fa080', sc: 1.4, stride: 2.3, sway: 1.5, limp: 0.6, lean: -0.3, arm: 0.8 },
  ];
  const BLOOD = '#6a1212', ZBOOT = '#4a4232', ZBOOT_L = '#625843';
  function zombie(u, v, o) {
    const P = ZPAL[o.kind || 0];
    u /= P.sc; v /= P.sc;
    const g = gait(o.frame);
    const dead = o.dead;
    // lurching rhythm: the good leg snaps forward, the bad one drags behind
    const q = g.walk ? Math.sin(g.p + 0.55 * g.s) : 0;
    const sway = dead ? 0 : g.walk ? P.sway * q : (g.idle ? 0.45 : -0.45) * P.sway;
    const lean = dead ? 0 : P.lean + (o.chase ? 0.6 : 0);
    const stR = P.stride * q, stL = -P.stride * P.limp * q - (P.limp < 0.5 ? 0.7 : 0);
    // arms: stretched forward when hunting, hanging when idle, spread when dead; they swing in turn
    const reach = dead ? 0 : (o.chase ? 10 : 4) + lean * 0.5;
    const tv = v - sway * 0.6;
    if (!dead) {
      const swing = g.walk ? P.arm * q : (g.idle ? 0.6 : -0.6);
      for (const side of [-1, 1]) {
        const len = reach + side * swing;
        const av = tv * side;
        if (u >= lean * 0.3 && u < len && av >= 3.6 && av < 5.8) return u > len - 2.2 ? P.skin : side < 0 ? P.skinD : P.skin;
      }
    } else if (u >= -2 && u < 0.5 && Math.abs(v) >= 5 && Math.abs(v) < 10) return Math.abs(v) > 8 ? P.skin : P.skinD;
    // head – tilted to one side, lolls with the sway
    const hv = v - sway * 1.25, hu = u - lean;
    if (inEll(hu, hv, 1.3, -0.5, 3, 2.8)) {
      if (hu > 2.6 && Math.abs(Math.abs(hv + 0.5) - 1.2) < 0.6) return dead ? '#2a1a1a' : '#170c0c';
      const n = hash(Math.round(hu * 2), Math.round(hv * 2), 7);
      if (n > 0.86) return P.hi;
      if (n < 0.1) return BLOOD;
      return hu < 0 ? P.skinD : P.skin;
    }
    // torn shirt with blood (brutes: bloated belly)
    const bw = o.kind === 2 ? 4.6 : 3.8;
    const [bu, bv2] = rot(u - lean * 0.4, tv, dead ? 0 : 0.1 * q);
    if (inEll(bu, bv2, -0.4, 0, bw, 6.4)) {
      const n = hash(Math.round(bu + 20), Math.round(bv2 + 20), 3);
      if (n < 0.13) return BLOOD;
      if (n > 0.9) return P.skinD;
      return bv2 > 2.6 ? P.shirtD : P.shirt;
    }
    // feet: right one steps (lifted while swinging), left one drags flat on the ground
    const liftR = g.walk && Math.cos(g.p + 0.55 * g.s) > 0.3;
    if (v >= 1.5 && v < 4 && u >= -1.4 + stR && u < 2 + stR + (liftR ? 0.5 : 0)) return liftR ? ZBOOT_L : ZBOOT;
    if (v >= -4.3 && v < -1.5 && u >= -1.4 + stL && u < 2 + stL) return ZBOOT;
    return null;
  }

  function shadow(u, v, o) { const k = o.sc || 1; return inEll(u, v, 0, 0, 7 * k, 6 * k) ? '#000000' : null; }

  const SHAPES = { s: survivor, z: zombie, shadow };

  // ------------------------------------------------------------ rasteriser
  function build(type, dir, opts, variant) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = SIZE;
    const g = cv.getContext('2d');
    const img = g.createImageData(SIZE, SIZE);
    const d = img.data;
    const a = (dir / DIRS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const f = SHAPES[type];
    const solid = new Uint8Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const dx = x + 0.5 - C, dy = y + 0.5 - C;
        const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
        const col = f(u, v, opts);
        if (!col) continue;
        let [r, gg, b] = rgb(col);
        if (variant === 'flash') { r = 240; gg = 236; b = 220; }
        if (variant === 'dead') { r *= 0.62; gg *= 0.62; b *= 0.62; }
        const i = (y * SIZE + x) * 4;
        d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = type === 'shadow' ? 110 : 255;
        solid[y * SIZE + x] = 1;
      }
    }
    if (type !== 'shadow') {
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        if (solid[y * SIZE + x]) continue;
        const n = (x > 0 && solid[y * SIZE + x - 1]) || (x < SIZE - 1 && solid[y * SIZE + x + 1]) || (y > 0 && solid[(y - 1) * SIZE + x]) || (y < SIZE - 1 && solid[(y + 1) * SIZE + x]);
        if (!n) continue;
        const i = (y * SIZE + x) * 4;
        d[i] = OUTLINE[0]; d[i + 1] = OUTLINE[1]; d[i + 2] = OUTLINE[2]; d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  function dirIndex(angle) {
    return ((Math.round(angle / ((Math.PI * 2) / DIRS)) % DIRS) + DIRS) % DIRS;
  }

  function survivorSprite(angle, frame, tint, variant) {
    const dir = dirIndex(angle);
    const key = `s|${dir}|${frame}|${tint}|${variant || ''}`;
    let s = cache.get(key);
    if (!s) { s = build('s', dir, { frame, t: [tint, shade(tint, 0.66), shade(tint, 1.25)] }, variant); cache.set(key, s); }
    return s;
  }
  function zombieSprite(angle, frame, chase, variant, kind) {
    const dir = dirIndex(angle);
    kind = kind || 0;
    const key = `z|${dir}|${frame}|${chase ? 1 : 0}|${variant || ''}|${kind}`;
    let s = cache.get(key);
    if (!s) { s = build('z', dir, { frame, chase, dead: variant === 'dead', kind }, variant); cache.set(key, s); }
    return s;
  }
  function shadowSprite(kind) {
    const key = 'shadow|' + (kind || 0);
    let s = cache.get(key);
    if (!s) { s = build('shadow', 0, { sc: kind === 2 ? 1.45 : kind === 1 ? 0.9 : 1 }, ''); cache.set(key, s); }
    return s;
  }
  const scaleOf = (kind) => ZPAL[kind || 0].sc;
  // world units travelled per full walk cycle (matches the stride length on screen)
  const cycleOf = (type, kind) => (type === 'p' ? 88 : [56, 92, 78][kind || 0]);

  root.ZSprites = { SIZE, FRAMES, survivor: survivorSprite, zombie: zombieSprite, shadow: shadowSprite, scaleOf, cycleOf, shade, hash };
})(typeof self !== 'undefined' ? self : this);
