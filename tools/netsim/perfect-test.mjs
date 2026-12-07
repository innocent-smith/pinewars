// The perfect block, by the rules: a guard raised on a fresh press just before the blow costs nothing, staggers
// whoever swung and makes the riposte hit harder; a guard that was up already works as it always did. Arg: repo root.
const root = process.argv[2] || '/home/jake/pinewars';
const { Game } = await import(root + '/server/game.js'); const { BTN, SIM_DT } = await import(root + '/shared/sim.js');
const { SPECIES, PERFECT, RIPOSTE } = await import(root + '/shared/species.js'); const { groundHeight } = await import(root + '/shared/terrain.js');
const noop = () => {};
let fails = 0, n = 0; const ok = (w, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', w, x); } };
const mk = (asp, dsp) => {
  const g = new Game(new Proxy({}, { get: () => noop }));
  g.addPlayer({ id: 1, name: 'a', team: 0, species: asp }); g.addPlayer({ id: 2, name: 'd', team: 1, species: dsp });
  g.phase = 'live'; g.phaseT = 1e4;
  const w = { g, A: g.players.get(1), D: g.players.get(2), seq: { 1: 0, 2: 0 }, ev: [] };
  w.A.hp = w.D.hp = 1e4;
  return w;
};
const put = (P, x, z, yaw) => Object.assign(P.st, { x, z, y: groundHeight(x, z) + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true });
const X = 30, Z = 45; // the attacker at Z+dist faces -z (yaw 0); the defender at Z faces it (yaw pi)
const send = (w, ab, db, ap = 0) => {
  w.g.queueInput(1, [[++w.seq[1], 0, 0, 0, ap, ab, w.A.spawnN]]); w.g.queueInput(2, [[++w.seq[2], 0, 0, Math.PI, 0, db, w.D.spawnN]]);
  w.g.step(); const e = w.g.events; w.g.events = []; w.ev.push(...e); return e;
};
// A step with both stood where they started (so nobody drifts or is shoved out of reach).
const tick = (w, ab, db, dist = 1.8) => { put(w.A, X, Z + dist, 0); put(w.D, X, Z, Math.PI); return send(w, ab, db); };
const AT = 16; // the step the attacker presses on, late enough for the defender to have raised a guard well before
// One blow from the attacker; the defender's buttons step by step from db(i). What the blow did, and how things stood right after.
const duel = (asp, dsp, db, { steps = AT + 40, pre } = {}) => {
  const w = mk(asp, dsp); if (pre) pre(w);
  let hit = null, at = -1, after = null;
  for (let i = 0; i < steps; i++) {
    const e = tick(w, i === AT ? BTN.attack : 0, db(i, at));
    const h = e.find((x) => x[0] === 'hit' && x[1] === 1 && x[2] === 2);
    if (h && !hit) { hit = h; at = i; after = { stun: w.A.st.stunT, guard: w.D.st.guard, rip: w.D.st.ripT }; }
  }
  return { w, hit, at, after };
};
const from = (r) => (i) => (i >= r ? BTN.block : 0);
const WIN = Math.round(PERFECT.window / SIM_DT); // the window, in steps

for (const sp of ['wolf', 'badger', 'hare', 'mole']) {
  const W = SPECIES[sp].weapon, full = SPECIES.wolf.block.guard;
  // A guard that was up already: the blow is stopped and wears it, as ever; nobody is staggered.
  const held = duel(sp, 'wolf', from(0));
  const S = held.at;
  ok(`${sp}: a guard held early is an ordinary block`, held.hit && held.hit[4] === 1 && held.hit[7] > 0 && held.after.stun === 0 && held.after.guard < full, [held.hit, held.after]);
  // Raised on step r, the blow landing on step S (the attacker's step comes first, so the guard must be up by S-1):
  // too late it lands clean, inside the window it's perfect, and before that it's an ordinary block.
  let perfect = 0, wrong = [];
  for (let r = S - WIN - 4; r <= S + 1; r++) {
    const d = duel(sp, 'wolf', from(r)), k = S - 1 - r, want = k < 0 ? 0 : k < WIN ? 2 : 1;
    if (!d.hit || d.hit[4] !== want) wrong.push([r - S, d.hit && d.hit[4], want]);
    if (d.hit && d.hit[4] === 2) {
      perfect++;
      if (d.hit[7] !== 0 || d.after.guard !== full || !(d.after.stun > PERFECT.stagger - 0.1) || !(d.after.rip > 0) || d.hit[3] !== 0) wrong.push(['after', r - S, d.hit, d.after]);
    }
  }
  ok(`${sp}: perfect inside the window, ordinary before it, a clean hit after`, !wrong.length, wrong);
  ok(`${sp}: the window is ${WIN} steps`, perfect === WIN, perfect);
  void W;
}
{ // It gives some of a worn guard back (and takes none).
  const S = duel('wolf', 'wolf', from(0)).at, full = SPECIES.wolf.block.guard;
  const d = duel('wolf', 'wolf', from(S - 3), { pre: (w) => { w.D.st.guard = 100; w.D.st.guardT = 9; } });
  ok('a perfect block gives guard back', d.hit && d.hit[4] === 2 && d.after.guard === 100 + Math.round(full * PERFECT.back), [d.hit, d.after]);
}
{ // The answer to it hits harder, and the one who swung can't get a guard up in time: they're still reeling.
  const S = duel('wolf', 'wolf', from(0)).at;
  const w = mk('wolf', 'wolf'); let at = -1;
  for (let i = 0; i < AT + 50; i++) {
    const e = tick(w, i === AT ? BTN.attack : i > AT ? BTN.block : 0, at >= 0 && i === at + 3 ? BTN.attack : i >= S - 3 && at < 0 ? BTN.block : 0);
    if (at < 0 && e.some((x) => x[0] === 'hit' && x[2] === 2 && x[4] === 2)) at = i;
  }
  const r = w.ev.filter((x) => x[0] === 'hit' && x[1] === 2 && x[2] === 1);
  ok('riposte off a perfect block: harder, and marked', r.length === 1 && r[0][3] === Math.round(SPECIES.wolf.weapon.dmg * PERFECT.rip) && r[0][9] === 2 && !r[0][4], r);
  // Off an ordinary block it's the plain riposte, and an attacker holding its guard can stop a late one.
  const o = mk('wolf', 'wolf'); let ot = -1;
  for (let i = 0; i < AT + 50; i++) {
    const e = tick(o, i === AT ? BTN.attack : 0, ot >= 0 && i === ot + 3 ? BTN.attack : ot < 0 ? BTN.block : 0);
    if (ot < 0 && e.some((x) => x[0] === 'hit' && x[2] === 2 && x[4] === 1)) ot = i;
  }
  const p = o.ev.filter((x) => x[0] === 'hit' && x[1] === 2 && x[2] === 1);
  ok('riposte off an ordinary block: as before', p.length === 1 && p[0][3] === SPECIES.wolf.weapon.dmg && p[0][9] === 1, p);
}
{ // The harder riposte doesn't keep: a perfect block left unanswered, then an ordinary block answered, is a plain riposte.
  const S = duel('wolf', 'wolf', from(0)).at, gap = Math.ceil((RIPOSTE.window + 0.6) / SIM_DT);
  const w = mk('wolf', 'wolf'); let first = -1, second = -1;
  const A2 = S + gap; // the attacker's second press
  for (let i = 0; i < A2 + 60; i++) {
    const db = second >= 0 ? (i === second + 3 ? BTN.attack : 0) : i >= S - 3 ? BTN.block : 0;
    const e = tick(w, i === AT || i === A2 ? BTN.attack : 0, db);
    const h = e.find((x) => x[0] === 'hit' && x[1] === 1 && x[2] === 2);
    if (h && first < 0) { first = i; ok('first is perfect', h[4] === 2, h); } else if (h && second < 0) { second = i; ok('second, guard still up from before, is ordinary', h[4] === 1, h); }
  }
  const r = w.ev.filter((x) => x[0] === 'hit' && x[1] === 2 && x[2] === 1);
  ok('late riposte is a plain one', r.length === 1 && r[0][3] === SPECIES.wolf.weapon.dmg && r[0][9] === 1, r);
}
{ // Flicking the guard doesn't find it: a raise soon after another isn't keen. Left alone long enough, it is again.
  const S = duel('wolf', 'wolf', from(0)).at, again = Math.round(PERFECT.again / SIM_DT);
  const flick = (gap) => duel('wolf', 'wolf', (i) => ((i >= S - 3 - gap && i < S - 1 - gap) || i >= S - 3 ? BTN.block : 0), { pre: (w) => { for (let i = 0; i < 40; i++) tick(w, 0, 0); w.ev = []; } });
  const soon = flick(Math.max(4, again - 6)), late = flick(again + 3);
  ok('raised again too soon: ordinary', soon.hit && soon.hit[4] === 1, soon.hit);
  ok('raised again after a rest: perfect', late.hit && late.hit[4] === 2, late.hit);
}
{ // A guard that comes back up by itself (the button held through a swing of one's own) isn't keen: it takes a press.
  const w = mk('wolf', 'wolf');
  for (let i = 0; i < 40; i++) tick(w, 0, i === 0 ? BTN.attack : BTN.block, 8);
  ok('guard back up after a swing, button held: up but not keen', w.D.st.blocking && w.D.st.keen === 0, [w.D.st.blocking, w.D.st.keen]);
  const f = mk('wolf', 'wolf'); tick(f, 0, 0, 8); tick(f, 0, BTN.block, 8);
  ok('a fresh press: keen', f.D.st.blocking && Math.abs(f.D.st.keen - PERFECT.window) < 1e-6, [f.D.st.blocking, f.D.st.keen]);
}
{ // An arrow met the same way costs nothing either; the archer, far off, is none the worse, and there's no riposte.
  const dist = 14, ay = groundHeight(X, Z + dist) + 1.32, pitch = Math.atan2(groundHeight(X, Z) + 0.95 - ay, dist) + 0.5 * 9.8 * (dist / 64) ** 2 / dist;
  const shot = (r) => {
    const w = mk('fox', 'wolf'); let hit = null, after = null;
    for (let i = 0; i < 70; i++) {
      put(w.A, X, Z + dist, 0); put(w.D, X, Z, Math.PI);
      const e = send(w, i < 28 ? BTN.attack : 0, i >= r ? BTN.block : 0, pitch);
      const h = e.find((x) => x[0] === 'hit' && x[2] === 2);
      if (h && !hit) { hit = h; hit.at = i; after = { stun: w.A.st.stunT, guard: w.D.st.guard, rip: w.D.st.ripT }; }
    }
    return { hit, after };
  };
  const early = shot(0), S = early.hit ? early.hit.at : -1, d = shot(S - 3);
  ok('arrow on a guard held early: ordinary', early.hit && early.hit[4] === 1 && early.after.guard < SPECIES.wolf.block.guard, [early.hit, early.after]);
  ok('arrow on a guard just raised: perfect, nothing worn', d.hit && d.hit[4] === 2 && d.after.guard === SPECIES.wolf.block.guard, [d.hit, d.after]);
  ok('arrow: the archer is not staggered, and no riposte', d.after && d.after.stun === 0 && d.after.rip === 0, d.after);
}
{ // A badger's charge met by one stops dead: the badger reels and the defender stands their ground.
  const run = (r) => {
    const w = mk('badger', 'wolf'); put(w.A, X, Z + 5, 0); put(w.D, X, Z, Math.PI);
    let hit = null, after = null;
    for (let i = 0; i < 50; i++) {
      const e = send(w, i === 2 ? BTN.ability : 0, i >= r ? BTN.block : 0);
      const h = e.find((x) => x[0] === 'hit' && x[2] === 2);
      if (h && !hit) { hit = h; hit.at = i; after = { charge: w.A.st.chargeT, stun: w.A.st.stunT, guard: w.D.st.guard, dv: Math.hypot(w.D.st.vx, w.D.st.vz), crash: e.some((x) => x[0] === 'crash') }; }
    }
    return { hit, after };
  };
  const early = run(0), S = early.hit ? early.hit.at : -1, d = run(S - 3);
  ok('charge on a guard held early: shoved back, the charge goes on', early.hit && early.hit[4] === 1 && early.after.charge > 0 && early.after.dv > 3 && early.after.guard < SPECIES.wolf.block.guard, [early.hit, early.after]);
  ok('charge on a perfect block: stopped dead', d.hit && d.hit[4] === 2 && d.after.charge === 0 && d.after.stun >= PERFECT.charge - 0.05 && d.after.crash, [d.hit, d.after]);
  ok('charge on a perfect block: the defender isn\'t moved, the guard is whole', d.after && d.after.dv < 0.5 && d.after.guard === SPECIES.wolf.block.guard, d.after);
}
{ // A kick is the answer to a guard: one raised just before it is worn and shoved back like any other.
  const w = mk('fox', 'wolf'); let hit = null;
  for (let i = 0; i < 30; i++) { const e = tick(w, i >= 6 && i < 9 ? BTN.block : 0, i >= 4 ? BTN.block : 0, 1.6); hit = hit || e.find((x) => x[0] === 'hit' && x[2] === 2); }
  ok('a kick is never met perfectly', hit && hit[8] === 1 && hit[4] === 1 && hit[7] > 0 && w.A.st.stunT === 0, hit);
}
{ // A bot's guard goes up the moment it sees a swing, so its timing only counts some of the time (PERFECT.bot).
  const S = duel('wolf', 'wolf', from(0)).at, real = Math.random;
  const asBot = (roll) => {
    Math.random = () => roll;
    const w = mk('wolf', 'wolf'); let cmd = null, hit = null;
    w.D.bot = { think: () => cmd, onHurt: noop, onFoiled: noop };
    for (let i = 0; i < AT + 30; i++) {
      put(w.A, X, Z + 1.8, 0); put(w.D, X, Z, Math.PI);
      cmd = { mx: 0, mz: 0, yaw: Math.PI, pitch: 0, b: i >= S - 3 ? BTN.block : 0 };
      w.g.queueInput(1, [[++w.seq[1], 0, 0, 0, 0, i === AT ? BTN.attack : 0, w.A.spawnN]]);
      w.g.step(); const e = w.g.events; w.g.events = [];
      hit = hit || e.find((x) => x[0] === 'hit' && x[1] === 1 && x[2] === 2);
    }
    Math.random = real;
    return hit;
  };
  const yes = asBot(PERFECT.bot / 2), no = asBot((1 + PERFECT.bot) / 2);
  ok('bot, roll under the odds: perfect', yes && yes[4] === 2, yes);
  ok('bot, roll over the odds: ordinary', no && no[4] === 1 && no[7] > 0, no);
}
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(0);
