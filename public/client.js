/* ZOMBIMPOSTER – client: lobby UI, input, prediction, rendering, audio */
(() => {
  'use strict';
  const { C } = ZSim;
  // build walk cycles in the background while the menu is up (sprite worker)
  ZSprites.prewarm([0, 3, 1, 2, 4, 5, 6], [C.COLORS[0]]);
  setTimeout(() => ZSprites.prewarm([], C.COLORS), 4000);
  // the city being shown: a client-side copy built from the round's seed, kept in sync via snapshots
  let MAP = ZSim.MAP, mapKey = '';
  const $ = (s) => document.querySelector(s);
  const clamp = ZSim.clamp;
  const lerp = (a, b, t) => a + (b - a) * t;
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

  // ============================================================ UI helpers
  // menu flow: title (intro) → main menu → solo / online → options; quitting a game returns to where it started
  let menuScreen = 'screen-menu', curScreen = 'screen-title';
  const MENU_HOME = { 'screen-solo': 1, 'screen-online': 1, 'screen-menu': 1 };
  function show(id) {
    if (id === 'screen-menu' && curScreen === 'screen-title') { /* keep */ }
    if (MENU_HOME[id]) menuScreen = id;
    curScreen = id;
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    document.body.classList.toggle('playing', id === 'screen-game');
    document.body.classList.toggle('titled', id === 'screen-title');
    if (window.ZTitle) ZTitle.run(id !== 'screen-game');
    if (id === 'screen-solo') $('#solo-opts').textContent = optsSummary(myFlags(), myLevel());
    if (id === 'screen-menu') $('#menu-name').textContent = playerName();
  }
  const backToMenu = () => show(menuScreen);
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
  // device id for this tab: after a dropped connection the server gives us our old seat back
  const deviceId = (() => {
    let id = null;
    try { id = sessionStorage.getItem('zi-cid'); } catch (e) { /* private mode */ }
    if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); try { sessionStorage.setItem('zi-cid', id); } catch (e) { /* ignore */ } }
    return id;
  })();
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
    // weapon cards: each one sounds like itself
    wshot(w, v = 1) {
      if (w === 0) { this.noiseHit(0.45 * v, 3400, 0.05); this.tone(0.3 * v, 220, 90, 0.05, 'square'); }
      else if (w === 1) { this.noiseHit(1.2 * v, 1400, 0.3); this.tone(0.9 * v, 90, 30, 0.25, 'triangle'); }
      else if (w === 2) { if (Math.random() < 0.35) this.noiseHit(0.35 * v, 700, 0.18); }
      else if (w === 3) { this.tone(0.5 * v, 2400, 180, 0.3, 'sawtooth'); this.noiseHit(0.6 * v, 5000, 0.12, 'highpass'); }
      else if (w === 4) { for (let i = 0; i < 3; i++) setTimeout(() => this.noiseHit(0.35 * v, 6000, 0.03, 'highpass'), i * 25); this.tone(0.2 * v, 900, 1500, 0.08, 'square'); }
    },
    power() { [0, 4, 7, 12, 16].forEach((n, i) => setTimeout(() => { const f = this.note(n); this.tone(0.24, f, f * 1.01, 0.14, 'sawtooth'); }, i * 55)); this.noiseHit(0.6, 300, 0.5); this.tone(0.5, 60, 30, 0.6, 'sine'); },
    hit(v) { this.noiseHit(0.5 * v, 700, 0.07); },
    spark(v) { this.noiseHit(0.25 * v, 4000, 0.04, 'highpass'); },
    click() { this.tone(0.18, 1400, 900, 0.03, 'square'); },
    reload() { this.tone(0.15, 500, 300, 0.05, 'square'); setTimeout(() => this.tone(0.2, 900, 1300, 0.04, 'square'), 380); },
    hurt() { this.tone(0.7, 110, 40, 0.25, 'sine'); this.noiseHit(0.4, 500, 0.15); },
    zdie(v) { this.tone(0.4 * v, 160, 50, 0.4, 'sawtooth'); this.noiseHit(0.4 * v, 400, 0.25); },
    creak(v) { this.tone(0.25 * v, 180, 120, 0.35, 'sawtooth'); this.noiseHit(0.15 * v, 900, 0.3, 'bandpass'); },
    slam(v) { this.noiseHit(0.6 * v, 500, 0.12); this.tone(0.5 * v, 110, 60, 0.15, 'triangle'); },
    hammer(v) { for (let i = 0; i < 3; i++) setTimeout(() => { this.noiseHit(0.45 * v, 1400, 0.05); this.tone(0.3 * v, 260, 180, 0.05, 'square'); }, i * 110); },
    crash(v) { this.noiseHit(0.9 * v, 700, 0.5); this.tone(0.6 * v, 90, 35, 0.4, 'sawtooth'); },
    thud(v) { this.noiseHit(0.5 * v, 300, 0.12); this.tone(0.4 * v, 80, 45, 0.12, 'sine'); },
    beep(v, hi) { this.tone(0.22 * v, hi ? 1250 : 900, hi ? 1250 : 900, 0.18, 'square'); },
    engine(v, on) { this.tone(0.35 * v, on ? 40 : 90, on ? 90 : 30, 0.8, 'sawtooth'); this.noiseHit(0.3 * v, 400, 0.6); },
    lvl() { this.tone(0.2, 440, 660, 0.12, 'square'); setTimeout(() => this.tone(0.2, 660, 990, 0.18, 'square'), 90); },
    // reward sounds: pitch climbs with the combo (pentatonic, so a kill streak plays a little run)
    note(n) { return 523.25 * Math.pow(2, ([0, 2, 4, 7, 9][n % 5] + 12 * Math.floor(n / 5)) / 12); },
    ding(combo) { const f = this.note(Math.min(14, combo - 1)); this.tone(0.16, f, f, 0.09, 'square'); this.tone(0.1, f * 2, f * 2, 0.14, 'sine'); },
    orb(i) { const f = this.note(5 + (i % 10)); this.tone(0.07, f, f * 1.5, 0.05, 'sine'); },
    crit() { this.tone(0.22, 1800, 2600, 0.05, 'square'); this.noiseHit(0.3, 6000, 0.05, 'highpass'); },
    streak(tier) { for (let i = 0; i < 3 + tier; i++) setTimeout(() => this.tone(0.17, this.note(i * 2 + tier), this.note(i * 2 + tier), 0.11, 'square'), i * 65); this.tone(0.35, 70, 40, 0.35, 'sine'); },
    levelUp() { [0, 2, 4, 7].forEach((n, i) => setTimeout(() => { const f = this.note(n + 5); this.tone(0.2, f, f, 0.16, 'square'); this.tone(0.1, f / 2, f / 2, 0.2, 'triangle'); }, i * 80)); },
    pickup() { this.tone(0.2, 660, 990, 0.08, 'square'); setTimeout(() => this.tone(0.18, 990, 1320, 0.1, 'square'), 70); },
    install() { this.noiseHit(0.4, 1800, 0.05); this.tone(0.25, 300, 200, 0.06, 'square'); setTimeout(() => { this.noiseHit(0.4, 1800, 0.05); this.tone(0.2, 880, 1320, 0.15, 'square'); }, 140); },
    // the truck's engine: one running oscillator, pitch follows the speed
    motor(level, speed) {
      if (!this.ctx) return;
      if (!this.mot) {
        const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
        o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 320; g.gain.value = 0;
        o.connect(f).connect(g).connect(this.master); o.start();
        this.mot = { o, g };
      }
      const t = this.ctx.currentTime;
      this.mot.o.frequency.setTargetAtTime(38 + speed * 0.16, t, 0.08);
      this.mot.g.gain.setTargetAtTime(level, t, 0.1);
    },
    bird() { const f = 2400 + Math.random() * 1400; for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) setTimeout(() => this.tone(0.035, f, f * 1.25, 0.06, 'sine'), i * 90); },
    cricket() { const f = 4200 + Math.random() * 600; for (let i = 0; i < 3; i++) setTimeout(() => this.tone(0.02, f, f, 0.025, 'square'), i * 45); },
    record() { [0, 4, 7, 9, 12].forEach((n, i) => setTimeout(() => this.tone(0.2, this.note(n), this.note(n), 0.22, 'square'), i * 110)); },
    heal(v = 1) { if (v <= 0.02) return; this.tone(0.25 * v, 520, 1040, 0.25, 'sine'); setTimeout(() => this.tone(0.2 * v, 780, 1560, 0.3, 'sine'), 120); },
    thunder(v) { this.noiseHit(0.9 * v, 220, 2.2); this.tone(0.5 * v, 55, 30, 1.8, 'sine'); },
    rotor(v) { this.noiseHit(0.35 * v, 260, 0.06); },
    rain(on, heavy) {
      if (!this.ctx) return;
      if (this.rainSrc) { try { this.rainSrc.stop(); } catch (e) { /* ignore */ } this.rainSrc = null; }
      if (!on) return;
      const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
      const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1800;
      const g = c.createGain(); g.gain.value = heavy ? 0.16 : 0.1;
      src.connect(f).connect(g).connect(this.master); src.start(); this.rainSrc = src;
    },
    spit(v) { this.noiseHit(0.5 * v, 1200, 0.12); this.tone(0.3 * v, 300, 900, 0.1, 'sine'); },
    acid(v) { this.noiseHit(0.35 * v, 5000, 0.35, 'highpass'); this.tone(0.15 * v, 220, 120, 0.2, 'sine'); },
    fuse(v) { this.tone(0.35 * v, 90, 260, 0.7, 'sawtooth'); this.tone(0.25 * v, 600, 1800, 0.7, 'square'); },
    boom(v) { this.noiseHit(1.0 * v, 900, 0.6); this.tone(0.9 * v, 90, 25, 0.7, 'sine'); this.noiseHit(0.5 * v, 300, 0.9); },
    scream(v) {
      if (!this.ctx || v <= 0.02) return;
      const c = this.ctx, t = c.currentTime;
      for (const [f, d] of [[880, 0], [1240, 0.02], [660, 0.05]]) {
        const o = c.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t + d); o.frequency.linearRampToValueAtTime(f * 1.35, t + 0.35); o.frequency.linearRampToValueAtTime(f * 0.8, t + 1.1);
        const l = c.createOscillator(); l.frequency.value = 24; const lg = c.createGain(); lg.gain.value = f * 0.04; l.connect(lg).connect(o.frequency);
        const fl = c.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 1600; fl.Q.value = 1.5;
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22 * v, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
        o.connect(fl).connect(g).connect(this.master); o.start(t + d); l.start(t); o.stop(t + 1.2); l.stop(t + 1.2);
      }
    },
    siren() {
      if (!this.ctx) return;
      const c = this.ctx, t = c.currentTime;
      const o = c.createOscillator(); o.type = 'square';
      o.frequency.setValueAtTime(420, t); o.frequency.linearRampToValueAtTime(760, t + 0.6); o.frequency.linearRampToValueAtTime(420, t + 1.2); o.frequency.linearRampToValueAtTime(760, t + 1.8);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.1); g.gain.setValueAtTime(0.12, t + 1.7); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + 2.3);
    },
    horde() {
      if (!this.ctx) return;
      this.siren();
      for (let i = 0; i < 6; i++) setTimeout(() => this.growl(0.7, 0.5 + Math.random() * 0.8), i * 160);
      this.tone(0.6, 70, 30, 2.5, 'sawtooth');
    },
    growl(v, pitch) {
      if (!this.ctx || v <= 0.02) return;
      pitch = pitch || 1;
      const c = this.ctx, t = c.currentTime, dur = (0.7 + Math.random() * 0.3) / Math.sqrt(pitch);
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime((75 + Math.random() * 30) * pitch, t); o.frequency.linearRampToValueAtTime(55 * pitch, t + dur);
      const l = c.createOscillator(); l.frequency.value = 11 + Math.random() * 6; const lg = c.createGain(); lg.gain.value = 18; l.connect(lg).connect(o.frequency);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.Q.value = 6;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * v, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f).connect(g).connect(this.master); o.start(t); l.start(t); o.stop(t + dur); l.stop(t + dur);
    },
  };
  const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* ignore */ } };

  // ============================================================ canvas + viewport (pixel buffer)
  // The scene is drawn into a small "art" buffer (1 art px = 2 world units) and
  // upscaled with nearest-neighbour by an integer factor S → crisp pixel art.
  const A = 0.5; // art pixels per world unit
  const cv = $('#game');
  const ctx = cv.getContext('2d');
  const buf = document.createElement('canvas');
  const bctx = buf.getContext('2d');
  const light = document.createElement('canvas');
  const lctx = light.getContext('2d');
  // "Glow" look: graded copy of the art buffer + a small bloom chain (no pixel readbacks)
  const grade = document.createElement('canvas');
  const gctx = grade.getContext('2d');
  const bloomA = document.createElement('canvas'), baCtx = bloomA.getContext('2d');
  const bloomT = document.createElement('canvas'), btCtx = bloomT.getContext('2d');
  const bloomB = document.createElement('canvas'), bbCtx = bloomB.getContext('2d');
  const bloomC = document.createElement('canvas'), bcCtx = bloomC.getContext('2d');
  const bloomD = document.createElement('canvas'), bdCtx = bloomD.getContext('2d');
  const canFilter = (() => { try { gctx.filter = 'saturate(1.5)'; return gctx.filter === 'saturate(1.5)'; } catch (e) { return false; } })();
  let W = 0, H = 0, DPR = 1, S = 3, BW = 0, BH = 0, U = 1;
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 3);
    // the canvas' real box: on iOS innerHeight and the fixed 100% box differ while the toolbar slides
    const r = cv.getBoundingClientRect();
    W = r.width || innerWidth; H = r.height || innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    S = Math.max(2, Math.round(Math.max(cv.width, cv.height) / 440)); // ≈440 art px on the long side
    BW = Math.ceil(cv.width / S); BH = Math.ceil(cv.height / S);
    buf.width = light.width = grade.width = BW + 2; buf.height = light.height = grade.height = BH + 2;
    bloomA.width = bloomT.width = bloomD.width = Math.ceil((BW + 2) / 4); bloomA.height = bloomT.height = bloomD.height = Math.ceil((BH + 2) / 4);
    bloomB.width = Math.ceil((BW + 2) / 8); bloomB.height = Math.ceil((BH + 2) / 8);
    bloomC.width = Math.ceil((BW + 2) / 16); bloomC.height = Math.ceil((BH + 2) / 16);
    U = S / DPR; // CSS px per art px (HUD uses the same pixel grid)
    stickSprites.clear();
  }
  addEventListener('resize', resize);
  if (window.visualViewport) visualViewport.addEventListener('resize', resize);
  // pointer position in canvas (CSS px) coordinates – the same space the sticks are drawn in
  function canvasPt(e) {
    const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left) * (W / (r.width || W)), (e.clientY - r.top) * (H / (r.height || H))];
  }

  // ============================================================ input: twin sticks + keyboard/mouse
  const STICK_R = 56;
  const sticks = { L: mkStick('L'), R: mkStick('R') };
  function mkStick(side) { return { side, id: null, bx: 0, by: 0, x: 0, y: 0, vx: 0, vy: 0, mag: 0 }; }
  const keys = new Set();
  const mouse = { x: 0, y: 0, down: false, used: false };
  let usingTouch = isTouch;
  let reloadReq = false;
  let useHeld = false;
  let pickReq = 0; // level-up card chosen this tick (1–3)

  // safe-area insets (notch, home bar) in px – a CSS var holding env() can't be read directly
  const safeProbe = document.createElement('div');
  safeProbe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0) env(safe-area-inset-right,0) env(safe-area-inset-bottom,0) env(safe-area-inset-left,0)';
  document.body.appendChild(safeProbe);
  function safeInsets() {
    const cs = getComputedStyle(safeProbe);
    return { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
  }
  // sticks sit well inside the screen so every direction (also down-left) has room for the thumb
  function stickHome(side) {
    const si = safeInsets();
    const mx = STICK_R + 48, my = STICK_R + 44;
    return side === 'L' ? { x: si.l + mx, y: H - si.b - my } : { x: W - si.r - mx, y: H - si.b - my };
  }
  function updateStick(s, x, y) {
    let dx = x - s.bx, dy = y - s.by;
    const d = Math.hypot(dx, dy);
    if (d > STICK_R && s.side === 'R') { // aim stick: base follows the thumb – no "dead" stick when you overshoot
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
    const [px, py] = canvasPt(e);
    if (e.pointerType === 'mouse') { usingTouch = false; mouse.down = e.button === 0; mouse.x = px; mouse.y = py; mouse.used = true; return; }
    usingTouch = true;
    const s = px < W / 2 ? sticks.L : sticks.R;
    if (s.id !== null) return;
    s.id = e.pointerId;
    if (s.side === 'L') { const h = stickHome('L'); s.bx = h.x; s.by = h.y; } // move pad stays fixed
    else { s.bx = px; s.by = py; }
    updateStick(s, px, py);
    cv.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  cv.addEventListener('pointermove', (e) => {
    const [px, py] = canvasPt(e);
    if (e.pointerType === 'mouse') { mouse.x = px; mouse.y = py; mouse.used = true; return; }
    for (const s of [sticks.L, sticks.R]) if (s.id === e.pointerId) updateStick(s, px, py);
  });
  const release = (e) => {
    if (e.pointerType === 'mouse') { mouse.down = false; return; }
    for (const s of [sticks.L, sticks.R]) if (s.id === e.pointerId) { s.id = null; s.vx = s.vy = s.mag = 0; }
  };
  cv.addEventListener('pointerup', release);
  cv.addEventListener('pointercancel', release);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  // iOS: long-press opens the loupe / text selection and double-tap zooms – block the
  // native touch handling on everything you touch during play (pointer events still fire)
  for (const el of [cv, $('#btn-use'), $('#btn-reload'), $('#btn-wpn'), $('#cards')]) {
    el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    el.addEventListener('touchend', (e) => e.preventDefault(), { passive: false });
  }
  document.addEventListener('selectstart', (e) => { if (!e.target.closest || !e.target.closest('input, textarea')) e.preventDefault(); });
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (curScreen === 'screen-title') { if (!e.repeat) pressStart(); e.preventDefault(); return; }
    if (e.code === 'Escape' && !session && curScreen !== 'screen-menu') {
      if (curScreen === 'screen-opts') $('#btn-opts-back').click();
      else if (curScreen === 'screen-room') $('#btn-leave').click();
      else show('screen-menu');
      return;
    }
    keys.add(e.code); usingTouch = false; Sfx.init();
    if (/^Digit[1-6]$/.test(e.code)) { pickReq = +e.code[5]; const b = cardsEl.querySelector(`.card[data-i="${pickReq}"]`); if (b) { b.classList.add('picked'); cardsEl.classList.add('chosen'); } }
    if (e.code === 'KeyQ') wpnReq = true;
    if (e.code === 'KeyR') reloadReq = true;
    if (e.code === 'Escape' && session) togglePause();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); mouse.down = false; });
  $('#btn-reload').addEventListener('pointerdown', (e) => { e.stopPropagation(); reloadReq = true; Sfx.init(); });
  $('#btn-wpn').addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); wpnReq = true; Sfx.init(); });
  const useBtn = $('#btn-use');
  useBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); useHeld = true; Sfx.init(); try { useBtn.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ } });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) useBtn.addEventListener(ev, () => { useHeld = false; });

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
    const inp = { mx, my, ax, ay, fire, reload: reloadReq, use: useHeld || keys.has('KeyE'), pick: pickReq, wpn: wpnReq };
    reloadReq = false; pickReq = 0; wpnReq = false;
    return inp;
  }

  // ============================================================ client-side world state
  const ents = { p: new Map(), z: new Map() };
  let bullets = [], bulletsAt = 0, pickups = [], crates = [];
  let particles = [], flashes = [], markers = [];
  let spits = [], dying = [], rings = [], booms = [];
  let heli = null, smoke = [], lightning = 0, roofA = new Map();
  // escape mode: the pickup (interpolated like everyone else), loose truck parts
  let truckE = null, items = [];
  let snap = null;
  let shake = 0, hurtFx = 0, gameTime = 0, hintT = 0, reloadStart = 0;
  let lastGrowl = 0, banner = null, bossCam = null, bossFloat = null;
  const BOSS_S = 2.4; // the mother is drawn this much bigger than her sprite
  const pname = (id) => { const p = snap && snap.p.find((q) => q.id === id); return p ? p.n : '?'; };
  // reward feedback ("juice"): floating numbers, XP orbs, combo counter, streak call-outs, hit-stop
  let wpnReq = false, beams = [], wpnFx = 0, wpnCol = '#ffd27a';
  let xpBar = { x: 40, y: 40 }, floats = [], orbs = [], announce = null, hitStop = 0, xpFlash = 0, orbN = 0, ambT = 3;
  const combo = { n: 0, t: 0, punch: 0, best: 0 };
  const STREAKS = [[2, 'DOPPEL!', '#ffe08a'], [3, 'TRIPLE!', '#ffd27a'], [5, 'MASSAKER!', '#ffb347'], [8, 'BLUTRAUSCH!', '#ff7a3a'],
    [12, 'UNAUFHALTSAM!', '#ff3b5c'], [17, 'ZOMBIEFRESSER!', '#ff4adf'], [25, 'GOTTMODUS!', '#7af0ff'], [35, 'LEGENDE!', '#ffffff'],
    [50, 'GEMETZEL!', '#ff2a2a'], [70, 'ZOMBIE-ERNTE!', '#9be33a'], [100, 'APOKALYPSE!', '#ffe14a'], [150, 'UNSTERBLICH!', '#ffffff']];
  const comboCol = (n) => { let c = '#e8e6df'; for (const [k, , col] of STREAKS) if (n >= k) c = col; return c; };
  function floatText(x, y, str, col, size, dur) { floats.push({ x, y, str, col, size: size || 6, t: 0, dur: dur || 0.9, vx: (Math.random() - 0.5) * 30 }); }
  function callout(str, col, tier) { announce = { str, col, t: 0, dur: 1.3, tier }; }
  const cam = { x: 0, y: 0 };

  function resetWorldState() {
    ents.p.clear(); ents.z.clear();
    bullets = []; particles = []; flashes = []; markers = [];
    spits = []; dying = []; rings = []; booms = []; smoke = []; heli = null; lightning = 0; roofA = new Map();
    truckE = null; items = [];
    snap = null; shake = hurtFx = 0; hintT = 9; gameTime = 0; banner = null; bossCam = null; bossFloat = null;
    beams = []; wpnFx = 0; floats = []; orbs = []; announce = null; hitStop = 0; xpFlash = 0; combo.n = combo.t = combo.punch = combo.best = 0;
    if (!worldClean.width || worldClean.width !== world.width) buildStatic();
    else { wctx.globalCompositeOperation = 'copy'; wctx.drawImage(worldClean, 0, 0); wctx.globalCompositeOperation = 'source-over'; }
  }

  // switch to the round's city (built locally from its seed – same on every client)
  function ensureMap(seed, flags, stage) {
    const key = `${seed}|${flags}|${stage || 0}`;
    if (key === mapKey) return;
    const sameRound = mapKey && mapKey.split('|').slice(0, 2).join('|') === `${seed}|${flags}`;
    MAP = ZSim.buildMap(seed, flags, stage || 0);
    mapKey = key;
    if (sameRound) { // next part of the escape: wipe the old scenery's leftovers
      particles = []; dying = []; rings = []; booms = []; smoke = []; markers = []; floats = []; orbs = []; roofA = new Map(); truckE = null;
    }
    ZSim.useMap(MAP);
    buildStatic();
    buildRoofs();
    startWeather();
  }

  // priv: what only this player gets (card offer, imposter role) – merged into a copy of my entry,
  // never into the snapshot itself (the P2P host hands the same object to everybody)
  // velocity from the last two snapshots (s.k = server tick): between snapshots others keep moving
  // instead of stopping and catching up – needed because snapshots come only 20 times a second
  const snapAt = { t: 0 };
  function setVel(e, k, x, y) {
    if (k == null) { e.vx = e.vy = 0; return; }
    const dk = e.k0 != null ? k - e.k0 : 0;
    if (dk > 0 && dk < 12) {
      const vx = (x - e.x0) / (dk * C.TICK), vy = (y - e.y0) / (dk * C.TICK);
      if (Math.hypot(vx, vy) < 600) { e.vx = vx; e.vy = vy; } else e.vx = e.vy = 0; // teleport / respawn
    } else e.vx = e.vy = 0;
    e.k0 = k; e.x0 = x; e.y0 = y;
  }
  function aheadOf(e) { const t = Math.min(0.12, (performance.now() - snapAt.t) / 1000); return [e.tx + (e.vx || 0) * t, e.ty + (e.vy || 0) * t]; }

  function applySnapshot(s, myId, priv) {
    snap = s;
    snapAt.t = performance.now();
    if (s.g && s.g.sd != null) ensureMap(s.g.sd, s.g.f, s.g.st);
    ZSim.useMap(MAP);
    ZSim.applyMapState(MAP, s.m);
    heli = s.h || null;
    const seenP = new Set(), seenZ = new Set();
    for (const p of s.p) {
      seenP.add(p.id);
      let e = ents.p.get(p.id);
      if (!e) { e = { x: p.x, y: p.y, a: p.a }; ents.p.set(p.id, e); }
      Object.assign(e, { tx: p.x, ty: p.y, ta: p.a, data: p });
      setVel(e, p.d || p.dn ? null : s.k, p.x, p.y);
      if (p.d || p.dn) { e.x = p.x; e.y = p.y; }
    }
    for (const id of ents.p.keys()) if (!seenP.has(id)) ents.p.delete(id);
    for (const [id, x, y, a100, st, k, act, burn] of s.z) { // compact: [id, x, y, angle*100, state, kind, act, burning?]
      seenZ.add(id);
      let e = ents.z.get(id);
      if (!e) { e = { id, x, y, a: a100 / 100, hitT: 0, atkT: 0, phase: Math.random() * 10 }; ents.z.set(id, e); }
      e.tx = x; e.ty = y; e.ta = a100 / 100; e.s = st; e.k = k; e.act = act || 0; e.burn = burn || 0;
      setVel(e, s.k, x, y);
    }
    for (const id of ents.z.keys()) if (!seenZ.has(id)) ents.z.delete(id);
    bullets = s.b; spits = s.s || []; pickups = s.pk || []; crates = s.cr || []; bulletsAt = performance.now();
    items = s.it || [];
    if (s.tr) {
      const [x, y, a100, v, hp, parts, fl, rep] = s.tr;
      if (!truckE || Math.hypot(truckE.x - x, truckE.y - y) > 400) truckE = { x, y, a: a100 / 100 };
      Object.assign(truckE, { tx: x, ty: y, ta: a100 / 100, v, hp, parts, ready: fl & 1, stall: fl & 2, parked: fl & 4, rep });
    } else truckE = null;
    for (const ev of s.e) handleEvent(ev, myId);
    const mine = s.p.find((p) => p.id === myId);
    const me = mine ? Object.assign({}, mine, priv || {}) : null;
    updateCards(me, s);
    updateRole(s, me);
    updateVote(s, myId);
  }

  // imposter mode: everybody is told at the start of the round; the imposter learns their role
  let roleShown = false, lastIc = '';
  function updateRole(s, me) {
    if (!me || !s.g) return;
    if (s.t < 1) { roleShown = false; lastIc = ''; } // a new round
    if (!roleShown && s.g.im) {
      roleShown = true;
      banner = me.im
        ? { title: 'DU BIST DER IMPOSTER', sub: 'Beim Level-up gibt es rote Sabotage-Karten. Bleib unauffällig.', t: 6, red: 1 }
        : { title: 'EIN IMPOSTER IST UNTER EUCH', sub: 'Jemand sabotiert heimlich. Achtet darauf, was sich verändert.', t: 6, red: 1 };
    }
    if (me.im && session) session.isImp = true;
    const ic = me.ic || '';
    if (lastIc && ic !== lastIc) {
      const i = [...ic].findIndex((v, k) => +v > +(lastIc[k] || 0));
      if (i >= 0) toast(`Sabotage: ${ZSim.SABOTAGE[i].name}`);
    }
    lastIc = ic;
  }

  function vol(x, y) {
    const me = session && session.me;
    if (!me) return 1;
    return clamp(1 - Math.hypot(x - me.x, y - me.y) / 1000, 0, 1);
  }

  function handleEvent(ev, myId) {
    switch (ev.t) {
      case 'shot': {
        const pe = ents.p.get(ev.id); if (pe) pe.recoilT = 0.07;
        if (ev.w === 2) for (let i = 0; i < 4; i++) { const aa = ev.a + (Math.random() - 0.5) * 0.5, sp = 420 + Math.random() * 260; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.3 + Math.random() * 0.15, max: 0.45, c: Math.random() < 0.4 ? '#fff4b0' : Math.random() < 0.6 ? '#ffb347' : '#ff5a1a', s: 2.6, glow: 1, flame: 1 }); }
        if (ev.w != null) {
          if (ev.id === myId && session.predictsShots) break;
          if (ev.w !== 2) muzzle(ev.x, ev.y, ev.a);
          Sfx.wshot(ev.w, vol(ev.x, ev.y) * 0.7);
          break;
        }
        if (typeof ev.id === 'string') { muzzle(ev.x, ev.y, ev.a); Sfx.shot(vol(ev.x, ev.y) * 0.5); break; } // auto-gun
        if (ev.id === myId && session.predictsShots) break;
        muzzle(ev.x, ev.y, ev.a);
        Sfx.shot(vol(ev.x, ev.y) * 0.8);
        break;
      }
      case 'rail': {
        beams.push({ k: 'rail', x: ev.x, y: ev.y, x2: ev.x2, y2: ev.y2, t: 0, dur: 0.3 });
        const L = Math.hypot(ev.x2 - ev.x, ev.y2 - ev.y);
        for (let d = 0; d < L; d += 18) { const x = ev.x + ((ev.x2 - ev.x) * d) / L, y = ev.y + ((ev.y2 - ev.y) * d) / L; particles.push({ x, y, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60, life: 0.4, max: 0.4, c: Math.random() < 0.5 ? '#7af0ff' : '#e8ffff', s: 2, glow: 1 }); }
        if (ev.id === myId) { shake = Math.max(shake, 6); if (ev.n >= 3) floatText(ev.x2, ev.y2 - 20, `${ev.n} DURCHSCHLAG!`, '#7af0ff', 7, 1); }
        else Sfx.wshot(3, vol(ev.x, ev.y) * 0.7);
        break;
      }
      case 'zap': {
        beams.push({ k: 'zap', p: ev.p, t: 0, dur: 0.16, seed: Math.random() * 1000 });
        for (const [x, y] of ev.p.slice(1)) for (let i = 0; i < 5; i++) { const aa = Math.random() * 6.28; particles.push({ x, y, vx: Math.cos(aa) * 160, vy: Math.sin(aa) * 160, life: 0.2, max: 0.2, c: Math.random() < 0.5 ? '#c8a0ff' : '#ffffff', s: 2, glow: 1 }); }
        if (ev.id !== myId) Sfx.wshot(4, vol(ev.p[0][0], ev.p[0][1]) * 0.7);
        break;
      }
      case 'wpn': {
        const W = ZSim.WEAPONS[ev.w];
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.6, r: 140, c: W.col });
        if (ev.id === myId) {
          Sfx.power(); vibrate([40, 30, 80]); shake = Math.max(shake, 10); hitStop = Math.max(hitStop, 0.08);
          wpnFx = 1; wpnCol = W.col;
          banner = { title: W.name + '!', sub: `${ZSim.C.WPN_T} Sekunden – mäh sie alle um!`, t: 2.2 };
          for (let i = 0; i < 50; i++) { const aa = Math.random() * 6.28, sp = 120 + Math.random() * 380; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.6, max: 0.6, c: Math.random() < 0.5 ? W.col : '#ffffff', s: 2, glow: 1 }); }
        } else { const p = ents.p.get(ev.id); if (p && p.data) toast(`${p.data.n} zündet ${W.name}!`); }
        break;
      }
      case 'wpnend': if (ev.id === myId) { toast('Waffe leer – zurück zur Pistole'); Sfx.click(); } break;
      case 'hit': {
        const z = ents.z.get(ev.id); if (z) z.hitT = 0.24;
        blood(ev.x, ev.y, ev.a, 8);
        if (ev.cr) {
          for (let i = 0; i < 10; i++) { const aa = ev.a + (Math.random() - 0.5) * 1.6, sp = 160 + Math.random() * 260; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.22, max: 0.22, c: Math.random() < 0.5 ? '#fff4b0' : '#ffd27a', s: 2, glow: 1 }); }
          if (ev.by === myId) { floatText(ev.x, ev.y - 18, 'KRIT!', '#ffe14a', 7, 0.7); Sfx.crit(); }
        }
        stampBlood(ev.x + Math.cos(ev.a) * 14, ev.y + Math.sin(ev.a) * 14, 6 + Math.random() * 8);
        Sfx.hit(vol(ev.x, ev.y));
        break;
      }
      case 'zdie': {
        if (ev.k === 7) break; // the mother: 'bossdie' does the show
        if (ev.k === 5) { if (ev.by === myId) myKill(ev); break; } // bloaters burst – handled by 'boom'
        const ze = ents.z.get(ev.id);
        blood(ev.x, ev.y, ev.a, ev.k === 2 ? 34 : 22);
        // falls over backwards (away from the shot), slides a little, then stays as a corpse
        dying.push({ type: 'z', x: ze ? ze.x : ev.x, y: ze ? ze.y : ev.y, a: ev.a + Math.PI, va: ev.a, k: ev.k, t: 0, dur: ev.k === 2 ? 0.6 : 0.42, slide: ev.k === 2 ? 6 : 14 });
        if (ev.k === 2 || Math.random() < 0.3) gibs(ev.x, ev.y, ev.a, ev.k === 2 ? 9 : 5);
        Sfx.zdie(vol(ev.x, ev.y));
        if (ev.by === myId) { shake = Math.max(shake, ev.k === 2 ? 7 : 4); vibrate(15); }
        if (ev.by === myId) myKill(ev);
        break;
      }
      case 'spit': {
        for (let i = 0; i < 6; i++) particles.push({ x: ev.x, y: ev.y, vx: Math.cos(ev.a + (Math.random() - 0.5)) * 120, vy: Math.sin(ev.a + (Math.random() - 0.5)) * 120, life: 0.3, max: 0.3, c: '#9be83a', s: 1.5, glow: 1 });
        Sfx.spit(vol(ev.x, ev.y));
        break;
      }
      case 'acid': {
        stampAcid(ev.x, ev.y, ev.p ? 10 : 16);
        for (let i = 0; i < 12; i++) { const aa = Math.random() * 6.28, sp = 40 + Math.random() * 160; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.35 + Math.random() * 0.3, max: 0.6, c: Math.random() < 0.5 ? '#b8ff4a' : '#6fbf1f', s: 2, glow: 1 }); }
        Sfx.acid(vol(ev.x, ev.y));
        break;
      }
      case 'fuse': { const z = ents.z.get(ev.id); if (z) Sfx.fuse(vol(z.x, z.y)); break; }
      case 'boom': {
        if (ev.k === 3) { // chain-reaction pop: small, punchy
          booms.push({ x: ev.x, y: ev.y, t: 0, s: (ev.r || 80) / ZSim.Z.BOOM_R });
          for (let i = 0; i < 18; i++) { const aa = Math.random() * 6.28, sp = 80 + Math.random() * 260; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.35, max: 0.35, c: Math.random() < 0.5 ? '#ffb347' : '#ffe9a8', s: 2, glow: 1 }); }
          Sfx.boom(0.35 * vol(ev.x, ev.y)); shake = Math.max(shake, 3);
          break;
        }
        const v = vol(ev.x, ev.y), R0 = ev.r || ZSim.Z.BOOM_R, fireK = ev.k > 0;
        booms.push({ x: ev.x, y: ev.y, t: 0, s: R0 / ZSim.Z.BOOM_R });
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.45, r: R0, c: '#ffcf7a' });
        if (fireK) { // barrel / pump: scorch mark, burning debris, no gore
          stampScorch(ev.x, ev.y, R0 * 0.35);
          for (let i = 0; i < (ev.k === 2 ? 60 : 36); i++) { const aa = Math.random() * 6.28, sp = 100 + Math.random() * 480; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.4 + Math.random() * 0.7, max: 1.1, c: Math.random() < 0.5 ? '#ffb347' : Math.random() < 0.5 ? '#ffe9a8' : '#d8411c', s: 2 + Math.random() * 2, glow: 1 }); }
          for (let i = 0; i < 10; i++) smoke.push({ x: ev.x + (Math.random() - 0.5) * 60, y: ev.y + (Math.random() - 0.5) * 60, vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 30, life: 2 + Math.random() * 2, max: 4, r: 3 + Math.random() * 4 });
          Sfx.boom(Math.max(0.3, v)); shake = Math.max(shake, (ev.k === 2 ? 10 : 6) + 12 * v); if (v > 0.4) vibrate([80, 40, 120]);
          break;
        }
        stampBloodArt(wctx, ap(ev.x), ap(ev.y), 24, Math.random, 0.8);
        stampAcid(ev.x, ev.y, 46);
        for (let i = 0; i < 46; i++) {
          const aa = Math.random() * 6.28, sp = 80 + Math.random() * 420, r = Math.random();
          particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.4 + Math.random() * 0.5, max: 0.9, c: r < 0.35 ? '#9b1616' : r < 0.65 ? '#7fae2a' : r < 0.85 ? '#ffb347' : '#ffe9a8', s: 2 + Math.random() * 2, glow: r >= 0.65 ? 1 : 0 });
        }
        gibs(ev.x, ev.y, Math.random() * 6.28, 12, 6.28);
        Sfx.boom(Math.max(0.25, v));
        shake = Math.max(shake, 6 + 12 * v); if (v > 0.5) vibrate([60, 30, 90]);
        break;
      }
      case 'scream': {
        const z = ents.z.get(ev.id);
        for (let i = 0; i < 3; i++) rings.push({ x: ev.x, y: ev.y, t: -i * 0.18, dur: 0.9, r: 260, c: '#e6dfd2', follow: z });
        Sfx.scream(Math.max(0.3, vol(ev.x, ev.y)));
        shake = Math.max(shake, 3); vibrate(30);
        if (ev.boss) { toast('Die Mutter ruft ihre Brut!', 1600); shake = Math.max(shake, 8); }
        else if (vol(ev.x, ev.y) > 0) toast('Ein Schreier ruft die Horde!', 1600);
        break;
      }
      case 'door': {
        const v = vol(ev.x, ev.y);
        if (ev.fail) { if (ev.x != null && v > 0.8) toast('Da steht jemand in der Tür'); break; }
        if (ev.st === 0) Sfx.creak(v); else if (ev.st === 1) Sfx.slam(v); else if (ev.st === 2) Sfx.hammer(v);
        else { Sfx.crash(v); shake = Math.max(shake, 5 * v); for (let i = 0; i < 14; i++) { const aa = Math.random() * 6.28, sp = 60 + Math.random() * 200; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.5 + Math.random() * 0.4, max: 0.9, c: Math.random() < 0.5 ? '#6b4a2e' : '#8a6a44', s: 3 }); } stampDebris(ev.x, ev.y); }
        break;
      }
      case 'bash': {
        const v = vol(ev.x, ev.y);
        Sfx.thud(v);
        doorShake.set(ev.i, 0.2);
        if (v > 0.6) shake = Math.max(shake, 2);
        break;
      }
      case 'alarm': {
        if (vol(ev.x, ev.y) > 0) toast('Autoalarm! Das hört die halbe Stadt.', 1800);
        break;
      }
      case 'gen': {
        const v = vol(ev.x, ev.y);
        Sfx.engine(Math.max(0.2, v), ev.on);
        toast(ev.on ? 'Generator läuft – Licht im Viertel (und Lärm)' : 'Generator aus – das Viertel wird dunkel', 2000);
        break;
      }
      case 'med': {
        if (ev.fail) { if (ev.id === myId) toast(ev.left <= 0 ? 'Der Medizinschrank ist leer' : 'Du bist nicht verletzt'); break; }
        Sfx.heal(ev.id === myId ? 1 : vol(ev.x, ev.y));
        if (ev.id === myId) { vibrate(30); toast(`Verarztet · noch ${ev.left} im Schrank`); }
        for (let i = 0; i < 14; i++) particles.push({ x: ev.x + (Math.random() - 0.5) * 30, y: ev.y + (Math.random() - 0.5) * 30, vx: (Math.random() - 0.5) * 40, vy: -40 - Math.random() * 60, life: 0.7, max: 0.7, c: '#5dff9b', s: 2, glow: 1 });
        break;
      }
      case 'heli':
        toast('Hubschrauber! Sein Scheinwerfer lockt die Zombies an.', 2600);
        break;
      case 'lightning':
        lightning = 0.35;
        setTimeout(() => Sfx.thunder(0.9), 400 + Math.random() * 900);
        break;
      case 'spawn': {
        const pe = ents.p.get(ev.id); if (pe) { pe.spawnT = 0.6; pe.lx = null; }
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.5, r: 40, c: '#f4f1de' });
        break;
      }
      case 'spark':
        for (let i = 0; i < 6; i++) particles.push({ x: ev.x, y: ev.y, vx: (Math.random() - 0.5) * 300, vy: (Math.random() - 0.5) * 300, life: 0.25, max: 0.25, c: '#ffd27a', s: 2, glow: 1 });
        Sfx.spark(vol(ev.x, ev.y));
        break;
      case 'alert': {
        markers.push({ id: ev.id, t: 0.9 });
        const now = performance.now(); // don't let a horde turn into white noise
        if (now - lastGrowl > 180) { lastGrowl = now; Sfx.growl(vol(ev.x, ev.y), ev.k === 2 ? 0.6 : ev.k === 1 ? 1.4 : 1); }
        break;
      }
      case 'wave': {
        const w = ZSim.WAVES[ev.n] || {};
        banner = { title: w.title, sub: w.sub, t: 3.5 };
        Sfx.siren(); vibrate([40, 40, 40]);
        break;
      }
      case 'horde':
        banner = { title: 'DIE HORDE', sub: 'Haltet durch – und passt auf eure Leben auf!', t: 4.5, red: 1 };
        Sfx.horde(); shake = 12; vibrate([120, 60, 120, 60, 300]);
        break;
      case 'gameover':
        endFlow(ev, myId);
        break;
      case 'zatk': {
        const z = ents.z.get(ev.id); if (!z) break;
        z.atkT = 0.3;
        // the brute's overhead slam shakes the ground
        if (ev.k === 2) setTimeout(() => { dust(z.x + Math.cos(z.a) * 22, z.y + Math.sin(z.a) * 22, 14); rings.push({ x: z.x + Math.cos(z.a) * 22, y: z.y + Math.sin(z.a) * 22, t: 0, dur: 0.3, r: 34, c: '#a89a80' }); shake = Math.max(shake, 5 * vol(z.x, z.y)); }, 150);
        break;
      }
      case 'phurt': {
        const pe = ents.p.get(ev.id); if (pe) pe.hurtT = 0.16;
        blood(ev.x, ev.y, Math.random() * 6.28, 6);
        if (ev.id === myId) { hurtFx = 1; shake = Math.max(shake, 9); Sfx.hurt(); vibrate(60); }
        break;
      }
      case 'pdie': {
        const p = ents.p.get(ev.id);
        blood(ev.x, ev.y, Math.random() * 6.28, 18);
        const pa = ev.a != null ? ev.a : p ? p.a : 0;
        dying.push({ type: 'p', x: p ? p.x : ev.x, y: p ? p.y : ev.y, a: pa, va: pa + Math.PI, tint: p && p.data ? C.COLORS[p.data.c] : '#ffffff', t: 0, dur: 0.5, slide: 8 });
        if (ev.id === myId) { vibrate([80, 60, 200]); shake = 14; toast(ev.lv > 0 ? `Ein Leben verloren · noch ${ev.lv}` : 'Keine Leben mehr'); }
        else if (p && p.data) toast(`${p.data.n} wurde gefressen${ev.lv > 0 ? '' : ' – keine Leben mehr'}`);
        break;
      }
      case 'pdown': {
        const p = ents.p.get(ev.id);
        blood(ev.x, ev.y, Math.random() * 6.28, 12);
        if (ev.id === myId) { vibrate([80, 60, 200]); shake = 12; Sfx.hurt(); }
        else if (p && p.data) { toast(`${p.data.n} liegt am Boden – hilf!`, 2600); Sfx.siren(); }
        break;
      }
      case 'revive': {
        const p = ents.p.get(ev.id);
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.5, r: 46, c: '#5dff9b' });
        Sfx.heal(ev.id === myId || ev.by === myId ? 1 : vol(ev.x, ev.y));
        if (ev.id === myId || ev.by === myId) vibrate(40);
        if (ev.id === myId) toast('Wiederbelebt!');
        else if (ev.by === myId && p && p.data) toast(`${p.data.n} wiederbelebt`);
        break;
      }
      case 'life': {
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.45, r: 36, c: '#ff6b8b' });
        for (let i = 0; i < 12; i++) particles.push({ x: ev.x, y: ev.y, vx: (Math.random() - 0.5) * 120, vy: -60 - Math.random() * 80, life: 0.7, max: 0.7, c: '#ff6b8b', s: 2, glow: 1 });
        if (ev.id === myId) { Sfx.heal(); vibrate(40); toast(`+1 Leben · jetzt ${ev.n}`); }
        break;
      }
      case 'crate': {
        const W = ZSim.WEAPONS[ev.w];
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.5, r: 70, c: W.col });
        for (let i = 0; i < 16; i++) { const aa = Math.random() * 6.28, sp = 60 + Math.random() * 160; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.5, max: 0.5, c: Math.random() < 0.5 ? '#8a6a3a' : W.col, s: 2, glow: 1 }); }
        if (ev.id === myId) {
          Sfx.pickup(); vibrate([30, 20, 50]);
          floatText(ev.x, ev.y - 16, W.name + '!', W.col, 7, 1.2);
          toast(ev.old >= 0 ? `${W.name} im Slot · ${ZSim.WEAPONS[ev.old].name} liegt jetzt in der Kiste` : `${W.name} im Slot – Q zum Zünden. Das hat man gehört!`, 2400);
        } else { const p = ents.p.get(ev.id); if (p && p.data && vol(ev.x, ev.y) > 0) toast(`${p.data.n} hat eine ${W.name} gefunden`); }
        break;
      }
      case 'restock':
        if (ev.life) toast('In der Apotheke liegt ein Extra-Leben', 2400);
        if (ev.crate) toast('Neue Waffenkiste in der Polizeiwache', 2400);
        break;
      case 'lvl': {
        const p = ents.p.get(myId) || ents.p.get(ev.id); // team level: everyone celebrates
        if (p) rings.push({ x: p.x, y: p.y, t: 0, dur: 0.6, r: 54, c: '#ffd27a' });
        if (p) {
          Sfx.levelUp(); vibrate([30, 30, 30, 30, 60]);
          rings.push({ x: p.x, y: p.y, t: 0.15, dur: 0.8, r: 110, c: '#fff4b0' });
          for (let i = 0; i < 40; i++) { const aa = Math.random() * 6.28, sp = 80 + Math.random() * 260; particles.push({ x: p.x, y: p.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.6 + Math.random() * 0.5, max: 1.1, c: Math.random() < 0.6 ? '#ffd27a' : '#fff4b0', s: 2, glow: 1 }); }
          floatText(p.x, p.y - 30, `LEVEL ${ev.l}`, '#ffd27a', 9, 1.4);
          xpFlash = 1; hitStop = Math.max(hitStop, 0.06);
        }
        break;
      }
      case 'sab': // the imposter sabotaged something – nobody is told what or who
        toast('Etwas stimmt nicht…', 2600);
        Sfx.growl(0.5, 0.6);
        break;
      case 'card':
        if (ev.id === myId) { const c = ZSim.CARDS[ev.c]; lastCard = c ? c.name : ''; if (c && !(snap && snap.g.pz)) toast(`${c.name}: ${c.desc}`); }
        break;
      case 'part': {
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.45, r: 40, c: PART_COL[ev.k] });
        if (ev.id === myId) { Sfx.pickup(); vibrate(30); floatText(ev.x, ev.y - 14, PART_NAMES[ev.k].toUpperCase() + '!', PART_COL[ev.k], 7, 1.1); toast('Bring es zum Truck – E halten zum Einbauen'); }
        else { const p = ents.p.get(ev.id); if (p && p.data) toast(`${p.data.n} hat ${PART_NAMES[ev.k] === 'Reifen' ? 'den' : 'die'} ${PART_NAMES[ev.k]}`); }
        break;
      }
      case 'drop': if (ev.id === myId) toast(`${PART_NAMES[ev.k]} fallen gelassen`); break;
      case 'install': {
        Sfx.install(); if (ev.id === myId) vibrate([30, 30, 60]);
        for (let i = 0; i < 18; i++) particles.push({ x: ev.x + (Math.random() - 0.5) * 120, y: ev.y + (Math.random() - 0.5) * 60, vx: (Math.random() - 0.5) * 80, vy: -40 - Math.random() * 80, life: 0.6, max: 0.6, c: PART_COL[ev.k], s: 2, glow: 1 });
        floatText(ev.x, ev.y - 40, `${PART_NAMES[ev.k].toUpperCase()} DRIN!`, '#9be33a', 8, 1.4);
        break;
      }
      case 'truckready':
        banner = { title: 'DER TRUCK LÄUFT!', sub: 'Alle einsteigen – wer zuerst einsteigt, fährt. Raus aus der Stadt!', t: 4 };
        Sfx.engine(1, true); setTimeout(() => Sfx.levelUp(), 300); shake = Math.max(shake, 6); vibrate([60, 40, 120]);
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.8, r: 200, c: '#9be33a' });
        break;
      case 'truck':
        if (ev.id === myId) toast(ev.fast ? 'Zu schnell zum Abspringen' : 'Es fehlen noch Teile: ' + PART_NAMES.filter((n, k) => ev.need[k] !== '1').join(', '));
        break;
      case 'board': {
        const p = ents.p.get(ev.id);
        if (ev.id === myId) { Sfx.slam(1); vibrate(25); toast(ev.s === 0 ? 'Du fährst! Links lenken – Rückwärts: Stick nach hinten' : ev.s === 1 ? 'Beifahrerfenster – schieß, was kommt!' : 'Ladefläche – schieß, was kommt!'); }
        else if (p && p.data && ev.s === 0) toast(`${p.data.n} fährt`);
        break;
      }
      case 'leave': if (ev.id === myId) Sfx.slam(0.7); break;
      case 'runover': {
        blood(ev.x, ev.y, Math.random() * 6.28, 26); gibs(ev.x, ev.y, Math.random() * 6.28, 6, 6.28);
        stampBlood(ev.x, ev.y, 14 + Math.random() * 10);
        Sfx.thud(Math.max(0.4, vol(ev.x, ev.y))); shake = Math.max(shake, 3);
        if (ev.id === myId) { vibrate(20); hitStop = Math.max(hitStop, 0.025); }
        break;
      }
      case 'crash': {
        const v = vol(ev.x, ev.y);
        Sfx.crash(Math.max(0.4, v)); shake = Math.max(shake, ev.z ? 9 : 5 + ev.v / 80); vibrate(ev.z ? [60, 30, 60] : 50);
        for (let i = 0; i < 16; i++) { const aa = Math.random() * 6.28, sp = 60 + Math.random() * 220; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.4, max: 0.4, c: Math.random() < 0.5 ? '#ffd27a' : '#8a8c92', s: 2, glow: Math.random() < 0.5 ? 1 : 0 }); }
        if (ev.z) floatText(ev.x, ev.y - 30, 'BRECHER!', '#ff6a3a', 8, 1);
        break;
      }
      case 'stall':
        banner = { title: 'TRUCK LIEGT LIEGEN', sub: 'E halten zum Reparieren – die anderen halten sie auf!', t: 3.5, red: 1 };
        Sfx.crash(1); Sfx.engine(0.8, false); shake = Math.max(shake, 10); vibrate([100, 50, 200]);
        break;
      case 'repaired':
        toast('Truck läuft wieder!'); Sfx.engine(1, true); if (ev.id === myId) { Sfx.levelUp(); floatText(ev.x, ev.y - 40, 'REPARIERT', '#9be33a', 8, 1.3); }
        break;
      case 'junk': {
        Sfx.crash(Math.max(0.3, vol(ev.x, ev.y))); stampDebris(ev.x, ev.y);
        for (let i = 0; i < 22; i++) { const aa = Math.random() * 6.28, sp = 60 + Math.random() * 260; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.5 + Math.random() * 0.4, max: 0.9, c: ['#6b4a2e', '#8a6a44', '#55575e'][i % 3], s: 3 }); }
        break;
      }
      case 'built': {
        const BN = { sand: 'SANDSÄCKE', light: 'FLUTLICHT', mg: 'SELBSTSCHUSSANLAGE' };
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.5, r: 60, c: '#9be33a' });
        Sfx.hammer(Math.max(0.4, vol(ev.x, ev.y)));
        if (ev.id === myId) { setTimeout(() => Sfx.install(), 300); vibrate(40); floatText(ev.x, ev.y - 20, BN[ev.k] + '!', '#9be33a', 7, 1.2); }
        break;
      }
      case 'stage': {
        if (ev.n === 3) {
          endFlowReset(); hideResults();
          const meTr = ev.tr && ev.tr === myId;
          banner = meTr ? { title: 'DU BIST DER VERRÄTER', sub: 'Kämpf für die Mutter: Feuer = Krallen · E/Q = Horde rufen', t: 6, red: 1 }
            : { title: 'DAS NEST', sub: 'Notlandung mitten im Nest! RAUSCH: doppelte XP, Waffen regnen vom Himmel', t: 5, red: 1 };
          Sfx.horde(); shake = 16; hitStop = 0.15; vibrate([150, 60, 150, 60, 400]);
          if (ev.tr && !meTr) endTimers.push(setTimeout(() => { banner = { title: 'VERRÄTER!', sub: `${pname(ev.tr)} hat sich verwandelt – und kämpft jetzt für die Zombies`, t: 4.5, red: 1, y: 0.3 }; Sfx.scream(1); }, 5200));
          break;
        }
        const T2 = [null, { title: 'RAUS AUS DER STADT', sub: 'Folgt der Straße zum Landeplatz. Fahrer: ausweichen! Alle anderen: schießen!' },
          { title: 'DER LANDEPLATZ', sub: `Baut die Base aus – in ${Math.round(ZSim.ESC.PREP)} s kommt die letzte Welle` }][ev.n];
        if (T2) banner = Object.assign({ t: 5 }, T2);
        Sfx.siren(); hitStop = 0; shake = 0;
        break;
      }
      case 'final':
        banner = { title: 'LETZTE WELLE', sub: 'Der Heli kommt – haltet die Base!', t: 4.5, red: 1 };
        Sfx.horde(); shake = 12; vibrate([120, 60, 120, 60, 300]);
        break;
      case 'heli2': banner = { title: 'HELI IM ANFLUG', sub: 'Gleich ist es geschafft!', t: 3.5 }; Sfx.siren(); break;
      case 'landed':
        banner = { title: 'ALLE AUFS HELIPAD!', sub: 'Der Heli wartet – jeder, der noch steht, muss drauf', t: 3, y: 0.17 };
        Sfx.levelUp(); vibrate([60, 40, 60, 40, 200]);
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 1, r: 180, c: '#5dff9b' });
        break;
      case 'liftoff':
        banner = { title: 'ABFLUG!', sub: 'Alle an Bord – nichts wie weg hier', t: 4, y: 0.17 };
        Sfx.siren(); vibrate([80, 40, 80, 40, 400]);
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 1.2, r: 220, c: '#dce6ff' });
        break;
      case 'reveal': Sfx.growl(0.8, 0.5); break;
      // ---- level 3: the nest
      case 'loot': {
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.6, r: 70, c: '#ffd27a' });
        for (let i = 0; i < 16; i++) { const aa = Math.random() * 6.28, sp = 40 + Math.random() * 160; particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.5, max: 0.5, c: Math.random() < 0.5 ? '#ffd27a' : '#fff4b0', s: 2, glow: 1 }); }
        dust(ev.x, ev.y, 10); Sfx.hammer(Math.max(0.3, vol(ev.x, ev.y)));
        if (vol(ev.x, ev.y) > 0.3) floatText(ev.x, ev.y - 24, 'NACHSCHUB!', '#ffd27a', 7, 1.2);
        break;
      }
      case 'boss':
        banner = { title: 'DIE MUTTER', sub: 'Sie ist erwacht. Tötet sie – und alles hier stirbt mit ihr.', t: 4.5, red: 1 };
        bossCam = { x: ev.x, y: ev.y, t: 2.4 };
        Sfx.horde(); Sfx.scream(1); setTimeout(() => Sfx.growl(1, 0.35), 500); shake = 22; hitStop = 0.25; vibrate([300, 80, 300, 80, 600]);
        for (let i = 0; i < 4; i++) rings.push({ x: ev.x, y: ev.y, t: -i * 0.25, dur: 1.2, r: 420, c: '#b8ff4a' });
        break;
      case 'bphase': {
        banner = ev.ph === 2 ? { title: 'SIE WIRD WÜTEND', sub: 'Schneller · mehr Säure · mehr Brut', t: 2.6, red: 1, y: 0.3 } : { title: 'LETZTE PHASE', sub: 'Jetzt alles raushauen!', t: 2.6, red: 1, y: 0.3 };
        Sfx.scream(1); Sfx.growl(1, 0.4); shake = 18; hitStop = 0.2; vibrate([200, 60, 300]);
        for (let i = 0; i < 3; i++) rings.push({ x: ev.x, y: ev.y, t: -i * 0.2, dur: 1, r: 360, c: '#ff3b3b' });
        break;
      }
      case 'slam': {
        const v = vol(ev.x, ev.y);
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.5, r: ev.r, c: '#ff6a3a' }, { x: ev.x, y: ev.y, t: 0.08, dur: 0.6, r: ev.r * 0.7, c: '#d8c8a0' });
        dust(ev.x, ev.y, 40); stampDebris(ev.x, ev.y);
        Sfx.boom(Math.max(0.35, v * 0.9)); shake = Math.max(shake, 8 + 16 * v); if (v > 0.4) vibrate([90, 30, 90]);
        break;
      }
      case 'charge': Sfx.growl(Math.max(0.4, vol(ev.x, ev.y)), 0.45); shake = Math.max(shake, 5); break;
      case 'bossstun':
        floatText(ev.x, ev.y - 70, 'BETÄUBT!', '#ffe14a', 11, 1.6);
        banner = { title: 'BETÄUBT!', sub: 'DOPPELTER SCHADEN – JETZT!', t: 1.8, y: 0.3 };
        rings.push({ x: ev.x, y: ev.y, t: 0, dur: 0.5, r: 120, c: '#ffe14a' });
        dust(ev.x, ev.y, 30); Sfx.crash(1); shake = Math.max(shake, 14); hitStop = Math.max(hitStop, 0.12); vibrate([80, 40, 80]);
        break;
      case 'bdmg': { // damage numbers on the mother, merged so they don't flood the screen
        const now = performance.now();
        if (bossFloat && now - bossFloat.at < 160 && floats.includes(bossFloat.f)) { bossFloat.n += ev.n; bossFloat.f.str = String(Math.round(bossFloat.n)); bossFloat.f.t = Math.min(bossFloat.f.t, 0.1); }
        else { const f = { x: ev.x + (Math.random() - 0.5) * 60, y: ev.y - 10, str: String(Math.max(1, Math.round(ev.n))), col: ev.s ? '#ffe14a' : '#ffffff', size: ev.s ? 10 : 8, t: 0, dur: 0.75, vx: (Math.random() - 0.5) * 40 }; floats.push(f); bossFloat = { f, n: ev.n, at: now }; }
        break;
      }
      case 'bossdie': {
        const kn = ev.by ? pname(ev.by) : '';
        banner = { title: 'DIE MUTTER IST TOT!', sub: kn ? `Todesstoß: ${kn}` : 'Das Nest stirbt', t: 5 };
        bossCam = { x: ev.x, y: ev.y, t: 2.2 };
        hitStop = 0.6; shake = 30; vibrate([400, 100, 400, 100, 800]);
        Sfx.boom(1); setTimeout(() => Sfx.boom(0.8), 250); setTimeout(() => Sfx.levelUp(), 900); setTimeout(() => Sfx.record(), 1500);
        booms.push({ x: ev.x, y: ev.y, t: 0, s: 3 });
        for (let i = 0; i < 5; i++) rings.push({ x: ev.x, y: ev.y, t: -i * 0.15, dur: 1.4, r: 700, c: i % 2 ? '#b8ff4a' : '#ffffff' });
        for (let i = 0; i < 140; i++) { const aa = Math.random() * 6.28, sp = 100 + Math.random() * 600, r = Math.random(); particles.push({ x: ev.x, y: ev.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.6 + Math.random() * 0.8, max: 1.4, c: r < 0.4 ? '#9b1616' : r < 0.75 ? '#9be83a' : '#eaff9a', s: 2 + Math.random() * 3, glow: r >= 0.4 ? 1 : 0 }); }
        gibs(ev.x, ev.y, 0, 40, 6.28);
        stampBloodArt(wctx, ap(ev.x), ap(ev.y), 60, Math.random, 1); stampAcid(ev.x, ev.y, 90);
        break;
      }
      case 'claw': {
        for (let i = 0; i < 10; i++) { const aa = ev.a + (i / 9 - 0.5) * 2; particles.push({ x: ev.x + Math.cos(aa) * 40, y: ev.y + Math.sin(aa) * 40, vx: Math.cos(aa) * 60, vy: Math.sin(aa) * 60, life: 0.15, max: 0.15, c: '#ff5050', s: 2, glow: 1 }); }
        Sfx.hit(Math.max(0.3, vol(ev.x, ev.y))); if (ev.id === myId) shake = Math.max(shake, 3);
        break;
      }
      case 'call':
        for (let i = 0; i < 2; i++) rings.push({ x: ev.x, y: ev.y, t: -i * 0.2, dur: 0.8, r: 220, c: '#ff3b3b' });
        Sfx.scream(Math.max(0.4, vol(ev.x, ev.y)));
        if (ev.id !== myId) toast('Der Verräter ruft die Horde!', 1600); else shake = Math.max(shake, 6);
        break;
      case 'tdie': {
        blood(ev.x, ev.y, Math.random() * 6.28, 30); gibs(ev.x, ev.y, 0, 14, 6.28); Sfx.zdie(1);
        if (ev.fin) break;
        if (ev.id === myId) { toast(`Erledigt – zurück am Nest in ${ZSim.NEST.T_RESPAWN} s`); shake = 14; vibrate([80, 60, 200]); }
        else { floatText(ev.x, ev.y - 30, 'VERRÄTER ERLEDIGT!', '#5dff9b', 9, 1.5); if (ev.by === myId) { Sfx.levelUp(); vibrate([40, 30, 80]); } }
        break;
      }
      case 'reload': if (ev.id === myId) { reloadStart = performance.now(); Sfx.reload(); } break;
      case 'reloaded': if (ev.id === myId) Sfx.click(); break;
    }
  }

  // my kill: XP number, orbs flying into me, combo counter, streak call-outs, a short hit-stop on big moments
  function myKill(ev) {
    const n = ev.cb || 1;
    combo.n = n; combo.t = C.COMBO_T; combo.punch = 1; combo.best = Math.max(combo.best, n);
    if (ev.xp) floatText(ev.x, ev.y - 10, `+${ev.xp % 1 ? ev.xp.toFixed(1) : ev.xp} XP`, n >= 3 ? comboCol(n) : '#ffd27a', n >= 5 ? 7 : 6);
    // a few sparks pop out of the kill and fly up into the XP bar (screen space, so they never hide zombies)
    const cnt = Math.min(5, 1 + Math.round((ev.xp || 1) * 0.8)), s0 = worldToScreen(ev.x, ev.y);
    for (let i = 0; i < cnt; i++) { const aa = Math.random() * 6.28, sp = (60 + Math.random() * 90) * U; orbs.push({ x: s0.x, y: s0.y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, t: 0, delay: 0.06 + Math.random() * 0.08 }); }
    Sfx.ding(n);
    if (ev.k === 2) { hitStop = Math.max(hitStop, 0.09); floatText(ev.x, ev.y - 34, 'BRECHER ERLEDIGT', '#ff9a4a', 6, 1.2); }
    for (let i = STREAKS.length - 1; i >= 0; i--) {
      const [k, str, col] = STREAKS[i];
      if (n === k) {
        callout(str, col, i);
        Sfx.streak(Math.min(5, i)); vibrate(i < 2 ? 25 : [30, 20, 60]);
        if (i >= 2) { hitStop = Math.max(hitStop, 0.05 + 0.01 * i); shake = Math.max(shake, 4 + i); }
        break;
      }
    }
    if (n > 35 && n % 10 === 0) { callout(`${n}ER COMBO!`, '#ffffff', 7); Sfx.streak(5); }
  }

  const cardN = (p, id) => +((p && p.cd) || '')[ZSim.CARDS.findIndex((c) => c.id === id)] || 0;
  // level-up cards: three big buttons over the game (tap one; picked for you when the time runs out)
  const cardsEl = $('#cards');
  let cardsKey = '';
  let lastCard = '';
  function updateCards(me, s) {
    const paused = !!(s && s.g.pz);
    const wait = paused && me && !me.of ? s.p.filter((p) => p.ch).map((p) => p.n) : null;
    const key = me && me.of ? me.of.join(',') + '|' + me.l : wait ? 'w|' + wait.join(',') : '';
    const bar = cardsEl.querySelector('.cards-bar');
    if (me && me.of) {
      bar.style.visibility = me.ot ? '' : 'hidden';
      cardsEl.querySelector('.cards-time').style.width = `${clamp(me.ot / C.CARD_T, 0, 1) * 100}%`;
    }
    if (key === cardsKey) return;
    const wasCards = cardsKey && cardsKey[0] !== 'w';
    cardsKey = key;
    cardsEl.classList.toggle('hidden', !key);
    cardsEl.classList.remove('chosen');
    if (!key) return;
    const box = cardsEl.querySelector('.cards-row:not(.sab-row)'), sabBox = cardsEl.querySelector('.sab-row');
    sabBox.innerHTML = ''; sabBox.classList.add('hidden');
    if (wait) {
      bar.style.visibility = 'hidden';
      box.innerHTML = '';
      cardsEl.querySelector('.cards-title').textContent = `${lastCard ? lastCard + ' gewählt · ' : ''}Pause · warte auf ${wait.join(', ')}`;
      return;
    }
    if (!wasCards) Sfx.lvl();
    // the imposter's offer: the normal cards, then up to 3 red sabotage cards in their own row
    const sabs = me.of.map((ci, i) => [ci, i]).filter(([ci]) => ci >= ZSim.SAB_BASE);
    if (sabs.length) {
      sabBox.innerHTML = sabs.map(([ci, i]) => {
        const c = ZSim.SABOTAGE[ci - ZSim.SAB_BASE], n = +(me.ic || '')[ci - ZSim.SAB_BASE] || 0;
        return `<button class="card sab" data-i="${i + 1}" style="--d:${i}"><small>SABOTAGE</small><b>${c.name}</b><span class="desc">${c.desc}</span>` +
          `<i>${'<u class="on"></u>'.repeat(n + 1)}${'<u></u>'.repeat(Math.max(0, c.max - n - 1))}</i><kbd>${i + 1}</kbd></button>`;
      }).join('');
      sabBox.classList.remove('hidden');
    }
    cardsEl.classList.toggle('imp', sabs.length > 0);
    box.innerHTML = me.of.filter((ci) => ci < ZSim.SAB_BASE).map((ci, i) => {
      const c = ZSim.CARDS[ci], n = cardN(me, c.id), wpn = c.w != null;
      const foot = wpn ? `<em>${ZSim.C.WPN_T} s · Q zünden</em>` : `<i>${'<u class="on"></u>'.repeat(n + 1)}${'<u></u>'.repeat(Math.max(0, c.max - n - 1))}</i>`;
      return `<button class="card r${c.r || 0}${wpn ? ' wpn' : ''}" data-i="${i + 1}" style="--d:${i}"><small>${RARITY[c.r || 0]}</small>` +
        `<span class="art"><img src="${iconCanvas(c.id).url}" alt=""></span><b>${c.name}</b><span class="desc">${c.desc}</span>${foot}<kbd>${i + 1}</kbd></button>`;
    }).join('');
    cardsEl.querySelector('.cards-title').textContent = sabs.length ? `LEVEL ${me.l} – Karte oder Sabotage` : `LEVEL ${me.l} – wähle eine Karte`;
  }
  cardsEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); e.preventDefault();
    const b = e.target.closest('.card');
    if (b) { pickReq = +b.dataset.i; b.classList.add('picked'); cardsEl.classList.add('chosen'); vibrate(20); }
  });

  // ---------- card icons: 12×12 pixel art, cached as canvases (HUD) and data URLs (cards)
  const ICON_PAL = { o: '#120c08', Y: '#ffd27a', y: '#c8963a', w: '#fff4b0', '-': '#8a8a90', R: '#ff3b5c', r: '#a8182e', O: '#ff9a4a',
    G: '#8a8e98', g: '#4a4d56', B: '#7af0ff', M: '#3ad46a', Z: '#6a9a4a', L: '#3ad46a', l: '#1e7a3a', W: '#9a6a3a', F: '#ff6a2a', P: '#c8a0ff' };
  const ICONS = {
    fire: ['', '', '......oooo..', '-----oyYYwo.', '.....oyYYYwo', '---..oyYYYYo', '.....oyYYYwo', '-----oyYYwo.', '......oooo..'],
    speed: ['', 'oo...oo.....', 'oYo..oYo....', '.oYo..oYo...', '..oYo..oYo..', '...oYo..oYo.', '..oYo..oYo..', '.oYo..oYo...', 'oYo..oYo....', 'oo...oo.....'],
    hp: ['', '..ooo..ooo..', '.oRRRooRRRo.', 'oRwRRRRRRRro', 'oRwRRRRRRRro', 'oRRRRRRRRRro', '.oRRRRRRRro.', '..oRRRRRro..', '...oRRRro...', '....oRro....', '.....oo.....'],
    dmg: ['.....o......', '..o..oO..o..', '..oO.oOo.Oo.', '...oOOYOOo..', '.ooOYYwYYOoo', 'oOOYYwwwYYOO', '.ooOYYwYYOoo', '...oOOYOOo..', '..oO.oOo.Oo.', '..o..oO..o..', '.....o......'],
    mag: ['....oooo....', '....oYYo....', '...ooYYoo...', '...oGGGGo...', '...oGgGGo...', '...oGgGGo...', '....oGgGGo..', '....oGgGGo..', '.....oGgGGo.', '.....oGGGGo.', '.....oooooo.'],
    reload: ['....oooo....', '..ooBBBBoo..', '.oBBooooBBo.', '.oBo....oBoo', 'oBo....oBBBo', 'oBo.....oBo.', '.oBo........', '.oBBo...oo..', '..oBBooBBo..', '...ooBBBo...', '.....ooo....'],
    regen: ['', '..ooo..ooo..', '.oRRRooRRRo.', 'oRRRRRRRRRRo', 'oRRwRRRRRRRo', 'wwwRwRRwwwww', 'oRRRRwRwRRRo', '.oRRRRwRRRo.', '..oRRRRRRo..', '...oRRRRo...', '....oRRo....'],
    xp: ['.....oo.....', '.....oYo....', '....oYYo....', 'oooooYYooooo', 'oYYYYYwYYYYo', '.oYYYwwYYYo.', '..oYYYYYYo..', '..oYYooYYo..', '.oYYo..oYYo.', '.oYo....oYo.', '.oo......oo.'],
    medic: ['', '....oooo....', '....oMMo....', '....oMMo....', '.ooooMMoooo.', '.oMMMMMMMMo.', '.oMMMMMMMMo.', '.ooooMMoooo.', '....oMMo....', '....oMMo....', '....oooo....'],
    pierce: ['', '', '', '..ooo...ooo.', '.oZZZo.oZZZo', 'yYYYYYYYYYYw', '.oZZZo.oZZZo', '..ooo...ooo.'],
    chain: ['..O......O..', '.OYO....OYO.', '..O..OO..O..', '....OYYO....', '...OYwwYO...', '...OYwwYO...', '....OYYO....', '..O..OO..O..', '.OYO....OYO.', '..O......O..'],
    vamp: ['.....oo.....', '.....oRo....', '....oRRo....', '....oRRRo...', '...oRRwRRo..', '..oRRwRRRRo.', '..oRRRRRRRo.', '..oRRRRRRRo.', '...oRRRRRo..', '....ooooo...'],
    luck: ['', '..ooo..ooo..', '.oLLLooLLLo.', '.oLlLLLLlLo.', '..oLLlLLLo..', '..ooLlLLoo..', '.oLLLLlLLLo.', '.oLlLooLLlo.', '..ooo.oo.oo.', '......o.....', '.....o......'],
    minigun: ['', '', '....oooooooo', 'ooooGGGGGGGG', 'oGGGgggggggg', 'oGGGGGGGGGGG', 'oGGGgggggggg', 'oYYoGGGGGGGG', 'oYo.oooooooo', '.oo.........'],
    shotgun: ['', '', '', 'oooooooooooo', 'oWWWoGGGGGGG', 'oWWWWoggggGo', 'oWWWoooooooo', 'oWWo.oYo....', 'ooo..oo.....'],
    flamer: ['', '..........F.', '.........FYF', 'oooooooooFYF', 'oGGGGGGGGoF.', 'ooRRooggo...', '.oRRo.oo....', '.oRRo.......', '.oooo.......'],
    rail: ['', '', 'oooooooooooo', 'oGBGBGBGBGGw', 'oggggggggggo', 'oGGooooooooo', 'oYo.........', 'oo..........'],
    tesla: ['......oooo..', '.....oPPPo..', '....oPPPo...', '...oPwPo....', '..oPPPPPPo..', '..ooooPPo...', '.....oPo....', '....oPo.....', '...oPo......', '...oo.......'],
  };
  const iconCache = new Map();
  function iconCanvas(id) {
    if (iconCache.has(id)) return iconCache.get(id);
    const rows = ICONS[id] || ICONS.xp, c = document.createElement('canvas'); c.width = c.height = 12;
    const g = c.getContext('2d'), top = Math.floor((12 - rows.length) / 2);
    rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const col = ICON_PAL[row[x]]; if (col) { g.fillStyle = col; g.fillRect(x, y + top, 1, 1); } } });
    c.url = c.toDataURL();
    iconCache.set(id, c);
    return c;
  }
  const RARITY = ['GEWÖHNLICH', 'SELTEN', 'EPISCH', 'WAFFE'];

  function muzzle(x, y, a) {
    flashes.push({ x, y, a, t: 0.06 });
    particles.push({ x, y, vx: Math.cos(a + 1.6) * 120 + (Math.random() - 0.5) * 40, vy: Math.sin(a + 1.6) * 120, life: 0.6, max: 0.6, c: '#c9a548', s: 2.2, shell: 1 });
  }
  // chunks that fly in an arc and splat onto the ground
  function gibs(x, y, a, n, spread) {
    for (let i = 0; i < n; i++) {
      const aa = a + (Math.random() - 0.5) * (spread || 1.8), sp = 70 + Math.random() * 200;
      particles.push({ x, y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, z: 4, vz: 120 + Math.random() * 200, life: 2, max: 2, c: Math.random() < 0.6 ? '#7a1010' : '#5c6e49', s: 3, gib: 1 });
    }
  }
  function dust(x, y, n) {
    for (let i = 0; i < n; i++) { const aa = Math.random() * 6.28, sp = 60 + Math.random() * 140; particles.push({ x, y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.4 + Math.random() * 0.3, max: 0.7, c: Math.random() < 0.5 ? '#6d665a' : '#8c8474', s: 2 }); }
  }
  function blood(x, y, a, n) {
    for (let i = 0; i < n; i++) {
      const aa = a + (Math.random() - 0.5) * 1.6, sp = 60 + Math.random() * 240;
      particles.push({ x, y, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: 0.4 + Math.random() * 0.3, max: 0.7, c: Math.random() < 0.5 ? '#6e0d0d' : '#9b1616', s: 1.5 + Math.random() * 2.5 });
    }
  }

  // ============================================================ static world (pixel art, pre-rendered at art resolution)
  const world = document.createElement('canvas');
  const wctx = world.getContext('2d');
  const shade = ZSprites.shade;
  function R(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function pcircle(g, cx, cy, r, c) {
    g.fillStyle = c; cx = Math.round(cx); cy = Math.round(cy);
    for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r - y * y + r * 0.6)); g.fillRect(cx - w, cy + y, w * 2 + 1, 1); }
  }
  function pellipse(g, cx, cy, rx, ry, c) {
    g.fillStyle = c; cx = Math.round(cx); cy = Math.round(cy);
    for (let y = -ry; y <= ry; y++) { const w = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry)))); g.fillRect(cx - w, cy + y, w * 2 + 1, 1); }
  }
  // ---- nature taking the city back (about a fifth of it): weeds, moss, bushes, ivy
  const GREENS = ['#1c2a14', '#24361a', '#2c401f', '#202f16', '#344a26'];
  function tuft(g, rnd, x, y, n) { // a clump of grass blades
    for (let i = 0; i < n; i++) { const bx = x + Math.round((rnd() - 0.5) * n * 1.6), hgt = 1 + Math.floor(rnd() * 3); R(g, bx, y - hgt + 1, 1, hgt, GREENS[(rnd() * GREENS.length) | 0]); }
  }
  function moss(g, rnd, cx, cy, r, cols) { // ragged green blotch
    cols = cols || GREENS;
    for (let i = 0; i < r * r * 1.6; i++) { const an = rnd() * 6.283, d = Math.pow(rnd(), 0.7) * r; R(g, cx + Math.cos(an) * d, cy + Math.sin(an) * d * 0.8, 1, 1, cols[(rnd() * cols.length) | 0]); }
  }
  function bush(g, rnd, cx, cy, r) {
    pellipse(g, cx + 2, cy + 3, r, Math.max(2, r - 2), 'rgba(0,0,0,0.4)');
    pcircle(g, cx, cy, r, '#101c0c'); pcircle(g, cx, cy, r - 1, '#1e3216');
    for (let i = 0; i < r * r * 1.3; i++) { const an = rnd() * 6.283, d = Math.sqrt(rnd()) * (r - 1); R(g, cx + Math.cos(an) * d, cy + Math.sin(an) * d, 1, 1, ['#26421c', '#182c12', '#2e4e22', '#22391a'][(rnd() * 4) | 0]); }
    R(g, cx - Math.round(r / 3), cy - Math.round(r / 3), 2, 2, '#3a5e2c');
    if (rnd() < 0.35) for (let k = 0; k < 3; k++) R(g, cx + Math.round((rnd() - 0.5) * r * 1.4), cy + Math.round((rnd() - 0.5) * r * 1.4), 1, 1, rnd() < 0.5 ? '#8a7e34' : '#8e8a80'); // flowers
  }
  // ivy creeping in from a roof edge
  function ivy(g, rnd, x, y, len, horiz, dir) {
    for (let i = 0; i < len; i++) {
      const reach = Math.floor(rnd() * rnd() * 9) + 1;
      for (let k = 0; k < reach; k++) if (rnd() < 0.8) horiz ? R(g, x + i, y + dir * k, 1, 1, GREENS[(rnd() * 5) | 0]) : R(g, x + dir * k, y + i, 1, 1, GREENS[(rnd() * 5) | 0]);
    }
  }
  function overgrow(g) {
    const rnd = ZSim.mulberry32((MAP.seed || 1) ^ 0x6e7), a = (v) => Math.round(v * A);
    const onRoof = (x, y) => MAP.solids.some((q) => q.kind === 'building' && x > q.x && x < q.x + q.w && y > q.y && y < q.y + q.h) || MAP.interiors.some((it) => x > it.x && x < it.x + it.w && y > it.y && y < it.y + it.h);
    const SW = MAP.SW;
    for (const r of MAP.roads) {
      const hz = r.o === 'h', L = hz ? r.w : r.h, sw = r.sw || SW;
      // weeds along both curbs and in the cracked middle
      for (let t = 0; t < L; t += 14 + rnd() * 40) {
        if (rnd() > 0.55) continue;
        const side = rnd() < 0.5 ? 0 : 1, off = side ? (hz ? r.h : r.w) - 2 - rnd() * 6 : 2 + rnd() * 6;
        const x = hz ? r.x + t : r.x + off, y = hz ? r.y + off : r.y + t;
        tuft(g, rnd, a(x), a(y), 3 + Math.floor(rnd() * 5));
      }
      for (let t = 0; t < L; t += 80 + rnd() * 180) {
        const off = (hz ? r.h : r.w) * (0.15 + rnd() * 0.7), x = hz ? r.x + t : r.x + off, y = hz ? r.y + off : r.y + t;
        const n = 3 + Math.floor(rnd() * 6), ang = rnd() * 6.283;
        for (let k = 0; k < n; k++) tuft(g, rnd, a(x + Math.cos(ang) * k * 9), a(y + Math.sin(ang) * k * 9), 2 + Math.floor(rnd() * 3)); // grass in a crack
      }
      // sidewalks: moss in the joints, the odd bush pushing through
      if (MAP.rural && !r.urban) continue;
      for (let t = 0; t < L; t += 28 + rnd() * 80) {
        const side = rnd() < 0.5 ? -1 : 1, off = rnd() * sw;
        const x = hz ? r.x + t : side < 0 ? r.x - off : r.x + r.w + off, y = hz ? (side < 0 ? r.y - off : r.y + r.h + off) : r.y + t;
        if (onRoof(x, y)) continue;
        const q = rnd();
        if (q < 0.22) bush(g, rnd, a(x), a(y), 4 + Math.floor(rnd() * 5));
        else if (q < 0.65) moss(g, rnd, a(x), a(y), 3 + Math.floor(rnd() * 7));
        else tuft(g, rnd, a(x), a(y), 3 + Math.floor(rnd() * 4));
      }
    }
    // back lots: patchy grass
    const AW = C.W * A, AH = C.H * A;
    for (let i = 0; i < (AW * AH) / 4500; i++) {
      const x = rnd() * AW, y = rnd() * AH;
      if (onRoof(x / A, y / A) || MAP.roads.some((r) => x / A > r.x - 50 && x / A < r.x + r.w + 50 && y / A > r.y - 50 && y / A < r.y + r.h + 50)) continue;
      rnd() < 0.15 ? bush(g, rnd, x, y, 4 + Math.floor(rnd() * 5)) : moss(g, rnd, x, y, 3 + Math.floor(rnd() * 6), ['#18241280', '#1e2c16', '#1a2614', '#222f18']);
    }
  }
  function noise(g, rnd, x, y, w, h, cols, density) {
    const n = Math.floor(w * h * density);
    for (let i = 0; i < n; i++) { g.fillStyle = cols[(rnd() * cols.length) | 0]; g.fillRect(Math.floor(x + rnd() * w), Math.floor(y + rnd() * h), 1, 1); }
  }

  function buildStatic() {
    const AW = C.W * A, AH = C.H * A;
    world.width = AW; world.height = AH; world.built = true;
    const g = wctx, rnd = ZSim.mulberry32(7);
    const a = (v) => Math.round(v * A);
    // dirt / back yards
    R(g, 0, 0, AW, AH, '#17161a');
    noise(g, rnd, 0, 0, AW, AH, ['#1d1b1f', '#121115', '#211e20', '#1a1a16'], 0.14);
    for (let i = 0; i < 260; i++) R(g, rnd() * AW, rnd() * AH, 4 + rnd() * 18, 3 + rnd() * 10, rnd() < 0.5 ? '#141317' : '#1b191c');
    // zones
    for (const z of MAP.zones) {
      const x = a(z.x), y = a(z.y), w = a(z.w), h = a(z.h);
      if (z.kind === 'park') {
        R(g, x, y, w, h, '#14200f');
        noise(g, rnd, x, y, w, h, ['#1a2a13', '#101a0c', '#1f3017', '#16220f', '#253a1b'], 0.35);
        const cx = x + w / 2, cy = y + h / 2; // gravel paths
        R(g, cx - 18, y, 36, h, '#2a2620'); R(g, x, cy - 18, w, 36, '#2a2620');
        noise(g, rnd, cx - 18, y, 36, h, ['#332e27', '#221f1a'], 0.3); noise(g, rnd, x, cy - 18, w, 36, ['#332e27', '#221f1a'], 0.3);
        pcircle(g, cx, cy, 75, '#2a2620');
      } else if (z.kind === 'gas') {
        R(g, x, y, w, h, '#26262a');
        noise(g, rnd, x, y, w, h, ['#2c2c31', '#202024', '#2f2e2b'], 0.25);
        for (let i = x + 20; i < x + w - 20; i += 40) R(g, i, y + 2, 1, h - 4, '#1c1c20');
      } else if (z.kind === 'canopy') {
        R(g, x, y, w, 2, '#4a4a53'); R(g, x, y + h - 2, w, 2, '#4a4a53');
        for (const cx of [x + 6, x + w - 10]) for (const cy of [y + 4, y + h - 8]) R(g, cx, cy, 4, 4, '#55555e');
        for (let i = 0; i < 6; i++) pellipse(g, x + 20 + rnd() * (w - 40), y + 10 + rnd() * (h - 20), 6, 3, '#121216');
      } else if (z.kind === 'field') {
        R(g, x, y, w, h, '#121a0e');
        noise(g, rnd, x, y, w, h, ['#16220f', '#0e160b', '#1b2a14', '#101a0c', '#1f2f16'], 0.3);
        for (let i = 0; i < (w * h) / 2500; i++) pellipse(g, x + rnd() * w, y + rnd() * h, 3 + Math.floor(rnd() * 8), 2 + Math.floor(rnd() * 4), rnd() < 0.5 ? '#0c1309' : '#1a2814');
      } else if (z.kind === 'farm') { // ploughed rows, crop colour per field
        const crop = [['#3a4a1c', '#4a5c22'], ['#6a5a22', '#8a7430'], ['#24361a', '#2f4520'], ['#2a2116', '#3a2e1e']][Math.floor(z.s * 4)];
        R(g, x, y, w, h, '#2a2116');
        noise(g, rnd, x, y, w, h, ['#30261a', '#231c12'], 0.25);
        if (z.v) { for (let i = x + 2; i < x + w - 2; i += 5) for (let k = y + 2; k < y + h - 2; k++) if (rnd() < 0.9) R(g, i, k, 2, 1, rnd() < 0.5 ? crop[0] : crop[1]); }
        else { for (let k = y + 2; k < y + h - 2; k += 5) for (let i = x + 2; i < x + w - 2; i++) if (rnd() < 0.9) R(g, i, k, 1, 2, rnd() < 0.5 ? crop[0] : crop[1]); }
      } else if (z.kind === 'yard') {
        R(g, x, y, w, h, '#24252a');
        noise(g, rnd, x, y, w, h, ['#2a2b31', '#1e1f24', '#2d2c2a'], 0.25);
        for (let i = x; i < x + w; i += 50) R(g, i, y, 1, h, '#1b1c20');
        for (let i = y; i < y + h; i += 50) R(g, x, i, w, 1, '#1b1c20');
      } else if (z.kind === 'helipad') {
        const cx = x + w / 2, cy = y + h / 2, r = Math.round(w / 2);
        pcircle(g, cx, cy, r, '#0b0b0e'); pcircle(g, cx, cy, r - 2, '#2c2e34'); pcircle(g, cx, cy, r - 6, '#c8b24a'); pcircle(g, cx, cy, r - 9, '#2c2e34');
        noise(g, rnd, cx - r, cy - r, r * 2, r * 2, ['#25272c', '#33353b'], 0.05);
        const hw = Math.round(r * 0.45), hh = Math.round(r * 0.6), bar = Math.max(4, Math.round(r * 0.14));
        R(g, cx - hw, cy - hh, bar, hh * 2, '#d8d4c8'); R(g, cx + hw - bar, cy - hh, bar, hh * 2, '#d8d4c8'); R(g, cx - hw, cy - bar / 2, hw * 2, bar, '#d8d4c8');
      } else if (z.kind === 'lot') {
        R(g, x, y, w, h, '#18181c');
        noise(g, rnd, x, y, w, h, ['#1c1c21', '#141418', '#202026'], 0.22);
        for (const ry of [a(z.y + 420), a(z.y + 650)]) {
          for (let lx = a(z.x + 70); lx < x + w - 60; lx += a(110)) for (let i = 0; i < 85; i++) if (rnd() < 0.85) R(g, lx, ry - 2 + i, 1, 1, '#55554f');
          for (let i = a(z.x + 70); i < x + w - 60; i++) if (rnd() < 0.8) R(g, i, ry + 86, 1, 1, '#55554f');
        }
      }
    }
    // sidewalks (under every road)
    const SW = MAP.SW;
    for (const r of MAP.roads) {
      const x = a(r.o === 'h' ? r.x : r.x - SW), y = a(r.o === 'h' ? r.y - SW : r.y), w = a(r.o === 'h' ? r.w : r.w + SW * 2), h = a(r.o === 'h' ? r.h + SW * 2 : r.h);
      if (r.urban) { // town street: narrower kerb-side pavement
        const S2 = r.sw || SW, ux = a(r.o === 'h' ? r.x : r.x - S2), uy = a(r.o === 'h' ? r.y - S2 : r.y), uw = a(r.o === 'h' ? r.w : r.w + S2 * 2), uh = a(r.o === 'h' ? r.h + S2 * 2 : r.h);
        R(g, ux, uy, uw, uh, '#34333a'); noise(g, rnd, ux, uy, uw, uh, ['#3a3940', '#2c2c32'], 0.18);
        for (let i = ux; i < ux + uw; i += 14) R(g, i, uy, 1, uh, '#28282e');
        continue;
      }
      if (MAP.rural) { R(g, x, y, w, h, '#2a2620'); noise(g, rnd, x, y, w, h, ['#332e27', '#221f1a', '#3a342b'], 0.35); continue; }
      R(g, x, y, w, h, '#2a2a31');
      noise(g, rnd, x, y, w, h, ['#303038', '#24242a', '#2e2d33'], 0.18);
      if (r.o === 'h') { for (let i = x; i < x + w; i += 12) R(g, i, y, 1, h, '#202026'); for (let i = y; i < y + h; i += 12) R(g, x, i, w, 1, '#202026'); }
      else { for (let i = y; i < y + h; i += 12) R(g, x, i, w, 1, '#202026'); for (let i = x; i < x + w; i += 12) R(g, i, y, 1, h, '#202026'); }
    }
    // asphalt + curbs + worn markings
    for (const r of MAP.roads) {
      const x = a(r.x), y = a(r.y), w = a(r.w), h = a(r.h);
      R(g, x, y, w, h, '#141418');
      noise(g, rnd, x, y, w, h, ['#18181d', '#101013', '#1c1c21', '#16161a'], 0.22);
      for (let i = 0; i < (w * h) / 900; i++) R(g, x + rnd() * w, y + rnd() * h, 6 + rnd() * 30, 3 + rnd() * 12, rnd() < 0.5 ? '#121216' : '#17171c');
      if (r.o === 'h') {
        R(g, x, y - 2, w, 2, '#4a4a53'); R(g, x, y, w, 1, '#0b0b0e'); R(g, x, y + h, w, 2, '#4a4a53'); R(g, x, y + h - 1, w, 1, '#0b0b0e');
        const cy = y + Math.floor(h / 2);
        for (let i = x; i < x + w; i++) { if (rnd() < 0.82) R(g, i, cy - 2, 1, 1, '#6f5d26'); if (rnd() < 0.82) R(g, i, cy + 1, 1, 1, '#6f5d26'); }
        if (r.lanes === 4) for (const ly of [y + Math.floor(h / 4), y + Math.floor((3 * h) / 4)]) for (let i = x; i < x + w; i += 60) for (let k = 0; k < 30; k++) if (rnd() < 0.85) R(g, i + k, ly, 1, 2, rnd() < 0.3 ? '#5f5f5b' : '#7b7b76');
      } else {
        R(g, x - 2, y, 2, h, '#4a4a53'); R(g, x, y, 1, h, '#0b0b0e'); R(g, x + w, y, 2, h, '#4a4a53'); R(g, x + w - 1, y, 1, h, '#0b0b0e');
        const cx = x + Math.floor(w / 2);
        for (let i = y; i < y + h; i++) { if (rnd() < 0.82) R(g, cx - 2, i, 1, 1, '#6f5d26'); if (rnd() < 0.82) R(g, cx + 1, i, 1, 1, '#6f5d26'); }
      }
    }
    // crossings: clean asphalt + zebra stripes on all four sides
    for (const c of MAP.crossings) {
      const x = a(c.x), y = a(c.y), w = a(c.w), h = a(c.h);
      R(g, x, y, w, h, '#141418');
      noise(g, rnd, x, y, w, h, ['#18181d', '#101013', '#1c1c21'], 0.22);
      const stripe = (sx, sy, sw, sh) => { for (let i = 0; i < sw; i++) for (let k = 0; k < sh; k++) if (rnd() < 0.8) R(g, sx + i, sy + k, 1, 1, rnd() < 0.3 ? '#4f4f4c' : '#6a6a66'); };
      for (let i = 4; i < h - 8; i += 14) { stripe(x - 26, y + i, 20, 8); stripe(x + w + 6, y + i, 20, 8); }
      for (let i = 4; i < w - 8; i += 14) { stripe(x + i, y - 26, 8, 20); stripe(x + i, y + h + 6, 8, 20); }
    }
    for (const d of MAP.decals) drawDecal(g, d, rnd);
    overgrow(g);
    for (const it of MAP.interiors) if (it.type !== 'base') drawFloor(g, it, rnd);
    for (const s of MAP.solids) if (!NO_SHADOW[s.kind] && s.it == null) R(g, s.x * A + 5, s.y * A + 6, s.w * A, s.h * A, 'rgba(0,0,0,0.5)');
    for (const s of MAP.solids) if (s.it != null && s.kind !== 'wall' && s.kind !== 'door') R(g, s.x * A + 2, s.y * A + 2, s.w * A, s.h * A, 'rgba(0,0,0,0.45)');
    for (const s of MAP.solids) drawSolid(g, s, rnd);
    // street lamps: pole points away from the road, head over the sidewalk
    for (const l of MAP.lights) if (l.kind === 'lamp') {
      const x = a(l.x), y = a(l.y);
      if (l.inner) { R(g, x - 4, y - 2, 9, 5, '#0e0e12'); R(g, x - 3, y - 1, 7, 3, l.green ? '#7fd6a0' : '#d9d2b0'); continue; }
      if (l.post) { pcircle(g, x + 2, y + 3, 4, 'rgba(0,0,0,0.5)'); pcircle(g, x, y, 4, '#0e0e12'); pcircle(g, x, y, 3, '#2c2c33'); }
      else {
        const dx = l.dx || 0, dy = l.dy || 0, bx = x + dx * 26, by = y + dy * 26;
        pcircle(g, bx, by, 3, '#0e0e12'); pcircle(g, bx, by, 2, '#2c2c33');
        if (dy) { R(g, x - 1, Math.min(y, by), 2, 25, '#24242a'); R(g, x - 1, Math.min(y, by), 1, 25, '#34343c'); }
        else { R(g, Math.min(x, bx), y - 1, 25, 2, '#24242a'); R(g, Math.min(x, bx), y - 1, 25, 1, '#34343c'); }
      }
      R(g, x - 3, y - 2, 7, 4, '#0e0e12'); R(g, x - 2, y - 1, 5, 2, l.broken ? '#2a2a30' : '#efe2a8');
      if (l.broken) for (let i = 0; i < 10; i++) R(g, x + (rnd() - 0.5) * 16, y + (rnd() - 0.5) * 16, 1, 1, '#8fa6b8');
    }
    buildMinimap();
    worldClean.width = AW; worldClean.height = AH;
    worldClean.getContext('2d').drawImage(world, 0, 0);
  }
  const worldClean = document.createElement('canvas');
  worldClean.width = 0;

  // minimap: 1 px = 50 world units
  const mini = document.createElement('canvas');
  const MM = 1 / 50;
  function buildMinimap() {
    mini.width = Math.round(C.W * MM); mini.height = Math.round(C.H * MM);
    const g = mini.getContext('2d');
    const m = (v) => Math.round(v * MM);
    R(g, 0, 0, mini.width, mini.height, '#0d0d12');
    for (const z of MAP.zones) R(g, m(z.x), m(z.y), m(z.w), m(z.h), z.kind === 'park' || z.kind === 'field' ? (z.kind === 'field' ? '#101c10' : '#16301a') : z.kind === 'helipad' ? '#c8b24a' : z.kind === 'farm' ? '#2e2a16' : z.kind === 'yard' ? '#2a2b31' : '#1d1d24');
    for (const r of MAP.roads) R(g, m(r.x), m(r.y), Math.max(2, m(r.w)), Math.max(2, m(r.h)), '#3a3a44');
    for (const s of MAP.solids) if (s.kind === 'building') R(g, m(s.x), m(s.y), Math.max(1, m(s.w)), Math.max(1, m(s.h)), '#22222b');
    for (const it of MAP.interiors) R(g, m(it.x), m(it.y), Math.max(1, m(it.w)), Math.max(1, m(it.h)), it.type === 'pharmacy' ? '#1d3a26' : it.type === 'police' ? '#1f2638' : '#2a2a34');
    if (MAP.pharmacy) { const it = MAP.pharmacy.it, cx = m(it.x + it.w / 2), cy = m(it.y + it.h / 2); R(g, cx - 1, cy - 3, 3, 7, '#5dff9b'); R(g, cx - 3, cy - 1, 7, 3, '#5dff9b'); }
  }

  function drawDecal(g, d, rnd) {
    const x = Math.round(d.x * A), y = Math.round(d.y * A), r = Math.max(2, Math.round(d.r * A));
    switch (d.k) {
      case 'crack': {
        let cx = x, cy = y;
        for (let i = 0; i < r * 1.5; i++) { R(g, cx, cy, 1, 1, '#0b0b0e'); cx += rnd() < 0.7 ? 1 : 0; cy += rnd() < 0.33 ? 1 : rnd() < 0.5 ? -1 : 0; if (rnd() < 0.1) R(g, cx, cy + 1, 1, 1, '#0b0b0e'); }
        break;
      }
      case 'debris':
        for (let i = 0; i < 3 + r / 2; i++) R(g, x + (rnd() - 0.5) * r, y + (rnd() - 0.5) * r, 1 + (rnd() < 0.3), 1, ['#3d3a36', '#4c4740', '#2a2826', '#5a5148'][(rnd() * 4) | 0]);
        break;
      case 'paper':
        R(g, x, y, 3, 2, '#7e796b'); R(g, x + 2, y + 1, 1, 1, '#5d594f');
        break;
      case 'oil':
        pellipse(g, x, y, r, Math.max(1, Math.round(r * 0.6)), '#0e0e11');
        R(g, x - 1, y - 1, 2, 1, '#2a2440');
        break;
      default:
        stampBloodArt(g, x, y, r, rnd, 0.6);
    }
  }

  function stampBloodArt(g, x, y, r, rnd, a) {
    rnd = rnd || Math.random;
    const cols = ['#4a0b0b', '#5e0f0f', '#3a0909', '#701414'];
    for (let i = 0; i < r * r * 0.9; i++) {
      const ang = rnd() * 6.283, d = Math.pow(rnd(), 1.7) * r;
      g.globalAlpha = a || 1;
      R(g, x + Math.cos(ang) * d, y + Math.sin(ang) * d, 1, 1, cols[(rnd() * cols.length) | 0]);
    }
    g.globalAlpha = 1;
  }

  function drawSolid(g, s, rnd) {
    const x = Math.round(s.x * A), y = Math.round(s.y * A), w = Math.round(s.w * A), h = Math.round(s.h * A);
    switch (s.kind) {
      case 'building':
        if (s.house || s.barn) { drawGable(g, x, y, w, h, s, rnd); break; }
        drawRoof(g, x, y, w, h, rnd); roofGreen(g, x, y, w, h, rnd);
        if (s.store) { // supermarket: faded sign band + loading hatches
          R(g, x + 3, y + h - 12, w - 6, 9, '#0b0b0e'); R(g, x + 4, y + h - 11, w - 8, 7, '#5a1c1c');
          for (let i = x + 10; i < x + w - 10; i += 7) if (rnd() < 0.7) R(g, i, y + h - 9, 4, 3, rnd() < 0.3 ? '#3a1212' : '#b8473a');
        }
        break;
      case 'tree': {
        const cx = x + w / 2, cy = y + h / 2, r = 14 + Math.round(s.s * 5);
        pcircle(g, cx + 5, cy + 6, r, 'rgba(0,0,0,0.5)');
        pcircle(g, cx, cy, r + 1, '#08100a'); pcircle(g, cx, cy, r, '#16301a');
        for (let i = 0; i < r * r * 1.2; i++) { const an = rnd() * 6.283, d = Math.sqrt(rnd()) * (r - 1); R(g, cx + Math.cos(an) * d, cy + Math.sin(an) * d, 1, 1, ['#1f4022', '#122a15', '#2a5229', '#0f2211'][(rnd() * 4) | 0]); }
        pcircle(g, cx - r / 3, cy - r / 3, Math.round(r / 3), '#25482a');
        break;
      }
      case 'fountain': {
        const cx = x + w / 2, cy = y + h / 2, r = Math.round(w / 2);
        pcircle(g, cx, cy, r, '#0b0b0e'); pcircle(g, cx, cy, r - 1, '#4a4a50'); pcircle(g, cx, cy, r - 5, '#0b0b0e'); pcircle(g, cx, cy, r - 6, '#101820');
        noise(g, rnd, cx - r + 6, cy - r + 6, (r - 6) * 2, (r - 6) * 2, ['#16222c', '#0c1218'], 0.15);
        pcircle(g, cx, cy, 8, '#0b0b0e'); pcircle(g, cx, cy, 7, '#55555c'); R(g, cx - 3, cy - 3, 3, 2, '#77777e');
        break;
      }
      case 'bench':
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, '#4a3524');
        for (let i = y + 2; i < y + h - 1; i += 3) R(g, x + 1, i, w - 2, 1, '#5e4630');
        break;
      case 'car': case 'bus': {
        const vert = h > w, L = vert ? h : w, T = vert ? w : h;
        g.save();
        if (vert) { g.translate(x + w, y); g.rotate(Math.PI / 2); } else g.translate(x, y);
        s.kind === 'bus' ? drawBus(g, L, T, s.color, rnd) : drawCar(g, L, T, s.burning ? '#2a2420' : s.color, rnd);
        if (s.burning) noise(g, rnd, 1, 1, L - 2, T - 2, ['#0b0b0e', '#3a1a0e', '#151210'], 0.35);
        g.restore();
        break;
      }
      case 'barrier':
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, '#5c5c5a');
        for (let yy = y + 2; yy < y + h - 2; yy += 8) R(g, x + 1, yy, w - 2, 3, '#7a2a20');
        R(g, x + 1, y + 1, 1, h - 2, '#7a7a76');
        break;
      case 'dumpster':
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, '#24402c');
        for (let i = 4; i < Math.max(w, h) - 2; i += 5) w > h ? R(g, x + i, y + 2, 1, h - 4, '#1a3020') : R(g, x + 2, y + i, w - 4, 1, '#1a3020');
        R(g, x + 1, y + 1, w - 2, 1, '#3c6448');
        noise(g, rnd, x + 1, y + 1, w - 2, h - 2, ['#5a3420', '#3a2a18'], 0.08);
        break;
      case 'wall':
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2), '#4b4239');
        R(g, x + 1, y + 1, Math.max(1, w - 2), 1, '#6a5d50');
        noise(g, rnd, x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2), ['#3c342d', '#574c42'], 0.2);
        break;
      case 'shelf': {
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, '#3a3f48'); R(g, x + 1, y + 1, w - 2, 1, '#5a616c');
        const goods = ['#8a3a2a', '#c49a3a', '#3a6a8a', '#6a8a3a', '#8a8a8a', '#a05a8a', '#d8d2c0'];
        for (let i = x + 2; i < x + w - 2; i += 2) for (let k = y + 2; k < y + h - 2; k += 2) if (rnd() < 0.55) R(g, i, k, 1 + (rnd() < 0.3), 1, goods[(rnd() * goods.length) | 0]);
        break;
      }
      case 'counter':
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, '#5a4632'); R(g, x + 1, y + 1, w - 2, 2, '#77604a');
        if (w > 20 && h > 6) R(g, x + Math.round(w * 0.2), y + 3, 4, 3, '#22252b');
        break;
      case 'furn': {
        const pal = [['#4a2a3a', '#6a3a52'], ['#3a4a2a', '#56693e'], ['#5a4632', '#77604a'], ['#2a3a4a', '#3e5672'], ['#6a6a62', '#8a8a80']][Math.floor(s.s * 5)];
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, pal[0]); R(g, x + 2, y + 2, w - 4, Math.max(1, Math.round((h - 4) / 3)), pal[1]);
        noise(g, rnd, x + 1, y + 1, w - 2, h - 2, ['#2a1a14', pal[1]], 0.08);
        break;
      }
      case 'bars':
        for (let k = 0; k < Math.max(w, h); k += 3) w > h ? R(g, x + k, y, 1, h, '#6a6e78') : R(g, x, y + k, w, 1, '#6a6e78');
        w > h ? (R(g, x, y, w, 1, '#3a3d44'), R(g, x, y + h - 1, w, 1, '#3a3d44')) : (R(g, x, y, 1, h, '#3a3d44'), R(g, x + w - 1, y, 1, h, '#3a3d44'));
        break;
      case 'medcab':
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, '#cfd4d0'); R(g, x + 1, y + 1, w - 2, 1, '#f0f4f0');
        R(g, x + w / 2 - 1, y + 2, 3, h - 4, '#2fa04a'); R(g, x + w / 2 - 4, y + h / 2 - 1, 9, 3, '#2fa04a');
        break;
      case 'gen':
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, '#6a5a22'); R(g, x + 1, y + 1, w - 2, 2, '#8f7a32');
        for (let i = x + 3; i < x + w - 8; i += 3) R(g, i, y + 5, 1, h - 8, '#3e3412');
        R(g, x + w - 7, y + 4, 4, 4, '#1a1a1e');
        break;
      case 'fence': { // chain link: posts + mesh, see-through
        const horiz = w >= h;
        R(g, x, y + (horiz ? Math.floor(h / 2) - 1 : 0), horiz ? w : 1, horiz ? 2 : h, '#0b0b0e');
        for (let i = 0; i < (horiz ? w : h); i++) if ((i + (horiz ? y : x)) % 2 === 0) horiz ? R(g, x + i, y + Math.floor(h / 2) - 1, 1, 1, '#7a7e86') : R(g, x + Math.floor(w / 2), y + i, 1, 1, '#7a7e86');
        for (let i = 0; i < (horiz ? w : h); i += 18) horiz ? R(g, x + i, y + 1, 2, h - 2, '#4a4c52') : R(g, x + 1, y + i, w - 2, 2, '#4a4c52');
        break;
      }
      case 'wfence': { // wooden pasture fence: posts + two rails
        const horiz = w >= h, L = horiz ? w : h, c = horiz ? y + Math.floor(h / 2) : x + Math.floor(w / 2);
        for (const o of [-2, 1]) horiz ? R(g, x, c + o, w, 1, rnd() < 0.5 ? '#5a4128' : '#4c3720') : R(g, c + o, y, 1, h, rnd() < 0.5 ? '#5a4128' : '#4c3720');
        for (let i = 0; i < L; i += 22) horiz ? (R(g, x + i, c - 3, 3, 6, '#2a1d12'), R(g, x + i, c - 3, 3, 1, '#6e5233')) : (R(g, c - 3, y + i, 6, 3, '#2a1d12'), R(g, c - 3, y + i, 6, 1, '#6e5233'));
        break;
      }
      case 'hay': {
        const cx = x + w / 2, cy = y + h / 2, r = Math.round(w / 2);
        pcircle(g, cx + 3, cy + 4, r, 'rgba(0,0,0,0.45)');
        pcircle(g, cx, cy, r, '#3a2e12'); pcircle(g, cx, cy, r - 1, '#a88a3a');
        for (let k = r - 3; k > 1; k -= 3) { pcircle(g, cx, cy, k, '#8a6e2a'); pcircle(g, cx, cy, k - 1, k % 2 ? '#b8983f' : '#9c7f32'); }
        R(g, cx - 2, cy - r + 2, 3, 2, '#d0b55a');
        break;
      }
      case 'silo': {
        const cx = x + w / 2, cy = y + h / 2, r = Math.round(w / 2);
        pcircle(g, cx + 6, cy + 7, r, 'rgba(0,0,0,0.5)');
        pcircle(g, cx, cy, r, '#0b0b0e'); pcircle(g, cx, cy, r - 1, '#6a6e72');
        for (let k = r - 4; k > 3; k -= 4) pcircle(g, cx, cy, k, k % 8 < 4 ? '#5a5e62' : '#727679');
        pcircle(g, cx - 4, cy - 4, 4, '#9a9ea2'); pcircle(g, cx, cy, 3, '#3a3d40');
        break;
      }
      case 'sign': { // yellow town sign, name crossed out red
        R(g, x + w / 2 - 1, y + h, 2, 8, '#3a3d44');
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, '#c8a82a'); R(g, x + 2, y + 2, w - 4, h - 4, '#d8bc3a');
        for (let i = x + 5; i < x + w - 5; i += 3) R(g, i, y + 3 + (i % 2), 2, 1, '#2a2410');
        for (let i = 0; i < w - 4; i++) R(g, x + 2 + i, y + h - 3 - Math.round((i / (w - 4)) * (h - 5)), 1, 2, '#b02a22');
        break;
      }
      case 'container': {
        R(g, x, y, w, h, '#0b0b0e'); R(g, x + 1, y + 1, w - 2, h - 2, s.color || '#3a4a5a');
        const horiz = w >= h;
        for (let i = 3; i < (horiz ? w : h) - 2; i += 3) horiz ? R(g, x + i, y + 1, 1, h - 2, shade(s.color || '#3a4a5a', 0.7)) : R(g, x + 1, y + i, w - 2, 1, shade(s.color || '#3a4a5a', 0.7));
        R(g, x + 1, y + 1, w - 2, 1, shade(s.color || '#3a4a5a', 1.4));
        noise(g, rnd, x + 1, y + 1, w - 2, h - 2, ['#5a3420', '#4a2a18'], 0.06);
        break;
      }
      case 'barrel':
        pcircle(g, x + w / 2, y + h / 2, Math.round(w / 2), '#0b0b0e');
        pcircle(g, x + w / 2, y + h / 2, Math.round(w / 2) - 1, '#6a3a1e');
        pcircle(g, x + w / 2, y + h / 2, Math.round(w / 2) - 3, '#140b06');
        break;
    }
  }

  const NO_SHADOW = { wfence: 1, sign: 1, hay: 1, silo: 1, border: 1, tree: 1, door: 1, xbarrel: 1, pump: 1, wall: 1, fence: 1, truck: 1, junk: 1, sandbag: 1, turret: 1 };
  // interior floors, by building type
  function drawFloor(g, it, rnd) {
    const x = Math.round(it.x * A), y = Math.round(it.y * A), w = Math.round(it.w * A), h = Math.round(it.h * A);
    R(g, x + 3, y + 4, w, h, 'rgba(0,0,0,0.5)');
    if (it.type === 'house') {
      R(g, x, y, w, h, '#3a2a1e');
      for (let i = y; i < y + h; i += 4) { R(g, x, i, w, 1, '#2c2016'); for (let k = x + ((i / 4) % 3) * 7; k < x + w; k += 19) R(g, k, i, 1, 4, '#2c2016'); }
      noise(g, rnd, x, y, w, h, ['#45321f', '#30231a'], 0.15);
    } else if (it.type === 'police') {
      R(g, x, y, w, h, '#2a3038'); noise(g, rnd, x, y, w, h, ['#323944', '#22272e'], 0.25);
    } else {
      const c1 = it.type === 'pharmacy' ? '#3d4542' : '#3a3c42', c2 = it.type === 'pharmacy' ? '#343b38' : '#313238';
      R(g, x, y, w, h, c1);
      for (let i = 0; i < w; i += 6) for (let k = 0; k < h; k += 6) if (((i + k) / 6) % 2) R(g, x + i, y + k, 6, 6, c2);
      noise(g, rnd, x, y, w, h, ['#2a2b30', '#4a4c52'], 0.08);
    }
    for (let i = 0; i < 3; i++) if (rnd() < 0.6) stampBloodArt(g, x + rnd() * w, y + rnd() * h, 3 + rnd() * 5, rnd, 0.7);
    for (let i = 0; i < w * h * 0.01; i++) R(g, x + rnd() * w, y + rnd() * h, 1, 1, ['#5a5148', '#2a2826', '#7e796b'][(rnd() * 3) | 0]);
  }
  // roofs of walk-in buildings: separate layers that fade out while you are inside
  function buildRoofs() {
    const rnd = ZSim.mulberry32(MAP.seed ^ 99);
    for (const it of MAP.interiors) {
      if (it.type === 'base') continue; // the yard has no roof
      const w = Math.round(it.w * A), h = Math.round(it.h * A);
      const cv2 = document.createElement('canvas'); cv2.width = w; cv2.height = h;
      const g = cv2.getContext('2d');
      drawRoof(g, 0, 0, w, h, rnd);
      if (it.type === 'house') { // shingles
        R(g, 0, 0, w, h, '#3a2320');
        for (let yy = 0; yy < h; yy += 3) for (let xx = (yy / 3) % 2 ? 0 : 3; xx < w; xx += 6) R(g, xx, yy, 5, 2, rnd() < 0.15 ? '#2a1816' : '#4a2c26');
        R(g, 0, Math.floor(h / 2) - 1, w, 2, '#22140f');
        R(g, 0, 0, w, 1, '#5a3a30'); R(g, 0, h - 1, w, 1, '#120a08');
      } else if (it.type === 'pharmacy') {
        const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
        R(g, cx - 9, cy - 9, 18, 18, '#0b0b0e'); R(g, cx - 3, cy - 8, 6, 16, '#3ad46a'); R(g, cx - 8, cy - 3, 16, 6, '#3ad46a');
      } else if (it.type === 'police') {
        R(g, 4, Math.floor(h / 2) - 3, w - 8, 6, '#1a2a5a');
        for (let i = 8; i < w - 8; i += 10) R(g, i, Math.floor(h / 2) - 2, 5, 4, '#d8dce6');
      } else if (it.type === 'store' || it.type === 'gas') {
        R(g, 3, h - 12, w - 6, 9, '#0b0b0e'); R(g, 4, h - 11, w - 8, 7, it.type === 'gas' ? '#1c3a5a' : '#5a1c1c');
        for (let i = 10; i < w - 10; i += 7) if (rnd() < 0.7) R(g, i, h - 9, 4, 3, it.type === 'gas' ? '#e8c35a' : '#b8473a');
      }
      roofGreen(g, 0, 0, w, h, rnd);
      it.roof = cv2;
    }
  }
  // pitched roof: houses (shingles, colour by s.roof) and barns (red planks, white trim)
  function drawGable(g, x, y, w, h, s, rnd) {
    const vert = h > w, base = s.barn ? '#6a1e18' : ['#3a2320', '#2c3440', '#3e3a30', '#40262a', '#2e3a2c'][s.roof || 0];
    const lit = shade(base, 1.35), dark = shade(base, 0.7);
    R(g, x, y, w, h, '#0b0b0e');
    if (!vert) { const m = y + Math.floor(h / 2); R(g, x + 1, y + 1, w - 2, m - y - 1, lit); R(g, x + 1, m, w - 2, y + h - 1 - m, dark); }
    else { const m = x + Math.floor(w / 2); R(g, x + 1, y + 1, m - x - 1, h - 2, lit); R(g, m, y + 1, x + w - 1 - m, h - 2, dark); }
    const step = s.barn ? 4 : 3;
    if (!vert) for (let i = y + 2; i < y + h - 1; i += step) for (let k = x + 1 + ((i / step) % 2) * 3; k < x + w - 1; k += s.barn ? w : 6) s.barn ? R(g, x + 1, i, w - 2, 1, shade(base, 0.85)) : R(g, k, i, 1, step - 1, shade(base, 0.8));
    else for (let i = x + 2; i < x + w - 1; i += step) for (let k = y + 1 + ((i / step) % 2) * 3; k < y + h - 1; k += s.barn ? h : 6) s.barn ? R(g, i, y + 1, 1, h - 2, shade(base, 0.85)) : R(g, i, k, step - 1, 1, shade(base, 0.8));
    noise(g, rnd, x + 1, y + 1, w - 2, h - 2, [shade(base, 0.6), shade(base, 1.2), '#2a2a22'], 0.08);
    // ridge
    vert ? R(g, x + Math.floor(w / 2) - 1, y + 1, 2, h - 2, s.barn ? '#d8d2c0' : shade(base, 0.5)) : R(g, x + 1, y + Math.floor(h / 2) - 1, w - 2, 2, s.barn ? '#d8d2c0' : shade(base, 0.5));
    if (s.barn) { R(g, x + 1, y + 1, w - 2, 1, '#d8d2c0'); R(g, x + 1, y + h - 2, w - 2, 1, '#d8d2c0'); R(g, x + 1, y + 1, 1, h - 2, '#d8d2c0'); R(g, x + w - 2, y + 1, 1, h - 2, '#d8d2c0'); }
    else { // chimney
      const cx = x + 6 + Math.floor((s.s || 0.5) * (w - 18)), cy = vert ? y + 8 : y + 4;
      R(g, cx, cy, 6, 6, '#0b0b0e'); R(g, cx + 1, cy + 1, 4, 4, '#5a3a2e'); R(g, cx + 2, cy + 2, 2, 2, '#121214');
    }
  }
  function roofGreen(g, x, y, w, h, rnd) {
    const n = Math.floor((w * h) / 1800) + 2;
    for (let i = 0; i < n; i++) if (rnd() < 0.7) moss(g, rnd, x + 6 + rnd() * (w - 12), y + 6 + rnd() * (h - 12), 3 + Math.floor(rnd() * 7), ['#1e2c16', '#24341b', '#1a2614', '#2c3e22']);
    const side = Math.floor(rnd() * 4), len = Math.floor((side < 2 ? w : h) * (0.15 + rnd() * 0.3)), st = Math.floor(rnd() * Math.max(1, (side < 2 ? w : h) - len));
    for (let v = 0; v < 2; v++) if (rnd() < 0.6) side === 0 ? ivy(g, rnd, x + st, y, len, 1, 1) : side === 1 ? ivy(g, rnd, x + st, y + h - 1, len, 1, -1) : side === 2 ? ivy(g, rnd, x, y + st, len, 0, 1) : ivy(g, rnd, x + w - 1, y + st, len, 0, -1);
  }
  function drawRoof(g, x, y, w, h, rnd) {
    R(g, x, y, w, h, '#26262d');
    noise(g, rnd, x, y, w, h, ['#2c2c34', '#212127', '#29282f'], 0.2);
    R(g, x, y, w, 3, '#3a3a44'); R(g, x, y + h - 3, w, 3, '#2e2e37'); R(g, x, y, 3, h, '#3a3a44'); R(g, x + w - 3, y, 3, h, '#2e2e37');
    R(g, x, y, w, 1, '#4d4d59'); R(g, x, y, 1, h, '#4d4d59'); R(g, x, y + h - 1, w, 1, '#121216'); R(g, x + w - 1, y, 1, h, '#121216');
    R(g, x + 3, y + 3, w - 6, 1, '#1b1b21'); R(g, x + 3, y + 3, 1, h - 6, '#1b1b21');
    // tar seams
    for (let i = 0; i < 4; i++) { let cx = x + 6 + rnd() * (w - 12), cy = y + 6; while (cy < y + h - 6) { R(g, cx, cy, 1, 1, '#1e1e24'); cy++; if (rnd() < 0.2) cx += rnd() < 0.5 ? 1 : -1; } }
    // puddles
    for (let i = 0; i < 2; i++) pellipse(g, x + 12 + rnd() * (w - 24), y + 12 + rnd() * (h - 24), 3 + Math.floor(rnd() * 6), 2 + Math.floor(rnd() * 3), '#1a1d26');
    const n = Math.floor((w * h) / 1800) + 3;
    for (let i = 0; i < n; i++) {
      const k = rnd(), ox = x + 8 + rnd() * (w - 34), oy = y + 8 + rnd() * (h - 34);
      if (k < 0.45) { // AC unit
        const aw = 10 + Math.floor(rnd() * 10), ah = 8 + Math.floor(rnd() * 7);
        R(g, ox + 2, oy + 2, aw, ah, '#141418'); R(g, ox, oy, aw, ah, '#0b0b0e'); R(g, ox + 1, oy + 1, aw - 2, ah - 2, '#3d4049');
        R(g, ox + 1, oy + 1, aw - 2, 1, '#565a66');
        for (let gx = ox + 3; gx < ox + aw - 3; gx += 2) R(g, gx, oy + 3, 1, ah - 6, '#24262c');
      } else if (k < 0.7) { // vent
        pcircle(g, ox + 1, oy + 1, 3, '#141418'); pcircle(g, ox, oy, 3, '#0b0b0e'); pcircle(g, ox, oy, 2, '#4a4c55'); R(g, ox - 1, oy - 1, 2, 2, '#16161a');
      } else if (k < 0.88) { // skylight
        const sw = 10 + Math.floor(rnd() * 8), sh = 8 + Math.floor(rnd() * 6);
        R(g, ox, oy, sw, sh, '#0b0b0e'); R(g, ox + 1, oy + 1, sw - 2, sh - 2, '#17212c');
        for (let i2 = 0; i2 < Math.min(sw, sh) - 3; i2++) R(g, ox + 2 + i2, oy + sh - 3 - i2, 1, 1, '#33495f');
        if (rnd() < 0.5) R(g, ox + 3, oy + 2, 2, 2, '#0b0b0e'); // broken pane
      } else { // water tank
        pcircle(g, ox + 8, oy + 8, 8, '#0b0b0e'); pcircle(g, ox + 8, oy + 8, 7, '#3d342b'); pcircle(g, ox + 8, oy + 8, 4, '#2c251f'); R(g, ox + 4, oy + 3, 3, 1, '#5a4c3e');
      }
    }
  }

  function drawCar(g, L, T, col, rnd) {
    const dark = shade(col, 0.6), light = shade(col, 1.35), glass = '#16202b';
    R(g, 3, -1, 9, 2, '#0b0b0e'); R(g, L - 14, -1, 9, 2, '#0b0b0e'); R(g, 3, T - 1, 9, 2, '#0b0b0e'); R(g, L - 14, T - 1, 9, 2, '#0b0b0e'); // tyres
    R(g, 1, 0, L - 2, T, '#0b0b0e'); R(g, 0, 1, L, T - 2, '#0b0b0e');
    R(g, 2, 1, L - 4, T - 2, col); R(g, 1, 2, L - 2, T - 4, col);
    R(g, 2, T - 4, L - 4, 2, dark); R(g, 2, 2, L - 4, 1, light);
    R(g, Math.round(L * 0.74), 3, 1, T - 6, dark); // hood seam
    R(g, Math.round(L * 0.56), 3, Math.round(L * 0.14), T - 6, glass); // windshield
    for (let i = 0; i < T - 8; i += 2) R(g, Math.round(L * 0.56) + 2 + (i >> 2), 4 + i, 1, 1, '#3a5068');
    R(g, Math.round(L * 0.27), 4, Math.round(L * 0.29), T - 8, light); R(g, Math.round(L * 0.27), 4, Math.round(L * 0.29), 1, shade(col, 1.6));
    R(g, Math.round(L * 0.17), 4, Math.round(L * 0.09), T - 8, glass);
    R(g, L - 2, 3, 1, 5, rnd() < 0.5 ? '#d8cf9a' : '#2a2a2a'); R(g, L - 2, T - 8, 1, 5, '#2a2a2a');
    R(g, 1, 3, 1, 4, '#6a1a1a'); R(g, 1, T - 7, 1, 4, '#6a1a1a');
    noise(g, rnd, 2, 2, L - 4, T - 4, ['#5a3420', '#4a2a18', shade(col, 0.8)], 0.05);
    for (let i = 0; i < 14; i++) R(g, L * 0.5 + rnd() * L * 0.5, -5 + rnd() * (T + 10), 1, 1, '#8fa6b8'); // glass shards
  }

  function drawBus(g, L, T, col, rnd) {
    const dark = shade(col, 0.6), light = shade(col, 1.3);
    R(g, 0, 0, L, T, '#0b0b0e'); R(g, 1, 1, L - 2, T - 2, col);
    R(g, 1, T - 4, L - 2, 3, dark); R(g, 1, 1, L - 2, 1, light);
    for (let x = 8; x < L - 14; x += 14) { R(g, x, 2, 10, 2, '#0e1218'); R(g, x, T - 4, 10, 2, '#0e1218'); }
    R(g, L - 6, 3, 4, T - 6, '#16202b');
    for (const fx of [0.25, 0.55]) { const ax = Math.round(L * fx); R(g, ax, 12, 18, T - 24, '#0b0b0e'); R(g, ax + 1, 13, 16, T - 26, '#5a5f66'); for (let i = ax + 3; i < ax + 16; i += 2) R(g, i, 14, 1, T - 28, '#3a3e44'); }
    noise(g, rnd, 1, 1, L - 2, T - 2, ['#5a3420', '#4a3a18', dark], 0.06);
  }

  function stampBlood(x, y, r) { stampBloodArt(wctx, Math.round(x * A), Math.round(y * A), Math.max(2, Math.round(r * A))); }
  // final frame of a death animation, baked into the ground
  function stampCorpse(d) {
    stampBlood(d.x, d.y, d.k === 2 ? 40 : d.type === 'p' ? 30 : 26);
    const spr = d.type === 'p' ? ZSprites.survivor(d.a, 8, d.tint, '', { fall: 4 }) : ZSprites.zombie(d.a, { kind: d.k, fall: 4 });
    ZSprites.draw(wctx, spr, Math.round(d.x * A) - ZSprites.SIZE / 2, Math.round(d.y * A) - ZSprites.SIZE / 2);
  }
  function stampScorch(x, y, r) {
    const cx = ap(x), cy = ap(y), R2 = Math.max(3, Math.round(r * A));
    for (let i = 0; i < R2 * R2 * 2.2; i++) {
      const aa = Math.random() * 6.28, d = Math.pow(Math.random(), 0.7) * R2;
      wctx.fillStyle = d < R2 * 0.6 ? 'rgba(8,8,8,0.7)' : 'rgba(20,16,14,0.45)';
      wctx.fillRect(Math.round(cx + Math.cos(aa) * d), Math.round(cy + Math.sin(aa) * d), 1, 1);
    }
  }
  function stampDebris(x, y) {
    for (let i = 0; i < 16; i++) { wctx.fillStyle = Math.random() < 0.5 ? '#5a3e26' : '#7a5a3a'; wctx.fillRect(ap(x) + Math.round((Math.random() - 0.5) * 22), ap(y) + Math.round((Math.random() - 0.5) * 22), 1 + (Math.random() < 0.4), 1); }
  }
  // green acid puddle (spitter globs, bloater goo)
  function stampAcid(x, y, r) {
    const cx = ap(x), cy = ap(y), R2 = Math.max(2, Math.round(r * A));
    for (let i = 0; i < R2 * R2 * 1.6; i++) {
      const aa = Math.random() * 6.28, d = Math.sqrt(Math.random()) * R2;
      const px = Math.round(cx + Math.cos(aa) * d), py = Math.round(cy + Math.sin(aa) * d * 0.85);
      wctx.fillStyle = d > R2 * 0.7 ? 'rgba(60,96,18,0.55)' : Math.random() < 0.3 ? 'rgba(150,210,60,0.6)' : 'rgba(92,140,30,0.6)';
      wctx.fillRect(px, py, 1, 1);
    }
  }

  // ============================================================ sessions
  // Both expose: myId, me {x,y,px,py}, tick(input), predictsShots
  class LocalSession {
    constructor(name) {
      this.myId = 1; this.local = true; this.predictsShots = false; this.paused = false;
      const flags = myFlags();
      this.game = new ZSim.Game({ flags, level: myLevel(), seed: flags & ZSim.FLAGS.RANDOM ? 1 + Math.floor(Math.random() * 2147483646) : ZSim.DEFAULT_SEED });
      // round statistics → localStorage + stats server (stats.html)
      this.stats = window.ZStats ? ZStats.attach(this.game, { host: 'solo', build: ZStats.build(), onDone: ZStats.send }) : null;
      const p = this.game.addPlayer(1, name, 0);
      this.me = { x: p.x, y: p.y, px: p.x, py: p.y };
      applySnapshot(this.game.snapshot(), this.myId, this.game.privateOf(this.myId));
    }
    tick(inp) {
      if (this.paused) return;
      this.game.pushInput(1, inp);
      this.game.step(C.TICK);
      const p = this.game.players.get(1);
      this.me.px = this.me.x; this.me.py = this.me.y; this.me.x = p.x; this.me.y = p.y;
      applySnapshot(this.game.snapshot(), this.myId, this.game.privateOf(this.myId));
    }
    leave() { if (this.stats) this.stats.finish('quit'); }
  }

  class NetSession {
    constructor(myId) {
      this.myId = myId; this.local = false; this.predictsShots = true;
      this.seq = 0; this.pending = []; this.me = null; this.fireCd = 0;
    }
    onSnap(s, priv) {
      applySnapshot(s, this.myId, priv);
      const sp = s.p.find((p) => p.id === this.myId);
      if (!sp) return;
      if (!this.me || sp.d || sp.dn || sp.ev || s.g.pz || sp.vs >= 0 || this.wasSeated) { this.me = { x: sp.x, y: sp.y, px: sp.x, py: sp.y, spd: sp.sp }; this.pending = []; this.wasSeated = sp.vs >= 0; return; }
      this.me.spd = sp.sp;
      // reconcile: server position at last acked input + replay of unacked inputs
      this.pending = this.pending.filter((i) => i.seq > sp.ack);
      const pos = { x: sp.x, y: sp.y, spd: sp.sp };
      // the server already moved us ahead for sp.ex inputs it hadn't received yet (lag compensation)
      this.pending.forEach((i, j) => { if (j >= (sp.ex || 0)) ZSim.movePlayer(pos, i.mx, i.my, C.TICK); });
      const err = Math.hypot(pos.x - this.me.x, pos.y - this.me.y);
      if (err > 80) { this.me.x = this.me.px = pos.x; this.me.y = this.me.py = pos.y; }
      else if (err > 0.5) { this.me.x = lerp(this.me.x, pos.x, 0.35); this.me.y = lerp(this.me.y, pos.y, 0.35); }
    }
    tick(inp) {
      if (!this.me) return;
      inp.seq = ++this.seq;
      net.send(Object.assign({ t: 'in' }, inp, { fire: inp.fire ? 1 : 0, reload: inp.reload ? 1 : 0, use: inp.use ? 1 : 0, wpn: inp.wpn ? 1 : 0 }));
      const sp = snap && snap.p.find((p) => p.id === this.myId);
      this.me.px = this.me.x; this.me.py = this.me.y;
      if (sp && (sp.d || sp.dn || sp.vs === 0 || snap.g.pz)) return; // the driver doesn't shoot
      if (!(sp && sp.vs >= 0)) { // in a seat the truck moves you – nothing to predict
        this.pending.push({ seq: inp.seq, mx: inp.mx, my: inp.my });
        if (this.pending.length > 90) this.pending.shift();
        ZSim.movePlayer(this.me, inp.mx, inp.my, C.TICK);
      }
      // instant feedback for own shots (server stays authoritative for hits)
      this.fireCd -= C.TICK;
      if (inp.fire && this.fireCd <= 0 && sp && !sp.tr && ((sp.am > 0 && !sp.rl) || sp.wa >= 0)) {
        this.fireCd = sp.fc || C.FIRE_CD;
        const a = Math.hypot(inp.ax, inp.ay) > 0.15 ? Math.atan2(inp.ay, inp.ax) : (ents.p.get(this.myId) || {}).a || 0;
        const mpos = sp.vs >= 0 && truckE ? ZSim.seatPos(truckE, sp.vs) : this.me;
        if (sp.wa !== 2) muzzle(mpos.x + Math.cos(a) * 22, mpos.y + Math.sin(a) * 22, a);
        const pe = ents.p.get(this.myId); if (pe) pe.recoilT = 0.07;
        if (sp.wa >= 0) { Sfx.wshot(sp.wa, 0.8); if (sp.wa === 1) shake = Math.max(shake, 4); } else Sfx.shot(0.8);
      }
    }
    leave() { net.send({ t: 'leave' }); }
  }

  let session = null;
  // closing the tab mid-round: still record the round (solo and P2P host)
  window.addEventListener('pagehide', () => {
    if (session && session.stats) session.stats.finish('closed');
    const r = p2p.room;
    if (r && r.stats) r.stats.finish('closed');
  });
  let lastInput = { mx: 0, my: 0, ax: 0, ay: 0, fire: false };

  function startSession(s) {
    resetWorldState();
    session = s;
    if (s.me) { cam.x = s.me.x; cam.y = s.me.y; }
    $('#pause').classList.add('hidden');
    $('#btn-reload').classList.toggle('hidden', !isTouch);
    $('#btn-use').classList.toggle('hidden', !isTouch);
    $('#btn-end').style.display = s.local ? 'none' : '';
    hideResults();
    show('screen-game');
  }
  function endSession() {
    Sfx.rain(false); updateCards(null);
    endFlowReset();
    if (session) session.leave();
    session = null;
    sticks.L.id = sticks.R.id = null;
    hideResults();
  }

  // ---------------------------------------------------------- after the round: outro film → imposter vote → results
  // won: the helicopter flies off, then the short film; imposter rounds: everybody votes who it was
  let endEv = null, endTimers = [], voteState = null;
  function endFlowReset() {
    endTimers.forEach(clearTimeout); endTimers = []; endEv = null; voteState = null;
    if (window.ZOutro) ZOutro.stop();
    $('#vote').classList.add('hidden');
  }
  function endFlow(ev, myId) {
    endFlowReset();
    endEv = ev;
    $('#pause').classList.add('hidden'); cardsEl.classList.add('hidden');
    const imp = !!(snap && snap.g.im);
    const nest = ev.st === 3;
    const afterFilm = () => { if (endEv !== ev) return; if (imp && !nest) openVote(myId); else if (!ev.next) showResults(ev, myId); else banner = { title: 'NOTLANDUNG!', sub: 'Der Heli wird getroffen …', t: 4, red: 1 }; };
    if (ev.win && window.ZOutro && !nest) {
      const roster = ev.stats.map((p) => ({ id: p.id, n: p.n, c: C.COLORS[p.c] }));
      endTimers.push(setTimeout(() => ZOutro.play({ players: roster, twist: imp, sfx: Sfx }, afterFilm), 1200));
    } else endTimers.push(setTimeout(afterFilm, ev.win ? 2000 : 1500));
  }
  function openVote(myId) {
    voteState = { myId, pick: 0 };
    $('#vote').classList.remove('hidden');
    $('#vote-res').classList.add('hidden');
    $('#vote-pick').classList.remove('hidden');
    if (snap) updateVote(snap, myId, true);
  }
  function updateVote(s, myId, force) {
    if (!voteState || !s.g.po || !s.g.po.v) return;
    const po = s.g.po, v = po.v, name = (id) => (po.r.find((r) => r.id === id) || { n: '?' }).n, col = (id) => C.COLORS[(po.r.find((r) => r.id === id) || { c: 0 }).c];
    const key = JSON.stringify([v.n, v.l, !!v.r, voteState.pick]);
    if (key === voteState.key && !force) return;
    voteState.key = key;
    const amImp = !!(session && session.isImp);
    if (!v.r) {
      $('#vote-hint').textContent = amImp ? 'Du warst der Imposter – stimm unauffällig ab.' : 'Einer von euch hat sabotiert. Wer war es?';
      $('#vote-list').innerHTML = po.r.filter((r) => r.id !== myId).map((r) => `<li><button class="btn vote-btn${voteState.pick === r.id ? ' on' : ''}" data-id="${r.id}"><span class="swatch" style="color:${C.COLORS[r.c]}"></span>${esc(r.n)}</button></li>`).join('');
      $('#vote-status').textContent = `${v.n}/${po.r.length} abgestimmt · noch ${v.l} s` + (voteState.pick ? ' · deine Stimme: ' + name(voteState.pick) : '');
      return;
    }
    // the reveal
    if (!voteState.revealed) {
      voteState.revealed = true;
      $('#vote-pick').classList.add('hidden');
      const box = $('#vote-res'); box.classList.remove('hidden');
      $('#vote-who').innerHTML = `<span style="color:${col(v.r.imp)}">${esc(name(v.r.imp))}</span> war der Imposter`;
      const big = $('#vote-verdict'); big.textContent = v.r.caught ? 'GEFASST!' : 'ENTKOMMEN!'; big.classList.toggle('caught', !!v.r.caught);
      $('#vote-tally').innerHTML = po.r.map((r) => [r, (v.r.tally.find((t) => t[0] === r.id) || [0, 0])[1]]).sort((a, b) => b[1] - a[1])
        .map(([r, n]) => `<li${r.id === v.r.imp ? ' class="imp"' : ''}><span class="swatch" style="color:${C.COLORS[r.c]}"></span>${esc(r.n)}<span class="state">${'▮'.repeat(n) || '–'}</span></li>`).join('');
      Sfx.record(); vibrate([200, 100, 200]);
      endTimers.push(setTimeout(() => { $('#vote').classList.add('hidden'); if (endEv && !endEv.next) showResults(endEv, myId); else if (endEv) banner = { title: 'NOTLANDUNG!', sub: v.r.caught ? 'Der Imposter ist enttarnt – aber er verwandelt sich …' : 'Der Heli wird getroffen …', t: 4, red: 1 }; }, (ZSim.POST.REVEAL - 1) * 1000));
    }
  }
  $('#vote-list').addEventListener('click', (e) => {
    const b = e.target.closest('.vote-btn');
    if (!b || !voteState || voteState.revealed) return;
    voteState.pick = +b.dataset.id;
    if (session && session.local) session.game.castVote(session.myId, voteState.pick);
    else net.send({ t: 'vote', id: voteState.pick });
    vibrate(20); Sfx.click();
    if (snap) updateVote(snap, voteState.myId, true);
  });

  // ---------------------------------------------------------- results after being overrun
  const fmtTime = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  let resultsTimer = null;
  function hideResults() { $('#results').classList.add('hidden'); clearInterval(resultsTimer); }
  function showResults(ev, myId) {
    const extra = Math.max(0, ev.time - C.ROUND);
    const nest = ev.st === 3, meTr = nest && ev.tr && ev.tr === myId;
    const trWin = (ev.stats.find((p) => p.id === ev.tw) || {}).n;
    const myWin = meTr ? !ev.win : !!ev.win;
    $('#res-title').textContent = nest ? (meTr ? (myWin ? 'Verrat gelungen!' : 'Die Mutter fiel') : ev.win ? 'LEGENDE!' : 'Im Nest gefallen') : ev.win ? 'Gerettet!' : 'Überrannt';
    $('#res-title').classList.toggle('win', myWin);
    $('#res-time').textContent = nest ? `Gesamtzeit ${fmtTime(ev.time)}` : ev.win ? `Entkommen nach ${fmtTime(ev.time)}` : `Überlebt ${fmtTime(ev.time)}`;
    $('#res-sub').textContent = nest ? (meTr ? (myWin ? 'Die Überlebenden sind gefallen. Das Nest gehört dir.' : 'Sie haben die Mutter getötet – und dich mit ihr.')
      : ev.win ? 'Die Mutter ist tot. Das Nest ist ausgelöscht. Ihr seid Legenden.' : trWin ? `${trWin} – der Verräter – hat gewonnen.` : 'So nah dran. Die Mutter lebt.')
      : ev.win ? 'Der Heli bringt euch raus. Ihr habt es geschafft.'
      : ev.st === 1 ? 'Auf der Landstraße erwischt.' : ev.st === 2 ? 'Am Landeplatz überrannt – so knapp.'
      : extra ? `davon ${fmtTime(extra)} gegen die Horde` : 'Die Horde hat euch sofort erwischt.';
    const stats = ev.stats.slice().sort((a, b) => b.k - a.k);
    $('#res-list').innerHTML = stats.map((p) => `<li><span class="swatch" style="color:${C.COLORS[p.c]}"></span>${esc(p.n)}${p.id === myId ? ' <span class="crown" style="color:var(--mute)">(du)</span>' : ''}<span class="state ready">☠ ${p.k}</span><span class="state combo">x${p.b || 0}</span><span class="state">✝ ${p.d}</span></li>`).join('');
    // personal records (per device): beat one and the screen celebrates it
    const mine = ev.stats.find((p) => p.id === myId);
    let best = {}; try { best = JSON.parse(localStorage.getItem('zi-best') || '{}'); } catch (e) { /* fresh */ }
    const rows = mine ? [['k', 'Kills', mine.k, String], ['b', 'Beste Combo', mine.b || 0, (v) => 'x' + v], ['t', 'Überlebt', ev.time, fmtTime], ['l', 'Level', mine.l || 1, String]] : [];
    let newRec = 0;
    $('#res-best').innerHTML = rows.map(([key, label, v, f]) => {
      const old = best[key] || 0, rec = v > old && v > 0;
      if (rec) { best[key] = v; newRec++; }
      return `<li class="${rec ? 'rec' : ''}"><span>${label}</span><b>${f(v)}</b><i>${rec ? (old ? 'NEUER REKORD!' : 'ERSTER REKORD') : 'Rekord ' + f(old)}</i></li>`;
    }).join('');
    localStorage.setItem('zi-best', JSON.stringify(best));
    const again = $('#btn-again'), hint = $('#res-hint');
    if (session.local) {
      again.textContent = 'Nochmal'; again.style.display = ''; hint.textContent = '';
    } else {
      const isHost = room && room.host === net.id;
      again.textContent = 'Zur Lobby'; again.style.display = isHost ? '' : 'none';
      let left = Math.round(ZLobby.RESULTS_MS / 1000);
      const tick = () => { hint.textContent = `Zurück zur Lobby in ${left--} s…`; if (left < 0) clearInterval(resultsTimer); };
      clearInterval(resultsTimer); tick(); resultsTimer = setInterval(tick, 1000);
    }
    $('#pause').classList.add('hidden'); cardsEl.classList.add('hidden');
    setTimeout(() => { $('#results').classList.remove('hidden'); if (newRec || ev.win) setTimeout(() => Sfx.record(), 350); }, 250);
    vibrate([200, 100, 400]);
  }
  $('#btn-again').addEventListener('click', () => {
    if (session && session.local) startSession(new LocalSession(playerName()));
    else net.send({ t: 'end' });
  });
  $('#btn-res-menu').addEventListener('click', () => $('#btn-quit').click());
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
    backToMenu();
    if (!wasLocal) net.send({ t: 'leave' });
  });
  $('#btn-end').addEventListener('click', () => net.send({ t: 'end' }));

  // ============================================================ options menu
  // feature switches: stored per device; in a room the host's choice counts for everybody
  if (localStorage.getItem('zi-flags') != null && localStorage.getItem('zi-flags-v') !== '2') localStorage.setItem('zi-flags', String((+localStorage.getItem('zi-flags') >>> 0) | ZSim.FLAGS.ESCAPE));
  localStorage.setItem('zi-flags-v', '2');
  const myFlags = () => { const v = localStorage.getItem('zi-flags'); return v == null ? ZSim.DEFAULT_FLAGS : (+v >>> 0) & ZSim.ALL_FLAGS; };
  const myLevel = () => { const v = localStorage.getItem('zi-level'); return v != null && ZSim.LEVELS[+v] ? +v : ZSim.DEFAULT_LEVEL; };
  const gfx = { shadows: localStorage.getItem('zi-shadows') !== '0', glow: localStorage.getItem('zi-glow') !== '0' };
  const GFX = [
    { key: 'shadows', label: 'Gebäudeschatten', desc: 'Wände werfen Schatten in den Taschenlampen-Kegel (kostet Leistung)' },
    { key: 'glow', label: 'Glow', desc: 'Kräftigere Farben, Leuchten um Lichter, schwebende Glut (kostet etwas Leistung)' },
  ];
  let optsMode = 'menu';
  function openOpts(mode) { optsMode = mode; renderOpts(); show('screen-opts'); }
  function renderOpts() {
    const inRoom = optsMode === 'room' && room;
    const canEdit = !inRoom || room.host === net.id;
    const f = inRoom ? room.f : myFlags();
    $('#opts-hint').textContent = inRoom ? (canEdit ? 'Du bist Host – gilt für alle im Raum.' : 'Nur der Host kann das ändern.') : 'Gilt für Solo und Räume, die du erstellst.';
    const lv = inRoom ? (room.lv == null ? ZSim.DEFAULT_LEVEL : room.lv) : myLevel();
    $('#lvl-list').innerHTML = ZSim.LEVELS.map((o, i) => `<button data-lv="${i}" class="${i === lv ? 'on' : ''}" ${canEdit ? '' : 'disabled'}>${esc(o.name)}</button>`).join('');
    $('#lvl-desc').textContent = ZSim.LEVELS[lv].desc;
    $('#opt-list').innerHTML = ZSim.FLAG_LIST.map((o) => `<li data-bit="${o.bit}" class="${f & o.bit ? 'on' : ''} ${canEdit ? '' : 'locked'}"><span class="tg"></span><span class="lb"><b>${esc(o.label)}</b><small>${esc(o.desc)}</small></span></li>`).join('');
    $('#gfx-list').innerHTML = GFX.map((o) => `<li data-gfx="${o.key}" class="${gfx[o.key] ? 'on' : ''}"><span class="tg"></span><span class="lb"><b>${esc(o.label)}</b><small>${esc(o.desc)}</small></span></li>`).join('');
  }
  $('#opt-list').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-bit]');
    if (!li || li.classList.contains('locked')) return;
    const inRoom = optsMode === 'room' && room;
    const f = (inRoom ? room.f : myFlags()) ^ +li.dataset.bit;
    localStorage.setItem('zi-flags', String(f));
    if (inRoom) { room.f = f; net.send({ t: 'opts', f }); }
    renderOpts();
  });
  $('#lvl-list').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-lv]');
    if (!b || b.disabled) return;
    const lv = +b.dataset.lv;
    localStorage.setItem('zi-level', String(lv));
    if (optsMode === 'room' && room) { room.lv = lv; net.send({ t: 'opts', lv }); }
    renderOpts();
  });
  $('#gfx-list').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-gfx]');
    if (!li) return;
    gfx[li.dataset.gfx] = !gfx[li.dataset.gfx];
    localStorage.setItem('zi-' + li.dataset.gfx, gfx[li.dataset.gfx] ? '1' : '0');
    renderOpts();
  });
  $('#btn-opts').addEventListener('click', () => openOpts('menu'));
  $('#btn-solo-opts').addEventListener('click', () => openOpts('solo'));
  $('#btn-online-opts').addEventListener('click', () => openOpts('online'));
  $('#btn-room-opts').addEventListener('click', () => openOpts('room'));
  $('#btn-opts-back').addEventListener('click', () => show(optsMode === 'room' ? (room ? 'screen-room' : 'screen-online') : 'screen-' + optsMode));

  // ---------------------------------------------------------- title + main menu
  function pressStart() {
    if (curScreen !== 'screen-title') return;
    Sfx.init(); Sfx.record();
    show('screen-menu');
  }
  $('#screen-title').addEventListener('pointerdown', (e) => { e.preventDefault(); pressStart(); });
  $('#btn-go-solo').addEventListener('click', () => { Sfx.init(); show('screen-solo'); });
  $('#btn-go-online').addEventListener('click', () => { Sfx.init(); show('screen-online'); });
  $('#btn-menu-name').addEventListener('click', () => { show('screen-online'); nameInput.focus(); nameInput.select(); });
  document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => show('screen-menu')));
  const levelName = (lv) => (ZSim.LEVELS[lv] || ZSim.LEVELS[ZSim.DEFAULT_LEVEL]).name;
  function optsSummary(f, lv) {
    const off = ZSim.FLAG_LIST.filter((o) => o.bit !== ZSim.FLAGS.IMPOSTER && !(f & o.bit)).map((o) => o.label);
    return `Stufe: ${levelName(lv)} · ` + (off.length ? `Aus: ${off.join(', ')}` : 'Alle Features an');
  }

  // ============================================================ networking + lobby
  let room = null;
  const params = new URLSearchParams(location.search);
  const cleanName = (n) => String(n || '').trim().slice(0, 14) || 'Survivor';

  // Transport: 'ws' = dedicated server, 'p2p' = one player hosts in the browser (PeerJS), 'off' = solo only
  const net = {
    ws: null, id: null, ok: false, retry: 0, mode: 'off', rtt: 0, lastMsg: 0, rejoin: null, rejoinT: 0,
    connect() {
      // server: ?server=… (testing) > config.js > same host that served the page
      const custom = (params.get('server') || window.ZI_SERVER || '').trim()
        .replace(/^http(s?):\/\//, 'ws$1://').replace(/\/+$/, '');
      const staticHost = location.protocol === 'file:' || /github\.io$|claudeusercontent|claude\.ai/.test(location.hostname);
      const forceP2P = params.has('p2p') || params.has('peer');
      if (forceP2P || (!custom && staticHost)) return this.startP2P();
      let ws;
      try { ws = this.ws = new WebSocket(custom || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`); }
      catch (e) { return this.startP2P(); }
      this.mode = 'ws'; this.connT = performance.now();
      if (!this.rejoin) this.status('', 'verbinde…');
      // free hosting sleeps when idle – tell the player why it takes a moment
      clearTimeout(this.wakeT);
      this.wakeT = setTimeout(() => { if (ws.readyState === 0) this.status('', 'Server wacht auf… (bis 1 Min)'); }, 3500);
      ws.onopen = () => {
        clearTimeout(this.wakeT); this.everOpen = true; this.ok = true; this.retry = 0; this.lastMsg = performance.now(); this.pongOk = false;
        this.status('ok', 'Server');
        this.send({ t: 'name', name: playerName() });
        this.ping();
        // dropped mid-game or in a room: back into the same seat (the server matches our device id)
        if (this.rejoin) this.send({ t: 'join', code: this.rejoin, name: playerName(), cid: deviceId });
        else autoJoin();
      };
      ws.onclose = () => this.lost(ws);
      ws.onmessage = (m) => { this.lastMsg = performance.now(); this.onMessage(JSON.parse(m.data)); };
    },
    // connection gone (closed, or silent for too long): keep the game on screen and reconnect
    lost(ws) {
      if (ws !== this.ws) return;
      ws.onclose = ws.onmessage = ws.onopen = null;
      try { ws.close(); } catch (e) { /* ignore */ }
      this.ws = null;
      this.ok = false;
      clearTimeout(this.wakeT);
      if (room && this.everOpen) {
        if (!this.rejoin) { this.rejoin = room.code; this.rejoinT = performance.now(); toast('Verbindung weg – verbinde neu…'); }
        this.status('', 'verbinde neu…');
      } else this.status('off', 'offline – nur Solo');
      // give up on the old seat after 20 s
      if (this.rejoin && performance.now() - this.rejoinT > 20000) this.giveUp('Verbindung verloren');
      if (this.mode !== 'ws') return;
      // server never reachable (down / free quota used up) → play peer-to-peer instead
      if (!this.everOpen && this.retry >= 2 && window.Peer) return this.startP2P();
      setTimeout(() => this.connect(), this.rejoin ? 400 : Math.min(8000, 1000 * 2 ** this.retry++));
    },
    giveUp(msg) {
      this.rejoin = null;
      room = null;
      if (session && !session.local) { endSession(); show('screen-online'); }
      if (msg) toast(msg);
    },
    // heartbeat: the server drops silent connections after 15 s; we notice a dead one after 6 s
    ping() {
      if (this.mode === 'p2p') return p2p.send({ t: 'ping', c: Math.round(performance.now()) });
      const now = performance.now(), ws = this.ws;
      if (this.rejoin && now - this.rejoinT > 20000) this.giveUp('Verbindung verloren');
      if (!ws) return;
      // judge silence only once the server has answered a ping (an old server ignores pings outside a room)
      if (ws.readyState === 1 && this.pongOk && now - this.lastMsg > 6000) return this.lost(ws);
      if (ws.readyState === 0 && this.rejoin && now - this.connT > 6000) return this.lost(ws);
      if (ws.readyState === 1) this.send({ t: 'ping', c: Math.round(now) });
    },
    startP2P() {
      if (!window.Peer || !window.ZLobby) { this.mode = 'off'; return this.status('off', 'nur Solo'); }
      this.mode = 'p2p'; this.ok = true;
      this.status('ok', 'P2P · ohne Server');
      $('#online-sub').textContent = 'Mit Freunden · per Code';
      $('#room-list').innerHTML = '<li class="empty">Ohne Server keine Raumliste – erstell einen Raum oder nutz Code/Link vom Host.</li>';
      autoJoin();
    },
    send(msg) {
      if (this.mode === 'p2p') return p2p.send(msg);
      if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
    },
    status(cls, text) { const el = $('#net-status'); el.className = 'dot ' + cls; el.textContent = text; },
    // short label for the HUD: where the game runs and how fast the line is
    label() {
      const ms = this.rtt ? ` · ${Math.round(this.rtt)} ms` : '';
      if (this.mode === 'ws') return this.ok ? 'SERVER' + ms : 'VERBINDE NEU…';
      if (this.mode === 'p2p') return (p2p.room ? 'P2P · HOST' : 'P2P') + (p2p.room ? '' : ms);
      return '';
    },
    onMessage(m) {
      switch (m.t) {
        case 'hello': this.id = m.id; break;
        case 'rooms': renderRooms(m.list); break;
        case 'room':
          if (this.rejoin) { this.rejoin = null; if (session && !session.local && m.state === 'game') toast('Wieder verbunden'); }
          onRoom(m); break;
        case 'snap': if (session && !session.local) session.onSnap(m.s, m.me); break;
        case 'pong': this.pongOk = true; if (m.c != null) { const r = performance.now() - m.c; this.rtt = this.rtt ? this.rtt * 0.7 + r * 0.3 : r; } break;
        case 'error':
          if (this.rejoin && m.code === 'noroom') { this.giveUp('Raum gibt es nicht mehr'); break; }
          toast(m.msg); break;
      }
    },
  };

  // ---------------------------------------------------------- peer-to-peer (host runs the room in its browser)
  const P2P_PREFIX = 'zombimposter-v1-';
  const p2p = {
    peer: null, conn: null, room: null, local: null, nextId: 2,
    opts() {
      const q = params.get('peer'); // local signalling server for testing, e.g. ?peer=localhost:9000
      if (!q) return { debug: 0 };
      const [host, port] = q.split(':');
      return { host, port: +port || 9000, path: '/', secure: false, debug: 0 };
    },
    reset() {
      const peer = this.peer;
      if (this.room) this.room.stop();
      this.peer = this.conn = this.room = this.local = null;
      if (peer) try { peer.destroy(); } catch (e) { /* ignore */ }
    },
    fail(e) {
      const msgs = { 'peer-unavailable': 'Raum nicht gefunden', network: 'Keine Verbindung zum Vermittlungsdienst', 'server-error': 'Vermittlungsdienst nicht erreichbar', 'browser-incompatible': 'Browser unterstützt kein P2P' };
      toast(msgs[e && e.type] || 'Verbindung fehlgeschlagen');
      this.reset();
      room = null;
      if (!session) show('screen-online');
      net.status('ok', 'P2P · ohne Server');
    },
    host(attempt = 0) {
      this.reset();
      const code = ZLobby.makeCode();
      net.status('', 'öffne Raum…');
      const peer = (this.peer = new Peer(P2P_PREFIX + code, this.opts()));
      peer.on('open', () => {
        if (this.peer !== peer) return;
        net.status('ok', 'P2P · du bist Host');
        this.room = new ZLobby.Room(code, window.ZStats ? { onStats: ZStats.send, statsMeta: { host: 'p2p', build: ZStats.build() } } : {});
        this.local = { id: 1, name: playerName(), send: (m) => net.onMessage(m) };
        net.id = 1;
        this.room.join(this.local);
      });
      peer.on('connection', (conn) => {
        const m = { id: this.nextId++, name: 'Survivor', send: (msg) => { if (conn.open) conn.send(msg); }, kick: () => conn.close() };
        conn.on('open', () => m.send({ t: 'hello', id: m.id }));
        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object' || !this.room) return;
          if (msg.t === 'join') { m.name = cleanName(msg.name); if (typeof msg.cid === 'string') m.cid = msg.cid.slice(0, 40); if (!m.room) this.room.join(m); }
          else if (msg.t === 'leave') { this.room.leave(m); conn.close(); }
          else if (m.room) { if (msg.t === 'name') m.name = cleanName(msg.name); this.room.handle(m, msg); }
        });
        const drop = () => { if (this.room && m.room) this.room.drop(m); };
        conn.on('close', drop);
        conn.on('error', drop);
      });
      peer.on('disconnected', () => { if (this.peer === peer) try { peer.reconnect(); } catch (e) { /* open games keep running */ } });
      peer.on('error', (e) => {
        if (this.peer !== peer) return;
        if (e.type === 'unavailable-id' && attempt < 3) return this.host(attempt + 1);
        if (this.room && e.type === 'peer-unavailable') return;
        this.fail(e);
      });
    },
    join(code) {
      this.reset();
      net.status('', `suche Raum ${code}…`);
      const peer = (this.peer = new Peer(undefined, this.opts()));
      peer.on('open', () => {
        if (this.peer !== peer) return;
        const conn = (this.conn = peer.connect(P2P_PREFIX + code, { serialization: 'json', reliable: true }));
        const timer = setTimeout(() => { if (!conn.open && this.conn === conn) this.fail({ type: 'peer-unavailable' }); }, 15000);
        conn.on('open', () => { clearTimeout(timer); net.status('ok', 'P2P · verbunden'); conn.send({ t: 'join', name: playerName(), cid: deviceId }); });
        conn.on('data', (m) => net.onMessage(m));
        conn.on('close', () => {
          if (this.conn !== conn) return; // we left on purpose
          this.reset();
          if (session && !session.local) endSession();
          room = null;
          show('screen-online');
          toast('Host hat den Raum geschlossen');
          net.status('ok', 'P2P · ohne Server');
        });
      });
      peer.on('error', (e) => { if (this.peer === peer) this.fail(e); });
    },
    send(msg) {
      if (this.room && this.local) { // we are the host: handle locally
        if (msg.t === 'leave') { this.reset(); net.status('ok', 'P2P · ohne Server'); return; }
        if (msg.t === 'name') this.local.name = cleanName(msg.name);
        this.room.handle(this.local, msg);
        return;
      }
      if (this.conn && this.conn.open) {
        this.conn.send(msg);
        if (msg.t === 'leave') { this.conn = null; setTimeout(() => { if (!this.conn) this.reset(); net.status('ok', 'P2P · ohne Server'); }, 150); }
      }
    },
  };

  function renderRooms(list) {
    const ul = $('#room-list');
    const open = list.filter((r) => r.state !== 'game' && r.n < r.max).length;
    $('#online-sub').textContent = list.length ? `${list.length} Raum${list.length > 1 ? 'e' : ''} online · ${open} offen` : 'Mit Freunden · Raum erstellen';
    $('#room-count').textContent = list.length ? String(list.length) : '';
    if (!list.length) { ul.innerHTML = '<li class="empty">Noch keine Räume – erstell einen.</li>'; return; }
    ul.innerHTML = list.map((r) => `<li data-code="${esc(r.code)}"><b>${esc(r.code)}</b><span>${esc(r.host)}</span><span class="meta">${r.n}/${r.max} · ${r.lv != null ? esc(levelName(r.lv)) + ' · ' : ''}${r.state === 'game' ? 'läuft' : 'Lobby'}</span></li>`).join('');
  }
  $('#room-list').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-code]');
    if (li) joinCode(li.dataset.code);
  });

  const optsSent = new Set();
  function onRoom(m) {
    room = m;
    if (curScreen === 'screen-title') menuScreen = 'screen-online';
    const me = m.players.find((p) => p.id === net.id);
    if (m.state === 'game') {
      // (re)joined as a new player (old seat already gone): restart the view with the new id
      if (session && !session.local && session.myId !== net.id) endSession();
      if (!session || session.local) startSession(new NetSession(net.id));
      return;
    }
    if (session && !session.local) { endSession(); toast('Zurück in der Lobby'); }
    const isHost0 = m.host === net.id;
    // a new room takes over the host's saved options once
    if (isHost0 && !optsSent.has(m.code)) {
      optsSent.add(m.code);
      if (m.f !== myFlags() || m.lv !== myLevel()) { net.send({ t: 'opts', f: myFlags(), lv: myLevel() }); m.f = myFlags(); m.lv = myLevel(); }
    }
    $('#room-opts').textContent = optsSummary(m.f == null ? ZSim.DEFAULT_FLAGS : m.f, m.lv);
    if ($('#screen-opts').classList.contains('active') && optsMode === 'room') renderOpts();
    else if (!session) show('screen-room');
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
    if (isHost && net.mode === 'p2p') $('#room-hint').textContent += ' Du bist Host: lass das Spiel offen und im Vordergrund.';
    $('#room-hint').textContent += net.mode === 'ws' ? ' · Läuft auf dem Server.' : net.mode === 'p2p' ? ' · Läuft P2P (ohne Server).' : '';
    // imposter mode: switched on/off right here before the round (host only), everybody sees the state
    const imp = !!((m.f == null ? ZSim.DEFAULT_FLAGS : m.f) & ZSim.FLAGS.IMPOSTER), ib = $('#btn-imposter');
    ib.classList.toggle('on', imp);
    ib.disabled = !isHost;
    ib.textContent = `🕵 Imposter: ${imp ? 'AN' : 'AUS'}` + (imp && m.players.length < ZSim.IMPOSTER_MIN ? ` (ab ${ZSim.IMPOSTER_MIN} Spielern)` : '');
  }
  $('#btn-imposter').addEventListener('click', () => {
    if (!room || room.host !== net.id || room.state !== 'lobby') return;
    const f = (room.f == null ? myFlags() : room.f) ^ ZSim.FLAGS.IMPOSTER;
    localStorage.setItem('zi-flags', String(f));
    room.f = f; net.send({ t: 'opts', f });
    onRoom(room);
  });

  function joinCode(code) {
    code = String(code || '').toUpperCase().trim();
    if (code.length !== 4) return toast('Code hat 4 Zeichen');
    if (!net.ok) return toast('Keine Verbindung zum Server');
    Sfx.init();
    if (net.mode === 'p2p') return p2p.join(code);
    net.send({ t: 'join', code, name: playerName(), cid: deviceId });
  }
  function autoJoin() {
    const code = new URLSearchParams(location.search).get('r');
    if (code && !room) {
      joinCode(code);
      params.delete('r');
      history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : ''));
    }
  }

  $('#btn-create').addEventListener('click', () => {
    if (!net.ok) return toast('Server offline – probier „Solo testen“');
    Sfx.init();
    localStorage.setItem('zi-name', nameInput.value.trim());
    if (net.mode === 'p2p') return p2p.host();
    net.send({ t: 'create', name: playerName(), cid: deviceId });
  });
  $('#btn-join').addEventListener('click', () => joinCode($('#in-code').value));
  $('#in-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinCode(e.target.value); });
  $('#btn-solo').addEventListener('click', () => { Sfx.init(); localStorage.setItem('zi-name', nameInput.value.trim()); startSession(new LocalSession(playerName())); });
  $('#btn-ready').addEventListener('click', () => { const me = room && room.players.find((p) => p.id === net.id); net.send({ t: 'ready', v: !(me && me.ready) }); });
  $('#btn-start').addEventListener('click', () => { Sfx.init(); net.send({ t: 'start' }); });
  $('#btn-leave').addEventListener('click', () => { net.send({ t: 'leave' }); room = null; show('screen-online'); });
  $('#btn-code').addEventListener('click', async () => {
    if (!room) return;
    const url = `${location.origin}${location.pathname}?r=${room.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'ZOMBIMPOSTER', text: `Komm in meinen Raum: ${room.code}`, url });
      else { await navigator.clipboard.writeText(url); toast('Einladungslink kopiert'); }
    } catch (e) { /* cancelled */ }
  });

  // ============================================================ rendering (pixel pipeline)
  function worldToScreen(x, y) {
    return { x: (x - cam.x) * A * U + W / 2, y: (y - cam.y) * A * U + H / 2 };
  }
  function flicker(t, seed) {
    const v = Math.sin(t * 7.3 + seed) + Math.sin(t * 17.1 + seed * 3) + Math.sin(t * 2.1 + seed);
    return v > 1.6 ? 0.15 : v > 1.3 ? 0.6 : 1;
  }
  // radial gradient with hard steps → retro light bands
  const BANDS = [[0, 1], [0.34, 0.74], [0.58, 0.48], [0.8, 0.22]];
  function banded(g, x, y, r, a, col) {
    const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(1, r));
    for (let i = 0; i < BANDS.length; i++) {
      const [t, v] = BANDS[i], end = i + 1 < BANDS.length ? BANDS[i + 1][0] : 1;
      gr.addColorStop(t, `rgba(${col},${a * v})`);
      gr.addColorStop(end - 0.0001, `rgba(${col},${a * v})`);
    }
    gr.addColorStop(1, `rgba(${col},0)`);
    return gr;
  }

  // banded light pools as cached sprites: a gradient per light per frame was a big
  // share of the frame on phones; now each (radius, strength, colour) is rasterised once
  const glowCache = new Map();
  function glow(g, x, y, r, a, col) {
    r = r < 64 ? Math.max(1, Math.round(r)) : Math.round(r / 4) * 4;
    const vx = g === bctx ? oxi : 0, vy = g === bctx ? oyi : 0, vw = g === bctx ? BW + 2 : g.canvas.width, vh = g === bctx ? BH + 2 : g.canvas.height;
    if (x + r < vx || y + r < vy || x - r > vx + vw || y - r > vy + vh || a <= 0.004) return;
    const aq = Math.round(a * 48) / 48, key = r + '|' + aq + '|' + col;
    let c = glowCache.get(key);
    if (!c) {
      if (glowCache.size > 400) glowCache.clear();
      c = document.createElement('canvas'); c.width = c.height = r * 2;
      const cg = c.getContext('2d');
      cg.fillStyle = banded(cg, r, r, r, aq, col); cg.fillRect(0, 0, r * 2, r * 2);
      glowCache.set(key, c);
    }
    g.drawImage(c, Math.round(x - r), Math.round(y - r));
  }

  function myPos(alpha) {
    const m = session.me;
    return { x: lerp(m.px, m.x, alpha), y: lerp(m.py, m.y, alpha) };
  }
  function lastAim(e) {
    const a = Math.hypot(lastInput.ax, lastInput.ay) > 0.15 ? Math.atan2(lastInput.ay, lastInput.ax)
      : Math.hypot(lastInput.mx, lastInput.my) > 0.15 ? Math.atan2(lastInput.my, lastInput.mx) : e.a;
    return e.a + ZSim.angDiff(a, e.a) * 0.5;
  }
  // 8-frame walk cycle driven by distance travelled (no foot sliding), 2 idle frames driven by time
  function walkFrame(e, nx, ny, cycle, t, twitch) {
    const d = Math.hypot(nx - (e.lx ?? nx), ny - (e.ly ?? ny));
    e.lx = nx; e.ly = ny;
    if (e.ph == null) e.ph = Math.random();
    e.moveT = d > 0.3 ? 0.15 : Math.max(0, (e.moveT || 0) - 1 / 60);
    if (d < 40) e.walk = (e.walk || e.ph * cycle) + d; // ignore teleports (respawn)
    if (e.moveT > 0) return Math.floor((e.walk / cycle) * 8) % 8;
    const it = Math.floor(t * 1.4 + e.ph * 2);
    if (twitch && ZSprites.hash(it, Math.floor(e.ph * 1e4), 23) > 0.82) return 10 + (Math.floor(t * 8) % 2);
    return 8 + (it % 2);
  }

  let ox = 0, oy = 0, oxi = 0, oyi = 0;
  let viewIt = null, focusX = 0, focusY = 0;
  const doorShake = new Map();
  const ap = (v) => Math.round(v * A); // world → art pixel

  function render(dt, alpha) {
    ZSprites.tick(2.5); // sprite build budget for this frame (ms)
    if (hitStop > 0) { hitStop -= dt; dt *= 0.12; } // big moments: the world holds its breath for a few frames
    if (session) { const tod = curTod(); ambT -= dt; if (ambT <= 0) { ambT = tod === TODS.day ? 2 + Math.random() * 5 : 0.6 + Math.random() * 1.5; if (tod === TODS.day && MAP.weather === 'clear') Sfx.bird(); else if (tod === TODS.dusk && MAP.weather !== 'storm') Sfx.cricket(); } }
    Sfx.motor(truckE && truckE.ready && !truckE.stall && session ? 0.05 + 0.07 * Math.min(1, Math.abs(truckE.v) / 400) * Math.max(0.3, vol(truckE.x, truckE.y)) : 0, truckE ? Math.abs(truckE.v) : 0);
    gameTime += dt;
    const t = gameTime;
    const live = !!(session && session.me);
    const myId = live ? session.myId : null;
    const meData = live && snap ? snap.p.find((p) => p.id === myId) : null;
    const mp = live ? myPos(alpha) : null;

    if (live) {
      const k = 1 - Math.exp(-dt * 16);
      for (const [id, e] of ents.p) {
        if (id === myId) { e.x = mp.x; e.y = mp.y; e.a = lastAim(e); continue; }
        const [ax, ay] = aheadOf(e);
        e.x = lerp(e.x, ax, k); e.y = lerp(e.y, ay, k); e.a += ZSim.angDiff(e.ta, e.a) * k;
      }
      for (const z of ents.z.values()) { const [ax, ay] = aheadOf(z); z.x = lerp(z.x, ax, k); z.y = lerp(z.y, ay, k); z.a += ZSim.angDiff(z.ta, z.a) * k; z.hitT -= dt; z.atkT -= dt; }
      if (truckE) {
        truckE.x = lerp(truckE.x, truckE.tx, k); truckE.y = lerp(truckE.y, truckE.ty, k); truckE.a += ZSim.angDiff(truckE.ta, truckE.a) * k;
        for (const e of ents.p.values()) if (e.data && e.data.vs >= 0) { const sp = ZSim.seatPos(truckE, e.data.vs); e.x = sp.x; e.y = sp.y; if (e.data.vs === 0) e.a = truckE.a; }
        if (meData && meData.vs >= 0) { const sp = ZSim.seatPos(truckE, meData.vs); mp.x = sp.x; mp.y = sp.y; }
      }
      for (const e of ents.p.values()) { e.recoilT = (e.recoilT || 0) - dt; e.hurtT = (e.hurtT || 0) - dt; e.spawnT = (e.spawnT || 0) - dt; }
      let focus = ents.p.get(myId), fx = mp.x, fy = mp.y;
      if (truckE && meData && meData.vs >= 0) { fx += Math.cos(truckE.a) * truckE.v * 0.45; fy += Math.sin(truckE.a) * truckE.v * 0.45; }
      if (meData && meData.d) { // waiting or out of lives: watch a teammate
        const mate = [...ents.p.values()].find((e) => e.data && !e.data.d && !e.data.dn);
        if (mate) { focus = mate; fx = mate.x; fy = mate.y; }
      }
      focusX = fx; focusY = fy;
      let la = focus ? focus.a : 0, look = 60, ck = 1 - Math.exp(-dt * 6);
      const ph = snap && snap.g.st === 2 ? snap.g.ph : -1;
      if (heli && (ph === 4 || (meData && meData.ev) || (snap && snap.g.o && ph >= 3))) { // aboard: the camera rides along
        fx = heli[0]; fy = heli[1]; look = 0; ck = 1 - Math.exp(-dt * 2.2);
      } else if (heli && (ph === 2 || ph === 3)) { // landing: swing over so the helicopter is in the picture, keep me on screen
        const dx = heli[0] - fx, dy = heli[1] - fy, d = Math.hypot(dx, dy), lim = Math.min(BW, BH) / A * 0.3;
        const k2 = d > 1 ? Math.min(0.5, lim / d) : 0;
        fx += dx * k2; fy += dy * k2; look = 25; ck = 1 - Math.exp(-dt * 3);
      }
      if (bossCam && (bossCam.t -= dt) > 0) { fx = bossCam.x; fy = bossCam.y; look = 0; ck = 1 - Math.exp(-dt * 5); }
      cam.x = lerp(cam.x, fx + Math.cos(la) * look, ck); cam.y = lerp(cam.y, fy + Math.sin(la) * look, ck);
    } else {
      cam.x = 3000 + Math.sin(t * 0.03) * 2600; cam.y = 1700 + Math.sin(t * 0.05) * 60;
    }
    const viewW = BW / A, viewH = BH / A;
    cam.x = viewW > C.W ? C.W / 2 : clamp(cam.x, viewW / 2 - 30, C.W - viewW / 2 + 30);
    cam.y = viewH > C.H ? C.H / 2 : clamp(cam.y, viewH / 2 - 30, C.H - viewH / 2 + 30);
    shake = Math.max(0, shake - dt * 30);
    const sh = (Math.random() - 0.5) * shake * A;
    const sv = (Math.random() - 0.5) * shake * A;
    ox = cam.x * A - BW / 2 + sh; oy = cam.y * A - BH / 2 + sv;
    oxi = Math.floor(ox); oyi = Math.floor(oy);
    const B = bctx;
    B.imageSmoothingEnabled = false;

    // ---- ground + static world
    B.setTransform(1, 0, 0, 1, -oxi, -oyi);
    B.fillStyle = '#050608'; B.fillRect(oxi, oyi, BW + 2, BH + 2);
    const sx0 = Math.max(0, oxi), sy0 = Math.max(0, oyi);
    const sx1 = Math.min(world.width, oxi + BW + 2), sy1 = Math.min(world.height, oyi + BH + 2);
    if (sx1 > sx0 && sy1 > sy0) B.drawImage(world, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0, sy0, sx1 - sx0, sy1 - sy0);

    // ground particles (blood, shells)
    particles = particles.filter((p) => (p.life -= dt) > 0);
    for (const p of particles) {
      if (p.gib) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= 900 * dt;
        if (p.z <= 0) { p.life = 0; stampBlood(p.x, p.y, 3 + Math.random() * 3); continue; }
        B.fillStyle = 'rgba(0,0,0,0.4)'; B.fillRect(ap(p.x), ap(p.y), 2, 1);
        B.fillStyle = p.c; B.fillRect(ap(p.x), ap(p.y - p.z * 0.6), 2, 2);
        continue;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - dt * 6; p.vy *= 1 - dt * 6;
      if (p.glow) continue;
      B.fillStyle = p.c;
      const s = p.s > 2.5 ? 2 : 1;
      B.fillRect(ap(p.x), ap(p.y), s, s);
    }

    // burning barrels: chunky animated flames (12 fps)
    const ft = Math.floor(t * 12);
    for (const l of MAP.lights) if (l.kind === 'fire') {
      const fx = ap(l.x), fy = ap(l.y);
      for (let i = 0; i < 14; i++) {
        const h = ZSprites.hash(i, ft, 5), h2 = ZSprites.hash(i, ft, 9);
        const px = fx - 4 + Math.floor(h * 9), py = fy - Math.floor(h2 * 9) + 2;
        B.fillStyle = h2 > 0.66 ? '#ffe28a' : h2 > 0.33 ? '#ff9a2e' : '#d8411c';
        B.fillRect(px, py, 2, 2);
      }
      if (ZSprites.hash(ft, 1, 3) > 0.7) { B.fillStyle = '#ffcf6a'; B.fillRect(fx + Math.floor(ZSprites.hash(ft, 2, 3) * 8) - 4, fy - 9 - (ft % 4), 1, 1); }
    }

    drawProps(B, t, ft);
    // weapon crates: olive box, lid stripe in the colour of the gun inside, a blinking light
    for (const [, cx0, cy0, w] of crates) {
      const x = ap(cx0), y = ap(cy0), col = (ZSim.WEAPONS[w] || {}).col || '#ffd27a';
      B.fillStyle = 'rgba(0,0,0,0.45)'; B.fillRect(x - 7, y + 5, 15, 2);
      B.fillStyle = '#1c2010'; B.fillRect(x - 8, y - 6, 16, 12);
      B.fillStyle = '#4a5530'; B.fillRect(x - 7, y - 5, 14, 10);
      B.fillStyle = '#6b7848'; B.fillRect(x - 7, y - 5, 14, 3);
      B.fillStyle = '#2a301a'; B.fillRect(x - 1, y - 2, 2, 7);
      B.fillStyle = col; B.fillRect(x - 6, y, 4, 2); B.fillRect(x + 3, y, 4, 2);
      if (Math.floor(t * 3 + cx0) % 3 === 0) { B.fillStyle = '#ffffff'; B.fillRect(x + 5, y - 5, 1, 1); }
    }
    // extra lives: a bobbing pixel heart on a soft pad
    for (const [, kx, ky] of pickups) {
      const x = ap(kx), y = ap(ky) - Math.round(Math.abs(Math.sin(t * 3 + kx)) * 3);
      B.fillStyle = 'rgba(0,0,0,0.35)'; B.fillRect(ap(kx) - 4, ap(ky) + 4, 9, 2);
      for (let r = 0; r < HEART.length; r++) for (let c = 0; c < HEART[r].length; c++) if (HEART[r][c] === '#') {
        B.fillStyle = r === 0 || (r === 1 && c < 3) ? '#ff9db0' : '#ff3b5c'; B.fillRect(x - 3 + c, y - 3 + r, 1, 1);
      }
    }

    // entities
    const SZ = ZSprites.SIZE / 2;
    if (live) {
      const draw = [];
      for (const z of ents.z.values()) draw.push(['z', z]);
      for (const [id, e] of ents.p) if (e.data && !e.data.d && !e.data.ev) draw.push(['p', e, id]);
      // death animations: tip over, then get baked into the ground as a corpse
      dying = dying.filter((d) => {
        d.t += dt;
        if (d.t < d.dur) return true;
        d.x += Math.cos(d.va) * d.slide; d.y += Math.sin(d.va) * d.slide;
        stampCorpse(d);
        return false;
      });
      for (const d of dying) draw.push(['d', d]);
      draw.sort((a, b) => a[1].y - b[1].y);
      for (const [kind, e] of draw) {
        if (kind === 'd') continue;
        if (kind === 'z' && e.k === 7) { const w = ZSprites.SIZE * BOSS_S, sh = ZSprites.shadow(7); if (sh) B.drawImage(sh, Math.round(ap(e.x) - w / 2 + 5), Math.round(ap(e.y) - w / 2 + 7), w, w); continue; }
        ZSprites.draw(B, ZSprites.shadow(kind === 'z' ? e.k : 0), ap(e.x) - SZ + 2, ap(e.y) - SZ + 3);
      }
      for (const [kind, e] of draw) {
        let spr;
        if (kind === 'd') {
          const f = e.t / e.dur, step = Math.min(3, Math.floor(f * 4));
          const sl = e.slide * (1 - (1 - f) * (1 - f)); // eases out
          const x = e.x + Math.cos(e.va) * sl, y = e.y + Math.sin(e.va) * sl;
          spr = e.type === 'p' ? ZSprites.survivor(e.a, 8, e.tint, f < 0.2 ? 'hurt' : '', { fall: step }) : ZSprites.zombie(e.a, { kind: e.k, fall: step, variant: f < 0.15 ? 'flash' : '' });
          ZSprites.draw(B, spr, ap(x) - SZ, ap(y) - SZ);
        } else if (kind === 'z') {
          const fr = walkFrame(e, e.x, e.y, ZSprites.cycleOf(kind, e.k), t, true);
          // attack: 0.3s – wind-up (arms pulled back), then the strike lunges forward
          const atk = e.atkT > 0 ? (e.atkT > 0.15 ? 'a1' : 'a2') : '';
          let pose = atk || (e.hitT > 0 ? 'h' : '');
          let ox = 0, oy = 0;
          if (e.act === 2) { pose = 'p' + (Math.floor(t * 14) % 4); ox = (Math.random() - 0.5) * 2.5; oy = (Math.random() - 0.5) * 2.5; }
          const lying = e.k === 3 && e.s === 0 && !pose; // crawlers play dead
          if (lying) pose = 'lie';
          const lunge = atk === 'a2' ? Math.sin(((0.15 - e.atkT) / 0.15) * Math.PI) * (e.k === 2 ? 5 : 8) : atk === 'a1' ? -2 : e.hitT > 0 ? -2 : 0;
          if (e.k === 7) { // the mother: drawn big; trembles while winding up
            const act = e.act === 4 || e.act === 5 ? 0 : e.act, wind = e.act === 4 || e.act === 5;
            spr = ZSprites.zombie(e.a, { frame: e.act === 3 ? Math.floor(t * 16) % 2 : fr, chase: true, variant: e.hitT > 0.2 ? 'flash' : '', kind: 7, pose: wind ? 'a1' : pose, act });
            const w = ZSprites.SIZE * BOSS_S, jx = wind || e.act === 3 ? (Math.random() - 0.5) * 4 : 0, jy = wind || e.act === 3 ? (Math.random() - 0.5) * 4 : 0;
            if (spr) B.drawImage(spr, Math.round(ap(e.x + Math.cos(e.a) * lunge * 2) - w / 2 + jx), Math.round(ap(e.y + Math.sin(e.a) * lunge * 2) - w / 2 + jy), w, w);
            continue;
          }
          spr = ZSprites.zombie(e.a, { frame: e.act === 3 ? Math.floor(t * 16) % 2 : fr, chase: e.s === 1, variant: e.hitT > 0.17 ? 'flash' : lying ? 'dead' : '', kind: e.k, pose, act: e.act });
          ZSprites.draw(B, spr, ap(e.x + Math.cos(e.a) * lunge + ox) - SZ, ap(e.y + Math.sin(e.a) * lunge + oy) - SZ);
        } else {
          if (e.data.dn) { // down: lying in a pool, blinking help ring + bleed-out / revive arcs
            const x = ap(e.x), y = ap(e.y), tint = C.COLORS[e.data.c] || '#ffffff';
            ZSprites.draw(B, ZSprites.survivor(e.a, 8, tint, '', { fall: 3 }), x - SZ, y - SZ);
            const left = e.data.dn / (ZSim.LEVELS[snap.g.lv] || ZSim.LEVELS[ZSim.DEFAULT_LEVEL]).bleed;
            B.fillStyle = Math.floor(t * 3) % 2 ? '#ff3b3b' : '#7a1a1a';
            for (let i = 0; i < 24; i++) { if (i / 24 > left) break; const a = -Math.PI / 2 + (i / 24) * Math.PI * 2; B.fillRect(Math.round(x + Math.cos(a) * 15) - 1, Math.round(y + Math.sin(a) * 15) - 1, 2, 2); }
            if (e.data.rv) { B.fillStyle = '#5dff9b'; for (let i = 0; i < 24 * e.data.rv; i++) { const a = -Math.PI / 2 + (i / 24) * Math.PI * 2; B.fillRect(Math.round(x + Math.cos(a) * 19) - 1, Math.round(y + Math.sin(a) * 19) - 1, 2, 2); } }
            continue;
          }
          if (e.data.inv && Math.floor(t * 10) % 2) continue;
          const fr = walkFrame(e, e.x, e.y, ZSprites.cycleOf(kind, e.k), t);
          const reload = e.data.rl ? 1 + (Math.floor(t * 3) % 2) : 0;
          if (e.data.vs === 0) continue; // the driver sits under the cab roof
          if (e.data.tr) { // the traitor: a pale mutant in a black hood, red aura
            const x = ap(e.x), y = ap(e.y), pu = 0.5 + 0.5 * Math.sin(t * 6);
            pellipse(B, x, y + 4, 13 + pu * 2, 7 + pu, `rgba(255,40,40,${0.25 + 0.2 * pu})`);
            spr = ZSprites.zombie(e.a, { frame: fr, chase: true, variant: e.hurtT > 0 ? 'flash' : '', kind: 8 });
            if (spr) { const w = ZSprites.SIZE * 1.25; B.drawImage(spr, Math.round(x - w / 2), Math.round(y - w / 2), w, w); }
            continue;
          }
          spr = ZSprites.survivor(e.a, fr, C.COLORS[e.data.c] || '#ffffff', e.hurtT > 0 ? 'hurt' : '', { recoil: e.recoilT > 0, reload });
          ZSprites.draw(B, spr, ap(e.x) - SZ, ap(e.y) - SZ);
          if (e.data.ca >= 0) drawPartIcon(B, e.data.ca, ap(e.x), ap(e.y) - 15 - (Math.floor(t * 4) % 2));
        }
      }
    }

    // ---- roofs of walk-in buildings fade while you are inside; doors sit on top of the walls
    viewIt = live ? ZSim.interiorAt(focusX, focusY) : null;
    for (const it of MAP.interiors) {
      const target = it === viewIt ? 0 : 1, a0 = roofA.has(it.id) ? roofA.get(it.id) : target;
      const a1 = a0 + (target - a0) * Math.min(1, dt * 8);
      roofA.set(it.id, a1);
      if (a1 < 0.02 || !it.roof) continue;
      B.globalAlpha = a1;
      B.drawImage(it.roof, ap(it.x), ap(it.y));
      B.globalAlpha = 1;
    }
    drawDoors(B, dt);
    drawSmoke(B, dt, t);
    if (heli) { const al = (heli[5] || 0) / 100; pellipse(B, ap(heli[0]) + 30 + al * 90, ap(heli[1]) + 40 + al * 120, 22 * (1 - al * 0.4), 9 * (1 - al * 0.4), `rgba(0,0,0,${0.35 * (1 - al * 0.6)})`); }

    // ---- lighting: darkness with stepped light pools
    buildLight(t);
    B.setTransform(1, 0, 0, 1, 0, 0);
    B.drawImage(light, 0, 0);

    // ---- additive layer (warm glow, flashes, tracers)
    B.setTransform(1, 0, 0, 1, -oxi, -oyi);
    B.globalCompositeOperation = 'lighter';
    const fog = MAP.weather === 'fog' ? 0.8 : 1, tod = curTod();
    for (const l of MAP.lights) {
      if (l.kind !== 'fire' && (!tod.lamps || !ZSim.lampOn(MAP, l))) continue;
      const f = l.kind === 'fire' ? 0.85 + (ft % 3) * 0.06 : l.flicker ? flicker(t, l.x) : 1;
      const r = l.r * A * 0.85 * fog;
      glow(B, ap(l.x), ap(l.y), r, (l.kind === 'fire' ? 0.2 * f : 0.09 * f) * tod.glow, l.kind === 'fire' ? '255,110,30' : l.green ? '120,255,170' : '255,190,110');
    }
    for (const [, kx, ky] of pickups) glow(B, ap(kx), ap(ky), 26, 0.35 + 0.15 * Math.sin(t * 4), '255,80,110');
    for (const [, kx, ky, w] of crates) { const c = (ZSim.WEAPONS[w] || {}).col || '#ffd27a'; glow(B, ap(kx), ap(ky) + 8, 14, 0.12 + 0.08 * Math.sin(t * 3 + kx), `${parseInt(c.slice(1, 3), 16)},${parseInt(c.slice(3, 5), 16)},${parseInt(c.slice(5, 7), 16)}`); }
    for (const [, k, ix, iy] of items) glow(B, ap(ix), ap(iy), 30, 0.4 + 0.2 * Math.sin(t * 5), k === 0 ? '255,210,90' : k === 1 ? '200,210,230' : '255,90,60');
    if (truckE && truckE.ready && !truckE.stall) { const c = Math.cos(truckE.a), sn = Math.sin(truckE.a); for (const v of [-17, 17]) glow(B, ap(truckE.x + c * 96 - sn * v), ap(truckE.y + sn * 96 + c * v), 10, 0.7, '255,240,200'); }
    if (truckE && truckE.ready && !truckE.parked) { const c = Math.cos(truckE.a), sn = Math.sin(truckE.a); for (const v of [-24, 24]) glow(B, ap(truckE.x - c * 96 - sn * v), ap(truckE.y - sn * 96 + c * v), 6, truckE.v < 0 ? 0.9 : 0.5, '255,40,30'); }
    for (const pf of pumpFires()) { const r = 120; glow(B, ap(pf.x), ap(pf.y), r, 0.22, '255,110,30'); }
    // alarm: hazard lights blink on the car
    for (const c of MAP.cars) if (c.alarmT > 0 && Math.floor(t * 4) % 2) {
      for (const [px, py] of [[c.x, c.y], [c.x + c.w, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h]]) { glow(B, ap(px), ap(py), 14, 0.6, '255,170,40'); B.fillStyle = '#ffd27a'; B.fillRect(ap(px) - 1, ap(py) - 1, 2, 2); }
    }
    // helicopter searchlight: a pale cone down to the beam spot
    if (heli) { const r = 70; glow(B, ap(heli[2]), ap(heli[3]), r, 0.25, '220,235,255'); }
    for (const f of flashes) {
      glow(B, ap(f.x), ap(f.y), 40, 0.5, '255,200,120');
    }
    const bt = (performance.now() - bulletsAt) / 1000;
    for (const b of bullets) {
      const bx = (b.x + b.vx * bt) * A, by = (b.y + b.vy * bt) * A, sp = Math.hypot(b.vx, b.vy) || 1, dx = b.vx / sp, dy = b.vy / sp;
      for (let i = 0; i < 6; i++) {
        B.fillStyle = i === 0 ? '#fff6cf' : i < 3 ? 'rgba(255,200,90,0.85)' : 'rgba(255,160,60,0.4)';
        B.fillRect(Math.round(bx - dx * i), Math.round(by - dy * i), 1, 1);
      }
    }
    for (const p of particles) if (p.glow) {
      if (p.flame) { const k = p.life / p.max, r = Math.max(1, Math.round((1 - k) * 4 + 1)); glow(B, ap(p.x), ap(p.y), 6 + r * 2, 0.25 * k, '255,140,40'); B.fillStyle = k > 0.6 ? '#fff4b0' : k > 0.3 ? p.c : '#a8301a'; B.fillRect(ap(p.x) - (r >> 1), ap(p.y) - (r >> 1), r, r); continue; }
      B.fillStyle = p.c; B.fillRect(ap(p.x), ap(p.y), p.s > 1.8 ? 2 : 1, p.s > 1.8 ? 2 : 1);
    }
    // burning zombies: licking flames and a warm glow
    for (const z of ents.z.values()) if (z.burn) {
      glow(B, ap(z.x), ap(z.y), 16, 0.35, '255,120,30');
      if (Math.random() < dt * 30) particles.push({ x: z.x + (Math.random() - 0.5) * 18, y: z.y + (Math.random() - 0.5) * 14, vx: (Math.random() - 0.5) * 20, vy: -60 - Math.random() * 60, life: 0.35, max: 0.35, c: '#ffb347', s: 2.6, glow: 1, flame: 1 });
    }
    // railgun beams and tesla arcs
    beams = beams.filter((b) => (b.t += dt) < b.dur);
    for (const b of beams) {
      const k = 1 - b.t / b.dur;
      if (b.k === 'rail') {
        const x1 = ap(b.x), y1 = ap(b.y), x2 = ap(b.x2), y2 = ap(b.y2);
        B.globalAlpha = k;
        B.strokeStyle = 'rgba(122,240,255,0.5)'; B.lineWidth = 5 * k + 1; B.beginPath(); B.moveTo(x1, y1); B.lineTo(x2, y2); B.stroke();
        B.strokeStyle = '#e8ffff'; B.lineWidth = 1.5; B.beginPath(); B.moveTo(x1, y1); B.lineTo(x2, y2); B.stroke();
        B.globalAlpha = 1;
        glow(B, x2, y2, 22, 0.5 * k, '122,240,255');
      } else {
        let r = b.seed;
        const jr = () => { r = (r * 9301 + 49297) % 233280; return r / 233280 - 0.5; };
        B.globalAlpha = Math.min(1, k * 1.5);
        for (const [lw, col] of [[3, 'rgba(184,138,255,0.55)'], [1, '#ffffff']]) {
          r = b.seed; B.strokeStyle = col; B.lineWidth = lw; B.beginPath();
          for (let i = 0; i < b.p.length - 1; i++) {
            const [ax, ay] = b.p[i], [bx, by] = b.p[i + 1];
            if (i === 0) B.moveTo(ap(ax), ap(ay));
            for (let s2 = 1; s2 <= 4; s2++) { const f = s2 / 4; B.lineTo(ap(ax + (bx - ax) * f) + (s2 < 4 ? jr() * 10 : 0), ap(ay + (by - ay) * f) + (s2 < 4 ? jr() * 10 : 0)); }
          }
          B.stroke();
        }
        B.globalAlpha = 1;
        for (const [x, y] of b.p.slice(1)) glow(B, ap(x), ap(y), 14, 0.5 * k, '184,138,255');
      }
    }
    // acid globs: wobbling green blobs with a dripping trail
    for (const sp of spits) {
      const [sx0, sy0, vx, vy, big] = sp, sx = (sx0 + vx * bt) * A, sy = (sy0 + vy * bt) * A, l = Math.hypot(vx, vy) || 1;
      if (big) { pcircle(B, Math.round(sx), Math.round(sy), 6, 'rgba(150,255,60,0.35)'); B.fillStyle = '#9be83a'; B.fillRect(Math.round(sx) - 2, Math.round(sy) - 2, 4, 4); }
      B.fillStyle = 'rgba(150,255,60,0.25)'; B.fillRect(Math.round(sx) - 3, Math.round(sy) - 3, 6, 6);
      for (let i = 1; i < 6; i++) { B.fillStyle = `rgba(120,220,40,${0.6 - i * 0.1})`; B.fillRect(Math.round(sx - (vx / l) * i * 2), Math.round(sy - (vy / l) * i * 2), 1, 1); }
      B.fillStyle = '#c8ff6a'; B.fillRect(Math.round(sx) - 1, Math.round(sy) - 1, 2 + (Math.floor(t * 20) % 2), 2);
    }
    booms = booms.filter((b) => (b.t += dt) < 0.5);
    for (const b of booms) {
      const r = Math.round((40 + b.t * 220) * A * 2), a = 0.7 * (1 - b.t / 0.5);
      glow(B, ap(b.x), ap(b.y), r, a, '255,170,70');
    }
    flashes = flashes.filter((f) => (f.t -= dt) > 0);
    for (const f of flashes) {
      const fx = f.x * A, fy = f.y * A, c = Math.cos(f.a), s = Math.sin(f.a);
      B.fillStyle = '#fff3c4'; B.fillRect(Math.round(fx) - 1, Math.round(fy) - 1, 2, 2);
      B.fillStyle = '#ffc95a';
      for (let i = 1; i < 6; i++) B.fillRect(Math.round(fx + c * i), Math.round(fy + s * i), 1, 1);
      for (const k of [-1, 1]) for (let i = 1; i < 3; i++) B.fillRect(Math.round(fx + c * i - s * i * k), Math.round(fy + s * i + c * i * k), 1, 1);
    }
    if (gfx.glow) drawMotes(B, t);
    B.globalCompositeOperation = 'source-over';

    drawHeli(B, t);
    drawWeather(B, dt, t);
    if (live) drawWorldOverlays(t, myId, meData, mp, dt);

    colorGrade(B, curTod());
    // vignette + damage, stepped
    B.setTransform(1, 0, 0, 1, 0, 0);
    if (gfx.glow) glowPass(B, t);
    const cx = BW / 2, cy = BH / 2, rr = Math.hypot(BW, BH) / 2, vk = curTod().vig;
    const gv = gfx.glow, vc = gv ? '2,14,22' : '0,0,0', vk2 = gv ? vk * 1.35 : vk;
    const vg = B.createRadialGradient(cx, cy, rr * (gv ? 0.45 : 0.55), cx, cy, rr);
    vg.addColorStop(0, `rgba(${vc},0)`); vg.addColorStop(0.5, `rgba(${vc},0)`); vg.addColorStop(0.5001, `rgba(${vc},${0.25 * vk2})`);
    vg.addColorStop(0.8, `rgba(${vc},${0.25 * vk2})`); vg.addColorStop(0.8001, `rgba(${vc},${0.5 * vk2})`); vg.addColorStop(1, `rgba(${vc},${0.55 * vk2})`);
    B.fillStyle = vg; B.fillRect(0, 0, BW + 2, BH + 2);
    hurtFx = Math.max(0, hurtFx - dt * 1.8);
    const lowHp = meData && !meData.d && meData.hp <= 30 ? 0.22 + (Math.floor(t * 4) % 2) * 0.1 : 0;
    const red = Math.max(hurtFx * 0.55, lowHp);
    if (red > 0) {
      const rg = B.createRadialGradient(cx, cy, rr * 0.4, cx, cy, rr);
      rg.addColorStop(0, 'rgba(150,0,0,0)'); rg.addColorStop(0.6, 'rgba(150,0,0,0)'); rg.addColorStop(0.6001, `rgba(150,0,0,${red * 0.6})`);
      rg.addColorStop(0.85, `rgba(150,0,0,${red * 0.6})`); rg.addColorStop(0.8501, `rgba(170,0,0,${red})`); rg.addColorStop(1, `rgba(170,0,0,${red})`);
      B.fillStyle = rg; B.fillRect(0, 0, BW + 2, BH + 2);
    }
    if (meData && meData.d) { B.fillStyle = 'rgba(70,0,0,0.5)'; B.fillRect(0, 0, BW + 2, BH + 2); }

    // ---- upscale to screen (sub-pixel scroll keeps the camera smooth)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buf, Math.round(-(ox - oxi) * S), Math.round(-(oy - oyi) * S), (BW + 2) * S, (BH + 2) * S);

    if (!live) return;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.imageSmoothingEnabled = false;
    drawNames(myId);
    drawOffscreenMates(myId);
    drawJuice(dt, mp, meData);
    drawObjectiveArrow(meData, t);
    drawHud(meData, t);
    if (usingTouch) drawSticks();
  }

  const pumpFires = () => MAP.barrels.filter((b) => b.big && b.gone).map((b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }));
  function flames(B, fx, fy, n, spread, ft, seed) {
    for (let i = 0; i < n; i++) {
      const h = ZSprites.hash(i, ft, seed), h2 = ZSprites.hash(i, ft, seed + 4);
      B.fillStyle = h2 > 0.66 ? '#ffe28a' : h2 > 0.33 ? '#ff9a2e' : '#d8411c';
      B.fillRect(fx - spread / 2 + Math.floor(h * spread), fy - Math.floor(h2 * spread) + 2, 2, 2);
    }
  }
  // things that change during the round: explosive barrels, pumps, generators
  // ---- the pickup: rusty orange, open bed; what's missing shows (open hood, a wheel on a jack, no cap)
  const truckSprites = new Map();
  function truckSprite(parts, ready, stall, dmg) {
    const key = `${parts}|${ready}|${stall}|${dmg}`;
    let c = truckSprites.get(key);
    if (c) return c;
    const L = Math.round(ZSim.ESC.L * A), T = Math.round(ZSim.ESC.W * A), P = 3;
    c = document.createElement('canvas'); c.width = L + 2 * P; c.height = T + 2 * P;
    const g = c.getContext('2d'); g.translate(P, P);
    const rnd = ZSim.mulberry32(5), body = '#8a4a22', dark = '#5e3016', light = '#b0642e';
    const has = (k) => parts[k] === '1';
    // wheels (front-left one missing until the tyre is in)
    for (const [wx, wy] of [[12, -2], [12, T - 4], [L - 26, -2], [L - 26, T - 4]]) {
      if (!has(1) && wx > L / 2 && wy < 0) { R(g, wx + 2, wy + 1, 8, 4, '#5a5c62'); continue; }
      R(g, wx, wy, 13, 6, '#0b0b0e'); R(g, wx + 1, wy + 1, 11, 4, '#222226');
    }
    R(g, 1, 0, L - 2, T, '#0b0b0e'); R(g, 0, 1, L, T - 2, '#0b0b0e');
    R(g, 1, 1, L - 2, T - 2, body);
    R(g, 1, 1, L - 2, 1, light); R(g, 1, T - 3, L - 2, 2, dark);
    // bed
    R(g, 4, 4, Math.round(L * 0.5), T - 8, '#2a1e16');
    for (let i = 8; i < Math.round(L * 0.5); i += 5) R(g, 4 + i, 5, 1, T - 10, '#3a2a1e');
    R(g, 1, 3, 3, T - 6, dark); // tailgate
    // cab
    const cx0 = Math.round(L * 0.53), cx1 = Math.round(L * 0.78);
    R(g, cx0, 3, cx1 - cx0, T - 6, '#0b0b0e'); R(g, cx0 + 1, 4, cx1 - cx0 - 2, T - 8, light);
    R(g, cx0 + 1, 4, 2, T - 8, '#16202b'); // rear window
    R(g, cx1 - 5, 4, 4, T - 8, '#16202b'); for (let i = 0; i < T - 10; i += 2) R(g, cx1 - 4 + (i >> 3), 5 + i, 1, 1, '#3a5068');
    R(g, cx0 + 6, 4, 1, T - 8, shade(body, 1.6));
    // hood: open (engine visible) until the battery is in
    if (!has(0)) { R(g, cx1 + 1, 2, L - cx1 - 3, T - 4, '#1a1a1e'); R(g, cx1 + 3, 6, 8, T - 12, '#3a3d44'); R(g, cx1 + 13, 9, 4, 5, '#55575e'); R(g, cx1 - 3, 0, 5, T, shade(body, 1.3)); }
    else { R(g, Math.round(L * 0.88), 4, 1, T - 8, dark); R(g, cx1 + 2, Math.round(T / 2), L - cx1 - 4, 1, dark); }
    // fuel cap: open + red until the canister is in
    R(g, Math.round(L * 0.25), T - 3, 4, 2, has(2) ? dark : '#ff3b3b');
    // lights
    R(g, L - 2, 4, 2, 5, ready ? '#fff4c8' : '#3a3a3a'); R(g, L - 2, T - 9, 2, 5, ready ? '#fff4c8' : '#3a3a3a');
    R(g, 0, 4, 1, 4, '#8a1a1a'); R(g, 0, T - 8, 1, 4, '#8a1a1a');
    // wear and damage
    noise(g, rnd, 1, 1, L - 2, T - 2, ['#5a3420', '#4a2a18', '#a8582a'], 0.06 + dmg * 0.08);
    if (dmg) for (let i = 0; i < dmg * 6; i++) R(g, 2 + rnd() * (L - 6), 2 + rnd() * (T - 6), 2 + rnd() * 3, 1 + rnd() * 2, '#2a1a10');
    truckSprites.set(key, c);
    return c;
  }
  function drawTruck(B, t) {
    if (!truckE) return;
    const dmg = truckE.hp < 30 ? 2 : truckE.hp < 65 ? 1 : 0;
    const spr = truckSprite(truckE.parts, truckE.ready ? 1 : 0, truckE.stall ? 1 : 0, dmg);
    const x = ap(truckE.x), y = ap(truckE.y), jit = truckE.ready && !truckE.stall && !truckE.parked ? (Math.floor(t * 30) % 2) * 0.5 : 0;
    B.save(); B.translate(x + 3, y + 4); B.rotate(truckE.a); B.fillStyle = 'rgba(0,0,0,0.45)'; B.fillRect(-spr.width / 2, -spr.height / 2, spr.width, spr.height); B.restore();
    B.save(); B.translate(x, y + jit); B.rotate(truckE.a); B.drawImage(spr, Math.round(-spr.width / 2), Math.round(-spr.height / 2)); B.restore();
    // exhaust when it runs, black smoke when it's hurt or dead
    const c = Math.cos(truckE.a), sn = Math.sin(truckE.a);
    if (truckE.ready && !truckE.parked && Math.random() < 0.35) smoke.push({ x: truckE.x - c * 98, y: truckE.y - sn * 98, vx: -c * 20 + (Math.random() - 0.5) * 10, vy: -sn * 20 - 10, life: 0.8, max: 0.8, r: 1 });
    if ((truckE.stall || truckE.hp < 30) && truckE.ready && Math.random() < 0.5) smoke.push({ x: truckE.x + c * 70, y: truckE.y + sn * 70, vx: (Math.random() - 0.5) * 20, vy: -30, life: 2, max: 2, r: 2.5 });
  }
  const PART_COL = ['#e8c35a', '#cfd2d8', '#ff5a3a'];
  const hexRgb = (h) => `${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)}`;
  function drawPartIcon(g, k, x, y) {
    x = Math.round(x); y = Math.round(y);
    if (k === 0) { // battery
      R(g, x - 5, y - 3, 11, 8, '#0b0b0e'); R(g, x - 4, y - 2, 9, 6, '#2a2c32'); R(g, x - 4, y - 2, 9, 1, '#55575e');
      R(g, x - 3, y - 5, 2, 2, '#c83a2a'); R(g, x + 2, y - 5, 2, 2, '#9a9ca2'); R(g, x - 2, y, 5, 2, '#e8c35a');
    } else if (k === 1) { // tyre
      pcircle(g, x, y, 6, '#0b0b0e'); pcircle(g, x, y, 5, '#2a2a2e'); pcircle(g, x, y, 2, '#8a8c92'); R(g, x - 4, y - 4, 2, 1, '#45454c');
    } else { // jerrycan
      R(g, x - 4, y - 4, 9, 10, '#0b0b0e'); R(g, x - 3, y - 3, 7, 8, '#c8321e'); R(g, x - 3, y - 3, 7, 1, '#ff6a4a');
      R(g, x + 2, y - 6, 2, 3, '#55575e'); R(g, x - 2, y - 1, 5, 1, '#8a1a10'); R(g, x - 2, y + 2, 5, 1, '#8a1a10');
    }
  }

  function drawProps(B, t, ft) {
    const vx0 = oxi / A - 60, vy0 = oyi / A - 60, vx1 = (oxi + BW) / A + 60, vy1 = (oyi + BH) / A + 60;
    const inView = (s) => s.x < vx1 && s.x + s.w > vx0 && s.y < vy1 && s.y + s.h > vy0;
    for (const s of MAP.barrels) {
      if (!inView(s)) continue;
      const x = ap(s.x), y = ap(s.y), w = Math.round(s.w * A), h = Math.round(s.h * A);
      if (s.gone) { if (s.big) flames(B, x + w / 2, y + h / 2, 22, 16, ft, 13); continue; }
      if (s.kind === 'pump') {
        R(B, x + 2, y + 3, w, h, 'rgba(0,0,0,0.5)');
        R(B, x, y, w, h, '#0b0b0e'); R(B, x + 1, y + 1, w - 2, h - 2, '#b8332a'); R(B, x + 1, y + 1, w - 2, 2, '#e05a48');
        R(B, x + 3, y + 5, w - 6, 6, '#1a2a3a'); R(B, x + 4, y + 6, 3, 2, '#7fd6ff');
        R(B, x + w - 3, y + h - 10, 2, 8, '#202024');
      } else {
        R(B, x + 1, y + 2, w, h, 'rgba(0,0,0,0.5)');
        pcircle(B, x + w / 2, y + h / 2, Math.round(w / 2), '#0b0b0e');
        pcircle(B, x + w / 2, y + h / 2, Math.round(w / 2) - 1, '#9b1e18');
        R(B, x + 2, y + h / 2 - 1, w - 4, 2, '#e8c35a');
        pcircle(B, x + w / 2 - 1, y + h / 2 - 2, 2, '#c8463a');
      }
    }
    for (const j of MAP.junk) {
      if (j.gone || !inView(j)) continue;
      const x = ap(j.x), y = ap(j.y), w = Math.round(j.w * A), h = Math.round(j.h * A), r2 = ZSim.mulberry32(j.id * 7 + 3);
      R(B, x + 2, y + 3, w, h, 'rgba(0,0,0,0.5)');
      R(B, x, y, w, h, '#0b0b0e'); R(B, x + 1, y + 1, w - 2, h - 2, '#3a2e24');
      for (let i = 0; i < 9; i++) { const k = r2(); R(B, x + 1 + r2() * (w - 6), y + 1 + r2() * (h - 6), 3 + r2() * 6, 2 + r2() * 3, k < 0.3 ? '#6b4a2e' : k < 0.55 ? '#55575e' : k < 0.75 ? '#1a1a1e' : '#8a6a44'); }
      for (let i = 0; i < 2; i++) pcircle(B, x + 3 + r2() * (w - 6), y + 3 + r2() * (h - 6), 2, '#151518');
    }
    for (const b of MAP.builds) {
      if (Math.abs(b.x - cam.x) > 1400 || Math.abs(b.y - cam.y) > 1000) continue;
      const x = ap(b.x), y = ap(b.y);
      if (!b.built) { // ghost of what can go here, blinking
        if (Math.floor(t * 2) % 2) continue;
        const s2 = b.s, bw = s2 ? Math.round(s2.w * A) : 10, bh = s2 ? Math.round(s2.h * A) : 10;
        B.fillStyle = 'rgba(155,227,58,0.55)';
        for (let i = 0; i < bw; i += 3) { B.fillRect(x - bw / 2 + i, y - bh / 2, 1, 1); B.fillRect(x - bw / 2 + i, y + bh / 2 - 1, 1, 1); }
        for (let i = 0; i < bh; i += 3) { B.fillRect(x - bw / 2, y - bh / 2 + i, 1, 1); B.fillRect(x + bw / 2 - 1, y - bh / 2 + i, 1, 1); }
        R(B, x - 1, y - 3, 2, 6, '#9be33a'); R(B, x - 3, y - 1, 6, 2, '#9be33a');
        continue;
      }
      if (b.kind === 'sand') {
        const s2 = b.s, sx = ap(s2.x), sy = ap(s2.y), sw = Math.round(s2.w * A), sh = Math.round(s2.h * A), horiz = sw >= sh;
        R(B, sx + 2, sy + 2, sw, sh, 'rgba(0,0,0,0.5)');
        for (let i = 0; i < (horiz ? sw : sh); i += 5) for (let k = 0; k < 2; k++) {
          const ex = horiz ? sx + i + (k ? 2 : 0) : sx + k * Math.round(sw / 2), ey = horiz ? sy + k * Math.round(sh / 2) : sy + i + (k ? 2 : 0);
          R(B, ex, ey, horiz ? 5 : Math.ceil(sw / 2), horiz ? Math.ceil(sh / 2) : 5, '#0b0b0e'); R(B, ex + 1, ey + 1, horiz ? 3 : Math.ceil(sw / 2) - 2, horiz ? Math.ceil(sh / 2) - 2 : 3, k ? '#8a7a52' : '#a8956a');
        }
      } else if (b.kind === 'mg') {
        pcircle(B, x + 2, y + 3, 9, 'rgba(0,0,0,0.5)'); pcircle(B, x, y, 9, '#0b0b0e'); pcircle(B, x, y, 8, '#4a5a3a'); pcircle(B, x, y, 4, '#2a3324');
        let ta = b.ta || 0, bd = 560;
        for (const z of ents.z.values()) { const dd = Math.hypot(z.x - b.x, z.y - b.y); if (dd < bd) { bd = dd; ta = Math.atan2(z.y - b.y, z.x - b.x); } }
        b.ta = (b.ta || 0) + ZSim.angDiff(ta, b.ta || 0) * 0.3;
        const c = Math.cos(b.ta), sn = Math.sin(b.ta);
        for (let i = 0; i < 13; i++) { B.fillStyle = i > 10 ? '#1a1a1e' : '#3a3d44'; B.fillRect(Math.round(x + c * i), Math.round(y + sn * i), 2, 2); }
      } else if (b.kind === 'light') {
        R(B, x - 4, y - 4, 9, 9, '#0b0b0e'); R(B, x - 3, y - 3, 7, 7, '#55575e'); R(B, x - 2, y - 2, 5, 5, '#fff4c8');
      }
    }
    drawTruck(B, t);
    for (const [, k, ix, iy] of items) {
      const bob = Math.round(Math.abs(Math.sin(t * 3 + ix)) * 3), col = PART_COL[k];
      const ph = (t * 0.8 + ix * 0.001) % 1, rr = Math.round(8 + ph * 22);
      B.globalAlpha = 0.85 * (1 - ph); B.strokeStyle = col; B.lineWidth = 1;
      B.beginPath(); B.ellipse(ap(ix) + 0.5, ap(iy) + 6.5, rr, Math.max(2, Math.round(rr * 0.45)), 0, 0, Math.PI * 2); B.stroke();
      B.globalAlpha = 0.22; B.fillStyle = col; B.fillRect(ap(ix) - 2, ap(iy) - 70, 5, 66); // beacon beam
      B.globalAlpha = 0.45; B.fillRect(ap(ix), ap(iy) - 70, 1, 66);
      B.globalAlpha = 1;
      glow(B, ap(ix), ap(iy), 9, 0.22 + 0.1 * Math.sin(t * 5), hexRgb(col));
      B.fillStyle = 'rgba(0,0,0,0.4)'; B.fillRect(ap(ix) - 5, ap(iy) + 5, 11, 2);
      drawPartIcon(B, k, ap(ix), ap(iy) - bob);
    }
    for (const g of MAP.gens) {
      if (!inView(g)) continue;
      const x = ap(g.x), y = ap(g.y), w = Math.round(g.w * A);
      const jig = g.on && Math.floor(t * 20) % 2 ? 1 : 0;
      R(B, x + w - 7 + jig, y + 4, 4, 4, '#0b0b0e');
      B.fillStyle = g.on ? (Math.floor(t * 3) % 2 ? '#5dff9b' : '#2fa04a') : '#a01818';
      B.fillRect(x + w - 6 + jig, y + 5, 2, 2);
      if (g.on && Math.random() < 0.15) smoke.push({ x: g.x + 6, y: g.y, vx: (Math.random() - 0.5) * 10, vy: -25, life: 1.2, max: 1.2, r: 1.5 });
    }
  }
  // doors: closed = wooden leaf, barricade = planks, open = leaf swung inwards, broken = splinters
  // entrances: an awning in the building's colours, a mat in front, the doorway itself readable
  const AWNING = { store: ['#6e1a16', '#9c968a'], pharmacy: ['#174e28', '#9c9c94'], police: ['#162a56', '#8e929e'], gas: ['#12305a', '#8e7a30'], house: ['#4a3220', '#5e4630'] };
  function drawDoors(B, dt) {
    for (const d of MAP.doors) {
      const x = ap(d.x), y = ap(d.y), w = Math.round(d.w * A), h = Math.round(d.h * A);
      let sh = doorShake.get(d.id) || 0;
      if (sh > 0) { doorShake.set(d.id, sh - dt); sh = Math.round((Math.random() - 0.5) * 2); } else sh = 0;
      const hz = d.horiz, it = d.base ? null : MAP.interiors[d.it];
      const inward = !it ? 1 : hz ? Math.sign(it.y + it.h / 2 - (d.y + d.h / 2)) : Math.sign(it.x + it.w / 2 - (d.x + d.w / 2));
      const inside = it && (roofA.get(it.id) ?? 1) < 0.5;
      if (it) { // outside: mat, awning with stripes and a scalloped edge, its shadow
        const col = AWNING[it.type] || ['#6a5a3a', '#c8b88a'], D = 9, out = -inward;
        if (hz) {
          const ay = out < 0 ? y - D : y + h, my = out < 0 ? ay - 5 : ay + D + 1;
          R(B, x + 6, my, w - 12, 4, '#3a2e22'); R(B, x + 7, my + 1, w - 14, 2, '#5a4632');
          R(B, x - 3, ay + 3, w + 8, D, 'rgba(0,0,0,0.35)');
          R(B, x - 4, ay, w + 8, D, '#0b0b0e');
          for (let i = 0; i < w + 6; i++) R(B, x - 3 + i, ay + 1, 1, D - 2, Math.floor(i / 4) % 2 ? col[1] : col[0]);
          const ey = out < 0 ? ay : ay + D - 1;
          for (let i = 0; i < w + 6; i += 2) R(B, x - 3 + i, ey, 1, 1, '#0b0b0e');
          R(B, x - 3, out < 0 ? ay + D - 2 : ay + 1, w + 6, 1, 'rgba(0,0,0,0.3)');
        } else {
          const ax = out < 0 ? x - D : x + w, mx = out < 0 ? ax - 5 : ax + D + 1;
          R(B, mx, y + 6, 4, h - 12, '#3a2e22'); R(B, mx + 1, y + 7, 2, h - 14, '#5a4632');
          R(B, ax + 2, y - 3, D, h + 8, 'rgba(0,0,0,0.35)');
          R(B, ax, y - 4, D, h + 8, '#0b0b0e');
          for (let i = 0; i < h + 6; i++) R(B, ax + 1, y - 3 + i, D - 2, 1, Math.floor(i / 4) % 2 ? col[1] : col[0]);
          const ex = out < 0 ? ax : ax + D - 1;
          for (let i = 0; i < h + 6; i += 2) R(B, ex, y - 3 + i, 1, 1, '#0b0b0e');
          R(B, out < 0 ? ax + D - 2 : ax + 1, y - 3, 1, h + 6, 'rgba(0,0,0,0.3)');
        }
      }
      // door frame (jambs) so the opening reads even when the roof is on
      R(B, x, y, w, h, '#0b0b0e');
      if (d.st === 0 || d.st === 3) { // open / smashed: a dark doorway with a worn threshold
        R(B, x + 2, y + 2, w - 4, h - 4, '#050507');
        hz ? R(B, x + 2, y + Math.floor(h / 2), w - 4, 1, '#2a2620') : R(B, x + Math.floor(w / 2), y + 2, 1, h - 4, '#2a2620');
        hz ? (R(B, x, y, 2, h, '#8a8478'), R(B, x + w - 2, y, 2, h, '#8a8478')) : (R(B, x, y, w, 2, '#8a8478'), R(B, x, y + h - 2, w, 2, '#8a8478'));
        if (d.st === 3) { for (let i = 0; i < 5; i++) R(B, x + ((i * 7) % Math.max(1, w)), y + ((i * 5) % Math.max(1, h)), 2, 1, '#5a3e26'); continue; }
        if (inside) { const L2 = (hz ? w : h) - 4; // the swung leaf, only seen from inside
          if (hz) R(B, x + 1, inward > 0 ? y + h : y - L2, 3, L2, '#5a3e26');
          else R(B, inward > 0 ? x + w : x - L2, y + 1, L2, 3, '#5a3e26');
        }
        continue;
      }
      R(B, x + sh, y + sh, w, h, '#0b0b0e');
      R(B, x + 1 + sh, y + 1 + sh, w - 2, h - 2, '#7a5432');
      if (hz) { R(B, x + 1 + sh, y + 1 + sh, w - 2, 1, '#a07a4c'); R(B, x + Math.round(w / 2) + sh, y + 1 + sh, 1, h - 2, '#4a3220'); R(B, x + Math.round(w / 2) + 3 + sh, y + Math.floor(h / 2) + sh, 2, 1, '#d8c070'); }
      else { R(B, x + 1 + sh, y + 1 + sh, 1, h - 2, '#a07a4c'); R(B, x + 1 + sh, y + Math.round(h / 2) + sh, w - 2, 1, '#4a3220'); R(B, x + Math.floor(w / 2) + sh, y + Math.round(h / 2) + 3 + sh, 1, 2, '#d8c070'); }
      hz ? (R(B, x, y, 2, h, '#8a8478'), R(B, x + w - 2, y, 2, h, '#8a8478')) : (R(B, x, y, w, 2, '#8a8478'), R(B, x, y + h - 2, w, 2, '#8a8478'));
      if (d.st === 2) { // planks nailed across
        for (let k = 0; k < 3; k++) {
          const off = Math.round(((k + 0.5) / 3) * (hz ? w : h));
          for (let i = -6; i <= 6; i++) hz ? R(B, x + off + Math.round(i * 0.5) + sh, y + Math.round(h / 2) + i + sh, 3, 1, k % 2 ? '#a88a5a' : '#8a6e44') : R(B, x + Math.round(w / 2) + i + sh, y + off + Math.round(i * 0.5) + sh, 1, 3, k % 2 ? '#a88a5a' : '#8a6e44');
        }
      }
    }
  }
  // smoke rising from burning wrecks, pump fires and running generators
  function drawSmoke(B, dt, t) {
    if (smoke.length < 220) {
      const cx = cam.x, cy = cam.y;
      const src = MAP.lights.filter((l) => l.wreck && Math.abs(l.x - cx) < 900 && Math.abs(l.y - cy) < 700).concat(pumpFires().filter((f) => Math.abs(f.x - cx) < 900 && Math.abs(f.y - cy) < 700));
      for (const f of src) if (Math.random() < dt * 10) smoke.push({ x: f.x + (Math.random() - 0.5) * 30, y: f.y + (Math.random() - 0.5) * 20, vx: 8 + Math.random() * 10, vy: -25 - Math.random() * 25, life: 3 + Math.random() * 2, max: 5, r: 2 + Math.random() * 3 });
    }
    smoke = smoke.filter((p) => (p.life -= dt) > 0);
    for (const p of smoke) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * 2.2;
      const k = p.life / p.max;
      B.fillStyle = `rgba(40,40,44,${0.35 * k})`;
      const r = Math.round(p.r);
      B.fillRect(ap(p.x) - r, ap(p.y) - r, r * 2, r * 2);
    }
  }
  // helicopter seen from above, rotor spinning
  function drawHeli(B, t) {
    if (!heli) return;
    const x = ap(heli[0]), y = ap(heli[1]), sc = (heli[4] ? 2.2 : 1) * (1 + (heli[5] || 0) / 100 * 0.9); // climbing: closer to the camera
    if (sc !== 1) { B.save(); B.translate(x, y); B.scale(sc, sc); B.translate(-x, -y); }
    R(B, x - 10, y - 5, 20, 10, '#0b0b0e'); R(B, x - 9, y - 4, 18, 8, '#2a3038'); R(B, x + 4, y - 3, 4, 6, '#3a5068');
    R(B, x - 24, y - 1, 14, 2, '#1a1e24'); R(B, x - 25, y - 4, 2, 8, '#1a1e24');
    const ra = t * 22;
    for (let k = 0; k < 2; k++) {
      const a = ra + k * Math.PI / 2, c = Math.cos(a), s2 = Math.sin(a);
      for (let i = -18; i <= 18; i += 1) B.fillRect(Math.round(x + c * i), Math.round(y + s2 * i), 1, 1);
    }
    B.fillStyle = Math.floor(t * 2) % 2 ? '#ff3a22' : '#401010'; B.fillRect(x - 25, y - 1, 2, 2);
    if (Math.floor(t * 1.5) % 2) { B.fillStyle = '#5dff9b'; B.fillRect(x + 9, y - 1, 1, 1); }
    if (sc !== 1) B.restore();
    // rotor thump
    heliRotor = (heliRotor || 0) - 1 / 60;
    if (heliRotor <= 0) { heliRotor = 0.11; Sfx.rotor(vol(heli[0], heli[1]) * 0.9 + 0.05); }
  }
  let heliRotor = 0, rainDrops = [];
  function startWeather() {
    rainDrops = [];
    Sfx.rain(MAP.weather === 'rain' || MAP.weather === 'storm', MAP.weather === 'storm');
  }
  // rain streaks + splashes, rolling fog, lightning flash – drawn over the lit scene
  function drawWeather(B, dt, t) {
    const wx = MAP.weather;
    lightning = Math.max(0, lightning - dt);
    if (wx === 'rain' || wx === 'storm') {
      const n = Math.round((BW * BH) / (wx === 'storm' ? 900 : 1500));
      while (rainDrops.length < n) rainDrops.push({ x: Math.random() * BW, y: Math.random() * BH, v: 0.7 + Math.random() * 0.6 });
      rainDrops.length = n;
      B.fillStyle = 'rgba(150,170,200,0.35)';
      B.beginPath();
      const wind = wx === 'storm' ? 0.45 : 0.2;
      for (const d of rainDrops) {
        d.y += dt * 420 * d.v; d.x += dt * 420 * d.v * wind;
        if (d.y > BH || d.x > BW + 4) { d.y = -6; d.x = Math.random() * (BW + 40) - 40; }
        const sx = oxi + Math.round(d.x), sy = oyi + Math.round(d.y);
        for (let i = 0; i < 4; i++) B.rect(sx - Math.round(i * wind), sy - i, 1, 1);
      }
      B.fill(); // one batched fill instead of hundreds of fillRects
      B.beginPath();
      B.fillStyle = 'rgba(170,190,220,0.5)';
      for (let i = 0; i < n / 12; i++) { const sx = oxi + Math.floor(Math.random() * BW), sy = oyi + Math.floor(Math.random() * BH); B.rect(sx - 1, sy, 1, 1); B.rect(sx + 1, sy, 1, 1); }
      B.fill();
    } else if (wx === 'fog') {
      // banks of fog anchored to the world (one per grid cell), they only sway in place
      const CELL = 80, M = 100;
      for (let cy = Math.floor((oyi - M) / CELL); cy <= Math.floor((oyi + BH + M) / CELL); cy++) {
        for (let cx = Math.floor((oxi - M) / CELL); cx <= Math.floor((oxi + BW + M) / CELL); cx++) {
          const h = ZSprites.hash(cx, cy, 71), h2 = ZSprites.hash(cx, cy, 72);
          const fx = Math.round((cx + h) * CELL + Math.sin(t * 0.15 + h * 6.28) * 12);
          const fy = Math.round((cy + h2) * CELL + Math.cos(t * 0.12 + h2 * 6.28) * 8);
          const r = 40 + Math.floor(ZSprites.hash(cx, cy, 73) * 5) * 14;
          glow(B, fx, fy, r, 0.16, '120,128,140');
        }
      }
    }
    if (lightning > 0.2) { B.fillStyle = `rgba(220,230,255,${(lightning - 0.2) * 2})`; B.fillRect(oxi, oyi, BW + 2, BH + 2); }
  }

  function drawWorldOverlays(t, myId, meData, mp, dt0) {
    const B = bctx;
    // glowing eyes of hunting zombies
    const hidden = (x, y) => { const it = MAP.interiors.length ? ZSim.interiorAt(x, y) : null; return it && it.roof && it !== viewIt && (roofA.get(it.id) || 0) > 0.5; };
    for (const z of ents.z.values()) {
      if (hidden(z.x, z.y)) continue;
      const c = Math.cos(z.a), s = Math.sin(z.a), sc = ZSprites.scaleOf(z.k) * (z.k === 7 ? BOSS_S : 1);
      const at = (u, v) => [Math.round(z.x * A + c * u * sc - s * v * sc), Math.round(z.y * A + s * u * sc + c * v * sc)];
      if (z.k === 7) {
        const blink = Math.floor(t * 12) % 2;
        if (z.act === 4) { // slam wind-up: the danger zone on the ground
          const R0 = ZSim.NEST.SLAM_R * A, n = 72;
          pcircle(B, ap(z.x), ap(z.y), Math.round(R0), `rgba(255,40,20,${blink ? 0.18 : 0.1})`);
          B.fillStyle = blink ? '#ff3b3b' : '#a01818';
          for (let i = 0; i < n; i++) { if (i % 2) continue; const aa = (i / n) * Math.PI * 2; B.fillRect(Math.round(ap(z.x) + Math.cos(aa) * R0) - 1, Math.round(ap(z.y) + Math.sin(aa) * R0) - 1, 2, 2); }
        } else if (z.act === 5) { // charge: the lane she's about to run down
          const L = 520, wd = 50;
          for (let d = 60; d < L; d += 14) for (const side of [-1, 1]) {
            const px = z.x + c * d - s * wd * side, py = z.y + s * d + c * wd * side;
            B.fillStyle = blink ? '#ff3b3b' : '#a01818'; B.fillRect(ap(px) - 1, ap(py) - 1, 2, 2);
          }
          for (let d = 80; d < L; d += 60) { const px = z.x + c * d, py = z.y + s * d; B.fillStyle = `rgba(255,60,40,${blink ? 0.7 : 0.35})`; B.fillRect(ap(px) - 2, ap(py) - 2, 4, 4); }
        } else if (z.act === 1) {
          const [gx, gy] = at(5, 0);
          pcircle(B, gx, gy, 16, `rgba(150,255,60,${blink ? 0.4 : 0.25})`);
        }
      }
      // telegraphs that have to read in the dark: spitter's glowing throat, bloater's blinking fuse
      if (z.act === 1 && z.k !== 7) {
        const [gx, gy] = at(5.3, -0.4);
        pcircle(B, gx, gy, 4, 'rgba(150,255,60,0.35)');
        B.fillStyle = Math.floor(t * 16) % 2 ? '#d8ff8a' : '#9be83a'; B.fillRect(gx - 1, gy - 1, 3, 3);
      } else if (z.act === 2 && Math.floor(t * 14) % 2) {
        const [gx, gy] = at(0, 0);
        pcircle(B, gx, gy, 11, 'rgba(255,60,30,0.22)');
        pcircle(B, gx, gy, 3, 'rgba(255,200,120,0.5)');
      }
      if (z.s !== 1) continue;
      const [eu, ev0, esp] = ZSprites.eyesOf(z.k);
      if (z.k === 7) { for (const k of [-1, 1]) { const [ex, ey] = at(eu, ev0 + esp * k); pcircle(B, ex, ey, 4, 'rgba(255,0,0,0.35)'); B.fillStyle = '#ff3a22'; B.fillRect(ex - 1, ey - 1, 3, 3); } continue; }
      for (const k of [-1, 1]) {
        const u = eu * sc, v = (ev0 + esp * k) * sc;
        const ex = Math.round(z.x * A + c * u - s * v), ey = Math.round(z.y * A + s * u + c * v);
        B.fillStyle = 'rgba(255,0,0,0.35)'; B.fillRect(ex - 1, ey - 1, 3, 3);
        B.fillStyle = '#ff3a22'; B.fillRect(ex, ey, 1, 1);
      }
    }
    // shockwave rings (screams, explosions, slams, respawns)
    rings = rings.filter((r) => (r.t += dt0) < r.dur);
    for (const r of rings) {
      if (r.t < 0) continue;
      if (r.follow && ents.z.has(r.follow.id)) { r.x = r.follow.x; r.y = r.follow.y; }
      const f = r.t / r.dur, rad = Math.round(r.r * A * (0.2 + 0.8 * f)), n = Math.max(12, Math.round(rad * 1.5));
      B.fillStyle = r.c; B.globalAlpha = 0.85 * (1 - f);
      for (let i = 0; i < n; i++) {
        if (i % 3 === 2) continue; // broken, pixelly ring
        const aa = (i / n) * Math.PI * 2;
        B.fillRect(Math.round(ap(r.x) + Math.cos(aa) * rad), Math.round(ap(r.y) + Math.sin(aa) * rad), 1, 1);
      }
      B.globalAlpha = 1;
    }
    // "!" alert glyphs
    markers = markers.filter((m) => (m.t -= 1 / 60) > 0);
    for (const m of markers) {
      const z = ents.z.get(m.id); if (!z || hidden(z.x, z.y)) continue;
      if (m.t < 0.3 && Math.floor(t * 20) % 2) continue;
      const x = ap(z.x), y = ap(z.y) - 20 - Math.round((0.9 - m.t) * 6);
      B.fillStyle = '#0a0a0e'; B.fillRect(x - 2, y - 1, 4, 9);
      B.fillStyle = '#ff3b3b'; B.fillRect(x - 1, y, 2, 4); B.fillRect(x - 1, y + 5, 2, 2);
    }
    // barricade progress over my head
    if (meData && meData.u > 0 && mp) {
      const x = ap(mp.x) - 10, y = ap(mp.y) - 22;
      B.fillStyle = '#0a0a0e'; B.fillRect(x - 1, y - 1, 22, 4);
      B.fillStyle = '#9be33a'; B.fillRect(x, y, Math.round(20 * meData.u), 2);
    }
    // own laser sight while aiming: dotted pixels
    const meE = ents.p.get(myId);
    if (meE && meData && !meData.d && meData.vs !== 0 && (sticks.R.id !== null || (!usingTouch && mouse.used))) {
      const c = Math.cos(meE.a), s = Math.sin(meE.a);
      for (let i = 13; i < 150; i += 3) {
        B.fillStyle = `rgba(255,50,40,${0.7 * (1 - i / 150)})`;
        B.fillRect(Math.round(mp.x * A + c * i), Math.round(mp.y * A + s * i), 1, 1);
      }
    }
  }

  const flash = document.createElement('canvas');
  const flCtx = flash.getContext('2d');
  const CASTS = { building: 1, wall: 1, door: 1, shelf: 1 };
  // shadow volumes: every edge of an opaque box, pushed far away from the light
  // one shadow quad per solid: from its two silhouette corners (widest angle seen from the
  // light) out to just past the end of the cone, plus the block itself
  function castShadows(g, px, py, range) {
    const lx = px * A - oxi, ly = py * A - oyi, far = range * A * 1.15;
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    g.beginPath();
    for (const s of MAP.solids) {
      if (!CASTS[s.kind] || s.st === 0 || s.st === 3) continue;
      if (s.x > px + range || s.x + s.w < px - range || s.y > py + range || s.y + s.h < py - range) continue;
      if (px > s.x && px < s.x + s.w && py > s.y && py < s.y + s.h) continue;
      const x0 = s.x * A - oxi, y0 = s.y * A - oyi, x1 = x0 + s.w * A, y1 = y0 + s.h * A;
      const ca = Math.atan2((y0 + y1) / 2 - ly, (x0 + x1) / 2 - lx);
      let lo = Infinity, hi = -Infinity, ax = 0, ay = 0, bx = 0, by = 0;
      for (const [cx, cy] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
        let d = Math.atan2(cy - ly, cx - lx) - ca;
        if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
        if (d < lo) { lo = d; ax = cx; ay = cy; }
        if (d > hi) { hi = d; bx = cx; by = cy; }
      }
      const da = Math.hypot(ax - lx, ay - ly) || 1, db = Math.hypot(bx - lx, by - ly) || 1;
      const q = [[ax, ay], [ax + ((ax - lx) / da) * far, ay + ((ay - ly) / da) * far], [bx + ((bx - lx) / db) * far, by + ((by - ly) / db) * far], [bx, by]];
      let area = 0;
      for (let i = 0; i < 4; i++) area += q[i][0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * q[i][1];
      if (area < 0) q.reverse(); // same winding as rect(), so 'nonzero' never cancels the overlap
      g.moveTo(q[0][0], q[0][1]); g.lineTo(q[1][0], q[1][1]); g.lineTo(q[2][0], q[2][1]); g.lineTo(q[3][0], q[3][1]); g.closePath();
      g.rect(x0, y0, x1 - x0, y1 - y0);
    }
    g.fill('nonzero');
    g.globalCompositeOperation = 'source-over';
  }
  // time of day per escape stage: city = golden hour, drive = blue hour, heli pad = night
  // (classic survival stays at night). dark = how much the darkness layer covers, shade = its colour,
  // glow = strength of lamp/fire glows, grade = colour grading over the lit scene.
  // Keys stay day/dusk/night: "day" is the golden hour, "dusk" the blue hour.
  const TODS = {
    day: { dark: 0.04, shade: '40,24,20', glow: 0.25, lamps: 0, vig: 0.3 },
    dusk: { dark: 0.5, shade: '16,24,52', glow: 0.85, lamps: 1, vig: 0.8 },
    night: { dark: 0.94, shade: '4,5,12', glow: 1, lamps: 1, vig: 1 },
  };
  function curTod() {
    if (!session || !(MAP.flags & ZSim.FLAGS.ESCAPE)) return TODS.night; // the menu stays at night
    return [TODS.day, TODS.dusk, TODS.night][MAP.stage || 0] || TODS.night;
  }
  let gradeKey = '', goldFill = null, blueFill = null;
  function colorGrade(B, tod) {
    if (tod === TODS.night) return;
    B.setTransform(1, 0, 0, 1, 0, 0);
    const clear = MAP.weather === 'clear', key = `${BW}|${BH}`;
    if (key !== gradeKey) {
      gradeKey = key;
      // golden hour: honey light from the low sun in the west, warm amber falling off into rose
      goldFill = B.createLinearGradient(0, 0, BW, BH * 0.8);
      goldFill.addColorStop(0, 'rgb(255,236,196)'); goldFill.addColorStop(0.55, 'rgb(252,218,178)'); goldFill.addColorStop(1, 'rgb(236,196,180)');
      // blue hour: pale cyan sky glow at the top fading into deep indigo
      blueFill = B.createLinearGradient(0, 0, BW * 0.25, BH);
      blueFill.addColorStop(0, 'rgb(206,220,250)'); blueFill.addColorStop(0.5, 'rgb(178,192,238)'); blueFill.addColorStop(1, 'rgb(156,162,222)');
    }
    if (tod === TODS.day) {
      // lift the night-dark textures (a dodge keeps their colour), then gold over everything
      // and warm-brown shadows; the sun itself glows in from the top-left
      B.globalCompositeOperation = 'color-dodge'; B.fillStyle = clear ? 'rgb(150,140,124)' : 'rgb(132,128,122)'; B.fillRect(0, 0, BW + 2, BH + 2);
      B.globalCompositeOperation = 'screen'; B.fillStyle = clear ? 'rgb(24,16,12)' : 'rgb(34,30,28)'; B.fillRect(0, 0, BW + 2, BH + 2);
      B.globalCompositeOperation = 'multiply'; B.fillStyle = goldFill; B.fillRect(0, 0, BW + 2, BH + 2);
      B.globalCompositeOperation = 'lighter';
      glow(B, Math.round(-BW * 0.05), Math.round(-BH * 0.1), Math.round(Math.max(BW, BH) * 0.75), clear ? 0.12 : 0.05, '255,176,90');
    } else {
      // blue hour: cool indigo over the scene, the last light of the sky glowing in from the top
      B.globalCompositeOperation = 'screen'; B.fillStyle = 'rgb(10,14,30)'; B.fillRect(0, 0, BW + 2, BH + 2);
      B.globalCompositeOperation = 'multiply'; B.fillStyle = blueFill; B.fillRect(0, 0, BW + 2, BH + 2);
      B.globalCompositeOperation = 'lighter';
      glow(B, Math.round(BW * 0.75), Math.round(-BH * 0.25), Math.round(Math.max(BW, BH) * 0.7), clear ? 0.1 : 0.05, '110,150,255');
    }
    B.globalCompositeOperation = 'source-over';
  }

  // ---- "Glow" look (Dead Cells-like), built for phones: no pixel readbacks, everything at art
  // resolution, and the whole effect lands on the art buffer in ONE additive pass:
  //   grade  = 40 % of a strongly saturated copy (exposure + colour) + bloom
  //   bloom  = ¼-res copy multiplied with itself (≈ x³ → highlights) + ⅛- and 1/16-res halos
  // By day everything is bright, so x³ would make roads and walls glow: there the bright pass is
  // chroma × x³ instead (chroma = |x − grey(x)|), so only coloured light blooms – fire, muzzle, acid –
  // while white paint and grey asphalt stay put. Day (golden hour, already warm) gets a much gentler grade.
  function glowPass(B, t) {
    const day = curTod() === TODS.day;
    const w4 = bloomA.width, h4 = bloomA.height;
    const g = gctx;
    g.globalCompositeOperation = 'copy'; g.globalAlpha = 1;
    if (canFilter) { g.filter = 'saturate(2.6)'; g.drawImage(buf, 0, 0); g.filter = 'none'; }
    else { g.drawImage(buf, 0, 0); g.globalCompositeOperation = 'overlay'; g.drawImage(buf, 0, 0); } // Safari: no ctx.filter
    // scale the graded copy down to 40 % (premultiplied, so 'lighter' adds exactly that share)
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = day ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.4)'; g.fillRect(0, 0, grade.width, grade.height);
    baCtx.globalCompositeOperation = 'copy'; baCtx.imageSmoothingEnabled = true; baCtx.drawImage(buf, 0, 0, w4, h4);
    btCtx.globalCompositeOperation = 'copy'; btCtx.drawImage(bloomA, 0, 0);
    if (day) {
      bdCtx.globalCompositeOperation = 'copy'; bdCtx.drawImage(bloomA, 0, 0);
      btCtx.globalCompositeOperation = 'saturation'; btCtx.fillStyle = '#808080'; btCtx.fillRect(0, 0, w4, h4); // grey(x)
      baCtx.globalCompositeOperation = 'difference'; baCtx.drawImage(bloomT, 0, 0); // chroma per channel
      baCtx.globalCompositeOperation = 'saturation'; baCtx.fillStyle = '#808080'; baCtx.fillRect(0, 0, w4, h4); // → grey scalar, keeps hue out
      baCtx.globalCompositeOperation = 'multiply'; baCtx.drawImage(bloomD, 0, 0); baCtx.drawImage(bloomD, 0, 0); baCtx.drawImage(bloomD, 0, 0);
      baCtx.globalCompositeOperation = 'multiply';
    } else {
      baCtx.globalCompositeOperation = 'multiply'; baCtx.drawImage(bloomT, 0, 0); baCtx.drawImage(bloomT, 0, 0);
    }
    baCtx.fillStyle = '#ffb070'; baCtx.fillRect(0, 0, w4, h4); // warm tint
    bbCtx.globalCompositeOperation = 'copy'; bbCtx.imageSmoothingEnabled = true; bbCtx.drawImage(bloomA, 0, 0, bloomB.width, bloomB.height);
    bcCtx.globalCompositeOperation = 'copy'; bcCtx.imageSmoothingEnabled = true; bcCtx.drawImage(bloomB, 0, 0, bloomC.width, bloomC.height);
    baCtx.globalCompositeOperation = 'lighter'; baCtx.drawImage(bloomB, -1, -1, w4 + 2, h4 + 2);
    baCtx.drawImage(bloomC, -2, -2, w4 + 4, h4 + 4); baCtx.drawImage(bloomC, -2, -2, w4 + 4, h4 + 4); // wide, strong halo
    g.globalCompositeOperation = 'lighter'; g.imageSmoothingEnabled = true;
    g.drawImage(bloomA, 0, 0, BW + 2, BH + 2);
    g.globalCompositeOperation = 'source-over';
    B.globalCompositeOperation = 'lighter'; B.drawImage(grade, 0, 0);
    B.globalCompositeOperation = 'source-over';
  }
  // drifting embers and teal dust, fixed to the world (one candidate per 40 art px cell)
  function drawMotes(B, t) {
    const cell = 40, c0 = Math.floor(oxi / cell) - 1, r0 = Math.floor(oyi / cell) - 1, c1 = c0 + Math.ceil(BW / cell) + 2, r1 = r0 + Math.ceil(BH / cell) + 2;
    for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
      const h = ZSprites.hash(cx, cy, 31);
      if (h > 0.78) continue;
      const rise = (ZSprites.hash(cx, cy, 33) * cell + t * (3 + h * 6)) % cell;
      const x = Math.round(cx * cell + ZSprites.hash(cx, cy, 32) * cell + Math.sin(t * 0.5 + h * 40) * 5), y = Math.round(cy * cell + cell - rise);
      const tw = 0.55 + 0.45 * Math.sin(t * (1.5 + h * 3) + h * 90), col = h < 0.55 ? '255,175,95' : '120,225,225', big = h < 0.12;
      glow(B, x, y, big ? 5 : 3, (big ? 0.32 : 0.28) * tw, col);
      B.fillStyle = `rgba(${col},${0.9 * tw})`; B.fillRect(x, y, big ? 2 : 1, big ? 2 : 1);
      if (h < 0.55) { B.fillStyle = `rgba(${col},${0.3 * tw})`; B.fillRect(x, y + (big ? 2 : 1), 1, 1); } // ember trail
    }
  }
  function buildLight(t) {
    if (flash.width !== light.width || flash.height !== light.height) { flash.width = light.width; flash.height = light.height; }
    const L = lctx;
    const toL = (x, y) => [x * A - oxi, y * A - oyi];
    L.setTransform(1, 0, 0, 1, 0, 0);
    L.globalCompositeOperation = 'source-over';
    L.clearRect(0, 0, light.width, light.height);
    const wx = MAP.weather;
    const tod = curTod(), wet = wx === 'rain' || wx === 'storm';
    const base = tod === TODS.night ? (wet ? 0.96 : wx === 'fog' ? 0.9 : 0.94) : tod.dark + (wet ? 0.14 : wx === 'fog' ? 0.08 : 0);
    const dark = base * (1 - Math.min(0.75, lightning * 2.4));
    const shade = gfx.glow && tod === TODS.night ? (wx === 'fog' ? '14,24,28' : '5,20,30') : wx === 'fog' ? '14,16,20' : tod.shade;
    L.fillStyle = `rgba(${shade},${dark})`;
    L.fillRect(0, 0, light.width, light.height);
    if (tod === TODS.day) return;
    L.globalCompositeOperation = 'destination-out';
    const pool = (x, y, r, a) => {
      const [lx, ly] = toL(x, y), R2 = r * A;
      if (lx < -R2 || ly < -R2 || lx > light.width + R2 || ly > light.height + R2) return;
      glow(L, lx, ly, R2, a, '0,0,0');
    };
    const fogK = wx === 'fog' ? 0.8 : 1;
    for (const l of MAP.lights) {
      if (l.kind === 'fire') { pool(l.x, l.y, l.r * fogK * (0.92 + (Math.floor(t * 12) % 3) * 0.04), 0.95); continue; }
      if (!tod.lamps || !ZSim.lampOn(MAP, l)) continue;
      pool(l.x, l.y, l.r * fogK, 0.88 * (l.flicker ? flicker(t, l.x) : 1));
    }
    for (const pf of pumpFires()) pool(pf.x, pf.y, 260 * (0.92 + (Math.floor(t * 12) % 3) * 0.04), 0.95);
    if (heli) pool(heli[2], heli[3], 150, 0.98);
    for (const f of flashes) pool(f.x, f.y, 220, 0.9);
    for (const b of booms) pool(b.x, b.y, 420 * (1 - b.t), 0.95);
    for (const sp of spits) pool(sp[0], sp[1], 50, 0.6);
    if (!session) return;
    for (const [, , ix, iy] of items) pool(ix, iy, 80, 0.85);
    if (truckE) {
      pool(truckE.x, truckE.y, 140, 0.7);
      if (truckE.ready && !truckE.stall) { // headlights: two long cones
        const FL = flCtx, c = Math.cos(truckE.a), sn = Math.sin(truckE.a);
        FL.globalCompositeOperation = 'source-over';
        FL.clearRect(0, 0, flash.width, flash.height);
        for (const v of [-18, 18]) {
          const [lx, ly] = toL(truckE.x + c * 96 - sn * v, truckE.y + sn * 96 + c * v), RR = 760 * fogK * A;
          FL.fillStyle = banded(FL, lx, ly, RR, 0.8, '0,0,0');
          FL.beginPath(); FL.moveTo(lx, ly); FL.arc(lx, ly, RR, truckE.a - 0.3, truckE.a + 0.3); FL.closePath(); FL.fill();
        }
        if (gfx.shadows) castShadows(FL, truckE.x + c * 96, truckE.y + sn * 96, 760 * fogK);
        L.drawImage(flash, 0, 0);
      }
    }
    for (const [, e] of ents.p) {
      if (!e.data || e.data.d) continue;
      pool(e.x, e.y, 110, 0.8);
      const [lx, ly] = toL(e.x, e.y);
      // flashlight cone (fog shortens it); walls and buildings cast hard shadows into it
      const FL = flCtx;
      FL.globalCompositeOperation = 'source-over';
      FL.clearRect(0, 0, flash.width, flash.height);
      for (const [R2, spread, a] of [[600 * fogK, 0.5, 0.55], [540 * fogK, 0.3, 1]]) {
        const RR = R2 * A;
        FL.fillStyle = banded(FL, lx, ly, RR, a, '0,0,0');
        FL.beginPath(); FL.moveTo(lx, ly); FL.arc(lx, ly, RR, e.a - spread, e.a + spread); FL.closePath(); FL.fill();
      }
      if (gfx.shadows) castShadows(FL, e.x, e.y, 600 * fogK);
      L.drawImage(flash, 0, 0);
    }
    L.globalCompositeOperation = 'source-over';
  }

  // ---- screen-space UI on the same pixel grid
  const PIX_FONT = '"Press Start 2P", ui-monospace, monospace';
  const TXT_FONT = '"VT323", ui-monospace, monospace';
  const snapU = (v) => Math.round(v / U) * U;
  function bitmap(rows, x, y, cols, u) {
    u = u || U;
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) {
      const col = cols[rows[r][c]]; if (!col) continue;
      ctx.fillStyle = col; ctx.fillRect(snapU(x) + c * u, snapU(y) + r * u, u, u);
    }
  }
  const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
  const SKULL = ['.#####.', '#######', '#..#..#', '#######', '.##.##.', '.#.#.#.'];
  const BULLET = ['.#.', '###', '###', '###', '###', '###'];

  function pixText(str, x, y, size, color, align) {
    ctx.font = `${size}px ${PIX_FONT}`; ctx.textAlign = align || 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#0a0a0e'; ctx.fillText(str, Math.round(x) + Math.max(1, U), Math.round(y) + Math.max(1, U));
    ctx.fillStyle = color; ctx.fillText(str, Math.round(x), Math.round(y));
  }
  // canvas text that never runs off the screen: centred text wraps at word gaps and is nudged inside the edges.
  // returns the height it used (so a line below can follow)
  function txt(str, x, y, size, color, align) {
    ctx.font = `${size}px ${TXT_FONT}`; ctx.textAlign = align || 'left'; ctx.textBaseline = 'top';
    let lines = [str];
    if (align === 'center') {
      const maxW = W - 16;
      if (ctx.measureText(str).width > maxW) {
        lines = [];
        let cur = '';
        for (const w of str.split(' ')) {
          const next = cur ? cur + ' ' + w : w;
          if (cur && ctx.measureText(next).width > maxW) { lines.push(cur.trim()); cur = w; } else cur = next;
        }
        lines.push(cur.trim());
        lines = lines.filter((l) => l && l !== '·' && l !== '–');
      }
    }
    const lh = Math.round(size * 1.1);
    lines.forEach((l, i) => {
      let lx = x;
      if (align === 'center') { const hw = ctx.measureText(l).width / 2; lx = clamp(x, hw + 8, W - hw - 8); }
      const ly = y + i * lh;
      ctx.fillStyle = '#0a0a0e'; ctx.fillText(l, Math.round(lx) + 1, Math.round(ly) + 1);
      ctx.fillStyle = color; ctx.fillText(l, Math.round(lx), Math.round(ly));
    });
    return lines.length * lh;
  }

  function drawNames(myId) {
    for (const [id, e] of ents.p) {
      if (id === myId || !e.data || e.data.d || e.data.ev) continue;
      const s = worldToScreen(e.x, e.y);
      txt(e.data.n, s.x, s.y - 20 * U, Math.max(14, Math.round(8 * U)), e.data.tr ? '#ff3b3b' : C.COLORS[e.data.c], 'center');
      if (e.data.tr) pixText('VERRÄTER', s.x, s.y - 30 * U, Math.round(5 * U), '#ff3b3b', 'center');
      if (e.data.dn && Math.floor(gameTime * 3) % 3) pixText(`HILFE ${e.data.dn}`, s.x, s.y - 32 * U, Math.round(6 * U), '#ff3b3b', 'center');
    }
  }

  function drawOffscreenMates(myId) {
    for (const [id, e] of ents.p) {
      if (id === myId || !e.data || e.data.d || e.data.ev) continue;
      const s = worldToScreen(e.x, e.y);
      if (s.x > 0 && s.x < W && s.y > 0 && s.y < H) continue;
      const m = 14 * U, x = clamp(s.x, m, W - m), y = clamp(s.y, m + 30, H - m);
      const a = Math.atan2(s.y - H / 2, s.x - W / 2), dir = Math.round(a / (Math.PI / 2));
      const arrow = ['#..', '##.', '###', '##.', '#..'];
      ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(dir * Math.PI / 2);
      bitmap(arrow, -1.5 * U, -2.5 * U, { '#': C.COLORS[e.data.c] });
      ctx.restore();
    }
  }

  function drawJuice(dt, mp, me) {
    // XP sparks: short burst at the kill, then a quick, see-through streak up to the XP bar
    for (const o of orbs) {
      o.t += dt;
      if (o.t < o.delay) { o.vx *= Math.exp(-dt * 8); o.vy *= Math.exp(-dt * 8); }
      else {
        const dx = xpBar.x - o.x, dy = xpBar.y - o.y, d = Math.hypot(dx, dy) || 1, sp = (700 + 2400 * (o.t - o.delay)) * U;
        o.vx = lerp(o.vx, (dx / d) * sp, 1 - Math.exp(-dt * 14)); o.vy = lerp(o.vy, (dy / d) * sp, 1 - Math.exp(-dt * 14));
        if (d < 6 * U) { o.done = 1; xpFlash = Math.max(xpFlash, 0.6); if (orbN++ % 2 === 0) Sfx.orb(orbN >> 1); }
      }
      o.x += o.vx * dt; o.y += o.vy * dt;
      if (o.t > 1.5) o.done = 1;
      const r = Math.max(2, Math.round(U));
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = Math.floor((o.t + o.delay) * 20) % 2 ? '#fff4b0' : '#ffd27a'; ctx.fillRect(Math.round(o.x - r / 2), Math.round(o.y - r / 2), r, r);
      ctx.globalAlpha = 1;
    }
    orbs = orbs.filter((o) => !o.done);
    if (!orbs.length) orbN = 0;
    // floating numbers: pop in big, drift up, fade
    for (const f of floats) {
      f.t += dt;
      const p = f.t / f.dur, pop = p < 0.12 ? 1.6 - 5 * p : 1;
      const s = worldToScreen(f.x + f.vx * f.t, f.y - 40 * f.t);
      ctx.globalAlpha = clamp(2 - 2 * p, 0, 1);
      pixText(f.str, s.x, s.y, Math.round(f.size * U * pop * 0.5) * 2, f.col, 'center');
    }
    ctx.globalAlpha = 1;
    floats = floats.filter((f) => f.t < f.dur);
    if (floats.length > 40) floats.splice(0, floats.length - 40);
    // combo counter (right of the XP bar) with a draining fuse
    const snapCb = me ? me.cb || 0 : 0;
    if (combo.t > 0) combo.t -= dt;
    if (combo.t <= 0 || (snapCb === 0 && combo.t < C.COMBO_T - 0.4)) combo.n = 0;
    combo.punch = Math.max(0, combo.punch - dt * 5);
    if (combo.n >= 2) {
      const x = snapU(12), y = snapU(10 + safeInsets().t) + 50 * U;
      const col = comboCol(combo.n), sz = Math.round((8 + Math.min(6, combo.n / 4) + 5 * combo.punch) * U * 0.5) * 2;
      const wob = combo.n >= 8 ? Math.sin(gameTime * 30) * U * 0.8 : 0;
      pixText(`x${combo.n}`, x + wob, y, sz, col);
      txt('COMBO', x, y + sz + 2, Math.max(14, Math.round(8 * U)), col);
      const bw = 40 * U, fill = clamp(combo.t / C.COMBO_T, 0, 1);
      ctx.fillStyle = '#0a0a0e'; ctx.fillRect(x, y + sz + 2 + Math.max(14, 8 * U) + 2, bw, 3 * U);
      ctx.fillStyle = fill < 0.3 && Math.floor(gameTime * 10) % 2 ? '#ff3b3b' : col;
      ctx.fillRect(x + U, y + sz + 3 + Math.max(14, 8 * U) + 2, Math.round((bw - 2 * U) * fill), U);
    }
    // big combos pay more XP: show the multiplier under the counter
    if (combo.n >= 6) {
      const x = snapU(12), y = snapU(10 + safeInsets().t) + 50 * U + Math.round((8 + Math.min(6, combo.n / 4)) * U) + 22 * U;
      txt(`XP ×${(1 + 0.1 * Math.min(20, combo.n - 1)).toFixed(1)}`, x, y, Math.max(14, Math.round(8 * U)), comboCol(combo.n));
    }
    // active weapon: name and a draining bar, bottom centre
    if (me && me.wa >= 0) {
      const WP = ZSim.WEAPONS[me.wa], bw = 110 * U, bx = W / 2 - bw / 2, by = H - 64 * U, f = clamp((me.wt || 0) / ZSim.C.WPN_T, 0, 1);
      pixText(`${WP.name} ${me.wt}s`, W / 2, by - 10 * U, Math.round(7 * U), me.wt <= 5 && Math.floor(gameTime * 6) % 2 ? '#ffffff' : WP.col, 'center');
      ctx.fillStyle = '#0a0a0e'; ctx.fillRect(bx - U, by - U, bw + 2 * U, 5 * U);
      ctx.fillStyle = WP.col; ctx.fillRect(bx, by, Math.round(bw * f), 3 * U);
    }
    if (wpnFx > 0) { // screen edge flash in the weapon's colour
      wpnFx = Math.max(0, wpnFx - dt * 1.6);
      ctx.globalAlpha = wpnFx * 0.45; ctx.strokeStyle = wpnCol; ctx.lineWidth = 18 * U; ctx.strokeRect(0, 0, W, H); ctx.globalAlpha = 1;
    }
    // streak call-out: slams in, shakes, fades
    if (announce) {
      announce.t += dt;
      const p = announce.t / announce.dur;
      if (p >= 1) announce = null;
      else {
        const sc = p < 0.1 ? 2.2 - 12 * p : 1 + 0.05 * Math.sin(announce.t * 25) * (1 - p);
        const sz = Math.round((10 + announce.tier) * U * sc * 0.5) * 2;
        ctx.globalAlpha = clamp(3 - 3 * p, 0, 1);
        pixText(announce.str, W / 2 + (Math.random() - 0.5) * announce.tier * (1 - p) * 2, H * 0.4, sz, announce.col, 'center');
        ctx.globalAlpha = 1;
      }
    }
    xpFlash = Math.max(0, xpFlash - dt * 3);
  }

  // what E does around the truck (mirrors Game.useTruck)
  function truckPrompt(me) {
    if (!truckE || !snap) return null;
    const key = usingTouch ? 'E' : '[E]', st = snap.g.st || 0;
    if (me.vs >= 0) {
      if (truckE.stall) return ['E halten: Truck reparieren', '#ff6a3a'];
      const drv = snap.p.find((p) => p.vs === 0);
      if (me.vs !== 0 && (!drv || drv.dn || drv.d)) return [`${key} ans Steuer!`, '#ffb547'];
      if (me.vs === 0) return Math.abs(truckE.v) < 20 ? [usingTouch ? 'LINKS lenken · E aussteigen' : 'WASD lenken · E aussteigen', '#e8e6df'] : null;
      return Math.abs(truckE.v) < 20 ? [`${key} abspringen`, '#8b8f98'] : null;
    }
    if (st === 2 || ZSim.truckDist(truckE, session.me.x, session.me.y) > ZSim.ESC.BOARD_R) return null;
    if (truckE.stall) return ['E halten: Truck reparieren', '#ff6a3a'];
    if (!truckE.ready) return me.ca >= 0 ? [`E halten: ${PART_NAMES[me.ca]} einbauen`, '#9be33a'] : ['Es fehlen noch Teile – such sie in der Stadt', '#ffb547'];
    const free = 6 - snap.p.filter((p) => p.vs >= 0).length;
    if (!free) return ['Truck ist voll', '#8b8f98'];
    return [snap.p.some((p) => p.vs === 0) ? `${key} aufspringen` : `${key} einsteigen – du fährst`, '#9be33a'];
  }
  // escape mode: what to do next, top centre
  const PART_NAMES = ZSim.ESC.PARTS.map((q) => q.name);
  function drawObjective(me, t, cy, small) {
    const g = snap.g, st = g.st || 0, big = Math.round(8 * U), blink = Math.floor(t * 3) % 2;
    const bar = (frac, col, w0) => {
      const bw = w0 || 90 * U, bx = W / 2 - bw / 2;
      ctx.fillStyle = '#0a0a0e'; ctx.fillRect(bx, cy, bw, 4 * U);
      ctx.fillStyle = col; ctx.fillRect(bx + U, cy + U, Math.round((bw - 2 * U) * clamp(frac, 0, 1)), 2 * U);
      cy += 6 * U;
    };
    if (st === 0) {
      if (!truckE.ready) {
        txt('TRUCK REPARIEREN', W / 2, cy, small, '#ffb547', 'center'); cy += small;
        const carried = new Set(snap.p.filter((p) => p.ca >= 0).map((p) => p.ca));
        for (let k = 0; k < 3; k++) {
          const x = W / 2 + (k - 1) * 26 * U, done = truckE.parts[k] === '1';
          ctx.save(); ctx.translate(x, cy + 6 * U); ctx.scale(U, U);
          ctx.globalAlpha = done ? 1 : carried.has(k) ? (blink ? 1 : 0.5) : 0.35;
          drawPartIcon(ctx, k, 0, 0); ctx.restore(); ctx.globalAlpha = 1;
          if (done) bitmap(['....#', '...##', '#.##.', '###..', '.#...'], x + 5 * U, cy + 6 * U, { '#': '#9be33a' });
        }
        cy += 16 * U;
      } else {
        if (blink || truckE.parked) pixText(truckE.parked ? 'TRUCK LÄUFT – EINSTEIGEN!' : 'RAUS AUS DER STADT →', W / 2, cy, big, '#9be33a', 'center');
        cy += 11 * U;
      }
    } else if (st === 1) {
      pixText('LANDSTRASSE', W / 2, cy, big, '#e8e6df', 'center'); cy += 11 * U;
      bar(g.pr || 0, '#9be33a');
      txt(`Landeplatz ${Math.round((g.pr || 0) * 100)} %`, W / 2, cy, small, '#8b8f98', 'center'); cy += small;
    } else if (st === 3) {
      const [nph, fl, bh, bp, , trId, stun] = g.ns || [0, 0, 0, 0, 0, 0, 0];
      if (nph === 0) {
        if (blink || fl > 10) pixText('RAUSCH!', W / 2, cy, big, '#ffb547', 'center');
        cy += 11 * U;
        txt(`Doppelte XP · Die Mutter erwacht in ${fmtTime(fl)}`, W / 2, cy, small, '#e8e6df', 'center'); cy += small;
        bar(1 - fl / ZSim.NEST.FRENZY, '#ffb547');
      } else if (nph === 1) {
        pixText('DIE MUTTER', W / 2, cy, big, bp === 3 ? (blink ? '#ff3b3b' : '#ff8a6a') : '#ff6a8a', 'center'); cy += 11 * U;
        const bw = Math.min(W * 0.6, 200 * U), bx = W / 2 - bw / 2;
        ctx.fillStyle = '#0a0a0e'; ctx.fillRect(bx - U, cy - U, bw + 2 * U, 8 * U);
        ctx.fillStyle = '#3a1020'; ctx.fillRect(bx, cy, bw, 6 * U);
        const f = clamp(bh / 1000, 0, 1);
        ctx.fillStyle = stun && blink ? '#ffe14a' : bp === 3 ? '#ff3b3b' : bp === 2 ? '#ff6a3a' : '#c84aa0'; ctx.fillRect(bx, cy, Math.round(bw * f), 6 * U);
        ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(bx, cy, Math.round(bw * f), U);
        ctx.fillStyle = '#0a0a0e'; for (const q of [0.66, 0.33]) ctx.fillRect(Math.round(bx + bw * q), cy - U, U, 8 * U);
        cy += 10 * U;
        if (stun) { if (blink) txt('BETÄUBT – DOPPELTER SCHADEN!', W / 2, cy, small, '#ffe14a', 'center'); cy += small; }
        else { txt(`Phase ${bp}/3`, W / 2, cy, small, '#8b8f98', 'center'); cy += small; }
      } else {
        pixText('SIE IST TOT!', W / 2, cy, big, '#5dff9b', 'center'); cy += 11 * U;
      }
      if (me && me.tr && nph < 2) { txt(me.tc ? `Horde rufen in ${me.tc} s` : 'E / Q: HORDE RUFEN', W / 2, cy, small, me.tc ? '#8b8f98' : '#ff3b3b', 'center'); cy += small; }
      else if (trId && nph < 2 && me && !me.tr) { txt(`Verräter: ${pname(trId)}`, W / 2, cy, small, '#ff6a6a', 'center'); cy += small; }
    } else {
      const lines = [['BASE AUSBAUEN', `Heli in ${fmtTime((g.tl || 0) + ZSim.ESC.FINAL + ZSim.ESC.LAND_T)} · Bauplätze mit E halten`, '#9be33a'],
        ['LETZTE WELLE', `Heli in ${fmtTime((g.tl || 0) + ZSim.ESC.LAND_T)}`, '#ff3b3b'], ['HELI IM ANFLUG', 'Haltet durch!', '#ffd27a'], ['ALLE AUFS HELIPAD!', 'Jeder, der noch steht, muss drauf', '#5dff9b'], ['ABFLUG', 'In Sicherheit…', '#dce6ff']][Math.min(4, g.ph || 0)];
      if (g.ph !== 3 || blink) pixText(lines[0], W / 2, cy, big, lines[2], 'center');
      cy += 11 * U;
      txt(lines[1], W / 2, cy, small, '#e8e6df', 'center'); cy += small;
    }
    if (truckE && !truckE.parked && st < 2) { // truck health
      txt('TRUCK', W / 2 - 52 * U, cy - U, small, truckE.stall ? '#ff3b3b' : '#8b8f98', 'right');
      bar(truckE.hp / 100, truckE.stall ? (blink ? '#ff3b3b' : '#5a1010') : truckE.hp < 30 ? '#ff6a3a' : '#e8c35a');
      if (truckE.stall) { txt(`LIEGT LIEGEN – E halten: reparieren ${truckE.rep} %`, W / 2, cy, small, '#ff6a3a', 'center'); cy += small; }
    }
    return cy;
  }
  // where to go next (arrow at the screen edge, or a bouncing marker over the target)
  function objectiveTarget(me) {
    if (!me || me.d || !truckE || !snap) return null;
    const st = snap.g.st || 0;
    if (st === 0) {
      if (me.ca >= 0) return { x: truckE.x, y: truckE.y, c: '#ffb547', l: 'TRUCK' };
      if (!truckE.ready) {
        let best = null, bd = 1e9;
        for (const [, k, ix, iy] of items) { if (truckE.parts[k] === '1') continue; const d = Math.hypot(ix - session.me.x, iy - session.me.y); if (d < bd) { bd = d; best = { x: ix, y: iy, c: PART_COL[k], l: PART_NAMES[k].toUpperCase() }; } }
        return best;
      }
      if (me.vs < 0) return { x: truckE.x, y: truckE.y, c: '#9be33a', l: 'EINSTEIGEN' };
      const ex = MAP.exit; return ex ? { x: ex.x + ex.w / 2, y: ex.y + ex.h / 2, c: '#9be33a', l: 'AUSFAHRT' } : null;
    }
    if (st === 1 && me.vs < 0) return { x: truckE.x, y: truckE.y, c: '#ffb547', l: 'TRUCK' };
    if (st === 2 && snap.g.ph === 3 && MAP.pad) return { x: MAP.pad.x, y: MAP.pad.y, c: '#5dff9b', l: 'HELIPAD' };
    return null;
  }
  function drawPartArrows(me, t) {
    const list = [];
    for (const [, k, ix, iy] of items) if (truckE.parts[k] !== '1') list.push({ k, x: ix, y: iy, d: Math.hypot(ix - session.me.x, iy - session.me.y) });
    list.sort((a, b) => a.d - b.d);
    const m = 26 * U, fs = Math.max(14, Math.round(8 * U)), placed = [];
    list.forEach((o, i) => {
      const s2 = worldToScreen(o.x, o.y), col = PART_COL[o.k], near = i === 0;
      const ic = Math.max(1, Math.round(U * (near ? 1.6 : 1.2)));
      if (s2.x > m && s2.x < W - m && s2.y > m && s2.y < H - m) { // on screen: bouncing marker + name
        const y = s2.y - 30 * U - Math.abs(Math.sin(t * 4 + i)) * 5 * U;
        bitmap(['#####', '.###.', '..#..'], s2.x - 2.5 * U, y, { '#': col });
        if (near) txt(PART_NAMES[o.k].toUpperCase(), s2.x, y - fs - 2, fs, col, 'center');
        return;
      }
      const a = Math.atan2(s2.y - H / 2, s2.x - W / 2);
      let x = clamp(s2.x, m, W - m), y = clamp(s2.y, m + 40, H - m - 40);
      const side = x <= m || x >= W - m; // on a left/right edge: stack vertically, else horizontally
      for (let n = 0; n < 4 && placed.some((q) => Math.hypot(q.x - x, q.y - y) < 42 * U); n++) { if (side) y = clamp(y + (y > H / 2 ? -1 : 1) * 42 * U, m + 40, H - m - 40); else x = clamp(x + (x > W / 2 ? -1 : 1) * 42 * U, m, W - m); }
      placed.push({ x, y });
      const pulse = near && Math.floor(t * 3) % 2 ? 1.25 : 1;
      ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(a);
      bitmap(['##...', '####.', '#####', '####.', '##...'], -2.5 * U, -2.5 * U, { '#': col }, Math.round(U * 1.4 * pulse));
      ctx.restore();
      // icon badge just inside the arrow
      const bx = x - Math.cos(a) * 16 * U, by = y - Math.sin(a) * 16 * U, br = 9 * ic;
      ctx.fillStyle = 'rgba(10,10,14,0.8)'; ctx.fillRect(Math.round(bx - br), Math.round(by - br), 2 * br, 2 * br);
      ctx.strokeStyle = col; ctx.lineWidth = Math.max(1, ic); ctx.strokeRect(Math.round(bx - br) + 0.5, Math.round(by - br) + 0.5, 2 * br - 1, 2 * br - 1);
      ctx.save(); ctx.translate(Math.round(bx), Math.round(by)); ctx.scale(ic, ic); drawPartIcon(ctx, o.k, 0, 0); ctx.restore();
      const tx = clamp(bx, 50, W - 50), ty = clamp(by + br + 2, 40, H - 40 - fs);
      txt(near ? `${PART_NAMES[o.k]} ${Math.round(o.d / 10)} m` : `${Math.round(o.d / 10)} m`, tx, ty, fs, col, 'center');
    });
  }
  function drawObjectiveArrow(me, t) {
    if (me && !me.d && truckE && snap && (snap.g.st || 0) === 0 && !truckE.ready && me.ca < 0 && me.vs < 0) { drawPartArrows(me, t); return; }
    const o = objectiveTarget(me);
    if (!o) return;
    const s2 = worldToScreen(o.x, o.y), m = 26 * U;
    if (s2.x > m && s2.x < W - m && s2.y > m && s2.y < H - m) {
      const y = s2.y - 34 * U - Math.abs(Math.sin(t * 4)) * 5 * U;
      bitmap(['#####', '.###.', '..#..'], s2.x - 2.5 * U, y, { '#': o.c });
      return;
    }
    const a = Math.atan2(s2.y - H / 2, s2.x - W / 2);
    const x = clamp(s2.x, m, W - m), y = clamp(s2.y, m + 40, H - m - 40);
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(a);
    bitmap(['##...', '####.', '#####', '####.', '##...'], -2.5 * U, -2.5 * U, { '#': o.c }, Math.round(U * 1.4));
    ctx.restore();
    const d = Math.round(Math.hypot(o.x - session.me.x, o.y - session.me.y) / 10);
    txt(`${o.l} ${d} m`, clamp(x - Math.cos(a) * 30 * U, 50, W - 50), clamp(y - Math.sin(a) * 18 * U, 40, H - 40), Math.max(14, Math.round(8 * U)), o.c, 'center');
  }

  let wpnBtnKey = '';
  function drawHud(me, t) {
    const safeT = safeInsets().t;
    const wk = isTouch && me && me.wp >= 0 && !me.d ? ZSim.WEAPONS[me.wp].id : '';
    if (wk !== wpnBtnKey) { wpnBtnKey = wk; const b = $('#btn-wpn'); b.classList.toggle('hidden', !wk); if (wk) b.querySelector('img').src = iconCanvas(wk).url; }
    const x0 = snapU(12), top = snapU(10 + safeT);
    if (me) {
      // health: heart + 10 segments
      bitmap(HEART, x0, top, { '#': me.hp > 30 ? '#ff4a4a' : (Math.floor(t * 4) % 2 ? '#ff4a4a' : '#7a1a1a') });
      const bx = x0 + 9 * U, segs = 10, segW = 5 * U, segH = 4 * U;
      ctx.fillStyle = '#0a0a0e'; ctx.fillRect(bx - U, top, segs * (segW + U) + U, segH + 2 * U);
      for (let i = 0; i < segs; i++) {
        const on = me.hp > (i * (me.mh || C.P_HP)) / segs;
        ctx.fillStyle = on ? (me.hp > 30 ? '#9be33a' : '#ff4a4a') : '#2a2a30';
        ctx.fillRect(bx + i * (segW + U), top + U, segW, segH);
        if (on) { ctx.fillStyle = me.hp > 30 ? '#c9ff70' : '#ff8a8a'; ctx.fillRect(bx + i * (segW + U), top + U, segW, U); }
      }
      // ammo
      const ay = top + 10 * U;
      if (me.rl) {
        const p = clamp((performance.now() - reloadStart) / (C.RELOAD * Math.pow(0.8, cardN(me, 'reload')) * 1000), 0, 1);
        ctx.fillStyle = '#0a0a0e'; ctx.fillRect(x0, ay, 50 * U, 6 * U);
        ctx.fillStyle = '#ffb547'; ctx.fillRect(x0 + U, ay + U, Math.round(48 * p) * U, 4 * U);
        pixText('RELOAD', x0 + 54 * U, ay, Math.round(6 * U), '#ffb547');
      } else {
        const mag = me.mg || C.MAG, bw = mag > 16 ? 3 : 4; // bigger drum: thinner rounds
        for (let i = 0; i < mag; i++) bitmap(BULLET, x0 + i * bw * U, ay, { '#': i < me.am ? '#e8c35a' : '#33333a' });
      }
      // kills · lives
      bitmap(SKULL, x0, ay + 10 * U, { '#': '#d9d4c3' });
      pixText(String(me.k), x0 + 10 * U, ay + 10 * U, Math.round(6 * U), '#d9d4c3');
      const lx = x0 + 30 * U, hu = Math.max(1, Math.round(U * 0.75));
      for (let i = 0; i < (me.lv || 0); i++) bitmap(HEART, lx + i * 9 * hu, ay + 10 * U + hu, { '#': '#ff3b5c' }, hu);
      // level + XP bar
      const ly = ay + 19 * U;
      pixText(`LV ${me.l || 1}`, x0, ly, Math.round(5 * U), '#ffd27a');
      const xbx = x0 + 22 * U, xbw = 40 * U;
      xpBar.x = xbx + Math.round((xbw - 2 * U) * clamp(me.xp || 0, 0, 1)); xpBar.y = ly + 2 * U;
      // weapon slot: the card you're saving up, Q / button to fire it up
      if (me.wp >= 0) {
        const W = ZSim.WEAPONS[me.wp], sx = xbx + xbw + 6 * U, sy = ly - 8 * U, sz = 16 * U, pulse = 0.5 + 0.5 * Math.sin(t * 6);
        ctx.fillStyle = '#0a0a0e'; ctx.fillRect(sx - U, sy - U, sz + 2 * U, sz + 2 * U);
        ctx.fillStyle = W.col; ctx.globalAlpha = 0.35 + 0.4 * pulse; ctx.fillRect(sx - 2 * U, sy - 2 * U, sz + 4 * U, sz + 4 * U); ctx.globalAlpha = 1;
        ctx.fillStyle = '#1a1418'; ctx.fillRect(sx, sy, sz, sz);
        ctx.imageSmoothingEnabled = false; ctx.drawImage(iconCanvas(W.id), sx + 2 * U, sy + 2 * U, 12 * U, 12 * U);
        pixText(isTouch && usingTouch ? 'TIPP' : 'Q', sx + sz + 3 * U, sy + 2 * U, Math.round(6 * U), W.col);
        pixText('BEREIT', sx + sz + 3 * U, sy + 10 * U, Math.round(4 * U), '#e8e6df');
      }
      ctx.fillStyle = '#0a0a0e'; ctx.fillRect(xbx, ly, xbw, 4 * U);
      ctx.fillStyle = xpFlash > 0.3 && Math.floor(t * 20) % 2 ? '#fff4b0' : '#ffd27a'; ctx.fillRect(xbx + U, ly + U, Math.round((xbw - 2 * U) * clamp(me.xp || 0, 0, 1)), 2 * U);
      if (xpFlash > 0) { ctx.globalAlpha = xpFlash * 0.6; ctx.fillStyle = '#ffd27a'; ctx.fillRect(xbx - U, ly - U, xbw + 2 * U, 6 * U); ctx.globalAlpha = 1; }
    }
    // round timer: countdown to the horde, then survival time
    const small = Math.max(16, Math.round(9 * U));
    let cy = top;
    const st = snap && snap.g ? snap.g.st || 0 : 0;
    if (snap && snap.g && st > 0) {
      cy = drawObjective(me, t, cy, small);
    } else if (snap && snap.g) {
      if (!snap.g.h) {
        const left = Math.max(0, Math.ceil(C.ROUND - snap.t));
        const urgent = left <= 30;
        if (!urgent || Math.floor(t * 4) % 2) pixText(fmtTime(left), W / 2, cy, Math.round(10 * U), urgent ? '#ff3b3b' : '#e8e6df', 'center');
        cy += 13 * U;
        txt(`WELLE ${snap.g.w + 1} · bis zur Horde`, W / 2, cy, small, urgent ? '#ff8a6a' : '#8b8f98', 'center');
      } else {
        pixText('HORDE', W / 2, cy, Math.round(10 * U), Math.floor(t * 3) % 2 ? '#ff3b3b' : '#a01818', 'center');
        cy += 13 * U;
        txt(`überlebt ${fmtTime(snap.t)}`, W / 2, cy, small, '#e8e6df', 'center');
      }
      cy += small + 2;
      if (truckE) cy = drawObjective(me, t, cy, small);
      let hunting = 0;
      for (const z of snap.z) if (z[4] === 1) hunting++;
      if (hunting && Math.floor(t * 3) % 3) pixText(`${hunting} ${hunting === 1 ? 'JAGT' : 'JAGEN'} DICH`, W / 2, cy, Math.round(6 * U), '#ff3b3b', 'center');
    }
    // minimap under the pause button, team list below it
    const mk = Math.max(1, Math.floor(U * 0.66 * DPR)) / DPR;
    const mw = mini.width * mk, mh = mini.height * mk, mx = Math.round(W - 12 - mw), my = Math.round(top + 52);
    ctx.fillStyle = '#000'; ctx.fillRect(mx - 3, my - 3, mw + 6, mh + 6);
    ctx.globalAlpha = 0.85; ctx.drawImage(mini, mx, my, mw, mh); ctx.globalAlpha = 1;
    // where the round runs (dedicated server or a player's browser) and the round-trip time
    if (session && !session.local) { const nl = net.label(); if (nl) txt(nl, mx - 8, my, Math.max(12, Math.round(6 * U)), !net.ok ? '#ff3b3b' : net.rtt > 180 ? '#ffb547' : '#8b8f98', 'right'); }
    for (const [, kx, ky, w] of crates) { ctx.fillStyle = '#0a0a0e'; ctx.fillRect(mx + kx * MM * mk - 3, my + ky * MM * mk - 3, 6, 6); ctx.fillStyle = (ZSim.WEAPONS[w] || {}).col || '#ffd27a'; ctx.fillRect(mx + kx * MM * mk - 2, my + ky * MM * mk - 2, 4, 4); }
    for (const [, kx, ky] of pickups) if (Math.floor(t * 2) % 2) { ctx.fillStyle = '#ff3b5c'; ctx.fillRect(mx + kx * MM * mk - 2, my + ky * MM * mk - 2, 4, 4); }
    if (snap) for (const p of snap.p) {
      if (p.d || (p.dn && Math.floor(t * 4) % 2)) continue;
      const px = mx + p.x * MM * mk, py = my + p.y * MM * mk, isMe = p.id === session.myId;
      if (isMe && Math.floor(t * 3) % 2) { ctx.fillStyle = '#fff'; ctx.fillRect(px - 3, py - 3, 6, 6); }
      ctx.fillStyle = C.COLORS[p.c]; ctx.fillRect(px - 2, py - 2, 4, 4);
    }
    for (const g of MAP.gens) { ctx.fillStyle = g.on ? '#e8c35a' : '#55555c'; ctx.fillRect(mx + (g.x + 22) * MM * mk - 2, my + (g.y + 16) * MM * mk - 2, 4, 4); }
    for (const [, k, ix, iy] of items) {
      const px = mx + ix * MM * mk, py = my + iy * MM * mk, r = Math.floor(t * 3) % 2 ? 5 : 4;
      ctx.fillStyle = '#0a0a0e'; ctx.fillRect(px - r - 1, py - r - 1, 2 * r + 2, 2 * r + 2);
      ctx.fillStyle = PART_COL[k]; ctx.fillRect(px - r, py - r, 2 * r, 2 * r);
    }
    if (truckE) { ctx.fillStyle = '#0a0a0e'; ctx.fillRect(mx + truckE.x * MM * mk - 4, my + truckE.y * MM * mk - 4, 8, 8); ctx.fillStyle = '#ff8a3a'; ctx.fillRect(mx + truckE.x * MM * mk - 3, my + truckE.y * MM * mk - 3, 6, 6); }
    if (MAP.exit && truckE && truckE.ready && Math.floor(t * 2) % 2) { ctx.fillStyle = '#9be33a'; ctx.fillRect(mx + (MAP.exit.x + MAP.exit.w / 2) * MM * mk - 3, my + (MAP.exit.y + MAP.exit.h / 2) * MM * mk - 3, 6, 6); }
    if (MAP.pad) { ctx.fillStyle = '#5dff9b'; ctx.fillRect(mx + MAP.pad.x * MM * mk - 3, my + MAP.pad.y * MM * mk - 3, 6, 6); }
    if (heli && Math.floor(t * 4) % 2) { ctx.fillStyle = '#dce6ff'; ctx.fillRect(mx + heli[0] * MM * mk - 2, my + heli[1] * MM * mk - 2, 4, 4); }
    // what can I use right here? (prompt sits just above the E button, wherever the layout put it)
    if (me && !me.d && !me.dn && session.me) {
      const ub = useBtn.getBoundingClientRect();
      const promptY = () => (ub.height ? ub.top - cv.getBoundingClientRect().top - 14 : H - safeInsets().b - 100);
      let mate = null;
      for (const p of snap.p) if (p.dn && p.id !== me.id && Math.hypot(p.x - session.me.x, p.y - session.me.y) < C.REVIVE_R) mate = p;
      const tp = mate ? null : truckPrompt(me);
      if (tp) txt(tp[0], W / 2, promptY(), Math.max(18, Math.round(10 * U)), tp[1], 'center');
      let crate = null;
      if (!mate && !tp) for (const c of crates) if (Math.hypot(c[1] - session.me.x, c[2] - session.me.y) < ZSim.USE_R + 6) crate = c;
      const it = mate || tp || crate ? null : ZSim.interactAt(session.me.x, session.me.y);
      useBtn.classList.toggle('near', !!(it || mate || crate));
      if (crate) {
        const CW = ZSim.WEAPONS[crate[3]];
        txt(`${usingTouch ? 'E' : '[E]'} halten: Kiste aufbrechen · ${CW.name}${me.wp >= 0 ? ' (tauscht)' : ''}`, W / 2, promptY(), Math.max(18, Math.round(10 * U)), CW.col, 'center');
      }
      if (mate) txt(`${usingTouch ? 'E' : '[E]'} halten: ${mate.n} wiederbeleben`, W / 2, promptY(), Math.max(18, Math.round(10 * U)), '#5dff9b', 'center');
      if (it) {
        const key = usingTouch ? 'E' : '[E]';
        const d = it.s;
        const BN = { sand: 'Sandsäcke', light: 'Flutlicht', mg: 'Selbstschussanlage' };
        const label = it.kind === 'build' ? `E halten: ${it.b ? BN[it.b.kind] : ''} bauen`
          : it.kind === 'door' && d.st === 3 ? 'E halten: Tor reparieren (Barrikade)'
          : it.kind === 'gen' ? `${key} Generator ${d.on ? 'ausschalten' : 'einschalten'}`
          : it.kind === 'med' ? `${key} Medizin nehmen · ${Math.max(0, MAP.medLeft == null ? 0 : MAP.medLeft)} übrig`
          : d.st === 0 ? `${key} Tür schließen`
          : d.st === 1 ? `${key} öffnen · halten: verbarrikadieren`
          : `${key} halten: Barrikade abreißen`;
        txt(label, W / 2, promptY(), Math.max(18, Math.round(10 * U)), '#9be33a', 'center');
      }
    }
    if (snap && !session.local) {
      let y = my + mh + 8;
      txt(`RAUM ${room ? room.code : ''}`, W - 14, y, small, '#8b8f98', 'right'); y += small;
      for (const p of snap.p) { txt(`${p.n} ${p.d ? '✝' : p.dn ? '⬇' + p.dn : p.hp} ❤${p.lv} ☠${p.k}`, W - 14, y, small, C.COLORS[p.c], 'right'); y += small; }
    }
    // wave banner
    if (banner) {
      banner.t -= 1 / 60;
      if (banner.t <= 0) banner = null;
      else {
        ctx.globalAlpha = clamp(banner.t, 0, 1);
        const by = H * (banner.y || 0.3);
        pixText(banner.title, W / 2, by, Math.round(13 * U), banner.red ? '#ff3b3b' : '#9be33a', 'center');
        txt(banner.sub, W / 2, by + 18 * U, Math.max(18, Math.round(11 * U)), '#e8e6df', 'center');
        ctx.globalAlpha = 1;
      }
    }
    if (hintT > 0 && !banner) {
      hintT -= 1 / 60;
      ctx.globalAlpha = clamp(hintT, 0, 1);
      const hh = txt(usingTouch ? 'LINKS laufen  ·  RECHTS zielen – weiter ziehen = feuern' : 'WASD laufen · Maus zielen · Klick feuern · R nachladen · E benutzen', W / 2, H * 0.24, Math.max(18, Math.round(11 * U)), '#e8e6df', 'center');
      txt(curTod() === TODS.day ? 'Such die Teile für den Truck. Sie hören Schüsse.' : 'Bleib im Licht. Sie hören Schüsse.', W / 2, H * 0.24 + Math.max(hh + 4, 12 * U), Math.max(16, Math.round(9 * U)), '#8b8f98', 'center');
      ctx.globalAlpha = 1;
    }
    if (me && me.dn) {
      pixText('AM BODEN', W / 2, H / 2 - 14 * U, Math.round(12 * U), '#ff3b3b', 'center');
      txt(me.rv ? `Du wirst wiederbelebt… ${Math.round(me.rv * 100)} %` : `Ein Kumpel kann dich retten · ${me.dn} s`, W / 2, H / 2 + 4 * U, Math.max(18, Math.round(11 * U)), me.rv ? '#5dff9b' : '#e8e6df', 'center');
    } else if (me && me.d) {
      pixText('GEFRESSEN', W / 2, H / 2 - 14 * U, Math.round(12 * U), '#ff3b3b', 'center');
      txt(me.rs < 0 ? 'Keine Leben mehr – du schaust zu…' : `Respawn in ${Math.max(0, me.rs)}… · noch ${me.lv} ${me.lv === 1 ? 'Leben' : 'Leben'}`, W / 2, H / 2 + 4 * U, Math.max(18, Math.round(11 * U)), '#e8e6df', 'center');
    }
  }

  // pixel joysticks: rings rasterised at art resolution, scaled by U
  const stickSprites = new Map();
  function ringSprite(r, col, fill, dashed) {
    const key = `${r}|${col}|${fill}|${dashed}`;
    let c = stickSprites.get(key);
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = r * 2 + 3;
    const g = c.getContext('2d'); g.fillStyle = col;
    for (let y = -r - 1; y <= r + 1; y++) for (let x = -r - 1; x <= r + 1; x++) {
      const d = Math.hypot(x, y);
      const hit = fill ? d <= r : d <= r + 0.5 && d > r - 1.6;
      if (!hit) continue;
      if (dashed && Math.floor((Math.atan2(y, x) + Math.PI) * r / 3) % 2) continue;
      g.fillRect(x + r + 1, y + r + 1, 1, 1);
    }
    stickSprites.set(key, c);
    return c;
  }
  function blit(spr, cx, cy) { ctx.drawImage(spr, Math.round(cx - (spr.width * U) / 2), Math.round(cy - (spr.height * U) / 2), spr.width * U, spr.height * U); }
  function drawSticks() {
    const rA = Math.round(STICK_R / U);
    for (const s of [sticks.L, sticks.R]) {
      const active = s.id !== null, home = stickHome(s.side);
      const bx = active ? s.bx : home.x, by = active ? s.by : home.y;
      const kx = active ? s.bx + s.vx * STICK_R : bx, ky = active ? s.by + s.vy * STICK_R : by;
      const firing = s.side === 'R' && active && s.mag > 0.4;
      ctx.globalAlpha = active ? 0.95 : 0.45;
      blit(ringSprite(rA, firing ? '#ff4a3a' : '#c8c8c8', false, false), bx, by);
      if (s.side === 'R') blit(ringSprite(Math.round(rA * 0.4), '#ff4a3a', false, true), bx, by);
      ctx.globalAlpha = active ? 0.75 : 0.35;
      blit(ringSprite(Math.round(12 / U * 2), firing ? '#ff4a3a' : '#e8e6df', true, false), kx, ky);
      ctx.globalAlpha = 1;
      if (!active) txt(s.side === 'L' ? 'LAUFEN' : 'ZIELEN · FEUER', bx, by + STICK_R + 6, Math.max(14, Math.round(8 * U)), 'rgba(232,230,223,0.7)', 'center');
    }
  }
  // ============================================================ main loop (fixed 30 Hz sim, render every frame)
  let last = performance.now(), acc = 0;
  function frame(now) {
    if (Math.abs(cv.clientWidth - W) > 1 || Math.abs(cv.clientHeight - H) > 1) resize();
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
      // menus sit on the title panorama (own canvas, own loop): nothing to draw here
    }
    requestAnimationFrame(frame);
  }

  // tile figures: tiny pixel survivors (one for solo, a squad for online)
  (function tileArt() {
    const FIG = ['..hhh..', '.hhhhh.', '..sss..', '..sss..', '.ccccc.', 'cccccccg', 'c.ccc.gg', 's.ccc...', '..ppp..', '..p.p..', '..p.p..', '.bb.bb.'];
    const PAL = [{ h: '#3a2a1e', s: '#e0a880', c: '#6a8a3a', p: '#3e4a5a', b: '#2a2220', g: '#20222a' }, { h: '#c8a040', s: '#c89070', c: '#b05a3a', p: '#4a3e36', b: '#2a2220', g: '#20222a' }, { h: '#1e1a18', s: '#a87050', c: '#3a6a8a', p: '#3a3a42', b: '#2a2220', g: '#20222a' }];
    document.querySelectorAll('canvas.tile-ic').forEach((cv) => {
      const n = +cv.dataset.n, k = 4, w = 9;
      cv.width = (n === 1 ? w : w * 3 - 2) * k; cv.height = 13 * k;
      const g = cv.getContext('2d');
      const order = n === 1 ? [[0, 0, 0]] : [[2, 0, 1], [1, w * 2 - 2, 1], [0, w - 1, 0]];
      for (const [pi, ox, oy] of order) FIG.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === '.') return;
        g.fillStyle = '#000'; g.fillRect((ox + x + 1) * k, (oy + y + 1) * k, k, k);
      }));
      for (const [pi, ox, oy] of order) FIG.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === '.') return;
        g.fillStyle = PAL[pi][ch]; g.fillRect((ox + x) * k, (oy + y) * k, k, k);
      }));
    });
  })();
  ZTitle.mount($('#title-art'));
  ZTitle.run(true);
  resize();
  net.connect();
  setInterval(() => net.ping(), 2500);
  requestAnimationFrame(frame);
  // debug handle for automated tests
  window.__zi = { get session() { return session; }, get snap() { return snap; }, get map() { return MAP; }, get ents() { return ents; }, net };
})();
