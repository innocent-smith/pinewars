// A scripted player (real inputs, not a bot) against one, two and three bots, in the open: how long it lasts and
// how often it wins, by how it plays. node tools/netsim/outnumbered.mjs <repo root> [duels] [seed]
// Plans: wait (walk in and do nothing: how fast an undefended creature falls), mash (tap attack without pause),
// turtle (guard held whenever a foe is near; hit back after each blow held, then two more taps), and answer (mash,
// but guard after being struck until a blow is held, then hit back), and fighter (answer, and it reads the foe as a
// practiced player would, a quarter second late: a quick blow at a foe drawing back for a lunge, a charged blow at one
// sat behind its guard, the guard up for some of the swings it sees coming). A report to compare two builds with, not
// a test.
const root = process.argv[2], N = +(process.argv[3] || 200), seed = +(process.argv[4] || 1);
const { Game } = await import(root + '/server/game.js'); const { SPECIES, LUNGE, CRUSH } = await import(root + '/shared/species.js');
const { BTN } = await import(root + '/shared/sim.js'); const { groundHeight } = await import(root + '/shared/terrain.js');
let s = seed * 7919; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const noop = () => {}; const X = 30, Z = 50;
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : NaN; };

function run(plan, me, foe, foes) {
  let wins = 0, losses = 0; const lens = [], hpLeft = [], myHits = [];
  for (let n = 0; n < N; n++) {
    const g = new Game(new Proxy({}, { get: () => noop }));
    g.addPlayer({ id: 1, name: 'me', team: 0, species: me });
    for (let i = 0; i < foes; i++) g.addPlayer({ id: 2 + i, name: 'b' + i, team: 1, species: foe, bot: true });
    g.phase = 'live'; g.phaseT = 1e4;
    const A = g.players.get(1), Bs = [...g.players.values()].filter((P) => P.bot);
    const put = (P, x, z, yaw) => { Object.assign(P.st, { x, z, y: groundHeight(x, z) + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true, cd: 99, uses: 0 }); if (P.bot) P.bot.yaw = yaw; };
    put(A, X, Z + 3, 0);
    Bs.forEach((B, i) => put(B, X + (i - (foes - 1) / 2) * 1.6, Z - 3 + Math.random(), Math.PI));
    for (const B of Bs) { const bot = B.bot; bot.think = (dt) => { bot.t += dt; if ((bot.errT -= dt) <= 0) { bot.errT = 0.4 + Math.random() * 0.4; bot.err = (Math.random() - 0.5) * 0.14; bot.errP = (Math.random() - 0.5) * 0.08; } if ((bot.strafeT -= dt) <= 0) { bot.strafeT = 0.6 + Math.random(); bot.strafe = Math.random() < 0.5 ? -1 : 1; } const cmd = { mx: 0, mz: 0, yaw: bot.yaw, pitch: bot.pitch, b: 0 }; B.st.cd = 99; B.st.uses = 0; if (B.st.down || !A.alive || A.st.down) return cmd; bot.target = A.id; bot.fight(A, cmd, dt, true); return cmd; }; }
    let seq = 0, first = -1, done = 0, ripAt = -1, taps = 0, hits = 0, tapT = 0, guardTill = -1, satAt = -1, backAt = -1, hold = -1, seenN = -1, seenAt = -1, seenGo = false;
    const range = SPECIES[me].weapon.range + 0.1;
    // Struck: the guard stays up for as long as a fresh blow of theirs would take to come, and a little over.
    const fw = SPECIES[foe].weapon, guardFor = Math.round((fw.recover + fw.windup) * 30) + 4;
    for (let t = 0; t < 45 * 30 && !done; t++) {
      // Nearest foe still up.
      let T = null, td = 1e9; for (const B of Bs) if (B.alive && !B.st.down) { const d = Math.hypot(B.st.x - A.st.x, B.st.z - A.st.z); if (d < td) { td = d; T = B; } }
      if (!T) { done = 1; break; }
      const yaw = Math.atan2(-(T.st.x - A.st.x), -(T.st.z - A.st.z));
      let b = 0, mz = td > range ? 1 : 0;
      A.st.cd = 99; A.st.uses = 0;
      if (plan === 'mash') { if (td < range + 0.6 && t % 5 < 2) b |= BTN.attack; }
      else if (plan === 'turtle') {
        // Guard up when they're near. A blow held: press attack a quarter second later, then two more taps, then guard again.
        if (A.st.ripT > 0 && ripAt < 0 && taps === 0) ripAt = t + 8;
        if (ripAt >= 0 && t >= ripAt) { b |= BTN.attack; ripAt = -1; taps = 2; tapT = t + 7; }
        else if (taps > 0 && A.st.swing >= 0) { if (t >= tapT) { b |= BTN.attack; taps--; tapT = t + 9; } }
        else if (td < 5 && A.st.swing < 0) { b |= BTN.block; if (ripAt < 0) taps = 0; mz = td > range ? 0.6 : 0; }
      }
      else if (plan === 'answer') {
        if (A.st.ripT > 0 && ripAt < 0) ripAt = t + 8;
        if (ripAt >= 0 && t >= ripAt) { b |= BTN.attack; ripAt = -1; guardTill = -1; }
        else if (t < guardTill && A.st.swing < 0) b |= BTN.block;
        else if (ripAt < 0 && td < range + 0.6 && t % 5 < 2) b |= BTN.attack;
      }
      else if (plan === 'fighter') {
        const q = T.st, need = Math.round((LUNGE.hold + (CRUSH ? CRUSH.charge : 0.6) * LUNGE.full) * 30) + 3;
        satAt = q.blocking ? (satAt < 0 ? t : satAt) : -1; backAt = q.lungeC >= 0 ? (backAt < 0 ? t : backAt) : -1;
        if (q.swing >= 0 && q.swingN !== seenN) { seenN = q.swingN; seenAt = t; seenGo = Math.random() < 0.4; }
        // My blow stopped on their guard: the answer is coming, so the guard goes up for it as my swing ends.
        if (A.st.foil && A.st.swing >= 0) guardTill = Math.max(guardTill, t + 26);
        if (A.st.ripT > 0 && ripAt < 0) ripAt = t + 8;
        if (ripAt >= 0 && t >= ripAt) { b |= BTN.attack; ripAt = -1; guardTill = -1; hold = -1; }
        else if (ripAt >= 0) b |= BTN.block;
        else if ((A.st.reelT > 0 || t < guardTill) && A.st.swing < 0) { b |= BTN.block; hold = -1; }
        // Their lunge being drawn back, seen for a quarter second: a quick blow if they're in reach, else back off.
        else if (backAt >= 0 && t - backAt >= 7) { hold = -1; if (td < range + 0.4) { if (t % 5 < 2) b |= BTN.attack; } else mz = -1; }
        // Holding my own charged blow (begun when they'd sat behind the guard a quarter second).
        else if (hold >= 0) { if (t - hold < need) { b |= BTN.attack; mz = td > range ? 0.3 : 0; } else hold = -1; }
        else if (satAt >= 0 && t - satAt >= 7 && td < range + 1.2 && A.st.swing < 0) { hold = t; b |= BTN.attack; }
        // A swing seen coming (some of them, a fifth of a second late): the guard goes up to meet it.
        else if (seenGo && q.swing >= 0 && q.combo !== 3 && t - seenAt >= 6 && t - seenAt < 20 && A.st.swing < 0) b |= BTN.block;
        // Their guard is up (seen a fifth of a second ago): no swinging into it.
        else if (satAt >= 0 && t - satAt >= 6) { mz = td > range ? 0.3 : 0; }
        else if (td < range + 0.6 && t % 5 < 2) b |= BTN.attack;
      }
      g.queueInput(1, [[++seq, 0, mz, yaw, 0, b, A.spawnN]]);
      g.step();
      for (const e of g.events) {
        if (e[0] === 'hit' && first < 0) first = t;
        if (e[0] === 'hit' && e[1] === 1 && !e[4]) hits++;
        if (e[0] === 'hit' && e[2] === 1 && !e[4] && e[3] > 0) guardTill = t + guardFor;
        if (e[0] === 'down') { if (e[1] === 1) { losses++; done = 2; lens.push((t - first) / 30); } }
      }
      g.events = [];
      if (Bs.every((B) => !B.alive || B.st.down)) { wins++; done = 1; lens.push((t - first) / 30); hpLeft.push(A.hp); }
    }
    myHits.push(hits);
  }
  return `${plan.padEnd(7)} ${me} v ${foes} ${foe}: wins ${Math.round((100 * wins) / N)}%, fight ${median(lens).toFixed(1)} s (median), my clean blows ${median(myHits)}` + (hpLeft.length ? `, health left on a win ${Math.round(median(hpLeft))}` : '');
}
for (const foes of [1, 2, 3]) for (const plan of ['wait', 'mash', 'turtle', 'answer', 'fighter']) console.log(run(plan, 'wolf', 'wolf', foes));
console.log(run('mash', 'wolf', 'badger', 1)); console.log(run('turtle', 'wolf', 'badger', 1));
console.log(run('fighter', 'wolf', 'badger', 1)); console.log(run('mash', 'hare', 'wolf', 1)); console.log(run('fighter', 'hare', 'wolf', 1));
console.log(run('mash', 'badger', 'wolf', 2)); console.log(run('turtle', 'badger', 'wolf', 2)); console.log(run('fighter', 'badger', 'wolf', 2));
