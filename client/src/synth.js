// The game's sounds, made from scratch: struck wood and metal ring as banks of dying modes, air and grit are noise
// through moving filters, strings are plucked delay lines and creatures have throats. Nothing here touches WebAudio: it
// fills plain arrays, in a worker (synth-worker.js), so every sound is ready-made by the time it's wanted. Each has a
// few takes, so repeats never match.
import { SR } from './sound-levels.js';
export { SR };
const TAU = Math.PI * 2;

export function rng(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const bell = (u, c, w) => Math.exp(-(((u - c) / w) ** 2));
const lerp = (a, b, k) => a + (b - a) * k;

export class Sound {
  constructor(secs, seed) { this.n = Math.ceil(secs * SR); this.b = new Float32Array(this.n); this.r = rng(seed); }
  between(a, b) { return a + (b - a) * this.r(); }
  around(x, k) { return x * (1 + (this.r() * 2 - 1) * k); }

  // Filtered noise. f: a frequency, [from, to], or a function of how far through (0..1); env: a function of that too
  // (else a quick attack `a` and an exponential fall, `c` steep).
  air({ t = 0, d, f, q = 0.8, type = 'bp', v = 1, a = 0.004, c = 5, env = null }) {
    const i0 = Math.round(t * SR), n = Math.round(d * SR), b = this.b, r = this.r, fn = typeof f === 'function' ? f : Array.isArray(f) ? (u) => f[0] * (f[1] / f[0]) ** u : () => f;
    let ic1 = 0, ic2 = 0, g = 0, k = 1 / q, a1 = 0, a2 = 0, a3 = 0, e = 1;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) {
        const u = i / n; g = Math.tan(Math.PI * Math.min(0.47, Math.max(20, fn(u)) / SR)); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
        const tt = i / SR; e = env ? env(u) : (tt < a ? tt / a : Math.exp((-c * (tt - a)) / Math.max(0.001, d - a))) * Math.min(1, (1 - u) * 6);
      }
      const x = r() * 2 - 1, v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
      const o = type === 'lp' ? v2 : type === 'hp' ? x - k * v1 - v2 : v1 * k;
      const j = i0 + i; if (j >= 0 && j < this.n) b[j] += o * e * v;
    }
    return this;
  }

  // Something struck: each mode [hz, loudness, seconds to die] rings on its own. jit: how far each strays, so no two
  // strikes are the same.
  ring(modes, { t = 0, v = 1, jit = 0.03, bright = 1 } = {}) {
    const i0 = Math.round(t * SR);
    for (const [f0, a0, d0] of modes) {
      const f = this.around(f0, jit), a = a0 * v * this.around(1, 0.25) * bright ** Math.log2(f0 / modes[0][0]), d = this.around(d0, 0.2);
      if (f > SR * 0.46) continue;
      const w = (TAU * f) / SR, R = Math.exp(-6.9 / (d * SR)), k = 2 * R * Math.cos(w), R2 = R * R, n = Math.min(this.n - i0, Math.round(d * 1.15 * SR));
      let y1 = 0, y2 = 0, y = a * Math.sin(w);
      for (let i = 0; i < n; i++) { if (i0 + i >= 0) this.b[i0 + i] += y2; y2 = y1; y1 = y; y = k * y1 - R2 * y2; }
    }
    return this;
  }

  // A plain tone. f as in `air`; wave: sine, tri, saw.
  tone({ t = 0, d, f, v = 1, a = 0.004, c = 5, env = null, wave = 'sine', vib = 0, vibHz = 6 }) {
    const i0 = Math.round(t * SR), n = Math.round(d * SR), fn = typeof f === 'function' ? f : Array.isArray(f) ? (u) => f[0] * (f[1] / f[0]) ** u : () => f;
    let ph = this.r() * 0.2, fq = 0, e = 0;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) { const u = i / n, tt = i / SR; fq = fn(u) * (1 + vib * Math.sin(TAU * vibHz * tt)); e = env ? env(u) : (tt < a ? tt / a : Math.exp((-c * (tt - a)) / Math.max(0.001, d - a))) * Math.min(1, (1 - u) * 6); }
      ph += fq / SR; if (ph > 1) ph -= 1;
      const s = wave === 'sine' ? Math.sin(TAU * ph) : wave === 'tri' ? 1 - 4 * Math.abs(ph - 0.5) : 2 * ph - 1;
      const j = i0 + i; if (j >= 0 && j < this.n) this.b[j] += s * e * v;
    }
    return this;
  }

  // A plucked string (a delay line that loses its top as it rings).
  pluck(f, { t = 0, d = 1.2, v = 1, bright = 0.55, pos = 0.22 } = {}) {
    const i0 = Math.round(t * SR), P = SR / f, N = Math.floor(P - 0.5), frac = P - 0.5 - N, line = new Float32Array(N + 2), n = Math.min(this.n - i0, Math.round(d * SR));
    let lp = 0; for (let i = 0; i < N + 2; i++) { const x = this.r() * 2 - 1; lp += (x - lp) * bright; line[i] = lp; }
    const M = N + 2, cut = Math.max(1, Math.round(pos * N)), ex = line.slice(); for (let i = 0; i < M; i++) line[i] = ex[i] - ex[(i + cut) % M]; // (where along the string)
    const loss = Math.exp(-6.9 / (d * 1.1 * f));
    let p = 0, last = 0;
    for (let i = 0; i < n; i++) {
      const a = line[p], bx = line[(p + 1) % M], y = a * (1 - frac) + bx * frac, o = loss * (0.5 * (y + last)); last = y;
      line[p] = o; p = (p + 1) % M;
      const e = i > n - 400 ? (n - i) / 400 : 1; this.b[i0 + i] += y * v * e;
    }
    return this;
  }

  // Stick and slip: a train of clicks, `hz` a second (a function of how far through), ringing through resonances.
  creak({ t = 0, d, hz, res, v = 1, env = (u) => Math.sin(Math.PI * u), jit = 0.25 }) {
    let x = 0;
    while (x < d) { const u = x / d; this.ring(res, { t: t + x, v: v * env(u) * this.around(1, 0.4), jit: 0.015 }); x += this.around(1 / hz(u), jit); }
    return this;
  }

  // Many little pieces: `n` of them over `d` seconds, thinning out.
  bits(n, { t = 0, d, pow = 1.8, one }) { for (let i = 0; i < n; i++) { const u = this.r() ** pow; one(t + u * d, 1 - 0.7 * u, i); } return this; }

  sat(k) { const b = this.b, m = Math.tanh(k); for (let i = 0; i < this.n; i++) b[i] = Math.tanh(b[i] * k) / m; return this; }
  lp(f) { let y = 0; const k = 1 - Math.exp((-TAU * f) / SR), b = this.b; for (let i = 0; i < this.n; i++) { y += (b[i] - y) * k; b[i] = y; } return this; }
  hp(f) { let y = 0; const k = 1 - Math.exp((-TAU * f) / SR), b = this.b; for (let i = 0; i < this.n; i++) { y += (b[i] - y) * k; b[i] -= y; } return this; }
  // Coming back off the hill and the trees.
  echo(list) { const src = this.b.slice(); for (const [dt, g, cut] of list) { const o = Math.round(dt * SR), k = 1 - Math.exp((-TAU * cut) / SR); let y = 0; for (let i = o; i < this.n; i++) { y += (src[i - o] - y) * k; this.b[i] += y * g; } } return this; }
  am(hz, depth) { const b = this.b; for (let i = 0; i < this.n; i++) b[i] *= 1 - depth * (0.5 + 0.5 * Math.sin((TAU * hz * i) / SR)); return this; }
  done() {
    const b = this.b, n = this.n; let y = 0, m = 0;
    for (let i = 0; i < n; i++) { y += (b[i] - y) * 0.0025; b[i] -= y; } // no rumble below hearing
    const f = Math.min(400, n >> 2); for (let i = 0; i < f; i++) b[n - 1 - i] *= i / f;
    for (let i = 0; i < 24; i++) b[i] *= i / 24;
    for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(b[i]));
    if (m > 0) for (let i = 0; i < n; i++) b[i] /= m;
    return b;
  }
}

// ---------- what things are made of ----------
const LOG = [[142, 1, 0.14], [223, 0.8, 0.11], [318, 0.6, 0.085], [455, 0.45, 0.065], [640, 0.32, 0.045], [905, 0.2, 0.03]];
const BEAM = [[78, 1, 0.32], [121, 0.8, 0.24], [176, 0.6, 0.18], [262, 0.45, 0.13], [392, 0.3, 0.085], [610, 0.2, 0.05]];
const PLANK = [[118, 0.8, 0.1], [187, 1, 0.085], [262, 0.7, 0.065], [391, 0.45, 0.05], [560, 0.25, 0.03]];
const HAFT = [[245, 1, 0.075], [524, 0.7, 0.06], [868, 0.5, 0.05], [1310, 0.35, 0.035], [1960, 0.18, 0.02]];
const IRON = [[1180, 0.5, 0.5], [1194, 0.35, 0.45], [1893, 0.4, 0.42], [2742, 0.34, 0.36], [2760, 0.2, 0.3], [3958, 0.22, 0.26], [5210, 0.14, 0.18], [6890, 0.08, 0.12]];
const STEEL = [[2310, 0.5, 0.5], [2322, 0.3, 0.42], [3655, 0.45, 0.42], [5120, 0.3, 0.3], [6940, 0.2, 0.2], [8800, 0.1, 0.14]];
const STONE = [[1230, 0.7, 0.035], [2080, 1, 0.03], [3370, 0.7, 0.022], [4900, 0.4, 0.016]];
const BELL = [[196, 0.3, 1.6], [392, 1, 1.5], [466, 0.5, 1.1], [588, 0.4, 0.9], [784, 0.5, 0.8], [1050, 0.3, 0.6], [1310, 0.22, 0.45], [1830, 0.12, 0.3], [2480, 0.08, 0.2]];
const scale = (m, k, dk = 1) => m.map(([f, a, d]) => [f * k, a, d * dk]);

// A dull blow: a falling note, with an octave and a bit over it so that small speakers say it too.
const thud = (s, t, f0, f1, d, v) => { s.tone({ t, d, f: (u) => f1 + (f0 - f1) * Math.exp(-u * 7), v, a: 0.002, c: 5 }); return s.tone({ t, d: d * 0.6, f: (u) => 2.3 * (f1 + (f0 - f1) * Math.exp(-u * 7)), v: v * 0.32, a: 0.002, c: 6, wave: 'tri' }); };
const splinter = (s, t, v) => s.ring([[s.between(700, 2600), 1, s.between(0.008, 0.03)], [s.between(1800, 4200), 0.6, 0.01]], { t, v, jit: 0.1 });
const tumble = (s, t, v) => s.ring(scale(LOG, s.between(0.8, 1.7), 0.7), { t, v, jit: 0.06 });
const swish = (s, { d, at = 0.45, w = 0.17, lo, hi, q = 1.3, v = 1 }) => s.air({ d, env: (u) => bell(u, at, w), f: (u) => lo + (hi - lo) * bell(u, at, w * 1.2), q, v });
const drumHit = (s, t, f, v) => s.ring([[f, 1, 0.5], [f * 1.59, 0.5, 0.3], [f * 2.14, 0.35, 0.22], [f * 2.3, 0.25, 0.2], [f * 2.92, 0.18, 0.14], [f * 3.6, 0.1, 0.09]], { t, v: v * 0.6, jit: 0.01 }) && thud(s, t, f * 1.5, f * 0.82, 0.4, v) && s.air({ t, d: 0.05, f: [1500, 500], q: 0.7, type: 'lp', v: v * 0.35, a: 0.001 });
// A horn of horn: a buzzing lip, its upper partials arriving as it's blown harder.
const hornNote = (s, t, f, d, v) => {
  const env = (u) => Math.min(1, u * 9) * (u > 0.78 ? (1 - u) / 0.22 : 1), fr = (u) => f * (1 - 0.05 * Math.exp(-u * 26)) * (1 + 0.0035 * Math.sin(u * d * TAU * 5.2));
  for (let h = 1; h <= 9; h++) s.tone({ t, d, f: (u) => fr(u) * h, v: (v * 0.9) / h ** 0.75, env: (u) => env(u) * Math.max(0, Math.min(1, env(u) * 1.7 - (h - 1) * 0.1)) * (1 + 0.08 * Math.sin(u * 70 + h)) });
  s.air({ t, d, f: f * 5, q: 1, v: v * 0.05, env });
};

// Names -> [takes, seconds, make]. The same names as the live sounds in audio.js, which stand in until these are ready.
export const SOUNDS = {
  // ---- weapons through the air ----
  swing: [4, 0.34, (s) => { swish(s, { d: 0.33, lo: 420, hi: s.between(1800, 2300), v: 1 }); swish(s, { d: 0.33, lo: 2200, hi: s.between(5200, 6400), w: 0.1, q: 2, v: 0.22 }); swish(s, { d: 0.33, lo: 700, hi: s.between(1200, 1500), w: 0.12, q: 9, v: 0.5 }); s.ring([[3150, 1, 0.16], [4730, 0.6, 0.1]], { t: 0.06, v: 0.02 }); }],
  swingLight: [4, 0.22, (s) => { swish(s, { d: 0.21, lo: 900, hi: s.between(3000, 3900), w: 0.15, v: 1 }); swish(s, { d: 0.21, lo: 3000, hi: s.between(7000, 8200), w: 0.1, q: 2, v: 0.3 }); swish(s, { d: 0.21, lo: 1500, hi: 2500, w: 0.1, q: 8, v: 0.35 }); }],
  heavySwing: [4, 0.55, (s) => { swish(s, { d: 0.54, lo: 130, hi: s.between(640, 800), w: 0.19, q: 1, v: 1 }); swish(s, { d: 0.54, lo: 300, hi: 1500, w: 0.13, q: 1.4, v: 0.3 }); swish(s, { d: 0.54, lo: 90, hi: 170, w: 0.2, q: 5, v: 0.9 }); s.am(s.between(21, 26), 0.22); }],
  pickSwing: [4, 0.38, (s) => { swish(s, { d: 0.37, lo: 260, hi: s.between(1200, 1500), v: 1 }); swish(s, { d: 0.37, lo: 500, hi: 900, w: 0.12, q: 8, v: 0.6 }); swish(s, { d: 0.37, lo: 1500, hi: 3600, w: 0.1, q: 2, v: 0.15 }); }],
  dash: [3, 0.42, (s) => { swish(s, { d: 0.41, at: 0.3, lo: 350, hi: s.between(2300, 2800), w: 0.2, q: 0.9, v: 1 }); swish(s, { d: 0.41, at: 0.34, lo: 2000, hi: 6500, w: 0.14, q: 1.4, v: 0.28 }); s.bits(5, { t: 0.04, d: 0.25, one: (t, k) => s.air({ t, d: 0.03, f: s.between(900, 1800), q: 1.5, v: 0.18 * k }) }); }],
  whiz: [4, 0.36, (s) => { const c = s.between(0.4, 0.5); s.air({ d: 0.35, f: (u) => 3000 - 1500 / (1 + Math.exp(-(u - c) * 22)), q: 6, v: 1, env: (u) => bell(u, c, 0.14) }); s.air({ d: 0.35, f: (u) => 6200 - 2600 / (1 + Math.exp(-(u - c) * 22)), q: 3, v: 0.3, env: (u) => bell(u, c, 0.1) }); s.am(58, 0.35); }],

  // ---- blows landing ----
  hit: [4, 0.3, (s) => { thud(s, 0, 190, 62, 0.17, 0.9); s.air({ d: 0.07, f: [1500, 350], type: 'lp', q: 0.8, v: 0.75, a: 0.001 }); s.air({ t: 0.004, d: 0.1, f: [5200, 2200], q: 1.1, v: 0.42, a: 0.003, c: 4 }); s.air({ t: 0.03, d: 0.12, f: [900, 400], q: 1.5, v: 0.2, a: 0.02 }); s.ring([[2480, 1, 0.12], [3720, 0.6, 0.08]], { t: 0.002, v: 0.03 }); s.sat(1.6); }],
  hitKnife: [4, 0.2, (s) => { thud(s, 0, 260, 110, 0.09, 0.6); s.air({ d: 0.03, f: [2400, 900], type: 'lp', q: 0.9, v: 0.8, a: 0.001 }); s.air({ t: 0.003, d: 0.08, f: [6800, 3000], q: 1.2, v: 0.5, a: 0.002, c: 4.5 }); s.sat(1.5); }],
  hitHeavy: [4, 0.5, (s) => { thud(s, 0, 130, 38, 0.32, 1.1); thud(s, 0.004, 260, 90, 0.1, 0.6); s.air({ d: 0.1, f: [1900, 220], type: 'lp', q: 0.8, v: 0.9, a: 0.001 }); s.bits(7, { t: 0.004, d: 0.09, one: (t, k) => splinter(s, t, 0.28 * k) }); s.air({ t: 0.05, d: 0.22, f: [600, 180], type: 'lp', q: 1, v: 0.35, a: 0.03 }); s.sat(2.2); }],
  hitPick: [4, 0.34, (s) => { thud(s, 0, 170, 58, 0.18, 0.8); s.ring(scale(HAFT, 0.8, 0.8), { v: 0.22 }); s.air({ d: 0.05, f: [3000, 700], type: 'lp', q: 0.9, v: 0.8, a: 0.001 }); s.bits(4, { t: 0.004, d: 0.05, one: (t, k) => splinter(s, t, 0.25 * k) }); s.air({ t: 0.02, d: 0.1, f: [1500, 600], q: 1.2, v: 0.25, a: 0.01 }); s.sat(1.8); }],
  hitArrow: [4, 0.28, (s) => { thud(s, 0, 210, 85, 0.1, 0.7); s.air({ d: 0.03, f: [3600, 1000], type: 'lp', q: 0.9, v: 0.8, a: 0.001 }); s.ring([[410, 0.7, 0.05], [930, 0.6, 0.04], [1720, 0.35, 0.03]], { v: 0.4 }); s.tone({ t: 0.01, d: 0.2, f: 128, v: 0.18, env: (u) => (1 - u) ** 2 * (0.5 + 0.5 * Math.sin(u * 38)) }); s.air({ t: 0.002, d: 0.06, f: [5200, 2600], q: 1.3, v: 0.3 }); s.sat(1.4); }],
  kickHit: [3, 0.34, (s) => { thud(s, 0, 170, 50, 0.22, 1); s.air({ d: 0.09, f: [1200, 180], type: 'lp', q: 0.8, v: 0.9, a: 0.001 }); s.air({ t: 0.015, d: 0.14, f: [420, 180], q: 1.2, v: 0.4, a: 0.02 }); s.sat(1.9); }],
  hurt: [3, 0.42, (s) => { thud(s, 0, 150, 48, 0.26, 1); s.air({ d: 0.12, f: [1100, 200], type: 'lp', q: 0.8, v: 0.8, a: 0.001 }); s.tone({ t: 0.02, d: 0.38, f: [310, 220], v: 0.05, wave: 'tri', c: 4 }); s.air({ t: 0.03, d: 0.2, f: [500, 200], q: 1, v: 0.3, a: 0.02 }); s.sat(2); }],
  // A guard coming up: leather and cloth, and whatever it's made of knocking into place.
  guardUp: [4, 0.26, (s) => { swish(s, { d: 0.16, lo: 350, hi: 1300, w: 0.2, q: 0.8, v: 0.6 }); s.bits(6, { t: 0.02, d: 0.1, pow: 1, one: (t) => s.air({ t, d: 0.02, f: s.between(1500, 3800), q: 1.4, v: 0.14, a: 0.003 }) }); s.ring(scale(LOG, 1.5, 0.6), { t: 0.09, v: 0.32 }); s.ring(scale(IRON, 1.1, 0.25), { t: 0.092, v: 0.06 }); }],
  clang: [5, 0.8, (s) => { s.ring(scale(IRON, s.between(0.92, 1.1)), { v: 0.6, jit: 0.012 }); s.ring(scale(LOG, 1.5, 0.8), { v: 0.5 }); thud(s, 0, 220, 120, 0.1, 0.5); s.air({ d: 0.02, f: 5000, type: 'hp', q: 0.7, v: 0.5, a: 0.001 }); s.air({ t: 0.008, d: 0.12, f: [4200, 7000], q: 2, v: 0.12, a: 0.02 }); s.sat(1.5); }],
  tock: [4, 0.4, (s) => { s.ring(scale(HAFT, s.between(0.85, 1.05)), { v: 0.9 }); s.ring(scale(BEAM, 1.7, 0.5), { v: 0.4 }); s.ring(scale(IRON, 0.8, 0.35), { v: 0.12 }); s.air({ d: 0.014, f: [4200, 1500], type: 'lp', q: 0.8, v: 0.6, a: 0.0008 }); s.sat(1.4); }],
  ting: [4, 0.7, (s) => { s.ring(scale(STEEL, s.between(0.92, 1.12)), { v: 0.7, jit: 0.012 }); s.air({ d: 0.012, f: 6000, type: 'hp', q: 0.7, v: 0.6, a: 0.0006 }); s.air({ t: 0.006, d: 0.14, f: [5200, 8200], q: 2.5, v: 0.18, a: 0.02 }); thud(s, 0, 260, 160, 0.05, 0.25); }],
  guardBreak: [3, 0.8, (s) => { s.ring(BEAM, { v: 0.6 }); thud(s, 0, 210, 62, 0.22, 0.9); s.bits(11, { d: 0.18, one: (t, k) => splinter(s, t, 0.4 * k) }); s.ring(scale(IRON, 0.74, 1.1), { t: 0.012, v: 0.4 }); s.ring(scale(IRON, 0.95, 0.7), { t: 0.13, v: 0.16 }); s.air({ d: 0.06, f: [4000, 900], type: 'lp', q: 0.8, v: 0.7, a: 0.001 }); s.sat(1.7); }],

  // ---- blows on walls ----
  knock: [5, 0.34, (s) => { s.ring(scale(LOG, s.between(0.86, 1.16)), { v: 0.9 }); s.air({ d: 0.02, f: [3200, 900], type: 'lp', q: 0.8, v: 0.7, a: 0.0008 }); s.bits(3, { t: 0.004, d: 0.05, one: (t, k) => splinter(s, t, 0.2 * k) }); thud(s, 0, 160, 90, 0.08, 0.4); s.sat(1.4); }],
  chop: [4, 0.32, (s) => { s.ring(scale(LOG, s.between(1.05, 1.3), 0.8), { v: 0.7 }); s.air({ d: 0.035, f: [5200, 1800], q: 0.7, v: 0.9, a: 0.0006 }); s.bits(6, { t: 0.003, d: 0.08, one: (t, k) => splinter(s, t, 0.3 * k) }); s.sat(1.5); }],
  knockHeavy: [4, 0.75, (s) => { s.ring(scale(BEAM, s.between(0.9, 1.1)), { v: 1 }); thud(s, 0, 120, 44, 0.3, 1); s.air({ d: 0.05, f: [2600, 400], type: 'lp', q: 0.8, v: 0.8, a: 0.0008 }); s.bits(8, { t: 0.004, d: 0.14, one: (t, k) => splinter(s, t, 0.3 * k) }); for (let i = 0; i < 4; i++) s.ring(scale(LOG, s.between(0.8, 1.2), 0.6), { t: 0.06 + i * 0.045 + s.r() * 0.02, v: 0.2 * 0.7 ** i }); s.sat(1.9); }],
  stoneHit: [4, 0.4, (s) => { s.ring(scale(STONE, s.between(0.85, 1.15)), { v: 1 }); s.ring([[420, 0.6, 0.06], [680, 0.4, 0.045]], { v: 0.5 }); s.air({ d: 0.012, f: 4500, type: 'hp', q: 0.7, v: 0.6, a: 0.0005 }); s.bits(9, { t: 0.03, d: 0.3, one: (t, k) => s.ring(scale(STONE, s.between(1, 1.9)), { t, v: 0.1 * k }) }); }],
  strawHit: [3, 0.36, (s) => { s.bits(34, { d: 0.22, pow: 1.5, one: (t, k) => s.air({ t, d: s.between(0.01, 0.03), f: s.between(2600, 7000), q: 1.6, v: 0.35 * k, a: 0.001 }) }); s.air({ d: 0.25, f: [3400, 1800], q: 0.6, v: 0.35, a: 0.02 }); thud(s, 0, 120, 70, 0.08, 0.35); }],
  crack: [4, 1.3, (s) => { s.air({ d: 0.02, f: 2500, type: 'hp', q: 0.6, v: 1, a: 0.0004 }); s.ring(BEAM, { v: 0.9 }); thud(s, 0, 170, 52, 0.28, 0.9); s.bits(20, { t: 0.005, d: 0.36, pow: 1.5, one: (t, k) => splinter(s, t, 0.5 * k) }); s.creak({ t: 0.03, d: 0.3, hz: (u) => 70 - 40 * u, res: [[520, 1, 0.02], [1150, 0.6, 0.015]], v: 0.16, env: (u) => 1 - u }); s.bits(7, { t: 0.3, d: 0.85, pow: 1.2, one: (t, k) => tumble(s, t, 0.22 * k) }); s.sat(1.7); }],
  crumble: [3, 1.3, (s) => { s.air({ d: 0.9, f: [900, 160], type: 'lp', q: 0.8, v: 0.8, a: 0.01, c: 4 }); s.bits(26, { d: 1.05, pow: 1.5, one: (t, k) => s.ring(scale(STONE, s.between(0.5, 1.5), 1.3), { t, v: 0.45 * k }) }); s.bits(8, { d: 0.6, one: (t, k) => thud(s, t, 140, 70, 0.1, 0.4 * k) }); s.sat(1.5); }],
  rustleBreak: [3, 0.9, (s) => { s.bits(70, { d: 0.7, pow: 1.4, one: (t, k) => s.air({ t, d: s.between(0.012, 0.04), f: s.between(1800, 6500), q: 1.4, v: 0.3 * k, a: 0.002 }) }); s.air({ d: 0.6, f: [3000, 1000], q: 0.6, v: 0.35, a: 0.03, c: 4 }); s.bits(4, { t: 0.05, d: 0.5, one: (t, k) => splinter(s, t, 0.25 * k) }); }],
  collapse: [3, 2.2, (s) => { s.air({ d: 2, f: [520, 60], type: 'lp', q: 0.8, v: 0.9, a: 0.08, c: 4 }); thud(s, 0.04, 80, 30, 0.9, 0.8); s.bits(26, { t: 0.03, d: 1.7, pow: 1.4, one: (t, k) => s.ring(scale(s.r() < 0.4 ? BEAM : LOG, s.between(0.8, 1.5), 0.9), { t, v: 0.5 * k, jit: 0.08 }) }); s.bits(26, { d: 1.2, one: (t, k) => splinter(s, t, 0.25 * k) }); s.air({ t: 0.5, d: 1.6, f: [2600, 900], q: 0.5, v: 0.1, a: 0.4, c: 3 }); s.sat(1.8); s.echo([[0.21, 0.16, 900], [0.43, 0.1, 600]]); }],
  groan: [3, 1.05, (s) => { const f = s.between(0.9, 1.1); s.creak({ d: 1, hz: (u) => 34 + 34 * Math.sin(Math.PI * u) ** 2, res: [[212 * f, 1, 0.07], [356 * f, 0.9, 0.06], [590 * f, 0.5, 0.04], [1080 * f, 0.25, 0.02]], v: 0.4, jit: 0.14 }); s.bits(3, { t: 0.2, d: 0.6, pow: 1, one: (t) => splinter(s, t, 0.35) }); }],
  thunk: [5, 0.36, (s) => { s.ring([[176, 1, 0.07], [412, 0.8, 0.055], [760, 0.5, 0.04], [1390, 0.3, 0.025]], { v: 0.9, jit: 0.08 }); s.air({ d: 0.012, f: [5000, 1600], type: 'lp', q: 0.8, v: 0.6, a: 0.0005 }); s.tone({ t: 0.008, d: 0.28, f: s.between(128, 150), v: 0.3, env: (u) => (1 - u) ** 2.2 * (0.5 + 0.5 * Math.sin(u * 44)) }); s.ring([[900, 1, 0.1]], { t: 0.006, v: 0.06 }); }],
  hammer: [4, 0.3, (s) => { s.ring(scale(HAFT, s.between(0.95, 1.1)), { v: 0.9 }); s.ring(scale(LOG, 1.25), { v: 0.6 }); s.air({ d: 0.01, f: [4600, 1600], type: 'lp', q: 0.8, v: 0.6, a: 0.0006 }); s.ring(scale(STEEL, 0.8, 0.2), { v: 0.06 }); s.sat(1.3); }],
  raised: [3, 0.6, (s) => { s.ring(BEAM, { v: 0.9 }); thud(s, 0, 140, 60, 0.2, 0.7); s.air({ d: 0.04, f: [2200, 500], type: 'lp', q: 0.8, v: 0.6, a: 0.001 }); s.ring(LOG, { t: 0.09, v: 0.35 }); s.ring(scale(LOG, 1.2), { t: 0.16, v: 0.2 }); s.sat(1.4); }],
  ribbon: [3, 0.4, (s) => { s.air({ d: 0.03, f: [6500, 1800], q: 0.8, v: 1, a: 0.0006 }); s.pluck(205, { d: 0.25, v: 0.5 }); s.bits(4, { t: 0.04, d: 0.2, pow: 1, one: (t, k) => s.air({ t, d: 0.05, f: s.between(1200, 2200), q: 1.2, v: 0.4 * k, a: 0.006 }) }); }],
  alarm: [1, 2.4, (s) => { for (const t of [0, 0.36, 0.72]) { s.ring(BELL, { t, v: 0.5, jit: 0.004 }); s.air({ t, d: 0.015, f: [5000, 1800], type: 'lp', v: 0.4, a: 0.0006 }); } s.echo([[0.19, 0.14, 1800]]); }],

  // ---- bows ----
  twang: [4, 0.7, (s) => { const f = s.between(94, 102); for (let h = 1; h < 10; h++) s.ring([[f * h * (1 + 0.0008 * h * h), 1 / h ** 1.1, 0.42 / h ** 0.6]], { t: 0.004, v: 0.5, jit: 0.003 }); s.ring([[172, 1, 0.06], [338, 0.8, 0.05], [524, 0.5, 0.035], [1150, 0.3, 0.02]], { v: 0.8 }); s.air({ d: 0.02, f: [3600, 1200], type: 'lp', q: 0.8, v: 0.7, a: 0.0006 }); s.air({ t: 0.006, d: 0.16, f: [3800, 1300], q: 1.6, v: 0.3, a: 0.01 }); s.sat(1.4); }],
  creak: [3, 0.62, (s) => { const f = s.between(0.9, 1.15); s.creak({ d: 0.58, hz: (u) => 20 + 42 * u, res: [[430 * f, 1, 0.022], [905 * f, 0.8, 0.018], [1640 * f, 0.4, 0.012]], v: 0.4, env: (u) => 0.35 + 0.65 * u, jit: 0.3 }); s.air({ d: 0.58, f: [500, 1100], q: 4, v: 0.1, env: (u) => u * (1 - u) * 3 }); }],
  arrowOut: [3, 0.26, (s) => { s.air({ d: 0.17, f: [1400, 4200], q: 2, v: 0.8, env: (u) => Math.sin(Math.PI * u) * (0.7 + 0.3 * Math.sin(u * 60)) }); s.ring([[1150, 1, 0.03], [2300, 0.6, 0.02]], { t: 0.16, v: 0.4 }); s.ring([[760, 1, 0.03]], { t: 0.03, v: 0.25 }); }],
  nock: [3, 0.16, (s) => { s.ring([[1180, 1, 0.025], [2350, 0.8, 0.02], [4100, 0.4, 0.012]], { v: 0.8 }); s.ring([[196, 1, 0.07]], { t: 0.012, v: 0.4 }); s.air({ d: 0.008, f: 4000, type: 'hp', v: 0.4, a: 0.0005 }); }],

  // ---- the beaver's crossbow and barricade ----
  // Let go: a short, heavy string slap (a thicker, lower string than a bow's), the stock's wooden clack, and the bundle
  // rattling apart as it leaves.
  xbow: [4, 0.6, (s) => { const f = s.between(66, 74); for (let h = 1; h < 8; h++) s.ring([[f * h * (1 + 0.001 * h * h), 1 / h ** 1.2, 0.2 / h ** 0.6]], { t: 0.003, v: 0.55, jit: 0.003 }); s.ring(scale(BEAM, s.between(1.4, 1.65), 0.6), { v: 0.55 }); thud(s, 0, 170, 70, 0.08, 0.55); s.air({ d: 0.02, f: [4200, 1200], type: 'lp', q: 0.8, v: 0.8, a: 0.0005 }); swish(s, { d: 0.22, at: 0.22, lo: 900, hi: 3600, w: 0.14, q: 1, v: 0.45 }); s.bits(10, { t: 0.008, d: 0.07, one: (t, k) => s.air({ t, d: 0.01, f: s.between(2500, 6000), q: 2, v: 0.25 * k, a: 0.001 }) }); s.sat(1.5); }],
  // Cranking the string back: a ratchet's clicks over a creak, and the latch catching.
  crank: [3, 0.46, (s) => { for (let i = 0; i < 4; i++) { const t = i * 0.07 + s.r() * 0.012; s.ring([[s.between(1900, 2300), 1, 0.012], [3900, 0.5, 0.008]], { t, v: 0.45 }); s.ring([[s.between(300, 360), 1, 0.03]], { t, v: 0.22 }); } s.creak({ d: 0.4, hz: (u) => 30 + 30 * u, res: [[480, 1, 0.02], [1000, 0.6, 0.015]], v: 0.16, env: (u) => 0.4 + 0.6 * u }); s.ring([[1300, 1, 0.03], [2600, 0.7, 0.02]], { t: 0.37, v: 0.7 }); s.ring([[240, 1, 0.05]], { t: 0.375, v: 0.3 }); }],
  // A spray of sticks into timber: a patter of small knocks.
  sticksIn: [4, 0.3, (s) => { s.bits(5, { d: 0.06, pow: 1, one: (t, k) => { s.ring([[s.between(380, 540), 1, 0.04], [s.between(900, 1300), 0.6, 0.025]], { t, v: 0.5 * k, jit: 0.08 }); s.air({ t, d: 0.008, f: [4500, 1500], type: 'lp', q: 0.8, v: 0.3 * k, a: 0.0005 }); } }); s.sat(1.3); }],
  // A barricade driven into the ground: an earthy thump, the bundles clattering home, twigs rustling.
  barricade: [3, 0.9, (s) => { thud(s, 0, 130, 45, 0.25, 1); s.air({ d: 0.12, f: [1200, 180], type: 'lp', q: 0.8, v: 0.8, a: 0.002 }); s.bits(14, { t: 0.02, d: 0.35, pow: 1.3, one: (t, k) => s.ring(scale(LOG, s.between(1.2, 2.2), 0.5), { t, v: 0.3 * k, jit: 0.08 }) }); s.bits(40, { d: 0.6, pow: 1.4, one: (t, k) => s.air({ t, d: s.between(0.01, 0.03), f: s.between(1800, 6000), q: 1.4, v: 0.2 * k, a: 0.002 }) }); s.ring(BEAM, { t: 0.05, v: 0.4 }); s.sat(1.4); }],

  // ---- feet, falls and bodies ----
  step: [6, 0.2, (s) => { thud(s, 0, 120, 62, 0.06, 0.55); s.air({ d: 0.05, f: [700, 180], type: 'lp', q: 0.8, v: 0.8, a: 0.002 }); s.bits(9, { t: 0.004, d: 0.1, pow: 1.3, one: (t, k) => s.air({ t, d: s.between(0.008, 0.024), f: s.between(1900, 5200), q: 1.5, v: 0.22 * k, a: 0.002 }) }); s.air({ t: 0.05, d: 0.05, f: [900, 350], type: 'lp', q: 0.8, v: 0.25, a: 0.008 }); }],
  // In grass: a softer, duller footfall and the blades brushing past, with none of the bare ground's grit.
  stepGrass: [6, 0.2, (s) => { thud(s, 0, 110, 58, 0.07, 0.5); s.air({ d: 0.06, f: [720, 200], type: 'lp', q: 0.8, v: 0.85, a: 0.003 }); s.air({ t: 0.004, d: s.between(0.08, 0.11), f: [s.between(1500, 1900), s.between(3200, 4000)], q: 0.8, v: 0.24, env: (u) => Math.min(1, u * 10) * (1 - u) ** 2 }); s.bits(3, { t: 0.012, d: 0.07, pow: 1.4, one: (t, k) => s.air({ t, d: s.between(0.01, 0.022), f: s.between(2200, 4800), q: 1.6, v: 0.06 * k, a: 0.003 }) }); s.air({ t: 0.045, d: 0.06, f: [800, 300], type: 'lp', q: 0.8, v: 0.22, a: 0.01 }); }],
  stepWood: [5, 0.22, (s) => { s.ring(scale(PLANK, s.between(0.88, 1.14)), { v: 0.8 }); s.air({ d: 0.016, f: [2200, 700], type: 'lp', q: 0.8, v: 0.5, a: 0.001 }); s.ring(scale(PLANK, 1.35, 0.6), { t: s.between(0.045, 0.06), v: 0.3 }); if (s.r() < 0.4) s.creak({ t: 0.05, d: 0.12, hz: () => 70, res: [[640, 1, 0.012]], v: 0.05 }); }],
  stepWet: [5, 0.24, (s) => { thud(s, 0, 110, 60, 0.06, 0.5); s.air({ d: 0.06, f: [900, 250], type: 'lp', q: 0.9, v: 0.7, a: 0.002 }); s.air({ t: 0.02, d: 0.1, f: [600, 2100], q: 3.5, v: 0.4, a: 0.02 }); s.bits(5, { t: 0.02, d: 0.14, one: (t, k) => s.tone({ t, d: 0.022, f: [s.between(500, 900), s.between(1300, 2200)], v: 0.14 * k }) }); }],
  jingle: [5, 0.22, (s) => { s.bits(9, { d: 0.11, pow: 1.2, one: (t, k) => s.ring([[s.between(2600, 4200), 1, s.between(0.03, 0.09)], [s.between(4800, 7600), 0.7, s.between(0.02, 0.06)]], { t, v: 0.3 * k, jit: 0.05 }) }); s.air({ d: 0.04, f: 6000, q: 2, v: 0.12, a: 0.004 }); }],
  land: [4, 0.3, (s) => { thud(s, 0, 110, 48, 0.14, 0.9); s.air({ d: 0.09, f: [800, 150], type: 'lp', q: 0.8, v: 0.8, a: 0.002 }); s.bits(8, { t: 0.01, d: 0.14, one: (t, k) => s.air({ t, d: 0.02, f: s.between(1600, 4200), q: 1.5, v: 0.16 * k, a: 0.002 }) }); s.air({ t: 0.03, d: 0.12, f: [1200, 500], q: 0.8, v: 0.14, a: 0.02 }); }],
  jump: [3, 0.2, (s) => { s.air({ d: 0.18, f: [500, 1500], q: 1, v: 0.6, env: (u) => Math.sin(Math.PI * u) ** 1.5 }); thud(s, 0, 120, 80, 0.05, 0.5); s.bits(4, { d: 0.06, one: (t, k) => s.air({ t, d: 0.015, f: s.between(1800, 4000), q: 1.5, v: 0.2 * k, a: 0.002 }) }); }],
  boing: [3, 0.3, (s) => { s.air({ d: 0.26, f: [700, 2600], q: 1.2, v: 0.7, env: (u) => Math.sin(Math.PI * u) ** 1.5 }); s.tone({ d: 0.2, f: [280, 620], v: 0.25, env: (u) => Math.sin(Math.PI * u) }); thud(s, 0, 150, 90, 0.06, 0.4); }],
  thump: [4, 0.45, (s) => { thud(s, 0, 110, 40, 0.26, 1); s.air({ d: 0.18, f: [900, 120], type: 'lp', q: 0.8, v: 0.7, a: 0.002 }); s.bits(8, { t: 0.01, d: 0.22, one: (t, k) => s.air({ t, d: 0.03, f: s.between(1200, 3600), q: 1.3, v: 0.14 * k, a: 0.003 }) }); s.ring([[310, 1, 0.04]], { t: 0.05, v: 0.12 }); s.sat(1.5); }],
  drag: [4, 0.4, (s) => { s.air({ d: 0.38, f: (u) => 380 + 260 * Math.sin(Math.PI * u), type: 'lp', q: 0.9, v: 0.7, env: (u) => Math.sin(Math.PI * u) }); s.bits(26, { t: 0.02, d: 0.32, pow: 1, one: (t) => s.air({ t, d: 0.02, f: s.between(1400, 4200), q: 1.5, v: 0.16, a: 0.003 }) }); }],
  knockout: [3, 0.8, (s) => { thud(s, 0, 240, 70, 0.2, 0.8); s.air({ d: 0.1, f: [1600, 300], type: 'lp', q: 0.8, v: 0.5, a: 0.001 }); s.tone({ t: 0.02, d: 0.6, f: [540, 130], v: 0.28, wave: 'tri', c: 4 }); s.tone({ t: 0.08, d: 0.5, f: [810, 240], v: 0.1, c: 4 }); s.air({ t: 0.25, d: 0.35, f: [1500, 400], type: 'lp', q: 0.8, v: 0.2, a: 0.06 }); }],
  charge: [3, 1.15, (s) => { for (let i = 0; i < 7; i++) { const t = i * 0.155 + s.r() * 0.02; thud(s, t, 120, 52, 0.12, 0.8); s.air({ t, d: 0.07, f: [700, 160], type: 'lp', q: 0.8, v: 0.6, a: 0.002 }); s.bits(4, { t, d: 0.06, one: (x, k) => s.ring([[s.between(2400, 5200), 1, 0.05]], { t: x, v: 0.06 * k }) }); } s.air({ d: 1.1, f: [260, 420], q: 0.8, v: 0.5, env: (u) => Math.min(1, u * 6) * (1 - u) }); s.creak({ d: 0.34, hz: () => 62, res: [[260, 1, 0.03], [610, 0.8, 0.025], [1150, 0.4, 0.015]], v: 0.22, env: (u) => Math.sin(Math.PI * u) }); s.sat(1.4); }],
  heartbeat: [1, 0.5, (s) => { thud(s, 0, 82, 42, 0.16, 1); thud(s, 0.2, 74, 38, 0.18, 0.7); s.lp(240); }],

  // ---- fire and powder ----
  boom: [3, 2.9, (s) => { s.air({ d: 0.012, f: 1800, type: 'hp', q: 0.6, v: 0.9, a: 0.0004 }); thud(s, 0, 120, 26, 1, 1.5); s.air({ d: 0.22, f: [3200, 200], type: 'lp', q: 0.8, v: 1.3, a: 0.001, c: 4 }); s.air({ d: 2.2, f: [420, 42], type: 'lp', q: 0.8, v: 1.2, a: 0.02, c: 5 }); s.bits(24, { t: 0.12, d: 1.6, pow: 1.5, one: (t, k) => s.air({ t, d: 0.03, f: s.between(1000, 4200), q: 2, v: 0.2 * k, a: 0.001 }) }); s.bits(10, { t: 0.5, d: 1.6, pow: 1.2, one: (t, k) => tumble(s, t, 0.14 * k) }); s.sat(2.6); s.echo([[0.24, 0.26, 900], [0.52, 0.17, 600], [0.83, 0.1, 420]]); }],
  fuse: [3, 0.34, (s) => { s.air({ d: 0.33, f: (u) => 5200 + 900 * Math.sin(u * 40), q: 1.6, v: 0.45, env: (u) => Math.sin(Math.PI * u) ** 0.5 }); s.bits(13, { d: 0.3, pow: 1, one: (t) => s.air({ t, d: 0.012, f: s.between(4000, 9500), q: 3, v: 0.5, a: 0.0006 }) }); }],
  smoke: [2, 1.4, (s) => { thud(s, 0, 150, 60, 0.12, 0.6); s.ring([[2600, 1, 0.05], [4300, 0.6, 0.03]], { v: 0.2 }); s.air({ d: 1.3, f: [2600, 260], type: 'lp', q: 0.7, v: 0.8, a: 0.05, c: 4 }); s.air({ d: 0.9, f: [6500, 2600], q: 0.6, v: 0.3, a: 0.03, c: 4 }); s.bits(8, { t: 0.05, d: 0.7, one: (t, k) => s.air({ t, d: 0.09, f: s.between(300, 700), q: 2, v: 0.25 * k, a: 0.02 }) }); }],
  crackle: [6, 0.4, (s) => { s.bits(2 + Math.floor(s.r() * 3), { d: 0.28, pow: 1, one: (t) => { s.air({ t, d: s.between(0.006, 0.02), f: s.between(1800, 5200), q: 1.6, v: s.between(0.4, 1), a: 0.0004 }); s.ring([[s.between(500, 1100), 1, 0.02]], { t, v: 0.25 }); } }); s.air({ d: 0.38, f: [800, 420], type: 'lp', q: 0.7, v: 0.12, env: (u) => Math.sin(Math.PI * u) }); }],

  // ---- the woods ----
  flap: [4, 0.34, (s) => { for (let i = 0; i < 3; i++) s.air({ t: i * s.between(0.06, 0.085), d: 0.07, f: [1600, 520], q: 0.9, v: 0.9 - i * 0.26, a: 0.003 }); s.air({ d: 0.3, f: 420, type: 'lp', q: 0.8, v: 0.25, env: (u) => Math.sin(Math.PI * u) }); }],
  pineCreak: [3, 1.5, (s) => { const f = s.between(0.85, 1.1); s.creak({ d: 1.1, hz: (u) => 10 + 15 * Math.sin(Math.PI * u), res: [[610 * f, 1, 0.035], [930 * f, 0.7, 0.03], [1460 * f, 0.3, 0.02]], v: 0.5, jit: 0.2 }); s.creak({ t: 0.3, d: 1, hz: (u) => 16 + 12 * u, res: [[402 * f, 1, 0.05], [780 * f, 0.6, 0.03]], v: 0.25, jit: 0.3 }); }],
  flutter: [3, 1, (s) => { const n = 17; for (let i = 0; i < n; i++) s.air({ t: i * 0.043 + s.r() * 0.014, d: 0.05, f: [s.between(900, 1700), 500], q: 1, v: 0.8 * (1 - (i / n) * 0.7), a: 0.006 }); for (let i = 0; i < 3; i++) { const t = 0.04 + s.r() * 0.5, f = s.between(2600, 3600); s.tone({ t, d: 0.1, f: [f, f * 0.74], v: 0.35, env: (u) => Math.sin(Math.PI * u) }); } }],

  // ---- the battle's own signals ----
  drum: [3, 0.9, (s) => { drumHit(s, 0, s.between(70, 74), 1); s.echo([[0.17, 0.14, 700], [0.31, 0.08, 500]]); s.sat(1.4); }],
  countTick: [2, 0.5, (s) => { drumHit(s, 0, 108, 1); s.ring(scale(HAFT, 0.9, 0.7), { v: 0.12 }); }],
  horn: [1, 2.9, (s) => { hornNote(s, 0, 146.8, 1.5, 0.5); hornNote(s, 0.02, 220.4, 1.5, 0.34); hornNote(s, 0.01, 147.6, 1.5, 0.3); s.sat(1.3); s.echo([[0.23, 0.2, 1500], [0.47, 0.13, 1000], [0.74, 0.08, 700]]); }],
  contested: [1, 0.9, (s) => { drumHit(s, 0, 92, 0.8); drumHit(s, 0.16, 92, 0.6); hornNote(s, 0.02, 261.6, 0.42, 0.3); hornNote(s, 0.02, 392, 0.42, 0.14); }],
  fanfare: [1, 3.4, (s) => { for (const [t, f, d] of [[0, 293.7, 0.2], [0.18, 293.7, 0.2], [0.36, 392, 0.26], [0.6, 440, 0.26], [0.84, 587.3, 1.5]]) hornNote(s, t, f, d, 0.34); for (const f of [293.7, 369.9, 440]) hornNote(s, 0.84, f, 1.5, 0.16); for (const t of [0, 0.36, 0.84, 1.02, 1.2]) drumHit(s, t, 74, 0.5); for (const [i, f] of [587, 740, 880, 1175].entries()) s.pluck(f, { t: 0.86 + i * 0.1, d: 1.4, v: 0.25 }); s.echo([[0.21, 0.14, 1600], [0.45, 0.08, 1000]]); }],
  cheer: [1, 2, (s) => { for (const [t, f, d] of [[0, 392, 0.2], [0.2, 523.3, 0.2], [0.4, 659.3, 0.8]]) hornNote(s, t, f, d, 0.28); drumHit(s, 0.4, 78, 0.5); for (const [i, f] of [523, 659, 784].entries()) s.pluck(f, { t: 0.42 + i * 0.07, d: 1.1, v: 0.25 }); s.echo([[0.2, 0.12, 1500]]); }],
  lose: [1, 2.6, (s) => { for (const [i, f] of [440, 392, 349.2, 293.7].entries()) s.pluck(f, { t: i * 0.26, d: 1.4, v: 0.5, bright: 0.35 }); hornNote(s, 0.8, 146.8, 1.3, 0.16); drumHit(s, 0.8, 62, 0.35); s.echo([[0.24, 0.12, 900]]); }],
  takedown: [1, 1, (s) => { s.pluck(523.3, { d: 0.6, v: 0.6 }); s.pluck(784, { t: 0.08, d: 0.8, v: 0.6 }); drumHit(s, 0, 96, 0.4); }],
  ready: [1, 0.9, (s) => { s.pluck(784, { d: 0.6, v: 0.6 }); s.pluck(1174.7, { t: 0.06, d: 0.7, v: 0.45 }); }],
  join: [1, 1, (s) => { s.pluck(587.3, { d: 0.7, v: 0.6 }); s.pluck(784, { t: 0.09, d: 0.8, v: 0.6 }); }],
  spawn: [1, 0.9, (s) => { for (const [i, f] of [392, 493.9, 587.3].entries()) s.pluck(f, { t: i * 0.07, d: 0.7, v: 0.5 }); }],
  gotUp: [1, 1.1, (s) => { s.air({ d: 0.24, f: [480, 1500], q: 0.9, v: 0.3, env: (u) => Math.sin(Math.PI * u) }); for (const [i, f] of [392, 523.3, 659.3].entries()) s.pluck(f, { t: 0.08 + i * 0.09, d: 0.8, v: 0.5 }); }],
  capTick: [1, 0.6, (s) => { s.pluck(330, { d: 0.5, v: 0.7 }); s.ring(scale(HAFT, 1.2, 0.6), { v: 0.15 }); }],
  lute: [2, 2, (s) => { s.pluck(220, { d: 1.9, v: 0.8, bright: 0.5 }); s.ring([[118, 1, 0.06], [232, 0.7, 0.05]], { v: 0.12 }); }],
  ui: [3, 0.12, (s) => { s.ring([[880, 1, 0.035], [1620, 0.7, 0.028], [2580, 0.4, 0.018]], { v: 0.8 }); s.ring([[340, 1, 0.03]], { v: 0.35 }); s.air({ d: 0.005, f: 4000, type: 'hp', v: 0.3, a: 0.0004 }); }],
  hitmark: [3, 0.1, (s) => { s.ring([[1980, 1, 0.03], [3140, 0.6, 0.022], [4700, 0.3, 0.014]], { v: 0.8, jit: 0.01 }); s.ring([[620, 1, 0.018]], { v: 0.4 }); s.air({ d: 0.006, f: 5000, type: 'hp', v: 0.35, a: 0.0004 }); }],
  headshot: [2, 0.4, (s) => { s.ring([[1760, 1, 0.2], [2637, 0.8, 0.24], [3520, 0.4, 0.16], [5274, 0.2, 0.1]], { v: 0.7, jit: 0.003 }); s.ring([[1980, 1, 0.03], [620, 0.5, 0.02]], { v: 0.4 }); s.air({ d: 0.006, f: 5000, type: 'hp', v: 0.35, a: 0.0004 }); }],
};

// ---------- throats ----------
// f0: pitch; tract: how long the throat is (longer is darker); rough: growl; breath; edge: how hard the voice is pushed.
const THROATS = {
  wolf: { f0: 165, tract: 1.0, rough: 0.55, growl: 31, breath: 0.16, edge: 0.7 },
  badger: { f0: 104, tract: 1.22, rough: 0.7, growl: 24, breath: 0.22, edge: 0.8 },
  hare: { f0: 520, tract: 0.56, rough: 0.06, growl: 50, breath: 0.2, edge: 0.35 },
  fox: { f0: 370, tract: 0.72, rough: 0.2, growl: 44, breath: 0.18, edge: 0.55 },
  mole: { f0: 205, tract: 0.92, rough: 0.25, growl: 22, breath: 0.4, edge: 0.45 },
  beaver: { f0: 265, tract: 0.84, rough: 0.2, growl: 30, breath: 0.32, edge: 0.5 },
};
// [seconds, pitch over time, first and second formants over time, loudness over time]
const CRIES = {
  attack: [0.24, [1, 1.28, 1.1, 0.8], [520, 640, 480], [1250, 1150, 1000], (u) => Math.min(1, u * 14) * (1 - u) ** 0.9],
  hurt: [0.32, [1.75, 1.95, 1.5, 1.1], [760, 820, 520], [1600, 1500, 1200], (u) => Math.min(1, u * 18) * (1 - u) ** 0.8],
  die: [0.95, [1.6, 1.75, 1.3, 0.95, 0.6], [720, 760, 560, 420], [1500, 1350, 1100, 900], (u) => Math.min(1, u * 20) * (1 - u) ** 0.7],
  cry: [0.62, [0.95, 1.3, 1.45, 1.35, 1.05], [460, 760, 800, 620], [1050, 1350, 1450, 1150], (u) => Math.min(1, u * 8) * Math.min(1, (1 - u) * 3.2)],
};
const along = (pts, u) => { const x = u * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(x)); const k = x - i, e = k * k * (3 - 2 * k); return lerp(pts[i], pts[i + 1], e); };

// A voice: pulses of breath through a throat whose shape changes as it calls.
function call(s, T, { t = 0, d, pitch, F1, F2, loud, v = 1, vib = 0, vibHz = 5.5 }) {
  const n = Math.round(d * SR), i0 = Math.round(t * SR), r = s.r;
  const f = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]; // three formants: two states and three coefficients
  const Q = [5.5, 8, 9], G = [1, 0.7, 0.28];
  let ph = 0, f0 = 0, jit = 0, e = 0, br = 0, gph = 0, tilt = 0;
  const strain = s.around(1, 0.06);
  for (let i = 0; i < n; i++) {
    if ((i & 31) === 0) {
      const u = i / n; jit += (r() - 0.5) * 0.012 - jit * 0.1; f0 = T.f0 * strain * along(pitch, u) * (1 + jit + vib * Math.min(1, u * 2) * Math.sin((TAU * vibHz * i) / SR)); e = loud(u);
      const fs = [along(F1, u) / T.tract, along(F2, u) / T.tract, 2700 / T.tract];
      for (let j = 0; j < 3; j++) { const g = Math.tan(Math.PI * Math.min(0.45, fs[j] / SR)), k = 1 / Q[j], a1 = 1 / (1 + g * (g + k)); f[j][2] = a1; f[j][3] = g * a1; f[j][4] = g * g * a1; }
    }
    ph += f0 / SR; if (ph >= 1) { ph -= 1; br = 0.85 + 0.3 * r(); }
    gph += (T.growl * (0.9 + 0.2 * r())) / SR;
    // The glottis: opens slowly, snaps shut.
    const op = ph < 0.62 ? 0.5 - 0.5 * Math.cos((Math.PI * ph) / 0.45) * (ph < 0.45 ? 1 : 1) : 0, snap = ph < 0.45 ? 0.5 - 0.5 * Math.cos((Math.PI * ph) / 0.45) : ph < 0.62 ? Math.cos(((Math.PI / 2) * (ph - 0.45)) / 0.17) : 0;
    const growl = 1 - T.rough * (0.5 + 0.5 * Math.sin(TAU * gph)) * 0.8;
    let x = (snap * 1.7 - 0.75) * br * growl + (r() * 2 - 1) * T.breath * (0.35 + 0.65 * snap) + op * 0;
    tilt += (x - tilt) * (0.25 + 0.6 * T.edge); x = tilt - 0.0;
    let o = 0;
    for (let j = 0; j < 3; j++) { const c = f[j], v3 = x - c[1], v1 = c[2] * c[0] + c[3] * v3, v2 = c[1] + c[3] * c[0] + c[4] * v3; c[0] = 2 * v1 - c[0]; c[1] = 2 * v2 - c[1]; o += (v1 * G[j]) / Q[j] * 2.2; }
    const y = Math.tanh((o + x * 0.06) * e * (1 + 2.5 * T.edge)) * v, j = i0 + i; if (j < s.n) s.b[j] += y;
  }
}
for (const [sp, T] of Object.entries(THROATS)) for (const [kind, [d, pitch, F1, F2, loud]] of Object.entries(CRIES)) SOUNDS[`${sp}.${kind}`] = [kind === 'attack' ? 4 : 3, d + 0.1, (s) => {
  call(s, T, { d: s.around(d, 0.08), pitch, F1: F1.map((x) => s.around(x, 0.06)), F2: F2.map((x) => s.around(x, 0.06)), loud, vib: kind === 'cry' ? 0.012 : 0 });
  s.air({ d: 0.05, f: 1800 / T.tract, q: 0.8, v: 0.18 * (0.4 + T.edge), a: 0.004 }); // the breath that starts it
  s.hp(70);
}];
// A wolf's howl: up, held with the throat opening, and falling away into the trees; a second voice just off it.
SOUNDS.howl = [2, 3, (s) => {
  const T = { ...THROATS.wolf, f0: 300, tract: 1.05, rough: 0.04, breath: 0.07, edge: 0.3 }, loud = (u) => Math.min(1, u * 6) * Math.min(1, (1 - u) * 2.6);
  const pitch = [0.72, 1.12, 1.62, 1.7, 1.68, 1.55, 1.1], F1 = [380, 480, 600, 620, 560, 420], F2 = [760, 900, 1080, 1080, 960, 780];
  call(s, T, { d: 1.75, pitch, F1, F2, loud, v: 0.9, vib: 0.018 });
  call(s, { ...T, f0: 303 }, { t: 0.05, d: 1.7, pitch, F1, F2, loud, v: 0.4, vib: 0.022, vibHz: 5 });
  s.echo([[0.19, 0.24, 1600], [0.41, 0.2, 1100], [0.72, 0.13, 800], [1.06, 0.08, 600]]);
}];

// ---------- the woods, morning and evening ----------
// A whistled note: its pitch over time (points), a touch of breath, and soft edges.
const whistle = (s, t, d, pts, v = 1, trem = 0) => s.tone({ t, d, f: (u) => along(pts, u), v, env: (u) => Math.min(1, u * 8) * Math.min(1, (1 - u) * 5) * (1 - trem * (0.5 + 0.5 * Math.sin(u * d * TAU * 32))) }) && s.tone({ t, d, f: (u) => 2.004 * along(pts, u), v: v * 0.06, env: (u) => Math.sin(Math.PI * u) });
Object.assign(SOUNDS, {
  robin: [4, 2.4, (s) => { let t = 0.02; const n = 4 + Math.floor(s.r() * 3); for (let i = 0; i < n; i++) { const b = s.between(2100, 2900), d = s.between(0.13, 0.24); whistle(s, t, d, [b, b * s.between(1.1, 1.35), b * s.between(0.8, 1), b * s.between(1, 1.25)], s.between(0.6, 1)); if (s.r() < 0.5) whistle(s, t + d * 0.9, 0.07, [b * 1.3, b * 1.05], 0.5); t += d + s.between(0.1, 0.2); } s.echo([[0.16, 0.16, 3000], [0.33, 0.08, 2200]]); }],
  chickadee: [2, 1.5, (s) => { const b = s.between(3500, 3900); whistle(s, 0.02, 0.36, [b, b * 1.005, b * 0.99], 1); whistle(s, 0.5, 0.2, [b * 0.86, b * 0.855], 0.8); whistle(s, 0.73, 0.3, [b * 0.86, b * 0.85], 0.8); s.echo([[0.18, 0.18, 3500], [0.36, 0.08, 2500]]); }],
  finch: [3, 1.6, (s) => { const n = 9 + Math.floor(s.r() * 6), b = s.between(4300, 5000); let t = 0.02; for (let i = 0; i < n; i++) { const f = b * (1 - 0.3 * (i / n)); whistle(s, t, 0.05, [f * 1.12, f * 0.9], 0.8); t += 0.062 + 0.02 * (i / n); } whistle(s, t + 0.03, 0.22, [b * 0.62, b * 0.8, b * 0.7], 1); s.echo([[0.15, 0.15, 3500]]); }],
  woodpecker: [2, 1.5, (s) => { let t = 0.02; for (let i = 0; i < 15; i++) { s.ring([[640, 1, 0.035], [1010, 0.8, 0.028], [1560, 0.5, 0.018], [2400, 0.25, 0.01]], { t, v: 0.9 * (0.5 + 0.5 * Math.sin((Math.PI * (i + 2)) / 18)), jit: 0.012 }); t += 0.046 + i * 0.0012; } s.echo([[0.17, 0.24, 1800], [0.36, 0.14, 1200], [0.6, 0.07, 900]]); }],
  caw: [3, 1.5, (s) => { const n = 2 + Math.floor(s.r() * 2), T = { f0: 330, tract: 0.62, rough: 0.75, growl: 74, breath: 0.5, edge: 0.9 }; for (let i = 0; i < n; i++) call(s, T, { t: 0.02 + i * s.between(0.4, 0.46), d: s.between(0.24, 0.32), pitch: [1, 1.22, 1.15, 0.9], F1: [720, 860, 700], F2: [1300, 1500, 1250], loud: (u) => Math.min(1, u * 12) * (1 - u) ** 0.5 }); s.echo([[0.2, 0.2, 1500], [0.44, 0.12, 1000]]); }],
  owl: [2, 3, (s) => { const hoo = (t, d, v) => { s.tone({ t, d, f: (u) => 392 * (1 - 0.05 * u + 0.03 * Math.sin(Math.PI * u)), v, env: (u) => Math.sin(Math.PI * u) ** 0.7 }); s.tone({ t, d, f: 784, v: v * 0.1, env: (u) => Math.sin(Math.PI * u) }); s.air({ t, d, f: 420, q: 3, v: v * 0.25, env: (u) => Math.sin(Math.PI * u) }); }; hoo(0.02, 0.34, 0.8); hoo(0.62, 0.16, 0.6); hoo(0.82, 0.5, 1); hoo(1.5, 0.42, 0.8); s.echo([[0.24, 0.22, 800], [0.52, 0.12, 600]]); }],
  cricket: [4, 1.3, (s) => { const f = s.between(4200, 4900), n = 3 + Math.floor(s.r() * 3); for (let k = 0; k < n; k++) for (let i = 0; i < 4; i++) s.tone({ t: 0.02 + k * 0.24 + i * 0.026, d: 0.02, f, v: 0.8 - i * 0.08, env: (u) => Math.sin(Math.PI * u) }); }],
  frog: [3, 0.8, (s) => { const T = { f0: 118, tract: 0.8, rough: 0.9, growl: 41, breath: 0.1, edge: 0.6 }; call(s, T, { d: 0.22, pitch: [1, 1.3], F1: [520, 900], F2: [1300, 1900], loud: (u) => Math.sin(Math.PI * u) }); call(s, T, { t: 0.26, d: 0.2, pitch: [1.1, 1.5], F1: [600, 1000], F2: [1400, 2000], loud: (u) => Math.sin(Math.PI * u) }); }],
  // The beds under play, a few seconds of each as audio.js makes them live (filtered noise, looping) or, for the evening,
  // a run of crickets. The game never plays these takes: they're what the sound lab shows and plays for "the game's own"
  // beside a recording, and what tells tools/ship-sounds.mjs a file named wind_*.wav is a sound.
  wind: [1, 4, (s) => s.air({ d: 4, f: (u) => 450 + 180 * Math.sin(u * 2.8), q: 0.6, env: (u) => Math.min(1, u * 8, (1 - u) * 8) * (0.75 + 0.25 * Math.sin(u * 1.8)) })],
  rain: [1, 4, (s) => { s.air({ d: 4, f: 1500, type: 'hp', q: 1.1, v: 0.6, env: (u) => Math.min(1, u * 8, (1 - u) * 8) }); s.air({ d: 4, f: 4800, q: 0.5, env: (u) => Math.min(1, u * 8, (1 - u) * 8) }); }],
  river: [1, 4, (s) => s.air({ d: 4, f: (u) => 900 + 140 * Math.sin(u * 4 * TAU * 2.3) + 260 * Math.sin(u * 4 * TAU * 0.37), q: 0.45, env: (u) => Math.min(1, u * 8, (1 - u) * 8) })],
  evening: [1, 4, (s) => { for (let t = 0.05; t < 3.8; t += s.between(0.2, 0.3)) { const f = s.between(4200, 4900); for (let i = 0; i < 4; i++) s.tone({ t: t + i * 0.026, d: 0.02, f, v: (0.8 - i * 0.08) * s.between(0.4, 1), env: (u) => Math.sin(Math.PI * u) }); } }],
  // A wooden flute, for the tune on the title screen.
  flute: [2, 1.2, (s) => { const env = (u) => Math.min(1, u * 14) * Math.min(1, (1 - u) * 5), vib = (u) => 1 + 0.006 * Math.min(1, u * 3) * Math.sin(u * 1.15 * TAU * 5.2); for (const [h, a] of [[1, 1], [2, 0.22], [3, 0.13], [4, 0.04]]) s.tone({ d: 1.15, f: (u) => 440 * h * vib(u) * (1 - 0.02 * Math.exp(-u * 30)), v: a, env }); s.air({ d: 1.15, f: 900, q: 2, v: 0.1, env }); s.air({ d: 0.06, f: [1800, 900], q: 1.5, v: 0.4, a: 0.01 }); }],
});

export function render(name, take) {
  const [, secs, make] = SOUNDS[name];
  let h = 7; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const s = new Sound(secs, h + take * 977 + 1); make(s);
  return s.done();
}
