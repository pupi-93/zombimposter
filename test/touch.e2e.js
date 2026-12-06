// ZOMBIMPOSTER – mobile touch test: real touch events on emulated phones (portrait + landscape).
// Checks: move stick, aim stick, E/R buttons, level-up cards (layout + tap). Screenshots → test/screens/
// Run: node test/touch.e2e.js   (needs playwright + chromium; ZI_DEVICES="Pixel 7,iPhone 13" to pick devices)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const PUBLIC = path.join(__dirname, '..', 'public');
const SHOTS = path.join(__dirname, 'screens');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const DEVICES = (process.env.ZI_DEVICES || 'iPhone 13,iPhone 13 landscape,iPhone SE,iPhone SE landscape,Pixel 7,Pixel 7 landscape')
  .split(',').map((s) => s.trim()).filter(Boolean);
const STICK_R = 56; // keep in sync with client.js

// ---------------------------------------------------------------- tiny static server for public/
function serve() {
  const srv = http.createServer((req, res) => {
    let url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/') url = '/index.html';
    const file = path.normalize(path.join(PUBLIC, url));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

// ---------------------------------------------------------------- helpers
const fails = [];
function check(dev, cond, msg) {
  if (!cond) fails.push(`${dev}: ${msg}`);
  console.log(`  ${cond ? '✓' : '✗'} ${msg}`);
}
const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * 180 / Math.PI;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// raw touch events through CDP (Playwright's touchscreen only taps) – Chromium turns them into pointer events
async function touch(cdp, type, pts) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id || 0, radiusX: 4, radiusY: 4, force: 1 })) });
}
async function drag(cdp, from, to, holdMs = 250, id = 0) {
  await touch(cdp, 'touchStart', [{ ...from, id }]);
  for (let i = 1; i <= 6; i++) {
    await touch(cdp, 'touchMove', [{ x: from.x + (to.x - from.x) * i / 6, y: from.y + (to.y - from.y) * i / 6, id }]);
    await sleep(16);
  }
  await sleep(holdMs);
}

// record every input the client hands to the simulation
async function hookInputs(page) {
  await page.evaluate(() => {
    const s = window.__zi.session;
    window.__inputs = [];
    const orig = s.tick.bind(s);
    s.tick = (inp) => { window.__inputs.push({ ...inp }); return orig(inp); };
  });
}
const takeInputs = (page) => page.evaluate(() => { const a = window.__inputs; window.__inputs = []; return a; });

// keep the run calm and deterministic: no zombies near, player can't die
async function godMode(page) {
  await page.evaluate(() => {
    const g = window.__zi.session.game;
    const p = g.players.get(1);
    p.inv = 1e9; // spawn invulnerability for the whole test
    g.zombies.length = 0;
  }).catch(() => {});
}

async function runDevice(browser, name, base) {
  const desc = devices[name];
  if (!desc) throw new Error(`unknown device "${name}"`);
  console.log(`\n${name} (${desc.viewport.width}×${desc.viewport.height})`);
  const ctx = await browser.newContext({ ...desc });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // offline: no game server, no PeerJS, no web fonts
  await page.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "window.ZI_SERVER='ws://127.0.0.1:9';" }));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const cdp = await ctx.newCDPSession(page);
  const tag = name.replace(/\s+/g, '-');

  await page.goto(base);
  await page.locator('#btn-press').tap();
  await page.locator('#btn-go-solo').tap();
  await page.locator('#btn-solo').tap();
  await page.waitForFunction(() => window.__zi.session && window.__zi.snap);
  await sleep(600);
  await godMode(page);
  await hookInputs(page);

  const box = await page.locator('#game').boundingBox();
  const vp = page.viewportSize();
  check(name, box.width > 0 && Math.abs(box.width - vp.width) < 2 && box.height <= vp.height + 1, `Canvas füllt den Bildschirm (${Math.round(box.width)}×${Math.round(box.height)})`);
  // canvas CSS px == client px here (box is the canvas), stick home: see stickHome() in client.js
  const homeL = { x: box.x + STICK_R + 48, y: box.y + box.height - (STICK_R + 44) };
  const homeR = { x: box.x + box.width - (STICK_R + 48), y: box.y + box.height - (STICK_R + 44) };

  // ---- move stick: every direction, also the cramped down-left
  const dirs = { rechts: 0, unten: 90, links: 180, oben: -90, 'unten-links': 135 };
  for (const [label, deg] of Object.entries(dirs)) {
    const a = deg * Math.PI / 180;
    const from = homeL, to = { x: homeL.x + Math.cos(a) * STICK_R * 0.9, y: homeL.y + Math.sin(a) * STICK_R * 0.9 };
    const p0 = await page.evaluate(() => ({ ...window.__zi.session.me }));
    await takeInputs(page);
    await drag(cdp, from, to, 300);
    const ins = (await takeInputs(page)).filter((i) => Math.hypot(i.mx, i.my) > 0.3);
    const p1 = await page.evaluate(() => ({ ...window.__zi.session.me }));
    await touch(cdp, 'touchEnd', []);
    const last = ins[ins.length - 1];
    const got = last ? Math.atan2(last.my, last.mx) * 180 / Math.PI : NaN;
    check(name, last && angDiff(got * Math.PI / 180, a) < 12, `Bewegung ${label}: Stick-Richtung ${last ? Math.round(got) + '°' : '—'} (soll ${deg}°)`);
    if (last && (label === 'rechts' || label === 'links')) {
      const moved = (p1.x - p0.x) * Math.cos(a) + (p1.y - p0.y) * Math.sin(a);
      check(name, moved > 3 || Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1, `Figur läuft ${label} (${moved.toFixed(1)} px${Math.hypot(p1.x - p0.x, p1.y - p0.y) < 1 ? ', Wand' : ''})`);
    }
    if (label === 'unten-links') { await page.screenshot({ path: path.join(SHOTS, `${tag}-stick.png`) }); }
    await sleep(80);
  }
  // stick released → stand still
  await sleep(100); await takeInputs(page); await sleep(150);
  const idle = await takeInputs(page);
  check(name, idle.length > 0 && idle.every((i) => i.mx === 0 && i.my === 0), 'Loslassen stoppt die Figur');

  // ---- aim stick (base follows the thumb): small push = aim, far push = fire
  await drag(cdp, homeR, { x: homeR.x - STICK_R * 0.3, y: homeR.y }, 200, 1);
  let ins = await takeInputs(page);
  let last = ins[ins.length - 1] || {};
  check(name, (last.ax || 0) < -0.1 && !last.fire, `Zielstick leicht: zielt nach links, schießt nicht (ax ${last.ax != null ? last.ax.toFixed(2) : '—'})`);
  await touch(cdp, 'touchMove', [{ x: homeR.x - STICK_R * 1.5, y: homeR.y - 10, id: 1 }]);
  await sleep(250);
  ins = await takeInputs(page); last = ins[ins.length - 1] || {};
  check(name, last.fire && last.ax < -0.5, `Zielstick weit: schießt nach links (ax ${last.ax != null ? last.ax.toFixed(2) : '—'})`);
  await touch(cdp, 'touchEnd', []);

  // ---- both sticks at once (two thumbs)
  await touch(cdp, 'touchStart', [{ ...homeL, id: 2 }, { ...homeR, id: 3 }]);
  await touch(cdp, 'touchMove', [{ x: homeL.x, y: homeL.y - STICK_R, id: 2 }, { x: homeR.x - STICK_R, y: homeR.y, id: 3 }]);
  await sleep(250);
  ins = await takeInputs(page); last = ins[ins.length - 1] || {};
  check(name, last.my < -0.5 && last.fire, 'Zwei Daumen: laufen + schießen gleichzeitig');
  await touch(cdp, 'touchEnd', []);
  await sleep(100);

  // ---- E / R buttons: on screen, clear of the stick zones, they react
  for (const [sel, key, label] of [['#btn-use', 'use', 'E'], ['#btn-reload', 'reload', 'R']]) {
    const b = await page.locator(sel).boundingBox();
    const inside = b && b.x >= 0 && b.y >= 0 && b.x + b.width <= vp.width && b.y + b.height <= vp.height;
    check(name, inside, `${label}-Button sichtbar im Bildschirm`);
    if (!b) continue;
    check(name, b.width >= 40 && b.height >= 40, `${label}-Button groß genug (${Math.round(b.width)} px)`);
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const dL = Math.hypot(cx - homeL.x, cy - homeL.y), dR = Math.hypot(cx - homeR.x, cy - homeR.y);
    check(name, Math.min(dL, dR) > STICK_R + b.width / 2, `${label}-Button überdeckt keinen Stick (Abstand ${Math.round(Math.min(dL, dR))} px, nötig ${Math.round(STICK_R + b.width / 2)})`);
    await takeInputs(page);
    await touch(cdp, 'touchStart', [{ x: cx, y: cy, id: 4 }]);
    await sleep(200);
    ins = await takeInputs(page);
    await touch(cdp, 'touchEnd', []);
    check(name, ins.some((i) => i[key]), `${label}-Button reagiert auf Tippen`);
    check(name, ins.every((i) => i.mx === 0 && i.my === 0 && !i.fire), `${label}-Button löst keinen Stick aus`);
  }
  await page.screenshot({ path: path.join(SHOTS, `${tag}-hud.png`) });

  // ---- every card's text must fit (offers are random – go through all of them, longest texts last)
  const clippedCards = await page.evaluate(async () => {
    const g = window.__zi.session.game, p = g.players.get(1), Z = window.ZSim;
    const st = document.createElement('style');
    st.textContent = '.card, .cards-title { animation: none !important; }';
    document.head.appendChild(st);
    const ids = Z.CARDS.map((c, i) => i).sort((a, b) => Z.CARDS[a].desc.length - Z.CARDS[b].desc.length);
    const bad = [];
    for (let k = 0; k < ids.length; k += 3) {
      const of = ids.slice(k, k + 3);
      while (of.length < 3) of.unshift(ids[of.length]);
      p.offer = of; p.offerT = Z.C.CARD_T;
      await new Promise((r) => setTimeout(r, 120));
      for (const e of document.querySelectorAll('#cards .card')) {
        const r = e.getBoundingClientRect();
        if ([...e.querySelectorAll('b,.desc')].some((t) => t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().bottom > r.bottom + 1)) bad.push(e.querySelector('b').textContent);
        if (r.top < 0 || r.left < 0 || r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5) bad.push(e.querySelector('b').textContent + ' (ragt raus)');
      }
    }
    p.offer = null; p.pendLv = 0;
    await new Promise((r) => setTimeout(r, 120));
    st.remove();
    return [...new Set(bad)];
  });
  check(name, clippedCards.length === 0, `Text aller Karten passt${clippedCards.length ? ' – abgeschnitten: ' + clippedCards.join(', ') : ''}`);

  // ---- level-up cards: force an offer, check layout, tap the middle one
  await page.evaluate(() => { const g = window.__zi.session.game, p = g.players.get(1); p.pendLv = 1; g.offerCards(p); });
  await page.waitForSelector('#cards:not(.hidden) .card');
  await sleep(700); // deal animation
  const cards = await page.$$eval('#cards .card', (els) => els.map((e) => {
    const r = e.getBoundingClientRect(), d = e.querySelector('.desc'), b = e.querySelector('b');
    return { x: r.x, y: r.y, w: r.width, h: r.height, desc: d ? parseFloat(getComputedStyle(d).fontSize) : 0, name: b ? parseFloat(getComputedStyle(b).fontSize) : 0,
      clipped: [...e.querySelectorAll('b,.desc')].some((t) => t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().bottom > r.bottom + 1) };
  }));
  check(name, cards.length === 3, `3 Level-up-Karten (${cards.length})`);
  check(name, cards.every((c) => c.x >= 0 && c.y >= 0 && c.x + c.w <= vp.width + 0.5 && c.y + c.h <= vp.height + 0.5), 'Karten komplett im Bildschirm');
  const overlap = cards.some((a, i) => cards.some((b, j) => j > i && a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1));
  check(name, !overlap, 'Karten überlappen nicht');
  check(name, cards.every((c) => c.w >= 80 && c.h >= 44), `Karten groß genug zum Tippen (min ${Math.round(Math.min(...cards.map((c) => c.w)))}×${Math.round(Math.min(...cards.map((c) => c.h)))})`);
  check(name, cards.every((c) => c.desc >= 8), `Kartentext lesbar (min ${Math.min(...cards.map((c) => c.desc))} px)`);
  check(name, cards.every((c) => !c.clipped), 'Kartentext nicht abgeschnitten');
  await page.screenshot({ path: path.join(SHOTS, `${tag}-cards.png`) });
  if (cards.length === 3) {
    await takeInputs(page);
    const c = cards[1];
    await touch(cdp, 'touchStart', [{ x: c.x + c.w / 2, y: c.y + c.h / 2, id: 5 }]);
    await sleep(100);
    await touch(cdp, 'touchEnd', []);
    await sleep(200);
    ins = await takeInputs(page);
    check(name, ins.some((i) => i.pick === 2), 'Tippen auf Karte 2 wählt Karte 2');
    check(name, ins.every((i) => !i.fire && i.mx === 0 && i.my === 0), 'Karten-Tipp löst keinen Stick aus');
    await page.waitForSelector('#cards.hidden', { timeout: 3000 }).catch(() => {});
    check(name, await page.$eval('#cards', (e) => e.classList.contains('hidden')), 'Karten verschwinden nach der Wahl');
  }

  check(name, errors.length === 0, `keine JS-Fehler${errors.length ? ': ' + errors[0] : ''}`);
  await ctx.close();
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  try {
    for (const d of DEVICES) {
      try { await runDevice(browser, d, base); } catch (e) { fails.push(`${d}: ${e.message.split('\n')[0]}`); console.log(`  ✗ abgebrochen: ${e.message.split('\n')[0]}`); }
    }
  } finally {
    await browser.close();
    srv.close();
  }
  console.log(fails.length ? `\n${fails.length} Fehler:\n- ${fails.join('\n- ')}` : `\ntouch ok – ${DEVICES.length} Geräte`);
  process.exit(fails.length ? 1 : 0);
})();
