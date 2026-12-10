// First-person paws and weapons. A pose says where the paw sits in front of the camera, which way
// the weapon points and how far the wrist bends to point it there; the arm is then aimed from a fixed
// shoulder to reach it. Quick presses chain three strikes (A, B, then a heavy C), each driving
// out toward the target; a held press draws back (L.ready) and lets go in a lunging thrust. A short
// smear trails the blade. The bow is drawn for real: it rises to aim, the paw pulls the string back
// while the limbs bend, and on release the string buzzes and the paw flicks away. After each
// shot the paw reaches back over the shoulder for the next arrow and brings it down onto the string.
import * as THREE from 'three';
import { buildArm, buildLeg, LEG_LEN, buildMallet, hammerAt, swingPhase, swingTimes, BIG_SWING, slerpDir, easeInOut, easeOut, updateBow, rollOf, rollTo } from '../art/creature3d.js';
import { SPECIES, LUNGE, KICK, swingDef } from '../../../shared/species.js';
import { SIM_DT } from '../../../shared/sim.js';
import { SwingTrail } from './trail.js';

// A head on a long haft is short from tip to base and is swung pointing away from you, so a smear drawn along the
// weapon came out as a line. These draw the head's own blur instead: a band this broad on the screen (1.45 is the
// whole height of the view).
const HAFT_BAND = { badger: 0.26, mole: 0.19 };
import { shared } from '../art/toon.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// [paw position, weapon direction, wrist bend 0..1]. With no bend the weapon sits square across the
// fist; a full bend points it exactly along the direction given.
const K = (h, w, k = 0) => [h, w.normalize(), k];
// A two-handed blow in one plane through the middle of the view, tilted `tilt` degrees from upright (+ comes down from
// the right), the haft at each key `a` degrees up from straight ahead (past 90, back over the shoulder): [paw, a].
function chop(tilt, keys) {
  const T = (tilt * Math.PI) / 180, U = V(Math.sin(T), Math.cos(T), 0), out = {};
  for (const [k, [h, a]] of Object.entries(keys)) { const al = (a * Math.PI) / 180; out[k] = K(V(...h), V(0, 0, -Math.cos(al)).addScaledVector(U, Math.sin(al)), 1); }
  return out;
}
// Camera space: +x right, +y up, -z forward.
const SH_R = V(0.3, -0.42, 0.15), SH_L = V(-0.3, -0.42, 0.15);
const UP = V(0, 1, 0), FWD = V(0, 0, -1), RIGHT = V(1, 0, 0);
const VARIANT = ['A', 'B', 'C', 'L', 'A']; // (a riposte, step 4, is a quick first blow)

// The lunge: drawn back low at the side with the point forward, then a straight thrust at full reach.
const lungeR = (x = 0.3, y = 0) => ({
  ready: K(V(x, -0.28 + y, -0.38), V(-0.2, 0.25, -0.95), 1),
  wind: K(V(x + 0.02, -0.28 + y, -0.34), V(-0.2, 0.27, -0.95), 1),
  strike: K(V(0.08, -0.25 + y, -0.88), V(-0.12, 0.3, -0.95), 1),
  follow: K(V(0.09, -0.27 + y, -0.83), V(-0.12, 0.27, -0.95), 1),
});
// The leaping blow: raised over the shoulder while it's charged, then high overhead and down through the
// middle as you come down.
const leapR = (y = 0) => ({
  ready: K(V(0.36, -0.14 + y, -0.5), V(0.25, 0.85, 0.35), 0.2),
  wind: K(V(0.22, -0.02 + y, -0.5), V(0.05, 0.85, 0.5), 0.3),
  strike: K(V(0.06, -0.28 + y, -0.74), V(-0.06, 0.32, -0.94), 1),
  follow: K(V(0.04, -0.46 + y, -0.66), V(-0.04, -0.35, -0.94), 1),
});
const mirror = (v) => Object.fromEntries(Object.entries(v).map(([k, [h, w, b]]) => [k, [V(-h.x, h.y, h.z), V(-w.x, w.y, w.z), b]]));

const FP = {
  wolf: {
    r: {
      rest: K(V(0.24, -0.32, -0.54), V(-0.12, 0.85, -0.5)), block: K(V(0.3, -0.34, -0.55), V(-0.3, 0.9, -0.2)),
      // Big blows, each a plain one-handed cut: the whole arm goes from a top corner of the view to the opposite bottom
      // one, and the sword goes with it. It's the paw that crosses the view, not the blade turning in the paw: the blade
      // stays near the line of the forearm, and is never swept round the paw like a wiper.
      // The cut lies across the view, not over the top of it. Drawn back, the blade is out to the side and up, as the
      // arm is; so as it comes round its tip comes in at the top corner, crosses in front of you through whoever is
      // there, and goes out at the far bottom corner: seen for nearly the whole cut and across four fifths of the view.
      // (Brought down over the top instead, as these once were, the tip is out of sight above until the blow has
      // landed and then crosses two fifths.) Forehand from the top right;
      // backhand from over the left shoulder; the heavy one steeper, from right up overhead to the ground, and further.
      A: { wind: K(V(0.42, 0.14, -0.46), V(0.62, 0.7, 0.36), 1), strike: K(V(0.0, -0.16, -0.68), V(-0.25, 0.35, -0.9), 1), follow: K(V(-0.46, -0.36, -0.42), V(-0.8, -0.25, -0.55), 1) },
      B: { wind: K(V(-0.36, 0.1, -0.44), V(-0.8, 0.52, 0.3), 1), strike: K(V(0.02, -0.16, -0.68), V(0.25, 0.35, -0.9), 1), follow: K(V(0.5, -0.36, -0.42), V(0.8, -0.25, -0.55), 1) },
      C: { wind: K(V(0.36, 0.22, -0.44), V(0.42, 0.78, 0.46), 1), strike: K(V(0.0, -0.2, -0.72), V(-0.2, 0.25, -0.95), 1), follow: K(V(-0.42, -0.44, -0.44), V(-0.72, -0.45, -0.53), 1) },
      L: lungeR(),
    },
    l: {
      rest: K(V(-0.42, -0.52, -0.56), V(0.15, 1, 0)), block: K(V(-0.08, -0.3, -0.5), V(0, 1, 0)),
      // The shield comes forward a little as the sword goes back, and tucks down out of the way as it comes across.
      A: { wind: K(V(-0.36, -0.46, -0.6), V(0.1, 1, 0)), strike: K(V(-0.5, -0.58, -0.48), V(0.22, 1, 0)), follow: K(V(-0.54, -0.62, -0.44), V(0.25, 1, 0)) },
      B: { wind: K(V(-0.5, -0.6, -0.46), V(0.25, 1, 0)), strike: K(V(-0.46, -0.56, -0.52), V(0.2, 1, 0)), follow: K(V(-0.4, -0.5, -0.58), V(0.12, 1, 0)) },
      C: { wind: K(V(-0.28, -0.4, -0.6), V(0.06, 1, 0)), strike: K(V(-0.52, -0.58, -0.44), V(0.25, 1, 0)), follow: K(V(-0.5, -0.62, -0.44), V(0.25, 1, 0)) },
      L: { ready: K(V(-0.22, -0.4, -0.5), V(0.05, 1, 0)), wind: K(V(-0.22, -0.4, -0.5), V(0.05, 1, 0)), strike: K(V(-0.36, -0.5, -0.48), V(0.15, 1, 0)), follow: K(V(-0.38, -0.5, -0.5), V(0.15, 1, 0)) },
    },
  },
  badger: {
    // Two-handed: the right paw leads, the left holds the haft behind it wherever it goes (`haft`, in metres), so only
    // the right paw's path is given. Carried across the body, the head up to the right.
    haft: 0.3,
    r: {
      rest: K(V(0.2, -0.2, -0.6), V(0.78, 0.57, -0.26), 1), block: K(V(0.17, -0.17, -0.56), V(0.97, 0.16, -0.18), 1),
      charge: K(V(0.2, -0.24, -0.66), V(0.93, 0.22, -0.3), 1),
      // Each blow comes over in one plane straight out at whoever is ahead, so the head drives away into them face
      // first and drops (see chop): down from the right, down from the left, the great one from high on the right, the leap.
      // The paws carry it corner to corner: up over one shoulder, down across to the far hip, the maul still in sight
      // out ahead of them at the end. The first two lie well over (as the wolf's cuts do, and for the same reason: the
      // head is then in sight as it comes round, and crosses most of the view); the great one is steeper, top to bottom.
      A: chop(52, { wind: [[0.4, 0.1, -0.46], 118], strike: [[0.03, -0.2, -0.76], 30], follow: [[-0.42, -0.4, -0.5], -38] }),
      B: chop(-54, { wind: [[-0.32, 0.04, -0.42], 118], strike: [[0.02, -0.2, -0.76], 30], follow: [[0.44, -0.4, -0.5], -36] }),
      C: chop(36, { wind: [[0.38, 0.2, -0.44], 135], strike: [[0.04, -0.24, -0.8], 28], follow: [[-0.36, -0.48, -0.5], -42] }),
      L: chop(0, { ready: [[0.24, -0.08, -0.52], 110], wind: [[0.1, 0.02, -0.52], 115], strike: [[0.04, -0.26, -0.8], 28], follow: [[0.03, -0.47, -0.62], -10] }),
    },
    l: { rest: K(V(-0.04, -0.33, -0.52), V(0, 1, 0)) },
  },
  hare: {
    // A cut with the right knife, down across from its own top corner; one with the left; then both at once, crossing.
    // Each is the arm's doing: the knife stays near the forearm's line (see the wolf's). The lunge drives both in together.
    r: {
      rest: K(V(0.28, -0.28, -0.52), V(-0.1, 0.55, -0.83)), block: K(V(0.14, -0.22, -0.48), V(-0.85, 0.45, -0.2)),
      A: { wind: K(V(0.4, 0.14, -0.44), V(0.68, 0.62, 0.32), 1), strike: K(V(0.02, -0.12, -0.64), V(-0.3, 0.35, -0.89), 1), follow: K(V(-0.4, -0.32, -0.42), V(-0.8, -0.2, -0.56), 1) },
      C: { wind: K(V(0.42, 0.16, -0.46), V(0.66, 0.66, 0.3), 1), strike: K(V(0.06, -0.1, -0.66), V(-0.3, 0.3, -0.9), 1), follow: K(V(-0.34, -0.34, -0.42), V(-0.78, -0.25, -0.57), 1) },
      L: lungeR(0.24, 0.02),
    },
    l: {
      rest: K(V(-0.28, -0.28, -0.52), V(0.1, 0.55, -0.83)), block: K(V(-0.14, -0.26, -0.48), V(0.85, 0.45, -0.2)),
    },
  },
  mole: {
    r: {
      rest: K(V(0.3, -0.34, -0.55), V(-0.15, 0.9, -0.4)), block: K(V(0.3, -0.3, -0.52), V(-0.9, 0.4, -0.1)),
      // The pick as the wolf's sword: up to a top corner, then the whole arm down across to the far one, the haft near
      // the forearm's line. Down from the right; back down from the left; and the great one from right overhead.
      A: { wind: K(V(0.42, 0.14, -0.46), V(0.62, 0.7, 0.36), 1), strike: K(V(0.0, -0.16, -0.68), V(-0.22, 0.3, -0.93), 1), follow: K(V(-0.46, -0.36, -0.42), V(-0.8, -0.25, -0.55), 1) },
      B: { wind: K(V(-0.36, 0.1, -0.44), V(-0.8, 0.52, 0.3), 1), strike: K(V(0.02, -0.16, -0.68), V(0.22, 0.3, -0.93), 1), follow: K(V(0.5, -0.36, -0.42), V(0.8, -0.25, -0.55), 1) },
      C: { wind: K(V(0.36, 0.22, -0.44), V(0.42, 0.78, 0.46), 1), strike: K(V(0.0, -0.2, -0.72), V(-0.18, 0.22, -0.96), 1), follow: K(V(-0.42, -0.44, -0.44), V(-0.72, -0.45, -0.53), 1) },
      L: leapR(0.02),
    },
    l: { rest: K(V(-0.3, -0.38, -0.52), V(0, 1, 0)), block: K(V(-0.2, -0.3, -0.5), V(0.4, 1, 0)) },
  },
  // The crossbow sits low to the right of the middle, pointing where you look, stock up (the fourth vector is the
  // weapon's own up); the left paw holds the fore-end ahead of the right (haft, negative: in front). Guarding, it's
  // lifted across the face. Loading, its nose dips while the left paw goes over the shoulder for a bundle (`fetch`)
  // and brings it down into the groove (`drop`).
  beaver: {
    r: {
      rest: [V(0.15, -0.27, -0.42), V(0.015, 0.03, -1).normalize(), 1, V(0, 1, 0.03)],
      block: [V(0.1, -0.15, -0.4), V(-1, 0.1, -0.18).normalize(), 1, V(0, 1, 0.1)],
      load: [V(0.08, -0.24, -0.42), V(-0.26, 0.16, -0.95).normalize(), 1, V(-0.5, 0.86, 0.05)],
    },
    l: { rest: K(V(-0.24, -0.36, -0.5), V(0.1, 1, -0.2)), fetch: K(V(0.42, 0.12, 0.08), V(0, 1, 0.3)), drop: K(V(0.1, -0.17, -0.44), V(0.35, 0.4, -0.85)) },
    haft: -0.26,
  },
  fox: {
    // Both paws stay on the bow. The left holds it out in front, under the arrow, upright with the top
    // tipped a little to the right; the right holds the string and the arrow's tail, to the right of
    // the bow arm, so the string is always on the inside. Drawing raises the bow and brings the right
    // paw back under the chin, with the arrow running up from it toward the aim point.
    l: { rest: K(V(-0.19, -0.28, -0.68), V(0.14, 1, -0.1)), aim: K(V(0.035, -0.18, -0.64), V(0.28, 1, 0.05)), low: K(V(-0.26, -0.4, -0.55), V(-0.4, 1, -0.3)) },
    anchor: V(0.09, -0.15, -0.21), // the string at full draw
    hold: 0.3, // how far the string is pulled while the bow is just carried (bow lengths)
    pawOff: V(0.03, -0.02, 0.028), // the string paw's centre, from the string
    // The bow arm comes up from the lower-left, the way an extended left arm looks from the eye; the
    // string arm's elbow sits out to the right.
    shoulderL: V(-0.34, -0.56, 0.0), shoulderR: V(0.46, -0.5, 0.14),
    // How far the bow is turned about its own length, bringing the string in toward the body.
    bowYaw: [0.52, 0.3], // rest, aim
    // Up the right of the view and over the shoulder to the quiver on the back, then back down to nock.
    pawSide: V(0.46, 0.1, -0.72), pawQuiver: V(0.22, 0.16, 0.2), pawBack: V(0.56, -0.3, -0.26),
  },
};
// The hare's left knife mirrors the right.
FP.hare.l.B = mirror(FP.hare.r.A);
FP.hare.l.C = mirror(FP.hare.r.C);
// (Crossing, the left goes under and beyond the right, so the two don't pass through each other.)
for (const [k, dy, dz] of [['strike', -0.08, -0.05], ['follow', -0.04, -0.08]]) { FP.hare.l.C[k][0].y += dy; FP.hare.l.C[k][0].z += dz; }
FP.hare.l.L = mirror(FP.hare.r.L);

// Mending a wall: a mallet in the right paw, up beside the head and down onto the timber; the left paw steadies.
const HAMMER = { up: K(V(0.27, -0.2, -0.6), V(0.14, 0.95, 0.02), 1), dn: K(V(0.14, -0.2, -0.64), V(-0.08, 0.35, -0.93), 1), l: K(V(-0.3, -0.36, -0.58), V(0.1, 1, -0.2)) };
// Using a skill, as [seconds, paws, hold]: the paws go from wherever they are through each key in turn and back. A howl
// throws the arms wide and the sword up; a dash sweeps both knives back; a keg goes over the top from the left paw; a
// smoke bomb is dashed on the ground.
const GEST = {
  howl: { time: 1.2, keys: [[0.16, K(V(0.42, -0.1, -0.5), V(0.4, 0.9, -0.15), 0.9), K(V(-0.5, -0.24, -0.46), V(0.1, 1, 0.2))], [0.34, K(V(0.44, 0.02, -0.52), V(0.34, 0.93, -0.2), 0.9), K(V(-0.54, -0.18, -0.48), V(0.2, 1, 0.2))], [0.85, K(V(0.46, 0, -0.52), V(0.4, 0.9, -0.2), 0.9), K(V(-0.55, -0.2, -0.48), V(0.2, 1, 0.2))]], shake: 0.008 },
  dash: { time: 0.42, keys: [[0.07, K(V(0.42, -0.27, -0.52), V(0.86, 0.42, 0.3), 1), K(V(-0.42, -0.27, -0.52), V(-0.86, 0.42, 0.3), 1)], [0.2, K(V(0.46, -0.31, -0.5), V(0.9, 0.3, 0.35), 1), K(V(-0.46, -0.31, -0.5), V(-0.9, 0.3, 0.35), 1)]] },
  keg: { time: 0.6, keys: [[0.07, K(V(0.36, -0.4, -0.5), V(0.1, 0.9, -0.3)), K(V(-0.2, 0.08, -0.48), V(0, 1, 0.4))], [0.17, K(V(0.4, -0.44, -0.46), V(0.15, 0.9, -0.2)), K(V(0.0, -0.14, -0.84), V(0.3, 0.6, -0.6))], [0.3, K(V(0.38, -0.42, -0.48), V(0.1, 0.9, -0.3)), K(V(0.06, -0.42, -0.68), V(0.6, 0.3, -0.6))]] },
  smoke: { time: 0.5, keys: [[0.08, K(V(0.24, 0.05, -0.5), UP.clone()), null], [0.18, K(V(0.14, -0.5, -0.66), UP.clone()), null], [0.3, K(V(0.16, -0.56, -0.6), UP.clone()), null]] },
  // A barricade: the crossbow swung down out of the way and the free paw shoving the bundles up out of the ground ahead.
  barricade: { time: 0.75, keys: [[0.1, [V(0.2, -0.38, -0.36), V(0.05, -0.62, -0.78).normalize(), 1, V(0, 0.78, -0.62)], K(V(-0.12, -0.3, -0.5), V(0.1, 1, -0.3))], [0.22, [V(0.22, -0.4, -0.34), V(0.05, -0.65, -0.76).normalize(), 1, V(0, 0.76, -0.65)], K(V(-0.04, -0.44, -0.72), V(0, -0.2, -1))], [0.42, [V(0.21, -0.39, -0.36), V(0.05, -0.62, -0.78).normalize(), 1, V(0, 0.78, -0.62)], K(V(-0.05, -0.4, -0.7), V(0, -0.1, -1))]] },
};
// Getting a friend up: the weapon's put away, the right paw reaches down to them and hauls, over and over, and the left
// keeps out of the way (or, with nothing in it, hauls too).
const HELP = { r: K(V(0.04, -0.4, -0.78), V(-0.2, 0.9, -0.3)), pull: K(V(0.1, -0.26, -0.6), V(-0.1, 1, -0.1)), l: K(V(-0.44, -0.54, -0.44), V(-0.3, 0.9, 0.1)) };
const haul = (t, sg = 1) => { const u = (t * 0.95) % 1, k = u < 0.6 ? easeInOut(u / 0.6) : 1 - easeOut((u - 0.6) / 0.4), h = blendKey(HELP.r, HELP.pull, k); return [V(sg * h[0].x + (sg < 0 ? -0.04 : 0), h[0].y, h[0].z), V(sg * h[1].x, h[1].y, h[1].z), 0]; };
// The kicking foot: out of view, knee up, full reach; and the hip it swings from.
const KICK_LOW = V(0.3, -1.15, -0.15), KICK_UP = V(0.22, -0.5, -0.42), KICK_OUT = V(0.06, -0.3, -0.98), KICK_HIP = V(0.2, -0.78, 0.12);
const ARC_C = V(0.05, -0.3, -0.5);
// Fetching an arrow, as parts of the whole: off the string, to the quiver, drawn out of it, and on the string.
const NOCK_AT = { flick: 0.11, reach: 0.4, pull: 0.53, set: 0.92 };
// Paw path between two keys: for the fast parts of a swing an arc that bulges outward and forward,
// so the blow travels out toward the target rather than across the screen; straight otherwise.
function moveHand(a, b, t, arc) {
  if (!arc) return a.clone().lerp(b, t);
  const d = a.distanceTo(b);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const out = mid.clone().sub(ARC_C);
  const ctrl = mid.addScaledVector(out.normalize(), d * 0.22).add(V(0, 0, -d * 0.22));
  const u = 1 - t;
  return a.clone().multiplyScalar(u * u).addScaledVector(ctrl, 2 * u * t).addScaledVector(b, t * t);
}
function blendKey(a, b, t, arc = false) { const o = [moveHand(a[0], b[0], t, arc), slerpDir(a[1], b[1], t), (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * t]; if (a[3] || b[3]) o.push(slerpDir(a[3] || UP, b[3] || UP, t)); return o; }
// The axle each blow turns on, from the path of the weapon's head (`len` metres up the haft) through the strike, so the
// head can be turned to land face first (a sword, edge first); at rest it's held side-on (`turn`), to read as what it is,
// but for the maul, which is held as for its first blow (A) so it needn't turn in the paws as that starts (maul-rest.mjs).
for (const [sp, len, turn, blows] of [['badger', 0.47, (158 * Math.PI) / 180, 'ABCL'], ['mole', 0.43, 0, 'ABCL'], ['wolf', 0.5, 0, 'ABC']]) {
  FP[sp].turn = turn;
  for (const k of blows) {
    const v = FP[sp].r[k], n = V(0, 0, 0), N = 24;
    const head = (f) => { const b = f <= 1 ? blendKey(v.wind, v.strike, f, true) : blendKey(v.strike, v.follow, f - 1, true); return [b[0].addScaledVector(b[1], len), b[1]]; };
    let last = head(0.3);
    for (let i = 1; i <= N; i++) { const h = head(0.3 + (i / N) * 1.1); n.add(h[1].clone().cross(h[0].clone().sub(last[0]))); last = h; }
    v.axle = n.normalize();
  }
}
// (And the mallet's, coming down on a wall.)
HAMMER.axle = HAMMER.up[1].clone().cross(HAMMER.dn[1]).normalize();
const _q = new THREE.Quaternion(), _Z = V(0, 0, 1), _v1 = V(0, 0, 0);

export class Viewmodel {
  constructor(scene) {
    this.scene = scene;
    this.cur = null;
    this.trail = new SwingTrail(scene, 96); this.trail2 = new SwingTrail(scene, 96); this.smearHead = []; this.smearAcross = []; // (the second: a hare's other knife)
    this.prevDraw = 0;
    this.relAt = -1;
  }

  set(sp, team) {
    if (this.cur && this.cur.sp === sp && this.cur.team === team) return;
    if (this.cur) { this.scene.remove(this.cur.group); this.cur.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    this.blockK = 0; this.chargeK = 0; this.joltAt = -9; this.lastT = undefined;
    this.roll = null; this.lastR = this.lastL = this.swingFrom = this.lungeFrom = null; this.lastSwingN = undefined;
    const ws = { wolf: 0.78, badger: 0.72, hare: 0.9, fox: 0.6, mole: 0.8, beaver: 0.68 }[sp];
    const R = buildArm(sp, team, -1, { lenScale: 2.2, weaponScale: ws, wrist: sp !== 'fox', girth: sp === 'fox' ? 0.8 : 1, fingers: sp === 'fox' });
    // The archer's bow arm reaches across the view, so it's drawn slimmer.
    const L = buildArm(sp, team, 1, { lenScale: 2.2, weaponScale: ws, girth: sp === 'fox' ? 0.72 : 1, wrist: sp === 'hare' || sp === 'badger', fingers: sp === 'fox' });
    const group = new THREE.Group();
    group.add(R.group, L.group);
    this.scene.add(group);
    this.cur = { sp, team, group, armR: R.group, armL: L.group, bow: L.group.getObjectByName('bow'), reach: R.reach, mallet: buildMallet() };
    // A shield wears its guard on its planks.
    this.cur.wear = L.group.userData.shield ? shieldWear(L.group.userData.shield) : null;
    if (this.cur.wear) L.group.add(this.cur.wear);
    this.cur.leg = SPECIES[sp].kick ? buildLeg(sp, team) : null; // the archer's kicking leg
    if (this.cur.leg) { this.cur.leg.visible = false; group.add(this.cur.leg); }
    this.cur.mallet.visible = false; group.add(this.cur.mallet); this.buildK = 0;
    const bl = R.group.userData.blade;
    this.cur.xb = bl && bl.getObjectByName('bolt') ? { bolt: bl.getObjectByName('bolt'), strD: bl.getObjectByName('strD'), strS: bl.getObjectByName('strS'), carry: L.group.getObjectByName('carry'), nose: bl.userData.nose } : null;
    this.shootAt = -9;
    this.trail.clear(); this.trail2.clear();
  }

  place(arm, shoulder, pose, reach) {
    const hand = pose[0];
    const dir = hand.clone().sub(shoulder).normalize();
    const Y = dir.clone().negate();
    const Z = pose[1].clone().addScaledVector(Y, -pose[1].dot(Y));
    if (Z.lengthSq() < 1e-6) Z.set(0, 0, -1);
    Z.normalize();
    const X = new THREE.Vector3().crossVectors(Y, Z);
    arm.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    arm.position.copy(hand).addScaledVector(dir, -reach);
    // The wrist: turn the weapon from square across the fist toward the pose's true direction.
    const wpn = arm.userData.weapon;
    if (wpn) {
      const k = pose[2] || 0;
      if (pose[3]) {
        // Its own up given too (a crossbow, stock on top): turned to exactly that.
        const Zw = pose[1].clone().normalize(), Yw = pose[3].clone().addScaledVector(Zw, -pose[3].dot(Zw)).normalize(), Xw = new THREE.Vector3().crossVectors(Yw, Zw);
        wpn.quaternion.copy(arm.quaternion).invert().multiply(_q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(Xw, Yw, Zw)));
      } else if (k > 0.001) {
        _q.copy(arm.quaternion).invert();
        const local = pose[1].clone().applyQuaternion(_q).normalize();
        wpn.quaternion.setFromUnitVectors(_Z, slerpDir(_Z, local, k));
      } else wpn.quaternion.identity();
    }
  }

  // Where the blade's tip and the inner end of the smear are, in camera space.
  tipOf(arm) {
    const ud = arm.userData;
    if (!ud.tip) return null;
    arm.updateMatrixWorld(true);
    const host = ud.weapon || arm, off = ud.weapon ? V(0, ud.handY, 0) : V(0, 0, 0);
    return [host.localToWorld(ud.tip.clone().sub(off)), host.localToWorld(ud.tipBase.clone().sub(off))];
  }

  // The lunge's ready pose, pulled further back the more it's charged.
  readyAt(rd, k) { return [rd[0].clone().add(V(0.012 * k, -0.012 * k, 0.07 * k)), rd[1], rd[2]]; }

  // Landing a blow freezes the weapon for an instant, which makes hits feel solid.
  hitStop(t, dur) { this.stopUntil = t + dur; this.stopSwing = this.lastSwing; }

  // A blow landing on you jars both paws (k: how hard; side: which way it came from, -1 left .. 1 right).
  flinch(t, k = 1, side = 0) { this.flinchAt = t; this.flinchK = k; this.flinchS = side; }

  // The crossbow loosed: it kicks back and up.
  shoot(t) { this.shootAt = t; }
  // Where the crossbow's nose is, in camera space (null without one): the sticks leave from here.
  noseAt() { const c = this.cur; if (!c || !c.xb) return null; c.armR.updateMatrixWorld(true); return c.armR.userData.blade.localToWorld(c.xb.nose.clone()); }

  // A skill used.
  gesture(kind, t) { if (GEST[kind]) { this.gest = kind; this.gestAt = t; this.gestR = this.lastR; this.gestL = this.lastL; } }
  // Where a gesture has the paws, and how much say it has (given way to at once by anything else the paws are doing).
  gestureAt(t, busy, rest) {
    const G = this.gest && GEST[this.gest], u = G ? t - this.gestAt : 9;
    if (!G || u < 0 || u >= G.time) { this.gest = null; return null; }
    this.gestK = Math.max(0, Math.min(1, (u < 0.02 ? 1 : this.gestK ?? 1) + (busy ? -1 : 0) * Math.min(0.1, t - (this.gestLast ?? t)) * 12)); this.gestLast = t;
    if (this.gestK <= 0) { this.gest = null; return null; }
    const ks = [[0, rest[0], rest[1]], ...G.keys, [G.time, rest[0], rest[1]]];
    let i = 0; while (i < ks.length - 2 && u >= ks[i + 1][0]) i++;
    const f = (u - ks[i][0]) / (ks[i + 1][0] - ks[i][0]), e = i === 0 ? easeOut(f) : i === ks.length - 2 ? easeInOut(f) : easeInOut(f);
    const mix = (n) => { const a = ks[i][n] || rest[n - 1], b = ks[i + 1][n] || rest[n - 1]; const o = blendKey(a, b, e, false); if (G.shake && i > 0) o[0].add(V(Math.sin(t * 39) * G.shake, Math.cos(t * 33) * G.shake, 0)); return o; };
    return [mix(1), mix(2), this.gestK];
  }

  // A blow landing on your guard knocks it back toward you for an instant.
  jolt(t) { this.joltAt = t; }

  update(p, moving, t) {
    const c = this.cur;
    if (!c) return;
    if (this.stopUntil > t && this.stopSwing != null && p.swing >= 0) p = { ...p, swing: this.stopSwing };
    else this.lastSwing = p.swing;
    const F = FP[c.sp], sp = SPECIES[p.species], w = sp.weapon;
    if (c.wear && sp.block) {
      // Cracks creep across the planks as the guard is worn down, and close up as it comes back.
      const u = c.wear.material.uniforms.uDmg, to = p.guardOut ? 1 : 1 - Math.max(0, Math.min(1, p.guard / sp.block.guard));
      u.value += (to - u.value) * 0.25; c.wear.visible = u.value > 0.04;
    }
    // In the air the hands trail the jump; on landing they drop a touch and spring back.
    const airWant = p.onGround ? 0 : Math.max(-0.045, Math.min(0.04, -(p.vy || 0) * 0.006));
    this.airK = (this.airK || 0) + (airWant - (this.airK || 0)) * Math.min(1, Math.max(0, t - (this.airT ?? t)) * 12); this.airT = t;
    const air = this.airK + (this.dip || 0) * 0.5, push = this.push || { f: 0, s: 0 }, stride = this.stride ?? t * 4.75;
    // Paws take up the mallet when there's a wall being mended.
    { const bdt = Math.min(0.1, Math.max(0, t - (this.buildLast ?? t))); this.buildLast = t; if (p.build >= 0 && !(this.buildK > 0)) this.buildFrom = t; this.buildK = Math.max(0, Math.min(1, (this.buildK || 0) + (p.build >= 0 ? 1 : -1) * bdt * 7)); }
    const sw = this.sway || { x: 0, y: 0 };
    const bob = V(Math.sin(stride) * 0.013 * moving + sw.x - push.s * 0.016, -Math.cos(stride * 2 - 0.5) * 0.014 * moving + Math.sin(t * 1.7) * 0.004 + air + sw.y - Math.abs(push.s) * 0.004, push.f * 0.028);
    const fl = t - (this.flinchAt ?? -9);
    const jar = fl >= 0 && fl < 0.4 ? this.flinchK * Math.sin(Math.min(1, fl / 0.05) * Math.PI / 2) * Math.exp(-fl * 9) * Math.cos(Math.max(0, fl - 0.05) * 15) : 0;
    if (jar) bob.add(V(-this.flinchS * 0.05 * jar, -0.07 * jar, 0.07 * jar));
    const shR = SH_R.clone().add(bob), shL = SH_L.clone().add(bob);
    // Running: the paws pump in turn (one forward as the other comes back), swing across with the
    // body's sway, dip on every footfall, and the weapons rock with them. Busy hands sway less.
    const busy = p.swing >= 0 || p.blocking || p.chargeT > 0 || p.draw > 0 || p.lungeC >= 0 || p.nockT > 0 || p.build >= 0;
    this.runK = (this.runK || 0) + ((busy ? 0.3 : 1) * moving - (this.runK || 0)) * Math.min(1, (t - (this.runT ?? t)) * 6);
    this.runT = t;
    const rk = this.runK, ph = stride * 2;
    const pump = (sg) => V(Math.sin(ph * 0.5) * 0.04, Math.sin(ph) * 0.022 - 0.02 - Math.abs(Math.cos(ph * 0.5)) * 0.012, -sg * Math.cos(ph * 0.5) * 0.06).multiplyScalar(rk);
    const rock = (dir, sg) => dir.clone().applyAxisAngle(FWD, Math.sin(ph * 0.5) * 0.2 * rk).applyAxisAngle(RIGHT, sg * Math.cos(ph * 0.5) * 0.16 * rk);
    this.pumpR = pump(1); this.pumpL = pump(-1); this.rock = rock;

    if (c.bow) { this.updateBow(p, F, w, t, bob, shR, shL); return; }

    let r = F.r.rest, l = F.l.rest;
    let active = false, faceOn = null, smear = null; const strikers = [];
    const step = p.combo | 0;
    // A chained strike (or the lunge) starts from wherever the paws are, so a combo flows from one
    // blow into the next instead of returning to rest in between.
    if (p.swingN !== this.lastSwingN) { this.swingFrom = this.lastR ? [this.lastR, this.lastL] : null; this.lastSwingN = p.swingN; }
    if (w.kind === 'melee' && p.swing >= 0) {
      const variant = VARIANT[step];
      const def = swingDef(w, step, p.miss);
      // A press still held at the top of the wind-up waits there (it may yet become a lunge).
      const quick = c.sp === 'hare', heavy = step === 2 || (step === 3 && !!w.leap);
      const big = BIG_SWING.has(c.sp);
      const st = swingTimes(quick, heavy, big), windEnd = Math.max(0.03, def.windup - st[0] * st[2]);
      const at = step < 3 && p.ownHold && p.swing < def.windup ? Math.min(p.swing, windEnd) : p.swing;
      const [k0, k1, f] = swingPhase(at, def.windup, def.recover, quick, heavy, false, big);
      if (k0 !== 'follow' && F.r[variant] && F.r[variant].axle) faceOn = variant;
      // Where a paw with a part in this blow is, `s` seconds into it.
      const poseAt = (side, s) => {
        const v = F[side][variant], from = this.swingFrom && this.swingFrom[side === 'r' ? 0 : 1];
        // A lunge starts from the drawn-back pose it was charged in.
        const key = (k, first) => (k === 'rest' ? (first ? from || (step === 3 ? this.readyAt(v.ready, p.lungeK) : F[side].rest) : F[side].rest) : v[k]);
        const [a0, a1, af] = s === at ? [k0, k1, f] : swingPhase(s, def.windup, def.recover, quick, heavy, false, big);
        return blendKey(key(a0, a1 === 'wind'), key(a1, false), af, a0 === 'wind' || a0 === 'strike');
      };
      for (const side of ['r', 'l']) {
        // A paw with no part in this blow goes back to rest from wherever the last one left it (a hare's other knife).
        if (!F[side][variant]) { const was = this.swingFrom && this.swingFrom[side === 'r' ? 0 : 1]; if (was && F[side].rest) { const b = blendKey(was, F[side].rest, easeInOut(Math.min(1, p.swing / 0.2))); if (side === 'r') r = b; else l = b; } continue; }
        const blended = poseAt(side, at);
        if (side === 'r') r = blended; else l = blended;
        strikers.push(side);
      }
      // (What the smear is drawn from, below: where the paws were between the last frame and this one.)
      smear = { poseAt, at, from: this.smearN === p.swingN ? Math.min(at, this.smearAt) : at, base: { r, l } };
      if (this.smearN !== p.swingN) { this.smearHead = []; this.smearAcross = []; }
      this.smearN = p.swingN; this.smearAt = at;
      // The smear runs from just before impact through the follow-through.
      // Phases are named by their starting key: "wind" is the strike itself, "strike" the follow-through.
      // (A big blow's starts as the blade leaves the corner it was drawn back to, so the whole cut is drawn.)
      active = (k0 === 'wind' && f > (BIG_SWING.has(c.sp) ? 0.03 : 0.3)) || k0 === 'strike';
    }
    // Drawing back for a lunge: from wherever the paws were, ease into the ready pose, pulling further
    // back as it charges; at full charge the blade trembles.
    if (w.kind === 'melee' && p.lungeC >= 0) {
      if (!this.lungeFrom) this.lungeFrom = [this.lastR || r, this.lastL || l];
      if (F.r.L && F.r.L.axle) faceOn = 'L';
      const k = easeOut(Math.min(1, p.lungeC / 0.16)), full = Math.min(1, p.lungeC / LUNGE.full);
      if (F.r.L) r = blendKey(this.lungeFrom[0], this.readyAt(F.r.L.ready, full), k);
      if (F.l.L) l = blendKey(this.lungeFrom[1], this.readyAt(F.l.L.ready, full), k);
      if (full >= 1) { const j = V(Math.sin(t * 43) * 0.004, Math.cos(t * 37) * 0.004, 0); r = [r[0].clone().add(j), r[1], r[2]]; if (F.l.L) l = [l[0].clone().sub(j), l[1], l[2]]; }
    } else this.lungeFrom = null;
    // The crossbow: kicked back and up as it looses; to load, its nose dips while the left paw leaves the fore-end, goes up
    // over the shoulder for a bundle, and brings it down into the groove. Which loose parts show goes with it.
    let loadOff = 0;
    if (c.xb) {
      const xb = c.xb, ks = t - this.shootAt, kick = ks >= 0 && ks < 0.35 ? Math.min(1, ks / 0.025) * Math.exp(-ks * 9) : 0;
      if (kick > 0) r = [r[0].clone().add(V(0.01 * kick, 0.035 * kick, 0.1 * kick)), r[1].clone().applyAxisAngle(RIGHT, 0.32 * kick), r[2], r[3]];
      let loaded = p.nockT <= 0, drawn = p.nockT <= 0, carry = false;
      if (p.nockT > 0) {
        const u = 1 - p.nockT / w.nock;
        const dip = easeInOut(Math.min(1, u / 0.16)) * (1 - easeInOut(Math.max(0, Math.min(1, (u - 0.8) / 0.2))));
        r = blendKey(r, F.r.load, dip);
        loadOff = easeInOut(Math.max(0, Math.min(1, (u - 0.1) / 0.12))) * (1 - easeInOut(Math.max(0, Math.min(1, (u - 0.7) / 0.14))));
        const up = easeInOut(Math.max(0, Math.min(1, (u - 0.12) / 0.2))), down = easeInOut(Math.max(0, Math.min(1, (u - 0.36) / 0.26)));
        l = down > 0 ? blendKey(F.l.fetch, F.l.drop, down, true) : blendKey(F.l.rest, F.l.fetch, up, true);
        loaded = u >= 0.66; drawn = u >= 0.2; carry = u > 0.34 && u < 0.66;
      }
      xb.bolt.visible = loaded && !(kick > 0 && ks < 0.05); xb.strD.visible = drawn; xb.strS.visible = !drawn; if (xb.carry) xb.carry.visible = carry;
    }
    this.lastR = r; this.lastL = l;
    // Raising and lowering the guard (and bracing for a charge) eases rather than snaps.
    const dt = Math.min(0.1, Math.max(0, t - (this.lastT ?? t))); this.lastT = t;
    const ease = (k, on, rate) => Math.max(0, Math.min(1, k + (on ? 1 : -1) * dt * rate));
    this.blockK = ease(this.blockK || 0, p.blocking, 11);
    this.chargeK = ease(this.chargeK || 0, p.chargeT > 0, 9);
    const bk = this.blockK * this.blockK * (3 - 2 * this.blockK), ck = this.chargeK * this.chargeK * (3 - 2 * this.chargeK);
    if (bk > 0) { if (F.r.block) r = blendKey(r, F.r.block, bk); if (F.l.block) l = blendKey(l, F.l.block, bk); }
    if (ck > 0) { r = blendKey(r, F.r.charge || K(V(0.22, -0.3, -0.62), V(0, 0.4, -1)), ck); l = blendKey(l, K(V(-0.22, -0.3, -0.62), V(0, 0.4, -1)), ck); }
    const jt = t - (this.joltAt ?? -9);
    if (jt < 0.22) {
      const j = Math.sin((jt / 0.22) * Math.PI) * (1 - jt / 0.22) * 1.6;
      const shove = V(0, 0.03 * j, 0.09 * j);
      if (F.l.block) l = [l[0].clone().add(shove), l[1], l[2], l[3]]; else r = [r[0].clone().add(shove), r[1], r[2], r[3]];
    }
    // End of a round: a won round raises the weapon high and shakes it; a lost one lowers your arms.
    this.cheerK = ease(this.cheerK || 0, !!this.cheer, 3);
    const chk = this.cheerK * this.cheerK * (3 - 2 * this.cheerK);
    if (chk > 0 && this.cheer > 0) {
      r = blendKey(r, K(V(0.3, 0.1 + Math.sin(t * 7) * 0.035, -0.58), V(-0.15, 1, -0.25)), chk);
    }
    let gestOff = 0; // (a gesture that takes the left paw off the crossbow)
    { const g = this.gest && this.gestureAt(t, p.swing >= 0 || p.blocking || p.lungeC >= 0 || p.build >= 0 || p.stunT > 0, [r, l]); if (g && this.gest === 'barricade') gestOff = g[2] * Math.min(1, (t - this.gestAt) / 0.08) * Math.min(1, (GEST.barricade.time - (t - this.gestAt)) / 0.2); if (g) { r = blendKey(r, g[0], g[2]); l = blendKey(l, g[1], g[2]); } }
    // (The helping eases in and out; a pull every second or so, slow back and quick to reach again.)
    this.helpK = ease(this.helpK || 0, !!p.help, 6);
    if (this.helpK > 0) {
      const hk = easeInOut(this.helpK);
      r = blendKey(r, haul(t), hk); l = blendKey(l, c.sp === 'badger' || c.sp === 'mole' ? haul(t, -1) : HELP.l, hk);
    }
    const mk = easeInOut(this.buildK), ham = mk > 0 ? blendKey(HAMMER.dn, HAMMER.up, hammerAt(t - this.buildFrom)) : null;
    if (mk > 0) { r = blendKey(r, ham, mk); if (c.sp !== 'wolf') l = blendKey(l, HAMMER.l, mk); }
    // Standing about with nothing doing, the weapon gets a roll of the wrist now and then.
    {
      const quiet = !busy && moving < 0.1 && this.blockK <= 0 && !this.cheer && mk <= 0 && p.stunT <= 0 && p.onGround;
      if (!quiet || this.idleFrom == null) { this.idleFrom = t; this.idleNext = 6 + ((t * 7) % 5); }
      const u = (t - this.idleFrom - this.idleNext) / (c.sp === 'badger' ? 1.5 : 1.1);
      if (u > 1) { this.idleFrom = t; this.idleNext = 8 + ((t * 13) % 7); }
      else if (u > 0) {
        const e = easeInOut(u), env = Math.sin(u * Math.PI), V0 = r[1].clone().normalize();
        if (c.xb) { // turned on its side for a look along it, and back
          const q = Math.sin(u * Math.PI) * 0.55;
          r = [r[0].clone().add(V(-0.015 * env, 0.03 * env, 0.02 * env)), r[1], r[2], (r[3] || UP).clone().applyAxisAngle(r[1].clone().normalize(), q)];
        } else if (c.sp === 'badger' || c.sp === 'mole') { // hefted, and let settle
          r = [r[0].clone().add(V(0, 0.06 * Math.sin(u * Math.PI * 2) * env, 0.02 * env)), V0.applyAxisAngle(FWD, 0.35 * Math.sin(u * Math.PI * 2) * env), r[2]];
        } else { // twirled once round
          const q = -e * Math.PI * 2;
          r = [r[0].clone().add(V(-0.02 * env, 0.035 * env, 0)), V0.applyAxisAngle(FWD, q), Math.max(r[2] || 0, env)];
          if (c.sp === 'hare') l = [l[0].clone().add(V(0.02 * env, 0.035 * env, 0)), l[1].clone().normalize().applyAxisAngle(FWD, -q), Math.max(l[2] || 0, env)];
        }
      }
    }
    if (jar) { const a = (0.25 + this.flinchS * 0.2) * jar; r = [r[0], r[1].clone().applyAxisAngle(FWD, a), r[2], r[3] && r[3].clone().applyAxisAngle(FWD, a)]; l = [l[0], l[1].clone().applyAxisAngle(FWD, (-0.25 + this.flinchS * 0.2) * jar), l[2], l[3]]; }
    const rr = [r[0].clone().add(bob).add(this.pumpR), rock(r[1], 1), r[2], r[3] && rock(r[3], 1)], ll = [l[0].clone().add(bob).sub(V(0, bob.y * 1.6, 0)).add(this.pumpL), rock(l[1], -1), l[2]];
    if (chk > 0 && this.cheer < 0) { rr[0].y -= 0.22 * chk; ll[0].y -= 0.22 * chk; }
    if (p.stunT > 0) { rr[0].y += Math.sin(t * 15) * 0.03; ll[0].y += Math.cos(t * 15) * 0.03; }
    this.place(c.armR, shR, rr, c.reach);
    if (F.turn !== undefined) {
      // The head turns in the paws to lie along the blow.
      c.armR.updateMatrixWorld(true);
      const want = faceOn ? rollOf(c.armR.userData.weapon.getWorldQuaternion(_q), F.r[faceOn].axle) : F.turn;
      c.armR.userData.blade.rotation.z = rollTo(this.roll ||= {}, faceOn || 'rest', want, dt, faceOn ? 14 : 8);
    }
    if (F.haft) {
      // On the haft behind the leading paw, while that's what's in it.
      const wp = c.armR.userData.weapon;
      wp.getWorldQuaternion(_q);
      c.armR.updateMatrixWorld(true);
      const dir = V(0, 0, 1).applyQuaternion(wp.getWorldQuaternion(_q)), hold = [rr[0].clone().addScaledVector(dir, -F.haft), dir.clone(), 1];
      const off = Math.max(mk, easeInOut(this.helpK), loadOff, gestOff); this.place(c.armL, shL, off > 0 ? blendKey(hold, ll, off) : hold, c.reach);
    } else this.place(c.armL, shL, ll, c.reach);
    this.holdMallet(mk, rr);

    // The smear. A big blow's cut is over in a few frames, so the blade is put back through each place it has been
    // since the last frame and the smear drawn through them all: it lies along the whole arc as a curve, at any frame
    // rate, where one point a frame gave two or three flat panels.
    const bigBlow = BIG_SWING.has(c.sp);
    if (active && smear) {
      const inner = bigBlow ? (step >= 2 ? 0.2 : 0.35) : step >= 2 ? 0.6 : 0.78; // (how far up the blade the band begins: broader for the heavy blows)
      const n = bigBlow ? Math.max(1, Math.min(8, Math.ceil((smear.at - smear.from) / 0.004))) : 1;
      strikers.forEach((side, j) => {
        const arm = side === 'r' ? c.armR : c.armL, sh = side === 'r' ? shR : shL, now = side === 'r' ? rr : ll, was = smear.base[side], trail = j ? this.trail2 : this.trail;
        if (!arm.userData.tip) return;
        const band = HAFT_BAND[c.sp];
        for (let i = 1; i <= n; i++) {
          if (i < n) { const q = smear.poseAt(side, smear.from + ((smear.at - smear.from) * i) / n); this.place(arm, sh, [q[0].clone().add(now[0]).sub(was[0]), rock(q[1], side === 'r' ? 1 : -1), q[2]], c.reach); }
          else if (n > 1) this.place(arm, sh, now, c.reach);
          const tb = this.tipOf(arm);
          if (!tb) continue;
          let outer = tb[0], base;
          if (band) {
            // The head's blur: a band lying across the way the head is travelling over the screen, and as broad on the
            // screen all the way along (one width in the world would fill the view where the head passes close to the
            // eye at the top of the swing, and again out at the corners).
            const deep = -tb[0].z, at2 = deep > 0.3 ? [tb[0].x / deep, tb[0].y / deep] : null, last = this.smearHead[j];
            this.smearHead[j] = at2;
            if (!at2 || !last) continue;
            let ax = last[1] - at2[1], ay = at2[0] - last[0];
            const len = Math.hypot(ax, ay);
            if (len < 1e-6) continue;
            ax /= len; ay /= len;
            // (Its bright edge is the one away from the paws, and it stays that one for the whole blow.)
            const keep = this.smearAcross[j], pd = Math.max(0.1, -tb[1].z);
            if (keep ? ax * keep[0] + ay * keep[1] < 0 : ax * (tb[1].x / pd - at2[0]) + ay * (tb[1].y / pd - at2[1]) > 0) { ax = -ax; ay = -ay; }
            this.smearAcross[j] = [ax, ay];
            const w = band * (step >= 2 ? 1.25 : 1) * Math.min(1, (deep - 0.3) / 0.25) * deep * 0.5;
            outer = tb[0].clone(); outer.x += ax * w; outer.y += ay * w;
            base = tb[0].clone(); base.x -= ax * w; base.y -= ay * w;
          } else base = tb[1].lerp(tb[0], inner);
          // Only the part of the arc out in front of you.
          if (tb[0].z < -0.2) trail.push(outer, base, t - dt * (1 - i / n));
        }
      });
    }
    // (A big blow's smear lasts long enough to lie along the whole cut, corner to corner, and is brighter.)
    this.trail.update(t, bigBlow ? 0.24 : 0.11, bigBlow ? 1 : 0.8); this.trail2.update(t, bigBlow ? 0.24 : 0.11, bigBlow ? 1 : 0.8);
  }

  // The mallet takes the weapon's place in the right paw while mending.
  holdMallet(mk, key) {
    const c = this.cur, on = mk > 0.45;
    c.mallet.visible = on;
    const w = c.armR.userData.blade; if (w) w.visible = !on && !(this.helpK > 0.45);
    if (!on) return;
    // Its head lies along the blow, whichever way the haft points.
    const Z = _v1.copy(key[1]).normalize(), Y = HAMMER.axle.clone().cross(Z).normalize();
    c.mallet.position.copy(key[0]);
    c.mallet.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(Y.clone().cross(Z), Y, Z));
  }

  // Where the arrow lies on the bow, in camera space (null without a bow): arrows leave from here.
  arrowPoint() {
    const c = this.cur;
    if (!c || !c.bow) return null;
    const u = c.bow.userData;
    return c.bow.localToWorld(V(u.restX, -0.15, u.restZ));
  }

  // The boot comes up from below, drives out ahead and drops away.
  updateKick(p, bob) {
    const leg = this.cur.leg;
    if (!leg) return;
    leg.visible = p.kickT >= 0;
    if (!leg.visible) return;
    const u = p.kickT, land = KICK.wind;
    // Where the foot is: up from below, knee to the chest, driven out ahead, held a beat, and away.
    let foot;
    if (u < land * 0.55) foot = KICK_LOW.clone().lerp(KICK_UP, easeOut(u / (land * 0.55)));
    else if (u < land * 1.15) foot = KICK_UP.clone().lerp(KICK_OUT, easeInOut((u - land * 0.55) / (land * 0.6)));
    else if (u < 0.24) foot = KICK_OUT.clone();
    else foot = KICK_OUT.clone().lerp(KICK_LOW, easeInOut(Math.min(1, (u - 0.24) / (KICK.time - 0.24))));
    foot.add(bob);
    const reach = Math.max(0, Math.min(1, (-foot.z - 0.35) / 0.5)), hip = KICK_HIP;
    const dir = foot.clone().sub(hip).normalize(), Y = dir.clone().negate();
    // Toes up, sole to the foe.
    const Z = V(0, 1, 0.35 - 0.2 * reach).addScaledVector(Y, -V(0, 1, 0.35 - 0.2 * reach).dot(Y)).normalize(), X = new THREE.Vector3().crossVectors(Y, Z);
    leg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    leg.position.copy(foot).addScaledVector(dir, -LEG_LEN);
  }

  updateBow(p, F, w, t, bob, shR, shL) {
    const c = this.cur;
    this.updateKick(p, bob);
    if (F.shoulderL) shL = F.shoulderL.clone().add(bob);
    const draw = Math.min(1, p.draw / w.draw);
    // Lowering the bow to kick isn't loosing it.
    if (draw === 0 && this.prevDraw > 0) this.relAt = p.kickT >= 0 ? -1 : t;
    this.prevDraw = draw;
    const rel = this.relAt >= 0 ? t - this.relAt : 9;

    // Bow hand: rises to aim as the draw starts; after loosing it kicks forward, then settles.
    let l, aimK = 0;
    if (draw > 0) l = blendKey(F.l.rest, F.l.aim, aimK = easeOut(Math.min(1, p.draw / 0.15)));
    else if (rel < 0.5) {
      const k = easeInOut(Math.min(1, Math.max(0, rel - 0.08) / 0.42)); aimK = 1 - k;
      l = blendKey(F.l.aim, F.l.rest, k);
      if (rel < 0.08) l[0].z -= Math.sin((rel / 0.08) * Math.PI) * 0.03;
    } else l = F.l.rest;
    // Fetching the next arrow (0..1; the rules move in steps, so run smoothly between them): the bow drops low while
    // the other paw reaches back over the shoulder.
    if (p.nockT > 0) { const u = 1 - p.nockT / w.nock, step = SIM_DT / w.nock; this.nockU = this.nockU >= 0 && u > this.nockWas - 0.5 ? Math.max(u, Math.min(u + step, this.nockU + Math.max(0, t - this.nockLast) / w.nock)) : u; this.nockWas = u; }
    else this.nockU = -1;
    this.nockLast = t;
    const fillU = this.nockU;
    const mk = easeInOut(this.buildK || 0);
    this.helpK = Math.max(0, Math.min(1, (this.helpK || 0) + (p.help ? 1 : -1) * Math.min(0.1, Math.max(0, t - (this.helpLast ?? t))) * 6)); this.helpLast = t;
    const gest = this.gest && this.gestureAt(t, draw > 0 || fillU >= 0 || p.kickT >= 0 || p.build >= 0 || p.stunT > 0, [this.foxPaw || K(V(0, -0.3, -0.5), UP.clone()), F.l.rest]);
    this.kickK = (this.kickK || 0) + ((p.kickT >= 0 && p.kickT < 0.3 ? 1 : 0) - (this.kickK || 0)) * Math.min(1, Math.max(0, t - (this.kickLast ?? t)) * 16); this.kickLast = t;
    const helpK = easeInOut(this.helpK || 0);
    const lowK = Math.max(helpK, gest ? 0.55 * gest[2] * Math.sin(Math.min(1, (t - this.gestAt) / 0.5) * Math.PI) : 0, mk * 0.8, this.kickK * 0.45, fillU >= 0 ? 0.8 * easeInOut(Math.max(0, Math.min(1, (fillU - 0.12) * 4.5, (0.94 - fillU) * 3.5))) : 0);
    if (lowK > 0) l = blendKey(l, F.l.low, lowK);
    const ll = [l[0].clone().add(bob).addScaledVector(this.pumpL || V(0, 0, 0), 1 - aimK * 0.8), this.rock ? this.rock(l[1], -1).lerp(l[1], aimK * 0.8).normalize() : l[1]];
    if (draw >= 1) { ll[0].x += Math.sin(t * 31) * 0.0025; ll[0].y += Math.cos(t * 27) * 0.0025; } // the strain of a full draw
    this.place(c.armL, shL, ll, c.reach);
    // The bow keeps its own attitude on screen (limbs along the pose direction, belly to the target),
    // whatever angle the forearm comes in at.
    {
      const wd = ll[1].clone().normalize();
      // Turned a little toward three-quarter view, so the curve of the limbs and the string read apart.
      const yaw = F.bowYaw[0] + (F.bowYaw[1] - F.bowYaw[0]) * aimK + lowK * 0.5;
      const yb = V(Math.sin(yaw), 0, Math.cos(yaw));
      yb.addScaledVector(wd, -yb.dot(wd)).normalize();
      const xb = new THREE.Vector3().crossVectors(yb, wd);
      const qb = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xb, yb, wd));
      c.bow.quaternion.copy(c.armL.quaternion).invert().multiply(qb);
    }
    c.group.updateMatrixWorld(true);
    const ud = c.bow.userData;
    const bz = (a, m, b, u) => { const v = 1 - u; return a.clone().multiplyScalar(v * v).addScaledVector(m, 2 * v * u).addScaledVector(b, u * u); };
    // Where the string is held while the bow is just carried (pulled back a touch, level with the arrow).
    const held = c.bow.localToWorld(V(0.004, ud.tipY + F.hold, ud.restZ));

    // `hook` is the point the string paw's fingertips are at; `pullK` how far the string is drawn.
    let hook = held, pullK = 0, onString = true, carrying = false;
    const anchor = F.anchor.clone().add(bob);
    if (draw > 0) {
      pullK = easeOut(Math.min(1, p.draw / w.draw));
      hook = bz(held, V((held.x + anchor.x) * 0.5 + 0.02, Math.min(held.y, anchor.y) - 0.03, (held.z + anchor.z) * 0.5), anchor, pullK);
    }
    // Loosed: the paw flicks back off the string, goes up past the right of the view and over the shoulder to the
    // quiver, a moment there, then back down with an arrow, which is set on the string.
    if (fillU >= 0) {
      const q = F.pawQuiver.clone().add(bob), flick = anchor.clone().add(V(0.06, 0.02, 0.07));
      onString = false;
      if (fillU < NOCK_AT.flick) hook = anchor.clone().lerp(flick, easeOut(fillU / NOCK_AT.flick));
      else if (fillU < NOCK_AT.reach) hook = bz(flick, F.pawSide.clone().add(bob), q, easeInOut((fillU - NOCK_AT.flick) / (NOCK_AT.reach - NOCK_AT.flick)));
      else if (fillU < NOCK_AT.pull) { hook = q; hook.y += Math.sin(((fillU - NOCK_AT.reach) / (NOCK_AT.pull - NOCK_AT.reach)) * Math.PI * 2) * 0.02; }
      else { hook = bz(q, F.pawBack.clone().add(bob), held, easeInOut(Math.min(1, (fillU - NOCK_AT.pull) / (NOCK_AT.set - NOCK_AT.pull)))); carrying = true; }
      if (fillU >= NOCK_AT.set) { onString = true; carrying = false; } // on the string, with a last little tug
      if (onString) pullK = Math.sin(((fillU - NOCK_AT.set) / (1 - NOCK_AT.set)) * Math.PI) * 0.1;
      if (onString) hook = held.clone().lerp(anchor, pullK);
    }
    const loaded = mk < 0.5 && helpK < 0.5;
    let paw = [hook.clone().add(F.pawOff), UP.clone(), 0];
    if (!gest) this.foxPaw = [paw[0].clone().sub(bob), UP.clone(), 0];
    else { onString = onString && (t - this.gestAt < 0.03 || t - this.gestAt > 0.47); paw = blendKey(paw, [gest[0][0].clone().add(bob), gest[0][1], 0], gest[2]); }
    if (helpK > 0) { const h = haul(t); onString = onString && helpK < 0.2; paw = blendKey(paw, [h[0].add(bob), UP.clone(), 0], helpK); }
    if (mk > 0) { onString = onString && mk < 0.3; const ham = blendKey(HAMMER.dn, HAMMER.up, hammerAt(t - this.buildFrom)); paw = blendKey(paw, [ham[0].clone().add(bob), ham[1], 1], mk); }
    this.place(c.armR, (F.shoulderR || SH_R).clone().add(bob), paw, c.reach);
    this.holdMallet(mk, paw);

    const at = c.bow.worldToLocal(hook.clone());
    const buzz = rel < 0.45 && !onString ? Math.sin(rel * 75) * Math.exp(-rel * 13) * 0.08 : 0;
    updateBow(c.bow, onString ? 0.06 + 0.94 * pullK : 0, onString ? at : null, loaded && (onString || carrying), buzz, carrying ? at : null);
    this.trail.update(t); this.trail2.update(t);
  }
}

// Guard, shown where it's held: ink cracks over the planked back of a shield, more of them the less guard is left.
// (The same crack drawing the walls wear. The bar by the crosshair stays, for the creatures who block with a weapon.)
function shieldWear({ m, r }) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uCracks: shared.cracks, uDmg: { value: 0 } },
    vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D uCracks; uniform float uDmg; varying vec2 vUv;
      void main() {
        float cv = texture2D(uCracks, vUv * 0.62 + vec2(0.17, 0.23)).r;
        float crack = 1.0 - smoothstep(uDmg - 0.06, uDmg, cv);
        float rim = 1.0 - smoothstep(0.45, 0.5, distance(vUv, vec2(0.5)));
        gl_FragColor = vec4(0.15, 0.10, 0.07, crack * rim * 0.92);
      }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2), mat);
  mesh.matrixAutoUpdate = false; mesh.matrix.copy(m); mesh.visible = false; mesh.renderOrder = 2;
  return mesh;
}
