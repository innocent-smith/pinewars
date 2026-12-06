// Puts a folder of picked takes into the game: node tools/ship-sounds.mjs [folder] (sfx/picks unless told otherwise).
// The folder is named as the sound lab names a render's files (fox_attack_organic_01.wav is a take of fox.attack, its
// option "organic"; step_grass_03.wav one of stepGrass), one option per sound, and trims.json the lab's trims if any. Each take becomes client/sounds/
// <sound>_NN.flac (lossless, 16-bit, at its own rate: FLAC decodes in every browser and, unlike MP3, adds no silence
// before the hit), and client/sounds/sounds.json gives each sound's files and its gain: what brings the takes, on
// average, to the loudness of the game's own synthesized ones, as the lab's Match does. tools/build.mjs packs them into
// dist/sounds.bin; the game (client/src/sound-files.js) plays them in place of its own. Needs ffmpeg.
import { readdirSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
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
// A bed (wind, rain, river, evening: audio.js BED) is brought to one loudness instead, over the whole loop (lab-picks.js
// bedLoudness), which the game scales to where its noise version sat.
const BEDS = ['wind', 'rain', 'river', 'evening'], BED_LOUD = 0.025;
function bedLoudness(b, sr) {
  const k1 = 1 - Math.exp((-2 * Math.PI * 110) / sr), k2 = 1 - Math.exp((-2 * Math.PI * 1500) / sr);
  let hp = 0, lo = 0, acc = 0;
  for (let i = 0; i < b.length; i++) { hp += (b[i] - hp) * k1; const x = b[i] - hp; lo += (x - lo) * k2; const w = x + (x - lo) * 0.6; acc += w * w; }
  return Math.sqrt(acc / Math.max(1, b.length));
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 });
// A file as the browser will have it: decoded, all channels to one.
function decoded(path) {
  const sr = +execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate', '-of', 'csv=p=0', path]).toString().trim();
  const b = ff('-i', path, '-f', 'f32le', '-ac', '1', '-');
  return { x: new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4), sr };
}

// A bed is half a minute of noise, which FLAC hardly squeezes (about 1.9 MB at 44.1 kHz), so it goes in at 32 kHz, the
// game's own rate, and 12 bits with dither: the recording's own hiss sits about 45 dB over that floor, and FLAC drops the
// four empty bits, so about 1 MB. It's resampled as a loop (a little of its end before it, of its start after), so the
// seam stays seamless.
const BED_SR = 32000, BED_BITS = 12;
function bedFile(src, dst) {
  const { x, sr } = decoded(src), pad = Math.round(0.1 * sr), n = Math.round((x.length * BED_SR) / sr), cut = Math.round((pad * BED_SR) / sr);
  const wrapped = new Float32Array(x.length + 2 * pad);
  wrapped.set(x.subarray(x.length - pad)); wrapped.set(x, pad); wrapped.set(x.subarray(0, pad), pad + x.length);
  const r = execFileSync('ffmpeg', ['-v', 'error', '-f', 'f32le', '-ar', String(sr), '-ac', '1', '-i', '-', '-ar', String(BED_SR), '-f', 'f32le', '-'],
    { input: Buffer.from(wrapped.buffer), maxBuffer: 1 << 28 });
  const y = new Float32Array(r.buffer, r.byteOffset, r.byteLength / 4).subarray(cut, cut + n);
  const q = 2 ** (BED_BITS - 1), pcm = new Int16Array(n);
  let seed = 1; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; // the same dither every run
  for (let i = 0; i < n; i++) pcm[i] = Math.max(-q, Math.min(q - 1, Math.round(y[i] * q + rnd() - rnd()))) * (32768 / q);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(BED_SR), '-ac', '1', '-i', '-', '-c:a', 'flac', '-compression_level', '12', dst],
    { input: Buffer.from(pcm.buffer) });
}

// The lab's trims, in dB, from trims.json in the folder if there is one ({ "capTick": -10 }): after the match, as in the lab.
const trims = existsSync(from + '/trims.json') ? JSON.parse(readFileSync(from + '/trims.json', 'utf8')) : {};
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
  files.forEach((f, i) => (BEDS.includes(name) ? bedFile(from + '/' + f, out + names[i])
    : ff('-i', from + '/' + f, '-map_metadata', '-1', '-c:a', 'flac', '-sample_fmt', 's16', '-compression_level', '12', out + names[i])));
  const mine = names.map((n) => decoded(out + n)), own = Array.from({ length: Math.min(SOUNDS[name][0], 6) }, (_, k) => render(name, k));
  const gain = BEDS.includes(name)
    ? BED_LOUD / Math.max(1e-6, mean(mine.map((d) => bedLoudness(d.x, d.sr))))
    : mean(own.map((b) => loudness(b, SR))) / Math.max(1e-6, mean(mine.map((d) => loudness(d.x, d.sr))));
  const trim = trims[name] || 0;
  index[name] = { gain: +(gain * 10 ** (trim / 20)).toPrecision(4), files: names, ...(label ? { option: label } : {}), ...(trim ? { trim } : {}) };
}
writeFileSync(out + 'sounds.json', JSON.stringify(index, null, 1) + '\n');
console.log(`${groups.size} sounds, ${Object.values(index).reduce((n, s) => n + s.files.length, 0)} takes, into client/sounds/`);
