/*
 * ZOMBIMPOSTER – procedural pixel-art sprites.
 * Every sprite is a shape function f(u, v) in sprite space (u = forward, v = right,
 * 1 unit = 1 art pixel). Rotations are produced by sampling that function per output
 * pixel, so all 16 directions stay crisp, then a 1px dark outline is added.
 */
(function (root) {
  'use strict';
  const OUTLINE = [10, 10, 14];
  const SIZE = 28, C = SIZE / 2;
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

  // ------------------------------------------------------------ shapes
  const SKIN = '#b98262', SKIN_D = '#8e5f45', HAIR = '#2a1d16', HAIR_L = '#47332a', BOOT = '#1b1d24';
  function survivor(u, v, o) {
    const st = [0, 1.6, 0, -1.6][o.frame];
    // pistol held with both hands
    if (u >= 5 && u < 11 && v >= 0.5 && v < 2.2) return u >= 10 ? '#121317' : v < 1.2 ? '#6b707c' : '#2b2d34';
    if (u >= 3.6 && u < 5.6 && v >= -0.6 && v < 2.6) return u >= 4.8 ? SKIN : SKIN_D;
    // head (mostly hair from above, face peeks out front)
    if (inEll(u, v, 0.3, 0, 2.9, 2.7)) {
      if (u > 1.9) return SKIN;
      return u < -0.6 && v < 0 ? HAIR_L : HAIR;
    }
    // sleeves reaching to the gun
    if (u >= 0.5 && u < 4 && ((v >= 1.6 && v < 3.8) || (v >= -2.4 && v < -0.2))) return v > 0 ? o.t[1] : o.t[0];
    // torso / jacket
    if (inEll(u, v, -0.4, 0, 3.6, 6.3)) return v < -3.2 ? o.t[2] : v > 3.2 ? o.t[1] : o.t[0];
    // backpack
    if (u >= -5.4 && u < -2.6 && v >= -3 && v < 3) return v < -1.5 ? '#4a4836' : '#38362a';
    // boots
    if (v >= -4 && v < -1.5 && u >= -1 + st && u < 2.6 + st) return BOOT;
    if (v >= 1.5 && v < 4 && u >= -1 - st && u < 2.6 - st) return BOOT;
    return null;
  }

  const Z_SKIN = '#7f9466', Z_SKIN_D = '#5c6e49', Z_SHIRT = '#4c5040', Z_SHIRT_D = '#373a2e', BLOOD = '#6a1212';
  function zombie(u, v, o) {
    const st = [0, 1.3, 0, -1.3][o.frame];
    const dead = o.dead;
    // arms: stretched forward when hunting, hanging when idle, spread when dead
    const reach = dead ? 0 : o.chase ? 10 : 4;
    if (!dead) {
      for (const side of [-1, 1]) {
        const len = reach + side * st * 0.9;
        if (u >= 0 && u < len && v * side >= 3.6 && v * side < 5.8) return u > len - 2.2 ? Z_SKIN : side < 0 ? Z_SKIN_D : Z_SKIN;
      }
    } else {
      if (u >= -2 && u < 0.5 && Math.abs(v) >= 5 && Math.abs(v) < 10) return Math.abs(v) > 8 ? Z_SKIN : Z_SKIN_D;
    }
    // head – tilted to one side
    if (inEll(u, v, 1.3, -0.5, 3, 2.8)) {
      if (u > 2.6 && Math.abs(Math.abs(v + 0.5) - 1.2) < 0.6) return dead ? '#2a1a1a' : '#170c0c';
      const n = hash(Math.round(u * 2), Math.round(v * 2), 7);
      if (n > 0.86) return '#9fb582';
      if (n < 0.1) return BLOOD;
      return u < 0 ? Z_SKIN_D : Z_SKIN;
    }
    // torn shirt with blood
    if (inEll(u, v, -0.4, 0, 3.8, 6.4)) {
      const n = hash(Math.round(u + 20), Math.round(v + 20), 3);
      if (n < 0.13) return BLOOD;
      if (n > 0.9) return Z_SKIN_D;
      return v > 2.6 ? Z_SHIRT_D : Z_SHIRT;
    }
    if (v >= -4 && v < -1.5 && u >= -1.4 + st && u < 2 + st) return '#29251f';
    if (v >= 1.5 && v < 4 && u >= -1.4 - st && u < 2 - st) return '#29251f';
    return null;
  }

  function shadow(u, v) { return inEll(u, v, 0, 0, 7, 6) ? '#000000' : null; }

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
  function zombieSprite(angle, frame, chase, variant) {
    const dir = dirIndex(angle);
    const key = `z|${dir}|${frame}|${chase ? 1 : 0}|${variant || ''}`;
    let s = cache.get(key);
    if (!s) { s = build('z', dir, { frame, chase, dead: variant === 'dead' }, variant); cache.set(key, s); }
    return s;
  }
  function shadowSprite() {
    let s = cache.get('shadow');
    if (!s) { s = build('shadow', 0, {}, ''); cache.set('shadow', s); }
    return s;
  }

  root.ZSprites = { SIZE, survivor: survivorSprite, zombie: zombieSprite, shadow: shadowSprite, shade, hash };
})(typeof self !== 'undefined' ? self : this);
