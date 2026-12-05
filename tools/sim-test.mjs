// Fast-forward a bots-only match and report what happened.
import { Game } from '../server/game.js';
import { pickSpecies } from '../server/bot.js';
const t0 = Date.now();
const room = { onMatchOver(w) { console.log('MATCH OVER winner', w); }, sendInit() {} };
const g = new Game(room);
const size = +(process.argv[2] || 6);
for (let i = 0; i < size * 2; i++) g.addPlayer({ id: 100 + i, name: 'b' + i, team: i % 2, species: process.env.MIX === 'swap' ? pickSpecies(i % 2 === 1) : process.env.MIX ? process.env.MIX : pickSpecies(i % 2 === 0), bot: true });
let lastPhase = '', broken = 0, kills = 0, steps = 0, atkDeaths = 0, defDeaths = 0;
const maxSteps = 30 * (+(process.argv[3] || 420));
let stepMs = 0;
while (!g.over && steps < maxSteps) {
  const a = performance.now();
  g.step(); steps++;
  stepMs += performance.now() - a;
  for (const e of g.events) { if (e[0] === 'pb') broken += e[1].length; if (e[0] === 'die') { kills++; const V = g.players.get(e[1]); if (V) (g.isAttacker(V) ? atkDeaths++ : defDeaths++); } }
  g.events = [];
  if (g.phase !== lastPhase) { console.log(`t=${g.time.toFixed(1)} round ${g.round} phase ${g.phase} progress ${g.progress.toFixed(1)}`); lastPhase = g.phase; }
  if (steps % (30 * 20) === 0) {
    const atk = [...g.players.values()].filter((P) => g.isAttacker(P) && P.alive);
    const avgZ = atk.reduce((s, P) => s + P.st.z, 0) / (atk.length || 1);
    const inside = atk.filter((P) => P.st.z < -6.5 && Math.abs(P.st.x) < 18).length;
    console.log(`  t=${g.time.toFixed(0)}s r${g.round} ${g.phase} attackers alive ${atk.length} avgZ ${avgZ.toFixed(1)} inside ${inside} progress ${g.progress.toFixed(1)} broken ${broken} deaths atk ${atkDeaths} def ${defDeaths}`);
  }
}
console.log('results', g.results, 'broken', broken, 'kills', kills, `sim ${(stepMs / steps).toFixed(2)} ms/tick`, `wall ${(Date.now() - t0) / 1000}s`);
