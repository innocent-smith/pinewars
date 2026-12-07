// Things to pick up and throw (shared/pickups.js), by the rules: taking one, throwing it, what each does when it
// hits, a guard against them, and the bees out of a hive. Arg: repo root.
const root = process.argv[2] || '/home/jake/pinewars';
const { Game } = await import(root + '/server/game.js'); const { BTN, SIM_DT } = await import(root + '/shared/sim.js');
const { SPECIES, EYE_H } = await import(root + '/shared/species.js'); const { ITEMS, ITEM_IDS, PICKUP, SWARM } = await import(root + '/shared/pickups.js');
const { mapFor } = await import(root + '/shared/maps.js');
const noop = () => {};
let fails = 0, n = 0; const ok = (w, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', w, x); } };
// list: [[team, creature], ...], numbered from 1.
const mk = (list, mode = 'siege') => {
  const g = new Game(new Proxy({}, { get: (t, k) => (k === 'settings' ? { mode } : noop) }));
  list.forEach(([team, sp], i) => g.addPlayer({ id: i + 1, name: 'p' + i, team, species: sp }));
  g.phase = 'live'; g.phaseT = 1e4;
  for (const P of g.players.values()) P.hp = 1e4;
  const seq = {}, w = { g, ev: [], p: (i) => g.players.get(i), where: {} };
  // inp: { id: [buttons, yaw, pitch] }; everyone is put back where `where` says first, so nobody drifts.
  w.step = (inp = {}, k = 1) => {
    let out = [];
    for (let q = 0; q < k; q++) {
      for (const P of g.players.values()) {
        const at = w.where[P.id]; if (at) Object.assign(P.st, { x: at[0], z: at[1], y: g.world.ground(at[0], at[1]) + 0.02, vx: 0, vy: 0, vz: 0, onGround: true });
        const c = inp[P.id] || [0, P.st.yaw, 0]; seq[P.id] = (seq[P.id] || 0) + 1;
        g.queueInput(P.id, [[seq[P.id], 0, 0, c[1] ?? P.st.yaw, c[2] || 0, c[0], P.spawnN]]);
      }
      g.step(); out.push(...g.events); g.events = [];
    }
    w.ev.push(...out); return out;
  };
  return w;
};
const X = 30, Z = 45;
// The pitch that lands one about chest high on someone d metres off on the level.
const aim = (it, d, rise = 0) => {
  let best = 0, err = 1e9;
  for (let p = -0.5; p <= 0.6; p += 0.005) {
    const vh = Math.cos(p) * it.speed, vy = Math.sin(p) * it.speed + it.up, t = (d - 0.5) / vh;
    const y = EYE_H - 0.15 + vy * t - 0.5 * PICKUP.grav * t * t, e = Math.abs(y - (0.8 + rise));
    if (e < err) { err = e; best = p; }
  }
  return best;
};

// ---- where they lie ----
{
  const P = mapFor('pinehold').pickups, B = mapFor('brackenford').pickups;
  const kinds = (L) => [...new Set(L.map((p) => p.kind))].sort().join();
  ok('Pinehold: cones, pumpkins and hives', kinds(P) === 'cone,hive,pumpkin' && P.length >= 12 && P.length <= PICKUP.max, [kinds(P), P.length]);
  ok('Brackenford: those and fish by the weirs', kinds(B) === 'cone,fish,hive,pumpkin' && B.length >= 12 && B.length <= PICKUP.max, [kinds(B), B.length]);
  ok('Brackenford: each side has the same', B.every((p) => B.some((q) => q.kind === p.kind && Math.abs(q.x + p.x) < 0.01 && Math.abs(q.z + p.z) < 0.01)));
  ok('none lies under water', B.every((p) => p.y > mapFor('brackenford').water.level + 0.25));
}

// ---- taking one ----
for (const mode of ['siege', 'conquest']) {
  const w = mk([[0, 'wolf'], [1, 'wolf']], mode), L = w.g.map.pickups, i = L.findIndex((p) => p.kind === 'cone'), s = L[i], it = ITEMS.cone;
  w.where = { 1: [s.x + 0.8, s.z], 2: [s.x - 0.8, s.z] };
  w.step({}, 2);
  ok(`${mode}: it's there to begin with`, (w.g.snapshot().pk >> i) & 1);
  w.step({ 1: [BTN.build] }, 2);
  ok(`${mode}: the mend button beside it takes it`, w.p(1).st.carry === it.id && w.ev.some((e) => e[0] === 'grab' && e[1] === 1 && e[2] === i), [w.p(1).st.carry, w.ev.filter((e) => e[0] === 'grab')]);
  const snap = w.g.snapshot();
  ok(`${mode}: gone from the ground, and seen in paw`, !((snap.pk >> i) & 1) && ((snap.p.find((r) => r[0] === 1)[7] >> 15) & 7) === it.id, snap.pk);
  w.step({ 2: [BTN.build] }, 3);
  ok(`${mode}: nobody else can take it`, w.p(2).st.carry === 0);
  w.step({ 1: [BTN.build] }, 3);
  ok(`${mode}: one at a time`, w.ev.filter((e) => e[0] === 'grab').length === 1);
  w.step({}, Math.round(it.back / SIM_DT) - 12);
  ok(`${mode}: not back yet`, !((w.g.snapshot().pk >> i) & 1));
  w.step({}, 8);
  ok(`${mode}: back after ${it.back} s`, (w.g.snapshot().pk >> i) & 1);
  w.step({ 2: [BTN.build] }, 2);
  ok(`${mode}: and can be taken again`, w.p(2).st.carry === it.id);
  // Too far off, nothing.
  const far = mk([[0, 'wolf']], mode); far.where = { 1: [s.x + PICKUP.reach + 0.4, s.z] }; far.step({ 1: [BTN.build] }, 4);
  ok(`${mode}: out of reach, nothing`, far.p(1).st.carry === 0);
}

// ---- throwing ----
const D = 6;
const thrown = (kind, { asp = 'wolf', dsp = 'wolf', guard = () => 0, steps = 60, d = D } = {}) => {
  const w = mk([[0, asp], [1, dsp]]), it = ITEMS[kind];
  w.where = { 1: [X, Z + d], 2: [X, Z] };
  w.p(1).st.yaw = 0; w.p(2).st.yaw = Math.PI; w.step({}, 2);
  w.p(1).st.carry = it.id;
  const rise = w.g.world.ground(X, Z) - w.g.world.ground(X, Z + d), pitch = aim(it, d, rise);
  let hit = null, at = -1, after = null, snapKind = null, swingN = w.p(1).st.swingN;
  for (let i = 0; i < steps; i++) {
    const e = w.step({ 1: [i === 8 ? BTN.attack : 0, 0, pitch], 2: [guard(i), Math.PI, 0] });
    if (i === 9) { const s = w.g.snapshot(); snapKind = s.pr.length ? s.pr[0][1] : null; w.ev.push(...s.ev); e.push(...s.ev); }
    const h = e.find((x) => x[0] === 'hit' && x[2] === 2);
    if (h && !hit) { hit = h; at = i; after = { stun: w.p(2).st.stunT, v: Math.hypot(w.p(2).st.vx, w.p(2).st.vz), guard: w.p(2).st.guard }; w.where = { 1: [X, Z + d] }; }
  }
  return { w, hit, at, after, snapKind, swung: w.p(1).st.swingN !== swingN || w.ev.some((e) => e[0] === 'sw') };
};
for (const kind of ['cone', 'pumpkin', 'fish', 'hive']) {
  const it = ITEMS[kind], r = thrown(kind);
  ok(`${kind}: the attack button throws it, and nothing else`, r.w.ev.some((e) => e[0] === 'thr' && e[1] === 1 && e[2] === it.id) && !r.swung && r.w.p(1).st.carry === 0, r.w.ev.filter((e) => e[0] === 'thr'));
  ok(`${kind}: seen in the air as itself`, r.snapKind === 1 + it.id, r.snapKind);
  ok(`${kind}: hits for ${it.dmg}`, r.hit && r.hit[1] === 1 && r.hit[3] === it.dmg && !r.hit[4], r.hit);
  ok(`${kind}: and that's the end of it`, r.w.ev.filter((e) => e[0] === 'splat' && e[1] === it.id && e[5] === 2).length === 1 && !r.w.g.projectiles.length, r.w.ev.filter((e) => e[0] === 'splat'));
  ok(`${kind}: ${it.push ? 'knocks them back' : 'no knock back'}`, r.after && (it.push ? r.after.v > 3 : r.after.v < 1), r.after);
  ok(`${kind}: ${it.stun ? 'leaves them reeling' : 'no reeling'}`, r.after && (it.stun ? r.after.stun > it.stun - 0.1 : r.after.stun === 0), r.after);
  // A guard facing it stops it like an arrow; raised just before, perfectly.
  const g = thrown(kind, { guard: () => BTN.block });
  ok(`${kind}: a guard stops it and is worn by it`, g.hit && g.hit[4] === 1 && g.hit[3] === 0 && g.hit[7] === it.dmg && g.after.stun === 0 && g.after.v < 1, [g.hit, g.after]);
  const pf = thrown(kind, { guard: (i) => (i >= g.at - 3 ? BTN.block : 0) });
  ok(`${kind}: a guard raised just before it is a perfect block`, pf.hit && pf.hit[4] === 2 && pf.after.guard === SPECIES.wolf.block.guard, [pf.hit, pf.after]);
}
{ // A miss comes down somewhere and is gone; an archer throws rather than draws.
  const w = mk([[0, 'fox'], [1, 'wolf']]); w.where = { 1: [X, Z + 6], 2: [X + 12, Z] }; w.step({}, 2); w.p(1).st.carry = ITEMS.pumpkin.id;
  w.step({ 1: [BTN.attack, 0, 0] }, 50);
  ok('a miss lands and is gone', w.ev.filter((e) => e[0] === 'splat' && e[5] === 0).length === 1 && !w.g.projectiles.length && !w.ev.some((e) => e[0] === 'hit'), w.ev.filter((e) => e[0] === 'splat'));
  ok('an archer holding the button after a throw draws its bow', !w.ev.some((e) => e[0] === 'fire') && w.p(1).st.draw > 0, w.p(1).st.draw);
}
{ // Knocked down, it's dropped. On its own side, it passes through.
  const w = mk([[0, 'wolf'], [1, 'wolf']]); w.where = { 1: [X, Z + 3], 2: [X, Z] }; w.step({}, 2); w.p(1).st.carry = ITEMS.fish.id; w.p(1).hp = 5;
  w.g.damage(w.p(1), w.p(2), 50, 'wolf', {}); w.step({}, 1);
  ok('knocked down, it is dropped', w.p(1).st.down && w.p(1).st.carry === 0, [w.p(1).st.down, w.p(1).st.carry]);
  const f = mk([[0, 'wolf'], [0, 'wolf'], [1, 'wolf']]); f.where = { 1: [X, Z + 8], 2: [X, Z + 4], 3: [X, Z] }; f.p(1).st.yaw = 0; f.step({}, 2); f.p(1).st.carry = ITEMS.cone.id;
  const rise = f.g.world.ground(X, Z) - f.g.world.ground(X, Z + 8);
  f.step({ 1: [BTN.attack, 0, aim(ITEMS.cone, 8, rise)] }, 1); f.step({ 1: [0, 0, 0] }, 40);
  const h = f.ev.filter((e) => e[0] === 'hit');
  ok('it flies past a friend to the foe behind', h.length === 1 && h[0][2] === 3, h);
}

// ---- the bees ----
{
  const w = mk([[0, 'wolf'], [1, 'wolf'], [0, 'hare'], [1, 'badger']]);
  w.where = { 1: [X, Z + D], 2: [X, Z], 3: [X + 1, Z + 0.5], 4: [X + 30, Z] };
  w.p(1).st.yaw = 0; w.p(2).st.yaw = Math.PI; w.step({}, 2); w.p(1).st.carry = ITEMS.hive.id;
  const rise = w.g.world.ground(X, Z) - w.g.world.ground(X, Z + D);
  w.step({ 1: [BTN.attack, 0, aim(ITEMS.hive, D, rise)] }, 1);
  let seen = 0, max = 0;
  for (let i = 0; i < Math.round((SWARM.t + 3) / SIM_DT); i++) { w.step({ 2: [BTN.block, Math.PI, 0] }); if (i % 15 === 0) { const s = w.g.snapshot(); w.ev.push(...s.ev); if (s.bz) { seen++; max = Math.max(max, s.bz[0][3]); } } }
  const stings = w.ev.filter((e) => e[0] === 'hit' && e[8] === 2), want = Math.round(SWARM.t / SWARM.every);
  ok('a hive lets out its bees where it breaks', seen > 0 && max > (SWARM.t - 1) * 10 && max <= SWARM.t * 10, [seen, max]);
  ok(`they sting a foe who stays in them, guard or no guard: ${want} times for ${SWARM.dmg}`, Math.abs(stings.filter((e) => e[2] === 2).length - want) <= 1 && stings.every((e) => e[3] === SWARM.dmg && e[4] === 0 && e[1] === 1), stings.length);
  ok('and nobody on the thrower\'s side, or out of the cloud', stings.every((e) => e[2] === 2), stings.map((e) => e[2]));
  ok('then they are gone', !w.g.swarms.length && !w.g.snapshot().bz);
}
// ---- bots ----
{ // They leave the things alone: holding the mend button beside one takes nothing.
  const g = new Game(new Proxy({}, { get: () => noop }));
  g.addPlayer({ id: 1, name: 'b', team: 0, species: 'wolf', bot: true }); g.phase = 'live'; g.phaseT = 1e4;
  const P = g.players.get(1), s = g.map.pickups.find((p) => p.kind === 'cone');
  P.bot.think = () => ({ mx: 0, mz: 0, yaw: 0, pitch: 0, b: BTN.build });
  for (let i = 0; i < 6; i++) { Object.assign(P.st, { x: s.x + 0.6, z: s.z, y: g.world.ground(s.x + 0.6, s.z) + 0.02, vx: 0, vy: 0, vz: 0, onGround: true }); g.step(); }
  ok('a bot takes nothing', P.st.carry === 0 && !g.events.some((e) => e[0] === 'grab') && (g.snapshot().pk & 1 << g.map.pickups.indexOf(s)) !== 0, P.st.carry);
}
{ // A whole bot battle, sides of 6, on a fixed seed: nothing is picked up or thrown. And a bot caught in a foe's bees walks out of them.
  let sd = 777; const real = Math.random; Math.random = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
  for (const mode of ['siege', 'conquest']) {
    const g = new Game(new Proxy({}, { get: (t, k) => (k === 'settings' ? { mode } : noop) }));
    for (let i = 0; i < 12; i++) g.addPlayer({ id: i + 1, name: 'b', team: i % 2, species: ['wolf', 'fox', 'badger', 'mole', 'hare', 'beaver'][i % 6], bot: true });
    let grabs = 0, throws = 0, hits = 0;
    for (let t = 0; t < 30 * 90; t++) { g.step(); for (const e of g.events) { if (e[0] === 'grab') grabs++; if (e[0] === 'thr') throws++; if (e[0] === 'hit') hits++; } g.events = []; if (g.phase === 'end') break; }
    ok(`${mode}: bots fight on and leave them alone`, grabs === 0 && throws === 0 && hits > 20 && [...g.players.values()].every((P) => !P.st.carry), [grabs, throws, hits]);
  }
  const g = new Game(new Proxy({}, { get: () => noop }));
  g.addPlayer({ id: 1, name: 'b', team: 1, species: 'badger', bot: true }); g.phase = 'live'; g.phaseT = 1e4;
  const P = g.players.get(1); Object.assign(P.st, { x: X, z: Z, y: g.world.ground(X, Z) + 0.02 }); P.hp = 1e4;
  g.swarms.push({ x: X + 0.5, y: g.world.ground(X, Z) + 0.9, z: Z, t: 60, next: 0.5, team: 0, owner: 0 });
  let out = -1; for (let t = 0; t < 30 * 6 && out < 0; t++) { g.step(); g.events = []; if (Math.hypot(P.st.x - X - 0.5, P.st.z - Z) > SWARM.r) out = t; }
  ok('a bot walks out of a foe\'s bees', out > 0 && out < 30 * 4, out);
  Math.random = real;
}
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(0);
