// Puts a folder of picked takes into the game: node tools/ship-sounds.mjs [folder] (sfx/picks unless told otherwise).
// The folder is named as the sound lab names a render's files (fox_attack_organic_01.wav is a take of fox.attack, its
// option "organic"; step_grass_03.wav one of stepGrass), one option per sound. Each take becomes client/sounds/
// <sound>_NN.flac (lossless, 16-bit, at its own rate: FLAC decodes in every browser and, unlike MP3, adds no silence
// before the hit), and client/sounds/sounds.json gives each sound's files and its gain: what brings the takes, on
// average, to the loudness of the game's own synthesized ones, as the lab's Match does. tools/build.mjs packs them into
// dist/sounds.bin; the game (client/src/sound-files.js) plays them in place of its own. Needs ffmpeg.
import { readdirSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SOUNDS, render } from '../client/src/synth.js';
import { SR } from '../client/src/sound-levels.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const from = process.argv[2] || root + 'sfx/picks', out = root + 'client/sounds/';
const snake = (n) => n.replace(/\./g, '_').replace(/[A-Z]/g, (ch) => '_' + ch.toLowerCase());
const NAMES = Object.keys(SOUNDS).sort((a, b) => snake(b).length - snake(a).length); // longest first: step_grass before step

// The lab's loudness: the loudest 60 ms after a rough ear weighting (client/src/lab-picks.js).
function loudness(b, sr) {
  const k1 = 1 - Math.exp((-2 * Math.PI * 110) / sr), k2 = 1 - Math.exp((-2 * Math.PI * 1500) / sr), N = Math.round(0.06 * sr);
  let hp = 0, lo = 0, acc = 0, best = 0; const w = new Float32Array(b.length);
  for (let i = 0; i < b.length; i++) { hp += (b[i] - hp) * k1; const x = b[i] - hp; lo += (x - lo) * k2; w[i] = x + (x - lo) * 0.6; }
  for (let i = 0; i < w.length; i++) { acc += w[i] * w[i]; if (i >= N) acc -= w[i - N] * w[i - N]; if (acc > best) best = acc; }
  return Math.sqrt(best / N);
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 });
// A file as the browser will have it: decoded, all channels to one.
function decoded(path) {
  const sr = +execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', path]).toString().trim();
  const b = ff('-i', path, '-f', 'f32le', '-ac', '1', '-');
  return { x: new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4), sr };
}

const groups = new Map();
for (const f of readdirSync(from).filter((f) => /\.wav$/i.test(f)).sort()) {
  const stem = f.replace(/[_\-\s.]?\d*\.wav$/i, '');
  const name = NAMES.find((n) => stem === snake(n) || stem.startsWith(snake(n) + '_'));
  if (!name) { console.warn(`  skipped ${f}: no sound by that name`); continue; }
  const label = stem.slice(snake(name).length + 1);
  const g = groups.get(name) || { label, files: [] };
  if (g.label !== label) throw new Error(`${name} has two options in ${from} (${g.label || '-'} and ${label || '-'}): keep one`);
  g.files.push(f); groups.set(name, g);
}
if (existsSync(out)) for (const f of readdirSync(out)) if (/\.flac$|^sounds\.json$/.test(f)) rmSync(out + f);
mkdirSync(out, { recursive: true });
const index = {};
for (const [name, { label, files }] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
  const names = files.map((f, i) => `${snake(name)}_${String(i + 1).padStart(2, '0')}.flac`);
  files.forEach((f, i) => ff('-i', from + '/' + f, '-map_metadata', '-1', '-c:a', 'flac', '-sample_fmt', 's16', '-compression_level', '12', out + names[i]));
  const mine = names.map((n) => decoded(out + n)), own = Array.from({ length: Math.min(SOUNDS[name][0], 6) }, (_, k) => render(name, k));
  const gain = mean(own.map((b) => loudness(b, SR))) / Math.max(1e-6, mean(mine.map((d) => loudness(d.x, d.sr))));
  index[name] = { gain: +gain.toPrecision(4), files: names, ...(label ? { option: label } : {}) };
}
writeFileSync(out + 'sounds.json', JSON.stringify(index, null, 1) + '\n');
console.log(`${groups.size} sounds, ${Object.values(index).reduce((n, s) => n + s.files.length, 0)} takes, into client/sounds/`);
