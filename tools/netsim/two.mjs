const root = process.argv[2], N = +process.argv[3];
const { Game } = await import(root + '/server/game.js');
const noop = () => {}; const games = [];
for (let k = 0; k < N; k++) { const t0 = performance.now(); const g = new Game(new Proxy({}, { get: () => noop })); const ctor = performance.now() - t0;
  let id = 1; for (const team of [0, 1]) for (let i = 0; i < 6; i++) g.addPlayer({ id: id++, name: 'b', team, species: ['wolf', 'badger', 'hare', 'fox', 'mole'][(i + team) % 5], bot: true });
  games.push(g); console.log('build game', k, ctor.toFixed(0) + 'ms'); }
const t = [];
for (let n = 0; n < 60 * 30; n++) { const a = performance.now(); for (const g of games) { g.step(); if (n % 2 === 0) JSON.stringify(g.snapshot()); } t.push([performance.now() - a, n, games.map((g) => g.phase).join()]); }
const s = t.map((x) => x[0]).sort((a, b) => a - b);
console.log(`${N} games: per tick p50 ${s[s.length >> 1].toFixed(1)} p95 ${s[Math.floor(s.length * .95)].toFixed(1)} p99 ${s[Math.floor(s.length * .99)].toFixed(1)} max ${s.at(-1).toFixed(1)}ms  ticks>33ms ${s.filter((x) => x > 33).length}`);
console.log('worst ticks:', t.sort((a, b) => b[0] - a[0]).slice(0, 8).map((x) => `${x[0].toFixed(0)}ms@tick${x[1]}(${x[2]})`).join(' '));
