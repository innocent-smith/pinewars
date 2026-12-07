// Siege's gate, walls and ram, checked by hand-placed creatures: the palisade is tough and mends to match, a keg is
// the quick way through it, and the ram the Lodge's fall brings is pushed, held, rolled back, rolled over barricades,
// swung at the gate (which it then keeps from being raised), broken, and built again. Then by bots: attackers push it, defenders go out to it.
// node tools/test/siege-ram.mjs
let s = 7; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const { Game, ROUND, SIEGE } = await import('../../server/game.js');
const { RAM, NOSE, along } = await import('../../shared/ram.js');
const { KINDS, FORT_HP } = await import('../../shared/map.js');
const { BAR } = await import('../../shared/species.js');

let fails = 0, n = 0; const ok = (what, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', what, x); } };
const room = { settings: { mode: 'siege', size: 4 }, onMatchOver() {}, sendInit() {} };
const g = new Game(room);
const M = g.map, W = g.world, [lodge] = M.outposts, T = M.ram;
for (let i = 0; i < 8; i++) g.addPlayer({ id: 10 + i, name: 'p' + i, team: i % 2, species: i < 2 ? 'badger' : 'wolf' });
const atk = [...g.players.values()].filter((P) => P.team === 0), def = [...g.players.values()].filter((P) => P.team === 1);
const at = (P, x, z, yaw) => { P.st.x = x; P.st.z = z; P.st.y = W.ground(x, z) + 0.02; P.st.vx = P.st.vy = P.st.vz = 0; if (yaw != null) P.st.yaw = yaw; };
const park = () => { atk.forEach((P, i) => P.alive && at(P, 40 + i * 3, 50)); def.forEach((P, i) => P.alive && at(P, -3 + i * 2, -46)); };
const events = [];
const run = (secs, hold = () => {}) => { for (let k = 0; k < secs * 30; k++) { hold(); g.step(); events.push(...g.events); g.events = []; } };
const had = (name) => events.some((e) => e[0] === name);
// Beside the ram: on its left or right, a little behind its middle.
const beside = (P, side = 1, back = 0.6) => { const p = along(T, g.ram.s), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw); at(P, p.x - fx * back + fz * side * 1.1, p.z - fz * back - fx * side * 1.1, p.yaw); };
const doors = M.pieces.filter((p) => p.k === 'door');

// The palisade.
const log = M.pieces.find((p) => p.k === 'log' && p.wall);
ok('the palisade is five times as tough', log.hp === FORT_HP.log && FORT_HP.log === KINDS.log.hp * 5, log.hp);
ok('the gate three times', doors.every((p) => p.hp === FORT_HP.door) && Math.abs(FORT_HP.door / KINDS.door.hp - 3) < 0.15, doors.map((p) => p.hp));
// A mender keeps pace: a log knocked down by half comes back as fast, for its size, as an ordinary one would.
W.hp[log.id] = log.hp / 2;
g.mend(def[0], log.id, 1);
ok('mending is as much faster', Math.abs(W.hp[log.id] - (log.hp / 2 + 80 * 5)) < 1, W.hp[log.id]);
W.hp[log.id] = log.hp;
// One blow from a badger doesn't break a log any more.
run(ROUND.prep + 0.1, park);
const south = M.pieces.find((p) => p.k === 'log' && p.wall && p.z === M.fort.z1 && p.x < -9 && p.x > -10);
at(atk[0], south.x, south.z + 1.6, 0); atk[0].st.pitch = -0.15;
g.strike(atk[0], 1);
ok('a badger\'s blow dents a log but leaves it standing', W.alive[south.id] && W.hp[south.id] < south.hp, W.hp[south.id]);
W.hp[south.id] = south.hp;
// A keg at the foot of the wall opens a gap in it about a meter wide.
g.explode({ x: south.x, y: south.y + 0.5, z: south.z + 0.4, team: 0, owner: atk[0].id });
const gone = M.pieces.filter((p) => p.wall && p.k === 'log' && !W.alive[p.id]);
ok('a keg opens a gap about a meter wide', gone.length >= 2 && gone.length <= 3, gone.length);
W.reset(); g.brokenSince = [];

// No ram until the Lodge falls; then one stands by the woodpile.
ok('no ram at first', g.ram === null && g.snapshot().g[10] === 0);
run(SIEGE.post + 1, () => { park(); at(atk[2], lodge.x + 3, lodge.z + 3); });
ok('the Lodge falls', g.posts[0].taken);
ok('and the ram is made', g.ram && g.ram.alive && g.ram.s === 0 && had('ram'), g.ram);
ok('the ram is in the snapshot', Array.isArray(g.snapshot().g[10]) && g.snapshot().g[10][1] === RAM.hp, g.snapshot().g[10]);

// One attacker pushes it along the flat at its pace.
let s0 = g.ram.s;
run(3, () => { park(); beside(atk[2]); });
ok('one attacker pushes it at its pace', Math.abs(g.ram.s - s0 - RAM.speed * 3) < 0.35, g.ram.s - s0);
// Two push it faster.
s0 = g.ram.s;
run(3, () => { park(); beside(atk[2], 1); beside(atk[3], -1); });
ok('two push it faster', g.ram.s - s0 > RAM.speed * 3 * 1.1, g.ram.s - s0);
// One against one: it stands.
s0 = g.ram.s;
run(3, () => { park(); beside(atk[2], 1); beside(def[2], -1); });
ok('an even fight holds it', Math.abs(g.ram.s - s0) < 0.01 && g.ram.cont && g.snapshot().g[10][2] & 4, g.ram.s - s0);
// Left alone on the flat it stays where it is.
s0 = g.ram.s;
run(3, park);
ok('alone on the flat it stays', g.ram.s === s0);
// Left on the causeway it rolls back down.
g.ram.s = T.length - 8;
run(3, park);
ok('alone on the causeway it rolls back', g.ram.s < T.length - 8 - RAM.back * 2.5 && g.snapshot().g[10][2] & 2, g.ram.s);
// Uphill is slower than the flat.
s0 = g.ram.s;
run(3, () => { park(); beside(atk[2]); });
ok('uphill it goes slower', g.ram.s - s0 < RAM.speed * 3 * 0.75 && g.ram.s - s0 > 0, g.ram.s - s0);

// Barricades in its way go down under it as it rolls, either side's; one beside its track is left alone, and a ram
// standing still crushes nothing.
const across = (P, s, side = 0, along_ = false) => {
  const p = along(T, s), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = -fz, rz = fx; // (rx, rz): to its right
  const cx = p.x + rx * side, cz = p.z + rz * side, [ux, uz] = along_ ? [fx, fz] : [rx, rz];
  const segs = [-2, -1, 0, 1, 2].map((k) => { const x = cx + ux * k * BAR.len, z = cz + uz * k * BAR.len; return { x, y: W.ground(x, z) - 0.08, z, ry: Math.atan2(-uz, ux) }; });
  const before = new Set(g.bars.map((b, i) => (b ? i : -1)));
  g.buildBar(P, segs);
  return g.bars.findIndex((b, i) => b && !before.has(i));
};
const barUp = (b) => W.barIds(b).some((id) => W.alive[id]);
g.ram.s = 3;
park();
const bUnder = across(def[1], 3), bAhead = across(def[2], 3 + NOSE + 1.2), bOwn = across(atk[1], 3 + NOSE + 2.2), bBeside = across(def[3], 3 + NOSE + 1.2, 3.4, true);
ok('four barricades up', [bUnder, bAhead, bOwn, bBeside].every((b) => b >= 0 && barUp(b)), [bUnder, bAhead, bOwn, bBeside]);
run(1, park);
ok('a ram standing still crushes nothing', [bUnder, bAhead, bOwn, bBeside].every(barUp));
events.length = 0;
run(4, () => { park(); beside(atk[2], 1); beside(atk[3], -1); });
const crushed = (b) => events.find((e) => e[0] === 'pb' && e[1].includes(W.barIds(b)[2]));
ok('rolling, it crushes the one it stood in', !barUp(bUnder), g.ram.s);
ok('and the one ahead of it, the pushers\' doing', !barUp(bAhead) && crushed(bAhead)?.[5] === atk[2].id, crushed(bAhead));
ok('and its own side\'s', !barUp(bOwn) && crushed(bOwn)?.[5] === 0, crushed(bOwn));
ok('but not one beside its track', barUp(bBeside));
ok('it kept going', g.ram.s > 3 + 3.5, g.ram.s);
for (const b of [bBeside]) g.crumble(b);

// Up against the gate it stays, manned or not.
g.ram.s = T.length;
run(3, park);
ok('left at the gate it stays', g.ram.s === T.length, g.ram.s);
// At the gate it swings at both doors while it's manned.
events.length = 0;
run(RAM.every + 0.2, () => { park(); beside(atk[2]); });
ok('a swing at the gate', events.filter((e) => e[0] === 'ramhit').length === 1);
ok('it hits both doors', doors.every((p) => Math.abs(W.hp[p.id] - (p.hp - RAM.blow)) < 1), doors.map((p) => W.hp[p.id]));
run(RAM.every * Math.ceil(FORT_HP.door / RAM.blow), () => { park(); beside(atk[2]); });
ok('enough swings burst the gate', doors.every((p) => !W.alive[p.id]), doors.map((p) => W.hp[p.id]));
// While it stands in the gateway, the doors can't be raised.
g.work.set(doors[0].id, 0.99);
run(1, () => { park(); g.mend(def[0], doors[0].id, 1 / 30); });
ok('the ram keeps the gate from going back up', !W.alive[doors[0].id], g.work.get(doors[0].id));

// Arrows stop on its roof: someone under it is covered from the wall.
const fox = def[3]; fox.want = 'fox'; g.spawn(fox); fox.st.species = 'fox';
const pos = along(T, g.ram.s);
beside(atk[3], 0.2, 0);
at(fox, pos.x, pos.z - 8); fox.st.y += 4; fox.st.yaw = 0; fox.st.yaw = Math.atan2(-(atk[3].st.x - fox.st.x), -(atk[3].st.z - fox.st.z));
fox.st.pitch = Math.atan2(atk[3].st.y + 1 - (fox.st.y + 1.5), Math.hypot(atk[3].st.x - fox.st.x, atk[3].st.z - fox.st.z));
const hp3 = atk[3].hp; events.length = 0;
g.fireArrow(fox, 1);
run(1, () => { park(); beside(atk[3], 0.2, 0); at(fox, pos.x, pos.z - 8); fox.st.y = W.ground(pos.x, pos.z - 8) + 4; });
ok('the roof stops an arrow', atk[3].hp === hp3 && events.some((e) => e[0] === 'stick' && e[6] === -2), [hp3, atk[3].hp]);

// Defenders break it: blows, then it falls apart, and a new one is built at the woodpile in time.
const hp0 = g.ram.hp;
const p2 = along(T, g.ram.s);
at(def[0], p2.x + 2.2, p2.z, Math.PI / 2); def[0].st.pitch = -0.2;
g.strike(def[0], 1);
ok('a defender\'s blow hurts the ram', g.ram.hp < hp0, [hp0, g.ram.hp]);
const hpA = g.ram.hp;
at(atk[0], p2.x + 2.2, p2.z, Math.PI / 2); atk[0].st.pitch = -0.2;
g.strike(atk[0], 1);
ok('an attacker\'s blow doesn\'t', g.ram.hp === hpA);
g.explode({ x: p2.x + 1.5, y: W.ground(p2.x, p2.z) + 0.5, z: p2.z, team: 1, owner: def[1].id });
ok('a defender\'s keg hurts it a lot', g.ram.hp < hpA - 300, g.ram.hp);
events.length = 0;
g.damageRam(9999, def[0], p2.x, 6, p2.z); events.push(...g.events); g.events = [];
ok('broken', !g.ram.alive && had('ramx') && g.snapshot().g[10][1] === -1);
// With the ram gone the gate can go back up again.
run(1, () => { park(); g.mend(def[0], doors[0].id, 1 / 30); });
ok('then the gate can be raised', W.alive[doors[0].id]);
run(RAM.rebuild - 2, park);
ok('not rebuilt at once', !g.ram.alive);
run(3, park);
ok('a new ram at the woodpile', g.ram.alive && g.ram.s === 0 && g.ram.hp === RAM.hp);
ok('late joiners are told about the ram', JSON.stringify(g.initFor().ram) === JSON.stringify(g.ramView()));

// A new round: no ram until the Lodge falls again.
g.phaseT = 0.1; run(0.5, park);
g.phaseT = 0.1; run(0.5, park);
ok('a new round has no ram', g.round === 1 && g.ram === null, [g.round, g.ram]);

// Bots see to it: once the fort is open a few attackers push it, and once it's on the causeway defenders go out to it.
{
  const { pickSpecies } = await import('../../server/bot.js');
  const b = new Game({ settings: { mode: 'siege', size: 8 }, onMatchOver() {}, sendInit() {} });
  for (let i = 0; i < 16; i++) b.addPlayer({ id: 100 + i, name: 'b' + i, team: i % 2, species: pickSpecies(i % 2 === 0), bot: true });
  const go = (secs) => { for (let k = 0; k < secs * 30; k++) { b.step(); b.events = []; } };
  go(ROUND.prep + 0.1);
  b.takePost(0); b.takePost(1);
  ok('bots: the fort is open with a ram at the woodpile', b.stage === 2 && b.ram?.alive && b.ram.s === 0);
  go(25);
  const crew = b.ramCrew.atk.length;
  ok('bots: a quarter of the attackers push it', crew >= 1 && crew <= 2, b.ramCrew.atk);
  ok('bots: and it gets going', b.ram.s > 5, b.ram.s);
  // Two defenders' fighters down at the foot of the causeway are the nearest, the way round, so they're the ones sent.
  // (From inside the shut fort it's out by the sally port and round the walls, about 25 s.)
  const { SPECIES } = await import('../../shared/species.js');
  b.ram.s = b.map.ram.length - 12;
  const ram = b.ram, near = [...b.players.values()].filter((P) => P.team === 1 && P.alive && !P.st.down && SPECIES[P.st.species].weapon.kind === 'melee').slice(0, 2);
  near.forEach((P, i) => at(P, (i ? 3 : -3), 13));
  b.ramCrew = null;
  let came = false;
  for (let k = 0; k < 8 * 30 && ram.alive && !came; k++) {
    b.progress = 0; b.step(); b.events = [];
    const p = along(b.map.ram, ram.s);
    came = near.some((P) => P.alive && Math.hypot(P.st.x - p.x, P.st.z - p.z) < 3);
  }
  ok('bots: the defenders nearest it are sent', near.length === 2 && near.every((P) => b.ramCrew.def.includes(P.id) || !P.alive), [near.map((P) => P.id), b.ramCrew.def]);
  ok('bots: and come up beside it to stop it', came || ram.hp < RAM.hp, [came, ram.hp]);
}

console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(fails ? 1 : 0);
