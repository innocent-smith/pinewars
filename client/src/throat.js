// Creature voices, made the way a throat makes them: puffs of air from vocal folds that never quite repeat, through a
// tract of resonances that move as the mouth opens. What makes a voice sound alive rather than electronic is mostly its
// irregularity, so that is modeled rather than smoothed away:
// - the pitch wanders (a slow drift and a little from one puff to the next), and a harder call is a brighter one;
// - a straining voice breaks into subharmonics (every other puff differs) and chaos (the puffs lose their rhythm): the
//   rasp in a yelp, a snarl or a death cry;
// - a growl is the false folds rattling, an uneven train of pulses, not a steady flutter;
// - breath is turbulence riding on each puff, and calls start and end in it;
// - the folds close with a soft edge, and the voice is made at twice the rate and filtered down, so a high voice
//   doesn't fold back into digital whistles.
import { SR } from './sound-levels.js';

const TAU = Math.PI * 2, OS = 2, FS = SR * OS, BLOCK = 32, DT = BLOCK / FS, HI = Number(globalThis.process?.env?.HI ?? 6), AIR = Number(globalThis.process?.env?.AIR ?? 0.3);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const bell = (u, c, w) => Math.exp(-(((u - c) / w) ** 2));
const ramp = (u, a, b) => { const k = clamp((u - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
// A smooth path through evenly spaced points (Catmull-Rom): it passes through each without stopping on it.
const curve = (pts, u) => {
  const m = pts.length - 1, x = clamp(u, 0, 1) * m, i = Math.min(m - 1, Math.floor(x)), k = x - i;
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(m, i + 2)];
  return p1 + 0.5 * k * (p2 - p0 + k * (2 * p0 - 5 * p1 + 4 * p2 - p3 + k * (3 * (p1 - p2) + p3 - p0)));
};

// f0: pitch. tract: how long the throat is (longer is darker). breath: how airy. rough: how much the false folds
// rattle, at `growl` pulses a second. edge: how hard the voice is pushed. chaos: how readily it breaks under strain.
export const THROATS = {
  wolf: { f0: 165, tract: 1.0, breath: 0.3, rough: 0.55, growl: 31, edge: 0.7, chaos: 0.45 },
  badger: { f0: 104, tract: 1.22, breath: 0.28, rough: 0.7, growl: 24, edge: 0.8, chaos: 0.45 },
  hare: { f0: 520, tract: 0.56, breath: 0.4, rough: 0.05, growl: 50, edge: 0.45, chaos: 0.6 },
  fox: { f0: 370, tract: 0.72, breath: 0.35, rough: 0.2, growl: 44, edge: 0.6, chaos: 0.6 },
  mole: { f0: 205, tract: 0.92, breath: 0.55, rough: 0.3, growl: 22, edge: 0.45, chaos: 0.4 },
  beaver: { f0: 265, tract: 0.84, breath: 0.45, rough: 0.22, growl: 30, edge: 0.5, chaos: 0.5 },
};

// Each call: seconds; pitch, first and second resonance over time; loudness over time; and where in it the voice
// breaks (chaos), splits (sub), growls, and runs out into creak (fry).
export const CALLS = {
  // An effort grunt, pushed out on a swing.
  attack: { d: 0.24, pitch: [0.9, 1.28, 1.1, 0.8], F1: [520, 640, 480], F2: [1250, 1150, 1000],
    loud: (u) => Math.min(1, u * 14) * (1 - u) ** 0.9, chaos: (u) => 0.7 * bell(u, 0.35, 0.3), sub: () => 0.6, growl: () => 1, fry: (u) => 0.5 * ramp(u, 0.7, 1) },
  // A yelp: it cracks at the top, then rings out and falls.
  hurt: { d: 0.32, pitch: [1.5, 1.95, 1.6, 1.1], F1: [760, 820, 520], F2: [1600, 1500, 1200],
    loud: (u) => Math.min(1, u * 18) * (1 - u) ** 0.8, chaos: (u) => bell(u, 0.12, 0.12), sub: (u) => 0.4 * bell(u, 0.15, 0.2), growl: () => 0.3, fry: (u) => 0.4 * ramp(u, 0.75, 1) },
  // A long falling cry that breaks at the start and runs down into creak.
  die: { d: 0.95, pitch: [1.5, 1.75, 1.3, 0.95, 0.6], F1: [720, 760, 560, 420], F2: [1500, 1350, 1100, 900],
    loud: (u) => Math.min(1, u * 20) * (1 - u) ** 0.7, chaos: (u) => 0.8 * bell(u, 0.1, 0.1) + 0.3 * bell(u, 0.55, 0.15), sub: (u) => 0.3 + 0.4 * ramp(u, 0.5, 0.9), growl: () => 0.6, fry: (u) => ramp(u, 0.62, 0.95) },
  // A battle cry: it rises, roughens at its height and holds there.
  cry: { d: 0.62, pitch: [0.95, 1.3, 1.45, 1.35, 1.05], F1: [460, 760, 800, 620], F2: [1050, 1350, 1450, 1150],
    loud: (u) => Math.min(1, u * 8) * Math.min(1, (1 - u) * 3.2), chaos: (u) => 0.35 * bell(u, 0.55, 0.2), sub: (u) => 0.8 * bell(u, 0.55, 0.25), growl: (u) => 0.8 * bell(u, 0.5, 0.35), fry: (u) => 0.3 * ramp(u, 0.85, 1), vib: 0.012 },
};

// A low-pass for coming down from the doubled rate: a windowed sinc, cut at 14.7 kHz.
const DOWN = (() => { const N = 63, c = 14700 / FS, h = new Float64Array(N); let sum = 0;
  for (let k = 0; k < N; k++) { const x = k - (N - 1) / 2, w = 0.42 - 0.5 * Math.cos((TAU * k) / (N - 1)) + 0.08 * Math.cos((2 * TAU * k) / (N - 1)); h[k] = (x === 0 ? 2 * c : Math.sin(TAU * c * x) / (Math.PI * x)) * w; sum += h[k]; }
  for (let k = 0; k < N; k++) h[k] /= sum; return h; })();

// One voice into sound s (a Sound from synth.js), starting t seconds in. wild scales how much it strains and breathes.
export function throat(s, T, { t = 0, d, pitch, F1, F2, loud, chaos = () => 0, sub = () => 0, growl = () => 0, fry = () => 0, v = 1, vib = 0, vibHz = 5.5, wild = 1, tail = 0.08 }) {
  const r = s.r, nrm = () => (r() + r() + r() + r() - 2) * 1.732;
  const n = Math.round((d + tail) * FS), nv = Math.round(d * FS), y = new Float32Array(n);
  // Slow wanderers (each a pull back to zero plus a random push): pitch drift, the vibrato's own rate, each resonance.
  const ou = (x, theta, sd) => x - theta * x * DT + sd * Math.sqrt(2 * theta * DT) * nrm();
  let drift = 0, vrate = 0, wob = [0, 0, 0, 0, 0, 0, 0];
  const res = Array.from({ length: 7 }, () => ({ a: 0, b: 0, c: 0, g: 0, x1: 0, x2: 0, y1: 0, y2: 0 }));
  const dF = 1000 / T.tract, strain = s.around(1, 0.06), lpitch = pitch.map(Math.log2); // pitch moves in octaves
  // The glottis: where in its cycle, and the cycle's own pitch, loudness and shape.
  let ph = 1, inc = 0, amp = 0, oq = 0.6, ta = 0.0008, cyc = 0, closedAt = 0, gph = 1, ginc = 0, gamp = 0, vph = 0;
  let u = 0, e = 0, eff = 0, chaosK = 0, subK = 0, growlK = 0, fryK = 0, breathK = 0, f0 = T.f0;
  for (let i = 0; i < n; i++) {
    if (i % BLOCK === 0) {
      u = Math.min(1, i / nv); const ts = i / FS, past = i >= nv;
      e = past ? 0 : loud(u); eff = e * (0.5 + 0.5 * T.edge);
      chaosK = clamp(chaos(u) * T.chaos * wild * (0.5 + 0.5 * e), 0, 1);
      subK = clamp(sub(u) * (0.3 + T.rough) * wild, 0, 1); growlK = growl(u) * T.rough; fryK = fry(u);
      breathK = T.breath * (0.35 + 0.65 * (1 - eff)) * (0.8 + 0.4 * wild) + 0.6 * Math.exp(-ts / 0.02) + 0.5 * ramp(u, 0.85, 1);
      drift = ou(drift, 6, 0.015 * (1 + chaosK)); vrate = ou(vrate, 3, 0.15);
      const scoop = 1 - 0.12 * Math.exp(-ts / 0.015), wv = vib * Math.min(1, u * 2) * Math.sin(TAU * vph);
      vph += vibHz * (1 + vrate) * DT;
      f0 = T.f0 * strain * 2 ** curve(lpitch, u) * scoop * (1 + drift + wv) * (1 - 0.55 * fryK);
      // The resonances: the first two follow the call (and the jaw: louder opens it), the rest come from the throat's
      // length. Wider when breathy, and each wobbles a little as the mouth moves.
      const jaw = 0.85 + 0.3 * e, fs = [curve(F1, u) * jaw / T.tract, curve(F2, u) / T.tract];
      for (let k = 2; k < 7; k++) fs.push((k + 0.5) * dF);
      for (let k = 0; k < 7; k++) {
        wob[k] = ou(wob[k], 10, 0.025);
        let f = fs[k] * (1 + wob[k]); if (k) f = Math.max(f, fs[k - 1] + 150);
        f = Math.min(f, FS * 0.2); fs[k] = f;
        const bw = (50 + 0.06 * f) * (k === 0 ? 1 + 1.5 * breathK : 1), R = res[k], q = Math.exp((-Math.PI * bw) / FS);
        R.c = -q * q; R.b = 2 * q * Math.cos((TAU * f) / FS);
        // The first three in series shape the vowel; the higher ones sit beside them and carry the brightness and the
        // breath, more of both the harder the call.
        if (k < 3) R.a = 1 - R.b - R.c; else { R.a = 1 - q; R.g = HI * (0.3 + 0.7 * eff) * (1 + 0.4 * breathK) * 0.7 ** (k - 3); }
      }
    }
    // A new puff: its period and loudness stray from the last; under strain every other one differs (a subharmonic)
    // or they lose their rhythm altogether (chaos); running out of breath, they slow and stumble (creak).
    ph += inc;
    if (ph >= 1) {
      ph -= 1; cyc++;
      const odd = cyc & 1, jit = nrm() * (0.006 + 0.12 * chaosK + 0.08 * fryK);
      const split = odd ? 1 + 0.07 * subK : 1 - 0.07 * subK, stumble = r() < 0.25 * fryK ? 1.5 + r() : 1;
      inc = (f0 * split * (1 + jit)) / stumble / FS;
      amp = (0.55 + 0.45 * eff) * Math.max(0.1, 1 + nrm() * (0.04 + 0.3 * chaosK + 0.3 * fryK)) * (odd ? 1 - 0.55 * subK : 1);
      oq = clamp(0.78 - 0.3 * eff - 0.25 * fryK + 0.1 * breathK, 0.3, 0.85);
      ta = Math.max(0.00012, 0.0011 - 0.0009 * eff);
      closedAt = -1;
    }
    let g = 0, open = 0;
    if (ph < oq) { const x = ph / oq; g = 2 * x - 3 * x * x; open = Math.sin(Math.PI * x); }
    else { if (closedAt < 0) closedAt = i; g = -Math.exp(-(i - closedAt) / (ta * FS)); }
    // The false folds: an uneven rattle that chops the voice into pulses and adds a hiss of its own.
    gph += ginc;
    if (gph >= 1) { gph -= 1; ginc = (T.growl * Math.max(0.4, 1 + 0.28 * nrm())) / FS; gamp = 0.55 + 0.45 * r(); }
    const gpulse = gph < 0.55 ? Math.sin((Math.PI * gph) / 0.55) * gamp : 0, rattle = 1 - Math.min(0.9, growlK * 0.85) * (1 - gpulse);
    const hiss = nrm(), voice = g * amp * rattle;
    const air = hiss * (AIR * breathK * (0.35 + 0.65 * open) + 0.08 * chaosK + 0.05 * growlK * gpulse);
    const tailAir = i >= nv ? 0.05 * T.breath * Math.exp(-(i - nv) / (0.03 * FS)) * hiss : 0;
    let x = (voice + air) * e + tailAir;
    const src = x;
    for (let k = 0; k < 3; k++) { const R = res[k], o = R.a * x + R.b * R.y1 + R.c * R.y2; R.y2 = R.y1; R.y1 = o; x = o; }
    for (let k = 3; k < 7; k++) { const R = res[k], o = R.a * (src - R.x2) + R.b * R.y1 + R.c * R.y2; R.x2 = R.x1; R.x1 = src; R.y2 = R.y1; R.y1 = o; x += o * R.g; }
    y[i] = x;
  }
  // Down to the game's rate, into the sound.
  const i0 = Math.round(t * SR), N = DOWN.length, m = Math.floor(n / OS);
  for (let j = 0; j < m; j++) {
    let acc = 0; const c = j * OS;
    for (let k = 0; k < N; k++) { const q = c - k + (N >> 1); if (q >= 0 && q < n) acc += y[q] * DOWN[k]; }
    const o = i0 + j; if (o >= 0 && o < s.n) s.b[o] += acc * v;
  }
  return s;
}

// One take of a creature's call.
export function creature(s, sp, kind, { wild = 1 } = {}) {
  const T = THROATS[sp], C = CALLS[kind];
  throat(s, { ...T, tract: s.around(T.tract, 0.04) }, { ...C, d: s.around(C.d, 0.08), F1: C.F1.map((x) => s.around(x, 0.06)), F2: C.F2.map((x) => s.around(x, 0.06)), wild });
  return s.hp(70);
}

// A wolf's howl: up, held with the throat opening, and falling away into the trees; a second voice just off it.
export function howl(s, { wild = 1 } = {}) {
  const T = { ...THROATS.wolf, f0: 300, tract: 1.05, rough: 0.04, breath: 0.18, edge: 0.3, chaos: 0.25 };
  const call = { pitch: [0.72, 1.12, 1.62, 1.7, 1.68, 1.55, 1.1], F1: [380, 480, 600, 620, 560, 420], F2: [760, 900, 1080, 1080, 960, 780],
    loud: (u) => Math.min(1, u * 6) * Math.min(1, (1 - u) * 2.6), chaos: (u) => 0.5 * bell(u, 0.06, 0.06) + 0.4 * bell(u, 0.92, 0.08), sub: (u) => 0.3 * bell(u, 0.95, 0.08), fry: () => 0, wild, tail: 0.2 };
  throat(s, T, { ...call, d: 1.75, v: 0.9, vib: 0.018 });
  throat(s, { ...T, f0: 303 }, { ...call, t: 0.05, d: 1.7, v: 0.4, vib: 0.022, vibHz: 5 });
  return s.echo([[0.19, 0.24, 1600], [0.41, 0.2, 1100], [0.72, 0.13, 800], [1.06, 0.08, 600]]);
}
