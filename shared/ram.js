// Siege's battering ram: a covered frame on four wheels with a log slung inside, knocked together from the Lodge's
// timber once the attackers have taken it. It runs on a fixed track from the Lodge's woodpile, up the causeway, to the
// gate. Shared so the server moves it and every screen draws it in the same place. See docs/siege-stages.md.

// speed: meters a second for one attacker pushing on the flat (faster with more, slower uphill, as for a ring);
// beside: how near its middle line someone must stand to push it, or to hold it; back: how fast it rolls back down a
// slope with nobody pushing; every: seconds between swings at the gate; blow: what each swing does to each gate door;
// hp: what it takes to break it; rebuild: seconds until a new one stands at the woodpile; len, wide, tall: its size.
export const RAM = { speed: 0.9, beside: 1.7, back: 0.4, every: 2.4, blow: 300, hp: 900, rebuild: 40, len: 3.4, wide: 1.7, tall: 2.3 };

// How far ahead of its middle the iron-shod head of the log reaches.
export const NOSE = RAM.len / 2 + 0.35;

// A track: points along the ground, with the distance to each.
export function makeTrack(points) {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, at, length: at[at.length - 1] };
}

// Where the ram's middle is, s meters along, and which way it faces (yaw: facing -z is 0, as for creatures).
// Corners are rounded off over a couple of meters so it turns rather than snapping round.
export function along(track, s) {
  const p = pointAt(track, s), a = pointAt(track, s - 1.2), b = pointAt(track, s + 1.2);
  return { x: p[0], z: p[1], yaw: Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])) };
}

function pointAt(track, s) {
  const { points, at, length } = track;
  const t = Math.max(0, Math.min(length, s));
  let i = 1;
  while (i < at.length - 1 && at[i] < t) i++;
  const k = (t - at[i - 1]) / (at[i] - at[i - 1] || 1);
  // Past either end, carry straight on (for the turn ahead of the first point and beyond the last).
  const ex = s < 0 ? s : s > length ? s - length : 0;
  const [ax, az] = points[i - 1], [bx, bz] = points[i];
  const L = Math.hypot(bx - ax, bz - az) || 1;
  return [ax + (bx - ax) * k + ((bx - ax) / L) * ex, az + (bz - az) * k + ((bz - az) / L) * ex];
}

// The ram's footprint as the line down its middle, nose to tail.
export function ends(pos) {
  const fx = -Math.sin(pos.yaw), fz = -Math.cos(pos.yaw);
  return { nx: pos.x + fx * NOSE, nz: pos.z + fz * NOSE, tx: pos.x - fx * (RAM.len / 2), tz: pos.z - fz * (RAM.len / 2), fx, fz };
}

// How far a point is from the ram's middle line.
export function fromRam(pos, x, z) {
  const e = ends(pos), vx = e.nx - e.tx, vz = e.nz - e.tz, L2 = vx * vx + vz * vz;
  const k = Math.max(0, Math.min(1, ((x - e.tx) * vx + (z - e.tz) * vz) / L2));
  return Math.hypot(x - (e.tx + vx * k), z - (e.tz + vz * k));
}

// Where a ray first meets the ram's body (its frame and roof, as one box), or null.
export function rayRam(pos, groundY, ox, oy, oz, dx, dy, dz, maxT) {
  const c = Math.cos(pos.yaw), s = Math.sin(pos.yaw);
  // Into the ram's own frame: x across it, z along it (its back toward +z), y up from the ground under it.
  const lx = (ox - pos.x) * c - (oz - pos.z) * s, lz = (ox - pos.x) * s + (oz - pos.z) * c, ly = oy - groundY;
  const ldx = dx * c - dz * s, ldz = dx * s + dz * c;
  let t0 = 0, t1 = maxT;
  for (const [o, d, lo, hi] of [[lx, ldx, -RAM.wide / 2, RAM.wide / 2], [ly, dy, 0.2, RAM.tall], [lz, ldz, -RAM.len / 2, RAM.len / 2]]) {
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return null; continue; }
    let a = (lo - o) / d, b = (hi - o) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}
