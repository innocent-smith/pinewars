import { Game } from '../server/game.js';
import { pickSpecies } from '../server/bot.js';
const room = { onMatchOver() {}, sendInit() {} };
const g = new Game(room);
for (let i = 0; i < 12; i++) g.addPlayer({ id: 100 + i, name: 'b' + i, team: i % 2, species: pickSpecies(i % 2 === 0), bot: true });
const by = {}, where = {}, cause = {};
let steps = 0;
while (steps++ < 30 * 200) {
  g.step();
  for (const e of g.events) if (e[0] === 'die') {
    const V = g.players.get(e[1]), K = g.players.get(e[2]);
    if (!V || !g.isAttacker(V)) continue;
    const ks = K ? K.st.species + (g.isAttacker(K) ? '(atk)' : '(def)') : 'none';
    by[ks] = (by[ks] || 0) + 1;
    const z = Math.round(e[6] / 100 / 10) * 10; where[z] = (where[z] || 0) + 1;
    cause[e[3]] = (cause[e[3]] || 0) + 1;
  }
  g.events = [];
}
console.log('attacker deaths by killer', by);
console.log('by z band', where);
console.log('by cause', cause);
console.log('teams', [...g.players.values()].map((P) => `${P.team === g.attackers() ? 'A' : 'D'}:${P.st.species}`).join(' '));
