// How the creatures move. Every frame the whole pose is worked out afresh from what they're doing: feet that plant and
// step, hips and spine over them, paws placed with bending elbows, and ears, tails and capes that trail on springs.
import * as THREE from 'three';
import { SPECIES } from '../../../shared/species.js';
import { makeRigged } from './rig.js';
import { buildCreature3D, buildMallet, buildBow, updateBow, weaponTips, slerpDir, slerpPose, swingPhase, easeInOut, easeIn, easeOut, hammerAt, DETAIL, POSES, SWINGS, SWING_KEYS, SWING_TW, BIG_SWING, FACING, rollOf, rollTo,
  CHARGE_R, CHARGE_L, LIMP, CRAWL, SPRAWL_R, SPRAWL_L, HELP_R, HELP_L, FALLEN, HAMMER_UP, HAMMER_DN, QUIVER_R, SLUMP_R, SLUMP_L, CHEER_R0, CHEER_R1, CHEER_L0, CHEER_L1, RAP_OUT, RAP_IN, RAP_L, PROP, FLIP_R, FLIP_L, GOGGLE, KEG_BACK, KEG_FWD, HOWL_R, HOWL_L, SMOKE_UP, SMOKE_DN, HAFT } from './creature3d.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t;
const ramp = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const frac = (x) => x - Math.floor(x);
const follow = (cur, want, rate, dt) => cur + (want - cur) * (1 - Math.exp(-rate * dt));
const TAU = Math.PI * 2, XA = V(1, 0, 0), YA = V(0, 1, 0), ZA = V(0, 0, 1);

// How each of them goes. cyc: metres covered by one full cycle of both feet at a run; reach: how far a planted foot
// travels under the body; lift: how high feet come; bob, sway, roll, twist: the body's own motion; lean: into a run;
// wide: how far apart the feet land; off: the second foot's place in the cycle (0.5 is a run, less is a bound).
const GAIT = {
  wolf: { cyc: 2.2, reach: 0.6, lift: 0.17, bob: 0.032, sway: 0.016, roll: 0.05, twist: 0.2, lean: 0.17, wide: 0.75, off: 0.5 },
  badger: { cyc: 1.75, reach: 0.52, lift: 0.13, bob: 0.042, sway: 0.045, roll: 0.13, twist: 0.14, lean: 0.12, wide: 1, off: 0.5 },
  hare: { cyc: 2.9, reach: 0.64, lift: 0.22, bob: 0.085, sway: 0.004, roll: 0.02, twist: 0.06, lean: 0.24, wide: 0.9, off: 0.13 },
  fox: { cyc: 2.3, reach: 0.62, lift: 0.15, bob: 0.02, sway: 0.01, roll: 0.03, twist: 0.2, lean: 0.24, wide: 0.5, off: 0.5 },
  mole: { cyc: 1.35, reach: 0.4, lift: 0.1, bob: 0.028, sway: 0.028, roll: 0.1, twist: 0.2, lean: 0.14, wide: 1.05, off: 0.5 },
  beaver: { cyc: 1.45, reach: 0.44, lift: 0.1, bob: 0.03, sway: 0.04, roll: 0.13, twist: 0.12, lean: 0.12, wide: 1.1, off: 0.5 }, // a waddle
};
const cycleOf = (sp, v) => GAIT[sp].cyc * (0.42 + 0.58 * Math.min(1.15, v / SPECIES[sp].speed));
// How much of the stride cycle (in radians) goes by per second at a speed, so a planted foot stays where it is.
export const strideRate = (sp, v) => (v < 0.05 ? 0 : (TAU * v) / cycleOf(sp, v));

// The second foot's place in the cycle.
export const strideOff = (sp) => GAIT[sp].off;

const templates = new Map();
export function creatureTemplate(sp, team, fine = DETAIL) {
  const key = sp + team + (fine ? 'h' : 'l');
  if (!templates.has(key)) templates.set(key, buildCreature3D(sp, team, fine));
  return templates.get(key);
}

// The coarser shapes for one that's a long way off (they share a skeleton with the fine ones).
export function setFine(c, fine) {
  if (c.fine === fine) return;
  c.fine = fine;
  const t = creatureTemplate(c.sp, c.team, fine);
  c.meshes[0].geometry = t.geometry; c.meshes[1].geometry = t.outline;
}

export function makeCreature(sp, team) {
  const tpl = creatureTemplate(sp, team), F = tpl.F;
  const { root, bones, skeleton, meshes } = makeRigged(tpl);
  root.rotation.order = 'YXZ'; // falls tip over in the creature's own frame, whichever way it faces
  const parts = { body: bones.chest, hips: bones.hips, head: bones.head, handR: bones.wpnR, handL: bones.wpnL, bow: null, mallet: null };
  if (F.L.weapon === 'bow') { parts.bow = buildBow(F.s); bones.handL.add(parts.bow); }
  const tips = weaponTips(sp, F.s);
  // What they mend walls with, in the paw in place of the weapon.
  parts.mallet = buildMallet(); parts.mallet.visible = false; bones.handR.add(parts.mallet);
  for (const [n, o] of [['R', bones.wpnR], ['L', bones.wpnL]]) if (tips[n]) { o.userData.tip = tips[n][0]; o.userData.tipBase = tips[n][1]; }
  return { root, bones, parts, skeleton, meshes, fine: DETAIL, sp, team, F, height: F.height, poses: POSES[sp], m: null };
}

// ---------------- small tools ----------------
// A point that chases another on a spring: what trails behind a moving creature.
function chase(g, x, y, z, k, d, dt) {
  if (!g.on || Math.abs(g.x - x) + Math.abs(g.y - y) + Math.abs(g.z - z) > 2.5) { g.on = true; g.x = x; g.y = y; g.z = z; g.vx = g.vy = g.vz = 0; return g; }
  const n = Math.max(1, Math.ceil(dt * 100)), h = dt / n;
  for (let i = 0; i < n; i++) {
    g.vx += (k * (x - g.x) - d * g.vx) * h; g.vy += (k * (y - g.y) - d * g.vy) * h; g.vz += (k * (z - g.z) - d * g.vz) * h;
    g.x += g.vx * h; g.y += g.vy * h; g.z += g.vz * h;
  }
  return g;
}
// One number on a spring.
function spring(o, want, k, d, dt) {
  const n = Math.max(1, Math.ceil(dt * 100)), h = dt / n;
  for (let i = 0; i < n; i++) { o.v += (k * (want - o.x) - d * o.v) * h; o.x += o.v * h; }
  return o.x;
}

const _X = V(0, 0, 0), _Y = V(0, 0, 0), _Z = V(0, 0, 0), _M = new THREE.Matrix4(), _d = V(0, 0, 0), _k = V(0, 0, 0), _t = V(0, 0, 0), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _a = V(0, 0, 0), _w = V(0, 0, 0), _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _s = V(0, 0, 0);
// Turn a bone whose length runs down its own -Y along `dir`, its front (+Z) as near `front` as it can be.
function lay(bone, dir, front) {
  _Y.copy(dir).negate();
  _Z.copy(front).addScaledVector(_Y, -front.dot(_Y));
  if (_Z.lengthSq() < 1e-6) _Z.set(0, 0, 1).addScaledVector(_Y, -_Y.z);
  _Z.normalize(); _X.crossVectors(_Y, _Z);
  bone.quaternion.setFromRotationMatrix(_M.makeBasis(_X, _Y, _Z));
}
// Point a paw: its local -Y runs on from the arm, its local +Z is where the weapon points.
const aimArm = (o, armDir, wDir) => lay(o, armDir, wDir);
// Two bones from `from` to `to`, bending toward `pole`; a little short, they stretch.
function limb(up, low, from, to, a, b, pole, front, maxStretch = 1.25) {
  _d.subVectors(to, from);
  const D = _d.length() || 1e-4, d0 = clamp(D, Math.abs(a - b) + 1e-3, 1e9);
  const st = clamp(d0 / ((a + b) * 0.999), 1, maxStretch), A = a * st, B = b * st, d = Math.min(d0, (A + B) * 0.9995);
  _d.multiplyScalar(1 / D);
  const x = (A * A - B * B + d * d) / (2 * d), y = Math.sqrt(Math.max(0, A * A - x * x));
  _k.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_k.lengthSq() < 1e-6) _k.set(0, 0, 1);
  _k.normalize();
  const jx = from.x + _d.x * x + _k.x * y, jy = from.y + _d.y * x + _k.y * y, jz = from.z + _d.z * x + _k.z * y;
  up.position.copy(from); low.position.set(jx, jy, jz);
  _t.set(jx - from.x, jy - from.y, jz - from.z).normalize(); lay(up, _t, front);
  _t.set(to.x - jx, to.y - jy, to.z - jz).normalize(); lay(low, _t, front);
  up.scale.set(1, st, 1); low.scale.set(1, st, 1);
}

// Where one foot is in its cycle: how far ahead (in metres along the way they're going), how high, and how the paw tips
// (heel up is positive). Planted, it moves straight back at exactly the speed of the ground.
const _g = [0, 0, 0, false]; // (the last: it's on the ground)
function footAt(p, d, S, L, lift) {
  if (p < d) {
    const u = p / d;
    _g[0] = S * (0.5 - u); _g[1] = 0; _g[3] = true;
    _g[2] = -0.32 * (1 - ramp(0, 0.24, u)) + 0.68 * ramp(0.57, 1, u);
  } else {
    _g[3] = false;
    const u = (p - d) / (1 - d), m = -L * (1 - d) * 0.85, u2 = u * u, u3 = u2 * u;
    // Leaves and meets the ground at the ground's own speed.
    _g[0] = (2 * u3 - 3 * u2 + 1) * -S / 2 + (u3 - 2 * u2 + u) * m + (-2 * u3 + 3 * u2) * S / 2 + (u3 - u2) * m;
    _g[0] = clamp(_g[0], -S * 0.95, S * 0.8);
    // Lift the heel first, then unfold the leg to meet the next step without snapping the ankle.
    _g[1] = lift * Math.sin(Math.PI * (u + 0.105 * Math.sin(Math.PI * u)));
    _g[2] = 0.68 + 0.23 * ramp(0, 0.24, u) - 1.23 * ramp(0.24, 0.95, u);
  }
  return _g;
}

// What the feet and the weight do for each thing the body can be doing. f: how far forward each foot is (right, left),
// wide: how far apart, low: how far the hips come down.
const STANCE = {
  stand: { r: -0.02, l: 0.03, wide: 1, low: 0 }, block: { r: -0.13, l: 0.12, wide: 1.25, low: 0.05 }, ready: { r: -0.19, l: 0.14, wide: 1.2, low: 0.075 }, bow: { r: -0.12, l: 0.12, wide: 1.2, low: 0.02 },
  windA: { r: -0.14, l: 0.1, wide: 1.1, low: 0.025 }, hitA: { r: 0.1, l: -0.06, wide: 1.1, low: 0.055 }, windB: { r: 0.1, l: -0.08, wide: 1.1, low: 0.025 }, hitB: { r: -0.1, l: 0.12, wide: 1.1, low: 0.055 },
  windC: { r: -0.18, l: 0.12, wide: 1.25, low: 0.06 }, hitC: { r: 0.16, l: -0.14, wide: 1.35, low: 0.1 }, lunge: { r: 0.24, l: -0.24, wide: 1, low: 0.13 }, charge: { r: 0, l: 0, wide: 1.1, low: 0.07 },
  help: { r: -0.1, l: 0.08, wide: 1.2, low: 0.17 }, build: { r: -0.08, l: 0.1, wide: 1.2, low: 0.05 }, cheer: { r: 0, l: 0, wide: 1.2, low: 0 }, slump: { r: -0.02, l: 0.02, wide: 0.95, low: 0.02 },
};

// Faces: brow tilt (+ is cross), brow height, jaw (0 shut .. 1 wide), eyes (1 open).
const FACE = { calm: [0, 0, 0, 1], fight: [0.2, -0.15, 0.1, 0.95], strike: [0.4, -0.35, 0.55, 0.85], hurt: [-0.35, 0.3, 0.75, 0.3], howl: [-0.2, 0.35, 1, 0.45], cheer: [-0.15, 0.5, 0.7, 0.8], sad: [-0.5, 0.2, 0, 0.7], strain: [0.35, -0.3, 0.3, 0.6], out: [-0.3, 0.1, 0.35, 0.1] };

// Small idle habits while standing still.
const HABIT = 2.4; // seconds
export function fidgetOffsets(kind, t) {
  if (!kind || kind === 'own' || t < 0 || t > 1.6) return null;
  const u = t / 1.6, env = Math.sin(u * Math.PI);
  if (kind === 'look') return { headYaw: Math.sin(u * TAU) * 0.7 * env, arm: 0, sniff: 0, shift: 0.5 * env };
  if (kind === 'sniff') return { headYaw: 0.25 * env, arm: 0, sniff: env, shift: 0 };
  if (kind === 'shift') return { headYaw: 0, arm: 0, sniff: 0, shift: env };
  return { headYaw: 0.15 * env, arm: -0.6 * env, sniff: 0, shift: 0 };
}

// s: { t, phase (stride angle), speed, vf, vs (metres a second forward and to the creature's right), vy, wx, wy, wz (where it stands
//      in the world), ground (x, z) => height there, swingT (seconds into a swing, or -1), swingN, combo, windup, recover, draw (0..1),
//      relT (seconds since an arrow was loosed, or -1), blocking, guardHitT (seconds since a blow was blocked), stunned, charging, dashing,
//      deadT, pitch, air, landT, landV, hurtT, downT (seconds on the ground, or -1), upT (seconds since getting up, or -1),
//      kickT (seconds into a kick, or -1), helping (bent over a fallen friend), hp (0..1) }
export function animateCreature(c, s) {
  const { bones: B, F, parts } = c, G = GAIT[c.sp], bow = parts.bow, Pz = c.poses, sc = F.s;
  const m = c.m || (c.m = { t: s.t, w: 0, air: 0, dx: 0, dz: 1, hy: 0, vlf: 0, vls: 0, twS: 0, lnS: 0, rlS: 0, py: { x: 0, v: 0 }, st: { r: 0, l: 0, wide: 1, low: 0 }, foot: [{}, {}], q: [null, null], ad: [V(0, -1, 0), V(0, -1, 0)], adOn: false, wq: [{}, {}], reach: [0.9, 0.9], gHead: {}, gTail: {}, gCape: {}, gCape2: {}, gPack: {}, face: [0, 0, 0, 1], crouchK: 0, speak: 0 });
  const dtRaw = s.t - m.t, fresh = c.m.fresh === undefined || dtRaw > 0.25 || dtRaw < 0;
  const dt = clamp(dtRaw, 0, 0.1); m.t = s.t; m.fresh = false;
  const ease = !fresh && dtRaw >= 0;
  const yaw = c.root.rotation.y, cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
  const speed = s.speed, vf = s.vf ?? speed, vs = s.vs ?? 0, run = SPECIES[c.sp].speed;
  const dead = s.deadT >= 0, downT = s.downT >= 0 ? s.downT : -1, lying = downT >= 0 || dead;
  const air = !!s.air && !lying;

  // ---------------- what they're doing: poses for the paws, turns for the body ----------------
  const busyFight = s.swingT >= 0 || s.lungeC || s.blocking || (s.draw > 0) || s.charging;
  // (wf: how much the feet are striding; w: the same for the body, which lets up in the air.)
  m.w = fresh ? (speed > 0.5 && !lying ? 1 : 0) : follow(m.w, !lying ? ramp(0.2, 0.9, speed) : 0, speed > 0.5 ? 13 : 9, dt);
  m.air = fresh ? Number(air) : follow(m.air, air ? 1 : 0, air ? 14 : 22, dt);
  const wf = m.w, w = wf * (1 - m.air), k01 = clamp(speed / run, 0, 1.2);
  let twist = 0, lean = 0, roll = 0, low = 0, headDown = 0, headUp = 0, hop = 0, reachR = 0.9, reachL = 0.9, stance = busyFight || s.cheer ? STANCE.stand : STANCE.stand;
  let face = FACE.calm;
  let r = Pz.r.rest, l = Pz.l.rest;
  const sw = SWINGS[c.sp];
  let faceOn = null, striking = false, habitYaw = 0; // which blow the weapon's head is being turned into
  if (sw && s.swingT >= 0) {
    const step = s.combo | 0, v = sw[SWING_KEYS[step]] || sw.A;
    const [k0, k1, f] = swingPhase(s.swingT, s.windup, s.recover, c.sp === 'hare', step === 2 || (step === 3 && !!v.leap), !!s.landed, BIG_SWING.has(c.sp));
    // A lunge starts from the drawn-back pose it was charged in; a blow chained on from the last, from wherever that
    // left the paws, so a combo flows from one into the next instead of heading back to rest in between.
    if (s.swingN !== m.swN) { m.swFrom = m.swN != null && m.swLast ? m.swLast : null; m.swN = s.swingN; }
    const key = (side, k, first) => (k === 'rest' ? (first && v[side].ready ? v[side].ready : (first && m.swFrom && m.swFrom[side]) || Pz[side].rest) : v[side][k]);
    if (v.r) r = slerpPose(key('r', k0, k1 === 'wind'), key('r', k1), f);
    if (v.l) l = slerpPose(key('l', k0, k1 === 'wind'), key('l', k1), f);
    const TW = SWING_TW, LN = { rest: 0, wind: -0.22, strike: 0.3, follow: 0.32 }, RK = { rest: 0.9, wind: 0.84, strike: 1.12, follow: 1.0, ...v.reach };
    // (The body's turn and lean too.)
    const from = k0 === 'rest' && k1 === 'wind' && m.swFrom;
    twist = lerp(from ? m.swFrom.tw : TW[k0] * v.tw, TW[k1] * v.tw, f);
    lean = lerp(from ? m.swFrom.ln : LN[k0] * (v.lean ?? 0.45), LN[k1] * (v.lean ?? 0.45), f);
    m.swLast = { r: v.r ? r : null, l: v.l ? l : null, tw: twist, ln: lean };
    if (k0 !== 'follow') faceOn = SWING_KEYS[step];
    striking = k0 === 'wind' || k0 === 'strike';
    if (v.r) reachR = lerp(RK[k0], RK[k1], f); if (v.l) reachL = lerp(RK[k0], RK[k1], f);
    const tag = step === 3 ? 'lunge' : SWING_KEYS[step];
    const stk = (k) => (k === 'rest' ? STANCE.stand : step === 3 ? (k === 'wind' ? STANCE.ready : STANCE.lunge) : k === 'wind' ? v.st?.wind || STANCE['wind' + tag] : v.st?.hit || STANCE['hit' + tag]);
    const s0 = stk(k0), s1 = stk(k1); stance = { r: lerp(s0.r, s1.r, f), l: lerp(s0.l, s1.l, f), wide: lerp(s0.wide, s1.wide, f), low: lerp(s0.low, s1.low, f) };
    face = k1 === 'rest' && f > 0.4 ? FACE.fight : k1 === 'wind' ? FACE.fight : FACE.strike;
  } else m.swLast = null;
  // Archery: raise the bow to aim, pull the string back to the cheek, then let go.
  let drawK = 0, carryK = 0;
  if (bow) {
    drawK = Math.min(1, s.draw || 0);
    let side = 0;
    if (drawK > 0) {
      side = easeOut(Math.min(1, drawK * 4));
      l = slerpPose(Pz.l.rest, Pz.l.aim, side); r = slerpPose(Pz.r.pull0, Pz.r.pull1, easeOut(drawK));
      reachL = lerp(0.92, 1.04, side); reachR = 1;
      face = drawK > 0.6 ? FACE.fight : FACE.calm; stance = STANCE.bow;
    } else if (s.relT >= 0 && s.relT < 0.45) {
      side = 1 - easeInOut(Math.min(1, s.relT / 0.45));
      l = slerpPose(Pz.l.aim, Pz.l.rest, 1 - side); r = slerpPose(Pz.r.pull1, Pz.r.rest, easeInOut(Math.min(1, s.relT / 0.3)));
      reachL = lerp(0.92, 1.04, side); reachR = 1; stance = STANCE.bow;
    }
    // Archers stand side-on to the target, and half turned while they carry the bow.
    twist = -0.65 - 0.55 * side;
    if (s.kickT >= 0 && s.kickT < 0.46) twist *= 1 - 0.75 * Math.sin(Math.min(1, s.kickT / 0.46) * Math.PI);
    carryK = 1 - side;
  }
  // The beaver's crossbow: carried level and pointed where it's looking, lower at a run; it kicks up as it looses; to
  // load, its nose dips and the left paw goes over the shoulder for a bundle from the back and drops it in the groove.
  let xb = null;
  if (c.sp === 'beaver') {
    const pit = clamp(s.pitch || 0, -1, 1), up = (pose) => [pose[0].clone().applyAxisAngle(XA, -pit * 0.7), pose[1].clone().applyAxisAngle(XA, -pit * 0.95), pose[2]];
    r = up(slerpPose(Pz.r.aim, Pz.r.rest, clamp(w * k01 * 1.3, 0, 1)));
    reachR = lerp(0.78, 0.86, w);
    xb = { free: false, loaded: true, drawn: true, carry: false };
    const kick = s.relT >= 0 && s.relT < 0.45 ? Math.min(1, s.relT / 0.03) * (1 - easeOut(s.relT / 0.45)) : 0;
    if (kick > 0) { r = [r[0].clone().applyAxisAngle(XA, -0.3 * kick), r[1].clone().applyAxisAngle(XA, -0.5 * kick), r[2]]; reachR -= 0.12 * kick; lean -= 0.1 * kick; roll += 0.03 * kick; face = FACE.strike; }
    if (s.nocking) {
      const u = s.nockU || 0;
      const dip = easeInOut(clamp(u / 0.18, 0, 1)) * (1 - easeInOut(clamp((u - 0.8) / 0.2, 0, 1)));
      const back = easeInOut(clamp((u - 0.12) / 0.22, 0, 1)) * (1 - easeInOut(clamp((u - 0.42) / 0.3, 0, 1)));
      r = slerpPose(r, Pz.r.load, dip); l = slerpPose(l, Pz.l.reach, back); reachL = lerp(reachL, 1.0, back);
      lean += 0.08 * dip; roll -= 0.05 * back; headDown += 0.12 * dip;
      xb.free = u > 0.08 && u < 0.76; xb.loaded = u >= 0.74; xb.drawn = u >= 0.2; xb.carry = u > 0.3 && u < 0.76;
    } else if (kick > 0) { xb.loaded = false; xb.drawn = false; }
    if (s.blocking) { r = Pz.r.block; reachR = 0.72; }
    // Putting up a barricade: down on one knee's worth, the crossbow pointed at the ground, the other paw shoving.
    if (s.abil === 'barricade' && s.abilT >= 0 && s.abilT < 0.9) {
      const t = s.abilT, k = easeOut(Math.min(1, t / 0.12)) * (1 - easeInOut(clamp((t - 0.45) / 0.4, 0, 1)));
      r = slerpPose(r, Pz.r.dig, k); l = slerpPose(l, Pz.l.shove, k); reachL = lerp(reachL, 1.08, k);
      lean += 0.42 * k; low += 0.1 * k; face = FACE.strike; stance = k > 0.3 ? STANCE.hitA : stance;
      if (k > 0.05) xb.free = true;
    }
  }
  // Drawn back for a lunge: weapon pulled in low with the point forward, weight on the back foot.
  if (sw && s.lungeC) {
    const k = easeOut(Math.min(1, (s.lungeCT || 0) / 0.2)), L = sw.L; faceOn = 'L';
    if (L.r) { r = slerpPose(r, L.r.ready, k); reachR = lerp(0.9, 0.8, k); } if (L.l) l = slerpPose(l, L.l.ready, k);
    lean -= 0.12 * k; twist = 0.36 * k; stance = STANCE.ready; face = FACE.fight;
    m.swLast = { r: null, l: null, tw: twist, ln: lean }; // (let go, the lunge turns on from here)
    const full = Math.min(1, (s.lungeCT || 0) / 0.6); if (full >= 1) roll += Math.sin(s.t * 42) * 0.008; // trembling to be let go
  }
  if (s.lunging) { lean += 0.16; face = FACE.strike; }
  // After a shot the other paw reaches back over the shoulder for the next arrow (nockU: 0..1).
  if (bow && s.nocking) {
    const u = s.nockU || 0, k = easeInOut(clamp((u - 0.1) / 0.28, 0, 1)) * (1 - easeInOut(clamp((u - 0.54) / 0.36, 0, 1)));
    r = slerpPose(r, QUIVER_R, k); roll += 0.07 * k; lean -= 0.05 * k;
  }
  if (s.building) {
    const k = easeInOut(Math.min(1, (s.buildT || 0) / 0.2)), h = hammerAt(s.buildT || 0);
    r = slerpPose(r, slerpPose(HAMMER_DN, HAMMER_UP, h), k);
    lean += 0.2 * k * (1 - h * 0.7); if (!bow) twist = -0.2 * h * k; stance = STANCE.build; reachR = lerp(1.05, 0.9, h);
  }
  // A kick: the knee comes up, the boot drives out in front, the body leaning back off it.
  let kickUp = 0, kickOut = 0;
  if (s.kickT >= 0 && s.kickT < 0.46) {
    const u = s.kickT, up = easeOut(Math.min(1, u / 0.1)), out = easeIn(clamp((u - 0.07) / 0.07, 0, 1)), back = easeInOut(clamp((u - 0.24) / 0.2, 0, 1));
    kickUp = up * (1 - back); kickOut = out * (1 - back);
    lean += (0.12 * up * (1 - out) - 0.3 * out) * (1 - back); face = FACE.strike; low += 0.03 * kickOut;
  }
  if (s.helping) { const k = 0.5 + 0.5 * Math.sin(s.t * 7); r = slerpPose(r, HELP_R, 0.8 + 0.2 * k); l = slerpPose(l, HELP_L, 1 - 0.2 * k); lean += 0.55 + 0.07 * k; twist = 0; stance = STANCE.help; face = FACE.strain; }
  let crawlK = 0;
  const ph = s.phase ?? s.t * 9.5, pu = ph / TAU;
  if (downT >= 0) {
    // Sprawled a moment, then up on the elbows.
    crawlK = ramp(0.75, 1.25, downT);
    const cr = 0.5 + 0.5 * Math.sin(ph), idle = 1 - Math.min(1, speed / 0.8);
    r = slerpPose(SPRAWL_R, slerpPose(CRAWL.r[0], CRAWL.r[1], cr * (1 - idle) + 0.3 * idle), crawlK);
    l = slerpPose(SPRAWL_L, slerpPose(CRAWL.l[0], CRAWL.l[1], (1 - cr) * (1 - idle) + 0.3 * idle), crawlK);
    twist = Math.sin(ph) * 0.2 * (1 - idle) * crawlK; lean = 0; face = downT < 0.8 ? FACE.out : FACE.strain;
  }
  if (s.blocking) {
    if (Pz.r.block) r = Pz.r.block; if (Pz.l.block) l = Pz.l.block;
    stance = STANCE.block; lean += 0.08; reachL = 0.86; reachR = 0.9; face = FACE.fight;
    // A blow on the guard drives it back into them.
    const g = s.guardHitT ?? 9;
    if (g < 0.4) { const k = Math.exp(-g * 9) * Math.cos(g * 16); reachL -= 0.3 * k; reachR -= 0.16 * k; lean -= 0.3 * k; twist += 0.22 * k; low += 0.05 * Math.max(0, k); face = FACE.strain; }
  }
  if (s.charging) { r = Pz.r.charge || CHARGE_R; l = CHARGE_L; lean = 0.42; stance = STANCE.charge; face = FACE.strike; headUp = 0.25; }
  // Skill gestures: a howl to the sky, an overhand keg throw, a smoke bomb slammed down, a bound.
  let howlUp = 0;
  if (s.abil && s.abilT >= 0 && s.abilT < 1.1) {
    const t = s.abilT;
    if (s.abil === 'howl') {
      // Head back, arms flung wide, the sword to the sky.
      const up = easeOut(Math.min(1, t / 0.22)) * (1 - easeInOut(clamp((t - 0.8) / 0.3, 0, 1)));
      howlUp = Math.sin(Math.min(1, t / 1.1) * Math.PI); lean -= howlUp * 0.3; low += 0.03 * Math.sin(Math.min(1, t / 0.25) * Math.PI); face = FACE.howl;
      r = slerpPose(r, HOWL_R, up); l = slerpPose(l, HOWL_L, up); reachR = lerp(reachR, 1.02, up); reachL = lerp(reachL, 0.98, up); stance = STANCE.cheer; if (up > 0.5) roll += Math.sin(s.t * 41) * 0.008;
    }
    // A keg goes over the top from the free paw; it's already flying, so the arm is quick.
    if (s.abil === 'keg' && t < 0.5) {
      if (t < 0.07) l = slerpPose(Pz.l.rest, KEG_BACK, easeOut(t / 0.07));
      else if (t < 0.17) l = slerpPose(KEG_BACK, KEG_FWD, easeOut((t - 0.07) / 0.1));
      else l = slerpPose(KEG_FWD, Pz.l.rest, easeInOut((t - 0.17) / 0.33));
      twist = t < 0.07 ? 0.4 * easeInOut(t / 0.07) : lerp(0.4, -0.45, easeOut(clamp((t - 0.07) / 0.12, 0, 1))) * (1 - easeInOut(clamp((t - 0.25) / 0.25, 0, 1)));
      lean += t < 0.07 ? -0.15 : 0.35 * (1 - clamp((t - 0.17) / 0.33, 0, 1)); stance = t < 0.07 ? STANCE.windA : STANCE.hitA; face = FACE.strike; reachL = t < 0.07 ? 0.95 : 1.1;
    }
    // The bomb snatched from the belt and dashed on the ground ahead.
    if (s.abil === 'smoke' && t < 0.5) {
      const up = easeOut(Math.min(1, t / 0.08)), dn = easeIn(clamp((t - 0.08) / 0.1, 0, 1)), back = easeInOut(clamp((t - 0.26) / 0.24, 0, 1));
      r = slerpPose(slerpPose(slerpPose(r, SMOKE_UP, up), SMOKE_DN, dn), Pz.r.rest, back);
      const k = dn * (1 - back); lean += -0.12 * up * (1 - dn) + k * 0.5; low += 0.12 * k; twist += (0.35 * up + 0.35 * k) * (1 - back); face = FACE.strike; reachR = lerp(1, 1.1, k); stance = k > 0.1 ? STANCE.hitA : STANCE.stand;
    }
  }
  if (s.dashing) { lean += 0.5; face = FACE.strike; }

  // End of a round: winners throw their paws up and hop; losers hang their heads.
  const cheer = lying || speed > 0.6 ? 0 : (s.cheer || 0);
  if (cheer > 0) {
    const ct = s.cheerT || 0, pump = 0.5 + 0.5 * Math.sin(ct * 7), up = easeOut(Math.min(1, ct / 0.35));
    r = slerpPose(r, slerpPose(CHEER_R0, CHEER_R1, pump), up); l = slerpPose(l, slerpPose(CHEER_L0, CHEER_L1, pump), up);
    hop = Math.max(0, Math.sin(ct * 7 - 1.4)) ** 2 * 0.15 * up; low += Math.max(0, -Math.sin(ct * 7 - 1.4)) * 0.07 * up;
    lean -= 0.12 * up; headUp += 0.3 * up; twist = Math.sin(ct * 3.5) * 0.2 * up; reachR = reachL = 1; face = FACE.cheer; stance = STANCE.cheer;
  } else if (cheer < 0) {
    const ct = s.cheerT || 0, dn = easeInOut(Math.min(1, ct / 0.9));
    r = slerpPose(r, SLUMP_R, dn); l = slerpPose(l, SLUMP_L, dn);
    lean += 0.22 * dn; headDown = 0.5 * dn + Math.sin(ct * 0.9) * 0.04; twist = 0; face = FACE.sad; stance = STANCE.slump;
  }
  if (s.stunned) { r = LIMP; l = LIMP; roll += Math.sin(s.t * 16) * 0.16; lean += Math.sin(s.t * 11) * 0.06; stance = { r: 0.04, l: -0.04, wide: 1.2, low: 0.04 }; face = FACE.hurt; }

  // Getting hit: thrown away from the blow, then a springy settle.
  const ht = s.hurtT;
  const hurt = ht >= 0 && ht < 0.55 ? 1.5 * (s.hurtK ?? 1) * Math.sin(Math.min(1, ht / 0.05) * Math.PI / 2) * Math.exp(-ht * 8) * Math.cos(Math.max(0, ht - 0.05) * 13) : 0;
  const hPF = s.hurtPF ?? -1, hPR = s.hurtPR ?? 0;
  if (ht >= 0 && ht < 0.3 && !lying) { face = FACE.hurt; low += 0.05 * Math.max(0, hurt); }
  const still = speed < 0.3 && s.swingT < 0 && !(s.draw > 0) && !s.blocking && !s.lungeC && !s.nocking && !cheer && !lying;
  const fid = still ? fidgetOffsets(s.fidget, s.fidgetT) : null;
  // Each has a habit of its own: the wolf raps sword on shield, the badger stands the maul on its head and leans, the hare
  // spins its knives, the fox looks back over a shoulder, the mole sets its goggles straight, the beaver looks about and
  // slaps its tail on the ground, twice.
  let tailSlap = 0;
  if (still && s.fidget === 'own' && s.fidgetT >= 0 && s.fidgetT < HABIT) {
    const t = s.fidgetT, k = easeInOut(ramp(0, 0.4, t)) * (1 - easeInOut(ramp(HABIT - 0.5, HABIT, t)));
    if (c.sp === 'wolf') {
      const rap = t > 0.45 && t < 1.65 ? Math.max(0, Math.sin(((t - 0.45) / 0.4) * TAU - Math.PI / 2)) : 0;
      r = slerpPose(r, slerpPose(RAP_OUT, RAP_IN, easeIn(rap)), k); l = slerpPose(l, RAP_L, k); twist += (0.12 - 0.1 * rap) * k; low += 0.015 * rap; face = rap > 0.3 ? FACE.fight : face; reachR = lerp(reachR, 0.95, k);
    } else if (c.sp === 'badger') { r = slerpPose(r, PROP, k); lean += 0.16 * k; low += 0.03 * k; headUp += 0.12 * k; roll += Math.sin(t * 1.7) * 0.02 * k; reachR = lerp(reachR, 0.98, k); }
    else if (c.sp === 'hare') {
      const turn = easeInOut(clamp((t - 0.3) / 0.9, 0, 1)) * TAU * 2, spin = (p) => [p[0], p[1].clone().applyAxisAngle(XA, -turn), V(0, -0.2, -1).normalize()];
      r = slerpPose(r, t > 0.28 && t < 1.25 ? spin(FLIP_R) : FLIP_R, k); l = slerpPose(l, t > 0.28 && t < 1.25 ? [FLIP_L[0], FLIP_L[1].clone().applyAxisAngle(XA, -turn), V(0, -0.2, -1).normalize()] : FLIP_L, k); low += 0.02 * Math.max(0, Math.sin(t * 12)) * k;
    } else if (c.sp === 'mole') { l = slerpPose(l, GOGGLE, k); reachL = lerp(reachL, 0.82 + Math.sin(t * 17) * 0.03 * (t > 0.5 && t < 1.4 ? 1 : 0), k); headDown += 0.16 * k; lean += 0.05 * k; face = t > 0.5 && t < 1.5 ? FACE.out : face; }
    else if (c.sp === 'beaver') {
      habitYaw = Math.sin(clamp((t - 0.2) / 1.6, 0, 1) * TAU) * 0.6 * k; headUp += 0.08 * k;
      for (const at of [0.7, 1.15]) { const u = (t - at) / 0.32; if (u > 0 && u < 1) tailSlap += Math.sin(u * Math.PI) * 1.1 * (u < 0.45 ? 1 : -0.6); }
    }
    else { twist += -0.5 * k; headUp += 0.08 * k; habitYaw = -0.75 * k; }
  }
  if (fid && fid.arm) r = [r[0].clone().applyAxisAngle(XA, fid.arm), r[1].clone().applyAxisAngle(XA, fid.arm * 1.4), ...(r[2] ? [r[2]] : [])];
  if (dead) { const k = easeInOut(clamp(s.deadT / 0.4, 0, 1)); r = slerpPose(r, SPRAWL_R, k * 0.8); l = slerpPose(l, SPRAWL_L, k * 0.8); face = FACE.out; if (bow) twist *= 1 - k; }
  // Going down: the knees give, the body folds against the fall, and it all flops once as they land; then the limbs lie
  // where the ground lets them, not stuck up in the air.
  const fallT = dead && downT < 0 ? s.deadT : downT >= 0 && downT < 0.9 ? downT : -1;
  if (fallT >= 0) {
    const way = FALLEN[s.fall || 'back'], kf = easeIn(Math.min(1, fallT / 0.4)), mid = Math.sin(Math.PI * Math.min(1, fallT / 0.46)), af = fallT - 0.4, flop = af > 0 ? Math.exp(-af * 8) * Math.sin(af * 24) : 0, fade = downT >= 0 ? 1 - ramp(0.6, 0.9, downT) : 1;
    lean += ((way[0] < 0 ? 0.42 : way[0] > 0 ? -0.3 : 0.1) * mid + (way[0] < 0 ? 0.16 : -0.14) * flop) * fade;
    roll += -(way[1] || 0) * (0.28 * mid - 0.12 * flop) * fade; low += 0.13 * mid * fade; headDown += (way[0] < 0 ? 0.3 : -0.15) * mid - 0.3 * flop;
    // Which way is up, to someone lying like that; the arms lose whatever of it they have.
    _q0.setFromEuler(_e.set(way[0] * kf, 0, way[1] * kf)).invert(); _t.set(0, 1, 0).applyQuaternion(_q0);
    const set = easeInOut(clamp((fallT - 0.2) / 0.34, 0, 1)) * fade, drape = (pose, sg) => { const a = pose[0].clone(), up = a.dot(_t), high = Math.max(0, _t.x * sg); a.addScaledVector(_t, (-Math.max(0, up) - 0.1 - 0.75 * high + 0.25 * Math.abs(flop)) * set); a.z += 0.35 * high * set; return [a.normalize(), pose[1].clone().addScaledVector(_t, -pose[1].dot(_t) * 0.92 * set).normalize()]; };
    r = drape(r, -1); l = drape(l, 1);
  }
  if (s.hp != null && s.hp < 0.35 && still && !s.stunned) { lean += 0.1; low += 0.02; } // badly hurt: hunched

  // ---------------- going: which way, and the body's part in it ----------------
  if (speed > 0.25) {
    // (Turned toward it, so that going the other way swings the stride round rather than flipping it.)
    const want = Math.atan2(-vs, vf);
    m.dir = fresh || m.dir == null ? want : m.dir + clamp(wrap(want - m.dir) * (1 - Math.exp(-16 * dt)), -14 * dt, 14 * dt);
  }
  const dir = wrap(m.dir ?? 0), dx = Math.sin(dir), dz = Math.cos(dir);
  if (m.back === undefined) m.back = false;
  if (Math.abs(dir) > 1.95) m.back = true; else if (Math.abs(dir) < 1.6) m.back = false;
  const hipWant = clamp((m.back ? wrap(dir - Math.PI) : dir) * 0.62, -0.85, 0.85) * w;
  m.hy = fresh ? hipWant : follow(m.hy, hipWant, 11, dt);
  // Into a start, back against a stop.
  m.vlf = fresh ? vf : follow(m.vlf, vf, 5.5, dt); m.vls = fresh ? vs : follow(m.vls, vs, 5.5, dt);
  const pushF = clamp((vf - m.vlf) * 0.055, -0.28, 0.28), pushS = clamp((vs - m.vls) * 0.05, -0.22, 0.22);
  const L = Math.max(0.3, cycleOf(c.sp, speed)), S = Math.min(G.reach * (s.charging ? 1.1 : 1), L * 0.64), d = S / L;
  const offs = [0, G.off];
  // Lowest with the weight on a foot, highest between.
  const mid = G.off < 0.3 ? Math.cos(TAU * (pu - d / 2 + G.off / 2)) : Math.cos(TAU * 2 * (pu - d / 2));
  const bob = -G.bob * mid * w * Math.min(1, 0.35 + k01 * 0.75) + Math.sin(s.t * 2.1) * 0.005 * (1 - w);
  const side = Math.cos(TAU * (pu - d / 2)); // +1 over the right foot
  // Settle onto one leg while looking around. Keep the feet planted and counterbalance at the shoulders.
  const settle = still && !air && !s.stunned ? 0.34 * Math.sin(s.t * 1.55 + sc * 4) + (fid?.shift || 0) : 0;
  m.shift = fresh ? settle : follow(m.shift, settle, 8, dt);
  const swayX = -side * G.sway * w + m.shift * F.hipX * 0.36;
  const rollW = side * G.roll * w * Math.min(1, k01 + 0.3) - m.shift * 0.075;
  const stepTwist = Math.cos(TAU * pu) * G.twist * w * Math.min(1, k01 + 0.2) * (G.off < 0.3 ? 0.4 : 1) * (m.back ? -1 : 1);
  if (w > 0.01 && !busyFight) lean += G.lean * (vf / run) * w;
  else if (w > 0.01) lean += G.lean * 0.45 * (vf / run) * w;
  lean += pushF; roll += pushS + clamp(vs / run, -1, 1) * 0.1 * w - (s.bank || 0) * 1.2;
  if (G.off < 0.3) lean += -Math.sin(TAU * (pu - d / 2)) * 0.12 * w * Math.min(1, k01); // a bounding hare rocks fore and aft
  if (air) { lean += clamp((s.vy ?? 0) * -0.02, -0.12, 0.16) + 0.06 * clamp(vf / run, -1, 1); }

  // Nothing snaps: the body eases into its turns, so strikes that chain, or a swing that becomes a lunge, flow on.
  const bodyRate = s.swingT >= 0 || s.kickT >= 0 || s.lunging ? 32 : 18;
  if (ease) { twist = m.twS = follow(m.twS, twist, bodyRate, dt); lean = m.lnS = follow(m.lnS, lean, bodyRate, dt); roll = m.rlS = follow(m.rlS, roll, 22, dt); }
  else { m.twS = twist; m.lnS = lean; m.rlS = roll; }
  for (const k of ['r', 'l', 'wide', 'low']) m.st[k] = fresh ? stance[k] : follow(m.st[k], stance[k], s.swingT >= 0 || s.lunging ? 24 : 12, dt);

  m.dk = fresh ? 0 : follow(m.dk || 0, s.dashing && !lying ? 1 : 0, s.dashing ? 30 : 16, dt);
  m.lk = fresh ? 0 : follow(m.lk || 0, s.lunging && !air && !lying && speed > 4 ? 1 : 0, s.lunging ? 30 : 12, dt);
  // Down on landing, then up: how deep the knees take it.
  if (m.wasAir && !air && !lying) m.py.v -= clamp(Math.abs(m.lastVy || 5) * 0.22, 0.4, 2.2);
  if (!m.wasAir && air && (s.vy ?? 1) > 1) m.py.v += 0.5;
  m.wasAir = air; m.lastVy = s.vy ?? m.lastVy;
  const lowAll = (m.st.low + low + (w > 0.3 && !busyFight ? 0.012 * k01 : 0)) * sc;
  const py = fresh ? (m.py.x = -lowAll) : spring(m.py, -lowAll, 240, 22, dt);

  // ---------------- hips, chest, head ----------------
  const liePose = downT >= 0 ? 1 : 0;
  const hips = B.hips, chest = B.chest, head = B.head;
  const backK = Math.sin(lean) * 0.1 * sc; // the hips go back a little as the chest comes forward
  hips.position.set(swayX, F.hipY + py + bob, -backK + (m.st.r + m.st.l) * 0.5 * (1 - w));
  hips.quaternion.setFromEuler(_e.set(lean * 0.35 + hurt * 0.12 * hPF, m.hy * 0.75 + stepTwist + twist * 0.3, rollW * 0.9 + roll * 0.35 - hurt * 0.1 * hPR));
  chest.position.set(0, F.chestY - F.hipY, 0).applyQuaternion(hips.quaternion).add(hips.position);
  const breath = Math.sin(s.t * (2.1 + 2 * Math.min(1, k01)) + c.F.s) * (0.5 + 0.5 * (1 - w));
  _e.set(lean + breath * 0.012 + hurt * 0.42 * hPF, twist - stepTwist * 0.8, -rollW * 0.75 + roll - hurt * 0.38 * hPR);
  chest.quaternion.setFromEuler(_e);
  chest.scale.set(1 + breath * 0.012, 1 + breath * 0.006, 1 + breath * 0.016);
  // A point of the standing body, carried by the chest.
  const onChest = (x, y, z, out) => out.set(x, y - F.chestY, z).applyQuaternion(chest.quaternion).add(chest.position);
  onChest(0, F.neckY, 0, head.position);
  const busyHead = s.swingT >= 0 || drawK > 0 || s.charging || s.lungeC;
  const headYaw = (bow ? 0 : twist * 0.4) + habitYaw + (fid ? fid.headYaw : 0) + (busyHead || lying ? 0 : (s.look || 0) * 0.85);
  let hx = (cheer ? 0 : -(s.pitch || 0) * 0.55) + Math.sin(s.t * 1.3) * 0.025 * (1 - w) - hurt * 0.4 * Math.min(0, hPF) * -1 - howlUp * 0.75 + headDown - headUp + lean * 0.22 + (mid * 0.035 * w) + (fid ? -0.16 * fid.sniff + Math.sin(s.t * 26) * 0.03 * fid.sniff : 0);
  let hr = -rollW * 0.35 + roll * 0.25 + hurt * 0.22 * (hPR || 0.5), hyaw = headYaw + Math.sin(s.t * 0.7) * 0.06 * (1 - w) - stepTwist * 0.15 + hurt * 0.2 * hPR;
  if (downT >= 0) { hx = -0.75 * crawlK + Math.sin(s.t * 2.2) * 0.06 * crawlK; hyaw = headYaw * 0.4 + Math.sin(ph) * 0.12; hr = 0; }
  if (s.stunned) hr += Math.sin(s.t * 13) * 0.25;
  if (dead && downT < 0) { const k = ramp(0, 0.4, s.deadT); hx = lerp(hx, -0.35, k); hr += 0.3 * k; }
  if (!ease) m.hq = null;
  _q0.setFromEuler(_e.set(hx, hyaw, hr));
  if (m.hq && ease) m.hq.slerp(_q0, 1 - Math.exp(-(hurt ? 40 : 20) * dt)); else m.hq = _q0.clone();
  head.quaternion.copy(m.hq);

  // ---------------- arms ----------------
  const busyArms = lying || s.helping || s.swingT >= 0 || drawK > 0 || s.blocking || s.charging || s.lungeC || s.nocking || s.building || cheer || s.kickT >= 0 && s.kickT < 0.46;
  const pump = busyArms ? 0 : -Math.cos(ph) * 0.5 * w * Math.min(1, 0.3 + k01) * (G.off < 0.3 ? 0.4 : 1) * (m.back ? 0.5 : 1);
  const flap = air && !busyArms ? (bow ? -0.2 : lerp(-0.25, -0.75, clamp(0.5 - (s.vy ?? 0) * 0.12, 0, 1))) * m.air : 0;
  const haft = HAFT[c.sp];
  for (const [i, n, sg, pose0, reach0] of [[0, 'R', -1, r, reachR], [1, 'L', 1, l, reachL]]) {
    // Archers' and two-handed weapons go as one; free arms pump against the legs, the weapon staying put as they do.
    const swing = (bow ? 0.2 : haft ? 0.22 : c.sp === 'wolf' && sg > 0 ? 0.3 : sg) * pump + flap * (c.sp === 'wolf' && sg > 0 ? 0.4 : 1), wSwing = flap * 0.7 + (bow || haft ? 0.2 * pump : 0.12 * sg * pump);
    _a.copy(pose0[0]).applyAxisAngle(XA, swing).applyAxisAngle(YA, twist);
    _w.copy(pose0[1]).applyAxisAngle(XA, wSwing).applyAxisAngle(YA, twist);
    // (A thrust holds the weapon along the arm, so the paw is turned on its own; see slerpPose.)
    aimArm(B['hand' + n], pose0[2] ? _k.copy(pose0[2]).applyAxisAngle(XA, swing).applyAxisAngle(YA, twist) : _a, _w);
    const q = B['hand' + n].quaternion, ad = m.ad[i];
    // (A two-handed blow is let go at its own pace, so the haft keeps to the blow's arc instead of cutting across it.)
    const quick = haft && striking ? 2.8 : 1;
    if (m.q[i] && ease) m.q[i].rotateTowards(q, dt * 28 * quick); else m.q[i] = q.clone();
    q.copy(m.q[i]);
    if (m.adOn && ease) { const ang = ad.angleTo(_a); if (ang > 1e-4) slerpDir(ad, _a, Math.min(1, (dt * 24 * quick) / ang), _t), ad.copy(_t).normalize(); } else ad.copy(_a);
    const want = reach0 - 0.06 * w * Math.abs(pump) - Math.max(0, hurt) * 0.12;
    m.reach[i] = ease ? follow(m.reach[i], want, 26, dt) : want;
    // The paw's place, from the shoulder along the arm's line; the shoulder lifts and rolls forward with it.
    const dirn = ad, hand = B['hand' + n];
    onChest(sg * F.shX, F.shY, F.shZ, _s);
    _s.y += Math.max(0, dirn.y) * 0.035 * sc; _s.x -= sg * Math.abs(dirn.x * sg < 0 ? dirn.x : 0) * 0.04 * sc; _s.z += clamp(dirn.z, -0.4, 1) * 0.025 * sc;
    (c.sh || (c.sh = [V(0, 0, 0), V(0, 0, 0)]))[i].copy(_s);
    hand.position.copy(_s).addScaledVector(dirn, F.paw * m.reach[i]);
  }
  m.adOn = true;
  // Two-handed: the left paw holds the haft behind the right one, at the spot its arm reaches best without going
  // through the body, sliding rather than jumping.
  if (haft) {
    const on = !(s.helping || cheer > 0 || s.stunned || lying || s.building || (xb && xb.free));
    m.haftK = m.haftK == null ? (on ? 1 : 0) : clamp(m.haftK + (on ? 1 : -1) * dt * 8, 0, 1);
    if (m.haftK > 0) {
      const R = B.handR.position, wd = _w.set(0, 0, 1).applyQuaternion(B.handR.quaternion), sh = c.sh[1], cy = chest.position.y;
      let best = haft[0], bs = 1e9;
      for (let g = haft[0]; g <= haft[1] + 1e-6; g += 0.02) {
        const x = R.x - wd.x * g, y = R.y - wd.y * g, z = R.z - wd.z * g, bx = x - chest.position.x, bz = z - chest.position.z;
        const inside = y < cy + 0.22 ? 1.25 - (bx / 0.36) ** 2 - (bz / 0.31) ** 2 : 1.2 - (bx / 0.32) ** 2 - ((y - F.hy) / 0.28) ** 2 - (bz / 0.29) ** 2;
        const e = Math.abs(Math.hypot(x - sh.x, y - sh.y, z - sh.z) - F.paw * 0.98) + Math.max(0, inside) * 0.6 - g * 0.15;
        if (e < bs) { bs = e; best = g; }
      }
      m.haftG = m.haftG == null ? best : m.haftG + (best - m.haftG) * Math.min(1, dt * 12);
      const T = _d.copy(R).addScaledVector(wd, -m.haftG), hl = B.handL;
      _k.copy(T).sub(sh).normalize();
      _q0.copy(hl.quaternion); aimArm(hl, _k.clone(), wd.clone());
      _q1.copy(hl.quaternion); hl.quaternion.copy(_q0).slerp(_q1, easeInOut(m.haftK));
      hl.position.lerp(T, easeInOut(m.haftK));
    }
  }
  // A weapon has weight: it comes round a moment after the paw does, and swings past.
  for (const [i, n] of [[0, 'R'], [1, 'L']]) {
    const hand = B['hand' + n], wb = B['wpn' + n], g = m.wq[i];
    if (!g.q || !ease || bow || (i && c.sp === 'wolf')) { g.q = (g.q || new THREE.Quaternion()).copy(hand.quaternion); g.w = 0; wb.quaternion.identity(); continue; }
    // (Less for knives, more for a maul.)
    const rate = c.sp === 'hare' ? 60 : haft ? 30 : 38;
    const ang = g.q.angleTo(hand.quaternion);
    g.q.slerp(hand.quaternion, 1 - Math.exp(-rate * dt));
    if (g.q.angleTo(hand.quaternion) > 0.5) g.q.rotateTowards(hand.quaternion, g.q.angleTo(hand.quaternion) - 0.5);
    wb.quaternion.copy(hand.quaternion).invert().multiply(g.q);
  }
  // A maul lands face first: its head turns in the paws to lie along the blow.
  const turn = FACING[c.sp];
  if (turn) {
    const g = m.wq[0], st = (m.roll ||= { axle: V(0, 0, 0), head: V(0, 0, 0) });
    if (!ease) st.mode = undefined;
    if (faceOn && !turn[faceOn]) faceOn = null;
    if (faceOn && st.mode !== faceOn) st.axle.copy(turn[faceOn]);
    // Wound up for the blow it's meant to be; as it lands, the way the head is really going.
    _w.set(0, 0, 1).applyQuaternion(g.q);
    const at = _a.copy(B.handR.position).addScaledVector(_w, turn.at);
    if (striking && ease && dt > 0) {
      const v = _s.copy(at).sub(st.head).multiplyScalar(1 / dt);
      _k.crossVectors(_w, v);
      const sp = _k.length();
      if (sp > 2) st.axle.lerp(_k.multiplyScalar((_k.dot(st.axle) < 0 ? -1 : 1) / sp), 1 - Math.exp(-Math.min(sp, 12) * 4 * dt)).normalize();
    }
    st.head.copy(at);
    const ang = faceOn ? rollTo(st, faceOn, rollOf(g.q, st.axle), dt, 12) : rollTo(st, 'rest', turn.rest, dt, 8);
    B.wpnR.quaternion.multiply(_q1.setFromAxisAngle(ZA, ang));
  }
  {
    const mending = s.building && !lying;
    m.malK = fresh ? (mending ? 1 : 0) : clamp((m.malK || 0) + (mending ? 1 : -1) * dt * 8, 0, 1);
    parts.mallet.visible = m.malK > 0.4;
    parts.mallet.scale.setScalar(Math.max(0.01, ramp(0.35, 0.8, m.malK)) * 1.15);
    B.wpnR.scale.setScalar(bow ? 1 : Math.max(0.001, 1 - ramp(0.1, 0.5, m.malK)));
  }
  if (B.bolt) {
    const on = (b, v) => b.scale.setScalar(v ? 1 : 0.001);
    on(B.bolt, !xb || xb.loaded); on(B.strD, !xb || xb.drawn); on(B.strS, xb && !xb.drawn); on(B.carry, xb && xb.carry && !lying);
  }
  for (const [i, n, sg] of [[0, 'R', -1], [1, 'L', 1]]) {
    const hand = B['hand' + n], half = F.paw * 0.55;
    // Elbows out, down and back.
    const pole = _w.set(sg * 0.75, -0.75, -0.55).applyQuaternion(chest.quaternion).clone();
    const front = _a.set(0, 0, 1).applyQuaternion(hand.quaternion).clone();
    limb(B['arm' + n], B['fore' + n], c.sh[i], hand.position, half, half, pole, front, 1.35);
  }

  // ---------------- legs ----------------
  const wx = s.wx ?? 0, wz = s.wz ?? 0, wy = s.wy ?? 0;
  const st = m.st;
  for (const [i, n, sg] of [[0, 'R', -1], [1, 'L', 1]]) {
    const ft = m.foot[i], fw = i ? st.l : st.r;
    const baseX = sg * F.hipX * lerp(st.wide, G.wide * (s.blocking ? 1.1 : 1), wf);
    // Where this foot would like to be, standing.
    const ix = baseX, iz = fw * sc, toe = sg * 0.14 + (bow ? -0.25 * (i ? 0.4 : 1) * (1 - wf) : 0);
    // Planted in the world; it steps when the body has moved or turned too far from over it.
    const iwx = wx + ix * cyaw + iz * syaw, iwz = wz - ix * syaw + iz * cyaw;
    if (ft.x === undefined || fresh || lying || Math.hypot(ft.x - iwx, ft.z - iwz) > 1) { ft.x = iwx; ft.z = iwz; ft.yaw = yaw + toe; ft.step = -1; }
    let px, pz, pyaw, pup = 0, ppitch = 0;
    if (wf > 0.5 || m.air > 0.5) { ft.follow = true; ft.step = -1; }
    if (ft.step >= 0) {
      ft.step += dt / ft.dur;
      const u = Math.min(1, ft.step), e = easeInOut(u);
      ft.x = lerp(ft.sx, iwx, e); ft.z = lerp(ft.sz, iwz, e); ft.yaw = ft.syaw + wrap(yaw + toe - ft.syaw) * e;
      pup = Math.sin(u * Math.PI) * (0.035 + ft.far * 0.12) * sc * 1.4; ppitch = Math.sin(u * Math.PI) * 0.5 * (1 - u);
      if (u >= 1) ft.step = -1;
    } else if (!ft.follow) {
      const err = Math.hypot(ft.x - iwx, ft.z - iwz), ya = Math.abs(wrap(yaw + toe - ft.yaw)), other = m.foot[1 - i];
      ft.wait = err > 0.02 || ya > 0.12 ? (ft.wait || 0) + dt : 0;
      const urgent = s.swingT >= 0 || s.lunging || s.lungeC || s.blocking || (ht >= 0 && ht < 0.4);
      if ((err > 0.12 || ya > 0.5 || ft.wait > (urgent ? 0.02 : 0.3)) && (err > 0.02 || ya > 0.12) && !(other.step >= 0 && other.step < (urgent ? 0.3 : 0.65))) { ft.step = 0; ft.sx = ft.x; ft.sz = ft.z; ft.syaw = ft.yaw; ft.far = Math.min(0.4, err); ft.dur = urgent ? 0.11 : clamp(0.14 + err * 0.25, 0.14, 0.24); }
    }
    const rx = ft.x - wx, rz = ft.z - wz;
    px = rx * cyaw - rz * syaw; pz = rx * syaw + rz * cyaw; pyaw = wrap(ft.yaw - yaw);
    // Going: the foot's place in its stride.
    const g = footAt(frac(pu + (i ? offs[1] : 0)), d, S, L, G.lift * sc * Math.min(1, 0.35 + k01 * 0.75) * (s.charging ? 1.2 : 1));
    const chy = Math.cos(m.hy), shy = Math.sin(m.hy), gx = baseX * chy + dx * g[0], gz = -baseX * shy + dz * g[0];
    let fx = lerp(px, gx, wf), fz = lerp(pz, gz, wf), fy = lerp(pup, g[1], wf), fyaw = lerp(pyaw, m.hy + sg * 0.06, wf), fpitch = lerp(ppitch, g[2] * (m.back ? -0.4 : 1) * Math.min(1, 0.3 + k01), wf);
    // On the ground it stays where it came down, however the body turns or slows over it (within reason), and makes up the
    // difference while it's in the air.
    if (wf >= 0.5 && m.air < 0.3 && !lying && m.dk < 0.1 && m.lk < 0.1 && dt > 0 && !s.stunned) {
      const ax = wx + fx * cyaw + fz * syaw, az = wz - fx * syaw + fz * cyaw;
      if (g[3]) {
        if (!ft.lock) { ft.lock = true; ft.lx = ax + (ft.ox || 0); ft.lz = az + (ft.oz || 0); }
        let ex = ft.lx - ax, ez = ft.lz - az; const e = Math.hypot(ex, ez), most = 0.15 * sc;
        if (e > most) { ex *= most / e; ez *= most / e; ft.lx = ax + ex; ft.lz = az + ez; }
        ft.ox = ex; ft.oz = ez;
      } else { ft.lock = false; const k = Math.exp(-dt * 15); ft.ox = (ft.ox || 0) * k; ft.oz = (ft.oz || 0) * k; }
      fx += ft.ox * cyaw - ft.oz * syaw; fz += ft.ox * syaw + ft.oz * cyaw;
    } else { ft.lock = false; ft.ox = ft.oz = 0; }
    if (ft.follow && wf < 0.5 && m.air < 0.5) { ft.follow = false; }
    if (wf >= 0.5 || m.air >= 0.5) { ft.x = wx + fx * cyaw + fz * syaw; ft.z = wz - fx * syaw + fz * cyaw; ft.yaw = yaw + fyaw; }
    // In the air: springing up they trail, at the top they tuck, coming down they reach.
    if (m.air > 0.01) {
      const vy = s.vy ?? 0, rise = ramp(0.5, 5, vy), fall = ramp(-1, -7, vy), tuck = 1 - Math.max(rise, fall);
      const hopper = c.sp === 'hare' ? 1 : 0, lead = hopper ? 0 : (i ? 1 : -1);
      const ay = (0.02 * rise + (0.13 + 0.035 * lead) * tuck + 0.03 * fall) * sc, az = (-0.1 * rise + lead * 0.07 + (0.05 + 0.06 * hopper) * tuck + 0.07 * fall) * sc, ap = 0.9 * rise + 0.35 * tuck - 0.25 * fall;
      fx = lerp(fx, baseX, m.air); fy = lerp(fy, ay, m.air); fz = lerp(fz, az, m.air); fyaw = lerp(fyaw, sg * 0.1, m.air); fpitch = lerp(fpitch, ap, m.air);
    }
    // A bound: stretched out, legs trailing. A lunge: the front foot thrown ahead, the back one driving.
    if (m.dk > 0.01) { fx = lerp(fx, baseX * 0.8, m.dk); fy = lerp(fy, (0.12 + (i ? 0.035 : 0)) * sc, m.dk); fz = lerp(fz, (-0.3 - (i ? 0.06 : 0)) * sc, m.dk); fyaw = lerp(fyaw, 0, m.dk); fpitch = lerp(fpitch, 1.25, m.dk); }
    if (m.lk > 0.01) { const lead = c.sp === 'hare' ? (i ? 0.16 : 0.22) : i ? -0.27 : 0.25; fx = lerp(fx, baseX * 1.05, m.lk); fy = lerp(fy, (i ? 0.015 : 0.045) * sc, m.lk); fz = lerp(fz, lead * sc, m.lk); fyaw = lerp(fyaw, sg * 0.12, m.lk); fpitch = lerp(fpitch, i ? 0.6 : -0.2, m.lk); }
    // Feet find the slope of the ground.
    if (s.ground && !lying && m.air < 0.5) fy += clamp(s.ground(wx + fx * cyaw + fz * syaw, wz - fx * syaw + fz * cyaw) - wy, -0.16, 0.2) * (1 - m.air) * (1 - 0.6 * wf * (g[1] > 0.02 ? 1 : 0));
    if (!i && kickUp > 0) { const aim = clamp(-(s.pitch || 0) - 0.25, 0, 1); fx = lerp(fx, -0.03, kickUp); fy = lerp(fy, lerp(0.2, 0.5 - 0.42 * aim, kickOut) * sc, kickUp); fz = lerp(fz, lerp(0.12, 0.46, kickOut) * sc, kickUp); fpitch = lerp(fpitch, lerp(0.4, -1.1, kickOut), kickUp); fyaw = lerp(fyaw, 0, kickUp); }
    if (lying) {
      const idle = 1 - Math.min(1, speed / 0.8), cy = (i ? 1 : -1) * Math.sin(ph) * (1 - idle) * crawlK, up = Math.max(0, cy), k = downT >= 0 ? ramp(0, 0.22, downT) : ramp(0, 0.35, s.deadT);
      fx = lerp(fx, sg * (F.hipX * 1.35 + 0.1 * up + 0.03), k); fy = lerp(fy, (0.02 + 0.15 * up + (i ? 0.03 : 0)) * sc, k); fz = lerp(fz, (downT >= 0 ? 0.0 - 0.03 * crawlK : 0.06) * sc, k); fpitch = lerp(fpitch, 0.7, k); fyaw = lerp(fyaw, sg * 0.5, k);
    }
    // From the sole to the ankle: the heel comes up over the ball of the foot.
    const foot = B['foot' + n], ball = 0.15 * F.L.foot[0] * sc, cp = Math.cos(fpitch), sp1 = Math.sin(fpitch);
    const back = fpitch > 0 ? ball * (1 - cp) : 0, upA = fpitch > 0 ? ball * sp1 : -sp1 * 0.03 * sc;
    foot.position.set(fx + Math.sin(fyaw) * back, fy + F.footH + upA, fz + Math.cos(fyaw) * back);
    foot.quaternion.setFromEuler(_e.set(fpitch, fyaw, 0));
    const hipJ = _s.set(sg * F.hipX, 0, 0).applyQuaternion(hips.quaternion).add(hips.position);
    const kneeOut = lying ? 0.9 : 0.16;
    const pole = _w.set(Math.sin(fyaw) + sg * kneeOut, 0, Math.cos(fyaw)).clone();
    limb(B['thigh' + n], B['shin' + n], hipJ.clone(), foot.position, F.thigh, F.shin, pole, pole, 1.3);
  }

  // ---------------- what trails ----------------
  const world = (x, y, z, o) => { o.x = wx + x * cyaw + z * syaw; o.y = wy + y; o.z = wz - x * syaw + z * cyaw; return o; };
  const lag = (g, x, y, z, k, dd, o) => { world(x, y, z, _k); chase(g, _k.x, _k.y, _k.z, k, dd, ease ? dt : 0); const ox = g.x - _k.x, oy = g.y - _k.y, oz = g.z - _k.z; o.x = ox * cyaw - oz * syaw; o.y = oy; o.z = ox * syaw + oz * cyaw; return o; };
  const gust = s.gust || 0, T = s.t;
  const hl = lag(m.gHead, head.position.x, head.position.y + 0.3, head.position.z, 420, 22, _s);
  // Ears sweep back when running, fold when thrown about, pin back when hit; now and then one flicks.
  if (B.ear0) {
    const long = c.sp === 'hare', round = c.sp === 'badger';
    const fb = clamp(hl.z * (long ? 1.7 : 1.3) + hl.y * (long ? 3.4 : 1.4), -1, 0.7), fs = clamp(hl.x * (long ? 4 : 2), -0.6, 0.6);
    const back = (-0.22 - (face === FACE.strike || face === FACE.hurt ? 0.4 : 0)) * (round ? 0.4 : 1) * Math.max(w * 0.6, face === FACE.strike || face === FACE.hurt ? 1 : 0) - Math.max(0, hurt) * 0.5 - (cheer < 0 ? (long ? 0.9 : 0.4) : 0) - (lying ? 0.5 : 0);
    for (let i = 0; i < 2; i++) {
      const e = B['ear' + i], sg = i ? 1 : -1, ftk = (T + i * 2.9) % (5.3 + i * 1.9), flick = ftk < 0.3 && !lying ? Math.sin((ftk / 0.3) * TAU) * 0.35 * (1 - w) : 0;
      const wind = Math.sin(T * 5 + i * 1.3) * 0.04 * gust;
      e.rotation.set((back + fb) * (long ? 0.5 : 1) + wind, 0, fs * 0.6 - sg * flick + (long && cheer < 0 ? -sg * 0.2 : 0));
      if (long) { const b1 = B['ear' + i + 'b'], b2 = B['ear' + i + 'c']; b1.rotation.set((back + fb) * 0.75 - 0.05, 0, fs * 0.7 - sg * 0.04); b2.rotation.set((back + fb) * 0.9 + Math.sin(T * 1.7 + i) * 0.04 - 0.08, 0, fs * 0.8 - sg * 0.1 - sg * flick * 0.6); }
    }
  }
  if (B.tail0) {
    const fox = c.sp === 'fox', pad = c.sp === 'beaver', tl = lag(m.gTail, -Math.sin(m.hy) * 0.5, hips.position.y, hips.position.z - Math.cos(m.hy) * 0.6 * sc, 150, 11, _s);
    let wag = cheer > 0 ? Math.sin(T * 14) * 0.5 : cheer < 0 || lying ? Math.sin(T * 1.5) * 0.04 : Math.sin(T * 2.4) * (0.16 + 0.05 * (fid ? 1 : 0)) * (1 - w) + Math.sin(ph) * 0.1 * w;
    if (pad) wag *= 0.45;
    const sideways = clamp(tl.x * 1.9, -0.9, 0.9), up = clamp(tl.y * -1.2 + (w * k01) * (fox ? 0.1 : 0.32) + (air ? 0.25 : 0) + (s.blocking || s.lungeC ? 0.12 : 0) - (cheer < 0 ? 0.35 : 0) + (busyFight ? 0.1 : 0) - (lying ? 1.5 : 0), -1.5, 0.9)
      // (A beaver's paddle slaps the ground as a barricade goes up, and on a cheer.)
      + (pad ? -0.2 + tailSlap + (s.abil === 'barricade' && s.abilT >= 0 && s.abilT < 0.5 ? Math.sin(Math.min(1, s.abilT / 0.5) * Math.PI) * 0.9 : 0) : 0);
    for (let i = 0; i < 4; i++) {
      const b = B['tail' + i], k = 0.2 + i * 0.12;
      b.rotation.set((i === 0 ? up * 0.7 : up * 0.22) + Math.sin(T * 2.1 - i * 0.8) * 0.035 + Math.sin(ph * 2 - i * 0.9) * 0.05 * w, sideways * k * 1.4 + wag * k * 1.3 * Math.cos(i * 0.55) + (i === 0 ? -twist * 0.3 : 0), 0);
    }
  }
  // The cape hangs from the shoulders, streams behind a runner, lifts in a fall, and ripples.
  {
    const cl = lag(m.gCape, chest.position.x, chest.position.y - 0.05, chest.position.z - 0.25, 95, 9, _s), z1 = cl.z, y1 = cl.y, x1 = cl.x;
    const c2 = lag(m.gCape2, chest.position.x, chest.position.y - 0.35, chest.position.z - 0.35, 60, 7.5, _s);
    const g2 = lying ? 0.2 : 1, flow = clamp(-z1 * 0.9 + y1 * 0.8 + w * k01 * 0.2 + (air ? 0.12 : 0) + gust * 0.16 + 0.05 + (s.charging ? 0.2 : 0), -0.05, 1.2) * g2, flow2 = clamp(-c2.z * 0.55 + c2.y * 0.8 + gust * 0.1, 0, 0.7) * g2;
    const sd = clamp(x1 * 1.4, -0.7, 0.7), sd2 = clamp(c2.x * 1.1, -0.6, 0.6), amp = (0.04 + 0.09 * w * k01 + 0.07 * gust) * g2;
    // It hangs straight down however the body leans, as far as the back lets it.
    // (Backing up, the legs come at it, so it's held clear of them.)
    B.cape0.rotation.set(Math.max(0.02 + (vf < -0.5 ? 0.16 * w : 0), flow * 0.72 - (lying ? 0 : lean * 0.85)) + Math.sin(T * 8.5) * amp * 0.5, 0, sd * 0.5 - roll * 0.4 + Math.sin(T * 5.2) * amp * 0.4);
    B.cape1.rotation.set(flow * 0.24 + flow2 * 0.45 - 0.04 + Math.sin(T * 8.5 - 1.3) * amp, 0, sd * 0.3 + sd2 * 0.3 + Math.sin(T * 5.2 - 1) * amp * 0.6);
    B.cape2.rotation.set(flow * 0.05 + flow2 * 0.6 - 0.05 + Math.sin(T * 8.5 - 2.6) * amp * 1.4, 0, sd2 * 0.5 + Math.sin(T * 5.2 - 2) * amp);
  }
  if (B.pack) { const pl = lag(m.gPack, chest.position.x, chest.position.y, chest.position.z, 260, 14, _s); B.pack.rotation.set(clamp(pl.y * 1.6 - pl.z * 0.8, -0.3, 0.3), 0, clamp(pl.x * 1.4, -0.25, 0.25) + side * 0.03 * w); B.pack.position.copy(B.pack.userData.home); B.pack.position.y += clamp(pl.y * 0.5, -0.03, 0.03); }

  // ---------------- face ----------------
  const fr = face === FACE.hurt || face === FACE.strike ? 30 : 10;
  for (let i = 0; i < 4; i++) m.face[i] = fresh ? face[i] : follow(m.face[i], face[i], fr, dt);
  const bt = T % 4.3, bt2 = (T + 0.31) % 13.1;
  let open = bt < 0.13 ? 1 - 0.9 * Math.sin((bt / 0.13) * Math.PI) : bt2 < 0.13 ? 1 - 0.9 * Math.sin((bt2 / 0.13) * Math.PI) : 1;
  open = Math.min(open, m.face[3]);
  if (dead) open = Math.max(0.1, Math.min(open, 1 - s.deadT * 5));
  B.eyes.scale.y = open;
  B.jaw.rotation.x = m.face[2] * (c.sp === 'hare' || c.sp === 'mole' || c.sp === 'beaver' ? 0.3 : 0.42) + (w > 0.5 && k01 > 0.6 && face === FACE.calm ? 0.05 + 0.04 * Math.sin(T * 7) : 0);
  B.jaw.position.copy(B.jaw.userData.home); if (c.sp === 'hare' || c.sp === 'mole' || c.sp === 'beaver') B.jaw.position.y -= 0.024 * sc * m.face[2];
  for (const [n, sg] of [['browR', -1], ['browL', 1]]) { const b = B[n]; b.rotation.z = -sg * -m.face[0] * 1; b.position.copy(b.userData.home); b.position.y += m.face[1] * 0.03 * sc; }

  // ---------------- the bow: the string follows the drawing paw, and buzzes after the arrow goes ----------------
  if (bow) {
    const hl1 = B.handL, hr1 = B.handR;
    const free = downT >= 0 || s.helping || s.nocking || s.building || s.charging || s.cheer || dead || (s.abil && s.abilT >= 0 && s.abilT < 1.1) || (s.relT >= 0 && s.relT < 0.4 && drawK <= 0.02);
    const hold = !free && (drawK > 0.02 || carryK > 0.5);
    bow.quaternion.identity();
    if (carryK > 0 && !s.cheer && !dead && downT < 0) {
      // Carried, the bow turns so its string comes in toward the right paw, the lower limb forward.
      _Y.copy(hr1.position).sub(hl1.position).normalize();
      _Z.set(0.75, 1, 0.1).addScaledVector(_Y, -_Y.dot(_Z)).normalize();
      _X.crossVectors(_Y, _Z);
      _qi.setFromRotationMatrix(_M.makeBasis(_X, _Y, _Z));
      _qa.copy(hl1.quaternion).invert().multiply(_qi);
      // (While the right paw is away at the quiver, it stays turned as it was.)
      if ((s.nocking || s.abil === 'smoke' && s.abilT >= 0 && s.abilT < 0.5) && m.bowQ) _qa.copy(m.bowQ); else (m.bowQ || (m.bowQ = new THREE.Quaternion())).copy(_qa);
      bow.quaternion.slerp(_qa, carryK);
    }
    // The right paw in the bow's own space.
    const inBow = () => _d.copy(hr1.position).sub(hl1.position).applyQuaternion(_qi.copy(hl1.quaternion).multiply(bow.quaternion).invert()).clone();
    const nock = hold ? inBow() : null;
    if (nock && drawK <= 0.02) nock.z = bow.userData.restZ;
    const buzz = s.relT >= 0 && s.relT < 0.35 ? Math.sin(s.relT * 75) * Math.exp(-s.relT * 13) * 0.05 : 0;
    // An arrow on its way from the quiver to the string, once the paw has come round in front.
    const carried = s.nocking && s.nockU > 0.8 && downT < 0 && !s.helping && !s.building && !dead && !s.cheer ? inBow() : null;
    updateBow(bow, Math.max(drawK, hold ? 0.06 : 0), nock, hold || !!carried, buzz, carried);
  }

  // ---------------- the whole of it: falls, squash, rocking ----------------
  c.root.rotation.x = c.root.rotation.z = 0; c.root.rotation.y = yaw;
  c.root.position.set(0, hop, 0);
  c.root.scale.set(1, 1, 1);
  // Let the knees absorb the impact. Ease out of the stretch before contact, then compress and recover.
  if (air) {
    const k = (0.045 * ramp(0, 6, s.vy ?? 0) + 0.025 * ramp(0, -4, s.vy ?? 0) * ramp(-8, -4, s.vy ?? 0)) * m.air;
    c.root.scale.set(1 - 0.5 * k, 1 + k, 1 - 0.5 * k);
  } else if (s.landT >= 0 && s.landT < 0.24 && !lying) {
    const k = 0.035 * ramp(0, 0.06, s.landT) * ramp(0.24, 0.06, s.landT);
    c.root.scale.set(1 + k * 0.5, 1 - k, 1 + k * 0.5);
  }
  if (s.dashing) c.root.scale.multiply(_s.set(0.94, 0.95, 1.12));
  if (hurt > 0 && !lying) c.root.scale.multiply(_s.set(1 + 0.05 * hurt, 1 - 0.07 * hurt, 1 + 0.05 * hurt));
  if (kickOut > 0) { c.root.rotation.x = -0.16 * kickOut; c.root.position.z = cyaw * 0.06 * kickOut; c.root.position.x = syaw * 0.06 * kickOut; }
  const fallen = FALLEN[s.fall || 'back'];
  if (downT >= 0 || (s.upT >= 0 && s.upT < 0.5)) {
    // Knocked flat, away from the blow; then over onto the belly to crawl; then, helped up, back onto the feet.
    const lie = downT >= 0 ? easeIn(Math.min(1, downT / 0.38)) : 1;
    const turn = downT >= 0 ? ramp(0.75, 1.25, downT) : 1;
    const up = downT >= 0 ? 0 : easeInOut(s.upT / 0.5);
    // Flat out, a bounce as they land.
    const bounce = downT > 0.38 && downT < 0.62 ? Math.sin(((downT - 0.38) / 0.24) * Math.PI) * 0.09 : 0;
    _q0.setFromEuler(_e.set(fallen[0] * lie, 0, fallen[1] * lie));
    _q1.setFromEuler(_e.set(1.42, 0, Math.sin(ph) * 0.1 * Math.min(1, speed)));
    if (fallen[0] < 0 && turn > 0 && turn < 1) {
      // From the back they roll over a side.
      _q2.setFromEuler(_e.set(0.2, 0, 1.45));
      if (turn < 0.5) _q0.slerp(_q2, turn * 2); else _q0.copy(_q2).slerp(_q1, turn * 2 - 1);
    } else _q0.slerp(_q1, turn);
    if (up > 0) _q0.slerp(_q2.identity(), up);
    c.root.quaternion.setFromEuler(_e.set(0, yaw, 0)).multiply(_q0);
    // The body lies over the spot it stands on: its middle there, and its thickness clear of the ground.
    const k = lie * (1 - up), along = c.height * 0.45 * k;
    _a.set(0, 1, 0).applyQuaternion(c.root.quaternion);
    c.root.position.set(-_a.x * along, (0.2 + 0.06 * turn) * k + bounce, -_a.z * along);
    if (dead) c.root.position.y -= 0.06 * Math.min(1, s.deadT * 3);
  } else if (dead) {
    // Fall away from the blow: backward, forward or onto a side, with a bounce.
    const k = easeIn(Math.min(1, s.deadT / 0.42)), b = s.deadT > 0.42 && s.deadT < 0.64 ? Math.sin(((s.deadT - 0.42) / 0.22) * Math.PI) * 0.06 : 0;
    c.root.rotation.set(fallen[0] * k, yaw, fallen[1] * k, 'YXZ');
    c.root.position.y = 0.06 * k + b;
  }
}
