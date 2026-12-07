/* ZOMBIMPOSTER – outro film after a won escape: a short pixel-art clip, drawn live on a 256×144 canvas.
 *  A  inside the helicopter: the survivors on the bench, relieved, the burning city below the open door
 *  B  outside: the helicopter crosses the moon, away from the city
 *  C  close-up of one of them in the red night light (nobody can tell who): he smiles, the camera pushes in
 *  D  his eyes – in imposter rounds they are not human any more
 *  ENDE
 * ZOutro.play({ players: [{ id, n, c: '#rrggbb' }], twist, sfx }, done) · ZOutro.stop()
 */
(function () {
  'use strict';
  const W = 256, H = 144, BAR = 16, LEN = 24; // seconds, matches Sim.POST.FILM
  const SHOT = { A: 0, B: 8, C: 13, D: 18.6, END: 21.8 };
  let run = null;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (f) => f * f * (3 - 2 * f);
  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  function shade(hex, k) { // k < 1 darker, > 1 lighter
    const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const f = (v) => clamp(Math.round(k < 1 ? v * k : v + (255 - v) * (k - 1)), 0, 255);
    return `rgb(${f(r)},${f(g)},${f(b)})`;
  }

  // ------------------------------------------------------------------ shot A: the cabin
  const SKINS = ['#e0b08a', '#c68e64', '#8d5a3a', '#f0c8a0', '#a8724c', '#d8a07a'];
  const HAIRS = ['#2a1a10', '#6a3a1a', '#0e0e10', '#c8a050', '#3a2a20', '#8a2a1a'];

  function cityBelow(g, t, x0, y0, w, h, speed) {
    // night sky, moon, then the city far below drifting past the door
    const sky = g.createLinearGradient(0, y0, 0, y0 + h);
    sky.addColorStop(0, '#0a0e22'); sky.addColorStop(0.55, '#1c1a3a'); sky.addColorStop(1, '#3a1a22');
    g.fillStyle = sky; g.fillRect(x0, y0, w, h);
    g.fillStyle = '#cfd8ff';
    for (let i = 0; i < 18; i++) { const sx = x0 + ((rnd(i) * w - t * speed * 0.1) % w + w) % w, sy = y0 + rnd(i + 50) * h * 0.4; if (Math.sin(t * 3 + i) > -0.6) g.fillRect(Math.round(sx), Math.round(sy), 1, 1); }
    g.fillStyle = '#e8ecff'; g.fillRect(x0 + w - 18, y0 + 6, 7, 7); g.fillStyle = '#c0c8e8'; g.fillRect(x0 + w - 16, y0 + 8, 2, 2);
    // ground: blocks of the city, lit windows, fires with smoke
    const gy = y0 + h * 0.62;
    g.fillStyle = '#120c14'; g.fillRect(x0, gy, w, h - (gy - y0));
    for (let i = 0; i < 40; i++) {
      const bx = x0 + ((i * 23 - t * speed) % (w + 60) + w + 60) % (w + 60) - 30, bw = 10 + rnd(i) * 14, bh = 4 + rnd(i + 9) * 10;
      g.fillStyle = '#1e1622'; g.fillRect(Math.round(bx), Math.round(gy + 6 + rnd(i + 3) * (h * 0.3) - bh), Math.round(bw), Math.round(bh));
      if (rnd(i + 17) > 0.55) { g.fillStyle = rnd(i + 5) > 0.5 ? '#ffd27a' : '#8a6a3a'; g.fillRect(Math.round(bx + 2), Math.round(gy + 8 + rnd(i + 3) * (h * 0.3) - bh), 1, 1); }
      if (rnd(i + 31) > 0.82) { // fire
        const fx = Math.round(bx + bw / 2), fy = Math.round(gy + 4 + rnd(i + 3) * (h * 0.3) - bh);
        g.fillStyle = 'rgba(255,110,30,0.25)'; g.fillRect(fx - 4, fy - 3, 9, 6);
        g.fillStyle = Math.sin(t * 20 + i) > 0 ? '#ff9a2a' : '#ff5a1a'; g.fillRect(fx - 1, fy - 2, 3, 2);
        g.fillStyle = 'rgba(60,50,60,0.5)'; for (let k = 1; k < 6; k++) g.fillRect(fx - 1 + Math.round(Math.sin(t + k) * k * 0.6), fy - 2 - k * 3, 3, 3);
      }
    }
  }

  // a survivor sitting on the bench (side-on, facing the camera), ~22 px tall
  function sitter(g, x, y, col, skin, hair, pose) {
    const b = pose.breath, R = (dx, dy, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x + dx), Math.round(y + dy), w, h); };
    // legs + boots
    R(-4, 0, 3, 7, '#2a2c36'); R(1, 0, 3, 7, '#2a2c36'); R(-5, 6, 4, 2, '#151518'); R(1, 6, 4, 2, '#151518');
    // torso (jacket in the player's colour), breathing
    const ty = -9 - b;
    R(-5, ty, 10, 10 + b, shade(col, 0.75)); R(-5, ty, 10, 2, shade(col, 1.15)); R(-1, ty + 1, 2, 9, shade(col, 0.55));
    // arms: resting on the knees, or reaching out for the fist bump, or a thumbs up
    if (pose.reach) { R(5, ty + 3, 3 + pose.reach, 2, shade(col, 0.7)); R(7 + pose.reach, ty + 2, 2, 3, skin); }
    else if (pose.left) { R(-8 - pose.left, ty + 3, 3 + pose.left, 2, shade(col, 0.7)); R(-10 - pose.left, ty + 2, 2, 3, skin); }
    else if (pose.thumb) { R(5, ty + 1, 2, 6, shade(col, 0.7)); R(5, ty - 2, 2, 3, skin); R(6, ty - 4, 1, 2, skin); }
    else { R(-6, ty + 2, 2, 7, shade(col, 0.6)); R(4, ty + 2, 2, 7, shade(col, 0.6)); R(-6, ty + 8, 2, 2, skin); R(4, ty + 8, 2, 2, skin); }
    // head, tilted back when relieved
    const hy = ty - 8 + (pose.back ? -1 : 0), hx = pose.back ? 1 : 0;
    R(-3 + hx, hy, 7, 7, skin); R(-3 + hx, hy, 7, 2, hair); R(-4 + hx, hy + 1, 1, 3, hair);
    // face: eyes closed (relief) or open, mouth: smile / laugh
    if (pose.closed) { R(-2 + hx, hy + 3, 2, 1, '#3a2018'); R(1 + hx, hy + 3, 2, 1, '#3a2018'); }
    else { R(-2 + hx, hy + 3, 1, 1, '#120c08'); R(2 + hx, hy + 3, 1, 1, '#120c08'); }
    if (pose.laugh) { R(-1 + hx, hy + 5, 3, 1, '#3a0e0e'); R(-1 + hx, hy + 5, 3, 1, Math.floor(pose.t * 8) % 2 ? '#3a0e0e' : '#6a1a1a'); }
    else if (pose.smile) { R(-1 + hx, hy + 5, 3, 1, '#5a2a1a'); R(-2 + hx, hy + 4, 1, 1, '#5a2a1a'); R(2 + hx, hy + 4, 1, 1, '#5a2a1a'); }
    else R(0 + hx, hy + 5, 2, 1, '#5a2a1a');
    // dirt and a bandage: they went through hell
    R(1 + hx, hy + 1, 2, 1, '#e8e0d0');
  }

  function shotA(g, t, P) {
    const f = t - SHOT.A, sh = Math.round(Math.sin(f * 40) * 0.6); // the airframe shakes with the rotor
    g.save(); g.translate(0, sh);
    // the open door (left) shows the night and the city
    cityBelow(g, f, 6, BAR, 58, H - BAR * 2, 26);
    // cabin wall, ribs, seat net, a small warm lamp
    g.fillStyle = '#1a1e28'; g.fillRect(64, BAR - 2, W - 64, H);
    for (let x = 70; x < W; x += 22) { g.fillStyle = '#232836'; g.fillRect(x, BAR, 3, H); g.fillStyle = '#12151c'; g.fillRect(x + 3, BAR, 1, H); }
    g.fillStyle = '#2e3446'; for (let x = 66; x < W; x += 4) for (let y = 40; y < 74; y += 4) g.fillRect(x, y, 1, 1);
    g.fillStyle = '#0c0e14'; g.fillRect(0, BAR, 6, H); g.fillRect(64, BAR, 4, H); // door frame
    g.fillStyle = '#ffcf7a'; g.fillRect(160, BAR + 2, 6, 2);
    const lamp = g.createRadialGradient(163, BAR + 4, 2, 163, BAR + 4, 70); lamp.addColorStop(0, 'rgba(255,200,120,0.22)'); lamp.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = lamp; g.fillRect(90, BAR, 150, 90);
    // floor + bench
    g.fillStyle = '#10131a'; g.fillRect(64, 104, W, H); g.fillStyle = '#3a3f4e'; g.fillRect(74, 92, W - 84, 4); g.fillStyle = '#242836'; g.fillRect(74, 96, W - 84, 2);
    // the survivors
    const n = P.players.length, span = Math.min(30, (W - 110) / Math.max(1, n - 1));
    const x0 = 160 - (span * (n - 1)) / 2;
    P.players.forEach((p, i) => {
      const k = i + f * 0.3, pose = { t: f, breath: f < 3.5 ? (Math.sin(f * 5 + i) > 0 ? 1 : 0) : Math.sin(f * 1.6 + i) > 0.6 ? 1 : 0 };
      pose.closed = f > 2 && f < 4.2 + i * 0.4;
      pose.back = f > 3 && (i % 2 === 0);
      pose.smile = f > 4;
      if (n > 1 && f > 4.6 && f < 6.2) { if (i === 0) pose.reach = Math.round(clamp((f - 4.6) * 8, 0, 4)); if (i === 1) pose.left = Math.round(clamp((f - 4.6) * 8, 0, 4)); }
      if (i === n - 1 && n > 2 && f > 5.4) pose.thumb = 1;
      if (f > 6 && i % 2 === 1) pose.laugh = 1;
      sitter(g, x0 + i * span, 90, p.c, SKINS[p.id % SKINS.length], HAIRS[(p.id * 3) % HAIRS.length], pose);
      if (k < 0) return;
    });
    // headset cables swaying, dust in the lamp light
    g.fillStyle = 'rgba(255,220,160,0.5)'; for (let i = 0; i < 10; i++) g.fillRect(Math.round(100 + rnd(i) * 130 + Math.sin(f + i) * 4), Math.round(BAR + 6 + ((rnd(i + 4) * 70 + f * 3) % 70)), 1, 1);
    g.restore();
    if (f < 3.6) caption(g, '03:12 · ÜBER DEM ASH DISTRICT', clamp(Math.min(f - 0.6, 3.6 - f), 0, 1));
  }

  // ------------------------------------------------------------------ shot B: the helicopter crosses the moon
  function shotB(g, t, P) {
    const f = t - SHOT.B;
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#05081a'); sky.addColorStop(0.6, '#1a1838'); sky.addColorStop(1, '#4a1c24');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = '#cfd8ff'; for (let i = 0; i < 50; i++) if (Math.sin(f * 2 + i * 7) > -0.7) g.fillRect(Math.round(rnd(i) * W), Math.round(rnd(i + 99) * H * 0.6), 1, 1);
    // the moon, big
    const mx = 160 - f * 2, my = 52;
    g.fillStyle = 'rgba(220,230,255,0.08)'; g.beginPath(); g.arc(mx, my, 34, 0, 7); g.fill();
    g.fillStyle = '#e4e8f8'; g.beginPath(); g.arc(mx, my, 24, 0, 7); g.fill();
    g.fillStyle = '#c4cae0'; [[-8, -6, 5], [6, 4, 4], [-2, 10, 3], [10, -10, 2]].forEach(([dx, dy, r]) => { g.beginPath(); g.arc(mx + dx, my + dy, r, 0, 7); g.fill(); });
    // the city burning on the horizon, behind them
    for (let i = 0; i < 60; i++) {
      const bx = (i * 9 - f * 6) % (W + 40) - 20, bh = 6 + rnd(i) * 22;
      g.fillStyle = '#0c0810'; g.fillRect(Math.round(bx), Math.round(H - BAR - bh), 9, Math.round(bh) + BAR);
      if (rnd(i + 3) > 0.7) { g.fillStyle = '#5a3a1a'; g.fillRect(Math.round(bx + 3), Math.round(H - BAR - bh + 3), 1, 1); }
    }
    g.fillStyle = 'rgba(255,90,30,0.18)'; g.fillRect(0, H - BAR - 26, W, 26);
    for (let i = 0; i < 5; i++) { const fx = (i * 61 + 20 - f * 6) % (W + 40) - 20; g.fillStyle = Math.sin(f * 15 + i) > 0 ? '#ff8a2a' : '#ff4a1a'; g.fillRect(Math.round(fx), H - BAR - 14 - (i % 3) * 3, 3, 3); }
    // the helicopter: dark silhouette against the moon, rotor flicker, blinking lights, the open door glowing
    const hx = -40 + f * 58, hy = 60 + Math.sin(f * 1.5) * 3;
    const R = (dx, dy, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(hx + dx), Math.round(hy + dy), w, h); };
    R(-14, -4, 26, 10, '#0a0a10'); R(10, -2, 6, 7, '#0a0a10'); R(-34, -1, 22, 3, '#0a0a10'); R(-37, -6, 4, 8, '#0a0a10'); // body, nose, tail boom, fin
    R(8, -2, 5, 4, '#2a3a5a'); // cockpit glass
    R(-6, -2, 9, 6, '#ffcf7a'); // open door, warm light
    R(-5, -1, 2, 4, '#3a2a20'); R(-2, 0, 2, 4, '#2a2a3a'); R(1, -1, 2, 4, '#3a2a20'); // people inside
    R(-12, 6, 22, 1, '#0a0a10'); R(-10, 5, 1, 2, '#0a0a10'); R(6, 5, 1, 2, '#0a0a10'); // skids
    R(-1, -7, 2, 3, '#0a0a10');
    const rw = Math.floor(f * 30) % 2 ? 46 : 38; R(-rw / 2, -8, rw, 1, 'rgba(20,20,30,0.9)');
    if (Math.floor(f * 2) % 2) { R(-38, -6, 1, 1, '#ff3a22'); R(15, 1, 1, 1, '#5dff9b'); }
    // little cloud wisps passing in front
    g.fillStyle = 'rgba(160,160,200,0.18)'; for (let i = 0; i < 4; i++) g.fillRect(Math.round((i * 90 - f * 30) % (W + 80) + W - 40 - W), 80 + i * 9, 50, 3);
  }

  // ------------------------------------------------------------------ shots C + D: the close-up
  // a 64×64 portrait drawn once per state; hood up and red night light, so you can't tell who it is
  function portrait(state) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), R = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    const skin = '#c89878', sk2 = '#a87858', sk3 = '#8a5a42', zt = state.zombie;
    // shoulders + hood
    R(6, 50, 52, 14, '#2a2a34'); R(10, 48, 44, 4, '#33333f'); R(28, 52, 8, 12, '#1c1c24');
    R(14, 6, 36, 46, '#2e2e3a'); R(12, 12, 40, 36, '#2e2e3a'); R(16, 4, 32, 4, '#2e2e3a'); R(15, 10, 2, 36, '#3a3a48'); R(47, 10, 2, 36, '#24242e');
    // face
    R(20, 14, 24, 32, skin); R(19, 18, 26, 24, skin); R(22, 44, 20, 4, skin); R(24, 47, 16, 2, sk2);
    R(20, 14, 24, 3, '#1c1410'); R(22, 17, 6, 1, '#1c1410'); R(37, 17, 5, 1, '#1c1410'); // hair under the hood
    R(19, 24, 2, 14, sk2); R(43, 24, 2, 14, sk2); R(30, 30, 4, 8, sk2); R(31, 36, 3, 1, sk3); // cheeks, nose
    // dirt, a cut, a bandage on the neck (with a dark stain)
    R(23, 40, 3, 1, sk3); R(39, 21, 1, 4, '#7a2a22'); R(26, 47, 10, 3, '#d8d0c0'); R(30, 48, 3, 2, zt ? '#3a4a1a' : '#8a2a22');
    // brows
    R(23, 22, 8, 2, '#2a1a12'); R(34, 22, 8, 2, '#2a1a12');
    if (state.smile > 0.5) { R(23, 21, 2, 1, '#2a1a12'); R(40, 21, 2, 1, '#2a1a12'); }
    // eyes
    const eye = (x) => {
      if (state.closed) { R(x, 27, 7, 1, '#3a2018'); R(x + 1, 28, 5, 1, sk2); return; }
      R(x, 25, 7, 5, zt ? '#c8c890' : '#f0ece0'); R(x, 25, 7, 1, sk3); R(x - 1, 26, 1, 3, sk2); // lid shade
      if (zt) { R(x, 30, 7, 1, '#6a7a52'); R(x + 1, 29, 1, 1, '#a84030'); R(x + 5, 26, 1, 1, '#a84030'); } // grey rings, red veins
      const ix = x + 2 + state.look;
      R(ix, 26, 3, 3, zt ? '#9aff3a' : '#5a3a22');
      R(ix + 1, 26 + (zt ? 0 : 1), 1, zt ? 3 : 1, '#0a0a08'); // a slit for the infected, a round pupil otherwise
      if (!zt) R(ix + 2, 26, 1, 1, '#fffaf0');
    };
    eye(23); eye(35);
    // mouth: neutral → relieved smile → grin
    if (state.smile > 1.5) { R(26, 40, 13, 2, '#3a0e0e'); R(27, 40, 11, 1, '#f0e8d8'); R(25, 39, 1, 1, '#5a2a1a'); R(39, 39, 1, 1, '#5a2a1a'); }
    else if (state.smile > 0.5) { R(27, 41, 11, 1, '#5a2a1a'); R(25, 40, 2, 1, '#5a2a1a'); R(38, 40, 2, 1, '#5a2a1a'); }
    else R(28, 41, 9, 1, '#5a2a1a');
    return c;
  }
  const cache = new Map();
  const face = (st) => { const k = JSON.stringify(st); if (!cache.has(k)) cache.set(k, portrait(st)); return cache.get(k); };

  function closeUp(g, t, P) {
    const f = t - SHOT.C, inD = t >= SHOT.D;
    // what the face does: eyes closed, relieved, opens them, smiles, grins; in D the eyes turn
    const fd = t - SHOT.D;
    const st = { closed: f < 1.4, smile: f > 1.8 ? (f > 3.6 ? 2 : 1) : 0, look: f > 2.6 && f < 3.4 ? -1 : 0, zombie: false };
    if (inD) { st.closed = false; st.smile = 2; st.look = 0; st.zombie = P.twist && fd > 1.1; }
    if (inD && fd > 0.9 && fd < 1.1) st.closed = true; // a blink – and then…
    const img = face(st);
    // push-in: medium close-up → close-up; in D the eyes fill the frame
    let z, cx, cy;
    if (!inD) { const e = ease(clamp(f / 5.6, 0, 1)); z = 1.7 + e * 1.6; cx = 32; cy = 32 - e * 4; }
    else { const e = ease(clamp(fd / 2.8, 0, 1)); z = 4.2 + e * 2.6; cx = 32; cy = 27; }
    const shake = Math.round(Math.sin(t * 40) * 0.5);
    g.fillStyle = '#12060a'; g.fillRect(0, 0, W, H);
    // the cabin behind him, out of focus: blobs of red light and a door edge with the night
    g.fillStyle = '#2a0c12'; for (let i = 0; i < 6; i++) g.fillRect(Math.round(rnd(i) * W), Math.round(BAR + rnd(i + 8) * 90), 30, 30);
    g.fillStyle = '#ff3030'; if (!inD) g.fillRect(W - 40, BAR + 6, 4, 2);
    g.imageSmoothingEnabled = false;
    const dw = 64 * z, dx = Math.round(W / 2 - cx * z), dy = Math.round(H / 2 - cy * z + shake);
    g.drawImage(img, dx, dy, dw, dw);
    // red night light over everything (so the jacket colour gives nobody away)
    g.globalCompositeOperation = 'multiply'; g.fillStyle = '#ff8a86'; g.fillRect(0, 0, W, H);
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.75)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    // the infected eyes glow through the red light
    if (st.zombie) {
      const pulse = clamp((fd - 1.1) * 0.6, 0, 0.28) + 0.08 * Math.sin(fd * 9); // creeps in
      [23, 35].forEach((x) => {
        const ex = dx + (x + 3.5) * z, ey = dy + 27.5 * z, gr = g.createRadialGradient(ex, ey, 1, ex, ey, 5 * z);
        gr.addColorStop(0, `rgba(160,255,60,${pulse})`); gr.addColorStop(1, 'rgba(160,255,60,0)');
        g.fillStyle = gr; g.fillRect(ex - 6 * z, ey - 6 * z, 12 * z, 12 * z);
        g.fillStyle = '#b8ff4a'; g.fillRect(Math.round(dx + (x + 2) * z), Math.round(dy + 26 * z), Math.round(3 * z), Math.round(3 * z));
        g.fillStyle = '#0a0a08'; g.fillRect(Math.round(dx + (x + 3) * z), Math.round(dy + 26 * z), Math.round(z), Math.round(3 * z));
      });
    }
    // light rotor flicker, film grain
    if (Math.floor(t * 9) % 2) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 0, W, H); }
    for (let i = 0; i < 70; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)'; g.fillRect((Math.random() * W) | 0, (Math.random() * H) | 0, 1, 1); }
  }

  function caption(g, s, a) {
    if (a <= 0) return;
    g.globalAlpha = a; g.fillStyle = '#c8c4b8'; g.font = '8px "Press Start 2P", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(s, W / 2, H - BAR / 2); g.globalAlpha = 1;
  }

  function frame(g, t, P) {
    g.imageSmoothingEnabled = false;
    if (t < SHOT.B) shotA(g, t, P);
    else if (t < SHOT.C) shotB(g, t, P);
    else if (t < SHOT.END) closeUp(g, t, P);
    else { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
    // letterbox
    g.fillStyle = '#000'; g.fillRect(0, 0, W, BAR); g.fillRect(0, H - BAR, W, BAR);
    // cuts: short fades to black between shots
    const cuts = [SHOT.A, SHOT.B, SHOT.C], d = Math.min(...cuts.map((c) => Math.abs(t - c)));
    if (d < 0.35) { g.fillStyle = `rgba(0,0,0,${1 - d / 0.35})`; g.fillRect(0, 0, W, H); }
    if (t >= SHOT.END) {
      const a = clamp((t - SHOT.END - 0.5) / 0.8, 0, 1);
      g.globalAlpha = a; g.fillStyle = '#e8e6df'; g.font = '16px "Press Start 2P", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('ENDE', W / 2, H / 2 - 4);
      if (P.twist && t > SHOT.END + 1.4) { g.globalAlpha = clamp((t - SHOT.END - 1.4) / 0.6, 0, 1); g.fillStyle = '#9aff3a'; g.font = '8px "Press Start 2P", monospace'; g.fillText('...ODER?', W / 2, H / 2 + 14); }
      g.globalAlpha = 1;
    }
  }

  // sound: rotor thumps, a heartbeat for the close-up, a sting when the eyes turn
  function audio(t, P, st) {
    const S = P.sfx;
    if (!S) return;
    if (t < SHOT.END) {
      const every = t < SHOT.C ? 0.11 : 0.16, v = t < SHOT.C ? 0.35 : 0.12;
      if (t - st.rotor >= every) { st.rotor = t; S.rotor(v); }
    }
    if (t > SHOT.C + 1 && t < SHOT.END) {
      const beat = t >= SHOT.D ? 0.55 : 0.85;
      if (t - st.beat >= beat) { st.beat = t; S.tone(0.3, 70, 45, 0.1); setTimeout(() => S.tone(0.22, 62, 40, 0.1), 140); }
    }
    if (P.twist && !st.sting && t > SHOT.D + 1.1) { st.sting = true; S.growl(0.9, 0.45); S.tone(0.2, 880, 830, 1.2, 'sawtooth'); S.tone(0.2, 932, 900, 1.2, 'sawtooth'); }
    if (!st.end && t > SHOT.END) { st.end = true; S.tone(0.25, 110, 55, 1.6, 'triangle'); }
  }

  function play(P, done) {
    stop();
    const root = document.createElement('div'); root.id = 'outro';
    root.innerHTML = '<canvas width="' + W + '" height="' + H + '"></canvas><button class="outro-skip">Überspringen ›</button>';
    document.body.appendChild(root);
    const cv = root.querySelector('canvas'), g = cv.getContext('2d');
    const t0 = performance.now(), st = { rotor: 0, beat: 0 };
    run = { root, raf: 0, done, finished: false };
    const finish = () => { if (!run || run.finished) return; const d = run.done; run.finished = true; stop(); if (d) d(); };
    root.querySelector('.outro-skip').addEventListener('click', (e) => { e.stopPropagation(); finish(); });
    const loop = () => {
      if (!run) return;
      const t = (performance.now() - t0) / 1000 + (P.from || 0);
      frame(g, Math.min(t, LEN), P);
      audio(t, P, st);
      if (t >= LEN) return finish();
      run.raf = requestAnimationFrame(loop);
    };
    loop();
  }
  function stop() {
    if (!run) return;
    cancelAnimationFrame(run.raf);
    run.root.remove();
    run = null;
  }

  window.ZOutro = { play, stop, frame, LEN, SHOT, W, H, get playing() { return !!run; } };
})();
