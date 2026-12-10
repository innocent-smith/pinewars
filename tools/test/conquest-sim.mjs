// Bots-only Conquest battles on Brackenford, fast-forwarded, with the books checked as they go.
// Seeded, so a failure can be replayed: node tools/test/conquest-sim.mjs [matches] [size] [seed0]
// Exits 1 (and prints FAIL lines) if a battle never ends, a creature leaves the world, tickets go wrong,
// or bots stop playing the mode (nobody takes a banner, nobody gets knocked out).
const N = +(process.argv[2] || 3), SIZE = +(process.argv[3] || 6), SEED0 = +(process.argv[4] || 1);
let s = 0; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const { Game, CQ, ROUND } = await import('../../server/game.js');
const { pickSpecies } = await import('../../server/bot.js');

let fails = 0, n = 0; const ok = (what, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', what, x); } };
const wins = [0, 0, 0];
for (let m = 0; m < N; m++) {
  const seed = SEED0 + m; s = seed;
  let overCalls = 0, winner = null;
  const room = { settings: { mode: 'conquest', size: SIZE }, onMatchOver(w) { overCalls++; winner = w; }, sendInit() {} };
  const g = new Game(room);
  for (let i = 0; i < SIZE * 2; i++) g.addPlayer({ id: 100 + i, name: 'b' + i, team: i % 2, species: pickSpecies(i % 2 === 0), bot: true });
  const start = g.tickets[0], caps = [0, 0], kos = [0, 0]; let steps = 0, lost = 0, threw = null, badTickets = 0, rising = 0; const prev = [...g.tickets];
  const limit = 30 * (CQ.prep + CQ.time + ROUND.matchEnd + 30);
  const t0 = performance.now();
  try {
    while (!g.over && steps < limit) {
      g.step(); steps++;
      for (const e of g.events) {
        if (e[0] === 'flag' && e[2] >= 0) caps[e[2]]++;
        if (e[0] === 'die') { const V = g.players.get(e[1]); if (V) kos[V.team]++; }
      }
      g.events = [];
      for (const t of [0, 1]) { const k = g.tickets[t]; if (!Number.isFinite(k) || k < 0 || k > start) badTickets++; if (k > prev[t] + 1e-9) rising++; prev[t] = k; }
      if (steps % 30 === 0) for (const P of g.players.values()) if (P.st && ![P.st.x, P.st.y, P.st.z].every(Number.isFinite)) lost++;
    }
  } catch (e) { threw = e.stack || String(e); }
  const secs = steps / 30, wall = (performance.now() - t0) / 1000;
  ok(`#${seed} no exception`, !threw, threw);
  ok(`#${seed} battle ends`, g.over && overCalls === 1, `over=${g.over} told ${overCalls}x after ${secs.toFixed(0)} s`);
  ok(`#${seed} winner is a side or a draw`, [-1, 0, 1].includes(winner), winner);
  ok(`#${seed} results are the tickets left`, Array.isArray(g.results) && g.results.every((r) => Number.isInteger(r) && r >= 0 && r <= start), g.results);
  ok(`#${seed} winner agrees with tickets`, winner === -1 || g.results[winner] >= g.results[1 - winner], [winner, g.results]);
  ok(`#${seed} tickets stay in range`, badTickets === 0, badTickets);
  ok(`#${seed} tickets never come back`, rising === 0, rising);
  ok(`#${seed} nobody leaves the world`, lost === 0, lost);
  ok(`#${seed} both sides take banners`, caps[0] > 0 && caps[1] > 0, caps);
  // (Two a side, the better pair can go a whole battle without one of them going out, now that health comes back
  // between fights: about 1 battle in 80. From three a side up, both sides always lose somebody.)
  ok(`#${seed} creatures get knocked out`, SIZE <= 2 ? kos[0] + kos[1] > 0 : kos[0] > 0 && kos[1] > 0, kos);
  ok(`#${seed} tickets get spent`, g.results[0] < start || g.results[1] < start, g.results);
  wins[winner === -1 ? 2 : winner]++;
  console.log(`#${seed} ${SIZE}v${SIZE}: winner ${winner} after ${(secs / 60).toFixed(1)} min, tickets ${g.results.join('-')} of ${start}, banners taken ${caps.join('/')}, knock-outs ${kos.join('/')} (${wall.toFixed(1)} s to run)`);
}
console.log(`wins Russet ${wins[0]}, Bluebell ${wins[1]}, draws ${wins[2]}`);
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(fails ? 1 : 0);
