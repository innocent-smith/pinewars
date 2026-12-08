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
  g.gold.clear(); // (no golden pumpkins by chance: the checks that want one put it there)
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
// ---- a hive on its stump: a shot knocks it off, and smoke settles the bees ----
{
  const { HIVE } = await import(root + '/shared/pickups.js');
  const hiveOf = (w) => { const L = w.g.map.pickups, i = L.findIndex((p) => p.kind === 'hive'); return [i, L[i]]; };
  // Where to stand d metres from the hive with a clear line to it, and the yaw and pitch that look at its middle.
  const stand = (w, h, d) => {
    for (let a = 0; a < 6.28; a += 0.35) {
      const x = h.x + Math.sin(a) * d, z = h.z + Math.cos(a) * d, gy = w.g.world.ground(x, z), ey = gy + EYE_H, ty = h.y + HIVE.up;
      const dx = h.x - x, dy = ty - ey, dz = h.z - z, len = Math.hypot(dx, dy, dz);
      if (Math.abs(gy - h.y) > 0.6 || w.g.world.raycast(x, ey, z, dx / len, dy / len, dz / len, len - 0.5, { arrow: true })) continue;
      return { x, z, yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy / len), a };
    }
    return null;
  };
  { // An arrow.
    const w = mk([[0, 'fox'], [1, 'wolf'], [0, 'wolf']]), [i, h] = hiveOf(w), at = stand(w, h, 9);
    w.where = { 1: [at.x, at.z], 2: [h.x + Math.sin(at.a + 2) * 1.6, h.z + Math.cos(at.a + 2) * 1.6], 3: [h.x + Math.sin(at.a - 2) * 1.6, h.z + Math.cos(at.a - 2) * 1.6] };
    w.step({}, 2);
    // (An arrow drops on the way: aim a little over it, by trying.)
    let off = null;
    for (let lift = 0; lift < 0.12 && !off; lift += 0.01) {
      const t = mk([[0, 'fox']]); t.where = { 1: [at.x, at.z] }; t.step({}, 2);
      t.step({ 1: [BTN.attack, at.yaw, at.pitch + lift] }, 40); t.step({ 1: [0, at.yaw, at.pitch + lift] }, 40);
      if (t.ev.some((e) => e[0] === 'splat' && e[6] === 1)) off = lift;
    }
    ok('an arrow can reach a hive on its stump', off !== null, off);
    w.step({ 1: [BTN.attack, at.yaw, at.pitch + off] }, 40); w.step({ 1: [0, at.yaw, at.pitch + off] }, 40);
    const sp = w.ev.filter((e) => e[0] === 'splat');
    ok('an arrow knocks it off its stump', sp.length === 1 && sp[0][1] === ITEMS.hive.id && sp[0][6] === 1 && sp[0][7] === 1, sp);
    ok('it is gone from the stump until another is there', !((w.g.snapshot().pk >> i) & 1) && Math.abs(w.g.pk[i] - ITEMS.hive.back) < 3, w.g.pk[i]);
    ok('the bees are out there, for the archer\'s side', w.g.swarms.length === 1 && w.g.swarms[0].team === 0 && Math.hypot(w.g.swarms[0].x - h.x, w.g.swarms[0].z - h.z) < 0.01, w.g.swarms);
    w.step({}, Math.round(3 / SIM_DT));
    const st = w.ev.filter((e) => e[0] === 'hit' && e[8] === 2);
    ok('they sting the foe beside it and not the friend', st.length >= 4 && st.every((e) => e[2] === 2 && e[1] === 1), st.map((e) => e[2]));
    ok('and the stings are counted for whoever shot it down', w.p(1).stats.sting === st.length, w.p(1).stats.sting);
    // A second arrow finds nothing there.
    const before = w.ev.length; w.step({ 1: [BTN.attack, at.yaw, at.pitch + off] }, 40); w.step({ 1: [0, at.yaw, at.pitch + off] }, 40);
    ok('a second arrow finds no hive', w.ev.slice(before).filter((e) => e[0] === 'splat').length === 0);
  }
  { // A thrown pine cone.
    const w = mk([[0, 'wolf']]), [, h] = hiveOf(w), at = stand(w, h, 5);
    w.where = { 1: [at.x, at.z] }; w.step({}, 2); w.p(1).st.carry = ITEMS.cone.id;
    const rise = h.y + HIVE.up - 0.8 - w.g.world.ground(at.x, at.z);
    w.step({ 1: [BTN.attack, at.yaw, aim(ITEMS.cone, 5, rise)] }, 1); w.step({ 1: [0, at.yaw, 0] }, 50);
    ok('a thrown pine cone knocks it off too', w.ev.some((e) => e[0] === 'splat' && e[1] === ITEMS.hive.id && e[6] === 1) && w.g.swarms.length === 1, w.ev.filter((e) => e[0] === 'splat'));
  }
  { // A keg's blast.
    const w = mk([[1, 'mole']]), [i, h] = hiveOf(w);
    w.g.explode({ x: h.x + 2, y: h.y + 0.5, z: h.z, team: 1, owner: 1 });
    ok('a blast beside it knocks it off, for the side whose keg it was', w.g.pk[i] > 0 && w.g.swarms.length === 1 && w.g.swarms[0].team === 1, w.g.swarms);
  }
  { // Smoke.
    const w = mk([[0, 'wolf'], [1, 'wolf']]);
    w.where = { 1: [X + 20, Z], 2: [X, Z] }; w.step({}, 2);
    const gy = w.g.world.ground(X, Z);
    w.g.swarms.push({ x: X + 0.5, y: gy + 0.9, z: Z, t: 30, next: 0.5, team: 0, owner: 1 });
    w.step({}, Math.round(2 / SIM_DT));
    const a = w.ev.filter((e) => e[0] === 'hit' && e[8] === 2).length;
    w.g.smokes.push({ x: X + 2, y: gy + 1, z: Z, r: 5.5, t: 4 });
    w.step({}, 2); const n0 = w.ev.filter((e) => e[0] === 'hit' && e[8] === 2).length;
    w.step({}, Math.round(3 / SIM_DT));
    const b = w.ev.filter((e) => e[0] === 'hit' && e[8] === 2).length - n0, calm = w.g.snapshot().bz[0][5];
    w.step({}, Math.round(3 / SIM_DT));
    const c = w.ev.filter((e) => e[0] === 'hit' && e[8] === 2).length - n0 - b;
    ok('bees sting until the smoke comes', a >= 3, a);
    ok('in smoke they sting nobody, and are seen to have settled', b === 0 && calm === 1, [b, calm]);
    ok('when it clears they are at it again', c >= 2 && w.g.snapshot().bz[0][5] === 0, c);
  }
}
// ---- pumpkins where they lie: a golden one now and then, and a shot or a blast bursts any of them ----
{
  const { GOURD, GOLD } = await import(root + '/shared/pickups.js');
  const gourds = (w) => w.g.map.pickups.map((p, i) => (p.kind === 'pumpkin' ? i : -1)).filter((i) => i >= 0);
  { // How often, and what everyone is told.
    const w = mk([[0, 'wolf']]), G = gourds(w), real = Math.random;
    Math.random = () => 0; w.g.growGold(); const all = w.g.gold.size;
    Math.random = () => 0.999; w.g.growGold(); const none = w.g.gold.size;
    let sd = 4242; Math.random = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
    let got = 0; const N = 4000; for (let k = 0; k < N; k++) { w.g.growGold(G[0]); if (w.g.gold.has(G[0])) got++; }
    Math.random = real;
    ok('every pumpkin can come up golden, and only pumpkins', all === G.length && all >= 4, [all, G.length]);
    ok('or none of them', none === 0);
    ok(`about one in ${Math.round(1 / GOLD.odds)} does`, Math.abs(got / N - GOLD.odds) < 0.02, got / N);
    w.g.gold.clear(); w.g.gold.add(G[1]);
    ok('the page is told which', w.g.snapshot().pg === 1 << G[1] && mk([[0, 'wolf']]).g.snapshot().pg === undefined, w.g.snapshot().pg);
    // One taken and grown back is rolled afresh.
    Math.random = () => 0; w.g.pk[G[2]] = 0.05; w.step({}, 4); Math.random = real;
    ok('one that grows back may be golden', w.g.gold.has(G[2]) && w.g.pk[G[2]] === 0);
    // A new round: all afresh.
    Math.random = () => 0.999; w.g.startRound(1); Math.random = real;
    ok('a new round grows them all afresh', w.g.gold.size === 0);
  }
  { // Found: taken up, carried, thrown, and worn.
    const w = mk([[0, 'wolf'], [1, 'wolf']]), L = w.g.map.pickups, i = gourds(w)[0], s = L[i];
    w.g.gold.add(i);
    w.where = { 1: [s.x + 0.8, s.z] , 2: [X, Z] }; w.step({}, 2);
    w.step({ 1: [BTN.build] }, 2);
    const snap = w.g.snapshot();
    ok('a golden pumpkin taken up is a golden pumpkin in paw', w.p(1).st.carry === ITEMS.gold.id && ((snap.p.find((r) => r[0] === 1)[7] >> 15) & 7) === ITEMS.gold.id, w.p(1).st.carry);
    ok('everyone is told it was found, and it is counted', w.ev.some((e) => e[0] === 'grab' && e[1] === 1 && e[2] === i && e[3] === 1) && w.p(1).stats.gold === 1, w.ev.filter((e) => e[0] === 'grab'));
    ok('the spot is no longer golden', !w.g.gold.has(i) && snap.pg === undefined);
    // Thrown at a foe 6 m off, facing away.
    w.where = { 1: [X, Z + 6], 2: [X, Z] }; w.step({ 2: [0, Math.PI, 0] }, 2);
    const hp = w.p(2).hp;
    w.step({ 1: [BTN.attack, 0, aim(ITEMS.gold, 6)], 2: [0, Math.PI, 0] }, 1); w.step({ 1: [0, 0, 0], 2: [0, Math.PI, 0] }, 40);
    const sp = w.ev.filter((e) => e[0] === 'splat');
    ok('thrown, it flies and hits like any pumpkin', sp.length === 1 && sp[0][1] === ITEMS.gold.id && sp[0][5] === 2 && sp[0][6] === 1 && hp - w.p(2).hp === ITEMS.pumpkin.dmg, [sp, hp - w.p(2).hp]);
    ok('and counts as a throw on target', w.p(1).stats.toss === 1);
  }
  // Where to stand d metres from this pumpkin with a clear line to it, and the yaw and pitch that look at its middle.
  const stand = (w, h, d) => {
    for (let a = 0; a < 6.28; a += 0.35) {
      const x = h.x + Math.sin(a) * d, z = h.z + Math.cos(a) * d, gy = w.g.world.ground(x, z), ey = gy + EYE_H, ty = h.y + GOURD.up;
      const dx = h.x - x, dy = ty - ey, dz = h.z - z, len = Math.hypot(dx, dy, dz);
      if (Math.abs(gy - h.y) > 0.5 || w.g.world.raycast(x, ey, z, dx / len, dy / len, dz / len, len - 0.4, { arrow: true })) continue;
      return { x, z, yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy / len), a };
    }
    return null;
  };
  { // An arrow bursts one where it lies; a golden one is found by whoever shot it.
    let done = false;
    for (const i of gourds(mk([[0, 'fox']]))) {
      const probe = mk([[0, 'fox']]), h = probe.g.map.pickups[i], at = stand(probe, h, 7);
      if (!at) continue;
      let off = null;
      for (let lift = 0; lift < 0.1 && off === null; lift += 0.008) {
        const t = mk([[0, 'fox']]); t.where = { 1: [at.x, at.z] }; t.step({}, 2);
        t.step({ 1: [BTN.attack, at.yaw, at.pitch + lift] }, 40); t.step({ 1: [0, at.yaw, at.pitch + lift] }, 40);
        if (t.ev.some((e) => e[0] === 'splat' && e[1] === ITEMS.pumpkin.id)) off = lift;
      }
      if (off === null) continue;
      const w = mk([[0, 'fox']]); w.where = { 1: [at.x, at.z] }; w.step({}, 2);
      w.step({ 1: [BTN.attack, at.yaw, at.pitch + off] }, 40); w.step({ 1: [0, at.yaw, at.pitch + off] }, 40);
      const sp = w.ev.filter((e) => e[0] === 'splat');
      ok('an arrow bursts a pumpkin where it lies', sp.length === 1 && sp[0][1] === ITEMS.pumpkin.id && sp[0][5] === 0 && sp[0][6] === 0 && sp[0][7] === 1, sp);
      ok('it is gone until another grows', !((w.g.snapshot().pk >> i) & 1) && Math.abs(w.g.pk[i] - ITEMS.pumpkin.back) < 3, w.g.pk[i]);
      ok('nobody is hurt, and no bees', w.g.swarms.length === 0 && !w.ev.some((e) => e[0] === 'hit'));
      const g2 = mk([[0, 'fox']]); g2.g.gold.add(i); g2.where = { 1: [at.x, at.z] }; g2.step({}, 2);
      g2.step({ 1: [BTN.attack, at.yaw, at.pitch + off] }, 40); g2.step({ 1: [0, at.yaw, at.pitch + off] }, 40);
      const s2 = g2.ev.filter((e) => e[0] === 'splat');
      ok('a golden one shot where it lies bursts as gold, found by the archer', s2.length === 1 && s2[0][1] === ITEMS.gold.id && s2[0][7] === 1 && g2.p(1).stats.gold === 1 && !g2.g.gold.has(i), s2);
      done = true; break;
    }
    ok('some pumpkin on the map can be shot from 7 m', done);
  }
  { // A keg's blast.
    const w = mk([[1, 'mole']]), i = gourds(w)[0], h = w.g.map.pickups[i];
    w.g.explode({ x: h.x + 2, y: h.y + 0.5, z: h.z, team: 1, owner: 1 });
    ok('a blast beside one bursts it', w.g.pk[i] > 0 && w.g.events.some((e) => e[0] === 'splat' && e[1] === ITEMS.pumpkin.id && e[7] === 1), w.g.events.filter((e) => e[0] === 'splat'));
  }
  { // A golden one is for a player to find: a bot's blast leaves it where it lies, a player's does not.
    const w = mk([[1, 'mole'], [1, 'mole']]), i = gourds(w)[0], h = w.g.map.pickups[i];
    w.p(2).bot = { onHurt() {}, onDown() {}, onUp() {} }; w.g.gold.add(i);
    w.g.explode({ x: h.x + 2, y: h.y + 0.5, z: h.z, team: 1, owner: 2 });
    ok('a bot\'s blast leaves a golden pumpkin be', w.g.pk[i] === 0 && w.g.gold.has(i) && !w.p(2).stats.gold);
    ok('and a bot\'s shot passes it by', w.g.hiveOn(h.x + 3, h.y + GOURD.up, h.z, -1, 0, 0, 6, 0, 2) !== i && w.g.hiveOn(h.x + 3, h.y + GOURD.up, h.z, -1, 0, 0, 6, 0, 1) === i);
    w.g.explode({ x: h.x + 2, y: h.y + 0.5, z: h.z, team: 1, owner: 1 });
    ok('a player\'s blast bursts it, and they have found it', w.g.pk[i] > 0 && !w.g.gold.has(i) && w.p(1).stats.gold === 1);
  }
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
