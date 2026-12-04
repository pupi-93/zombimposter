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
