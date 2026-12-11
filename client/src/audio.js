// Every sound is synthesised, most made ready as the game loads (synth.js, in a worker) and played from memory, with
// the live versions below standing in for any that aren't there yet. Some are then replaced by recorded takes
// (sound-files.js), which come in a little later.
// Mix: each sound -> (distance muffling) -> stereo pan -> effects bus -> master, with a little sent to a
// generated reverb so the forest has some air. Ambience (wind, birds) and menu music have their own levels.
let meterNode = null, muffleNode = null;
import { SR, LEVEL } from './sound-levels.js';
let ctx = null, master = null, sfx = null, amb = null, bedBus = null, mus = null, verb = null, noiseBuf = null;
const vol = { master: 0.7, music: 0.5 };

// Couch play: only one panel on a shared screen makes sound (the others would play every noise again). A quiet one
// makes none until it's told otherwise.
let quiet = false;
export function setQuiet(on) {
  quiet = !!on;
  if (quiet && ctx && ctx.state === 'running') ctx.suspend();
}
export function initAudio() {
  if (quiet) return;
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = vol.master;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4;
  // A filter on everything, opened wide normally and closed down while knocked out.
  muffleNode = ctx.createBiquadFilter(); muffleNode.type = 'lowpass'; muffleNode.frequency.value = 20000;
  master.connect(muffleNode); muffleNode.connect(comp); comp.connect(ctx.destination);
  meterNode = ctx.createAnalyser(); meterNode.fftSize = 2048; comp.connect(meterNode);
  // A little more air and a little less rumble, which is how it carries on small speakers.
  sfx = ctx.createGain();
  const hi = ctx.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 2600; hi.gain.value = 3;
  const lo = ctx.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 105; lo.gain.value = -2;
  sfx.connect(hi); hi.connect(lo); lo.connect(master);
  amb = ctx.createGain(); amb.gain.value = 0.55; amb.connect(master);
  // The beds (wind, rain, the river, the evening's insects) never stop, so they're shaped to leave room for what you
  // play by: nothing under 130 Hz, where feet and blows thump, and a broad dip round 3.5 kHz, where footsteps, a coat
  // of mail and a swing far off are heard and the ear is keenest. (Birds and the odd call go round it: they come and go.)
  bedBus = ctx.createBiquadFilter(); bedBus.type = 'highpass'; bedBus.frequency.value = 130; bedBus.Q.value = -3; // (in dB for this kind: a plain slope)
  const pocket = ctx.createBiquadFilter(); pocket.type = 'peaking'; pocket.frequency.value = 3500; pocket.Q.value = 0.7; pocket.gain.value = -4.5;
  bedBus.connect(pocket); pocket.connect(amb);
  mus = ctx.createGain(); mus.gain.value = vol.music * 0.5; mus.connect(master);
  // Reverb: a convolver fed with decaying noise.
  verb = ctx.createConvolver();
  // The woods: a moment's quiet, a scatter of first returns off trunks and walls, then a tail that dulls as it fades.
  const rate = ctx.sampleRate, len = Math.round(rate * 1.7), ir = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch); let y = 0;
    for (let i = Math.round(rate * 0.022); i < len; i++) { const u = i / len, k = 0.5 - 0.44 * Math.min(1, u * 2.2); y += ((Math.random() * 2 - 1) - y) * k; d[i] = y * Math.pow(1 - u, 3.4) * (0.5 + 0.5 * Math.min(1, u * 14)) * 1.7; }
    for (let i = 0; i < 14; i++) { const t = 0.011 + 0.16 * Math.pow(Math.random(), 1.4), at = Math.round(t * rate), g = (0.75 - t * 3.2) * (Math.random() < 0.5 ? -1 : 1); for (let j = 0; j < 24; j++) d[at + j] += g * (1 - j / 24) * 0.5; }
  }
  verb.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.22;
  verb.connect(wet); wet.connect(master);
  // Under rock: a stone echo, close and hard at first, then a long hollow ring. Fed from every sound, but only as
  // loud as you are deep in a cave.
  {
    const cl = Math.round(rate * 2.4), cir = ctx.createBuffer(2, cl, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = cir.getChannelData(ch); let y = 0;
      for (let i = Math.round(rate * 0.008); i < cl; i++) { const u = i / cl; y += ((Math.random() * 2 - 1) - y) * (0.35 - 0.25 * u); d[i] = y * Math.pow(1 - u, 2.2) * 1.4; }
      for (let i = 0; i < 22; i++) { const t = 0.012 + 0.09 * Math.random(), at = Math.round(t * rate), g = (0.9 - t * 5) * (Math.random() < 0.5 ? -1 : 1); for (let j = 0; j < 30; j++) d[at + j] += g * (1 - j / 30) * 0.6; }
    }
    caveVerb = ctx.createConvolver(); caveVerb.buffer = cir;
    caveSend = ctx.createGain(); caveSend.gain.value = 0;
    sfx.connect(caveSend); caveSend.connect(caveVerb); caveVerb.connect(master);
  }
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export function setVolume(v) { vol.master = v; if (master) master.gain.value = v; }
export function setMusicVolume(v) { vol.music = v; if (mus) mus.gain.value = v * 0.5; }

// Listener for positional sounds.
const L = { x: 0, y: 0, z: 0, yaw: 0 };
export function setListener(x, y, z, yaw) { L.x = x; L.y = y; L.z = z; L.yaw = yaw; }
export function listenerDistance(x, y, z) { return Math.hypot(x - L.x, y - L.y, z - L.z); }
// Something solid between you and a sound (a wall, the hill) muffles it: set by the game with the world.
let occluder = null;
export function setOccluder(fn) { occluder = fn; }

function out(pos, gain = 1, dest = sfx, space = 0.25) {
  const g = ctx.createGain();
  let vol = gain, last = g;
  if (pos) {
    const dx = pos[0] - L.x, dz = pos[2] - L.z, d = Math.hypot(dx, pos[1] - L.y, dz);
    if (d > 80) return null;
    vol *= 1 / (1 + d * 0.085);
    // Far sounds lose their top end, like they do outdoors; a wall in the way takes far more.
    const occ = occluder && d > 2 && d < 60 ? occluder(L, pos, d) : 0;
    let lpf = d > 6 ? Math.max(900, 16000 / (1 + (d - 6) * 0.12)) : 0;
    if (occ) { lpf = Math.min(lpf || 20000, 750); vol *= 0.6; space *= 1.6; }
    if (lpf) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.value = lpf;
      last.connect(lp); last = lp;
    }
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw);
      p.pan.value = Math.max(-1, Math.min(1, ((dx * rx + dz * rz) / Math.max(1, d)) * 0.9));
      last.connect(p); last = p;
    }
    space *= 1 + Math.min(1.5, d / 25); // distant things are mostly echo
  }
  g.gain.value = vol;
  last.connect(dest);
  if (verb && space > 0) { const s = ctx.createGain(); s.gain.value = space; last.connect(s); s.connect(verb); }
  return g;
}

function noise(dest, t, dur, f0, f1, q = 1, type = 'bandpass', vol = 1, attack = null) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + (attack ?? Math.min(0.02, dur / 4))); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest);
  // (The noise is 2 s long: anything longer, like thunder, loops it rather than running out partway.)
  if (dur > 1.9) src.loop = true;
  src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
}

function tone(dest, t, dur, f0, f1, type = 'sine', vol = 1, attack = 0.005) {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest);
  o.start(t); o.stop(t + dur + 0.05);
}

// A plucked string (lute, bowstring): a few harmonics that die away, higher ones faster, plus the
// click of the pluck. Built from plain oscillators, so it can never run away the way a feedback
// loop can.
function pluck(dest, t, freq, dur = 1.2, vol = 0.4, bright = 3000) {
  const g = ctx.createGain(); g.gain.value = vol; g.connect(dest);
  const harm = [[1, 1, 1], [2, 0.5, 0.6], [3, 0.28, 0.4], [4, 0.14, 0.28]];
  for (const [h, a, life] of harm) {
    const f = freq * h;
    if (f > bright * 1.6) continue;
    const o = ctx.createOscillator(); o.type = h === 1 ? 'triangle' : 'sine'; o.frequency.value = f;
    const e = ctx.createGain();
    e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(a, t + 0.004); e.gain.exponentialRampToValueAtTime(0.0001, t + dur * life);
    o.connect(e); e.connect(g); o.start(t); o.stop(t + dur * life + 0.05);
  }
  noise(g, t, 0.025, Math.min(bright, freq * 3), freq * 2, 2, 'bandpass', 0.25, 0.002);
}

// r: a small random pitch factor so repeats never sound identical.
const SOUNDS = {
  swing(d, t, r) { noise(d, t, 0.22, 900 * r, 2800 * r, 1.4, 'bandpass', 0.5); },
  swingLight(d, t, r) { noise(d, t, 0.13, 1800 * r, 4200 * r, 1.6, 'bandpass', 0.4); },
  heavySwing(d, t, r) { noise(d, t, 0.38, 300 * r, 1100 * r, 1.0, 'bandpass', 0.7, 0.08); tone(d, t, 0.3, 70 * r, 50, 'sine', 0.15, 0.06); },
  pickSwing(d, t, r) { noise(d, t, 0.25, 600 * r, 1900 * r, 1.2, 'bandpass', 0.8); },
  hit(d, t, r) { tone(d, t, 0.16, 170 * r, 60, 'sine', 0.9); noise(d, t, 0.09, 1300 * r, 400, 0.8, 'lowpass', 0.55); noise(d, t + 0.01, 0.12, 2500, 1200, 2, 'bandpass', 0.18); },
  hitHeavy(d, t, r) { tone(d, t, 0.28, 110 * r, 40, 'sine', 1); noise(d, t, 0.18, 900 * r, 200, 0.7, 'lowpass', 0.8); for (let i = 0; i < 3; i++) noise(d, t + 0.02 + i * 0.03, 0.05, 2200, 800, 3, 'bandpass', 0.2); },
  hitArrow(d, t, r) { tone(d, t, 0.1, 240 * r, 110, 'triangle', 0.5); noise(d, t, 0.06, 2600 * r, 900, 2, 'bandpass', 0.35); },
  hurt(d, t, r) { tone(d, t, 0.24, 130 * r, 52, 'triangle', 0.9); noise(d, t, 0.14, 800, 200, 0.8, 'lowpass', 0.6); },
  clang(d, t, r) { for (const [f, v] of [[1240, 0.3], [1873, 0.18], [2791, 0.12], [3420, 0.06]]) tone(d, t, 0.6, f * r, f * r * 0.985, 'sine', v); noise(d, t, 0.05, 5000, 2500, 1, 'highpass', 0.35); },
  knock(d, t, r) { tone(d, t, 0.12, 230 * r, 120, 'triangle', 0.7); noise(d, t, 0.08, 1900 * r, 600, 2, 'bandpass', 0.5); },
  stoneHit(d, t, r) { noise(d, t, 0.06, 4200 * r, 2500, 3, 'bandpass', 0.6); tone(d, t, 0.05, 900 * r, 700, 'square', 0.12); },
  strawHit(d, t, r) { noise(d, t, 0.25, 3200 * r, 1500, 0.7, 'highpass', 0.35, 0.03); },
  crack(d, t, r) {
    for (let i = 0; i < 4; i++) noise(d, t + i * 0.035 + Math.random() * 0.02, 0.09, (2400 - i * 300) * r, 500, 2, 'bandpass', 0.6);
    tone(d, t, 0.32, 110 * r, 48, 'triangle', 0.6);
    // Pieces tumbling down after the break.
    for (let i = 0; i < 6; i++) { const k = t + 0.18 + Math.random() * 0.6; noise(d, k, 0.05, 1200 + Math.random() * 1500, 500, 3, 'bandpass', 0.12 + Math.random() * 0.1); tone(d, k, 0.06, 180 + Math.random() * 120, 100, 'triangle', 0.1); }
  },
  crumble(d, t) { noise(d, t, 0.8, 1600, 300, 0.8, 'lowpass', 0.7, 0.03); for (let i = 0; i < 8; i++) noise(d, t + Math.random() * 0.7, 0.04, 3500, 2000, 4, 'bandpass', 0.18); },
  rustleBreak(d, t) { noise(d, t, 0.6, 4000, 1200, 0.6, 'highpass', 0.5, 0.05); noise(d, t + 0.1, 0.5, 2500, 800, 0.7, 'bandpass', 0.3, 0.05); },
  twang(d, t, r) { pluck(d, t, 92 * r, 0.5, 0.55, 2200); noise(d, t, 0.14, 3200, 1400, 3, 'bandpass', 0.25); },
  xbow(d, t, r) { pluck(d, t, 70 * r, 0.3, 0.5, 1800); tone(d, t, 0.1, 260 * r, 120, 'triangle', 0.6); noise(d, t, 0.12, 3000, 1200, 2, 'bandpass', 0.35); },
  crank(d, t, r) { for (let i = 0; i < 4; i++) tone(d, t + i * 0.07, 0.03, 2000 * r, 1500, 'triangle', 0.15); tone(d, t + 0.37, 0.05, 1300 * r, 900, 'triangle', 0.25); },
  sticksIn(d, t, r) { for (let i = 0; i < 4; i++) tone(d, t + i * 0.015, 0.06, 420 * r, 200, 'triangle', 0.3); },
  barricade(d, t, r) { tone(d, t, 0.25, 130 * r, 50, 'sine', 0.9); noise(d, t, 0.5, 2500, 900, 1, 'bandpass', 0.4); },
  // Timber under strain: a low sawtooth growl through a woody resonance, wavering in pitch.
  groan(d, t, r) {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(46 * r, t); o.frequency.linearRampToValueAtTime(64 * r, t + 0.3); o.frequency.linearRampToValueAtTime(41 * r, t + 0.85);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 360 * r; f.Q.value = 3.5;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.8, t + 0.18); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(f); f.connect(g); g.connect(d); o.start(t); o.stop(t + 0.95);
    for (let i = 0; i < 3; i++) noise(d, t + 0.1 + i * 0.18 + Math.random() * 0.05, 0.05, 1600 * r, 900, 4, 'bandpass', 0.1);
  },
  // Something going into the river: the slap on the surface, the gulp of water closing over it, spray falling back.
  splash(d, t, r) {
    noise(d, t, 0.09, 2600 * r, 900, 0.9, 'bandpass', 0.55, 0.003);
    tone(d, t + 0.02, 0.22, 420 * r, 130, 'sine', 0.35, 0.004);
    noise(d, t + 0.03, 0.55, 1800 * r, 600, 0.6, 'lowpass', 0.35, 0.02);
    for (let i = 0; i < 9; i++) { const k = t + 0.12 + Math.random() * 0.55; noise(d, k, 0.05, 3000 + Math.random() * 3000, 1500, 2.5, 'bandpass', 0.06 + Math.random() * 0.07); }
  },
  // A fish, or a frog, plopping in somewhere along the bank.
  plop(d, t, r) { tone(d, t, 0.09, 900 * r, 380, 'sine', 0.3, 0.002); noise(d, t, 0.05, 1500 * r, 700, 2, 'bandpass', 0.08); },
  thump(d, t, r) { tone(d, t, 0.24, 92 * r, 42, 'sine', 0.75); noise(d, t, 0.2, 650 * r, 140, 0.8, 'lowpass', 0.5); noise(d, t + 0.01, 0.05, 1700 * r, 900, 3, 'bandpass', 0.12); },
  collapse(d, t) {
    noise(d, t, 1.5, 700, 70, 0.7, 'lowpass', 0.55, 0.1); tone(d, t, 0.9, 52, 33, 'sine', 0.45, 0.06);
    for (let i = 0; i < 12; i++) { const k = t + 0.08 + Math.random() * 1.2; noise(d, k, 0.06, 900 + Math.random() * 1600, 450, 3, 'bandpass', 0.1 + Math.random() * 0.12); tone(d, k, 0.07, 140 + Math.random() * 160, 90, 'triangle', 0.08); }
  },
  // A pine bending in a gust: a slow stick-slip creak (a click train ringing through a woody resonance).
  pineCreak(d, t, r) {
    for (const [fr, bp, v, dl] of [[11, 620, 0.5, 0], [17, 930, 0.28, 0.25]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(fr * r, t + dl); o.frequency.linearRampToValueAtTime(fr * 1.9 * r, t + dl + 0.55); o.frequency.linearRampToValueAtTime(fr * 1.2 * r, t + dl + 1.1);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = bp * r; f.Q.value = 6;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + dl); g.gain.exponentialRampToValueAtTime(v, t + dl + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dl + 1.15);
      o.connect(f); f.connect(g); g.connect(d); o.start(t + dl); o.stop(t + dl + 1.2);
    }
  },
  // A banner snapping in the wind.
  flap(d, t, r) { for (let i = 0; i < 3; i++) noise(d, t + i * 0.07 + Math.random() * 0.03, 0.05, 1400 * r, 700, 1.2, 'bandpass', 0.2 - i * 0.05, 0.003); },
  // The gate coming down: a cracked bell struck twice.
  alarm(d, t, r) { for (const k of [0, 0.34]) for (const [f, v] of [[392, 0.34], [524, 0.2], [941, 0.12], [1310, 0.06]]) tone(d, t + k, 0.9, f * r, f * r * 0.99, 'sine', v); noise(d, t, 0.04, 3000, 1500, 2, 'bandpass', 0.2); },
  // A mallet on timber: a hollow wooden knock with a bright tap on top.
  hammer(d, t, r) { tone(d, t, 0.1, 330 * r, 190, 'triangle', 0.5); tone(d, t, 0.05, 780 * r, 560, 'sine', 0.2); noise(d, t, 0.04, 2600 * r, 1200, 3, 'bandpass', 0.35, 0.002); },
  // A timber driven home.
  raised(d, t, r) { tone(d, t, 0.26, 150 * r, 72, 'triangle', 0.7); noise(d, t, 0.14, 900 * r, 260, 1, 'lowpass', 0.5); for (let i = 0; i < 2; i++) noise(d, t + 0.05 + i * 0.07, 0.04, 2200, 1200, 3, 'bandpass', 0.14); },
  // A taut ribbon parting: a sharp snap, then cloth whipping back.
  ribbon(d, t, r) { noise(d, t, 0.05, 5200 * r, 1800, 1.2, 'bandpass', 0.8, 0.002); pluck(d, t, 210 * r, 0.22, 0.3, 2600); noise(d, t + 0.03, 0.2, 1500 * r, 3800, 1.5, 'bandpass', 0.35, 0.03); },
  // A log fire: a few sharp pops and a soft hiss.
  crackle(d, t, r) {
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) { const k = t + i * (0.03 + Math.random() * 0.08); noise(d, k, 0.018 + Math.random() * 0.02, (2200 + Math.random() * 2800) * r, 1500, 3, 'bandpass', 0.22 + Math.random() * 0.2, 0.001); }
    noise(d, t, 0.25, 900 * r, 500, 0.7, 'lowpass', 0.05, 0.05);
  },
  // Iron pauldrons and buckles clinking on a footfall.
  jingle(d, t, r) { tone(d, t, 0.09, 2900 * r, 2750 * r, 'sine', 0.07, 0.002); tone(d, t + 0.014, 0.06, 4150 * r, 4000 * r, 'sine', 0.045, 0.002); noise(d, t, 0.03, 6200, 5000, 4, 'bandpass', 0.05, 0.002); },
  // Thunder rolling down the valley: a crack (when it's close), then a long low rumble that swells and dies away.
  thunder(d, t, r) {
    const near = r > 1;
    if (near) { noise(d, t, 0.35, 2600, 500, 0.6, 'lowpass', 0.5, 0.004); for (let i = 0; i < 6; i++) noise(d, t + Math.random() * 0.25, 0.05, 1800 + Math.random() * 2000, 700, 2, 'bandpass', 0.18); }
    noise(d, t + (near ? 0.1 : 0), 3.2, 320, 45, 0.7, 'lowpass', 0.85, 0.35);
    tone(d, t + 0.2, 2.6, 46, 30, 'sine', 0.4, 0.4);
    for (let i = 0; i < 5; i++) noise(d, t + 0.4 + Math.random() * 2, 0.6 + Math.random() * 0.6, 260, 60, 0.8, 'lowpass', 0.25 + Math.random() * 0.2, 0.15);
  },
  cluck(d, t, r) { for (const [k, f] of [[0, 620], [0.09, 760], [0.2, 540]]) { tone(d, t + k, 0.06, f * r, f * 0.8 * r, 'square', 0.05, 0.004); noise(d, t + k, 0.05, 1500 * r, 1100 * r, 4, 'bandpass', 0.12, 0.004); } },
  croak(d, t, r) { for (const k of [0, 0.1, 0.19]) { tone(d, t + k, 0.07, 230 * r, 170 * r, 'square', 0.035, 0.006); noise(d, t + k, 0.06, 820 * r, 560 * r, 6, 'bandpass', 0.14, 0.006); } },
  quack(d, t, r) { for (const k of [0, 0.15]) { tone(d, t + k, 0.11, 360 * r, 250 * r, 'sawtooth', 0.09, 0.008); noise(d, t + k, 0.1, 1150 * r, 900 * r, 4, 'bandpass', 0.22, 0.008); } },
  squeak(d, t, r) { for (let i = 0; i < 5; i++) { const k = t + i * 0.06 + Math.random() * 0.05; tone(d, k, 0.035, (3600 + Math.random() * 1400) * r, 2900 * r, 'sine', 0.07, 0.002); } },
  creak(d, t, r) { tone(d, t, 0.5, 70 * r, 95 * r, 'sawtooth', 0.1, 0.2); noise(d, t, 0.5, 400 * r, 700 * r, 6, 'bandpass', 0.14, 0.2); },
  whiz(d, t, r) { noise(d, t, 0.3, 1200 * r, 5000 * r, 5, 'bandpass', 1.0, 0.15); },
  // An arrow sliding up out of the quiver, and its nock clicking onto the string.
  arrowOut(d, t, r) { noise(d, t, 0.16, 1500 * r, 3800 * r, 3, 'bandpass', 0.16, 0.05); tone(d, t + 0.12, 0.04, 900 * r * (1 + Math.random() * 0.2), 640, 'triangle', 0.08); },
  nock(d, t, r) { tone(d, t, 0.035, 1250 * r, 700, 'triangle', 0.12); noise(d, t, 0.03, 3400 * r, 1700, 3, 'bandpass', 0.14); tone(d, t + 0.02, 0.08, 190 * r, 150, 'triangle', 0.06); },
  // A guard giving way: a wooden crack with the ring of metal knocked aside.
  guardBreak(d, t, r) { noise(d, t, 0.09, 2400 * r, 500, 1, 'bandpass', 0.6); tone(d, t, 0.22, 210 * r, 70, 'triangle', 0.5); for (const [f, v] of [[920, 0.2], [1390, 0.14], [2210, 0.08]]) tone(d, t + 0.02, 0.45, f * r, f * r * 0.9, 'sine', v); noise(d, t + 0.1, 0.16, 900 * r, 250, 1, 'lowpass', 0.3); },
  // A boot to the belly.
  kickHit(d, t, r) { tone(d, t, 0.2, 150 * r, 52, 'sine', 0.8); noise(d, t, 0.12, 900 * r, 180, 0.8, 'lowpass', 0.55); noise(d, t + 0.02, 0.1, 380 * r, 160, 1, 'bandpass', 0.35); },
  // Hauled back onto your feet.
  gotUp(d, t, r) { noise(d, t, 0.22, 500 * r, 1500, 0.8, 'bandpass', 0.25); pluck(d, t + 0.08, 392, 0.4, 0.22, 5000); pluck(d, t + 0.17, 523, 0.5, 0.24, 5000); pluck(d, t + 0.26, 659, 0.7, 0.24, 5000); },
  // A body dragged over the ground.
  drag(d, t, r) { noise(d, t, 0.24, (420 + Math.random() * 160) * r, 180, 0.8, 'lowpass', 0.22, 0.07); },
  thunk(d, t, r) { tone(d, t, 0.09, 260 * r, 140, 'square', 0.25); noise(d, t, 0.05, 1500 * r, 700, 2, 'bandpass', 0.4); },
  boom(d, t) {
    noise(d, t, 1.6, 900, 50, 0.7, 'lowpass', 1); tone(d, t, 0.9, 72, 28, 'sine', 1);
    for (let i = 0; i < 10; i++) noise(d, t + 0.1 + Math.random() * 0.9, 0.06, 3000, 1500, 3, 'bandpass', 0.2);
    for (let i = 0; i < 6; i++) { const k = t + 0.5 + Math.random() * 1.1; noise(d, k, 0.06, 900 + Math.random() * 900, 400, 3, 'bandpass', 0.12); }
  },
  fuse(d, t) { noise(d, t, 0.28, 5000, 6500, 4, 'bandpass', 0.22); for (let i = 0; i < 3; i++) noise(d, t + Math.random() * 0.25, 0.02, 7000, 5000, 5, 'bandpass', 0.12); },
  howl(d, t) {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(330, t); o.frequency.exponentialRampToValueAtTime(620, t + 0.4); o.frequency.exponentialRampToValueAtTime(470, t + 1.4);
    const v = ctx.createOscillator(); v.frequency.value = 6; const vg = ctx.createGain(); vg.gain.value = 9; v.connect(vg); vg.connect(o.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.2;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    o.connect(f); f.connect(g); g.connect(d); o.start(t); v.start(t); o.stop(t + 1.6); v.stop(t + 1.6);
  },
  dash(d, t, r) { noise(d, t, 0.25, 600 * r, 3200 * r, 1, 'bandpass', 0.5); },
  charge(d, t) { noise(d, t, 1.0, 200, 120, 1, 'lowpass', 0.8); tone(d, t, 0.9, 90, 60, 'sawtooth', 0.12); for (let i = 0; i < 6; i++) noise(d, t + i * 0.16, 0.08, 300, 120, 1, 'lowpass', 0.4); },
  smoke(d, t) { noise(d, t, 1.1, 2400, 300, 0.5, 'lowpass', 0.7, 0.05); noise(d, t, 0.7, 6000, 3000, 0.7, 'highpass', 0.25, 0.02); },
  jump(d, t, r) { tone(d, t, 0.1, 300 * r, 520 * r, 'sine', 0.12); noise(d, t, 0.08, 600, 300, 1, 'lowpass', 0.12); },
  boing(d, t, r) { tone(d, t, 0.22, 260 * r, 700 * r, 'sine', 0.18); },
  land(d, t) { noise(d, t, 0.09, 420, 150, 1, 'lowpass', 0.45); },
  // A war drum for the end of a round: a deep skin hit with a slap on top.
  drum(d, t, r) { tone(d, t, 0.42, 98 * r, 52, 'sine', 0.85, 0.004); noise(d, t, 0.22, 320, 90, 0.8, 'lowpass', 0.45); noise(d, t, 0.04, 1000 * r, 700, 2, 'bandpass', 0.12, 0.002); },
  // Startled birds: a clatter of wingbeats and a couple of alarm calls.
  flutter(d, t) {
    for (let i = 0; i < 12; i++) noise(d, t + i * 0.045 + Math.random() * 0.02, 0.035, 1100 + Math.random() * 900, 600, 2, 'bandpass', 0.6);
    for (let i = 0; i < 3; i++) { const k = t + 0.05 + Math.random() * 0.4, f = 2800 + Math.random() * 900; tone(d, k, 0.09, f, f * 0.8, 'sine', 0.2, 0.01); }
  },
  stepWet(d, t, r) { noise(d, t, 0.09, (850 + Math.random() * 300) * r, 260, 1, 'lowpass', 0.24); noise(d, t + 0.015, 0.06, 2600 * r, 1500, 3, 'bandpass', 0.07); },
  step(d, t, r) { noise(d, t, 0.07, (650 + Math.random() * 300) * r, 240, 1, 'lowpass', 0.22); },
  stepWood(d, t, r) { tone(d, t, 0.05, 210 * r, 150, 'triangle', 0.18); noise(d, t, 0.05, 900, 400, 2, 'bandpass', 0.15); },
  knockout(d, t) { tone(d, t, 0.55, 520, 130, 'triangle', 0.32); tone(d, t + 0.08, 0.4, 780, 260, 'sine', 0.12); noise(d, t + 0.2, 0.3, 1800, 500, 0.7, 'lowpass', 0.3); },
  spawn(d, t) { for (const [i, f] of [392, 494, 587].entries()) pluck(d, t + i * 0.07, f, 0.6, 0.25, 4000); },
  ui(d, t) { tone(d, t, 0.07, 660, 880, 'triangle', 0.18); },
  hitmark(d, t) { tone(d, t, 0.05, 1350, 1150, 'square', 0.1); },
  headshot(d, t) { tone(d, t, 0.08, 1800, 1700, 'square', 0.1); tone(d, t + 0.05, 0.12, 2400, 2300, 'sine', 0.12); },
  heartbeat(d, t) { tone(d, t, 0.12, 62, 45, 'sine', 0.6); tone(d, t + 0.2, 0.14, 58, 42, 'sine', 0.45); },
  capTick(d, t, r) { pluck(d, t, 330 * r, 0.4, 0.22, 5000); },
  contested(d, t) { tone(d, t, 0.18, 520, 500, 'square', 0.2); tone(d, t + 0.2, 0.18, 440, 420, 'square', 0.2); },
  horn(d, t) {
    for (const [f, v] of [[196, 0.25], [294, 0.18], [392, 0.1]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(400, t); fl.frequency.linearRampToValueAtTime(1600, t + 0.3);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.12); g.gain.setValueAtTime(v, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.connect(fl); fl.connect(g); g.connect(d); o.start(t); o.stop(t + 1.5);
    }
  },
  cheer(d, t) { for (let i = 0; i < 3; i++) pluck(d, t + i * 0.12, 523 * [1, 1.25, 1.5][i], 0.8, 0.3, 5000); },
  lose(d, t) { for (const [i, f] of [440, 392, 349, 294].entries()) pluck(d, t + i * 0.18, f, 1.1, 0.28, 2500); },
  fanfare(d, t) {
    for (const [i, f] of [392, 494, 587, 784].entries()) pluck(d, t + i * 0.11, f, 1.4, 0.32, 5000);
    for (const f of [392, 587, 784]) pluck(d, t + 0.5, f, 2.2, 0.22, 5000);
    noise(d, t + 0.5, 0.25, 200, 90, 1, 'lowpass', 0.4);
  },
  countTick(d, t) { noise(d, t, 0.14, 220, 90, 1, 'lowpass', 0.6); tone(d, t, 0.12, 140, 90, 'sine', 0.4); },
  takedown(d, t) { pluck(d, t, 523, 0.5, 0.3, 6000); pluck(d, t + 0.08, 784, 0.7, 0.3, 6000); noise(d, t, 0.1, 300, 120, 1, 'lowpass', 0.4); },
  ready(d, t) { pluck(d, t, 784, 0.5, 0.18, 6000); pluck(d, t + 0.06, 1175, 0.6, 0.14, 6000); },
  join(d, t) { pluck(d, t, 587, 0.6, 0.25, 5000); pluck(d, t + 0.09, 784, 0.8, 0.25, 5000); },
};
const STEADY = new Set(['ui', 'horn', 'heartbeat', 'contested', 'spawn', 'cheer', 'hitmark', 'headshot', 'lose', 'fanfare', 'countTick', 'join', 'ready', 'takedown']);

// ---------- the ready-made sounds ----------
const bank = new Map(), lastTake = new Map();
let maker = null, playing = 0, finished = false;
// Start making them (on a phone, fewer takes of each).
export function makeSounds() {
  if (maker || typeof Worker === 'undefined' || typeof AudioBuffer === 'undefined') return;
  const build = document.querySelector('meta[name="pw-build"]');
  try {
    maker = new Worker('/synth.js' + (build ? '?v=' + build.content : ''));
    maker.onmessage = (e) => {
      const { name, take, data, done } = e.data;
      if (done) { maker.terminate(); finished = true; return; }
      try { const b = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: SR }); b.copyToChannel(data, 0); if (!bank.has(name)) bank.set(name, []); bank.get(name)[take] = b; } catch {}
    };
    maker.onerror = () => {};
    maker.postMessage({ takes: matchMedia('(pointer: coarse)').matches ? 2 : 6 });
  } catch {}
}
export const made = () => bank.size;
export const soundsMade = () => finished; // (every take of every sound)
// Which to use while the proper one isn't made yet, or has no live version.
const STAND_IN = { stepGrass: 'step', hitKnife: 'hit', hitPick: 'hit', tock: 'clang', ting: 'clang', chop: 'knock', knockHeavy: 'knock' };

// For the sound lab (soundlab.html): play these buffers in place of a sound's own takes, look at the takes, reach the context.
const override = new Map();
export function setOverride(name, bufs) {
  if (bufs && bufs.length) override.set(name, bufs); else override.delete(name);
  if (BED[name]) refreshBed(name);
}
export const takesOf = (name) => bank.get(name) || [];
export const audioContext = () => ctx;

function take(name) {
  const l = override.get(name) || bank.get(name);
  if (!l) return null;
  let i = Math.floor(Math.random() * l.length);
  if (l.length > 1 && i === lastTake.get(name)) i = (i + 1) % l.length; // never the same one twice running
  lastTake.set(name, i);
  return l[i] || l.find(Boolean) || null;
}
// One ready-made sound. (Past a point in a big melee, the faint ones are left out.)
function sample(buf, dest, t, rate, vol) {
  const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
  const g = ctx.createGain(); g.gain.value = vol; src.connect(g); g.connect(dest);
  playing++; src.onended = () => { playing--; };
  src.start(t);
  return src;
}

export function play(name, pos = null, gain = 1, rate = null) {
  if (!ctx || ctx.state !== 'running') return;
  const buf = take(name), fn = SOUNDS[name] || SOUNDS[STAND_IN[name]];
  if (!buf && !fn) return;
  if (pos && playing > 40) { const d = Math.hypot(pos[0] - L.x, pos[1] - L.y, pos[2] - L.z); if (d > 14 || playing > 70) return; }
  const steady = STEADY.has(name), d = out(pos, gain, sfx, steady ? 0.08 : WET[name] ?? 0.25);
  if (!d) return;
  const t = ctx.currentTime + 0.005, r = rate ?? 1;
  if (buf) sample(buf, d, t, r * (steady ? 1 : 0.97 + Math.random() * 0.06), LEVEL[name] ?? 0.5);
  else fn(d, t, rate ?? (steady ? 1 : 0.94 + Math.random() * 0.12));
  if (DUCK[name] && gain > 0.6) duck(DUCK[name], pos);
}
// How much room there is round a sound, where that isn't the usual: big things fill the valley, small ones stay close.
const WET = { thunder: 0.8, boom: 0.7, collapse: 0.5, howl: 0.6, horn: 0.5, alarm: 0.5, drum: 0.4, knockHeavy: 0.35, crack: 0.35, step: 0.08, stepGrass: 0.08, stepWood: 0.14, stepWet: 0.08, jingle: 0.1, land: 0.12, nock: 0.1, arrowOut: 0.1, creak: 0.12, drag: 0.06, crackle: 0.1 };
// A great noise leaves the birds and the wind, for a moment, unheard.
const DUCK = { thunder: 0.6, boom: 0.25, collapse: 0.45, horn: 0.5, fanfare: 0.4 };
// (And one for a moment that should have the air to itself, like the blow that puts someone on the ground.)
export function hush(to = 0.5) { if (ctx && ctx.state === 'running') duck(to, null); }
function duck(to, pos) {
  const near = pos ? Math.max(0, 1 - Math.hypot(pos[0] - L.x, pos[1] - L.y, pos[2] - L.z) / 45) : 1, t = ctx.currentTime;
  if (near < 0.1) return;
  amb.gain.cancelScheduledValues(t); amb.gain.setTargetAtTime(0.55 * (1 - (1 - to) * near), t, 0.04); amb.gain.setTargetAtTime(0.55, t + 0.5, 0.7);
}

// ---------- the beds: wind, rain, the river, the evening's insects ----------
// Each is filtered noise unless a recording stands in for it (a sound named for the bed: shipped, or picked in the sound
// lab). A recording is one seamless loop, played twice half a loop apart, one copy on each side, so a mono file comes
// out wide. Its file is brought to one loudness (lab-picks.js bedLoudness: an ear-weighted level of 0.025), and BED scales
// that to where the noise version sits, so swapping one in doesn't change the balance: each is the noise version's own
// ear-weighted level at a gain of 1 (white noise through the same filters) over 0.025. The insects have no noise version;
// theirs puts them about as loud as a calm wind.
const BED = { wind: 5.91, rain: 23.8, river: 9.68, evening: 4.8 };
export const BEDS = Object.keys(BED);
const bedBuf = (name) => override.get(name)?.[0] || null;
function bedLoop(buf, dest) {
  const t = ctx.currentTime, at = Math.random() * buf.duration, srcs = [];
  const one = (off, into, ch) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(into, 0, ch); s.start(t, off % buf.duration); srcs.push(s); };
  if (buf.numberOfChannels > 1) one(at, dest, 0);
  else { const m = ctx.createChannelMerger(2); one(at, m, 0); one(at + buf.duration / 2, m, 1); m.connect(dest); }
  return () => { for (const s of srcs) try { s.stop(); } catch {} };
}
// Fade a bed out and let it go.
function dropBed(n) {
  if (!n) return;
  const t = ctx.currentTime; n.g.gain.cancelScheduledValues(t); n.g.gain.setTargetAtTime(0, t, 0.4);
  setTimeout(n.stop, 2000);
}
// A bed's recording changed (picked in the lab, or the shipped ones arrived): if it's playing, cross over to the new one.
function refreshBed(name) {
  if (!ctx || !ambOn && name !== 'rain') return;
  if (name === 'wind' && windNodes) { dropBed(windNodes); startWind(false); }
  else if (name === 'rain' && rainNodes) { dropBed(rainNodes); rainNodes = null; setRain(true); }
  else if (name === 'river' && riverNodes) { dropBed(riverNodes); riverNodes = null; setRiver(riverK); }
  else if (name === 'evening') { dropBed(eveNodes); eveNodes = null; startEvening(); }
}

// ---------- ambience: wind through the pines, birds, the odd crow ----------
let ambOn = false, ambTimer = null, windNodes = null, ambMood = 0, gustK = 0, eveNodes = null;
// Evening (k > 0.5 or so): crickets instead of songbirds, and the insects' bed if there's a recording of one.
const eveLevel = () => 0.1 * BED.evening * Math.max(0, Math.min(1, (ambMood - 0.3) / 0.4));
export function setAmbienceMood(k) { ambMood = k; if (eveNodes) eveNodes.g.gain.setTargetAtTime(eveLevel(), ctx.currentTime, 1.5); }
function startEvening() {
  const buf = bedBuf('evening');
  if (!buf || !ambOn || eveNodes) return;
  const g = ctx.createGain(); g.gain.value = 0; g.connect(bedBus);
  eveNodes = { g, stop: bedLoop(buf, g) };
  g.gain.setTargetAtTime(eveLevel(), ctx.currentTime, 1);
}
// A gust (0..1) makes the wind louder and brighter, like it's rushing through the pines.
const windLevel = (k) => (0.06 + 0.11 * Math.min(1.3, k)) * (windNodes?.rec || 1);
export function setWindGust(k) {
  gustK = k;
  if (!ctx || !windNodes || ctx.currentTime < 3) return;
  const { g, f, rec } = windNodes, t = ctx.currentTime;
  g.gain.setTargetAtTime(windLevel(k), t, 0.6);
  if (rec) f.frequency.setTargetAtTime(8000 + 10000 * Math.min(1, k), t, 0.6);
  else f.Q.setTargetAtTime(0.6 + 0.5 * Math.min(1, k), t, 0.6);
}
function startWind(first) {
  const buf = bedBuf('wind'), g = ctx.createGain(), t = ctx.currentTime; g.gain.value = 0; g.connect(bedBus);
  if (buf) {
    // A recording: a gust opens it up as well as swelling it.
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 8000 + 10000 * Math.min(1, gustK); f.connect(g);
    windNodes = { g, f, rec: BED.wind, stop: bedLoop(buf, f) };
  } else {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 450; f.Q.value = 0.6;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lg = ctx.createGain(); lg.gain.value = 0.05;
    lfo.connect(lg); lg.connect(g.gain);
    const f2 = ctx.createOscillator(); f2.frequency.value = 0.11; const fg = ctx.createGain(); fg.gain.value = 180; f2.connect(fg); fg.connect(f.frequency);
    src.connect(f); f.connect(g);
    src.start(); lfo.start(); f2.start();
    windNodes = { g, f, rec: 0, stop: () => { try { src.stop(); lfo.stop(); f2.stop(); } catch {} } };
  }
  if (first) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.08 * (windNodes.rec || 1), t + 3); }
  else g.gain.setTargetAtTime(windLevel(gustK), t, 0.5);
}
export function startAmbience() {
  if (!ctx || ambOn) return;
  ambOn = true;
  startWind(true);
  startEvening();
  const chirp = () => {
    if (!ambOn) return;
    const t = ctx.currentTime;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const g2 = ctx.createGain(); g2.gain.value = 0.25 + Math.random() * 0.2;
    if (pan) { pan.pan.value = Math.random() * 2 - 1; g2.connect(pan); pan.connect(amb); } else g2.connect(amb);
    const sv = ctx.createGain(); sv.gain.value = 0.3; g2.connect(sv); sv.connect(verb);
    // One of the creatures of the hour: ready-made if it's ready, else a few plain notes.
    const call = (name, v = 1) => { const b = take(name); if (!b) return false; sample(b, g2, t, 0.94 + Math.random() * 0.12, (LEVEL[name] ?? 0.3) * v * 2.6); return true; };
    const wet = !!rainNodes, r = Math.random();
    if (ambMood > 0.5) {
      // Evening: crickets, and now and then an owl (frogs, if it's raining).
      if (wet && r < 0.4) call('frog');
      else if (r < 0.1) { if (!call('owl')) for (const [i, f] of [[0, 392], [1, 370]]) tone(g2, t + i * 0.45 + (i ? 0.1 : 0), 0.38, f, f * 0.92, 'sine', 0.12, 0.05); }
      else if (!eveNodes && (!wet || r < 0.5)) { if (!call('cricket')) { const f = 4200 + Math.random() * 900; for (let i = 0; i < 6 + Math.floor(Math.random() * 6); i++) tone(g2, t + i * 0.055, 0.03, f, f, 'sine', 0.05, 0.004); } }
      ambTimer = setTimeout(chirp, 500 + Math.random() * 1600);
      return;
    }
    if (r < 0.1) { if (!call('caw')) for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) { noise(g2, t + i * 0.32, 0.22, 900, 600, 5, 'bandpass', 0.5, 0.02); tone(g2, t + i * 0.32, 0.2, 520, 380, 'sawtooth', 0.04, 0.02); } }
    else if (r < 0.18) call('woodpecker');
    else if (!call(wet ? 'chickadee' : r < 0.5 ? 'robin' : r < 0.75 ? 'finch' : 'chickadee')) {
      const base = 2400 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 5);
      for (let i = 0; i < n; i++) tone(g2, t + i * (0.07 + Math.random() * 0.05), 0.07, base * (1 + Math.random() * 0.3), base * (0.8 + Math.random() * 0.5), 'sine', 0.08, 0.01);
    }
    ambTimer = setTimeout(chirp, (wet ? 4000 : 1800) + Math.random() * 5000);
  };
  ambTimer = setTimeout(chirp, 1200);
}
// The river: running water whose loudness follows how near it you are (0 far off .. 1 on the bank), babbling as it goes.
let riverNodes = null, riverK = 0;
export function setRiver(k) {
  if (!ctx) return;
  riverK = k;
  if (!riverNodes) {
    if (k <= 0.001 || !ambOn) return;
    const g = ctx.createGain(); g.gain.value = 0; g.connect(bedBus);
    const sv = ctx.createGain(); sv.gain.value = 0.25; g.connect(sv); sv.connect(verb);
    const buf = bedBuf('river');
    if (buf) riverNodes = { g, rec: BED.river, stop: bedLoop(buf, g) };
    else {
      const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.45;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      // The babble: the band wanders, quickly and a little, slowly and more.
      const l1 = ctx.createOscillator(); l1.frequency.value = 2.3; const lg1 = ctx.createGain(); lg1.gain.value = 140; l1.connect(lg1); lg1.connect(bp.frequency);
      const l2 = ctx.createOscillator(); l2.frequency.value = 0.37; const lg2 = ctx.createGain(); lg2.gain.value = 260; l2.connect(lg2); lg2.connect(bp.frequency);
      src.connect(bp); bp.connect(lp); lp.connect(g);
      src.start(); l1.start(); l2.start();
      riverNodes = { g, rec: 0, stop: () => { try { src.stop(); l1.stop(); l2.stop(); } catch {} } };
    }
  }
  const t = ctx.currentTime;
  riverNodes.g.gain.setTargetAtTime(ambOn ? 0.16 * k * k * (riverNodes.rec || 1) : 0, t, 0.4);
  // (Plops now come with a fish you can see: conquest.js.)
  if (k <= 0.001 && riverNodes) {
    const n = riverNodes; riverNodes = null;
    n.g.gain.setTargetAtTime(0, t, 0.3);
    setTimeout(n.stop, 1500);
  }
}

export function stopAmbience() {
  if (!ambOn) return;
  ambOn = false; clearTimeout(ambTimer);
  dropBed(windNodes); windNodes = null;
  dropBed(eveNodes); eveNodes = null;
  setRiver(0);
}

// ---------- menu music: the title theme, or a gentle folk tune on a plucked lute over a drone ----------
let musicOn = false, musicTimer = null, musicStep = 0, musicNext = 0, droneNodes = null;
// The theme is a recorded song (client/music/theme.mp3, put in dist/ by the build), looped whole. Its file is fetched
// once as the page loads (loadTheme) and kept as it came, 2.7 MB; it's decoded each time the menu music starts (about
// 40 MB as samples) and let go once it stops, so a battle doesn't carry it. A build without it, or a page that couldn't
// fetch or decode it, plays the folk tune below instead.
// Matched to the old tune by measurement, not by ear: at half, the theme's typical peaks sit where the tune's did and
// its loudest passes reach the tune's loudest notes. The music slider scales it like the tune.
const THEME_LEVEL = 0.5;
let themeFile = null, themeNode = null, musicGen = 0;
export function loadTheme() {
  if (!themeFile) {
    const build = document.querySelector('meta[name="pw-build"]')?.content;
    themeFile = fetch('/theme.mp3' + (build ? '?v=' + build : '')).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  }
  return themeFile;
}
// D dorian, two four-bar phrases of eighth notes (0 = rest), repeated with a small variation.
const SCALE = [146.83, 164.81, 174.61, 196, 220, 246.94, 261.63, 293.66, 329.63, 349.23, 392];
const TUNE = [
  4, 0, 7, 6, 4, 3, 4, 0, 2, 3, 4, 0, 3, 2, 1, 0,
  4, 0, 7, 8, 9, 8, 7, 0, 6, 7, 4, 3, 4, 0, 0, 0,
  7, 0, 9, 8, 7, 6, 7, 0, 4, 6, 7, 6, 4, 3, 2, 0,
  4, 3, 4, 6, 7, 6, 4, 3, 2, 3, 1, 2, 0, 0, 0, 0,
];
// A note on the lute: the ready-made string, run faster or slower to the pitch.
function lute(t, freq, dur, vol, bright) {
  const buf = take('lute');
  if (!buf) { pluck(mus, t, freq, dur, vol, bright); return; }
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = bright * 1.4; lp.connect(mus);
  const send = ctx.createGain(); send.gain.value = 0.35; lp.connect(send); send.connect(verb);
  sample(buf, lp, Math.max(t, ctx.currentTime), freq / 220, vol * (LEVEL.lute ?? 0.25) * 2 * (0.9 + Math.random() * 0.2));
}
function flute(t, freq, dur, vol) {
  const buf = take('flute');
  if (!buf) return;
  const g = ctx.createGain(); g.gain.setValueAtTime(1, t); g.gain.setValueAtTime(1, t + Math.max(0.1, dur - 0.1)); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.06); g.connect(mus);
  const send = ctx.createGain(); send.gain.value = 0.5; g.connect(send); send.connect(verb);
  sample(buf, g, Math.max(t, ctx.currentTime), freq / 440, vol * (LEVEL.flute ?? 0.1) * 2.8);
}
function drumTap(t, vol) { const buf = take('countTick'); if (buf) sample(buf, mus, Math.max(t, ctx.currentTime), 0.9, vol * (LEVEL.countTick ?? 0.3)); return !!buf; }
export function startMusic() {
  if (!ctx || musicOn) return;
  musicOn = true;
  const gen = ++musicGen, c = ctx, out = mus;
  loadTheme().then((ab) => ab && c.decodeAudioData(ab.slice(0))).catch(() => null).then((buf) => {
    if (!musicOn || gen !== musicGen) return;
    if (!buf) { startTune(); return; }
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const g = c.createGain(); g.gain.setValueAtTime(0, c.currentTime); g.gain.linearRampToValueAtTime(THEME_LEVEL, c.currentTime + 0.05);
    src.connect(g); g.connect(out); src.start();
    themeNode = { src, g };
  });
}
function startTune() {
  musicStep = 0; musicNext = ctx.currentTime + 0.3;
  const dg = ctx.createGain(); dg.gain.value = 0;
  for (const f of [73.42, 110]) { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; o.connect(lp); lp.connect(dg); o.start(); (droneNodes = droneNodes || []).push(o); }
  dg.connect(mus); dg.gain.linearRampToValueAtTime(0.034, ctx.currentTime + 3);
  droneNodes.push(dg);
  const beat = 0.26;
  const tick = () => {
    if (!musicOn) return;
    while (musicNext < ctx.currentTime + 0.3) {
      const at = musicStep % TUNE.length, n = TUNE[at], turn = Math.floor(musicStep / TUNE.length) % 3;
      // The tune on the lute; then the flute takes it, over the lute's broken chords; then both together.
      if (n && turn !== 1) lute(musicNext, SCALE[n] * 2, 1.6, 0.32, 3500);
      if (n && turn > 0) { let len = 1; while (len < 4 && !TUNE[(at + len) % TUNE.length]) len++; flute(musicNext, SCALE[n] * 2, len * beat, turn === 1 ? 0.3 : 0.2); }
      const root = [0, 3, 4, 0][Math.floor(musicStep / 16) % 4];
      if (turn === 1 && musicStep % 2 === 0) lute(musicNext, SCALE[[root, root + 2, root + 4, root + 2][(musicStep / 2) % 4]], 1.4, 0.16, 2400);
      if (musicStep % 4 === 0) lute(musicNext, SCALE[root], 2.2, 0.22, 1600);
      if (musicStep % 8 === 4) { if (!drumTap(musicNext, 0.5)) noise(mus, musicNext, 0.12, 180, 90, 1, 'lowpass', 0.25); }
      if (turn > 0 && musicStep % 16 === 14) drumTap(musicNext, 0.3);
      musicNext += beat; musicStep++;
    }
    musicTimer = setTimeout(tick, 100);
  };
  tick();
}
export function stopMusic() {
  if (!musicOn) return;
  musicOn = false; musicGen++; clearTimeout(musicTimer);
  if (themeNode) { const { src, g } = themeNode; themeNode = null; g.gain.setTargetAtTime(0, ctx.currentTime, 0.5); setTimeout(() => { try { src.stop(); } catch {} src.disconnect(); }, 2500); }
  if (droneNodes) { const g = droneNodes[droneNodes.length - 1]; g.gain.setTargetAtTime(0, ctx.currentTime, 0.5); const nodes = droneNodes; setTimeout(() => nodes.forEach((o) => { try { o.stop && o.stop(); } catch {} }), 2500); droneNodes = null; }
}

// For tests: the loudest sample in the last few milliseconds of the final mix.
export function peak() {
  if (!meterNode) return 0;
  const a = new Float32Array(meterNode.fftSize); meterNode.getFloatTimeDomainData(a);
  let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); return m;
}
export const SOUND_NAMES = Object.keys(SOUNDS);
// For tests: a live sound (or voice) rendered to samples, to match the ready-made ones against.
export async function renderLive(name, secs, sp = null) {
  const keep = [ctx, noiseBuf, sfx, verb], o = new OfflineAudioContext(1, Math.round(secs * 44100), 44100);
  try {
    ctx = o; noiseBuf = o.createBuffer(1, 88200, 44100); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const g = o.createGain(); g.connect(o.destination); sfx = g; verb = null;
    if (sp) { Object.defineProperty(o, 'state', { get: () => 'running', configurable: true }); lastVoice.clear(); const had = bank.get(`${sp}.${name}`); bank.delete(`${sp}.${name}`); voice(sp, name, null, -1); if (had) bank.set(`${sp}.${name}`, had); }
    else SOUNDS[name](g, 0.005, 1);
  } finally { [ctx, noiseBuf, sfx, verb] = keep; }
  return (await o.startRendering()).getChannelData(0);
}

// ---------- creature voices: a buzzing source shaped by two vocal resonances ----------
const VOICES = {
  wolf: { f0: 150, f1: 520, f2: 1150, rough: 28, breath: 0.25 },
  badger: { f0: 92, f1: 420, f2: 880, rough: 22, breath: 0.35 },
  hare: { f0: 640, f1: 1300, f2: 2700, rough: 0, breath: 0.15 },
  fox: { f0: 430, f1: 950, f2: 2100, rough: 0, breath: 0.2 },
  mole: { f0: 230, f1: 700, f2: 1500, rough: 14, breath: 0.6 },
  beaver: { f0: 290, f1: 820, f2: 1750, rough: 8, breath: 0.45 },
};
// kind: 'attack' (an effort grunt), 'hurt' (a yelp), 'die' (a long falling cry), 'cry' (a battle cry)
const SHAPES = {
  attack: { dur: 0.16, p: [1, 1.15, 0.9], vol: 0.35 },
  hurt: { dur: 0.22, p: [1.5, 1.7, 1.0], vol: 0.45 },
  die: { dur: 0.6, p: [1.4, 1.2, 0.55], vol: 0.45 },
  cry: { dur: 0.5, p: [1.0, 1.35, 1.2], vol: 0.45 },
};
const lastVoice = new Map();
export function voice(species, kind, pos, who = 0, gain = 1) {
  if (!ctx || ctx.state !== 'running') return;
  const V = VOICES[species], S = SHAPES[kind];
  if (!V || !S) return;
  const now = performance.now();
  if (now - (lastVoice.get(who) || 0) < 380) return; // one creature, one sound at a time
  lastVoice.set(who, now);
  const buf = take(`${species}.${kind}`);
  const d = out(pos, (buf ? 1 : S.vol) * gain, sfx, 0.2);
  if (!d) return;
  if (buf) { sample(buf, d, ctx.currentTime + 0.01, 0.95 + Math.random() * 0.1, LEVEL[`${species}.${kind}`] ?? 0.3); return; }
  const t = ctx.currentTime + 0.01, r = 0.93 + Math.random() * 0.14, f0 = V.f0 * r, dur = S.dur * (0.9 + Math.random() * 0.2);
  const o = ctx.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(f0 * S.p[0], t);
  o.frequency.linearRampToValueAtTime(f0 * S.p[1], t + dur * 0.3);
  o.frequency.exponentialRampToValueAtTime(f0 * S.p[2], t + dur);
  const src = ctx.createGain(); src.gain.value = 1;
  o.connect(src);
  if (V.rough) {
    // A growl: the voice flutters in loudness.
    const am = ctx.createOscillator(); am.frequency.value = V.rough;
    const amg = ctx.createGain(); amg.gain.value = 0.45; am.connect(amg); amg.connect(src.gain);
    am.start(t); am.stop(t + dur + 0.05);
  }
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(1, t + 0.02); env.gain.setValueAtTime(1, t + dur * 0.6); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const [f, q, g] of [[V.f1, 6, 1], [V.f2, 8, 0.55]]) {
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * r; bp.Q.value = q;
    const bg = ctx.createGain(); bg.gain.value = g;
    src.connect(bp); bp.connect(bg); bg.connect(env);
  }
  env.connect(d);
  if (V.breath) noise(d, t, dur, V.f2 * r, V.f1 * r, 1.5, 'bandpass', V.breath * 0.6, 0.02);
  o.start(t); o.stop(t + dur + 0.05);
}

// How far in under a cave's roof the listener is (0 .. 1): the stone echo follows it.
let caveVerb = null, caveSend = null, caveK = 0;
let dripAt = 0;
export function setCave(k) {
  if (!caveSend) return;
  // Water dripping somewhere in the dark, now and then, echoing.
  if (k > 0.5 && ambOn && ctx.currentTime > dripAt) {
    dripAt = ctx.currentTime + 1.5 + Math.random() * 4;
    const g = ctx.createGain(); g.gain.value = 0.12 + Math.random() * 0.1;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; g.connect(pan); pan.connect(sfx); } else g.connect(sfx);
    SOUNDS.plop(g, ctx.currentTime + 0.02, 1.7 + Math.random() * 0.6);
  }
  if (Math.abs(k - caveK) < 0.02) return;
  caveK = k;
  caveSend.gain.setTargetAtTime(k * 0.42, ctx.currentTime, 0.25);
}

// Knocked out: the world goes dull and far away until you're back up.
export function setMuffle(on) {
  if (!muffleNode) return;
  muffleNode.frequency.setTargetAtTime(on ? 700 : 20000, ctx.currentTime, on ? 0.15 : 0.3);
}

// Rushing air in your ears when moving fast: a dash, a charge, a long fall.
let rushNodes = null;
export function setRush(k) {
  if (!ctx || ctx.state !== 'running') return;
  if (!rushNodes) {
    if (k < 0.02) return;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.7; bp.frequency.value = 500;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(bp); bp.connect(g); g.connect(sfx); src.start();
    rushNodes = { src, bp, g, k: 0 };
  }
  const t = ctx.currentTime;
  rushNodes.g.gain.setTargetAtTime(Math.min(1, k) * 0.16, t, k > rushNodes.k ? 0.05 : 0.18);
  rushNodes.bp.frequency.setTargetAtTime(400 + Math.min(1, k) * 1300, t, 0.1);
  rushNodes.k = k;
}

// Drizzle: a soft hiss of rain under the ambience while it's on. Under a roof it goes duller and quieter.
let rainNodes = null, rainWanted = false, rainCover = 0;
// (A recording keeps its whole top out in the open: under the roof it's cut to the same 1400 Hz.)
const rainTop = (k) => (rainNodes?.rec ? 16000 * (1400 / 16000) ** k : 7000 - k * 5600);
// (0.044: a drizzle sits a little over a gusting wind. At 0.07 it was as loud as standing on the river bank, and hid
// footsteps and the jingle of mail ten meters off.)
const rainLevel = (k) => 0.044 * (1 - k * 0.45) * (rainNodes?.rec || 1);
export function setRainCover(k) {
  if (!rainNodes || Math.abs(k - rainCover) < 0.01) return;
  rainCover = k;
  rainNodes.lp.frequency.setTargetAtTime(rainTop(k), ctx.currentTime, 0.25);
  rainNodes.g.gain.setTargetAtTime(rainLevel(k), ctx.currentTime, 0.25);
}
export function setRain(on) {
  rainWanted = on;
  if (!ctx) return;
  if (on && !rainNodes) {
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    const g = ctx.createGain(); g.gain.value = 0;
    lp.connect(g); g.connect(bedBus);
    const buf = bedBuf('rain');
    if (buf) rainNodes = { g, lp, rec: BED.rain, stop: bedLoop(buf, lp) };
    else {
      const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500;
      src.connect(hp); hp.connect(lp);
      src.start();
      rainNodes = { g, lp, rec: 0, stop: () => { try { src.stop(); } catch {} } };
    }
    lp.frequency.value = rainTop(rainCover);
    g.gain.setTargetAtTime(rainLevel(rainCover), ctx.currentTime, 1.2);
  } else if (!on && rainNodes) {
    const r = rainNodes; rainNodes = null;
    r.g.gain.setTargetAtTime(0, ctx.currentTime, 0.6);
    setTimeout(r.stop, 2500);
  }
}
