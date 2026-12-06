// The creature voices made by client/src/throat.js, as a sound set tools/render-sounds.mjs can render, so they can be
// heard against the game's own in the sound lab before they replace them. WILD=1.6 renders them straining harder.
//   node tools/render-sounds.mjs <folder> --from tools/voice-options.mjs --label organic
import { Sound } from '../client/src/synth.js';
import { THROATS, CALLS, creature, howl } from '../client/src/throat.js';

const wild = Number(process.env.WILD || 1);
export const SOUNDS = {};
for (const sp of Object.keys(THROATS)) for (const kind of Object.keys(CALLS)) SOUNDS[`${sp}.${kind}`] = [kind === 'attack' ? 4 : 3, CALLS[kind].d * 1.08 + 0.2, (s) => creature(s, sp, kind, { wild })];
SOUNDS.howl = [2, 3, (s) => howl(s, { wild })];

// Seeded as synth.js seeds its own, so a take is the same every time it's made.
export function render(name, take) {
  const [, secs, make] = SOUNDS[name];
  let h = 7; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const s = new Sound(secs, h + take * 977 + 1); make(s);
  return s.done();
}
