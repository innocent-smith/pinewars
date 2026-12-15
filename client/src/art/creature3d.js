// 3D toon creatures, built from simple shapes and merged per moving part (body, head, tail, arms,
// legs) so each creature costs a handful of draw calls. Markings are painted into vertex colours,
// not stuck on as extra lumps.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LOOKS, TEAMS, MAT, darken, lighten, mixHex } from './palette.js';
import { toonMaterial, outlineMaterial, outlineGeometry, painted, trs } from './toon.js';
import { Rig, smooth } from './rig.js';

const SPH = (w = 16, h = 12) => new THREE.SphereGeometry(1, DETAIL ? w : Math.min(w, 26), h);
const CAP = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 10);
const CYL = (rt, rb, h, n = 14, open = false, t0 = 0, tl = Math.PI * 2) => new THREE.CylinderGeometry(rt, rb, h, n, 1, open, t0, tl);
const CONE = (r, h, n = 10) => new THREE.ConeGeometry(r, h, n);
const BOX = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const TOR = (r, t, arc = Math.PI * 2, n = 16) => new THREE.TorusGeometry(r, t, DETAIL ? 6 : 3, n, arc);
const LATHE = (pts, n = 16) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y)), n);

let creatureMat = null;
function mat() { return creatureMat || (creatureMat = toonMaterial({ vertexColors: true })); }

// Colour each vertex by a function of its position before the part is placed.
function paintBy(geo, fn, matrix) {
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  const p = geo.getAttribute('position');
  const arr = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.set(fn(p.getX(i), p.getY(i), p.getZ(i)));
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (matrix) geo.applyMatrix4(matrix);
  return geo;
}

// Same surface facing the other way: used for linings so a one-sided sheet has two sides.
function flipped(geo) {
  const g = geo.clone();
  const idx = g.index.array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}

// A tube along a curve whose radius follows `radius(t)`; tapers to a point for tails.
function taperTube(points, radius, color, tubular = 14, radial = 9, fur = null) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const p = g.getAttribute('position');
  const c = new THREE.Color(), cols = new Float32Array(p.count * 3);
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular, center = curve.getPointAt(t), r = radius(t);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      // (Ridged a little; or, with `fur` [steps, depth], stepped like shingles down its length, each column half a step out
      // from the next, so the edge is ragged fur and still one shape.)
      const jj = j % radial, wob = fur ? 1 + fur[1] * (((t * fur[0] + (jj % 2) * 0.5) % 1) - 0.4) * Math.min(1, t * 5) * (t > 0.94 ? 0 : 1) : 1 + (j % 2 ? 0.07 : -0.05) * (t > 0.15 ? 1 : 0);
      p.setXYZ(k, center.x + (p.getX(k) - center.x) * r * wob, center.y + (p.getY(k) - center.y) * r * wob, center.z + (p.getZ(k) - center.z) * r * wob);
      c.set(color(t, jj)); cols[k * 3] = c.r; cols[k * 3 + 1] = c.g; cols[k * 3 + 2] = c.b;
    }
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

// A straight-line reading off a list of [x, value] points.
const along = (pts, x) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return mix(pts[i - 1][1], pts[i][1], (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]));
  return pts[pts.length - 1][1];
};

// A head as one skin: rings round a line from the back of the skull to the tip of the nose, so skull, brow and muzzle are
// a single surface with no joins (and so no ink line where a muzzle would meet a ball).
//   keys: [z, y, half-breadth, height above, depth below, lip] for each ring, in head units, splined between. (lip, 0 .. 1:
//     how far the underside is an upper lip, hanging straight down at the sides and arched up in the middle over the jaw.)
//   bands(z): the two angles round from the top (0 .. pi) where the markings change. The mesh's own edges are laid along
//     them, a hair's breadth apart, so a stripe's edge is sharp and smooth instead of stepping from vertex to vertex.
//   paint(band, z): the colour of each band (0 on top, 1 the stripe, 2 below) at that ring.
// Gives the shape, and where its surface is: surf(z, angle, side), and front(x, y), the z at which it's met from in front.
function loftHead(keys, k, { step = 0.02, cols = [5, 6, 9], bands, paint, marks = null }) {
  keys = keys.map((r) => [...r, 0].slice(0, 6));
  const K = keys.length, key = (j) => keys[Math.max(0, Math.min(K - 1, j))];
  const ring = (u) => {
    const i = Math.min(K - 2, Math.floor(u)), t = u - i, a = key(i - 1), b = key(i), c = key(i + 1), d = key(i + 2);
    const r = b.map((_, n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t));
    r[0] = mix(b[0], c[0], t); // evenly along its length, whatever the rest does
    for (let n = 2; n < 5; n++) r[n] = Math.max(0.001, r[n]);
    r[5] = Math.max(0, Math.min(1, r[5]));
    return r;
  };
  // Rings no further apart than `step` along it, and one wherever a ragged marking turns (marks: [how often, how soon
  // after that it has snapped back]), so the zigzag is drawn through its own corners.
  const zEnd = keys[K - 1][0], turns = [], zs = [];
  if (marks) for (let z = Math.ceil((keys[0][0] + 0.012) / marks[0]) * marks[0]; z < zEnd - 0.012; z += marks[0]) turns.push(z, z + marks[1]);
  for (let i = 0; i < K - 1; i++) {
    const n = Math.max(2, Math.min(9, Math.ceil((keys[i + 1][0] - keys[i][0]) / step)));
    for (let m = i ? 1 : 0; m <= n; m++) { const z = mix(keys[i][0], keys[i + 1][0], m / n); if (!turns.some((t) => Math.abs(t - z) < 0.0045)) zs.push(z); }
  }
  const rings = [...zs, ...turns].sort((a, b) => a - b).map((z) => {
    let i = 0;
    while (i < K - 2 && keys[i + 1][0] < z) i++;
    return ring(i + Math.max(0, Math.min(1, (z - keys[i][0]) / (keys[i + 1][0] - keys[i][0]))));
  });
  const M = rings.length - 1;
  const [c0, c1, c2] = cols, H = c0 + c1 + c2 + 2, C = H * 2, eps = 0.016;
  const band = (h) => (h <= c0 ? 0 : h <= c0 + 1 + c1 ? 1 : 2);
  const point = ([z, cy, rx, rt, rb, lip], f, side) => {
    const co = Math.cos(f);
    let x = rx * Math.max(0, Math.sin(f)), y = (co >= 0 ? rt : rb) * co;
    if (co < 0 && lip > 0) {
      const t = (f - Math.PI / 2) / (Math.PI / 2), down = t < 0.55 ? Math.sin((Math.PI / 2) * (t / 0.55)) ** 0.8 : 1 - 0.32 * smooth(0.55, 1, t);
      x = mix(x, rx * Math.cos((Math.PI / 2) * t ** 1.6), lip); y = mix(y, -rb * down, lip);
    }
    return V(side * x * k, (cy + y) * k, z * k);
  };
  const pos = [], col = [], idx = [], c = new THREE.Color();
  for (const r of rings) {
    const [fa, fb0] = bands(r[0]), shut = fb0 > Math.PI - 0.06, fb = shut ? Math.PI - 0.05 : fb0, half = [];
    for (const [a, b, n] of [[0, fa - eps, c0], [fa + eps, fb - eps, c1], [fb + eps, Math.PI, c2]]) for (let i = 0; i <= n; i++) half.push(mix(a, b, i / n));
    for (let j = 0; j < C; j++) {
      const h = j <= H ? j : C - j, p = point(r, half[h], j <= H ? 1 : -1);
      pos.push(p.x, p.y, p.z);
      c.set(paint(shut && band(h) === 2 ? 1 : band(h), r[0])); col.push(c.r, c.g, c.b);
    }
  }
  for (let m = 0; m < M; m++) for (let j = 0; j < C; j++) {
    const a = m * C + j, b = a + C, e = m * C + ((j + 1) % C), d = e + C;
    idx.push(a, b, e, b, d, e);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const atZ = (z) => {
    let i = 1;
    while (i < rings.length - 1 && rings[i][0] < z) i++;
    const a = rings[i - 1], b = rings[i], t = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0] || 1)));
    return a.map((v, n) => mix(v, b[n], t));
  };
  const inside = ([, cy, rx, rt, rb], x, y) => (x / rx) ** 2 + ((y - cy) / (y >= cy ? rt : rb)) ** 2 <= 1;
  return {
    geo,
    surf: (z, f, side = 1) => point(atZ(z), f, side),
    // (Outward there, near enough: straight out from the middle of the ring.)
    out: (z, f, side = 1) => { const [, , rx, rt, rb] = atZ(z), co = Math.cos(f); return V((side * Math.sin(f)) / rx, co / (co >= 0 ? rt : rb), 0).normalize(); },
    // (And truly square to the skin, which matters at the back of the skull where it closes in.)
    norm: (z, f, side = 1) => {
      const e = 0.004, p = (zz, ff) => point(atZ(zz), ff, side), n = p(z + e, f).sub(p(z - e, f)).cross(p(z, f + e).sub(p(z, f - e))).normalize();
      return n.dot(p(z, f).sub(V(0, atZ(z)[1] * k, z * k))) < 0 ? n.negate() : n;
    },
    front: (x, y) => {
      let lo = keys[0][0], hi = keys[K - 1][0];
      if (!inside(atZ((lo + hi) / 2), x, y) && !rings.some((r) => inside(r, x, y))) return hi * k;
      // Walk back from the nose to the first ring that holds the point, then close in on where it comes through.
      let z1 = hi;
      for (let i = rings.length - 1; i >= 0; i--) if (inside(rings[i], x, y)) { lo = rings[i][0]; z1 = rings[Math.min(rings.length - 1, i + 1)][0]; break; }
      for (let n = 0; n < 12; n++) { const mid = (lo + z1) / 2; if (inside(atZ(mid), x, y)) lo = mid; else z1 = mid; }
      return lo * k;
    },
  };
}

// A fringe of fur as one ragged sheet: a row of pointed teeth sharing one unbroken edge, so the ink runs round the lot and
// never between one lick and the next. Each tooth: { p: the middle of its root, d: the way it grows and how far, n: the
// way the sheet faces there, c: its colour }. It's thick at the roots (which want burying in what it grows from) and
// drawn out to nothing at the tips; notch (0 .. 1) is how far back toward the roots the gaps between teeth are cut, and
// bow how far the sides of each point belly out, so they're leaves and not the teeth of a saw.
function fringe(teeth, { thick = 0.02, notch = 0.55, closed = false, bow = 0.2, ridge = 1 } = {}) {
  const n = teeth.length, pos = [], col = [], c = new THREE.Color();
  const face = teeth.map((t) => { const d = t.d.clone().normalize(); return t.n.clone().addScaledVector(d, -t.n.dot(d)).normalize(); });
  // The joins between teeth: at the roots (B), where the notch stops (W), and the way the sheet faces there (F).
  const B = [], W = [], F = [];
  for (let j = 0; j <= n; j++) {
    const a = closed ? (j + n - 1) % n : j - 1, b = closed ? j % n : j;
    if (a >= 0 && b < n) {
      B.push(teeth[a].p.clone().add(teeth[b].p).multiplyScalar(0.5));
      W.push(B[j].clone().addScaledVector(teeth[a].d.clone().add(teeth[b].d), 0.5 * (1 - notch)));
      F.push(face[a].clone().add(face[b]).normalize());
    } else {
      const e = a < 0 ? 0 : n - 1, o = a < 0 ? 1 : n - 2;
      B.push(teeth[e].p.clone().addScaledVector(teeth[e].p.clone().sub(teeth[o].p), 0.5));
      W.push(B[j].clone().addScaledVector(teeth[e].d, (1 - notch) * 0.4));
      F.push(face[e].clone());
    }
  }
  const lift = (p, f, k) => p.clone().addScaledVector(f, thick * k);
  teeth.forEach((t, i) => {
    const f = face[i], mid = t.p.clone().addScaledVector(t.d, 1 - notch * 0.85), tip = t.p.clone().add(t.d), core = t.p.clone().addScaledVector(t.d, 0.3);
    const Bl = lift(B[i], F[i], 1), bl = lift(B[i], F[i], -1), Br = lift(B[i + 1], F[i + 1], 1), br = lift(B[i + 1], F[i + 1], -1);
    const Wl = lift(W[i], F[i], 0.5), wl = lift(W[i], F[i], -0.5), Wr = lift(W[i + 1], F[i + 1], 0.5), wr = lift(W[i + 1], F[i + 1], -0.5);
    const R = lift(t.p, f, 1 + 0.12 * ridge), r = lift(t.p, f, -1), M = lift(mid, f, 0.5 + 0.22 * ridge), m = lift(mid, f, -0.6);
    // (Halfway up each side of the point, pushed out; and the middle of the point, which is its ridge.)
    const half = W[i + 1].distanceTo(W[i]) * 0.5 * bow, side = (w) => w.clone().lerp(tip, 0.5).addScaledVector(w.clone().sub(mid).normalize(), half);
    const el = side(W[i]), er = side(W[i + 1]), El = lift(el, f, 0.3), Er = lift(er, f, 0.3), eL = lift(el, f, -0.3), eR = lift(er, f, -0.3);
    const C = lift(mid.clone().lerp(tip, 0.5), f, 0.3 + 0.12 * ridge), cc = lift(mid.clone().lerp(tip, 0.5), f, -0.4);
    const tris = [[Bl, Wl, R], [Wl, M, R], [R, M, Br], [M, Wr, Br], [M, Wl, El], [M, El, C], [C, El, tip], [C, tip, Er], [M, C, Er], [M, Er, Wr], // on top
      [bl, r, wl], [wl, r, m], [r, br, m], [m, br, wr], [m, wl, eL], [m, eL, cc], [cc, eL, tip], [cc, tip, eR], [m, cc, eR], [m, eR, wr],        // underneath
      [Wl, wl, eL], [Wl, eL, El], [El, eL, tip], [Wr, Er, eR], [Wr, eR, wr], [Er, tip, eR],                                                      // the sides of the point
      [Bl, R, bl], [R, r, bl], [R, Br, r], [Br, br, r]];                                                                                         // across the roots
    if (!closed && i === 0) tris.push([Bl, bl, wl], [Bl, wl, Wl]);
    if (!closed && i === n - 1) tris.push([Br, Wr, wr], [Br, wr, br]);
    c.set(t.c);
    for (const [p0, p1, p2] of tris) {
      // (Wound to face outward, whichever way round it was written.)
      const out = p1.clone().sub(p0).cross(p2.clone().sub(p0)).dot(p0.clone().add(p1).add(p2).multiplyScalar(1 / 3).sub(core)) >= 0;
      for (const p of out ? [p0, p1, p2] : [p0, p2, p1]) { pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const merged = mergeVertices(g, 1e-5);
  merged.computeVertexNormals();
  return merged;
}

// Collects pieces for one moving part; `bare` pieces get no ink outline (glints, strings, linings).
class Kit {
  constructor() { this.lined = []; this.bare = []; }
  add(geo, color, m, bare = false) { (bare ? this.bare : this.lined).push(painted(geo, color, m)); return this; }
  addPainted(geo, bare = false) { (bare ? this.bare : this.lined).push(geo); return this; }
  build(width = 0.0026, origin = null) {
    const g = new THREE.Group();
    const all = [...this.lined, ...this.bare];
    if (!all.length) return g;
    const merged = mergeGeometries(all, false);
    if (origin) merged.translate(-origin.x, -origin.y, -origin.z);
    g.add(new THREE.Mesh(merged, mat()));
    if (this.lined.length) {
      const ol = mergeGeometries(this.lined.map(outlineGeometry), false);
      if (origin) ol.translate(-origin.x, -origin.y, -origin.z);
      g.add(new THREE.Mesh(ol, outlineMaterial(width)));
    }
    if (origin) g.position.copy(origin);
    return g;
  }
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Where everything on a creature sits, before any of it is built.
export function frameOf(speciesId) {
  // (tu, hs: the scale of the trunk's own length, and of the head and everything on it.)
  const L = LOOKS[speciesId], s = L.scale, wd = L.wide, tu = s * L.torso, hs = s * L.head;
  const footH = 0.055 * s, thigh = 0.168 * s * L.leg, shin = thigh;
  const hipY = footH + 0.325 * s * L.leg;
  const bodyH = 0.56 * tu, top = hipY + bodyH * 0.86;
  const bw = 0.25 * wd * s, bd = 0.21 * wd * s;
  const hrx = 0.29 * hs * L.headW, hry = 0.25 * hs, hrz = 0.26 * hs;
  const neckY = top + 0.02 * s, hy = top + hry * L.neck, hz = L.fwd * s;
  // The badger's arms reach further and sit further forward, so both paws can meet on the maul in front of that chest.
  const two = L.weapon === 'maul';
  const armLen = 0.27 * s * L.arm, paw = armLen + 0.02 * s;
  return { L, s, tu, hs, wd, footH, thigh, shin, hipY, bodyH, top, bw, bd, hrx, hry, hrz, neckY, hy, hz, armLen, paw, hipX: 0.118 * wd * s,
    shX: bw * L.chest[0], shY: top - 0.05 * s, shZ: two ? 0.093 * s : 0.005, height: hy + hry + L.earLen * 0.005 * s, chestY: hipY + 0.2 * tu };
}
const mix = (a, b, t) => a + (b - a) * t;

// Something standing on its base at a point, leaning the way given.
function toward(x, y, z, dx, dy, dz, sx = 1, sy = sx, sz = sx, spin = 0) {
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(dx, dy, dz).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), spin));
  return new THREE.Matrix4().compose(V(x, y, z), q, V(sx, sy, sz));
}
// The same, its flat side turned to face along `n` (the surface it grows from), so it lies against that.
function flatTuft(p, d, n, sx, sy, sz) {
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()), v = n.clone().applyQuaternion(q.clone().invert());
  return new THREE.Matrix4().compose(p, q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(v.x, v.z))), V(sx, sy, sz));
}
// A tuft of fur: a soft, flattened, pointed lick, its root at the origin and its tip at +Y.
const TUFT = () => LATHE([[0.001, -0.12], [0.62, -0.05], [0.92, 0.14], [0.86, 0.36], [0.58, 0.64], [0.26, 0.88], [0.001, 1]], N(9));

// Coarser shapes on Fast graphics.
const N = (n) => (DETAIL ? n : Math.max(5, Math.round(n * 0.52)));

const earLining = (L) => (L.id === 'fox' ? mixHex(L.fur, '#f7c79c', 0.6) : L.inner);
// A pointed ear: broad and cupped, with the lining painted into the hollow in front.
const EAR = { long: [[0.4, 0], [0.62, 0.1], [0.86, 0.34], [1, 0.6], [0.95, 0.8], [0.7, 0.94], [0.32, 0.995], [0.001, 1]],
  point: [[0.72, 0], [0.98, 0.1], [1, 0.24], [0.84, 0.5], [0.56, 0.76], [0.24, 0.94], [0.001, 1]] };
// The hollow of an ear: a sheet in the lining's colour lying just inside the cup, pointed at the top, so its edge is drawn clean.
function earHollow(long, color) {
  const pts = EAR[long ? 'long' : 'point'], wide = (y) => along(pts.map(([r, h]) => [h, r]), y);
  const nx = 6, ny = N(12), y0 = 0.07, y1 = long ? 0.9 : 0.82, k = long ? 0.58 : 0.62, pos = [], col = [], idx = [], c = new THREE.Color(color);
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const v = j / ny, y = mix(y0, y1, v), w = wide(y), x = ((i / nx) * 2 - 1) * k * w * Math.min(1, (1.02 - v) / 0.3) ** 0.6 * Math.min(1, (v + 0.25) / 0.45);
    pos.push(x, y, Math.sqrt(Math.max(0, w * w - x * x)) * (0.28 + 0.75 * x * x) + 0.03); col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1; idx.push(a, b, d, b, d + 1, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function earGeometry(L, long) {
  const pts = EAR[long ? 'long' : 'point'];
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), N(34)), wide = (y) => along(pts.map(([r, h]) => [h, r]), y);
  const p = g.getAttribute('position');
  // Cupped: the middle of the front pushed in.
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (z > 0) p.setZ(i, z * (0.28 + 0.75 * x * x)); else p.setZ(i, z * 0.9); p.setX(i, x * (1 + (y < 0.1 ? 0 : 0))); }
  g.computeVertexNormals();
  const tipY = long ? 0.86 : 0.7;
  // (A fox's: the hollow a paler red, and dark all up the back and round the edge. A wolf's: dark behind.)
  const fx = L.id === 'fox', hollow = earLining(L);
  return paintBy(g, (x, y, z) => (z > 0.02 && Math.abs(x) < 0.4 * wide(y) && y > 0.07 && y < (long ? 0.9 : 0.8) ? hollow : fx && y > 0.1 && (z < 0 || y > 0.2 || y > tipY) ? L.dark : L.id === 'wolf' && z < 0 && y > 0.12 ? L.dark : L.fur));
}

export function buildCreature3D(speciesId, teamId, fine = DETAIL) {
  const was = DETAIL; DETAIL = fine;
  try { return buildIt(speciesId, teamId); } finally { DETAIL = was; }
}
function buildIt(speciesId, teamId) {
  const F = frameOf(speciesId), T = TEAMS[teamId], L = { id: speciesId, ...F.L };
  const { s, tu, hs, wd, footH, thigh, shin, hipY, bodyH, top, bw, bd, hrx, hry, hrz, neckY, hy, hz, armLen, paw, hipX, shX, shY, shZ, chestY, height } = F;
  const torsoY = hipY - 0.1 * tu;
  const rig = new Rig();
  // ---------------- bones ----------------
  rig.bone('hips', V(0, hipY, 0)).bone('chest', V(0, chestY, 0)).bone('head', V(0, neckY, 0));
  const jawY = hy - hry * 0.42, jawZ = hrz * 0.5, eyeY = hy + ({ mole: -0.012, beaver: 0.032 }[L.id] ?? 0.02) * hs;
  rig.bone('jaw', V(0, jawY, jawZ + hz), 'head').bone('eyes', V(0, eyeY, hz), 'head').bone('browR', V(-hrx * 0.38, eyeY + 0.07 * hs, hrz * 0.8 + hz), 'head').bone('browL', V(hrx * 0.38, eyeY + 0.07 * hs, hrz * 0.8 + hz), 'head');
  for (const [n, sg] of [['R', -1], ['L', 1]]) {
    rig.bone('arm' + n, V(sg * shX, shY, shZ)).bone('fore' + n, V(sg * shX, shY - paw * 0.5, shZ)).bone('hand' + n, V(sg * shX, shY - paw, shZ)).bone('wpn' + n, V(sg * shX, shY - paw, shZ), 'hand' + n);
    rig.bone('thigh' + n, V(sg * hipX, hipY, 0)).bone('shin' + n, V(sg * hipX, footH + shin, 0.0)).bone('foot' + n, V(sg * hipX, footH, 0));
  }
  // What keeps the light off what: the head over the chest, the body over the legs and the insides of the arms.
  rig.shadeFrom(0, hy, hz, hry * 1.05, 0.62).shadeFrom(0, hipY + 0.12 * tu, 0, bw * 0.95, 0.55).shadeFrom(0, hipY + 0.32 * tu, 0, bw * 0.72, 0.4);

  // Its build. The trunk is drawn out or in by how high up it is (belly to chest), across and through, front and back
  // apart; whatever is worn on the trunk (`worn`) goes with it. The head, and all that's on it, is carried forward.
  const girth = (y, z) => {
    const t = smooth(0.26, 0.72, (y - torsoY) / bodyH), f = smooth(-bd * 0.6, bd * 0.6, z);
    return [mix(L.belly[0], L.chest[0], t), mix(mix(L.belly[2], L.chest[2], t), mix(L.belly[1], L.chest[1], t), f)];
  };
  const worn = new Set(['chest', 'hips', 'pack']), onHead = new Set(), put = rig.addPainted.bind(rig);
  rig.addPainted = (geo, skin, bare) => {
    if (worn.has(skin)) { const p = geo.getAttribute('position'); for (let i = 0; i < p.count; i++) { const [kx, kz] = girth(p.getY(i), p.getZ(i)); p.setXYZ(i, p.getX(i) * kx, p.getY(i), p.getZ(i) * kz); } }
    else if (hz && (onHead.has(skin) || (typeof skin === 'string' && /^(head|jaw|eyes|brow|ear)/.test(skin)))) geo.translate(0, 0, hz);
    return put(geo, skin, bare);
  };

  const inChest = (y) => smooth(hipY + 0.05 * tu, hipY + 0.32 * tu, y);
  // Cloth below the hips goes a little with the legs.
  const trunk = (p) => {
    const c = inChest(p.y), low = smooth(hipY + 0.02 * s, torsoY + 0.02 * s, p.y) * 0.42, side = smooth(-bw * 0.7, bw * 0.7, p.x);
    return [['chest', c], ['hips', (1 - c) * (1 - low)], ['thighL', (1 - c) * low * side], ['thighR', (1 - c) * low * (1 - side)]];
  };
  worn.add(trunk);
  // ---------------- body ----------------
  const tm = trs(0, torsoY, 0, 0, 0, 0, bw, bodyH, bd);
  // Torso: a pear, chest narrower than belly. (Mostly under the tunic.)
  const seat = L.id === 'mole' ? darken(L.fur, 0.1) : darken(L.dark, 0.05);
  rig.addPainted(paintBy(LATHE([[0, 0.06], [0.5, 0.075], [0.78, 0.13], [0.94, 0.22], [1, 0.36], [0.9, 0.62], [0.68, 0.84], [0.42, 0.98], [0, 1.02]], N(20)), (x, y) => (y < 0.3 ? seat : L.fur), tm), trunk);
  // Tunic in team colours: hugs the torso, a short flared hem so the legs show; lined inside.
  const drop = { badger: 0.035, mole: 0.073, beaver: 0.055, wolf: 0.045, fox: 0.02 }[L.id] || 0, flare = { badger: 0.06, mole: 0.03, beaver: 0.045, wolf: 0.1, fox: 0.27, hare: 0.13 }[L.id];
  const tunicPts = [[1.16 + flare, 0.03 - drop], [1.12 + flare * 0.4, 0.1 - drop * 0.3], [1.06, 0.2], [1.055, 0.28], [1.06, 0.38], [1.02, 0.5], [0.95, 0.62], [0.87, 0.73], [0.77, 0.83], [0.6, 0.91]];
  rig.add(LATHE(tunicPts, N(28)), T.main, tm, trunk);
  rig.add(flipped(LATHE(tunicPts.slice(0, 4).map(([r, y]) => [r * 0.97, y]), N(28))), T.dark, tm, trunk, true);
  const ring = (r, th, y, color, bare = false) => rig.add(TOR(r, th, Math.PI * 2, N(28)), color, trs(0, y, 0, Math.PI / 2, 0, 0, bw, bd, 1), trunk, bare);
  ring(1.15 + flare, 0.031 * s, torsoY + bodyH * (0.035 - drop), T.trim);
  // Seams down the front and back in a darker thread: cloth that was cut and sewn, so the colour isn't one flat egg.
  const prof = (y) => { const u = (y - torsoY) / bodyH; for (let i = 1; i < tunicPts.length; i++) if (u <= tunicPts[i][1]) { const [r0, a] = tunicPts[i - 1], [r1, b] = tunicPts[i]; return r0 + (r1 - r0) * Math.max(0, (u - a) / (b - a)); } return 0.6; };
  for (const z of [1, -1]) for (const e of [-1, 1]) {
    const pw = 0.5, sw = 0.045, y0 = torsoY + bodyH * (0.035 - drop) + 0.05, y1 = top - 0.13 * s;
    const g = new THREE.CylinderGeometry(1, 1, y1 - y0, 1, 8, true, (z > 0 ? 0 : Math.PI) + (e * pw) / 2 - sw / 2, sw);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) + (y0 + y1) / 2, k = prof(y) * 1.03 + 0.012; p.setXYZ(i, p.getX(i) * k * bw, y, p.getZ(i) * k * bd); }
    g.computeVertexNormals();
    rig.add(g, darken(T.main, 0.28), null, trunk, true);
  }
  // The hem: a broad band in the trim, with a row of darker points worked into it.
  rig.add(LATHE([[0.012, 0.02], [0.026, 0.04], [0.017, 0.066], [-0.002, 0.072]].map(([o, y]) => [prof(torsoY + (y - drop) * bodyH) + o, y - drop]), N(28)), T.trim, tm, trunk);
  if (DETAIL) {
    // Embroidery round the skirt above it: a zigzag in the trim's thread.
    const n = 26, at = (i) => { const a = (i / n) * Math.PI * 2, y = torsoY + bodyH * ((i % 2 ? 0.15 : 0.105) - drop), r = prof(y) * 1.012 + 0.004; return V(Math.sin(a) * bw * r, y, Math.cos(a) * bd * r); };
    for (let i = 0; i < n; i++) {
      const a = at(i), b = at(i + 1), d = b.clone().sub(a);
      rig.add(BOX(1, 1, 1), darken(T.trim, 0.12), new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), d.clone().normalize()), V(d.length() * 1.06, 0.007 * s, 0.004 * s)), trunk, true);
    }
  }
  // Belt with a buckle, a pouch and a hanging end.
  const beltY = hipY + ({ mole: 0.005, beaver: 0.03, badger: 0.04, wolf: 0.03, fox: 0.03 }[L.id] ?? 0.05) * s, rb = Math.max(1.075, prof(beltY - 0.02 * s) + 0.012), bk = rb / 1.075;
  ring(rb, 0.047 * s, beltY, MAT.leather);
  rig.add(BOX(0.095 * s, 0.085 * s, 0.03 * s), MAT.brass, trs(0, beltY, bd * 1.1 * bk), trunk);
  rig.add(BOX(0.05 * s, 0.045 * s, 0.034 * s), MAT.leather, trs(0, beltY, bd * 1.105 * bk), trunk, true);
  rig.add(BOX(0.09 * s, 0.1 * s, 0.05 * s), darken(MAT.leather, 0.18), trs(-bw * 0.78 * bk, beltY - 0.055 * s, bd * 0.86 * bk, 0.1, -0.74, 0), trunk);
  rig.add(BOX(0.098 * s, 0.036 * s, 0.056 * s), MAT.leather, trs(-bw * 0.785 * bk, beltY - 0.02 * s, bd * 0.865 * bk, 0.1, -0.74, 0), trunk);
  if (L.id === 'beaver') {
    // A deep satchel at the left hip, lying out along the skirt and hanging just below it, with a flap and a brass stud.
    // (The bag is a pouch, not a box: fullest a third of the way up, drawn in at the mouth and rounded under.)
    const sat = trs(bw * 1.27 * bk, beltY - 0.105 * s, bd * 0.2, 0, 0, 0.16).multiply(trs(0, 0, 0, 0, Math.PI / 2 - 0.3, 0)), part = (...a) => sat.clone().multiply(trs(...a));
    const bag = new THREE.BoxGeometry(0.19 * s, 0.27 * s, 0.09 * s, 1, 3, 1), bp = bag.getAttribute('position');
    for (let i = 0; i < bp.count; i++) { const v = bp.getY(i) / (0.27 * s) + 0.5, [kx, kz] = v < 0.1 ? [0.84, 0.72] : v < 0.5 ? [1, 1.05] : v < 0.9 ? [0.9, 0.95] : [0.76, 0.78]; bp.setX(i, bp.getX(i) * kx); bp.setZ(i, bp.getZ(i) * kz); }
    bag.computeVertexNormals();
    rig.add(bag, mixHex(MAT.leather, MAT.wood, 0.4), sat, trunk);
    rig.add(BOX(0.172 * s, 0.11 * s, 0.092 * s), MAT.leather, part(0, 0.084 * s, 0), trunk);
    rig.add(BOX(0.174 * s, 0.012 * s, 0.094 * s), darken(MAT.leather, 0.3), part(0, 0.027 * s, 0), trunk, true);
    rig.add(SPH(8, 6), MAT.brass, part(0, 0.048 * s, 0.048 * s, 0, 0, 0, 0.017 * s), trunk, true);
  }
  // Team emblem on the chest: an oak leaf or a bluebell.
  const ey = hipY + bodyH * 0.47, ez = bd * 1.06;
  if (T.emblem === 'leaf') {
    for (const [dx, dy, r, sx, sy] of [[0, 0, 0, 0.04, 0.085], [-0.04, 0.005, 0.75, 0.03, 0.055], [0.04, 0.005, -0.75, 0.03, 0.055]]) rig.add(SPH(10, 8), T.trim, trs(dx * s, ey + dy * s, ez - Math.abs(dx) * 0.35 * s, 0, 0, r, sx * s, sy * s, 0.018 * s), trunk);
    rig.add(BOX(0.009 * s, 0.17 * s, 0.01 * s), T.dark, trs(0, ey - 0.01 * s, ez + 0.016 * s), trunk, true);
  } else {
    rig.add(LATHE([[0.001, -0.04], [0.05, -0.05], [0.066, -0.055], [0.046, -0.03], [0.044, 0.02], [0.03, 0.055], [0.001, 0.06]], N(14)), T.trim, trs(0, ey, ez - 0.005 * s, 0, 0, 0, s, s, s * 0.42), trunk);
    rig.add(CYL(0.008 * s, 0.008 * s, 0.07 * s, 5), T.trim, trs(0.018 * s, ey + 0.075 * s, ez - 0.01 * s, 0, 0, -0.5), trunk);
    for (const x of [-0.03, 0, 0.03]) rig.add(SPH(6, 4), T.trim, trs(x * s, ey - 0.058 * s, ez + 0.004 * s, 0, 0, 0, 0.012 * s), trunk, true);
  }
  // Fur spilling over the collar, in fringes round the neck (see fringe). Each: the arc it covers (round from the front),
  // the length of each tooth, its colour or colours, how far out from the neck it's rooted and how high, and how much it
  // flares as it hangs. A full pale bib on the wolf and the fox, with a mane behind; a dark shaggy mantle right round the
  // badger; a little fluff on the hare and the beaver.
  const neckFur = ({ arc: [a0, a1], len, col, r = 0.72, up = 0.035, flare = 0.6, thick = 0.03, notch = 0.55 }) => {
    const n = len.length;
    rig.addPainted(fringe(len.map((l, i) => {
      const a = mix(a0, a1, n > 1 ? i / (n - 1) : 0.5), o = V(Math.sin(a), 0, Math.cos(a));
      return { p: V(o.x * bw * r, top + up * s, o.z * bd * r * 1.06), d: V(o.x * flare, -1, o.z * flare).normalize().multiplyScalar(l * s), n: o, c: Array.isArray(col) ? col[i] : col };
    }), { thick: thick * s, notch }), 'chest');
  };
  const dk = darken(L.fur, 0.3);
  ({
    wolf: [{ arc: [-1.3, 1.3], len: [0.12, 0.17, 0.21, 0.24, 0.21, 0.17, 0.12], col: L.light, notch: 0.48 }, { arc: [-1.1, 1.1], len: [0.09, 0.12, 0.14, 0.14, 0.12, 0.09], col: L.light, r: 0.8, up: 0.05, notch: 0.5, thick: 0.026 }, { arc: [1.75, 4.53], len: [0.11, 0.13, 0.14, 0.15, 0.14, 0.13, 0.11], col: [L.fur, L.dark, L.fur, L.dark, L.fur, L.dark, L.fur], up: 0.05, flare: 0.9 }],
    fox: [{ arc: [-1.3, 1.3], len: [0.09, 0.12, 0.14, 0.15, 0.14, 0.12, 0.09], col: L.light, notch: 0.46 }, { arc: [-1.1, 1.1], len: [0.07, 0.09, 0.1, 0.1, 0.09, 0.07], col: L.light, r: 0.8, up: 0.05, notch: 0.5, thick: 0.026 }, { arc: [1.8, 4.48], len: [0.08, 0.1, 0.1, 0.1, 0.08], col: L.fur, up: 0.04, flare: 0.9 }],
    badger: [{ arc: [-1.2, 1.2], len: [0.1, 0.13, 0.15, 0.13, 0.1], col: [L.dark, dk, L.dark, dk, L.dark] }, { arc: [1.2, 5.08], len: [0.16, 0.19, 0.21, 0.22, 0.23, 0.22, 0.21, 0.19, 0.16], col: [dk, L.dark, dk, L.dark, dk, L.dark, dk, L.dark, dk], r: 0.84, up: 0.05, flare: 0.8, thick: 0.04 }],
    hare: [{ arc: [-0.95, 0.95], len: [0.08, 0.11, 0.13, 0.11, 0.08], col: L.light }],
    beaver: [{ arc: [-0.95, 0.95], len: [0.07, 0.09, 0.1, 0.09, 0.07], col: L.light }],
  }[L.id] || []).forEach(neckFur);
  // Collar: a rolled scarf in the trim colour (the hare's has trailing ends, on the cape's bones so they fly).
  rig.add(TOR(1, 0.085, Math.PI * 2, N(22)), T.trim, trs(0, top - 0.01 * s, -0.005, Math.PI / 2, 0, 0, bw * 0.66, bd * 0.74, 0.9), 'chest');

  // Cape: an open curved sheet across the back on three bones, lined in a darker shade, with a ragged hem.
  const capeLen = (top - (hipY - 0.13 * s)) * (L.id === 'hare' ? 0.66 : 1);
  const capeTop = V(0, top + 0.015 * s, -bd * 0.5);
  const CB = ['cape0', 'cape1', 'cape2'];
  CB.forEach((n, i) => rig.bone(n, V(0, capeTop.y - (capeLen * i) / 3, capeTop.z - bd * 0.2 * i), i ? CB[i - 1] : 'chest'));
  const onCape = (p) => {
    const u = Math.max(0, Math.min(2.999, ((capeTop.y - p.y) / capeLen) * 3 - 0.35)), i = Math.max(0, Math.floor(u)), f = smooth(0, 1, u - i);
    const tie = smooth(0.14, 0.0, (capeTop.y - p.y) / capeLen);
    return [['chest', tie], [CB[Math.min(2, i)], (1 - tie) * (1 - f)], [CB[Math.min(2, i + 1)], (1 - tie) * f]];
  };
  worn.add(onCape);
  if (L.id !== 'mole') {
    const cm = trs(0, top - capeLen / 2 + 0.02 * s, -0.015, 0, 0, 0, 1, 1, (bd / bw) * 1.12);
    // Weave a pointed border into the cloth itself so it follows every fold, even at a distance.
    const rows = DETAIL ? [0, 0.14, 0.28, 0.42, 0.56, 0.67, 0.74, 0.76, 0.8, 0.82, 0.9, 0.92, 0.96, 1]
      : [0, 0.25, 0.5, 0.69, 0.75, 0.81, 0.88, 1];
    const sheet = (k) => {
      const cols = DETAIL ? 24 : 12;
      const g = new THREE.CylinderGeometry(1, 1, 1, cols, rows.length - 1, true, Math.PI - 1.42, 2.84);
      const p = g.getAttribute('position'), colors = [], dye = new THREE.Color();
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getX(i), -p.getZ(i)), u = rows[Math.floor(i / (cols + 1))];
        const pleat = Math.cos(a * 9), point = Math.abs(Math.cos(a * 4.42));
        const v = u + (point - 0.5) * 0.11 * smooth(0.45, 0.7, u) * smooth(1, 0.82, u);
        const radius = bw * k * (0.84 + 0.66 * v) * (1 + pleat * 0.055 * v);
        const hem = smooth(0.85, 1, u) * (Math.sin(a * 11 + 1) + Math.sin(a * 5)) * 0.015 * s;
        p.setXYZ(i, p.getX(i) * radius, (0.5 - v) * capeLen + hem, p.getZ(i) * radius);
        if (k === 1) {
          const gold = DETAIL ? (u === 0.76 || u === 0.8 || u === 0.92) : u === 0.81;
          dye.set(gold ? T.trim : u >= 0.74 ? T.dark : T.main);
          dye.multiplyScalar((0.8 + 0.2 * pleat) * (0.68 + 0.32 * smooth(0, 0.46, u)));
          colors.push(dye.r, dye.g, dye.b);
        }
      }
      if (colors.length) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      g.computeVertexNormals();
      return g;
    };
    rig.addPainted(sheet(1).applyMatrix4(cm), onCape);
    rig.add(flipped(sheet(0.975)), darken(T.dark, 0.1), cm, onCape, true);
    for (const sg of [-1, 1]) rig.add(SPH(N(10), N(8)), MAT.brass, trs(sg * bw * 0.52, top - 0.045 * s, bd * 0.5, 0, 0, 0, 0.032 * s), 'chest');
    rig.add(TOR(1, 0.04, Math.PI, N(14)), MAT.brass, trs(0, top - 0.045 * s, bd * 0.48, Math.PI / 2 + 1.15, 0, 0, bw * 0.5, 0.11 * s, 0.35), 'chest', true);
  }
  if (L.id === 'hare') for (const [x, l, r] of [[0.07, 0.2, 0.25], [0.13, 0.16, 0.5]]) rig.add(CAP(0.034 * s, l * s), T.trim, trs(x * s, top - 0.11 * s, -bd * 1.06, 0.35, 0, r), onCape);

  // ---------------- gear ----------------
  if (L.id === 'wolf' || L.id === 'badger') {
    const k = L.id === 'badger' ? 1.3 : 1.12, lo = L.id === 'badger' ? 0 : 0.03;
    for (const sg of [-1, 1]) {
      // Shoulder plates: two lames and a rim, riding on the upper arm.
      const on = (p) => [['chest', 0.6], [sg < 0 ? 'armR' : 'armL', 0.4]];
      for (const [i, c] of [[0, '#8d969b'], [1, '#7c868c']]) rig.add(new THREE.SphereGeometry(1, N(16), N(8), 0, Math.PI * 2, 0, Math.PI * 0.52), c, trs(sg * (shX + (0.005 - i * -0.045) * s), top - (0.02 + lo + i * 0.045) * s, shZ * 0.6, 0, 0, sg * (-0.45 - i * 0.35), (0.12 - i * 0.008) * s * k, 0.082 * s * k, 0.128 * s * k), on);
      rig.add(TOR(1, 0.11, Math.PI * 2, N(20)), MAT.brass, trs(sg * (shX + 0.05 * s), top - (0.066 + lo) * s, shZ * 0.6, 0, 0, sg * -0.8).multiply(trs(0, 0, 0, Math.PI / 2, 0, 0, 0.114 * s * k, 0.13 * s * k, 0.1 * s)), on);
      
    }
  }
  if (L.id === 'beaver') rig.add(TOR(1, 0.16, Math.PI * 2, N(22)), darken(T.main, 0.14), trs(0, top - 0.012 * s, -bd * 0.06, Math.PI / 2, 0, 0, bw * 0.8, bd * 0.88, 0.3 * s), 'chest'); // a cowl round the shoulders
  if (L.id === 'fox') {
    // A hood, thrown back.
    rig.add(SPH(N(16), N(12)), T.dark, trs(0, top + 0.02 * s, -bd * 0.82, 0.5, 0, 0, bw * 0.72, 0.1 * s, 0.12 * s), 'chest');
    rig.add(TOR(1, 0.1, Math.PI * 1.1, N(18)), T.main, trs(0, top + 0.045 * s, -bd * 0.6, Math.PI / 2 + 0.25, 0, Math.PI * 0.95, bw * 0.68, 0.14 * s, 0.35), 'chest');
    // Quiver strap across the chest.
    const strap = TOR(1, 0.045, Math.PI * 2, N(30));
    rig.add(strap, MAT.leather, trs(0, hipY + 0.3 * tu, 0, Math.PI / 2, 0.72, 0, bw * 1.12, bd * 1.12, 0.6), trunk);
  }
  if (L.id === 'hare') {
    // A bandolier of little pouches.
    rig.add(TOR(1, 0.05, Math.PI * 2, N(30)), MAT.leather, trs(0, hipY + 0.27 * tu, 0, Math.PI / 2, -0.7, 0, bw * 1.1, bd * 1.1, 0.6), trunk);
    for (const a of [-0.45, 0.05, 0.5]) rig.add(BOX(0.06 * s, 0.07 * s, 0.035 * s), darken(MAT.leather, 0.15), trs(Math.sin(a) * bw * 0.95, hipY + (0.27 + a * 0.2) * tu, Math.cos(a) * bd * 1.12, 0, a, 0.5), trunk);
  }
  // Short tails stay on the hips; bushy ones have bones of their own.
  if (L.tail === 'puff') {
    // A hare's scut: a ball of white fluff with licks standing off it.
    const cy = hipY + 0.03 * s, cz = -bd * 1.2;
    rig.add(SPH(N(12), N(10)), L.light, trs(0, cy, cz, 0, 0, 0, 0.1 * s, 0.095 * s, 0.09 * s), 'hips');
    for (const [a, e] of [[-1.1, 0.5], [0, 1.0], [1.1, 0.5], [-0.7, -0.25], [0.7, -0.25], [0, 0.2]]) { const dx = Math.sin(a) * Math.cos(e), dy = Math.sin(e), dz = -Math.cos(a) * Math.cos(e); rig.add(TUFT(), L.light, toward(dx * 0.055 * s, cy + dy * 0.055 * s, cz + dz * 0.05 * s, dx, dy, dz, 0.042 * s, 0.095 * s, 0.032 * s), 'hips'); }
  } else if (L.tail === 'stub') {
    // A badger's: short, thick and shaggy, pale at the end.
    rig.addPainted(taperTube([V(0, hipY, -bd * 0.9), V(0, hipY - 0.04 * s, -bd * 1.15), V(0, hipY - 0.1 * s, -bd * 1.3)], (t) => 0.078 * s * (1 - t * 0.55), (t) => (t > 0.55 ? darken(L.light, 0.12) : L.fur), 6, N(9)), 'hips');
    for (const [x, c] of [[-0.6, L.fur], [0, darken(L.light, 0.12)], [0.6, L.fur]]) rig.add(TUFT(), c, toward(x * 0.04 * s, hipY - 0.07 * s, -bd * 1.22, x * 0.6, -0.6, -1, 0.045 * s, 0.08 * s, 0.032 * s), 'hips');
  }
  else if (L.tail === 'tiny') rig.addPainted(taperTube([V(0, hipY - 0.02, -bd * 0.95), V(0.02, hipY - 0.08 * s, -bd * 1.25), V(0.06, hipY - 0.1 * s, -bd * 1.5)], (t) => 0.02 * s * (1 - t * 0.6), () => L.inner, 6, 6), 'hips');
  if (L.weapon === 'bow') {
    rig.bone('pack', V(0.06 * s, top - 0.04 * s, -bd * 1.25), 'chest');
    const m = trs(0.05 * s, top - 0.2 * s, -bd * 1.42, 0.12, 0, -0.5);
    rig.add(CYL(0.066 * s, 0.052 * s, 0.4 * s, N(14)), MAT.leather, m, 'pack');
    for (const y of [0.19, -0.02, -0.17]) rig.add(TOR(0.066 * s - (0.19 - y) * 0.035 * s, 0.012 * s, Math.PI * 2, N(14)), MAT.brass, m.clone().multiply(trs(0, y * s, 0, Math.PI / 2, 0, 0)), 'pack');
    for (const k of [-1.5, -0.5, 0.5, 1.5]) { rig.add(CYL(0.008 * s, 0.008 * s, 0.14 * s, 5), '#dcb987', m.clone().multiply(trs(k * 0.026 * s, 0.24 * s, (k % 2) * 0.016 * s)), 'pack', true); rig.add(BOX(0.012 * s, 0.1 * s, 0.05 * s), Math.abs(k) < 1 ? T.trim : '#ece3cc', m.clone().multiply(trs(k * 0.028 * s, 0.31 * s, (k % 2) * 0.018 * s, 0, 0.6 * k, 0)), 'pack'); }
  }
  if (L.weapon === 'pick') {
    rig.bone('pack', V(0, top + 0.02 * s, -bd * 0.9), 'chest');
    const kz = -bd * 1.05 - 0.085 * s;
    rig.add(LATHE([[0, -0.165], [0.125, -0.16], [0.152, -0.06], [0.157, 0], [0.152, 0.06], [0.125, 0.16], [0, 0.165]], N(18)), MAT.wood, trs(0, top - 0.06 * s, kz, 0, 0, 0, s), 'pack');
    for (const f of [-0.1, 0.1]) rig.add(TOR(0.15 * s, 0.013, Math.PI * 2, N(18)), MAT.steelDark, trs(0, top - 0.06 * s + f * s, kz, Math.PI / 2, 0, 0), 'pack');
    rig.add(CYL(0.008, 0.008, 0.13, 5), MAT.rope, trs(0.03, top + 0.15 * s, kz, 0.2, 0, 0.3), 'pack');
    rig.add(BOX(0.12 * s, 0.012 * s, 0.05 * s), MAT.leather, trs(0, top - 0.06 * s, kz - 0.16 * s), 'pack', true);
    for (const sg of [-1, 1]) rig.add(BOX(0.045 * s, 0.36 * s, 0.022 * s), MAT.leather, trs(sg * bw * 0.46, hipY + 0.28 * tu, bd * 0.84, -0.4, 0, sg * 0.16), trunk);
    for (const sg of [-1, 1]) rig.add(SPH(8, 6), MAT.brass, trs(sg * bw * 0.5, hipY + 0.13 * tu, bd * 1.0, 0, 0, 0, 0.024 * s), trunk, true);
  }

  if (L.weapon === 'crossbow') {
    // Spare bundles of sticks on the back, roped together, on a bone of their own so they bounce.
    rig.bone('pack', V(0, top - 0.04 * s, -bd * 1.2), 'chest');
    const m = trs(0, top - 0.17 * s, -bd * 1.32, 0.16, 0, 0);
    for (const [x, z, r] of [[-0.06, 0, 0.12], [0.06, 0, -0.1], [0, -0.05, 0.02]]) rig.addPainted(stickBundle(0.42 * s, 0.05 * s, 9, Math.round(x * 100) + 7).applyMatrix4(m.clone().multiply(trs(x * s, 0, z * s, 0, r, 0))), 'pack');
    for (const y of [-0.12, 0.1]) rig.add(TOR(0.13 * s, 0.012 * s, Math.PI * 2, N(16)), MAT.rope, m.clone().multiply(trs(0, y * s, -0.02 * s, Math.PI / 2, 0, 0, 1, 0.62, 1)), 'pack', true);
    // Straps over the shoulders.
    for (const sg of [-1, 1]) rig.add(BOX(0.045 * s, 0.36 * s, 0.022 * s), MAT.leather, trs(sg * bw * 0.48, hipY + 0.28 * tu, bd * 0.86, -0.4, 0, sg * 0.14), trunk);
  }
  if (L.tail === 'paddle') {
    // A beaver's tail: broad, flat and leathery, trailing down behind toward the ground, on four bones.
    const base = V(0, hipY - 0.02 * s, -bd * 0.8);
    const pts = [base, V(0, hipY - 0.17 * s, -bd - 0.07 * s), V(0, hipY - 0.27 * s, -bd - 0.24 * s), V(0, hipY - 0.29 * s, -bd - 0.46 * s)];
    const TB = ['tail0', 'tail1', 'tail2', 'tail3'], curve = new THREE.CatmullRomCurve3(pts);
    TB.forEach((n, i) => rig.bone(n, curve.getPointAt(i / 4), i ? TB[i - 1] : 'hips'));
    const z0 = base.z, z1 = pts[3].z;
    const onTail = (p) => { const u = Math.max(0, Math.min(2.999, ((p.z - z0) / (z1 - z0)) * 4 - 0.5)), j = Math.floor(u), f = smooth(0, 1, u - j); return [[TB[j], 1 - f], [TB[Math.min(3, j + 1)], f]]; };
    // Round in the fur at the root; a wide, flat, rounded blade beyond.
    rig.addPainted(taperTube(pts.slice(0, 3), (t) => (0.077 - t * 0.055) * s, (t) => t < 0.5 ? L.fur : '#4e3b30', 10, N(12)), onTail);
    const blade = new THREE.SphereGeometry(1, N(44), N(22));
    const bp = blade.getAttribute('position');
    for (let i = 0; i < bp.count; i++) { const z = bp.getZ(i); bp.setX(i, bp.getX(i) * (1 - Math.max(0, -z) * 0.35)); }
    blade.computeVertexNormals();
    const mid = curve.getPointAt(0.74), dir = curve.getTangentAt(0.74);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), dir.clone().multiplyScalar(-1));
    const bm = new THREE.Matrix4().compose(mid, q, V(0.17 * s, 0.034 * s, 0.28 * s));
    // (Scaled in a criss-cross, darker in the grooves.)
    const scale = (x, y, z) => { const g = Math.min(Math.abs(Math.sin((x * 0.6 + z) * 9)), Math.abs(Math.sin((x * 0.6 - z) * 9))); return g < 0.2 && z < 0.72 ? '#3f2f26' : y > 0.2 ? '#6a5242' : '#4e3b30'; };
    rig.addPainted(paintBy(blade, scale, bm), onTail);
    for (const [x, c] of [[-0.05, L.fur], [0.05, L.fur], [0, darken(L.fur, 0.12)]]) rig.add(TUFT(), c, toward(x * s, hipY - 0.06 * s, -bd * 0.98, x * 4, -0.9, -0.75, 0.05 * s, 0.13 * s, 0.03 * s), onTail);
  }

  // ---------------- head ----------------
  // (Everything on it is sized by the head's own scale, hs.)
  // Each head is one skin from the back of the skull to the nose, its markings painted in. Where two colours of fur meet
  // the edge is ragged: `zig` swings a boundary to and fro along the head.
  const RAG = [0.05, 0.025];
  const zig = (z, amp) => { if (!DETAIL) return 0; const u = (((z / RAG[0]) % 1) + 1) % 1, d = RAG[1] / RAG[0]; return amp * (u < d ? 1 - (2 * u) / d : -1 + (2 * (u - d)) / (1 - d)); };
  // Its fur is a list of fringes (see fringe): the line of roots each grows along, as [how far along the head, how far
  // round from the top] (`mid`: one fringe lying across the middle, where a negative angle is the far side; otherwise one
  // a side), the length of each tooth, the way the first and last point (out to their own side, up, forward), their
  // colour or colours, and how far they stand off the skin.
  const SKIN = {
    // The badger's: a big round skull stepping down into a short, heavy muzzle with a hanging lip. White, with a stripe each
    // side that starts beside the nose, widens through the eye and runs back over the ear into the dark of the neck.
    badger: {
      keys: [[-0.275, 0, 0.001, 0.001, 0.001], [-0.25, 0, 0.165, 0.128, 0.115], [-0.165, 0, 0.28, 0.202, 0.19], [-0.04, -0.005, 0.325, 0.229, 0.205], [0.07, -0.01, 0.29, 0.219, 0.2],
        [0.15, -0.022, 0.228, 0.178, 0.175, 0.1], [0.2, -0.036, 0.176, 0.108, 0.122, 0.4], [0.246, -0.047, 0.146, 0.08, 0.072, 0.7], [0.297, -0.05, 0.132, 0.072, 0.056, 0.75], [0.343, -0.05, 0.12, 0.065, 0.05, 0.7],
        [0.373, -0.052, 0.096, 0.052, 0.046, 0.55], [0.392, -0.052, 0.06, 0.034, 0.03, 0.4], [0.4, -0.052, 0.001, 0.001, 0.001, 0.3]],
      bands: (z) => [along([[-0.2, 0.14], [-0.05, 0.17], [0.08, 0.3], [0.17, 0.52], [0.25, 0.74], [0.32, 0.9]], z),
        along([[-0.2, 0.46], [-0.05, 0.56], [0.05, 0.9], [0.12, 1.3], [0.17, 1.56], [0.25, 1.3], [0.32, 0.94]], z) - zig(z, 0.1) * smooth(0.3, 0.2, z)],
      paint: (b, z) => (b === 1 ? (z > 0.32 ? L.light : L.dark) : b === 0 ? (z > -0.12 ? L.light : L.dark) : z > -0.09 ? L.light : L.dark),
      nose: [-0.022, 0.385, 1.5], jaw: [-0.094, 0.17, 0.195, 0.086], mouth: 0.15, smile: 0.03, eye: 0.122, ear: [-0.06, 1.0], whisk: [0.355, 1.95, 2, 0.045, 0.3],
      fur: [
        { line: [[-0.05, 1.45], [0, 1.95], [0.06, 2.5]], len: [0.09, 0.12, 0.12, 0.09], dir: [[0.8, -0.2, -0.55], [0.4, -0.85, -0.3]], col: L.light, lift: 0.5, notch: 0.42, bow: 0.3, thick: 0.02, ridge: 0 },                                  // the cheek's soft edge
        { mid: true, line: [[-0.06, -0.2], [-0.06, 0.2]], len: [0.045, 0.06, 0.045], dir: [[-0.3, 0.7, -0.65], [0.3, 0.7, -0.65]], col: L.light, lift: 0.7 },                      // the crown
        { mid: true, hug: true, line: [[-0.17, -0.95], [-0.17, 0.95]], len: [0.12, 0.15, 0.16, 0.15, 0.12], dir: [[-0.35, -0.8, -0.6], [0.35, -0.8, -0.6]], col: L.dark, lift: 0.12, thick: 0.018, notch: 0.6, ridge: 0.6 },                                // the nape
      ],
    },
    // The wolf's: a round skull and a squared muzzle of middling length. Grey, darker along the crown, and pale from under
    // the eyes down: the cheeks, the sides of the muzzle and the jaw. Its cheeks stand out in a ruff, grey over pale.
    wolf: {
      keys: [[-0.265, 0, 0.001, 0.001, 0.001], [-0.24, 0, 0.156, 0.128, 0.105], [-0.16, -0.005, 0.276, 0.216, 0.165], [-0.04, -0.005, 0.305, 0.247, 0.18], [0.07, -0.012, 0.268, 0.232, 0.176],
        [0.15, -0.028, 0.205, 0.182, 0.165, 0.1], [0.2, -0.042, 0.156, 0.1, 0.13, 0.35], [0.249, -0.05, 0.124, 0.074, 0.09, 0.6], [0.305, -0.054, 0.11, 0.066, 0.078, 0.65], [0.354, -0.056, 0.097, 0.059, 0.07, 0.6],
        [0.385, -0.056, 0.076, 0.047, 0.055, 0.45], [0.403, -0.056, 0.046, 0.029, 0.033, 0.3], [0.41, -0.056, 0.001, 0.001, 0.001, 0.2]],
      bands: (z) => [along([[-0.2, 0.72], [0, 0.64], [0.1, 0.48], [0.16, 0.32], [0.3, 0.5], [0.42, 0.6]], z),
        along([[-0.24, 3.3], [-0.12, 3.3], [-0.05, 2.45], [0.03, 2.02], [0.08, 1.72], [0.17, 1.4], [0.24, 0.98], [0.3, 0.9], [0.44, 0.85]], z) + zig(z, 0.09) * smooth(0.24, 0.14, z)],
      paint: (b, z) => (b === 2 ? L.light : b === 0 && z < 0.15 ? darken(L.fur, 0.32) : L.fur),
      nose: [-0.026, 0.394, 1.45], jaw: [-0.114, 0.16, 0.225, 0.07], mouth: 0.15, smile: 0.012, eye: 0.11, ear: [-0.05, 0.55], whisk: [0.352, 1.95, 2, 0.05, 0.3],
      fur: [
        { line: [[-0.03, 1.4], [0.01, 1.85], [0.05, 2.3]], len: [0.12, 0.15, 0.17, 0.16, 0.13], dir: [[0.85, -0.25, -0.46], [0.6, -0.72, -0.3]], col: L.fur, lift: 0.45, notch: 0.5, bow: 0.32, thick: 0.038 }, // the ruff
        { line: [[0.07, 1.75], [0.1, 2.15], [0.12, 2.55]], len: [0.1, 0.13, 0.11], dir: [[0.8, -0.45, -0.3], [0.4, -0.9, -0.1]], col: L.light, lift: 0.4, notch: 0.52, bow: 0.3, thick: 0.03 },  // the cheek in front of it
        { mid: true, line: [[-0.03, -0.18], [-0.03, 0.18]], len: [0.07, 0.1, 0.1, 0.07], dir: [[-0.25, 0.75, -0.6], [0.25, 0.75, -0.6]], col: L.dark, lift: 0.75 },                    // the crown
        { mid: true, hug: true, line: [[-0.17, -0.95], [-0.17, 0.95]], len: [0.12, 0.15, 0.17, 0.15, 0.12], dir: [[-0.35, -0.8, -0.6], [0.35, -0.8, -0.6]], col: darken(L.fur, 0.2), lift: 0.12, thick: 0.018, notch: 0.6, ridge: 0.6 },            // hackles
      ],
    },
    // The fox's: the same round skull, a short fine muzzle that comes to a point. Red, and white from under the eyes down,
    // with the white of the cheeks flaring out wide under a few red points.
    fox: {
      keys: [[-0.265, 0, 0.001, 0.001, 0.001], [-0.24, 0, 0.16, 0.125, 0.095], [-0.16, -0.01, 0.29, 0.215, 0.14], [-0.04, -0.015, 0.325, 0.25, 0.15], [0.07, -0.02, 0.288, 0.235, 0.145],
        [0.15, -0.028, 0.212, 0.176, 0.132, 0.1], [0.2, -0.03, 0.146, 0.09, 0.096, 0.3], [0.25, -0.033, 0.1, 0.06, 0.064, 0.5], [0.302, -0.035, 0.08, 0.05, 0.05, 0.5], [0.348, -0.036, 0.061, 0.039, 0.04, 0.45],
        [0.375, -0.036, 0.042, 0.029, 0.03, 0.35], [0.391, -0.036, 0.023, 0.017, 0.018, 0.2], [0.397, -0.036, 0.001, 0.001, 0.001, 0]],
      bands: (z) => [0.3, along([[-0.24, 3.3], [-0.13, 3.3], [-0.05, 1.68], [0.08, 1.52], [0.17, 1.5], [0.25, 1.15], [0.32, 0.85], [0.42, 0.8]], z) + zig(z, 0.08) * smooth(0.24, 0.14, z)],
      paint: (b) => (b === 2 ? L.light : L.fur),
      nose: [-0.018, 0.387, 1.02], jaw: [-0.074, 0.16, 0.205, 0.05], mouth: 0.085, smile: 0.03, eye: 0.108, ear: [-0.05, 0.62], whisk: [0.338, 1.95, 2, 0.05, 0.3],
      fur: [
        { line: [[-0.01, 1.32], [0.05, 1.8], [0.1, 2.45]], len: [0.21, 0.2, 0.17, 0.11], dir: [[0.93, -0.08, -0.36], [0.4, -0.9, -0.05]], col: [L.fur, L.light, L.light, L.light], lift: 0.5, notch: 0.52, bow: 0.32, thick: 0.038 },
        { mid: true, line: [[0, -0.15], [0, 0.15]], len: [0.07, 0.11, 0.07], dir: [[-0.3, 0.8, -0.5], [0.3, 0.8, -0.5]], col: L.fur, lift: 0.8 },
        { mid: true, hug: true, line: [[-0.17, -0.95], [-0.17, 0.95]], len: [0.12, 0.15, 0.16, 0.15, 0.12], dir: [[-0.35, -0.8, -0.6], [0.35, -0.8, -0.6]], col: darken(L.fur, 0.1), lift: 0.12, thick: 0.018, notch: 0.6, ridge: 0.6 },
      ],
    },
    // The hare's: a tall round skull and hardly any muzzle, a soft blunt bump of it, pale, with a pink nose.
    hare: {
      keys: [[-0.255, 0, 0.001, 0.001, 0.001], [-0.23, -0.005, 0.14, 0.132, 0.088], [-0.15, -0.015, 0.238, 0.22, 0.138], [-0.04, -0.025, 0.276, 0.258, 0.15], [0.06, -0.03, 0.256, 0.247, 0.15],
        [0.14, -0.04, 0.208, 0.2, 0.14, 0.1], [0.185, -0.045, 0.165, 0.124, 0.112, 0.3], [0.222, -0.05, 0.118, 0.074, 0.08, 0.5], [0.256, -0.054, 0.094, 0.056, 0.064, 0.55], [0.282, -0.055, 0.068, 0.042, 0.048, 0.4],
        [0.296, -0.055, 0.038, 0.024, 0.028, 0.2], [0.302, -0.055, 0.001, 0.001, 0.001, 0]],
      bands: (z) => [along([[-0.2, 0.3], [0.2, 0.3], [0.26, 0.2]], z), along([[-0.24, 3.3], [-0.12, 3.3], [0, 1.72], [0.1, 1.38], [0.18, 1.3], [0.24, 0.62], [0.32, 0.5]], z) + zig(z, 0.09) * smooth(0.23, 0.13, z)],
      paint: (b, z) => (b === 2 || z > 0.25 ? L.light : L.fur),
      nose: [-0.028, 0.289, 0.76], noseCol: lighten(L.nose, 0.3), noseGlint: '#fbe3dd', jaw: [-0.104, 0.14, 0.13, 0.056], mouth: 0.052, smile: 0.022, eye: 0.104, ear: [-0.04, 0.34], whisk: [0.25, 1.85, 3, 0.125, 0.22],
      fur: [
        { line: [[0.01, 1.85], [0.08, 2.5]], len: [0.07, 0.09, 0.07], dir: [[0.6, -0.7, -0.38], [0.3, -0.92, -0.15]], col: L.light, lift: 0.26, notch: 0.6, bow: 0.3, thick: 0.022 },                                                 // soft at the cheek
        { mid: true, line: [[0.03, -0.14], [0.03, 0.14]], len: [0.075, 0.11, 0.085], dir: [[-0.35, 0.85, 0.2], [0.35, 0.85, 0.2]], col: lighten(L.fur, 0.12), lift: 0.85 },          // a tuft between the ears
      ],
    },
    // The beaver's: a broad, jowly skull and a short blunt muzzle, pale below, with the big front teeth showing under the lip.
    beaver: {
      keys: [[-0.27, 0, 0.001, 0.001, 0.001], [-0.245, 0, 0.175, 0.128, 0.125], [-0.16, -0.005, 0.3, 0.212, 0.2], [-0.04, -0.01, 0.345, 0.24, 0.215], [0.07, -0.015, 0.31, 0.228, 0.212],
        [0.15, -0.03, 0.245, 0.184, 0.19, 0.1], [0.195, -0.038, 0.192, 0.112, 0.124, 0.3], [0.232, -0.042, 0.156, 0.08, 0.06, 0.5], [0.272, -0.044, 0.138, 0.066, 0.04, 0.55], [0.3, -0.044, 0.106, 0.05, 0.032, 0.45],
        [0.315, -0.046, 0.062, 0.03, 0.022, 0.25], [0.322, -0.046, 0.001, 0.001, 0.001, 0]],
      bands: (z) => [0.3, along([[-0.24, 3.3], [-0.12, 3.3], [0, 1.75], [0.1, 1.5], [0.18, 1.32], [0.24, 0.8], [0.34, 0.6]], z) + zig(z, 0.09) * smooth(0.23, 0.13, z)],
      paint: (b) => (b === 2 ? L.light : L.fur),
      nose: [-0.018, 0.306, 1.5], noseCol: '#3b241b', jaw: [-0.1, 0.14, 0.125, 0.086], mouth: 0.085, smile: 0.045, eye: 0.12, ear: [-0.07, 0.98], whisk: [0.262, 1.78, 3, 0.17, 0.2], teeth: [-0.108, 0.292, 0.031, 0.076, L.tooth],
      fur: [
        { line: [[-0.09, 1.6], [-0.05, 1.95], [-0.01, 2.3]], len: [0.08, 0.11, 0.11], dir: [[0.7, -0.4, -0.6], [0.5, -0.8, -0.3]], col: L.fur, lift: 0.34, notch: 0.45, bow: 0.32, thick: 0.034 }, // swept back
        { line: [[0.03, 1.95], [0.1, 2.55]], len: [0.09, 0.1, 0.08], dir: [[0.6, -0.55, -0.55], [0.3, -0.9, -0.25]], col: L.light },                                                 // the cheeks
        { mid: true, line: [[-0.02, -0.22], [-0.02, 0.22]], len: [0.05, 0.07, 0.07, 0.05], dir: [[-0.3, 0.75, -0.55], [0.3, 0.75, -0.55]], col: darken(L.fur, 0.05), lift: 0.75 },   // the crown
        { mid: true, hug: true, line: [[-0.17, -0.95], [-0.17, 0.95]], len: [0.09, 0.11, 0.11, 0.09], dir: [[-0.35, -0.8, -0.6], [0.35, -0.8, -0.6]], col: darken(L.fur, 0.14), lift: 0.05, thick: 0.018, notch: 0.6, ridge: 0.6 },
      ],
    },
    // The mole's: a wide, low dome drawn out into a short cone of a snout, paler round the muzzle and bare and pink at the end.
    mole: {
      keys: [[-0.27, 0, 0.001, 0.001, 0.001], [-0.245, 0, 0.18, 0.126, 0.14], [-0.16, 0.005, 0.305, 0.208, 0.23], [-0.04, 0.01, 0.354, 0.228, 0.255], [0.07, 0, 0.335, 0.218, 0.25],
        [0.15, -0.025, 0.27, 0.182, 0.225], [0.2, -0.052, 0.2, 0.135, 0.165, 0.15], [0.24, -0.066, 0.156, 0.106, 0.12, 0.3], [0.285, -0.07, 0.126, 0.09, 0.096, 0.3], [0.325, -0.07, 0.102, 0.076, 0.08, 0.2],
        [0.352, -0.07, 0.07, 0.052, 0.056, 0.1], [0.364, -0.07, 0.001, 0.001, 0.001, 0]],
      bands: (z) => [0.5, along([[0.08, 2.4], [0.16, 1.5], [0.24, 1.0], [0.3, 0.8]], z)],
      paint: (b, z) => (z > 0.3 ? mixHex(L.fur, '#e3a6a2', 0.6) : z > 0.235 ? mixHex(L.fur, '#e3a6a2', 0.36) : b === 2 && z > 0.1 ? lighten(L.fur, 0.15) : L.fur),
      nose: [-0.058, 0.356, 1.75, 1], noseGlint: '#fbe3dd', jaw: [-0.142, 0.16, 0.14, 0.075], jawCol: mixHex(L.fur, '#e3a6a2', 0.3), mouth: 0.07, smile: 0.03, eye: 0.115, whisk: [0.285, 1.7, 3, 0.19, 0.24, '#cdb6aa'],
      fur: [{ mid: true, line: [[-0.05, -0.12], [-0.05, 0.12]], len: [0.04, 0.06, 0.04], dir: [[-0.3, 0.7, -0.6], [0.3, 0.7, -0.6]], col: L.dark, lift: 0.7 }],
    },
  }[L.id];
  const skull = loftHead(SKIN.keys, hs, { step: DETAIL ? 0.02 : 0.04, cols: DETAIL ? [5, 6, 11] : [3, 3, 6], bands: SKIN.bands, paint: SKIN.paint, marks: DETAIL ? RAG : null });
  rig.addPainted(skull.geo.translate(0, hy, 0), 'head');
  // Where its skin is: along the head and round from the top (a negative angle is the far side), and the way out there.
  const skinAt = (z, f) => skull.surf(z, Math.abs(f), f < 0 ? -1 : 1), outAt = (z, f) => skull.out(z, Math.abs(f), f < 0 ? -1 : 1), normAt = (z, f) => skull.norm(z, Math.abs(f), f < 0 ? -1 : 1);
  // Where the face is met from in front, at (x, y) on it in head units, and a little proud of that.
  const onFace = (x, y, proud = 0) => V(x * hs, hy + y * hs, skull.front(x, y) + proud * hs);
  // Something lying on the face: a ball pressed onto the skin at (x, y) and squared off into a bar `len` long and `wid`
  // across, turned by `ang`, standing `th` proud of the skin, which it follows.
  const drape = (x, y, len, wid, ang, th, sq = 0.55) => {
    const g = SPH(N(14), N(10)), p = g.getAttribute('position'), ca = Math.cos(ang), sa = Math.sin(ang);
    for (let i = 0; i < p.count; i++) {
      const u = Math.sign(p.getX(i)) * Math.abs(p.getX(i)) ** sq * len * 0.5, v = Math.sign(p.getY(i)) * Math.abs(p.getY(i)) ** sq * wid * 0.5;
      const q = onFace(x + u * ca - v * sa, y + u * sa + v * ca, p.getZ(i) * th);
      p.setXYZ(i, q.x, q.y, q.z);
    }
    g.computeVertexNormals();
    return g;
  };
  const MOUTH = '#4a1c1a';
  {
    // The muzzle is already there: it wants a nose on the end, and a lower jaw under it that opens. The gap between the
    // two is the line of the mouth.
    const [ny, nz, nk, round = 0] = SKIN.nose, [jy, jz, jl, jw] = SKIN.jaw;
    rig.add(SPH(N(14), N(10)), SKIN.noseCol || L.nose, trs(0, hy + ny * hs, nz * hs, 0.15, 0, 0, 0.036 * nk * hs, mix(0.028, 0.034, round) * nk * hs, mix(0.027, 0.033, round) * nk * hs), 'head');
    if (L.id === 'mole') for (const sx of [-1, 1]) rig.add(SPH(6, 4), darken(L.nose, 0.34), trs(sx * 0.022 * hs, hy + (ny - 0.006) * hs, (nz + 0.053) * hs, 0, sx * 0.35, 0, 0.008 * hs, 0.012 * hs, 0.005 * hs), 'head', true);
    rig.add(SPH(6, 4), SKIN.noseGlint || '#8d8580', trs(-0.012 * nk * hs, hy + (ny + 0.014 * nk) * hs, (nz + 0.02 * nk) * hs, 0, 0, 0, 0.011 * nk * hs, 0.006 * nk * hs, 0.005 * hs), 'head', true);
    // The mouth, drawn in: a line down from the nose and one along the lip, round the end of the muzzle.
    if (SKIN.mouth) {
      const lipY = skull.surf(nz - 0.045, Math.PI, 1).y / hs + 0.012, under = ny - 0.024 * nk;
      rig.add(drape(0, (under + lipY) / 2, 0.008, Math.max(0.014, under - lipY), 0, 0.003), '#4a2f24', null, 'head', true);
      for (const sg of [-1, 1]) {
        const lip = Array.from({ length: 7 }, (_, i) => { const u = i / 6, z = nz - 0.014 - SKIN.mouth * u, f = 2.45 - (0.22 + SKIN.smile * 10) * smooth(0.3, 1, u); return skull.surf(z, f, sg).addScaledVector(skull.out(z, f, sg), 0.003 * hs).add(V(0, hy, 0)); });
        rig.addPainted(taperTube(lip, () => 0.0045 * hs, () => '#4a2f24', 10, 4), 'head', true);
      }
    }
    const jaw = LATHE([[0.86, -0.03], [1, 0], [0.97, jl * 0.3], [0.88, jl * 0.62], [0.7, jl * 0.9], [0.4, jl * 0.985], [0.001, jl]].map(([r, y]) => [r, y * hs]), N(18));
    jaw.rotateX(Math.PI / 2);
    { const p = jaw.getAttribute('position'); for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) * 0.15); jaw.computeVertexNormals(); }
    rig.add(jaw, SKIN.jawCol || L.light, trs(0, hy + jy * hs, jz * hs, -0.04, 0, 0, jw * hs, jw * 0.64 * hs, 1), 'jaw');
    rig.add(SPH(N(12), N(8)), MOUTH, trs(0, hy + jy * hs, (jz + jl * 0.42) * hs, -0.04, 0, 0, jw * 0.8 * hs, 0.014 * hs, jl * 0.46 * hs), 'jaw', true);
    // Whiskers: fine pale hairs from the pad of the muzzle, a few a side from nearly one spot, fanned and drooping a little.
    if (SKIN.whisk) {
      const [wz, wf, n, len, fan = 0.24, col = '#b9a793'] = SKIN.whisk;
      for (const sg of [-1, 1]) for (let i = 0; i < n; i++) {
        const m = i - (n - 1) / 2, a = -m * fan + 0.05, root = skull.surf(wz - Math.abs(m) * 0.004, wf + m * 0.085, sg).multiplyScalar(0.985).add(V(0, hy, 0));
        const d = V(sg * Math.cos(a), Math.sin(a), -0.28).normalize(), l = len * hs * (1 - 0.12 * Math.abs(m));
        rig.addPainted(taperTube([0, 0.34, 0.68, 1].map((t) => root.clone().addScaledVector(d, l * t).add(V(0, -0.1 * l * t * t, 0))), (t) => hs * mix(0.0026, 0.0007, t), () => col, 6, 4), 'head', true);
      }
    }
    // (Front teeth that show under the lip: a pair, with the line between them.)
    if (SKIN.teeth) {
      const [ty, tz, tw, th, tc] = SKIN.teeth;
      for (const sg of [-1, 1]) rig.add(BOX(tw * hs, th * hs, 0.016 * hs), tc, trs(sg * tw * 0.54 * hs, hy + ty * hs, tz * hs, -0.12, 0, 0), 'head');
      rig.add(BOX(0.004 * hs, th * 0.95 * hs, 0.018 * hs), darken(tc, 0.35), trs(0, hy + ty * hs, tz * hs + 0.0005, -0.12, 0, 0), 'head', true);
    }
  }
  // Its fur, standing off the skin in fringes.
  for (const { line, len, dir, col, lift = 0.3, thick = 0.028, notch = 0.55, bow = 0.2, ridge = 1, sink = 0.012, mid = false, hug = false } of SKIN.fur) for (const sg of mid ? [1] : [-1, 1]) {
    const n = len.length, d0 = dir[0], d1 = dir[dir.length - 1];
    rig.addPainted(fringe(len.map((l, i) => {
      const t = n > 1 ? i / (n - 1) : 0.5, u = t * (line.length - 1), j = Math.min(line.length - 2, Math.floor(u));
      const z = mix(line[j][0], line[j + 1][0], u - j), f = mix(line[j][1], line[j + 1][1], u - j) * sg, o = (hug ? normAt : outAt)(z, f);
      const d = V(sg * mix(d0[0], d1[0], t), mix(d0[1], d1[1], t), mix(d0[2], d1[2], t)).normalize();
      d.addScaledVector(o, lift - d.dot(o)).normalize();
      return { p: skinAt(z, f).addScaledVector(o, -sink * hs).add(V(0, hy, 0)), d: d.multiplyScalar(l * hs), n: o, c: Array.isArray(col) ? col[i] : col };
    }), { thick: thick * hs, notch, bow, ridge }), 'head');
  }

  // Eyes set into the face, glinting, with brows that move. They squash shut to blink.
  const eyeR = { wolf: 0.044, fox: 0.041, hare: 0.047, beaver: 0.04, badger: 0.039, mole: 0.042 }[L.id] * hs * 1.09, eyeV = (eyeY - hy) / hs;
  for (const [n, sg] of [['browR', -1], ['browL', 1]]) {
    const ex = sg * SKIN.eye, c = onFace(ex, eyeV), dd = 0.035;
    // (Laid against the face where it is, most of the way: turned out and tipped back with the skin, so that from the
    // side the far one doesn't stand off like a button.)
    const yaw = sg * Math.atan2(skull.front(SKIN.eye, eyeV) - skull.front(SKIN.eye + dd, eyeV), dd * hs) * 0.6;
    const tip = -Math.atan2(skull.front(SKIN.eye, eyeV) - skull.front(SKIN.eye, eyeV + dd), dd * hs) * 0.5;
    const E = trs(c.x, eyeY, c.z - eyeR * 0.24, tip, yaw, 0), part = (x, y, z, sx, sy, sz) => E.clone().multiply(trs(x * eyeR, y * eyeR, z * eyeR, 0, 0, 0, sx * eyeR, sy * eyeR, sz * eyeR));
    // A dark rim, the brown of the eye, the black of it nearly filling that, and one clean glint up and to the left.
    rig.add(SPH(N(14), N(10)), '#1a100b', part(0, 0, -0.05, 1.14, 1.36, 0.5), 'eyes', true);
    rig.add(SPH(N(14), N(10)), L.id === 'mole' ? '#1c120e' : '#8c5125', part(0, 0, 0, 1, 1.22, 0.56), 'eyes', true);
    rig.add(SPH(N(12), N(8)), '#130c09', part(0, 0.09, 0.4, 0.74, 0.95, 0.22), 'eyes', true);
    rig.add(SPH(8, 6), '#fffaf0', part(-0.3, 0.5, 0.59, 0.34, 0.36, 0.12), 'eyes', true);
    rig.add(SPH(6, 4), '#bfae9c', part(0.36, -0.54, 0.5, 0.13, 0.13, 0.08), 'eyes', true);
    // The brow: a slim tuft of darker fur lying on the skin above the eye, clear of it, its inner end only a touch the
    // lower. (It was a thick, near-black bar tipped three times as far, and every creature scowled standing still. It
    // still moves: down and in for a blow, up for a cheer or a hurt.)
    const eR = eyeR / hs;
    rig.add(drape(ex + sg * 0.008, eyeV + eR * 1.74, eR * (L.id === 'mole' ? 1.6 : L.id === 'hare' ? 1.7 : 2.05), eR * (L.id === 'mole' ? 0.4 : 0.46), sg * 0.11, 0.009, 0.6), mixHex(L.fur, '#2a1d17', L.id === 'badger' ? 0.9 : 0.64), null, n, true);
  }
  // Ears on bones of their own, the hare's on three each so they bend.
  for (const [i, sg] of [[0, -1], [1, 1]]) {
    if (L.ears === 'point') {
      // (A fox's are big, set wide and tipped out; a wolf's stand taller and closer together.)
      const fx = L.id === 'fox', h = L.earLen * 0.0066 * hs, r = L.earW * 0.0029 * hs, at = skull.surf(SKIN.ear[0], SKIN.ear[1], sg).multiplyScalar(0.94);
      const ex = at.x, ey0 = hy + at.y, ez = at.z, em = trs(ex, ey0, ez, -0.08, sg * 0.32, -sg * (fx ? 0.4 : 0.22), r, h, r * 0.75);
      rig.bone('ear' + i, V(ex, ey0, ez + hz), 'head');
      rig.addPainted(earGeometry(L, false).applyMatrix4(em), 'ear' + i);
      rig.addPainted(earHollow(false, earLining(L)).applyMatrix4(em), 'ear' + i, true);
      // Pale fur in the mouth of the ear.
      rig.addPainted(fringe([[-0.36, 0.14, -0.16], [-0.14, 0.23, -0.07], [0.08, 0.25, 0.02], [0.3, 0.16, 0.14]].map(([x, l, lean]) => ({ p: V(sg * x, 0.03, 0.3), d: V(sg * lean, l, 0.04), n: V(0, 0, 1), c: L.light })), { thick: 0.1, notch: 0.5, bow: 0.5 }).applyMatrix4(em), 'ear' + i, true);
    } else if (L.ears === 'long') {
      const h = L.earLen * 0.0062 * hs, at = skull.surf(SKIN.ear[0], SKIN.ear[1], sg).multiplyScalar(0.94);
      const ex = at.x, ey0 = hy + at.y, ez = at.z;
      const seg = ['ear' + i, 'ear' + i + 'b', 'ear' + i + 'c'];
      seg.forEach((n, j) => rig.bone(n, V(ex + sg * Math.sin(0.26) * h * j / 3, ey0 + h * j / 3, ez - h * 0.04 * j + hz), j ? seg[j - 1] : 'head'));
      const bend = (p) => { const u = Math.max(0, Math.min(1.999, ((p.y - ey0) / h) * 3 - 0.5)), j = Math.floor(u), f = smooth(0, 1, u - j); return [[seg[j], 1 - f], [seg[j + 1], f]]; };
      onHead.add(bend);
      const lm = trs(ex, ey0, ez, -0.12, sg * 0.15, -sg * 0.26, 0.094 * hs, h, 0.054 * hs);
      rig.addPainted(earGeometry(L, true).applyMatrix4(lm), bend);
      rig.addPainted(earHollow(true, earLining(L)).applyMatrix4(lm), bend, true);
    } else if (L.ears === 'round') {
      // (A beaver's are small, set low and well back; a badger's sit out at the corners of that flat skull.)
      const bv = L.id === 'beaver', k = bv ? 0.8 : 1.22, at = skull.surf(SKIN.ear[0], SKIN.ear[1], sg).multiplyScalar(0.97);
      const ex = at.x, ey0 = hy + at.y, ez = at.z;
      rig.bone('ear' + i, V(ex, ey0, ez + hz), 'head');
      rig.add(SPH(N(12), N(10)), bv ? darken(L.fur, 0.1) : L.dark, trs(ex, ey0 + hry * 0.14 * k, ez, 0, 0, 0, 0.075 * hs * k, 0.078 * hs * k, 0.04 * hs * k), 'ear' + i);
      rig.add(SPH(N(10), N(8)), bv ? L.dark : L.light, trs(ex, ey0 + hry * 0.17 * k, ez + 0.026 * k, 0, 0, 0, 0.046 * hs * k, 0.044 * hs * k, 0.026 * hs * k), 'ear' + i);
    }
  }
  if (L.id === 'mole') {
    // Goggles pushed up on the brow: two big brass rims with a bridge between, on a broad leather strap round the head.
    const gy = 0.128 * hs, tilt = -0.42, gz = 0.2 * hs, gk = 1, band = '#9a5a24';
    const strap = trs(0, hy + 0.036 * hs, -0.045 * hs, -0.5, 0, 0, 0.35 * hs, hs, 0.243 * hs);
    rig.add(LATHE([[0.98, -0.038], [1.03, -0.038], [1.042, 0], [1.03, 0.038], [0.98, 0.038]], N(34)), band, strap, 'head');
    for (const y of [-0.029, 0.029]) rig.add(LATHE([[1.03, y - 0.004], [1.046, y], [1.03, y + 0.004]], N(34)), darken(band, 0.35), strap, 'head', true);
    rig.add(BOX(0.07 * hs, 0.022 * hs, 0.018 * hs), MAT.brass, trs(0, hy + gy, gz, tilt, 0, 0), 'head');
    for (const sg of [-1, 1]) {
      const G = trs(sg * 0.088 * hs, hy + gy, gz - 0.006 * hs, tilt, sg * 0.3, 0), g = (x, y, z, rx = 0, sx = gk, sy = sx, sz = sx) => G.clone().multiply(trs(x * hs * gk, y * hs * gk, z * hs * gk, rx, 0, 0, sx, sy, sz));
      rig.add(TOR(0.052 * hs, 0.018 * hs, Math.PI * 2, N(18)), MAT.brass, g(0, 0, 0), 'head');
      rig.add(CYL(0.052 * hs, 0.06 * hs, 0.034 * hs, N(18)), darken(MAT.brass, 0.25), g(0, 0, -0.02, Math.PI / 2), 'head');
      rig.add(CYL(0.043 * hs, 0.043 * hs, 0.012 * hs, N(16)), '#aebfbf', g(0, 0, 0.004, Math.PI / 2), 'head', true);
      rig.add(SPH(6, 4), '#f1f7f4', g(-0.016, 0.018, 0.012, 0, 0.016 * hs * gk, 0.011 * hs * gk, 0.004 * hs), 'head', true);
    }
  }

  // ---------------- bushy tail on four bones ----------------
  if (L.tail === 'bush' || L.tail === 'fox') {
    // (The fox's sweeps out to its right and curls up to a white tip; the wolf's hangs out and down in a crescent, dark.)
    const fx = L.tail === 'fox', base = V(0, hipY + 0.04 * s, -bd * 0.85);
    const pts = [base, ...(fx ? [[-0.11, -0.04, -0.12], [-0.25, -0.04, -0.2], [-0.33, 0.11, -0.24], [-0.29, 0.31, -0.24]]
      : [[-0.11, -0.03, -0.12], [-0.22, -0.11, -0.19], [-0.3, -0.22, -0.22], [-0.33, -0.34, -0.21]]).map(([x, y, z]) => V(x * s, hipY + y * s, -bd + z * s))];
    const furCol = fx ? L.fur : darken(L.fur, 0.08), tipCol = fx ? L.light : darken(L.fur, 0.26), tipAt = fx ? 0.66 : 0.7;
    const TB = ['tail0', 'tail1', 'tail2', 'tail3'], curve = new THREE.CatmullRomCurve3(pts);
    TB.forEach((n, i) => rig.bone(n, curve.getPointAt(i / 4), i ? TB[i - 1] : 'hips'));
    // (Each bit of it goes with the bones nearest along its length.)
    const along = Array.from({ length: 33 }, (_, i) => curve.getPointAt(i / 32));
    const onTail = (p) => {
      let best = 0, near = Infinity;
      along.forEach((q, i) => { const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2; if (d < near) { near = d; best = i; } });
      const u = Math.max(0, Math.min(2.999, (best / 32) * 4 - 0.5)), j = Math.floor(u), f = smooth(0, 1, u - j);
      return [[TB[j], 1 - f], [TB[Math.min(3, j + 1)], f]];
    };
    const rad = (t) => s * (fx ? (0.035 + 0.1 * smooth(0, 0.38, t)) * (t > 0.58 ? Math.max(0.003, (1 - t) / 0.42) ** 0.62 : 1) : (0.04 + 0.07 * smooth(0, 0.3, t)) * (t > 0.55 ? Math.max(0.05, (1 - t) / 0.45) ** 0.7 : 1));
    rig.addPainted(taperTube(pts, rad, (t) => (t > tipAt ? tipCol : furCol), DETAIL ? 26 : 12, DETAIL ? 16 : 7), onTail);
    if (DETAIL) {
      // Clumps of fur standing off the outside of its curve.
      const mid = base.clone().add(pts[pts.length - 1]).multiplyScalar(0.5);
      const lobes = (ts, k, col, notch = 0.45, lean = 0.75, ref = null) => fringe(ts.map((t) => {
        const c = curve.getPointAt(t), tan = curve.getTangentAt(t), out = ref ? ref.clone() : c.clone().sub(mid), r = rad(t);
        out.addScaledVector(tan, -out.dot(tan)).normalize();
        return { p: c.addScaledVector(out, r * 0.55), d: out.clone().addScaledVector(tan, lean).normalize().multiplyScalar(r * k + 0.025 * s), n: tan.clone().cross(out).normalize(), c: col };
      }), { thick: 0.036 * s, notch, bow: 0.3 });
      if (!fx) rig.addPainted(lobes([0.42, 0.6, 0.78], 1.1, tipCol, 0.75, 1.2, V(-0.2, -1, 0)), onTail); // dark locks hanging off the underside
      // (The fox's white tip meets the red in points: a collar of them lying on the fur, pointing back up the tail.)
      if (fx) {
        const ref = V(1, 0, -1).normalize(), n = 9;
        const on = (t, a, k) => { const c = curve.getPointAt(t), tan = curve.getTangentAt(t), side = ref.clone().addScaledVector(tan, -ref.dot(tan)).normalize(), up = tan.clone().cross(side), out = side.multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a)); return { p: c.addScaledVector(out, rad(t) * k), out }; };
        rig.addPainted(fringe(Array.from({ length: n }, (_, i) => {
          const a = (i / n) * Math.PI * 2, root = on(tipAt + 0.03, a, 1.03), tip = on(tipAt - (i % 2 ? 0.09 : 0.15), a, 1.05);
          return { p: root.p, d: tip.p.sub(root.p), n: root.out, c: tipCol };
        }), { thick: 0.005 * s, notch: 0.92, closed: true, bow: 0 }), onTail, true);
        rig.addPainted(lobes([0.24, 0.37, 0.5, 0.62], 0.55, furCol, 0.5, 1.1), onTail);
        rig.addPainted(lobes([0.82, 0.91], 0.5, tipCol, 0.5, 1.3), onTail);
      }
    }
  }

  // ---------------- legs ----------------
  const trousers = L.id === 'mole' ? darken(L.fur, 0.1) : darken(L.dark, 0.05), bootCol = L.id === 'fox' ? '#6a3f26' : L.id === 'beaver' ? L.dark : darken(L.dark, 0.18);
  for (const [n, sg] of [['R', -1], ['L', 1]]) {
    const x = sg * hipX, kneeY = footH + shin;
    const leg = (p) => { const f = smooth(kneeY + 0.04 * s, kneeY - 0.04 * s, p.y); return [['thigh' + n, 1 - f], ['shin' + n, f]]; };
    // Thick or slight by the creature, the thigh swelling into a haunch on those that spring.
    const lw = L.legW, lk = L.leg;
    const g = LATHE([[0.001, 0], [0.06, 0.004], [0.066, 0.05], [0.07, 0.12], [0.08, 0.18], [0.088, 0.25], [0.094, 0.31], [0.09, 0.36], [0.001, 0.4]].map(([r, y]) => [r * lw * (1 + L.haunch * smooth(0.13, 0.29, y)), y * lk]), N(14));
    if (L.haunch) { const p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) p.setZ(i, p.getZ(i) * (1 + L.haunch * 0.9 * smooth(0.13 * lk, 0.29 * lk, p.getY(i)))); g.computeVertexNormals(); }
    const seg = new THREE.Matrix4().multiply(trs(x, footH - 0.03 * s, 0, 0, 0, 0, s));
    rig.add(g, trousers, seg, leg);
    // Leg wraps on the shin, and a patch at the knee.
    for (const y of [0.055, 0.1, 0.145]) rig.add(TOR(0.071 * s * lw, 0.012 * s, Math.PI * 2, N(14)), L.id === 'hare' || L.id === 'fox' ? MAT.leather : MAT.rope, trs(x, footH - 0.03 * s + y * s * lk, 0, Math.PI / 2 + 0.12, 0, 0), leg, true);
    // A paw of a foot: heel, ball, and three toes (long for the hare, broad and webbed for the beaver, clawed for those that dig).
    const [big, fw] = L.foot, toe = lighten(bootCol, 0.06);
    rig.add(SPH(N(14), N(10)), bootCol, trs(x, footH * 0.92, 0.045 * s * big, 0, 0, 0, 0.085 * s * fw, 0.052 * s, 0.135 * s * big), 'foot' + n);
    const bg = L.id === 'badger';
    for (const t of bg ? [-1.2, -0.4, 0.4, 1.2] : [-1, 0, 1]) {
      const tx = x + t * 0.048 * s * fw, tz = (0.155 - Math.abs(t) * 0.02) * s * big;
      rig.add(SPH(N(8), N(6)), toe, trs(tx, footH * 0.62, tz, 0, t * 0.22 * (fw - 1), 0, (bg ? 0.03 : 0.034) * s * fw ** 0.5, 0.032 * s, 0.045 * s * (L.id === 'beaver' ? 1.35 : 1)), 'foot' + n);
      if (L.id === 'badger' || L.id === 'mole' || L.id === 'wolf') rig.add(CONE((bg ? 0.015 : 0.011) * s, (L.id === 'wolf' ? 0.03 : bg ? 0.056 : 0.045) * s, 5), L.id === 'mole' ? '#f3e7d6' : '#d9cfbb', trs(tx, footH * 0.5, tz + 0.05 * s, Math.PI / 2 + 0.25, 0, 0), 'foot' + n, !bg);
    }
    // (The web between a beaver's toes.)
    if (L.id === 'beaver') rig.add(SPH(N(12), N(6)), darken(bootCol, 0.12), trs(x, footH * 0.45, 0.13 * s * big, 0, 0, 0, 0.088 * s * fw, 0.012 * s, 0.07 * s * big), 'foot' + n);
  }

  // ---------------- arms ----------------
  for (const [n, sg] of [['R', -1], ['L', 1]]) {
    const x = sg * shX, elbowY = shY - paw * 0.5;
    const arm = (p) => { const f = smooth(elbowY + 0.035 * s, elbowY - 0.035 * s, p.y), h = smooth(shY - paw + 0.05 * s, shY - paw + 0.01 * s, p.y); return [['arm' + n, 1 - f], ['fore' + n, f * (1 - h)], ['hand' + n, f * h]]; };
    const at = trs(x, shY, shZ), A = paw;
    const thick = L.armW;
    rig.add(LATHE([[0.001, -A * 0.98], [0.045 * s, -A * 0.96], [0.052 * s, -A * 0.8], [0.06 * s, -A * 0.6], [0.058 * s, -A * 0.46], [0.062 * s, -A * 0.25], [0.062 * s, 0], [0.04 * s, 0.045 * s], [0.001, 0.06 * s]].map(([r, y]) => [r * thick, y]), N(14)), L.fur, at, arm);
    // Sleeve, with its cuff.
    rig.add(LATHE([[0.001, -A * 0.5], [0.078 * s, -A * 0.5], [0.075 * s, -A * 0.3], [0.074 * s, -A * 0.05], [0.06 * s, 0.045 * s], [0.001, 0.075 * s]].map(([r, y]) => [r * thick, y]), N(14)), T.dark, at, arm);
    rig.add(TOR(0.077 * s * thick, 0.014 * s, Math.PI * 2, N(14)), T.trim, at.clone().multiply(trs(0, -A * 0.49, 0, Math.PI / 2, 0, 0)), arm);
    // Bracer.
    if (L.id !== 'mole') {
      rig.add(LATHE([[0.061 * s, -A * 0.9], [0.066 * s, -A * 0.88], [0.072 * s, -A * 0.64], [0.067 * s, -A * 0.62]].map(([r, y]) => [r * thick, y]), N(14)), L.id === 'wolf' || L.id === 'badger' ? '#7c868c' : MAT.leather, at, arm);
      for (const y of [-0.87, -0.65]) rig.add(TOR((y < -0.8 ? 0.064 : 0.07) * s * thick, 0.008 * s, Math.PI * 2, N(14)), MAT.brass, at.clone().multiply(trs(0, y * A, 0, Math.PI / 2, 0, 0)), arm, true);
    }
    // Fur spilling out between sleeve and bracer (a velvet cuff on the mole): shaggier by the creature.
    const shag = { badger: [6, 0.13, 0.05], wolf: [5, 0.085, 0.04], fox: [5, 0.07, 0.034], beaver: [5, 0.06, 0.036], hare: [4, 0.055, 0.03], mole: [0, 0, 0] }[L.id];
    for (let i = 0; i < (DETAIL ? shag[0] : Math.min(3, shag[0])); i++) {
      const a = (i / shag[0]) * Math.PI * 2 + 0.5, out = V(Math.cos(a), 0, Math.sin(a)), r = 0.066 * s * thick;
      rig.add(TUFT(), i % 2 ? L.fur : L.id === 'badger' ? L.dark : lighten(L.fur, 0.1), flatTuft(V(x + out.x * r, shY - A * 0.5, shZ + out.z * r), V(out.x * 0.3, -1, out.z * 0.3), out, shag[2] * s * thick, shag[1] * s, shag[2] * 0.5 * s), arm);
    }
    // Paw: palm, three digits curled over the grip, a thumb.
    const handCol = L.id === 'mole' ? L.inner : L.dark, pr = 0.062 * s * L.paw;
    const H = rig.on('hand' + n);
    H.add(SPH(N(14), N(10)), handCol, trs(0, 0, 0, 0, 0, 0, pr, pr * 0.92, pr));
    const digit = lighten(handCol, 0.06);
    for (const z of [-0.58, 0, 0.58]) H.add(SPH(N(8), N(6)), digit, trs(sg * -pr * 0.12, -pr * 0.72, z * pr, 0, 0, 0, pr * 0.46, pr * 0.44, pr * 0.34));
    H.add(SPH(N(8), N(6)), digit, trs(-sg * pr * 0.75, pr * 0.05, pr * 0.42, 0, 0, sg * 0.5, pr * 0.34, pr * 0.5, pr * 0.36));
    // (A digger's claws: the mole's long and pale, the badger's shorter and horn-coloured.)
    if (L.id === 'mole') for (const f of [-1, 0, 1]) H.add(CONE(pr * 0.19, pr * 0.74, 6), '#f3e7d6', trs(f * pr * 0.44, -pr * 0.94, pr * 0.36, Math.PI, 0, 0));
    if (L.id === 'badger') for (const f of [-1, 0, 1]) H.add(CONE(pr * 0.15, pr * 0.5, 6), '#d9cfbb', trs(f * pr * 0.46, -pr * 0.98, pr * 0.3, Math.PI, 0, 0));
    weaponOn(rig.on('wpn' + n), L, T, sg, 0, s, 1);
  }
  if (L.weapon === 'crossbow') {
    // The crossbow's loose parts, each on a bone of its own (scaled to nothing to hide it): the bundle in the groove,
    // the string drawn back or let go, and a bundle carried in the left paw on its way from the back.
    const at = V(-shX, shY - paw, shZ), cb = crossbowParts(s);
    for (const n of ['bolt', 'strD', 'strS']) rig.bone(n, at.clone(), 'wpnR');
    rig.on('bolt').addPainted(cb.bundle);
    rig.on('strD').addPainted(cb.drawn, true);
    rig.on('strS').addPainted(cb.slack, true);
    rig.bone('carry', V(shX, shY - paw, shZ), 'handL');
    rig.on('carry').addPainted(stickBundle(0.3 * s, 0.03 * s, 7, 5).applyMatrix4(trs(0, -0.02 * s, 0.05 * s, 0.4, 0, 0)));
  }
  const tpl = rig.build(height);
  tpl.F = F;
  return tpl;
}

// Where the striking edge of each paw's weapon is, from the paw: [tip, nearer the paw]. For the motion smear.
export function weaponTips(speciesId, s) {
  const at = (t) => (t ? t.map((p) => V(...p)) : null);
  const T = {
    swordShield: [[[0, 0, 0.81], [0, 0, 0.22]], null], maul: [[[0, 0, 0.82 * s], [0, 0, 0.55 * s]], null],
    knives: [[[0, 0, 0.4], [0, 0, 0.1]], [[0, 0, 0.4], [0, 0, 0.1]]], pick: [[[0, -0.15 * s, 0.56 * s], [0, 0, 0.36 * s]], null],
  }[LOOKS[speciesId].weapon] || [null, null];
  return { R: at(T[0]), L: at(T[1]) };
}

// One arm with its paw and weapon. Pivots at the shoulder; local -Y runs to the paw, +Z is where the
// weapon points. First-person hands use a longer forearm (so it runs off the screen edge) and a
// smaller weapon (so it doesn't fill the view).
// wrist: the weapon is its own object at the paw (named 'weapon'), so a first-person swing can bend
// it at the wrist and point the blade where the blow is going.
// fingers: an archer's paws seen up close get digits, curled round the grip (left) or hooked on the
// string (right).
export function buildArm(speciesId, teamId, sg, { lenScale = 1, weaponScale = 1, girth = 1, wrist = false, fingers = false } = {}) {
  const L = { id: speciesId, ...LOOKS[speciesId] };
  const T = TEAMS[teamId];
  const s = L.fp, ws = weaponScale;
  const armLen = 0.27 * s * lenScale;
  const handY = -armLen - 0.02 * s;
  const handCol = L.id === 'mole' ? L.inner : L.dark;
  const digit = lighten(handCol, 0.07), tipCol = L.id === 'mole' ? '#f6e2d6' : darken(handCol, 0.25);
  const k = new Kit(), gr = girth * (L.id === 'badger' ? 1.1 : L.id === 'mole' ? 1.06 : 1);
  const pr = (L.id === 'mole' ? 0.082 : fingers && sg < 0 ? 0.05 : 0.06) * s;
  const at = (u) => handY + pr * 0.35 + u * armLen; // from the wrist (0) up toward the shoulder
  const R = N(22);
  // Forearm: slim at the wrist, fuller toward the elbow, darker as it goes out of the light.
  const arm = LATHE([[0.001, at(-0.05)], [0.04, at(-0.03)], [0.045, at(0.04)], [0.051, at(0.16)], [0.06, at(0.34)], [0.065, at(0.5)], [0.066, at(0.7)], [0.064, at(1)], [0.001, at(1.05)]].map(([r, y]) => [r * s * gr, y]), R);
  k.addPainted(paintBy(arm, (x, y, z) => darken(L.fur, 0.3 * smooth(at(0), at(0.75), y) + (z < -0.2 * s * 0.05 ? 0.06 : 0))));
  // Bracer: iron for the soldiers, laced leather for the light-footed, rolled cloth for the digger.
  const steel = L.id === 'wolf' || L.id === 'badger', bc = steel ? '#818b91' : L.id === 'mole' ? T.dark : MAT.leather, rim = steel ? MAT.steelDark : L.id === 'mole' ? T.trim : darken(MAT.leather, 0.3);
  const b0 = 0.13, b1 = L.id === 'mole' ? 0.2 : 0.46, rad = (u) => (0.0437 + 0.0218 * Math.min(1, u / 0.5)) * s * gr;
  k.add(LATHE([[rad(b0) + 0.001, at(b0)], [rad(b0) + 0.009 * s, at(b0 - 0.006)], [rad((b0 + b1) / 2) + 0.006 * s, at((b0 + b1) / 2)], [rad(b1) + 0.011 * s, at(b1 + 0.006)], [rad(b1) + 0.001, at(b1)]], R), bc, null);
  for (const u of [b0, b1]) k.add(TOR(rad(u) + 0.008 * s, 0.0075 * s, Math.PI * 2, R), rim, trs(0, at(u), 0, Math.PI / 2, 0, 0));
  if (steel) {
    for (const u of [0.24, 0.35]) k.add(TOR(rad(u) + 0.0065 * s, 0.005 * s, Math.PI * 2, R), MAT.steelDark, trs(0, at(u), 0, Math.PI / 2, 0, 0), true);
    for (const u of [b0 + 0.04, b1 - 0.04]) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, r = rad(u) + 0.009 * s; k.add(SPH(6, 5), MAT.brass, trs(Math.cos(a) * r, at(u), Math.sin(a) * r, 0, 0, 0, 0.0075 * s), true); }
    // A team-coloured panel down the back of it.
    k.add(new THREE.CylinderGeometry(rad(0.3) + 0.016 * s, rad(0.2) + 0.016 * s, armLen * 0.2, N(8), 1, true, Math.PI / 2 - 0.45, 0.9), T.main, trs(0, at(0.3), 0, 0, sg < 0 ? 0.6 : Math.PI - 0.6, 0), true);
  } else if (L.id !== 'mole') {
    for (let i = 0; i < 4; i++) for (const d of [-1, 1]) { const u = b0 + 0.05 + i * 0.075, r = rad(u) + 0.0075 * s; k.add(BOX(0.036 * s, 0.006 * s, 0.006 * s), '#e2cfa4', trs(sg * 0.35 * r, at(u), 0.94 * r, 0, 0, d * 0.55), true); }
    k.add(new THREE.CylinderGeometry(rad(b1) + 0.004 * s, rad(b1) + 0.004 * s, armLen * 0.05, N(16), 1, true), T.trim, trs(0, at(b1 - 0.06), 0), true);
  }
  // Fur spilling out at the wrist end.
  const nt = DETAIL ? 9 : 6;
  for (let i = 0; i < nt; i++) { const a = (i / nt) * Math.PI * 2 + 0.3, r = rad(0.1) * 0.86; k.add(TUFT(), i % 2 ? L.fur : lighten(L.fur, 0.1), toward(Math.cos(a) * r, at(b0 - 0.01), Math.sin(a) * r, Math.cos(a) * 0.32, -1, Math.sin(a) * 0.32, 0.02 * s * gr, 0.052 * s, 0.012 * s, -a + Math.PI / 2)); }
  // Sleeve.
  k.add(LATHE([[0.001, at(0.6)], [0.086, at(0.6)], [0.088, at(0.72)], [0.084, at(1)], [0.001, at(1.04)]].map(([r, y]) => [r * s * gr, y]), R), mixHex(T.main, T.dark, 0.3), null);
  k.add(TOR(0.085 * s * gr, 0.015 * s * gr, Math.PI * 2, R), T.trim, trs(0, at(0.605), 0, Math.PI / 2, 0, 0));

  // The paw. On a wrist it turns with the weapon it holds; digits round the grip (the weapon's line), thumb over them.
  const pk = wrist ? new Kit() : k;
  const H = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => trs(x, handY + y, z, rx, ry, rz, sx, sy, sz);
  if (fingers) {
    pk.add(SPH(N(16), N(12)), handCol, H(0, 0, 0, 0, 0, 0, pr, pr * 0.9, pr));
    if (sg < 0) {
      // Two digits hook the string, one above the arrow and one below, with the thumb tucked behind.
      for (const z of [-1, 1]) pk.add(SPH(N(12), N(8)), digit, H(pr * 0.62, -pr * 0.62, z * pr * 0.46, 0, 0, -0.75, pr * 0.34, pr * 0.62, pr * 0.32));
      pk.add(SPH(N(12), N(8)), digit, H(pr * 0.5, pr * 0.3, pr * 0.55, 0, 0.3, -0.5, pr * 0.3, pr * 0.55, pr * 0.3));
    }
  } else {
    const grips = L.weapon !== 'pick' || sg < 0 ? !(L.weapon === 'swordShield' && sg > 0) || true : false, o = sg; // the back of the paw is out to this side
    pk.add(SPH(N(18), N(14)), handCol, H(o * pr * 0.2, pr * 0.14, 0, 0, 0, 0, pr * 0.86, pr * 0.84, pr * 0.98));
    pk.add(SPH(N(14), N(10)), handCol, H(o * pr * 0.34, -pr * 0.34, 0, 0, 0, 0, pr * 0.62, pr * 0.5, pr * 0.9));
    if (L.id === 'mole') {
      // A digger's spade of a paw, with claws.
      for (const z of [-0.66, 0, 0.66]) { pk.add(SPH(N(12), N(8)), digit, H(o * pr * 0.12, -pr * 0.78, z * pr, 0, 0, 0, pr * 0.5, pr * 0.42, pr * 0.34)); pk.add(CONE(pr * 0.17, pr * 0.62, 7), '#f6ead9', H(-o * pr * 0.2, -pr * 1.2, z * pr, Math.PI, 0, -o * 0.5)); }
      pk.add(SPH(N(12), N(8)), digit, H(-o * pr * 0.75, -pr * 0.1, pr * 0.5, 0, 0, 0.4 * o, pr * 0.36, pr * 0.52, pr * 0.36));
    } else if (grips) {
      for (const [z, r] of [[-0.6, 0.27], [0, 0.3], [0.6, 0.28]]) {
        // Round the grip: out from the knuckle, across the front and back under.
        const R0 = pr * 0.66, t0 = Math.PI + 0.2, len = 3.5;
        const g = TOR(R0, pr * r, len, N(16)); g.rotateZ(t0); if (o > 0) { g.scale(-1, 1, 1); const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; } g.computeVertexNormals(); }
        pk.add(g, digit, H(0, -pr * 0.06, z * pr));
        pk.add(SPH(N(10), N(8)), lighten(handCol, 0.12), H(o * R0 * 0.9, -pr * 0.3, z * pr, 0, 0, 0, pr * (r + 0.05), pr * (r + 0.07), pr * (r + 0.03)));
        const e = t0 + len, ex = Math.cos(e) * R0 * (o > 0 ? -1 : 1), eY = Math.sin(e) * R0;
        pk.add(SPH(N(8), N(6)), digit, H(ex, eY - pr * 0.06, z * pr, 0, 0, 0, pr * r));
        pk.add(CONE(pr * 0.13, pr * 0.34, 6), tipCol, H(ex * 0.8, eY + pr * 0.18, z * pr, 0, 0, 0.6 * o));
      }
      // Thumb, across the near side and over.
      pk.add(CAP(pr * 0.27, pr * 0.62), digit, H(-o * pr * 0.58, pr * 0.16, pr * 0.62, 0.25, 0, o * 0.5));
      pk.add(SPH(N(10), N(8)), digit, H(-o * pr * 0.36, -pr * 0.28, pr * 0.72, 0, 0, 0, pr * 0.3));
    }
  }
  const wk = wrist ? new Kit() : k;
  weaponOn(wk, L, T, sg, handY, s, ws);
  const group = k.build();
  group.userData.handY = handY;
  if (wk.shield) group.userData.shield = wk.shield;
  if (wrist) {
    const wg = pk.build(0.0026, V(0, handY, 0));
    wg.name = 'weapon';
    const blade = wk.build(0.0026, V(0, handY, 0));
    blade.position.set(0, 0, 0); blade.name = 'blade';
    wg.add(blade);
    group.add(wg);
    group.userData.weapon = wg; group.userData.blade = blade;
    if (L.weapon === 'crossbow' && sg < 0) {
      // The crossbow's loose parts, each its own mesh to show or hide: the bundle in the groove, the string drawn or let go.
      const cb = crossbowParts(s, ws);
      for (const [n, geo, bare] of [['bolt', cb.bundle, false], ['strD', cb.drawn, true], ['strS', cb.slack, true]]) { const kk = new Kit(); kk.addPainted(geo, bare); const g = kk.build(0.0022); g.name = n; blade.add(g); }
      blade.userData.nose = cb.nose;
    }
  }
  if (L.weapon === 'crossbow' && sg > 0) {
    // A bundle in the left paw, on its way from the back to the groove.
    const kk = new Kit(); kk.addPainted(stickBundle(0.3 * s * ws, 0.03 * s * ws, 7, 5).applyMatrix4(trs(0, handY - 0.03 * s, 0.03 * s, Math.PI / 2 - 0.3, 0, 0)));
    const g = kk.build(0.0022); g.name = 'carry'; g.visible = false; group.add(g);
  }
  const tips = weaponTips(speciesId, s)[sg < 0 ? 'R' : 'L'];
  if (tips) {
    group.userData.tip = tips[0].multiplyScalar(ws); group.userData.tip.y += handY;
    group.userData.tipBase = tips[1].multiplyScalar(ws); group.userData.tipBase.y += handY;
  }
  if (L.weapon === 'bow' && sg > 0) {
    const bow = buildBow(s, { ws, pr, pawCol: fingers ? digit : null });
    bow.position.set(0, handY, 0);
    bow.scale.setScalar(ws);
    group.add(bow);
  }
  return { group, reach: armLen + 0.02 * s };
}

// ---------------- the bow: limbs that flex, a string that follows the drawing paw ----------------
let stringMat = null;
function arrowGeometry() {
  return mergeGeometries([
    painted(CYL(0.009, 0.009, 0.82, 5), '#dcb987', trs(0, 0, 0.41, Math.PI / 2, 0, 0)),
    painted(CONE(0.022, 0.08, 5), MAT.steelDark, trs(0, 0, 0.86, Math.PI / 2, 0, 0)),
    painted(BOX(0.004, 0.045, 0.11), '#efe4cc', trs(0, 0.014, 0.07)),
    painted(BOX(0.045, 0.004, 0.11), '#efe4cc', trs(0, 0.014, 0.07)),
  ], false);
}

// The mallet a defender mends walls with, seen in first person: the haft runs along +Z from the paw.
// A leg for kicking in first person: hip at the origin, foot along local -Y, toes along local +Z.
export const LEG_LEN = 0.86;
export function buildLeg(speciesId, teamId) {
  const L = LOOKS[speciesId], T = TEAMS[teamId], k = new Kit(), n = LEG_LEN;
  k.add(CYL(0.115, 0.085, n * 0.5, 14), T.dark, trs(0, -n * 0.22, 0));
  k.add(TOR(0.088, 0.016, Math.PI * 2, 14), T.trim, trs(0, -n * 0.46, 0, Math.PI / 2, 0, 0));
  k.add(CYL(0.076, 0.06, n * 0.3, 12), L.fur, trs(0, -n * 0.58, 0));
  k.add(CYL(0.064, 0.058, n * 0.26, 12), L.dark, trs(0, -n * 0.82, 0));
  k.add(CONE(0.062, 0.07, 10), L.dark, trs(0, -n * 0.67, 0));
  k.add(SPH(14, 10), darken(L.dark, 0.12), trs(0, -n - 0.005, 0.06, 0, 0, 0, 0.075, 0.048, 0.125));
  for (const x of [-0.042, 0, 0.042]) k.add(SPH(8, 6), darken(L.dark, -0.1), trs(x, -n - 0.002, 0.165 - Math.abs(x) * 0.5, 0, 0, 0, 0.026, 0.03, 0.034));
  return k.build(0.0026);
}

export function buildMallet() {
  const k = new Kit();
  k.add(CYL(0.018, 0.023, 0.4, 7), MAT.wood, trs(0, 0, 0.13, Math.PI / 2, 0, 0));
  for (const z of [-0.03, 0.0, 0.03]) k.add(TOR(0.022, 0.004, Math.PI * 2, 8), MAT.leather, trs(0, 0, z), true);
  // The head: a short round of a branch, bark left on, its two faces sawn pale with the rings showing; bound to the
  // haft with cord, and a twig stub where a shoot was lopped.
  k.add(CYL(0.064, 0.068, 0.2, 9), mixHex(MAT.woodDark, '#5b3a22', 0.4), trs(0, 0, 0.31));
  for (const y of [-1, 1]) {
    k.add(CYL(0.058, 0.058, 0.012, 9), '#dfb67f', trs(0, y * 0.101, 0.31));
    k.add(CYL(0.036, 0.036, 0.006, 9), '#c08f57', trs(0, y * 0.108, 0.31), true);
    k.add(CYL(0.014, 0.014, 0.006, 7), '#dfb67f', trs(0, y * 0.111, 0.31), true);
  }
  for (const y of [-0.05, 0.05]) k.add(TOR(0.068, 0.009, Math.PI * 2, 12), MAT.rope, trs(0, y, 0.31, Math.PI / 2, 0, 0), true);
  k.add(CYL(0.012, 0.018, 0.035, 5), MAT.woodDark, trs(0.07, 0.02, 0.33, 0, 0, -Math.PI / 2));
  k.add(SPH(6, 4), '#7ea63f', trs(0.1, 0.02, 0.345, 0.4, 0, -1.1, 0.014, 0.004, 0.034));
  return k.build(0.0024);
}

// Grip at the origin in the paw; limbs run along local Z and bow away from the archer (-Y);
// the string sits on the archer's side (+Y). The arrow lies on top of the bow paw, against the side
// of the grip away from the string paw (+X).
export function buildBow(s, { ws = 1, pr = 0.06 * s, pawCol = null } = {}) {
  const R = 0.5 * s, a = Math.PI * 0.62;
  const bow = new THREE.Group();
  bow.name = 'bow';
  const k = new Kit();
  // (The same arc as ever, so the string and the draw fit; each tip flicked back, where the string's nocked.)
  const curl = 0.035 * s, limbAt = (t) => { const th = t * a / 2, e = Math.max(0, (Math.abs(t) - 0.8) / 0.2); return V(0, R * (1 - Math.cos(th)) - curl * e * e, R * Math.sin(th) * (1 + 0.03 * e * e)); };
  k.addPainted(taperTube(Array.from({ length: 15 }, (_, i) => limbAt(i / 7 - 1)), (t) => { const u = Math.abs(2 * t - 1); return 0.026 - 0.015 * u ** 1.4 + Math.sin(t * 23) * 0.0012; }, (t) => { const u = Math.abs(2 * t - 1); return u > 0.93 ? '#4a3626' : mixHex(MAT.wood, Math.sin(t * 31) > 0.3 ? '#c08d58' : MAT.woodDark, 0.22 + u * 0.12); }, 28, 7));
  // A shoot it never lost, one limb up, and the cord of the grip's binding.
  { const p = limbAt(0.46); for (const [rx, rz, c, l] of [[-0.5, 0.5, '#8fb548', 0.05], [0.4, -0.7, '#7ea63f', 0.042]]) k.add(SPH(6, 4), c, trs(p.x + 0.012, p.y - 0.01, p.z, rx, 0, rz, 0.018, l, 0.005)); }
  // The paw grips just under the middle, so the arrow on top of it crosses the bow near its centre; the
  // leather runs from under the paw to a little above the arrow.
  const fist = pr / ws, restZ = fist * 0.9 + 0.012, lift = restZ * 0.8; // the paw in the bow's own scale
  k.add(CYL(0.03, 0.03, restZ * 2.2, 8), MAT.leather, trs(0, 0, 0, Math.PI / 2, 0, 0));
  for (const z of [-0.8, -0.27, 0.27, 0.8]) k.add(TOR(0.031, 0.0045, Math.PI * 2, 8), darken(MAT.leather, 0.3), trs(0, 0, z * restZ), true);
  const tip = limbAt(1);
  for (const z of [-1, 1]) k.add(TOR(0.013, 0.004, Math.PI * 2, 7), MAT.rope, trs(0, tip.y + 0.006, z * (tip.z - 0.012)), true);
  const limbs = k.build(0.0024);
  limbs.name = 'limbs';
  limbs.position.z = lift;
  bow.add(limbs);
  if (pawCol) {
    const f = new Kit();
    // Digits come round the front of the grip and close on the string side; the knuckle of the
    // topmost one is the shelf the arrow lies on.
    for (const z of [-0.5, 0, 0.5]) f.add(SPH(10, 8), pawCol, trs(-fist * 0.62, -fist * 0.42, z * fist, 0, 0, 0.5, fist * 0.36, fist * 0.62, fist * 0.3));
    f.add(SPH(10, 8), pawCol, trs(fist * 0.36, -fist * 0.5, fist * 0.56, 0, 0, 0.3, fist * 0.4, fist * 0.55, fist * 0.3));
    bow.add(f.build(0.0024));
  }
  stringMat = stringMat || new THREE.MeshBasicMaterial({ color: '#efe4c8' });
  for (const n of ['str1', 'str2']) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.009, 1), stringMat);
    m.name = n; bow.add(m);
  }
  const ak = new Kit(); ak.addPainted(arrowGeometry());
  const arrow = ak.build(0.0016);
  arrow.name = 'arrow'; arrow.visible = false;
  bow.add(arrow);
  bow.userData = { tipY: tip.y, tipZ: tip.z, restX: 0.034, restZ, lift };
  updateBow(bow, 0, null, false);
  return bow;
}

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _d = new THREE.Vector3(), ZF = new THREE.Vector3(0, 0, 1);
function stretch(m, a, b) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-4;
  m.position.copy(a).addScaledVector(_d, 0.5);
  m.quaternion.setFromUnitVectors(ZF, _d.multiplyScalar(1 / len));
  m.scale.set(1, 1, len);
}

// flex 0..1 bends the limbs; `nock` (bow-local point, or null) is where the string is pulled to;
// `carried` is where the arrow's tail is when a paw is bringing it to the string.
export function updateBow(bow, flex, nock, showArrow, buzz = 0, carried = null) {
  const u = bow.userData;
  const limbs = bow.getObjectByName('limbs');
  const fy = 1 + 0.34 * flex, fz = 1 - 0.08 * flex;
  limbs.scale.set(1, fy, fz);
  const ty = u.tipY * fy, tz = u.tipZ * fz;
  const top = new THREE.Vector3(0, ty, u.lift + tz), bot = new THREE.Vector3(0, ty, u.lift - tz);
  const N = nock ? nock.clone() : new THREE.Vector3(0, ty + buzz, u.restZ);
  stretch(bow.getObjectByName('str1'), top, N);
  stretch(bow.getObjectByName('str2'), bot, N);
  const arrow = bow.getObjectByName('arrow');
  arrow.visible = !!showArrow;
  if (showArrow) {
    // Tail on the string, shaft resting on top of the bow paw.
    const tail = carried || N;
    arrow.position.copy(tail);
    _d.set(u.restX, 0, u.restZ).sub(tail);
    if (_d.lengthSq() < 1e-6) _d.set(0, -1, 0);
    arrow.quaternion.setFromUnitVectors(ZF, _d.normalize());
  }
}

// ---------------- poses and motion ----------------
// A pose is the direction from shoulder to paw, plus the direction the weapon points, in creature
// space (+z forward, +y up, +x the creature's left).
export const P = (a, w, h) => (h ? [V(...a).normalize(), V(...w).normalize(), V(...h).normalize()] : [V(...a).normalize(), V(...w).normalize()]);
export const POSES = {
  wolf: { r: { rest: P([-0.1, -0.8, 0.55], [0.05, 0.75, 0.65]) }, l: { rest: P([0.2, -0.62, 0.75], [0, 1, 0]), block: P([-0.05, -0.25, 0.97], [0, 1, 0]) } },
  // Two-handed: the right paw leads, near the head of the maul; the left is placed on the haft behind it (see HAFT).
  badger: { r: { rest: P([0.3, -0.35, 0.9], [-0.9, 0.38, -0.12]), block: P([0.25, 0.0, 0.97], [-0.97, 0.18, -0.05]), charge: P([0.25, -0.15, 0.95], [-0.95, 0.22, 0.05]) }, l: { rest: P([0.1, -0.4, 0.9], [0, 1, 0]) } },
  hare: { r: { rest: P([-0.2, -0.85, 0.45], [-0.1, 0.35, 0.93]), block: P([0.1, -0.4, 0.9], [0.9, 0.4, 0]) }, l: { rest: P([0.2, -0.85, 0.45], [0.1, 0.35, 0.93]), block: P([-0.1, -0.4, 0.9], [-0.9, 0.4, 0]) } },
  fox: {
    // While drawing, the body turns side-on (see animateCreature): the bow arm points along the
    // body's left (+x) at the target, and the string paw comes back to the chin on that same line.
    // Carried, both paws stay on the bow in front of the chest: the left under the arrow, the right
    // on the string.
    r: { rest: P([0.34, -0.7, 0.75], [0, 1, 0]), pull0: P([0.85, -0.2, 0.45], [0, 1, 0]), pull1: P([0.92, 0.36, 0.12], [0, 1, 0]) },
    l: { rest: P([0.1, -0.62, 0.85], [0.1, 1, 0.1]), aim: P([1, 0.06, 0.04], [0, 1, 0.12]) },
  },
  mole: { r: { rest: P([-0.3, -0.8, 0.45], [0.26, 0.88, 0.38]), block: P([-0.1, -0.35, 0.93], [1, 0.3, 0]) }, l: { rest: P([0.2, -0.9, 0.3], [0, 1, 0]), block: P([0.2, -0.4, 0.9], [0, 1, 0]) } },
  // The crossbow held level at the chest, pointing where the beaver looks (the third vector keeps the stock on top of
  // the fist); the left paw is placed under the fore-end in front of the right (see HAFT). Guarding, it's held across
  // the face like a bar. Loading, its nose dips while the left paw goes over the shoulder for the next bundle.
  beaver: {
    r: { rest: P([0.05, -0.75, 0.66], [0, 0.04, 1], [0, -1, 0.05]), aim: P([0.12, -0.58, 0.8], [0, 0.02, 1], [0, -1, 0.02]), block: P([0.3, -0.15, 0.94], [1, 0.12, 0.08], [0, -1, 0.1]), load: P([0.05, -0.8, 0.6], [0, -0.75, 0.66], [0, -0.66, -0.75]), dig: P([-0.05, -0.75, 0.66], [0, -0.85, 0.5], [0, -0.5, -0.86]) },
    l: { rest: P([0.1, -0.5, 0.86], [0, 1, 0]), reach: P([-0.3, 0.72, -0.62], [0, 1, 0]), shove: P([0.12, -0.55, 0.83], [0, -0.2, 1]) },
  },
};

// Melee combos: quick presses chain A, B and then C, a heavy blow with the whole body behind it;
// a held press draws back into L.ready and lets go in a lunging thrust (L). Each has a wind-up, a
// fast strike and a follow-through, aimed out at whoever is in front; `tw` turns the body into the
// blow (+ toward the creature's left) and `lean` tips it forward.
// Weapons sit square across the fist, so a key's weapon direction must be well off its arm direction
// (near-parallel keys leave it undefined, and the weapon flips). A heavy overhead blow goes from behind
// the back, over the top, and down in front.
const OVER_WIND = [[-0.1, 0.93, -0.3], [0.05, -0.28, -0.96]], OVER_STRIKE = [[0.05, -0.3, 0.95], [0, 0.95, 0.3]], OVER_FOLLOW = [[0.05, -0.92, 0.4], [0, 0.4, 0.92]];
const overhead = () => ({ wind: P(...OVER_WIND), strike: P(...OVER_STRIKE), follow: P(...OVER_FOLLOW) });
const lunge = () => ({ tw: 0, lean: 0.7, r: { ready: P([-0.25, -0.95, -0.12], [0, 0.15, 1]), wind: P([-0.25, -0.95, -0.2], [0, 0.15, 1]), strike: P([0.12, -0.12, 1], [0.04, 0.06, 1], [0, -1, 0.1]), follow: P([0.14, -0.2, 0.97], [0.04, 0.02, 1], [0, -1, 0.1]) } });
// The leaping blow: weapon slung behind the back while it's charged, brought over the top as they fall.
const leap = (l) => ({ tw: 0, lean: 1.1, leap: true, r: { ready: P([-0.25, 0.8, -0.35], [0.1, -0.35, -0.93]), ...overhead() }, ...(l ? { l } : {}) });
// How far the body is turned at each key of a blow, for each unit of its `tw`.
export const SWING_TW = { rest: 0, ready: 0, wind: -0.48, strike: 0.36, follow: 0.5 };
// A blow that comes over in one plane through the foe: tilted `tilt` degrees from upright (+ comes down from the right),
// with the haft at each key `a` degrees up from straight ahead (past 90, back over the shoulder), so the head travels at
// them and lands face first. Given as the world sees it, the body's turn at each key taken back out; the paw is turned
// square to the haft from the arm's line, so the haft goes exactly where it's put.
const _ya = V(0, 1, 0);
function chop(tilt, tw, lean, keys) {
  const T = (tilt * Math.PI) / 180, U = V(-Math.sin(T), Math.cos(T), 0), r = {};
  for (const [k, [arm, a]] of Object.entries(keys)) {
    const al = (a * Math.PI) / 180, back = -(SWING_TW[k] || 0) * tw, A = V(...arm).normalize();
    const h = V(0, 0, Math.cos(al)).addScaledVector(U, Math.sin(al)), line = A.clone().addScaledVector(h, -A.dot(h)).normalize();
    r[k] = [A, h, line].map((v) => v.applyAxisAngle(_ya, back));
  }
  return { tw, lean, r, face: V(Math.cos(T), Math.sin(T), 0) }; // (the axle it turns on: see FACING)
}
// A key with the paw turned square to the weapon (as near the arm's own line as that allows), so the weapon points
// exactly where it's put however the arm lies.
const PS = (a, w) => { const A = V(...a).normalize(), W = V(...w).normalize(); return [A, W, A.clone().addScaledVector(W, -A.dot(W)).normalize()]; };
// A key given as whoever the creature faces sees it: the body's turn at that key taken back out (as chop does), since
// every key is carried round with the chest. Without this a drawn-back arm goes round behind the body and out of sight.
const seen = (k, tw, pose) => pose.map((v) => v.applyAxisAngle(_ya, -SWING_TW[k] * tw));
// Creatures whose blows have been made big: up into the wind-up quickly and held there a moment before it's let go
// (swingPhase), and the view turning with them (game.js).
export const BIG_SWING = new Set(['wolf', 'badger', 'mole', 'hare']);
export const SWINGS = {
  wolf: {
    // Big blows, each a wind-up and then a cut from a top corner down to the opposite bottom one, meant to be read from in
    // front as well as from the side. A forehand: the sword goes up high and wide of the right shoulder, the body coiled
    // away behind the shield, then comes down across the whole body to low on the left with a step into it. A backhand the
    // other way, from up over the left shoulder down to low on the right. And the heavy one: the sword straight up
    // overhead, as tall as the wolf can make itself (wide for the first, tall for this), then down across everything
    // into a deep crouch. The shield goes forward as the sword goes back, and swings clear as it comes through.
    // The drawn-back keys and the ends are given as the foe sees them (seen); the keys at the moment of the blow, as the body's.
    // st: where the feet and the weight are, drawn back and struck (see STANCE); reach: how far the arm is out at each key.
    A: { tw: 1.3, lean: 1, reach: { wind: 1.04, strike: 1.16, follow: 1.1 },
      st: { wind: { r: -0.21, l: 0.12, wide: 1.15, low: 0 }, hit: { r: 0.2, l: -0.11, wide: 1.25, low: 0.13 } },
      r: { wind: seen('wind', 1.3, PS([-0.78, 0.58, -0.15], [-0.36, 0.88, -0.3])), strike: P([0.05, -0.12, 1], [0.1, 0.45, 0.89], [0.08, -0.88, 0.44]), follow: seen('follow', 1.3, PS([0.74, -0.66, 0.12], [0.7, -0.66, -0.28])) },
      l: { wind: P([0.22, -0.34, 0.92], [0, 1, 0]), strike: P([0.5, -0.62, 0.6], [0, 1, 0]), follow: P([0.62, -0.7, 0.36], [0.1, 1, 0]) } },
    B: { tw: -1.3, lean: 0.9, reach: { wind: 0.98, strike: 1.16, follow: 1.1 },
      st: { wind: { r: 0.15, l: -0.1, wide: 1.15, low: 0.01 }, hit: { r: -0.15, l: 0.17, wide: 1.25, low: 0.12 } },
      r: { wind: seen('wind', -1.3, PS([0.74, 0.32, 0.58], [0.5, 0.82, -0.28])), strike: P([-0.05, -0.12, 1], [-0.12, 0.4, 0.91], [0.05, -0.92, 0.4]), follow: seen('follow', -1.3, PS([-0.82, -0.55, 0.08], [-0.72, -0.64, -0.26])) },
      l: { wind: P([0.32, -0.8, 0.5], [0, 1, 0]), strike: P([0.3, -0.72, 0.62], [0, 1, 0]), follow: P([0.24, -0.6, 0.76], [0, 1, 0]) } },
    C: { tw: 1.75, lean: 1.1, reach: { wind: 1.1, strike: 1.18, follow: 1.12 },
      st: { wind: { r: -0.27, l: 0.17, wide: 1.3, low: 0 }, hit: { r: 0.27, l: -0.17, wide: 1.5, low: 0.19 } },
      r: { wind: seen('wind', 1.75, PS([-0.4, 0.9, -0.12], [-0.2, 0.93, -0.3])), strike: P([0.05, -0.16, 0.99], [0.2, 0.14, 0.97], [0.05, -0.97, 0.25]), follow: seen('follow', 1.75, PS([0.72, -0.68, 0.12], [0.66, -0.72, -0.2])) },
      l: { wind: seen('wind', 1.75, P([0.2, -0.35, 0.9], [0, 1, 0])), strike: P([0.6, -0.52, 0.6], [0, 1, 0]), follow: P([0.72, -0.6, 0.3], [0.1, 1, 0]) } },
    L: { ...lunge(), l: { ready: P([0.2, -0.5, 0.85], [0, 1, 0]), wind: P([0.2, -0.5, 0.85], [0, 1, 0]), strike: P([0.45, -0.7, 0.5], [0, 1, 0]), follow: P([0.45, -0.7, 0.5], [0, 1, 0]) } },
  },
  // Each blow comes over at the foe in one plane through them, so the head drives at them face first (see chop).
  badger: {
    // Down across from over the right shoulder; back down across from over the left; the great one from higher and
    // further back on the right, down across the whole front; and the leap, straight down. The left paw goes wherever the haft does.
    A: chop(30, 0.8, 0.7, { wind: [[-0.5, 0.85, -0.1], 125], strike: [[0.3, 0.12, 0.95], 42], follow: [[0.6, -0.66, 0.45], -22] }),
    B: chop(-34, -0.8, 0.7, { wind: [[0.45, 0.88, 0], 125], strike: [[0.12, 0.12, 0.98], 42], follow: [[-0.55, -0.66, 0.5], -12] }),
    C: chop(45, 1.2, 0.5, { wind: [[-0.62, 0.74, -0.25], 135], strike: [[0.02, 0.05, 1], 40], follow: [[0.7, -0.5, 0.5], -30] }),
    L: { ...chop(0, 0.2, 0.55, { ready: [[0.1, 0.8, 0.15], 165], wind: [[0.05, 0.95, 0.05], 120], strike: [[0.22, 0.08, 0.97], 36], follow: [[0.22, -0.62, 0.75], -14] }), leap: true },
  },
  hare: {
    // Quick cuts, each knife from up at its own shoulder down across to the far hip: the right, the left, then both at
    // once, crossing. (Keys drawn back and followed through are as the foe sees them: seen.)
    A: { tw: 0.9, lean: 0.8, r: { wind: seen('wind', 0.9, PS([-0.72, 0.6, -0.1], [-0.3, 0.9, -0.3])), strike: P([0.1, -0.08, 1], [0.08, 0.35, 0.93]), follow: seen('follow', 0.9, PS([0.7, -0.66, 0.25], [0.6, -0.55, 0.58])) } },
    B: { tw: -0.9, lean: 0.8, l: { wind: seen('wind', -0.9, PS([0.72, 0.6, -0.1], [0.3, 0.9, -0.3])), strike: P([-0.1, -0.08, 1], [-0.08, 0.35, 0.93]), follow: seen('follow', -0.9, PS([-0.7, -0.66, 0.25], [-0.6, -0.55, 0.58])) } },
    C: { tw: 0, lean: 1, r: { wind: PS([-0.62, 0.72, 0.1], [-0.3, 0.9, -0.3]), strike: P([0.14, -0.1, 0.98], [0.1, 0.3, 0.95]), follow: PS([0.6, -0.7, 0.4], [0.55, -0.55, 0.62]) },
      l: { wind: PS([0.62, 0.72, 0.1], [0.3, 0.9, -0.3]), strike: P([-0.14, -0.2, 0.97], [-0.1, 0.3, 0.95]), follow: PS([-0.6, -0.7, 0.4], [-0.55, -0.55, 0.62]) } },
    L: { tw: 0, lean: 0.8, r: { ready: P([-0.3, -0.95, -0.1], [0, 0.15, 1]), wind: P([-0.3, -0.95, -0.18], [0, 0.15, 1]), strike: P([-0.1, -0.05, 1], [0.02, 0.04, 1], [0, -1, 0.1]), follow: P([-0.12, -0.15, 0.98], [0.02, 0, 1], [0, -1, 0.1]) },
      l: { ready: P([0.3, -0.95, -0.1], [0, 0.15, 1]), wind: P([0.3, -0.95, -0.18], [0, 0.15, 1]), strike: P([0.1, -0.05, 1], [-0.02, 0.04, 1], [0, -1, 0.1]), follow: P([0.12, -0.15, 0.98], [-0.02, 0, 1], [0, -1, 0.1]) } },
  },
  mole: {
    // The pick as the wolf's sword, and read the same way from in front: up high and wide of the right shoulder and down
    // across to low on the left; back from up over the left shoulder down to low on the right; and the great one from
    // straight up overhead, down across everything into a crouch. (Drawn-back keys and the ends as the foe sees them.)
    A: { tw: 1.15, lean: 0.9, reach: { wind: 1.04, strike: 1.14, follow: 1.08 },
      st: { wind: { r: -0.14, l: 0.08, wide: 1.1, low: 0 }, hit: { r: 0.13, l: -0.07, wide: 1.2, low: 0.09 } },
      r: { wind: seen('wind', 1.15, PS([-0.78, 0.58, -0.15], [-0.36, 0.88, -0.3])), strike: P([0.05, -0.12, 1], [0.1, 0.55, 0.83], [0.08, -0.83, 0.55]), follow: seen('follow', 1.15, PS([0.74, -0.66, 0.12], [0.8, -0.4, -0.2])) } },
    B: { tw: -1.15, lean: 0.85, reach: { wind: 0.98, strike: 1.14, follow: 1.08 },
      st: { wind: { r: 0.1, l: -0.07, wide: 1.1, low: 0.01 }, hit: { r: -0.1, l: 0.12, wide: 1.2, low: 0.08 } },
      r: { wind: seen('wind', -1.15, PS([0.74, 0.32, 0.58], [0.5, 0.82, -0.28])), strike: P([-0.05, -0.12, 1], [-0.12, 0.5, 0.86], [0.05, -0.86, 0.5]), follow: seen('follow', -1.15, PS([-0.82, -0.55, 0.08], [-0.8, -0.4, -0.2])) } },
    C: { tw: 1.5, lean: 1.2, reach: { wind: 1.1, strike: 1.16, follow: 1.1 },
      st: { wind: { r: -0.18, l: 0.12, wide: 1.2, low: 0 }, hit: { r: 0.18, l: -0.12, wide: 1.4, low: 0.14 } },
      r: { wind: seen('wind', 1.5, PS([-0.4, 0.9, -0.12], [-0.2, 0.93, -0.3])), strike: P([0.05, -0.16, 0.99], [0.2, 0.3, 0.93], [0.05, -0.95, 0.3]), follow: seen('follow', 1.5, PS([0.72, -0.68, 0.12], [0.75, -0.5, -0.2])) } },
    L: leap(),
  },
};
export const SWING_KEYS = ['A', 'B', 'C', 'L', 'A']; // (a riposte, step 4, is a quick first blow)
// A maul's head (a pick's, a sword's edge) is turned about its haft so that it meets the blow face first. Each swing has the axle it
// turns on; the head, along the weapon's local Y, lies across that and the haft. The badger's come from the planes its
// blows are swung in; the others' are measured from the swings as they play (tools/scratch/face-audit.mjs prints them;
// the wolf's are from its sword's path in a running game, a foe swinging at the view): measure again if those change. At rest it's held side-on, but for the maul, which is held as for its first blow (A) so it
// needn't turn in the paws as that starts (tools/scratch/maul-rest.mjs measures it: again if A or the rest pose change).
const BS = SWINGS.badger;
export const FACING = { badger: { A: BS.A.face, B: BS.B.face, C: BS.C.face, L: BS.L.face, rest: (164 * Math.PI) / 180, at: 0.66 },
  wolf: { A: V(0.42, 0.76, -0.5), B: V(0.15, -0.77, 0.62), C: V(0.2, 0.78, -0.6), rest: 0, at: 0.55 }, mole: { A: V(0.51, 0.71, -0.49), B: V(0.24, -0.74, 0.63), C: V(0.31, 0.75, -0.58), L: V(1, 0, 0), rest: 0, at: 0.54 } };
const _ry = V(0, 0, 0), _rf = V(0, 0, 0), _rh = V(0, 0, 0);
// How far to turn a weapon held at `q` about its haft so that its head lies along the blow.
export function rollOf(q, axle) {
  _rh.set(0, 0, 1).applyQuaternion(q); _ry.set(0, 1, 0).applyQuaternion(q);
  _rf.crossVectors(axle, _rh);
  return Math.atan2(_rf.dot(_rh.cross(_ry)), _rf.dot(_ry));
}
// Follow that (either end of the head will do, so half a turn is no turn), easing over when what is asked for changes.
export function rollTo(st, mode, want, dt, rate) {
  const near = (a, b) => a + Math.PI * Math.round((b - a) / Math.PI);
  if (st.mode !== mode) { const at = st.at ?? want; st.want = near(want, at); st.off = st.mode === undefined ? 0 : at - st.want; st.mode = mode; }
  else st.want = near(want, st.want);
  st.off *= Math.exp(-rate * dt);
  return (st.at = st.want + st.off);
}
// Two-handed weapons: how far behind the leading paw the other may hold the haft [nearest, furthest], in metres.
export const HAFT = { badger: [0.12, 0.36], beaver: [-0.34, -0.18] };

export const easeInOut = (x) => x * x * (3 - 2 * x);
export const easeIn = (x) => x * x;
export const easeOut = (x) => 1 - (1 - x) * (1 - x);

// Where a swing is at time t: the two keys to blend and how far. The strike is fast and centred on
// the end of the wind-up, which is the moment the server lands the hit.
// landed: the weapon is a third of the way through its follow at the end of the wind-up, the instant the blow lands
// (rather than only halfway into the strike). For a creature seen from outside: its hit is drawn at that instant and
// it's held there a beat, so that's the pose to be caught in, weapon across the one it hit.
// How long the blow itself and its follow-through take to draw, in seconds, and how much of the blow is drawn before the
// moment it lands: [strike, follow, lead]. A big blow is a long wind-up and then a quick cut: the wind-up (the rest of
// the weapon's `windup`) is what's read, and the cut is over in a few frames, its path shown by the smear. Most of it
// comes before the landing, so the blade is on its foe when the hit shows.
export const swingTimes = (quick, heavy, big) => (big ? (quick ? (heavy ? [0.07, 0.11, 0.8] : [0.055, 0.085, 0.75]) : heavy ? [0.12, 0.2, 0.8] : [0.09, 0.14, 0.8]) : quick ? [0.07, 0.08, 0.5] : heavy ? [0.15, 0.18, 0.5] : [0.11, 0.13, 0.5]);
export function swingPhase(t, windup, recover, quick = false, heavy = false, landed = false, big = false) {
  let [strikeT, followT, lead] = swingTimes(quick, heavy, big);
  let windEnd = Math.max(0.03, windup - strikeT * lead);
  if (landed) { const T = Math.max(0.05, windup - followT * 0.3); strikeT = Math.min(strikeT, T * (big ? 0.42 : 0.55)); windEnd = T - strikeT; }
  // big: drawn back quickly at first and easing into the top, there for the last third of it, so the drawn-back pose is
  // held to be seen before it goes.
  if (big && t < windEnd) { const u = 1 - t / windEnd; return ['rest', 'wind', 1 - u * u]; }
  if (t < windEnd) return ['rest', 'wind', easeInOut(t / windEnd)];
  t -= windEnd;
  if (t < strikeT) return ['wind', 'strike', easeIn(t / strikeT)];
  t -= strikeT;
  if (t < followT) return ['strike', 'follow', easeOut(t / followT)];
  t -= followT;
  const rest = Math.max(0.12, windup + recover - windEnd - strikeT - followT);
  return ['follow', 'rest', easeInOut(Math.min(1, t / rest))];
}

// Turn unit vector a toward b by fraction t along the great circle (never collapses, even when
// a and b point opposite ways, which straight blending does).
const _qa = new THREE.Quaternion(), _qi = new THREE.Quaternion();
export function slerpDir(a, b, t, out = new THREE.Vector3()) {
  _qa.setFromUnitVectors(a, b);
  _qi.identity().slerp(_qa, t);
  return out.copy(a).applyQuaternion(_qi);
}
// (A pose's third part, if it has one, is the paw's own line when that isn't the arm's.)
export const slerpPose = (a, b, t) => { const o = [slerpDir(a[0], b[0], t), slerpDir(a[1], b[1], t)]; if (a[2] || b[2]) o.push(slerpDir(a[2] || a[0], b[2] || b[0], t)); return o; };

export const CHARGE_R = P([-0.05, -0.25, 1], [0, 0.4, 1]), CHARGE_L = P([0.05, -0.25, 1], [0, 0.4, 1]);
export const LIMP = P([0, -1, 0.2], [0, 0, 1]);
// On the ground: face down, so the creature's front is the earth and its up is ahead. Each paw reaches out ahead
// and drags back in turn, the weapon trailing flat beside it.
export const CRAWL = { r: [P([-0.22, 0.82, 0.5], [-0.9, 0.3, -0.1]), P([-0.45, -0.1, 0.75], [-0.85, -0.45, 0.1])], l: [P([0.22, 0.82, 0.5], [0.9, 0.3, -0.1]), P([0.45, -0.1, 0.75], [0.85, -0.45, 0.1])] };
export const SPRAWL_R = P([-0.9, 0.25, 0.1], [-0.3, 0.9, 0.2]), SPRAWL_L = P([0.9, 0.25, 0.1], [0.3, 0.9, 0.2]);
// Both paws down on a friend.
export const HELP_R = P([-0.02, -0.62, 0.78], [0.6, 0.6, 0.3]), HELP_L = P([0.02, -0.62, 0.78], [-0.6, 0.6, 0.3]);
export const FALLEN = { back: [-1.5, 0], front: [1.5, 0], left: [0, 1.45], right: [0, -1.45] };
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
// Hammering at a wall: raised, then down on it.
export const HAMMER_UP = P([-0.05, 0.55, 0.75], [0, 0.75, -0.65]), HAMMER_DN = P([0.08, -0.55, 0.83], [0, 0.72, 0.69]);
export const hammerAt = (t) => { const p = (t * 2.9) % 1; return p < 0.55 ? easeInOut(p / 0.55) : p < 0.7 ? 1 - easeOut((p - 0.55) / 0.15) : 0; };
export const QUIVER_R = P([0.25, 0.7, -0.68], [0, 1, 0]);
// Round won: both paws thrown up, weapon to the sky, pumping.
// Round lost: arms hang a little behind, blades trailing toward the ground.
export const SLUMP_R = P([-0.12, -0.85, -0.45], [0, -0.55, 0.83]), SLUMP_L = P([0.12, -0.85, -0.45], [0, -0.55, 0.83]);
// The weapon sits across the fist, so a skyward blade needs the arm reaching forward and up.
export const CHEER_R0 = P([-0.3, 0.75, 0.6], [-0.05, 0.62, -0.78]), CHEER_R1 = P([-0.3, 0.45, 0.85], [-0.05, 0.88, -0.47]);
export const CHEER_L0 = P([0.3, 0.75, 0.6], [0.05, 0.62, -0.78]), CHEER_L1 = P([0.3, 0.45, 0.85], [0.05, 0.88, -0.47]);
// Habits (see animateCreature).
export const RAP_OUT = P([-0.1, -0.35, 0.95], [0.35, 0.85, 0.35]), RAP_IN = P([0.22, -0.32, 0.92], [0.8, 0.55, 0.1]), RAP_L = P([-0.08, -0.4, 0.92], [0.1, 1, 0]), PROP = P([0.4, -0.42, 0.85], [-0.05, -0.98, 0.15], [0.1, 0.16, 0.98]), FLIP_R = P([-0.25, -0.55, 0.8], [0, 0.4, 0.92]), FLIP_L = P([0.25, -0.55, 0.8], [0, 0.4, 0.92]), GOGGLE = P([-0.35, 0.75, 0.6], [0, 0.4, -0.9]);
export const KEG_BACK = P([0.25, 0.9, -0.35], [0, 0.35, 0.94]), KEG_FWD = P([-0.1, 0.1, 1], [0, 1, 0]), HOWL_R = P([-0.72, 0.5, 0.48], [-0.35, 0.93, 0.1], [-0.6, -0.25, 0.75]), HOWL_L = P([0.85, -0.05, 0.5], [0, 1, 0.1]), SMOKE_UP = P([-0.35, 0.75, 0.55], [0, 0.6, -0.8]), SMOKE_DN = P([-0.1, -0.72, 0.7], [0, 0.7, 0.72]);

// Fast graphics use coarser shapes.
export let DETAIL = true;
export function setCreatureDetail(high) { DETAIL = !!high; }

// A sword blade along +Z from z = 0, in one piece: a flattened six-sided section (a narrow flat down
// the middle with a darker fuller, bevelled out to the two edges) running straight, then curving in
// to a point. Width along X, thickness along Y; vertex-coloured so the facets read under toon light.
function bladeGeometry(len, w, th) {
  const st = [0, 0.22, 0.45, 0.66, 0.8, 0.86, 0.91, 0.95, 0.98, 1];
  const F = 0.3;
  const ring = st.map((u) => {
    let hw = (w / 2) * (1 - 0.2 * Math.min(u, 0.8) / 0.8), ht = (th / 2) * (1 - 0.3 * u);
    if (u > 0.8) { const k = Math.cos(((u - 0.8) / 0.2) * Math.PI / 2); hw *= Math.pow(k, 0.65); ht *= Math.pow(k, 0.5); }
    return [[hw, 0], [hw * F, ht], [-hw * F, ht], [-hw, 0], [-hw * F, -ht], [hw * F, -ht]].map(([x, y]) => [x, y, u * len]);
  });
  const bevel = new THREE.Color('#e4eaee'), flat = new THREE.Color(MAT.steel), fuller = new THREE.Color('#87929a');
  const pos = [], col = [], idx = [];
  for (let i = 0; i < st.length - 1; i++) {
    for (let j = 0; j < 6; j++) {
      const a = ring[i][j], b = ring[i][(j + 1) % 6], c = ring[i + 1][(j + 1) % 6], d = ring[i + 1][j];
      const n = pos.length / 3;
      pos.push(...a, ...b, ...c, ...d);
      const isFlat = j === 1 || j === 4;
      const cc = isFlat ? (st[i + 1] <= 0.66 ? fuller : flat) : bevel;
      for (let q = 0; q < 4; q++) col.push(cc.r, cc.g, cc.b);
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A bundle of sticks bound together, standing along Y about its middle: bark down the length, pale cut ends.
export function stickBundle(len, r, n = 7, seed = 1) {
  let q = seed * 9301 + 49297;
  const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.5, d = i === 0 ? 0 : r * (0.45 + rnd() * 0.45);
    const l = len * (0.82 + rnd() * 0.18), rr = r * (0.2 + rnd() * 0.1), dy = (rnd() - 0.5) * len * 0.1;
    const bark = ['#7a5232', '#6b472b', '#8a6038', '#5f3f26'][i % 4];
    const g = new THREE.CylinderGeometry(rr * 0.9, rr, l, 6, 1);
    parts.push(paintBy(g, (x, y) => (Math.abs(y) > l * 0.49 ? '#e0c08a' : bark), trs(Math.cos(a) * d, dy, Math.sin(a) * d, (rnd() - 0.5) * 0.08, 0, (rnd() - 0.5) * 0.08)));
  }
  return mergeGeometries(parts);
}

// The beaver's crossbow, in a paw's weapon space (the paw on the grip at the origin, pointing along +Z, the stock on
// top of the fist): the stock and bow, and apart from them the bundle in the groove and the string drawn or let go,
// so each can be shown or hidden.
export function crossbowParts(s = 1, ws = 1) {
  const k = s * ws, M = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => trs(x * k, y * k, z * k, rx, ry, rz, sx * k, sy * k, sz * k);
  const body = [];
  const add = (geo, color, m, bare = false) => body.push([geo, color, m, bare]);
  // Stock: a squared tiller with a heavier butt behind the fist, a grip under it, and a groove along the top.
  add(BOX(0.052, 0.062, 0.6), MAT.wood, M(0, 0.05, 0.12));
  add(BOX(0.066, 0.1, 0.17), MAT.woodDark, M(0, 0.04, -0.24, 0.14, 0, 0));
  add(BOX(0.042, 0.1, 0.055), MAT.woodDark, M(0, -0.012, -0.02, 0.22, 0, 0));
  add(BOX(0.02, 0.008, 0.5), '#4a3020', M(0, 0.082, 0.17), true);
  add(BOX(0.008, 0.05, 0.016), MAT.brass, M(0, 0.005, 0.07, -0.3, 0, 0));
  add(SPH(8, 6), MAT.brass, M(0, 0.086, 0.035, 0, 0, 0, 0.018, 0.012, 0.018));
  for (const z of [-0.08, 0.3]) add(BOX(0.06, 0.07, 0.016), MAT.steelDark, M(0, 0.05, z));
  // The bow across the front: thick in the middle, tapering to the tips, bound on with cord; a stirrup below the nose.
  const tip = 0.3, bowZ = 0.4;
  const bow = taperTube([V(-tip, 0.07, bowZ - 0.07), V(-tip * 0.5, 0.068, bowZ - 0.012), V(0, 0.066, bowZ), V(tip * 0.5, 0.068, bowZ - 0.012), V(tip, 0.07, bowZ - 0.07)].map((v) => v.multiplyScalar(k)),
    (t) => (0.019 + 0.01 * (1 - Math.abs(2 * t - 1) ** 2)) * k, (t) => (Math.abs(2 * t - 1) < 0.14 || Math.abs(2 * t - 1) > 0.88 ? MAT.brass : '#a8672e'), 22, 8);
  body.push([bow, null, null, false]);
  for (const x of [-tip, tip]) add(SPH(8, 6), MAT.brass, M(x, 0.07, bowZ - 0.07, 0, 0, 0, 0.027));
  add(TOR(0.045, 0.009, Math.PI * 1.2, 10), MAT.steelDark, M(0, 0.03, bowZ + 0.05, 0, 0, Math.PI * 0.9));
  // String: drawn back to the latch (loaded), or straight across between the tips (let go).
  const cord = (a, b) => { const d = b.clone().sub(a), l = d.length(); const g = CYL(0.0045 * k, 0.0045 * k, l, 4); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g; };
  const L0 = V(-tip, 0.07, bowZ - 0.07).multiplyScalar(k), R0 = V(tip, 0.07, bowZ - 0.07).multiplyScalar(k), latch = V(0, 0.088, 0.04).multiplyScalar(k);
  const drawn = mergeGeometries([cord(L0, latch), cord(latch, R0)].map((g) => painted(g, '#efe3c4')));
  const slack = painted(cord(L0, R0), '#efe3c4');
  // A bundle of sticks in the groove, bound twice.
  const bundle = mergeGeometries([
    stickBundle(0.36 * k, 0.032 * k, 7, 3).applyMatrix4(trs(0, 0.108 * k, 0.2 * k, Math.PI / 2, 0, 0)),
    ...[0.1, 0.29].map((z) => painted(TOR(0.03 * k, 0.006 * k, Math.PI * 2, 10), MAT.rope, trs(0, 0.108 * k, z * k))),
  ]);
  return { body, drawn, slack, bundle, nose: V(0, 0.108 * k, 0.4 * k) };
}

// Weapons modelled along the arm's local -Y (the paw) and pointing along local +Z.
function weaponOn(k, L, T, sg, handY, s, ws = 1) {
  // Weapon parts are placed relative to the paw, then scaled about it.
  const base = new THREE.Matrix4().makeTranslation(0, handY, 0).multiply(new THREE.Matrix4().makeScale(ws, ws, ws));
  const hand = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => base.clone().multiply(trs(x, y, z, rx, ry, rz, sx, sy, sz));
  switch (L.weapon) {
    case 'swordShield':
      if (sg < 0) {
        // Held as a real sword is: the edges line up with the knuckles (along the arm, local Y), so the
        // edge leads a cut and the crossguard runs the same way.
        k.add(CYL(0.017, 0.015, 0.15, 10), MAT.leather, hand(0, 0, 0, Math.PI / 2, 0, 0));
        for (const z of [-0.06, -0.035, -0.01, 0.015, 0.04]) k.add(TOR(0.0165, 0.0035, Math.PI * 2, 10), darken(MAT.leather, 0.3), hand(0, 0, z, 0.25, 0, 0), true);
        k.add(BOX(0.032, 0.075, 0.036), MAT.brass, hand(0, 0, 0.085));
        // (The guard is two leaves, veined, curling toward the blade; the pommel an acorn in its cup. Woodland smithing.)
        for (const sy of [-1, 1]) {
          k.add(SPH(6, 4), MAT.brass, hand(0, sy * 0.082, 0.096, sy * 0.3, 0, 0, 0.012, 0.062, 0.027));
          for (const x of [-1, 1]) k.add(BOX(0.003, 0.094, 0.004), darken(MAT.brass, 0.28), hand(x * 0.0115, sy * 0.08, 0.096, sy * 0.3, 0, 0), true);
        }
        k.add(SPH(10, 8), T.main, hand(0, 0, 0.085, 0, 0, 0, 0.0185, 0.017, 0.015));
        k.addPainted(bladeGeometry(0.71, 0.078, 0.018).applyMatrix4(hand(0, 0, 0.1, 0, 0, Math.PI / 2)));
        k.add(SPH(10, 6), darken(MAT.brass, 0.28), hand(0, 0, -0.086, 0, 0, 0, 0.032, 0.032, 0.019));
        k.add(TOR(0.03, 0.005, Math.PI * 2, 12), MAT.brass, hand(0, 0, -0.092), true);
        k.add(SPH(10, 8), lighten(MAT.brass, 0.12), hand(0, 0, -0.108, 0, 0, 0, 0.026, 0.026, 0.036));
        k.add(SPH(6, 4), darken(MAT.brass, 0.28), hand(0, 0, -0.146, 0, 0, 0, 0.007), true);
      } else {
        // The shield's face runs across the forearm, so its axis follows the arm (local Y). Planked behind, with two
        // battens and a strap; painted in front, with an iron rim, studs and a boss.
        const R = 0.325 * s;
        // (Where the planked back is, for the wear drawn on it in first person.)
        k.shield = { m: hand(0, 0.0006, 0.02), r: R * 0.96 };
        for (let i = -3; i <= 3; i++) {
          const x = i * R * 0.286, hw = R * 0.139, hl = Math.sqrt(Math.max(0, (R * 0.985) ** 2 - (Math.abs(x) + hw * 0.4) ** 2));
          if (hl > 0.03) k.add(BOX(hw * 2, 0.026, hl * 2), i % 2 ? MAT.wood : darken(MAT.wood, 0.1), hand(x, -0.014, 0.02), true);
        }
        k.add(CYL(R, R, 0.02, 30), MAT.wood, hand(0, -0.022, 0.02));
        for (const z of [-0.52, 0.52]) k.add(BOX(R * 1.5, 0.02, 0.045 * s), MAT.woodDark, hand(0, 0.006, 0.02 + z * R), true);
        k.add(BOX(0.052 * s, 0.034, R * 1.04), MAT.leather, hand(0.055 * s, 0.012, 0.02), true);
        for (const z of [-0.5, 0.5]) k.add(SPH(6, 5), MAT.brass, hand(0.055 * s, 0.03, 0.02 + z * R, 0, 0, 0, 0.014 * s), true);
        k.add(TOR(R * 1.0, 0.022 * s, Math.PI * 2, 34), MAT.brass, hand(0, -0.03, 0.02, Math.PI / 2, 0, 0));
        k.add(CYL(R * 0.95, R * 0.97, 0.026, 30), T.main, hand(0, -0.044, 0.02));
        k.add(CYL(R * 0.95, R * 0.95, 0.01, 24, false, 0.25 * Math.PI, 0.5 * Math.PI), T.dark, hand(0, -0.054, 0.02), true);
        k.add(CYL(R * 0.95, R * 0.95, 0.01, 24, false, 1.25 * Math.PI, 0.5 * Math.PI), T.dark, hand(0, -0.054, 0.02), true);
        for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; k.add(SPH(6, 5), MAT.brass, hand(Math.cos(a) * R * 0.86, -0.058, 0.02 + Math.sin(a) * R * 0.86, 0, 0, 0, 0.016 * s, 0.011 * s, 0.016 * s), true); }
        k.add(TOR(R * 0.34, 0.012 * s, Math.PI * 2, 20), MAT.brass, hand(0, -0.058, 0.02, Math.PI / 2, 0, 0), true);
        k.add(SPH(16, 10), '#a58342', hand(0, -0.056, 0.02, 0, 0, 0, 0.083 * s, 0.062 * s, 0.083 * s));
        k.add(SPH(8, 6), lighten(MAT.brass, 0.15), hand(0, -0.056 - 0.064 * s, 0.02, 0, 0, 0, 0.022 * s, 0.03 * s, 0.022 * s));
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.add(SPH(5, 4), '#8a6c34', hand(Math.cos(a) * 0.057 * s, -0.056 - 0.04 * s, 0.02 + Math.sin(a) * 0.057 * s, 0, 0, 0, 0.012 * s), true); }
        // Three leaves laid round the boss (whichever way up the shield's held, they sit right), each with its vein.
        for (let i = 0; i < 3; i++) {
          const ph = Math.PI / 2 + (i * Math.PI * 2) / 3, cx = Math.cos(ph) * R * 0.6, cz = 0.02 + Math.sin(ph) * R * 0.6;
          k.add(SPH(6, 4), '#efe2bd', hand(cx, -0.058, cz, 0, Math.PI / 2 - ph, 0, R * 0.125, 0.007, R * 0.27));
          k.add(BOX(0.005 * s, 0.004, R * 0.42), T.dark, hand(cx, -0.0655, cz, 0, Math.PI / 2 - ph, 0), true);
        }
        // Cord round the rim, a turn between each pair of studs.
        for (let i = 0; i < 10; i++) { const a = ((i + 0.5) / 10) * Math.PI * 2; k.add(TOR(0.027 * s, 0.006 * s, Math.PI * 2, 8), MAT.rope, hand(Math.cos(a) * R, -0.03, 0.02 + Math.sin(a) * R, 0, -a, 0), true); }
      }
      break;
    case 'maul':
      if (sg < 0) {
        // A long haft, with room behind the right paw for the left.
        // (Longer still in first person, where it's drawn small.)
        const butt = ws < 1 ? 0.54 : 0.4;
        k.add(CYL(0.026, 0.028, (0.72 + butt) * s, 12), MAT.wood, hand(0, 0, ((0.72 - butt) / 2) * s, Math.PI / 2, 0, 0));
        k.add(CYL(0.033, 0.03, 0.06 * s, 12), MAT.steelDark, hand(0, 0, (0.02 - butt) * s, Math.PI / 2, 0, 0));
        for (const z of [0.18 - butt, -0.1, 0.06]) k.add(CYL(0.031, 0.031, 0.08 * s, 12), MAT.leather, hand(0, 0, z * s, Math.PI / 2, 0, 0));
        // Oak head, bevelled, running along local Y (the way the blow travels; see rollOf), both faces capped and banded
        // in iron on the same eight sides.
        const hz = 0.68 * s, m = 0.88 * s, hw = 0.19 * m;
        k.add(CYL(0.14 * m, 0.14 * m, hw * 1.8, 8), mixHex(MAT.woodDark, MAT.wood, 0.35), hand(0, 0, hz, 0, Math.PI / 8, 0));
        for (const y of [-1, 1]) {
          k.add(CYL(0.158 * m, 0.158 * m, 0.07 * m, 8), '#7d868c', hand(0, y * hw * 0.84, hz, 0, Math.PI / 8, 0));
          k.add(CYL(0.108 * m, 0.152 * m, 0.046 * m, 8), '#9aa3a8', hand(0, y * (hw * 0.84 + 0.057 * m), hz, y > 0 ? 0 : Math.PI, Math.PI / 8, 0));
          for (let i = 0; i < 8; i += 2) { const a = (i / 8) * Math.PI * 2; k.add(SPH(6, 5), '#9aa4aa', hand(Math.sin(a) * 0.148 * m, y * hw * 0.84, hz + Math.cos(a) * 0.148 * m, 0, 0, 0, 0.015 * m), true); }
        }
        k.add(BOX(0.085 * m, 0.085 * m, 0.03 * m), MAT.brass, hand(0, 0, hz + 0.135 * m, 0, 0, Math.PI / 4));
        for (const x of [-1, 1]) k.add(BOX(0.018 * m, 0.085 * m, 0.085 * m), MAT.brass, hand(x * 0.13 * m, 0, hz, Math.PI / 4, 0, 0));
        for (const z of [-0.17, -0.145]) k.add(TOR(0.03, 0.007, Math.PI * 2, 12), MAT.rope, hand(0, 0, hz + z * m, 0.2, 0, 0), true);
        // (The head's a round of oak with a knot still on it, and somebody's tucked a sprig under the lashing.)
        k.add(CYL(0.022 * m, 0.034 * m, 0.03 * m, 6), MAT.woodDark, hand(0.145 * m, 0.02 * m, hz - 0.02 * m, 0, 0, -Math.PI / 2));
        k.add(CYL(0.021 * m, 0.021 * m, 0.004, 6), '#d6ad76', hand(0.162 * m, 0.02 * m, hz - 0.02 * m, 0, 0, -Math.PI / 2), true);
        for (const [y, rz, c, l] of [[0.045, -0.5, '#7ea63f', 0.06], [-0.04, 0.7, '#8fb548', 0.05], [0.012, 0.1, '#6f9a3c', 0.07]]) k.add(SPH(6, 4), c, hand(0.034, y, hz - 0.2 * m - l * 0.3, 1.2, 0, rz, 0.02, 0.006, l));
      }
      break;
    case 'knives':
      k.add(CYL(0.0165, 0.015, 0.105, 8), MAT.leather, hand(0, 0, 0, Math.PI / 2, 0, 0));
      for (const z of [-0.03, -0.01, 0.01, 0.03]) k.add(TOR(0.016, 0.003, Math.PI * 2, 8), T.main, hand(0, 0, z, 0.3, 0, 0), true);
      k.add(BOX(0.022, 0.1, 0.02), MAT.brass, hand(0, 0, 0.06));
      for (const sy of [-1, 1]) k.add(SPH(6, 4), MAT.brass, hand(0, sy * 0.058, 0.064, sy * 0.35, 0, 0, 0.009, 0.034, 0.017));
      k.add(SPH(8, 6), darken(MAT.brass, 0.28), hand(0, 0, -0.057, 0, 0, 0, 0.022, 0.022, 0.013));
      k.add(SPH(8, 6), lighten(MAT.brass, 0.12), hand(0, 0, -0.071, 0, 0, 0, 0.017, 0.017, 0.024));
      k.addPainted(bladeGeometry(0.33, 0.052, 0.013).applyMatrix4(hand(0, 0, 0.07, 0, 0, Math.PI / 2)));
      break;
    case 'bow':
      break; // built separately by buildBow so the string and limbs can move
    case 'crossbow':
      // (The bundle and string go on bones of their own: see buildIt.)
      if (sg < 0) for (const [geo, color, m, bare] of crossbowParts(s, 1).body) { if (color) k.add(geo, color, base.clone().multiply(m), bare); else k.addPainted(geo.applyMatrix4(base), bare); }
      break;
    case 'pick':
      if (sg < 0) {
        k.add(CYL(0.021, 0.027, 0.87 * s, 10), MAT.wood, hand(0, 0, 0.18, Math.PI / 2, 0, 0));
        for (const z of [-0.12, -0.02, 0.08]) k.add(CYL(0.0285, 0.0285, 0.03, 10), MAT.leather, hand(0, 0, z * s, Math.PI / 2, 0, 0));
        // The head: an iron bar swept to a point at each end, bound on with a collar.
        const hz = 0.56 * s;
        const bar = taperTube([V(0, -0.27 * s, -0.085 * s), V(0, -0.14 * s, -0.012 * s), V(0, 0, 0.012 * s), V(0, 0.14 * s, -0.012 * s), V(0, 0.27 * s, -0.085 * s)], (t) => (0.004 + 0.036 * (1 - Math.abs(2 * t - 1) ** 1.6)) * s, (t) => (Math.abs(2 * t - 1) > 0.62 ? '#93a0a8' : MAT.steelDark), 16, 8);
        k.addPainted(bar.applyMatrix4(hand(0, 0, hz)));
        k.add(BOX(0.084 * s, 0.1 * s, 0.098 * s), '#6a747b', hand(0, 0, hz));
        for (const x of [-0.043, 0.043]) k.add(SPH(8, 6), MAT.brass, hand(x * s, 0, hz, 0, 0, 0, 0.017 * s), true);
        // (A jay's feather tied on under the head, for luck.)
        k.add(TOR(0.025 * s, 0.005 * s, Math.PI * 2, 8), MAT.rope, hand(0, 0, hz - 0.075 * s), true);
        k.add(SPH(6, 4), '#6f9fc4', hand(0.036 * s, 0.012 * s, hz - 0.15 * s, 0, 0.3, 0.2, 0.016 * s, 0.004 * s, 0.075 * s));
        k.add(SPH(6, 4), '#e9e2cf', hand(0.03 * s, -0.016 * s, hz - 0.135 * s, 0, 0.22, -0.3, 0.012 * s, 0.004 * s, 0.055 * s));
      }
      break;
  }
}
