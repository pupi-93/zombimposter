/* ZOMBIMPOSTER – client: lobby UI, input, prediction, rendering, audio */
(() => {
  'use strict';
  const { C, MAP } = ZSim;
  const $ = (s) => document.querySelector(s);
  const clamp = ZSim.clamp;
  const lerp = (a, b, t) => a + (b - a) * t;
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

  // ============================================================ UI helpers
  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    document.body.classList.toggle('playing', id === 'screen-game');
  }
  let toastT;
  function toast(msg, ms = 2200) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), ms);
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const nameInput = $('#in-name');
  nameInput.value = localStorage.getItem('zi-name') || '';
  const playerName = () => (nameInput.value.trim() || 'Survivor').slice(0, 14);
  nameInput.addEventListener('change', () => { localStorage.setItem('zi-name', nameInput.value.trim()); net.send({ t: 'name', name: playerName() }); });

  // ============================================================ audio (synthesised, no assets)
  const Sfx = {
    ctx: null,
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      this.master = ctx.createGain(); this.master.gain.value = 0.55; this.master.connect(ctx.destination);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // ambience: wind + low drone
      const wind = ctx.createBufferSource(); wind.buffer = this.noise; wind.loop = true;
      const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 380;
      const wg = ctx.createGain(); wg.gain.value = 0.05;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08; const lg = ctx.createGain(); lg.gain.value = 0.03;
      lfo.connect(lg).connect(wg.gain); lfo.start();
      wind.connect(wf).connect(wg).connect(this.master); wind.start();
      const drone = ctx.createOscillator(); drone.type = 'sine'; drone.frequency.value = 46;
      const dg = ctx.createGain(); dg.gain.value = 0.03; drone.connect(dg).connect(this.master); drone.start();
    },
    env(g, t, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); },
    noiseHit(vol, freq, dur, type = 'lowpass') {
      if (!this.ctx || vol <= 0.01) return;
      const c = this.ctx, t = c.currentTime;
      const s = c.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = 0.8 + Math.random() * 0.4;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
      const g = c.createGain(); this.env(g, t, vol, dur);
      s.connect(f).connect(g).connect(this.master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
    },
    tone(vol, f0, f1, dur, type = 'sine') {
      if (!this.ctx || vol <= 0.01) return;
      const c = this.ctx, t = c.currentTime;
      const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = c.createGain(); this.env(g, t, vol, dur);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
    },
    shot(v) { this.noiseHit(0.9 * v, 2600, 0.14); this.tone(0.6 * v, 140, 38, 0.12, 'triangle'); },
    hit(v) { this.noiseHit(0.5 * v, 700, 0.07); },
    spark(v) { this.noiseHit(0.25 * v, 4000, 0.04, 'highpass'); },
    click() { this.tone(0.18, 1400, 900, 0.03, 'square'); },
    reload() { this.tone(0.15, 500, 300, 0.05, 'square'); setTimeout(() => this.tone(0.2, 900, 1300, 0.04, 'square'), 380); },
    hurt() { this.tone(0.7, 110, 40, 0.25, 'sine'); this.noiseHit(0.4, 500, 0.15); },
    zdie(v) { this.tone(0.4 * v, 160, 50, 0.4, 'sawtooth'); this.noiseHit(0.4 * v, 400, 0.25); },
    growl(v) {
      if (!this.ctx || v <= 0.02) return;
      const c = this.ctx, t = c.currentTime, dur = 0.7 + Math.random() * 0.3;
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(75 + Math.random() * 30, t); o.frequency.linearRampToValueAtTime(55, t + dur);
      const l = c.createOscillator(); l.frequency.value = 11 + Math.random() * 6; const lg = c.createGain(); lg.gain.value = 18; l.connect(lg).connect(o.frequency);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.Q.value = 6;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * v, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g).connect(this.master); o.start(t); l.start(t); o.stop(t + dur); l.stop(t + dur);
    },
  };
  const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* ignore */ } };

  // ============================================================ canvas + viewport
  const cv = $('#game');
  const ctx = cv.getContext('2d');
  const light = document.createElement('canvas');
  const lctx = light.getContext('2d');
  const LS = 0.5; // light map resolution
  let W = 0, H = 0, DPR = 1, ZOOM = 1;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    light.width = Math.ceil(W * LS); light.height = Math.ceil(H * LS);
    ZOOM = clamp(Math.max(W, H) / 1150, 0.55, 1.4);
  }
  addEventListener('resize', resize);
  resize();

  // ============================================================ input: twin sticks + keyboard/mouse
  const STICK_R = 56;
  const sticks = { L: mkStick('L'), R: mkStick('R') };
  function mkStick(side) { return { side, id: null, bx: 0, by: 0, x: 0, y: 0, vx: 0, vy: 0, mag: 0 }; }
  const keys = new Set();
  const mouse = { x: 0, y: 0, down: false, used: false };
  let usingTouch = isTouch;
  let reloadReq = false;

  function stickHome(side) {
    const sb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-b')) || 0;
    const m = Math.min(110, Math.max(80, Math.min(W, H) * 0.2));
    return side === 'L' ? { x: m + 10, y: H - m - sb } : { x: W - m - 10, y: H - m - sb };
  }
  function updateStick(s, x, y) {
    let dx = x - s.bx, dy = y - s.by;
    const d = Math.hypot(dx, dy);
    if (d > STICK_R) { // base follows the thumb – no "dead" stick when you overshoot
      const over = d - STICK_R;
      s.bx += (dx / d) * over; s.by += (dy / d) * over;
      dx = x - s.bx; dy = y - s.by;
    }
    s.x = x; s.y = y;
    const m = Math.min(1, Math.hypot(dx, dy) / STICK_R);
    s.mag = m;
    const a = Math.atan2(dy, dx);
    s.vx = m > 0.12 ? Math.cos(a) * m : 0;
    s.vy = m > 0.12 ? Math.sin(a) * m : 0;
  }
  cv.addEventListener('pointerdown', (e) => {
    Sfx.init();
    if (e.pointerType === 'mouse') { usingTouch = false; mouse.down = e.button === 0; mouse.x = e.clientX; mouse.y = e.clientY; mouse.used = true; return; }
    usingTouch = true;
    const s = e.clientX < W / 2 ? sticks.L : sticks.R;
    if (s.id !== null) return;
    s.id = e.pointerId; s.bx = e.clientX; s.by = e.clientY;
    updateStick(s, e.clientX, e.clientY);
    cv.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; mouse.used = true; return; }
    for (const s of [sticks.L, sticks.R]) if (s.id === e.pointerId) updateStick(s, e.clientX, e.clientY);
  });
  const release = (e) => {
    if (e.pointerType === 'mouse') { mouse.down = false; return; }
    for (const s of [sticks.L, sticks.R]) if (s.id === e.pointerId) { s.id = null; s.vx = s.vy = s.mag = 0; }
  };
  cv.addEventListener('pointerup', release);
  cv.addEventListener('pointercancel', release);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    keys.add(e.code); usingTouch = false; Sfx.init();
    if (e.code === 'KeyR') reloadReq = true;
    if (e.code === 'Escape' && session) togglePause();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); mouse.down = false; });
  $('#btn-reload').addEventListener('pointerdown', (e) => { e.stopPropagation(); reloadReq = true; Sfx.init(); });

  // light aim assist for thumbs: nudges the aim towards a zombie that is almost in line
  function aimAssist(ax, ay, me) {
    const a = Math.atan2(ay, ax);
    let best = null, bd = 0.22;
    for (const z of ents.z.values()) {
      const d = Math.hypot(z.x - me.x, z.y - me.y);
      if (d > 420) continue;
      const da = Math.abs(ZSim.angDiff(Math.atan2(z.y - me.y, z.x - me.x), a));
      if (da < bd) { bd = da; best = z; }
    }
    if (!best) return [ax, ay];
    const ta = Math.atan2(best.y - me.y, best.x - me.x);
    const na = a + ZSim.angDiff(ta, a) * 0.6, m = Math.hypot(ax, ay);
    return [Math.cos(na) * m, Math.sin(na) * m];
  }

  function sampleInput(me) {
    let mx = 0, my = 0, ax = 0, ay = 0, fire = false;
    if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    if (sticks.L.id !== null) { mx = sticks.L.vx; my = sticks.L.vy; }
    if (sticks.R.id !== null && sticks.R.mag > 0.15) {
      [ax, ay] = aimAssist(sticks.R.vx, sticks.R.vy, me);
      fire = sticks.R.mag > 0.4; // push further = pull the trigger
    } else if (!usingTouch && mouse.used) {
      const s = worldToScreen(me.x, me.y);
      const dx = mouse.x - s.x, dy = mouse.y - s.y, d = Math.hypot(dx, dy) || 1;
      ax = dx / d; ay = dy / d;
      fire = mouse.down || keys.has('Space');
    }
    const inp = { mx, my, ax, ay, fire, reload: reloadReq };
    reloadReq = false;
    return inp;
  }

  // ============================================================ client-side world state
  const ents = { p: new Map(), z: new Map() };
  let bullets = [], bulletsAt = 0;
  let particles = [], flashes = [], markers = [];
  let snap = null;
  let shake = 0, hurtFx = 0, gameTime = 0, hintT = 0, reloadStart = 0;
  let myLastShot = 0;
  const cam = { x: 0, y: 0 };

  function resetWorldState() {
    ents.p.clear(); ents.z.clear();
    bullets = []; particles = []; flashes = []; markers = [];
    snap = null; shake = hurtFx = 0; hintT = 9; gameTime = 0;
    buildStatic();
  }

  function applySnapshot(s, myId) {
    snap = s;
    const seenP = new Set(), seenZ = new Set();
    for (const p of s.p) {
      seenP.add(p.id);
      let e = ents.p.get(p.id);
      if (!e) { e = { x: p.x, y: p.y, a: p.a }; ents.p.set(p.id, e); }
      Object.assign(e, { tx: p.x, ty: p.y, ta: p.a, data: p });
      if (p.d) { e.x = p.x; e.y = p.y; }
    }
    for (const id of ents.p.keys()) if (!seenP.has(id)) ents.p.delete(id);
    for (const z of s.z) {
      seenZ.add(z.id);
      let e = ents.z.get(z.id);
      if (!e) { e = { x: z.x, y: z.y, a: z.a, hitT: 0, atkT: 0, phase: Math.random() * 10 }; ents.z.set(z.id, e); }
      Object.assign(e, { tx: z.x, ty: z.y, ta: z.a, s: z.s });
    }
    for (const id of ents.z.keys()) if (!seenZ.has(id)) ents.z.delete(id);
    bullets = s.b; bulletsAt = performance.now();
    for (const ev of s.e) handleEvent(ev, myId);
  }

  function vol(x, y) {
    const me = session && session.me;
    if (!me) return 1;
    return clamp(1 - Math.hypot(x - me.x, y - me.y) / 1000, 0, 1);
  }

  function handleEvent(ev, myId) {
    switch (ev.t) {
      case 'shot':
        if (ev.id === myId && session.predictsShots) break;
        muzzle(ev.x, ev.y, ev.a);
        Sfx.shot(vol(ev.x, ev.y) * 0.8);
        break;
      case 'hit': {
        const z = ents.z.get(ev.id); if (z) z.hitT = 0.12;
        blood(ev.x, ev.y, ev.a, 8);
        stampBlood(ev.x + Math.cos(ev.a) * 14, ev.y + Math.sin(ev.a) * 14, 6 + Math.random() * 8);
        Sfx.hit(vol(ev.x, ev.y));
        break;
      }
      case 'zdie':
        blood(ev.x, ev.y, ev.a, 22);
        stampCorpse(ev.x, ev.y, ev.a);
        Sfx.zdie(vol(ev.x, ev.y));
        if (ev.by === myId) { shake = Math.max(shake, 4); vibrate(15); }
        break;
      case 'spark':
        for (let i = 0; i < 6; i++) particles.push({ x: ev.x, y: ev.y, vx: (Math.random() - 0.5) * 300, vy: (Math.random() - 0.5) * 300, life: 0.25, max: 0.25, c: '#ffd27a', s: 2, glow: 1 });
        Sfx.spark(vol(ev.x, ev.y));
        break;
      case 'alert':
        markers.push({ id: ev.id, t: 0.9 });
        Sfx.growl(vol(ev.x, ev.y));
        break;
      case 'zatk': { const z = ents.z.get(ev.id); if (z) z.atkT = 0.25; break; }
      case 'phurt':
        blood(ev.x, ev.y, Math.random() * 6.28, 6);
        if (ev.id === myId) { hurtFx = 1; shake = Math.max(shake, 9); Sfx.hurt(); vibrate(60); }
        break;
      case 'pdie': {
        stampBlood(ev.x, ev.y, 26);
        const p = ents.p.get(ev.id);
        if (ev.id === myId) { vibrate([80, 60, 200]); shake = 14; }
        else if (p && p.data) toast(`${p.data.n} wurde gefressen`);
        break;
      }
      case 'reload': if (ev.id === myId) { reloadStart = performance.now(); Sfx.reload(); } break;
      case 'reloaded': if (ev.id === myId) Sfx.click(); break;
    }
  }

  function muzzle(x, y, a) {
    flashes.push({ x, y, a, t: 0.06 });
    particles.push({ x, y, vx: Math.cos(a + 1.6) * 120 + (Math.random() - 0.5) * 40, vy: Math.sin(a + 1.6) * 120, life: 0.6, max: 0.6, c: '#c9a548', s: 2.2, shell: 1 });
  }
  function blood(x, y, a, n) {
    for (let i = 0; i < n; i++) {
      const aa = a + (Math.random() - 0.5) * 1.6, sp = 60 + Math.random() * 240;
      particles.push({ x, y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.4 + Math.random() * 0.3, max: 0.7, c: Math.random() < 0.5 ? '#6e0d0d' : '#9b1616', s: 1.5 + Math.random() * 2.5 });
    }
  }

  // ============================================================ static world (pre-rendered once)
  const world = document.createElement('canvas');
  const wctx = world.getContext('2d');
  function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
  function buildStatic() {
    world.width = C.W; world.height = C.H; world.built = true;
    const g = wctx, rnd = ZSim.mulberry32(7);
    // ground: dirt / alleys
    g.fillStyle = '#17171a'; g.fillRect(0, 0, C.W, C.H);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.015 + rnd() * 0.03})`; g.fillRect(rnd() * C.W, rnd() * C.H, 2 + rnd() * 30, 2 + rnd() * 30); }
    // sidewalks
    g.fillStyle = '#25262a'; g.fillRect(0, 505, C.W, 95); g.fillRect(0, 1000, C.W, 95);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
    for (let x = 0; x < C.W; x += 48) { g.beginPath(); g.moveTo(x, 505); g.lineTo(x, 600); g.moveTo(x + 24, 1000); g.lineTo(x + 24, 1095); g.stroke(); }
    // road
    g.fillStyle = '#121316'; g.fillRect(0, 600, C.W, 400);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.025})`; g.fillRect(rnd() * C.W, 600 + rnd() * 400, 1 + rnd() * 3, 1 + rnd() * 3); }
    g.fillStyle = '#3a3b3f'; g.fillRect(0, 597, C.W, 6); g.fillRect(0, 997, C.W, 6); // curbs
    // lane markings (faded)
    g.fillStyle = 'rgba(200,170,60,0.35)'; g.fillRect(0, 795, C.W, 3); g.fillRect(0, 802, C.W, 3);
    g.fillStyle = 'rgba(220,220,210,0.22)';
    for (let x = 20; x < C.W; x += 120) { if (rnd() < 0.85) g.fillRect(x, 698, 60, 4); if (rnd() < 0.85) g.fillRect(x + 40, 898, 60, 4); }
    // crosswalk
    for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(220,220,210,${0.12 + rnd() * 0.1})`; g.fillRect(2380, 612 + i * 42, 90, 22); }
    // decals
    for (const d of MAP.decals) drawDecal(g, d);
    // shadows + solids
    for (const s of MAP.solids) if (s.kind !== 'border') { g.fillStyle = 'rgba(0,0,0,0.45)'; rr(g, s.x + 10, s.y + 12, s.w, s.h, 6); g.fill(); }
    for (const s of MAP.solids) drawSolid(g, s, rnd);
    // lamp posts
    for (const l of MAP.lights) if (l.kind === 'lamp') {
      g.fillStyle = '#0c0c0e'; g.beginPath(); g.arc(l.x, l.y + (l.y < 800 ? -60 : 60), 7, 0, 7); g.fill();
      g.strokeStyle = '#2b2c30'; g.lineWidth = 4; g.beginPath(); g.moveTo(l.x, l.y + (l.y < 800 ? -60 : 60)); g.lineTo(l.x, l.y); g.stroke();
      if (l.broken) { g.fillStyle = 'rgba(200,220,255,0.25)'; for (let i = 0; i < 8; i++) g.fillRect(l.x + (rnd() - 0.5) * 30, l.y + (rnd() - 0.5) * 30, 2, 2); }
    }
  }
  function drawDecal(g, d) {
    g.save(); g.translate(d.x, d.y); g.rotate(d.a);
    if (d.k === 'crack') {
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-d.r, 0);
      for (let i = -d.r; i < d.r; i += 6) g.lineTo(i, Math.sin(i * 0.7 + d.s * 9) * 4);
      g.stroke();
    } else if (d.k === 'debris') {
      g.fillStyle = `rgba(${60 + d.s * 40},${55 + d.s * 30},${50},0.8)`;
      g.beginPath(); g.moveTo(-d.r * 0.3, -d.r * 0.2); g.lineTo(d.r * 0.3, -d.r * 0.25); g.lineTo(d.r * 0.2, d.r * 0.3); g.lineTo(-d.r * 0.35, d.r * 0.15); g.fill();
    } else if (d.k === 'paper') {
      g.fillStyle = `rgba(200,195,180,${0.18 + d.s * 0.2})`; g.fillRect(-5, -4, 10, 8);
    } else if (d.k === 'oil') {
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.beginPath(); g.ellipse(0, 0, d.r, d.r * 0.6, 0, 0, 7); g.fill();
    } else {
      g.fillStyle = 'rgba(70,8,8,0.55)'; g.beginPath(); g.ellipse(0, 0, d.r * 0.8, d.r * 0.5, 0, 0, 7); g.fill();
    }
    g.restore();
  }
  function drawSolid(g, s, rnd) {
    switch (s.kind) {
      case 'building': {
        g.fillStyle = '#1f2024'; g.fillRect(s.x, s.y, s.w, s.h);
        g.strokeStyle = '#2c2d32'; g.lineWidth = 8; g.strokeRect(s.x + 4, s.y + 4, s.w - 8, s.h - 8);
        g.fillStyle = 'rgba(255,255,255,0.02)';
        for (let y = s.y + 20; y < s.y + s.h - 10; y += 22) g.fillRect(s.x + 10, y, s.w - 20, 1);
        const n = Math.floor((s.w * s.h) / 40000) + 2;
        for (let i = 0; i < n; i++) { // AC units, vents, hatches
          const w = 24 + rnd() * 50, h = 24 + rnd() * 40, x = s.x + 20 + rnd() * (s.w - w - 40), y = s.y + 20 + rnd() * (s.h - h - 40);
          g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 4, y + 5, w, h);
          g.fillStyle = rnd() < 0.5 ? '#2a2c31' : '#26272b'; g.fillRect(x, y, w, h);
          g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        }
        break;
      }
      case 'car': case 'bus': {
        const vert = s.h > s.w, L = vert ? s.h : s.w, T = vert ? s.w : s.h;
        g.save(); g.translate(s.x + s.w / 2, s.y + s.h / 2); if (vert) g.rotate(Math.PI / 2);
        g.fillStyle = s.color; rr(g, -L / 2, -T / 2, L, T, s.kind === 'bus' ? 8 : 14); g.fill();
        g.fillStyle = 'rgba(0,0,0,0.25)'; rr(g, -L / 2 + 4, -T / 2 + 4, L - 8, T - 8, 10); g.fill();
        g.fillStyle = s.color; rr(g, -L / 2 + 6, -T / 2 + 6, L - 12, T - 12, 10); g.fill();
        if (s.kind === 'bus') {
          g.fillStyle = '#0d1014'; for (let x = -L / 2 + 20; x < L / 2 - 30; x += 34) g.fillRect(x, -T / 2 + 6, 26, 8), g.fillRect(x, T / 2 - 14, 26, 8);
          g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(-L / 2 + 30, -12, L - 60, 24);
        } else {
          g.fillStyle = '#0d1014'; rr(g, L * 0.12, -T / 2 + 10, L * 0.18, T - 20, 5); g.fill(); // windshield
          rr(g, -L * 0.36, -T / 2 + 12, L * 0.12, T - 24, 4); g.fill();
          g.fillStyle = 'rgba(255,255,255,0.06)'; rr(g, -L * 0.2, -T / 2 + 12, L * 0.3, T - 24, 6); g.fill();
          g.fillStyle = 'rgba(190,210,230,0.35)'; for (let i = 0; i < 10; i++) g.fillRect(L * 0.12 + rnd() * L * 0.25, -T / 2 - 6 + rnd() * (T + 12), 2, 2);
        }
        g.fillStyle = 'rgba(80,40,20,0.5)'; for (let i = 0; i < 6; i++) { g.beginPath(); g.arc((rnd() - 0.5) * L * 0.8, (rnd() - 0.5) * T * 0.6, 3 + rnd() * 7, 0, 7); g.fill(); } // rust
        g.restore();
        break;
      }
      case 'barrier':
        g.fillStyle = '#4a4a48'; g.fillRect(s.x, s.y, s.w, s.h);
        g.fillStyle = 'rgba(200,60,40,0.5)'; for (let y = s.y; y < s.y + s.h; y += 20) g.fillRect(s.x, y, s.w, 8);
        break;
      case 'dumpster':
        g.fillStyle = '#1f3326'; g.fillRect(s.x, s.y, s.w, s.h);
        g.strokeStyle = '#2d4a37'; g.lineWidth = 3; g.strokeRect(s.x + 2, s.y + 2, s.w - 4, s.h - 4);
        break;
      case 'barrel':
        g.fillStyle = '#4a2c1a'; g.beginPath(); g.arc(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, 0, 7); g.fill();
        g.fillStyle = '#120a06'; g.beginPath(); g.arc(s.x + s.w / 2, s.y + s.h / 2, s.w / 2 - 4, 0, 7); g.fill();
        break;
    }
  }
  function stampBlood(x, y, r) {
    wctx.fillStyle = `rgba(${70 + Math.random() * 40},6,6,0.55)`;
    for (let i = 0; i < 4; i++) { wctx.beginPath(); wctx.arc(x + (Math.random() - 0.5) * r, y + (Math.random() - 0.5) * r, r * (0.2 + Math.random() * 0.4), 0, 7); wctx.fill(); }
  }
  function stampCorpse(x, y, a) {
    stampBlood(x, y, 34);
    wctx.save(); wctx.translate(x, y); wctx.rotate(a);
    wctx.fillStyle = '#2b3325'; wctx.beginPath(); wctx.ellipse(6, 0, 17, 12, 0, 0, 7); wctx.fill();
    wctx.fillStyle = '#3d4834'; wctx.beginPath(); wctx.arc(24, 2, 8, 0, 7); wctx.fill();
    wctx.strokeStyle = '#2b3325'; wctx.lineWidth = 6; wctx.lineCap = 'round';
    wctx.beginPath(); wctx.moveTo(2, -10); wctx.lineTo(-14, -22); wctx.moveTo(2, 10); wctx.lineTo(18, 22); wctx.stroke();
    wctx.restore();
  }

  // ============================================================ sessions
  // Both expose: myId, me {x,y,px,py}, tick(input), predictsShots
  class LocalSession {
    constructor(name) {
      this.myId = 1; this.local = true; this.predictsShots = false; this.paused = false;
      this.game = new ZSim.Game();
      const p = this.game.addPlayer(1, name, 0);
      this.me = { x: p.x, y: p.y, px: p.x, py: p.y };
      applySnapshot(this.game.snapshot(), this.myId);
    }
    tick(inp) {
      if (this.paused) return;
      this.game.pushInput(1, inp);
      this.game.step(C.TICK);
      const p = this.game.players.get(1);
      this.me.px = this.me.x; this.me.py = this.me.y; this.me.x = p.x; this.me.y = p.y;
      applySnapshot(this.game.snapshot(), this.myId);
    }
    leave() {}
  }

  class NetSession {
    constructor(myId) {
      this.myId = myId; this.local = false; this.predictsShots = true;
      this.seq = 0; this.pending = []; this.me = null; this.fireCd = 0;
    }
    onSnap(s) {
      applySnapshot(s, this.myId);
      const sp = s.p.find((p) => p.id === this.myId);
      if (!sp) return;
      if (!this.me || sp.d) { this.me = { x: sp.x, y: sp.y, px: sp.x, py: sp.y }; this.pending = []; return; }
      // reconcile: server position at last acked input + replay of unacked inputs
      this.pending = this.pending.filter((i) => i.seq > sp.ack);
      const pos = { x: sp.x, y: sp.y };
      for (const i of this.pending) ZSim.movePlayer(pos, i.mx, i.my, C.TICK);
      const err = Math.hypot(pos.x - this.me.x, pos.y - this.me.y);
      if (err > 80) { this.me.x = this.me.px = pos.x; this.me.y = this.me.py = pos.y; }
      else if (err > 0.5) { this.me.x = lerp(this.me.x, pos.x, 0.35); this.me.y = lerp(this.me.y, pos.y, 0.35); }
    }
    tick(inp) {
      if (!this.me) return;
      inp.seq = ++this.seq;
      net.send(Object.assign({ t: 'in' }, inp, { fire: inp.fire ? 1 : 0, reload: inp.reload ? 1 : 0 }));
      const sp = snap && snap.p.find((p) => p.id === this.myId);
      this.me.px = this.me.x; this.me.py = this.me.y;
      if (sp && sp.d) return;
      this.pending.push({ seq: inp.seq, mx: inp.mx, my: inp.my });
      if (this.pending.length > 90) this.pending.shift();
      ZSim.movePlayer(this.me, inp.mx, inp.my, C.TICK);
      // instant feedback for own shots (server stays authoritative for hits)
      this.fireCd -= C.TICK;
      if (inp.fire && this.fireCd <= 0 && sp && sp.am > 0 && !sp.rl) {
        this.fireCd = C.FIRE_CD;
        const a = Math.hypot(inp.ax, inp.ay) > 0.15 ? Math.atan2(inp.ay, inp.ax) : (ents.p.get(this.myId) || {}).a || 0;
        muzzle(this.me.x + Math.cos(a) * 22, this.me.y + Math.sin(a) * 22, a);
        Sfx.shot(0.8);
      }
    }
    leave() { net.send({ t: 'leave' }); }
  }

  let session = null;
  let lastInput = { mx: 0, my: 0, ax: 0, ay: 0, fire: false };

  function startSession(s) {
    resetWorldState();
    session = s;
    if (s.me) { cam.x = s.me.x; cam.y = s.me.y; }
    $('#pause').classList.add('hidden');
    $('#btn-reload').classList.toggle('hidden', !isTouch);
    $('#btn-end').style.display = s.local ? 'none' : '';
    show('screen-game');
  }
  function endSession() {
    if (session) session.leave();
    session = null;
    sticks.L.id = sticks.R.id = null;
  }
  function togglePause() {
    const p = $('#pause');
    const open = p.classList.contains('hidden');
    p.classList.toggle('hidden', !open);
    if (session && session.local) session.paused = open;
    $('#pause-info').textContent = session && !session.local ? 'Online läuft das Spiel weiter.' : '';
    $('#btn-end').disabled = !(room && room.host === net.id);
  }
  $('#btn-pause').addEventListener('click', togglePause);
  $('#btn-resume').addEventListener('click', togglePause);
  $('#btn-quit').addEventListener('click', () => {
    const wasLocal = session && session.local;
    endSession();
    room = null;
    show('screen-menu');
    if (!wasLocal) net.send({ t: 'leave' });
  });
  $('#btn-end').addEventListener('click', () => net.send({ t: 'end' }));

  // ============================================================ networking + lobby
  let room = null;
  const net = {
    ws: null, id: null, ok: false, retry: 0,
    connect() {
      const custom = window.ZI_SERVER;
      const staticHost = location.protocol === 'file:' || /github\.io$|claudeusercontent|claude\.ai/.test(location.hostname);
      if (!custom && staticHost) return this.status('off', 'nur Solo – kein Server');
      let ws;
      try { ws = this.ws = new WebSocket(custom || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`); }
      catch (e) { return this.status('off', 'nur Solo – kein Server'); }
      this.status('', 'verbinde…');
      ws.onopen = () => { this.ok = true; this.retry = 0; this.status('ok', 'online'); this.send({ t: 'name', name: playerName() }); autoJoin(); };
      ws.onclose = () => {
        this.ok = false;
        this.status('off', 'offline – nur Solo');
        if (session && !session.local) { endSession(); show('screen-menu'); toast('Verbindung verloren'); }
        room = null;
        setTimeout(() => this.connect(), Math.min(10000, 1000 * 2 ** this.retry++));
      };
      ws.onmessage = (m) => this.onMessage(JSON.parse(m.data));
    },
    send(msg) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg)); },
    status(cls, text) { const el = $('#net-status'); el.className = 'dot ' + cls; el.textContent = text; },
    onMessage(m) {
      switch (m.t) {
        case 'hello': this.id = m.id; break;
        case 'rooms': renderRooms(m.list); break;
        case 'room': onRoom(m); break;
        case 'snap': if (session && !session.local) session.onSnap(m.s); break;
        case 'error': toast(m.msg); break;
      }
    },
  };

  function renderRooms(list) {
    const ul = $('#room-list');
    if (!list.length) { ul.innerHTML = '<li class="empty">Noch keine Räume – erstell einen.</li>'; return; }
    ul.innerHTML = list.map((r) => `<li data-code="${esc(r.code)}"><b>${esc(r.code)}</b><span>${esc(r.host)}</span><span class="meta">${r.n}/${r.max} · ${r.state === 'game' ? 'läuft' : 'Lobby'}</span></li>`).join('');
  }
  $('#room-list').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-code]');
    if (li) joinCode(li.dataset.code);
  });

  function onRoom(m) {
    room = m;
    const me = m.players.find((p) => p.id === net.id);
    if (m.state === 'game') {
      if (!session || session.local) startSession(new NetSession(net.id));
      return;
    }
    if (session && !session.local) { endSession(); toast('Zurück in der Lobby'); }
    if (!session) show('screen-room');
    $('#btn-code').textContent = m.code;
    $('#player-list').innerHTML = m.players.map((p) => `
      <li><span class="swatch" style="color:${C.COLORS[p.ci]}"></span>${esc(p.name)}${p.id === m.host ? ' <span class="crown">HOST</span>' : ''}${p.id === net.id ? ' <span class="crown" style="color:var(--mute)">(du)</span>' : ''}
      <span class="state ${p.ready ? 'ready' : ''}">${p.ready ? 'bereit' : 'wartet'}</span></li>`).join('');
    const isHost = m.host === net.id;
    const rb = $('#btn-ready');
    rb.classList.toggle('on', !!(me && me.ready));
    rb.textContent = me && me.ready ? '✓ Bereit' : 'Bereit';
    $('#btn-start').style.display = isHost ? '' : 'none';
    const allReady = m.players.every((p) => p.ready || p.id === m.host);
    $('#btn-start').textContent = allReady ? 'Starten' : 'Trotzdem starten';
    $('#room-hint').textContent = isHost
      ? m.players.length < 2 ? 'Lade Freunde mit dem Code ein – oder starte allein.' : allReady ? 'Alle bereit.' : 'Warte auf die anderen…'
      : 'Warte auf den Host…';
  }

  function joinCode(code) {
    code = String(code || '').toUpperCase().trim();
    if (code.length !== 4) return toast('Code hat 4 Zeichen');
    if (!net.ok) return toast('Keine Verbindung zum Server');
    Sfx.init();
    net.send({ t: 'join', code, name: playerName() });
  }
  function autoJoin() {
    const code = new URLSearchParams(location.search).get('r');
    if (code && !room) { joinCode(code); history.replaceState(null, '', location.pathname); }
  }

  $('#btn-create').addEventListener('click', () => {
    if (!net.ok) return toast('Server offline – probier „Solo testen“');
    Sfx.init();
    localStorage.setItem('zi-name', nameInput.value.trim());
    net.send({ t: 'create', name: playerName() });
  });
  $('#btn-join').addEventListener('click', () => joinCode($('#in-code').value));
  $('#in-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinCode(e.target.value); });
  $('#btn-solo').addEventListener('click', () => { Sfx.init(); localStorage.setItem('zi-name', nameInput.value.trim()); startSession(new LocalSession(playerName())); });
  $('#btn-ready').addEventListener('click', () => { const me = room && room.players.find((p) => p.id === net.id); net.send({ t: 'ready', v: !(me && me.ready) }); });
  $('#btn-start').addEventListener('click', () => { Sfx.init(); net.send({ t: 'start' }); });
  $('#btn-leave').addEventListener('click', () => { net.send({ t: 'leave' }); room = null; show('screen-menu'); });
  $('#btn-code').addEventListener('click', async () => {
    if (!room) return;
    const url = `${location.origin}${location.pathname}?r=${room.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'ZOMBIMPOSTER', text: `Komm in meinen Raum: ${room.code}`, url });
      else { await navigator.clipboard.writeText(url); toast('Einladungslink kopiert'); }
    } catch (e) { /* cancelled */ }
  });

  // ============================================================ rendering
  function worldToScreen(x, y) { return { x: (x - cam.x) * ZOOM + W / 2, y: (y - cam.y) * ZOOM + H / 2 }; }

  function flicker(t, seed) {
    const v = Math.sin(t * 7.3 + seed) + Math.sin(t * 17.1 + seed * 3) + Math.sin(t * 2.1 + seed);
    return v > 1.6 ? 0.15 : v > 1.3 ? 0.6 : 1;
  }

  function myPos(alpha) {
    const m = session.me;
    return { x: lerp(m.px, m.x, alpha), y: lerp(m.py, m.y, alpha) };
  }

  function render(dt, alpha) {
    gameTime += dt;
    const t = gameTime;
    const myId = session.myId;
    const meData = snap && snap.p.find((p) => p.id === myId);
    const mp = myPos(alpha);

    // smooth remote entities
    const k = 1 - Math.exp(-dt * 16);
    for (const [id, e] of ents.p) {
      if (id === myId) { e.x = mp.x; e.y = mp.y; e.a = lastAim(e); continue; }
      e.x = lerp(e.x, e.tx, k); e.y = lerp(e.y, e.ty, k); e.a += ZSim.angDiff(e.ta, e.a) * k;
    }
    for (const z of ents.z.values()) { z.x = lerp(z.x, z.tx, k); z.y = lerp(z.y, z.ty, k); z.a += ZSim.angDiff(z.ta, z.a) * k; z.hitT -= dt; z.atkT -= dt; }

    // camera: follow + look ahead where you aim
    const meE = ents.p.get(myId);
    const look = meE ? 70 : 0, la = meE ? meE.a : 0;
    const tx = mp.x + Math.cos(la) * look, ty = mp.y + Math.sin(la) * look;
    const ck = 1 - Math.exp(-dt * 6);
    cam.x = lerp(cam.x, tx, ck); cam.y = lerp(cam.y, ty, ck);
    const viewW = W / ZOOM, viewH = H / ZOOM;
    cam.x = clamp(cam.x, viewW / 2 - 40, C.W - viewW / 2 + 40);
    cam.y = clamp(cam.y, viewH / 2 - 40, C.H - viewH / 2 + 40);
    if (viewW > C.W) cam.x = C.W / 2;
    shake = Math.max(0, shake - dt * 30);
    const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;

    // ---- world pass
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#050608'; ctx.fillRect(0, 0, W, H);
    ctx.setTransform(DPR * ZOOM, 0, 0, DPR * ZOOM, DPR * (W / 2 - cam.x * ZOOM + sx), DPR * (H / 2 - cam.y * ZOOM + sy));
    const x0 = Math.max(0, cam.x - viewW / 2 - 10), y0 = Math.max(0, cam.y - viewH / 2 - 10);
    const x1 = Math.min(C.W, cam.x + viewW / 2 + 10), y1 = Math.min(C.H, cam.y + viewH / 2 + 10);
    ctx.drawImage(world, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);

    // particles (ground layer)
    particles = particles.filter((p) => (p.life -= dt) > 0);
    for (const p of particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - dt * 6; p.vy *= 1 - dt * 6;
      if (p.glow) continue;
      ctx.globalAlpha = p.shell ? 1 : clamp(p.life / p.max * 1.5, 0, 1);
      ctx.fillStyle = p.c; ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    ctx.globalAlpha = 1;

    // fires
    for (const l of MAP.lights) if (l.kind === 'fire') {
      for (let i = 0; i < 5; i++) {
        const fx = l.x + Math.sin(t * 9 + i * 2) * 5, fy = l.y + Math.cos(t * 11 + i) * 4 - i * 2;
        ctx.fillStyle = i % 2 ? 'rgba(255,140,40,0.8)' : 'rgba(255,210,90,0.8)';
        ctx.beginPath(); ctx.arc(fx, fy, 9 - i * 1.3 + Math.sin(t * 20 + i) * 2, 0, 7); ctx.fill();
      }
    }

    for (const z of ents.z.values()) drawZombie(z, t);
    for (const [id, e] of ents.p) if (e.data && !e.data.d) drawPlayer(e, id === myId, t);

    // ---- lighting pass (darkness with holes punched in)
    buildLight(t, alpha);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.drawImage(light, 0, 0, W, H);

    // warm glow tint
    ctx.setTransform(DPR * ZOOM, 0, 0, DPR * ZOOM, DPR * (W / 2 - cam.x * ZOOM + sx), DPR * (H / 2 - cam.y * ZOOM + sy));
    ctx.globalCompositeOperation = 'lighter';
    for (const l of MAP.lights) {
      if (l.broken) continue;
      const f = l.kind === 'fire' ? 0.8 + Math.sin(t * 18) * 0.1 : l.flicker ? flicker(t, l.x) : 1;
      const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r * 0.9);
      g.addColorStop(0, l.kind === 'fire' ? `rgba(255,120,30,${0.22 * f})` : `rgba(255,190,110,${0.1 * f})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
    }
    for (const f of flashes) {
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, 90);
      g.addColorStop(0, 'rgba(255,200,120,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(f.x - 90, f.y - 90, 180, 180);
    }
    // bullets as glowing tracers
    const bt = (performance.now() - bulletsAt) / 1000;
    ctx.lineCap = 'round';
    for (const b of bullets) {
      const bx = b.x + b.vx * bt, by = b.y + b.vy * bt;
      ctx.strokeStyle = 'rgba(255,220,140,0.9)'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(bx - b.vx * 0.025, by - b.vy * 0.025); ctx.lineTo(bx, by); ctx.stroke();
    }
    for (const p of particles) if (p.glow) { ctx.fillStyle = p.c; ctx.fillRect(p.x - 1, p.y - 1, p.s, p.s); }
    // muzzle flash sprite
    flashes = flashes.filter((f) => (f.t -= dt) > 0);
    for (const f of flashes) {
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.a);
      ctx.fillStyle = 'rgba(255,230,160,0.95)';
      ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(18 + Math.random() * 8, 0); ctx.lineTo(0, 4); ctx.fill();
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';

    // eyes of hunting zombies glow through the dark – you know they've seen you
    for (const z of ents.z.values()) {
      if (z.s !== 1) continue;
      const ex = Math.cos(z.a), ey = Math.sin(z.a), nx = -ey, ny = ex;
      ctx.fillStyle = 'rgba(255,40,30,0.95)'; ctx.shadowColor = 'red'; ctx.shadowBlur = 8;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(z.x + ex * 12 + nx * 3.5 * s, z.y + ey * 12 + ny * 3.5 * s, 1.6, 0, 7); ctx.fill(); }
      ctx.shadowBlur = 0;
    }
    // alert markers "!"
    markers = markers.filter((m) => (m.t -= dt) > 0);
    ctx.textAlign = 'center'; ctx.font = '900 22px system-ui';
    for (const m of markers) {
      const z = ents.z.get(m.id); if (!z) continue;
      ctx.globalAlpha = Math.min(1, m.t * 2.5); ctx.fillStyle = '#ff3b3b';
      ctx.fillText('!', z.x, z.y - 26 - (0.9 - m.t) * 14);
    }
    ctx.globalAlpha = 1;
    // name tags of teammates
    ctx.font = '700 11px system-ui';
    for (const [id, e] of ents.p) {
      if (id === myId || !e.data || e.data.d) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(e.data.n, e.x + 1, e.y - 25);
      ctx.fillStyle = C.COLORS[e.data.c]; ctx.fillText(e.data.n, e.x, e.y - 26);
    }
    // own laser sight while aiming
    if (meE && meData && !meData.d && (sticks.R.id !== null || (!usingTouch && mouse.used))) {
      const a = meE.a, g = ctx.createLinearGradient(mp.x, mp.y, mp.x + Math.cos(a) * 300, mp.y + Math.sin(a) * 300);
      g.addColorStop(0, 'rgba(255,60,60,0.45)'); g.addColorStop(1, 'rgba(255,60,60,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(mp.x + Math.cos(a) * 24, mp.y + Math.sin(a) * 24); ctx.lineTo(mp.x + Math.cos(a) * 300, mp.y + Math.sin(a) * 300); ctx.stroke();
    }

    // ---- screen space: vignette, hud, sticks
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.65)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    hurtFx = Math.max(0, hurtFx - dt * 1.8);
    const lowHp = meData && !meData.d && meData.hp <= 30 ? 0.25 + Math.sin(t * 6) * 0.1 : 0;
    const red = Math.max(hurtFx * 0.6, lowHp);
    if (red > 0) {
      const rg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.7);
      rg.addColorStop(0, 'rgba(120,0,0,0)'); rg.addColorStop(1, `rgba(160,0,0,${red})`);
      ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    }
    drawOffscreenMates(myId);
    drawHud(meData, t, dt);
    if (usingTouch) drawSticks();
  }

  function lastAim(e) {
    const a = Math.hypot(lastInput.ax, lastInput.ay) > 0.15 ? Math.atan2(lastInput.ay, lastInput.ax)
      : Math.hypot(lastInput.mx, lastInput.my) > 0.15 ? Math.atan2(lastInput.my, lastInput.mx) : e.a;
    return e.a + ZSim.angDiff(a, e.a) * 0.5;
  }

  function buildLight(t) {
    const L = lctx, s = ZOOM * LS;
    const toL = (x, y) => [((x - cam.x) * ZOOM + W / 2) * LS, ((y - cam.y) * ZOOM + H / 2) * LS];
    L.globalCompositeOperation = 'source-over';
    L.fillStyle = 'rgba(4,6,12,0.93)';
    L.clearRect(0, 0, light.width, light.height);
    L.fillRect(0, 0, light.width, light.height);
    L.globalCompositeOperation = 'destination-out';
    const radial = (x, y, r, a) => {
      const [lx, ly] = toL(x, y), R = r * s;
      if (lx < -R || ly < -R || lx > light.width + R || ly > light.height + R) return;
      const g = L.createRadialGradient(lx, ly, 0, lx, ly, R);
      g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.5, `rgba(0,0,0,${a * 0.55})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      L.fillStyle = g; L.beginPath(); L.arc(lx, ly, R, 0, 7); L.fill();
    };
    for (const l of MAP.lights) {
      if (l.broken) continue;
      if (l.kind === 'fire') radial(l.x, l.y, l.r * (0.92 + Math.sin(t * 13) * 0.05 + Math.random() * 0.04), 0.95);
      else radial(l.x, l.y, l.r, 0.85 * (l.flicker ? flicker(t, l.x) : 1));
    }
    for (const f of flashes) radial(f.x, f.y, 200, 0.9);
    // flashlights of every living survivor
    for (const [, e] of ents.p) {
      if (!e.data || e.data.d) continue;
      radial(e.x, e.y, 110, 0.8); // personal glow
      const [lx, ly] = toL(e.x, e.y);
      for (const [R, spread, a] of [[580, 0.55, 0.55], [520, 0.32, 1]]) {
        const RR = R * s;
        const g = L.createRadialGradient(lx, ly, 0, lx, ly, RR);
        g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.7, `rgba(0,0,0,${a * 0.6})`); g.addColorStop(1, 'rgba(0,0,0,0)');
        L.fillStyle = g; L.beginPath(); L.moveTo(lx, ly); L.arc(lx, ly, RR, e.a - spread, e.a + spread); L.closePath(); L.fill();
      }
    }
    L.globalCompositeOperation = 'source-over';
  }

  function drawShadow(x, y, r) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(x + 3, y + 4, r, r * 0.8, 0, 0, 7); ctx.fill(); }

  function drawPlayer(e, isMe, t) {
    const d = e.data, col = C.COLORS[d.c] || '#fff';
    if (d.inv && Math.floor(t * 10) % 2) ctx.globalAlpha = 0.5;
    drawShadow(e.x, e.y, 15);
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.a);
    ctx.fillStyle = '#1a1b1f'; ctx.fillRect(6, 3, 22, 5); // gun
    ctx.fillStyle = '#2b2d33'; ctx.fillRect(6, 2, 10, 7);
    ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(0, 0, 11, 15, 0, 0, 7); ctx.fill(); // shoulders
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#3a2e27'; ctx.beginPath(); ctx.arc(10, 5, 4, 0, 7); ctx.fill(); // hand
    ctx.fillStyle = '#2a211c'; ctx.beginPath(); ctx.arc(1, 0, 7.5, 0, 7); ctx.fill(); // head
    ctx.restore();
    ctx.globalAlpha = 1;
    if (isMe) { ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(e.x, e.y, 21, 0, 7); ctx.stroke(); }
  }

  function drawZombie(z, t) {
    const chase = z.s === 1, wob = Math.sin(t * (chase ? 9 : 4) + z.phase);
    drawShadow(z.x, z.y, 15);
    ctx.save(); ctx.translate(z.x, z.y); ctx.rotate(z.a + wob * 0.08);
    const lunge = z.atkT > 0 ? Math.sin((z.atkT / 0.25) * Math.PI) * 8 : 0;
    ctx.strokeStyle = '#4f5c43'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    const reach = (chase ? 20 : 10) + lunge;
    ctx.beginPath();
    ctx.moveTo(2, -10); ctx.lineTo(2 + reach, -9 + wob * 3);
    ctx.moveTo(2, 10); ctx.lineTo(2 + reach * (chase ? 1 : 0.7), 9 - wob * 3);
    ctx.stroke();
    ctx.fillStyle = z.hitT > 0 ? '#e8e2d0' : '#3d4834'; ctx.beginPath(); ctx.ellipse(0, 0, 11, 15, 0, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(90,10,10,0.6)'; ctx.beginPath(); ctx.arc(-3, 5, 4, 0, 7); ctx.fill();
    ctx.fillStyle = z.hitT > 0 ? '#fff' : '#66755a'; ctx.beginPath(); ctx.arc(4 + lunge * 0.3, 0, 8, 0, 7); ctx.fill();
    ctx.restore();
  }

  function drawOffscreenMates(myId) {
    for (const [id, e] of ents.p) {
      if (id === myId || !e.data || e.data.d) continue;
      const s = worldToScreen(e.x, e.y);
      if (s.x > 0 && s.x < W && s.y > 0 && s.y < H) continue;
      const a = Math.atan2(s.y - H / 2, s.x - W / 2), m = 26;
      const x = clamp(s.x, m, W - m), y = clamp(s.y, m + 40, H - m);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.fillStyle = C.COLORS[e.data.c]; ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.fill();
      ctx.restore();
    }
  }

  function drawHud(me, t) {
    const top = 12 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-t')) || 0);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    if (me) {
      // health
      const w = Math.min(180, W * 0.35);
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; rr(ctx, 12, top, w + 8, 16, 6); ctx.fill();
      ctx.fillStyle = me.hp > 30 ? '#b6ff3b' : '#ff3b3b'; rr(ctx, 16, top + 4, (w * me.hp) / C.P_HP, 8, 4); ctx.fill();
      // ammo
      const ay = top + 30;
      if (me.rl) {
        const p = clamp((performance.now() - reloadStart) / (C.RELOAD * 1000), 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; rr(ctx, 12, ay - 2, 108, 14, 5); ctx.fill();
        ctx.fillStyle = '#ffb547'; ctx.fillRect(16, ay + 2, 100 * p, 6);
        ctx.font = '800 10px system-ui'; ctx.fillText('NACHLADEN', 126, ay + 9);
      } else {
        for (let i = 0; i < C.MAG; i++) { ctx.fillStyle = i < me.am ? '#e8d28a' : 'rgba(255,255,255,0.12)'; rr(ctx, 14 + i * 9, ay, 5, 12, 2); ctx.fill(); }
      }
      // kills
      ctx.font = '800 13px system-ui'; ctx.fillStyle = '#e8e6df';
      ctx.fillText(`☠ ${me.k}`, 14, ay + 32);
    }
    // team / room
    if (snap && !session.local) {
      ctx.textAlign = 'right'; ctx.font = '700 11px system-ui';
      let y = top + 64;
      ctx.fillStyle = 'rgba(232,230,223,0.5)'; ctx.fillText(`RAUM ${room ? room.code : ''}`, W - 14, y); y += 16;
      for (const p of snap.p) {
        ctx.fillStyle = C.COLORS[p.c]; ctx.fillText(`${p.n}  ${p.d ? '✝' : p.hp}  ☠${p.k}`, W - 14, y); y += 15;
      }
    }
    // zombies left nearby (tension meter)
    if (snap) {
      const hunting = snap.z.filter((z) => z.s === 1).length;
      if (hunting) { ctx.textAlign = 'center'; ctx.font = '800 12px system-ui'; ctx.fillStyle = `rgba(255,59,59,${0.6 + Math.sin(t * 8) * 0.3})`; ctx.fillText(`${hunting} ${hunting === 1 ? 'JAGT' : 'JAGEN'} DICH`, W / 2, top + 14); }
    }
    // onboarding hint
    if (hintT > 0) {
      hintT -= 1 / 60;
      ctx.globalAlpha = clamp(hintT, 0, 1);
      ctx.textAlign = 'center'; ctx.font = '700 14px system-ui'; ctx.fillStyle = '#e8e6df';
      ctx.fillText(usingTouch ? 'Links: laufen  ·  Rechts: zielen – weiter ziehen = schießen' : 'WASD laufen  ·  Maus zielen  ·  Klick schießen  ·  R nachladen', W / 2, H * 0.28);
      ctx.font = '600 12px system-ui'; ctx.fillStyle = '#8b8f98';
      ctx.fillText('Bleib im Licht. Sie hören Schüsse.', W / 2, H * 0.28 + 20);
      ctx.globalAlpha = 1;
    }
    // death screen
    if (me && me.d) {
      ctx.fillStyle = 'rgba(60,0,0,0.45)'; ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center'; ctx.fillStyle = '#ff3b3b'; ctx.font = '900 34px system-ui';
      ctx.fillText('GEFRESSEN', W / 2, H / 2 - 6);
      ctx.fillStyle = '#e8e6df'; ctx.font = '700 14px system-ui';
      ctx.fillText(`Respawn in ${Math.max(0, me.rs)}…`, W / 2, H / 2 + 20);
    }
  }

  function drawSticks() {
    for (const s of [sticks.L, sticks.R]) {
      const active = s.id !== null;
      const home = stickHome(s.side);
      const bx = active ? s.bx : home.x, by = active ? s.by : home.y;
      const kx = active ? s.bx + s.vx * STICK_R : bx, ky = active ? s.by + s.vy * STICK_R : by;
      const firing = s.side === 'R' && active && s.mag > 0.4;
      ctx.globalAlpha = active ? 0.9 : 0.35;
      ctx.strokeStyle = firing ? 'rgba(255,80,60,0.9)' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, by, STICK_R, 0, 7); ctx.stroke();
      if (s.side === 'R') { // trigger ring = where shooting starts
        ctx.setLineDash([3, 5]); ctx.strokeStyle = 'rgba(255,80,60,0.35)';
        ctx.beginPath(); ctx.arc(bx, by, STICK_R * 0.4, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.fillStyle = firing ? 'rgba(255,80,60,0.55)' : 'rgba(255,255,255,0.22)';
      ctx.beginPath(); ctx.arc(kx, ky, 24, 0, 7); ctx.fill();
      if (!active) {
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '800 10px system-ui'; ctx.textAlign = 'center';
        ctx.fillText(s.side === 'L' ? 'LAUFEN' : 'ZIELEN · FEUER', bx, by + STICK_R + 16);
      }
      ctx.globalAlpha = 1;
    }
  }

  // menu background: slow drift over the dark street
  function renderMenuBg(dt) {
    gameTime += dt;
    if (!world.built) buildStatic();
    cam.x = 1600 + Math.sin(gameTime * 0.05) * 1100; cam.y = 800 + Math.sin(gameTime * 0.07) * 120;
    ctx.setTransform(DPR * ZOOM, 0, 0, DPR * ZOOM, DPR * (W / 2 - cam.x * ZOOM), DPR * (H / 2 - cam.y * ZOOM));
    ctx.fillStyle = '#050608'; ctx.fillRect(cam.x - W, cam.y - H, W * 2 / ZOOM, H * 2 / ZOOM);
    ctx.drawImage(world, 0, 0);
    const saved = new Map(ents.p); ents.p.clear();
    buildLight(gameTime);
    ents.p = saved;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.drawImage(light, 0, 0, W, H);
  }

  // ============================================================ main loop (fixed 30 Hz sim, render every frame)
  let last = performance.now(), acc = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (session && session.me) {
      acc += dt;
      let steps = 0;
      while (acc >= C.TICK && steps < 4) {
        acc -= C.TICK; steps++;
        lastInput = sampleInput(session.me);
        session.tick(lastInput);
      }
      if (steps === 4) acc = 0;
      render(dt, clamp(acc / C.TICK, 0, 1));
    } else if (session) {
      // waiting for first snapshot
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.fillStyle = '#050608'; ctx.fillRect(0, 0, W, H);
    } else {
      renderMenuBg(dt);
    }
    requestAnimationFrame(frame);
  }

  net.connect();
  requestAnimationFrame(frame);
  // debug handle for automated tests
  window.__zi = { get session() { return session; }, get snap() { return snap; }, net };
})();
