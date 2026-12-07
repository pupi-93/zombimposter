/*
 * ZOMBIMPOSTER – shared simulation
 * Runs on the server (authoritative, multiplayer), in the P2P host's browser and in
 * solo mode; the client also uses movePlayer() for prediction. No DOM access in here.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ZSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- tuning
  const C = {
    TICK: 1 / 30,
    W: 6000,
    H: 4000,
    PR: 14, // player radius
    ZR: 15, // walker radius
    P_SPEED: 190,
    P_HP: 100,
    RESPAWN: 5,
    SPAWN_INVULN: 2,
    FIRE_CD: 0.16,
    MAG: 12,
    RELOAD: 1.3,
    SPREAD: 0.045,
    BULLET_SPEED: 1100,
    BULLET_LIFE: 0.5,
    ROUND: 300, // seconds until the horde
    Z_START: 30,
    Z_MAX: 140,
    CROWD: 0.75, // per extra player: more zombies, faster spawns, XP split (solo is the reference)
    Z_WANDER: 32,
    Z_SEARCH: 80,
    Z_CHASE: 108,
    Z_ATK_CD: 0.9,
    Z_SIGHT: 300, // sees you in the dark within this range (with line of sight)
    Z_HEAR: 105, // notices you no matter what
    Z_LIGHT: 470, // notices a flashlight pointed at it
    Z_SHOT_HEAR: 620, // walks towards gunshots
    Z_FORGET: 5,
    LIVES: 3, LIVES_MAX: 5, // lives per player; extra ones lie around the city
    SOLO_EASE: 0.9, // alone in the city (escape part 1 / classic round): 10 % less pressure
    BLEED: 20, // seconds a downed player can wait for a teammate
    REVIVE_T: 3, REVIVE_R: 60, REVIVE_HP: 40,
    CARD_T: 30, // seconds to pick a level-up card before one is chosen
    COMBO_T: 2.6, // seconds between kills to keep a combo alive
    CRIT: 0.12, // chance a bullet crits (double damage)
    WPN_T: 30, // seconds a weapon card lasts once fired up
    WPN_OFFER: 0.4, // chance a level-up offers a weapon card (only with an empty slot)
    COLORS: ['#4fd1ff', '#ffb547', '#c77dff', '#5dff9b', '#ff6b8b', '#f4f1de'],
  };

  // zombie types (index = kind):
  // 0 walker · 1 runner (wave 3+) · 2 brute (wave 4+) · 3 crawler (from the start: lies still like a
  // corpse, only notices you up close) · 4 spitter (wave 2+: acid from range) · 5 bloater (wave 4+:
  // bursts next to you – or when shot, taking its friends with it) · 6 screamer (wave 2+: shrieks and
  // calls every zombie around, then keeps its distance)
  const KINDS = [
    { name: 'Walker', r: 15, hp: 4, speed: 1, dmg: 14, push: 9, xp: 1 },
    { name: 'Renner', r: 13, hp: 2, speed: 1.7, dmg: 9, push: 12, xp: 1 },
    { name: 'Brecher', r: 21, hp: 15, speed: 0.72, dmg: 30, push: 2, xp: 4 },
    { name: 'Kriecher', r: 12, hp: 2, speed: 0.6, dmg: 12, push: 6, sight: 0.35, still: true, xp: 1 },
    { name: 'Spucker', r: 14, hp: 4, speed: 0.85, dmg: 8, push: 8, xp: 2 },
    { name: 'Platzer', r: 19, hp: 5, speed: 0.7, dmg: 0, push: 3, xp: 2 },
    { name: 'Schreier', r: 13, hp: 3, speed: 1.15, dmg: 6, push: 11, xp: 2 },
    { name: 'Die Mutter', r: 50, hp: 420, speed: 0.78, dmg: 40, push: 0, xp: 1, boss: 1 }, // the end boss of the nest (level 3)
  ];
  const Z = {
    SPIT_RANGE: 330, SPIT_WIND: 0.55, SPIT_CD: 2.6, SPIT_SPEED: 360, SPIT_LIFE: 1.3, SPIT_DMG: 16,
    FUSE: 0.75, FUSE_DIST: 62, BOOM_R: 135, BOOM_DMG: 45, BOOM_ZDMG: 5,
    SCREAM_T: 1.1, SCREAM_CD: 9, SCREAM_R: 950, RAGE_T: 5, RAGE: 1.3, SCREAMER_KEEP: 280,
  };
  // interactive world
  const WORLD = {
    BARRICADE_T: 1.6, DOOR_HP: 30, BARRICADE_HP: 110, TAP: 0.35,
    BASH: [10, 8, 45, 6, 6, 10, 5], // door damage per second by zombie kind
    MED: 4, MED_HEAL: 60,
    MED_REFILL: 30, // the pharmacy restocks one dose every N seconds …
    PHARM_LIFE: 90, // … and puts out an extra life every N seconds: worth holding
    LIFE_START: 2, LIFE_EVERY: 75, LIFE_ON_MAP: 3, PICK_R: 30,
    BARREL: { r: 150, p: 50, z: 8 }, PUMP: { r: 240, p: 70, z: 12 },
    ALARM_T: 12, ALARM_R: 950, GEN_NOISE: 700, FIRE_R: 46,
    // weapon crates: hold E to crack one open (loud!) – the weapon goes into your slot (swapped if it's full)
    CRATE_T: 1.1, CRATE_START: 3, CRATE_ON_MAP: 4, CRATE_EVERY: 28, CRATE_NOISE: 650, POLICE_CRATE: 45,
    HELI_FIRST: [60, 100], HELI_EVERY: [80, 130], HELI_SPEED: 260, HELI_NOISE: 600,
  };
  // escape mode: fix the pickup truck in the city, drive it out along the highway, hold the landing zone
  const ESC = {
    PARTS: [{ id: 'bat', name: 'Batterie' }, { id: 'tire', name: 'Reifen' }, { id: 'fuel', name: 'Benzinkanister' }],
    CARRY_SLOW: 0.8, INSTALL_T: 1.5, BOARD_R: 70, BOARD_V: 70,
    L: 190, W: 92, HP: 220, SPEED: 420, REVERSE: 170, ACCEL: 280, BRAKE: 600, COAST: 260, TURN: 2.1,
    RUNOVER_V: 130, CRASH_V: 230, REPAIR_T: 4, REPAIR_HP: 0.55,
    BUILD_T: 3, PREP: 60, FINAL: 150, PAD_R: 150, LAND_T: 7, LIFT_T: 6,
    MG_R: 560, MG_CD: 0.2, JUNK_HP: 12,
    FLANK: 0.75, FLANK_IN: 190, FLANK_OUT: 260, // road packs: share that comes from the roadside, how far out
    RUNOVER_SLOW: 0.88, // speed kept per zombie run over (ploughing through a crowd costs momentum)
  };
  // seats in truck space (x forward, y right): driver, passenger window, four on the bed
  const SEATS = [[34, -21], [34, 21], [-30, -24], [-30, 24], [-70, -24], [-70, 24]];
  const seatPos = (tr, i) => {
    const [sx, sy] = SEATS[i], c = Math.cos(tr.a), sn = Math.sin(tr.a);
    return { x: tr.x + c * sx - sn * sy, y: tr.y + sn * sx + c * sy };
  };
  // distance from a point to the truck's (rotated) body
  const truckDist = (tr, x, y) => {
    const c = Math.cos(tr.a), sn = Math.sin(tr.a), dx = x - tr.x, dy = y - tr.y;
    const u = dx * c + dy * sn, v = -dx * sn + dy * c;
    const qu = Math.max(0, Math.abs(u) - ESC.L / 2), qv = Math.max(0, Math.abs(v) - ESC.W / 2);
    return Math.hypot(qu, qv);
  };

  // level-up cards: kills give XP, each level offers 3 of these (max stacks each)
  const CARDS = [
    { id: 'fire', name: 'Abzug', desc: '+15 % Feuerrate', max: 5, r: 0 },
    { id: 'speed', name: 'Sprinter', desc: '+8 % Tempo', max: 4, r: 0 },
    { id: 'hp', name: 'Zäh', desc: '+20 Max-HP, heilt 20', max: 5, r: 0 },
    { id: 'dmg', name: 'Wucht', desc: '+50 % Schaden', max: 4, r: 1 },
    { id: 'mag', name: 'Trommel', desc: '+4 Schuss im Magazin', max: 4, r: 0 },
    { id: 'reload', name: 'Flinke Hände', desc: '−20 % Nachladezeit', max: 3, r: 0 },
    { id: 'regen', name: 'Adrenalin', desc: '+1 HP pro Sekunde', max: 3, r: 1 },
    { id: 'xp', name: 'Schnell lernen', desc: '+25 % Erfahrung', max: 3, r: 1 },
    { id: 'medic', name: 'Sanitäter', desc: 'Wiederbeleben 40 % schneller, +30 HP für den Kumpel', max: 2, r: 1 },
    { id: 'pierce', name: 'Durchschlag', desc: 'Kugeln treffen +1 Zombie mehr', max: 3, r: 2 },
    { id: 'chain', name: 'Kettenreaktion', desc: '15 % Chance: Kill explodiert', max: 3, r: 2 },
    { id: 'vamp', name: 'Vampir', desc: 'Jeder Kill heilt 2 HP', max: 3, r: 1 },
    { id: 'luck', name: 'Glück', desc: '+8 % kritische Treffer', max: 3, r: 1 },
    // weapon cards: go into the weapon slot, fired up with Q for WPN_T seconds
    { id: 'minigun', name: 'Minigun', desc: 'Kugelhagel ohne Nachladen', max: 99, r: 3, w: 0 },
    { id: 'shotgun', name: 'Schrotflinte', desc: '9 Schrotkugeln im Fächer, wirft zurück', max: 99, r: 3, w: 1 },
    { id: 'flamer', name: 'Flammenwerfer', desc: 'Feuerkegel – Brennende stecken andere an', max: 99, r: 3, w: 2 },
    { id: 'rail', name: 'Railgun', desc: 'Durchschlägt alles in einer Linie', max: 99, r: 3, w: 3 },
    { id: 'tesla', name: 'Tesla', desc: 'Blitz springt auf 7 Zombies', max: 99, r: 3, w: 4 },
  ];
  // the weapons behind those cards (cd = seconds between shots)
  const WEAPONS = [
    { id: 'minigun', name: 'MINIGUN', cd: 0.05, col: '#ffd27a' },
    { id: 'shotgun', name: 'SCHROTFLINTE', cd: 0.42, col: '#ff9a4a' },
    { id: 'flamer', name: 'FLAMMENWERFER', cd: 0.045, col: '#ff6a2a' },
    { id: 'rail', name: 'RAILGUN', cd: 0.55, col: '#7af0ff' },
    { id: 'tesla', name: 'TESLA', cd: 0.24, col: '#b88aff' },
  ];
  const WEAPON_CARDS = CARDS.map((c, i) => (c.w != null ? i : -1)).filter((i) => i >= 0);
  // imposter mode (online, 3+ players, host switches it on before the round): one player is secretly the
  // imposter and gets 3 sabotage cards on top of the normal ones at every level-up. Sabotage makes the round
  // harder for everybody; the others only notice it indirectly (effects + a vague "something is wrong").
  // Offer entries ≥ SAB_BASE are sabotage cards. `need` = only offered when the effect can happen.
  const SAB_BASE = 100;
  const IMPOSTER_MIN = 3; // players in the room
  const SABOTAGE = [
    { id: 'zhp', name: 'Verseucht', desc: 'Neue Zombies +25 % Leben', max: 3 },
    { id: 'zspd', name: 'Hetzjagd', desc: 'Zombies +7 % Tempo', max: 3 },
    { id: 'zdmg', name: 'Blutrausch', desc: 'Zombies +15 % Schaden', max: 3 },
    { id: 'zmore', name: 'Horde', desc: '+8 Zombies, schnellerer Nachschub', max: 3 },
    { id: 'alarm', name: 'Autoalarm', desc: 'Ein Auto nahe eines Überlebenden geht los', max: 3, need: (g) => g.has(FLAGS.ALARMS) && (g.map.cars || []).some((c) => !c.burning && !c.alarmed) },
    { id: 'dark', name: 'Stromausfall', desc: 'Ein laufender Generator geht aus', max: 3, need: (g) => g.has(FLAGS.GENERATORS) && g.map.gens.some((q) => q.on) },
    { id: 'crawl', name: 'Kriecher', desc: '3 Kriecher legen sich nahe eines Überlebenden hin', max: 3 },
  ];
  // level 3 – the nest: a crash landing in the middle of the hive. First a frenzy (waves of easy kills,
  // double XP, loot raining down), then the mother of them all. In imposter rounds the imposter
  // fights on her side as the traitor: a fast mutant with claws who can call the horde.
  const NEST = {
    FRENZY: 32, LOOT_EVERY: 7, LOOT_BOSS: 12,
    BOSS_HP: 340, BOSS_PER: 0.5, // HP and + per extra survivor
    SLAM_R: 270, SLAM_DMG: 28, SLAM_KB: 110, MELEE: 40,
    CHARGE_V: 800, CHARGE_T: 0.8, CHARGE_DMG: 34, STUN: 1.9,
    FAN: [0, 7, 7, 11], CD: [0, 2.6, 2.0, 1.35], ROAR: 2.2,
    T_HP: 500, T_HP_CAUGHT: 300, T_CLAW: 22, T_CLAW_R: 74, T_CLAW_CD: 0.5, T_BULLET: 9, T_RESPAWN: 10, T_CALL_CD: 14, T_SPEED: 1.12,
  };
  // after the round: the outro film (won rounds), then – in imposter rounds – everybody votes who it was
  const POST = { FILM: 24, VOTE: 30, REVEAL: 7 };
  const xpNeed = (lvl) => 5 + 4 * (lvl - 1); // XP for the next level
  // stats of a player from their cards
  function applyCards(p) {
    const n = (id) => p.cards[CARDS.findIndex((c) => c.id === id)] || 0;
    p.fireMul = Math.pow(0.87, n('fire'));
    p.spd = 1 + 0.08 * n('speed');
    p.maxHp = C.P_HP + 20 * n('hp');
    p.dmg = 1 + 0.5 * n('dmg');
    p.mag = C.MAG + 4 * n('mag');
    p.reloadMul = Math.pow(0.8, n('reload'));
    p.regen = n('regen');
    p.xpMul = 1 + 0.25 * n('xp');
    p.medic = n('medic');
    p.pierce = n('pierce');
    p.chainP = 0.15 * n('chain');
    p.vamp = 2 * n('vamp');
    p.crit = C.CRIT + 0.08 * n('luck');
  }

  // explosion kinds → damage source names for the statistics
  const BLAST_SRC = ['bloater', 'barrel', 'pump'];

  // what a zombie is doing right now (sent to clients so they can animate the telegraph)
  const ACT = { NONE: 0, SPIT: 1, FUSE: 2, SCREAM: 3, SLAM: 4, CHARGE: 5 };

  const WAVES = [
    { title: 'WELLE 1', sub: 'Bleib im Licht. Nicht jede Leiche ist tot.' },
    { title: 'WELLE 2', sub: 'Spucker und Schreier! Schalt sie zuerst aus.' },
    { title: 'WELLE 3', sub: 'Renner gesichtet!' },
    { title: 'WELLE 4', sub: 'Brecher und Platzer im Anmarsch.' },
    { title: 'WELLE 5', sub: 'Die Stadt kippt.' },
  ];

  // difficulty levels (index = level): hard is the original tuning, the others scale it down
  const LEVELS = [
    { key: 'easy', name: 'Leicht', desc: 'Weniger, langsamere Zombies, weniger Schaden, 5 Leben', count: 0.55, spawn: 1.7, speed: 0.88, ramp: 0.5, dmg: 0.55, sight: 0.8, hunt: 0.45, special: 0.5, respawn: 0.6, lives: 5, livesMax: 7, bleed: 35 },
    { key: 'medium', name: 'Mittel', desc: 'Etwas weniger Druck, 4 Leben', count: 0.78, spawn: 1.3, speed: 0.95, ramp: 0.75, dmg: 0.78, sight: 0.9, hunt: 0.75, special: 0.75, respawn: 0.8, lives: 4, livesMax: 6, bleed: 26 },
    { key: 'hard', name: 'Schwer', desc: 'Volle Horde, 3 Leben', count: 1, spawn: 1, speed: 1, ramp: 1, dmg: 1, sight: 1, hunt: 1, special: 1, respawn: 1, lives: C.LIVES, livesMax: C.LIVES_MAX, bleed: C.BLEED },
  ];
  const DEFAULT_LEVEL = 2;
  const levelOf = (l) => LEVELS[l] || LEVELS[DEFAULT_LEVEL];

  // difficulty curve over the round (f: 0 → 1 at the horde), scaled by the level
  function difficulty(t, level) { return scaleLevel(baseDifficulty(t), level); }
  function scaleLevel(d, level) {
    const L = levelOf(level);
    if (L.count === 1) return d;
    const sp = (v) => v * L.special;
    return Object.assign(d, {
      target: Math.round(d.target * L.count),
      spawnEvery: d.spawnEvery * L.spawn,
      speed: L.speed * (1 + (d.speed - 1) * L.ramp),
      dmg: L.dmg * (1 + (d.dmg - 1) * L.ramp),
      sight: L.sight * (1 + (d.sight - 1) * L.ramp),
      hunt: d.hunt * L.hunt,
      hpBonus: L.key === 'easy' && !d.horde ? 0 : d.hpBonus,
      runner: sp(d.runner), brute: sp(d.brute), spitter: sp(d.spitter), screamer: sp(d.screamer), bloater: sp(d.bloater),
      respawn: d.respawn * L.respawn,
      pressure: Math.max(1, Math.round(d.pressure * L.count)),
      group: Math.max(1, Math.round(d.group * L.count)),
      calm: d.calm * L.spawn,
      dirEvery: d.dirEvery * L.spawn,
    });
  }
  function baseDifficulty(t) {
    const f = Math.min(1, t / C.ROUND);
    const horde = t >= C.ROUND;
    return {
      f, horde,
      wave: horde ? 5 : Math.min(4, Math.floor(t / 60)),
      target: horde ? C.Z_MAX : Math.round(C.Z_START + 65 * Math.pow(f, 1.3)),
      spawnEvery: horde ? 0.12 : 3 - 2.5 * f,
      speed: horde ? 1.45 : 1 + 0.35 * f,
      hpBonus: f > 0.6 ? 1 : 0,
      dmg: 1 + 0.5 * f,
      sight: 1 + 0.35 * f,
      hunt: horde ? 1 : 0.15 + 0.6 * f, // chance a new zombie already hunts a player
      runner: t >= 120 ? Math.min(0.4, 0.15 + 0.4 * (f - 0.4)) : 0,
      brute: t >= 180 ? Math.min(0.15, 0.06 + 0.2 * (f - 0.6)) : 0,
      crawler: horde ? 0.06 : 0.12,
      spitter: t >= 60 ? Math.min(0.12, 0.07 + 0.1 * (f - 0.2)) : 0,
      screamer: t >= 60 ? (horde ? 0.03 : 0.05) : 0,
      bloater: t >= 180 ? Math.min(0.1, 0.06 + 0.1 * (f - 0.6)) : 0,
      respawn: C.RESPAWN + 5 * f,
      // pressure director: zombies that should be on each player's heels, group size, max seconds alone
      pressure: horde ? 14 : Math.round(3 + 8 * f),
      group: horde ? 4 : 1 + Math.floor(f * 3.2),
      calm: horde ? 1 : 1.8 - 0.8 * f,
      dirEvery: horde ? 0.4 : 1.4 - 0.8 * f,
    };
  }

  // ---------------------------------------------------------------- rng
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------------------------------------------------------------- options
  // feature switches, chosen in the options menu (host decides for a room)
  const FLAGS = { INTERIORS: 1, DOORS: 2, ALARMS: 4, BARRELS: 8, GENERATORS: 16, PHARMACY: 32, RANDOM: 64, WEATHER: 128, HELI: 256, ESCAPE: 512, IMPOSTER: 1024 };
  const FLAG_LIST = [
    ['IMPOSTER', 'Imposter-Modus', 'Nur online ab 3 Spielern: einer ist heimlich der Imposter und sabotiert beim Level-up'],
    ['ESCAPE', 'Flucht-Modus', 'Truck reparieren, aus der Stadt fliehen, Landeplatz halten – aus: Überleben bis zur Horde'],
    ['INTERIORS', 'Begehbare Gebäude', 'Supermarkt, Polizeiwache, Wohnhäuser, Tankstellen-Shop'],
    ['DOORS', 'Türen & Barrikaden', 'Türen öffnen, schließen, verbarrikadieren – Zombies brechen sie auf'],
    ['ALARMS', 'Autoalarm', 'Schüsse auf Autos lösen Alarm aus und locken Zombies an'],
    ['BARRELS', 'Fässer & Tankstelle', 'Rote Fässer und Zapfsäulen explodieren'],
    ['GENERATORS', 'Generatoren', 'Stromausfall in Vierteln – Generatoren schalten die Laternen'],
    ['PHARMACY', 'Apotheke', 'Medizinschrank heilt, Vorrat ist begrenzt'],
    ['RANDOM', 'Zufällige Stadt', 'Jede Runde ein neuer Stadtplan'],
    ['WEATHER', 'Wetter', 'Regen, Nebel oder Gewitter'],
    ['HELI', 'Hubschrauber', 'Suchscheinwerfer über der Stadt lockt Zombies an'],
  ].map(([key, label, desc]) => ({ key, bit: FLAGS[key], label, desc }));
  const ALL_FLAGS = FLAG_LIST.reduce((a, f) => a | f.bit, 0);
  const DEFAULT_FLAGS = ALL_FLAGS & ~FLAGS.IMPOSTER; // the imposter mode is opt-in
  const DEFAULT_SEED = 4242;
  const WEATHERS = ['clear', 'rain', 'fog', 'storm'];

  // ---------------------------------------------------------------- map
  // A dark neighbourhood generated from a seed: two horizontal and two vertical roads, nine blocks
  // (building rows with back alleys, a park, a supermarket lot, a gas station), walk-in buildings
  // (supermarket, police station, pharmacy, houses), doors, explosive barrels, generators, wrecks.
  const WALL = 18, DOOR_W = 76;
  function buildMap(seed, flags, stage) {
    seed = (seed >>> 0) || DEFAULT_SEED;
    flags = flags == null ? ALL_FLAGS : flags & ALL_FLAGS;
    const has = (f) => !!(flags & f);
    if (has(FLAGS.ESCAPE) && stage === 1) return buildRoadMap(seed, flags);
    if (has(FLAGS.ESCAPE) && stage === 2) return buildBaseMap(seed, flags);
    if (has(FLAGS.ESCAPE) && stage === 3) return buildNestMap(seed, flags);
    const W = C.W, H = C.H, SW = 90, T = WALL;
    const rnd = mulberry32(seed);
    const solids = [], lights = [], zones = [], alleys = [], interiors = [];
    const S = (x, y, w, h, kind, extra) => { const s = Object.assign({ x, y, w, h, kind }, extra || {}); solids.push(s); return s; };
    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const reserved = []; // in front of doors: nothing may be placed there later
    const blocked = (x, y, pad) => solids.some((s) => !s.gone && x > s.x - pad && x < s.x + s.w + pad && y > s.y - pad && y < s.y + s.h + pad)
      || reserved.some((r) => Math.hypot(r.x - x, r.y - y) < pad + 56);
    const overlaps = (r, pad) => solids.some((s) => r.x < s.x + s.w + pad && r.x + r.w + pad > s.x && r.y < s.y + s.h + pad && r.y + r.h + pad > s.y)
      || (pad >= 0 && reserved.some((q) => q.x > r.x - 60 && q.x < r.x + r.w + 60 && q.y > r.y - 60 && q.y < r.y + r.h + 60));

    S(-200, -200, W + 400, 200, 'border'); S(-200, H, W + 400, 200, 'border');
    S(-200, 0, 200, H, 'border'); S(W, 0, 200, H, 'border');

    // road grid shifts with the seed
    const v1 = 1500 + Math.round(rnd() * 500), v2 = 3700 + Math.round(rnd() * 450);
    const h1 = 1250 + Math.round(rnd() * 400), h2 = Math.min(2950, h1 + 400 + 820 + Math.round(rnd() * 420));
    const roads = [
      { x: 0, y: h1, w: W, h: 400, o: 'h', lanes: 4 }, // Ash Street
      { x: 0, y: h2, w: W, h: 260, o: 'h', lanes: 2 },
      { x: v1, y: 0, w: 260, h: H, o: 'v', lanes: 2 },
      { x: v2, y: 0, w: 260, h: H, o: 'v', lanes: 2 },
    ];
    const hRoads = roads.filter((r) => r.o === 'h'), vRoads = roads.filter((r) => r.o === 'v');
    const crossings = [];
    for (const h of hRoads) for (const v of vRoads) crossings.push({ x: v.x, y: h.y, w: v.w, h: h.h });
    const nearCrossing = (x, y, pad) => crossings.some((c) => x > c.x - pad && x < c.x + c.w + pad && y > c.y - pad && y < c.y + c.h + pad);
    const onStreet = (x, y) => roads.some((r) => x > r.x - SW && x < r.x + r.w + SW && y > r.y - SW && y < r.y + r.h + SW);
    const spawn = { x: Math.round((v1 + 260 + v2) / 2), y: h1 + 200 };

    const xs = [[0, v1 - SW], [v1 + 260 + SW, v2 - SW], [v2 + 260 + SW, W]];
    const ys = [[0, h1 - SW], [h1 + 400 + SW, h2 - SW], [h2 + 260 + SW, H]];

    function dumpster(x, y) { if (rnd() < 0.5) S(x - 22, y - 35, 44, 70, 'dumpster'); else S(x - 35, y - 22, 70, 44, 'dumpster'); }

    const plain = []; // ordinary buildings that may become walk-in
    function buildingBlock(x0, y0, x1, y1) {
      const h = y1 - y0, rows = h > 900 ? 2 : 1, back = 150, pad = 14;
      const rowH = rows === 2 ? (h - pad * 2 - back) / 2 : h - pad * 2;
      for (let r = 0; r < rows; r++) {
        const ry = y0 + pad + r * (rowH + back);
        const faceTop = rows === 2 ? r === 0 : y0 > 0;
        let x = x0 + (x0 === 0 ? 0 : pad);
        const xe = x1 - (x1 === W ? 0 : pad);
        while (x < xe - 160) {
          let bw = 320 + rnd() * 380;
          if (x + bw > xe - 260) bw = xe - x;
          const bh = rowH - rnd() * 60;
          plain.push(S(Math.round(x), Math.round(faceTop ? ry : ry + rowH - bh), Math.round(bw), Math.round(bh), 'building'));
          x += bw;
          if (x >= xe - 10) break;
          const aw = 120 + rnd() * 60;
          const ax = x + aw / 2, ay = ry + rowH / 2;
          alleys.push({ x: ax, y: ay });
          if (rnd() < 0.45) dumpster(ax + (rnd() - 0.5) * 30, ay + (rnd() - 0.5) * rowH * 0.5);
          x += aw;
        }
        if (rows === 2) alleys.push({ x: (x0 + x1) / 2, y: ry + rowH + back / 2 });
      }
    }

    function park(x0, y0, x1, y1) {
      zones.push({ kind: 'park', x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      S(cx - 90, cy - 90, 180, 180, 'fountain');
      const trees = [];
      for (let i = 0; i < 200 && trees.length < 30; i++) {
        const x = x0 + 60 + rnd() * (x1 - x0 - 120), y = y0 + 60 + rnd() * (y1 - y0 - 120);
        if (Math.hypot(x - cx, y - cy) < 240) continue;
        if (Math.abs(x - cx) < 70 || Math.abs(y - cy) < 70) continue; // keep paths free
        if (trees.some((t) => Math.hypot(t.x - x, t.y - y) < 150)) continue;
        trees.push({ x, y });
        S(x - 18, y - 18, 36, 36, 'tree', { s: rnd() });
      }
      for (const [bx, by, w, h] of [[cx - 200, cy - 150, 70, 22], [cx + 130, cy - 150, 70, 22], [cx - 200, cy + 128, 70, 22], [cx + 130, cy + 128, 70, 22]]) S(bx, by, w, h, 'bench');
      lights.push({ x: cx - 160, y: cy - 160, r: 220, kind: 'lamp', post: 1 }, { x: cx + 160, y: cy + 160, r: 220, kind: 'lamp', post: 1, flicker: true });
      lights.push({ x: x0 + 140, y: y1 - 140, r: 230, kind: 'fire' }); S(x0 + 125, y1 - 155, 30, 30, 'barrel');
      alleys.push({ x: x0 + 120, y: y0 + 120 }, { x: x1 - 120, y: y0 + 120 }, { x: x1 - 120, y: y1 - 120 });
    }

    let store = null;
    function parkingLot(x0, y0, x1, y1) {
      zones.push({ kind: 'lot', x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      store = S(x0 + 14, y0 + 14, 620, 320, 'building', { store: 1 }); // supermarket
      const cols = ['#5b3a2e', '#38455c', '#6b6b63', '#3e5a43', '#702b2b', '#4a4a52', '#2f3d4f'];
      for (const ry of [y0 + 440, y0 + 670]) {
        for (let x = x0 + 80; x < x1 - 120; x += 110) {
          if (rnd() < 0.55) S(x, ry, 82, 170, 'car', { color: cols[(rnd() * cols.length) | 0], parked: 1 });
        }
      }
      for (const lx of [x0 + 700, x0 + 1200]) lights.push({ x: lx, y: y0 + 630, r: 260, kind: 'lamp', post: 1, broken: rnd() < 0.3 });
      lights.push({ x: x1 - 160, y: y0 + 170, r: 230, kind: 'fire' }); S(x1 - 175, y0 + 155, 30, 30, 'barrel');
      alleys.push({ x: x1 - 200, y: y0 + 100 }, { x: x0 + 900, y: y0 + 120 });
    }

    let shop = null;
    const pumps = [];
    function gasStation(x0, y0, x1, y1) {
      // forecourt faces the nearer road; shop behind it, the rest of the block is built up
      const top = y0 > 0 && (y1 >= H || rnd() < 0.5);
      const fy = top ? y0 : y1 - 440;
      zones.push({ kind: 'gas', x: x0, y: fy, w: x1 - x0, h: 440 });
      const cx = Math.round((x0 + x1) / 2), iy = top ? fy + 150 : fy + 234;
      for (const dx of [-250, -130, 96, 216]) pumps.push(S(cx + dx, iy, 34, 56, 'pump', { hp: 3, big: 1 }));
      zones.push({ kind: 'canopy', x: cx - 300, y: iy - 50, w: 600, h: 156 });
      lights.push({ x: cx - 120, y: iy + 28, r: 250, kind: 'lamp', post: 1, inner: 1 }, { x: cx + 120, y: iy + 28, r: 250, kind: 'lamp', post: 1, inner: 1, flicker: true });
      shop = S(cx - 230, top ? fy + 300 : fy - 140, 460, 280, 'building', { shop: 1 });
      const ry0 = top ? shop.y + shop.h + 150 : y0, ry1 = top ? y1 : shop.y - 150;
      if (ry1 - ry0 > 400) buildingBlock(x0, ry0, x1, ry1);
      alleys.push({ x: x0 + 140, y: fy + 220 }, { x: x1 - 140, y: fy + 220 });
    }

    // block roles change with the seed
    const cells = [];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) cells.push({ i, j, x0: xs[i][0], x1: xs[i][1], y0: ys[j][0], y1: ys[j][1] });
    shuffle(cells);
    const lotCell = cells.find((c) => c.y1 - c.y0 >= 880 && c.x1 - c.x0 >= 1300) || cells[0];
    const rest = cells.filter((c) => c !== lotCell);
    const parkCell = rest[0];
    const gasCell = has(FLAGS.BARRELS) ? rest.find((c) => c !== parkCell && c.y1 - c.y0 >= 700) : null;
    for (const c of cells) {
      if (c === parkCell) park(c.x0, c.y0, c.x1, c.y1);
      else if (c === lotCell) parkingLot(c.x0, c.y0, c.x1, c.y1);
      else if (c === gasCell) gasStation(c.x0, c.y0, c.x1, c.y1);
      else buildingBlock(c.x0, c.y0, c.x1, c.y1);
    }

    // ---- walk-in buildings: outer walls with door gaps, rooms and furniture inside
    const doors = [];
    // flood fill over an interior on a coarse grid, starting at its entrances; doors count as open
    function interiorReach(it) {
      const G = 8, PAD = C.PR + 4, nx = Math.ceil(it.iw / G), ny = Math.ceil(it.ih / G);
      const near = solids.filter((s) => !s.gone && s.kind !== 'door' && s.x < it.ix + it.iw + PAD && s.x + s.w > it.ix - PAD && s.y < it.iy + it.ih + PAD && s.y + s.h > it.iy - PAD);
      const free = (x, y) => !near.some((s) => x > s.x - PAD && x < s.x + s.w + PAD && y > s.y - PAD && y < s.y + s.h + PAD);
      const seen = new Uint8Array(nx * ny), q = [];
      const cell = (x, y) => [Math.floor((x - it.ix) / G), Math.floor((y - it.iy) / G)];
      const push = (cx, cy) => {
        if (cx < 0 || cy < 0 || cx >= nx || cy >= ny || seen[cy * nx + cx]) return;
        if (!free(it.ix + (cx + 0.5) * G, it.iy + (cy + 0.5) * G)) return;
        seen[cy * nx + cx] = 1; q.push(cx, cy);
      };
      for (const e of it.entrances) { const [cx, cy] = cell(e.ix, e.iy); push(cx, cy); }
      while (q.length) { const cy = q.pop(), cx = q.pop(); push(cx + 1, cy); push(cx - 1, cy); push(cx, cy + 1); push(cx, cy - 1); }
      return (x, y) => { const [cx, cy] = cell(x, y); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = cx + dx, Y = cy + dy; if (X >= 0 && Y >= 0 && X < nx && Y < ny && seen[Y * nx + X]) return true; } return false; };
    }
    function makeInterior(b, type) {
      solids.splice(solids.indexOf(b), 1);
      const it = { id: interiors.length, type, x: b.x, y: b.y, w: b.w, h: b.h, entrances: [], spawns: [] };
      interiors.push(it);
      const ix = b.x + T, iy = b.y + T, iw = b.w - 2 * T, ih = b.h - 2 * T;
      it.ix = ix; it.iy = iy; it.iw = iw; it.ih = ih;
      // which sides can have a door: outside must be free; prefer the street
      const outPt = (sd, a, dist) => sd === 'n' ? [a, b.y - dist] : sd === 's' ? [a, b.y + b.h + dist] : sd === 'w' ? [b.x - dist, a] : [b.x + b.w + dist, a];
      const sideLen = (sd) => (sd === 'n' || sd === 's' ? b.w : b.h);
      const sideStart = (sd) => (sd === 'n' || sd === 's' ? b.x : b.y);
      const opp = { n: 's', s: 'n', w: 'e', e: 'w' };
      const okSide = (sd) => {
        const [x, y] = outPt(sd, sideStart(sd) + sideLen(sd) / 2, 60);
        return x > 40 && x < W - 40 && y > 40 && y < H - 40 && !blocked(x, y, 24);
      };
      const sides = ['n', 's', 'w', 'e'].filter(okSide);
      if (!sides.length) { solids.push(b); interiors.pop(); return null; }
      const street = sides.filter((sd) => { const [x, y] = outPt(sd, sideStart(sd) + sideLen(sd) / 2, 120); return onStreet(x, y); });
      const front = street.length ? street[Math.floor(rnd() * street.length)] : sides[0];
      it.front = front;
      const gaps = { n: [], s: [], w: [], e: [] };
      const L = sideLen(front);
      // a door position whose outside is free (dumpsters, cars…)
      const doorAt = (sd, first) => {
        const ls = sideStart(sd), ll = sideLen(sd);
        for (let k = 0; k < 10; k++) {
          const a = k === 0 ? first : ls + 70 + rnd() * (ll - 140);
          const [x, y] = outPt(sd, a, 46);
          if (!blocked(x, y, 26)) return a;
        }
        return null;
      };
      const fa = doorAt(front, sideStart(front) + L / 2 + (rnd() - 0.5) * Math.max(0, L - 260) * 0.5);
      if (fa == null) { solids.push(b); interiors.pop(); return null; }
      gaps[front].push(fa);
      // second entrance on a side wall, near the front (keeps the back rooms free for walls)
      if (type !== 'pharmacy') {
        const lat = ['n', 's', 'w', 'e'].filter((sd) => sd !== front && sd !== opp[front] && sides.includes(sd));
        if (lat.length) {
          const sd = lat[Math.floor(rnd() * lat.length)], ls = sideStart(sd), ll = sideLen(sd);
          const frontFirst = front === 'n' || front === 'w';
          const la = doorAt(sd, frontFirst ? ls + Math.max(70, ll * 0.28) : ls + ll - Math.max(70, ll * 0.28));
          if (la != null) gaps[sd].push(la);
        }
      }
      for (const sd of ['n', 's', 'w', 'e']) {
        const horiz = sd === 'n' || sd === 's';
        const fixed = sd === 'n' ? b.y : sd === 's' ? b.y + b.h - T : sd === 'w' ? b.x : b.x + b.w - T;
        let a0 = horiz ? b.x : b.y + T;
        const aEnd = horiz ? b.x + b.w : b.y + b.h - T;
        const cuts = gaps[sd].slice().sort((p, q) => p - q);
        for (const c of cuts) {
          const g0 = Math.round(c - DOOR_W / 2), g1 = g0 + DOOR_W;
          if (g0 > a0) horiz ? S(a0, fixed, g0 - a0, T, 'wall', { it: it.id }) : S(fixed, a0, T, g0 - a0, 'wall', { it: it.id });
          let door = null;
          if (has(FLAGS.DOORS)) door = horiz ? S(g0, fixed, DOOR_W, T, 'door', { it: it.id, st: rnd() < 0.55 ? 1 : 0, hp: 30, horiz: 1 }) : S(fixed, g0, T, DOOR_W, 'door', { it: it.id, st: rnd() < 0.55 ? 1 : 0, hp: 30 });
          if (door) doors.push(door);
          const mid = g0 + DOOR_W / 2, [ox, oy] = outPt(sd, mid, 46), [qx, qy] = outPt(sd, mid, -T - 46), [dx, dy] = outPt(sd, mid, -T / 2);
          it.entrances.push({ x: dx, y: dy, ox, oy, ix: qx, iy: qy, door, side: sd });
          reserved.push({ x: ox, y: oy });
          a0 = g1;
        }
        if (aEnd > a0) horiz ? S(a0, fixed, aEnd - a0, T, 'wall', { it: it.id }) : S(fixed, a0, T, aEnd - a0, 'wall', { it: it.id });
      }
      // local frame: a = along the front wall, d = depth into the building
      const LA = front === 'n' || front === 's' ? iw : ih, LD = front === 'n' || front === 's' ? ih : iw;
      const R = (a, d, la, ld) => {
        a = Math.round(a); d = Math.round(d); la = Math.round(la); ld = Math.round(ld);
        if (front === 'n') return { x: ix + a, y: iy + d, w: la, h: ld };
        if (front === 's') return { x: ix + a, y: iy + ih - d - ld, w: la, h: ld };
        if (front === 'w') return { x: ix + d, y: iy + a, w: ld, h: la };
        return { x: ix + iw - d - ld, y: iy + a, w: ld, h: la };
      };
      const clearOfDoors = (r, m) => it.entrances.every((e) => {
        const cx = Math.max(r.x, Math.min(e.ix, r.x + r.w)), cy = Math.max(r.y, Math.min(e.iy, r.y + r.h));
        return Math.hypot(cx - e.ix, cy - e.iy) > m;
      });
      const put = (r, kind, extra, pad) => {
        if (!clearOfDoors(r, 70) || overlaps(r, pad == null ? 0 : pad)) return null;
        return S(r.x, r.y, r.w, r.h, kind, Object.assign({ it: it.id }, extra));
      };
      const inner = (a, d) => R(a, d, 0, 0);
      const light = (a, d, extra) => { const p = inner(a, d); lights.push(Object.assign({ x: p.x, y: p.y, r: 190, kind: 'lamp', post: 1, inner: 1 }, extra)); };
      if (type === 'store' || type === 'gas') {
        for (let d = 110; d + 24 < LD - 80; d += 112) {
          const gapA = LA * (0.3 + rnd() * 0.4);
          put(R(110, d, gapA - 50 - 110, 24), 'shelf', {}, 0);
          put(R(gapA + 50, d, LA - 110 - gapA - 50, 24), 'shelf', {}, 0);
        }
        put(R(LA * 0.15, 34, 70, 26), 'counter', {}, 20);
        put(R(LA * 0.72, 34, 70, 26), 'counter', {}, 20);
        light(LA / 2, LD / 2, { flicker: true });
      } else if (type === 'pharmacy') {
        put(R(60, LD * 0.45, LA - 170, 22), 'counter', {}, 0);
        it.cab = put(R(LA / 2 - 26, LD - 26, 52, 26), 'medcab', {}, 0);
        put(R(24, LD - 24, LA * 0.3, 24), 'shelf', {}, 10);
        put(R(LA - 24 - LA * 0.3, LD - 24, LA * 0.3, 24), 'shelf', {}, 10);
        put(R(0, 40, 24, LD * 0.35), 'shelf', {}, 0);
        light(LA / 2, LD * 0.7, { r: 170, green: 1 });
      } else if (type === 'police') {
        put(R(LA * 0.3, 70, LA * 0.4, 26), 'counter', {}, 0);
        // three cells behind a wall, each with its own way in (bars between them)
        const wd = Math.round(LD * 0.55), CW = 84;
        let a0 = 0;
        for (let k = 0; k < 3; k++) {
          const c = (LA * (2 * k + 1)) / 6 + (rnd() - 0.5) * Math.max(0, LA / 3 - CW - 60) * 0.6;
          put(R(a0, wd, c - CW / 2 - a0, 14), 'wall', {}, -1);
          a0 = c + CW / 2;
        }
        put(R(a0, wd, LA - a0, 14), 'wall', {}, -1);
        for (let k = 1; k <= 2; k++) put(R((LA * k) / 3 - 5, wd + 14, 10, LD - wd - 14), 'bars', {}, -1);
        light(LA / 2, wd * 0.5, { flicker: true });
      } else { // house: front room, back rooms, some furniture
        const wd = Math.round(LD * 0.5), gapA = 50 + rnd() * (LA - 200);
        put(R(0, wd, gapA, 14), 'wall', {}, -1);
        put(R(gapA + 90, wd, LA - gapA - 90, 14), 'wall', {}, -1);
        const wa = Math.round(LA * (0.35 + rnd() * 0.3)), gapD = wd + 14 + 30 + rnd() * Math.max(10, LD - wd - 160);
        if (Math.abs(wa - gapA - 45) > 70) {
          put(R(wa, wd + 14, 14, gapD - wd - 14), 'wall', {}, -1);
          put(R(wa, gapD + 90, 14, LD - gapD - 90), 'wall', {}, -1);
        }
        const furn = [[90, 32], [56, 56], [70, 100], [40, 40], [100, 30]];
        for (let i = 0, n = 0; i < 40 && n < 4; i++) {
          const [fw, fh] = furn[Math.floor(rnd() * furn.length)];
          const r = rnd() < 0.5 ? R(20 + rnd() * (LA - fw - 40), 20 + rnd() * (LD - fh - 40), fw, fh) : R(20 + rnd() * (LA - fh - 40), 20 + rnd() * (LD - fw - 40), fh, fw);
          if (put(r, 'furn', { s: rnd() }, 46)) n++;
        }
        if (rnd() < 0.6) light(LA * 0.3, LD * 0.25, { r: 150, flicker: true });
      }
      // which parts of the floor a player can actually walk to from a door (sealed-off corners don't count)
      const reach = interiorReach(it);
      // spots where zombies lurk inside (and where loot / truck parts may lie): only reachable ones
      for (let i = 0; i < 60 && it.spawns.length < 6; i++) {
        const x = ix + 30 + rnd() * (iw - 60), y = iy + 30 + rnd() * (ih - 60);
        if (!blocked(x, y, 24) && reach(x, y) && it.entrances.every((e) => Math.hypot(e.ix - x, e.iy - y) > 90)) it.spawns.push({ x, y });
      }
      return it;
    }
    shuffle(plain);
    const pick = (ok) => { const i = plain.findIndex(ok); return i < 0 ? null : plain.splice(i, 1)[0]; };
    const fits = (b, mw, xw) => b.w >= mw && b.w <= xw && b.h >= 240 && Math.hypot(b.x + b.w / 2 - spawn.x, b.y + b.h / 2 - spawn.y) > 300;
    if (has(FLAGS.PHARMACY)) { const b = pick((b) => fits(b, 360, 620)); if (b) makeInterior(b, 'pharmacy'); }
    if (has(FLAGS.INTERIORS)) {
      if (store) makeInterior(store, 'store');
      if (shop) makeInterior(shop, 'gas');
      const pb = pick((b) => fits(b, 460, 900)); if (pb) makeInterior(pb, 'police');
      for (let i = 0; i < 4; i++) { const hb = pick((b) => fits(b, 320, 640)); if (hb) makeInterior(hb, 'house'); }
    }

    // ---- escape mode: the broken pickup on Ash Street, its missing parts in the buildings, the way out east
    let truck = null, exit = null;
    const partSpots = [];
    if (has(FLAGS.ESCAPE)) {
      const tx = spawn.x - 540, ty = h1 + 110;
      truck = { x: tx, y: ty, a: 0, solid: S(tx - ESC.L / 2, ty - ESC.W / 2, ESC.L, ESC.W, 'truck') };
      exit = { x: W - 260, y: h1, w: 260, h: 400 };
      const rnd = mulberry32((seed ^ 0x9a17) >>> 0); // own stream: the rest of the city stays the same
      const far = (q) => Math.hypot(q.x - spawn.x, q.y - spawn.y) > 900;
      const inType = (types) => { for (const ty2 of types) { const its = interiors.filter((it) => it.type === ty2 && it.spawns.length); if (its.length) { const it = its[Math.floor(rnd() * its.length)]; return it.spawns[Math.floor(rnd() * it.spawns.length)]; } } return null; };
      const used = [];
      const fallback = () => { const c = alleys.filter((a) => far(a) && !blocked(a.x, a.y, 20) && used.every((u) => Math.hypot(u.x - a.x, u.y - a.y) > 900)); return c.length ? c[Math.floor(rnd() * c.length)] : { x: spawn.x + 900, y: h1 - 60 }; };
      [['police', 'house'], ['store', 'house'], ['gas', 'house']].forEach((types, k) => {
        let q = inType(types);
        if (!q || used.some((u) => u === q)) q = fallback();
        used.push(q);
        partSpots.push({ k, x: Math.round(q.x), y: Math.round(q.y) });
      });
    }

    const laneBlocked = (b) => !!truck && b.x + b.w > truck.x - 120 && b.y < truck.y + 80 && b.y + b.h > truck.y - 80;
    // ---- wrecks on the roads (crossings stay passable), some still burning
    const cols = ['#5b3a2e', '#38455c', '#6b6b63', '#3e5a43', '#702b2b', '#4a4a52'];
    S(spawn.x + 380, h1 + 245, 330, 100, 'bus', { color: '#8a7a2c' });
    lights.push({ x: spawn.x + 770, y: h1 + 320, r: 260, kind: 'fire' }); S(spawn.x + 755, h1 + 305, 30, 30, 'barrel');
    for (const r of roads) {
      const len = r.o === 'h' ? r.w : r.h, n = Math.round(len / 520);
      for (let k = 0; k < n; k++) {
        const along = 200 + rnd() * (len - 400);
        const lane = (rnd() - 0.5) * (r.o === 'h' ? r.h : r.w) * 0.6;
        const cx = r.o === 'h' ? along : r.x + r.w / 2 + lane, cy = r.o === 'h' ? r.y + r.h / 2 + lane : along;
        if (nearCrossing(cx, cy, 160) || Math.hypot(cx - spawn.x, cy - spawn.y) < 350) continue;
        const sideways = rnd() < 0.3;
        const horiz = (r.o === 'h') !== sideways;
        const w = horiz ? 176 : 82, h = horiz ? 82 : 176;
        const box = { x: cx - w / 2, y: cy - h / 2, w, h };
        if (overlaps(box, 40)) continue;
        const burning = rnd() < 0.22;
        if (laneBlocked(box)) { rnd(); continue; } // keep the truck's lane to the exit clear
        S(box.x, box.y, w, h, 'car', { color: cols[(rnd() * cols.length) | 0], burning: burning ? 1 : 0 });
        if (burning) lights.push({ x: cx, y: cy, r: 220, kind: 'fire', wreck: 1 });
      }
    }
    for (const c of shuffle(crossings.slice()).slice(0, 3)) {
      const box = { x: c.x - 170, y: c.y + 40 + rnd() * (c.h - 190), w: 26, h: 110 };
      if (!overlaps(box, 30) && !laneBlocked(box)) S(box.x, box.y, box.w, box.h, 'barrier');
    }

    // street lamps along every road (pole points away from the road)
    for (const r of roads) {
      if (r.o === 'h') {
        for (let x = 250 + rnd() * 100; x < W - 150; x += 520 + rnd() * 120) {
          for (const [y, dy] of [[r.y - 15, -1], [r.y + r.h + 15, 1]]) {
            if (nearCrossing(x, y, 120)) continue;
            lights.push({ x, y, r: 240, kind: 'lamp', dx: 0, dy, broken: rnd() < 0.25, flicker: rnd() < 0.2 });
          }
        }
      } else {
        for (let y = 250 + rnd() * 100; y < H - 150; y += 520 + rnd() * 120) {
          for (const [x, dx] of [[r.x - 15, -1], [r.x + r.w + 15, 1]]) {
            if (nearCrossing(x, y, 120)) continue;
            lights.push({ x, y, r: 240, kind: 'lamp', dx, dy: 0, broken: rnd() < 0.25, flicker: rnd() < 0.2 });
          }
        }
      }
    }
    // burning barrels in some alleys
    for (let i = 0; i < 7; i++) {
      const a = alleys[Math.floor(rnd() * alleys.length)];
      if (lights.some((l) => l.kind === 'fire' && Math.hypot(l.x - a.x, l.y - a.y) < 400)) continue;
      if (blocked(a.x, a.y, 30)) continue;
      lights.push({ x: a.x, y: a.y, r: 210, kind: 'fire' }); S(a.x - 15, a.y - 15, 30, 30, 'barrel');
    }

    // ---- explosive barrels
    const barrels = pumps.slice();
    if (has(FLAGS.BARRELS)) {
      const spots = shuffle(alleys.slice());
      for (let i = 0; i < 400 && barrels.length < pumps.length + 18; i++) {
        let x, y;
        if (i < spots.length) { x = spots[i].x + (rnd() - 0.5) * 60; y = spots[i].y + (rnd() - 0.5) * 120; }
        else { const r = roads[Math.floor(rnd() * roads.length)]; x = r.o === 'h' ? rnd() * W : r.x - SW + 20 + rnd() * 30; y = r.o === 'h' ? r.y - SW + 20 + rnd() * 30 : rnd() * H; if (rnd() < 0.5) { if (r.o === 'h') y += r.h + SW + 20; else x += r.w + SW + 20; } }
        if (x < 60 || y < 60 || x > W - 60 || y > H - 60 || Math.hypot(x - spawn.x, y - spawn.y) < 400 || blocked(x, y, 36)) continue;
        if (interiors.some((it) => x > it.x && x < it.x + it.w && y > it.y && y < it.y + it.h)) continue;
        const n = rnd() < 0.35 ? 2 : 1;
        for (let k = 0; k < n; k++) if (!blocked(x + k * 30, y, 4)) barrels.push(S(Math.round(x + k * 30 - 13), Math.round(y - 13), 26, 26, 'xbarrel', { hp: 2 }));
      }
      for (const it of interiors) if (it.type === 'gas' || it.type === 'store') {
        for (let i = 0; i < 20; i++) { const x = it.x - 50 + rnd() * (it.w + 100), y = rnd() < 0.5 ? it.y - 40 : it.y + it.h + 40; if (!blocked(x, y, 30) && x > 40 && x < W - 40) { barrels.push(S(Math.round(x - 13), Math.round(y - 13), 26, 26, 'xbarrel', { hp: 2 })); break; } }
      }
    }

    // ---- generators: each powers the lamps of its district
    const gens = [];
    if (has(FLAGS.GENERATORS)) {
      const cand = alleys.filter((a) => !blocked(a.x, a.y, 30) && Math.hypot(a.x - spawn.x, a.y - spawn.y) > 250);
      for (let i = 0; i < 80; i++) { // sidewalk spots next to the buildings
        const r = roads[Math.floor(rnd() * roads.length)], side = rnd() < 0.5 ? -1 : 1;
        const x = r.o === 'h' ? 100 + rnd() * (W - 200) : side < 0 ? r.x - SW + 26 : r.x + r.w + SW - 26;
        const y = r.o === 'h' ? (side < 0 ? r.y - SW + 26 : r.y + r.h + SW - 26) : 100 + rnd() * (H - 200);
        if (!blocked(x, y, 30) && !nearCrossing(x, y, 150) && Math.hypot(x - spawn.x, y - spawn.y) > 250) cand.push({ x, y });
      }
      const pts = [];
      while (pts.length < 5 && cand.length) {
        let best = null, bd = -1;
        for (const c of cand) {
          const d = Math.min(...pts.map((p) => Math.hypot(p.x - c.x, p.y - c.y)), pts.length ? 1e9 : Math.hypot(c.x - spawn.x, c.y - spawn.y) + rnd() * 400);
          if (d > bd) { bd = d; best = c; }
        }
        pts.push(best); cand.splice(cand.indexOf(best), 1);
      }
      let nearest = 0;
      pts.forEach((p, i) => { if (Math.hypot(p.x - spawn.x, p.y - spawn.y) < Math.hypot(pts[nearest].x - spawn.x, pts[nearest].y - spawn.y)) nearest = i; });
      pts.forEach((p, i) => gens.push(S(Math.round(p.x - 22), Math.round(p.y - 16), 44, 32, 'gen', { gi: i, on: i === nearest || rnd() < 0.4 ? 1 : 0 })));
      for (const l of lights) {
        if (l.kind !== 'lamp') continue;
        let bi = 0, bd = 1e9;
        gens.forEach((g, i) => { const d = Math.hypot(g.x - l.x, g.y - l.y); if (d < bd) { bd = d; bi = i; } });
        l.gen = bi;
      }
    }

    // decoration (same on every client)
    const decals = [];
    for (let i = 0; i < 1600; i++) {
      const r = roads[Math.floor(rnd() * roads.length)];
      const x = r.o === 'h' ? rnd() * W : r.x - SW + rnd() * (r.w + SW * 2);
      const y = r.o === 'h' ? r.y - SW + rnd() * (r.h + SW * 2) : rnd() * H;
      const k = rnd();
      decals.push({ x, y, k: k < 0.35 ? 'crack' : k < 0.6 ? 'debris' : k < 0.8 ? 'paper' : k < 0.93 ? 'oil' : 'blood', r: 6 + rnd() * 26, a: rnd() * Math.PI * 2, s: rnd() });
    }
    for (const a of alleys) for (let i = 0; i < 5; i++) decals.push({ x: a.x + (rnd() - 0.5) * 120, y: a.y + (rnd() - 0.5) * 200, k: rnd() < 0.5 ? 'debris' : 'paper', r: 5 + rnd() * 14, a: rnd() * 6.28, s: rnd() });

    const playerSpawns = [[-60, -40], [-60, 40], [0, -80], [0, 80], [-120, 0], [60, 0]].map(([dx, dy]) => ({ x: spawn.x + dx, y: spawn.y + dy }));
    const inside = (x, y) => interiors.some((it) => x > it.x - 20 && x < it.x + it.w + 20 && y > it.y - 20 && y < it.y + it.h + 20);
    // zombie spawn candidates: alleys, road ends, random free spots
    const zombieSpawns = alleys.filter((a) => !blocked(a.x, a.y, 22) && !inside(a.x, a.y));
    for (const r of roads) {
      if (r.o === 'h') zombieSpawns.push({ x: 60, y: r.y + r.h / 2 }, { x: W - 60, y: r.y + r.h / 2 });
      else zombieSpawns.push({ x: r.x + r.w / 2, y: 60 }, { x: r.x + r.w / 2, y: H - 60 });
    }
    for (let i = 0; i < 400 && zombieSpawns.length < 140; i++) {
      const r = roads[Math.floor(rnd() * roads.length)];
      const x = r.o === 'h' ? rnd() * W : r.x + rnd() * r.w, y = r.o === 'h' ? r.y + rnd() * r.h : rnd() * H;
      if (!blocked(x, y, 22)) zombieSpawns.push({ x, y });
    }

    const pharm = interiors.find((it) => it.type === 'pharmacy');
    const weather = has(FLAGS.WEATHER) ? WEATHERS[[0, 0, 0, 1, 1, 1, 2, 2, 3, 3][Math.floor(rnd() * 10)]] : 'clear';
    return finishMap({
      seed, flags, weather, stage: 0, solids, lights, decals, roads, zones, crossings, playerSpawns, zombieSpawns, SW, spawn,
      interiors, doors, barrels, gens, pharmacy: pharm && pharm.cab ? { it: pharm, cab: pharm.cab } : null,
      truck, exit, partSpots,
    });
  }
  function finishMap(m) {
    m.solids.forEach((s, i) => { s.id = i; });
    m.cars = m.solids.filter((s) => s.kind === 'car');
    m.junk = m.solids.filter((s) => s.kind === 'junk');
    for (const k of ['interiors', 'doors', 'barrels', 'gens', 'crossings', 'partSpots', 'builds', 'packs']) m[k] = m[k] || [];
    buildGrid(m);
    return m;
  }

  // a winding country road out of town: three long legs joined by bends, forest on both sides,
  // wrecks to steer around, roadblocks to blow up, packs of the dead in the way
  function buildRoadMap(seed, flags) {
    const W = C.W, H = C.H, RW = 300, SW = 40;
    const rnd = mulberry32((seed ^ 0x5eed1) >>> 0);
    const solids = [], lights = [], decals = [], packs = [], zombieSpawns = [];
    const S = (x, y, w, h, kind, extra) => { const s2 = Object.assign({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), kind }, extra || {}); solids.push(s2); return s2; };
    S(-200, -200, W + 400, 200, 'border'); S(-200, H, W + 400, 200, 'border'); S(-200, 0, 200, H, 'border'); S(W, 0, 200, H, 'border');
    const path = [[0, 650], [5650, 650], [5650, 2150], [450, 2150], [450, 3350], [W, 3350]];
    const TOWN = 2700, FARM = 11500; // along the road: town outskirts → farmland → forest
    const roads = [
      { x: 0, y: 500, w: TOWN, h: RW, o: 'h', lanes: 2, urban: 1, sw: 80 },
      { x: TOWN, y: 500, w: 5800 - TOWN, h: RW, o: 'h', lanes: 2 },
      { x: 5500, y: 500, w: RW, h: 1800, o: 'v', lanes: 2 },
      { x: 300, y: 2000, w: 5500, h: RW, o: 'h', lanes: 2 },
      { x: 300, y: 2000, w: RW, h: 1500, o: 'v', lanes: 2 },
      { x: 300, y: 3200, w: W - 300, h: RW, o: 'h', lanes: 2 },
    ];
    const onRoad = (x, y, pad) => roads.some((r) => x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad);
    const free = (x, y, pad) => !solids.some((q) => x > q.x - pad && x < q.x + q.w + pad && y > q.y - pad && y < q.y + q.h + pad);
    const cols = ['#5b3a2e', '#38455c', '#6b6b63', '#3e5a43', '#702b2b', '#4a4a52'];
    // walk along the path and drop the road's events
    let along = 0, next = 1100;
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, ay] = path[i], [bx, by] = path[i + 1], len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len;
      for (let d = 0; d < len; d += 20) {
        along += 20;
        if (along < next || d < 380 || len - d < 380 || (i === path.length - 2 && len - d < 700)) continue;
        next = along + 650 + rnd() * 450;
        const cx = ax + ux * d, cy = ay + uy * d, nx = -uy, ny = ux; // nx/ny: across the road
        const at = (u, v) => [cx + ux * u + nx * v, cy + uy * u + ny * v];
        const prog = along / 19100, roll = rnd();
        if (roll < 0.36) { // wrecks: always leave one lane free
          const side = rnd() < 0.5 ? -1 : 1, n = rnd() < 0.5 ? 2 : 1;
          const swap = rnd() < 0.5; // second wreck: same lane right behind, or the other lane far enough for a slalom
          for (let k = 0; k < n; k++) {
            const [x, y] = at(k * (swap ? 560 : 210), (k && swap ? -side : side) * (60 + rnd() * 20));
            const horiz = Math.abs(ux) > 0.5, w = horiz ? 176 : 82, h = horiz ? 82 : 176;
            const burning = rnd() < 0.3;
            S(x - w / 2, y - h / 2, w, h, 'car', { color: cols[(rnd() * cols.length) | 0], burning: burning ? 1 : 0 });
            if (burning) lights.push({ x, y, r: 230, kind: 'fire', wreck: 1 });
          }
        } else if (roll < 0.56 && prog > 0.12) { // roadblock: junk across the road, barrels to blow it
          for (let k = -1; k <= 1; k++) {
            const [x, y] = at(0, k * 100), horiz = Math.abs(ux) > 0.5;
            S(x - (horiz ? 20 : 50), y - (horiz ? 50 : 20), horiz ? 40 : 100, horiz ? 100 : 40, 'junk', { hp: ESC.JUNK_HP, s: rnd() });
          }
          for (const v of [-70, 70]) { const [x, y] = at(-60, v + (rnd() - 0.5) * 30); S(x - 13, y - 13, 26, 26, 'xbarrel', { hp: 2 }); }
          const [fx, fy] = at(-90, (rnd() < 0.5 ? -1 : 1) * 175);
          lights.push({ x: fx, y: fy, r: 240, kind: 'fire' }); S(fx - 15, fy - 15, 30, 30, 'barrel');
          packs.push({ x: Math.round(cx + ux * 120), y: Math.round(cy + uy * 120), n: 3 + Math.round(prog * 5), p: prog, ux, uy });
        } else { // a pack of the dead on the road
          packs.push({ x: Math.round(cx), y: Math.round(cy), n: 5 + Math.round(rnd() * 5 + prog * 8), p: prog, ux, uy });
          if (rnd() < 0.5) { const [x, y] = at(0, (rnd() < 0.5 ? -1 : 1) * 190); lights.push({ x, y, r: 230, kind: 'fire' }); S(x - 15, y - 15, 30, 30, 'barrel'); }
        }
      }
    }
    // ---- the landscape changes along the way: outskirts, then farms, then deep forest
    const zones = [{ kind: 'field', x: 0, y: 0, w: W, h: H }];
    const lrnd = mulberry32((seed ^ 0x7a11) >>> 0);
    const alongOf = (x, y) => pathNear(path, x, y).at;
    const region = (x, y) => { const a = alongOf(x, y); return a < TOWN ? 0 : a < FARM ? 1 : 2; };
    const roofs = ['#3a2320', '#2c3440', '#3e3a30', '#40262a', '#2e3a2c'];
    // outskirts: rows of houses behind sidewalks, driveways with cars, street lamps
    for (const north of [true, false]) {
      for (let x = 30; x < TOWN - 260;) {
        const w = 200 + lrnd() * 150, h = 170 + lrnd() * 90, y = north ? 500 - 80 - 34 - h : 800 + 80 + 34;
        S(x, y, w, h, 'building', { house: 1, roof: Math.floor(lrnd() * roofs.length), s: lrnd() });
        const gap = 90 + lrnd() * 90;
        if (gap > 120 && lrnd() < 0.55) S(x + w + gap / 2 - 41, north ? y + h - 176 : y, 82, 176, 'car', { color: ['#5b3a2e', '#38455c', '#6b6b63', '#3e5a43', '#702b2b'][Math.floor(lrnd() * 5)], parked: 1 });
        if (lrnd() < 0.5) S(x + w * (0.2 + lrnd() * 0.6) - 18, north ? y - 90 : y + h + 54, 36, 36, 'tree', { s: lrnd() });
        x += w + gap;
      }
    }
    for (let x = 200; x < TOWN; x += 400 + lrnd() * 80) for (const [y, dy] of [[500 - 15, -1], [800 + 15, 1]]) lights.push({ x, y, r: 240, kind: 'lamp', dx: 0, dy, broken: lrnd() < 0.25, flicker: lrnd() < 0.2 });
    S(TOWN + 60, 500 - 72, 64, 16, 'sign', { end: 1 }); // town limits: name crossed out
    // farmland: patchwork fields, wooden fences along the road, farmsteads with barn, silo and hay
    for (let gy = 0; gy < H; gy += 330) for (let gx = 0; gx < W; gx += 430) {
      const w = 300 + lrnd() * 110, h = 220 + lrnd() * 90, x = gx + lrnd() * (430 - w), y = gy + lrnd() * (330 - h);
      if (region(x + w / 2, y + h / 2) !== 1 || lrnd() < 0.2) continue;
      const box = { x: x - SW - 70, y: y - SW - 70, w: w + 2 * SW + 140, h: h + 2 * SW + 140 };
      if (roads.some((r) => r.x < box.x + box.w && r.x + r.w > box.x && r.y < box.y + box.h && r.y + r.h > box.y)) continue;
      zones.push({ kind: 'farm', x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), s: lrnd(), v: lrnd() < 0.5 ? 1 : 0 });
    }
    for (const r of roads) {
      if (r.urban) continue;
      const len = r.o === 'h' ? r.w : r.h;
      for (const side of [-1, 1]) {
        for (let a = 0; a < len;) {
          const seg = 200 + lrnd() * 400, gap = 60 + lrnd() * 260;
          const cx = r.o === 'h' ? r.x + a + seg / 2 : side < 0 ? r.x - SW - 34 : r.x + r.w + SW + 34;
          const cy = r.o === 'h' ? (side < 0 ? r.y - SW - 34 : r.y + r.h + SW + 34) : r.y + a + seg / 2;
          const hx = r.o === 'h' ? seg / 2 : 4, hy = r.o === 'h' ? 4 : seg / 2; // whole rail clear of every other road
          if (region(cx, cy) === 1 && lrnd() < 0.7 && !roads.some((o) => o !== r && cx + hx > o.x - SW - 60 && cx - hx < o.x + o.w + SW + 60 && cy + hy > o.y - SW - 60 && cy - hy < o.y + o.h + SW + 60)) {
            r.o === 'h' ? S(cx - seg / 2, cy - 4, seg, 8, 'wfence') : S(cx - 4, cy - seg / 2, 8, seg, 'wfence');
          }
          a += seg + gap;
        }
      }
    }
    for (let k = 0, made = 0; k < 300 && made < 4; k++) {
      const r = roads[1 + Math.floor(lrnd() * (roads.length - 1))], side = lrnd() < 0.5 ? -1 : 1;
      const along = 300 + lrnd() * ((r.o === 'h' ? r.w : r.h) - 600);
      const cx = r.o === 'h' ? r.x + along : side < 0 ? r.x - SW - 260 : r.x + r.w + SW + 260;
      const cy = r.o === 'h' ? (side < 0 ? r.y - SW - 230 : r.y + r.h + SW + 230) : r.y + along;
      if (region(cx, cy) !== 1 || !free(cx, cy, 200) || onRoad(cx, cy, SW + 200) || cx < 250 || cy < 250 || cx > W - 250 || cy > H - 250) continue;
      S(cx - 130, cy - 90, 260, 180, 'building', { barn: 1, s: lrnd() });
      S(cx + 150, cy - 70, 70, 70, 'silo');
      for (let i = 0; i < 5; i++) { const hx = cx - 160 + lrnd() * 320, hy = cy + 110 + lrnd() * 60; if (free(hx, hy, 24)) S(hx - 17, hy - 17, 34, 34, 'hay', { s: lrnd() }); }
      lights.push({ x: cx, y: cy + 104, r: 200, kind: 'lamp', post: 1, flicker: lrnd() < 0.4 });
      made++;
    }
    const inFarm = (x, y) => zones.some((z) => z.kind === 'farm' && x > z.x - 20 && x < z.x + z.w + 20 && y > z.y - 20 && y < z.y + z.h + 20);
    // trees: a few in town, tree lines on the farms, dense forest at the end
    const trees = [];
    for (let i = 0; i < 12000 && trees.length < 900; i++) {
      const x = 40 + rnd() * (W - 80), y = 40 + rnd() * (H - 80);
      if (onRoad(x, y, SW + 50)) continue;
      const rg = region(x, y);
      if (rg === 0 || (rg === 1 && (lrnd() > 0.16 || inFarm(x, y)))) continue;
      if (!free(x, y, 30)) continue;
      if (trees.some((t) => Math.abs(t.x - x) < 95 && Math.abs(t.y - y) < 95)) continue;
      trees.push({ x, y });
      S(x - 18, y - 18, 36, 36, 'tree', { s: rnd() });
    }
    for (const r of roads) {
      for (let i = 0; i < (r.o === 'h' ? r.w : r.h) / 25; i++) {
        const x = r.x - SW + rnd() * (r.w + SW * 2), y = r.y - SW + rnd() * (r.h + SW * 2), k = rnd();
        decals.push({ x, y, k: k < 0.45 ? 'crack' : k < 0.65 ? 'debris' : k < 0.85 ? 'oil' : 'blood', r: 6 + rnd() * 26, a: rnd() * Math.PI * 2, s: rnd() });
      }
    }
    // the dead come out of the woods along the road
    for (let i = 0; i < 4000 && zombieSpawns.length < 220; i++) {
      const r = roads[Math.floor(rnd() * roads.length)], side = rnd() < 0.5 ? -1 : 1, off = SW + 60 + rnd() * 260;
      const x = r.o === 'h' ? r.x + rnd() * r.w : side < 0 ? r.x - off : r.x + r.w + off;
      const y = r.o === 'h' ? (side < 0 ? r.y - off : r.y + r.h + off) : r.y + rnd() * r.h;
      if (x > 40 && y > 40 && x < W - 40 && y < H - 40 && free(x, y, 24)) zombieSpawns.push({ x, y });
    }
    const weather = flags & FLAGS.WEATHER ? WEATHERS[Math.floor(rnd() * 4)] : 'clear';
    return finishMap({
      seed, flags, weather, stage: 1, rural: 1, solids, lights, decals, roads, zones, SW,
      playerSpawns: [{ x: 250, y: 650 }], zombieSpawns, spawn: { x: 250, y: 650 }, barrels: solids.filter((q) => q.kind === 'xbarrel'),
      path, packs, start: { x: 260, y: 650, a: 0 }, exit: { x: W - 260, y: 3200, w: 260, h: 300 },
    });
  }

  // the landing zone: a fenced yard with a helipad, gates to barricade and spots to build on
  function buildBaseMap(seed, flags) {
    const W = C.W, H = C.H, T = 16, SW = 40;
    const rnd = mulberry32((seed ^ 0xba5e) >>> 0);
    const solids = [], lights = [], decals = [], zombieSpawns = [], builds = [], doors = [];
    const S = (x, y, w, h, kind, extra) => { const s2 = Object.assign({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), kind }, extra || {}); solids.push(s2); return s2; };
    S(-200, -200, W + 400, 200, 'border'); S(-200, H, W + 400, 200, 'border'); S(-200, 0, 200, H, 'border'); S(W, 0, 200, H, 'border');
    const X0 = 2300, Y0 = 1300, X1 = 3900, Y1 = 2700, CY = 2000, CX = 3100;
    const roads = [{ x: 0, y: CY - 150, w: X0, h: 300, o: 'h', lanes: 2 }];
    const it = { id: 0, type: 'base', x: X0, y: Y0, w: X1 - X0, h: Y1 - Y0, ix: X0 + T, iy: Y0 + T, iw: X1 - X0 - 2 * T, ih: Y1 - Y0 - 2 * T, entrances: [], spawns: [] };
    // fence with gates: west (two leaves, where the road comes in), north, east, south
    const gates = { w: [CY - 76, CY], n: [CX - 38], s: [CX - 38], e: [CY - 38] };
    for (const sd of ['n', 's', 'w', 'e']) {
      const horiz = sd === 'n' || sd === 's', fixed = sd === 'n' ? Y0 : sd === 's' ? Y1 - T : sd === 'w' ? X0 : X1 - T;
      let a0 = horiz ? X0 : Y0 + T;
      const aEnd = horiz ? X1 : Y1 - T;
      for (const g0 of gates[sd]) {
        if (g0 > a0) horiz ? S(a0, fixed, g0 - a0, T, 'fence') : S(fixed, a0, T, g0 - a0, 'fence');
        const door = horiz ? S(g0, fixed, DOOR_W, T, 'door', { it: 0, st: 0, hp: 30, horiz: 1, base: 1 }) : S(fixed, g0, T, DOOR_W, 'door', { it: 0, st: 0, hp: 30, base: 1 });
        doors.push(door);
        const mid = g0 + DOOR_W / 2, out = (dist) => sd === 'n' ? [mid, Y0 - dist] : sd === 's' ? [mid, Y1 + dist] : sd === 'w' ? [X0 - dist, mid] : [X1 + dist, mid];
        const [ox, oy] = out(46), [qx, qy] = out(-T - 46), [dx, dy] = out(-T / 2);
        it.entrances.push({ x: dx, y: dy, ox, oy, ix: qx, iy: qy, door, side: sd });
        a0 = g0 + DOOR_W;
      }
      if (aEnd > a0) horiz ? S(a0, fixed, aEnd - a0, T, 'fence') : S(fixed, a0, T, aEnd - a0, 'fence');
    }
    // the truck parks just inside the west gate
    const truck = { x: 2700, y: CY, a: 0, solid: S(2700 - ESC.L / 2, CY - ESC.W / 2, ESC.L, ESC.W, 'truck') };
    S(X0 + 140, Y0 + 90, 260, 90, 'container', { color: '#2f4a5a' }); S(X1 - 360, Y1 - 190, 260, 90, 'container', { color: '#6a3a22' }); S(X1 - 190, Y0 + 120, 90, 260, 'container', { color: '#3e5a43' });
    // build spots: sandbags behind each gate, floodlights in the corners, two auto-guns by the pad
    const B = (kind, x, y, extra) => { const b = Object.assign({ id: builds.length, kind, x: Math.round(x), y: Math.round(y), built: 0 }, extra); builds.push(b); return b; };
    for (const [x, y, w, h] of [[X0 + 120, CY - 70, 24, 140], [CX - 70, Y0 + 120, 140, 24], [CX - 70, Y1 - 144, 140, 24], [X1 - 144, CY - 70, 24, 140]]) {
      const sb = S(x, y, w, h, 'sandbag', { gone: true });
      B('sand', x + w / 2, y + h / 2, { s: sb });
    }
    for (const [x, y] of [[X0 + 70, Y0 + 70], [X1 - 70, Y0 + 70], [X0 + 70, Y1 - 70], [X1 - 70, Y1 - 70]]) {
      const l = { x, y, r: 480, kind: 'lamp', post: 1, flood: 1 };
      lights.push(l);
      const b = B('light', x, y, { l });
      l.build = b.id;
    }
    for (const [x, y] of [[3250, 1720], [3250, 2280]]) { const tu = S(x - 18, y - 18, 36, 36, 'turret', { gone: true }); B('mg', x, y, { s: tu }); }
    lights.push({ x: X0 - 60, y: CY - 190, r: 230, kind: 'fire' }); S(X0 - 75, CY - 205, 30, 30, 'barrel');
    lights.push({ x: 3250, y: CY, r: 200, kind: 'lamp', post: 0, inner: 1, pad: 1 });
    // woods all around, a clearing for the yard
    const trees = [];
    for (let i = 0; i < 6000 && trees.length < 520; i++) {
      const x = 40 + rnd() * (W - 80), y = 40 + rnd() * (H - 80);
      if (x > X0 - 650 && x < X1 + 650 && y > Y0 - 650 && y < Y1 + 650) continue;
      if (y > CY - 150 - SW - 60 && y < CY + 150 + SW + 60 && x < X0) continue;
      if (trees.some((t2) => Math.abs(t2.x - x) < 110 && Math.abs(t2.y - y) < 110)) continue;
      trees.push({ x, y });
      S(x - 18, y - 18, 36, 36, 'tree', { s: rnd() });
    }
    for (let i = 0; i < 140; i++) { const x = rnd() * X0, y = CY - 190 + rnd() * 380, k = rnd(); decals.push({ x, y, k: k < 0.5 ? 'crack' : k < 0.8 ? 'debris' : 'oil', r: 6 + rnd() * 20, a: rnd() * 6.28, s: rnd() }); }
    for (let i = 0; i < 60; i++) decals.push({ x: X0 + rnd() * (X1 - X0), y: Y0 + rnd() * (Y1 - Y0), k: rnd() < 0.6 ? 'oil' : 'crack', r: 6 + rnd() * 20, a: rnd() * 6.28, s: rnd() });
    for (let i = 0; i < 3000 && zombieSpawns.length < 160; i++) {
      const a = rnd() * Math.PI * 2, dist = 1100 + rnd() * 1300, x = CX + Math.cos(a) * dist * 1.4, y = CY + Math.sin(a) * dist;
      if (x < 60 || y < 60 || x > W - 60 || y > H - 60) continue;
      if (solids.some((q) => x > q.x - 24 && x < q.x + q.w + 24 && y > q.y - 24 && y < q.y + q.h + 24)) continue;
      zombieSpawns.push({ x, y });
    }
    const playerSpawns = [[-40, -90], [-40, 90], [60, -90], [60, 90], [160, -60], [160, 60]].map(([dx, dy]) => ({ x: 2700 + dx, y: CY + dy }));
    const weather = flags & FLAGS.WEATHER ? WEATHERS[Math.floor(rnd() * 4)] : 'clear';
    return finishMap({
      seed, flags, weather, stage: 2, rural: 1, solids, lights, decals, roads, SW, interiors: [it], doors, builds,
      zones: [{ kind: 'field', x: 0, y: 0, w: W, h: H }, { kind: 'yard', x: X0, y: Y0, w: X1 - X0, h: Y1 - Y0 }, { kind: 'helipad', x: 3250 - 150, y: CY - 150, w: 300, h: 300 }],
      playerSpawns, zombieSpawns, spawn: { x: 2700, y: CY }, truck, pad: { x: 3250, y: CY, r: ESC.PAD_R },
      barrels: [],
    });
  }
  // level 3: the nest – a walled quarantine yard around the hive; the dead pour in through four gates
  function buildNestMap(seed, flags) {
    const W = C.W, H = C.H, T = 28, GATE = 170;
    const rnd = mulberry32((seed ^ 0x4e57) >>> 0);
    const solids = [], lights = [], decals = [], zombieSpawns = [];
    const S = (x, y, w, h, kind, extra) => { const s2 = Object.assign({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), kind }, extra || {}); solids.push(s2); return s2; };
    S(-200, -200, W + 400, 200, 'border'); S(-200, H, W + 400, 200, 'border'); S(-200, 0, 200, H, 'border'); S(W, 0, 200, H, 'border');
    const X0 = 1800, X1 = 4200, Y0 = 800, Y1 = 3200, CX = 3000, CY = 2000;
    // the wall with a gate in the middle of every side
    S(X0, Y0, CX - GATE / 2 - X0, T, 'wall'); S(CX + GATE / 2, Y0, X1 - CX - GATE / 2, T, 'wall');
    S(X0, Y1 - T, CX - GATE / 2 - X0, T, 'wall'); S(CX + GATE / 2, Y1 - T, X1 - CX - GATE / 2, T, 'wall');
    S(X0, Y0, T, CY - GATE / 2 - Y0, 'wall'); S(X0, CY + GATE / 2, T, Y1 - CY - GATE / 2, 'wall');
    S(X1 - T, Y0, T, CY - GATE / 2 - Y0, 'wall'); S(X1 - T, CY + GATE / 2, T, Y1 - CY - GATE / 2, 'wall');
    const gates = [{ x: CX, y: Y0, ox: 0, oy: -1 }, { x: CX, y: Y1, ox: 0, oy: 1 }, { x: X0, y: CY, ox: -1, oy: 0 }, { x: X1, y: CY, ox: 1, oy: 0 }];
    // cover: containers, barriers, a burnt-out truck, burning wrecks
    S(CX - 700, CY - 420, 260, 90, 'container', { color: '#2f4a5a' }); S(CX + 440, CY - 420, 260, 90, 'container', { color: '#6a3a22' });
    S(CX - 700, CY + 360, 260, 90, 'container', { color: '#3e5a43' }); S(CX + 440, CY + 360, 260, 90, 'container', { color: '#4a4a52' });
    for (const [x, y, w, h] of [[CX - 980, CY - 40, 30, 120], [CX + 950, CY - 40, 30, 120], [CX - 140, CY + 760, 120, 30], [CX + 60, CY + 760, 120, 30], [CX - 360, CY - 820, 120, 30], [CX + 240, CY - 820, 120, 30]]) S(x, y, w, h, 'barrier');
    const cols = ['#5b3a2e', '#38455c', '#6b6b63', '#702b2b'];
    for (const [x, y, burning] of [[CX - 900, CY + 820, 1], [CX + 880, CY - 860, 1], [CX + 900, CY + 700, 0], [CX - 860, CY - 780, 0]]) {
      S(x - 45, y - 22, 90, 44, 'car', { color: cols[(rnd() * cols.length) | 0], burning });
      if (burning) lights.push({ x, y, r: 260, kind: 'fire', wreck: 1 });
    }
    // red barrels in clusters: chain them into the horde (or into the mother)
    const xb = [];
    for (const [x, y] of [[CX - 520, CY - 120], [CX + 520, CY + 80], [CX - 220, CY + 560], [CX + 260, CY - 600], [CX - 1000, CY + 450], [CX + 1000, CY - 450]]) {
      for (let k = 0; k < 3; k++) xb.push(S(x + (k % 2) * 34 - 17, y + Math.floor(k / 2) * 34 - 17, 26, 26, 'xbarrel', { hp: 2 }));
    }
    // fire barrels and floodlights
    for (const [x, y] of [[X0 + 90, Y0 + 90], [X1 - 90, Y0 + 90], [X0 + 90, Y1 - 90], [X1 - 90, Y1 - 90]]) lights.push({ x, y, r: 520, kind: 'lamp', post: 1, flood: 1 });
    for (const [x, y] of [[CX - 300, CY - 300], [CX + 300, CY + 300], [CX - 300, CY + 300], [CX + 300, CY - 300]]) { lights.push({ x, y, r: 230, kind: 'fire' }); S(x - 15, y - 15, 30, 30, 'barrel'); }
    // the hive in the north: slime, bones, blood
    const NX = CX, NY = CY - 520;
    lights.push({ x: NX, y: NY, r: 360, kind: 'lamp', post: 0, inner: 1, green: 1 });
    for (let i = 0; i < 140; i++) { const a = rnd() * 6.28, r = rnd() * 330; decals.push({ x: NX + Math.cos(a) * r * 1.3, y: NY + Math.sin(a) * r, k: rnd() < 0.55 ? 'blood' : rnd() < 0.5 ? 'oil' : 'debris', r: 8 + rnd() * 30, a: rnd() * 6.28, s: rnd() }); }
    for (let i = 0; i < 120; i++) decals.push({ x: X0 + rnd() * (X1 - X0), y: Y0 + rnd() * (Y1 - Y0), k: rnd() < 0.4 ? 'crack' : rnd() < 0.6 ? 'blood' : 'debris', r: 6 + rnd() * 22, a: rnd() * 6.28, s: rnd() });
    // the dead come through the gates
    for (const g of gates) for (let i = 0; i < 30; i++) {
      const out = 120 + rnd() * 360, side = (rnd() - 0.5) * 320;
      const x = g.x + g.ox * out + (g.ox ? 0 : side), y = g.y + g.oy * out + (g.oy ? 0 : side);
      if (x > 60 && y > 60 && x < W - 60 && y < H - 60) zombieSpawns.push({ x: Math.round(x), y: Math.round(y), gate: gates.indexOf(g) });
    }
    // trees outside the wall
    for (let i = 0; i < 4000; i++) {
      const x = 40 + rnd() * (W - 80), y = 40 + rnd() * (H - 80);
      if (x > X0 - 300 && x < X1 + 300 && y > Y0 - 300 && y < Y1 + 300) continue;
      if (solids.some((q) => q.kind === 'tree' && Math.abs(q.x - x) < 110 && Math.abs(q.y - y) < 110)) continue;
      if (solids.length > 420) break;
      S(x - 18, y - 18, 36, 36, 'tree', { s: rnd() });
    }
    const playerSpawns = [[-60, 0], [60, 0], [-120, 60], [120, 60], [-30, 110], [30, 110]].map(([dx, dy]) => ({ x: CX + dx, y: Y1 - 330 + dy }));
    return finishMap({
      seed, flags, weather: 'clear', stage: 3, rural: 1, solids, lights, decals, roads: [], SW: 40, interiors: [], doors: [], builds: [],
      zones: [{ kind: 'field', x: 0, y: 0, w: W, h: H }, { kind: 'yard', x: X0, y: Y0, w: X1 - X0, h: Y1 - Y0 }],
      playerSpawns, zombieSpawns, spawn: playerSpawns[0], barrels: xb, gates, nest: { x: NX, y: NY }, arena: { x0: X0 + T, y0: Y0 + T, x1: X1 - T, y1: Y1 - T },
    });
  }

  // nearest point on a polyline: distance along it and the total length
  function pathNear(path, x, y) {
    let total = 0, best = 1e18, at = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, ay] = path[i], [bx, by] = path[i + 1], len = Math.hypot(bx - ax, by - ay);
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (len * len)));
      const d = Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y);
      if (d < best) { best = d; at = total + t * len; }
      total += len;
    }
    return { at, total, d: best };
  }
  // how far along the highway (0..1) a point is
  function pathProgress(m, x, y) {
    if (!m.path) return 0;
    const n = pathNear(m.path, x, y);
    return n.at / n.total;
  }

  // ---------------------------------------------------------------- spatial grid
  const GRID = 250;
  function buildGrid(m) {
    const gw = Math.ceil((C.W + 400) / GRID), gh = Math.ceil((C.H + 400) / GRID);
    const cells = Array.from({ length: gw * gh }, () => []);
    for (const s of m.solids) {
      const cx0 = Math.max(0, Math.floor((s.x + 200) / GRID)), cx1 = Math.min(gw - 1, Math.floor((s.x + s.w + 200) / GRID));
      const cy0 = Math.max(0, Math.floor((s.y + 200) / GRID)), cy1 = Math.min(gh - 1, Math.floor((s.y + s.h + 200) / GRID));
      for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) cells[y * gw + x].push(s);
    }
    m.grid = { gw, gh, cells };
  }
  let QSTAMP = 1;
  function query(x0, y0, x1, y1) {
    const g = MAP.grid, out = [], st = ++QSTAMP;
    const cx0 = Math.max(0, Math.floor((x0 + 200) / GRID)), cx1 = Math.min(g.gw - 1, Math.floor((x1 + 200) / GRID));
    const cy0 = Math.max(0, Math.floor((y0 + 200) / GRID)), cy1 = Math.min(g.gh - 1, Math.floor((y1 + 200) / GRID));
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) {
      for (const s of g.cells[y * g.gw + x]) { if (s._q !== st) { s._q = st; out.push(s); } }
    }
    return out;
  }

  // the map the geometry helpers work on: every Game sets its own before it simulates,
  // the client sets the one it renders/predicts with
  let MAP = buildMap(DEFAULT_SEED, ALL_FLAGS);
  function useMap(m) { MAP = m; }

  // ---------------------------------------------------------------- geometry
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const angDiff = (a, b) => {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };
  // what blocks what: open/broken doors and blown-up barrels block nothing; low furniture lets bullets
  // pass; only walls, buildings, shelves and closed doors block sight
  const LOW = { bench: 1, furn: 1, counter: 1, bars: 1, medcab: 1, fence: 1, sandbag: 1, turret: 1, wfence: 1, hay: 1, sign: 1 };
  const SIGHT = { building: 1, wall: 1, shelf: 1, door: 1 };
  const blocksMove = (s) => !(s.gone || s.st === 0 || s.st === 3);
  const blocksShot = (s) => blocksMove(s) && !LOW[s.kind];
  const blocksSight = (s) => blocksMove(s) && SIGHT[s.kind] === 1;

  function collideCircle(e, r, hits) {
    const list = query(e.x - r, e.y - r, e.x + r, e.y + r);
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!blocksMove(s)) continue;
      if (e.x + r < s.x || e.x - r > s.x + s.w || e.y + r < s.y || e.y - r > s.y + s.h) continue;
      const cx = clamp(e.x, s.x, s.x + s.w), cy = clamp(e.y, s.y, s.y + s.h);
      const dx = e.x - cx, dy = e.y - cy, d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      if (hits) hits.push(s);
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        e.x += (dx / d) * (r - d);
        e.y += (dy / d) * (r - d);
      } else {
        const l = e.x - s.x, rr = s.x + s.w - e.x, t = e.y - s.y, b = s.y + s.h - e.y;
        const m = Math.min(l, rr, t, b);
        if (m === l) e.x = s.x - r; else if (m === rr) e.x = s.x + s.w + r;
        else if (m === t) e.y = s.y - r; else e.y = s.y + s.h + r;
      }
    }
  }

  function pointBlocked(x, y, pad) {
    for (const s of query(x - pad, y - pad, x + pad, y + pad)) {
      if (blocksMove(s) && x > s.x - pad && x < s.x + s.w + pad && y > s.y - pad && y < s.y + s.h + pad) return true;
    }
    return false;
  }
  const rectDist = (x, y, s) => Math.hypot(x - clamp(x, s.x, s.x + s.w), y - clamp(y, s.y, s.y + s.h));

  // segment p + t*d (t in 0..1) vs AABB, returns entry t or -1
  function segRect(x, y, dx, dy, s) {
    let t0 = 0, t1 = 1;
    const p = [-dx, dx, -dy, dy];
    const q = [x - s.x, s.x + s.w - x, y - s.y, s.y + s.h - y];
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) { if (q[i] < 0) return -1; continue; }
      const r = q[i] / p[i];
      if (p[i] < 0) { if (r > t1) return -1; if (r > t0) t0 = r; }
      else { if (r < t0) return -1; if (r < t1) t1 = r; }
    }
    return t0;
  }

  function segCircle(x, y, dx, dy, cx, cy, r) {
    const fx = x - cx, fy = y - cy;
    const a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0 || a === 0) return -1;
    const sq = Math.sqrt(disc);
    const t = (-b - sq) / (2 * a);
    if (t >= 0 && t <= 1) return t;
    if (c < 0) return 0; // starts inside
    return -1;
  }

  function lineOfSight(x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const minX = Math.min(x1, x2), maxX = Math.max(x1, x2), minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
    for (const s of query(minX, minY, maxX, maxY)) {
      if (!blocksSight(s) || s.x > maxX || s.x + s.w < minX || s.y > maxY || s.y + s.h < minY) continue;
      if (segRect(x1, y1, dx, dy, s) >= 0) return false;
    }
    return true;
  }

  // which walk-in building a point is inside (null = outdoors)
  function interiorAt(x, y) {
    for (const it of MAP.interiors) if (x > it.ix - 4 && x < it.ix + it.iw + 4 && y > it.iy - 4 && y < it.iy + it.ih + 4) return it;
    return null;
  }

  // the thing a player can use right here: door, generator or the pharmacy's medicine cabinet
  const USE_R = 64;
  function interactAt(x, y) {
    let best = null, bd = USE_R;
    const consider = (s, kind) => { const d = rectDist(x, y, s); if (d < bd) { bd = d; best = { kind, s }; } };
    for (const s of MAP.doors) if (s.st !== 3 || s.base) consider(s, 'door');
    for (const s of MAP.gens) consider(s, 'gen');
    for (const b of MAP.builds) if (!b.built) consider({ x: b.x - 22, y: b.y - 22, w: 44, h: 44 }, 'build');
    if (best && best.kind === 'build') best.b = MAP.builds.find((b) => Math.abs(b.x - 22 - best.s.x) < 1 && Math.abs(b.y - 22 - best.s.y) < 1);
    if (MAP.pharmacy) consider(MAP.pharmacy.cab, 'med');
    return best;
  }

  // movement of a player for one tick – shared with client prediction
  function movePlayer(p, mx, my, dt) {
    const m = Math.hypot(mx, my);
    if (m > 1) { mx /= m; my /= m; }
    const sp = C.P_SPEED * (p.spd || 1) * (p.slow || 1);
    p.x += mx * sp * dt;
    p.y += my * sp * dt;
    collideCircle(p, C.PR);
  }

  // pick a zombie kind for a spawn from the current difficulty mix
  function pickKind(d, r) {
    const mix = [[2, d.brute], [5, d.bloater], [1, d.runner], [4, d.spitter], [6, d.screamer], [3, d.crawler]];
    for (const [k, w] of mix) { if (r < w) return k; r -= w; }
    return 0;
  }

  function sanitizeInput(i) {
    const n = (v) => (typeof v === 'number' && isFinite(v) ? clamp(v, -1, 1) : 0);
    return { mx: n(i && i.mx), my: n(i && i.my), ax: n(i && i.ax), ay: n(i && i.ay), fire: !!(i && i.fire), reload: !!(i && i.reload), use: !!(i && i.use), wpn: !!(i && i.wpn), pick: clamp((i && i.pick) | 0, 0, 6), seq: (i && i.seq) | 0 };
  }

  // ---------------------------------------------------------------- game
  const standing = (p) => !p.dead && !p.down && !p.evac; // evac: already in the helicopter
  class Game {
    constructor(opts) {
      opts = opts || {};
      this.time = 0;
      this.xp = 0; this.lvl = 1;
      this.players = new Map();
      this.zombies = [];
      this.bullets = [];
      this.spits = [];
      this.events = [];
      this.nextId = 1;
      this.spawnT = 0;
      this.wave = 0;
      this.horde = false;
      this.over = false;
      this.rnd = opts.random || Math.random;
      this.seed = (opts.seed >>> 0) || DEFAULT_SEED;
      this.flags = opts.flags == null ? DEFAULT_FLAGS : opts.flags & ALL_FLAGS;
      this.level = [0, 1, 2].includes(opts.level) ? opts.level : DEFAULT_LEVEL;
      this.lv = LEVELS[this.level];
      this.stage = 0;
      this.escape = this.has(FLAGS.ESCAPE);
      this.map = buildMap(this.seed, this.flags, 0); // fresh copy: doors, barrels etc. change during the round
      MAP = this.map;
      this.truck = null; this.items = []; this.packs = []; this.base = null; this.stageT = 0; this.won = false;
      if (this.escape) {
        const t0 = this.map.truck;
        this.truck = { x: t0.x, y: t0.y, a: t0.a, v: 0, hp: ESC.HP, parts: [0, 0, 0], ready: false, stall: false, parked: true, seats: SEATS.map(() => null), solid: t0.solid, crashT: 0 };
        this.items = this.map.partSpots.map((q) => ({ id: this.nextId++, k: q.k, x: q.x, y: q.y, by: null }));
      }
      this.fires = [];
      this.fireT = 0;
      this.heli = null;
      this.heliT = WORLD.HELI_FIRST[0] + this.rnd() * (WORLD.HELI_FIRST[1] - WORLD.HELI_FIRST[0]);
      this.lightningT = 8 + this.rnd() * 10;
      this.medLeft = this.map.pharmacy ? WORLD.MED : -1;
      this.medT = WORLD.MED_REFILL;
      this.pharmLifeT = WORLD.PHARM_LIFE * 0.5;
      this.lifeT = WORLD.LIFE_EVERY;
      this.pickups = [];
      this.imposter = null; // player id, set by the room (online only)
      this.sab = SABOTAGE.map(() => 0); // sabotage cards taken so far
      this.sabHints = []; // countdowns until the others get a vague hint
      for (let i = 0; i < WORLD.LIFE_START; i++) this.dropLife();
      this.crates = []; this.crateT = WORLD.CRATE_EVERY; this.policeT = 0;
      for (let i = 0; i < WORLD.CRATE_START; i++) this.dropCrate();
      const spawns = MAP.zombieSpawns.filter((s) => MAP.playerSpawns.every((p) => Math.hypot(p.x - s.x, p.y - s.y) > 700));
      for (let i = 0; i < C.Z_START && spawns.length; i++) {
        const sp = spawns.splice(Math.floor(this.rnd() * spawns.length), 1)[0];
        // a few of the "corpses" lying around at the start are crawlers waiting for you
        this.spawnZombie(sp.x, sp.y, this.rnd() < 0.2 ? 3 : 0, difficulty(0, this.level));
      }
      // something is always waiting inside the buildings
      const inside = { store: 4, police: 3, house: 2, pharmacy: 2, gas: 1 };
      for (const it of MAP.interiors) {
        const pts = it.spawns.slice();
        for (let i = 0; i < (inside[it.type] || 1) && pts.length; i++) {
          const sp = pts.splice(Math.floor(this.rnd() * pts.length), 1)[0];
          this.spawnZombie(sp.x, sp.y, this.rnd() < 0.35 ? 3 : 0, difficulty(0, this.level));
        }
      }
    }

    get weather() { return this.map.weather; }
    has(f) { return !!(this.flags & f); }

    spawnZombie(x, y, kind, d) {
      const K = KINDS[kind || 0];
      d = d || this.diff();
      const z = {
        id: this.nextId++, x, y, a: this.rnd() * Math.PI * 2, kind: kind || 0, r: K.r,
        hp: Math.ceil((K.hp + (kind === 0 ? d.hpBonus : 0)) * (d.zhp || 1)),
        state: 0, // 0 idle, 1 chase, 2 search
        target: null, lx: x, ly: y, searchT: 0, wanderT: 0, wx: 0, wy: 0,
        atkCd: 0, side: this.rnd() < 0.5 ? 1 : -1, speedMul: (0.85 + this.rnd() * 0.3) * K.speed,
        act: ACT.NONE, actT: 0, abilityCd: 0, rage: 0, via: null, viaT: 0, navDoor: null, hunt: 0,
      };
      this.zombies.push(z);
      return z;
    }

    addPlayer(id, name, colorIdx) {
      MAP = this.map;
      const used = new Set([...this.players.values()].map((p) => p.ci));
      let ci = colorIdx;
      if (ci == null || used.has(ci)) { ci = 0; while (used.has(ci) && ci < C.COLORS.length - 1) ci++; }
      const sp = MAP.playerSpawns[this.players.size % MAP.playerSpawns.length];
      const p = {
        id, name: String(name || 'Survivor').slice(0, 14), ci, x: sp.x, y: sp.y, a: 0,
        hp: C.P_HP, ammo: C.MAG, reloadT: 0, fireCd: 0, dead: false, respawnT: 0,
        inv: C.SPAWN_INVULN, kills: 0, deaths: 0, inputs: [], last: sanitizeInput(null), ack: 0,
        useOn: false, useT: 0, useTgt: null, useDone: false, useP: 0,
        lives: this.lv.lives, down: false, bleedT: 0, revP: 0,
        weapon: -1, wpn: -1, wpnT: 0, xp: this.xp, lvl: this.lvl, combo: 0, comboT: 0, bestCombo: 0, pendLv: 0, offer: null, offerT: 0, cards: CARDS.map(() => 0), regenAcc: 0,
        calmT: 0, dirT: 2,
      };
      applyCards(p);
      this.players.set(id, p);
      return p;
    }

    removePlayer(id) { this.players.delete(id); }

    // queued inputs: one is consumed per tick (keeps prediction in sync)
    pushInput(id, input) {
      const p = this.players.get(id);
      if (!p) return;
      p.inputs.push(sanitizeInput(input));
      p.idle = 0;
      if (p.inputs.length > 12) p.inputs.splice(0, p.inputs.length - 12);
    }

    // every event also goes to an optional tracker (round statistics, see stats.js) – never sent to clients
    emit(e) { this.events.push(e); if (this.tracker) this.tracker(e, this); }
    track(e) { if (this.tracker) this.tracker(e, this); }

    // difficulty: the city ramps up over the round; the highway and the landing zone have their own curves
    // balance reference is solo (tuned by hand, felt right); every extra player still in the game
    // adds 75 % more zombies and spawn rate, and the shared XP pool fills at solo pace
    crowd() {
      let n = 0;
      for (const p of this.players.values()) if (p.lives > 0 || !p.dead) n++;
      return 1 + C.CROWD * Math.max(0, Math.min(5, n - 1));
    }
    diff() {
      const d = scaleLevel(this.baseDiff(), this.level), k = this.crowd();
      if (k > 1) { d.target = Math.min(Math.round(C.Z_MAX * 1.6), Math.round(d.target * k)); d.spawnEvery /= k; }
      if (this.stage === 0 && this.players.size === 1) { // solo start part: 10 % easier
        const e = C.SOLO_EASE;
        d.target = Math.round(d.target * e); d.spawnEvery /= e; d.dmg *= e;
        d.pressure = Math.max(1, Math.round(d.pressure * e)); d.calm /= e;
      }
      // the imposter's sabotage
      const n = (id) => (this.sab ? this.sab[SABOTAGE.findIndex((c) => c.id === id)] || 0 : 0);
      if (this.imposter != null) {
        d.zhp = 1 + 0.25 * n('zhp');
        d.speed *= 1 + 0.07 * n('zspd');
        d.dmg *= 1 + 0.15 * n('zdmg');
        if (n('zmore')) { d.target += 8 * n('zmore'); d.spawnEvery *= Math.pow(0.85, n('zmore')); }
      }
      return d;
    }

    // the room picks the imposter (online, enough players, mode switched on)
    setImposter(id) { this.imposter = this.has(FLAGS.IMPOSTER) && this.players.has(id) ? id : null; }

    // what only this player may see (sent to them alone, never in the shared snapshot)
    privateOf(id) {
      const p = this.players.get(id);
      if (!p) return null;
      const me = { of: p.offer || 0, ot: p.offer && this.players.size > 1 ? Math.ceil(p.offerT) : 0 };
      if (id === this.imposter) { me.im = 1; me.ic = this.sab.join(''); }
      return me;
    }
    baseDiff() {
      if (this.stage === 3) return Object.assign(difficulty(C.ROUND * 0.8), { horde: false, target: 20, spawnEvery: 1.5, hunt: 1 });
      if (this.stage === 1) {
        const pr = this.truck ? pathProgress(this.map, this.truck.x, this.truck.y) : 0;
        return Object.assign(difficulty(C.ROUND * (0.5 + 0.45 * pr)), { horde: false, target: 50 + Math.round(30 * pr), spawnEvery: 1.4 - 0.7 * pr, hunt: 0.9 });
      }
      if (this.stage === 2) {
        const b = this.base, f = b && b.phase > 0 ? Math.min(1, (b.phase === 1 ? b.t : ESC.FINAL) / ESC.FINAL) : 0;
        if (!b || b.phase === 0) return Object.assign(difficulty(C.ROUND * 0.75), { horde: false, target: 14, spawnEvery: 2.5, hunt: 0.4 });
        return Object.assign(difficulty(C.ROUND), { target: Math.round(45 + 65 * f), spawnEvery: 0.45 - 0.3 * f, speed: 1.2 + 0.25 * f, hunt: 1 });
      }
      return difficulty(this.time);
    }

    step(dt) {
      dt = dt || C.TICK;
      MAP = this.map;
      if (this.over && this.post) { this.stepPost(dt); return; } // the round is over: film, vote, reveal
      if (this.slowT > 0) { this.slowT -= dt; dt *= 0.35; } // slow motion: boss intro, phase changes, the kill
      // level-up cards: the whole round freezes until everybody has picked
      if (this.stepCards(dt)) return;
      this.stepSabHints(dt);
      this.time += dt;
      this.stageT += dt;
      const d = this.diff();
      if (!this.over && this.stage === 0) {
        if (d.horde && !this.horde) {
          this.horde = true; this.wave = 5; this.emit({ t: 'horde' });
        }
        else if (d.wave > this.wave) { this.wave = d.wave; this.emit({ t: 'wave', n: d.wave }); }
      }
      for (const p of this.players.values()) this.stepPlayer(p, dt, d);
      this.stepBullets(dt);
      this.stepBurn(dt);
      this.stepSpits(dt, d);
      this.stepZombies(dt, d);
      if (this.truck) this.stepTruck(dt, d);
      if (this.escape && !this.over && this.stage < 3) this.stepEscape(dt, d);
      if (this.stage === 3 && !this.over) this.stepNest(dt, d);
      this.stepWorld(dt, d);
      if (!this.over) this.spawnWaves(dt, d);
      if (!this.over && (this.stage === 0 || (this.stage === 2 && this.base && (this.base.phase === 1 || this.base.phase === 2)))) this.direct(dt, d);
      if (!this.over) this.stepPickups(dt);
      if (!this.over) this.stepCrates(dt);
      // nobody left standing to help: everyone on the ground bleeds out at once
      const all = [...this.players.values()].filter((p) => !p.traitor); // the traitor doesn't count as a survivor
      if (all.some((p) => p.down) && !all.some(standing)) for (const p of all) if (p.down) this.bleedOut(p, d);
      // overrun: everyone is out of lives
      if (!this.over && all.length && all.every((p) => p.dead && p.lives <= 0)) {
        this.gameOver(false);
      }
    }
    gameOver(win) {
      this.over = true; this.won = win;
      // what comes after: the outro film for a win, the vote in imposter rounds
      // escaped by helicopter: film, vote, then level 3 (the nest) follows; the nest itself ends the game
      const nestNext = win && this.escape && this.stage === 2, inNest = this.stage === 3;
      const film = win && !inNest ? POST.FILM : 0;
      this.post = { t: 0, film, next: nestNext ? 3 : 0, roster: [...this.players.values()].map((p) => ({ id: p.id, n: p.name, c: p.ci })), vote: this.imposter != null && !inNest ? { open: film, votes: new Map(), result: null, doneT: 0 } : null };
      const tw = inNest && this.traitor != null && !win ? this.traitor : 0;
      this.emit({ t: 'gameover', win: win ? 1 : 0, next: this.post.next, tw, tr: inNest ? this.traitor || 0 : 0, st: this.stage, time: Math.round(this.time), stats: [...this.players.values()].map((p) => ({ id: p.id, n: p.name, c: p.ci, k: p.kills, d: p.deaths, b: p.bestCombo, l: p.lvl })) });
    }

    // ---- after the round
    stepPost(dt) {
      const P = this.post;
      P.t += dt;
      for (const p of this.players.values()) p.inputs.length = 0;
      const v = P.vote;
      if (v && !v.result && P.t >= v.open + POST.VOTE) this.resolveVote();
      if (P.next && (v ? v.result && P.t >= v.doneT : P.t >= P.film)) this.startNest(v && v.result ? v.result.caught : 0);
    }
    // the round is over and everything after it has played out: the room can go back to the lobby
    finished() {
      if (!this.over) return false;
      const P = this.post;
      if (!P) return true;
      if (P.next) return false;
      if (P.vote) return !!P.vote.result && P.t >= P.vote.doneT;
      return P.t >= P.film;
    }
    voteOpen() { const P = this.post; return !!(P && P.vote && !P.vote.result && P.t >= P.vote.open); }
    castVote(id, target) {
      const v = this.post && this.post.vote;
      if (!this.voteOpen() || !this.players.has(id) || !this.post.roster.some((r) => r.id === target) || id === target) return false;
      v.votes.set(id, target);
      if (v.votes.size >= this.players.size) this.resolveVote();
      return true;
    }
    resolveVote() {
      const v = this.post.vote, tally = new Map();
      for (const t of v.votes.values()) tally.set(t, (tally.get(t) || 0) + 1);
      let top = 0, tops = [];
      for (const [id, n] of tally) { if (n > top) { top = n; tops = [id]; } else if (n === top) tops.push(id); }
      // caught: the imposter alone got the most votes
      v.result = { imp: this.imposter, caught: tops.length === 1 && tops[0] === this.imposter ? 1 : 0, tally: [...tally].sort((a, b) => b[1] - a[1]), votes: [...v.votes] };
      v.doneT = this.post.t + POST.REVEAL;
      this.emit({ t: 'reveal', imp: this.imposter, caught: v.result.caught });
    }

    spawnWaves(dt, d) {
      if (this.stage === 1) return this.spawnRoad(dt, d);
      if (this.stage === 3) return this.spawnNest(dt, d);
      if (this.stage === 2 && this.base && this.base.phase === 3) return;
      this.spawnT -= dt;
      if (this.spawnT > 0 || this.zombies.length >= d.target) return;
      this.spawnT = d.spawnEvery;
      const alive = [...this.players.values()].filter(standing);
      if (!alive.length) return;
      // spawn out of sight but not too far away, so pressure finds the players on a big map
      const near = d.horde ? [500, 1100] : [700, 1800];
      const cands = MAP.zombieSpawns.filter((s) => {
        let min = 1e9;
        for (const p of alive) min = Math.min(min, Math.hypot(p.x - s.x, p.y - s.y));
        return min > near[0] && min < near[1];
      });
      const pool = cands.length ? cands : MAP.zombieSpawns;
      const s = pool[Math.floor(this.rnd() * pool.length)];
      const kind = pickKind(d, this.rnd());
      const z = this.spawnZombie(s.x + (this.rnd() - 0.5) * 20, s.y + (this.rnd() - 0.5) * 20, kind, d);
      if (this.rnd() < d.hunt) {
        const target = alive[Math.floor(this.rnd() * alive.length)];
        z.state = 2; z.lx = target.x; z.ly = target.y; z.searchT = 30;
      }
    }

    // ---- pressure director: every standing player should have zombies coming for them, all the time.
    // Counts who is already after a player; if too few (or the player has been alone too long) it first
    // sends idle zombies nearby on the hunt, then spawns a group out of sight – often ahead of the player.
    direct(dt, d) {
      for (const p of this.players.values()) {
        if (!standing(p)) { p.calmT = 0; continue; }
        let near = 0, press = 0;
        for (const z of this.zombies) {
          const dd = Math.hypot(z.x - p.x, z.y - p.y);
          if (dd < 400) { near++; press++; }
          else if (dd < 1200 && ((z.state === 1 && z.target === p.id) || z.hunt === p.id)) press++;
        }
        p.calmT = near ? 0 : p.calmT + dt;
        if ((p.dirT -= dt) > 0) continue;
        const calm = p.calmT >= d.calm;
        if (press >= d.pressure && !calm) continue;
        p.dirT = d.dirEvery;
        let n = calm ? Math.max(2, d.group) : Math.min(d.group, d.pressure - press);
        n -= this.recruit(p, n, calm ? 650 : 1000);
        if (n > 0) this.spawnHunters(p, n, d, calm);
      }
    }
    recruit(p, n, R) {
      const pool = [];
      for (const z of this.zombies) {
        if (z.state === 1 || z.hunt || KINDS[z.kind].still || z.kind === 6) continue;
        const dd = Math.hypot(z.x - p.x, z.y - p.y);
        if (dd < R && dd > 120) pool.push([dd, z]);
      }
      pool.sort((a, b) => a[0] - b[0]);
      let k = 0;
      for (const [, z] of pool) { if (k >= n) break; this.hunt(z, p); k++; }
      return k;
    }
    // at the cap: idle zombies far from everybody quietly make room for ones that matter
    recycle(n) {
      const ps = [...this.players.values()].filter((p) => !p.dead);
      for (let i = this.zombies.length - 1; i >= 0 && n > 0; i--) {
        const z = this.zombies[i];
        if (z.state !== 0 || z.hunt) continue;
        if (ps.every((p) => Math.hypot(p.x - z.x, p.y - z.y) > 1700)) { this.zombies.splice(i, 1); n--; }
      }
    }
    hunt(z, p) { z.hunt = p.id; z.state = 2; z.lx = p.x; z.ly = p.y; z.searchT = 8; }
    spawnHunters(p, n, d, close) {
      if (this.zombies.length + n > C.Z_MAX) this.recycle(n);
      if (this.zombies.length >= C.Z_MAX) return;
      const [r0, r1] = close ? [330, 560] : [480, 900];
      const mv = Math.hypot(p.last.mx, p.last.my), ux = mv > 0.2 ? p.last.mx / mv : 0, uy = mv > 0.2 ? p.last.my / mv : 0;
      const ahead = mv > 0.2 && this.rnd() < 0.5; // ambush: cut the player off instead of only trailing
      let cands = MAP.zombieSpawns.filter((s) => {
        const dx = s.x - p.x, dy = s.y - p.y, dd = Math.hypot(dx, dy);
        if (dd < r0 || dd > r1) return false;
        if (ahead && (dx * ux + dy * uy) / dd < 0.3) return false;
        return [...this.players.values()].every((o) => !standing(o) || Math.hypot(o.x - s.x, o.y - s.y) > 380);
      });
      const hidden = cands.filter((s) => !lineOfSight(s.x, s.y, p.x, p.y));
      if (hidden.length) cands = hidden;
      if (!cands.length) return;
      const s = cands[Math.floor(this.rnd() * cands.length)];
      for (let i = 0; i < n && this.zombies.length < C.Z_MAX; i++) {
        const x = s.x + (this.rnd() - 0.5) * 50, y = s.y + (this.rnd() - 0.5) * 50;
        if (pointBlocked(x, y, 16)) continue;
        let kind = pickKind(d, this.rnd());
        if (kind === 3) kind = 0; // crawlers lie in wait, they don't hunt
        this.hunt(this.spawnZombie(x, y, kind, d), p);
      }
    }

    stepPlayer(p, dt, d) {
      // consume one queued input per tick (two when the client runs ahead), so the
      // client can replay exactly the same movement for prediction/reconciliation
      // No input arrived this tick (network hiccup): keep going with the last one so others see smooth
      // movement, but remember the step (p.ext) – the late input then doesn't move a second time.
      // The client knows p.ext from the snapshot and skips those steps when it replays (no rubber band).
      const batch = p.inputs.length > 3 ? p.inputs.splice(0, 3) : p.inputs.length > 1 ? p.inputs.splice(0, 2) : p.inputs.length ? [p.inputs.shift()] : [];
      const inp = batch.length ? batch[batch.length - 1] : p.last;
      let moves = batch;
      if (!batch.length) { if ((p.ext || 0) < 3) { moves = [p.last]; p.ext = (p.ext || 0) + 1; } }
      else if (p.ext) { const skip = Math.min(p.ext, batch.length); moves = batch.slice(skip); p.ext -= skip; }
      if (p.dead || p.down || p.evac) p.ext = 0; // not walking: nothing to settle later
      p.last = inp;
      p.ack = inp.seq;
      if (p.evac) { p.inv = 1; return; } // in the helicopter: safe, nothing to do
      if (p.dead && p.wpn >= 0) { p.wpn = -1; p.wpnT = 0; this.dealCards(); }
      if (p.dead) {
        if (p.lives <= 0) return; // out of lives: spectating
        p.respawnT -= dt;
        if (p.respawnT <= 0) {
          const sp = this.safeSpawn();
          Object.assign(p, { dead: false, hp: p.maxHp, ammo: p.mag, reloadT: 0, x: sp.x, y: sp.y, inv: C.SPAWN_INVULN, calmT: 0, dirT: 3 });
          if (p.traitor) this.placeTraitor(p);
          if (this.stage === 1) this.seatPlayer(p);
          this.emit({ t: 'spawn', id: p.id, x: p.x, y: p.y });
        }
        return;
      }
      if (p.wpn >= 0 && (p.wpnT -= dt) <= 0) { p.wpn = -1; p.wpnT = 0; this.emit({ t: 'wpnend', id: p.id }); this.dealCards(); }
      if (p.down) {
        p.bleedT -= dt;
        if (p.bleedT <= 0) this.bleedOut(p, d);
        return;
      }
      if (p.inv > 0) p.inv -= dt;
      if (p.comboT > 0 && (p.comboT -= dt) <= 0) p.combo = 0;
      if (p.regen && p.hp < p.maxHp) {
        p.regenAcc += p.regen * dt;
        if (p.regenAcc >= 1) { const h = Math.floor(p.regenAcc); p.regenAcc -= h; p.hp = Math.min(p.maxHp, p.hp + h); }
      }
      // truck parts: walk over one to pick it up (one at a time)
      if (this.items.length && p.carry == null && p.seat == null) {
        for (const it of this.items) {
          if (it.by != null || Math.hypot(it.x - p.x, it.y - p.y) > WORLD.PICK_R + 6) continue;
          it.by = p.id; p.carry = it.k; p.slow = ESC.CARRY_SLOW;
          this.emit({ t: 'part', id: p.id, k: it.k, x: it.x, y: it.y });
          break;
        }
      }
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const k = this.pickups[i];
        if (p.traitor || Math.hypot(k.x - p.x, k.y - p.y) > WORLD.PICK_R || p.lives >= this.lv.livesMax) continue;
        this.pickups.splice(i, 1);
        p.lives++;
        this.emit({ t: 'life', id: p.id, x: k.x, y: k.y, n: p.lives });
      }
      const seated = p.seat != null;
      if (!seated) for (const b of moves) movePlayer(p, b.mx, b.my, dt);
      else p.ext = 0;
      if (p.traitor) return this.stepTraitor(p, inp, dt, d);
      this.usePlayer(p, inp.use, dt);
      const am = Math.hypot(inp.ax, inp.ay);
      if (p.seat === 0) { p.a = this.truck.a; return; } // the driver drives – no shooting
      if (am > 0.15) p.a = Math.atan2(inp.ay, inp.ax);
      else if (!seated && Math.hypot(inp.mx, inp.my) > 0.15) p.a = Math.atan2(inp.my, inp.mx);

      p.fireCd -= dt;
      if (p.reloadT > 0) {
        p.reloadT -= dt;
        if (p.reloadT <= 0) { p.reloadT = 0; p.ammo = p.mag; this.emit({ t: 'reloaded', id: p.id }); }
      }
      // weapon slot: Q fires it up; while it runs: no ammo, no reloading
      if (inp.wpn && p.weapon >= 0 && p.wpn < 0) {
        p.wpn = p.weapon; p.weapon = -1; p.wpnT = C.WPN_T; p.reloadT = 0; p.fireCd = 0;
        this.emit({ t: 'wpn', id: p.id, w: p.wpn, x: Math.round(p.x), y: Math.round(p.y) });
      }
      if (p.wpn >= 0) { if (inp.fire && p.fireCd <= 0) this.fireWeapon(p); return; }
      if (inp.reload && p.reloadT <= 0 && p.ammo < p.mag) this.startReload(p);
      if (inp.fire && p.fireCd <= 0 && p.reloadT <= 0) {
        if (p.ammo > 0) this.shoot(p);
        else this.startReload(p);
      }
    }

    // E / use button: tap = open/close a door, switch a generator, take medicine;
    // hold on a closed door = barricade it, hold on a barricade = tear it down
    usePlayer(p, use, dt) {
      p.useP = 0;
      if (this.truck && this.useTruck(p, use, dt)) { p.useOn = use; return; }
      if (use && !p.useOn) {
        const mate = this.downedNear(p);
        const crate = mate ? null : this.crateNear(p);
        const it = mate ? { kind: 'revive', id: mate.id } : crate ? { kind: 'crate', c: crate } : interactAt(p.x, p.y);
        p.useTgt = it; p.useT = 0; p.useDone = false;
        if (it && it.kind === 'door' && it.s.st === 3) it.kind = 'rebuild';
        if (it && it.kind !== 'revive' && it.kind !== 'build' && it.kind !== 'rebuild' && it.kind !== 'crate') {
          if (it.kind === 'door' && it.s.st === 0) { this.setDoor(it.s, 1); p.useDone = true; }
          else if (it.kind === 'gen') { this.toggleGen(it.s); p.useDone = true; }
          else if (it.kind === 'med') { this.takeMedicine(p); p.useDone = true; }
        }
      } else if (use && p.useTgt && !p.useDone && p.useTgt.kind === 'revive') {
        // hold E next to a downed teammate
        const m = this.players.get(p.useTgt.id);
        if (!m || !m.down || Math.hypot(m.x - p.x, m.y - p.y) > C.REVIVE_R + 20) { p.useDone = true; if (m) m.revP = 0; }
        else {
          p.useT += dt;
          const need = C.REVIVE_T * (1 - 0.4 * Math.min(1, p.medic * 0.5 + (p.medic ? 0.5 : 0)));
          p.useP = Math.min(1, p.useT / need); m.revP = p.useP;
          if (p.useT >= need) { this.revive(m, p); p.useDone = true; }
        }
      } else if (use && p.useTgt && !p.useDone && p.useTgt.kind === 'crate') {
        // hold E on a weapon crate: the lid comes off, and everything around hears it
        const c = p.useTgt.c;
        if (!this.crates.includes(c) || Math.hypot(c.x - p.x, c.y - p.y) > USE_R + 20) p.useDone = true;
        else {
          p.useT += dt;
          p.useP = Math.min(1, p.useT / WORLD.CRATE_T);
          if (p.useT >= WORLD.CRATE_T) { this.openCrate(c, p); p.useDone = true; }
        }
      } else if (use && p.useTgt && !p.useDone && (p.useTgt.kind === 'build' || p.useTgt.kind === 'rebuild')) {
        // hold E on a build spot (or a smashed gate of the yard) to put it up
        const it = p.useTgt, b = it.b, box = it.s;
        if ((b && b.built) || (!b && box.st !== 3) || rectDist(p.x, p.y, box) > USE_R + 20) p.useDone = true;
        else {
          p.useT += dt;
          p.useP = Math.min(1, p.useT / ESC.BUILD_T);
          if (p.useT >= ESC.BUILD_T) { if (b) this.build(b, p); else this.setDoor(box, 2); p.useDone = true; }
        }
      } else if (use && p.useTgt && !p.useDone) {
        const it = p.useTgt, door = it.s;
        if (it.kind !== 'door' || rectDist(p.x, p.y, door) > USE_R + 20 || door.st === 0 || door.st === 3) { p.useDone = true; }
        else {
          p.useT += dt;
          p.useP = Math.min(1, p.useT / WORLD.BARRICADE_T);
          if (p.useT >= WORLD.BARRICADE_T) { this.setDoor(door, door.st === 1 ? 2 : 1); p.useDone = true; }
        }
      } else if (!use && p.useOn && p.useTgt && p.useTgt.kind === 'revive') {
        const m = this.players.get(p.useTgt.id); if (m) m.revP = 0;
        p.useDone = true;
      } else if (!use && p.useOn && p.useTgt && !p.useDone) {
        const door = p.useTgt.s;
        if (p.useTgt.kind === 'door' && door.st === 1 && p.useT < WORLD.TAP) this.setDoor(door, 0);
        p.useDone = true;
      }
      p.useOn = use;
    }

    setDoor(door, st) {
      if (st === 1 && door.st === 0) { // can't slam a door on somebody standing in it
        for (const e of [...this.players.values(), ...this.zombies]) {
          if (e.dead) continue;
          if (rectDist(e.x, e.y, door) < (e.r || C.PR) - 2) { this.emit({ t: 'door', i: door.id, st: door.st, x: door.x + door.w / 2, y: door.y + door.h / 2, fail: 1 }); return; }
        }
      }
      door.st = st;
      if (st === 1) door.hp = WORLD.DOOR_HP;
      if (st === 2) door.hp = WORLD.BARRICADE_HP;
      this.emit({ t: 'door', i: door.id, st, x: door.x + door.w / 2, y: door.y + door.h / 2 });
    }

    toggleGen(g) {
      g.on = g.on ? 0 : 1;
      this.emit({ t: 'gen', i: g.gi, on: g.on, x: g.x + g.w / 2, y: g.y + g.h / 2 });
      if (g.on) this.noise(g.x + g.w / 2, g.y + g.h / 2, WORLD.GEN_NOISE, 8); // the engine roars to life
    }

    takeMedicine(p) {
      if (this.medLeft <= 0 || p.hp >= p.maxHp) { this.emit({ t: 'med', id: p.id, fail: 1, left: this.medLeft }); return; }
      this.medLeft--;
      p.hp = Math.min(p.maxHp, p.hp + WORLD.MED_HEAL);
      this.emit({ t: 'med', id: p.id, x: p.x, y: p.y, left: this.medLeft });
      this.noise(p.x, p.y, 600, 10); // patching up isn't quiet
    }

    // ---- lives, going down, reviving
    downedNear(p) {
      let best = null, bd = C.REVIVE_R;
      for (const m of this.players.values()) {
        if (m === p || !m.down) continue;
        const dd = Math.hypot(m.x - p.x, m.y - p.y);
        if (dd < bd) { bd = dd; best = m; }
      }
      return best;
    }
    revive(m, by) {
      m.down = false; m.revP = 0; m.inv = 1.5;
      m.hp = Math.min(m.maxHp, C.REVIVE_HP + (by && by.medic ? 30 : 0));
      this.emit({ t: 'revive', id: m.id, by: by ? by.id : 0, x: m.x, y: m.y });
      this.noise(m.x, m.y, 450, 8);
    }
    bleedOut(p, d) {
      if (!p.down) return;
      p.down = false; p.dead = true; p.revP = 0; p.lives--; p.deaths++;
      this.dropCarry(p); this.unseat(p);
      p.respawnT = p.lives > 0 ? d.respawn : 1e9;
      p.useTgt = null; p.useP = 0;
      this.emit({ t: 'pdie', id: p.id, x: p.x, y: p.y, a: Math.round(p.a * 100) / 100, lv: p.lives });
    }

    // ---- level-up cards (the team shares one XP pool and level)
    gainXp(p, n) {
      if (p.traitor) return;
      if (this.nest && this.nest.phase >= 2) return;
      this.xp += (n * p.xpMul * (this.nest && this.nest.phase === 0 ? 2 : 1)) / this.crowd();
      while (this.xp >= xpNeed(this.lvl)) {
        this.xp -= xpNeed(this.lvl); this.lvl++;
        for (const q of this.players.values()) if (!q.traitor) q.pendLv++;
        this.emit({ t: 'lvl', id: p.id, l: this.lvl });
      }
      for (const q of this.players.values()) { q.lvl = this.lvl; q.xp = this.xp; }
      this.dealCards();
    }
    // level-ups wait while anyone's weapon runs – no pause in the middle of the harvest
    dealCards() {
      if (this.nest && this.nest.phase >= 2) return;
      for (const q of this.players.values()) if (q.wpn >= 0) return;
      for (const q of this.players.values()) if (!q.offer && q.pendLv > 0) this.offerCards(q);
    }
    paused() { for (const p of this.players.values()) if (p.offer) return true; return false; }
    // while anyone is choosing, only card picks are processed; in multiplayer a pick is made for you after CARD_T
    stepCards(dt) {
      if (!this.paused()) return false;
      const multi = this.players.size > 1;
      for (const p of this.players.values()) {
        const batch = p.inputs.splice(0);
        if (batch.length) { p.last = batch[batch.length - 1]; p.ack = p.last.seq; }
        if (!p.offer) continue;
        const pick = batch.reduce((v, b) => b.pick || v, 0);
        if (multi) p.offerT -= dt;
        // a player whose connection is gone sends nothing: don't freeze everybody for CARD_T seconds
        p.idle = (p.idle || 0) + dt;
        if (multi && p.idle > 3) p.offerT = 0;
        const o = p.offer.filter((ci) => ci < SAB_BASE); // stats never see the sabotage cards
        if (pick && pick <= p.offer.length) { if (p.offer[pick - 1] < SAB_BASE) this.track({ t: 'pick', id: p.id, c: p.offer[pick - 1], o }); this.takeCard(p, p.offer[pick - 1]); }
        else if (p.offerT <= 0) { this.track({ t: 'pick', id: p.id, c: p.offer[0], o, auto: 1 }); this.takeCard(p, p.offer[0]); }
      }
      return true;
    }
    offerCards(p) {
      const pool = CARDS.map((c, i) => i).filter((i) => CARDS[i].w == null && p.cards[i] < CARDS[i].max);
      const offer = [];
      // a weapon card now and then – only while the slot is free and nothing is running
      if (p.weapon < 0 && p.wpn < 0 && this.rnd() < C.WPN_OFFER) offer.push(WEAPON_CARDS[Math.floor(this.rnd() * WEAPON_CARDS.length)]);
      while (offer.length < 3 && pool.length) offer.push(pool.splice(Math.floor(this.rnd() * pool.length), 1)[0]);
      for (let i = offer.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [offer[i], offer[j]] = [offer[j], offer[i]]; }
      // the imposter also gets 3 sabotage cards (after the normal ones, so the auto-pick stays inconspicuous)
      if (p.id === this.imposter) {
        const sab = SABOTAGE.map((c, i) => i).filter((i) => this.sab[i] < SABOTAGE[i].max && (!SABOTAGE[i].need || SABOTAGE[i].need(this)));
        if (offer.length) for (let k = 0; k < 3 && sab.length; k++) offer.push(SAB_BASE + sab.splice(Math.floor(this.rnd() * sab.length), 1)[0]);
      }
      if (!offer.length) { p.pendLv = 0; return; }
      p.pendLv--; p.offer = offer; p.offerT = C.CARD_T;
    }
    takeCard(p, ci) {
      if (ci >= SAB_BASE) return this.takeSabotage(p, ci - SAB_BASE);
      p.offer = null;
      if (CARDS[ci].w != null) { // weapon: into the slot
        p.weapon = CARDS[ci].w;
        this.emit({ t: 'card', id: p.id, c: ci });
        if (p.pendLv > 0) this.offerCards(p);
        return;
      }
      p.cards[ci]++;
      const hp0 = p.maxHp;
      applyCards(p);
      if (p.maxHp > hp0 && !p.dead && !p.down) p.hp = Math.min(p.maxHp, p.hp + (p.maxHp - hp0));
      this.emit({ t: 'card', id: p.id, c: ci });
      if (p.pendLv > 0) this.offerCards(p);
    }

    // ---- imposter sabotage: no public event naming the card – the others only get a vague hint later
    takeSabotage(p, si) {
      p.offer = null;
      const S = SABOTAGE[si];
      if (S && p.id === this.imposter && this.sab[si] < S.max) {
        this.sab[si]++;
        this.sabotage(S.id, p);
        this.sabHints.push(5 + this.rnd() * 15);
      }
      if (p.pendLv > 0) this.offerCards(p);
    }
    sabotage(id, imp) {
      // instant ones strike near a random survivor (not the imposter: that would give them away)
      const others = [...this.players.values()].filter((o) => o !== imp && !o.dead);
      const victim = others.length ? others[Math.floor(this.rnd() * others.length)] : imp;
      const dist = (o) => Math.hypot(o.x + (o.w || 0) / 2 - victim.x, o.y + (o.h || 0) / 2 - victim.y);
      if (id === 'alarm') {
        const cars = (MAP.cars || []).filter((c) => !c.burning && !c.alarmed).sort((a, b) => dist(a) - dist(b));
        if (cars.length) this.carAlarm(cars[0]);
      } else if (id === 'dark') {
        const on = MAP.gens.filter((q) => q.on).sort((a, b) => dist(a) - dist(b));
        if (on.length) this.toggleGen(on[0]);
      } else if (id === 'crawl') {
        // out of sight, but on the way: 250–700 px from the survivor
        let pts = MAP.zombieSpawns.filter((q) => { const r = dist(q); return r > 250 && r < 700; });
        if (pts.length < 3) pts = MAP.zombieSpawns.slice().sort((a, b) => dist(a) - dist(b)).slice(0, 12);
        for (let k = 0; k < 3 && pts.length; k++) {
          const q = pts.splice(Math.floor(this.rnd() * pts.length), 1)[0];
          this.spawnZombie(q.x + (this.rnd() - 0.5) * 20, q.y + (this.rnd() - 0.5) * 20, 3);
        }
      }
      // zhp / zspd / zdmg / zmore act through diff()
    }
    stepSabHints(dt) {
      for (let i = this.sabHints.length - 1; i >= 0; i--) {
        this.sabHints[i] -= dt;
        if (this.sabHints[i] <= 0) { this.sabHints.splice(i, 1); this.emit({ t: 'sab' }); }
      }
    }

    // ---- weapon crates: in buildings (police, shops, gas station, houses) and out on the street
    crateNear(p) {
      let best = null, bd = USE_R + 6;
      for (const c of this.crates) { const dd = Math.hypot(c.x - p.x, c.y - p.y); if (dd < bd) { bd = dd; best = c; } }
      return best;
    }
    dropCrate(police) {
      const its = MAP.interiors.filter((it) => (police ? it.type === 'police' : it.type !== 'pharmacy') && it.spawns.length);
      const far = (x, y) => [...this.players.values()].every((p) => Math.hypot(p.x - x, p.y - y) > 600)
        && this.crates.every((c) => Math.hypot(c.x - x, c.y - y) > 700);
      for (let i = 0; i < 40; i++) {
        let q;
        if (police || (its.length && this.rnd() < 0.6)) { // inside: you have to go in and get it
          if (!its.length) return;
          const it = its[Math.floor(this.rnd() * its.length)];
          q = it.spawns[Math.floor(this.rnd() * it.spawns.length)];
        } else q = MAP.zombieSpawns[Math.floor(this.rnd() * MAP.zombieSpawns.length)];
        if (!q || pointBlocked(q.x, q.y, 18) || (!police && !far(q.x, q.y))) continue;
        const c = { id: this.nextId++, x: Math.round(q.x), y: Math.round(q.y), w: Math.floor(this.rnd() * WEAPONS.length), pol: police ? 1 : 0 };
        this.crates.push(c);
        return c;
      }
    }
    openCrate(c, p) {
      const old = p.weapon;
      p.weapon = c.w;
      this.emit({ t: 'crate', id: p.id, w: c.w, old, x: c.x, y: c.y });
      this.noise(c.x, c.y, WORLD.CRATE_NOISE, 6);
      if (old >= 0) c.w = old; // slot was full: swap – your old gun stays in the crate
      else this.crates.splice(this.crates.indexOf(c), 1);
    }
    stepCrates(dt) {
      if (this.stage === 1 || this.stage === 3) return;
      if ((this.crateT -= dt) <= 0) {
        this.crateT = WORLD.CRATE_EVERY;
        if (this.crates.filter((c) => !c.pol).length < WORLD.CRATE_ON_MAP) this.dropCrate();
      }
      // the police station always gets a new one after a while: a place worth fighting your way into
      if (!this.crates.some((c) => c.pol) && (this.policeT -= dt) <= 0) { this.policeT = WORLD.POLICE_CRATE; if (this.dropCrate(true)) this.emit({ t: 'restock', crate: 1 }); }
    }

    // ---- extra lives around the city; the pharmacy restocks
    dropLife(at) {
      let pt = at;
      for (let i = 0; !pt && i < 30; i++) {
        const s = MAP.zombieSpawns[Math.floor(this.rnd() * MAP.zombieSpawns.length)];
        if (!s) break;
        const x = s.x + (this.rnd() - 0.5) * 60, y = s.y + (this.rnd() - 0.5) * 60;
        if (pointBlocked(x, y, 18) || [...this.players.values()].some((p) => Math.hypot(p.x - x, p.y - y) < 500)) continue;
        pt = { x, y };
      }
      if (!pt) return;
      this.pickups.push({ id: this.nextId++, x: Math.round(pt.x), y: Math.round(pt.y), ph: at ? 1 : 0 });
    }
    stepPickups(dt) {
      this.lifeT -= dt;
      if (this.lifeT <= 0) { this.lifeT = WORLD.LIFE_EVERY; if (this.pickups.filter((k) => !k.ph).length < WORLD.LIFE_ON_MAP) this.dropLife(); }
      const ph = this.map.pharmacy;
      if (!ph) return;
      if (this.medLeft < WORLD.MED && (this.medT -= dt) <= 0) { this.medT = WORLD.MED_REFILL; this.medLeft++; this.emit({ t: 'restock', x: ph.cab.x + ph.cab.w / 2, y: ph.cab.y + ph.cab.h / 2 }); }
      if (!this.pickups.some((k) => k.ph) && (this.pharmLifeT -= dt) <= 0) {
        this.pharmLifeT = WORLD.PHARM_LIFE;
        const it = ph.it, pts = it.spawns.filter((q) => !pointBlocked(q.x, q.y, 18));
        const q = pts.length ? pts[Math.floor(this.rnd() * pts.length)] : { x: it.x + it.w / 2, y: it.y + it.h / 2 };
        this.dropLife({ x: q.x, y: q.y });
        this.emit({ t: 'restock', life: 1, x: q.x, y: q.y });
      }
    }

    // zombies in range that aren't busy chasing someone walk over to have a look
    noise(x, y, r, t) {
      for (const z of this.zombies) {
        if (z.state === 1 || Math.hypot(z.x - x, z.y - y) > r) continue;
        z.state = 2; z.lx = x; z.ly = y; z.searchT = t;
      }
    }

    // respawn next to a living teammate if possible, else at the start
    safeSpawn() {
      const mates = [...this.players.values()].filter(standing);
      if (mates.length) {
        const m = mates[Math.floor(this.rnd() * mates.length)];
        for (let i = 0; i < 12; i++) {
          const a = this.rnd() * Math.PI * 2, x = m.x + Math.cos(a) * 60, y = m.y + Math.sin(a) * 60;
          if (!pointBlocked(x, y, C.PR + 2)) return { x, y };
        }
      }
      return MAP.playerSpawns[Math.floor(this.rnd() * MAP.playerSpawns.length)];
    }

    startReload(p) {
      p.reloadT = C.RELOAD * p.reloadMul;
      this.emit({ t: 'reload', id: p.id });
    }

    shoot(p) {
      p.ammo--;
      p.fireCd = C.FIRE_CD * p.fireMul;
      const a = p.a + (this.rnd() - 0.5) * 2 * C.SPREAD;
      const mx = p.x + Math.cos(p.a) * 22, my = p.y + Math.sin(p.a) * 22;
      this.bullets.push({ id: this.nextId++, x: mx, y: my, vx: Math.cos(a) * C.BULLET_SPEED, vy: Math.sin(a) * C.BULLET_SPEED, life: C.BULLET_LIFE, owner: p.id, dmg: p.dmg, src: 'pistol' });
      this.emit({ t: 'shot', id: p.id, x: mx, y: my, a });
      // noise attracts the undead
      const hear = C.Z_SHOT_HEAR * (this.map.weather === 'rain' || this.map.weather === 'storm' ? 0.7 : 1); // rain muffles shots
      for (const z of this.zombies) {
        if (z.state === 1) continue;
        const dx = z.x - p.x, dy = z.y - p.y;
        if (dx * dx + dy * dy < hear * hear) { z.state = 2; z.lx = p.x; z.ly = p.y; z.searchT = C.Z_FORGET; }
      }
      if (p.ammo === 0) this.startReload(p);
    }

    // ---- weapon cards
    fireWeapon(p) {
      const W = WEAPONS[p.wpn], a0 = p.a, mx = p.x + Math.cos(a0) * 22, my = p.y + Math.sin(a0) * 22;
      p.fireCd = W.cd * Math.sqrt(p.fireMul);
      const dmg = p.dmg;
      const bullet = (a, sp, life, d, extra) => this.bullets.push(Object.assign({ id: this.nextId++, x: mx, y: my, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, owner: p.id, dmg: d, pierce: p.pierce, src: W.id }, extra));
      if (W.id === 'minigun') bullet(a0 + (this.rnd() - 0.5) * 0.16, C.BULLET_SPEED * 1.1, C.BULLET_LIFE, 1.3 * dmg, { pierce: p.pierce + 1 });
      else if (W.id === 'shotgun') for (let i = 0; i < 9; i++) bullet(a0 + (i - 4) * 0.075 + (this.rnd() - 0.5) * 0.05, C.BULLET_SPEED * (0.85 + this.rnd() * 0.25), 0.32, 2.2 * dmg, { kb: 1 });
      else if (W.id === 'flamer') bullet(a0 + (this.rnd() - 0.5) * 0.36, 560 + this.rnd() * 120, 0.42, 0.6 * dmg, { fl: 1, pierce: 99 });
      else if (W.id === 'rail') this.railShot(p, mx, my, a0, 9 * dmg);
      else if (W.id === 'tesla') this.teslaShot(p, mx, my, a0, 3.2 * dmg);
      this.emit({ t: 'shot', id: p.id, x: Math.round(mx), y: Math.round(my), a: Math.round(a0 * 100) / 100, w: p.wpn });
      this.shotNoise(p);
    }
    shotNoise(p) {
      const hear = C.Z_SHOT_HEAR * (this.map.weather === 'rain' || this.map.weather === 'storm' ? 0.7 : 1);
      for (const z of this.zombies) {
        if (z.state === 1) continue;
        const dx = z.x - p.x, dy = z.y - p.y;
        if (dx * dx + dy * dy < hear * hear) { z.state = 2; z.lx = p.x; z.ly = p.y; z.searchT = C.Z_FORGET; }
      }
    }
    // the first wall along a ray (0..1 of the segment), for the railgun
    wallT(x, y, dx, dy) {
      let best = 1;
      for (const s of query(Math.min(x, x + dx), Math.min(y, y + dy), Math.max(x, x + dx), Math.max(y, y + dy))) {
        if (!blocksShot(s)) continue;
        const t = segRect(x, y, dx, dy, s);
        if (t >= 0 && t < best) best = t;
      }
      return best;
    }
    railShot(p, x, y, a, dmg) {
      const L = 1500, dx = Math.cos(a) * L, dy = Math.sin(a) * L, t = this.wallT(x, y, dx, dy);
      const hit = this.zombies.filter((z) => { const u = segCircle(x, y, dx, dy, z.x, z.y, z.r + 6); return u >= 0 && u <= t; });
      for (const z of hit) { this.emit({ t: 'hit', id: z.id, x: Math.round(z.x), y: Math.round(z.y), a, by: p.id }); this.damageZombie(z, dmg, a, p.id, 'rail'); }
      this.emit({ t: 'rail', id: p.id, x: Math.round(x), y: Math.round(y), x2: Math.round(x + dx * t), y2: Math.round(y + dy * t), n: hit.length });
    }
    teslaShot(p, x, y, a, dmg) {
      // first target: nearest in the aim cone, then jump to the nearest unhit neighbour
      let cur = null, bd = 1e9;
      for (const z of this.zombies) {
        const d = Math.hypot(z.x - x, z.y - y);
        if (d > 460 || Math.abs(angDiff(Math.atan2(z.y - y, z.x - x), a)) > 0.6) continue;
        if (d < bd && lineOfSight(x, y, z.x, z.y)) { bd = d; cur = z; }
      }
      const pts = [[Math.round(x), Math.round(y)]], done = new Set();
      if (!cur) { pts.push([Math.round(x + Math.cos(a) * 160), Math.round(y + Math.sin(a) * 160)]); this.emit({ t: 'zap', id: p.id, p: pts }); return; }
      for (let k = 0; k < 7 && cur; k++) {
        done.add(cur); pts.push([Math.round(cur.x), Math.round(cur.y)]);
        const from = cur;
        this.damageZombie(cur, dmg * (k ? 0.85 : 1), Math.atan2(cur.y - y, cur.x - x), p.id, 'tesla');
        cur = null; bd = 210;
        for (const z of this.zombies) { if (done.has(z)) continue; const d = Math.hypot(z.x - from.x, z.y - from.y); if (d < bd) { bd = d; cur = z; } }
      }
      this.emit({ t: 'zap', id: p.id, p: pts });
    }
    // burning zombies: take damage over time and set their neighbours alight
    stepBurn(dt) {
      for (const z of [...this.zombies]) {
        if (!(z.burnT > 0) || z.hp <= 0) continue;
        z.burnT -= dt; z.burnAcc = (z.burnAcc || 0) + dt;
        if (z.burnAcc >= 0.33) {
          z.burnAcc -= 0.33;
          for (const o of this.zombies) if (o !== z && !(o.burnT > 0) && Math.hypot(o.x - z.x, o.y - z.y) < z.r + o.r + 10 && this.rnd() < 0.5) { o.burnT = 2.5; o.burnBy = z.burnBy; }
          this.damageZombie(z, 0.8, z.a + Math.PI, z.burnBy, 'burn');
        }
      }
    }
    // chain-reaction card: a small pop that only hurts zombies
    pop(x, y, by) {
      this.emit({ t: 'boom', x: Math.round(x), y: Math.round(y), r: 80, k: 3 });
      for (const o of this.zombies.filter((o) => Math.hypot(o.x - x, o.y - y) < 80 + o.r)) this.damageZombie(o, 3, Math.atan2(o.y - y, o.x - x), by, 'chain');
    }

    stepBullets(dt) {
      const out = [];
      for (const b of this.bullets) {
        const dx = b.vx * dt, dy = b.vy * dt;
        let bestT = 2, hitZ = null, hitWall = false, hitS = null;
        const minX = Math.min(b.x, b.x + dx) - 30, maxX = Math.max(b.x, b.x + dx) + 30;
        const minY = Math.min(b.y, b.y + dy) - 30, maxY = Math.max(b.y, b.y + dy) + 30;
        for (const s of query(minX, minY, maxX, maxY)) {
          if (!blocksShot(s) || s.x > maxX || s.x + s.w < minX || s.y > maxY || s.y + s.h < minY) continue;
          const t = segRect(b.x, b.y, dx, dy, s);
          if (t >= 0 && t < bestT) { bestT = t; hitWall = true; hitS = s; }
        }
        for (const z of this.zombies) {
          if (z.x < minX || z.x > maxX || z.y < minY || z.y > maxY || (b.hits && b.hits.includes(z.id))) continue;
          const t = segCircle(b.x, b.y, dx, dy, z.x, z.y, z.r + (b.fl ? 8 : 2));
          if (t >= 0 && t < bestT) { bestT = t; hitZ = z; hitWall = false; }
        }
        let hitT = null;
        if (this.traitor != null) {
          const tp = this.players.get(this.traitor);
          if (tp && standing(tp) && tp.id !== b.owner && !(b.hits && b.hits.includes(-tp.id))) {
            const t = segCircle(b.x, b.y, dx, dy, tp.x, tp.y, C.PR + 4);
            if (t >= 0 && t < bestT) { bestT = t; hitT = tp; hitZ = null; hitWall = false; }
          }
        }
        if (bestT <= 1) {
          const hx = b.x + dx * bestT, hy = b.y + dy * bestT;
          if (hitT) {
            this.emit({ t: 'hit', id: -hitT.id, x: hx, y: hy, a: Math.atan2(b.vy, b.vx), by: b.owner });
            this.hurtTraitor(hitT, Math.round((b.dmg || 1) * NEST.T_BULLET * (b.fl ? 0.5 : 1)), 'p' + b.owner, b.owner);
            if (b.pierce > 0) { b.pierce--; (b.hits || (b.hits = [])).push(-hitT.id); b.x = hx; b.y = hy; b.life -= dt * bestT; if (b.life > 0) out.push(b); }
            continue;
          }
          if (hitZ) {
            this.hitZombie(hitZ, b, hx, hy);
            if (b.pierce > 0) { // keeps going: continue from the hit point next tick
              b.pierce--; (b.hits || (b.hits = [])).push(hitZ.id);
              b.x = hx; b.y = hy; b.life -= dt * bestT;
              if (b.life > 0) out.push(b);
              continue;
            }
          } else if (hitWall) {
            this.emit({ t: 'spark', x: hx, y: hy });
            if (hitS.kind === 'xbarrel' || hitS.kind === 'pump') { if (--hitS.hp <= 0) this.blowBarrel(hitS, b.owner); }
            else if (hitS.kind === 'junk') this.hitJunk(hitS, b.dmg || 1);
            else if (hitS.kind === 'car') this.carAlarm(hitS);
          }
          continue;
        }
        b.x += dx; b.y += dy; b.life -= dt;
        if (b.life > 0) out.push(b);
      }
      this.bullets = out;
    }

    hitZombie(z, b, hx, hy) {
      const a = Math.atan2(b.vy, b.vx);
      const shooter = this.players.get(b.owner);
      if (z.state !== 1 && shooter && !shooter.dead) { z.state = 1; z.target = shooter.id; z.lx = shooter.x; z.ly = shooter.y; this.emit({ t: 'alert', id: z.id, x: z.x, y: z.y, k: z.kind }); }
      if (b.fl) { // flames: no crits, light them up
        z.burnT = 3; z.burnBy = b.owner;
        this.damageZombie(z, b.dmg || 0.5, a, b.owner, b.src || 'flamer');
        return;
      }
      const crit = this.rnd() < (shooter && shooter.crit != null ? shooter.crit : C.CRIT);
      this.emit(crit ? { t: 'hit', id: z.id, x: hx, y: hy, a, cr: 1, by: b.owner } : { t: 'hit', id: z.id, x: hx, y: hy, a, by: b.owner });
      this.damageZombie(z, (b.dmg || 1) * (crit ? 2 : 1), a, b.owner, b.src);
      if (crit) this.track({ t: 'crit', by: b.owner, s: b.src });
      if (b.kb && z.hp > 0) { z.x += Math.cos(a) * 14; z.y += Math.sin(a) * 14; collideCircle(z, z.r); }
    }

    // src: what did it – pistol, a weapon id, burn, chain, bloater/barrel/pump, fire, truck, mg
    damageZombie(z, dmg, a, by, src) {
      if (z.hp <= 0) return;
      if (z.boss) { dmg = this.bossDamage(z, dmg, by); if (dmg <= 0) return; }
      if (this.tracker) this.track({ t: 'zdmg', by, s: src || '?', n: Math.min(dmg, z.hp) });
      z.hp -= dmg;
      const push = KINDS[z.kind].push * Math.min(3, dmg);
      z.x += Math.cos(a) * push; z.y += Math.sin(a) * push;
      collideCircle(z, z.r);
      if (z.act === ACT.SPIT && !z.boss) { z.act = ACT.NONE; z.abilityCd = 1; } // a hit interrupts the spit
      if (z.boss) this.bossPhase(z);
      if (z.hp > 0) return;
      const i = this.zombies.indexOf(z);
      if (i >= 0) this.zombies.splice(i, 1);
      const shooter = this.players.get(by);
      let cb = 0, xp = 0;
      if (shooter) {
        // combo: kills in quick succession stack up and pay bonus XP (+10 % per step, max +100 %)
        shooter.kills++;
        cb = shooter.comboT > 0 ? shooter.combo + 1 : 1;
        shooter.combo = cb; shooter.comboT = C.COMBO_T;
        if (cb > shooter.bestCombo) shooter.bestCombo = cb;
        // mass kills: +10 % per combo step up to ×3 – stack them up, then mow them down
        xp = (KINDS[z.kind].xp || 1) * (1 + 0.1 * Math.min(20, cb - 1));
        this.gainXp(shooter, xp);
        if (shooter.vamp && standing(shooter)) shooter.hp = Math.min(shooter.maxHp, shooter.hp + shooter.vamp);
      }
      this.emit({ t: 'zdie', id: z.id, x: z.x, y: z.y, a, by, k: z.kind, s: src || '?', cb, xp: Math.round(xp * (shooter ? shooter.xpMul : 1) * 10) / 10 });
      if (z.boss) this.bossDown(z, by);
      if (z.kind === 5) this.explode(z, by);
      else if (shooter && shooter.chainP && this.rnd() < shooter.chainP) this.pop(z.x, z.y, by);
    }

    // bloater bursts: hurts players and tears apart zombies around it (chains into other bloaters)
    explode(z, by) { this.blast(z.x, z.y, Z.BOOM_R, Z.BOOM_DMG, Z.BOOM_ZDMG, by, 0); }

    // any explosion: hurts players in the open, tears zombies apart, sets off barrels and car alarms
    blast(x, y, R, pdmg, zdmg, by, kind) {
      const src = BLAST_SRC[kind] || 'boom';
      this.emit({ t: 'boom', x: Math.round(x), y: Math.round(y), r: R, k: kind });
      const d = this.diff();
      for (const p of this.players.values()) {
        if (p.dead) continue;
        const dist = Math.hypot(p.x - x, p.y - y);
        if (dist < R && lineOfSight(x, y, p.x, p.y)) this.hurtPlayer(p, Math.round(pdmg * (1 - 0.6 * dist / R) * (0.8 + 0.2 * d.dmg)), d, src);
      }
      const victims = this.zombies.filter((o) => Math.hypot(o.x - x, o.y - y) < R + o.r);
      for (const o of victims) this.damageZombie(o, zdmg, Math.atan2(o.y - y, o.x - x), by, src);
      for (const s of MAP.barrels) if (!s.gone && rectDist(x, y, s) < R * 0.75) this.blowBarrel(s, by);
      for (const s of MAP.junk) if (!s.gone && rectDist(x, y, s) < R * 0.8) this.hitJunk(s, 99);
      const tr = this.truck;
      if (tr && !tr.parked && truckDist(tr, x, y) < R * 0.7) this.damageTruck(Math.round(25 * (1 - truckDist(tr, x, y) / R)));
      for (const c of MAP.cars) if (rectDist(x, y, c) < R) this.carAlarm(c);
      for (const s of MAP.doors) if ((s.st === 1 || s.st === 2) && rectDist(x, y, s) < R * 0.5) { s.st = 3; this.emit({ t: 'door', i: s.id, st: 3, x: s.x + s.w / 2, y: s.y + s.h / 2 }); }
    }

    blowBarrel(s, by) {
      if (s.gone) return;
      s.gone = true;
      const cx = s.x + s.w / 2, cy = s.y + s.h / 2, P = s.big ? WORLD.PUMP : WORLD.BARREL;
      if (s.big) this.fires.push({ x: cx, y: cy });
      this.blast(cx, cy, P.r, P.p, P.z, by, s.big ? 2 : 1);
    }

    carAlarm(c) {
      if (!this.has(FLAGS.ALARMS) || c.burning || c.alarmed) return;
      c.alarmed = 1; c.alarmT = WORLD.ALARM_T; c.pulse = 0;
      this.emit({ t: 'alarm', i: c.id, x: c.x + c.w / 2, y: c.y + c.h / 2 });
    }

    // alarms, fires, the helicopter, lightning
    stepWorld(dt, d) {
      for (const c of MAP.cars) {
        if (!(c.alarmT > 0)) continue;
        c.alarmT -= dt; c.pulse -= dt;
        if (c.pulse <= 0) { c.pulse = 1; this.noise(c.x + c.w / 2, c.y + c.h / 2, WORLD.ALARM_R, 6); }
      }
      this.fireT -= dt;
      if (this.fireT <= 0 && this.fires.length) {
        this.fireT = 0.5;
        for (const f of this.fires) {
          for (const p of this.players.values()) if (standing(p) && Math.hypot(p.x - f.x, p.y - f.y) < WORLD.FIRE_R + C.PR) this.hurtPlayer(p, 8, d, 'fire');
          for (const z of this.zombies.filter((o) => Math.hypot(o.x - f.x, o.y - f.y) < WORLD.FIRE_R + o.r)) this.damageZombie(z, 1, 0, 0, 'fire');
        }
      }
      if (this.has(FLAGS.HELI) && !this.over && this.stage === 0) this.stepHeli(dt);
      if (this.map.weather === 'storm') {
        this.lightningT -= dt;
        if (this.lightningT <= 0) { this.lightningT = 8 + this.rnd() * 14; this.emit({ t: 'lightning' }); }
      }
    }

    // a helicopter crosses the city; its searchlight sweeps the streets and every zombie below follows it
    stepHeli(dt) {
      if (!this.heli) {
        this.heliT -= dt;
        if (this.heliT > 0) return;
        this.heliT = WORLD.HELI_EVERY[0] + this.rnd() * (WORLD.HELI_EVERY[1] - WORLD.HELI_EVERY[0]);
        const alive = [...this.players.values()].filter(standing);
        const t = alive.length ? alive[Math.floor(this.rnd() * alive.length)] : { x: C.W / 2, y: C.H / 2 };
        const a = this.rnd() * Math.PI * 2, off = (this.rnd() - 0.5) * 600;
        const ca = Math.cos(a), sa = Math.sin(a);
        this.heli = { x: t.x - ca * 3600 - sa * off, y: t.y - sa * 3600 + ca * off, vx: ca * WORLD.HELI_SPEED, vy: sa * WORLD.HELI_SPEED, life: 7200 / WORLD.HELI_SPEED, ph: this.rnd() * 6, bx: 0, by: 0, noiseT: 0 };
        this.emit({ t: 'heli' });
      }
      const h = this.heli;
      h.x += h.vx * dt; h.y += h.vy * dt; h.life -= dt; h.ph += dt * 0.9;
      h.bx = h.x + Math.cos(h.ph) * 190; h.by = h.y + Math.sin(h.ph * 1.3) * 190;
      h.noiseT -= dt;
      if (h.noiseT <= 0 && h.x > -300 && h.y > -300 && h.x < C.W + 300 && h.y < C.H + 300) { h.noiseT = 0.6; this.noise(h.bx, h.by, WORLD.HELI_NOISE, 3); }
      if (h.life <= 0) this.heli = null;
    }

    // src: z0…z6 (zombie kind, melee), spit, bloater, barrel, pump, fire
    hurtPlayer(p, dmg, d, src) {
      if (!standing(p) || p.inv > 0 || dmg <= 0) return;
      if (p.traitor) return this.hurtTraitor(p, dmg, src);
      if (p.seat === 0 || p.seat === 1) dmg = Math.max(1, Math.round(dmg * 0.6)); // the cab protects
      const hp0 = p.hp;
      p.hp -= dmg;
      p.lastHit = src || '?';
      this.emit({ t: 'phurt', id: p.id, x: p.x, y: p.y });
      this.track({ t: 'pdmg', id: p.id, s: src || '?', n: Math.min(dmg, hp0) });
      if (p.hp <= 0) { // down, not out: a teammate can still pull you back up
        p.hp = 0; p.down = true; p.bleedT = this.lv.bleed; p.revP = 0; p.reloadT = 0;
        p.useTgt = null; p.useP = 0;
        p.combo = 0; p.comboT = 0;
        this.dropCarry(p);
        this.emit({ t: 'pdown', id: p.id, x: p.x, y: p.y, s: p.lastHit });
      }
    }

    // acid globs from spitters: fly straight, burst on players, walls or after their range
    stepSpits(dt, d) {
      const out = [];
      for (const s of this.spits) {
        s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
        let hit = null;
        for (const p of this.players.values()) {
          if (standing(p) && !p.traitor && Math.hypot(p.x - s.x, p.y - s.y) < C.PR + (s.big ? 12 : 7)) { hit = p; break; }
        }
        if (hit) { this.hurtPlayer(hit, Math.round((s.dmg || Z.SPIT_DMG) * d.dmg), d, s.big ? 'z7' : 'spit'); this.emit({ t: 'acid', x: Math.round(s.x), y: Math.round(s.y), p: 1 }); continue; }
        if (s.life <= 0 || pointBlocked(s.x, s.y, 3)) { this.emit({ t: 'acid', x: Math.round(s.x), y: Math.round(s.y) }); continue; }
        out.push(s);
      }
      this.spits = out;
    }

    stepZombies(dt, d) {
      const players = [...this.players.values()].filter((p) => standing(p) && !p.traitor);
      const sight = C.Z_SIGHT * d.sight * (this.map.weather === 'fog' ? 0.75 : 1); // fog hides you
      for (const z of [...this.zombies]) {
        if (z.hp <= 0) continue; // burst by a chain explosion this tick
        if (z.boss) { this.stepBoss(z, dt, d, players); continue; }
        const K = KINDS[z.kind];
        z.atkCd -= dt; z.abilityCd -= dt; z.rage -= dt;
        // ---- perception (crawlers lie low: they barely see, but hear and feel you up close)
        const zs = sight * (K.sight || 1);
        let best = null, bd = 1e9;
        for (const p of players) {
          const dist = Math.hypot(p.x - z.x, p.y - z.y);
          if (dist > Math.max(C.Z_LIGHT, zs * 1.6)) continue;
          let seen = dist < C.Z_HEAR * (K.still ? 1.5 : 1);
          if (!seen) {
            const chasingThis = z.state === 1 && z.target === p.id;
            const range = chasingThis || d.horde ? Math.max(sight, zs * 1.6) : zs;
            const lit = !K.still && dist < C.Z_LIGHT && Math.abs(angDiff(Math.atan2(z.y - p.y, z.x - p.x), p.a)) < 0.42;
            if ((dist < range || lit) && lineOfSight(z.x, z.y, p.x, p.y)) seen = true;
          }
          if (seen && dist < bd) { bd = dist; best = p; }
        }
        if (best) {
          if (z.state !== 1) {
            this.emit({ t: 'alert', id: z.id, x: z.x, y: z.y, k: z.kind });
            if (z.kind === 6 && z.abilityCd <= 0 && z.act === ACT.NONE) { z.act = ACT.SCREAM; z.actT = Z.SCREAM_T; }
          }
          z.state = 1; z.target = best.id; z.lx = best.x; z.ly = best.y;
        } else if (z.state === 1) {
          z.state = 2; z.searchT = C.Z_FORGET; // run to last known position
          if (d.horde && players.length) { const p = players[Math.floor(this.rnd() * players.length)]; z.lx = p.x; z.ly = p.y; z.searchT = 30; }
        }

        // ---- movement goal
        let tx = z.x, ty = z.y, spd = 0;
        z.navDoor = null;
        if (z.state === 1) { tx = z.lx; ty = z.ly; spd = C.Z_CHASE; [tx, ty] = this.nav(z, tx, ty, dt); }
        else if (z.state === 2) {
          tx = z.lx; ty = z.ly; spd = C.Z_SEARCH; z.searchT -= dt;
          if (z.hunt) { // sent by the director: tracks its player and closes in fast
            const h = this.players.get(z.hunt);
            if (!h || !standing(h)) z.hunt = 0;
            else { tx = z.lx = h.x; ty = z.ly = h.y; z.searchT = Math.max(z.searchT, 3); spd = C.Z_CHASE * 0.92; }
          }
          if (z.searchT <= 0 || Math.hypot(tx - z.x, ty - z.y) < 24) { z.state = 0; z.wanderT = 1 + this.rnd() * 2; }
          else [tx, ty] = this.nav(z, tx, ty, dt);
        } else {
          z.wanderT -= dt;
          if (z.wanderT <= 0) {
            z.wanderT = 2 + this.rnd() * 4;
            if (this.rnd() < 0.35 || K.still) { z.wx = 0; z.wy = 0; }
            else { const a = this.rnd() * Math.PI * 2; z.wx = Math.cos(a); z.wy = Math.sin(a); }
          }
          tx = z.x + z.wx * 50; ty = z.y + z.wy * 50; spd = z.wx || z.wy ? C.Z_WANDER : 0;
        }
        spd *= z.speedMul * (z.state === 0 ? 1 : d.speed) * (z.rage > 0 ? Z.RAGE : 1);
        let flee = false;

        // ---- special abilities (each has a telegraph the clients animate via z.act)
        if (z.act !== ACT.NONE) {
          z.actT -= dt; spd = 0;
          if (best) z.a += angDiff(Math.atan2(best.y - z.y, best.x - z.x), z.a) * Math.min(1, dt * 10);
          if (z.actT <= 0) {
            const act = z.act;
            z.act = ACT.NONE;
            if (act === ACT.SPIT) {
              z.abilityCd = Z.SPIT_CD * (0.8 + this.rnd() * 0.4);
              const tgt = best || this.players.get(z.target);
              if (tgt && standing(tgt)) {
                // lead the target a little, but keep it dodgeable
                const ta = Math.atan2(tgt.y - z.y, tgt.x - z.x) + (this.rnd() - 0.5) * 0.12;
                const sx = z.x + Math.cos(ta) * (z.r + 4), sy = z.y + Math.sin(ta) * (z.r + 4);
                this.spits.push({ id: this.nextId++, x: sx, y: sy, vx: Math.cos(ta) * Z.SPIT_SPEED, vy: Math.sin(ta) * Z.SPIT_SPEED, life: Z.SPIT_LIFE });
                this.emit({ t: 'spit', id: z.id, x: Math.round(sx), y: Math.round(sy), a: Math.round(ta * 100) / 100 });
              }
            } else if (act === ACT.FUSE) {
              z.hp = 0;
              this.zombies.splice(this.zombies.indexOf(z), 1);
              this.emit({ t: 'zdie', id: z.id, x: z.x, y: z.y, a: z.a, by: 0, k: z.kind, s: 'fuse' });
              this.explode(z, 0);
              continue;
            } else if (act === ACT.SCREAM) {
              z.abilityCd = Z.SCREAM_CD;
              this.emit({ t: 'scream', id: z.id, x: Math.round(z.x), y: Math.round(z.y) });
              for (const o of this.zombies) {
                if (o === z || Math.hypot(o.x - z.x, o.y - z.y) > Z.SCREAM_R) continue;
                o.rage = Z.RAGE_T;
                if (o.state !== 1) { o.state = 2; o.lx = z.lx; o.ly = z.ly; o.searchT = 12; }
              }
            }
          }
        } else if (z.state === 1 && best) {
          if (z.kind === 4 && z.abilityCd <= 0 && bd < Z.SPIT_RANGE && bd > 70 && lineOfSight(z.x, z.y, best.x, best.y)) { z.act = ACT.SPIT; z.actT = Z.SPIT_WIND; spd = 0; }
          else if (z.kind === 4 && bd < Z.SPIT_RANGE * 0.8 && bd > 90) spd *= 0.25; // hangs back between spits
          else if (z.kind === 5 && bd < Z.FUSE_DIST + z.r) { z.act = ACT.FUSE; z.actT = Z.FUSE; spd = 0; this.emit({ t: 'fuse', id: z.id }); }
          else if (z.kind === 6 && bd < Z.SCREAMER_KEEP) { flee = true; spd = C.Z_SEARCH * z.speedMul; }
        }

        // ---- a closed door in the way: bash it in
        if (z.navDoor && (z.navDoor.st === 1 || z.navDoor.st === 2) && rectDist(z.x, z.y, z.navDoor) < z.r + 10) {
          const door = z.navDoor;
          door.hp -= WORLD.BASH[z.kind] * dt;
          z.a += angDiff(Math.atan2(door.y + door.h / 2 - z.y, door.x + door.w / 2 - z.x), z.a) * Math.min(1, dt * 8);
          if (z.atkCd <= 0) { z.atkCd = C.Z_ATK_CD; this.emit({ t: 'zatk', id: z.id, k: z.kind }); }
          if (this.time - (door.bashT || -9) > 0.45) { door.bashT = this.time; this.emit({ t: 'bash', i: door.id, x: door.x + door.w / 2, y: door.y + door.h / 2, st: door.st }); }
          if (door.hp <= 0) { door.st = 3; this.emit({ t: 'door', i: door.id, st: 3, x: door.x + door.w / 2, y: door.y + door.h / 2 }); }
          spd = 0;
        }

        if (spd > 0) {
          let a = flee ? Math.atan2(z.y - ty, z.x - tx) : Math.atan2(ty - z.y, tx - z.x);
          // simple obstacle avoidance: probe ahead, swing around blockers
          const probe = 30 + z.r;
          if (pointBlocked(z.x + Math.cos(a) * probe, z.y + Math.sin(a) * probe, z.r - 4)) {
            let found = false;
            for (const off of [0.5, 1.0, 1.5, 2.0]) {
              for (const sgn of [z.side, -z.side]) {
                const na = a + off * sgn;
                if (!pointBlocked(z.x + Math.cos(na) * probe, z.y + Math.sin(na) * probe, z.r - 4)) { a = na; z.side = sgn; found = true; break; }
              }
              if (found) break;
            }
            if (!found && z.state === 0) z.wanderT = 0;
          }
          z.x += Math.cos(a) * spd * dt;
          z.y += Math.sin(a) * spd * dt;
          z.a += angDiff(flee ? a + Math.PI : a, z.a) * Math.min(1, dt * 8);
        }

        // ---- attack
        if (z.state === 1 && best && z.act === ACT.NONE && K.dmg > 0 && bd < C.PR + z.r + 8 && z.atkCd <= 0) {
          z.atkCd = C.Z_ATK_CD;
          this.emit({ t: 'zatk', id: z.id, k: z.kind });
          this.hurtPlayer(best, Math.round(K.dmg * d.dmg), d, 'z' + z.kind);
        }
      }
      // separation (no zombie stacking) + walls
      for (let i = 0; i < this.zombies.length; i++) {
        const a = this.zombies[i];
        for (let j = i + 1; j < this.zombies.length; j++) {
          const b = this.zombies[j];
          const dx = b.x - a.x, dy = b.y - a.y, min = a.r + b.r;
          if (dx > min || dx < -min || dy > min || dy < -min) continue;
          const dd = Math.hypot(dx, dy);
          if (dd < min && dd > 0.01) {
            const wa = b.r / min, wb = a.r / min, push = min - dd; // bigger ones get pushed less
            a.x -= (dx / dd) * push * wa; a.y -= (dy / dd) * push * wa; b.x += (dx / dd) * push * wb; b.y += (dy / dd) * push * wb;
          }
        }
        // don't overlap players (zombies get pushed, players stay deterministic)
        for (const p of players) {
          const dx = a.x - p.x, dy = a.y - p.y, dd = Math.hypot(dx, dy), min = a.r + C.PR;
          if (dd < min && dd > 0.01) { a.x += (dx / dd) * (min - dd); a.y += (dy / dd) * (min - dd); }
        }
        collideCircle(a, a.r);
      }
    }

    // route through a door when the zombie and its goal are on different sides of a wall
    nav(z, tx, ty, dt) {
      if (!MAP.interiors.length) return [tx, ty];
      if (z.via) {
        z.viaT -= dt;
        if (z.viaT <= 0 || Math.hypot(z.via.x - z.x, z.via.y - z.y) < 22) z.via = null;
        else { z.navDoor = z.via.door; return [z.via.x, z.via.y]; }
      }
      const zi = interiorAt(z.x, z.y), ti = interiorAt(tx, ty);
      if (zi === ti) return [tx, ty];
      const leaving = !!zi, it = zi || ti;
      let best = null, bd = 1e9;
      for (const e of it.entrances) {
        const d = leaving ? Math.hypot(e.ix - z.x, e.iy - z.y) + Math.hypot(tx - e.ox, ty - e.oy) : Math.hypot(e.ox - z.x, e.oy - z.y) + Math.hypot(tx - e.ix, ty - e.iy);
        if (d < bd) { bd = d; best = e; }
      }
      const [ax, ay, bx, by] = leaving ? [best.ix, best.iy, best.ox, best.oy] : [best.ox, best.oy, best.ix, best.iy];
      z.navDoor = best.door;
      if (Math.hypot(ax - z.x, ay - z.y) < 26) { z.via = { x: bx, y: by, door: best.door }; z.viaT = 4; return [bx, by]; }
      return [ax, ay];
    }

    // ================================================================ escape mode
    // E at the truck: carry a part → hold to install · truck runs → tap to get in (first one drives) ·
    // in a seat: tap = get out (truck must be slow) or take the wheel if the driver is down · hold while stalled = repair
    useTruck(p, use, dt) {
      const tr = this.truck;
      if (use && !p.useOn) {
        if (this.downedNear(p)) return false; // helping a mate comes first
        const set = (kind) => { p.useTgt = { kind }; p.useT = 0; p.useDone = kind === 'none'; return true; };
        if (p.seat != null) return set('seat');
        if (this.stage === 2 || truckDist(tr, p.x, p.y) > ESC.BOARD_R) return false;
        if (tr.stall) return set('repair');
        if (!tr.ready) {
          if (p.carry == null) { this.emit({ t: 'truck', id: p.id, need: tr.parts.join('') }); return set('none'); }
          return set('install');
        }
        if (Math.abs(tr.v) < ESC.BOARD_V) this.seatPlayer(p);
        return set('none');
      }
      const tg = p.useTgt;
      if (!tg || !(tg.kind === 'seat' || tg.kind === 'repair' || tg.kind === 'install' || tg.kind === 'none')) return false;
      if (use && !p.useDone) {
        p.useT += dt;
        if (tg.kind === 'install') {
          if (p.carry == null || truckDist(tr, p.x, p.y) > ESC.BOARD_R + 20) { p.useDone = true; return true; }
          p.useP = Math.min(1, p.useT / ESC.INSTALL_T);
          if (p.useT >= ESC.INSTALL_T) { this.installPart(p); p.useDone = true; }
        } else if (tr.stall && p.useT > WORLD.TAP) {
          if (tg.kind === 'repair' && truckDist(tr, p.x, p.y) > ESC.BOARD_R + 20) { p.useDone = true; return true; }
          tr.rep = (tr.rep || 0) + dt / ESC.REPAIR_T; // several hands work faster
          p.useP = Math.min(1, tr.rep);
          if (tr.rep >= 1) { tr.stall = false; tr.rep = 0; tr.hp = Math.round(ESC.HP * ESC.REPAIR_HP); this.emit({ t: 'repaired', id: p.id, x: Math.round(tr.x), y: Math.round(tr.y) }); this.gainXp(p, 2); p.useDone = true; }
        }
      } else if (!use && p.useOn && !p.useDone) {
        if (tg.kind === 'seat' && p.useT < WORLD.TAP) this.seatTap(p);
        p.useDone = true;
      }
      return true;
    }
    seatTap(p) {
      const tr = this.truck, drv = this.players.get(tr.seats[0]);
      if (p.seat !== 0 && (!drv || !standing(drv))) { // take the wheel; a downed driver slides over
        const mine = p.seat;
        tr.seats[mine] = drv ? drv.id : null; if (drv) drv.seat = mine;
        tr.seats[0] = p.id; p.seat = 0;
        this.placeSeats();
        this.emit({ t: 'board', id: p.id, s: 0 });
        return;
      }
      if (Math.abs(tr.v) > ESC.BOARD_V) { this.emit({ t: 'truck', id: p.id, fast: 1 }); return; }
      const i = p.seat;
      this.unseat(p);
      const sp = seatPos(tr, i), c = Math.cos(tr.a), sn = Math.sin(tr.a), side = SEATS[i][1] < 0 ? -1 : 1;
      p.x = sp.x - sn * side * 70; p.y = sp.y + c * side * 70;
      collideCircle(p, C.PR);
      this.emit({ t: 'leave', id: p.id });
    }
    seatPlayer(p) {
      const tr = this.truck;
      let i = tr.seats.indexOf(null);
      if (i < 0 || p.seat != null) return false;
      tr.seats[i] = p.id; p.seat = i; p.slow = 1;
      if (i === 0 && tr.parked) { tr.parked = false; if (tr.solid) tr.solid.gone = true; }
      this.placeSeats();
      this.emit({ t: 'board', id: p.id, s: i });
      return true;
    }
    unseat(p) {
      if (p.seat == null || !this.truck) { p.seat = null; return; }
      if (this.truck.seats[p.seat] === p.id) this.truck.seats[p.seat] = null;
      p.seat = null;
    }
    placeSeats() {
      const tr = this.truck;
      tr.seats.forEach((id, i) => {
        if (id == null) return;
        const p = this.players.get(id);
        if (!p || p.seat !== i) { tr.seats[i] = null; return; }
        const sp = seatPos(tr, i); p.x = sp.x; p.y = sp.y;
      });
    }
    dropCarry(p) {
      if (p.carry == null) return;
      const it = this.items.find((q) => q.by === p.id);
      if (it) { it.by = null; it.x = Math.round(p.x); it.y = Math.round(p.y); }
      this.emit({ t: 'drop', id: p.id, k: p.carry, x: Math.round(p.x), y: Math.round(p.y) });
      p.carry = null; p.slow = 1;
    }
    installPart(p) {
      const tr = this.truck, k = p.carry;
      tr.parts[k] = 1;
      this.items = this.items.filter((q) => q.by !== p.id);
      p.carry = null; p.slow = 1;
      this.emit({ t: 'install', id: p.id, k, x: Math.round(tr.x), y: Math.round(tr.y) });
      this.gainXp(p, 3);
      if (tr.parts.every(Boolean)) { tr.ready = true; this.emit({ t: 'truckready', x: Math.round(tr.x), y: Math.round(tr.y) }); this.noise(tr.x, tr.y, 900, 8); }
    }
    damageTruck(n) {
      const tr = this.truck;
      if (!tr || tr.parked || tr.stall || n <= 0) return;
      tr.hp -= n;
      this.emit({ t: 'thit', n: Math.round(n), x: Math.round(tr.x), y: Math.round(tr.y) });
      if (tr.hp <= 0) { tr.hp = 0; tr.stall = true; tr.rep = 0; tr.v *= 0.3; this.emit({ t: 'stall', x: Math.round(tr.x), y: Math.round(tr.y) }); }
    }
    hitJunk(s, dmg) {
      if (s.gone) return;
      s.hp -= dmg;
      if (s.hp > 0) return;
      s.gone = true;
      this.emit({ t: 'junk', i: s.id, x: Math.round(s.x + s.w / 2), y: Math.round(s.y + s.h / 2) });
    }
    build(b, p) {
      b.built = 1; b.by = p.id;
      if (b.s) b.s.gone = false;
      this.emit({ t: 'built', i: b.id, k: b.kind, id: p.id, x: b.x, y: b.y });
      this.gainXp(p, 2);
    }

    // the pickup: arcade steering towards the stick (pull back to reverse), crashes, roadkill
    stepTruck(dt) {
      const tr = this.truck;
      if (tr.parked || !tr.ready) { this.placeSeats(); return; }
      const drv = this.players.get(tr.seats[0]);
      const ok = drv && standing(drv) && !tr.stall;
      const mx = ok ? drv.last.mx : 0, my = ok ? drv.last.my : 0, m = Math.min(1, Math.hypot(mx, my));
      let target = 0, steer = 0;
      if (m > 0.2) {
        const want = Math.atan2(my, mx), diff = angDiff(want, tr.a);
        if (Math.abs(diff) < 1.95 || tr.v > 120) { target = ESC.SPEED * m; steer = clamp(diff * 2, -1, 1); }
        else { target = -ESC.REVERSE * m; steer = -clamp(angDiff(want, tr.a + Math.PI) * 2, -1, 1); }
      }
      const rate = !ok || m <= 0.2 ? ESC.COAST : Math.sign(target) !== Math.sign(tr.v) && Math.abs(tr.v) > 5 ? ESC.BRAKE : ESC.ACCEL;
      tr.v += clamp(target - tr.v, -rate * dt, rate * dt);
      tr.a += steer * ESC.TURN * dt * clamp(tr.v / 150, -1, 1);
      const c = Math.cos(tr.a), sn = Math.sin(tr.a);
      tr.x += c * tr.v * dt; tr.y += sn * tr.v * dt;
      // body vs world: three circles along the truck
      const hits = [];
      let px = 0, py = 0;
      for (const u of [-62, 0, 62]) {
        const e = { x: tr.x + c * u, y: tr.y + sn * u }, ox = e.x, oy = e.y;
        collideCircle(e, 46, hits);
        tr.x += e.x - ox; tr.y += e.y - oy; px += e.x - ox; py += e.y - oy;
      }
      tr.crashT -= dt;
      const push = Math.hypot(px, py);
      if (push > 0.5) {
        const head = -(px * c + py * sn) * Math.sign(tr.v || 1) / push, speed = Math.abs(tr.v);
        for (const s of hits) {
          if (s.kind === 'junk') this.hitJunk(s, speed > 150 ? Math.round(speed / 60) : 6 * dt); // ram it, or shove it slowly
          else if (s.kind === 'xbarrel' && speed > 120) this.blowBarrel(s, drv ? drv.id : 0); // ramming through costs the truck
        }
        if (head > 0.55) {
          if (speed > ESC.CRASH_V && tr.crashT <= 0) { tr.crashT = 0.5; this.damageTruck(Math.round((speed - 200) * 0.08)); this.emit({ t: 'crash', x: Math.round(tr.x + c * 90), y: Math.round(tr.y + sn * 90), v: Math.round(speed) }); }
          tr.v *= speed > ESC.CRASH_V ? -0.2 : 0.5;
        } else tr.v *= 0.985;
      }
      // the dead: run them over, brutes stop you cold, slow pushes shove them aside
      const speed = Math.abs(tr.v), dir = tr.v >= 0 ? tr.a : tr.a + Math.PI;
      for (const z of [...this.zombies]) {
        if (z.hp <= 0) continue;
        const dd = truckDist(tr, z.x, z.y);
        if (dd >= z.r) continue;
        if (speed > ESC.RUNOVER_V) {
          const side = angDiff(Math.atan2(z.y - tr.y, z.x - tr.x), dir) > 0 ? 1 : -1;
          if (z.kind === 2) {
            tr.v *= 0.15; this.damageTruck(14);
            this.emit({ t: 'crash', x: Math.round(z.x), y: Math.round(z.y), v: Math.round(speed), z: 1 });
            this.damageZombie(z, 4, dir, drv ? drv.id : 0, 'truck');
          } else {
            this.emit({ t: 'runover', x: Math.round(z.x), y: Math.round(z.y), id: drv ? drv.id : 0 });
            this.damageZombie(z, 8, dir + side * 0.6, drv ? drv.id : 0, 'truck');
            tr.v *= ESC.RUNOVER_SLOW;
          }
          if (z.hp > 0) { const a = Math.atan2(z.y - tr.y, z.x - tr.x); z.x += Math.cos(a) * (z.r - dd + 2); z.y += Math.sin(a) * (z.r - dd + 2); }
        } else {
          const a = Math.atan2(z.y - tr.y, z.x - tr.x); z.x += Math.cos(a) * (z.r - dd + 1); z.y += Math.sin(a) * (z.r - dd + 1);
        }
      }
      for (const p of this.players.values()) {
        if (p.dead || p.seat != null) continue;
        const dd = truckDist(tr, p.x, p.y);
        if (dd < C.PR) { const a = Math.atan2(p.y - tr.y, p.x - tr.x); p.x += Math.cos(a) * (C.PR - dd + 1); p.y += Math.sin(a) * (C.PR - dd + 1); collideCircle(p, C.PR); }
      }
      // the engine draws them in
      tr.noiseT = (tr.noiseT || 0) - dt;
      if (tr.noiseT <= 0 && !tr.stall) { tr.noiseT = 1; this.noise(tr.x, tr.y, 450 + speed, 4); }
      this.placeSeats();
    }

    stepEscape(dt, d) {
      const tr = this.truck, ex = this.map.exit;
      const inExit = ex && tr.x > ex.x && tr.x < ex.x + ex.w + 100 && tr.y > ex.y - 60 && tr.y < ex.y + ex.h + 60;
      if (this.stage === 0) { if (tr.ready && !tr.parked && inExit) this.setStage(1); return; }
      if (this.stage === 1) {
        for (let i = this.packs.length - 1; i >= 0; i--) {
          const pk = this.packs[i];
          if (Math.hypot(pk.x - tr.x, pk.y - tr.y) > 1400) continue;
          this.packs.splice(i, 1);
          // most of the pack breaks out of the ditches on both sides and rushes the truck – the riders have to
          // shoot them off the flanks; only a few stand on the road to be run over
          const ux = pk.ux || 1, uy = pk.uy || 0, nx = -uy, ny = ux;
          for (let k = 0, n = Math.round(pk.n * this.crowd()); k < n; k++) {
            let x = 0, y = 0, flank = false;
            if (this.rnd() < ESC.FLANK) { // a free spot beside the road (houses, trees and wrecks in the way: try again)
              for (let t = 0; t < 6 && !flank; t++) {
                const side = this.rnd() < 0.5 ? -1 : 1, v = side * (ESC.FLANK_IN + this.rnd() * ESC.FLANK_OUT), u = -150 + this.rnd() * 650;
                x = pk.x + ux * u + nx * v; y = pk.y + uy * u + ny * v;
                flank = !pointBlocked(x, y, 16);
              }
            }
            if (!flank) { const a = this.rnd() * Math.PI * 2, r = 40 + this.rnd() * 170; x = pk.x + Math.cos(a) * r; y = pk.y + Math.sin(a) * r; }
            if (pointBlocked(x, y, 16)) continue;
            const q = this.rnd(), P = pk.p;
            const kind = q < 0.15 ? (flank ? 0 : 3) : P > 0.2 && q < 0.27 ? 4 : P > 0.3 && q < 0.45 ? 1 : P > 0.5 && q < 0.53 ? 2 : P > 0.45 && q < 0.61 ? 5 : 0;
            const z = this.spawnZombie(x, y, kind, d);
            if (flank && z) { z.state = 2; z.lx = tr.x; z.ly = tr.y; z.searchT = 30; }
          }
        }
        // forget the dead left far behind
        this.zombies = this.zombies.filter((z) => Math.hypot(z.x - tr.x, z.y - tr.y) < 2600 || [...this.players.values()].some((p) => !p.dead && Math.hypot(z.x - p.x, z.y - p.y) < 2000));
        if (inExit) this.setStage(2);
        return;
      }
      // stage 2: build → last wave → helicopter → everyone on the pad
      const b = this.base;
      b.t += dt;
      if (b.phase === 0 && b.t >= ESC.PREP) { b.phase = 1; b.t = 0; this.emit({ t: 'final' }); }
      else if (b.phase === 1 && b.t >= ESC.FINAL) {
        b.phase = 2; b.t = 0;
        const pad = this.map.pad;
        this.heli = { x: C.W + 300, y: pad.y - 900, sx: C.W + 300, sy: pad.y - 900, bx: pad.x, by: pad.y, evac: 1 };
        this.emit({ t: 'heli2' });
      } else if (b.phase === 2) {
        const h = this.heli, pad = this.map.pad, f = Math.min(1, b.t / ESC.LAND_T), e = 1 - Math.pow(1 - f, 3);
        h.x = h.sx + (pad.x - h.sx) * e; h.y = h.sy + (pad.y - h.sy) * e; h.bx = pad.x; h.by = pad.y;
        if (f >= 1) { b.phase = 3; b.t = 0; this.emit({ t: 'landed', x: pad.x, y: pad.y }); }
        this.noise(h.x, h.y, 500, 3);
      } else if (b.phase === 3) {
        const pad = this.map.pad, up = [...this.players.values()].filter(standing);
        if (up.length && up.every((p) => Math.hypot(p.x - pad.x, p.y - pad.y) < pad.r)) {
          // everyone climbs in, the helicopter lifts off and flies out east
          b.phase = 4; b.t = 0;
          for (const p of up) { p.evac = true; p.x = pad.x; p.y = pad.y; p.useP = 0; }
          this.emit({ t: 'liftoff', x: pad.x, y: pad.y });
        }
      } else if (b.phase === 4) {
        const h = this.heli, pad = this.map.pad, f = Math.min(1, b.t / ESC.LIFT_T);
        h.alt = Math.min(1, f * 1.6); // climbs first, then flies away
        const e = Math.max(0, f - 0.25) / 0.75;
        h.x = pad.x + e * e * 1400; h.y = pad.y - e * e * 500; h.bx = h.x; h.by = h.y;
        for (const p of this.players.values()) if (p.evac) { p.x = h.x; p.y = h.y; }
        this.noise(h.x, h.y, 500, 3);
        if (f >= 1) this.gameOver(true);
      }
      // auto-guns: whoever built one gets the kills
      for (const bd of this.map.builds) {
        if (bd.kind !== 'mg' || !bd.built) continue;
        bd.cd = (bd.cd || 0) - dt;
        if (bd.cd > 0) continue;
        let best = null, bdist = ESC.MG_R;
        for (const z of this.zombies) { const dd = Math.hypot(z.x - bd.x, z.y - bd.y); if (dd < bdist && lineOfSight(bd.x, bd.y, z.x, z.y)) { bdist = dd; best = z; } }
        if (!best) continue;
        bd.cd = ESC.MG_CD;
        const a = Math.atan2(best.y - bd.y, best.x - bd.x) + (this.rnd() - 0.5) * 0.08;
        const mx = bd.x + Math.cos(a) * 22, my = bd.y + Math.sin(a) * 22;
        this.bullets.push({ id: this.nextId++, x: mx, y: my, vx: Math.cos(a) * C.BULLET_SPEED, vy: Math.sin(a) * C.BULLET_SPEED, life: C.BULLET_LIFE, owner: bd.by, dmg: 1, src: 'mg' });
        this.emit({ t: 'shot', id: 'mg' + bd.id, x: Math.round(mx), y: Math.round(my), a: Math.round(a * 100) / 100 });
        bd.a = a;
      }
    }

    spawnRoad(dt, d) {
      this.spawnT -= dt;
      if (this.spawnT > 0 || this.zombies.length >= d.target) return;
      this.spawnT = d.spawnEvery * (1 + this.rnd());
      const tr = this.truck, cands = MAP.zombieSpawns.filter((q) => { const dd = Math.hypot(q.x - tr.x, q.y - tr.y); return dd > 550 && dd < 1100; });
      if (!cands.length) return;
      const q = cands[Math.floor(this.rnd() * cands.length)];
      const z = this.spawnZombie(q.x, q.y, this.rnd() < 0.45 ? 1 : pickKind(d, this.rnd()), d);
      z.state = 2; z.lx = tr.x; z.ly = tr.y; z.searchT = 30;
    }

    // leave the city / the highway: a new map, everybody comes along
    setStage(n) {
      this.stage = n; this.stageT = 0;
      this.map = buildMap(this.seed, this.flags, n); MAP = this.map;
      this.zombies = []; this.bullets = []; this.spits = []; this.pickups = []; this.fires = []; this.items = []; this.heli = null; this.crates = [];
      this.medLeft = -1; this.horde = false;
      const tr = this.truck, all = [...this.players.values()];
      if (n === 1) {
        const st = this.map.start;
        Object.assign(tr, { x: st.x, y: st.y, a: st.a, v: 0, parked: false, solid: null, stall: false });
        this.packs = this.map.packs.map((q) => Object.assign({}, q));
        for (const p of all) if (!p.dead && p.seat == null) { this.dropCarry(p); this.seatPlayer(p); }
      } else {
        const t0 = this.map.truck;
        Object.assign(tr, { x: t0.x, y: t0.y, a: t0.a, v: 0, parked: true, solid: t0.solid, stall: false });
        tr.seats = SEATS.map(() => null);
        all.forEach((p, i) => { p.seat = null; const sp = this.map.playerSpawns[i % this.map.playerSpawns.length]; p.x = sp.x; p.y = sp.y; });
        this.base = { phase: 0, t: 0 };
        this.spawnT = 6;
      }
      this.placeSeats();
      this.emit({ t: 'stage', n });
    }

    // ================================================================ level 3: the nest
    // after the vote: crash landing in the middle of the hive. Everyone back up, the imposter turns
    startNest(caught) {
      this.post = null; this.over = false; this.won = false;
      this.stage = 3; this.stageT = 0;
      this.map = buildMap(this.seed, this.flags, 3); MAP = this.map;
      this.zombies = []; this.bullets = []; this.spits = []; this.pickups = []; this.fires = []; this.items = []; this.crates = []; this.packs = [];
      this.heli = null; this.truck = null; this.base = null; this.medLeft = -1; this.horde = false; this.spawnT = 2.5; this.lifeT = WORLD.LIFE_EVERY;
      const imp = this.imposter != null ? this.players.get(this.imposter) : null;
      this.traitor = imp ? imp.id : null;
      let i = 0;
      for (const p of this.players.values()) {
        Object.assign(p, { evac: false, dead: false, down: false, bleedT: 0, revP: 0, seat: null, carry: null, slow: 1, reloadT: 0, useP: 0, useTgt: null, useOn: false, offer: null, pendLv: 0, inv: 3, combo: 0, comboT: 0 });
        p.lives = Math.max(1, Math.min(this.lv.livesMax, p.lives + 1));
        if (p === imp) {
          Object.assign(p, { traitor: true, maxHp: caught ? NEST.T_HP_CAUGHT : NEST.T_HP, spd: NEST.T_SPEED, weapon: -1, wpn: -1, wpnT: 0, clawCd: 0, callCd: 5, lives: 99, regenAcc: 0, caught: caught ? 1 : 0 });
          p.hp = p.maxHp;
          this.placeTraitor(p);
        } else {
          p.hp = p.maxHp; p.ammo = p.mag;
          const sp = this.map.playerSpawns[i++ % this.map.playerSpawns.length];
          p.x = sp.x; p.y = sp.y; p.a = -Math.PI / 2;
        }
      }
      this.nest = { phase: 0, t: 0, lootT: 2, wipeT: 0, endT: 0, killer: 0 };
      // a welcome present: a gun for everyone to start the frenzy with
      for (const p of this.players.values()) if (!p.traitor) this.lootDrop(p);
      this.emit({ t: 'stage', n: 3, tr: this.traitor || 0, ca: caught ? 1 : 0 });
    }
    placeTraitor(p) {
      const N = this.map.nest;
      for (let k = 0; k < 20; k++) {
        const x = N.x + (this.rnd() - 0.5) * 260, y = N.y + 120 + this.rnd() * 160;
        if (!pointBlocked(x, y, C.PR + 2)) { p.x = x; p.y = y; break; }
      }
      p.a = Math.PI / 2;
    }
    humans() { return [...this.players.values()].filter((p) => !p.traitor); }
    // a weapon crate drops from the sky near a survivor (or onto a given one)
    lootDrop(near) {
      const A = this.map.arena, hs = this.humans().filter(standing);
      const h = near || hs[Math.floor(this.rnd() * hs.length)];
      if (!h || this.crates.length >= 6) return null;
      for (let k = 0; k < 30; k++) {
        const a = this.rnd() * Math.PI * 2, r = near ? 70 + this.rnd() * 60 : 180 + this.rnd() * 320;
        const x = clamp(h.x + Math.cos(a) * r, A.x0 + 40, A.x1 - 40), y = clamp(h.y + Math.sin(a) * r, A.y0 + 40, A.y1 - 40);
        if (pointBlocked(x, y, 20) || this.crates.some((c) => Math.hypot(c.x - x, c.y - y) < 120)) continue;
        const c = { id: this.nextId++, x: Math.round(x), y: Math.round(y), w: Math.floor(this.rnd() * WEAPONS.length), pol: 0 };
        this.crates.push(c);
        this.emit({ t: 'loot', x: c.x, y: c.y });
        return c;
      }
      return null;
    }
    stepNest(dt, d) {
      const N = this.nest;
      N.t += dt;
      if (N.phase < 2 && (N.lootT -= dt) <= 0) { N.lootT = N.phase === 0 ? NEST.LOOT_EVERY : NEST.LOOT_BOSS; this.lootDrop(); }
      if (N.phase === 0 && N.t >= NEST.FRENZY) this.wakeMother(d);
      if (N.phase === 2) {
        // the mother is dead: her brood collapses, one after another
        if ((N.wipeT -= dt) <= 0 && this.zombies.length) {
          N.wipeT = 0.07;
          const b = this.map.nest;
          this.zombies.sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y));
          for (const z of this.zombies.slice(0, 2)) this.damageZombie(z, 999, 0, 0, 'wipe');
        }
        if ((N.endT -= dt) <= 0) this.gameOver(true);
      }
    }
    wakeMother(d) {
      const N = this.nest, nb = this.map.nest, n = Math.max(1, this.humans().length);
      N.phase = 1; N.t = 0; N.lootT = 4;
      const hp = Math.round(NEST.BOSS_HP * (1 + NEST.BOSS_PER * (n - 1)) * [0.6, 0.8, 1][this.level] * (1 + 0.03 * (this.lvl - 1)));
      const z = this.spawnZombie(nb.x, nb.y, 7, d);
      Object.assign(z, { hp, maxHp: hp, state: 1, a: Math.PI / 2 });
      z.boss = { ph: 1, mode: 'intro', t: 2.6, cd: 1.5, inv: 2.6, sum: 10, acc: 0, dir: 0, hit: null, vol: 0 };
      z.act = ACT.SCREAM;
      N.boss = z;
      this.slowT = 1.1;
      this.emit({ t: 'boss', id: z.id, x: Math.round(z.x), y: Math.round(z.y), hp });
    }
    spawnNest(dt, d) {
      const N = this.nest;
      if (N.phase === 2) return;
      this.spawnT -= dt;
      const n = this.humans().length, f = [0.6, 0.8, 1][this.level];
      const cap = N.phase === 0 ? Math.round((24 + 10 * n) * (0.7 + 0.3 * f)) : Math.round((8 + 3 * n) * f);
      if (this.spawnT > 0 || this.zombies.length >= cap) return;
      this.spawnT = N.phase === 0 ? 0.45 / (0.6 + 0.4 * f) : 2.4;
      const hs = this.humans().filter(standing);
      if (!hs.length) return;
      const g = this.map.gates[Math.floor(this.rnd() * this.map.gates.length)];
      const pts = this.map.zombieSpawns.filter((q) => q.gate === this.map.gates.indexOf(g));
      for (let k = 0, m = N.phase === 0 ? 2 + Math.floor(this.rnd() * 3) : 1 + Math.floor(this.rnd() * 2); k < m && pts.length; k++) {
        const q = pts[Math.floor(this.rnd() * pts.length)];
        const r = this.rnd();
        const kind = N.phase === 0 ? (r < 0.5 ? 0 : r < 0.82 ? 1 : r < 0.92 ? 5 : 2) : (r < 0.6 ? 1 : r < 0.85 ? 0 : 5);
        const z = this.spawnZombie(q.x + (this.rnd() - 0.5) * 30, q.y + (this.rnd() - 0.5) * 30, kind, d);
        const h = hs[Math.floor(this.rnd() * hs.length)];
        z.state = 2; z.hunt = h.id; z.lx = h.x; z.ly = h.y; z.searchT = 30;
      }
    }

    // ---- the mother: walks you down, slams the ground, spits acid fans, charges, screams for help
    stepBoss(z, dt, d, players) {
      const B = z.boss, K = KINDS[7];
      B.t -= dt; B.cd -= dt; B.sum -= dt; z.atkCd -= dt;
      if (B.inv > 0) B.inv -= dt;
      if (B.acc > 0) { this.emit({ t: 'bdmg', n: Math.round(B.acc * 10) / 10, x: Math.round(z.x), y: Math.round(z.y - z.r), s: B.mode === 'stun' ? 1 : 0 }); B.acc = 0; }
      let tgt = null, bd = 1e9;
      for (const p of players) { const dd = Math.hypot(p.x - z.x, p.y - z.y); if (dd < bd) { bd = dd; tgt = p; } }
      const turn = (a, k) => { z.a += angDiff(a, z.a) * Math.min(1, dt * k); };
      const ta = tgt ? Math.atan2(tgt.y - z.y, tgt.x - z.x) : z.a;
      const ph = B.ph, fast = 1 + 0.18 * (ph - 1);
      const go = (mode, t, act) => { B.mode = mode; B.t = t; z.act = act || ACT.NONE; };
      switch (B.mode) {
        case 'intro': case 'roar': case 'stun':
          if (B.t <= 0) { go('walk', 0); B.cd = B.mode === 'stun' ? 0.4 : 0.8; }
          if (B.mode !== 'stun') turn(ta, 3);
          break;
        case 'walk': {
          if (!tgt) break;
          turn(ta, 4);
          if (bd > z.r + C.PR + 4) {
            const spd = C.Z_CHASE * K.speed * fast * (0.85 + 0.15 * d.speed);
            z.x += Math.cos(z.a) * spd * dt; z.y += Math.sin(z.a) * spd * dt;
            collideCircle(z, z.r);
          }
          if (bd < z.r + C.PR + NEST.MELEE && z.atkCd <= 0) {
            z.atkCd = 1.2 / fast;
            this.emit({ t: 'zatk', id: z.id, k: 7 });
            this.hurtPlayer(tgt, Math.round(K.dmg * 0.6 * d.dmg), d, 'z7');
            this.knock(tgt, ta, 60);
          }
          if (B.cd > 0) break;
          const r = this.rnd(), los = lineOfSight(z.x, z.y, tgt.x, tgt.y);
          if (bd < NEST.SLAM_R * 0.7 && r < 0.55) go('slam', ph === 3 ? 0.7 : 0.95, ACT.SLAM);
          else if (B.sum <= 0 && r < 0.8) go('summon', 0.8, ACT.SCREAM);
          else if (bd > 280 && los && r < 0.62) { go('aim', ph === 3 ? 0.6 : 0.8, ACT.CHARGE); B.dir = ta; }
          else if (los) { go('spit', 0.55, ACT.SPIT); B.vol = ph === 3 ? 2 : 1; }
          else B.cd = 0.3;
          break;
        }
        case 'slam':
          if (B.t > 0) break;
          this.emit({ t: 'slam', id: z.id, x: Math.round(z.x), y: Math.round(z.y), r: NEST.SLAM_R });
          for (const p of players) {
            const dd = Math.hypot(p.x - z.x, p.y - z.y);
            if (dd > NEST.SLAM_R) continue;
            this.hurtPlayer(p, Math.round(NEST.SLAM_DMG * (1 - 0.5 * dd / NEST.SLAM_R) * d.dmg), d, 'z7');
            this.knock(p, Math.atan2(p.y - z.y, p.x - z.x), NEST.SLAM_KB * (1 - 0.4 * dd / NEST.SLAM_R));
          }
          for (const o of this.zombies) if (o !== z && Math.hypot(o.x - z.x, o.y - z.y) < NEST.SLAM_R * 0.6) this.damageZombie(o, 4, Math.atan2(o.y - z.y, o.x - z.x), 0, 'slam');
          for (const s of MAP.barrels) if (!s.gone && rectDist(z.x, z.y, s) < NEST.SLAM_R * 0.45) this.blowBarrel(s, 0);
          go('walk', 0); B.cd = NEST.CD[ph];
          break;
        case 'aim':
          if (B.t > 0.25 && tgt) B.dir += angDiff(ta, B.dir) * Math.min(1, dt * 6); // locks on, then commits
          z.a = B.dir;
          if (B.t <= 0) { go('dash', NEST.CHARGE_T, ACT.CHARGE); B.hit = []; this.emit({ t: 'charge', id: z.id, x: Math.round(z.x), y: Math.round(z.y), a: Math.round(B.dir * 100) / 100 }); }
          break;
        case 'dash': {
          const v = NEST.CHARGE_V * (0.9 + 0.1 * fast), ox = z.x, oy = z.y;
          z.x += Math.cos(B.dir) * v * dt; z.y += Math.sin(B.dir) * v * dt;
          collideCircle(z, z.r);
          for (const p of players) {
            if (B.hit.includes(p.id) || Math.hypot(p.x - z.x, p.y - z.y) > z.r + C.PR + 6) continue;
            B.hit.push(p.id);
            this.hurtPlayer(p, Math.round(NEST.CHARGE_DMG * d.dmg), d, 'z7');
            const side = angDiff(Math.atan2(p.y - z.y, p.x - z.x), B.dir) > 0 ? 1 : -1;
            this.knock(p, B.dir + side * 1.2, 120);
          }
          for (const o of this.zombies) if (o !== z && Math.hypot(o.x - z.x, o.y - z.y) < z.r + o.r) this.damageZombie(o, 6, B.dir, 0, 'charge');
          for (const s of MAP.barrels) if (!s.gone && rectDist(z.x, z.y, s) < z.r + 4) this.blowBarrel(s, 0);
          // ran into a wall: stunned and wide open
          if (Math.hypot(z.x - ox, z.y - oy) < v * dt * 0.45) {
            go('stun', NEST.STUN);
            this.emit({ t: 'bossstun', id: z.id, x: Math.round(z.x), y: Math.round(z.y) });
          } else if (B.t <= 0) { go('walk', 0); B.cd = NEST.CD[ph] * 0.8; }
          break;
        }
        case 'spit':
          if (tgt) turn(ta, 6);
          if (B.t > 0) break;
          this.bossFan(z, NEST.FAN[ph], B.vol === 1 && ph === 3 ? 0.5 : 0);
          if (--B.vol > 0) { B.t = 0.38; break; }
          go('walk', 0); B.cd = NEST.CD[ph];
          break;
        case 'summon':
          if (B.t > 0) break;
          this.emit({ t: 'scream', id: z.id, x: Math.round(z.x), y: Math.round(z.y), boss: 1 });
          this.brood(z.x, z.y, 3 + ph * 2, 110);
          B.sum = 14 - ph * 2;
          go('walk', 0); B.cd = NEST.CD[ph];
          break;
      }
    }
    // a fan of acid globs at the nearest survivor
    bossFan(z, n, shift) {
      const spread = 1.25, sp = Z.SPIT_SPEED * 0.8;
      for (let k = 0; k < n; k++) {
        const a = z.a + (n > 1 ? (k / (n - 1) - 0.5) * spread : 0) + shift * spread / Math.max(1, n - 1);
        const sx = z.x + Math.cos(a) * (z.r + 6), sy = z.y + Math.sin(a) * (z.r + 6);
        this.spits.push({ id: this.nextId++, x: sx, y: sy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: Z.SPIT_LIFE * 1.5, big: 1, dmg: 14 });
      }
      this.emit({ t: 'spit', id: z.id, x: Math.round(z.x), y: Math.round(z.y), a: Math.round(z.a * 100) / 100, n });
    }
    // runners crawl out around (x, y) and go straight for the survivors
    brood(x, y, n, r) {
      const hs = this.humans().filter(standing), d = this.diff();
      for (let k = 0; k < n; k++) {
        const a = this.rnd() * Math.PI * 2, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
        if (pointBlocked(px, py, 14)) continue;
        const z = this.spawnZombie(px, py, 1, d);
        const h = hs.length ? hs[Math.floor(this.rnd() * hs.length)] : null;
        if (h) { z.state = 2; z.hunt = h.id; z.lx = h.x; z.ly = h.y; z.searchT = 30; }
      }
    }
    knock(p, a, dist) {
      if (!standing(p) || p.inv > 0 && p.traitor) return;
      for (let s = 0; s < 4; s++) { p.x += Math.cos(a) * dist / 4; p.y += Math.sin(a) * dist / 4; collideCircle(p, C.PR); }
    }
    bossDamage(z, dmg) {
      const B = z.boss;
      if (B.inv > 0) return 0;
      if (B.mode === 'stun') dmg *= 2;
      B.acc += Math.min(dmg, z.hp);
      return dmg;
    }
    bossPhase(z) {
      const B = z.boss;
      if (z.hp <= 0 || B.ph >= 3 || z.hp > z.maxHp * (B.ph === 1 ? 0.66 : 0.33)) return;
      B.ph++; B.mode = 'roar'; B.t = NEST.ROAR; B.inv = NEST.ROAR; z.act = ACT.SCREAM; B.cd = 0.5; B.sum = 2;
      this.slowT = 0.8;
      this.emit({ t: 'bphase', id: z.id, ph: B.ph, x: Math.round(z.x), y: Math.round(z.y) });
      for (const p of this.humans()) if (standing(p)) this.knock(p, Math.atan2(p.y - z.y, p.x - z.x), 70);
      this.lootDrop(); this.lootDrop();
      this.brood(z.x, z.y, 2 + B.ph * 2, 120);
    }
    bossDown(z, by) {
      const N = this.nest;
      N.phase = 2; N.endT = 4.2; N.wipeT = 0.9; N.killer = by || 0; N.boss = null;
      this.slowT = 2.2;
      this.spits = [];
      for (const p of this.players.values()) { p.offer = null; p.pendLv = 0; }
      this.emit({ t: 'bossdie', x: Math.round(z.x), y: Math.round(z.y), by: by || 0 });
      const tp = this.traitor != null && this.players.get(this.traitor);
      if (tp && !tp.dead) { tp.hp = 0; tp.dead = true; tp.lives = 0; this.emit({ t: 'tdie', id: tp.id, x: Math.round(tp.x), y: Math.round(tp.y), fin: 1 }); }
      else if (tp) tp.lives = 0;
    }

    // ---- the traitor: claws (fire), calls the horde (E / Q), can't be downed – only killed, and comes back
    stepTraitor(p, inp, dt, d) {
      const am = Math.hypot(inp.ax, inp.ay);
      if (am > 0.15) p.a = Math.atan2(inp.ay, inp.ax);
      else if (Math.hypot(inp.mx, inp.my) > 0.15) p.a = Math.atan2(inp.my, inp.mx);
      p.clawCd -= dt; p.callCd -= dt;
      if (p.hp < p.maxHp) { p.regenAcc += 5 * dt; if (p.regenAcc >= 1) { const h = Math.floor(p.regenAcc); p.regenAcc -= h; p.hp = Math.min(p.maxHp, p.hp + h); } }
      if (inp.fire && p.clawCd <= 0) {
        p.clawCd = NEST.T_CLAW_CD;
        this.emit({ t: 'claw', id: p.id, x: Math.round(p.x), y: Math.round(p.y), a: Math.round(p.a * 100) / 100 });
        for (const q of this.humans()) {
          if (!standing(q) || Math.hypot(q.x - p.x, q.y - p.y) > NEST.T_CLAW_R + C.PR || Math.abs(angDiff(Math.atan2(q.y - p.y, q.x - p.x), p.a)) > 1) continue;
          this.hurtPlayer(q, Math.round(NEST.T_CLAW * (0.8 + 0.2 * d.dmg)), d, 'tr');
          this.knock(q, p.a, 26);
        }
      }
      if ((inp.use || inp.wpn) && p.callCd <= 0) {
        p.callCd = NEST.T_CALL_CD;
        this.emit({ t: 'call', id: p.id, x: Math.round(p.x), y: Math.round(p.y) });
        this.brood(p.x, p.y, 4, 70);
      }
    }
    hurtTraitor(p, dmg, src, by) {
      if (p.dead || p.inv > 0) return;
      p.hp -= dmg;
      this.emit({ t: 'phurt', id: p.id, x: p.x, y: p.y });
      if (p.hp > 0) return;
      p.hp = 0; p.dead = true; p.deaths++; p.respawnT = NEST.T_RESPAWN;
      const k = this.players.get(by);
      if (k) k.kills++;
      this.emit({ t: 'tdie', id: p.id, x: Math.round(p.x), y: Math.round(p.y), by: by || 0 });
    }

    snapshot() {
      MAP = this.map;
      const r = (v) => Math.round(v * 10) / 10;
      const snap = {
        t: r(this.time),
        g: Object.assign({ w: this.wave, h: this.horde ? 1 : 0, o: this.over ? 1 : 0, n: this.zombies.length, sd: this.seed, f: this.flags, lv: this.level, im: this.imposter != null ? 1 : 0, pz: this.paused() ? 1 : 0, st: this.stage },
          this.post ? { po: { t: Math.round(this.post.t * 10) / 10, f: this.post.film, r: this.post.roster, v: this.post.vote ? { o: this.post.vote.open, l: Math.max(0, Math.ceil(this.post.vote.open + POST.VOTE - this.post.t)), n: this.post.vote.votes.size, r: this.post.vote.result } : 0 } } : null,
          this.stage === 1 ? { pr: Math.round(pathProgress(this.map, this.truck.x, this.truck.y) * 1000) / 1000 } : null,
          this.stage === 3 && this.nest ? { ns: [this.nest.phase, Math.max(0, Math.ceil(NEST.FRENZY - this.nest.t)), this.nest.boss ? Math.round(1000 * this.nest.boss.hp / this.nest.boss.maxHp) : 0, this.nest.boss ? this.nest.boss.boss.ph : 0, this.nest.boss ? this.nest.boss.id : 0, this.traitor || 0, this.nest.boss && this.nest.boss.boss.mode === 'stun' ? 1 : 0] } : null,
          this.stage === 2 && this.base ? { ph: this.base.phase, tl: Math.ceil(this.base.phase === 0 ? ESC.PREP - this.base.t : this.base.phase === 1 ? ESC.FINAL - this.base.t : this.base.phase === 2 ? ESC.LAND_T - this.base.t : 0) } : null),
        p: [...this.players.values()].map((p) => ({
          id: p.id, n: p.name, c: p.ci, x: r(p.x), y: r(p.y), a: Math.round(p.a * 100) / 100, hp: p.hp, ex: p.ext || 0,
          am: p.ammo, rl: p.reloadT > 0 ? 1 : 0, d: p.dead ? 1 : 0, rs: p.lives > 0 ? Math.ceil(p.respawnT) : -1, k: p.kills, inv: p.inv > 0 ? 1 : 0, ack: p.ack, cb: p.combo,
          u: p.useP ? Math.round(p.useP * 20) / 20 : 0,
          lv: p.lives, dn: p.down ? Math.ceil(p.bleedT) : 0, rv: p.revP ? Math.round(p.revP * 20) / 20 : 0,
          l: p.lvl, xp: Math.round((p.xp / xpNeed(p.lvl)) * 100) / 100, ch: p.offer ? 1 : 0, ev: p.evac ? 1 : 0, // still choosing (the offer itself is private: privateOf())
          cd: p.cards.join(''), mh: p.maxHp, mg: p.mag, sp: Math.round(p.spd * (p.slow || 1) * 1000) / 1000, fc: Math.round((p.wpn >= 0 ? WEAPONS[p.wpn].cd * Math.sqrt(p.fireMul) : C.FIRE_CD * p.fireMul) * 1000) / 1000,
          wp: p.weapon, wa: p.wpn, wt: p.wpn >= 0 ? Math.ceil(p.wpnT) : 0,
          vs: p.seat == null ? -1 : p.seat, ca: p.carry == null ? -1 : p.carry,
          tr: p.traitor ? 1 : 0, tc: p.traitor ? Math.max(0, Math.ceil(p.callCd)) : 0,
        })),
        // the pickup: [x, y, angle*100, speed, hp %, parts installed, flags: 1 runs · 2 stalled · 4 parked, repair %]
        tr: this.truck ? [Math.round(this.truck.x), Math.round(this.truck.y), Math.round(this.truck.a * 100), Math.round(this.truck.v), Math.round((this.truck.hp / ESC.HP) * 100),
          this.truck.parts.join(''), (this.truck.ready ? 1 : 0) | (this.truck.stall ? 2 : 0) | (this.truck.parked ? 4 : 0), Math.round((this.truck.rep || 0) * 100)] : 0,
        it: this.items.filter((q) => q.by == null).map((q) => [q.id, q.k, q.x, q.y]),
        // compact: [id, x, y, angle*100, state, kind, act]
        z: this.zombies.map((z) => (z.burnT > 0 ? [z.id, Math.round(z.x), Math.round(z.y), Math.round(z.a * 100), z.state, z.kind, z.act, 1] : [z.id, Math.round(z.x), Math.round(z.y), Math.round(z.a * 100), z.state, z.kind, z.act])),
        s: this.spits.map((s) => (s.big ? [Math.round(s.x), Math.round(s.y), Math.round(s.vx), Math.round(s.vy), 1] : [Math.round(s.x), Math.round(s.y), Math.round(s.vx), Math.round(s.vy)])),
        // world state: doors (0 open, 1 closed, 2 barricaded, 3 broken), barrels blown, generators on, alarms, medicine
        m: {
          d: MAP.doors.map((s) => s.st).join(''), b: MAP.barrels.map((s) => (s.gone ? 1 : 0)).join(''),
          g: MAP.gens.map((s) => s.on).join(''), a: MAP.cars.filter((c) => c.alarmT > 0).map((c) => c.id), ph: this.medLeft,
          j: MAP.junk.map((s) => (s.gone ? 1 : 0)).join(''), bu: MAP.builds.map((b) => b.built).join(''), tg: this.truck && this.truck.solid && this.truck.solid.gone ? 1 : 0,
        },
        pk: this.pickups.map((k) => [k.id, k.x, k.y]),
        cr: this.crates.map((c) => [c.id, c.x, c.y, c.w]),
        h: this.heli ? [Math.round(this.heli.x), Math.round(this.heli.y), Math.round(this.heli.bx), Math.round(this.heli.by), this.heli.evac ? 1 : 0, Math.round((this.heli.alt || 0) * 100)] : 0,
        b: this.bullets.filter((b) => !b.fl).map((b) => ({ id: b.id, x: r(b.x), y: r(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy) })),
        e: this.events,
      };
      this.events = [];
      return snap;
    }
  }

  // apply a snapshot's world state to a client-side copy of the map
  function applyMapState(m, st) {
    if (!st) return;
    m.doors.forEach((s, i) => { const v = +st.d[i]; if (!isNaN(v)) s.st = v; });
    m.barrels.forEach((s, i) => { s.gone = st.b[i] === '1'; });
    m.gens.forEach((s, i) => { if (st.g[i] != null) s.on = +st.g[i]; });
    const on = new Set(st.a);
    for (const c of m.cars) c.alarmT = on.has(c.id) ? 1 : 0;
    m.medLeft = st.ph;
    if (st.j) m.junk.forEach((s, i) => { s.gone = st.j[i] === '1'; });
    if (st.bu) m.builds.forEach((b, i) => { b.built = +st.bu[i] || 0; if (b.s) b.s.gone = !b.built; });
    if (m.truck && m.truck.solid && m.stage === 0) m.truck.solid.gone = !!st.tg;
  }
  // is this lamp lit? (broken ones never, the rest need their district's generator)
  const lampOn = (m, l) => !l.broken && (l.build != null ? !!m.builds[l.build].built : l.gen == null || !m.gens.length || !!m.gens[l.gen].on);

  return {
    C, Z, ACT, KINDS, CARDS, POST, NEST, SABOTAGE, SAB_BASE, IMPOSTER_MIN, WEAPONS, xpNeed, WAVES, FLAGS, FLAG_LIST, ALL_FLAGS, DEFAULT_FLAGS, DEFAULT_SEED, LEVELS, DEFAULT_LEVEL, WEATHERS, WORLD, USE_R, ESC, SEATS, seatPos, truckDist, pathProgress,
    get MAP() { return MAP; }, buildMap, useMap, applyMapState, lampOn, interiorAt, interactAt, rectDist,
    difficulty, pickKind, Game, movePlayer, collideCircle, lineOfSight, pointBlocked, sanitizeInput, mulberry32, angDiff, clamp,
  };
});
