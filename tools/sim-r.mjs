import { Game } from '../server/game.js';
const room = { onMatchOver() {}, sendInit() {} };
const g = new Game(room);
g.round = +(process.env.R || 0);
const swapIds = process.env.SWAPID === '1';
for (let i = 0; i < 12; i++) g.addPlayer({ id: 100 + i, name: 'b' + i, team: swapIds ? 1 - (i % 2) : i % 2, species: 'wolf', bot: true });
let steps = 0;
while (g.phase !== 'end' && steps++ < 30 * 320) { g.step(); g.events = []; }
console.log(`R=${g.round} swapIds=${swapIds} attackers=team${g.attackers()} result`, g.results[g.round], 'progress', g.progress.toFixed(1));
