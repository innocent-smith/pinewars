// Bots take turns (TURNS in shared/species.js): one blade at a time at any one creature. Arg: repo root.
const root = process.argv[2] || '/home/jake/pinewars';
const { Game } = await import(root + '/server/game.js'); const { SIM_DT } = await import(root + '/shared/sim.js');
const { SPECIES, TURNS, swingDef } = await import(root + '/shared/species.js'); const { groundHeight } = await import(root + '/shared/terrain.js');
let s = 7; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const noop = () => {};
let fails = 0, n = 0; const ok = (w, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', w, x); } };
const X = 30, Z = 50;
const put = (P, x, z, yaw) => { Object.assign(P.st, { x, z, y: groundHeight(x, z) + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true, cd: 99, uses: 0 }); if (P.bot) P.bot.yaw = yaw; };

// ---- the rule by itself ----
{
  const g = new Game(new Proxy({}, { get: () => noop }));
  g.addPlayer({ id: 1, name: 't', team: 0, species: 'wolf' });
  for (const id of [2, 3, 4]) g.addPlayer({ id, name: 'b' + id, team: 1, species: 'wolf', bot: true });
  g.phase = 'live';
  const T = g.players.get(1), [A, B, C] = [2, 3, 4].map((id) => g.players.get(id));
  const wait = (secs) => { g.time += secs; };
  ok('the first to ask has the turn', g.myTurn(A, T) === true);
  ok('the second is told to wait', g.myTurn(B, T) === false);
  ok('the one waiting sees it taken', g.turnTaken(T.id, B) === true);
  ok('the one having it does not', g.turnTaken(T.id, A) === false);
  ok('asking again keeps it', g.myTurn(A, T) === true);
  // Not asked for a while (behind its guard, or backed off): the place lapses.
  wait(TURNS.keep + 0.05);
  ok('a place nobody keeps is free again', g.myTurn(B, T) === true);
  ok('and the first must wait now', g.myTurn(A, T) === false);
  // B swings, then its run of blows ends with A waiting: B stands aside, and nobody starts for a beat.
  B.st.swing = 0.1; ok('a swing under way keeps the place', g.myTurn(B, T) === true);
  B.st.swing = -1; g.myTurn(A, T);
  ok('its run over and another waiting, it stands aside', g.myTurn(B, T) === false);
  ok('nobody starts in the beat after', g.myTurn(A, T) === false && g.myTurn(C, T) === false);
  wait(TURNS.beat + 0.01);
  ok('then the one who waited goes', g.myTurn(A, T) === true);
  ok('the one who stood aside rests', g.myTurn(B, T) === false);
  // With nobody waiting, a run of blows ending changes nothing: one on one is as it was.
  wait(TURNS.rest + TURNS.keep + 0.1);
  ok('alone at a foe', g.myTurn(C, T) === true);
  C.st.swing = 0.1; g.myTurn(C, T); C.st.swing = -1;
  ok('alone, it keeps its turn combo after combo', g.myTurn(C, T) === true && g.myTurn(C, T) === true);
  // Of two waiting, whoever has waited longest goes next, though the other asks first every step.
  g.myTurn(B, T); wait(0.1); g.myTurn(A, T); g.myTurn(B, T); // B joins the line, then A (C still has the turn)
  C.st.swing = 0.1; g.myTurn(C, T); C.st.swing = -1;
  ok('its run over with two waiting, it stands aside', g.myTurn(C, T) === false);
  let next = 0; for (let k = 0; k < 8 && !next; k++) { wait(0.1); if (g.myTurn(A, T)) next = A.id; else if (g.myTurn(B, T)) next = B.id; }
  ok('the one who has waited longest goes next', next === B.id, next);
  ok('and the other still waits', g.myTurn(A, T) === false && g.turnTaken(T.id, A) === true);
  wait(TURNS.rest + TURNS.keep + 0.1); g.myTurn(C, T);
  // Knocked down, it has no turn to keep.
  C.st.down = true;
  ok('a place whose owner is on the ground is free', g.myTurn(A, T) === true);
  // Turns are kept foe by foe.
  g.addPlayer({ id: 5, name: 't2', team: 0, species: 'wolf' });
  ok('another foe is another turn', g.myTurn(B, g.players.get(5)) === true);
}

// ---- in a fight: a creature that only stands there, with one, two and three wolves on it ----
const fightOf = (foes, secs) => {
  const g = new Game(new Proxy({}, { get: () => noop }));
  g.addPlayer({ id: 1, name: 'me', team: 0, species: 'wolf' });
  for (let i = 0; i < foes; i++) g.addPlayer({ id: 2 + i, name: 'b' + i, team: 1, species: 'wolf', bot: true });
  g.phase = 'live'; g.phaseT = 1e4;
  const A = g.players.get(1), Bs = [...g.players.values()].filter((P) => P.bot);
  put(A, X, Z + 3, 0); Bs.forEach((B, i) => put(B, X + (i - (foes - 1) / 2) * 1.6, Z - 3, Math.PI));
  for (const B of Bs) { const bot = B.bot; bot.think = (dt) => { bot.t += dt; if ((bot.strafeT -= dt) <= 0) { bot.strafeT = 0.6 + Math.random(); bot.strafe = Math.random() < 0.5 ? -1 : 1; } const cmd = { mx: 0, mz: 0, yaw: bot.yaw, pitch: bot.pitch, b: 0 }; B.st.cd = 99; B.st.uses = 0; bot.target = A.id; bot.fight(A, cmd, dt, true); return cmd; }; }
  let seq = 0, most = 0; const strikes = [];
  for (let t = 0; t < secs / SIM_DT; t++) {
    A.hp = 1e6; A.hurtAt = g.time; // (it never falls, and never mends)
    g.queueInput(1, [[++seq, 0, 0, 0, 0, 0, A.spawnN]]);
    g.step();
    most = Math.max(most, Bs.filter((B) => B.st.swing >= 0 || B.st.lungeC >= 0).length);
    for (const e of g.events) if (e[0] === 'sw' && e[1] !== 1) strikes.push([g.time, e[1]]);
    g.events = [];
  }
  return { most, strikes, Bs };
};
const W = SPECIES.wolf.weapon;
{ const r = fightOf(1, 20); ok('one wolf alone swings as it always did', r.strikes.length >= 18, r.strikes.length); }
for (const foes of [2, 3]) {
  const r = fightOf(foes, 30);
  ok(`${foes} wolves: never more than ${TURNS.cap} swinging at once`, r.most <= TURNS.cap, r.most);
  const by = r.Bs.map((B) => r.strikes.filter((x) => x[1] === B.id).length);
  ok(`${foes} wolves: every one gets its turns`, by.every((k) => k >= 3), by);
  // From one wolf's blow to the next one's: at least the beat and that one's wind-up.
  let least = 1e9; for (let i = 1; i < r.strikes.length; i++) if (r.strikes[i][1] !== r.strikes[i - 1][1]) least = Math.min(least, r.strikes[i][0] - r.strikes[i - 1][0]);
  ok(`${foes} wolves: a beat between one's blows and the next one's`, least >= TURNS.beat + swingDef(W, 0).windup - 2 * SIM_DT, least.toFixed(2));
  ok(`${foes} wolves: the blows keep coming`, r.strikes.length >= 20, r.strikes.length);
}
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(fails ? 1 : 0);
