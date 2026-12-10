// Health comes back between fights (REGEN), and the heavy blows throw whoever they catch back (SHOVE). Arg: repo root.
const root = process.argv[2] || '/home/jake/pinewars';
const { Game } = await import(root + '/server/game.js'); const { BTN, SIM_DT } = await import(root + '/shared/sim.js');
const { SPECIES, REGEN, SHOVE, LUNGE } = await import(root + '/shared/species.js'); const { groundHeight } = await import(root + '/shared/terrain.js');
const noop = () => {};
let fails = 0, n = 0; const ok = (w, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', w, x); } };
const X = 30, Z = 45;
const mk = (asp, dsp) => {
  const g = new Game(new Proxy({}, { get: () => noop }));
  g.addPlayer({ id: 1, name: 'a', team: 0, species: asp }); g.addPlayer({ id: 2, name: 'd', team: 1, species: dsp });
  g.phase = 'live'; g.phaseT = 1e4;
  const w = { g, A: g.players.get(1), D: g.players.get(2), seq: 0 };
  const put = (P, z, yaw) => Object.assign(P.st, { x: X, z, y: groundHeight(X, z) + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true });
  put(w.A, Z + 1.9, 0); put(w.D, Z, Math.PI); // the attacker faces -z, the other faces it
  return w;
};
// One step: the attacker's buttons, the other's; both stand where they are and look where they looked.
const tick = (w, ab = 0, db = 0) => { ++w.seq; w.g.queueInput(1, [[w.seq, 0, 0, 0, 0, ab, w.A.spawnN]]); w.g.queueInput(2, [[w.seq, 0, 0, Math.PI, 0, db, w.D.spawnN]]); w.g.step(); const e = w.g.events; w.g.events = []; return e; };
const run = (w, secs, ab = 0, db = 0) => { for (let i = 0; i < Math.round(secs / SIM_DT); i++) tick(w, ab, db); };

// ---- health comes back ----
{
  const w = mk('wolf', 'wolf'), max = SPECIES.wolf.hp;
  run(w, 0.5);
  w.g.damage(w.D, w.A, 50, 'wolf', {});
  ok('a blow lands', w.D.hp === max - 50, w.D.hp);
  run(w, REGEN.wait - 0.2);
  ok('nothing comes back at first', w.D.hp === max - 50, w.D.hp);
  run(w, 0.2 + 1);
  ok('left alone, it starts to', Math.abs(w.D.hp - (max - 50 + max * REGEN.rate * 1)) < max * REGEN.rate * 0.1, w.D.hp);
  // Another blow, this one held on the guard: the wait starts over.
  const at = w.D.hp; w.D.st.blocking = true;
  ok('a blow on the guard is stopped', w.g.damage(w.D, w.A, 10, 'wolf', { facing: 1, melee: true }) === true && w.D.hp === at);
  run(w, REGEN.wait - 0.2);
  ok('a blow on the guard starts the wait over', w.D.hp === at, [at, w.D.hp]);
  run(w, 0.3 + 1 / REGEN.rate);
  ok('it comes all the way back and stops there', w.D.hp === max, w.D.hp);
  ok('the one who was never hurt is as it was', w.A.hp === max, w.A.hp);
  // On the ground nothing comes back; a friend has to get them up.
  w.g.damage(w.D, w.A, max, 'wolf', {});
  ok('knocked down', w.D.st.down && w.D.hp === 0);
  run(w, REGEN.wait + 2);
  ok('nothing comes back on the ground', w.D.hp === 0 && w.D.alive && w.D.st.down, w.D.hp);
}

// ---- heavy blows throw them back ----
const far = (w, z0) => z0 - w.D.st.z; // how far the other has gone the way the blow went
{ // A combo on a fox (no guard): the two light blows leave it standing where it was; the third throws it back.
  const w = mk('wolf', 'fox'); w.D.hp = 1e4; const z0 = w.D.st.z; const at = []; let air = false;
  for (let i = 0; i < 75; i++) {
    const was = far(w, z0); // (before the step the blow lands in)
    const e = tick(w, [2, 8, 16, 24].includes(i) ? BTN.attack : 0);
    for (const x of e) if (x[0] === 'hit' && x[2] === 2) at.push({ heavy: x[6], i, was });
    if (at.length === 3 && !w.D.st.onGround) air = true;
  }
  ok('three blows land', at.length === 3 && at[2].heavy === 1 && !at[0].heavy && !at[1].heavy, at);
  ok('the light blows leave it where it stood', at[2].was < 0.1, at[2]?.was);
  ok('the heavy blow throws it back', far(w, z0) - at[2].was > 0.45 && far(w, z0) - at[2].was < 1.3, (far(w, z0) - at[2].was).toFixed(2));
  ok('and off its feet for a moment', air);
  ok('it lands and stays up', w.D.st.onGround && !w.D.st.down);
}
{ // A lunge, likewise.
  const w = mk('wolf', 'fox'); w.D.hp = 1e4; const z0 = w.D.st.z; let hit = null;
  for (let i = 0; i < 70; i++) { const e = tick(w, i >= 2 && i < 2 + Math.round((LUNGE.hold + LUNGE.full) / SIM_DT) + 2 ? BTN.attack : 0); for (const x of e) if (x[0] === 'hit' && x[2] === 2) hit = x; }
  ok('a lunge lands as a heavy blow', hit && hit[6] === 1, hit);
  ok('and throws it back', far(w, z0) > 0.45, far(w, z0).toFixed(2));
}
{ // Held on a guard, it moves nobody. (A lunge drawn only part of the way back: one drawn right back would smash
  // through, see reel-test.mjs.)
  const w = mk('wolf', 'wolf'); const z0 = w.D.st.z; let hit = null;
  for (let i = 0; i < 6; i++) tick(w, 0, BTN.block);
  for (let i = 0; i < 70; i++) { const e = tick(w, i >= 2 && i < 2 + Math.round((LUNGE.hold + LUNGE.full * 0.3) / SIM_DT) + 2 ? BTN.attack : 0, BTN.block); for (const x of e) if (x[0] === 'hit' && x[2] === 2) hit = x; }
  ok('a lunge held on the guard', hit && hit[4] >= 1, hit);
  ok('throws nobody', Math.abs(far(w, z0)) < 0.1, far(w, z0).toFixed(2));
}
ok('the numbers are sane', SHOVE.speed > 3.5 && SHOVE.up > 0 && REGEN.wait > 0 && REGEN.rate > 0);
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(fails ? 1 : 0);
