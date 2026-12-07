// Siege's two stages, checked by hand-placed creatures: the outposts first (the banner can't be taken while they
// stand), then the fort. Spawns move with the stages, the clock grows and resets, overtime holds while attackers are
// on a ring they've begun, late joiners are told where things stand, and the tiebreak counts outposts.
// node tools/test/siege-stages.mjs
let s = 7; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const { Game, ROUND, SIEGE, siegeScore } = await import('../../server/game.js');

let fails = 0, n = 0; const ok = (what, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', what, x); } };
const room = { settings: { mode: 'siege', size: 4 }, onMatchOver(w) { this.won = w; }, sendInit() {} };
const g = new Game(room);
const M = g.map, [lodge, well] = M.outposts, o = M.objective;
// Round 0: team 0 attacks. Four a side, nobody steering (no bots).
for (let i = 0; i < 8; i++) g.addPlayer({ id: 10 + i, name: 'p' + i, team: i % 2, species: 'wolf' });
const atk = [...g.players.values()].filter((P) => P.team === 0), def = [...g.players.values()].filter((P) => P.team === 1);
const near = (P, list) => list.some((q) => Math.hypot(P.st.x - q.x, P.st.z - q.z) < 1.5);
const at = (P, x, z) => { P.st.x = x; P.st.z = z; P.st.y = g.world.ground(x, z) + 0.02; P.st.vx = P.st.vy = P.st.vz = 0; };
// Somewhere out of every ring: attackers in the camp, defenders on the muster ground.
const park = () => { atk.forEach((P, i) => P.alive && at(P, -6 + i * 3, 50)); def.forEach((P, i) => P.alive && at(P, -3 + i * 2, -46)); };
const events = [], cameAt = new Map(); // where each creature last appeared
const run = (secs, hold = () => {}) => {
  for (let k = 0; k < secs * 30; k++) {
    hold(); g.step();
    for (const e of g.events) if (e[0] === 'spawn') { const P = g.players.get(e[1]); cameAt.set(P.id, { x: P.st.x, z: P.st.z }); }
    events.push(...g.events); g.events = [];
  }
};
const cameNear = (P, list) => { const c = cameAt.get(P.id); return !!c && list.some((q) => Math.hypot(c.x - q.x, c.z - q.z) < 1.5); };
const where = (P) => { const c = cameAt.get(P.id); return c ? [c.x, c.z].map(Math.round) : null; };
const had = (name) => events.some((e) => e[0] === name);

ok('starts on the outposts', g.stage === 1 && g.posts.length === 2, g.stage);
ok('defenders start on the berm', def.every((P) => near(P, M.spawns.forecourt)), def.map((P) => [P.st.x, P.st.z].map(Math.round)));
ok('attackers start in camp', atk.every((P) => near(P, M.spawns.attack)));
ok('snapshot carries stage and outposts', JSON.stringify(g.snapshot().g.slice(6)) === JSON.stringify([1, [0, 0], 0, 0, 0]), g.snapshot().g);

run(ROUND.prep + 0.1, park);
ok('the clock starts at the outposts\' time', g.phase === 'live' && Math.abs(g.phaseT - SIEGE.stage1) < 0.2, g.phaseT);

// An attacker alone on the banner while the outposts stand does nothing.
run(25, () => { park(); at(atk[0], o.x, o.z); });
ok('the banner is locked in stage 1', g.progress === 0 && g.stage === 1, g.progress);

// A defender knocked out by the Lodge comes back at its garrison.
at(def[3], lodge.x - 2, lodge.z + 7); g.kill(def[3], atk[0], 'blow');
run(9, park);
ok('a defender who fell by the Lodge is back at its garrison', cameNear(def[3], lodge.garrison), where(def[3]));

// Not while an attacker stands in its ring: then it's the berm.
at(def[3], lodge.x - 2, lodge.z + 7); g.kill(def[3], atk[0], 'blow');
run(9, () => { park(); at(atk[1], lodge.x + 4, lodge.z + 4); });
ok('with an attacker in the Lodge\'s ring, back on the berm', cameNear(def[3], M.spawns.forecourt), where(def[3]));
g.posts[0].p = 0;

// Two attackers against two defenders in the Lodge's ring: held. Then two against one: it comes down.
run(6, () => { park(); at(atk[0], lodge.x + 4.5, lodge.z + 3); at(atk[1], lodge.x - 4.5, lodge.z + 3); at(def[0], lodge.x + 4, lodge.z - 3.5); at(def[1], lodge.x - 4, lodge.z - 3.5); });
ok('an even fight holds an outpost', g.posts[0].p === 0 && g.posts[0].cont, g.posts[0]);
ok('the dispute is sent', g.snapshot().g[8] === 1, g.snapshot().g[8]);
let tookAt = null, pre = null, jump = null; const from = g.liveT;
run(SIEGE.post * 3 + 2, () => {
  park(); at(atk[0], lodge.x + 4.5, lodge.z + 3); at(atk[1], lodge.x - 4.5, lodge.z + 3); at(def[0], lodge.x + 4, lodge.z - 3.5);
  if (!g.posts[0].taken) pre = g.phaseT; else if (jump == null) { tookAt = g.liveT; jump = g.phaseT - pre; }
});
ok('two on one takes the Lodge', g.posts[0].taken && had('post'), g.posts[0]);
// (Two alone would take it in SIEGE.post / 1.25 s; with one defender in the ring it's two and a half times as long.)
ok('the Lodge is slower to take with a defender in it', tookAt - from > (SIEGE.post / 1.25) * 2, tookAt - from);
ok('the first outpost adds time', Math.abs(jump - SIEGE.bonus) < 0.1, jump);
ok('still stage 1 with one outpost left', g.stage === 1 && !had('stage'));
ok('outpost shown as taken', g.snapshot().g[7][0] === -1, g.snapshot().g[7]);

// With the Lodge lost, a defender who falls by it comes back on the berm, on the Lodge's side of the gate (nearer than
// the Well's garrison); one who falls by the Well, at the Well.
at(def[2], lodge.x + 1, lodge.z + 8); g.kill(def[2], atk[0], 'blow');
at(def[3], well.x - 3, well.z + 5); g.kill(def[3], atk[0], 'blow');
run(9, park);
ok('the Lodge lost, its defenders come back on the berm', cameNear(def[2], M.spawns.forecourt) && cameAt.get(def[2].id).x < 0, where(def[2]));
ok('the Well\'s, at its garrison', cameNear(def[3], well.garrison), where(def[3]));

// An attacker knocked out by the Lodge comes back there; one knocked out on the road comes back at camp.
at(atk[2], -24, 8); g.kill(atk[2], def[0], 'blow');
at(atk[3], 6, 40); g.kill(atk[3], def[0], 'blow');
run(5.5, park); // (everyone out gets at least 5 s to pick a creature)
ok('fell by the Lodge, back at the Lodge', cameNear(atk[2], lodge.spawns), where(atk[2]));
ok('fell on the road, back at camp', cameNear(atk[3], M.spawns.attack), where(atk[3]));

// The Well, alone: stage 2.
events.length = 0;
run(SIEGE.post + 1, () => { park(); at(atk[0], well.x + 3, well.z + 3); });
ok('the Well falls', g.posts[1].taken);
ok('both outposts open the fort', g.stage === 2 && had('stage'), g.stage);
ok('the fort gets its own clock', Math.abs(g.phaseT - SIEGE.stage2) < 1.5, g.phaseT);
ok('tiebreak counts both outposts', Math.abs(g.best[0] - 40) < 0.01, g.best[0]);

// Spawns move: defenders to the muster ground, attackers only to the outposts.
g.kill(def[2], atk[0], 'blow');
at(atk[1], 0, 45); g.kill(atk[1], def[0], 'blow');
run(9, park);
ok('defenders now come back behind the fort', cameNear(def[2], M.spawns.defend), where(def[2]));
ok('attackers now come back at an outpost', cameNear(atk[1], [...lodge.spawns, ...well.spawns]), where(atk[1]));
g.addPlayer({ id: 99, name: 'late', team: 0, species: 'fox' });
const late = g.players.get(99);
ok('a late attacker lands at an outpost', near(late, [...lodge.spawns, ...well.spawns]), [late.st.x, late.st.z].map(Math.round));
const init = g.initFor();
ok('late joiners are told the stage', init.stage === 2 && JSON.stringify(init.posts) === '[-1,-1]', [init.stage, init.posts]);
atk.push(late);

// The banner can be pulled now; overtime holds while an attacker is on it.
run(4, () => { park(); at(atk[0], o.x, o.z); });
ok('the banner comes down in stage 2', g.progress > 3, g.progress);
ok('the tiebreak grows with it', g.best[0] > 43, g.best[0]);
g.phaseT = 0.3;
run(5, () => { park(); at(atk[0], o.x + 1, o.z); at(atk[2], o.x + 2, o.z); at(def[0], o.x - 1, o.z); });
ok('overtime while attackers are bringing it down', g.phase === 'live' && g.overtime && g.snapshot().g[9] === 1, [g.phase, g.overtime]);
run(2, () => { park(); at(atk[0], o.x + 1, o.z); at(def[0], o.x - 1, o.z); at(def[1], o.x, o.z + 1); });
ok('overtime ends once they\'re held', g.phase === 'end' && g.results[0] === false, [g.phase, g.results]);
ok('and the clock isn\'t stuck on', !g.overtime);
const best0 = g.best[0];

// Round 1: team 1 attacks, the stages start over. Take one outpost only and let the clock run out.
run(ROUND.end + 0.2, () => {});
ok('round 2 starts on the outposts again', g.round === 1 && g.stage === 1 && g.posts.every((q) => !q.taken && q.p === 0), [g.round, g.stage]);
ok('the sides have swapped spawns', def.every((P) => near(P, M.spawns.attack)) && atk.every((P) => near(P, M.spawns.forecourt)));
run(ROUND.prep + 0.2, () => {});
const atk1 = def, park1 = () => { atk1.forEach((P, i) => P.alive && at(P, -6 + i * 3, 50)); atk.forEach((P, i) => P.alive && at(P, -3 + i * 2, -46)); };
run(SIEGE.post + 1, () => { park1(); at(atk1[0], well.x + 3, well.z - 3); });
ok('round 2: the Well falls', g.posts[1].taken && !g.posts[0].taken);
// Runs out with nobody on anything: no overtime.
g.phaseT = 1;
run(1.5, park1);
ok('round 2 ends when the clock runs out', g.phase === 'end' && g.results[1] === false && !g.overtime, [g.phase, g.results]);
ok('round 2 tiebreak is one outpost', Math.abs(g.best[1] - 20) < 0.01, g.best[1]);
ok('outposts taken are kept per round', g.taken[0] === 2 && g.taken[1] === 1, g.taken);
ok('the side that got further wins', g.winner() === 0 && best0 > g.best[1], [g.winner(), g.best]);
run(ROUND.matchEnd + 0.5, () => {});
ok('the match ends and says so', g.over && room.won === 0, [g.over, room.won]);

// The score's scale: outposts in part while being pulled down.
ok('score counts part-pulled outposts', siegeScore([{ taken: false, p: SIEGE.post / 2 }, { taken: true, p: 0 }], 0) === 30);

console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(fails ? 1 : 0);
