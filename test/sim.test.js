// Headless tests of the shared simulation
const assert = require('assert');
const Sim = require('../public/sim.js');
const { C, MAP, Game } = Sim;
let t0 = Date.now();

// map sanity: spawns free, map big, enough content
for (const s of [...MAP.playerSpawns, ...MAP.zombieSpawns]) {
  assert.ok(!Sim.pointBlocked(s.x, s.y, C.PR - 1), `spawn inside solid: ${JSON.stringify(s)}`);
  assert.ok(s.x > 0 && s.x < C.W && s.y > 0 && s.y < C.H, 'spawn inside world');
}
assert.ok(MAP.zombieSpawns.length > 60, 'zombie spawns: ' + MAP.zombieSpawns.length);
assert.ok(MAP.solids.filter((s) => s.kind === 'building').length > 25, 'buildings');
assert.ok(MAP.lights.length > 40, 'lights');

const spawn = MAP.playerSpawns[0];

// movement + input ack
const g = new Game();
const p = g.addPlayer(1, 'Tester');
const x0 = p.x;
for (let i = 0; i < 30; i++) { g.pushInput(1, { mx: 1, my: 0, seq: i + 1 }); g.step(); }
assert.ok(p.x > x0 + 100, 'player moved: ' + p.x);
assert.strictEqual(p.ack, 30);

// can't walk through a building: walk up from Ash Street into the block north of it
const q = g.addPlayer(2, 'Wall');
q.x = 2900; q.y = 1560;
for (let i = 0; i < 300; i++) { g.pushInput(2, { mx: 0, my: -1 }); g.step(); }
const inside = MAP.solids.some((s) => s.kind !== 'border' && q.x > s.x && q.x < s.x + s.w && q.y > s.y && q.y < s.y + s.h);
assert.ok(!inside && q.y > 0, 'never inside a solid: ' + q.y);

// shooting a zombie standing in front kills it in 3 hits
const g2 = new Game();
g2.zombies.length = 0; g2.spawnT = 1e9;
g2.spawnZombie(spawn.x + 150, spawn.y);
const s = g2.addPlayer(1, 'Shooter');
let kills = 0;
for (let i = 0; i < 90 && g2.zombies.length; i++) {
  g2.pushInput(1, { ax: 1, ay: 0, fire: true });
  g2.step();
  for (const e of g2.snapshot().e) if (e.t === 'zdie') kills++;
  g2.zombies.forEach((zz) => { zz.x = s.x + 150; zz.y = s.y; });
}
assert.strictEqual(kills, 1, 'zombie died');
assert.strictEqual(s.kills, 1);

// a brute takes many more hits
const gb = new Game();
gb.zombies.length = 0;
const brute = gb.spawnZombie(spawn.x + 150, spawn.y, 2);
assert.ok(brute.hp >= 12 && brute.r > C.ZR, 'brute is big and tough');

// zombie notices a nearby player and chases + hurts him
const g3 = new Game();
g3.zombies.length = 0;
const zz = g3.spawnZombie(spawn.x + 200, spawn.y);
const v = g3.addPlayer(1, 'Victim'); v.inv = 0;
g3.spawnT = 1e9; // no wave spawns for this test
for (let i = 0; i < 150; i++) { g3.pushInput(1, {}); g3.step(); }
assert.strictEqual(zz.state, 1, 'zombie chasing');
assert.ok(v.hp < C.P_HP, 'player got hurt: ' + v.hp);

// ---- special zombies
function arena(kind, dx) {
  const ga = new Game();
  ga.zombies.length = 0; ga.spawnT = 1e9;
  const pl = ga.addPlayer(1, 'P'); pl.inv = 0;
  const z = ga.spawnZombie(pl.x + dx, pl.y, kind);
  return { ga, pl, z };
}
function run(ga, n, input, onEvent) {
  for (let i = 0; i < n; i++) { ga.pushInput(1, input || {}); ga.step(); for (const e of ga.snapshot().e) onEvent && onEvent(e); }
}

// spitter: winds up, spits acid from range and hurts the player without walking up to him
{
  const { ga, pl, z } = arena(4, 240);
  z.state = 1; z.target = 1;
  const ev = {};
  let sawWind = false, sawGlob = false;
  for (let i = 0; i < 120; i++) {
    ga.pushInput(1, {}); ga.step();
    if (z.act === Sim.ACT.SPIT) sawWind = true;
    const sn = ga.snapshot();
    if (sn.s.length) sawGlob = true;
    for (const e of sn.e) ev[e.t] = (ev[e.t] || 0) + 1;
  }
  assert.ok(sawWind && sawGlob && ev.spit >= 1 && ev.acid >= 1, 'spitter spits: ' + JSON.stringify(ev));
  assert.ok(pl.hp < C.P_HP, 'acid hurts: ' + pl.hp);
  assert.ok(Math.hypot(z.x - pl.x, z.y - pl.y) > 100, 'spitter keeps its distance');
}
// spit can be dodged: walking sideways makes it miss
{
  const { ga, pl, z } = arena(4, 300);
  z.state = 1; z.target = 1; z.act = Sim.ACT.SPIT; z.actT = 0.01;
  ga.step();
  assert.strictEqual(ga.spits.length, 1, 'glob in the air');
  run(ga, 30, { my: 1 });
  assert.strictEqual(pl.hp, C.P_HP, 'dodged the glob');
}

// bloater: fuses next to the player and bursts, hurting him and nearby zombies
{
  const { ga, pl, z } = arena(5, 60);
  const walker = ga.spawnZombie(pl.x + 60, pl.y + 40, 0);
  const ev = {};
  run(ga, 60, {}, (e) => { ev[e.t] = (ev[e.t] || 0) + 1; });
  assert.ok(ev.fuse === 1 && ev.boom === 1, 'bloater burst: ' + JSON.stringify(ev));
  assert.ok(!ga.zombies.includes(z) && !ga.zombies.includes(walker), 'burst took the walker along');
  assert.ok(pl.hp < C.P_HP - 20, 'burst hurts: ' + pl.hp);
}
// shooting a bloater from range pops it and kills the crowd around it – credited to the shooter
{
  const { ga, pl, z } = arena(5, 300);
  ga.spawnZombie(pl.x + 330, pl.y + 50, 0); ga.spawnZombie(pl.x + 320, pl.y - 60, 0);
  const other = ga.spawnZombie(pl.x + 340, pl.y + 10, 5); // chain reaction
  let booms = 0;
  for (let i = 0; i < 90 && ga.zombies.length; i++) {
    ga.pushInput(1, { ax: 1, ay: 0, fire: true }); ga.step();
    for (const e of ga.snapshot().e) if (e.t === 'boom') booms++;
    if (ga.zombies.includes(z)) { z.x = pl.x + 300; z.y = pl.y; }
  }
  assert.strictEqual(ga.zombies.length, 0, 'crowd gone');
  assert.strictEqual(booms, 2, 'chain reaction');
  assert.ok(!ga.zombies.includes(other) && pl.kills === 4, 'kills credited: ' + pl.kills);
  assert.strictEqual(pl.hp, C.P_HP, 'safe at range');
}

// screamer: shrieks when it spots you, every zombie around comes running (enraged), then it backs off
{
  const { ga, pl, z } = arena(6, 200);
  const far = ga.spawnZombie(pl.x + 800, pl.y + 300, 0);
  far.state = 0;
  let screams = 0;
  run(ga, 45, {}, (e) => { if (e.t === 'scream') screams++; });
  assert.strictEqual(screams, 1, 'screamed');
  assert.ok(far.state !== 0 && far.rage > 0, 'far zombie called + enraged');
  const d0 = Math.hypot(z.x - pl.x, z.y - pl.y);
  run(ga, 45);
  assert.ok(Math.hypot(z.x - pl.x, z.y - pl.y) >= d0 - 5, 'screamer keeps away');
}

// crawler: lies still, does not see you at mid range in the dark, but grabs you up close
{
  const { ga, pl, z } = arena(3, 230);
  const x0 = z.x;
  run(ga, 60);
  assert.ok(z.state === 0 && Math.abs(z.x - x0) < 1, 'crawler lies still and unnoticing');
  z.x = pl.x + 120;
  run(ga, 90);
  assert.strictEqual(z.state, 1, 'crawler noticed you up close');
  assert.ok(pl.hp < C.P_HP, 'crawler bites');
}

// spawn mix: all kinds show up over a round
{
  const counts = {};
  for (const t of [30, 90, 150, 210, 270, 310]) {
    const d = Sim.difficulty(t);
    for (let i = 0; i < 1000; i++) { const k = Sim.pickKind(d, i / 1000); counts[k] = (counts[k] || 0) + 1; }
  }
  for (let k = 0; k < Sim.KINDS.length; k++) assert.ok(counts[k] > 0, 'kind spawns: ' + k);
  assert.ok(Sim.pickKind(Sim.difficulty(10), 0.99) === 0 && Sim.pickKind(Sim.difficulty(10), 0.05) === 3, 'wave 1: walkers + crawlers');
}

// difficulty rises over the round
const d0 = Sim.difficulty(0), d4 = Sim.difficulty(250), dh = Sim.difficulty(C.ROUND);
assert.ok(d4.target > d0.target && d4.speed > d0.speed && d4.spawnEvery < d0.spawnEvery, 'harder over time');
assert.ok(d0.runner === 0 && Sim.difficulty(130).runner > 0 && Sim.difficulty(170).brute === 0 && Sim.difficulty(200).brute > 0, 'new kinds per wave');
assert.ok(dh.horde && dh.target === C.Z_MAX, 'horde');

// a full solo round: waves announce, horde comes at 5:00, player gets overrun → gameover
const gr = new Game();
gr.addPlayer(1, 'Solo');
const seen = { wave: [], horde: 0, over: null };
let maxZ = 0, worst = 0;
for (let i = 0; i < 30 * 420 && !seen.over; i++) {
  gr.pushInput(1, { mx: Math.sin(i / 50), my: Math.cos(i / 70), ax: Math.cos(i / 9), ay: Math.sin(i / 9), fire: i % 2 === 0 });
  const t = process.hrtime.bigint();
  gr.step();
  worst = Math.max(worst, Number(process.hrtime.bigint() - t) / 1e6);
  const snap = gr.snapshot();
  maxZ = Math.max(maxZ, snap.z.length);
  for (const e of snap.e) {
    if (e.t === 'wave') seen.wave.push([e.n, Math.round(gr.time)]);
    if (e.t === 'horde') seen.horde = Math.round(gr.time);
    if (e.t === 'gameover') seen.over = e;
  }
}
assert.deepStrictEqual(seen.wave.map((w) => w[0]), [1, 2, 3, 4], 'waves 2–5 announced: ' + JSON.stringify(seen.wave));
assert.strictEqual(seen.horde, C.ROUND, 'horde at 5:00');
assert.ok(seen.over && seen.over.time > C.ROUND, 'overrun after the countdown: ' + (seen.over && seen.over.time));
assert.ok(maxZ > 60, 'horde is big: ' + maxZ);
const json = JSON.stringify(gr.snapshot());
assert.ok(json.length < 9000, 'snapshot size with horde ' + json.length);

// multi-player soak: no NaN
const g5 = new Game();
for (let id = 1; id <= 4; id++) g5.addPlayer(id, 'P' + id);
for (let i = 0; i < 30 * 120; i++) {
  for (let id = 1; id <= 4; id++) g5.pushInput(id, { mx: Math.sin(i / 40 + id), my: Math.cos(i / 55 + id), ax: Math.cos(i / 10), ay: Math.sin(i / 10), fire: i % 3 === 0 });
  g5.step();
  g5.snapshot();
}
for (const e of [...g5.players.values(), ...g5.zombies]) assert.ok(isFinite(e.x) && isFinite(e.y), 'finite positions');

console.log(`sim ok – round: overrun at ${seen.over.time}s, max zombies ${maxZ}, slowest tick ${worst.toFixed(1)}ms, snapshot ${json.length}B, ${Date.now() - t0}ms total`);
