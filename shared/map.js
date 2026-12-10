// Pinehold: a log palisade fort on a low rise in a pine forest. Built deterministically so the
// server and every client agree on every piece. Each piece is a breakable axis-aligned box.
import { rng } from './rng.js';
import { pineholdGround as groundHeight, pineholdGrade, FORT, BOUNDS, HILL, MUSTER, fortDistance } from './terrain.js';
import { makeTrack, NOSE as RAM_NOSE } from './ram.js';

// Piece kinds: how they look (client) and how tough they are.
export const KINDS = {
  log: { hp: 160, mat: 'wood' },      // palisade log, pointed top
  door: { hp: 520, mat: 'wood' },     // gate door
  post: { hp: 240, mat: 'wood' },
  deck: { hp: 140, mat: 'wood' },     // walkway or tower floor
  rail: { hp: 60, mat: 'wood' },
  roof: { hp: 160, mat: 'wood' },     // drawn as a four-sided roof
  thatch: { hp: 120, mat: 'straw' },  // drawn as a straw roof
  panel: { hp: 95, mat: 'wood' },     // hut wall plank panel
  step: { hp: 150, mat: 'wood' },
  crate: { hp: 70, mat: 'wood' },
  barrel: { hp: 55, mat: 'wood' },    // drawn as a barrel
  hay: { hp: 40, mat: 'straw' },
  stakes: { hp: 130, mat: 'wood' },   // sharpened stake barricade
  logpile: { hp: 220, mat: 'wood' },
  stone: { hp: 600, mat: 'stone' },
  sticks: { hp: 320, mat: 'wood' },   // a section of a beaver's barricade (see BAR in species.js)
};
// Pinehold's palisade is built five times as tough as the same logs elsewhere, and its gate three times, so a fort is a
// fort: a blow or two no longer opens it, and the gate is the way in. (Mending keeps pace: see the server's mend.)
export const FORT_HP = { log: 800, door: 1500 };
// A keg is the one thing that opens them quickly: it does this many times as much to them as to anything else. Against
// the palisade one opens a gap about a meter wide.
export const FORT_KEG = { log: 2, door: 1.5 };

// Where Pinehold's copses stand: [x, z, how far across, how many trees, kind]. The birches are a stand apiece on each
// flank, bright enough in autumn to steer by.
const COPSES = [
  [-47, 31, 8, 9, 'birch'], [-51, 5, 8, 8], [-40, -22, 7, 6], [-34, 48, 6, 5],
  [49, 28, 8, 9], [52, -3, 7, 7, 'birch'], [41, -25, 7, 6], [36, 50, 6, 5],
  [-14, 35, 4, 3], [17, 31, 4, 3], [-30, -52, 7, 6], [28, -56, 7, 6],
];

// A copse: up to n trees in a clump `rad` across, each far enough from the next to walk between. `open(x, z)` says
// where one may stand, `put` plants it. (Both maps grow theirs with this.)
export function copse(R, trees, rocks, gy, [cx, cz, rad, n, kind], open, put) {
  for (let got = 0, tries = 0; got < n && tries < n * 40; tries++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * rad, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    if (!open(x, z) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3) || rocks.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 1.4)) continue;
    const s = 0.9 + R() * 0.7;
    put(kind ? { x, z, s, r: 0.32 * s, y: gy(x, z), kind } : { x, z, s, r: 0.32 * s, y: gy(x, z) }); got++;
  }
}
// The margin: n more trees scattered over the last stretch before the edge of the ground, thicker the farther out.
export function margin(R, trees, rocks, gy, n, open, put, half = false) {
  for (let got = 0, tries = 0; got < n && tries < n * 80; tries++) {
    const x = (R() - 0.5) * 156, z = half ? R() * 78 : (R() - 0.5) * 156, edge = Math.max(Math.abs(x), Math.abs(z));
    if (edge < 56 || R() > (edge - 52) / 22) continue;
    if (!open(x, z) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.2) || rocks.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 1.4)) continue;
    const s = 0.85 + R() * 0.75;
    put({ x, z, s, r: 0.32 * s, y: gy(x, z) }); got++;
  }
}

export function buildMap() {
  const pieces = [];
  const decor = [];
  const add = (k, x, y, z, sx, sy, sz, extra = {}) => {
    const p = { id: pieces.length, k, x, y, z, sx, sy, sz, hp: KINDS[k].hp, sup: [], need: 1, ...extra };
    // Support rules: the piece falls when ANY group has fewer than `need` of its pieces left.
    if (p.groups) p.sup = [...new Set(p.groups.flatMap((g) => g.ids))];
    else p.groups = p.sup.length ? [{ ids: p.sup, need: p.need }] : [];
    pieces.push(p);
    return p;
  };
  const gy = (x, z) => groundHeight(x, z);
  const F = FORT.floor;

  // ---- Palisade ----
  const LOG = 0.5;
  const wallH = (i) => 2.75 + ((i * 7) % 5) * 0.06;
  let n = 0;
  // South wall with the gate gap.
  for (let x = FORT.x0 + LOG / 2; x < FORT.x1; x += LOG) {
    if (Math.abs(x) < 2.6) continue;
    // In front of the walkways the logs are cut level, so archers can shoot down over them.
    const h = wallH(n++);
    add('log', x, gy(x, FORT.z1) - 0.25, FORT.z1, LOG, (Math.abs(x) > 6 ? 2.72 + (n % 3) * 0.015 : h) + 0.25, LOG, { wall: true, hp: FORT_HP.log });
  }
  // North wall, with an open sally port the defenders use (and bold attackers can flank through).
  for (let x = FORT.x0 + LOG / 2; x < FORT.x1; x += LOG) {
    if (Math.abs(x) < 1.6) continue;
    add('log', x, gy(x, FORT.z0) - 0.25, FORT.z0, LOG, wallH(n++) + 0.25, LOG, { wall: true, hp: FORT_HP.log });
  }
  for (let z = FORT.z0 + LOG; z < FORT.z1 - LOG / 2; z += LOG) {
    add('log', FORT.x0, gy(FORT.x0, z) - 0.25, z, LOG, wallH(n++) + 0.25, LOG, { wall: true, hp: FORT_HP.log });
    add('log', FORT.x1, gy(FORT.x1, z) - 0.25, z, LOG, wallH(n++) + 0.25, LOG, { wall: true, hp: FORT_HP.log });
  }
  // Gate doors.
  for (const s of [-1, 1]) add('door', s * 1.3, F - 0.05, FORT.z1, 2.6, 3.05, 0.36, { wall: true, hp: FORT_HP.door });

  // ---- Gate towers (posts, floor, rails, roof) ----
  const tower = (cx, cz) => {
    const posts = [];
    for (const [ox, oz] of [[-1.15, -1.15], [1.15, -1.15], [-1.15, 1.15], [1.15, 1.15]]) posts.push(add('post', cx + ox, F - 0.1, cz + oz, 0.36, 3.6, 0.36));
    const floor = add('deck', cx, F + 3.5, cz, 2.9, 0.2, 2.9, { sup: posts.map((p) => p.id), need: 2 });
    for (const [ox, oz, sx, sz] of [[0, -1.38, 2.9, 0.14], [0, 1.38, 2.9, 0.14], [-1.38, 0, 0.14, 2.6], [1.38, 0, 0.14, 2.6]]) add('rail', cx + ox, F + 3.7, cz + oz, sx, 0.75, sz, { sup: [floor.id] });
    const uprights = [];
    for (const [ox, oz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) uprights.push(add('post', cx + ox, F + 3.7, cz + oz, 0.2, 1.7, 0.2, { sup: [floor.id] }));
    const roof = add('roof', cx, F + 5.4, cz, 3.4, 1.5, 3.4, { sup: uprights.map((p) => p.id), need: 2 });
    // A pennant on a pole stands on the roof and comes down with it.
    decor.push({ kind: 'pennant', x: cx, z: cz, y: F + 6.85, on: roof.id });
  };
  tower(-4.4, FORT.z1 - 1.5);
  tower(4.4, FORT.z1 - 1.5);
  tower(FORT.x0 + 1.8, FORT.z0 + 1.8);
  tower(FORT.x1 - 1.8, FORT.z0 + 1.8);

  // ---- Walkways inside the south wall, with stairs down into the yard ----
  // High enough to shoot down over the wall, low enough that the wall still can't be walked over.
  const deckTop = F + 2.05;
  for (const side of [-1, 1]) {
    const xa = side < 0 ? FORT.x0 + 0.6 : 6.3, xb = side < 0 ? -6.3 : FORT.x1 - 0.6;
    for (let x = xa; x < xb - 0.01; x += 2) {
      const w = Math.min(2, xb - x);
      const p1 = add('post', x + 0.15, F - 0.1, FORT.z1 - 2.05, 0.3, deckTop - 0.2 - F + 0.1, 0.3);
      const p2 = add('post', x + w - 0.15, F - 0.1, FORT.z1 - 2.05, 0.3, deckTop - 0.2 - F + 0.1, 0.3);
      add('deck', x + w / 2, deckTop - 0.2, FORT.z1 - 1.35, w, 0.2, 1.6, { sup: [p1.id, p2.id], need: 1 });
      // Boarded up underneath, so a hole in the wall there isn't a way straight into the yard.
      add('panel', x + w / 2, F - 0.05, FORT.z1 - 2.05, w - 0.04, deckTop - 0.2 - F + 0.03, 0.16, { hp: 150 });
    }
    // Stairs at the gate end, stepping down toward the yard.
    const sx = side < 0 ? -7.2 : 7.2;
    [0.41, 0.82, 1.23, 1.64].forEach((h, i) => add('step', sx, F - 0.1, FORT.z1 - 2.425 - (3 - i) * 0.55, 1.6, h + 0.1, 0.55));
  }

  // ---- Huts inside the fort (plank panels, corner posts, straw roof) ----
  const hut = (x0, z0, w, d, doorSide) => {
    const H = 2.5, T = 0.22;
    const corners = [];
    for (const [cx, cz] of [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]]) corners.push(add('post', cx, F - 0.1, cz, 0.3, H + 0.15, 0.3));
    const panels = [];
    const wall = (ax, az, bx, bz, door) => {
      const len = Math.hypot(bx - ax, bz - az), nPanels = Math.round(len);
      for (let i = 0; i < nPanels; i++) {
        const t = (i + 0.5) / nPanels;
        if (door && i === Math.floor(nPanels / 2)) continue;
        const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
        const alongX = Math.abs(bx - ax) > 0.1;
        panels.push(add('panel', px, F - 0.05, pz, alongX ? len / nPanels - 0.02 : T, H, alongX ? T : len / nPanels - 0.02).id);
      }
    };
    wall(x0, z0, x0 + w, z0, doorSide === 'n');
    wall(x0, z0 + d, x0 + w, z0 + d, doorSide === 's');
    wall(x0, z0, x0, z0 + d, doorSide === 'w');
    wall(x0 + w, z0, x0 + w, z0 + d, doorSide === 'e');
    // The roof rests on its corner posts and its walls: it falls when most of either are gone.
    add('thatch', x0 + w / 2, F + H, z0 + d / 2, w + 1.0, 1.6, d + 1.0, { groups: [{ ids: corners.map((p) => p.id), need: 2 }, { ids: panels, need: Math.ceil(panels.length * 0.3) }] });
  };
  hut(-15.5, -30.5, 6, 5, 'e');
  hut(9.5, -30.5, 6, 5, 'w');
  hut(-15.5, -19.5, 5, 4, 'e');

  // ---- Yard clutter: crates, barrels, hay, an inner barricade behind the gate ----
  const R = rng(17);
  const yard = [[-6, -14], [-5, -15.2], [6.5, -13.5], [7.3, -14.6], [-9, -21], [10.5, -19], [11.5, -20.2], [-7.6, -26.8], [7.6, -26.2], [13, -11], [-13, -11.5], [0, -17.5]];
  for (const [x, z] of yard) {
    const r = R();
    if (r < 0.45) add('crate', x, F - 0.02, z, 1.1, 1.1, 1.1);
    else if (r < 0.75) add('barrel', x, F - 0.02, z, 0.8, 1.0, 0.8);
    else add('hay', x, F - 0.02, z, 1.6, 0.95, 1.0);
  }
  for (const x of [-5.4, -1.8, 1.8, 5.4]) add('stakes', x, F - 0.05, FORT.z1 - 6.5, 2.2, 1.25, 0.6);

  // ---- The field between camp and fort ----
  const field = [[-7, 8, 'stakes'], [6, 10, 'stakes'], [-12, 18, 'logpile'], [13, 19, 'logpile'], [-3, 24, 'stakes'], [4, 30, 'crate'], [-27, 9, 'stakes'], [28, 10, 'stakes'], [0, 14, 'hay'], [-16, 32, 'hay'], [17, 34, 'crate']];
  for (const [x, z, k] of field) {
    const size = k === 'stakes' ? [3, 1.3, 0.7] : k === 'logpile' ? [3.4, 1.5, 1.6] : k === 'hay' ? [1.6, 0.95, 1.0] : [1.1, 1.1, 1.1];
    add(k, x, gy(x, z) - 0.05, z, ...size);
  }
  // A woodcutter's cabin on the west flank, a stone well on the east.
  const cab = (x0, z0) => {
    const w = 5, d = 4, H = 2.4;
    const base = gy(x0 + w / 2, z0 + d / 2) - 0.05;
    const corners = [];
    for (const [cx, cz] of [[x0, z0], [x0 + w, z0], [x0, z0 + d], [x0 + w, z0 + d]]) corners.push(add('post', cx, base - 0.1, cz, 0.3, H + 0.15, 0.3));
    const panels = [];
    for (let i = 0; i < 5; i++) { panels.push(add('panel', x0 + i + 0.5, base, z0, 0.98, H, 0.22).id); if (i !== 2) panels.push(add('panel', x0 + i + 0.5, base, z0 + d, 0.98, H, 0.22).id); }
    for (let i = 0; i < 4; i++) { panels.push(add('panel', x0, base, z0 + i + 0.5, 0.22, H, 0.98).id); panels.push(add('panel', x0 + w, base, z0 + i + 0.5, 0.22, H, 0.98).id); }
    add('thatch', x0 + w / 2, base + H, z0 + d / 2, w + 1.0, 1.5, d + 1.0, { groups: [{ ids: corners.map((p) => p.id), need: 2 }, { ids: panels, need: Math.ceil(panels.length * 0.3) }] });
  };
  cab(-30, 12);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, x = 28 + Math.cos(a) * 1.1, z = 16 + Math.sin(a) * 1.1;
    add('stone', x, gy(28, 16) - 0.1, z, 0.75, 0.9, 0.75);
  }

  // ---- Trees and rocks (solid, not breakable) ----
  const trees = [];
  const rocks = [];
  const TR = rng(31);
  const clearOf = (x, z, pad) => {
    if (x > FORT.x0 - pad && x < FORT.x1 + pad && z > FORT.z0 - pad && z < FORT.z1 + pad) return false;
    if (Math.abs(x) < 7 + pad && z > FORT.z1 && z < 60) return false; // the road to the gate
    if (Math.hypot(x, z - 52) < 16) return false;                        // attackers' camp
    if (Math.hypot(x - MUSTER.x, z - MUSTER.z) < MUSTER.r + 4) return false; // defenders' muster ground
    if (Math.abs(x) < 4 && z < FORT.z0 && z > MUSTER.z) return false;      // path to the sally port
    if (Math.hypot(x + 27.5, z - 14) < 6) return false;                  // cabin
    if (Math.hypot(x - 28, z - 16) < 4) return false;                    // well
    for (const p of pieces) if (Math.abs(p.x - x) < p.sx / 2 + 2 && Math.abs(p.z - z) < p.sz / 2 + 2) return false;
    return true;
  };
  let tries = 0;
  while (trees.length < 170 && tries++ < 6000) {
    const x = (TR() - 0.5) * 168, z = (TR() - 0.5) * 168;
    const edge = Math.max(Math.abs(x), Math.abs(z));
    const dense = edge > 58 ? 1 : edge > 30 ? 0.35 : 0.12;
    if (TR() > dense) continue;
    if (!clearOf(x, z, 6)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.2)) continue;
    const s = 0.85 + TR() * 0.75;
    trees.push({ x, z, s, r: 0.32 * s, y: gy(x, z) });
  }
  // Boulders jutting out of the motte's bank (never on the ramp or the sally path).
  for (let i = 0; i < 18; i++) {
    const t = TR();
    // Walk the bank: pick a spot on the fort's outline, then push it out to mid-bank.
    const per = (FORT.x1 - FORT.x0) * 2 + (FORT.z1 - FORT.z0) * 2;
    let u = t * per, bx, bz, nx, nz;
    const W = FORT.x1 - FORT.x0, D = FORT.z1 - FORT.z0;
    if (u < W) { bx = FORT.x0 + u; bz = FORT.z1; nx = 0; nz = 1; }
    else if ((u -= W) < D) { bx = FORT.x1; bz = FORT.z1 - u; nx = 1; nz = 0; }
    else if ((u -= D) < W) { bx = FORT.x1 - u; bz = FORT.z0; nx = 0; nz = -1; }
    else { u -= W; bx = FORT.x0; bz = FORT.z0 + u; nx = -1; nz = 0; }
    const out = HILL.berm + 3 + TR() * 5;
    const x = bx + nx * out, z = bz + nz * out;
    if (Math.abs(x) < 7 && (nz !== 0)) continue;
    const s = 0.7 + TR() * 0.9;
    rocks.push({ x, z, s, r: 0.95 * s, h: 1.2 * s, y: gy(x, z) });
  }
  while (rocks.length < 44 && tries++ < 9000) {
    const x = (TR() - 0.5) * 140, z = (TR() - 0.5) * 140;
    if (!clearOf(x, z, 4)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3)) continue;
    const s = 0.6 + TR() * 1.1;
    rocks.push({ x, z, s, r: 0.95 * s, h: 1.2 * s, y: gy(x, z) });
  }

  // ---- Copses ----
  // Stands of trees on the flanks and behind the fort, a clump or two by the way up the field, and the margin
  // thickened to meet the woods beyond. They're planted last, by a count of their own, so every tree and boulder that
  // stood here before is where it was (and the kind it was: the page picks a tree's kind by its place in this list).
  // Left open: the road and the camp, both outposts with the ground their sides come back on, the ram's road, the
  // pumpkin patch.
  const CR = rng(57);
  const keep = [[-27.5, 14, 10], [28, 16, 10], [-30.5, 5.5, 8], [30.5, 6, 8.5], [-27.5, 28, 8], [28.5, 26, 8], [-6, 19, 11], [9, 36.5, 4.5]];
  const open = (x, z) => clearOf(x, z, 4) && !keep.some(([kx, kz, kr]) => Math.hypot(x - kx, z - kz) < kr);
  for (const site of COPSES) copse(CR, trees, rocks, gy, site, open, (t) => trees.push(t));
  margin(CR, trees, rocks, gy, 44, open, (t) => trees.push(t));

  // ---- Spawns and the objective ----
  const spawns = {
    attack: [], defend: [], forecourt: [],
  };
  // Twenty a side, so sixteen coming back at once each find a spot of their own. In the attackers' camp they stand
  // in rows clear of the tents and the fire pit (drawn at 0, 56); on the muster ground's level terrace in four rows of five.
  const ATTACK = [[-6, 46], [-3, 46], [0, 46], [3, 46], [6, 46], [-7, 50], [-3.5, 50], [0, 50], [3.5, 50], [7, 50],
    [-7, 54], [-3.5, 54], [3.5, 54], [7, 54], [-6.5, 58.5], [-3, 58.5], [3, 58.5], [6.5, 58.5], [0, 61], [0, 42.5]];
  for (const [x, z] of ATTACK) spawns.attack.push({ x, z, yaw: Math.PI });
  for (let i = 0; i < 20; i++) spawns.defend.push({ x: MUSTER.x - 4.4 + (i % 5) * 2.2, z: MUSTER.z + 3 - Math.floor(i / 5) * 2.3, yaw: 0 });
  // (A wider ring than for 8 a side, so a crowd of both sides fits in it.)
  const objective = { x: 0, z: -21, r: 6.5, y: F };
  // Before the banner can be taken, the attackers must take two outposts in the field: the woodcutters' Lodge on the
  // west flank (its ring takes in the whole cabin, so it can be fought for inside) and the Well on the east. Each has a
  // pole for its banner, a garrison on its fort side where defenders come back while it's theirs, and ground on the
  // far side, away from the fort, where attackers come back once it's been taken.
  const spots = (list, yaw) => list.map(([sx, sz]) => ({ x: sx, z: sz, yaw }));
  // (The signal fire the attackers light when they take one burns between it and their ground.)
  const post = (id, name, x, z, pole, fire, garrison, back) => ({ id, name, x, z, r: 6.5, y: gy(x, z), pole: { x: pole[0], z: pole[1], y: gy(...pole) },
    fire: { x: fire[0], z: fire[1] }, garrison: spots(garrison, Math.PI), spawns: spots(back, 0) });
  const outposts = [
    post('lodge', 'the Lodge', -27.5, 14, [-25.4, 17.4], [-26.5, 23],
      [[-35, 6.5], [-32.5, 6.5], [-30, 6.5], [-27.5, 6.5], [-25, 6.5], [-36, 4], [-33.5, 4], [-31, 4], [-28.5, 4], [-26, 4]],
      [[-33, 26.5], [-30.5, 27], [-28, 26.5], [-25.5, 26.5], [-23, 26.5], [-32, 29.5], [-29.5, 29.5], [-27, 29.5], [-24.5, 29.5], [-22, 29.5]]),
    post('well', 'the Well', 28, 16, [29.7, 17.6], [28, 21.5],
      [[24, 7], [26.5, 7], [29, 7], [31.5, 7], [34, 7], [27, 4.5], [29.5, 4.5], [32, 4.5], [34.5, 4.5], [37, 4.5]],
      [[23, 24.5], [25.5, 24.5], [28, 24.5], [30.5, 24.5], [33, 24.5], [24, 27.5], [26.5, 27.5], [29, 27.5], [31.5, 27.5], [34, 27.5]]),
  ];
  // The defenders march out from the berm under the south wall, either side of the gate, at the start of a round.
  for (const z of [-4.8, -3.2]) for (const x of [-14.5, -12, -9.5, -7, -4.5, 4.5, 7, 9.5, 12, 14.5]) spawns.forecourt.push({ x, z, yaw: Math.PI });

  // The worn ground drawn on the map: the road from camp to gate, the yard, the sally path, the muster ground.
  const road = (x, z) => {
    if (x > FORT.x0 && x < FORT.x1 && z > FORT.z0 && z < FORT.z1) return 0.35 + Math.max(0, 1 - Math.hypot(x, z + 21) / 7) * 0.6;
    if (z > FORT.z1 - 0.5 && z < 56) { const dx = Math.abs(x + Math.sin(z * 0.12) * 1.8); return Math.max(0, 1 - dx / 3.2) * 0.9; }
    if (z < FORT.z0 + 0.5 && z > FORT.z0 - 13) return Math.max(0, 1 - Math.abs(x) / 2.6) * 0.8;
    if (Math.hypot(x, z - (FORT.z0 - 12)) < 6) return 0.5;
    return 0;
  };
  // The ram's road, once the Lodge has fallen: from beside the Lodge's woodpile, round onto the road, up the causeway
  // (over the hay bale at its foot) to the gate, where its head meets the doors.
  const ram = makeTrack([[-12.5, 21.5], [-6, 21], [-1.5, 18.5], [0, 15.5], [0, FORT.z1 + 0.18 + RAM_NOSE]]);
  return { id: 'pinehold', mode: 'siege', name: 'Pinehold', ground: groundHeight, grade: pineholdGrade, road, water: null,
    pieces, trees, rocks, decor, spawns, objective, outposts, ram, fort: FORT, bounds: BOUNDS,
    // Attackers wait inside this ring, marked out with ribbons, until the battle starts.
    pen: { x: 0, z: 54, r: 14 } };
}
