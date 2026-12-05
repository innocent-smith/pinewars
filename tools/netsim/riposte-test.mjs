// Hitting back, by the rules: a guarded blow ends the combo, and the guard's owner may riposte. Arg: repo root.
// Also prints, for each pair, how long after a block the defender can press and still be sure of landing the
// riposte on an attacker who gets its guard up the moment its swing is done.
const root = process.argv[2] || '/home/jake/pinewars';
const { Game } = await import(root + '/server/game.js'); const { BTN, SIM_DT } = await import(root + '/shared/sim.js');
const { SPECIES, RIPOSTE, KICK, swingDef } = await import(root + '/shared/species.js'); const { groundHeight } = await import(root + '/shared/terrain.js');
const noop = () => {};
let fails = 0, n = 0; const ok = (w, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', w, x); } };
const mk = (asp, dsp, third) => {
  const g = new Game(new Proxy({}, { get: () => noop }));
  g.addPlayer({ id: 1, name: 'a', team: 0, species: asp }); g.addPlayer({ id: 2, name: 'd', team: 1, species: dsp });
  if (third) g.addPlayer({ id: 3, name: 'c', team: 1, species: third });
  g.phase = 'live'; g.phaseT = 1e4;
  return { g, A: g.players.get(1), D: g.players.get(2), C: g.players.get(3), seq: { 1: 0, 2: 0, 3: 0 }, ev: [] };
};
const put = (P, x, z, yaw) => Object.assign(P.st, { x, z, y: groundHeight(x, z) + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true });
const X = 30, Z = 45; // the attacker at Z+dist faces -z (yaw 0); the defender at Z faces it (yaw pi)
const tick = (w, ab, db, dist = 1.8, cb = 0) => {
  put(w.A, X, Z + dist, 0); put(w.D, X, Z, Math.PI); if (w.C) put(w.C, X + 0.9, Z + 0.2, Math.PI);
  w.g.queueInput(1, [[++w.seq[1], 0, 0, 0, 0, ab, w.A.spawnN]]); w.g.queueInput(2, [[++w.seq[2], 0, 0, Math.PI, 0, db, w.D.spawnN]]);
  if (w.C) w.g.queueInput(3, [[++w.seq[3], 0, 0, Math.PI, 0, cb, w.C.spawnN]]);
  w.g.step(); const e = w.g.events; w.g.events = []; w.ev.push(...e); return e;
};
const swings = (ev, id) => ev.filter((e) => e[0] === 'sw' && e[1] === id).map((e) => e[2]);
const hits = (ev, att, tgt) => ev.filter((e) => e[0] === 'hit' && e[1] === att && e[2] === tgt);
const raise = (w) => { for (let i = 0; i < 4; i++) tick(w, 0, BTN.block); w.ev = []; };
// Press on tick 2 and again on `again` (a press during the swing queues the next blow).
const attack = (w, db, steps = 60, again = [8, 16, 24]) => { for (let i = 0; i < steps; i++) tick(w, i === 2 || again.includes(i) ? BTN.attack : 0, typeof db === 'function' ? db(i) : db); };

for (const sp of ['wolf', 'badger', 'hare', 'mole']) {
  // Unguarded: the presses chain into the full combo, as before.
  { const w = mk(sp, 'fox'); w.D.hp = 1e4; attack(w, 0, 90, [6, 12, 18, 24, 30, 36]); const k = swings(w.ev, 1); ok(`${sp} unguarded: combo runs 1,2,3`, k.slice(0, 3).join() === '1,2,3', k); ok(`${sp} not foiled`, !w.A.st.foil); }
  // Guarded: the first blow ends the combo; the queued press only starts a fresh one once the swing is through.
  { const w = mk(sp, 'wolf'); raise(w); let strikeAt = -1, nextAt = -1; for (let i = 0; i < 90; i++) { const e = tick(w, i === 2 || (i > 2 && i % 4 === 0) ? BTN.attack : 0, BTN.block); for (const x of e) if (x[0] === 'sw' && x[1] === 1) { if (strikeAt < 0) strikeAt = i; else if (nextAt < 0) nextAt = i; } if (i === strikeAt) ok(`${sp} guarded: foiled`, w.A.st.foil && !w.A.st.queued, [w.A.st.foil, w.A.st.queued]); }
    const k = swings(w.ev, 1); ok(`${sp} guarded: no chain, a fresh combo`, k[0] === 1 && k[1] === 1, k);
    const d = swingDef(SPECIES[sp].weapon, 0); const gap = (nextAt - strikeAt) * SIM_DT; ok(`${sp} guarded: sits out the swing`, gap >= d.recover + swingDef(SPECIES[sp].weapon, 0).windup - 0.05, [gap.toFixed(2), (d.recover + d.windup).toFixed(2)]);
    ok(`${sp} guarded: defender untouched until the guard breaks`, w.D.hp === SPECIES.wolf.hp || w.ev.some((x) => x[0] === 'gb'), w.D.hp); }
}
// The riposte: inside the window the attack button answers at once, guard up or not, quicker than a first blow.
for (const held of [true, false]) {
  const w = mk('wolf', 'wolf'); raise(w); let at = -1;
  for (let i = 0; i < 60; i++) { const e = tick(w, i === 2 ? BTN.attack : 0, at >= 0 && i === at + 3 ? BTN.attack | (held ? BTN.block : 0) : at >= 0 && !held ? 0 : BTN.block); if (at < 0 && e.some((x) => x[0] === 'hit' && x[2] === 2 && x[4])) { at = i; ok('window opens', Math.abs(w.D.st.ripT - RIPOSTE.window) < 0.05, w.D.st.ripT); } if (at >= 0 && i === at + 3) ok(`riposte starts (guard ${held ? 'held' : 'let go'})`, w.D.st.combo === 4 && w.D.st.swing >= 0 && !w.D.st.blocking, [w.D.st.combo, w.D.st.swing]); }
  const r = hits(w.ev, 2, 1); ok(`riposte lands (guard ${held ? 'held' : 'let go'})`, r.length === 1 && r[0][3] === SPECIES.wolf.weapon.dmg && r[0][9] === 1, r); ok('as a riposte strike', swings(w.ev, 2)[0] === 5, swings(w.ev, 2));
}
{ // Its wind-up is the weapon's, shortened.
  for (const sp of ['wolf', 'badger', 'hare', 'mole']) { const W = SPECIES[sp].weapon; ok(`${sp} riposte quicker`, Math.abs(swingDef(W, 4).windup - W.windup * RIPOSTE.wind) < 1e-9 && swingDef(W, 4).recover === swingDef(W, 0).recover); }
}
{ // Too late: an ordinary first blow.
  const w = mk('wolf', 'wolf'); raise(w); let at = -1; for (let i = 0; i < 70; i++) { const e = tick(w, i === 2 ? BTN.attack : 0, at >= 0 && i === at + 20 ? BTN.attack : at >= 0 && i > at + 18 ? 0 : BTN.block); if (at < 0 && e.some((x) => x[0] === 'hit' && x[2] === 2)) at = i; if (at >= 0 && i === at + 20) ok('late press: a plain first blow', w.D.st.combo === 0 && w.D.st.swing >= 0, [w.D.st.combo]); }
}
{ // A combo carries on from a riposte, as from a first blow.
  const w = mk('wolf', 'wolf'); w.A.hp = 1e4; raise(w); let at = -1; for (let i = 0; i < 80; i++) { const e = tick(w, i === 2 ? BTN.attack : 0, at >= 0 && (i === at + 2 || i === at + 8 || i === at + 16) ? BTN.attack : at >= 0 ? 0 : BTN.block); if (at < 0 && e.some((x) => x[0] === 'hit' && x[2] === 2)) at = i; }
  ok('riposte, then 2, then 3', swings(w.ev, 2).join() === '5,2,3', swings(w.ev, 2));
}
{ // Holding the button through a riposte doesn't make it a lunge.
  const w = mk('wolf', 'wolf'); w.A.hp = 1e4; raise(w); let at = -1; for (let i = 0; i < 60; i++) { const e = tick(w, i === 2 ? BTN.attack : 0, at >= 0 && i >= at + 2 ? BTN.attack : BTN.block); if (at < 0 && e.some((x) => x[0] === 'hit' && x[2] === 2)) at = i; }
  ok('held riposte still strikes', swings(w.ev, 2)[0] === 5 && w.D.st.lungeC < 0, [swings(w.ev, 2), w.D.st.lungeC]);
}
{ // An arrow or a kick held on the guard gives no riposte; nor does a blow that breaks it (the attacker earned that).
  const w = mk('fox', 'wolf'), dist = 14; raise(w); const ay = groundHeight(X, Z + dist) + 1.32, pitch = Math.atan2(groundHeight(X, Z) + 0.95 - ay, dist) + 0.5 * 9.8 * (dist / 64) ** 2 / dist;
  let seenRip = 0; for (let i = 0; i < 60; i++) { put(w.A, X, Z + dist, 0); put(w.D, X, Z, Math.PI); w.g.queueInput(1, [[++w.seq[1], 0, 0, 0, pitch, i < 28 ? BTN.attack : 0, w.A.spawnN]]); w.g.queueInput(2, [[++w.seq[2], 0, 0, Math.PI, 0, BTN.block, w.D.spawnN]]); w.g.step(); w.ev.push(...w.g.events); w.g.events = []; seenRip = Math.max(seenRip, w.D.st.ripT); }
  ok('arrow: no window', seenRip === 0 && hits(w.ev, 1, 2).some((x) => x[4]), [seenRip, hits(w.ev, 1, 2)]);
  const k = mk('fox', 'wolf'); raise(k); for (let i = 0; i < 20; i++) tick(k, 0, BTN.block, 1.4); for (let i = 0; i < 12; i++) tick(k, i === 1 ? BTN.block : 0, BTN.block, 1.4); ok('kick: no window', k.D.st.ripT === 0 && k.ev.some((x) => x[0] === 'kick' && x[2] === 2), [k.D.st.ripT]);
  const b = mk('wolf', 'wolf'); raise(b); b.D.st.guard = 10; let foiled = null; for (let i = 0; i < 20; i++) { tick(b, i === 2 ? BTN.attack : 0, BTN.block); if (b.ev.some((x) => x[0] === 'gb') && foiled == null) foiled = b.A.st.foil; } ok('guard broken: no window, attacker not foiled', b.D.st.ripT === 0 && foiled === false, [b.D.st.ripT, foiled]);
}
{ // Guarded by one, caught another: the blow did its work, so no foil.
  const w = mk('badger', 'wolf', 'hare'); w.C.hp = 1e4; raise(w); for (let i = 0; i < 16; i++) tick(w, i === 2 ? BTN.attack : 0, BTN.block, 1.8, 0);
  const g = hits(w.ev, 1, 2), c = hits(w.ev, 1, 3); ok('cleave: one guarded, one hit', g.length === 1 && g[0][4] === 1 && c.length === 1 && !c[0][4], [g, c]); ok('cleave: not foiled', !w.A.st.foil);
}
{ // Knocked down or dropping everything clears the window.
  const w = mk('wolf', 'wolf'); raise(w); for (let i = 0; i < 12; i++) tick(w, i === 2 ? BTN.attack : 0, BTN.block); ok('window open', w.D.st.ripT > 0); w.g.fell(w.D, w.A, 'wolf'); ok('down: window gone', w.D.st.ripT === 0 && !w.D.st.foil);
}
// How long after the block the defender may press and still land it, the attacker guarding the moment it can.
console.log('Sure riposte: latest press after the block (ms), attacker raising its guard as soon as its swing ends');
const sps = ['wolf', 'badger', 'hare', 'mole'];
console.log('attacker \\ defender  ' + sps.map((s) => s.padStart(7)).join(''));
for (const asp of sps) {
  const row = [];
  for (const dsp of sps) {
    let last = -1;
    for (let wait = 0; wait <= 20; wait++) {
      const w = mk(asp, dsp); w.A.hp = 1e4; raise(w); let at = -1;
      for (let i = 0; i < 70; i++) { const e = tick(w, i === 2 ? BTN.attack : BTN.block, at >= 0 && i === at + wait ? BTN.attack | BTN.block : at >= 0 && i > at + wait ? 0 : BTN.block); if (at < 0 && e.some((x) => x[0] === 'hit' && x[2] === 2 && x[4])) at = i; }
      const r = hits(w.ev, 2, 1); if (r.length && !r[0][4]) last = wait;
    }
    row.push(last < 0 ? '  never' : String(Math.round(last * SIM_DT * 1000)).padStart(7));
  }
  console.log(asp.padEnd(20) + row.join(''));
}
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(0);
