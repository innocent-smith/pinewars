// The badger's charge (Bulldoze) rebuilt from the badger's own footsteps, as a sound set tools/render-sounds.mjs can
// render for the sound lab:
//   node tools/render-sounds.mjs sfx/charge_1 --from tools/charge-options.mjs --label steps --takes 6
// ONLY=feet or ONLY=wind renders just that part, to hear or measure it alone.
// The feet: the new recorded footsteps (FEET, a render's master/ folder: sfx/render_4/master unless told otherwise), the
// grass ones with a little of the dirt ones' grit under them. Each is played as the game would play it for a badger:
// first brought to the old footsteps' loudness, as the lab's Match does, then at the badger's gain and rate (STEP_FEEL),
// at a charge's pace: 10.5 m/s over a badger's 1.6 m stride is a footfall every 0.15 s. The game adds a jingle of gear
// to half a badger's steps; at a charge it's most of them.
// The wind: the air a body runs into at that speed. Not a hiss but a low, gusting buffet, mostly under 250 Hz, with a
// little rush above it so it still reads on small speakers. It comes up as the charge gets going and falls away as it
// ends. The leather creak at the start is the game's own charge's.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Sound, render as game } from '../client/src/synth.js';
import { SR, LEVEL } from '../client/src/sound-levels.js';

const ONLY = process.env.ONLY || '';
const RUN = 1.1, PACE = 1.6 / 10.5, FEEL = [1.5, 0.65]; // the charge's length, a footfall's spacing, a badger's step [gain, rate]
const smooth = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const speed = (t) => smooth(0, 0.12, t) * (1 - smooth(RUN - 0.05, RUN + 0.2, t)); // 0..1

// A buffer (made at `from` samples a second) laid into the sound from t seconds on, played at rate (below 1 is slower
// and lower).
function lay(s, buf, t, gain, rate, from = SR) {
  const step = (rate * from) / SR, o = Math.round(t * SR), n = Math.floor((buf.length - 1) / step);
  for (let i = 0; i < n && o + i < s.n; i++) { const p = i * step, j = p | 0, f = p - j; s.b[o + i] += gain * (buf[j] + (buf[j + 1] - buf[j]) * f); }
}

// The sound lab's loudness (the loudest 60 ms, weighted toward what the ear hears most), to match the new steps by.
function loudness(b, sr) {
  const k1 = 1 - Math.exp((-2 * Math.PI * 110) / sr), k2 = 1 - Math.exp((-2 * Math.PI * 1500) / sr), N = Math.round(0.06 * sr);
  let hp = 0, lo = 0, acc = 0, best = 0; const w = new Float32Array(b.length);
  for (let i = 0; i < b.length; i++) { hp += (b[i] - hp) * k1; const x = b[i] - hp; lo += (x - lo) * k2; w[i] = x + (x - lo) * 0.6; }
  for (let i = 0; i < w.length; i++) { acc += w[i] * w[i]; if (i >= N) acc -= w[i - N] * w[i - N]; if (acc > best) best = acc; }
  return Math.sqrt(best / N);
}
function wav(path) { // 16- or 24-bit PCM, to mono
  const b = readFileSync(path); let o = 12, fmt, data;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = { ch: b.readUInt16LE(o + 10), sr: b.readUInt32LE(o + 12), w: b.readUInt16LE(o + 22) / 8 };
    if (id === 'data') data = b.subarray(o + 8, o + 8 + n);
    o += 8 + n + (n & 1);
  }
  const { ch, w, sr } = fmt, n = Math.floor(data.length / (w * ch)), x = new Float32Array(n);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) x[i] += (w === 3 ? data.readIntLE((i * ch + c) * 3, 3) / 8388608 : data.readInt16LE((i * ch + c) * 2) / 32768) / ch;
  return { x, sr };
}
// A sound's new takes (step_grass_01.wav ...), at the loudness of the game's own takes of it.
const FEET = process.env.FEET || fileURLToPath(new URL('../sfx/render_4/master/', import.meta.url));
function recorded(name, file) {
  const takes = readdirSync(FEET).filter((f) => new RegExp(`^${file}_\\d+\\.wav$`).test(f)).sort().map((f) => wav(FEET + '/' + f));
  if (!takes.length) throw new Error(`no ${file}_NN.wav in ${FEET}`);
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length, own = [0, 1, 2, 3, 4, 5].map((k) => game(name, k));
  const g = mean(own.map((b) => loudness(b, SR))) / mean(takes.map((t) => loudness(t.x, t.sr)));
  return takes.map((t) => ({ x: t.x.map((v) => v * g), sr: t.sr }));
}
const GRASS = recorded('stepGrass', 'step_grass'), DIRT = recorded('step', 'step');
const pick = (s, takes) => takes[(s.r() * takes.length) | 0];
// A gust: a smooth random curve around 1, changing about hz times a second, peakier than it is low.
function gusts(s, d, hz) {
  const k = Math.ceil(d * hz) + 1, pts = Array.from({ length: k + 2 }, () => (0.55 + 0.9 * s.r()) ** 1.6);
  return (u) => { const x = u * k, i = x | 0, w = (1 - Math.cos(Math.PI * (x - i))) / 2; return pts[i] + (pts[i + 1] - pts[i]) * w; };
}

export const SOUNDS = {
  charge: [3, 1.45, (s) => {
    // Feet, as loud against each other as the game plays them: a step at LEVEL × 0.5 × the badger's gain, a jingle at 0.2.
    const foot = LEVEL.stepGrass * 0.5 * FEEL[0], grit = LEVEL.step * 0.5 * FEEL[0] * 0.3, gear = LEVEL.jingle * 0.2 * 1.4;
    const steps = Math.round(RUN / PACE);
    for (let i = 0; i < steps && ONLY !== 'wind'; i++) {
      const t = 0.02 + i * PACE + (s.r() - 0.5) * 0.016, lead = i % 2 ? 0.86 : 1, v = (i ? 1 : 0.8) * lead;
      const rate = FEEL[1] * s.between(0.95, 1.05);
      const a = pick(s, GRASS), b = pick(s, DIRT);
      lay(s, a.x, t, foot * v, rate, a.sr);
      lay(s, b.x, t + 0.003, grit * v, rate * 0.96, b.sr);
      if (s.r() < 0.75) lay(s, game('jingle', (s.r() * 5) | 0), t + s.between(0.01, 0.03), gear * s.between(0.7, 1), s.between(0.92, 1.08));
    }
    // Wind, 5 to 9 dB under the feet (the gusts vary it): the buffet under 250 Hz, then the rush.
    const d = RUN + 0.3, low = gusts(s, d, 9), mid = gusts(s, d, 14), w = ONLY === 'feet' ? 0 : foot * 0.3;
    s.air({ d, f: (u) => 110 + 70 * speed(u * d), type: 'lp', q: 0.9, v: 2.4 * w, env: (u) => speed(u * d) ** 1.5 * low(u) });
    s.air({ d, f: (u) => 230 + 60 * speed(u * d), type: 'lp', q: 0.7, v: 1.1 * w, env: (u) => speed(u * d) ** 1.5 * (0.5 * low(u) + 0.5 * mid(u)) });
    s.air({ d, f: (u) => 520 + 260 * speed(u * d), q: 0.6, v: 0.2 * w, env: (u) => speed(u * d) ** 2 * mid(u) });
    s.creak({ d: 0.34, hz: () => 62, res: [[260, 1, 0.03], [610, 0.8, 0.025], [1150, 0.4, 0.015]], v: 0.22 * foot, env: (u) => Math.sin(Math.PI * u) });
  }],
};

// Seeded as synth.js seeds its own, so a take is the same every time it's made.
export function render(name, take) {
  const [, secs, make] = SOUNDS[name];
  let h = 7; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const s = new Sound(secs, h + take * 977 + 1); make(s);
  return s.done();
}
