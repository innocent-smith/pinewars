// Sets how loud each ready-made sound is played, from the list below (the loudest 60 ms, ear-weighted), and writes
// client/src/sound-levels.js. A full-blooded sword hit is 0.2; halve for 6 dB down.
import { writeFileSync } from 'node:fs'; import { SOUNDS, render, SR } from '../../client/src/synth.js'; import { measure } from './sound-cal.mjs';
const T = { hit: .2, hitHeavy: .27, hitKnife: .16, hitPick: .2, hitArrow: .13, kickHit: .18, hurt: .17, clang: .19, guardUp: .04, tock: .18, ting: .14, guardBreak: .24,
  swing: .055, swingLight: .045, heavySwing: .08, pickSwing: .06, dash: .06, whiz: .08,
  knock: .13, chop: .13, knockHeavy: .22, stoneHit: .09, strawHit: .09, crack: .18, crumble: .15, rustleBreak: .14, collapse: .2, groan: .07, thunk: .09, hammer: .11, raised: .15, ribbon: .1, alarm: .2,
  twang: .13, creak: .03, arrowOut: .03, nock: .035, xbow: .15, crank: .04, sticksIn: .08, barricade: .17, step: .022, stepGrass: .02, stepWood: .035, stepWet: .026, jingle: .028, land: .05, jump: .035, boing: .05, thump: .16, drag: .03, knockout: .13, charge: .08, heartbeat: .08,
  boom: .36, fuse: .035, smoke: .13, crackle: .02, flap: .016, pineCreak: .024, flutter: .055, drum: .2, countTick: .09, horn: .17, contested: .09, fanfare: .2, cheer: .15, lose: .12, takedown: .12, ready: .08, join: .12, spawn: .11, gotUp: .11, capTick: .07, lute: .085, ui: .04, hitmark: .035, headshot: .06, howl: .13,
  robin: .045, chickadee: .04, finch: .04, woodpecker: .04, caw: .05, owl: .05, cricket: .014, frog: .03, flute: .06 };
const V = { attack: .06, hurt: .085, die: .09, cry: .085 }, out = {};
for (const n of Object.keys(SOUNDS)) { const want = T[n] ?? V[n.split('.')[1]]; if (!want) { console.log('no level for', n); continue; } let m = 0; for (let k = 0; k < SOUNDS[n][0]; k++) m += measure(render(n, k)).loud / SOUNDS[n][0]; out[n] = +(want / m).toFixed(3); }
writeFileSync(new URL('../../client/src/sound-levels.js', import.meta.url), `// The ready-made sounds' sample rate, and how loud each is played (worked out by tools/scratch/sound-mix.mjs).\nexport const SR = ${SR};\nexport const LEVEL = {\n${Object.entries(out).map(([k, v]) => `  ${k.includes('.') ? `'${k}'` : k}: ${v},`).join('\n')}\n};\n`);
console.log(Object.keys(out).length, 'levels; loudest gains', Object.entries(out).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x.join(' ')).join(', '));
