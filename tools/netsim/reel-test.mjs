// Who wins the exchange: a blade that lands first knocks the other's blow away (REEL), a blow drawn well back smashes
// through a held guard (CRUSH), and a swing that hits nothing costs (MISS). Arg: repo root.
const root = process.argv[2] || '/home/jake/pinewars';
const { Game } = await import(root + '/server/game.js'); const { BTN, SIM_DT } = await import(root + '/shared/sim.js');
const { SPECIES, REEL, CRUSH, MISS, LUNGE, COMBO, WITS, swingDef, lungeFor } = await import(root + '/shared/species.js'); const { groundHeight } = await import(root + '/shared/terrain.js');
let s = 11; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const noop = () => {};
let fails = 0, n = 0; const ok = (w, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', w, x); } };
const X = 30, Z = 45, T = (secs) => Math.round(secs / SIM_DT);
const mk = (asp, dsp, gap = 1.9, bot = false) => {
  const g = new Game(new Proxy({}, { get: () => noop }));
  g.addPlayer({ id: 1, name: 'a', team: 0, species: asp }); g.addPlayer({ id: 2, name: 'd', team: 1, species: dsp, bot });
  g.phase = 'live'; g.phaseT = 1e4;
  const w = { g, A: g.players.get(1), D: g.players.get(2), seq: 0, ev: [] };
  const put = (P, z, yaw) => { Object.assign(P.st, { x: X, z, y: groundHeight(X, z) + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true }); if (P.bot) P.bot.yaw = yaw; };
  put(w.A, Z + gap, 0); put(w.D, Z, Math.PI); // the attacker faces -z, the other faces it
  w.A.hurtAt = w.D.hurtAt = 1e9; // (no health coming back mid-test)
  return w;
};
// One step: the attacker's buttons, the other's; both stand where they are and look where they looked.
const tick = (w, ab = 0, db = 0) => {
  ++w.seq; w.g.queueInput(1, [[w.seq, 0, 0, 0, 0, ab, w.A.spawnN]]);
  if (!w.D.bot) w.g.queueInput(2, [[w.seq, 0, 0, Math.PI, 0, db, w.D.spawnN]]);
  w.g.step(); const e = w.g.events; w.g.events = []; for (const x of e) w.ev.push([w.seq, ...x]); return e;
};
// Every event of one kind so far, as [tick, ...event].
const evs = (w, kind, from, to) => w.ev.filter((e) => e[1] === kind && (from == null || e[2] === from) && (to == null || e[3] === to));
const wolf = SPECIES.wolf.weapon, wind = T(wolf.windup);

// ---- a blade that lands first knocks the other's blow away ----
{
  const w = mk('wolf', 'wolf'); let dStart = -1, dSwung = false;
  // The first swings; the other starts its own a tenth of a second later, too late.
  for (let i = 0; i < 40; i++) {
    tick(w, i === 0 ? BTN.attack : 0, i === 3 ? BTN.attack : 0);
    if (w.D.st.swing >= 0 && dStart < 0) dStart = i;
    if (evs(w, 'hit', 2, 1).length) dSwung = true;
  }
  const hit = evs(w, 'hit', 1, 2)[0], cut = evs(w, 'cut')[0];
  ok('the first blow lands', hit && hit[4] > 0 && hit[5] === 0, hit);
  ok('the slower swing had begun', dStart >= 3 && dStart <= 5, dStart);
  ok('and is knocked away', cut && cut[2] === 2 && cut[3] === 1 && cut[0] === hit[0], cut);
  ok('so it never lands', !dSwung && w.A.hp === SPECIES.wolf.hp, w.A.hp);
  ok('the one who landed is credited', w.A.stats.cut === 1, w.A.stats.cut);
}
{ // Reeling: no blow starts, but a press is kept and the blow begins as the reeling ends.
  const w = mk('wolf', 'wolf'); let hitAt = -1, startAt = -1, early = false;
  for (let i = 0; i < 60; i++) {
    tick(w, i === 0 ? BTN.attack : 0, hitAt >= 0 && i === hitAt + 3 ? BTN.attack : 0);
    if (hitAt < 0 && evs(w, 'hit', 1, 2).length) { hitAt = i; ok('struck, it reels', Math.abs(w.D.st.reelT - REEL.time) < SIM_DT * 1.5, w.D.st.reelT); }
    if (hitAt >= 0 && startAt < 0 && w.D.st.swing >= 0) { startAt = i; if (w.D.st.reelT > 0) early = true; }
  }
  ok('nothing was there to knock away', evs(w, 'cut').length === 0);
  ok('no blow starts while it reels', !early && startAt - hitAt >= T(REEL.time) - 1, [hitAt, startAt]);
  ok('the press is kept: the blow begins as the reeling ends', startAt - hitAt <= T(REEL.time) + 2, [hitAt, startAt]);
  ok('and lands', evs(w, 'hit', 2, 1).length === 1);
}
{ // No press, no blow.
  const w = mk('wolf', 'wolf'); let swung = false;
  for (let i = 0; i < 50; i++) { tick(w, i === 0 ? BTN.attack : 0, 0); if (w.D.st.swing >= 0) swung = true; }
  ok('reeling alone starts nothing', !swung && w.D.st.reelT === 0);
}
{ // Both swing in the same instant: both land, neither is knocked away.
  const w = mk('wolf', 'wolf');
  for (let i = 0; i < 30; i++) tick(w, i === 0 ? BTN.attack : 0, i === 0 ? BTN.attack : 0);
  ok('blows in the same instant both land', evs(w, 'hit', 1, 2).length === 1 && evs(w, 'hit', 2, 1).length === 1, w.ev.filter((e) => e[1] === 'hit'));
  ok('and neither is knocked away', evs(w, 'cut').length === 0);
}
{ // Drawing back for a lunge: knocked away. A lunge already let go: past stopping.
  const w = mk('wolf', 'wolf', 6);
  for (let i = 0; i < T(LUNGE.hold) + 6; i++) tick(w, 0, BTN.attack);
  ok('drawn back for a lunge', w.D.st.lungeC > 0, w.D.st.lungeC);
  w.g.damage(w.D, w.A, 10, 'wolf', { facing: 1, melee: true });
  ok('a blow knocks the draw-back away', w.D.st.lungeC < 0 && w.g.events.some((e) => e[0] === 'cut' && e[1] === 2), w.D.st.lungeC);
  w.g.events = [];
  for (let i = 0; i < 6; i++) tick(w, 0, BTN.attack);
  ok('and it can\'t be drawn back again while reeling', w.D.st.lungeC < 0 && w.D.st.swing < 0 && w.D.st.reelT > 0, [w.D.st.lungeC, w.D.st.swing]);
}
{
  const w = mk('wolf', 'wolf', 3.2); let cut = false;
  for (let i = 0; i < T(LUNGE.hold + LUNGE.full) + 2; i++) tick(w, 0, BTN.attack);
  tick(w, 0, 0);
  ok('a lunge let go', w.D.st.combo === 3 && w.D.st.swing >= 0, [w.D.st.combo, w.D.st.swing]);
  w.g.damage(w.D, w.A, 10, 'wolf', { facing: 1, melee: true });
  cut = w.g.events.some((e) => e[0] === 'cut'); w.g.events = [];
  for (let i = 0; i < 20; i++) tick(w);
  ok('is past stopping', !cut && evs(w, 'hit', 2, 1).length === 1, cut);
}
{ // A bow's draw is spoiled too.
  const w = mk('wolf', 'fox', 6);
  for (let i = 0; i < 12; i++) tick(w, 0, BTN.attack);
  ok('a bow being drawn', w.D.st.draw > 0.2, w.D.st.draw);
  w.g.damage(w.D, w.A, 10, 'wolf', { facing: 1, melee: true });
  ok('a blow spoils the draw', w.D.st.draw === 0 && w.g.events.some((e) => e[0] === 'cut' && e[1] === 2));
  for (let i = 0; i < 6; i++) tick(w, 0, BTN.attack);
  ok('and no drawing while reeling', w.D.st.draw === 0 && w.D.st.reelT > 0, w.D.st.draw);
  for (let i = 0; i < T(REEL.time); i++) tick(w, 0, BTN.attack);
  ok('then it draws again', w.D.st.draw > 0, w.D.st.draw);
}
{ // Only a blade does it: an arrow, a kick or a fall leaves a swing be.
  const w = mk('wolf', 'wolf', 6);
  for (let i = 0; i < 4; i++) tick(w, 0, i === 0 ? BTN.attack : 0);
  w.g.damage(w.D, w.A, 10, 'fox', { facing: 1 });
  ok('an arrow knocks nothing away', w.D.st.swing >= 0 && w.D.st.reelT === 0 && !w.g.events.some((e) => e[0] === 'cut'), w.D.st.swing);
}

// ---- struck: guard, and hit back ----
{
  const w = mk('wolf', 'wolf'); let hitAt = -1;
  // The attacker chains two blows. The other is struck by the first, gets its guard up for the second, and answers.
  for (let i = 0; i < 80; i++) {
    const guarded = evs(w, 'hit', 1, 2).find((e) => e[5] >= 1);
    const db = hitAt < 0 ? 0 : !guarded ? BTN.block : i === guarded[0] + 2 ? BTN.block | BTN.attack : i < guarded[0] + 2 ? BTN.block : 0;
    tick(w, i === 0 || i === wind + 2 ? BTN.attack : 0, db);
    if (hitAt < 0 && evs(w, 'hit', 1, 2).length) hitAt = i;
    if (guarded && guarded[0] === w.seq) ok('a blow held on the guard ends the reeling', w.D.st.reelT === 0 && w.D.st.ripT > 0, [w.D.st.reelT, w.D.st.ripT]);
  }
  const hits = evs(w, 'hit', 1, 2), back = evs(w, 'hit', 2, 1);
  ok('the first lands, the second is held', hits.length === 2 && hits[0][5] === 0 && hits[1][5] === 1, hits);
  ok('the second comes before a swing could have', hits.length === 2 && (hits[1][0] - hits[0][0]) * SIM_DT < REEL.time + wolf.windup, hits.map((h) => h[0]));
  ok('and the answer lands (a riposte)', back.length === 1 && back[0][10] === 1 && back[0][4] > 0, back);
}
{ // A riposte under way isn't knocked away: it's what the guard earned.
  const w = mk('wolf', 'wolf', 6);
  w.D.st.ripT = 0.5; tick(w, 0, BTN.attack); tick(w);
  ok('a riposte begun', w.D.st.combo === 4 && w.D.st.swing >= 0, [w.D.st.combo, w.D.st.swing]);
  w.g.damage(w.D, w.A, 10, 'wolf', { facing: 1, melee: true });
  ok('is not knocked away', w.D.st.swing >= 0 && !w.g.events.some((e) => e[0] === 'cut'), w.D.st.swing);
}

// ---- a blow drawn well back smashes through a held guard ----
const lunge = (w, charge, db = () => BTN.block, steps = 75) => {
  const hold = T(LUNGE.hold + charge * LUNGE.full) + 1;
  for (let i = 0; i < 6; i++) tick(w, 0, db(-1));
  for (let i = 0; i < steps; i++) tick(w, i < hold ? BTN.attack : 0, db(i, hold));
};
{
  const w = mk('wolf', 'wolf'), max = SPECIES.wolf.hp;
  lunge(w, 1);
  const hit = evs(w, 'hit', 1, 2)[0], gb = evs(w, 'gb', 2)[0], L = lungeFor(wolf);
  ok('a fully drawn lunge goes through the guard', hit && hit[5] === 0 && hit[4] > 0, hit);
  ok('with part of its harm', hit && hit[4] === Math.round(wolf.dmg * L.dmgMax * CRUSH.dmg) && w.D.hp === max - hit[4], [hit && hit[4], wolf.dmg * L.dmgMax * CRUSH.dmg]);
  ok('the guard is broken outright, and told as smashed', gb && gb[3] === 1 && gb[4] === 1 && w.ev.indexOf(gb) > w.ev.indexOf(hit), gb);
  ok('it is out', evs(w, 'gb').length === 1 && w.D.st.guard < SPECIES.wolf.block.guard * 0.5 && w.A.stats.crush === 1, w.D.st.guard);
}
{
  const w = mk('wolf', 'wolf'), max = SPECIES.wolf.hp;
  lunge(w, CRUSH.charge - 0.25);
  const hit = evs(w, 'hit', 1, 2)[0];
  ok('a lunge not drawn far enough is held', hit && hit[5] === 1 && hit[4] === 0 && w.D.hp === max && !evs(w, 'gb').length, hit);
}
{
  const w = mk('wolf', 'wolf'), max = SPECIES.wolf.hp;
  lunge(w, CRUSH.charge + 0.1);
  const hit = evs(w, 'hit', 1, 2)[0];
  ok('drawn just past the mark, it goes through', hit && hit[5] === 0 && hit[4] > 0 && evs(w, 'gb').length === 1, hit);
}
{ // A perfect block still stops it: the guard goes up as the lunge is let go.
  const w = mk('wolf', 'wolf'), max = SPECIES.wolf.hp;
  lunge(w, 1, (i, hold) => (i >= hold ? BTN.block : 0));
  const hit = evs(w, 'hit', 1, 2)[0];
  ok('a perfect block stops even that', hit && hit[5] === 2 && w.D.hp === max && !evs(w, 'gb').length && !w.D.st.guardOut, hit);
}
{ // A badger's leap does the same.
  const w = mk('badger', 'wolf', 4.8); // (far enough that it comes down in front of the guard, not past it)
  lunge(w, 1);
  const hit = evs(w, 'hit', 1, 2)[0];
  ok('a badger\'s leap drawn right back goes through too', hit && hit[5] === 0 && hit[4] > 0 && evs(w, 'gb').some((e) => e[4] === 1), hit);
}

// ---- a swing that hits nothing costs ----
const swingLen = (w, presses) => { // seconds from the first press until the blade is at rest again, and the blows thrown
  let n0 = w.A.st.swingN, swings = 0, end = -1, combos = [];
  for (let i = 0; i < 130; i++) {
    tick(w, presses.includes(i) ? BTN.attack : 0);
    if (w.A.st.swingN !== n0) { n0 = w.A.st.swingN; swings++; combos.push(w.A.st.combo); }
    if (swings && w.A.st.swing < 0 && end < 0 && i > presses[presses.length - 1]) end = i;
  }
  return { secs: end * SIM_DT, swings, combos };
};
{
  const d0 = swingDef(wolf, 0), d1 = swingDef(wolf, 0, true);
  ok('a miss recovers slower by the rule', Math.abs(d1.recover - d0.recover * MISS.rec) < 1e-9 && d1.windup === d0.windup && MISS.rec > 1.1);
  const hitW = mk('wolf', 'fox'); hitW.D.hp = 1e4; const a = swingLen(hitW, [0]);
  const airW = mk('wolf', 'fox', 9), b = swingLen(airW, [0]);
  ok('a blow that lands recovers as before', Math.abs(a.secs - (d0.windup + d0.recover)) < SIM_DT * 2, a.secs);
  ok('one that hits nothing takes longer', Math.abs(b.secs - (d1.windup + d1.recover)) < SIM_DT * 2 && b.secs > a.secs + 0.1, [a.secs, b.secs]);
  ok('and is counted', airW.A.stats.miss === 1 && !hitW.A.stats.miss, airW.A.stats.miss);
}
{ // Three presses: on a foe they chain into the combo; in the air each begins the combo again.
  // (A press as each blow lands asks for the next: it chains in if the blow landed, and waits out the recovery if not.)
  const d0 = swingDef(wolf, 0), d1 = swingDef(wolf, 1), dm = swingDef(wolf, 0, true), whole = T(dm.windup + dm.recover) + 1;
  const on = mk('wolf', 'fox'); on.D.hp = 1e4; const a = swingLen(on, [0, T(d0.windup) + 2, T(d0.chain + d1.windup) + 3]);
  const air = mk('wolf', 'fox', 9), b = swingLen(air, [0, T(dm.windup) + 3, whole + T(dm.windup) + 3]);
  ok('landed blows chain', a.swings === 3 && a.combos.join() === '0,1,2', a.combos);
  ok('missed ones never do', b.swings === 3 && b.combos.every((c) => c === 0), b.combos);
  ok('so three in the air take far longer', b.secs > a.secs + 0.3, [a.secs, b.secs]);
}
{ // A blow held on a guard is no miss (it has its own cost), nor is one that chops wood.
  const w = mk('wolf', 'wolf');
  for (let i = 0; i < 30; i++) tick(w, i === 2 ? BTN.attack : 0, BTN.block);
  ok('a guarded blow is no miss', !w.A.stats.miss && evs(w, 'hit', 1, 2).length === 1);
  const g = w.g, W = g.world, id = W.pieces.findIndex((p, i) => W.alive[i] && !p.fixed && p.k === 'crate');
  ok('a crate to chop', id >= 0);
  const p = W.pieces[id], st = w.A.st, hp0 = W.hp[id];
  Object.assign(st, { x: p.x, z: p.z + p.sz / 2 + 1.1, yaw: 0, vx: 0, vy: 0, vz: 0 }); st.y = groundHeight(st.x, st.z) + 0.02;
  Object.assign(w.D.st, { x: p.x + 40, z: p.z });
  const pitch = Math.atan2(p.y + p.sy / 2 - (st.y + 1.3), 1.1); // (looking down at it)
  for (let i = 0; i < 30; i++) { ++w.seq; g.queueInput(1, [[w.seq, 0, 0, 0, pitch, i === 2 ? BTN.attack : 0, w.A.spawnN]]); g.step(); }
  ok('the blow chops it', !W.alive[id] || W.hp[id] < hp0, [hp0, W.hp[id]]);
  ok('and chopping wood is no miss', !w.A.stats.miss, w.A.stats.miss);
}

// ---- bots play it ----
// (The bot does nothing but fight the one in front of it: no errands, no looking about.)
const duel = (w) => {
  const B = w.D, A = () => w.A, bot = B.bot;
  bot.think = (dt) => {
    bot.t += dt; const cmd = { mx: 0, mz: 0, yaw: bot.yaw, pitch: bot.pitch, b: 0 };
    B.st.cd = 99; B.st.uses = 0;
    if (B.st.down || !A().alive || A().st.down) return cmd;
    bot.target = A().id; bot.fight(A(), cmd, dt, true); return cmd;
  };
};
{ // Struck from the front, a bot gets its guard up while it reels, more often than not.
  let up = 0; const N = 40;
  for (let k = 0; k < N; k++) {
    const w = mk('wolf', 'wolf', 1.9, true); duel(w);
    for (let i = 0; i < 3; i++) tick(w);
    w.D.st.swing = -1; w.D.st.lungeC = -1; w.D.st.blocking = false; w.D.bot.blockUntil = 0; w.D.bot.lungeUntil = 0;
    w.g.damage(w.D, w.A, 10, 'wolf', { facing: 1, melee: true });
    let blocked = false;
    for (let i = 0; i < 8; i++) { tick(w); if (w.D.st.blocking) blocked = true; }
    if (blocked) up++;
  }
  ok('a struck bot guards about as often as WITS.struck', Math.abs(up / N - WITS.struck) < 0.25, up / N);
}
{ // In front of a guard that never comes down, a bot draws back and smashes it.
  let smashed = 0; const N = 12;
  for (let k = 0; k < N; k++) {
    const w = mk('wolf', 'wolf', 2.2, true); duel(w); w.A.hp = 1e4;
    let got = false;
    for (let i = 0; i < T(8) && !got; i++) {
      // (Turned to face it always, and never swinging: only the guard.)
      const dx = w.D.st.x - w.A.st.x, dz = w.D.st.z - w.A.st.z;
      ++w.seq; w.g.queueInput(1, [[w.seq, 0, 0, Math.atan2(-dx, -dz), 0, BTN.block, w.A.spawnN]]); w.g.step();
      if (w.g.events.some((e) => e[0] === 'gb' && e[1] === 1 && e[3] === 1)) got = true;
      w.g.events = [];
    }
    if (got) smashed++;
  }
  ok('a bot smashes a guard that is only ever held', smashed >= N * 0.6, smashed + ' of ' + N);
}

ok('the numbers are sane', REEL.time > 0.2 && REEL.time < 0.7 && CRUSH.charge > 0.3 && CRUSH.charge < 1 && CRUSH.dmg > 0 && CRUSH.dmg <= 1 && COMBO.length === 3);
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(fails ? 1 : 0);
