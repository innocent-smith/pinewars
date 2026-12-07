// The Beaver, by the rules: the stick crossbow's spray, and barricades. Arg: repo root.
const root = process.argv[2] || '/home/jake/pinewars';
const { Game } = await import(root + '/server/game.js');
const { BTN } = await import(root + '/shared/sim.js');
const { SPECIES, BAR } = await import(root + '/shared/species.js');
const { groundHeight } = await import(root + '/shared/terrain.js');
const noop = () => {};
let fails = 0, n = 0;
const ok = (w, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', w, x); } };
const X = 30, Z = 45, W = SPECIES.beaver.weapon;
const mk = (list) => {
  const g = new Game(new Proxy({}, { get: () => noop }));
  list.forEach(([team, sp], i) => g.addPlayer({ id: i + 1, name: 'p', team, species: sp }));
  g.phase = 'live'; g.phaseT = 1e4;
  const seq = {}, ev = [];
  return { g, ev, p: (i) => g.players.get(i), step(inp = {}, k = 1) { for (let q = 0; q < k; q++) { for (const P of g.players.values()) { const c = inp[P.id] || [0, 0, P.st.yaw, 0, 0]; seq[P.id] = (seq[P.id] || 0) + 1; g.queueInput(P.id, [[seq[P.id], c[0], c[1], c[2], c[4] || 0, c[3], P.spawnN]]); } g.step(); ev.push(...g.events); g.events = []; } } };
};
const put = (P, x, z, yaw = 0) => Object.assign(P.st, { x, z, y: groundHeight(x, z) + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true });
const evs = (w, k) => w.ev.filter((e) => e[0] === k);
const standing = (w) => w.g.world.barsUp();

// ---- the spray, by range ----
const at = {};
for (const d of [1.5, 3, 6, 9, 12, 14.5, 17]) {
  let sum = 0;
  for (let s = 0; s < 6; s++) {
    const w = mk([[0, 'beaver'], [1, 'badger']]);
    put(w.p(1), X, Z); put(w.p(2), X, Z - d, Math.PI);
    w.p(1).st.swingN = s * 37; // a few different spray patterns
    w.step({}, 2);
    w.step({ 1: [0, 0, 0, BTN.attack, -0.02] }, 1); w.step({}, 2);
    sum += SPECIES.badger.hp - w.p(2).hp;
    if (s === 0) ok(`one shot at ${d} m`, evs(w, 'shot').length === 1, evs(w, 'shot').length);
  }
  at[d] = sum / 6;
}
console.log('beaver spray on a badger, average damage by range:', Object.entries(at).map(([d, v]) => `${d} m ${v.toFixed(0)}`).join(', '));
ok('point blank: most of the bundle', at[1.5] > 55 && at[1.5] <= W.sticks * W.dmg * W.head + 1, at[1.5]);
ok('falls away with range', at[1.5] >= at[6] && at[6] > at[12] && at[12] >= at[14.5], at);
ok('nothing past its range', at[17] === 0, at[17]);

// ---- a guard from the front stops it all ----
{
  const w = mk([[0, 'beaver'], [1, 'wolf']]);
  put(w.p(1), X, Z); put(w.p(2), X, Z - 2, Math.PI);
  w.step({ 2: [0, 0, Math.PI, BTN.block] }, 12); // (up well before the shot: a guard raised just before it is a perfect block)
  w.step({ 1: [0, 0, 0, BTN.attack, -0.02], 2: [0, 0, Math.PI, BTN.block] }); w.step({ 2: [0, 0, Math.PI, BTN.block] }, 2);
  ok('guarded: no harm', w.p(2).hp === SPECIES.wolf.hp, w.p(2).hp);
  ok('guarded: worn', w.p(2).st.guard < SPECIES.wolf.block.guard - 30, w.p(2).st.guard);
}
// ---- held down, a shot every reload ----
{
  const w = mk([[0, 'beaver'], [1, 'wolf']]);
  put(w.p(1), X, Z); put(w.p(2), X + 40, Z);
  w.step({ 1: [0, 0, 0, BTN.attack] }, 30 * 4);
  const k = evs(w, 'shot').length, want = 1 + Math.floor(4 / W.nock);
  ok('held: one per reload', k === want, [k, want]);
  // The beaver's own guard up: no shooting from behind it.
  const w2 = mk([[0, 'beaver'], [1, 'wolf']]); put(w2.p(1), X, Z); put(w2.p(2), X + 40, Z);
  w2.step({ 1: [0, 0, 0, BTN.attack | BTN.block] }, 30);
  ok('not from behind a guard', evs(w2, 'shot').length === 0, evs(w2, 'shot').length);
}

// ---- barricades ----
const build = (w, id = 1, yaw = w.p(id).st.yaw) => { const st = w.p(id).st; st.cd = 0; st.uses = 1; w.step({ [id]: [0, 0, yaw, BTN.ability] }); w.step({ [id]: [0, 0, yaw, 0] }); };
{
  // Up in the open: all five sections, across the way it faces, a little in front.
  const w = mk([[0, 'beaver'], [1, 'wolf'], [1, 'fox']]);
  put(w.p(1), X, Z); put(w.p(2), X + 30, Z); put(w.p(3), X - 30, Z);
  build(w);
  const up = standing(w);
  ok('built: one barricade', up.length === 1 && evs(w, 'bar').length === 1, up.length);
  ok('built: every section', up[0]?.segs.every(Boolean), up[0]?.segs);
  const mid = up[0].segs[2];
  ok('built: straight ahead', Math.abs(mid[0] - X) < 0.01 && Math.abs(mid[2] - (Z - BAR.dist)) < 0.01, mid);
  ok('skill used', w.p(1).st.uses === 0 && w.p(1).st.cd > 0);
  // A wolf charging through it is stopped short.
  put(w.p(2), X, Z - 5, Math.PI);
  let closest = 9;
  for (let i = 0; i < 60; i++) { w.step({ 2: [0, 1, Math.PI, 0] }); closest = Math.min(closest, Math.abs(w.p(2).st.z - Z)); }
  ok('blocks the way', closest > BAR.dist + 0.1, closest);
  // So is someone coming at it slantwise along it.
  put(w.p(2), X - 3, Z - 4, Math.PI * 0.75);
  for (let i = 0; i < 60; i++) w.step({ 2: [0, 1, Math.PI * 0.75, 0] });
  ok('no slipping past at a slant', w.p(2).st.z < Z - 1.0 || Math.abs(w.p(2).st.x - X) > 2.3, [w.p(2).st.x - X, w.p(2).st.z - Z]);
  // An arrow at the beaver sticks in it instead.
  put(w.p(2), X + 30, Z); put(w.p(3), X, Z - 12, Math.PI);
  const hp0 = w.p(1).hp;
  w.step({ 3: [0, 0, Math.PI, BTN.attack, 0.02] }, 30); w.step({ 3: [0, 0, Math.PI, 0, 0.02] }, 30);
  const st = evs(w, 'stick');
  ok('stops arrows', w.p(1).hp === hp0 && st.length === 1 && w.g.world.pieces[st[0][6]]?.k === 'sticks', [w.p(1).hp, st]);
  const hp1 = w.g.world.hp[st[0]?.[6]];
  ok('the arrow wore it a little', hp1 < BAR.hp && hp1 > BAR.hp - 30, hp1);
  const ids = w.g.world.barIds(up[0].b);
  ok('one pool for every section', ids.every((id) => w.g.world.hp[id] === hp1), ids.map((id) => w.g.world.hp[id]));
  // Hacked at, it all comes down together.
  put(w.p(2), X + 0.6, Z - BAR.dist - 1.3, Math.PI);
  let swings = 0;
  for (let i = 0; i < 30 * 20 && standing(w).length; i++) { w.step({ 2: [0, 0, Math.PI, i % 6 === 0 ? BTN.attack : 0, -0.25] }); }
  swings = evs(w, 'sw').length;
  const pb = evs(w, 'pb').at(-1);
  ok('smashed: all of it at once', !standing(w).length && pb && pb[1].length === BAR.segs, pb);
  console.log(`a wolf took ${swings} swings to smash a barricade (${BAR.hp} hp)`);
  ok('smashed: about right', swings >= 6 && swings <= 14, swings);
  ok('nav forgets it', [...w.g.nav.extra.values()].every((a) => !a.length) || w.g.nav.extra.size === 0);
}
{
  // Two each: a third takes the oldest down.
  const w = mk([[0, 'beaver'], [1, 'wolf']]);
  put(w.p(1), X, Z); put(w.p(2), X + 40, Z);
  build(w, 1, 0); w.p(1).st.x = X + 8; build(w, 1, 0); w.p(1).st.x = X + 16; build(w, 1, 0);
  const up = standing(w);
  ok('two standing per beaver', up.length === 2, up.length);
  ok('the first one went', up.every((u) => u.segs[2][0] > X + 4), up.map((u) => u.segs[2][0]));
  ok('told as crumbling', evs(w, 'pb').some((e) => e[6] === 1));
}
{
  // Up against the palisade: no room, so nothing happens (and the skill isn't spent).
  const w = mk([[1, 'beaver'], [0, 'wolf']]), F = w.g.map.fort;
  put(w.p(2), X + 40, Z);
  put(w.p(1), F.x0 + 0.9, -20, Math.PI / 2); w.p(1).st.y = w.g.world.groundAt(F.x0 + 0.9, -20, 0.45, 9);
  w.p(1).st.cd = 0; w.p(1).st.uses = 1;
  w.step({ 1: [0, 0, Math.PI / 2, BTN.ability] }); w.step({ 1: [0, 0, Math.PI / 2, 0] });
  ok('no room by the wall', standing(w).length === 0 && w.p(1).st.uses === 1, [standing(w).length, w.p(1).st.uses]);
  // Facing into the fort from there, plenty.
  build(w, 1, -Math.PI / 2);
  ok('room the other way', standing(w).length === 1, standing(w).length);
}
{
  // Put up on top of someone in the open: they're shoved out the far side, whichever side they were nearer.
  for (const [d, side] of [[BAR.dist + 0.15, 1], [BAR.dist - 0.25, 1]]) {
    const w = mk([[0, 'beaver'], [1, 'wolf']]);
    put(w.p(1), X, Z); put(w.p(2), X + 0.3, Z - d, Math.PI);
    build(w); w.step({}, 10);
    const q = w.p(2).st, along = Z - q.z;
    ok(`shoved clear from ${d.toFixed(2)} m`, standing(w)[0]?.segs.filter(Boolean).length === BAR.segs && (side > 0 ? along > BAR.dist + 0.3 : along < BAR.dist - 0.3), [along, standing(w)[0]?.segs.filter(Boolean).length]);
  }
}
{
  // Bodies in the way that can't be moved (a tree behind them, the beaver in front): too little left, so nothing goes up,
  // the skill comes back, and the beaver's older barricades stay standing.
  const w = mk([[0, 'beaver'], [1, 'wolf'], [1, 'wolf'], [1, 'wolf']]);
  put(w.p(1), X, Z); put(w.p(2), X + 40, Z); put(w.p(3), X + 40, Z + 3); put(w.p(4), X + 40, Z + 6);
  build(w, 1, 0); w.p(1).st.x = X + 8; build(w, 1, 0);
  const before = standing(w).length;
  put(w.p(1), X - 20, Z);
  for (const [i, dx] of [[2, -0.68], [3, 0], [4, 0.68]]) put(w.p(i), X - 20 + dx, Z - BAR.dist, Math.PI);
  const trees = w.g.world.circles, fake = []; // walls of trunks just beyond them, so out the far side is no way out either
  for (const dx of [-1.4, -0.7, 0, 0.7, 1.4]) { const c = { x: X - 20 + dx, z: Z - BAR.dist - 0.95, r: 0.35, y0: -50, y1: 50 }; trees.push(c); fake.push(c); w.g.world._insert(w.g.world.cgrid, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r, trees.length - 1); }
  for (const dx of [-1.4, -0.7, 0, 0.7, 1.4]) { const c = { x: X - 20 + dx, z: Z - BAR.dist + 0.95, r: 0.35, y0: -50, y1: 50 }; trees.push(c); w.g.world._insert(w.g.world.cgrid, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r, trees.length - 1); }
  const st = w.p(1).st; st.cd = 0; st.uses = 1; const ev0 = w.ev.length;
  w.step({ 1: [0, 0, 0, BTN.ability] }); w.step({ 1: [0, 0, 0, 0] });
  const evn = w.ev.slice(ev0);
  ok('hemmed in: nothing goes up', standing(w).length === before && !evn.some((e) => e[0] === 'bar') && evn.some((e) => e[0] === 'nobar'), [standing(w).length, before, evn.map((e) => e[0])]);
  ok('hemmed in: the skill comes back', st.uses === 1 && st.cd === 0, [st.uses, st.cd]);
}
{
  // A bot heading for a spot right by its own side's barricade (where foes stand to hack at it) still finds a way there.
  const w = mk([[0, 'beaver'], [1, 'wolf']]);
  put(w.p(1), X, Z); put(w.p(2), X + 40, Z);
  build(w);
  const nav = w.g.nav, goal = [X, Z - BAR.dist - 0.6];
  ok('own barricade: goal next to it is reachable', !!nav.path(X + 6, Z - 8, goal[0], goal[1], 1.2, 9000, 0), 'null');
  ok('own barricade: not a way through', nav.cost(nav.idx(X, Z - BAR.dist), 1.2, 0) === Infinity && nav.cost(nav.idx(X, Z - BAR.dist), 1.2, 1) < Infinity);
}
{
  // Never through the palisade: someone hugging the wall where a barricade goes up stays on their side of it.
  const sweep = (inside) => {
    let bad = 0, n = 0;
    for (const x of [-12, -7.3, -3.1, 9.8, 13.6]) for (let k = 0; k < 6; k++) {
      const w = mk([[1, 'beaver'], [0, 'wolf']]), F = w.g.map.fort, gy = (x, z) => w.g.world.groundAt(x, z, 0.45, 9);
      const wz = inside ? F.z1 - 0.62 - k * 0.06 : F.z1 + 0.62 + k * 0.06, bz = inside ? wz - BAR.dist - 0.05 : wz + BAR.dist + 0.05, yaw = inside ? Math.PI : 0;
      Object.assign(w.p(1).st, { x, z: bz, y: gy(x, bz), vx: 0, vy: 0, vz: 0, yaw, onGround: true });
      Object.assign(w.p(2).st, { x: x + 0.1, z: wz, y: gy(x, wz), vx: 0, vy: 0, vz: 0, yaw: 0, onGround: true });
      build(w, 1, yaw); w.step({}, 30);
      if (!standing(w).length) continue;
      n++; if (inside ? w.p(2).st.z > F.z1 - 0.2 : w.p(2).st.z < F.z1 + 0.2) bad++;
    }
    return [bad, n];
  };
  const a = sweep(true), b = sweep(false);
  ok('not shoved out through the wall', a[0] === 0 && a[1] > 5, a); ok('not shoved in through the wall', b[0] === 0 && b[1] > 5, b);
}
{
  // Its own side can't break it; the other side can. And where it stands is exactly where every page has it.
  const w = mk([[0, 'beaver'], [0, 'wolf'], [1, 'wolf']]);
  put(w.p(1), X, Z); put(w.p(2), X + 0.6, Z - BAR.dist - 1.3, Math.PI); put(w.p(3), X + 40, Z);
  build(w);
  for (let i = 0; i < 90; i++) w.step({ 2: [0, 0, Math.PI, i % 6 === 0 ? BTN.attack : 0, -0.25] });
  ok('own side: no harm', standing(w)[0]?.hp === BAR.hp, standing(w)[0]?.hp);
  const e = evs(w, 'bar')[0], u = standing(w)[0];
  ok('placed to the centimetre the pages get', e && u.segs.every((g, k) => !g || (Math.round(g[0] * 100) === e[3 + k][0] && Math.round(g[2] * 100) === e[3 + k][2] && Math.abs(g[0] * 100 - e[3 + k][0]) < 1e-6)), e && e.slice(3, 5));
  put(w.p(2), X + 40, Z); put(w.p(3), X + 0.6, Z - BAR.dist - 1.3, Math.PI);
  for (let i = 0; i < 90; i++) w.step({ 3: [0, 0, Math.PI, i % 6 === 0 ? BTN.attack : 0, -0.25] });
  ok('other side: it takes the blows', (standing(w)[0]?.hp ?? 0) < BAR.hp, standing(w)[0]?.hp);
  // Round two starting in the same tick as a barricade went up: no news of it after the fresh start.
  w.g.events.push(['bar', 0, 1, 0, 0, 0, 0, 0]);
  w.g.startRound(1);
  ok('round start drops news of old pieces', !w.g.events.some((e) => e[0] === 'bar') && !standing(w).length);
}
{
  // A keg takes it as one blow, not one per section.
  const w = mk([[0, 'beaver'], [1, 'mole']]);
  put(w.p(1), X, Z); put(w.p(2), X + 40, Z);
  build(w);
  const b = standing(w)[0];
  w.g.explode({ x: X, y: groundHeight(X, Z - BAR.dist) + 0.5, z: Z - BAR.dist - 2.5, team: 1, owner: 2 });
  const left = standing(w)[0]?.hp ?? 0;
  console.log(`a keg 2.5 m off left ${left.toFixed(0)} of ${BAR.hp}`);
  ok('a keg: one blow', left > 0 && left < BAR.hp, left);
}
{
  // Bots: a beaver bot fights with it, and gets a barricade up now and then. (A whole bot battle, sides of 4, on a
  // fixed seed so it comes out the same every time.)
  let sd = 4242; Math.random = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
  const g = new Game(new Proxy({}, { get: () => noop }));
  for (let i = 0; i < 8; i++) g.addPlayer({ id: i + 1, name: 'b', team: i % 2, species: i < 4 ? 'beaver' : ['wolf', 'fox', 'badger', 'mole'][i % 4], bot: true });
  for (const P of g.players.values()) P.bot.onSpawn = () => {};
  let shots = 0, bars = 0, hits = 0;
  for (let t = 0; t < 30 * 200 && !g.over; t++) { g.step(); for (const e of g.events) { if (e[0] === 'shot') shots++; if (e[0] === 'bar') bars++; if (e[0] === 'hit' && g.players.get(e[1])?.st?.species === 'beaver') hits++; } g.events = []; if (g.phase === 'end') break; }
  console.log(`bot battle: beavers shot ${shots} times, hit ${hits}, built ${bars} barricades`);
  ok('bots shoot', shots > 10, shots); ok('bots hit', hits > 3, hits); ok('bots build', bars > 0, bars);
}
console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks pass`);
process.exit(fails ? 1 : 0);
