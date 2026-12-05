const root = process.argv[2]; const { Game } = await import(root + '/server/game.js'); const noop = () => {};
let cap = 0, deaths = 0, kills = [0, 0], n = 0, stuck = 0; const best = [];
for (let seed = 1; seed <= 16; seed++) { let s = seed * 7919; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const g = new Game(new Proxy({}, { get: () => noop })); let id = 1; const { pickSpecies } = await import(root + '/server/bot.js');
  for (const team of [0, 1]) for (let i = 0; i < 6; i++) g.addPlayer({ id: id++, name: 'b', team, species: pickSpecies(team === 0), bot: true });
  for (let t = 0; t < 320 * 30 && g.round === 0 && g.phase !== 'end'; t++) g.step();
  n++; if (g.results[0] != null && g.results[0] !== false) cap++; best.push(Math.round(g.best[0] * 5)); for (const P of g.players.values()) { deaths += P.stats.d; kills[P.team] += P.stats.k; } }
console.log(root.includes('/old/') ? 'OLD' : 'NEW', `16 rounds: attackers captured ${cap}, mean best capture ${(best.reduce((a, b) => a + b, 0) / n).toFixed(0)}%, deaths/round ${(deaths / n).toFixed(0)}, kills attack ${kills[0]} defend ${kills[1]}`);
