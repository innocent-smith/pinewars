// The sound lab's picks, in the game. A lab build (`npm run lab`) plays, in place of the game's own takes (and the
// recorded ones it ships: sound-files.js), the option
// chosen for each sound in the lab (soundlab.html, same browser), as the lab plays it: brought to the loudness of the
// game's own takes unless Match is off there, then its trim. A sound whose "In moments" is off in the lab stays the
// game's own. The picks are read as the game loads, so reload it to hear new ones. tools/build.mjs leaves this out of
// any other build, so a deploy never plays them.
import { setOverride, takesOf, soundsMade, BEDS } from './audio.js';
import { scaled } from './sound-files.js';
export { scaled };

// The loudest 60 ms after a rough ear weighting (as tools/scratch/sound-cal.mjs measures them).
export function loudness(b, sr) {
  const k1 = 1 - Math.exp((-2 * Math.PI * 110) / sr), k2 = 1 - Math.exp((-2 * Math.PI * 1500) / sr), N = Math.round(0.06 * sr);
  let hp = 0, lo = 0, acc = 0, best = 0; const w = new Float32Array(b.length);
  for (let i = 0; i < b.length; i++) { hp += (b[i] - hp) * k1; const x = b[i] - hp; lo += (x - lo) * k2; w[i] = x + (x - lo) * 0.6; }
  for (let i = 0; i < w.length; i++) { acc += w[i] * w[i]; if (i >= N) acc -= w[i - N] * w[i - N]; if (acc > best) best = acc; }
  return Math.sqrt(best / N);
}
// A bed's loudness (wind, rain, the river: audio.js BED): the same ear weighting, over the whole loop rather than its loudest
// moment. Each recorded bed is brought to BED_LOUD, which audio.js scales to sit where its noise version does.
export const BED_LOUD = 0.025;
export function bedLoudness(b, sr) {
  const k1 = 1 - Math.exp((-2 * Math.PI * 110) / sr), k2 = 1 - Math.exp((-2 * Math.PI * 1500) / sr);
  let hp = 0, lo = 0, acc = 0;
  for (let i = 0; i < b.length; i++) { hp += (b[i] - hp) * k1; const x = b[i] - hp; lo += (x - lo) * k2; const w = x + (x - lo) * 0.6; acc += w * w; }
  return Math.sqrt(acc / Math.max(1, b.length));
}
export const mono = (buf) => { const o = new Float32Array(buf.length); for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) o[i] += d[i] / buf.numberOfChannels; } return o; };
export const peakOf = (d) => { let m = 0; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i])); return m; };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// One gain for all of a sound's files, so the differences between them stay as they were made: as loud as the game's
// own takes (own) on average when matching, at full scale when not (or while there are none to match yet), then trim dB.
// A bed matches to BED_LOUD instead, needing no takes.
export function gainFor(raws, own, match, trim = 0, bed = false) {
  const ds = raws.map(mono);
  let g = 1 / Math.max(1e-6, ...ds.map(peakOf));
  if (match && bed) g = BED_LOUD / Math.max(1e-6, mean(ds.map((d, i) => bedLoudness(d, raws[i].sampleRate))));
  else if (match && own.length) g = mean(own.map((b) => loudness(b.getChannelData(0), b.sampleRate))) / Math.max(1e-6, mean(ds.map((d, i) => loudness(d, raws[i].sampleRate))));
  return g * 10 ** (trim / 20);
}

// What the lab has saved (nothing if it has never been opened in this browser: the lab makes its store, not the game).
function saved() {
  return new Promise((res) => {
    const r = indexedDB.open('pw-soundlab', 1);
    r.onupgradeneeded = () => r.transaction.abort();
    r.onerror = () => res([]);
    r.onsuccess = () => {
      const d = r.result;
      try { const q = d.transaction('cands').objectStore('cands').getAll(); q.onsuccess = () => { res(q.result || []); d.close(); }; q.onerror = () => { res([]); d.close(); }; } catch { res([]); d.close(); }
    };
  });
}

export async function usePicks() {
  const decoder = new OfflineAudioContext(1, 1, 44100), picks = [];
  for (const c of await saved()) {
    if (!c.on) continue;
    const opts = c.options?.length ? c.options : [{ label: '', files: c.files || (c.bytes ? [{ file: c.file, bytes: c.bytes }] : []) }]; // (saved before options)
    const o = opts[Math.min(Math.max(0, c.opt || 0), opts.length - 1)];
    if (!o?.files?.length) continue;
    try { picks.push({ name: c.name, label: o.label, raws: await Promise.all(o.files.map((f) => decoder.decodeAudioData(f.bytes.slice(0)))), match: c.match !== false, trim: c.trim || 0, n: -1 }); } catch {}
  }
  if (!picks.length) return;
  console.info(`Sound lab picks in play: ${picks.map((p) => p.name + (p.label ? ` (${p.label})` : '')).join(', ')}`);
  // Matching needs the game's own takes, which a worker is still making: each pick waits for its sound's first take, and
  // is matched again as more come, to all of them once they're all made.
  const t0 = performance.now();
  const tick = () => {
    const last = soundsMade();
    for (const p of picks) {
      const own = takesOf(p.name).filter(Boolean);
      const bed = BEDS.includes(p.name);
      if (bed ? p.n >= 0 : (p.match && !own.length) || own.length === p.n) continue;
      p.n = own.length;
      setOverride(p.name, scaled(p.raws, gainFor(p.raws, own, p.match, p.trim, bed)));
    }
    if (!last && performance.now() - t0 < 180000) setTimeout(tick, 500);
  };
  tick();
}
