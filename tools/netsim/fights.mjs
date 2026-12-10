// What a fight is, measured in bots-only battles: node tools/netsim/fights.mjs <repo root> [mode] [size] [battles] [seed0]
// (mode: conquest or siege; 16 a side and 2 battles unless told. A report to compare two builds with, not a test.)
// For every creature knocked down: how long from the first blow of that fight to the ground, how many were on it,
// and whether it got a blow of its own in. For every melee blow: what its target was doing when it landed.
const root = process.argv[2], MODE = process.argv[3] || 'conquest', SIZE = +(process.argv[4] || 16), N = +(process.argv[5] || 2), SEED0 = +(process.argv[6] || 1);
let s = 0; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const { Game } = await import(root + '/server/game.js');
const { pickSpecies } = await import(root + '/server/bot.js');
const { SPECIES, swingDef } = await import(root + '/shared/species.js');

const GAP = 3; // seconds without a blow that ends one fight and starts another
const downs = [];             // one per knockdown
const state = { idle: 0, windup: 0, recover: 0, charging: 0, guardFlank: 0, stunned: 0, other: 0 }; // target's state on a clean melee blow
const swings = { whiff: 0, clean: 0, guarded: 0, perfect: 0 };
let trades = 0, cleanMelee = 0, ripLanded = 0, secsLive = 0, gbs = 0; const outBy = {};
const median = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : NaN; };
const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * p))] : NaN; };

for (let m = 0; m < N; m++) {
  s = SEED0 + m;
  const room = { settings: { mode: MODE, size: SIZE }, onMatchOver() {}, sendInit() {} };
  const g = new Game(new Proxy(room, { get: (t, k) => (k in t ? t[k] : () => {}) }));
  for (let i = 0; i < SIZE * 2; i++) g.addPlayer({ id: 100 + i, name: 'b' + i, team: i % 2, species: pickSpecies(i % 2 === 0), bot: true });
  const taken = new Map(); // id -> blows taken while standing, this life
  const lastClean = new Map(); // "a>v" -> time of a's last clean melee blow on v
  let inStrike = null;
  const damage = g.damage.bind(g);
  g.damage = (Q, P, dmg, cause, o = {}) => {
    const q = Q.st, pre = { hp: Q.hp, swing: q.swing, combo: q.combo, blocking: q.blocking, down: q.down, lungeC: q.lungeC, stun: q.stunT, species: q.species, alive: Q.alive };
    const guarded = damage(Q, P, dmg, cause, o);
    if (!pre.alive || pre.down || g.truce) return guarded;
    const perfect = guarded && Q.perfectAt === g.time;
    if (inStrike) inStrike.push(perfect ? 'perfect' : guarded ? 'guarded' : 'clean');
    const rec = { t: g.time, a: P ? P.id : 0, melee: !!o.melee, cause, guarded, dealt: Math.max(0, pre.hp - Math.max(0, Q.hp)), hp: pre.hp };
    if (!taken.has(Q.id)) taken.set(Q.id, []);
    taken.get(Q.id).push(rec);
    if (o.melee && !guarded) {
      cleanMelee++;
      if (o.rip) ripLanded++;
      const w = SPECIES[pre.species].weapon;
      let k = 'idle';
      if (pre.stun > 0) k = 'stunned';
      else if (pre.blocking) k = 'guardFlank';
      else if (pre.lungeC >= 0) k = 'charging';
      else if (pre.swing >= 0 && w.kind === 'melee') k = pre.swing < swingDef(w, pre.combo).windup ? 'windup' : 'recover';
      state[k]++;
      // A trade: the two of them each land a clean blow on the other within 0.35 s.
      if (P) { const back = lastClean.get(Q.id + '>' + P.id); if (back != null && g.time - back <= 0.35) trades++; lastClean.set(P.id + '>' + Q.id, g.time); }
    }
    return guarded;
  };
  const strike = g.strike.bind(g);
  g.strike = (P, kind) => {
    inStrike = [];
    strike(P, kind);
    const r = inStrike; inStrike = null;
    swings[r.includes('clean') ? 'clean' : r.includes('perfect') ? 'perfect' : r.includes('guarded') ? 'guarded' : 'whiff']++;
  };
  const limit = 30 * 900;
  for (let steps = 0; !g.over && steps < limit; steps++) {
    g.step();
    if (g.phase === 'live') secsLive += 1 / 30;
    for (const e of g.events) {
      if (e[0] === 'gb') gbs++;
      if (e[0] === 'down') {
        const V = g.players.get(e[1]), list = taken.get(e[1]) || [];
        let i = list.length - 1;
        while (i > 0 && list[i].t - list[i - 1].t <= GAP) i--;
        const fight = list.slice(i);
        if (fight.length) {
          const t0 = fight[0].t, t1 = g.time;
          const foes = new Set(fight.map((h) => h.a)), late = new Set(fight.filter((h) => t1 - h.t <= 1.5).map((h) => h.a));
          const meleeFoes = new Set(fight.filter((h) => h.melee).map((h) => h.a));
          // Did the one who fell land anything on anyone in that time?
          let gave = 0; for (const [id, l] of taken) if (id !== e[1]) for (const h of l) if (h.a === e[1] && h.t >= t0 - 0.5 && h.t <= t1 && !h.guarded) gave++;
          downs.push({ sp: V.st.species, secs: t1 - t0, blows: fight.filter((h) => !h.guarded).length, guardedN: fight.filter((h) => h.guarded).length, foes: foes.size, late: late.size, meleeFoes: meleeFoes.size, gave, hp0: fight[0].hp, full: fight[0].hp >= SPECIES[V.st.species].hp * 0.95,
            allMelee: fight.every((h) => h.melee), anyRanged: fight.some((h) => !h.melee) });
        }
        taken.set(e[1], []);
      }
      if (e[0] === 'die') outBy[e[3]] = (outBy[e[3]] || 0) + 1;
      if (e[0] === 'die' || e[0] === 'up') taken.set(e[1], []);
    }
    g.events = [];
  }
  console.error(`battle ${m + 1}: ${(g.time / 60).toFixed(1)} min`);
}

const D = downs, n = D.length;
const share = (f) => `${Math.round((100 * D.filter(f).length) / n)}%`;
console.log(`\n${MODE} ${SIZE}v${SIZE}, ${N} battles, ${n} knockdowns (${(n / (secsLive / 60)).toFixed(1)} a minute)`);
console.log(`fight length, first blow to the ground: median ${median(D.map((d) => d.secs)).toFixed(2)} s, quarter under ${pct(D.map((d) => d.secs), 0.25).toFixed(2)} s, three quarters under ${pct(D.map((d) => d.secs), 0.75).toFixed(2)} s`);
console.log(`  under 1 s: ${share((d) => d.secs < 1)}   under 2 s: ${share((d) => d.secs < 2)}   over 5 s: ${share((d) => d.secs > 5)}`);
console.log(`clean blows taken per knockdown: median ${median(D.map((d) => d.blows))}; one blow: ${share((d) => d.blows === 1)}, two: ${share((d) => d.blows === 2)}`);
console.log(`started the fight at full health: ${share((d) => d.full)}; of those, median length ${median(D.filter((d) => d.full).map((d) => d.secs)).toFixed(2)} s`);
console.log(`foes that hit them in that fight: one ${share((d) => d.foes === 1)}, two ${share((d) => d.foes === 2)}, three or more ${share((d) => d.foes >= 3)}`);
console.log(`foes that hit them in the last 1.5 s: one ${share((d) => d.late === 1)}, two ${share((d) => d.late === 2)}, three or more ${share((d) => d.late >= 3)}`);
console.log(`fell without landing a blow of their own: ${share((d) => d.gave === 0)}; guarded at least one blow: ${share((d) => d.guardedN > 0)}`);
console.log(`blades only: ${share((d) => d.allMelee)}; something shot or thrown in it: ${share((d) => d.anyRanged)}`);
const solo = D.filter((d) => d.foes === 1 && d.allMelee), gang = D.filter((d) => d.foes >= 2);
console.log(`one on one with blades (${solo.length}): median ${median(solo.map((d) => d.secs)).toFixed(2)} s, ${median(solo.map((d) => d.blows))} blows; fell without a blow of their own ${Math.round((100 * solo.filter((d) => d.gave === 0).length) / solo.length)}%`);
console.log(`two or more on them (${gang.length}): median ${median(gang.map((d) => d.secs)).toFixed(2)} s`);
const cm = Object.values(state).reduce((a, b) => a + b, 0);
console.log(`\nwhat the target was doing when a clean blade landed (${cm}): ` + Object.entries(state).map(([k, v]) => `${k} ${Math.round((100 * v) / cm)}%`).join(', '));
console.log(`trades (each lands on the other within 0.35 s): ${trades} of ${cleanMelee} clean blows (${Math.round((100 * trades * 2) / cleanMelee)}% of blows are half of a trade)`);
const sw = Object.values(swings).reduce((a, b) => a + b, 0);
console.log(`swings (${sw}): ` + Object.entries(swings).map(([k, v]) => `${k} ${Math.round((100 * v) / sw)}%`).join(', ') + `; ripostes landed ${ripLanded}; guards broken ${gbs}`);
console.log('knocked out by: ' + Object.entries(outBy).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
