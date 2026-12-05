// Bot against bot, one on one, in the open: who knocks whom down, for each pair of fighters. The bots fight with
// their own melee code (Bot.fight), so this shows what the rules of a blow do to a straight fight.
// Args: root, duels per pair (default 60), seed.
const root = process.argv[2], N = +(process.argv[3] || 60), seed = +(process.argv[4] || 1);
const { Game } = await import(root + '/server/game.js'); const { SPECIES } = await import(root + '/shared/species.js');
const { groundHeight } = await import(root + '/shared/terrain.js');
let s = seed * 7919; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const noop = () => {};
const sps = ['wolf', 'badger', 'hare', 'mole'];
const X = 30, Z = 50;
const out = {}; let hits = 0, blocked = 0, rips = 0, ripLanded = 0, secs = 0;
for (const a of sps) for (const b of sps) {
  let wa = 0, wb = 0, draw = 0;
  for (let n = 0; n < N; n++) {
    const g = new Game(new Proxy({}, { get: () => noop }));
    g.addPlayer({ id: 1, name: 'a', team: 0, species: a, bot: true }); g.addPlayer({ id: 2, name: 'b', team: 1, species: b, bot: true });
    g.phase = 'live'; g.phaseT = 1e4;
    const A = g.players.get(1), B = g.players.get(2), gap = 4 + Math.random() * 2, side = Math.random() - 0.5;
    for (const [P, z, yaw] of [[A, Z + gap / 2, 0], [B, Z - gap / 2, Math.PI]]) { Object.assign(P.st, { x: X + side, z, y: groundHeight(X + side, z) + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true, cd: 99 }); P.bot.yaw = yaw; }
    // Each bot only fights: no wandering off, no skills (cd held high), just the blade.
    for (const [P, Q] of [[A, B], [B, A]]) {
      const bot = P.bot;
      bot.think = (dt) => {
        bot.t += dt;
        if ((bot.errT -= dt) <= 0) { bot.errT = 0.4 + Math.random() * 0.4; bot.err = (Math.random() - 0.5) * 0.14; bot.errP = (Math.random() - 0.5) * 0.08; }
        if ((bot.strafeT -= dt) <= 0) { bot.strafeT = 0.6 + Math.random(); bot.strafe = Math.random() < 0.5 ? -1 : 1; }
        const cmd = { mx: 0, mz: 0, yaw: bot.yaw, pitch: bot.pitch, b: 0 };
        P.st.cd = 99; P.st.uses = 0;
        if (P.st.down || !Q.alive) return cmd;
        bot.fight(Q, cmd, dt, true);
        return cmd;
      };
    }
    let t = 0, done = false;
    for (; t < 60 * 30 && !done; t++) {
      g.step();
      for (const e of g.events) {
        if (e[0] === 'hit' && e[3] >= 0 && (e[1] === 1 || e[1] === 2)) { hits++; if (e[4]) blocked++; if (e[9]) { if (!e[4]) ripLanded++; } }
        if (e[0] === 'sw' && e[2] === 5) rips++;
        if (e[0] === 'down') { if (e[1] === 2) wa++; else wb++; done = true; }
      }
      g.events = [];
    }
    if (!done) draw++;
    secs += t / 30;
  }
  out[a + ' v ' + b] = Math.round((wa / Math.max(1, wa + wb)) * 100);
}
console.log(`${root.split('/').slice(-2).join('/')}: ${N} duels a pair; row's win % against column`);
console.log('          ' + sps.map((x) => x.padStart(7)).join(''));
for (const a of sps) console.log(a.padEnd(10) + sps.map((b) => String(out[a + ' v ' + b]).padStart(7)).join(''));
console.log(`average duel ${(secs / (N * 16)).toFixed(1)} s; blows ${hits}, guarded ${Math.round((blocked / hits) * 100)}%; ripostes ${rips}, landed ${ripLanded}`);
