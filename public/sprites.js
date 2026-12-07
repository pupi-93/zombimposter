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
  // frames 0..7 = walk cycle, 8..9 = idle (breathing / swaying), 10..11 = idle twitch (zombies)
  const TAU = Math.PI * 2;
  const FRAMES = 12;
  function gait(frame) {
    if (frame >= 8) return { walk: false, idle: (frame - 8) % 2, twitch: frame >= 10, s: 0, c: 0, p: 0 };
    const p = (frame / 8) * TAU;
    return { walk: true, idle: 0, twitch: false, s: Math.sin(p), c: Math.cos(p), p };
  }
  const rot = (u, v, a) => { const c = Math.cos(a), s = Math.sin(a); return [u * c - v * s, u * s + v * c]; };

  // ------------------------------------------------------------ shapes
  const SKIN = '#b98262', SKIN_D = '#8e5f45', HAIR = '#2a1d16', HAIR_L = '#47332a', BOOT = '#5b4330', BOOT_L = '#7d6147';
  const GUN = (u, v) => (u >= 10 ? '#121317' : v < 1.2 ? '#6b707c' : '#2b2d34');
  // o: frame, t (tints), recoil, reload (1 = fetching a magazine, 2 = slapping it in), dead
  function survivor(u, v, o) {
    const g = gait(o.frame);
    const dead = o.dead;
    // feet plant while the body sways over the stance foot; shoulders counter-rotate the hips
    const st = dead ? 0 : 3.4 * g.s;
    const sway = dead ? 0 : 0.6 * g.s;
    const tw = dead ? 0 : 0.14 * g.s;
    const bob = g.walk && !dead ? 0.35 * Math.abs(g.c) : 0; // head pushes forward on each step
    const breathe = g.walk || dead ? 0 : g.idle * 0.35;
    const rc = o.recoil ? 1.6 : 0; // the pistol kicks back into the hands
    if (dead) {
      // dropped pistol next to the body, arms flung out
      if (u >= 3 && u < 8 && v >= 6.5 && v < 8) return GUN(u + 3, v - 6);
      if (u >= -1 && u < 1.6 && Math.abs(v) >= 5 && Math.abs(v) < 9.5) return Math.abs(v) > 8 ? SKIN : v > 0 ? o.t[1] : o.t[0];
    } else if (o.reload) {
      // pistol lowered and canted to the right, left hand fetches a fresh magazine from the belt
      if (u >= 2 && u < 6.5 && v >= 2.6 && v < 4.2) return u >= 5.6 ? '#121317' : v < 3.2 ? '#6b707c' : '#2b2d34';
      if (u >= 0.8 && u < 2.6 && v >= 2.4 && v < 4.6) return SKIN;
      if (o.reload === 1) {
        if (u >= -1.2 && u < 0.8 && v >= -4.8 && v < -2.8) return SKIN;
        if (u >= -0.6 && u < 0.4 && v >= -3.8 && v < -2.2) return '#2b2d34';
      } else if (u >= 2.2 && u < 4 && v >= 1 && v < 2.8) return SKIN_D;
    } else {
      // pistol held with both hands – stays steady
      if (u >= 5 - rc && u < 11 - rc && v >= 0.5 && v < 2.2) return GUN(u + rc, v);
      if (u >= 3.6 - rc && u < 5.6 - rc && v >= -0.6 && v < 2.6) return u >= 4.8 - rc ? SKIN : SKIN_D;
    }
    const bv = v - sway * 0.5;
    // head (mostly hair from above, face peeks out front)
    if (inEll(u, bv, 0.3 + bob - rc * 0.3, 0, 2.9, 2.7)) {
      if (u > 1.9 + bob - rc * 0.3 && !dead) return SKIN;
      return u < -0.6 && bv < 0 ? HAIR_L : HAIR;
    }
    const [tu, tv] = rot(u, v - sway, tw);
    // sleeves reaching to the gun (or the magazine)
    if (!dead) {
      if (o.reload === 1) {
        if (tu >= 0.5 && tu < 3 && tv >= 1.6 && tv < 3.8) return o.t[1];
        if (tu >= -1 && tu < 1.5 && tv >= -4.4 && tv < -2.2) return o.t[0];
      } else if (tu >= 0.5 && tu < 4 - rc && ((tv >= 1.6 && tv < 3.8) || (tv >= -2.4 && tv < -0.2))) return tv > 0 ? o.t[1] : o.t[0];
    }
    // torso / jacket
    if (inEll(tu, tv, -0.4, 0, 3.6 + breathe * 0.3, 6.3 + breathe)) return tv < -3.2 ? o.t[2] : tv > 3.2 ? o.t[1] : o.t[0];
    // backpack
    if (tu >= -5.4 && tu < -2.6 && tv >= -3 && tv < 3) return tv < -1.5 ? '#4a4836' : '#38362a';
    // boots: the swinging foot is lifted (lighter, a bit longer – closer to the camera)
    const liftL = g.walk && !dead && g.c > 0.2, liftR = g.walk && !dead && g.c < -0.2;
    if (v >= -4.2 && v < -1.5 && u >= -1 + st && u < 2.6 + st + (liftL ? 0.6 : 0)) return liftL ? BOOT_L : BOOT;
    if (v >= 1.5 && v < 4.2 && u >= -1 - st && u < 2.6 - st + (liftR ? 0.6 : 0)) return liftR ? BOOT_L : BOOT;
    return null;
  }

  // zombie palettes + gait per kind: walker (limping shamble), runner (lean, raw red, long strides),
  // brute (huge, bloated, heavy stomp with big sway), crawler (legless, drags itself on its arms),
  // spitter (hunched, swollen acid throat), bloater (huge pustule belly), screamer (gaunt, pale, long hair)
  // eye: [u, v centre, half spacing] of the glowing eyes (pre-scale) for the client overlay
  const ZPAL = [
    { skin: '#7f9466', skinD: '#5c6e49', shirt: '#4c5040', shirtD: '#373a2e', hi: '#9fb582', sc: 1, stride: 2.8, sway: 1.1, limp: 0.3, lean: 0, arm: 1.2, eye: [3.2, -0.5, 1.2] },
    { skin: '#a08070', skinD: '#7a564a', shirt: '#5a2626', shirtD: '#3e1a1a', hi: '#c49a86', sc: 0.88, stride: 3.9, sway: 0.5, limp: 0.85, lean: 1.3, arm: 2.2, eye: [3.2, -0.5, 1.2] },
    { skin: '#6f7f63', skinD: '#4d5a43', shirt: '#3b3f46', shirtD: '#2a2d33', hi: '#8fa080', sc: 1.4, stride: 2.3, sway: 1.5, limp: 0.6, lean: -0.3, arm: 0.8, eye: [3.2, -0.5, 1.2] },
    { skin: '#7a8a63', skinD: '#566246', shirt: '#3f4436', shirtD: '#2c3026', hi: '#97a87e', sc: 1, stride: 0, sway: 0.7, limp: 0, lean: 0, arm: 3, eye: [6.4, 0, 1] },
    { skin: '#9a9a5a', skinD: '#6e6e3c', shirt: '#4a4a32', shirtD: '#333322', hi: '#c8c878', sc: 0.95, stride: 2.6, sway: 1.3, limp: 0.4, lean: 0.8, arm: 1, eye: [3.2, -0.5, 1.2] },
    { skin: '#8a8f6a', skinD: '#636848', shirt: '#55503c', shirtD: '#3c382a', hi: '#b9bf8a', sc: 1.15, stride: 1.8, sway: 1.7, limp: 0.7, lean: 0, arm: 0.6, eye: [7, 0, 0.9] },
    { skin: '#c4bcae', skinD: '#968e80', shirt: '#3d3346', shirtD: '#2a2331', hi: '#e6dfd2', sc: 0.92, stride: 3.2, sway: 0.8, limp: 0.8, lean: 0.6, arm: 1.6, eye: [3.2, -0.5, 1.2] },
    // 7: the mother (end boss, drawn ×2.4): bruised purple flesh, a back full of glowing pustules
    { skin: '#7a4a6e', skinD: '#4e2a48', shirt: '#5a2a3e', shirtD: '#3a1828', hi: '#b07aa0', sc: 1.45, stride: 2.2, sway: 1.4, limp: 0.4, lean: 0.4, arm: 1.1, eye: [3.2, -0.5, 1.4] },
    // 8: the traitor: pale mutant in a black hood, long claws
    { skin: '#d8e0c8', skinD: '#9aa68a', shirt: '#7a1418', shirtD: '#4a0a0e', hi: '#eef2e0', sc: 1.02, stride: 3.6, sway: 0.5, limp: 0.1, lean: 1, arm: 2, eye: [3.2, -0.5, 1.2] },
  ];
  const BLOOD = '#6a1212', ZBOOT = '#4a4232', ZBOOT_L = '#625843', ACID = '#7fd62a', ACID_L = '#b8ff4a', MOUTH = '#170c0c';

  // o: frame, chase, dead, kind, pose ('a1' attack wind-up, 'a2' strike, 'h' stagger, 'lie' playing dead,
  //    'p0'..'p3' bloater fuse pulse), act (1 spit wind-up, 2 fuse, 3 scream)
  function zombie(u, v, o) {
    const k = o.kind || 0, P = ZPAL[k];
    u /= P.sc; v /= P.sc;
    const g = gait(o.frame);
    const dead = o.dead, pose = o.pose || '';
    // lurching rhythm: the good leg snaps forward, the bad one drags behind
    const q = g.walk ? Math.sin(g.p + 0.55 * g.s) : 0;
    const s = {
      g, q, dead,
      sway: dead ? 0 : g.walk ? P.sway * q : (g.idle ? 0.45 : -0.45) * P.sway,
      lean: dead ? 0 : P.lean + (o.chase ? 0.6 : 0),
      spread: 0,
      tilt: g.twitch && !dead ? (o.frame === 10 ? 1.5 : -1.5) : 0, // idle head twitch
    };
    s.reach = dead ? 0 : (o.chase ? 10 : 4) + s.lean * 0.5;
    if (!dead) {
      if (pose === 'a1') { s.lean -= 1; s.reach = 2.5; s.spread = 1.2; }
      else if (pose === 'a2') { s.lean += 1.8; s.reach = 13; s.spread = -0.6; }
      else if (pose === 'h') { s.lean -= 1.8; s.reach = 2; s.spread = 1.8; s.sway += 1.2; }
    }
    if (k === 3) return crawler(u, v, o, P, s);
    if (k === 5) return bloater(u, v, o, P, s);
    return upright(u, v, o, P, k, s);
  }

  function upright(u, v, o, P, k, s) {
    const { g, q, dead, sway, lean, reach, spread, tilt } = s;
    const scream = o.act === 3 && !dead, spit = o.act === 1 && !dead;
    const tv = v - sway * 0.6;
    // arms: stretched forward when hunting, hanging when idle, spread when dead; they swing in turn
    if (!dead) {
      const swing = g.walk ? P.arm * q : (g.idle ? 0.6 : -0.6);
      for (const side of [-1, 1]) {
        const av = tv * side;
        if (scream) { // arms flung out wide, shaking
          const du = -0.5 + (av - 4) * 0.3 + (o.frame % 2 ? 0.5 : 0);
          if (av >= 4 && av < 11 && u >= du && u < du + 2.2) return av > 9 ? P.hi : side < 0 ? P.skinD : P.skin;
          continue;
        }
        const len = reach + side * swing, aw = av - spread;
        if (u >= lean * 0.3 && u < len && aw >= 3.6 && aw < 5.8) return u > len - 2.2 ? P.skin : side < 0 ? P.skinD : P.skin;
      }
    } else if (u >= -2 && u < 0.5 && Math.abs(v) >= 5 && Math.abs(v) < 10) return Math.abs(v) > 8 ? P.skin : P.skinD;
    // head – tilted to one side, lolls with the sway; thrown back for spitting and screaming
    const hv = v - sway * 1.25 - tilt, hu = u - lean + (scream ? 1.2 : spit ? 1 : 0);
    if (k === 4 && !dead) { // spitter: swollen throat sac in front of the face, glows when it is about to spit
      const sr = spit ? 2.7 : 1.7;
      if (inEll(hu, hv, 4.3, -0.4, sr, sr + 0.3)) {
        if (spit) return hash(Math.round(hu * 2), Math.round(hv * 2), o.frame) > 0.45 ? ACID_L : ACID;
        return hash(Math.round(hu * 2), Math.round(hv * 2), 5) > 0.7 ? '#a4b84a' : '#7e8f36';
      }
    }
    if (inEll(hu, hv, 1.3, -0.5, 3, 2.8)) {
      if (scream && inEll(hu, hv, 3, -0.5, 1.3, 1.6)) return '#2a0606'; // wide-open mouth
      if (!scream && hu > 2.6 && Math.abs(Math.abs(hv + 0.5) - 1.2) < 0.6) return dead ? '#2a1a1a' : MOUTH;
      if (k === 6 && hu < 1.4) return hash(Math.round(hu), Math.round(hv * 3), 2) > 0.5 ? '#1c1716' : '#302825'; // hair
      if (k === 8 && hu < 2) return hu < 0.6 ? '#0a0a0e' : '#1c1c24'; // hood
      if (k === 7 && hu < 0.4 && hash(Math.round(hu * 2), Math.round(hv * 2), 23) > 0.6) return '#d6ff6a'; // pustules on the skull
      const n = hash(Math.round(hu * 2), Math.round(hv * 2), 7);
      if (n > 0.86) return P.hi;
      if (n < 0.1) return k === 4 ? ACID : BLOOD;
      return hu < 0 ? P.skinD : P.skin;
    }
    // screamer: long hair hanging down the back
    if (k === 6 && inEll(hu + (dead ? 0 : 0.4 * q), hv, -2, -0.5, 2.8, 2.3)) return hash(Math.round(hu), Math.round(hv * 3), 2) > 0.5 ? '#1c1716' : '#302825';
    // torn shirt with blood (brutes: bloated belly, screamers: gaunt, spitters: acid stains)
    const bw = k === 2 ? 4.6 : k === 7 ? 5 : k === 6 ? 3.1 : 3.8, bl = k === 6 ? 5.4 : k === 7 ? 7 : 6.4;
    const [bu, bv2] = rot(u - lean * 0.4, tv, dead ? 0 : 0.1 * q);
    if (inEll(bu, bv2, -0.4, 0, bw, bl)) {
      const n = hash(Math.round(bu + 20), Math.round(bv2 + 20), 3);
      if (k === 7) { // the mother's back: a field of glowing, swollen pustules
        if (bu < 0.5 && n > 0.62) return n > 0.85 ? '#eaff9a' : '#9be83a';
        if (n < 0.1) return BLOOD;
        return bu < -2 ? P.shirtD : P.skin;
      }
      if (n < 0.13) return k === 4 ? (n < 0.06 ? ACID : '#5f7a1c') : BLOOD;
      if (n > 0.9) return P.skinD;
      return bv2 > 2.6 ? P.shirtD : P.shirt;
    }
    // feet: right one steps (lifted while swinging), left one drags flat on the ground
    const stR = dead ? 0 : P.stride * q, stL = dead ? 0 : -P.stride * P.limp * q - (P.limp < 0.5 ? 0.7 : 0);
    const liftR = g.walk && !dead && Math.cos(g.p + 0.55 * g.s) > 0.3;
    if (v >= 1.5 && v < 4 && u >= -1.4 + stR && u < 2 + stR + (liftR ? 0.5 : 0)) return liftR ? ZBOOT_L : ZBOOT;
    if (v >= -4.3 && v < -1.5 && u >= -1.4 + stL && u < 2 + stL) return ZBOOT;
    return null;
  }

  // legless crawler: lies prone, pulls itself forward with alternating arms
  function crawler(u, v, o, P, s) {
    const { q, dead } = s;
    const lie = dead || o.pose === 'lie';
    const tv = v - (lie ? 0 : s.sway * 0.5);
    const lunge = o.pose === 'a2' ? 2 : o.pose === 'a1' ? -1 : o.pose === 'h' ? -1.5 : 0;
    if (!lie) {
      const base = (o.chase ? 8.5 : 7) + lunge * 2;
      for (const side of [-1, 1]) {
        const ext = base + side * 3 * q, av = tv * side;
        if (av >= 2.4 && av < 4.6 && u >= 1.5 && u < ext) return u > ext - 2 ? P.skin : side < 0 ? P.skinD : P.skin;
      }
    } else if (u >= 0 && u < 2.4 && Math.abs(v) >= 4 && Math.abs(v) < 8.5) return Math.abs(v) > 7 ? P.skin : P.skinD;
    // head, face down and pushed forward
    const hu = u - lunge, hv = tv - s.tilt * 0.6;
    if (inEll(hu, hv, 4.8, 0, 2.4, 2.3)) {
      if (!lie && hu > 6.2 && Math.abs(Math.abs(hv) - 1) < 0.55) return MOUTH;
      const n = hash(Math.round(hu * 2), Math.round(hv * 2), 13);
      if (n < 0.15) return BLOOD;
      return hu < 4 ? '#2a1d16' : P.skin;
    }
    // prone torso, heaving with each pull
    const [bu, bv] = rot(u - lunge * 0.3, tv, lie ? 0 : 0.08 * q);
    if (inEll(bu, bv, -0.8, 0, 5.2, 3.7 + (lie ? 0 : 0.3 * Math.abs(q)))) {
      const n = hash(Math.round(bu + 20), Math.round(bv + 20), 17);
      if (n < 0.14) return BLOOD;
      if (n > 0.9) return P.hi;
      return Math.abs(bv) > 2.4 ? P.shirtD : P.shirt;
    }
    // what is left of the legs, dragging a smear behind
    const drag = lie ? 0 : 0.8 * q;
    if (u >= -9.5 + drag && u < -5 && Math.abs(Math.abs(tv) - 1.6) < 1.1) return u < -8.4 + drag ? BLOOD : '#3a3a30';
    if (!lie && u >= -12 && u < -9.5 && Math.abs(tv) < 2.4 && hash(Math.round(u), Math.round(tv), 19) < 0.35) return '#4a0e0e';
    return null;
  }

  // bloater: an enormous belly on stumpy legs; swells and flashes while the fuse burns
  function bloater(u, v, o, P, s) {
    const { q, dead } = s;
    const pulse = o.pose && o.pose[0] === 'p' ? +o.pose[1] : 0, fuse = o.act === 2 && !dead;
    const br = 6.2 + (fuse ? 0.55 * pulse : 0);
    const tv = v - s.sway * 0.5;
    if (!dead) {
      for (const side of [-1, 1]) { // stubby arms paddling at the sides
        const av = tv * side, du = s.reach * 0.25 + side * q * 0.8;
        if (av >= br - 0.8 && av < br + 1.8 && u >= du - 1 && u < du + 2.4) return u > du + 1 ? P.skin : P.skinD;
      }
    }
    // small head perched on top of the belly
    const hu = u - s.lean * 0.6, hv = tv - s.tilt * 0.6;
    if (inEll(hu, hv, 5.5, 0, 2.3, 2.2)) {
      if (hu > 6.6 && Math.abs(Math.abs(hv) - 0.9) < 0.5) return dead ? '#2a1a1a' : MOUTH;
      return hu < 4.6 ? P.skinD : P.skin;
    }
    // belly: veins, pustules, shading; red-hot flashes during the fuse
    if (inEll(u, tv, -0.5, 0, br * 0.95, br)) {
      const r = Math.hypot((u + 0.5) / (br * 0.95), tv / br);
      const n = hash(Math.round(u * 1.5 + 30), Math.round(tv * 1.5 + 30), 11);
      if (fuse && pulse % 2 && n > 0.55) return n > 0.85 ? '#ffd0c0' : '#c86a5a';
      if (n > 0.91) return '#cfd060';
      if (n < 0.06) return BLOOD;
      if (Math.abs(Math.sin(u * 1.3 + tv * 0.7)) < 0.1) return '#4e5a3a';
      if (u > 1 && tv < -1 && r < 0.6) return P.hi;
      return r > 0.78 ? P.skinD : P.skin;
    }
    // feet peeking out at the back
    const st = dead ? 0 : P.stride * q;
    if (Math.abs(tv) >= 1.5 && Math.abs(tv) < 4 && u >= -br - 1.8 + (tv > 0 ? st : -st) && u < -br + 0.8 + (tv > 0 ? st : -st)) return ZBOOT;
    return null;
  }

  function shadow(u, v, o) { const k = o.sc || 1; return inEll(u, v, 0, 0, 7 * k * (o.long || 1), 6 * k) ? '#000000' : null; }

  const SHAPES = { s: survivor, z: zombie, shadow };

  // ------------------------------------------------------------ rasteriser
  // The shape is sampled once per pose on a half-pixel grid in sprite space; each of the
  // 16 directions is then just a rotated lookup into that grid (16× fewer shape calls).
  const RES = 2, N = SIZE * RES, sources = new Map();
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  // deadline: stop early and return null (the next call carries on where this one left off)
  function source(type, opts, deadline) {
    const key = type + JSON.stringify(opts);
    let e = sources.get(key);
    if (e && e.row === N) return e.src;
    if (!e) {
      if (sources.size > 600) for (const [k, v] of sources) if (v.row === N) sources.delete(k);
      e = { src: new Int32Array(N * N), row: 0 };
      sources.set(key, e);
    }
    const f = SHAPES[type], src = e.src;
    while (e.row < N) {
      if (deadline !== undefined && now() > deadline) return null;
      const j = e.row++, v = (j + 0.5) / RES - C;
      for (let i = 0; i < N; i++) {
        const col = f((i + 0.5) / RES - C, v, opts);
        if (!col) continue;
        const [r, g, b] = rgb(col);
        src[j * N + i] = ((r << 16) | (g << 8) | b) + 1;
      }
    }
    return src;
  }
  function draw(g, s, x, y) { g.drawImage(s, x, y); }
  function toCanvas(px) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = SIZE;
    cv.getContext('2d').putImageData(new ImageData(px, SIZE, SIZE), 0, 0);
    return cv;
  }
  function build(type, dir, opts, variant, deadline) {
    const px = raster(type, dir, opts, variant, deadline);
    return px && toCanvas(px);
  }
  // pixels of one sprite (RGBA, SIZE×SIZE); null if the deadline hit first
  function raster(type, dir, opts, variant, deadline) {
    const fall0 = opts.fall || 0;
    const src = source(type, fall0 ? Object.assign({}, opts, { fall: 0 }) : opts, deadline);
    if (!src) return null;
    const d = new Uint8ClampedArray(SIZE * SIZE * 4);
    const a = (dir / DIRS) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    // fall: 0..1 – the body tips over backwards (stretches away from its facing) and darkens
    const fall = opts.fall || 0;
    const fu = 1 / (1 + 0.22 * fall), fv = 1 / (1 + 0.06 * fall), fo = 2.2 * fall;
    const solid = new Uint8Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const dx = x + 0.5 - C, dy = y + 0.5 - C;
        const u = (dx * ca + dy * sa) * fu + fo, v = (-dx * sa + dy * ca) * fv;
        const iu = Math.floor((u + C) * RES), iv = Math.floor((v + C) * RES);
        if (iu < 0 || iv < 0 || iu >= N || iv >= N) continue;
        const px = src[iv * N + iu];
        if (!px) continue;
        let r = ((px - 1) >> 16) & 255, gg = ((px - 1) >> 8) & 255, b = (px - 1) & 255;
        if (variant === 'flash') { r = 240; gg = 236; b = 220; }
        if (variant === 'dead') { r *= 0.62; gg *= 0.62; b *= 0.62; }
        if (variant === 'hurt') { r = Math.min(255, r * 0.7 + 80); gg *= 0.6; b *= 0.6; }
        if (fall) { const k = 1 - 0.38 * fall; r *= k; gg *= k; b *= k; }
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
    return d;
  }

  function dirIndex(angle) {
    return ((Math.round(angle / ((Math.PI * 2) / DIRS)) % DIRS) + DIRS) % DIRS;
  }

  // ---- sprite builds off the main thread. Rasterising costs ~1 ms per sprite on a phone and a
  // crowd needs thousands of poses, so a Web Worker (this same file) renders the pixels and
  // the page only wraps finished ones into canvases, within a small budget per frame (tick).
  // Until a sprite arrives, a close one that is already built stands in for it. Without a
  // worker the same queue is rasterised here, a little per frame.
  let budgetEnd = Infinity;
  const urgent = new Map(), warm = [], warmed = new Set();
  const inFlight = new Map(), ready = [];
  let worker = null;
  const SCRIPT = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : null;
  if (SCRIPT && typeof Worker !== 'undefined') {
    try {
      worker = new Worker(SCRIPT);
      worker.onmessage = (e) => { for (const r of e.data) ready.push(r); };
      worker.onerror = () => { // fall back to building here
        worker = null;
        for (const [k, spec] of inFlight) warm.push([k, (dl) => build(spec[0], spec[1], spec[2], spec[3], dl)]);
        inFlight.clear();
      };
    } catch (e) { worker = null; }
  }
  function send(jobs, isUrgent) {
    const out = [];
    for (const j of jobs) if (!cache.has(j[0]) && !inFlight.has(j[0])) { inFlight.set(j[0], j[1]); out.push(j); }
    if (out.length) worker.postMessage({ u: isUrgent, jobs: out });
  }
  const makeOf = (spec) => (dl) => build(spec[0], spec[1], spec[2], spec[3], dl);
  function get(key, spec, fallbacks) {
    let s = cache.get(key);
    if (s) return s;
    if (fallbacks) {
      if (!worker) {
        s = budgetEnd === Infinity ? build(...spec) : build(spec[0], spec[1], spec[2], spec[3], budgetEnd);
        if (s) { cache.set(key, s); return s; }
      }
      for (const k of fallbacks) {
        const f = cache.get(k);
        if (f) { if (worker) send([[key, spec]], true); else urgent.set(key, makeOf(spec)); return f; }
      }
    }
    s = build(...spec); cache.set(key, s); // nothing close enough yet: build it now
    return s;
  }
  function warmUp(jobs) {
    if (worker) send(jobs, false);
    else for (const [k, spec] of jobs) warm.unshift([k, makeOf(spec)]);
  }
  function tick(ms) {
    budgetEnd = now() + ms;
    let i = 0;
    while (i < ready.length && now() < budgetEnd) {
      const [k, px] = ready[i++];
      inFlight.delete(k);
      if (!cache.has(k)) cache.set(k, toCanvas(px));
    }
    if (i) ready.splice(0, i);
    for (const [k, make] of urgent) {
      if (now() > budgetEnd) return;
      if (!cache.has(k)) { const s = make(budgetEnd); if (!s) return; cache.set(k, s); }
      urgent.delete(k);
    }
    while (warm.length && now() < budgetEnd) {
      const [k, make] = warm[warm.length - 1];
      if (!cache.has(k)) { const s = make(budgetEnd); if (!s) return; cache.set(k, s); }
      warm.pop();
    }
  }
  const pending = () => warm.length + urgent.size + inFlight.size + ready.length;

  // survivor(angle, frame, tint, variant, x) – x: { recoil, reload, fall (0..4, 4 = corpse) }
  const sKey = (dir, frame, tint, variant, recoil, reload, fall) => `s|${dir}|${frame}|${tint}|${variant || ''}|${recoil ? 1 : 0}|${reload || 0}|${fall}`;
  const sSpec = (dir, frame, tint, variant, x, fall) => ['s', dir, { frame, t: [tint, shade(tint, 0.66), shade(tint, 1.25)], recoil: !!x.recoil, reload: x.reload || 0, dead: fall >= 2, fall: fall / 4 }, variant || ''];
  function survivorSprite(angle, frame, tint, variant, x) {
    x = x || {};
    const dir = dirIndex(angle), fall = x.fall || 0;
    warmS(tint);
    const key = sKey(dir, frame, tint, variant, x.recoil, x.reload, fall), hit = cache.get(key);
    if (hit) return hit;
    const fb = fall ? null : [sKey(dir, frame, tint, '', x.recoil, x.reload, 0), sKey(dir, frame, tint, '', 0, 0, 0), sKey(dir, 0, tint, '', 0, 0, 0)];
    return get(key, sSpec(dir, frame, tint, variant, x, fall), fb);
  }
  // zombie(angle, o) – o: { frame, chase, variant, kind, pose, act, fall (0..4, 4 = corpse) }
  const zKey = (dir, frame, chase, variant, kind, pose, act, fall) => `z|${dir}|${frame}|${chase ? 1 : 0}|${variant || ''}|${kind}|${pose || ''}|${act}|${fall}`;
  const zSpec = (dir, frame, chase, variant, kind, pose, act, fall) => ['z', dir, { frame, chase: !!chase, dead: variant === 'dead' || fall >= 2, kind, pose: pose || '', act, fall: fall / 4 }, variant || ''];
  function zombieSprite(angle, o) {
    const dir = dirIndex(angle), kind = o.kind || 0, fall = o.fall || 0, act = o.act || 0;
    // a hit flash lasts a few frames: one white silhouette per direction/pose is enough
    const frame = o.variant === 'flash' && !fall ? 0 : o.frame || 0;
    warmZ(kind);
    const key = zKey(dir, frame, o.chase, o.variant, kind, o.pose, act, fall), hit = cache.get(key);
    if (hit) return hit; // fast path: no closures or fallback lists for cached sprites
    let fb = null;
    if (fall > 0 && fall < 4) { // mid-tumble: an earlier step will do for a frame (the corpse itself is exact)
      fb = [];
      for (let k = fall - 1; k >= 1; k--) fb.push(zKey(dir, frame, o.chase, '', kind, '', 0, k));
      fb.push(zKey(dir, 0, false, 'flash', kind, '', 0, 0), zKey(dir, 0, false, '', kind, '', 0, 0));
    }
    if (!fall) {
      fb = [zKey(dir, frame, o.chase, '', kind, o.pose, act, 0), zKey(dir, frame, o.chase, '', kind, '', 0, 0)];
      for (let df = 1; df < FRAMES / 2; df++) for (const f of [(frame + df) % FRAMES, (frame - df + FRAMES) % FRAMES]) fb.push(zKey(dir, f, o.chase, '', kind, '', 0, 0), zKey(dir, f, !o.chase, '', kind, '', 0, 0));
      // last resort: a neighbouring direction (better a few degrees off than a stalled frame)
      for (let dd = 1; dd <= 2; dd++) for (const d of [(dir + dd) % DIRS, (dir - dd + DIRS) % DIRS]) for (let f = 0; f < FRAMES; f++) fb.push(zKey(d, f, o.chase, '', kind, '', 0, 0));
    }
    return get(key, zSpec(dir, frame, o.chase, o.variant, kind, o.pose, act, fall), fb);
  }
  // queue every walk frame of a survivor tint / zombie kind (no-op once queued)
  function warmS(tint) {
    if (warmed.has('s' + tint)) return;
    warmed.add('s' + tint);
    const jobs = [];
    for (let d = 0; d < DIRS; d++) for (let f = 0; f < FRAMES; f++) jobs.push([sKey(d, f, tint, '', 0, 0, 0), sSpec(d, f, tint, '', {}, 0)]);
    warmUp(jobs);
  }
  function warmZ(kind) {
    if (warmed.has('z' + kind)) return;
    warmed.add('z' + kind);
    const jobs = [];
    for (const ch of [0, 1]) for (let d = 0; d < DIRS; d++) for (let f = 0; f < FRAMES; f++) jobs.push([zKey(d, f, ch, '', kind, '', 0, 0), zSpec(d, f, ch, '', kind, '', 0, 0)]);
    for (let fall = 1; fall <= 4; fall++) for (let d = 0; d < DIRS; d++) jobs.push([zKey(d, 0, false, '', kind, '', 0, fall), zSpec(d, 0, false, '', kind, '', 0, fall)]); // death tumble
    warmUp(jobs);
  }
  // start building in the background (e.g. while the menu is open); only with a worker
  function prewarm(kinds, tints) {
    if (!worker) return;
    for (const t of tints || []) warmS(t);
    for (const k of kinds || []) warmZ(k);
  }
  const SHADOW = [1, 0.9, 1.45, 0.85, 0.95, 1.35, 0.9, 1.5, 1];
  function shadowSprite(kind) {
    const key = 'shadow|' + (kind || 0);
    let s = cache.get(key);
    if (!s) { s = build('shadow', 0, { sc: SHADOW[kind || 0], long: kind === 3 ? 1.6 : 1 }, ''); cache.set(key, s); }
    return s;
  }
  const scaleOf = (kind) => ZPAL[kind || 0].sc;
  const eyesOf = (kind) => ZPAL[kind || 0].eye;
  // world units travelled per full walk cycle (matches the stride length on screen)
  const cycleOf = (type, kind) => (type === 'p' ? 88 : [56, 92, 78, 44, 60, 52, 80, 70, 90][kind || 0]);

  root.ZSprites = { SIZE, FRAMES, survivor: survivorSprite, zombie: zombieSprite, tick, draw, pending, prewarm, shadow: shadowSprite, scaleOf, eyesOf, cycleOf, shade, hash };

  // ---- running as the sprite worker: rasterise queued jobs in short slices so urgent ones
  // (sprites on screen right now) can overtake the warm-up queue
  if (typeof importScripts === 'function' && typeof document === 'undefined') {
    const uq = [], wq = [];
    let wi = 0, running = false;
    const loop = () => {
      const end = now() + 10, out = [], buffers = [];
      while ((uq.length || wi < wq.length) && now() < end) {
        const [key, [type, dir, opts, variant]] = uq.length ? uq.shift() : wq[wi++];
        const px = raster(type, dir, opts, variant);
        out.push([key, px]); buffers.push(px.buffer);
      }
      if (wi >= wq.length) { wq.length = 0; wi = 0; }
      if (out.length) self.postMessage(out, buffers);
      if (uq.length) setTimeout(loop, 0); else if (wi < wq.length) setTimeout(loop, 6); else running = false; // warm-up: leave the core some air
    };
    self.onmessage = (e) => {
      for (const j of e.data.jobs) (e.data.u ? uq : wq).push(j);
      if (!running) { running = true; setTimeout(loop, 0); }
    };
  }
})(typeof self !== 'undefined' ? self : this);
