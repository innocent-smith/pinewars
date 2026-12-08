// The breakable pieces as they're drawn on High: each kind built in meters at the size it really is (so a wide deck
// has more boards, not broader ones), then fitted into the unit box that PieceRenderer scales back out. What makes
// them read as made things and not blocks: timbers with their long edges taken off (the bevel catches its own band of
// light), every board and log a little its own color, pale cut ends, dark damp feet, iron and rope where the thing is
// held together, and nothing quite level or square. Small fittings (nails, rivets, rope) are left out of the ink.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { trs } from '../art/toon.js';
import { mixHex } from '../art/palette.js';

const WOOD = '#9a6338', WOOD_L = '#c58c55', WOOD_D = '#6f4427', CUT = '#e2bd88', STRAW = '#dcb860', IRON = '#5f666b', IRON_L = '#8f979c', ROPE = '#d2b87e', ROPE_D = '#a88c58';
const rnd = (seed) => { let a = seed; return () => (a = (a * 16807) % 2147483647) / 2147483647; };

// Color each corner by where it is (before the shape is placed), and make it a plain list of triangles.
function tint(geo, fn, m) {
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.getAttribute('position'), arr = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { c.set(typeof fn === 'string' ? fn : fn(p.getX(i), p.getY(i), p.getZ(i), i)); arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (m) g.applyMatrix4(m);
  return g;
}

// A squared timber sx by sy by sz with the four edges along `axis` taken off by c. col: its color, or (u) => color
// along its length (0 to 1); end: the color of its two cut ends.
export function beam(sx, sy, sz, axis = 'y', col = WOOD, end = null, c = 0.018) {
  const [L, U, V] = { x: [sx, sy, sz], y: [sy, sz, sx], z: [sz, sx, sy] }[axis], a = U / 2, b = V / 2;
  c = Math.min(c, a * 0.45, b * 0.45);
  const ring = [[a - c, b], [a, b - c], [a, -b + c], [a - c, -b], [-a + c, -b], [-a, -b + c], [-a, b - c], [-a + c, b]];
  const P = [], C = [], k = new THREE.Color();
  const put = (l, [u, v], hex) => { if (axis === 'x') P.push(l, u, v); else if (axis === 'y') P.push(v, l, u); else P.push(u, v, l); k.set(hex); C.push(k.r, k.g, k.b); };
  const at = (u) => (typeof col === 'function' ? col(u) : col);
  for (let i = 0; i < 8; i++) {
    const p = ring[i], q = ring[(i + 1) % 8];
    // (The bevels a touch lighter than the faces: an edge worn pale.)
    const lit = i % 2 ? 0 : 0.14, c0 = mixHex(at(0), '#ffe6b8', lit), c1 = mixHex(at(1), '#ffe6b8', lit);
    put(-L / 2, p, c0); put(L / 2, p, c1); put(L / 2, q, c1);
    put(-L / 2, p, c0); put(L / 2, q, c1); put(-L / 2, q, c0);
  }
  const e = end || mixHex(at(0.5), CUT, 0.5);
  for (let i = 1; i < 7; i++) {
    put(L / 2, ring[0], e); put(L / 2, ring[i + 1], e); put(L / 2, ring[i], e);
    put(-L / 2, ring[0], e); put(-L / 2, ring[i], e); put(-L / 2, ring[i + 1], e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeVertexNormals();
  return g;
}

// A length of round timber standing along y from 0: not quite round or straight, bark in darker flutes, a damp foot.
// top: what it ends in ('flat' a sawn end, 'point' an axe-cut point, 'none' open).
function roundLog(r0, r1, h, { sides = 10, rings = 3, seed = 1, bark = WOOD, top = 'flat', point = 0.5, foot = 0.5, wob = 0.045 } = {}) {
  const R = rnd(seed), ph = R() * 6.283, ph2 = R() * 6.283, bend = (R() - 0.5) * 0.05, ba = R() * 6.283;
  const g = new THREE.CylinderGeometry(r1, r0, h, sides, rings, true), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), u = p.getY(i) / h + 0.5;
    const f = 1 + Math.sin(a * 3 + ph) * wob * 0.7 + Math.sin(a * 5 + u * 7 + ph2) * wob * 0.5 + Math.sin(u * 11 + a * 2 + ph) * wob * 0.3 + (u < 0.08 ? (0.08 - u) * 1.4 : 0);
    const off = Math.sin(u * Math.PI) * bend;
    p.setXYZ(i, p.getX(i) * f + Math.cos(ba) * off, p.getY(i) + h / 2, p.getZ(i) * f + Math.sin(ba) * off);
  }
  g.computeVertexNormals();
  const dark = mixHex(bark, '#3d2616', 0.34), pale = mixHex(bark, '#d8a468', 0.3);
  const parts = [tint(g, (x, y, z) => {
    const a = Math.atan2(z, x), u = y / h, flute = Math.sin(a * 3 + ph) * 0.5 + Math.sin(a * 7 + u * 5 + ph2) * 0.5;
    return mixHex(mixHex(mixHex(bark, flute > 0.15 ? pale : dark, 0.36), '#3b2a1c', Math.max(0, 1 - y / foot) * 0.62), '#c9955c', Math.max(0, u - 0.55) * 0.3);
  })];
  if (top === 'flat') {
    // The sawn end: sapwood round a darker heart, with a ring between.
    for (const [rr, y, c] of [[r1 * 1.01, h, CUT], [r1 * 0.66, h + 0.004, '#c99a62'], [r1 * 0.36, h + 0.008, '#dcb27c']]) parts.push(tint(new THREE.CircleGeometry(rr, sides), c, trs(0, y, 0, -Math.PI / 2, 0, 0)));
  } else if (top === 'point') {
    // Cut to a point with an axe: a few broad facets, each its own tone, the tip off to one side.
    const n = 5, tx = (R() - 0.5) * r1 * 0.5, tz = (R() - 0.5) * r1 * 0.5, P = [], C = [], k = new THREE.Color(), t0 = R() * 6.283;
    for (let i = 0; i < n; i++) {
      const a0 = t0 + (i / n) * 6.283, a1 = t0 + ((i + 1) / n) * 6.283, tone = mixHex(CUT, i % 2 ? '#c79a62' : '#f1d6a4', 0.25 + R() * 0.5);
      // (A shoulder of bark below each facet, so the cut bites into the round of the log unevenly.)
      const y0 = h - 0.02 - R() * 0.07, y1 = h - 0.02 - R() * 0.07;
      P.push(Math.cos(a0) * r1 * 1.02, y0, Math.sin(a0) * r1 * 1.02, tx, h + point, tz, Math.cos(a1) * r1 * 1.02, y1, Math.sin(a1) * r1 * 1.02);
      for (let q = 0; q < 3; q++) { k.set(q === 1 ? mixHex(tone, '#fff0cf', 0.3) : tone); C.push(k.r, k.g, k.b); }
      P.push(Math.cos(a0) * r1 * 1.02, y0, Math.sin(a0) * r1 * 1.02, Math.cos(a1) * r1 * 1.02, y1, Math.sin(a1) * r1 * 1.02, 0, h - 0.12, 0);
      for (let q = 0; q < 3; q++) { k.set(dark); C.push(k.r, k.g, k.b); }
    }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); cg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); cg.computeVertexNormals();
    parts.push(cg);
  }
  return parts;
}
// The placing that lays something built along y (centered) from one point to another.
function between(ax, ay, az, bx, by, bz) {
  const d = new THREE.Vector3(bx - ax, by - ay, bz - az), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  return new THREE.Matrix4().compose(new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), q, new THREE.Vector3(1, 1, 1));
}
const spinY = (a) => new THREE.Matrix4().makeRotationY(a);
// A knot where a branch was lopped: a low stub with a pale cut face.
function knot(r, y, a, size) {
  const m = trs(Math.cos(a) * r, y, Math.sin(a) * r, 0, -a, -Math.PI / 2);
  // (Taller than wide, as a branch scar is; a dark collar of bark, a paler cut with a darker heart.)
  const sq = new THREE.Matrix4().makeScale(1.25, 1, 0.8);
  return [tint(new THREE.CylinderGeometry(size * 0.62, size * 1.2, size * 0.5, 7, 1, true), '#5b3a22', m.clone().multiply(sq)), tint(new THREE.CircleGeometry(size * 0.62, 7), '#c79c66', m.clone().multiply(sq).multiply(trs(0, size * 0.25, 0, -Math.PI / 2, 0, 0))), tint(new THREE.CircleGeometry(size * 0.26, 5), '#8a5f39', m.clone().multiply(sq).multiply(trs(0, size * 0.255, 0, -Math.PI / 2, 0, 0)))];
}
// Rope wound round something upright: twisted strands shown as light and dark by turns.
function rope(r, y, t = 0.026, n = 10, tilt = 0.05, turn = 0) {
  return tint(new THREE.TorusGeometry(r, t, 3, n), (x, yy) => (Math.round(((Math.atan2(yy, x) + Math.PI) / 6.283) * n) % 2 ? ROPE : ROPE_D), trs(0, y, 0, Math.PI / 2 + tilt, turn, 0));
}
// A domed rivet or nail head on a face looking out along z (side 1 or -1).
const stud = (x, y, z, r, side = 1, c = IRON_L) => tint(new THREE.SphereGeometry(r, 5, 2, 0, Math.PI * 2, 0, Math.PI / 2), c, trs(x, y, z, (side * Math.PI) / 2, 0, 0));
// ---- the woodland's own touches: nothing here is only carpentry ----
const ball = (r, c, m, w = 6, h = 4) => tint(new THREE.SphereGeometry(r, w, h), c, m);
// A toadstool standing on the origin: a pale stem under a red cap with white spots. { lined, bare }
export function toadstool(h, capR, cap = '#c5442e') {
  const lined = [], bare = [], y0 = h - capR * 0.12;
  lined.push(tint(new THREE.CylinderGeometry(capR * 0.22, capR * 0.34, h, 6), (x, y) => mixHex('#efe6cf', '#c9bb97', Math.max(0, 0.3 - y / h)), trs(0, h / 2, 0)));
  lined.push(tint(new THREE.SphereGeometry(capR, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), (x, y) => mixHex(cap, '#8e2a1e', Math.max(0, 1 - y / capR) * 0.5), trs(0, y0, 0, 0, 0, 0, 1, 0.72, 1)));
  lined.push(tint(new THREE.CircleGeometry(capR, 8), '#e9dcc0', trs(0, y0, 0, Math.PI / 2, 0, 0)));
  for (const [a, e, k] of [[0.4, 0.5, 0.2], [2.3, 0.78, 0.17], [4.1, 0.45, 0.22], [5.4, 0.95, 0.15], [1.3, 1.12, 0.14]]) bare.push(ball(capR * k, '#f6efdc', trs(Math.cos(a) * Math.sin(e) * capR, y0 + Math.cos(e) * capR * 0.72, Math.sin(a) * Math.sin(e) * capR, 0, 0, 0, 1, 0.5, 1), 5, 3));
  return { lined, bare };
}
// A bracket fungus: a shelf growing out along +z from a trunk face at the origin.
const bracket = (w, c = '#d6924a') => tint(new THREE.SphereGeometry(1, 7, 3, 0, Math.PI), (x, y, z) => (y > 0.2 ? mixHex(c, '#f3e2b8', Math.min(1, Math.hypot(x, z)) ** 3 * 0.9) : '#efe2c4'), new THREE.Matrix4().makeScale(w, w * 0.32, w * 0.78));
// A leaf: a flat pointed blob growing up y from the origin.
const leaf = (l, c = '#7ea63f') => tint(new THREE.SphereGeometry(0.5, 5, 4), (x, y, z) => mixHex(c, '#4c7a2e', z < 0 ? 0.4 : y < 0 ? 0.2 : 0), trs(0, l / 2, 0, 0, 0, 0, l * 0.5, l, l * 0.12));
// An acorn as a finial: the cup below, the nut pointing up. Stands on the origin, 2.7 r tall.
function acornFinial(r) {
  return [
    tint(new THREE.SphereGeometry(r * 1.16, 8, 3, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), (x, y) => mixHex('#74512e', '#4d3520', Math.max(0, -y / r)), trs(0, r * 1.08, 0)),
    tint(new THREE.CylinderGeometry(r * 1.2, r * 1.16, r * 0.16, 8), '#86603a', trs(0, r * 1.1, 0)),
    tint(new THREE.SphereGeometry(r, 8, 5), (x, y) => mixHex('#c58d4b', '#ecc98d', Math.max(0, y / r) ** 2 * 0.7), trs(0, r * 1.3, 0, 0, 0, 0, 1, 1.3, 1)),
    tint(new THREE.ConeGeometry(r * 0.18, r * 0.34, 5), '#74512e', trs(0, r * 2.68, 0)),
  ];
}
// A loose acorn (nut and cap), centered, its cap toward +y.
const acorn = (r) => [ball(r, '#c58d4b', new THREE.Matrix4().makeScale(1, 1.3, 1)), tint(new THREE.SphereGeometry(r * 1.12, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2), '#6b4a2b', trs(0, r * 0.35, 0))];
const apple = (r, c) => [ball(r, c, new THREE.Matrix4().makeScale(1, 0.9, 1)), tint(new THREE.CylinderGeometry(r * 0.07, r * 0.07, r * 0.5, 3), '#5a3a20', trs(0, r * 0.95, 0, 0, 0, 0.3))];

// A lump of stone: a rounded block, knocked about, in flat facets. f: how far its corners are rounded off (a little
// for a dressed block, more for a boulder).
function lump(sx, sy, sz, seed, base = '#b4ad9c', moss = 0.5, f = 0.46, seg = [3, 3, 3]) {
  const R = rnd(seed), o = [R() * 9, R() * 9, R() * 9];
  const b = new THREE.BoxGeometry(1, 1, 1, ...seg); b.deleteAttribute('normal'); b.deleteAttribute('uv');
  const g = mergeVertices(b, 1e-4), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Round the corners off (toward a ball), then push each point in or out a little.
    const l = Math.hypot(x, y, z), k = 0.5 / l, wob = 0.35 + f * 1.4;
    x = x * (1 - f) + x * k * f; y = y * (1 - f) + y * k * f; z = z * (1 - f) + z * k * f;
    const n = 1 + (Math.sin(x * 7 + o[0]) * Math.sin(y * 6 + o[1]) * 0.09 + Math.sin(z * 8 + o[2] + x * 3) * 0.06) * wob;
    p.setXYZ(i, x * n * sx * (1 + f * 0.26), y * n * sy * (1 + f * 0.22), z * n * sz * (1 + f * 0.26));
  }
  const flat = g.toNonIndexed(); flat.computeVertexNormals();
  const q = flat.getAttribute('position'), nn = flat.getAttribute('normal'), arr = new Float32Array(q.count * 3), c = new THREE.Color();
  for (let i = 0; i < q.count; i += 3) {
    const y = (q.getY(i) + q.getY(i + 1) + q.getY(i + 2)) / 3 / sy, up = nn.getY(i), tone = Math.sin(i * 12.9898) * 0.5 + 0.5;
    c.set(mixHex(mixHex(mixHex(base, '#8b8473', 0.5 - y * 0.9), '#d2cbb8', tone * 0.22), '#7f9148', Math.max(0, up - 0.55) * 2 * moss * (tone > 0.35 ? 1 : 0.3)));
    for (let j = 0; j < 3; j++) { arr[(i + j) * 3] = c.r; arr[(i + j) * 3 + 1] = c.g; arr[(i + j) * 3 + 2] = c.b; }
  }
  flat.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return flat;
}

// The placing that lays something flat against a surface at p whose outward direction is o: its z goes out along o,
// its y down the surface (turned by spin about o).
function lay(p, o, spin = 0, lift = 0.02) {
  const z = new THREE.Vector3(...o).normalize(), ref = Math.abs(z.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, -1, 0);
  const y = ref.sub(z.clone().multiplyScalar(ref.dot(z))).normalize().applyAxisAngle(z, spin), x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(p[0] + z.x * lift, p[1] + z.y * lift, p[2] + z.z * lift);
}
// A creeper through the given points on a surface whose outward direction at p is out(p): a thin stem, a broad leaf
// or two at each point hanging its own way, and (flowers: a list of colors) a blossom here and there.
function creeper(pts, out, R, { size = 0.14, tones = ['#4f7d36', '#6a9a3e', '#3f6a30', '#5c8c3a'], flowers = null } = {}) {
  const stem = [], leaves = [];
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; stem.push(tint(new THREE.CylinderGeometry(0.012, 0.014, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 1.06, 4), '#4a5a2c', between(...a, ...b))); }
  const wide = new THREE.Matrix4().makeScale(1.55, 1, 1);
  pts.forEach((p, i) => {
    const o = out(p);
    for (let k = 0; k < (i % 3 ? 2 : 1); k++) leaves.push(leaf(size * (0.75 + R() * 0.5), tones[Math.floor(R() * tones.length)]).applyMatrix4(wide).applyMatrix4(lay(p, o, (R() - 0.5) * 2.6, 0.02 + k * 0.012)));
    if (flowers && i % 2 === 0) {
      const F = lay(p, o, R() * 6, 0.05), c = flowers[Math.floor(R() * flowers.length)];
      for (let q = 0; q < 5; q++) leaves.push(ball(size * 0.19, c, F.clone().multiply(trs(Math.cos(q * 1.257) * size * 0.24, Math.sin(q * 1.257) * size * 0.24, 0, 0, 0, 0, 1, 1, 0.45)), 5, 3));
      leaves.push(ball(size * 0.14, '#f0c24a', F.clone().multiply(trs(0, 0, size * 0.04)), 5, 3));
    }
  });
  return { stem, leaves };
}

// A roof over a rectangle in ragged courses, drawn in a unit square (0.72 out from the middle, 1 tall) as the old one
// was, since the roof's own box is what stretches it: tabs along each course's edge, each tab its own tone.
function coursed(courses, per, color, edge, jag, seed, { cap = null, rods = null, thick = 0, flare = 1, lean = [0, 0], hips = null } = {}) {
  const R = rnd(seed), parts = [], bare = [];
  // (Steeper toward the top and kicking out at the eaves; then the whole thing pushed over a little as it rises.)
  const rad = (u) => 0.72 * Math.pow(Math.max(0, 1 - u), flare);
  const bend = (g) => { const p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) { const y = Math.min(1.1, Math.max(0, p.getY(i))); p.setX(i, p.getX(i) + lean[0] * y * y); p.setZ(i, p.getZ(i) + lean[1] * y * y); } return g; };
  for (let i = 0; i < courses; i++) {
    const u0 = i / courses, u1 = Math.min(1, (i + 1) / courses), R0 = rad(u0), R1 = Math.max(0.0001, rad(u1)), over = 0.05;
    const seg = Math.max(2, Math.round(per * (1 - u0 * 0.7)));
    const g = new THREE.CylinderGeometry(R1, R0, u1 - u0 + over, 4 * seg, 1, true), pos = g.getAttribute('position');
    const drop = Array.from({ length: 4 * seg + 1 }, () => (R() - 0.5) * jag); drop[4 * seg] = drop[0];
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k), a = Math.atan2(x, z), q = ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2), f = Math.cos(Math.PI / 4) / Math.cos(q - Math.PI / 4);
      pos.setX(k, x * f); pos.setZ(k, z * f);
      if (pos.getY(k) < 0) { const j = drop[Math.round(((a + Math.PI) / (Math.PI * 2)) * 4 * seg) % (4 * seg)]; pos.setY(k, pos.getY(k) - over * 0.5 + j); const o = 1 + 0.035 / Math.max(0.2, R0); pos.setX(k, pos.getX(k) * o); pos.setZ(k, pos.getZ(k) * o); }
    }
    g.computeVertexNormals();
    const shade = mixHex(color, edge, 0.14 * (i % 2));
    const flat = tint(g, (x, y, z, n) => { const tab = Math.sin(Math.floor(n / 6) * 91.7 + i * 13) * 0.5 + 0.5; return y < 0 ? mixHex(mixHex(shade, '#fff0c8', 0.1 + tab * 0.16), edge, tab > 0.8 ? 0.25 : 0) : mixHex(shade, edge, 0.5 + tab * 0.12); });
    flat.applyMatrix4(trs(0, (u0 + u1) / 2, 0, 0, Math.PI / 4, 0));
    parts.push(flat);
    // A board down each corner, course by course.
    if (hips) for (let q = 0; q < 4; q++) { const c0 = 0.7071 * R0 * 1.03, c1 = 0.7071 * Math.max(0.012, R1) * 1.03; parts.push(beam(0.035, Math.hypot(u1 - u0, (c0 - c1) * 1.414) * 1.04, 0.035, 'y', hips, hips, 0.008).applyMatrix4(spinY((q * Math.PI) / 2).multiply(between(c0, u0 + 0.015, c0, c1, u1 + 0.015, c1)))); }
    if (rods && i > 0 && i < courses - 1) {
      // A rod pinned across the course to hold it down.
      const hs = 0.7071 * rad(u0 + 0.05) + 0.012;
      for (let s = 0; s < 4; s++) bare.push(tint(new THREE.CylinderGeometry(1, 1, hs * 1.7, 4), rods, trs(0, u0 + 0.05, 0, 0, (s * Math.PI) / 2, 0).multiply(trs(0, 0, hs, 0, 0, Math.PI / 2, 0.011, 1, 0.004))));
    }
  }
  // Underside, so it isn't hollow from below.
  parts.push(tint(new THREE.CylinderGeometry(0.7, 0.7, 0.01, 4), edge, trs(0, 0.012, 0, 0, Math.PI / 4, 0)));
  if (thick) {
    // The eave: the cut ends of the thatch, a hand deep and ragged along its lower edge.
    const seg = per, g = new THREE.CylinderGeometry(0.745, 0.72, thick, 4 * seg, 1, true), pos = g.getAttribute('position');
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k), a = Math.atan2(x, z), q = ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2), f = Math.cos(Math.PI / 4) / Math.cos(q - Math.PI / 4);
      pos.setX(k, x * f); pos.setZ(k, z * f);
      if (pos.getY(k) < 0) pos.setY(k, pos.getY(k) + Math.sin(Math.round(((a + Math.PI) / (Math.PI * 2)) * 4 * seg) * 7.3) * thick * 0.22);
    }
    g.computeVertexNormals();
    parts.push(tint(g, (x, y, z, n) => mixHex(edge, color, y > 0 ? 0.55 : 0.1 + (Math.sin(Math.floor(n / 6) * 37.1) * 0.5 + 0.5) * 0.25), trs(0, 0.03 - thick / 2, 0, 0, Math.PI / 4, 0)));
  }
  parts.forEach(bend); bare.forEach(bend);
  if (cap) parts.push(...cap);
  return { parts, bare };
}

// kind, and its box in meters. Returns { geo, lined } fitted to the unit box, or null for a kind not drawn here.
// v: which of the kind's variants (see VARIANTS in pieces.js); the odd log has fungus on it, the odd crate is open.
export function shapeFor(k, sx, sy, sz, v = 0) {
  const lined = [], bare = [];
  const add = (g, m) => { if (m) g.applyMatrix4(m); lined.push(g); }, dot = (g, m) => { if (m) g.applyMatrix4(m); bare.push(g); };
  const put = (parts, m) => { for (const g of parts) add(g, m.clone()); };
  const grow = (t, m) => { for (const g of t.lined) add(g, m.clone()); for (const g of t.bare) dot(g, m.clone()); };
  const R = rnd(Math.round(sx * 131 + sy * 517 + sz * 977) + k.length * 31 + 7 + v * 101);
  const tones = [WOOD_L, mixHex(WOOD_L, WOOD, 0.45), mixHex(WOOD_L, '#d9a66a', 0.5), mixHex(WOOD_L, WOOD_D, 0.3), mixHex(WOOD, '#b98450', 0.5)];
  const tone = () => tones[Math.floor(R() * tones.length)];
  // A board darker toward the ground end, where the wet gets at it.
  const aged = (c, k2 = 0.4) => (u) => mixHex(c, '#4d3320', Math.max(0, 1 - u * 2.4) * k2);
  switch (k) {
    case 'log': {
      const r = sx / 2, body = sy - 0.52;
      for (const g of roundLog(r * 1.0, r * 0.96, body, { seed: Math.round(sy * 100) + v * 13, top: 'point', point: 0.46, foot: 0.75 })) add(g);
      for (const [y, a, s] of [[body * (0.34 + v * 0.04), 0.6 + v * 2.1, 0.075], [body * 0.58, 3.6 + v, 0.06]]) for (const g of knot(r * 0.95, y, a, s)) add(g);
      if (v === 2) {
        // Bracket fungus, in a stair of three shelves up one side.
        for (const [y, a, w] of [[0.55, 0.9, 0.2], [0.82, 1.25, 0.15], [1.2, 0.7, 0.17], [1.36, 1.05, 0.1]]) add(bracket(w, y > 1 ? '#c98440' : '#dc9a4f'), spinY(a).multiply(trs(0, y, r * 0.93)));
      } else if (v === 3) {
        // Not as dead as all that: a twig has come out of one knot, with leaves on it.
        const a = 3.6 + v, M = spinY(-a).multiply(trs(r * 0.95, body * 0.58, 0, 0, 0, -0.7));
        add(tint(new THREE.CylinderGeometry(0.012, 0.02, 0.26, 4), '#6b4a2b', trs(0, 0.13, 0)), M.clone());
        for (const [y, rz, ry, l] of [[0.26, 0.2, 0, 0.16], [0.18, -1.0, 0.6, 0.13], [0.12, 1.1, -0.5, 0.12], [0.23, 0.9, 2.2, 0.11]]) add(leaf(l, y > 0.3 ? '#8fb548' : '#7ea63f'), M.clone().multiply(trs(0, y, 0, 0, ry, rz)));
      }
      // Lashed to its neighbors: two turns of rope at one height all along the wall.
      { const ry = Math.min(2.08, body * 0.8); for (const [y, tilt] of [[ry, 0.05], [ry + 0.07, -0.04]]) dot(rope(r * 0.99, y, 0.03, 10, tilt)); }
      break;
    }
    case 'post': {
      // A hewn post: eight flats, a little heavier at the foot, a chamfered head with a pale sawn top and an iron band
      // (or a peg) where something's fixed to it.
      const r = Math.min(sx, sz) / 2;
      for (const g of roundLog(r * 0.98, r * 0.88, sy - 0.03, { sides: 8, rings: 3, seed: Math.round(sy * 77), bark: WOOD_D, foot: 0.5, wob: 0.025 })) add(g);
      add(tint(new THREE.CylinderGeometry(r * 0.7, r * 0.9, 0.03, 8), '#cfa672', trs(0, sy - 0.015, 0)));
      // (A slim post is a railing's or a fence's, and carries a turned acorn.)
      if (r <= 0.13) put(acornFinial(r * 0.95), trs(0, sy - 0.02, 0));
      if (sy > 2.2) { dot(tint(new THREE.CylinderGeometry(r * 0.97, r * 0.99, 0.07, 8, 1, true), IRON, trs(0, sy - 0.32, 0))); for (let i = 0; i < 4; i++) dot(stud(0, 0, r * 0.97, 0.018, 1), trs(0, sy - 0.32, 0, 0, (i * Math.PI) / 2 + 0.4, 0)); }
      break;
    }
    case 'door': {
      // One leaf of the gate: heavy boards of different widths with uneven heads, a dark gap between each; three iron
      // straps with pointed ends and a rivet in every board; a brace let in on both faces; a ring to haul it by.
      const widths = []; let left = sx - 0.02;
      while (left > 0.62) { const w = 0.36 + R() * 0.16; widths.push(w); left -= w; }
      widths.push(left);
      let x = -sx / 2 + 0.01;
      add(tint(new THREE.BoxGeometry(sx - 0.06, sy - 0.14, sz * 0.5), '#4a2f1b', trs(0, sy / 2 - 0.05, 0)));
      const xs = [];
      for (const w of widths) {
        const h = sy - 0.02 - R() * 0.1, c = tone();
        add(beam(w - 0.022, h, sz * 0.82, 'y', aged(c, 0.5), mixHex(c, CUT, 0.55), 0.022), trs(x + w / 2, h / 2, 0));
        xs.push(x + w / 2); x += w;
      }
      for (const side of [1, -1]) {
        const zf = side * (sz * 0.41 + 0.012);
        for (const y of [0.42, sy * 0.5, sy - 0.5]) {
          add(tint(new THREE.BoxGeometry(sx - 0.42, 0.15, 0.03), (px, py) => mixHex(IRON, '#3f4549', py < 0 ? 0.35 : 0)), trs(0.16, y, zf));
          // (Beaten out into a leaf at the free end, with a vein down it.)
          add(tint(new THREE.SphereGeometry(1, 6, 4), (px, py, pz) => mixHex(IRON, IRON_L, pz * side > 0.3 ? 0.35 : 0), trs(-sx / 2 + 0.2, y, zf, 0, 0, Math.PI / 2, 0.13, 0.21, 0.024)));
          dot(tint(new THREE.BoxGeometry(0.3, 0.012, 0.012), '#3f4549', trs(-sx / 2 + 0.2, y, zf + side * 0.024)));
          for (const px of xs) if (px > -sx / 2 + 0.42) dot(stud(px, y, zf + side * 0.013, 0.04, side));
        }
        const L = Math.hypot(sx - 0.5, sy * 0.5 - 0.42 - 0.2), ang = Math.atan2(sy * 0.5 - 0.42 - 0.2, sx - 0.5);
        for (const [y0, sg] of [[(0.42 + sy * 0.5) / 2, 1], [(sy * 0.5 + sy - 0.5) / 2, -1]]) add(beam(L, 0.13, 0.05, 'x', WOOD_D, null, 0.014), trs(0, y0, zf - side * 0.004, 0, 0, sg * ang));
        dot(tint(new THREE.TorusGeometry(0.13, 0.022, 5, 12), '#3f4549', trs(-sx / 2 + 0.36, sy * 0.5 - 0.48, zf + side * 0.03)));
        dot(stud(-sx / 2 + 0.36, sy * 0.5 - 0.34, zf + side * 0.012, 0.05, side, IRON));
      }
      break;
    }
    case 'deck': {
      // Boards laid across the shorter way, each its own tone and length, a nail at each end; joists under them.
      const along = sx >= sz ? 'z' : 'x', run = along === 'z' ? sx : sz, len = along === 'z' ? sz : sx, n = Math.max(2, Math.round(run / 0.31)), w = run / n;
      for (let i = 0; i < n; i++) {
        const c = tone(), l = len - R() * 0.05, at = -run / 2 + w * (i + 0.5), off = (R() - 0.5) * 0.03;
        const g = along === 'z' ? beam(w - 0.014, sy * 0.5, l, 'z', c, null, 0.012) : beam(l, sy * 0.5, w - 0.014, 'x', c, null, 0.012);
        add(g, along === 'z' ? trs(at, sy * 0.75, off) : trs(off, sy * 0.75, at));
        for (const e of [-1, 1]) for (const s of [-0.25, 0.25]) dot(tint(new THREE.CircleGeometry(0.013, 4), '#4a3626'), along === 'z' ? trs(at + s * w, sy + 0.004, e * (len / 2 - 0.09), -Math.PI / 2, 0, 0) : trs(e * (len / 2 - 0.09), sy + 0.004, at + s * w, -Math.PI / 2, 0, 0));
      }
      for (const e of [-0.36, 0.36]) add(along === 'z' ? beam(run * 0.98, sy * 0.52, 0.14, 'x', WOOD_D, null, 0.014) : beam(0.14, sy * 0.52, run * 0.98, 'z', WOOD_D, null, 0.014), along === 'z' ? trs(0, sy * 0.26, e * len) : trs(e * len, sy * 0.26, 0));
      break;
    }
    case 'step': {
      // A flight's worth of block: a thick tread with a worn nose on a boarded riser.
      for (const [o, c] of [[-0.25, '#b08a5c'], [0.25, '#a57f54']]) add(beam(sx, 0.07, (sz + 0.03) / 2 - 0.008, 'x', c, null, 0.014), trs(0, sy - 0.035, 0.015 + o * (sz + 0.03)));
      const n = Math.max(1, Math.round((sy - 0.07) / 0.3)), h = (sy - 0.07) / n;
      for (let i = 0; i < n; i++) add(beam(sx - 0.05, h - 0.012, sz - 0.03, 'x', aged(tone(), i ? 0 : 0.5), null, 0.012), trs(0, h * (i + 0.5), 0));
      for (const e of [-1, 1]) add(beam(0.07, sy - 0.07, sz, 'y', WOOD_D, null, 0.014), trs(e * (sx / 2 - 0.035), (sy - 0.07) / 2, 0));
      break;
    }
    case 'rail': {
      // A boarded parapet: upright boards of uneven height between a sill and a handrail that stands proud of them.
      const alongX = sx >= sz, run = alongX ? sx : sz, th = alongX ? sz : sx, n = Math.max(2, Math.round(run / 0.29)), w = run / n;
      const B = (l, h, t, axis, c, ch) => (alongX ? beam(axis === 'l' ? l : axis === 'u' ? l : l, h, t, axis === 'l' ? 'x' : 'y', c, null, ch) : beam(t, h, l, axis === 'l' ? 'z' : 'y', c, null, ch));
      const P = (a, y) => (alongX ? trs(a, y, 0) : trs(0, y, a));
      for (let i = 0; i < n; i++) { const h = sy - 0.09 - R() * 0.05; add(B(w - 0.016, h, th * 0.5, 'u', aged(tone(), 0.25), 0.012), P(-run / 2 + w * (i + 0.5), h / 2)); }
      add(B(run, 0.09, th * 1.25, 'l', WOOD_D, 0.018), P(0, sy - 0.045));
      add(B(run, 0.08, th * 0.95, 'l', WOOD_D, 0.014), P(0, 0.07));
      break;
    }
    case 'panel': {
      // A wall of upright boards, no two the same width or shade, held by a batten low and high on both faces.
      const alongX = sx >= sz, run = alongX ? sx : sz, th = alongX ? sz : sx, n = Math.max(2, Math.round(run / 0.27));
      const ws = Array.from({ length: n }, () => 0.8 + R() * 0.4), sum = ws.reduce((a, b) => a + b, 0);
      let at = -run / 2;
      for (const f of ws) {
        const w = (f / sum) * run, h = sy - R() * 0.035, c = tone();
        add(alongX ? beam(w - 0.012, h, th * 0.62, 'y', aged(c, 0.45), null, 0.014) : beam(th * 0.62, h, w - 0.012, 'y', aged(c, 0.45), null, 0.014), alongX ? trs(at + w / 2, h / 2, 0) : trs(0, h / 2, at + w / 2));
        for (const y of [0.34, sy - 0.32]) for (const s of [-1, 1]) dot(tint(new THREE.CircleGeometry(0.013, 4), '#3f2e22'), alongX ? trs(at + w / 2, y, s * (th * 0.5 + 0.003), 0, s > 0 ? 0 : Math.PI, 0) : trs(s * (th * 0.5 + 0.003), y, at + w / 2, 0, (s * Math.PI) / 2, 0));
        at += w;
      }
      for (const y of [0.34, sy - 0.32]) add(alongX ? beam(run - 0.01, 0.11, th, 'x', WOOD_D, null, 0.014) : beam(th, 0.11, run - 0.01, 'z', WOOD_D, null, 0.014), trs(0, y, 0));
      // (Either face may be the one you see, so whatever's on a panel is on both.)
      for (const side of [1, -1]) {
        const F = (alongX ? new THREE.Matrix4() : spinY(Math.PI / 2)).multiply(side > 0 ? new THREE.Matrix4() : spinY(Math.PI)).multiply(trs(0, 0, th * 0.31 + 0.003));
        if (v === 1) {
          // Mended: a short board nailed on askew over a split.
          add(beam(0.4, 0.2, 0.03, 'x', '#c79a62', null, 0.012), F.clone().multiply(trs(run * 0.08, sy * 0.52, 0.014, 0, 0, 0.16)));
          for (const [x, y] of [[-0.15, -0.05], [0.15, 0.06], [-0.14, 0.05], [0.16, -0.04]]) dot(stud(run * 0.08 + x, sy * 0.52 + y + x * 0.16, 0.03, 0.016, 1, '#3a3f43'), F.clone());
        } else if (v === 2) {
          // A leaf cut through near the top, to see out by.
          dot(tint(new THREE.CircleGeometry(1, 6), '#2f1e12', F.clone().multiply(trs(0, sy - 0.72, 0.002, 0, 0, 0.35, 0.075, 0.14, 1))));
          dot(tint(new THREE.BoxGeometry(0.012, 0.1, 0.004), '#2f1e12', F.clone().multiply(trs(-0.045, sy - 0.88, 0.002, 0, 0, 0.35))));
        }
      }
      break;
    }
    case 'roof': case 'thatch': {
      // (Drawn in a unit square, as the roof's own box stretches it; the things on top are made in meters and fitted.)
      const fitR = new THREE.Matrix4().makeScale(1 / (sx * 1.15), 1 / sy, 1 / (sz * 1.15)), cap = [];
      const lean = k === 'roof' ? [0.05, -0.035] : [-0.04, 0.03];
      const top = new THREE.Matrix4().makeTranslation(lean[0], 0, lean[1]).multiply(fitR);
      let c;
      if (k === 'roof') {
        // Split shingles in seven courses with a board down each corner, swept up like a hat, and an acorn on top.
        for (const g of acornFinial(0.17)) cap.push(g.applyMatrix4(top.clone().multiply(trs(0, sy * 0.955, 0))));
        c = coursed(7, 9, '#95503a', '#5c2a1e', 0.045, 77, { cap, thick: 0.035, flare: 1.22, lean, hips: '#6b3223' });
      } else {
        // Thatch in shaggy courses, hazel rods pinning each, and at the top a sheaf tied off with a red cord.
        const sheaf = new THREE.CylinderGeometry(0.2, 0.085, 0.46, 9, 2, true), p = sheaf.getAttribute('position');
        for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.2) p.setY(i, p.getY(i) + Math.sin(i * 5.3) * 0.06);
        sheaf.computeVertexNormals();
        cap.push(tint(sheaf, (x, y) => mixHex('#b8923f', '#f0d68c', Math.max(0, y + 0.1) * 2), top.clone().multiply(trs(0, sy * 0.93 + 0.2, 0))));
        cap.push(tint(new THREE.CircleGeometry(0.19, 9), '#a27c33', top.clone().multiply(trs(0, sy * 0.93 + 0.4, 0, -Math.PI / 2, 0, 0))));
        cap.push(ball(0.3, '#c9a24c', top.clone().multiply(trs(0, sy * 0.9, 0, 0, 0, 0, 1, 0.5, 1)), 8, 4));
        cap.push(tint(new THREE.TorusGeometry(0.115, 0.028, 4, 9), '#a83f2c', top.clone().multiply(trs(0, sy * 0.93 + 0.12, 0, Math.PI / 2, 0, 0))));
        c = coursed(5, 13, STRAW, '#a27c33', 0.085, 31, { cap, rods: '#7c5a2a', thick: 0.1, flare: 1.16, lean });
      }
      const g = mergeGeometries(c.parts), b = c.bare.length ? mergeGeometries(c.bare) : null;
      return { geo: b ? mergeGeometries([g, b]) : g.clone(), lined: g };
    }
    case 'crate': {
      // Slats on a frame: four boards to a side with gaps you can see dark through, corner posts standing proud, a
      // brace across each face, and a lid of three boards, one of them sprung.
      const s = sx, half = s / 2;
      add(tint(new THREE.BoxGeometry(s * 0.9, sy * 0.94, sz * 0.9), '#4f321c', trs(0, sy * 0.48, 0)));
      for (let f = 0; f < 4; f++) {
        const M = trs(0, 0, 0, 0, (f * Math.PI) / 2, 0);
        for (let i = 0; i < 4; i++) { const h = (sy - 0.14) / 4; add(beam(s * 0.9, h - 0.018, 0.035, 'x', i % 2 ? '#c39257' : mixHex('#b78449', WOOD, R() * 0.4), null, 0.01), M.clone().multiply(trs(0, 0.07 + h * (i + 0.5), half - 0.03))); }
        add(beam(Math.hypot(s * 0.82, sy * 0.82), 0.09, 0.03, 'x', '#84562f', null, 0.01), M.clone().multiply(trs(0, sy / 2, half - 0.008, 0, 0, (f % 2 ? 1 : -1) * Math.atan2(sy * 0.82, s * 0.82))));
        add(beam(0.11, sy, 0.11, 'y', WOOD_D, mixHex(WOOD_D, CUT, 0.5), 0.018), M.clone().multiply(trs(half - 0.05, sy / 2, half - 0.05)));
        for (const y of [0.05, sy - 0.05]) add(beam(s - 0.02, 0.1, 0.05, 'x', '#84562f', null, 0.012), M.clone().multiply(trs(0, y, half - 0.01)));
        for (const [px, py] of [[-0.4, 0.05], [0.4, 0.05], [-0.4, 0.95], [0.4, 0.95]]) dot(stud(px * s, py * sy, half + 0.014, 0.016, 1, '#3a3f43'), M.clone());
      }
      if (v === 0) {
        for (let i = 0; i < 3; i++) add(beam(s * 0.3, 0.035, sz * 0.96, 'z', i === 1 ? '#c99a5e' : '#b78449', null, 0.01), trs((i - 1) * s * 0.315, sy - 0.012, 0, 0, i === 2 ? 0.05 : 0, i === 2 ? 0.03 : 0));
        // Whose it is: a paw burnt into the lid.
        const brand = (r, x, z) => dot(tint(new THREE.CircleGeometry(r, 7), '#5a3520', trs(x, sy + 0.012, z, -Math.PI / 2, 0, 0)));
        brand(0.1, -0.04, 0.05); for (const [x, z, r] of [[-0.17, -0.08, 0.04], [-0.08, -0.15, 0.045], [0.03, -0.15, 0.045], [0.11, -0.07, 0.04]]) brand(r, x, z);
      } else {
        // Open, and full to the brim: the winter's acorns, or apples.
        for (let i = 0; i < 12; i++) {
          const a = i * 2.4, d = Math.sqrt(i / 12) * s * 0.36, h = sy * 0.9 + (1 - d / (s * 0.36)) * 0.16 + R() * 0.04, M = trs(Math.cos(a) * d, h, Math.sin(a) * d, R() * 6, R() * 6, R() * 6);
          put(v === 1 ? acorn(0.105) : apple(0.125, i % 4 === 0 ? '#9cae3f' : i % 3 ? '#c23b2c' : '#d4542f'), M);
        }
        add(beam(s * 0.3, 0.035, sz * 0.9, 'z', '#b78449', null, 0.01), trs(-half - 0.09, sy * 0.52, 0, 0, 0.1, 0.24)); // (its lid, stood against the side)
      }
      break;
    }
    case 'barrel': {
      // Staves you can tell apart, bulging to the middle; four iron hoops, each riveted; a lid let in below the chime
      // with its boards and a bung.
      const r = sx / 2, n = 14, prof = [[0.74, 0], [0.8, 0.03], [0.9, 0.2], [0.98, 0.4], [1, 0.5], [0.98, 0.6], [0.9, 0.8], [0.8, 0.97], [0.76, 1]].map(([f, y]) => new THREE.Vector2(f * r, y * sy));
      const body = new THREE.LatheGeometry(prof, n).toNonIndexed(); body.computeVertexNormals();
      const stave = Array.from({ length: n }, () => mixHex(['#a8743f', '#93632f', '#b58048', '#9a6a36'][Math.floor(R() * 4)], '#7a4e28', R() * 0.3));
      add(tint(body, (x, y, z, i) => mixHex(stave[Math.floor(i / (6 * 8)) % n], '#4f341c', Math.max(0, 0.3 - y / sy) * 1.2)));
      add(tint(new THREE.CylinderGeometry(r * 0.74, r * 0.74, 0.02, n), '#8a5b2e', trs(0, sy - 0.045, 0)));
      for (const px of [-0.25, 0, 0.25]) dot(tint(new THREE.BoxGeometry(0.012, 0.006, r * 1.3), '#5a3a1e', trs(px * r, sy - 0.033, 0)));
      dot(tint(new THREE.CylinderGeometry(0.035, 0.04, 0.03, 6), '#5a3a1e', trs(r * 0.3, sy - 0.03, r * 0.25)));
      // A tap low on one side, with a wooden peg to turn.
      add(tint(new THREE.CylinderGeometry(0.03, 0.04, 0.16, 6), '#7a5632', trs(0, sy * 0.24, r * 0.97, Math.PI / 2, 0, 0)));
      add(beam(0.03, 0.12, 0.035, 'y', '#c9a24a', null, 0.008), trs(0, sy * 0.24 + 0.05, r * 0.97 + 0.045));
      if (v === 1) for (let i = 0; i < 8; i++) { const a = i * 2.4, d = Math.sqrt(i / 8) * r * 0.55; put(apple(0.115, i % 3 ? '#c23b2c' : '#9cae3f'), trs(Math.cos(a) * d, sy - 0.02 + (1 - d / (r * 0.55)) * 0.1, Math.sin(a) * d, R() * 6, R() * 6, R())); }
      for (const [y, f] of [[0.12, 0.865], [0.3, 0.955], [0.7, 0.955], [0.88, 0.865]]) { add(tint(new THREE.CylinderGeometry(f * r + 0.012, f * r + 0.016, 0.06, n, 1, true), (x, yy) => (yy > 0 ? IRON_L : IRON), trs(0, y * sy, 0))); dot(stud(0, y * sy, f * r + 0.014, 0.014, 1, '#3a3f43'), trs(0, 0, 0, 0, y * 9, 0)); }
      break;
    }
    case 'hay': {
      // A bale: a soft block of straw, bulging between two cords, with stalks sticking out all over.
      const g = new THREE.BoxGeometry(sx, sy, sz, 8, 4, 4), p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = x / (sx / 2), ny = y / (sy / 2), nz = z / (sz / 2);
        // Bitten in hard where the cords go round, swelling between them, and every corner soft.
        const pinch = 1 - 0.1 * Math.exp(-(((Math.abs(nx) - 0.5) / 0.08) ** 2)) + 0.035 * Math.cos(nx * Math.PI * 2);
        const round = (1 - 0.13 * (ny * nz) ** 2) * (1 - 0.07 * nx ** 4), n = Math.sin(x * 23 + y * 17) * Math.sin(z * 19 - y * 11) * 0.02;
        p.setXYZ(i, x * (1 + n) * (1 - 0.03 * (ny * nz) ** 2), y * (pinch * round + n) * 0.97, z * (pinch * round + n));
      }
      g.computeVertexNormals();
      add(tint(g, (x, y, z) => mixHex(mixHex(mixHex('#e2b650', (Math.sin(x * 61 + z * 47) + Math.sin(y * 53 + x * 17)) > 0.3 ? '#f4dc90' : '#c79a3c', 0.5), '#b88d38', Math.abs(x) > sx * 0.47 ? 0.6 : 0), '#8a6a2c', Math.max(0, -y / sy) * 0.75)), trs(0, sy / 2, 0));
      for (const e of [-0.24, 0.24]) {
        // Twine: a dark cord biting into the bale all the way round.
        const hy = sy * 0.445, hz = sz * 0.458, t = 0.03;
        for (const sg of [-1, 1]) { dot(tint(new THREE.BoxGeometry(t, t * 0.6, hz * 2), '#6b4a22', trs(e * sx, sy * 0.485 + sg * hy, 0))); dot(tint(new THREE.BoxGeometry(t, hy * 2, t * 0.6), '#6b4a22', trs(e * sx, sy * 0.485, sg * hz))); }
      }
      for (let i = 0; i < 40; i++) {
        const f = Math.floor(R() * 5), u = R() - 0.5, w = R() - 0.5, l = 0.1 + R() * 0.16, c = R() < 0.6 ? '#f4dc90' : '#c79a3c';
        const m = f === 0 ? trs(u * sx, sy * 0.97, w * sz, (R() - 0.5) * 1.3, 0, (R() - 0.5) * 1.3) : f < 3 ? trs((f === 1 ? 1 : -1) * sx * 0.5, (w + 0.5) * sy * 0.9 + 0.04, u * sz, 0, 0, (f === 1 ? -1 : 1) * (1.1 + R() * 0.7)) : trs(u * sx, (w + 0.5) * sy * 0.9 + 0.04, (f === 3 ? 1 : -1) * sz * 0.49, (f === 3 ? 1 : -1) * (1.1 + R() * 0.7), 0, 0);
        dot(tint(new THREE.ConeGeometry(0.018, l, 3), c, m.multiply(trs(0, l / 2, 0))));
      }
      if (v === 1) {
        // Somebody's nesting on this one.
        const M = trs(sx * 0.2, sy * 0.955, -sz * 0.08);
        add(tint(new THREE.TorusGeometry(0.15, 0.06, 5, 9), (x, y, z, i) => (Math.floor(i / 6) % 2 ? '#8f6f38' : '#6f5326'), M.clone().multiply(trs(0, 0.05, 0, Math.PI / 2, 0, 0))));
        for (const [x, z] of [[-0.045, 0.02], [0.05, 0.035], [0.0, -0.05]]) add(ball(0.05, '#cfe6e0', M.clone().multiply(trs(x, 0.075, z, 0.3, x * 9, 0.2, 1, 1.3, 1))));
      } else if (v === 2) {
        // Daisies, come up through the straw at one corner.
        for (const [x, z, h, a] of [[-0.3, 0.3, 0.26, 0.2], [-0.38, 0.18, 0.19, -0.3], [-0.2, 0.36, 0.15, 0.35]]) {
          const M = trs(x * sx, sy * 0.95, z * sz, a, 0, a * 0.7);
          dot(tint(new THREE.CylinderGeometry(0.008, 0.01, h, 3), '#6f9a3c', M.clone().multiply(trs(0, h / 2, 0))));
          add(ball(0.065, '#f7f3e6', M.clone().multiply(trs(0, h, 0, 0, 0, 0, 1, 0.22, 1)), 7, 2));
          dot(ball(0.026, '#f0c23c', M.clone().multiply(trs(0, h + 0.012, 0, 0, 0, 0, 1, 0.7, 1)), 5, 3));
        }
      }
      break;
    }
    case 'stakes': {
      // A horse of sharpened stakes: a round rail on two crossed legs, the stakes driven through it by turns to either
      // side and lashed where they cross.
      const n = Math.max(5, Math.round(sx / 0.43)), ry = sy * 0.36;
      for (const g of roundLog(0.075, 0.07, sx * 0.98, { sides: 8, rings: 2, seed: 5, bark: WOOD_D, foot: 0.01, top: 'none' })) add(g, trs(-sx * 0.49, ry, 0, 0, 0, -Math.PI / 2));
      add(tint(new THREE.CircleGeometry(0.07, 8), CUT, trs(sx * 0.49, ry, 0, 0, Math.PI / 2, 0)));
      add(tint(new THREE.CircleGeometry(0.07, 8), CUT, trs(-sx * 0.49, ry, 0, 0, -Math.PI / 2, 0)));
      for (let i = 0; i < n; i++) {
        const x = -sx / 2 + (sx / n) * (i + 0.5), sg = i % 2 ? 1 : -1, tilt = sg * (0.44 + R() * 0.14), l = sy * (1.12 + R() * 0.1), M = trs(x, ry, 0, tilt, R() * 6, 0).multiply(trs(0, -l * 0.36, 0));
        for (const g of roundLog(0.062, 0.05, l - 0.2, { sides: 6, rings: 1, seed: 11 + i, top: 'point', point: 0.2, foot: 0.3, bark: i % 3 ? WOOD : mixHex(WOOD, WOOD_L, 0.4) })) add(g, M.clone());
        dot(rope(0.085, 0, 0.018, 8, 0), trs(x, ry, 0, 0, 0, Math.PI / 2));
      }
      break;
    }
    case 'logpile': {
      // Felled trunks stacked three, two and one between pairs of stakes, each a different girth and length, their
      // sawn ends showing rings.
      const r = Math.min(sy / 5.4, sz / 6.2);
      const rows = [[-2, 0], [0, 0], [2, 0], [-1, 1], [1, 1], [0, 2]];
      rows.forEach(([cz, row], i) => {
        const rr = r * (0.92 + R() * 0.14), l = sx * (0.9 + R() * 0.09), off = (R() - 0.5) * sx * 0.04, bark = [WOOD, WOOD_L, mixHex(WOOD, '#7a5232', 0.5), '#a87446'][i % 4];
        for (const g of roundLog(rr, rr * 0.94, l, { sides: 9, rings: 2, seed: 20 + i, bark, foot: 0.01, top: 'none' })) add(g, trs(off - l / 2, r * (1 + row * 1.72), cz * r * 1.02, 0, 0, -Math.PI / 2).multiply(spinY(i * 1.7)));
        for (const e of [-1, 1]) for (const [k2, c, d] of [[1, CUT, 0], [0.68, '#c79862', 0.004], [0.4, '#dfb884', 0.008], [0.14, '#a9774a', 0.012]]) (k2 === 1 ? add : dot)(tint(new THREE.CircleGeometry(rr * (e > 0 ? 0.94 : 1) * k2, 9), c, trs(off + e * (l / 2 + d), r * (1 + row * 1.72), cz * r * 1.02, 0, (e * Math.PI) / 2, 0)));
      });
      if (v === 0) {
        // Whoever was splitting these left the hatchet in the top one.
        const M = trs(sx * 0.12, r * 5.25, 0, 0.5, 0.4, 0);
        add(beam(0.04, 0.5, 0.045, 'y', '#b98a55', null, 0.012), M.clone().multiply(trs(0, 0.2, 0)));
        add(tint(new THREE.BoxGeometry(0.035, 0.13, 0.2), (x, y, z) => (z > 0.05 ? '#c3ccd0' : IRON), M.clone().multiply(trs(0, -0.02, 0.06))));
      } else {
        for (const [x, y, w] of [[0.1, 1.6, 0.17], [0.25, 1.35, 0.13], [-0.2, 2.9, 0.15]]) add(bracket(w), trs(x * sx, r * y, r * 1.9));
        grow(toadstool(0.2, 0.09), trs(sx * 0.36, 0, r * 3.6)); grow(toadstool(0.13, 0.06), trs(sx * 0.3, 0, r * 3.9));
      }
      for (const x of [-0.33, 0.33]) for (const z of [-1, 1]) for (const g of roundLog(0.05, 0.04, sy * 0.78, { sides: 6, rings: 1, seed: 40, top: 'point', point: 0.14, bark: WOOD_D, foot: 0.3 })) add(g, trs(x * sx, 0, z * (r * 3.15 + 0.05), z * -0.06, x * 9, 0));
      break;
    }
    case 'stone': {
      // A course of the well's curb: a big rough block with a smaller one bedded on it, mossy on top.
      add(lump(sx * 0.98, sy * 0.6, sz * 0.98, 3, '#b4ad9c', 0.2), trs(0, sy * 0.3, 0, 0, 0.3, 0));
      add(lump(sx * 0.8, sy * 0.46, sz * 0.74, 9 + v, '#bdb6a4', 0.8), trs(sx * 0.03, sy * 0.77, -sz * 0.02, 0, 1.1 + v, 0.04));
      if (v === 1) { grow(toadstool(0.17, 0.085), trs(sx * 0.22, 0, sz * 0.5)); grow(toadstool(0.1, 0.05), trs(sx * 0.02, 0, sz * 0.56)); }
      if (v === 2) for (const [x, z, l, a] of [[0.1, 0.5, 0.2, 0.4], [-0.05, 0.52, 0.16, -0.5], [0.2, 0.46, 0.13, 0.9]]) add(leaf(l, '#86ad45'), trs(x * sx, 0, z * sz, 0.5, a * 3, a));
      break;
    }
    case 'pillar': {
      // One of the shrine's columns, in drums that have slipped a little on each other: a squared plinth, a fluted
      // shaft, and on the ones still whole a capital with acorns carved round its neck. The broken ones end in a
      // ragged slant. Ivy has found them all. v 1: a robin's nest on a whole one, a snail on its way up a broken
      // one; v 2: the ivy is in flower.
      const u = sx / 0.75, r0 = 0.3 * u, whole = sy > 2.8, capH = whole ? 0.46 : 0, y0 = 0.3, top = sy - capH;
      const nd = Math.max(1, Math.round((top - y0) / 0.78)), dh = (top - y0) / nd, rAt = (y) => r0 * (1 - 0.045 * (y - y0));
      add(lump(0.88 * u, 0.2, 0.88 * u, 5, '#a59d87', 0.6, 0.12), trs(0, 0.1, 0, 0, 0.07, 0));
      add(tint(new THREE.CylinderGeometry(r0 * 1.2, r0 * 1.38, 0.11, 12), (x, y) => mixHex('#b1a78f', '#7f8d55', y < 0 ? 0.35 : 0), trs(0, 0.25, 0)));
      for (let d = 0; d < nd; d++) {
        const ya = y0 + d * dh, yb = ya + dh - 0.02, h = yb - ya, last = d === nd - 1, tone = ['#b8ae96', '#c2b8a0', '#aea48c', '#bbb199'][(d + v) % 4];
        const g = new THREE.CylinderGeometry(rAt(yb), rAt(ya), h, 16, 2), p = g.getAttribute('position');
        for (let i = 0; i < p.count; i++) {
          let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
          const a = Math.atan2(z, x), rr = Math.hypot(x, z), fl = rr > 1e-3 ? 1 - 0.075 * (0.5 + 0.5 * Math.cos(a * 8)) : 1;
          // (A broken column's last drum is cut off on the slant, and raggedly.)
          if (last && !whole && y > h / 2 - 1e-3) y -= rr > 1e-3 ? h * 0.5 * (0.5 + 0.5 * Math.cos(a - 1.1)) + Math.sin(a * 3 + d) * 0.035 : h * 0.22;
          p.setXYZ(i, x * fl, y, z * fl);
        }
        const flat = g.toNonIndexed(); flat.computeVertexNormals();
        add(tint(flat, (x, y, z) => mixHex(mixHex(tone, Math.cos(Math.atan2(z, x) * 8) > 0 ? '#9f967f' : '#cbc1a8', 0.3), '#7f8d55', d === 0 ? Math.max(0, 0.1 - y / h) * 1.2 : 0)), trs((R() - 0.5) * 0.05 * u, ya + h / 2, (R() - 0.5) * 0.05 * u, 0, R() * 0.4, 0));
        if (d) add(tint(new THREE.CylinderGeometry(rAt(ya) * 0.9, rAt(ya) * 0.9, 0.04, 10), '#6d6858', trs(0, ya - 0.01, 0)));
      }
      if (whole) {
        const rt = rAt(top);
        add(tint(new THREE.CylinderGeometry(rt * 1.12, rt * 1.02, 0.06, 12), '#aca28a', trs(0, top + 0.03, 0)));
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * 6.283, x = Math.cos(a) * rt * 1.06, z = Math.sin(a) * rt * 1.06;
          dot(ball(0.052 * u, '#d3c9b0', trs(x, top + 0.115, z, 0, 0, 0, 1, 1.3, 1)));
          dot(tint(new THREE.SphereGeometry(0.06 * u, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2), '#9a917b', trs(x, top + 0.135, z)));
        }
        add(tint(new THREE.CylinderGeometry(rt * 1.55, rt * 1.0, 0.16, 12), (x, y) => mixHex('#b9af97', '#a1987f', y < 0 ? 0.5 : 0), trs(0, top + 0.25, 0)));
        add(lump(0.98 * u, 0.14, 0.98 * u, 11, '#bdb39b', 0.9, 0.1), trs(0, top + 0.39, 0, 0, -0.05, 0));
      }
      // Ivy winding up it.
      const turns = 0.9 + sy * 0.28, ivyTop = whole ? top * 0.78 : top - dh * 0.3, n = Math.round(6 + sy * 3.2), a0 = 0.8 + v * 2.1;
      const pts = [];
      for (let i = 0; i <= n; i++) { const t = i / n, a = a0 + t * turns * 6.283 + Math.sin(i * 1.7) * 0.12, y = 0.2 + t * (ivyTop - 0.2), rr = (y < 0.32 ? r0 * 1.32 : rAt(y) * 0.97) + 0.012; pts.push([Math.cos(a) * rr, y, Math.sin(a) * rr]); }
      { const c = creeper(pts, (p) => [p[0], 0, p[2]], R, { size: 0.15 * Math.sqrt(u), flowers: v === 2 ? ['#f6eef2', '#f2c9d6', '#fff6d8'] : null }); for (const g of c.stem) dot(g); for (const g of c.leaves) dot(g); }
      if (v === 1 && whole) {
        // A nest of twigs on the capital, three eggs in it, and the robin whose nest it is.
        add(tint(new THREE.TorusGeometry(0.17, 0.07, 5, 9), (x, y) => (Math.sin(Math.atan2(y, x) * 9) > 0 ? '#7a5a36' : '#96703f'), trs(0.05, sy + 0.05, -0.04, Math.PI / 2, 0, 0)));
        for (const [x, z, c] of [[0.0, -0.02, '#cfe6e2'], [0.09, -0.08, '#bfdcd8'], [0.07, 0.03, '#d6ece8']]) dot(ball(0.045, c, trs(x, sy + 0.07, z, 0.3, 0, 0.2, 1, 1.3, 1)));
        const B = trs(-0.14, sy + 0.14, 0.12, 0, 0.9, 0);
        add(ball(0.075, '#7b6248', B.clone().multiply(trs(0, 0, 0, -0.3, 0, 0, 0.9, 0.9, 1.3))));
        dot(ball(0.058, '#e0703a', B.clone().multiply(trs(0, -0.005, 0.045, 0, 0, 0, 0.9, 0.95, 1))));
        add(ball(0.05, '#7b6248', B.clone().multiply(trs(0, 0.075, 0.06))));
        dot(tint(new THREE.ConeGeometry(0.014, 0.05, 4), '#3a3128', B.clone().multiply(trs(0, 0.075, 0.125, Math.PI / 2, 0, 0))));
        dot(tint(new THREE.BoxGeometry(0.045, 0.012, 0.11), '#5f4a36', B.clone().multiply(trs(0, 0.02, -0.12, 0.35, 0, 0))));
        for (const s of [-1, 1]) dot(ball(0.009, '#17120e', B.clone().multiply(trs(s * 0.034, 0.088, 0.092))));
      }
      if (v === 1 && !whole) {
        // A snail, a third of the way up and in no hurry.
        const a = a0 + 2.4, y = Math.min(1.15, sy * 0.6), rr = rAt(y) * 0.96, S = lay([Math.cos(a) * rr, y, Math.sin(a) * rr], [Math.cos(a), 0, Math.sin(a)], Math.PI + 0.25, 0.0);
        add(tint(new THREE.SphereGeometry(0.085, 8, 6), (x, yy) => (Math.sin(Math.hypot(x, yy) * 95) > 0 ? '#c98d4f' : '#8f5f33'), S.clone().multiply(trs(0, -0.02, 0.055, 0, 0, 0, 1, 1, 0.62))));
        add(ball(0.036, '#e2d8b8', S.clone().multiply(trs(0, 0.02, 0.022, 0, 0, 0, 1, 3.4, 0.7))));
        for (const s of [-1, 1]) { dot(tint(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 3), '#e2d8b8', S.clone().multiply(trs(s * 0.022, 0.165, 0.035, 0.35, 0, -s * 0.3)))); dot(ball(0.011, '#3a3128', S.clone().multiply(trs(s * 0.033, 0.198, 0.048)))); }
      }
      break;
    }
    case 'ruin': {
      // What is left of a wall: squared stones in courses, no two the same length, the joints staggered, the top
      // broken down in steps toward one end with a block left teetering. Moss on what faces the sky, a fern in a
      // step, toadstools at the foot. v 0: somebody carved a paw print into one stone, long ago; v 1: ivy has the
      // high end.
      const along = sz >= sx, L = along ? sz : sx, T = along ? sx : sz, nc = Math.max(2, Math.round(sy / 0.37)), ch = sy / nc;
      const M = along ? spinY(Math.PI / 2) : new THREE.Matrix4();
      const ext = (c) => (c < nc - 2 ? 1 : c === nc - 2 ? 0.74 : 0.42), tonesS = ['#b3a88f', '#a39882', '#bdb299', '#aa9f88', '#c2b8a0'];
      let carved = null;
      for (let c = 0; c < nc; c++) {
        const end = -L / 2 + L * ext(c), above = c < nc - 1 ? -L / 2 + L * ext(c + 1) : -L;
        let x = -L / 2, first = true;
        while (x < end - 0.12) {
          let len = (first && c % 2 ? 0.3 : 0.46) + R() * 0.34; first = false;
          if (end - (x + len) < 0.24) len = end - x;
          const xc = x + len / 2, open = xc > above, tip = open && c > 0 ? (R() - 0.5) * 0.07 : 0;
          add(lump(len - 0.025, ch - 0.018, T * (0.93 + R() * 0.09), Math.round(c * 37 + xc * 91 + 600), tonesS[Math.floor(R() * tonesS.length)], open ? 0.95 : 0.12, 0.13), M.clone().multiply(trs(xc, c * ch + ch / 2, (R() - 0.5) * 0.045, 0, (R() - 0.5) * 0.05, tip)));
          if (c === 1 && !carved && xc > -L / 2 + 0.3 && len > 0.5) carved = [xc, c * ch + ch / 2];
          x += len;
        }
      }
      // The block that hasn't fallen yet, askew on the step.
      { const xs = -L / 2 + L * (ext(nc - 1) + 0.13); add(lump(0.44, ch * 0.9, T * 0.84, 77, '#b9ae95', 0.5, 0.16), M.clone().multiply(trs(xs, (nc - 1) * ch + ch * 0.52, T * 0.06, 0.1, 0.5, -0.24))); }
      // A fern in the next step down.
      { const xs = -L / 2 + L * (ext(nc - 2) + (nc > 2 ? 0.1 : -0.1)), ys = (nc > 2 ? nc - 2 : nc - 1) * ch; for (let i = 0; i < 6; i++) add(leaf(0.2 + R() * 0.16, i % 2 ? '#86ad45' : '#6f9a3c'), M.clone().multiply(trs(xs + (R() - 0.5) * 0.1, ys - 0.02, (R() - 0.5) * T * 0.4, 0.5 + R() * 0.5, i * 1.05, 0))); }
      grow(toadstool(0.2, 0.1), M.clone().multiply(trs(L * 0.22, 0, T / 2 + 0.14)));
      grow(toadstool(0.12, 0.06, '#d7833a'), M.clone().multiply(trs(L * 0.22 + 0.17, 0, T / 2 + 0.2)));
      grow(toadstool(0.15, 0.075), M.clone().multiply(trs(-L * 0.3, 0, -T / 2 - 0.13)));
      if (v === 0 && carved) {
        for (const s of [-1, 1]) {
          const F = M.clone().multiply(trs(carved[0], carved[1] - 0.02, s * T * 0.5, 0, s > 0 ? 0 : Math.PI, 0));
          dot(ball(0.075, '#7a7262', F.clone().multiply(trs(0, -0.035, 0, 0, 0, 0, 1.15, 0.9, 0.3)), 7, 5));
          for (const [tx, ty] of [[-0.095, 0.05], [-0.035, 0.1], [0.035, 0.1], [0.095, 0.05]]) dot(ball(0.032, '#7a7262', F.clone().multiply(trs(tx, ty, 0, 0, 0, 0, 1, 1.2, 0.3)), 6, 4));
        }
      }
      if (v === 1) {
        const pts = [];
        for (let i = 0; i <= 9; i++) { const t = i / 9; pts.push(t < 0.6 ? [-L / 2 + 0.15 + t * 0.5 + Math.sin(i * 2.1) * 0.06, 0.05 + (t / 0.6) * (sy - 0.02), T / 2 + 0.02] : [-L / 2 + 0.45 + (t - 0.6) * 0.5, sy + 0.03, T / 2 - ((t - 0.6) / 0.4) * T]); }
        const c = creeper(pts, (p) => (p[1] > sy ? [0, 1, 0] : [0, 0, 1]), R, { size: 0.16 });
        for (const g of c.stem) dot(g, M.clone()); for (const g of c.leaves) dot(g, M.clone());
      }
      break;
    }
    default: return null;
  }
  const fit = new THREE.Matrix4().makeScale(1 / sx, 1 / sy, 1 / sz);
  const L = mergeGeometries(lined.map((g) => (g.index ? g.toNonIndexed() : g)));
  const all = bare.length ? mergeGeometries([L, mergeGeometries(bare.map((g) => (g.index ? g.toNonIndexed() : g)))]) : L.clone();
  all.applyMatrix4(fit); L.applyMatrix4(fit);
  return { geo: all, lined: L };
}

// A broken upright's stump: a ring of splinters round a pale torn heart.
export function stumpShape() {
  const parts = [tint(new THREE.CylinderGeometry(0.47, 0.5, 0.55, 8, 1, true), (x, y) => mixHex(WOOD, '#3b2a1c', Math.max(0, -y) * 1.2), trs(0, 0.275, 0)), tint(new THREE.CircleGeometry(0.47, 8), '#d9b680', trs(0, 0.55, 0, -Math.PI / 2, 0, 0))];
  const R = rnd(9);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283 + R() * 0.4, rr = 0.2 + R() * 0.2, h = 0.2 + R() * 0.42; parts.push(tint(new THREE.ConeGeometry(0.07 + R() * 0.06, h, 3), R() < 0.5 ? '#e6c690' : '#c59a62', trs(Math.cos(a) * rr, 0.55 + h / 2, Math.sin(a) * rr, (R() - 0.5) * 0.4, R() * 6, (R() - 0.5) * 0.4))); }
  return mergeGeometries(parts);
}

// A lantern post, standing on the origin with its lamp out along +x: a crooked pole with an acorn on top, an iron
// crook, and a little roofed lamp hanging from it. { lined, bare, lamp: where the flame goes }
export function lanternPost(seed = 1) {
  const lined = [], bare = [], H = 2.15, ly = H - 0.42, lx = 0.36;
  for (const g of roundLog(0.078, 0.052, H, { sides: 7, rings: 4, seed: 60 + seed, bark: WOOD_D, top: 'flat', foot: 0.5, wob: 0.09 })) lined.push(g);
  for (const g of acornFinial(0.078)) lined.push(g.applyMatrix4(trs(0, H - 0.01, 0)));
  bare.push(rope(0.064, H - 0.2, 0.022, 9, 0.06), rope(0.066, H - 0.27, 0.022, 9, -0.05));
  // The crook: out from the post, up and over, to a hook.
  const crook = new THREE.CatmullRomCurve3([[0.03, H - 0.24, 0], [0.2, H - 0.1, 0], [lx, H - 0.18, 0], [lx, H - 0.34, 0]].map((p) => new THREE.Vector3(...p)));
  lined.push(tint(new THREE.TubeGeometry(crook, 8, 0.017, 4, false), '#3a342e'));
  lined.push(tint(new THREE.ConeGeometry(0.135, 0.11, 4), '#3a342e', trs(lx, ly + 0.02, 0, 0, Math.PI / 4, 0)));
  bare.push(ball(0.022, '#3a342e', trs(lx, ly + 0.09, 0)));
  lined.push(tint(new THREE.BoxGeometry(0.14, 0.18, 0.14), (x, y) => mixHex('#ffd879', '#ffb347', Math.max(0, -y / 0.09) * 0.6), trs(lx, ly - 0.12, 0)));
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) bare.push(tint(new THREE.BoxGeometry(0.018, 0.19, 0.018), '#3a342e', trs(lx + dx * 0.073, ly - 0.12, dz * 0.073)));
  lined.push(tint(new THREE.BoxGeometry(0.18, 0.026, 0.18), '#3a342e', trs(lx, ly - 0.222, 0)));
  // And at its foot, because somebody planted them or nobody stopped them: a toadstool or two.
  const sow = (t, m) => { for (const g of t.lined) lined.push(g.applyMatrix4(m)); for (const g of t.bare) bare.push(g.applyMatrix4(m)); };
  sow(toadstool(0.17, 0.085), trs(-0.17, 0, 0.11));
  if (seed % 2) sow(toadstool(0.1, 0.05, '#d7833a'), trs(-0.05, 0, 0.21));
  return { lined, bare, lamp: [lx, ly - 0.12, 0] };
}

// A camp fire's makings, on the origin: a ring of hearth stones, a bed of ash and embers, split logs leaned together
// and charred where the fire has them, a kettle keeping warm on a flat stone, and somebody's supper on a stick.
// seats: stumps to sit on round it, a mug left on one; rise(dx, dz): how much higher the ground is there.
export function campfireShape(seats = true, rise = () => 0) {
  const lined = [], bare = [], R = rnd(41);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 6.283 + (R() - 0.5) * 0.2, w = 0.3 + R() * 0.12, flat = i === 2;
    lined.push(lump(w, flat ? 0.13 : 0.2 + R() * 0.07, 0.26 + R() * 0.05, 800 + i, ['#8f8d85', '#7c7a72', '#a09d93', '#86837a'][i % 4], 0, 0.5, [2, 2, 2]).applyMatrix4(trs(Math.cos(a) * 0.76, flat ? 0.055 : 0.08, Math.sin(a) * 0.76, 0, -a + Math.PI / 2 + (R() - 0.5) * 0.3, (R() - 0.5) * 0.15)));
  }
  lined.push(tint(new THREE.CylinderGeometry(0.6, 0.64, 0.05, 12), '#3d332d', trs(0, 0.02, 0)));
  for (let i = 0; i < 10; i++) { const a = R() * 6.283, d = R() * 0.44; bare.push(tint(new THREE.IcosahedronGeometry(0.05 + R() * 0.04, 0), ['#ff8a3c', '#ffb347', '#e0502a', '#ffd27a'][i % 4], trs(Math.cos(a) * d, 0.06, Math.sin(a) * d, i, i * 2, 0, 1, 0.6, 1))); }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.283 + 0.3, len = 0.95 + R() * 0.15;
    lined.push(tint(new THREE.CylinderGeometry(0.06, 0.1, len, 6, 3), (x, y, z) => { const u = y / len + 0.5; return u > 0.6 ? mixHex('#1f1915', '#3a2c22', R()) : mixHex(mixHex('#6b4730', '#8a5f3c', Math.sin(Math.atan2(z, x) * 3 + i) * 0.5 + 0.5), '#1f1915', Math.max(0, u - 0.3) * 2.2); }, trs(Math.cos(a) * 0.3, 0.36, Math.sin(a) * 0.3, Math.sin(a) * -0.66, 0, Math.cos(a) * 0.66)));
    bare.push(tint(new THREE.CircleGeometry(0.095, 6), '#d9b680', trs(Math.cos(a) * 0.3, 0.36, Math.sin(a) * 0.3, Math.sin(a) * -0.66, 0, Math.cos(a) * 0.66).multiply(trs(0, -len / 2 - 0.002, 0, Math.PI / 2, 0, 0))));
  }
  {
    const a = (2 / 10) * 6.283, K = trs(Math.cos(a) * 0.76, 0.12, Math.sin(a) * 0.76, 0, -a, 0);
    lined.push(tint(new THREE.SphereGeometry(0.13, 9, 6), (x, y) => mixHex('#4a4f55', '#2c2f33', Math.max(0, -y / 0.13)), K.clone().multiply(trs(0, 0.1, 0, 0, 0, 0, 1, 0.8, 1))));
    lined.push(tint(new THREE.CylinderGeometry(0.05, 0.07, 0.03, 8), '#33373b', K.clone().multiply(trs(0, 0.205, 0))));
    bare.push(ball(0.022, '#8f979c', K.clone().multiply(trs(0, 0.23, 0))));
    lined.push(tint(new THREE.CylinderGeometry(0.018, 0.03, 0.15, 5), '#3a3e43', K.clone().multiply(trs(0.14, 0.14, 0, 0, 0, -0.9))));
    lined.push(tint(new THREE.TorusGeometry(0.1, 0.013, 4, 8, Math.PI), '#2c2f33', K.clone().multiply(trs(0, 0.18, 0))));
  }
  {
    const A = [-1.02, 0.0, -0.56], B = [-0.3, 0.8, -0.15], at = (t) => A.map((v, i) => v + (B[i] - v) * t);
    lined.push(tint(new THREE.CylinderGeometry(0.012, 0.02, Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), 5), '#8a6440', between(...A, ...B)));
    for (const [t, what] of [[0.97, 'm'], [0.85, 'a'], [0.74, 'm']]) {
      const p = at(t);
      if (what === 'a') lined.push(ball(0.055, '#c9452f', trs(p[0], p[1], p[2], 0, 0, 0, 1, 0.85, 1)));
      else { lined.push(ball(0.06, '#b98758', trs(p[0], p[1] + 0.012, p[2], 0, 0, 0.7, 1, 0.6, 1))); bare.push(ball(0.03, '#efe6cf', trs(p[0] - 0.022, p[1] - 0.03, p[2]))); }
    }
  }
  if (seats) {
    [[0.7, 1.62], [2.75, 1.7], [4.75, 1.58]].forEach(([a, d], i) => {
      const M = trs(Math.cos(a) * d, rise(Math.cos(a) * d, Math.sin(a) * d) - 0.12, Math.sin(a) * d, 0, i * 1.3, 0);
      for (const g of roundLog(0.24 - i * 0.02, 0.22 - i * 0.02, 0.46 + i * 0.03, { sides: 9, rings: 1, seed: 20 + i, top: 'flat', foot: 0.3 })) lined.push(g.applyMatrix4(M.clone()));
      // (Trodden earth under it: a small prop's own shadow falls a little away from its foot, and this ties it down.)
      bare.push(tint(new THREE.CircleGeometry(0.34, 10), '#6a5638', M.clone().multiply(trs(0, 0.135, 0, -Math.PI / 2, 0, 0))));
      if (i === 1) {
        const C = M.clone().multiply(trs(0.05, 0.49, -0.04));
        lined.push(tint(new THREE.CylinderGeometry(0.055, 0.048, 0.11, 8), (x, y) => (y > 0.03 ? '#e9dcc0' : '#d6c6a2'), C.clone().multiply(trs(0, 0.055, 0))));
        bare.push(tint(new THREE.TorusGeometry(0.035, 0.01, 4, 7, Math.PI), '#d6c6a2', C.clone().multiply(trs(0.055, 0.055, 0, 0, 0, -Math.PI / 2))));
        bare.push(tint(new THREE.CircleGeometry(0.046, 8), '#6b3f24', C.clone().multiply(trs(0, 0.1, 0, -Math.PI / 2, 0, 0))));
      }
    });
  }
  return { lined, bare };
}

export { tint, roundLog, rope, acorn, ball, leaf, bracket, lump, lay, creeper, between, acornFinial };
