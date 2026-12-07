// The cheer (C): who answers it, how often, and what it turns into when the one cheering is knocked down.
// Mostly nobody is stepped: creatures are stood where the check wants them and `cheer` is called. The last part
// plays a real bot coming to a call. Arg: repo root.
const root = process.argv[2] || '/home/jake/pinewars';
const { Game } = await import(root + '/server/game.js');
const { CHEER, DOWN } = await import(root + '/shared/species.js');
const noop = () => {};
let fails = 0, n = 0; const ok = (w, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', w, JSON.stringify(x)); } };

// list: [[team, x, z, bot], ...], numbered from 1. Bots here are stand-ins that never think.
const mk = (list, phase = 'prep') => {
  const g = new Game(new Proxy({}, { get: (t, k) => (k === 'settings' ? { mode: 'siege' } : noop) }));
  list.forEach(([team, x, z, bot], i) => {
    const P = g.addPlayer({ id: i + 1, name: 'p' + i, team, species: 'wolf' });
    Object.assign(P.st, { x, z }); if (bot) P.bot = { onDown() {}, onUp() {}, onHurt() {} };
  });
  g.phase = phase; g.events = []; g.time = 100;
  const take = (kind = 'ch') => { const e = g.events.filter((q) => q[0] === kind); g.events = []; return e; };
  return { g, take, p: (i) => g.players.get(i) };
};
const near = (k, team = 0, bot = true) => Array.from({ length: k }, (_, i) => [team, i * 1.2 - 3, 2, bot]);

{ // A player cheers with a crowd of their own about: five answer, a little after, and no more than five.
  const w = mk([[0, 0, 0, false], ...near(7)]); w.g.cheer(1); const e = w.take();
  ok('the one cheering is told of first, at once, standing', e[0] && e[0][1] === 1 && e[0][2] === 0 && e[0][3] === 0, e[0]);
  ok(`${CHEER.answers} of seven bots answer`, e.length === 1 + CHEER.answers, e.length);
  ok('each answer comes a moment later', e.slice(1).every((q) => q[3] >= 250 && q[3] <= 950 && q[2] === 0), e.slice(1));
  ok('nobody answers twice', new Set(e.map((q) => q[1])).size === e.length);
  ok('it counts as one cheer of mine', w.p(1).stats.cheer === 1, w.p(1).stats.cheer);
  // Again too soon: nothing.
  w.g.time += CHEER.gap * 0.5; w.g.cheer(1);
  ok('a second cheer inside the gap does nothing', w.take().length === 0 && w.p(1).stats.cheer === 1);
  // After the gap: mine goes out, and only the two who haven't just cheered answer.
  w.g.time += CHEER.gap; w.g.cheer(1); const e2 = w.take();
  ok('after the gap it goes out again', e2[0] && e2[0][1] === 1 && w.p(1).stats.cheer === 2);
  ok('those who just answered rest; the other two answer', e2.length === 3 && e2.slice(1).every((q) => !e.some((o) => o[1] === q[1])), e2);
  // Once they've rested, they answer again.
  w.g.time += CHEER.again + 0.1; w.g.cheer(1);
  ok('rested, five answer again', w.take().length === 1 + CHEER.answers);
}
{ // Who doesn't answer: the other side, players, the knocked down, the knocked out, and anyone too far off.
  const w = mk([[0, 0, 0, false], [1, 1, 2, true], [0, -1, 2, false], [0, 2, 2, true], [0, 3, 2, true], [0, 0, CHEER.reach + 1, true], [0, 0, CHEER.reach - 1, true]]);
  w.p(4).st.down = true; w.p(5).alive = false;
  w.g.cheer(1); const e = w.take().map((q) => q[1]);
  ok('only the bot of my side, standing, within reach', e.length === 2 && e[0] === 1 && e[1] === 7, e);
}
{ // In the fight, a bot with a foe close by has other things to do. Before the horn it cheers all the same.
  // (Me in the middle, a bot of mine 9 m to each side, and a foe out beyond the one on the right.)
  const list = (foeX) => [[0, 0, 0, false], [0, -9, 0, true], [0, 9, 0, true], [1, foeX, 0, true]];
  const live = mk(list(9 + CHEER.clear - 4), 'live'); live.g.cheer(1); const e = live.take().map((q) => q[1]);
  ok('a foe near one bot: only the other answers', e.length === 2 && e[1] === 2, e);
  const prep = mk(list(9 + CHEER.clear - 4), 'prep'); prep.g.cheer(1);
  ok('before the horn both answer', prep.take().length === 3);
  const far = mk(list(9 + CHEER.clear + 2), 'live'); far.g.cheer(1);
  ok('the foe a little farther off: both answer', far.take().length === 3);
  const downed = mk(list(9 + CHEER.clear - 4), 'live'); downed.p(4).st.down = true; downed.g.cheer(1);
  ok('a foe who is knocked down keeps nobody quiet', downed.take().length === 3);
}
{ // Knocked down, it's a call for help: marked as one, nobody cheers back, and it's remembered for the bots.
  const w = mk([[0, 0, 0, false], ...near(4)], 'live'); w.p(1).st.down = true; w.g.cheer(1); const e = w.take();
  ok('one call goes out, marked as from the ground', e.length === 1 && e[0][1] === 1 && e[0][2] === 1, e);
  ok('it is no cheer of mine', w.p(1).stats.cheer === 0);
  ok('the call is remembered', w.p(1).calledAt === w.g.time);
  w.p(1).alive = false; w.g.time += 5; w.g.cheer(1);
  ok('knocked out, nothing goes out', w.take().length === 0);
}
{ // A high five: two of a side cheering close together, close in time.
  { // With a bot that answers: it comes when the bot's paws are up.
    const w = mk([[0, 0, 0, false], [0, 1.5, 0, true], [0, 6, 0, true]]); w.g.cheer(1);
    const ch = w.g.events.filter((q) => q[0] === 'ch'), hi = w.take('hi');
    const wait = ch.find((q) => q[1] === 2)?.[3];
    ok('the bot beside me answers, and we high five', hi.length === 1 && hi[0][1] === 1 && hi[0][2] === 2, hi);
    ok('it lands just after the bot\'s paws go up', hi[0] && hi[0][3] >= wait + 100 && hi[0][3] <= wait + 200, [hi[0]?.[3], wait]);
    ok('it counts for both', w.p(1).stats.five === 1 && w.p(2).stats.five === 1 && !w.p(3).stats.five);
    // Not again at once, even when the gap between my cheers has passed.
    w.g.time += CHEER.gap + 0.05; w.g.cheer(1);
    ok('not a second one in the same breath', w.take('hi').length === 0 && w.p(1).stats.five === 1);
  }
  { // Two players.
    const w = mk([[0, 0, 0, false], [0, 2, 0, false]]);
    w.g.cheer(1); ok('one alone: no high five', w.take('hi').length === 0);
    w.g.time += 0.6; w.g.cheer(2); const hi = w.take('hi');
    ok('the other cheers a moment later: a high five, at once', hi.length === 1 && hi[0][1] === 2 && hi[0][2] === 1 && hi[0][3] <= 200, hi);
    const late = mk([[0, 0, 0, false], [0, 2, 0, false]]); late.g.cheer(1); late.g.time += CHEER.fiveT + 0.2; late.g.cheer(2);
    ok('too long after: none', late.take('hi').length === 0);
    const far = mk([[0, 0, 0, false], [0, CHEER.five + 0.6, 0, false]]); far.g.cheer(1); far.g.time += 0.3; far.g.cheer(2);
    ok('too far apart: none', far.take('hi').length === 0);
    const foes = mk([[0, 0, 0, false], [1, 1.5, 0, false]]); foes.g.cheer(1); foes.g.time += 0.3; foes.g.cheer(2);
    ok('not with the other side', foes.take('hi').length === 0);
    const dn = mk([[0, 0, 0, false], [0, 1.5, 0, false]]); dn.g.cheer(1); dn.p(1).st.down = true; dn.g.time += 0.3; dn.g.cheer(2);
    ok('not with one on the ground', dn.take('hi').length === 0);
  }
}
{ // Thanks: whoever is got back up cheers the one who did it. A bot at once; a player with their next cheer.
  const up = (bot, left) => {
    const w = mk([[0, 0, 0, false], [0, 1, 0, bot]], 'live'), Q = w.p(2);
    Q.st.down = true; Q.downT = left; Q.revive = 0;
    w.g.help(w.p(1), 2, DOWN.revive + 0.1);
    return w;
  };
  {
    const w = up(true, 9), ev = w.g.events.slice(), u = ev.find((q) => q[0] === 'up'), ch = ev.filter((q) => q[0] === 'ch');
    ok('a bot got up says thanks to its helper, a moment after', u && u[1] === 2 && u[2] === 1 && u[3] === 0 && ch.length === 1 && ch[0][1] === 2 && ch[0][2] === 0 && ch[0][3] > 200 && ch[0][4] === 1, ev);
    ok('with time to spare it is no close call', w.p(1).stats.up === 1 && !w.p(1).stats.nick);
    // And if I cheer back standing beside it: a high five.
    w.g.events = []; w.g.time += 0.5; w.g.cheer(1);
    ok('cheer back beside it: a high five', w.take('hi').length === 1);
  }
  {
    const w = up(true, DOWN.close - 0.5), u = w.g.events.find((q) => q[0] === 'up');
    ok('with moments to spare: just in time, told and counted', u[3] === 1 && w.p(1).stats.nick === 1, u);
  }
  {
    const w = up(false, 9);
    ok('a player got up says nothing by itself', w.take().length === 0);
    w.g.time += 1.5; w.g.cheer(2); const ch = w.take();
    ok('their cheer soon after is thanks', ch.length === 1 && ch[0][1] === 2 && ch[0][4] === 1, ch);
    w.g.time += CHEER.gap + 0.1; w.g.cheer(2); const again = w.take();
    ok('once: the next cheer is only a cheer', again.length === 1 && again[0][4] == null, again);
    const slow = up(false, 9); slow.take(); slow.g.time += CHEER.thanksT + 0.5; slow.g.cheer(2); const ch2 = slow.take();
    ok('a cheer a good while after is only a cheer', ch2.length === 1 && ch2[0][4] == null, ch2);
  }
}
{ // A bot knocked down calls to a player of its side close by, once, a moment after it falls.
  const fall = (list, k = 2) => { const w = mk(list, 'live'); for (const P of w.g.players.values()) P.hp = 100; w.g.damage(w.p(k), w.p(list.length), 999, 'wolf', {}); return w; };
  const wait = (w, secs) => { for (let t = 0; t < secs * 10; t++) { w.g.time += 0.1; w.g.stepFallen(0.1); } return w.take(); };
  const near = [[0, 0, 0, false], [0, CHEER.botCall - 3, 0, true], [1, 40, 0, true]];
  {
    const w = fall(near); w.g.events = [];
    const ch = wait(w, 2.5);
    ok('it calls, from the ground, once', ch.length === 1 && ch[0][1] === 2 && ch[0][2] === 1, ch);
    ok('and not again', wait(w, 4).length === 0);
    ok('the call brings no bot any sooner (it is for the player)', w.p(2).calledAt == null);
  }
  {
    const w = fall([[0, 0, 0, false], [0, CHEER.botCall + 4, 0, true], [1, 40, 0, true]]); w.g.events = [];
    ok('no player close by: no call', wait(w, 3).length === 0);
  }
  {
    const w = fall([[0, 0, 0, false], [0, 5, 0, true], [0, 7, 0, true], [1, 40, 0, true]]);
    w.g.time += 1; w.g.damage(w.p(3), w.p(4), 999, 'wolf', {}); w.g.events = [];
    const ch = wait(w, 3);
    ok('two falling close together: one call, not a chorus', ch.length === 1 && ch[0][1] === 2, ch);
    w.g.time += CHEER.botGap; w.p(3).st.down = false; w.p(3).hp = 100; w.g.damage(w.p(3), w.p(4), 999, 'wolf', {}); w.g.events = [];
    ok('later on, another may call', wait(w, 3).length === 1);
  }
  {
    const w = fall(near); w.g.events = []; w.p(2).helper = 1; w.p(2).helpAt = 1e9;
    ok('already being helped up: no call', wait(w, 3).length === 0);
  }
}
{ // And a real bot hears it: a friend 24 m off (too far to set out for a silent one) comes and gets a caller up.
  const run = (call, team) => {
    const g = new Game(new Proxy({}, { get: (t, k) => (k === 'settings' ? { mode: 'siege' } : noop) }));
    [[team, 'wolf', false], [1 - team, 'wolf', false], [team, 'badger', true]].forEach(([tm, species, bot], i) => g.addPlayer({ id: i + 1, name: 'p' + i, team: tm, species, bot }));
    g.phase = 'live'; g.phaseT = 1e4;
    const put = (P, x, z) => Object.assign(P.st, { x, z, y: g.world.ground(x, z) + 0.02, vx: 0, vy: 0, vz: 0, onGround: true });
    const A = g.players.get(1), E = g.players.get(2), H = g.players.get(3); put(A, 0, 30); put(E, 60, -60); put(H, 0, 54);
    g.damage(A, E, 999, 'wolf', {});
    const seq = {}; let up = false, setOut = null;
    for (let t = 0; t < 270 && !up; t++) { // (9 s)
      if (t === 15 && call) g.cheer(1);
      for (const P of g.players.values()) if (!P.bot) { seq[P.id] = (seq[P.id] || 0) + 1; g.queueInput(P.id, [[seq[P.id], 0, 0, P.st.yaw, 0, 0, P.spawnN]]); }
      g.step(); g.events = [];
      if (t === 39) setOut = H.bot.tend === 1; // (0.8 s after the call: it has thought it over at least once)
      up = A.alive && !A.st.down;
    }
    return { up, setOut };
  };
  for (const team of [0, 1]) {
    const r = run(true, team); ok(`called from 24 m (side ${team}): the bot sets out, and gets them up`, r.setOut && r.up, r);
    const q = run(false, team); ok(`not called (side ${team}): from that far it hasn't set out`, q.setOut === false, q);
  }
}
console.log(fails ? `${fails} FAILED of ${n}` : `all ${n} checks pass`);
