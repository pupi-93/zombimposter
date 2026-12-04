// Headless smoke test of the shared simulation
const assert = require('assert');
const Sim = require('../public/sim.js');
const { C, MAP, Game } = Sim;

// spawns must not be inside solids
for (const s of [...MAP.playerSpawns, ...MAP.zombieSpawns]) {
  const e = { x: s.x, y: s.y };
  Sim.collideCircle(e, C.ZR);
  assert.ok(Math.hypot(e.x - s.x, e.y - s.y) < 0.01, `spawn inside solid: ${JSON.stringify(s)}`);
}

const g = new Game();
const p = g.addPlayer(1, 'Tester');
assert.strictEqual(g.zombies.length, C.Z_COUNT);

// walk right for 1s
for (let i = 0; i < 30; i++) { g.pushInput(1, { mx: 1, my: 0, seq: i + 1 }); g.step(); }
assert.ok(p.x > 300, 'player moved: ' + p.x);
assert.strictEqual(p.ack, 30);

// can't walk through a building
const q = g.addPlayer(2, 'Wall');
q.x = 300; q.y = 540;
for (let i = 0; i < 60; i++) { g.pushInput(2, { mx: 0, my: -1 }); g.step(); }
assert.ok(q.y >= 500 + C.PR - 0.5, 'blocked by building: ' + q.y);

// shooting a zombie standing in front kills it in 3 hits
const g2 = new Game();
g2.zombies.length = 0;
const z = g2.spawnZombie(400, 800);
const s = g2.addPlayer(1, 'Shooter'); s.x = 250; s.y = 800;
let kills = 0;
for (let i = 0; i < 90 && g2.zombies.length; i++) {
  g2.pushInput(1, { ax: 1, ay: 0, fire: true });
  g2.step();
  for (const e of g2.snapshot().e) if (e.t === 'zdie') kills++;
  g2.zombies.forEach((zz) => { zz.x = 400; zz.y = 800; }); // keep it in place
}
assert.strictEqual(kills, 1, 'zombie died');
assert.strictEqual(s.kills, 1);

// zombie notices a nearby player and chases + hurts him
const g3 = new Game();
g3.zombies.length = 0;
const zz = g3.spawnZombie(500, 800);
const v = g3.addPlayer(1, 'Victim'); v.x = 300; v.y = 800; v.inv = 0;
for (let i = 0; i < 150; i++) { g3.pushInput(1, {}); g3.step(); }
assert.strictEqual(zz.state, 1, 'zombie chasing');
assert.ok(v.hp < C.P_HP, 'player got hurt: ' + v.hp);

// zombie far away in the dark (no LOS / not lit) stays idle
const g4 = new Game();
g4.zombies.length = 0;
const far = g4.spawnZombie(630, 120); // alley north
const w = g4.addPlayer(1, 'W'); w.x = 1500; w.y = 900; w.a = Math.PI; // looking away
for (let i = 0; i < 30; i++) { g4.pushInput(1, { ax: 0, ay: 1 }); g4.step(); }
assert.notStrictEqual(far.state, 1, 'far zombie should not chase');

// snapshot is JSON-serialisable and small
const json = JSON.stringify(g.snapshot());
assert.ok(json.length < 6000, 'snapshot size ' + json.length);

// long soak: no NaN, no crash
const g5 = new Game();
for (let id = 1; id <= 4; id++) g5.addPlayer(id, 'P' + id);
for (let i = 0; i < 30 * 120; i++) {
  for (let id = 1; id <= 4; id++) g5.pushInput(id, { mx: Math.sin(i / 40 + id), my: Math.cos(i / 55 + id), ax: Math.cos(i / 10), ay: Math.sin(i / 10), fire: i % 3 === 0 });
  g5.step();
  g5.snapshot();
}
for (const e of [...g5.players.values(), ...g5.zombies]) assert.ok(isFinite(e.x) && isFinite(e.y), 'finite positions');
console.log('sim ok – soak kills:', [...g5.players.values()].map((p) => p.kills).join(','), 'zombies alive:', g5.zombies.length);
