// Renders the game's synthesized sounds to WAV files named the way the sound lab's "Load a folder" reads them
// (wolf.attack's second take is wolf_attack_02.wav), so a new recipe can be heard against the game's own.
//
//   node tools/render-sounds.mjs <folder> [--from <module>] [--label <option>] [--takes <n>] [name or prefix ...]
//
// --from renders another synth module's SOUNDS (it exports SOUNDS and render(name, take), as client/src/synth.js does).
// --label names the files as an option of the sound (wolf_attack_organic_01.wav), so several recipes can sit side by
// side in the lab. Names pick sounds: an exact name (wolf.attack) or a prefix (wolf. for all of a wolf's voices).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SR } from '../client/src/sound-levels.js';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const from = opt('--from', 'client/src/synth.js'), label = opt('--label', ''), most = Number(opt('--takes', 0));
const [out, ...want] = args;
if (!out) { console.error('usage: node tools/render-sounds.mjs <folder> [--from module] [--label option] [--takes n] [names...]'); process.exit(1); }
const { SOUNDS, render } = await import(pathToFileURL(resolve(from)).href);

const snake = (n) => n.replace(/\./g, '_').replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
function wav(data) {
  const n = data.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, data[i] * 0.89)) * 32767), 44 + i * 2); // peak at -1 dBFS
  return b;
}

const names = Object.keys(SOUNDS).filter((n) => !want.length || want.some((w) => n === w || (w.endsWith('.') && n.startsWith(w))));
if (!names.length) { console.error('no sound matches ' + want.join(' ')); process.exit(1); }
mkdirSync(out, { recursive: true });
let files = 0;
for (const name of names) {
  const takes = most || SOUNDS[name][0];
  for (let k = 0; k < takes; k++) {
    writeFileSync(`${out}/${snake(name)}${label ? '_' + label : ''}_${String(k + 1).padStart(2, '0')}.wav`, wav(render(name, k)));
    files++;
  }
}
console.log(`${files} files for ${names.length} sounds in ${out}`);
