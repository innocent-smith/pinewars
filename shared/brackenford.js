// Brackenford: a river valley fought over in Conquest. Five banners: a mill on each bank, a cave in a crag on each
// bank, and a ruined shrine on an isle mid-river. Nobody can wade the river: three bridges are the only ways over
// (the middle one in two spans, by way of the isle). Built deterministically, like Pinehold, so the server and every
// page agree on every piece.
//
// Laid out the same for both sides, turned half round about the middle: what stands at (x, z) for one side stands
// at (-x, -z) for the other. Russet (team 0) camp in the south (+z), Bluebell (team 1) in the north.
import { rng, noise2 } from './rng.js';
import { makeGrade } from './terrain.js';
import { copse, margin } from './map.js';

const N = noise2(57);
export const WATER = -1.0;            // the river's surface
const BED = WATER - 1.5;
const BOUNDS = 74;
const smooth = (a, b, t) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); };
const mix = (a, b, t) => a + (b - a) * t;

// ---- the river ----
// Its middle line z = rz(x) (an odd function, so the river is the same turned half round), and how far across it
// a point is: v, in metres, + toward the south bank.
export const rz = (x) => 5.5 * Math.sin(x * 0.042) + 1.2 * Math.sin(x * 0.12);
const rzd = (x) => 0.231 * Math.cos(x * 0.042) + 0.144 * Math.cos(x * 0.12);
const sec = (x) => Math.sqrt(1 + rzd(x) ** 2);
export const riverV = (x, z) => (z - rz(x)) / sec(x);
export const zAt = (x, v) => rz(x) + v * sec(x);
// Half the width of the deep water: wider round the isle, so there's a channel either side of it.
export const halfW = (x) => 5 + 8 * Math.exp(-((x / 15) ** 2));
export const ISLE = { rx: 14, rv: 6.5, top: WATER + 1.45 };
export const BANK_TOP = WATER + 1.0;
// The river flows from east to west.
export const FLOW = -1;

// Across the river from its middle: deep bed, a shelf of shallows you can stand in, a muddy bank up to the top.
function bankProfile(dv, h) {
  if (dv < h - 1.2) return BED;
  if (dv < h) return mix(BED, WATER - 0.45, smooth(h - 1.2, h, dv));
  if (dv < h + 0.9) return mix(WATER - 0.45, WATER + 0.05, (dv - h) / 0.9);
  if (dv < h + 2.8) return mix(WATER + 0.05, BANK_TOP, smooth(h + 0.9, h + 2.8, dv));
  return BANK_TOP;
}

// The valley floor, the same both ways round so neither side's ground is kinder. It climbs gently toward each camp
// and rises into wooded hills at the edge of the world.
function land(x, z) {
  const n = (s, o) => (N(x * s + o, z * s) + N(-x * s + o, -z * s)) * 0.5;
  const roll = (n(0.028, 0) - 0.5) * 3.4 + (n(0.09, 13) - 0.5) * 0.8;
  const away = Math.abs(riverV(x, z));
  const edge = Math.max(Math.abs(x), Math.abs(z));
  return 0.45 + smooth(12, 60, away) * 3.2 + roll + smooth(62, 104, edge) * 8;
}

// ---- where things stand (for team 0's half; the other half is the same turned round) ----
const CAVE = { x: 36, z: 30 };                 // Bramble Cave (B); Owl Cave (D) is at (-36, -30)
const CELL = 2;                                 // crag cells are 2 m square
const MILL = { x: -39 };                        // the mill house stands on the south bank here; Millrace (A)
const BRIDGES = [                               // x of each crossing, and its kind
  { x: -47, kind: 'wood', w: 3.4 },
  { x: 47, kind: 'wood', w: 3.4 },
];
const STONE_W = 4.4; // the stone bridge to the isle, two spans
export const CAMP = { z: 61, r: 10 };

// Level pads: { x, z, hx, hz, soft, y } (y filled in from the land at the middle).
const PADS = [];
const pad = (x, z, hx, hz, soft) => { const p = { x, z, hx, hz, soft }; p.y = land(x, z); PADS.push(p, { x: -x, z: -z, hx, hz, soft, y: p.y }); return p; };
const CAVE_PAD = pad(CAVE.x, CAVE.z, 14.5, 10, 7);
pad(-33, 15.5, 9, 7, 6);       // the mill yard
pad(0, CAMP.z, 15, 12, 10);    // the camps
const caveFloor = CAVE_PAD.y;
// The mill houses stand on a low embankment over the water.
const MILL_PADS = [];
for (const sg of [1, -1]) {
  const mx = MILL.x * sg, zw = zAt(mx, sg * (halfW(mx) + 3.3));
  MILL_PADS.push({ x: mx, z: zw + sg * 2.5, hx: 3.6, hz: 2.9, soft: 2.2, y: BANK_TOP + 0.12 });
}

const deckTop = (kind) => (kind === 'wood' ? WATER + 1.45 : WATER + 1.6);
// Every crossing: x, where it starts and ends across the river (v), its kind and width.
const ISLE_EDGE = ISLE.rv * 0.62;
const CROSSINGS = [
  ...BRIDGES.map((B) => ({ x: B.x, va: -(halfW(B.x) + 4.2), vb: halfW(B.x) + 4.2, kind: B.kind, w: B.w })),
  { x: 0, va: ISLE_EDGE, vb: halfW(0) + 4.2, kind: 'stone', w: STONE_W },
  { x: 0, va: -(halfW(0) + 4.2), vb: -ISLE_EDGE, kind: 'stone', w: STONE_W },
];
// The ramps up onto each end of each bridge: { x, z0 (deck end), z1 (foot of the ramp), hw, y (deck top) }.
const RAMPS = [];
for (const c of CROSSINGS) for (const v of [c.va, c.vb]) {
  const out = v > 0 ? 1 : -1;
  // (The isle end of a span lands on the isle's flat top: no ramp needed there.)
  if (Math.abs(v) < ISLE.rv) continue;
  RAMPS.push({ x: c.x, z0: zAt(c.x, v), z1: zAt(c.x, v + out * 4.5), hw: c.w / 2, y: deckTop(c.kind) });
}

function padded(x, z, h) {
  for (const p of PADS) {
    const dx = Math.max(0, Math.abs(x - p.x) - p.hx), dz = Math.max(0, Math.abs(z - p.z) - p.hz), d = Math.hypot(dx, dz);
    if (d < p.soft) h = mix(p.y, h, smooth(0, p.soft, d));
  }
  return h;
}

// Earth banked up round the foot of each crag, so the rock rises out of a slope; open at the three tunnel mouths.
// (dx, dz) from the crag's middle, in the south crag's own frame.
function mound(x, z) {
  for (const sg of [1, -1]) {
    const dx = (x - CAVE.x * sg) * sg, dz = (z - CAVE.z * sg) * sg;
    if (Math.abs(dx) > 22 || Math.abs(dz) > 17) continue;
    const e = Math.hypot(dx / 13.2, dz / 9.2);
    if (e < 0.95 || e > 1.6) continue;
    let k = (1 - smooth(1.0, 1.55, e)) * smooth(0.95, 1.0, e);
    // The mouths: north (toward the river), south (toward the camp), west.
    if (dz < 0) k *= smooth(3.2, 5.2, Math.abs(dx - 1));
    if (dz > 0) k *= smooth(3.2, 5.2, Math.abs(dx + 1));
    if (dx < 0) k *= smooth(3.2, 5.2, Math.abs(dz + 1));
    return 1.2 * k;
  }
  return 0;
}

export function brackenGround(x, z) {
  const L = padded(x, z, land(x, z)) + mound(x, z);
  const v = riverV(x, z), dv = Math.abs(v), hw = halfW(x);
  let h = dv < hw + 2.8 ? bankProfile(dv, hw) : mix(BANK_TOP, L, smooth(hw + 2.8, hw + 13, dv));
  // The isle: a flat top on low banks.
  const e = Math.hypot(x / ISLE.rx, v / ISLE.rv);
  if (e < 1.25) h = Math.max(h, e < 0.7 ? ISLE.top : e < 0.95 ? mix(ISLE.top, WATER + 0.05, smooth(0.7, 0.95, e)) : mix(WATER + 0.05, BED, smooth(0.95, 1.2, e)));
  for (const p of MILL_PADS) {
    const dx = Math.max(0, Math.abs(x - p.x) - p.hx), dz = Math.max(0, Math.abs(z - p.z) - p.hz), d = Math.hypot(dx, dz);
    if (d < p.soft) h = Math.max(h, mix(p.y, h, smooth(0, p.soft, d)));
  }
  // Ramps up to the bridges.
  for (const r of RAMPS) {
    const off = Math.abs(x - r.x) - r.hw;
    if (off > 2.5) continue;
    const t = (z - r.z0) / (r.z1 - r.z0);
    if (t < -0.02 || t > 1) continue;
    const want = mix(r.y - 0.02, h, smooth(0.15, 1, t));
    h = Math.max(h, mix(want, h, smooth(0, 2.5, off)));
  }
  return h;
}
export const brackenGrade = makeGrade(brackenGround);

// ---- the build ----
export const KINDS_EXTRA = {
  span: { hp: 1e9, mat: 'wood' },     // a wooden bridge's deck (drawn with the bridge)
  arch: { hp: 1e9, mat: 'stone' },    // the stone bridge's deck
  parapet: { hp: 1e9, mat: 'stone' }, // its low side walls
  abut: { hp: 1e9, mat: 'stone' },    // the footings under each end of a bridge
  crag: { hp: 1e9, mat: 'stone' },    // the rock the caves run through
  cavetop: { hp: 1e9, mat: 'stone' }, // a cave's roof
  pillar: { hp: 420, mat: 'stone' },  // the isle shrine's columns
  ruin: { hp: 380, mat: 'stone' },    // its fallen walls
  statue: { hp: 1e9, mat: 'stone' },  // a stone heron on the isle
};

// Where Brackenford's copses stand on the south bank: [x, z, how far across, how many trees, kind]. The north bank has
// the same, turned about the middle.
const COPSES = [
  [-50, 34, 8, 8], [-58, 21, 7, 7, 'birch'], [-22, 52, 6, 5], [58, 37, 7, 6], [-16, 27, 5, 4], [13, 31, 4, 3],
];

export function buildBrackenford(KINDS) {
  const pieces = [], decor = [];
  const add = (k, x, y, z, sx, sy, sz, extra = {}) => {
    const p = { id: pieces.length, k, x, y, z, sx, sy, sz, hp: (KINDS[k] || KINDS_EXTRA[k]).hp, sup: [], need: 1, ...extra };
    if (p.groups) p.sup = [...new Set(p.groups.flatMap((g) => g.ids))];
    else p.groups = p.sup.length ? [{ ids: p.sup, need: p.need }] : [];
    pieces.push(p);
    return p;
  };
  const fixed = { fixed: true, hide: true };
  const gy = brackenGround;
  // Both halves: f is called once as it is and once turned half round. s = 1 or -1.
  const both = (f) => { f(1); f(-1); };

  // ---- bridges ----
  const bridges = [];
  // A bridge along z at x, from bank to bank (or bank to isle). v0..v1: where it starts and ends across the river.
  const bridge = (x, va, vb, kind, w) => {
    const za = zAt(x, va), zb = zAt(x, vb), z0 = Math.min(za, zb), z1 = Math.max(za, zb), top = deckTop(kind);
    const deck = add(kind === 'wood' ? 'span' : 'arch', x, top - 0.3, (z0 + z1) / 2, w, 0.3, z1 - z0, { ...fixed, floor: true });
    const b = { x, z0, z1, w, top, kind, deck: deck.id, posts: [], rails: [] };
    // Footings under both ends, so nobody walks in under the deck from the shallows.
    // (From where the deck ends back toward the water, over the bank's slope; at the isle end, over the isle's.)
    for (const v of [va, vb]) {
      const inward = Math.abs(v) < ISLE.rv ? Math.sign(v) : -Math.sign(v);
      const vEnd = Math.abs(v) < ISLE.rv ? ISLE.rv * 0.98 * Math.sign(v) : v + inward * (v === va || v === vb ? 4.0 : 3.2);
      const zi = zAt(x, Math.abs(v) < ISLE.rv ? ISLE.rv * 0.72 * Math.sign(v) : v - Math.sign(v) * 1.3), zo = zAt(x, vEnd);
      add('abut', x, BED, (zi + zo) / 2, w, top - 0.3 - BED, Math.abs(zo - zi), { ...fixed, under: true });
    }
    if (kind === 'wood') {
      // Posts down both sides with a rail between each pair: break a post (or a rail) and there's a gap to fall through.
      const n = Math.max(2, Math.round((z1 - z0) / 2.3));
      for (const side of [-1, 1]) {
        const px = x + side * (w / 2 - 0.1), ids = [];
        for (let i = 0; i <= n; i++) ids.push(add('post', px, top - 0.35, z0 + 0.15 + (i / n) * (z1 - z0 - 0.3), 0.22, 1.55, 0.22).id);
        b.posts.push(...ids);
        for (let i = 0; i < n; i++) {
          const za2 = pieces[ids[i]].z, zb2 = pieces[ids[i + 1]].z;
          b.rails.push(add('rail', px, top + 0.3, (za2 + zb2) / 2, 0.12, 0.75, zb2 - za2 - 0.2, { sup: [ids[i], ids[i + 1]], need: 2 }).id);
        }
      }
    } else {
      for (const side of [-1, 1]) add('parapet', x + side * (w / 2 - 0.22), top - 0.05, (z0 + z1) / 2, 0.44, 0.95, z1 - z0, fixed);
    }
    bridges.push(b);
    return b;
  };
  // Wooden bridges up and down stream, from just past one bank's top to just past the other's; the stone bridge,
  // bank to isle to bank.
  for (const c of CROSSINGS) bridge(c.x, c.va, c.vb, c.kind, c.w);
  const hw0 = halfW(0), isleEdge = ISLE_EDGE;

  // ---- caves ----
  // A crag of rock cells round a chamber, with tunnels out to the north (the river), south (toward the camp) and west.
  // Each cell is solid rock or open floor; open cells inside the crag have a roof, but for a hole over the chamber.
  const caves = [];
  both((s) => {
    const cx0 = CAVE.x * s, cz0 = CAVE.z * s, R = rng(s > 0 ? 71 : 71);
    const open = (i, j) => {
      // (i, j) in cells, for team 0's cave; the other is the same turned round.
      if (i >= -2 && i <= 2 && j >= -1 && j <= 1) return true;            // the chamber
      if ((i === 0 || i === 1) && j <= -2) return true;                    // north tunnel, toward the river
      if ((i === -1 || i === 0) && j >= 2) return true;                    // south tunnel, toward the camp
      if ((j === -1 || j === 0) && i <= -3) return true;                   // west tunnel
      return false;
    };
    // A ragged outline: notches and buttresses, the same for both crags (looked up by the first one's numbering).
    const inCrag = (i, j) => { const li = s > 0 ? i : -i, lj = s > 0 ? j : -j; return (i / 6.6) ** 2 + (j / 4.6) ** 2 < 0.8 + 0.42 * rng(500 + (li + 7) * 31 + (lj + 5) * 7)(); };
    const cave = { x: cx0, z: cz0, floor: caveFloor, cells: [], roofs: [], sky: [] };
    for (let i = -6; i <= 6; i++) for (let j = -4; j <= 4; j++) {
      if (!inCrag(i, j)) continue;
      // Turned round for the other side: cell (i, j) of this cave sits at (-i, -j) of the first one's layout.
      const x = cx0 + i * CELL, z = cz0 + j * CELL;
      const li = s > 0 ? i : -i, lj = s > 0 ? j : -j;
      const edge = Math.max(Math.abs(i) / 6.6, Math.abs(j) / 4.6);
      // (The same heights both sides: the second cave's cells are looked up by the first one's numbering.)
      const hr = rng(1000 + (li + 7) * 31 + (lj + 5) * 7)();
      const top = caveFloor + 4.4 + (1 - edge) * 2.2 + hr * 1.3; // (never low enough to climb from the bank of earth below)
      if (open(li, lj)) {
        const sky = li === 1 && lj === 0;
        if (!sky) cave.roofs.push(add('cavetop', x, caveFloor + 3.35, z, CELL, top - (caveFloor + 3.35), CELL, fixed).id);
        else cave.sky.push([x, z]);
      } else cave.cells.push(add('crag', x, caveFloor - 0.8, z, CELL, top - caveFloor + 0.8, CELL, fixed).id);
    }
    caves.push(cave);
  });

  // ---- the mills ----
  const hut = (x0, z0, w, d, doorSide, base, H = 2.5) => {
    const T = 0.22, corners = [], panels = [];
    for (const [cx, cz] of [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]]) corners.push(add('post', cx, base - 0.1, cz, 0.3, H + 0.15, 0.3));
    const wall = (ax, az, bx, bz, door) => {
      const len = Math.hypot(bx - ax, bz - az), n = Math.round(len);
      for (let i = 0; i < n; i++) {
        if (door && i === Math.floor(n / 2)) continue;
        const t = (i + 0.5) / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t, alongX = Math.abs(bx - ax) > 0.1;
        panels.push(add('panel', px, base - 0.05, pz, alongX ? len / n - 0.02 : T, H, alongX ? T : len / n - 0.02).id);
      }
    };
    wall(x0, z0, x0 + w, z0, doorSide === 'n'); wall(x0, z0 + d, x0 + w, z0 + d, doorSide === 's');
    wall(x0, z0, x0, z0 + d, doorSide === 'w'); wall(x0 + w, z0, x0 + w, z0 + d, doorSide === 'e');
    return add('thatch', x0 + w / 2, base + H, z0 + d / 2, w + 1.0, 1.6, d + 1.0, { groups: [{ ids: corners.map((p) => p.id), need: 2 }, { ids: panels, need: Math.ceil(panels.length * 0.3) }] });
  };
  const mills = [];
  both((s) => {
    // The mill house stands on the bank top with its wheel in the water below it; its yard (the banner) is behind.
    const mx = MILL.x * s, hw = halfW(mx);
    const zWall = zAt(mx, s * (hw + 3.3));     // the house's river wall
    const w = 6, d = 5;
    const x0 = mx - w / 2, z0 = s > 0 ? zWall : zWall - d;
    const base = BANK_TOP + 0.12;
    hut(x0, z0, w, d, s > 0 ? 's' : 'n', base);
    const wz = zAt(mx, s * (hw + 1.35));
    mills.push({ x: mx, z: wz, y: WATER + 0.9, r: 2.3, wall: zWall, s, base });
    // (Nobody walks through the wheel.)
    add('abut', mx, WATER - 1.5, wz, 4.8, 4.9, 0.9, fixed);
    // Inside: the pit wheel and the millstones on their frame, against the river wall (drawn with the scenery).
    add('abut', mx + s * 1.6, base - 0.1, zWall + s * 0.97, 1.9, 2.0, 1.55, fixed);   // the frame, stones and hopper
    add('abut', mx - s * 0.15, base - 0.1, zWall + s * 0.55, 1.7, 0.85, 0.5, fixed);  // the pit wheel's top in its slot
    // A lean-to shed and a log palisade with gaps, round the yard. The palisade can be mended.
    const yx = -33 * s, yz = 15.5 * s, yb = gy(yx, yz);
    hut(yx + 4.5 * s - (s > 0 ? 0 : 4), yz - 6.5 * s - (s > 0 ? 0 : 3), 4, 3, s > 0 ? 's' : 'n', gy(yx + 6.5 * s, yz - 5 * s), 2.2);
    const LOG = 0.5;
    // South side (toward the camp) of the yard: two runs with a gap between; east side: one run.
    for (const [a, b] of [[-8, -3.2], [2.6, 7.5]]) for (let x = a; x < b; x += LOG) {
      const px = yx + x * s, pz = yz + 6.8 * s;
      add('log', px, gy(px, pz) - 0.25, pz, LOG, 2.1 + ((Math.round(x * 2) * 7) % 5) * 0.06 + 0.25, LOG, { wall: true });
    }
    for (let z = -5.5; z < 2; z += LOG) {
      const px = yx + 9.2 * s, pz = yz + z * s;
      add('log', px, gy(px, pz) - 0.25, pz, LOG, 2.1 + ((Math.round(z * 2) * 3) % 5) * 0.06 + 0.25, LOG, { wall: true });
    }
    // Clutter to fight round.
    const R = rng(23);
    for (const [x, z, k] of [[-5, -1, 'crate'], [-4.2, -2.1, 'barrel'], [3.5, 2.2, 'hay'], [5.5, -1.5, 'logpile'], [-1.5, 3.8, 'crate'], [0.2, 4.4, 'barrel'], [-7.5, 2.5, 'hay'], [6.8, 3.5, 'crate']]) {
      const px = yx + x * s, pz = yz + z * s, size = k === 'logpile' ? [3.2, 1.4, 1.5] : k === 'hay' ? [1.6, 0.95, 1.0] : k === 'barrel' ? [0.8, 1.0, 0.8] : [1.1, 1.1, 1.1];
      add(k, px, gy(px, pz) - 0.04, pz, ...size);
      R();
    }
  });

  // ---- the isle shrine ----
  // Broken columns and fallen walls round the banner, clear of where the bridges land.
  // (Placed by u along the isle and v across it.)
  for (const [u, v, h] of [[-4, 3.4, 3.1], [-7, -1.2, 2.2], [4, -3.4, 3.1], [7, 1.2, 2.2], [-3.4, -2.6, 1.3], [3.4, 2.6, 1.3]]) {
    const z = zAt(u, v);
    add('pillar', u, gy(u, z) - 0.1, z, 0.75, h + 0.1, 0.75);
  }
  for (const [u, v, sx, sz, h] of [[-9, 0, 0.7, 3.2, 1.25], [9, 0, 0.7, 3.2, 1.25], [-4.6, -3.4, 1.8, 0.6, 0.85], [4.6, 3.4, 1.8, 0.6, 0.85]]) {
    const z = zAt(u, v);
    add('ruin', u, gy(u, z) - 0.2, z, sx, h + 0.2, sz);
  }
  // Two stone herons keep watch, one at each end of the isle.
  const herons = [];
  for (const sg of [1, -1]) {
    const u = 6.4 * sg, z = zAt(u, -0.9 * sg);
    herons.push({ x: u, z, y: gy(u, z), face: sg > 0 ? -Math.PI / 2 : Math.PI / 2, id: add('statue', u, gy(u, z) - 0.1, z, 1.05, 2.9, 1.05, fixed).id });
  }

  // ---- cover by the bridge ends: barricades of stakes and log piles ----
  both((s) => {
    for (const B of BRIDGES) {
      const bx = B.x * s, hw = halfW(bx);
      for (const v of [hw + 9.5, -(hw + 9.5)]) {
        const z = zAt(bx, v), side = v > 0 ? 1 : -1;
        add('stakes', bx - 4.2, gy(bx - 4.2, z) - 0.05, z + side * 0.6, 3, 1.3, 0.7);
        add('logpile', bx + 4.4, gy(bx + 4.4, z + side * 2), z + side * 2, 3.2, 1.4, 1.5);
      }
    }
    // At the foot of the stone bridge.
    const z = zAt(0, s * (hw0 + 9));
    add('stakes', -4.6, gy(-4.6, z) - 0.05, z, 3, 1.3, 0.7);
    add('stakes', 4.6, gy(4.6, z) - 0.05, z, 3, 1.3, 0.7);
    add('hay', 6.5 * s, gy(6.5 * s, z + 3 * s) - 0.05, z + 3 * s, 1.6, 0.95, 1.0);
    // By the camp.
    for (const [x, z, k] of [[-12, 52, 'crate'], [-10.6, 51, 'barrel'], [12, 52, 'logpile'], [-6, 49.5, 'hay'], [7, 70, 'crate']]) {
      const px = x * s, pz = z * s;
      add(k, px, gy(px, pz) - 0.04, pz, ...(k === 'logpile' ? [3.2, 1.4, 1.5] : k === 'hay' ? [1.6, 0.95, 1.0] : k === 'barrel' ? [0.8, 1.0, 0.8] : [1.1, 1.1, 1.1]));
    }
  });
  // Halfway along each flank, a broken-down cart shed and a rail fence to break up the open meadow.
  both((s) => {
    for (const [x, z] of [[-18, 30], [18, 26]]) {
      for (let i = 0; i < 4; i++) add('rail', (x + i * 2.1) * s, gy((x + i * 2.1) * s, z * s) + 0.25, z * s, 2, 0.7, 0.14);
    }
    add('stakes', -24 * s, gy(-24 * s, 38 * s) - 0.05, 38 * s, 3, 1.3, 0.7);
    add('stakes', 22 * s, gy(22 * s, 44 * s) - 0.05, 44 * s, 3, 1.3, 0.7);
    add('logpile', 4 * s, gy(4 * s, 34 * s), 34 * s, 3.2, 1.4, 1.5);
    add('logpile', -5 * s, gy(-5 * s, 27 * s), 27 * s, 3.2, 1.4, 1.5);
  });

  // ---- the banners ----
  const flagAt = (id, name, x, z, r, y) => ({ id, name, x, z, r, y: y ?? gy(x, z) });
  const flags = [
    flagAt('A', 'Millrace', -33, 15.5, 6),
    flagAt('B', 'Bramble Cave', CAVE.x - 1, CAVE.z, 4.6, caveFloor),
    flagAt('C', 'Heron Isle', 0, 0, 6.2),
    flagAt('D', 'Owl Cave', -CAVE.x + 1, -CAVE.z, 4.6, caveFloor),
    flagAt('E', 'Weir Mill', 33, -15.5, 6),
  ];
  flags.forEach((f, i) => { f.i = i; f.cave = f.id === 'B' || f.id === 'D'; });

  // ---- worn paths (drawing only) ----
  const PATHS = [];
  const path = (pts, w = 2.6) => { for (let i = 0; i < pts.length - 1; i++) PATHS.push([...pts[i], ...pts[i + 1], w]); };
  both((s) => {
    const P = (pts) => pts.map(([x, z]) => [x * s, z * s]);
    path(P([[0, 54], [-2, 44], [1, 34], [0, zAt(0, hw0 + 4.6)]]), 2.8);                               // camp to the stone bridge
    path(P([[-5, 54], [-14, 44], [-24, 30], [-31, 20], [-33, 15.5]]));                                   // camp to the mill
    path(P([[-33, 15.5], [-40, 12], [-46, zAt(-47, halfW(-47) + 4.6)]]));                                // mill to the west bridge
    path(P([[6, 54], [18, 48], [CAVE.x - 1.5, CAVE.z + 11]]));                                           // camp to the cave's south mouth
    path(P([[CAVE.x + 1, CAVE.z - 10], [43, 16], [47, zAt(47, halfW(47) + 4.6)]]));                      // cave's north mouth to the east bridge
    path(P([[CAVE.x - 14, CAVE.z - 1], [20, 24], [6, zAt(0, hw0 + 6)]]), 2.2);                           // cave's west mouth toward the isle
    path(P([[0, 0], [0, zAt(0, isleEdge)]]), 2.8);
    path(P([[-6, 0.6], [6, -0.6]]), 2.4);
  });
  const road = (x, z) => {
    let best = 0;
    for (const [ax, az, bx, bz, w] of PATHS) {
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < w) best = Math.max(best, (1 - d / w) * 0.9);
    }
    for (const f of flags) { const d = Math.hypot(x - f.x, z - f.z); if (d < f.r) best = Math.max(best, 0.55 * (1 - d / f.r) + 0.15); }
    for (const sgn of [1, -1]) { const d = Math.hypot(x, z - sgn * CAMP.z); if (d < 9) best = Math.max(best, 0.4 * (1 - d / 9)); }
    for (const c of caves) for (const id of c.roofs) { const p = pieces[id]; const ox = Math.abs(x - p.x) - 1.3, oz = Math.abs(z - p.z) - 1.3; if (ox < 0.8 && oz < 0.8) best = Math.max(best, 0.95 - Math.max(0, ox, oz) * 0.5); }
    for (const c of caves) for (const [sx, sz] of c.sky) if (Math.abs(x - sx) < 1.4 && Math.abs(z - sz) < 1.4) best = Math.max(best, 0.8);
    return best;
  };

  // ---- trees and rocks ----
  const trees = [], rocks = [];
  const TR = rng(91);
  const nearPiece = (x, z, pad) => pieces.some((p) => Math.abs(p.x - x) < p.sx / 2 + pad && Math.abs(p.z - z) < p.sz / 2 + pad);
  const clear = (x, z, pad) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > 92) return false;
    if (road(x, z) > 0.05) return false;
    for (const f of flags) if (Math.hypot(x - f.x, z - f.z) < f.r + 3 + pad) return false;
    for (const sgn of [1, -1]) if (Math.hypot(x, z - sgn * CAMP.z) < CAMP.r + 5 + pad) return false;
    for (const sgn of [1, -1]) if (Math.abs(x - sgn * CAVE.x) < 15 + pad && Math.abs(z - sgn * CAVE.z) < 11 + pad) return false;
    for (const b of bridges) if (Math.abs(x - b.x) < b.w / 2 + 3 + pad && z > b.z0 - 7 && z < b.z1 + 7) return false;
    if (Math.abs(riverV(x, z)) < halfW(x) + 1.5) return false;
    if (Math.hypot(x / ISLE.rx, riverV(x, z) / ISLE.rv) < 1.3) return false;
    if (nearPiece(x, z, pad)) return false;
    return true;
  };
  // Willows lean over the banks; birches and pines on the valley sides; the hills round the edge are thick with pines.
  const sym = (list, t) => { list.push(t); list.push({ ...t, x: -t.x, z: -t.z }); };
  let tries = 0;
  while (trees.length < 54 && tries++ < 4000) {
    const x = (TR() - 0.5) * 170, v = (TR() < 0.5 ? -1 : 1) * (halfW(x) + 3.4 + TR() * 5);
    const z = zAt(x, v);
    if (!clear(x, z, 2.2) || !clear(-x, -z, 2.2)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 6)) continue;
    const s0 = 0.9 + TR() * 0.5;
    sym(trees, { x, z, s: s0, r: 0.3 * s0, y: gy(x, z), kind: 'willow' });
  }
  while (trees.length < 300 && tries++ < 20000) {
    const x = (TR() - 0.5) * 184, z = TR() * 92;
    const edge = Math.max(Math.abs(x), Math.abs(z));
    const away = Math.abs(riverV(x, z));
    const dense = edge > 66 ? 1 : edge > 56 ? 0.7 : edge > 46 ? 0.4 : away < 20 ? 0.07 : 0.16;
    if (TR() > dense) continue;
    if (!clear(x, z, 4) || !clear(-x, -z, 4)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.4)) continue;
    const s0 = 0.85 + TR() * 0.75;
    sym(trees, { x, z, s: s0, r: 0.32 * s0, y: gy(x, z) });
  }
  // A great old oak on the isle's west end, and its twin at the east end.
  sym(trees, { x: -11.6, z: zAt(-11.6, 0), s: 1.25, r: 0.75, y: gy(-11.6, zAt(-11.6, 0)), kind: 'oak' });
  tries = 0;
  while (rocks.length < 60 && tries++ < 6000) {
    const x = (TR() - 0.5) * 150, z = TR() * 75;
    if (!clear(x, z, 2.5) || !clear(-x, -z, 2.5)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3)) continue;
    const s0 = 0.6 + TR() * 1.1;
    sym(rocks, { x, z, s: s0, r: 0.95 * s0, h: 1.2 * s0, y: gy(x, z) });
  }
  // Boulders tumbled round the crags' feet.
  both((s) => {
    for (const [i, j, sc] of [[-7.4, 2.5, 1.3], [7.2, -1.2, 1.5], [5.5, 4.8, 1.1], [-5.8, -4.6, 1.2], [6.9, 3.2, 0.8], [-7.6, -1.5, 0.9]]) {
      const x = (CAVE.x + i * CELL) * s, z = (CAVE.z + j * CELL) * s;
      rocks.push({ x, z, s: sc, r: 0.95 * sc, h: 1.2 * sc, y: gy(x, z) });
    }
  });

  // ---- copses ----
  // Stands of trees on the valley sides, a clump or two by the ways down to the water, and the margin thickened to
  // meet the woods beyond: each one on this bank has its twin on the other. Planted last, by a count of their own, so
  // every tree and boulder that stood here before is where it was (and the kind it was: the page picks a tree's kind
  // by its place in this list). Roads, banners, camps, caves and bridges are left open, as they are for every tree.
  const CR = rng(57), openBoth = (x, z) => clear(x, z, 3) && clear(-x, -z, 3);
  for (const site of COPSES) copse(CR, trees, rocks, gy, site, openBoth, (t) => sym(trees, t));
  margin(CR, trees, rocks, gy, 16, openBoth, (t) => sym(trees, t), true);

  // ---- spawns ----
  // At camp, inside the ribbons; and round each banner, wherever there's room to stand.
  const pens = [{ x: 0, z: CAMP.z, r: CAMP.r }, { x: 0, z: -CAMP.z, r: CAMP.r }];
  // Twenty at each camp, so sixteen coming back at once each find a spot of their own: rows toward the river and along
  // the flanks, clear of the tents, the fire (2 m behind the middle) and the great banner (all drawn in conquest.js).
  const CAMP_SPOTS = [[-6, -2], [-3, -2], [0, -2], [3, -2], [6, -2], [-4.5, -5.5], [-1.5, -5.5], [1.5, -5.5], [4.5, -5.5],
    [-3, -8.5], [0, -8.5], [3, -8.5], [-6, 1.5], [-3.5, 1.5], [3.5, 1.5], [6, 1.5], [-5.5, 4.5], [-2, 5], [2, 5], [5.5, 4.5]];
  const base = [0, 1].map((t) => {
    const s = t === 0 ? 1 : -1;
    return CAMP_SPOTS.map(([x, z]) => ({ x: x * s, z: (CAMP.z + z) * s, yaw: t === 0 ? 0 : Math.PI }));
  });
  const deep = (x, z) => brackenGround(x, z) < WATER - 0.3;
  const flagSpawns = flags.map((f) => {
    const out = [];
    for (let k = 0; k < 60 && out.length < 12; k++) {
      const a = (k / 60) * Math.PI * 2 * 3 + f.i, r = (f.cave ? 1.8 : 3) + (k % 3) * (f.cave ? 0.9 : 1.4);
      const x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
      if (deep(x, z) || pieces.some((p) => p.k !== 'cavetop' && p.y < f.y + 1.6 && Math.abs(p.x - x) < p.sx / 2 + 0.7 && Math.abs(p.z - z) < p.sz / 2 + 0.7)) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + 0.9) || rocks.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 0.9)) continue;
      if (Math.abs(gy(x, z) - f.y) > 1.2) continue;
      // Face away from the river toward the middle of things.
      out.push({ x, z, yaw: Math.atan2(-(0 - x), -(0 - z)) });
    }
    return out;
  });

  // ---- the cave map: where it's dark under rock (drawing only) ----
  const caveCells = [];
  for (const c of caves) for (const id of c.roofs) { const p = pieces[id]; caveCells.push({ x: p.x, z: p.z, s: CELL, y: p.y }); }

  return {
    id: 'brackenford', mode: 'conquest', name: 'Brackenford',
    ground: brackenGround, grade: brackenGrade, road, water: { level: WATER, flow: FLOW },
    pieces, trees, rocks, decor, bounds: BOUNDS,
    flags, pens, spawns: { base, flags: flagSpawns }, bridges, caves, caveCells, mills, herons, sky: caves.flatMap((c) => c.sky),
    objective: null, fort: null, pen: null,
    river: { rz, riverV, zAt, halfW, isle: ISLE, bankTop: BANK_TOP },
    weirs: [60, -60], // a line of stones across the river past each wooden bridge (drawn only: it's out in the deep)
  };
}
