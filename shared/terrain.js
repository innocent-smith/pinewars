// Ground height for Pinehold. Shared by the server (physics) and the client (drawing), so it must
// stay a pure function of (x, z).
//
// The fort stands on a raised motte: a flat berm just outside the walls, a steep earthen bank, then a
// skirt that blends into the rolling meadow. A ramped road climbs to the gate, and a path drops from
// the sally port to the defenders' muster ground behind the fort.
import { noise2 } from './rng.js';

const N = noise2(21);
export const FORT = { x0: -18, x1: 18, z0: -34, z1: -6, floor: 5.5 };
export const BOUNDS = 74; // players are kept inside |x|,|z| < BOUNDS
export const HILL = { berm: 3.5, bankEnd: 14, bankDrop: 4.2, skirtEnd: 30 };
export const RAMP = { half: 3.4, edge: 3, end: 24 };     // road up to the gate
export const MUSTER = { x: 0, z: FORT.z0 - 12, r: 5, y: FORT.floor - 2.8 };
export const PADS = [{ x: -27.5, z: 14, r: 5.5 }, { x: 28, z: 16, r: 3.5 }]; // cabin and well

const smooth = (a, b, t) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
const mix = (a, b, t) => a + (b - a) * t;

function meadow(x, z) {
  return (N(x * 0.032, z * 0.032) - 0.5) * 4.2 + (N(x * 0.11 + 9, z * 0.11) - 0.5) * 0.6;
}

// Distance outside the fort's footprint (0 inside it).
export function fortDistance(x, z) {
  const dx = Math.max(FORT.x0 - x, 0, x - FORT.x1), dz = Math.max(FORT.z0 - z, 0, z - FORT.z1);
  return Math.hypot(dx, dz);
}

function raw(x, z) {
  const F = FORT.floor;
  const d = fortDistance(x, z);
  const inside = F + (N(x * 0.2, z * 0.2) - 0.5) * 0.12;
  // The motte: berm, steep bank, then a skirt into the meadow.
  const hill = inside - HILL.bankDrop * smooth(HILL.berm, HILL.bankEnd, d);
  let h = d < HILL.bankEnd - 2 ? hill : mix(hill, meadow(x, z), smooth(HILL.bankEnd - 2, HILL.skirtEnd, d));

  // Road ramp up to the gate: a causeway that cuts through the bank.
  if (z > FORT.z1) {
    const cx = Math.sin(z * 0.12) * 1.8 * smooth(4, 14, z - FORT.z1);
    const off = Math.abs(x + cx);
    const t = Math.max(0, z - FORT.z1 - HILL.berm) / (RAMP.end - HILL.berm);
    // Even grade from the berm down to the meadow, eased only at the very ends.
    const k = Math.min(1, t);
    const rampH = mix(F, Math.min(F, meadow(x, z) + 0.3), k < 0.08 ? k * k / 0.16 : k > 0.92 ? 1 - (1 - k) * (1 - k) / 0.16 : k);
    const w = 1 - smooth(RAMP.half, RAMP.half + RAMP.edge, off);
    if (z - FORT.z1 < RAMP.end + 6 && w > 0) h = Math.max(h, mix(h, rampH, w));
  }
  // The muster ground is a level terrace cut into the back of the hill.
  const md = Math.hypot(x - MUSTER.x, z - MUSTER.z);
  h = mix(h, MUSTER.y, 1 - smooth(MUSTER.r, MUSTER.r + 4, md));

  // Path down from the sally port to the muster ground.
  if (z < FORT.z0) {
    const off = Math.abs(x);
    const t = Math.min(1, (FORT.z0 - z) / (FORT.z0 - MUSTER.z));
    const pathH = mix(F, MUSTER.y, smooth(0, 1, t));
    const w = 1 - smooth(2.6, 5, off);
    if (w > 0 && z > MUSTER.z - 2) h = Math.max(h, mix(h, pathH, w));
  }
  // The attackers' camp sits on a flat meadow.
  const cd = Math.hypot(x, z - 52);
  h += (0 - h) * (1 - smooth(10, 22, cd)) * 0.85;
  // The world's edge rises into a wooded bowl.
  const edge = Math.max(Math.abs(x), Math.abs(z));
  h += smooth(62, 90, edge) * 9;
  return h;
}

export function pineholdGround(x, z) {
  let h = raw(x, z);
  // Level pads for buildings out in the field.
  for (const p of PADS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + 4) h = mix(h, raw(p.x, p.z), 1 - smooth(p.r, p.r + 4, d));
  }
  return h;
}

// Rise per metre of ground in direction (dx, dz), for slowing climbers on steep banks.
export function makeGrade(ground) {
  return (x, z, dx, dz) => {
    const e = 0.4;
    const gx = (ground(x + e, z) - ground(x - e, z)) / (2 * e);
    const gz = (ground(x, z + e) - ground(x, z - e)) / (2 * e);
    return gx * dx + gz * dz;
  };
}
export const pineholdGrade = makeGrade(pineholdGround);

// The ground of whichever map is being drawn. The server never switches it: its physics, routes and rules ask
// the World they're given (world.ground), since rooms on different maps run side by side. The page switches it
// when a battle on another map begins, so drawing code can keep asking groundHeight(x, z).
let active = pineholdGround, activeGrade = pineholdGrade;
export function groundHeight(x, z) { return active(x, z); }
export function grade(x, z, dx, dz) { return activeGrade(x, z, dx, dz); }
export function useTerrain(ground, gradeFn) { active = ground; activeGrade = gradeFn || makeGrade(ground); }
