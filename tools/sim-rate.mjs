import { Game } from '../server/game.js';
import { pickSpecies } from '../server/bot.js';
let caps = 0, times = [];
const N = +(process.argv[2] || 8);
for (let k = 0; k < N; k++) {
  const g = new Game({ onMatchOver() {}, sendInit() {} });
  g.round = k % 2;
  for (let i = 0; i < 12; i++) { const team = i % 2; g.addPlayer({ id: 100 + i, name: 'b', team, species: pickSpecies(team === g.attackers()), bot: true }); }
  let s = 0; while (g.phase !== 'end' && s++ < 30 * 320) { g.step(); g.events = []; }
  const r = g.results[g.round];
  if (r !== false) { caps++; times.push(Math.round(r)); }
}
console.log(`captured ${caps}/${N}`, times);
