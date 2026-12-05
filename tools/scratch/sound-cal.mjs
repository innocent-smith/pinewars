// Renders every made sound in node: time taken, length, peak, loudness, brightness, and any that are silent, clipped or cut short.
import { SOUNDS, render, SR } from '../../client/src/synth.js'; import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2] || '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/wav'; mkdirSync(out, { recursive: true });
export function measure(b, sr = SR) { // loudest 60 ms after a rough ear weighting; centroid; -40 dB length
  let hp = 0, hs = 0; const w = new Float32Array(b.length); const k1 = 1 - Math.exp((-2 * Math.PI * 110) / sr), k2 = 1 - Math.exp((-2 * Math.PI * 1500) / sr); let lo = 0;
  for (let i = 0; i < b.length; i++) { hp += (b[i] - hp) * k1; const x = b[i] - hp; lo += (x - lo) * k2; w[i] = x + (x - lo) * 0.6; }
  const N = Math.round(0.06 * sr); let acc = 0, best = 0; for (let i = 0; i < w.length; i++) { acc += w[i] * w[i]; if (i >= N) acc -= w[i - N] * w[i - N]; if (acc > best) best = acc; }
  let peak = 0, last = 0; for (let i = 0; i < b.length; i++) peak = Math.max(peak, Math.abs(b[i])); for (let i = 0; i < b.length; i++) if (Math.abs(b[i]) > peak * 0.01) last = i;
  let zc = 0, e1 = 0, e2 = 0; for (let i = 1; i < b.length; i++) { e1 += b[i] * b[i]; e2 += (b[i] - b[i - 1]) ** 2; } const cen = (Math.sqrt(e2 / (e1 || 1)) * sr) / (2 * Math.PI);
  return { loud: Math.sqrt(best / N), peak, secs: last / sr, cen: Math.round(cen) };
}
export function wav(b, sr = SR) { const h = Buffer.alloc(44 + b.length * 2); h.write('RIFF', 0); h.writeUInt32LE(36 + b.length * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(b.length * 2, 40); for (let i = 0; i < b.length; i++) h.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(b[i] * 32000))), 44 + i * 2); return h; }
if (process.argv[1].endsWith('sound-cal.mjs')) {
  let total = 0, secs = 0; const rows = [];
  for (const [name, [takes, d]] of Object.entries(SOUNDS)) { const t0 = performance.now(); let m = null, l = []; for (let k = 0; k < takes; k++) { const b = render(name, k); secs += b.length / SR; const x = measure(b); l.push(x.loud); m = m || x; if (k === 0) writeFileSync(`${out}/${name}.wav`, wav(b)); } const ms = performance.now() - t0; total += ms; rows.push([name, takes, d, m.secs.toFixed(2), m.loud.toFixed(3), (20 * Math.log10(Math.max(...l) / Math.min(...l))).toFixed(1), m.cen, ms.toFixed(0)]); }
  console.log('name takes len heard loud spreadDb centroid ms'); for (const r of rows) console.log(r.map((x, i) => String(x).padEnd(i ? 7 : 14)).join('')); console.log('total', total.toFixed(0), 'ms;', secs.toFixed(0), 's =', ((secs * SR * 4) / 1e6).toFixed(1), 'MB');
}
