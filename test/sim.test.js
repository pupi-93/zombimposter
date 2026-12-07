// Headless tests of the shared simulation
const assert = require('assert');
const Sim = require('../public/sim.js');
const { C, MAP, Game } = Sim;
let t0 = Date.now();

// map sanity for several seeds: spawns free, enough content, walk-in buildings reachable
for (const seed of [Sim.DEFAULT_SEED, 1, 77, 123456, 987654321]) {
  const m = Sim.buildMap(seed, Sim.ALL_FLAGS);
  Sim.useMap(m);
  for (const s of [...m.playerSpawns, ...m.zombieSpawns]) {
    assert.ok(!Sim.pointBlocked(s.x, s.y, C.PR - 1), `spawn inside solid (seed ${seed}): ${JSON.stringify(s)}`);
    assert.ok(s.x > 0 && s.x < C.W && s.y > 0 && s.y < C.H, 'spawn inside world');
  }
  assert.ok(m.zombieSpawns.length > 60, 'zombie spawns: ' + m.zombieSpawns.length);
  assert.ok(m.solids.filter((s) => s.kind === 'building').length + m.interiors.length > 20, 'buildings');
  assert.ok(m.lights.length > 40, 'lights');
  const types = m.interiors.map((i) => i.type);
  for (const t of ['store', 'pharmacy', 'police', 'house']) assert.ok(types.includes(t), `seed ${seed}: has ${t} (${types})`);
  assert.ok(m.pharmacy && m.pharmacy.cab, 'pharmacy has a medicine cabinet');
  assert.ok(m.barrels.some((b) => b.kind === 'pump') && m.barrels.length > 12, 'gas station + barrels');
  assert.ok(m.gens.length >= 3 && m.gens.some((g) => g.on) && m.lights.some((l) => l.gen != null), 'generators: ' + m.gens.length);
  for (const it of m.interiors) {
    assert.ok(it.entrances.length >= 1, 'every building has a way in');
    for (const e of it.entrances) {
      assert.ok(!Sim.pointBlocked(e.ox, e.oy, 16) && !Sim.pointBlocked(e.ix, e.iy, 16), `entrance free (seed ${seed}, ${it.type})`);
      assert.strictEqual(Sim.interiorAt(e.ix, e.iy), it, 'in-point is inside');
      assert.strictEqual(Sim.interiorAt(e.ox, e.oy), null, 'out-point is outside');
    }
  }
}
// every truck part can be walked to from the start (doors opened): no sealed-off rooms or cells
for (let seed = 1; seed <= 40; seed++) {
  const m = Sim.buildMap(seed * 7919, Sim.ALL_FLAGS);
  Sim.useMap(m);
  for (const d of m.doors) d.st = 0;
  const G = 10, nx = Math.ceil(C.W / G), ny = Math.ceil(C.H / G), seen = new Uint8Array(nx * ny), q = [];
  const push = (cx, cy) => { if (cx < 0 || cy < 0 || cx >= nx || cy >= ny || seen[cy * nx + cx]) return; seen[cy * nx + cx] = 1; if (Sim.pointBlocked((cx + 0.5) * G, (cy + 0.5) * G, C.PR)) return; q.push(cx, cy); };
  const s0 = m.playerSpawns[0]; push(Math.floor(s0.x / G), Math.floor(s0.y / G));
  while (q.length) { const cy = q.pop(), cx = q.pop(); push(cx + 1, cy); push(cx - 1, cy); push(cx, cy + 1); push(cx, cy - 1); }
  const ok = (x, y) => { const cx = Math.floor(x / G), cy = Math.floor(y / G); for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = cx + dx, Y = cy + dy; if (X >= 0 && Y >= 0 && X < nx && Y < ny && seen[Y * nx + X] && !Sim.pointBlocked((X + 0.5) * G, (Y + 0.5) * G, C.PR)) return true; } return false; };
  for (const p of m.partSpots) assert.ok(ok(p.x, p.y), `seed ${seed * 7919}: truck part ${p.k} unreachable at ${p.x},${p.y}`);
  for (const it of m.interiors) for (const sp of it.spawns) assert.ok(ok(sp.x, sp.y), `seed ${seed * 7919}: ${it.type} spot unreachable at ${Math.round(sp.x)},${Math.round(sp.y)}`);
}
const m1 = Sim.buildMap(1), m2 = Sim.buildMap(2);
assert.ok(JSON.stringify(m1.roads) !== JSON.stringify(m2.roads), 'every seed is a different city');
assert.deepStrictEqual(Sim.buildMap(77).solids.map((s) => [s.x, s.y, s.kind]), Sim.buildMap(77).solids.map((s) => [s.x, s.y, s.kind]), 'same seed, same city');
// switching features off
{
  const bare = Sim.buildMap(5, Sim.ALL_FLAGS & ~(Sim.FLAGS.INTERIORS | Sim.FLAGS.DOORS | Sim.FLAGS.BARRELS | Sim.FLAGS.GENERATORS | Sim.FLAGS.PHARMACY | Sim.FLAGS.WEATHER));
  assert.ok(!bare.interiors.length && !bare.doors.length && !bare.barrels.length && !bare.gens.length && !bare.pharmacy && bare.weather === 'clear', 'all off');
  const noDoors = Sim.buildMap(5, Sim.ALL_FLAGS & ~Sim.FLAGS.DOORS);
  assert.ok(noDoors.interiors.length && !noDoors.doors.length, 'walk-in buildings without doors');
}

const spawn = new Game().map.playerSpawns[0]; // default city

// movement + input ack
const g = new Game();
const p = g.addPlayer(1, 'Tester');
const x0 = p.x;
for (let i = 0; i < 30; i++) { g.pushInput(1, { mx: 1, my: 0, seq: i + 1 }); g.step(); }
assert.ok(p.x > x0 + 100, 'player moved: ' + p.x);
assert.strictEqual(p.ack, 30);

// can't walk through a building: walk straight at the nearest solid building
const q = g.addPlayer(2, 'Wall');
const bld = g.map.solids.filter((s) => s.kind === 'building').sort((a, b) => Math.hypot(a.x + a.w / 2 - spawn.x, a.y + a.h / 2 - spawn.y) - Math.hypot(b.x + b.w / 2 - spawn.x, b.y + b.h / 2 - spawn.y))[0];
q.x = bld.x + bld.w / 2; q.y = bld.y + bld.h + 40;
if (Sim.pointBlocked(q.x, q.y, C.PR)) { q.y = bld.y - 40; }
const dir = q.y > bld.y ? -1 : 1;
for (let i = 0; i < 200; i++) { g.pushInput(2, { mx: 0, my: dir }); g.step(); }
const inside = g.map.solids.some((s) => s.kind !== 'border' && !s.gone && s.st !== 0 && s.st !== 3 && q.x > s.x && q.x < s.x + s.w && q.y > s.y && q.y < s.y + s.h);
assert.ok(!inside, 'never inside a solid: ' + q.y);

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
  for (let k = 0; k < Sim.KINDS.length; k++) if (!Sim.KINDS[k].boss) assert.ok(counts[k] > 0, 'kind spawns: ' + k);
  assert.ok(Sim.pickKind(Sim.difficulty(10), 0.99) === 0 && Sim.pickKind(Sim.difficulty(10), 0.05) === 3, 'wave 1: walkers + crawlers');
}

// ---- interactive world
function world(flags) {
  const gw = new Game({ seed: 77, flags });
  gw.zombies.length = 0; gw.spawnT = 1e9; gw.heliT = 1e9;
  const pl = gw.addPlayer(1, 'P'); pl.inv = 1e9;
  return { gw, pl };
}
const tick = (gw, n, inp) => { const ev = []; for (let i = 0; i < n; i++) { gw.pushInput(1, inp || {}); gw.step(); ev.push(...gw.snapshot().e); } return ev; };
const entranceWithDoor = (gw) => { for (const it of gw.map.interiors) for (const e of it.entrances) if (e.door) return { it, e }; };

// doors: tap opens/closes, holding barricades, zombies inside a closed house bash their way out
{
  const { gw, pl } = world();
  const { it, e } = entranceWithDoor(gw);
  const door = e.door;
  pl.x = e.ox; pl.y = e.oy;
  gw.setDoor(door, 1);
  tick(gw, 3, { use: true }); tick(gw, 2, {});
  assert.strictEqual(door.st, 0, 'tap opens');
  tick(gw, 2, { use: true }); tick(gw, 2, {});
  assert.strictEqual(door.st, 1, 'tap closes');
  const ev = tick(gw, 60, { use: true }); tick(gw, 2, {});
  assert.strictEqual(door.st, 2, 'hold barricades');
  assert.ok(ev.some((x) => x.t === 'door' && x.st === 2), 'barricade event');
  assert.ok(Sim.pointBlocked(door.x + door.w / 2, door.y + door.h / 2, 2), 'barricade blocks');
  // a zombie inside wants out to the player: bashes the barricade for a while, then breaks it
  pl.inv = 0; pl.hp = 1e6;
  const z = gw.spawnZombie(e.ix, e.iy, 0);
  z.state = 1; z.target = 1; z.lx = pl.x; z.ly = pl.y;
  let bashes = 0, broke = -1;
  for (let i = 0; i < 30 * 20 && broke < 0; i++) {
    gw.pushInput(1, {}); gw.step();
    for (const x of gw.snapshot().e) { if (x.t === 'bash') bashes++; if (x.t === 'door' && x.st === 3) broke = i / 30; }
  }
  assert.ok(bashes > 5 && broke > 6, `barricade held ${broke}s against a walker (${bashes} bashes)`);
  assert.ok(!Sim.pointBlocked(door.x + door.w / 2, door.y + door.h / 2, 2), 'broken door is open');
  tick(gw, 90);
  assert.ok(Sim.interiorAt(z.x, z.y) !== it && pl.hp < 1e6, 'zombie came out and bit');
}

// navigation: a zombie outside finds the way through the door to a player hiding inside
{
  const { gw, pl } = world();
  const { it, e } = entranceWithDoor(gw);
  gw.setDoor(e.door, 0);
  pl.x = e.ix; pl.y = e.iy; pl.inv = 0; pl.hp = 1e6;
  // start the zombie around the corner of the building, on the outside
  const z = gw.spawnZombie(e.ox, e.oy, 0);
  for (let k = 0; k < 40; k++) { // walk it away along the wall
    const a = (k / 40) * Math.PI * 2, x = e.ox + Math.cos(a) * 260, y = e.oy + Math.sin(a) * 260;
    if (!Sim.pointBlocked(x, y, 20) && !Sim.interiorAt(x, y) && x > 40 && y > 40 && x < C.W - 40 && y < C.H - 40) { z.x = x; z.y = y; break; }
  }
  z.state = 1; z.target = 1; z.lx = pl.x; z.ly = pl.y;
  tick(gw, 30 * 8);
  assert.strictEqual(Sim.interiorAt(z.x, z.y), it, 'zombie followed inside');
  assert.ok(pl.hp < 1e6, 'and attacked');
}

// explosive barrels: a shot sets one off, it chains into the next and shreds zombies
{
  const { gw, pl } = world();
  const pair = (b) => b.kind === 'xbarrel' && gw.map.barrels.some((o) => o !== b && o.kind === 'xbarrel' && Sim.rectDist(b.x, b.y, o) < 100);
  const b1 = gw.map.barrels.find(pair) || gw.map.barrels.find((b) => b.kind === 'xbarrel');
  const b2 = gw.map.barrels.find((b) => b !== b1 && Sim.rectDist(b1.x, b1.y, b) < 100) || null;
  const zs = [gw.spawnZombie(b1.x + 50, b1.y + 60, 0), gw.spawnZombie(b1.x - 50, b1.y + 40, 2)];
  pl.x = b1.x + 13 - 300; pl.y = b1.y + 13;
  if (Sim.pointBlocked(pl.x, pl.y, C.PR)) { pl.x = b1.x + 13; pl.y = b1.y + 13 + 300; }
  const aim = Math.atan2(b1.y + 13 - pl.y, b1.x + 13 - pl.x);
  gw.blowBarrel(b1, 1);
  const ev = gw.snapshot().e;
  assert.ok(b1.gone && ev.some((x) => x.t === 'boom' && x.k === 1), 'barrel blew');
  if (b2) assert.ok(b2.gone, 'chain reaction');
  assert.ok(zs.every((z) => !gw.zombies.includes(z)), 'zombies around are gone');
  assert.ok(!Sim.pointBlocked(b1.x + 13, b1.y + 13, 1), 'blown barrel no longer blocks');
  // shooting a pump: bigger blast, keeps burning
  const pump = gw.map.barrels.find((b) => b.kind === 'pump');
  pl.x = pump.x + 17; pl.y = pump.y + 300; pl.a = -Math.PI / 2;
  for (let i = 0; i < 60 && !pump.gone; i++) { gw.pushInput(1, { ax: (pump.x + 17 - pl.x) / 300, ay: -1, fire: true }); gw.step(); if (Sim.pointBlocked(pl.x, pl.y - 30, 1) && !pump.gone) break; }
  if (!pump.gone) gw.blowBarrel(pump, 1);
  assert.ok(pump.gone && gw.fires.length >= 1, 'pump exploded and burns');
  void aim;
}

// car alarm: a bullet into a car howls and pulls zombies from far away
{
  const { gw, pl } = world();
  const car = gw.map.cars.find((c) => !c.burning);
  const far = gw.spawnZombie(car.x + car.w / 2 + 700, car.y + car.h / 2, 0);
  far.x = car.x + 600; far.y = car.y; Sim.collideCircle(far, far.r);
  gw.carAlarm(car);
  tick(gw, 10);
  assert.ok(car.alarmT > 0 && gw.snapshot().m.a.includes(car.id), 'alarm active + in snapshot');
  assert.ok(far.state === 2 && Math.hypot(far.lx - car.x, far.ly - car.y) < 300, 'zombie walks to the car');
  gw.carAlarm(car); car.alarmT = 0; gw.carAlarm(car);
  assert.strictEqual(car.alarmT, 0, 'each car only once');
  const off = world(Sim.ALL_FLAGS & ~Sim.FLAGS.ALARMS);
  const c2 = off.gw.map.cars.find((c) => !c.burning); off.gw.carAlarm(c2);
  assert.ok(!c2.alarmT, 'alarms switched off');
}

// generators: switch a district's lamps, the noise attracts zombies
{
  const { gw, pl } = world();
  const gen = gw.map.gens.find((g) => !g.on) || gw.map.gens[0];
  if (gen.on) gw.toggleGen(gen);
  const lamps = gw.map.lights.filter((l) => l.gen === gen.gi && !l.broken);
  assert.ok(lamps.length && lamps.every((l) => !Sim.lampOn(gw.map, l)), 'district dark');
  const z = gw.spawnZombie(gen.x + 300, gen.y, 0); Sim.collideCircle(z, z.r);
  pl.x = gen.x + gen.w / 2; pl.y = gen.y + gen.h + 30; Sim.collideCircle(pl, C.PR);
  tick(gw, 2, { use: true }); tick(gw, 1);
  assert.ok(gen.on && lamps.every((l) => Sim.lampOn(gw.map, l)), 'lights on');
  assert.ok(z.state !== 0, 'engine noise heard');
  assert.strictEqual(gw.snapshot().m.g[gen.gi], '1', 'gen state in snapshot');
}

// pharmacy: medicine heals, the supply runs out
{
  const { gw, pl } = world();
  const cab = gw.map.pharmacy.cab;
  pl.x = cab.x + cab.w / 2; pl.y = cab.y - 30;
  if (Sim.pointBlocked(pl.x, pl.y, C.PR)) pl.y = cab.y + cab.h + 30;
  let heals = 0;
  for (let i = 0; i < 6; i++) { pl.hp = 20; tick(gw, 1, { use: true }); tick(gw, 1); if (pl.hp > 20) heals++; }
  assert.strictEqual(heals, Sim.WORLD.MED, 'heals until the cabinet is empty');
  assert.strictEqual(gw.snapshot().m.ph, 0, 'supply in snapshot');
}

// helicopter flies over and drags zombies towards its light; storm brings lightning
{
  const { gw } = world();
  gw.heliT = 0.01; gw.map.weather = 'storm'; gw.lightningT = 0.01;
  const ev = tick(gw, 30 * 20);
  assert.ok(ev.some((x) => x.t === 'heli') && ev.some((x) => x.t === 'lightning'), 'heli + lightning events');
  const seen = []; for (let i = 0; i < 30 * 30 && gw.heli; i++) { gw.step(); const sn = gw.snapshot(); if (sn.h) seen.push(sn.h); }
  assert.ok(seen.length > 10 && !gw.heli, 'heli crosses and leaves');
}

// a full round on a random city with everything on stays stable
{
  const gr2 = new Game({ seed: 31337 });
  for (let id = 1; id <= 3; id++) gr2.addPlayer(id, 'P' + id);
  for (let i = 0; i < 30 * 200; i++) {
    for (let id = 1; id <= 3; id++) gr2.pushInput(id, { mx: Math.sin(i / 40 + id), my: Math.cos(i / 55 + id), ax: Math.cos(i / 10), ay: Math.sin(i / 10), fire: i % 3 === 0, use: i % 50 < 3 });
    gr2.step(); gr2.snapshot();
  }
  for (const e of [...gr2.players.values(), ...gr2.zombies]) assert.ok(isFinite(e.x) && isFinite(e.y), 'finite positions');
}

// room: host sets the options, every round gets its own city
{
  const { Room } = require('../public/lobby.js');
  const room = new Room('TEST');
  const out = [];
  const host = { id: 1, name: 'H', send: (m) => out.push(m) }, guest = { id: 2, name: 'G', send: () => {} };
  room.join(host); room.join(guest);
  room.handle(guest, { t: 'opts', f: 0 });
  assert.strictEqual(room.flags, Sim.DEFAULT_FLAGS, 'only the host changes options');
  room.handle(host, { t: 'opts', f: Sim.ALL_FLAGS & ~Sim.FLAGS.HELI });
  assert.strictEqual(out[out.length - 1].f, Sim.ALL_FLAGS & ~Sim.FLAGS.HELI, 'options broadcast');
  room.start(); const s1 = room.game.seed; room.stop();
  room.start(); const s2 = room.game.seed; room.stop();
  assert.ok(s1 !== s2 && room.game === null, 'new city per round');
  room.handle(host, { t: 'opts', f: Sim.ALL_FLAGS & ~Sim.FLAGS.RANDOM });
  room.start(); assert.strictEqual(room.game.seed, Sim.DEFAULT_SEED, 'fixed city'); assert.ok(!room.game.has(Sim.FLAGS.RANDOM)); room.stop();
}

// difficulty rises over the round
const d0 = Sim.difficulty(0), d4 = Sim.difficulty(250), dh = Sim.difficulty(C.ROUND);
assert.ok(d4.target > d0.target && d4.speed > d0.speed && d4.spawnEvery < d0.spawnEvery, 'harder over time');
assert.ok(d0.runner === 0 && Sim.difficulty(130).runner > 0 && Sim.difficulty(170).brute === 0 && Sim.difficulty(200).brute > 0, 'new kinds per wave');
assert.ok(dh.horde && dh.target === C.Z_MAX, 'horde');

// a full solo round: waves announce, horde comes at 5:00, player gets overrun → gameover
const gr = new Game();
gr.addPlayer(1, 'Solo').lives = 60; // plenty of lives: this run checks the round's timeline
const seen = { wave: [], horde: 0, over: null };
let maxZ = 0, worst = 0;
for (let i = 0; i < 30 * 420 && !seen.over; i++) {
  gr.pushInput(1, { mx: Math.sin(i / 50), my: Math.cos(i / 70), ax: Math.cos(i / 9), ay: Math.sin(i / 9), fire: i % 2 === 0, pick: 1 });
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
assert.ok(!seen.over || seen.over.time > C.ROUND, 'not over before the horde: ' + (seen.over && seen.over.time));
assert.ok(maxZ > 60, 'horde is big: ' + maxZ);
const json = JSON.stringify(gr.snapshot());
assert.ok(json.length < 9000, 'snapshot size with horde ' + json.length);

// lives: down → bleed out → lose a life → respawn; out of lives → gameover
{
  const g = new Game({ flags: 0 }); g.zombies = []; g.spawnWaves = () => {}; g.direct = () => {}; g.pickups = []; // no stray extra lives in the way
  const a = g.addPlayer(1, 'A'), b = g.addPlayer(2, 'B');
  const d = Sim.difficulty(0);
  a.inv = b.inv = 0;
  g.hurtPlayer(a, 999, d);
  assert.ok(a.down && !a.dead && a.lives === C.LIVES, 'goes down, not dead');
  // b revives: hold use next to a
  b.x = a.x + 30; b.y = a.y; b.inv = 0;
  let revived = false;
  for (let i = 0; i < 30 * 4 && !revived; i++) { g.pushInput(2, { use: true }); g.pushInput(1, {}); g.step(); revived = !a.down; }
  assert.ok(revived && a.hp === C.REVIVE_HP && a.lives === C.LIVES, 'revived without losing a life');
  // a goes down again and b walks away: bleeds out after BLEED seconds
  a.inv = 0; g.hurtPlayer(a, 999, d); b.x += 900;
  for (let i = 0; i < 30 * (C.BLEED + 1); i++) { g.pushInput(1, {}); g.pushInput(2, {}); g.step(); }
  assert.ok(a.lives === C.LIVES - 1, 'bled out: one life less (' + a.lives + ')');
  for (let i = 0; i < 30 * 12; i++) { g.pushInput(1, {}); g.pushInput(2, {}); g.step(); }
  assert.ok(!a.dead && !a.down, 'respawned');
  // nobody standing: everyone on the ground bleeds out at once
  a.inv = b.inv = 0; g.hurtPlayer(a, 999, d); g.hurtPlayer(b, 999, d); g.step();
  assert.ok(a.dead && b.dead && a.lives === C.LIVES - 2 && b.lives === C.LIVES - 1, 'all down → all lose a life ' + JSON.stringify([a.dead, a.down, a.lives, b.dead, b.down, b.lives, a.hp, b.hp]));
  // last lives gone → overrun
  a.lives = 0; b.lives = 0; let over = false; g.step();
  for (const e of g.snapshot().e) if (e.t === 'gameover') over = true;
  assert.ok(over && g.over, 'out of lives → gameover');
}
// extra lives on the map and from the pharmacy; medicine restocks
{
  const g = new Game();
  assert.ok(g.pickups.length === Sim.WORLD.LIFE_START, 'lives lying around: ' + g.pickups.length);
  const p = g.addPlayer(1, 'A'); p.lives = 2; g.zombies = [];
  const k = g.pickups[0]; p.x = k.x; p.y = k.y; g.pushInput(1, {}); g.step();
  assert.ok(p.lives === 3 && !g.pickups.includes(k), 'picked up a life');
  p.lives = C.LIVES_MAX; const k2 = g.pickups[0]; p.x = k2.x; p.y = k2.y; g.pushInput(1, {}); g.step();
  assert.ok(g.pickups.includes(k2), 'no pickup at max lives');
  if (g.map.pharmacy) {
    g.medLeft = 0; p.x = 50; p.y = 50;
    for (let i = 0; i < 30 * (Sim.WORLD.PHARM_LIFE + 2); i++) { g.pushInput(1, {}); g.stepPickups(C.TICK); }
    assert.ok(g.medLeft >= 2, 'pharmacy restocks medicine: ' + g.medLeft);
    assert.ok(g.pickups.some((q) => q.ph), 'pharmacy puts out a life');
  }
}
// XP → level → 3 cards → pick (or auto-pick) → stats
{
  const g = new Game({ flags: 0 }); g.zombies = []; g.spawnWaves = () => {}; g.direct = () => {};
  const p = g.addPlayer(1, 'A');
  g.gainXp(p, Sim.xpNeed(1));
  assert.ok(p.lvl === 2 && p.offer && p.offer.length === 3, 'level-up offers 3 cards');
  const fire = Sim.CARDS.findIndex((c) => c.id === 'fire');
  p.offer = [fire, 1, 2];
  g.pushInput(1, { pick: 1 }); g.step();
  assert.ok(!p.offer && p.cards[fire] === 1 && p.fireMul < 1, 'picked Abzug');
  // solo: the round is frozen while choosing, with no time limit
  g.gainXp(p, Sim.xpNeed(2));
  const t0 = g.time;
  for (let i = 0; i < 30 * (C.CARD_T + 1); i++) { g.pushInput(1, { mx: 1 }); g.step(); }
  assert.ok(p.offer && g.time === t0 && g.snapshot().g.pz === 1, 'solo: paused, no auto-pick');
  g.pushInput(1, { pick: 2 }); g.step();
  assert.ok(!p.offer && p.cards.reduce((a, b) => a + b, 0) + (p.weapon >= 0 ? 1 : 0) === 2 && !g.snapshot().g.pz, 'picked, round resumes');
  const hpC = Sim.CARDS.findIndex((c) => c.id === 'hp'), mh0 = p.maxHp; p.hp = 50; g.takeCard(p, hpC);
  assert.ok(p.maxHp === mh0 + 20 && p.hp === 70, 'Zäh raises max HP and heals');
  const z = g.spawnZombie(p.x + 100, p.y, 2); const xp0 = p.xp + p.lvl * 1000;
  g.damageZombie(z, 99, 0, p.id);
  assert.ok(p.xp + p.lvl * 1000 > xp0, 'kills give XP');
}

// difficulty levels: easy < medium < hard, hard is the original curve
{
  for (const t of [30, 150, 280, C.ROUND]) {
    const [e, m, h] = [0, 1, 2].map((l) => Sim.difficulty(t, l));
    assert.deepStrictEqual(h, Sim.difficulty(t), 'hard = default');
    assert.ok(e.target < m.target && m.target < h.target, 'fewer zombies on easier levels');
    assert.ok(e.spawnEvery > m.spawnEvery && m.spawnEvery > h.spawnEvery, 'slower spawns');
    assert.ok(e.dmg < m.dmg && m.dmg < h.dmg && e.speed < h.speed, 'less damage, slower');
  }
  const ge = new Game({ level: 0 }), gm = new Game({ level: 1 }), gx = new Game({ level: 7 });
  assert.ok(ge.addPlayer(1, 'a').lives === 5 && gm.addPlayer(1, 'b').lives === 4 && gx.addPlayer(1, 'c').lives === C.LIVES, 'lives per level, bad level → hard');
  assert.ok(ge.snapshot().g.lv === 0, 'level in snapshot');
  const { Room } = require('../public/lobby.js');
  const r = new Room('LVL'), sent = [];
  const m = { id: 1, name: 'h', send: (x) => sent.push(x) };
  r.join(m);
  r.handle(m, { t: 'opts', lv: 0 });
  r.handle(m, { t: 'opts', lv: 9 });
  assert.ok(r.level === 0 && sent[sent.length - 1].lv === 0, 'host sets level');
  r.start();
  assert.ok(r.game.level === 0, 'room starts with the level');
  r.stop();
}

const difficulty1 = (g) => { const solo = new Game({ flags: 0, seed: g.seed }); solo.addPlayer(1, 'S'); solo.time = g.time; return solo.diff().target; };
// team XP: one pool, everyone gets cards, round waits for all; 30 s fallback in multiplayer
{
  const g = new Game({ flags: 0 }); g.zombies = []; g.spawnWaves = () => {}; g.direct = () => {};
  const a = g.addPlayer(1, 'A'), b = g.addPlayer(2, 'B');
  assert.ok(Math.abs(g.crowd() - (1 + C.CROWD)) < 1e-9 && g.diff().target > difficulty1(g), 'two players: more zombies');
  g.gainXp(a, Sim.xpNeed(1) * g.crowd());
  assert.ok(g.lvl === 2 && a.lvl === 2 && b.lvl === 2 && a.offer && b.offer, 'shared level, both choose');
  g.pushInput(1, { pick: 1 }); g.step();
  assert.ok(!a.offer && b.offer && g.paused(), 'waits for B');
  const t0 = g.time;
  for (let i = 0; i < 30 * (C.CARD_T + 1); i++) { g.pushInput(1, {}); g.pushInput(2, {}); g.step(); }
  assert.ok(!b.offer && !g.paused() && g.time > t0, 'B auto-picked after the timer, round resumes');
  const z = g.spawnZombie(a.x + 2000, a.y, 0); let heard = 0;
  g.zombies = [z]; z.x = a.x + 300; z.y = a.y; z.state = 0;
  g.medLeft = 1; a.hp = 50; g.takeMedicine(a); heard = z.state === 2;
  assert.ok(heard, 'healing makes noise');
}

// combo: quick kills stack, pay bonus XP, expire after COMBO_T
{
  const g = new Game({ flags: 0 }); g.zombies = []; g.spawnWaves = () => {}; g.direct = () => {};
  const p = g.addPlayer(1, 'A');
  for (let i = 0; i < 3; i++) g.damageZombie(g.spawnZombie(p.x + 300, p.y, 0), 99, 0, p.id);
  assert.ok(p.combo === 3 && p.bestCombo === 3, 'three quick kills → combo 3');
  const ev = g.snapshot().e.filter((e) => e.t === 'zdie');
  assert.ok(ev[2].cb === 3 && ev[2].xp > ev[0].xp, 'combo kill pays more XP');
  for (let i = 0; i < 30 * (C.COMBO_T + 0.5); i++) { g.pushInput(1, {}); g.step(); }
  assert.ok(p.combo === 0 && p.bestCombo === 3, 'combo expires, best stays');
}

// weapon cards: into the slot, Q fires it up for WPN_T s, mows down a stacked pile; level-ups wait for the end
{
  for (let w = 0; w < Sim.WEAPONS.length; w++) {
    const g = new Game({ seed: 3, flags: 0 }); g.spawnWaves = () => {}; g.direct = () => {}; g.zombies = [];
    const p = g.addPlayer(1, 'A'); p.inv = 1e9;
    const r = g.map.roads[0]; p.x = r.x + r.w / 2; p.y = r.y + r.h / 2;
    const ci = Sim.CARDS.findIndex((c) => c.w === w);
    p.offer = [ci]; g.pushInput(1, { pick: 1 }); g.step();
    assert.ok(p.weapon === w && p.wpn === -1, Sim.WEAPONS[w].id + ': card goes into the slot');
    for (let i = 0; i < 25; i++) { const z = g.spawnZombie(p.x + 220 + (i % 5) * 18, p.y - 40 + Math.floor(i / 5) * 18, 0); z.state = 1; z.target = 1; }
    g.pushInput(1, { wpn: 1 }); g.step();
    assert.ok(p.wpn === w && p.weapon === -1 && p.wpnT > C.WPN_T - 1, 'fired up');
    for (let i = 0; i < 30 * 6 && g.zombies.length; i++) { g.pushInput(1, { ax: 1, ay: 0, fire: true }); g.step(); p.a = 0; }
    assert.ok(p.kills >= 20, Sim.WEAPONS[w].id + ' mows the pile down: ' + p.kills);
    assert.ok(g.lvl > 2 && !p.offer && p.pendLv > 0 && !g.paused(), 'level-ups wait while the weapon runs');
    for (let i = 0; i < 30 * C.WPN_T; i++) { g.pushInput(1, {}); g.step(); if (p.offer) break; }
    assert.ok(p.wpn === -1 && p.offer && g.paused(), 'weapon over → cards dealt');
  }
}
// new upgrades: pierce, vampire, luck, chain reaction
{
  const g = new Game({ seed: 3, flags: 0 }); g.spawnWaves = () => {}; g.direct = () => {}; g.zombies = [];
  const p = g.addPlayer(1, 'A');
  for (const id of ['pierce', 'vamp', 'luck', 'chain']) { p.cards[Sim.CARDS.findIndex((c) => c.id === id)] = 3; }
  Sim.applyCards ? Sim.applyCards(p) : g.takeCard(p, 0);
  assert.ok(p.pierce === 3 && p.vamp === 6 && p.crit > C.CRIT && p.chainP > 0.4, 'upgrade stats');
  p.hp = 50; g.damageZombie(g.spawnZombie(p.x + 300, p.y, 0), 99, 0, p.id);
  assert.ok(p.hp === 56, 'vampire heals on a kill');
}
// escape mode: parts → truck runs → board → drive out → highway → landing zone → build → heli → win
{
  const g = new Game({ seed: 77 }); g.zombies = []; g.spawnWaves = () => {}; g.direct = () => {};
  const a = g.addPlayer(1, 'A'), b = g.addPlayer(2, 'B');
  const tr = g.truck;
  assert.ok(tr && !tr.ready && g.items.length === 3, 'broken truck + 3 parts');
  // level-up cards pause the round: always pick the first one
  const unpause = () => { while (g.paused()) { g.pushInput(1, { pick: 1 }); g.pushInput(2, { pick: 1 }); g.step(); } };
  const idle = () => { unpause(); g.pushInput(1, {}); g.pushInput(2, {}); g.step(); };
  const press = (id, n) => { for (let i = 0; i < n; i++) { unpause(); g.pushInput(id, { use: true }); g.pushInput(id === 1 ? 2 : 1, {}); g.step(); } idle(); };
  for (const it of g.items.slice()) {
    a.x = it.x; a.y = it.y; idle();
    assert.ok(a.carry === it.k && a.slow < 1, 'picked up part ' + it.k);
    a.x = tr.x; a.y = tr.y - 70; idle();
    press(1, 30 * (Sim.ESC.INSTALL_T + 0.3));
    assert.ok(tr.parts[it.k] === 1 && a.carry == null, 'installed part ' + it.k);
  }
  assert.ok(tr.ready && g.snapshot().e.length >= 0, 'truck runs');
  a.x = tr.x; a.y = tr.y - 70; idle(); press(1, 1);
  assert.strictEqual(a.seat, 0, 'first in drives');
  b.x = tr.x; b.y = tr.y + 70; idle(); press(2, 1);
  assert.ok(b.seat > 0, 'second rides along');
  assert.ok(tr.solid.gone, 'truck no longer a parked obstacle');
  const x0 = tr.x;
  for (let i = 0; i < 60; i++) { g.pushInput(1, { mx: 1 }); g.pushInput(2, { ax: 1, fire: true }); g.step(); }
  assert.ok(tr.x > x0 + 100 && Math.hypot(b.x - Sim.seatPos(tr, b.seat).x, b.y - Sim.seatPos(tr, b.seat).y) < 1, 'drives, rider moves with it');
  assert.ok(g.bullets.length || g.snapshot().e.some((e) => e.t === 'shot' && e.id === 2), 'rider can shoot');
  // drive to the exit
  tr.x = g.map.exit.x + 50; tr.y = g.map.exit.y + 200; tr.a = 0; idle();
  assert.strictEqual(g.stage, 1, 'out of town: highway');
  assert.ok(a.seat === 0 && b.seat > 0 && g.map.path, 'everyone still aboard');
  // roadkill
  g.spawnZombie(tr.x + 140, tr.y, 0);
  for (let i = 0; i < 45; i++) { g.pushInput(1, { mx: 1 }); g.pushInput(2, {}); g.step(); }
  assert.ok(a.kills >= 1, 'run over a zombie: kill for the driver');
  // a blast near the truck hurts it; zero HP stalls it, holding E repairs
  tr.hp = 5; g.damageTruck(10);
  assert.ok(tr.stall, 'stalled');
  press(2, 30 * (Sim.ESC.REPAIR_T + 0.5));
  assert.ok(!tr.stall && tr.hp > 0, 'repaired from the bed');
  // junk roadblock: shooting / ramming breaks it
  const j = g.map.junk[0]; g.hitJunk(j, 99); assert.ok(j.gone, 'junk destroyed');
  const ex = g.map.exit; tr.x = ex.x + 50; tr.y = ex.y + 150; idle();
  assert.strictEqual(g.stage, 2, 'landing zone');
  assert.ok(a.seat == null && b.seat == null && g.base.phase === 0, 'out of the truck, build phase');
  const bd = g.map.builds.find((q) => q.kind === 'mg');
  a.x = bd.x + 30; a.y = bd.y; idle();
  press(1, 30 * (Sim.ESC.BUILD_T + 0.3));
  assert.ok(bd.built && !bd.s.gone, 'built an auto-gun');
  const z = g.spawnZombie(bd.x + 200, bd.y, 0);
  for (let i = 0; i < 60; i++) idle();
  assert.ok(!g.zombies.includes(z) && a.kills >= 2, 'auto-gun kills for its builder');
  g.base.t = Sim.ESC.PREP; idle(); assert.strictEqual(g.base.phase, 1, 'last wave');
  g.base.t = Sim.ESC.FINAL; idle(); assert.strictEqual(g.base.phase, 2, 'heli inbound');
  for (let i = 0; i < 30 * (Sim.ESC.LAND_T + 0.5); i++) idle();
  assert.strictEqual(g.base.phase, 3, 'heli landed');
  g.zombies = [];
  const pad = g.map.pad; a.x = pad.x; a.y = pad.y; b.x = pad.x + 40; b.y = pad.y; idle();
  assert.ok(g.base.phase === 4 && a.evac && b.evac && !g.over, 'everyone on the pad: they climb in, liftoff');
  const hz = g.spawnZombie(pad.x + 30, pad.y, 2), hp0 = a.hp;
  for (let i = 0; i < 30 * (Sim.ESC.LIFT_T + 0.3); i++) idle();
  assert.ok(g.over && g.won, 'rescued after the liftoff');
  assert.ok(a.hp === hp0 && g.heli.alt === 1 && g.heli.x > pad.x + 1000, 'safe in the air, flown away');
  assert.ok(!g.finished() && g.snapshot().g.po.f === Sim.POST.FILM, 'outro film runs before the room ends');
  for (let i = 0; i < 30 * (Sim.POST.FILM + 0.2); i++) g.step();
  assert.ok(!g.finished() && !g.over && g.stage === 3 && !a.evac && !b.evac, 'no imposter: after the film the nest begins');
  assert.ok(g.map.nest && a.hp === a.maxHp && !g.truck && g.snapshot().g.ns[0] === 0, 'crash landing: everyone healed, frenzy');
  const snap = g.snapshot();
  assert.ok(JSON.stringify(snap).length < 20000, 'snapshot size');
}

// level 3 – the nest: frenzy (double XP, loot rain) → the mother (phases, slam, charge, stun) → wipe → won
{
  const g = new Game({ random: Sim.mulberry32(21), flags: Sim.FLAGS.ESCAPE });
  const a = g.addPlayer(1, 'A'), b = g.addPlayer(2, 'B');
  g.setStage(2); g.gameOver(true);
  for (let i = 0; i < 30 * (Sim.POST.FILM + 0.2); i++) g.step();
  assert.strictEqual(g.stage, 3, 'nest');
  const N = Sim.NEST;
  a.inv = b.inv = 1e9;
  const tick = (n, ia, ib) => { for (let i = 0; i < n; i++) { if (a.offer) g.takeCard(a, a.offer[0]); if (b.offer) g.takeCard(b, b.offer[0]); g.pushInput(1, ia || {}); g.pushInput(2, ib || {}); g.step(); } };
  tick(30 * 6);
  assert.ok(g.zombies.length >= 8, 'frenzy: the horde pours in: ' + g.zombies.length);
  assert.ok(g.crates.length >= 2, 'loot rains down: ' + g.crates.length);
  const xp0 = g.xp, lv0 = g.lvl; g.gainXp(a, 1);
  assert.ok(g.lvl > lv0 || Math.abs(g.xp - xp0 - 2 / g.crowd()) < 1e-6, 'double XP in the frenzy');
  g.nest.t = N.FRENZY; tick(1);
  const m = g.nest.boss;
  assert.ok(m && m.boss && g.zombies.includes(m) && m.hp === m.maxHp && g.snapshot().g.ns[2] === 1000, 'the mother wakes');
  const hp1 = m.hp; g.damageZombie(m, 5, 0, 1); assert.strictEqual(m.hp, hp1, 'invulnerable during her entrance');
  g.zombies = [m]; g.spawnNest = () => {};
  tick(30 * 3);
  // phases
  m.boss.inv = 0; g.damageZombie(m, m.hp - m.maxHp * 0.6, 0, 1);
  assert.ok(m.boss.ph === 2 && m.boss.mode === 'roar' && g.slowT > 0, 'phase 2 with a roar');
  // slam: survivors close by get hurt and thrown back
  a.inv = 0; a.x = m.x + 120; a.y = m.y; const ax = a.x, ahp = a.hp;
  m.boss = Object.assign(m.boss, { mode: 'slam', t: 0, inv: 0 }); g.stepBoss(m, C.TICK, g.diff(), [a]);
  assert.ok(a.hp < ahp && a.x > ax + 30, 'slam hurts and knocks back');
  a.inv = 1e9; a.hp = a.maxHp;
  // charge into a wall: stunned, takes double damage
  const ar = g.map.arena; m.x = ar.x0 + 200; m.y = ar.y0 + 400; Object.assign(m.boss, { mode: 'dash', t: 2, dir: Math.PI, hit: [] });
  for (let i = 0; i < 20 && m.boss.mode === 'dash'; i++) g.stepBoss(m, C.TICK, g.diff(), []);
  assert.strictEqual(m.boss.mode, 'stun', 'charged into the wall: stunned');
  const h2 = m.hp; g.damageZombie(m, 3, 0, 1); assert.strictEqual(h2 - m.hp, 6, 'stunned: double damage');
  // acid fan
  Object.assign(m.boss, { mode: 'spit', t: 0, vol: 1 }); g.spits = []; g.stepBoss(m, C.TICK, g.diff(), [a]);
  assert.strictEqual(g.spits.length, N.FAN[2], 'fan of acid');
  // the kill: no XP afterwards, the brood collapses, round won
  g.brood(m.x, m.y, 5, 110);
  m.boss.inv = 0; g.damageZombie(m, 1e6, 0, 1);
  assert.ok(g.nest.phase === 2 && g.nest.killer === 1 && !g.zombies.includes(m), 'the mother is dead');
  const lv2 = g.lvl, xp2 = g.xp; g.gainXp(a, 50); assert.ok(g.lvl === lv2 && g.xp === xp2, 'no more level-ups');
  tick(30 * 7);
  assert.ok(g.over && g.won && g.zombies.length === 0 && g.finished(), 'everything dies, legend status, room done');
}

// level 3 with an imposter: the traitor fights for the mother
{
  const g = new Game({ random: Sim.mulberry32(22), flags: Sim.FLAGS.ESCAPE | Sim.FLAGS.IMPOSTER });
  const a = g.addPlayer(1, 'A'), b = g.addPlayer(2, 'B'), t = g.addPlayer(3, 'T');
  g.imposter = 3;
  g.setStage(2); g.gameOver(true);
  for (let i = 0; i < 30 * (Sim.POST.FILM + 0.5); i++) g.step();
  g.castVote(1, 3); g.castVote(2, 3); g.castVote(3, 1);
  assert.ok(g.post.vote.result.caught === 1 && !g.finished(), 'caught – but the nest still follows');
  for (let i = 0; i < 30 * (Sim.POST.REVEAL + 0.2); i++) g.step();
  assert.ok(g.stage === 3 && t.traitor && g.traitor === 3 && t.maxHp === Sim.NEST.T_HP_CAUGHT, 'the imposter turns – weakened when caught');
  assert.ok(Math.hypot(t.x - g.map.nest.x, t.y - g.map.nest.y) < 400 && t.y < a.y - 800, 'starts at the hive, far from the survivors');
  g.zombies = []; g.spawnNest = () => {}; g.nest.lootT = 1e9; g.crates = [];
  const z = g.spawnZombie(t.x + 30, t.y, 0); z.speedMul = 0;
  const thp = t.hp; t.inv = 0;
  for (let i = 0; i < 30; i++) { g.pushInput(3, {}); g.step(); }
  assert.ok(t.hp === thp, 'zombies leave the traitor alone');
  g.zombies = [];
  // claws
  a.inv = 0; a.x = t.x + 40; a.y = t.y; const ahp = a.hp;
  g.pushInput(3, { ax: 1, fire: true }); g.step();
  assert.ok(a.hp < ahp, 'claw hits a survivor');
  // call the horde
  t.callCd = 0; g.pushInput(3, { use: true }); g.step();
  assert.ok(g.zombies.length >= 3 && g.zombies.every((q) => q.kind === 1), 'calls runners');
  assert.ok(t.callCd > 10, 'call on cooldown');
  g.zombies = [];
  // survivors shoot him: no down state, he dies and comes back
  t.inv = 0; t.hp = 5; a.x = t.x - 100; a.y = t.y; a.a = 0;
  for (let i = 0; i < 30 && !t.dead; i++) { g.pushInput(1, { ax: 1, fire: true }); g.pushInput(3, {}); g.step(); }
  assert.ok(t.dead && !t.down && t.respawnT > 0, 'traitor killed (no bleed-out)');
  for (let i = 0; i < 30 * (Sim.NEST.T_RESPAWN + 1); i++) { g.pushInput(3, {}); g.step(); }
  assert.ok(!t.dead && Math.hypot(t.x - g.map.nest.x, t.y - g.map.nest.y) < 400, 'back at the hive');
  assert.ok(g.snapshot().p.find((q) => q.id === 3).tr === 1 && g.snapshot().g.ns[5] === 3, 'traitor in the snapshot');
  // the survivors fall: the traitor wins
  for (const p of [a, b]) { p.inv = 0; p.lives = 0; p.dead = true; }
  g.step();
  const go = g.snapshot().e.find((e) => e.t === 'gameover');
  assert.ok(g.over && !g.won && go && go.tw === 3 && g.finished(), 'traitor wins');
}

// weapon crates: on the map from the start (one in the police station), hold E → weapon in the slot, loud; full slot swaps
{
  const g = new Game({ random: Sim.mulberry32(5) }); g.zombies = []; g.spawnWaves = () => {}; g.direct = () => {};
  const p = g.addPlayer(1, 'A'); p.inv = 1e9;
  g.step();
  assert.ok(g.crates.length >= 3 && g.crates.some((c) => c.pol), 'crates on the map incl. police: ' + g.crates.length);
  assert.ok(g.snapshot().cr.length === g.crates.length, 'crates in the snapshot');
  const c = g.crates[0]; p.x = c.x; p.y = c.y + 20;
  const z = g.spawnZombie(c.x + 620, c.y, 0); z.state = 0; z.speedMul = 0;
  let i = 0;
  for (; i < 30 * 3 && p.weapon < 0; i++) { g.pushInput(1, { use: true }); g.step(); }
  assert.ok(p.weapon >= 0 && i >= 30 * Sim.WORLD.CRATE_T - 2, 'held E opens the crate: ' + i + ' ticks');
  assert.ok(!g.crates.includes(c), 'empty crate is gone');
  assert.ok(z.state === 2, 'opening it is loud: ' + z.state);
  // full slot: swap
  const c2 = g.crates[0], w0 = p.weapon, cw = c2.w; p.x = c2.x; p.y = c2.y + 20;
  g.pushInput(1, {}); g.step();
  for (let k = 0; k < 30 * 3 && p.weapon === w0; k++) { g.pushInput(1, { use: true }); g.step(); }
  if (cw !== w0) assert.ok(p.weapon === cw && c2.w === w0 && g.crates.includes(c2), 'full slot: guns are swapped');
}

// pressure director: a lone player is never left alone for long
{
  const g = new Game({ random: Sim.mulberry32(3) });
  const p = g.addPlayer(1, 'A'); p.inv = 1e9;
  let alone = 0, longest = 0;
  for (let i = 0; i < 30 * 90; i++) {
    if (p.offer) g.takeCard(p, p.offer[0]);
    g.pushInput(1, { mx: Math.sin(i / 200), my: Math.cos(i / 260) }); g.step(); g.events.length = 0;
    p.hp = p.maxHp;
    const near = g.zombies.some((z) => Math.hypot(z.x - p.x, z.y - p.y) < 400);
    alone = near ? 0 : alone + C.TICK; if (i > 30 * 8) longest = Math.max(longest, alone);
  }
  assert.ok(longest < 8, 'never alone for long: ' + longest.toFixed(1) + 's');
  assert.ok(g.zombies.some((z) => z.hunt === 1), 'director sends hunters');
}

// solo in the start part: 10 % less pressure than the base curve; later parts unchanged
{
  const g = new Game(); g.addPlayer(1, 'Solo'); g.time = 200;
  const base = g.baseDiff(), d = g.diff();
  assert.strictEqual(d.target, Math.round(base.target * C.SOLO_EASE), 'solo: fewer zombies');
  assert.ok(Math.abs(d.spawnEvery - base.spawnEvery / C.SOLO_EASE) < 1e-9, 'solo: slower spawns');
  assert.ok(Math.abs(d.dmg - base.dmg * C.SOLO_EASE) < 1e-9, 'solo: less damage');
  assert.ok(d.pressure <= base.pressure && d.calm > base.calm, 'solo: gentler director');
  g.addPlayer(2, 'Duo');
  assert.ok(g.diff().dmg === g.baseDiff().dmg, 'two players: no solo bonus');
}

// multi-player soak: no NaN
const g5 = new Game();
for (let id = 1; id <= 4; id++) g5.addPlayer(id, 'P' + id);
for (let i = 0; i < 30 * 120; i++) {
  for (let id = 1; id <= 4; id++) g5.pushInput(id, { mx: Math.sin(i / 40 + id), my: Math.cos(i / 55 + id), ax: Math.cos(i / 10), ay: Math.sin(i / 10), fire: i % 3 === 0 });
  g5.step();
  g5.snapshot();
}
for (const e of [...g5.players.values(), ...g5.zombies]) assert.ok(isFinite(e.x) && isFinite(e.y), 'finite positions');

// round statistics: kill sources, downs with weapon state, exposure, one summary per round
{
  const Stats = require('../public/stats.js');
  const g = new Game({ random: Sim.mulberry32(11) });
  let done = 0, sum = null;
  const col = Stats.attach(g, { host: 'test', onDone: (s) => { done++; sum = s; } });
  const p = g.addPlayer(1, 'A');
  for (let i = 0; i < 30; i++) { g.pushInput(1, {}); g.step(); }
  // pistol kill
  const z = g.spawnZombie(p.x + 60, p.y, 0); z.speedMul = 0; z.hp = 1;
  for (let i = 0; i < 30 && g.zombies.includes(z); i++) { g.pushInput(1, { ax: 1, ay: 0, fire: 1 }); g.step(); }
  // weapon kill
  p.weapon = 3; g.pushInput(1, { wpn: 1 }); g.step();
  const z2 = g.spawnZombie(p.x + 90, p.y, 2); z2.speedMul = 0;
  for (let i = 0; i < 60 && g.zombies.includes(z2); i++) { g.pushInput(1, { ax: 1, ay: 0, fire: 1 }); g.step(); }
  // go down while the railgun runs, by a brute
  p.inv = 0; g.hurtPlayer(p, 999, g.diff(), 'z2'); g.step();
  const s = col.finish('quit');
  assert.ok(s.kills.pistol >= 1 && s.kills.rail >= 1, 'kills per weapon: ' + JSON.stringify(s.kills));
  assert.ok(s.shots.pistol > 0 && s.shots.rail > 0 && s.dmg.rail > 0, 'shots and damage per weapon');
  assert.strictEqual(s.downs.length, 1, 'one down recorded');
  assert.ok(s.downs[0].cause === 'Brecher' && s.downs[0].state === 'wpn' && s.downs[0].wpn === 'rail', 'down: cause + weapon state ' + JSON.stringify(s.downs[0]));
  assert.ok(s.expo.none > 0 && s.expo.wpn > 0 && s.expoDowns.wpn === 1, 'exposure per weapon state ' + JSON.stringify([s.expo, s.expoDowns]));
  assert.ok(s.wUsed.rail === 1 && s.wUses[0].kills >= 1, 'weapon use with kills');
  assert.ok(done === 1 && col.finish('again') === sum && done === 1, 'summary is built once');
  assert.ok(JSON.stringify(s).length < 200000, 'summary small enough to post');
}

// imposter mode: normal cards + 3 sabotage cards, private offer, sabotage hardens the round, vague hint
{
  const g = new Game({ seed: 77, flags: Sim.ALL_FLAGS }); g.spawnWaves = () => {}; g.direct = () => {};
  const a = g.addPlayer(1, 'A'), b = g.addPlayer(2, 'B'); g.addPlayer(3, 'C');
  g.setImposter(1);
  g.gainXp(a, 1000 * Sim.xpNeed(1) / 1000 * g.crowd());
  const nA = a.offer.filter((c) => c < Sim.SAB_BASE).length;
  assert.ok(a.offer.length === nA + 3 && a.offer.slice(0, nA).every((c) => c < Sim.SAB_BASE) && a.offer.slice(nA).every((c) => c >= Sim.SAB_BASE), 'imposter: normal then 3 sabotage ' + a.offer);
  assert.ok(b.offer.length <= 3 && b.offer.every((c) => c < Sim.SAB_BASE), 'survivor: only normal cards');
  const sn = g.snapshot();
  assert.ok(sn.g.im === 1 && sn.p.every((p) => p.of === undefined) && sn.p.every((p) => p.ch === 1), 'offers are not in the shared snapshot');
  const pa = g.privateOf(1), pb = g.privateOf(2);
  assert.ok(pa.im === 1 && pa.of.length === a.offer.length && pb.im === undefined && pb.ic === undefined && pb.of.length === b.offer.length, 'private parts');
  g.takeCard(b, Sim.SAB_BASE); assert.ok(g.sab.every((v) => v === 0), 'survivor cannot sabotage');
  const zm = Sim.SABOTAGE.findIndex((c) => c.id === 'zmore'), zh = Sim.SABOTAGE.findIndex((c) => c.id === 'zhp');
  const t0d = g.diff().target;
  a.offer = [0, 1, 2, Sim.SAB_BASE + zm]; g.pushInput(1, { pick: 4 }); g.step();
  assert.ok(!a.offer && g.sab[zm] === 1 && g.diff().target === t0d + 8, 'Horde picked via input 4');
  assert.ok(!g.snapshot().e.some((e) => e.t === 'card' && e.id === 1), 'no public card event for sabotage');
  g.takeSabotage(a, zh); g.takeSabotage(a, zh); g.takeSabotage(a, zh); g.takeSabotage(a, zh);
  assert.ok(g.sab[zh] === 3, 'stacks at most 3 times');
  assert.ok(g.spawnZombie(a.x + 900, a.y, 0).hp >= Math.ceil(Sim.KINDS[0].hp * 1.75), 'zombies get tougher');
  const cr = Sim.SABOTAGE.findIndex((c) => c.id === 'crawl'), n0 = g.zombies.filter((z) => z.kind === 3).length;
  g.takeSabotage(a, cr);
  assert.ok(g.zombies.filter((z) => z.kind === 3).length === n0 + 3, 'Kriecher: 3 crawlers');
  // clear the others' offers so the round runs again
  for (const q of g.players.values()) { q.offer = null; q.pendLv = 0; }
  let hints = 0;
  for (let i = 0; i < 30 * 25; i++) { for (const id of [1, 2, 3]) g.pushInput(id, {}); g.step(); hints += g.snapshot().e.filter((e) => e.t === 'sab').length; }
  assert.ok(hints === g.sab.reduce((x, y) => x + y, 0), 'one vague hint per sabotage: ' + hints);
  // auto-pick never chooses a sabotage card
  for (const q of g.players.values()) { q.inv = 99; }
  g.gainXp(a, Sim.xpNeed(g.lvl) * g.crowd()); const s0 = g.sab.join('');
  assert.ok(a.offer && a.offer.some((c) => c >= Sim.SAB_BASE), 'imposter offered sabotage again');
  for (let i = 0; i < 30 * (Sim.C.CARD_T + 2); i++) { for (const id of [1, 2, 3]) g.pushInput(id, {}); g.step(); }
  assert.ok(!a.offer && g.sab.join('') === s0, 'auto-pick takes a normal card');
}

// room: imposter only with the mode on and 3+ players; snapshot carries a private part per player
{
  const { Room } = require('../public/lobby.js');
  const mk = (id) => { const m = { id, name: 'P' + id, inbox: [], send: (x) => m.inbox.push(x) }; return m; };
  const room = new Room('IMPO'); const [h, g2, g3] = [mk(1), mk(2), mk(3)];
  room.join(h); room.join(g2);
  room.handle(h, { t: 'opts', f: Sim.DEFAULT_FLAGS | Sim.FLAGS.IMPOSTER });
  room.start(); assert.strictEqual(room.game.imposter, null, 'no imposter with 2 players'); room.stop();
  room.join(g3);
  room.start(); assert.ok([1, 2, 3].includes(room.game.imposter), 'imposter with 3 players');
  room.tick();
  const snaps = [h, g2, g3].map((m) => m.inbox.filter((x) => x.t === 'snap').pop());
  assert.ok(snaps.every((x) => x.me) && snaps.filter((x) => x.me.im).length === 1, 'exactly one player learns they are the imposter');
  room.stop();
  room.handle(h, { t: 'opts', f: Sim.DEFAULT_FLAGS });
  room.start(); assert.strictEqual(room.game.imposter, null, 'mode off: no imposter'); room.stop();
}

// highway: road packs mostly come out of the roadside, hunting the truck
{
  const g = new Game({ seed: 9, flags: Sim.DEFAULT_FLAGS | Sim.FLAGS.ESCAPE });
  g.addPlayer(1, 'A');
  g.setStage(1);
  const packs = g.packs.slice(); let side = 0, all = 0, rush = true;
  assert.ok(packs.length && packs.every((q) => q.ux != null), 'packs know the road direction');
  for (const pk of packs) {
    g.packs = [pk]; g.zombies = []; g.truck.x = pk.x - pk.ux * 600; g.truck.y = pk.y - pk.uy * 600;
    g.stepEscape(0.033, g.diff());
    const nx = -pk.uy, ny = pk.ux;
    for (const z of g.zombies) { const o = Math.abs((z.x - pk.x) * nx + (z.y - pk.y) * ny); all++; if (o > 160) side++; if (o > 215 && z.state !== 2) rush = false; }
  }
  assert.ok(all > 20 && side / all >= 0.55, `most come from the roadside (${side}/${all})`);
  assert.ok(rush, 'flankers rush the truck');
}

// imposter vote after the round: open after the film, no self-vote, majority catches the imposter
{
  const g = new Game({ seed: 3, flags: Sim.DEFAULT_FLAGS | Sim.FLAGS.IMPOSTER });
  for (const id of [1, 2, 3]) g.addPlayer(id, 'P' + id);
  g.setImposter(2);
  g.gameOver(true);
  assert.ok(!g.voteOpen() && !g.castVote(1, 2), 'no vote during the film');
  for (let i = 0; i < 30 * (Sim.POST.FILM + 0.1); i++) g.step();
  assert.ok(g.voteOpen(), 'vote opens after the film');
  assert.ok(!g.castVote(1, 1), 'no self vote');
  g.castVote(1, 2); g.castVote(3, 2); assert.ok(!g.post.vote.result, 'waits for everybody');
  g.castVote(2, 1);
  const r = g.snapshot().g.po.v.r;
  assert.ok(r && r.imp === 2 && r.caught === 1 && r.tally[0][0] === 2 && r.tally[0][1] === 2, 'imposter caught ' + JSON.stringify(r));
  assert.ok(!g.finished(), 'reveal is shown for a moment');
  for (let i = 0; i < 30 * (Sim.POST.REVEAL + 0.2); i++) g.step();
  assert.ok(g.finished(), 'then done');
  // a tie or a lost round: the imposter gets away; time runs out without votes
  const g2 = new Game({ seed: 3, flags: Sim.DEFAULT_FLAGS | Sim.FLAGS.IMPOSTER });
  for (const id of [1, 2, 3]) g2.addPlayer(id, 'P' + id);
  g2.setImposter(3); g2.gameOver(false);
  assert.ok(g2.voteOpen(), 'lost round: vote at once');
  g2.castVote(1, 2); g2.castVote(2, 1); g2.castVote(3, 1);
  assert.ok(g2.post.vote.result.caught === 0, 'wrong guess: imposter escapes');
  const g3 = new Game({ seed: 3, flags: Sim.DEFAULT_FLAGS | Sim.FLAGS.IMPOSTER });
  for (const id of [1, 2, 3]) g3.addPlayer(id, 'P' + id);
  g3.setImposter(1); g3.gameOver(false);
  for (let i = 0; i < 30 * (Sim.POST.VOTE + 0.2); i++) g3.step();
  assert.ok(g3.post.vote.result && g3.post.vote.result.caught === 0, 'time out resolves the vote');
}

// network: a reconnect from the same device takes over its seat (no ghost player), a stale
// connection leaving later changes nothing, silent players don't freeze the card pause
{
  const { Room } = require('../public/lobby.js');
  const sent = [];
  const mk = (id, cid) => ({ id, name: 'P' + id, cid, send(m) { sent.push([this.id, m.t]); }, kicked: 0, kick() { this.kicked++; } });
  const room = new Room('TEST', {});
  const a = mk(1, 'cid-aaaaaaaa'), b = mk(2, 'cid-bbbbbbbb');
  room.join(a); room.join(b); room.start();
  clearInterval(room.loop); room.loop = null;
  const b2 = mk(7, 'cid-bbbbbbbb');
  room.join(b2);
  assert.strictEqual(room.members.size, 2, 'takeover: still two members');
  assert.strictEqual(room.game.players.size, 2, 'takeover: still two players in the game');
  assert.strictEqual(b2.id, 2, 'takeover: the new connection gets the old id');
  assert.strictEqual(b.kicked, 1, 'takeover: the stale connection is closed');
  assert.ok(sent.some(([id, t]) => id === 2 && t === 'hello'), 'takeover: new connection told its id');
  room.leave(b); // the stale socket finally closes
  assert.strictEqual(room.members.size, 2, 'stale leave is ignored');
  room.drop(b2); // connection closed by accident: seat kept for a reconnect
  assert.strictEqual(room.game.players.size, 2, 'dropped: seat kept during the grace period');
  const b3 = mk(8, 'cid-bbbbbbbb');
  room.join(b3);
  assert.ok(b3.id === 2 && room.members.size === 2 && !b2.graceT, 'reconnect within the grace period takes the seat back');
  room.leave(b3);
  assert.strictEqual(room.game.players.size, 1, 'real leave removes the player');
  // culling: zombies far away are not sent
  room.join(mk(3, 'cid-cccccccc'));
  const g = room.game; const p1 = g.players.get(1);
  const snap = g.snapshot();
  snap.z = [[901, p1.x + 50, p1.y, 0, 0, 0, 0], [902, p1.x + 5000, p1.y, 0, 0, 0, 0], [903, p1.x + 5000, p1.y, 0, 0, 7, 0]];
  assert.deepStrictEqual(room.view(snap, 1).z.map((z) => z[0]), [901, 903], 'view: near zombies and the boss only');
  room.stop();
  // card pause: a player who sends nothing gets a card after 3 s instead of CARD_T
  const gc = new Game({ seed: 5 });
  gc.addPlayer(1, 'A'); gc.addPlayer(2, 'B');
  for (const p of gc.players.values()) { p.pendLv = 1; gc.offerCards(p); }
  assert.ok(gc.paused(), 'cards pause the round');
  let tt = 0;
  while (gc.paused() && tt < 40) { gc.pushInput(1, { pick: 1, seq: 1 }); gc.step(C.TICK); tt += C.TICK; }
  assert.ok(tt < 4, `silent player auto-picks after ~3 s (took ${tt.toFixed(1)} s)`);
  // a missed input: the player keeps moving, the late input doesn't move a second time
  const gm = new Game({ seed: 5 });
  const pm = gm.addPlayer(1, 'A'); pm.inv = 1e9;
  const x0 = pm.x, y0 = pm.y;
  gm.pushInput(1, { mx: 1, my: 0, seq: 1 }); gm.step(C.TICK);
  gm.step(C.TICK); // input 2 is late
  assert.strictEqual(pm.ext, 1, 'late input: moved ahead once');
  gm.pushInput(1, { mx: 1, my: 0, seq: 2 }); gm.pushInput(1, { mx: 1, my: 0, seq: 3 }); gm.step(C.TICK);
  assert.strictEqual(pm.ext, 0, 'late input settled');
  const moved = Math.hypot(pm.x - x0, pm.y - y0), want = 3 * C.P_SPEED * C.TICK;
  assert.ok(Math.abs(moved - want) < 1 || moved < want, `three inputs = three steps (${moved.toFixed(1)} vs ${want.toFixed(1)})`);
}

console.log(`sim ok – round: ${seen.over ? 'overrun at ' + seen.over.time + 's' : 'survived'}, max zombies ${maxZ}, slowest tick ${worst.toFixed(1)}ms, snapshot ${json.length}B, ${Date.now() - t0}ms total`);
