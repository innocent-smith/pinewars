// 3D toon creatures, built from simple shapes and merged per moving part (body, head, tail, arms,
// legs) so each creature costs a handful of draw calls. Markings are painted into vertex colours,
// not stuck on as extra lumps.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LOOKS, TEAMS, MAT, darken, lighten } from './palette.js';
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
function taperTube(points, radius, color, tubular = 14, radial = 9) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const p = g.getAttribute('position');
  const c = new THREE.Color(), cols = new Float32Array(p.count * 3);
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular, center = curve.getPointAt(t), r = radius(t);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      const wob = 1 + (j % 2 ? 0.07 : -0.05) * (t > 0.15 ? 1 : 0);
      p.setXYZ(k, center.x + (p.getX(k) - center.x) * r * wob, center.y + (p.getY(k) - center.y) * r * wob, center.z + (p.getZ(k) - center.z) * r * wob);
      c.set(color(t)); cols[k * 3] = c.r; cols[k * 3 + 1] = c.g; cols[k * 3 + 2] = c.b;
    }
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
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
  const L = LOOKS[speciesId], s = L.scale, wd = L.wide;
  const footH = 0.055 * s, thigh = 0.168 * s, shin = 0.168 * s;
  const hipY = footH + 0.325 * s;
  const bodyH = 0.56 * s, top = hipY + bodyH * 0.86;
  const bw = 0.25 * wd * s, bd = 0.21 * wd * s;
  const hrx = 0.29 * s * L.headW, hry = 0.25 * s, hrz = 0.26 * s;
  const neckY = top + 0.02 * s, hy = L.ears === 'none' ? top + hry * 0.25 : top + hry * 0.62;
  // The badger's arms reach further and sit further forward, so both paws can meet on the maul in front of that chest.
  const two = L.weapon === 'maul';
  const armLen = 0.27 * s * (two ? 1.22 : 1), paw = armLen + 0.02 * s;
  return { L, s, wd, footH, thigh, shin, hipY, bodyH, top, bw, bd, hrx, hry, hrz, neckY, hy, armLen, paw, hipX: 0.108 * wd * s,
    shX: bw * 1.0, shY: top - 0.05 * s, shZ: two ? 0.09 : 0.005, height: hy + hry + L.earLen * 0.005 * s, chestY: hipY + 0.2 * s };
}

// Something standing on its base at a point, leaning the way given.
function toward(x, y, z, dx, dy, dz, sx = 1, sy = sx, sz = sx, spin = 0) {
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), V(dx, dy, dz).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), spin));
  return new THREE.Matrix4().compose(V(x, y, z), q, V(sx, sy, sz));
}
// A tuft of fur: a soft, flattened, pointed lick, its root at the origin and its tip at +Y.
const TUFT = () => LATHE([[0.001, -0.12], [0.62, -0.05], [0.92, 0.14], [0.86, 0.36], [0.58, 0.64], [0.26, 0.88], [0.001, 1]], N(9));

// Coarser shapes on Fast graphics.
const N = (n) => (DETAIL ? n : Math.max(5, Math.round(n * 0.52)));

// A pointed ear: broad and cupped, with the lining painted into the hollow in front.
function earGeometry(L, long) {
  const pts = long ? [[0.4, 0], [0.62, 0.1], [0.86, 0.34], [1, 0.58], [0.9, 0.8], [0.55, 0.95], [0.001, 1]]
    : [[0.72, 0], [0.98, 0.1], [1, 0.24], [0.84, 0.5], [0.56, 0.76], [0.24, 0.94], [0.001, 1]];
  const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), N(22));
  const p = g.getAttribute('position');
  // Cupped: the middle of the front pushed in.
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (z > 0) p.setZ(i, z * (0.28 + 0.75 * x * x)); else p.setZ(i, z * 0.9); p.setX(i, x * (1 + (y < 0.1 ? 0 : 0))); }
  g.computeVertexNormals();
  const tipY = long ? 0.86 : 0.7;
  return paintBy(g, (x, y, z) => (z > 0.02 && Math.abs(x) < 0.66 * (1 - Math.max(0, y - 0.35)) && y > 0.08 && y < 0.86 ? L.inner : (L.id === 'fox' || L.id === 'hare') && y > tipY ? L.dark : L.id === 'wolf' && z < 0 ? L.dark : L.fur));
}

export function buildCreature3D(speciesId, teamId, fine = DETAIL) {
  const was = DETAIL; DETAIL = fine;
  try { return buildIt(speciesId, teamId); } finally { DETAIL = was; }
}
function buildIt(speciesId, teamId) {
  const F = frameOf(speciesId), T = TEAMS[teamId], L = { id: speciesId, ...F.L };
  const { s, wd, footH, thigh, shin, hipY, bodyH, top, bw, bd, hrx, hry, hrz, neckY, hy, armLen, paw, hipX, shX, shY, shZ, chestY, height } = F;
  const torsoY = hipY - 0.1 * s;
  const rig = new Rig();
  // ---------------- bones ----------------
  rig.bone('hips', V(0, hipY, 0)).bone('chest', V(0, chestY, 0)).bone('head', V(0, neckY, 0));
  const jawY = hy - hry * 0.42, jawZ = hrz * 0.5, eyeY = hy + 0.02 * s;
  rig.bone('jaw', V(0, jawY, jawZ), 'head').bone('eyes', V(0, eyeY, 0), 'head').bone('browR', V(-hrx * 0.38, eyeY + 0.07 * s, hrz * 0.8), 'head').bone('browL', V(hrx * 0.38, eyeY + 0.07 * s, hrz * 0.8), 'head');
  for (const [n, sg] of [['R', -1], ['L', 1]]) {
    rig.bone('arm' + n, V(sg * shX, shY, shZ)).bone('fore' + n, V(sg * shX, shY - paw * 0.5, shZ)).bone('hand' + n, V(sg * shX, shY - paw, shZ)).bone('wpn' + n, V(sg * shX, shY - paw, shZ), 'hand' + n);
    rig.bone('thigh' + n, V(sg * hipX, hipY, 0)).bone('shin' + n, V(sg * hipX, footH + shin, 0.0)).bone('foot' + n, V(sg * hipX, footH, 0));
  }
  // What keeps the light off what: the head over the chest, the body over the legs and the insides of the arms.
  rig.shadeFrom(0, hy, 0, hry * 1.05, 0.62).shadeFrom(0, hipY + 0.12 * s, 0, bw * 0.95, 0.55).shadeFrom(0, hipY + 0.32 * s, 0, bw * 0.72, 0.4);

  const inChest = (y) => smooth(hipY + 0.05 * s, hipY + 0.32 * s, y);
  // Cloth below the hips goes a little with the legs.
  const trunk = (p) => {
    const c = inChest(p.y), low = smooth(hipY + 0.02 * s, torsoY + 0.02 * s, p.y) * 0.42, side = smooth(-bw * 0.7, bw * 0.7, p.x);
    return [['chest', c], ['hips', (1 - c) * (1 - low)], ['thighL', (1 - c) * low * side], ['thighR', (1 - c) * low * (1 - side)]];
  };
  // ---------------- body ----------------
  const tm = trs(0, torsoY, 0, 0, 0, 0, bw, bodyH, bd);
  // Torso: a pear, chest narrower than belly. (Mostly under the tunic.)
  const seat = L.id === 'mole' ? darken(L.fur, 0.1) : darken(L.dark, 0.05);
  rig.addPainted(paintBy(LATHE([[0, 0.06], [0.5, 0.075], [0.78, 0.13], [0.94, 0.22], [1, 0.36], [0.9, 0.62], [0.68, 0.84], [0.42, 0.98], [0, 1.02]], N(20)), (x, y) => (y < 0.3 ? seat : L.fur), tm), trunk);
  // Tunic in team colours: hugs the torso, a short flared hem so the legs show; lined inside.
  const tunicPts = [[1.16, 0.03], [1.12, 0.1], [1.06, 0.2], [1.055, 0.28], [1.06, 0.38], [1.02, 0.5], [0.95, 0.62], [0.87, 0.73], [0.77, 0.83], [0.6, 0.91]];
  rig.add(LATHE(tunicPts, N(28)), T.main, tm, trunk);
  rig.add(flipped(LATHE(tunicPts.slice(0, 4).map(([r, y]) => [r * 0.97, y]), N(28))), T.dark, tm, trunk, true);
  const ring = (r, th, y, color, bare = false) => rig.add(TOR(r, th, Math.PI * 2, N(28)), color, trs(0, y, 0, Math.PI / 2, 0, 0, bw, bd, 1), trunk, bare);
  ring(1.145, 0.032, torsoY + bodyH * 0.035, T.trim);
  // A darker panel down the front and back, piped in the trim: cloth over cloth, so the colours aren't one flat egg.
  for (const z of [1, -1]) {
    const pw = 0.5, y0 = torsoY + bodyH * 0.075, y1 = top - 0.13 * s;
    const g = new THREE.CylinderGeometry(1, 1, y1 - y0, N(10), 8, true, (z > 0 ? 0 : Math.PI) - pw / 2, pw);
    const p = g.getAttribute('position'), prof = (y) => { const u = (y - torsoY) / bodyH; for (let i = 1; i < tunicPts.length; i++) if (u <= tunicPts[i][1]) { const [r0, a] = tunicPts[i - 1], [r1, b] = tunicPts[i]; return r0 + (r1 - r0) * Math.max(0, (u - a) / (b - a)); } return 0.6; };
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) + (y0 + y1) / 2, k = prof(y) * 1.03 + 0.012; p.setXYZ(i, p.getX(i) * k * bw, y, p.getZ(i) * k * bd); }
    g.computeVertexNormals();
    rig.add(g, T.dark, null, trunk, true);
  }
  // Belt with a buckle, a pouch and a hanging end.
  const beltY = hipY + 0.025 * s;
  ring(1.075, 0.058, beltY, MAT.leather);
  rig.add(BOX(0.095 * s, 0.085 * s, 0.03 * s), MAT.brass, trs(0, beltY, bd * 1.1), trunk);
  rig.add(BOX(0.05 * s, 0.045 * s, 0.034 * s), MAT.leather, trs(0, beltY, bd * 1.105), trunk, true);
  rig.add(BOX(0.09 * s, 0.1 * s, 0.05 * s), darken(MAT.leather, 0.18), trs(-bw * 0.78, beltY - 0.055 * s, bd * 0.86, 0.1, -0.74, 0), trunk);
  rig.add(BOX(0.098 * s, 0.036 * s, 0.056 * s), MAT.leather, trs(-bw * 0.785, beltY - 0.02 * s, bd * 0.865, 0.1, -0.74, 0), trunk);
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
  // Chest ruff: fur spilling over the collar.
  if (L.id !== 'mole') for (const [x, l, dx] of [[-0.07, 0.15, -0.35], [0.07, 0.15, 0.35], [0, 0.19, 0]]) rig.add(TUFT(), L.light, toward(x * s * wd, top - 0.015 * s, bd * 0.5, dx, -1, 0.42, 0.062 * s * wd ** 0.5, l * s, 0.045 * s), 'chest');
  else rig.add(SPH(N(14), N(10)), L.light, trs(0, top - 0.06 * s, bd * 0.6, 0, 0, 0, 0.13 * s, 0.1 * s, 0.07 * s), 'chest');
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
  if (L.id !== 'mole') {
    const cm = trs(0, top - capeLen / 2 + 0.02 * s, -0.015, 0, 0, 0, 1, 1, (bd / bw) * 1.12);
    const sheet = (k) => {
      const g = new THREE.CylinderGeometry(bw * 0.82 * k, bw * 1.34 * k, capeLen, N(18), DETAIL ? 9 : 5, true, Math.PI - 1.28, 2.56);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getX(i), -p.getZ(i)), u = 0.5 - p.getY(i) / capeLen, fold = 1 + Math.cos(a * 9) * 0.055 * u;
        p.setX(i, p.getX(i) * fold); p.setZ(i, p.getZ(i) * fold);
        if (u > 0.95) p.setY(i, p.getY(i) + (Math.sin(a * 11 + 1) * 0.5 + Math.sin(a * 5) * 0.5) * 0.03 * s);
      }
      g.computeVertexNormals();
      return g;
    };
    rig.add(sheet(1), T.dark, cm, onCape);
    rig.add(flipped(sheet(0.975)), darken(T.dark, 0.3), cm, onCape, true);
    for (const sg of [-1, 1]) rig.add(SPH(N(10), N(8)), MAT.brass, trs(sg * bw * 0.52, top - 0.045 * s, bd * 0.5, 0, 0, 0, 0.032 * s), 'chest');
    rig.add(TOR(1, 0.04, Math.PI, N(14)), MAT.brass, trs(0, top - 0.045 * s, bd * 0.48, Math.PI / 2 + 1.15, 0, 0, bw * 0.5, 0.11 * s, 0.35), 'chest', true);
  }
  if (L.id === 'hare') for (const [x, l, r] of [[0.07, 0.2, 0.25], [0.13, 0.16, 0.5]]) rig.add(CAP(0.034 * s, l * s), T.trim, trs(x * s, top - 0.11 * s, -bd * 1.06, 0.35, 0, r), onCape);

  // ---------------- gear ----------------
  if (L.id === 'wolf' || L.id === 'badger') {
    const k = L.id === 'badger' ? 1.12 : 1;
    for (const sg of [-1, 1]) {
      // Shoulder plates: two lames and a rim, riding on the upper arm.
      const on = (p) => [['chest', 0.6], [sg < 0 ? 'armR' : 'armL', 0.4]];
      for (const [i, c] of [[0, '#8d969b'], [1, '#7c868c']]) rig.add(new THREE.SphereGeometry(1, N(16), N(8), 0, Math.PI * 2, 0, Math.PI * 0.52), c, trs(sg * (shX + (0.005 - i * -0.045) * s), top - (0.02 + i * 0.045) * s, shZ * 0.6, 0, 0, sg * (-0.45 - i * 0.35), (0.12 - i * 0.008) * s * k, 0.082 * s * k, 0.128 * s * k), on);
      rig.add(TOR(1, 0.085, Math.PI * 2, N(20)), MAT.brass, trs(sg * (shX + 0.05 * s), top - 0.066 * s, shZ * 0.6, 0, 0, sg * -0.8).multiply(trs(0, 0, 0, Math.PI / 2, 0, 0, 0.114 * s * k, 0.13 * s * k, 0.1 * s)), on, true);
      
    }
  }
  if (L.id === 'wolf') {
    // Mail showing under the tunic, in scallops.
    const g = LATHE([[1.06, -0.035], [1.05, 0.06], [1.02, 0.14]], N(30));
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) - Math.abs(Math.sin(Math.atan2(p.getX(i), p.getZ(i)) * 9)) * 0.03);
    rig.add(g, '#7f8990', tm, trunk); rig.add(flipped(g), '#545d63', tm, trunk, true);
  }
  if (L.id === 'badger') {
    // A mantle of shaggy fur round the shoulders.
    const n = DETAIL ? 13 : 9;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, r = (i % 2) * 0.02 * s; if (Math.cos(a) < -0.35) continue; rig.add(TUFT(), i % 2 ? L.dark : darken(L.fur, 0.25), toward(Math.sin(a) * bw * 0.6, top + 0.02 * s - r, Math.cos(a) * bd * 0.66, Math.sin(a) * 0.75, -0.75, Math.cos(a) * 0.75, 0.08 * s, 0.17 * s, 0.045 * s, -a), 'chest'); }
  }
  if (L.id === 'fox') {
    // A hood, thrown back.
    rig.add(SPH(N(16), N(12)), T.dark, trs(0, top + 0.02 * s, -bd * 0.82, 0.5, 0, 0, bw * 0.72, 0.1 * s, 0.12 * s), 'chest');
    rig.add(TOR(1, 0.1, Math.PI * 1.1, N(18)), T.main, trs(0, top + 0.045 * s, -bd * 0.6, Math.PI / 2 + 0.25, 0, Math.PI * 0.95, bw * 0.68, 0.14 * s, 0.35), 'chest');
    // Quiver strap across the chest.
    const strap = TOR(1, 0.045, Math.PI * 2, N(30));
    rig.add(strap, MAT.leather, trs(0, hipY + 0.3 * s, 0, Math.PI / 2, 0.72, 0, bw * 1.12, bd * 1.12, 0.6), trunk);
  }
  if (L.id === 'hare') {
    // A bandolier of little pouches.
    rig.add(TOR(1, 0.05, Math.PI * 2, N(30)), MAT.leather, trs(0, hipY + 0.27 * s, 0, Math.PI / 2, -0.7, 0, bw * 1.1, bd * 1.1, 0.6), trunk);
    for (const a of [-0.45, 0.05, 0.5]) rig.add(BOX(0.06 * s, 0.07 * s, 0.035 * s), darken(MAT.leather, 0.15), trs(Math.sin(a) * bw * 0.95, hipY + (0.27 + a * 0.2) * s, Math.cos(a) * bd * 1.12, 0, a, 0.5), trunk);
  }
  // Short tails stay on the hips; bushy ones have bones of their own.
  if (L.tail === 'puff') { rig.add(SPH(N(12), N(10)), L.light, trs(0, hipY + 0.02, -bd * 1.16, 0, 0, 0, 0.085 * s), 'hips'); for (const a of [-0.9, 0, 0.9]) rig.add(CONE(0.045 * s, 0.07 * s, N(7)), L.light, trs(Math.sin(a) * 0.04 * s, hipY + 0.06 * s, -bd * 1.16 - 0.06 * s, -1.1, 0, -a), 'hips'); }
  else if (L.tail === 'stub') rig.addPainted(taperTube([V(0, hipY, -bd * 0.9), V(0, hipY - 0.04 * s, -bd * 1.25), V(0, hipY - 0.1 * s, -bd * 1.45)], (t) => 0.065 * s * (1 - t * 0.7), () => L.fur, 6, N(9)), 'hips');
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
    for (const sg of [-1, 1]) rig.add(BOX(0.045 * s, 0.36 * s, 0.022 * s), MAT.leather, trs(sg * bw * 0.46, hipY + 0.28 * s, bd * 0.84, -0.4, 0, sg * 0.16), trunk);
    for (const sg of [-1, 1]) rig.add(SPH(8, 6), MAT.brass, trs(sg * bw * 0.5, hipY + 0.13 * s, bd * 1.0, 0, 0, 0, 0.024 * s), trunk, true);
  }

  if (L.weapon === 'crossbow') {
    // Spare bundles of sticks on the back, roped together, on a bone of their own so they bounce.
    rig.bone('pack', V(0, top - 0.04 * s, -bd * 1.2), 'chest');
    const m = trs(0, top - 0.17 * s, -bd * 1.32, 0.16, 0, 0);
    for (const [x, z, r] of [[-0.06, 0, 0.12], [0.06, 0, -0.1], [0, -0.05, 0.02]]) rig.addPainted(stickBundle(0.42 * s, 0.05 * s, 9, Math.round(x * 100) + 7).applyMatrix4(m.clone().multiply(trs(x * s, 0, z * s, 0, r, 0))), 'pack');
    for (const y of [-0.12, 0.1]) rig.add(TOR(0.13 * s, 0.012 * s, Math.PI * 2, N(16)), MAT.rope, m.clone().multiply(trs(0, y * s, -0.02 * s, Math.PI / 2, 0, 0, 1, 0.62, 1)), 'pack', true);
    // Straps over the shoulders, and a carpenter's apron of leather over the tunic.
    for (const sg of [-1, 1]) rig.add(BOX(0.045 * s, 0.36 * s, 0.022 * s), MAT.leather, trs(sg * bw * 0.48, hipY + 0.28 * s, bd * 0.86, -0.4, 0, sg * 0.14), trunk);
    rig.add(BOX(bw * 1.15, 0.26 * s, 0.02 * s), darken(MAT.leather, 0.05), trs(0, hipY - 0.06 * s, bd * 1.02, -0.12, 0, 0), trunk);
    rig.add(BOX(0.11 * s, 0.07 * s, 0.024 * s), darken(MAT.leather, 0.22), trs(-0.05 * s, hipY - 0.02 * s, bd * 1.05, -0.12, 0, 0), trunk, true);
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
    rig.addPainted(taperTube(pts.slice(0, 2), (t) => (0.07 - t * 0.02) * s, () => L.fur, 6, N(12)), onTail);
    const blade = new THREE.SphereGeometry(1, N(20), N(12));
    const bp = blade.getAttribute('position');
    for (let i = 0; i < bp.count; i++) { const z = bp.getZ(i); bp.setX(i, bp.getX(i) * (1 - Math.max(0, -z) * 0.35)); }
    blade.computeVertexNormals();
    const mid = curve.getPointAt(0.74), dir = curve.getTangentAt(0.74);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), dir.clone().multiplyScalar(-1));
    const bm = new THREE.Matrix4().compose(mid, q, V(0.15 * s, 0.032 * s, 0.26 * s));
    rig.addPainted(paintBy(blade, (x, y) => (y > 0.2 ? '#6a5242' : '#4e3b30'), bm), onTail);
  }

  // ---------------- head ----------------
  rig.addPainted(paintBy(SPH(DETAIL ? 54 : 24, DETAIL ? 38 : 16), headPattern(L), trs(0, hy, 0, 0, 0, 0, hrx, hry, hrz)), 'head');
  const snoutY = hy - hry * 0.3, sz = hrz * 0.68;
  const MOUTH = '#4a1c1a';
  if (L.id === 'wolf' || L.id === 'fox' || L.id === 'badger') {
    // A tapered muzzle, fur on top and pale underneath, over a lower jaw that opens.
    const len = (L.id === 'badger' ? 0.2 : L.id === 'fox' ? 0.25 : 0.22) * s, w = (L.id === 'fox' ? 0.085 : 0.102) * s;
    const prof = [[0.9, -0.03 * s], [1, 0], [0.93, len * 0.3], [0.78, len * 0.62], [0.55, len * 0.9], [0.28, len * 0.985], [0.001, len]];
    const sn = LATHE(prof, N(20));
    sn.rotateX(Math.PI / 2);
    { const p = sn.getAttribute('position'); for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) * 0.5); sn.computeVertexNormals(); }
    const topCol = L.id === 'badger' ? L.light : L.fur;
    rig.addPainted(paintBy(sn, (x, y) => (y > 0.3 ? topCol : L.light), trs(0, snoutY, sz, -0.12, 0, 0, w, w * 0.86, 1)), 'head');
    const jaw = LATHE(prof.map(([r, y]) => [r, y * 0.9]), N(18));
    jaw.rotateX(Math.PI / 2);
    { const p = jaw.getAttribute('position'); for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) * 0.15); jaw.computeVertexNormals(); }
    rig.add(jaw, L.light, trs(0, snoutY - w * 0.36, sz - 0.012 * s, -0.1, 0, 0, w * 0.84, w * 0.42, 1), 'jaw');
    rig.add(SPH(N(12), N(8)), MOUTH, trs(0, snoutY - w * 0.36, sz + len * 0.36, -0.1, 0, 0, w * 0.7, w * 0.16, len * 0.46), 'jaw', true);
    rig.add(SPH(8, 6), '#c4655e', trs(0, snoutY - w * 0.3, sz + len * 0.42, 0.1, 0, 0, w * 0.36, w * 0.12, len * 0.32), 'jaw', true);
    for (const sg of [-1, 1]) {
      rig.add(CONE(0.011 * s, 0.032 * s, 6), '#fbf6ea', trs(sg * w * 0.46, snoutY - w * 0.36, sz + len * 0.66, Math.PI, 0, 0), 'head', true);
      rig.add(CONE(0.01 * s, 0.03 * s, 5), '#fbf6ea', trs(sg * w * 0.42, snoutY - w * 0.22, sz + len * 0.64), 'jaw', true);
      if (L.id === 'badger') rig.add(CAP(0.02 * s, len * 0.5), L.dark, trs(sg * w * 0.5, snoutY + w * 0.46, sz + len * 0.38, Math.PI / 2 - 0.12, 0, sg * 0.08), 'head');
    }
    const tz = sz + len * 0.99, ty = snoutY + len * Math.sin(0.12) * 0.9 + 0.016 * s;
    rig.add(SPH(N(12), N(10)), L.nose, trs(0, ty, tz, 0, 0, 0, 0.034 * s, 0.026 * s, 0.028 * s), 'head');
    rig.add(SPH(6, 4), '#8d8580', trs(-0.008 * s, ty + 0.014 * s, tz + 0.016 * s, 0, 0, 0, 0.009 * s, 0.005 * s, 0.005 * s), 'head', true);
  } else if (L.id === 'hare') {
    for (const sg of [-1, 1]) rig.add(SPH(N(14), N(12)), L.light, trs(sg * 0.05 * s, snoutY - 0.01 * s, sz + 0.05 * s, 0, 0, 0, 0.068 * s, 0.056 * s, 0.052 * s), 'head');
    rig.add(SPH(N(10), N(8)), L.nose, trs(0, snoutY + 0.036 * s, sz + 0.1 * s, 0, 0, 0, 0.031 * s, 0.022 * s, 0.02 * s), 'head');
    rig.add(BOX(0.042 * s, 0.036 * s, 0.012 * s), '#fbf6ea', trs(0, snoutY - 0.056 * s, sz + 0.074 * s), 'head');
    rig.add(BOX(0.004 * s, 0.034 * s, 0.014 * s), '#a08f78', trs(0, snoutY - 0.056 * s, sz + 0.0745 * s), 'head', true);
    rig.add(SPH(N(12), N(10)), L.light, trs(0, snoutY - 0.075 * s, sz + 0.03 * s, 0, 0, 0, 0.05 * s, 0.035 * s, 0.045 * s), 'jaw');
    rig.add(SPH(N(10), N(8)), MOUTH, trs(0, snoutY - 0.062 * s, sz + 0.045 * s, 0, 0, 0, 0.034 * s, 0.02 * s, 0.034 * s), 'jaw', true);
  } else if (L.id === 'beaver') {
    // A blunt, whiskery muzzle of two fat cheek pads, a broad dark nose on top, and the big orange front teeth.
    for (const sg of [-1, 1]) rig.add(SPH(N(14), N(12)), L.light, trs(sg * 0.056 * s, snoutY - 0.004 * s, sz + 0.05 * s, 0, 0, sg * 0.15, 0.072 * s, 0.06 * s, 0.06 * s), 'head');
    rig.add(SPH(N(12), N(10)), lighten(L.fur, 0.08), trs(0, snoutY + 0.04 * s, sz + 0.04 * s, 0, 0, 0, 0.07 * s, 0.05 * s, 0.07 * s), 'head');
    rig.add(SPH(N(12), N(10)), L.nose, trs(0, snoutY + 0.05 * s, sz + 0.105 * s, 0.2, 0, 0, 0.045 * s, 0.03 * s, 0.026 * s), 'head');
    rig.add(SPH(6, 4), '#8d8580', trs(-0.012 * s, snoutY + 0.068 * s, sz + 0.122 * s, 0, 0, 0, 0.012 * s, 0.006 * s, 0.006 * s), 'head', true);
    // The teeth: a pair of long chisels, orange on the front, with a line between.
    for (const sg of [-1, 1]) rig.add(BOX(0.03 * s, 0.07 * s, 0.016 * s), L.tooth, trs(sg * 0.0165 * s, snoutY - 0.062 * s, sz + 0.085 * s, -0.12, 0, 0), 'head');
    rig.add(BOX(0.004 * s, 0.066 * s, 0.018 * s), '#9c5a1c', trs(0, snoutY - 0.06 * s, sz + 0.0855 * s, -0.12, 0, 0), 'head', true);
    rig.add(SPH(N(12), N(10)), L.light, trs(0, snoutY - 0.075 * s, sz + 0.02 * s, 0, 0, 0, 0.056 * s, 0.036 * s, 0.05 * s), 'jaw');
    rig.add(SPH(N(10), N(8)), MOUTH, trs(0, snoutY - 0.06 * s, sz + 0.035 * s, 0, 0, 0, 0.04 * s, 0.02 * s, 0.04 * s), 'jaw', true);
    for (const sg of [-1, 1]) for (const a of [0.2, -0.05, -0.28]) rig.add(BOX(0.12 * s, 0.004, 0.004), '#f0e4cf', trs(sg * 0.11 * s, snoutY + 0.0 * s, sz + 0.07 * s, 0, sg * -0.3, a * sg), 'head', true);
  } else {
    // Mole: a long pink snout with a round nose, whiskery, over a small chin.
    const len = 0.18 * s;
    const sn = LATHE([[0.95, 0], [1, len * 0.3], [0.8, len * 0.8], [0.5, len * 0.97], [0.001, len]], N(16));
    sn.rotateX(Math.PI / 2);
    rig.add(sn, L.inner, trs(0, snoutY + 0.01 * s, sz, -0.05, 0, 0, 0.062 * s, 0.056 * s, 1), 'head');
    rig.add(SPH(N(12), N(10)), L.nose, trs(0, snoutY + 0.018 * s, sz + len, 0, 0, 0, 0.056 * s, 0.047 * s, 0.042 * s), 'head');
    rig.add(SPH(6, 4), '#fbe3dd', trs(-0.018 * s, snoutY + 0.045 * s, sz + len + 0.026 * s, 0, 0, 0, 0.012 * s, 0.008 * s, 0.006 * s), 'head', true);
    rig.add(SPH(N(12), N(10)), lighten(L.fur, 0.2), trs(0, snoutY - 0.075 * s, sz - 0.015 * s, 0, 0, 0, 0.085 * s, 0.045 * s, 0.07 * s), 'jaw');
    rig.add(SPH(N(10), N(8)), MOUTH, trs(0, snoutY - 0.058 * s, sz + 0.022 * s, 0, 0, 0, 0.05 * s, 0.022 * s, 0.045 * s), 'jaw', true);
    for (const sg of [-1, 1]) rig.add(BOX(0.018 * s, 0.028 * s, 0.01 * s), '#fbf6ea', trs(sg * 0.011 * s, snoutY - 0.045 * s, sz + 0.062 * s), 'head');
  }
  // Cheek fur, swept back and down, and a tuft on the crown.
  if (L.id === 'wolf' || L.id === 'fox' || L.id === 'badger') {
    const hi = L.id === 'badger' ? L.dark : L.fur;
    for (const sg of [-1, 1]) for (const [a, y, len, rad, c, dx, dy, dz] of [[0.92, -0.5, 0.15, 0.07, L.light, 0.5, -0.9, -0.1], [1.2, -0.3, 0.16, 0.07, L.light, 0.62, -0.85, -0.35], [1.5, -0.12, 0.15, 0.066, hi, 0.62, -0.75, -0.6]]) {
      const rr = Math.sqrt(1 - y * y) * 0.83;
      rig.add(TUFT(), c, toward(sg * Math.sin(a) * hrx * rr, hy + y * hry, Math.cos(a) * hrz * rr, sg * dx, dy, dz, rad * s, len * s, rad * 0.6 * s, sg * -a), 'head');
    }
  }
  const crown = { wolf: [[0, 0.13, 0], [-0.045, 0.1, -0.35], [0.045, 0.1, 0.35]], fox: [[-0.02, 0.11, -0.3], [0.03, 0.09, 0.25]], hare: [[0, 0.1, 0.05], [-0.03, 0.08, -0.4], [0.03, 0.08, 0.45]], badger: [], mole: [[0, 0.07, 0], [-0.03, 0.055, -0.5], [0.03, 0.055, 0.5]], beaver: [[0, 0.07, 0.1], [-0.035, 0.06, -0.45]] }[L.id];
  for (const [x, len, dx] of crown) rig.add(TUFT(), L.id === 'wolf' ? L.dark : L.id === 'hare' ? lighten(L.fur, 0.25) : L.id === 'mole' ? lighten(L.fur, 0.12) : L.id === 'beaver' ? darken(L.fur, 0.14) : L.fur, toward(x * s, hy + hry * 0.93, (L.id === 'hare' ? 0.06 : -0.01) * s, dx, 0.8, L.id === 'hare' ? 0.5 : -0.75, 0.034 * s, len * s, 0.026 * s), 'head');

  // Eyes set into the face, glinting, with brows that move. They squash shut to blink.
  const eyeR = (L.id === 'mole' ? 0.021 : 0.038) * s;
  for (const [n, sg] of [['browR', -1], ['browL', 1]]) {
    const ex = sg * hrx * (L.id === 'mole' ? 0.32 : 0.38);
    const ezz = Math.sqrt(Math.max(0, 1 - (ex / hrx) ** 2 - ((eyeY - hy) / hry) ** 2)) * hrz - eyeR * 0.25;
    rig.add(SPH(N(14), N(10)), '#18110d', trs(ex, eyeY, ezz, 0, 0, 0, eyeR, eyeR * 1.25, eyeR * 0.8), 'eyes', true);
    rig.add(SPH(8, 6), '#fffaf0', trs(ex - eyeR * 0.3, eyeY + eyeR * 0.52, ezz + eyeR * 0.7, 0, 0, 0, eyeR * 0.34), 'eyes', true);
    rig.add(SPH(6, 4), '#cdbfae', trs(ex + eyeR * 0.34, eyeY - eyeR * 0.5, ezz + eyeR * 0.62, 0, 0, 0, eyeR * 0.17), 'eyes', true);
    if (L.id !== 'mole') rig.add(BOX(0.085 * s, 0.022 * s, 0.024 * s), '#241812', trs(ex, eyeY + eyeR * 2.0, ezz + 0.006, 0, sg * -0.25, sg * 0.3), n);
  }
  // Ears on bones of their own, the hare's on three each so they bend.
  for (const [i, sg] of [[0, -1], [1, 1]]) {
    if (L.ears === 'point') {
      const h = L.earLen * 0.0066 * s, r = L.earW * 0.0029 * s, ex = sg * hrx * 0.56, ey0 = hy + hry * 0.7;
      rig.bone('ear' + i, V(ex, ey0, -0.01), 'head');
      rig.addPainted(earGeometry(L, false).applyMatrix4(trs(ex, ey0, -0.01, -0.08, -sg * 0.32, -sg * 0.3, r, h, r * 0.75)), 'ear' + i);
    } else if (L.ears === 'long') {
      const h = L.earLen * 0.0062 * s, ex = sg * hrx * 0.34, ey0 = hy + hry * 0.78;
      const seg = ['ear' + i, 'ear' + i + 'b', 'ear' + i + 'c'];
      seg.forEach((n, j) => rig.bone(n, V(ex + sg * Math.sin(0.14) * h * j / 3, ey0 + h * j / 3, -0.03 - h * 0.04 * j), j ? seg[j - 1] : 'head'));
      rig.addPainted(earGeometry(L, true).applyMatrix4(trs(ex, ey0, -0.03, -0.12, sg * 0.15, -sg * 0.14, 0.074 * s, h, 0.058 * s)), (p) => { const u = Math.max(0, Math.min(1.999, ((p.y - ey0) / h) * 3 - 0.5)), j = Math.floor(u), f = smooth(0, 1, u - j); return [[seg[j], 1 - f], [seg[j + 1], f]]; });
    } else if (L.ears === 'round') {
      // (A beaver's are small, set low and well back.)
      const k = L.id === 'beaver' ? 0.62 : 1, ex = sg * hrx * (L.id === 'beaver' ? 0.84 : 0.8), ey0 = hy + hry * (L.id === 'beaver' ? 0.5 : 0.62), ez = L.id === 'beaver' ? -0.05 : -0.03;
      rig.bone('ear' + i, V(ex, ey0, ez), 'head');
      rig.add(SPH(N(12), N(10)), L.dark, trs(ex, ey0 + hry * 0.14 * k, ez, 0, 0, 0, 0.075 * s * k, 0.078 * s * k, 0.04 * s * k), 'ear' + i);
      rig.add(SPH(N(10), N(8)), L.id === 'beaver' ? L.inner : L.light, trs(ex, ey0 + hry * 0.17 * k, ez + 0.026 * k, 0, 0, 0, 0.046 * s * k, 0.044 * s * k, 0.026 * s * k), 'ear' + i);
    }
  }
  if (L.id === 'mole') {
    // Goggles pushed up on the brow, on a strap.
    rig.add(TOR(1, 0.04, Math.PI * 2, N(28)), MAT.leather, trs(0, hy + hry * 0.42, -0.01, Math.PI / 2 - 0.3, 0, 0, hrx * 0.93, hrz * 0.95, 0.4), 'head');
    for (const sg of [-1, 1]) {
      const gx = sg * 0.075 * s, gyy = hy + hry * 0.6, gz = hrz * 0.78;
      rig.add(TOR(0.048 * s, 0.017 * s, Math.PI * 2, N(16)), MAT.brass, trs(gx, gyy, gz, -0.45, 0, 0), 'head');
      rig.add(CYL(0.04 * s, 0.04 * s, 0.014, N(14)), '#8fb7c2', trs(gx, gyy, gz, Math.PI / 2 - 0.45, 0, 0), 'head', true);
      rig.add(SPH(6, 4), '#e9f4f4', trs(gx - 0.012 * s, gyy + 0.018 * s, gz + 0.012 * s, -0.45, 0, 0, 0.013 * s, 0.009 * s, 0.006 * s), 'head', true);
    }
    for (const sg of [-1, 1]) for (const a of [0.25, 0, -0.25]) rig.add(BOX(0.11 * s, 0.004, 0.004), '#cfc3cf', trs(sg * 0.1 * s, snoutY - 0.015 * s, sz + 0.07 * s, 0, sg * -0.35, a * sg), 'head', true);
  }

  // ---------------- bushy tail on four bones ----------------
  if (L.tail === 'bush' || L.tail === 'fox') {
    const k = L.tail === 'fox' ? 1.3 : 1.05, base = V(0, hipY + 0.04 * s, -bd * 0.85);
    const pts = L.tail === 'fox'
      ? [base, V(0, hipY - 0.01 * s, -bd - 0.14 * s), V(0, hipY, -bd - 0.34 * s), V(0, hipY + 0.1 * s, -bd - 0.54 * s)]
      : [base, V(0, hipY - 0.04 * s, -bd - 0.13 * s), V(0, hipY - 0.13 * s, -bd - 0.29 * s), V(0, hipY - 0.2 * s, -bd - 0.44 * s)];
    const tipCol = L.tail === 'fox' ? L.light : L.dark;
    const TB = ['tail0', 'tail1', 'tail2', 'tail3'], curve = new THREE.CatmullRomCurve3(pts);
    TB.forEach((n, i) => rig.bone(n, curve.getPointAt(i / 4), i ? TB[i - 1] : 'hips'));
    const z0 = base.z, z1 = pts[3].z;
    const onTail = (p) => { const u = Math.max(0, Math.min(2.999, ((p.z - z0) / (z1 - z0)) * 4 - 0.5)), j = Math.floor(u), f = smooth(0, 1, u - j); return [[TB[j], 1 - f], [TB[Math.min(3, j + 1)], f]]; };
    const rad = (t) => (0.032 + Math.sin(Math.min(1, t * 1.1) * Math.PI) * 0.092 * k + (t < 0.2 ? 0 : 0.01)) * s * (t > 0.82 ? Math.sqrt(Math.max(0.002, (1 - t) / 0.18)) : 1);
    rig.addPainted(taperTube(pts, rad, (t) => (t > 0.7 ? tipCol : L.fur), DETAIL ? 22 : 12, N(14)), onTail);
    // Tufts along it, so the edge isn't a clean sausage.
    if (DETAIL) for (const [t, a] of [[0.35, 0.9], [0.45, -1.1], [0.55, 2.4], [0.62, -2.5], [0.7, 0.4], [0.78, 1.9], [0.84, -0.8]]) {
      const c = curve.getPointAt(t), r = rad(t) * 0.82;
      rig.add(TUFT(), t > 0.7 ? tipCol : L.fur, toward(c.x + Math.sin(a) * r * 0.8, c.y + Math.cos(a) * r * 0.8, c.z, Math.sin(a) * 0.5, Math.cos(a) * 0.5, -1, 0.045 * s * k, 0.12 * s * k, 0.03 * s * k), onTail);
    }
  }

  // ---------------- legs ----------------
  const trousers = L.id === 'mole' ? darken(L.fur, 0.1) : darken(L.dark, 0.05), bootCol = darken(L.dark, 0.18);
  for (const [n, sg] of [['R', -1], ['L', 1]]) {
    const x = sg * hipX, kneeY = footH + shin;
    const leg = (p) => { const f = smooth(kneeY + 0.04 * s, kneeY - 0.04 * s, p.y); return [['thigh' + n, 1 - f], ['shin' + n, f]]; };
    const g = LATHE([[0.001, 0], [0.06, 0.004], [0.066, 0.05], [0.07, 0.12], [0.08, 0.18], [0.088, 0.25], [0.094, 0.31], [0.09, 0.36], [0.001, 0.4]].map(([r, y]) => [r * (L.wide > 1.1 ? 1.12 : 1), y]), N(14));
    const seg = new THREE.Matrix4().multiply(trs(x, footH - 0.03 * s, 0, 0, 0, 0, s));
    rig.add(g, trousers, seg, leg);
    // Leg wraps on the shin, and a patch at the knee.
    for (const y of [0.055, 0.1, 0.145]) rig.add(TOR(0.071 * s * (L.wide > 1.1 ? 1.12 : 1), 0.012 * s, Math.PI * 2, N(14)), L.id === 'hare' || L.id === 'fox' ? MAT.leather : MAT.rope, trs(x, footH - 0.03 * s + y * s, 0, Math.PI / 2 + 0.12, 0, 0), leg, true);
    // A paw of a foot: heel, ball, and three toes.
    const big = L.id === 'hare' ? 1.28 : 1;
    rig.add(SPH(N(14), N(10)), bootCol, trs(x, footH * 0.92, 0.045 * s * big, 0, 0, 0, 0.085 * s, 0.052 * s, 0.135 * s * big), 'foot' + n);
    for (const t of [-1, 0, 1]) rig.add(SPH(N(8), N(6)), lighten(bootCol, 0.06), trs(x + t * 0.048 * s, footH * 0.62, (0.155 - Math.abs(t) * 0.02) * s * big, 0, 0, 0, 0.034 * s, 0.032 * s, 0.045 * s), 'foot' + n);
  }

  // ---------------- arms ----------------
  for (const [n, sg] of [['R', -1], ['L', 1]]) {
    const x = sg * shX, elbowY = shY - paw * 0.5;
    const arm = (p) => { const f = smooth(elbowY + 0.035 * s, elbowY - 0.035 * s, p.y), h = smooth(shY - paw + 0.05 * s, shY - paw + 0.01 * s, p.y); return [['arm' + n, 1 - f], ['fore' + n, f * (1 - h)], ['hand' + n, f * h]]; };
    const at = trs(x, shY, shZ), A = paw;
    const thick = L.id === 'badger' ? 1.12 : L.id === 'mole' ? 1.08 : L.id === 'hare' ? 0.92 : 1;
    rig.add(LATHE([[0.001, -A * 0.98], [0.045 * s, -A * 0.96], [0.052 * s, -A * 0.8], [0.06 * s, -A * 0.6], [0.058 * s, -A * 0.46], [0.062 * s, -A * 0.25], [0.062 * s, 0], [0.04 * s, 0.045 * s], [0.001, 0.06 * s]].map(([r, y]) => [r * thick, y]), N(14)), L.fur, at, arm);
    // Sleeve, with its cuff.
    rig.add(LATHE([[0.001, -A * 0.5], [0.078 * s, -A * 0.5], [0.075 * s, -A * 0.3], [0.074 * s, -A * 0.05], [0.06 * s, 0.045 * s], [0.001, 0.075 * s]].map(([r, y]) => [r * thick, y]), N(14)), T.dark, at, arm);
    rig.add(TOR(0.077 * s * thick, 0.014 * s, Math.PI * 2, N(14)), T.trim, at.clone().multiply(trs(0, -A * 0.49, 0, Math.PI / 2, 0, 0)), arm);
    // Bracer.
    if (L.id !== 'mole') {
      rig.add(LATHE([[0.061 * s, -A * 0.9], [0.066 * s, -A * 0.88], [0.072 * s, -A * 0.64], [0.067 * s, -A * 0.62]].map(([r, y]) => [r * thick, y]), N(14)), L.id === 'wolf' || L.id === 'badger' ? '#7c868c' : MAT.leather, at, arm);
      for (const y of [-0.87, -0.65]) rig.add(TOR((y < -0.8 ? 0.064 : 0.07) * s * thick, 0.008 * s, Math.PI * 2, N(14)), L.id === 'wolf' || L.id === 'badger' ? MAT.steelDark : MAT.brass, at.clone().multiply(trs(0, y * A, 0, Math.PI / 2, 0, 0)), arm, true);
    }
    // Paw: palm, three digits curled over the grip, a thumb.
    const handCol = L.id === 'mole' ? L.inner : L.dark, pr = (L.id === 'mole' ? 0.082 : 0.062) * s;
    const H = rig.on('hand' + n);
    H.add(SPH(N(14), N(10)), handCol, trs(0, 0, 0, 0, 0, 0, pr, pr * 0.92, pr));
    const digit = lighten(handCol, 0.06);
    for (const z of [-0.58, 0, 0.58]) H.add(SPH(N(8), N(6)), digit, trs(sg * -pr * 0.12, -pr * 0.72, z * pr, 0, 0, 0, pr * 0.46, pr * 0.44, pr * 0.34));
    H.add(SPH(N(8), N(6)), digit, trs(-sg * pr * 0.75, pr * 0.05, pr * 0.42, 0, 0, sg * 0.5, pr * 0.34, pr * 0.5, pr * 0.36));
    if (L.id === 'mole') for (const f of [-1, 0, 1]) H.add(CONE(0.016 * s, 0.06 * s, 6), '#f3e7d6', trs(f * 0.035 * s, -0.075 * s, 0.03 * s, Math.PI, 0, 0));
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
    knives: [[[0, 0, 0.34], [0, 0, 0.1]], [[0, 0, 0.34], [0, 0, 0.1]]], pick: [[[0, -0.15 * s, 0.56 * s], [0, 0, 0.36 * s]], null],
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
  const s = L.scale, ws = weaponScale;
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
  k.add(LATHE([[0.001, at(0.6)], [0.086, at(0.6)], [0.088, at(0.72)], [0.084, at(1)], [0.001, at(1.04)]].map(([r, y]) => [r * s * gr, y]), R), T.dark, null);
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
  k.add(CYL(0.018, 0.022, 0.4, 7), MAT.wood, trs(0, 0, 0.13, Math.PI / 2, 0, 0));
  k.add(CYL(0.062, 0.062, 0.2, 10), MAT.woodDark, trs(0, 0, 0.31));
  for (const y of [-0.085, 0.085]) k.add(TOR(0.063, 0.012, Math.PI * 2, 12), MAT.leather, trs(0, y, 0.31, Math.PI / 2, 0, 0));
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
  const g = TOR(R, 0.02, a, 18);
  g.rotateZ(-Math.PI / 2 - a / 2); g.translate(0, R, 0); g.rotateY(Math.PI / 2);
  k.add(g, MAT.wood);
  // The paw grips just under the middle, so the arrow on top of it crosses the bow near its centre; the
  // leather runs from under the paw to a little above the arrow.
  const fist = pr / ws, restZ = fist * 0.9 + 0.012, lift = restZ * 0.8; // the paw in the bow's own scale
  k.add(CYL(0.03, 0.03, restZ * 2.2, 8), MAT.leather, trs(0, 0, 0, Math.PI / 2, 0, 0));
  for (const z of [-1, 1]) k.add(SPH(6, 4), MAT.brass, trs(0, R * (1 - Math.cos(a / 2)), z * R * Math.sin(a / 2), 0, 0, 0, 0.022));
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
  bow.userData = { tipY: R * (1 - Math.cos(a / 2)), tipZ: R * Math.sin(a / 2), restX: 0.034, restZ, lift };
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

// Where markings go on the head, on a unit sphere: +z forward, +y up, x across.
function headPattern(L) {
  return (x, y, z) => {
    const az = Math.atan2(x, z), el = Math.asin(Math.max(-1, Math.min(1, y)));
    const a = Math.abs(az);
    switch (L.id) {
      case 'badger':
        if (a > 1.62 + el * 0.25) return L.fur;                        // back of the head
        if (a > 0.2 + Math.max(0, el) * 0.12 && a < 0.82 - el * 0.16 && el > -0.34 + (a - 0.5) * 0.5) return L.dark; // the two stripes through the eyes
        return L.light;
      case 'fox':
        // White cheeks and chin, cut up in a point at the sides, the bridge of the nose left red.
        if (el < -0.2 + 0.36 * Math.exp(-(((a - 0.95) / 0.3) ** 2)) && a < 1.4) return L.light;
        return L.fur;
      case 'wolf':
        if (el < -0.2 + 0.34 * Math.exp(-(((a - 0.85) / 0.3) ** 2)) && a < 1.3) return L.light; // pale cheeks
        if (((a - 0.4) / 0.15) ** 2 + ((el - 0.3) / 0.1) ** 2 < 1) return L.light; // brow spots
        if (el > 0.62 - 0.3 * Math.exp(-((a / 0.22) ** 2)) || a > 1.75 + el * 0.3) return L.dark; // crown, with a peak between the brows, and nape
        return L.fur;
      case 'hare':
        if (el < -0.22 + 0.2 * Math.exp(-(((a - 0.8) / 0.35) ** 2)) && a < 1.15) return L.light;
        if (((a - 0.4) / 0.2) ** 2 + ((el - 0.06) / 0.2) ** 2 < 1) return lighten(L.fur, 0.4); // pale eye rings
        if (el > 0.75 || a > 1.9) return darken(L.fur, 0.12);
        return L.fur;
      case 'mole':
        if (((a) / 0.95) ** 2 + ((el + 0.25) / 0.6) ** 2 < 1) return lighten(L.fur, 0.18); // lighter face so the features read
        return L.fur;
      case 'beaver':
        if (el < -0.16 + 0.22 * Math.exp(-(((a - 0.7) / 0.35) ** 2)) && a < 1.2) return L.light; // pale cheeks and chin
        if (el > 0.7 || a > 1.85) return darken(L.fur, 0.14); // darker crown and nape
        return L.fur;
    }
    return L.fur;
  };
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
  mole: { r: { rest: P([-0.15, -0.8, 0.55], [0.15, 0.95, 0.2]), block: P([-0.1, -0.35, 0.93], [1, 0.3, 0]) }, l: { rest: P([0.2, -0.9, 0.3], [0, 1, 0]), block: P([0.2, -0.4, 0.9], [0, 1, 0]) } },
  // The crossbow held level at the chest, pointing where the beaver looks (the third vector keeps the stock on top of
  // the fist); the left paw is placed under the fore-end in front of the right (see HAFT). Guarding, it's held across
  // the face like a bar. Loading, its nose dips while the left paw goes over the shoulder for the next bundle.
  beaver: {
    r: { rest: P([0.05, -0.75, 0.66], [0, 0.04, 1], [0, -1, 0.05]), aim: P([0.12, -0.58, 0.8], [0, 0.02, 1], [0, -1, 0.02]), block: P([0.3, -0.15, 0.94], [1, 0.12, 0.08], [0, -1, 0.1]), load: P([0.05, -0.8, 0.6], [0, -0.75, 0.66], [0, -0.66, -0.75]), dig: P([-0.05, -0.75, 0.66], [0, -0.85, 0.5], [0, -0.5, -0.86]) },
    l: { rest: P([0.1, -0.5, 0.86], [0, 1, 0]), reach: P([-0.3, 0.72, -0.62], [0, 1, 0]), shove: P([0.12, -0.55, 0.83], [0, -0.2, 1]) },
  },
};

// Melee combos: quick presses chain A, B and then C, a heavy sweep with the whole body behind it;
// a held press draws back into L.ready and lets go in a lunging thrust (L). Each has a wind-up, a
// fast strike and a follow-through, aimed out at whoever is in front; `tw` turns the body into the
// blow (+ toward the creature's left) and `lean` tips it forward.
// Weapons sit square across the fist, so a key's weapon direction must be well off its arm direction
// (near-parallel keys leave it undefined, and the weapon flips). A heavy overhead blow goes from behind
// the back, over the top, and down in front.
const OVER_WIND = [[-0.1, 0.93, -0.3], [0.05, -0.28, -0.96]], OVER_STRIKE = [[0.05, -0.3, 0.95], [0, 0.95, 0.3]], OVER_FOLLOW = [[0.05, -0.92, 0.4], [0, 0.4, 0.92]];
const overhead = () => ({ wind: P(...OVER_WIND), strike: P(...OVER_STRIKE), follow: P(...OVER_FOLLOW) });
const sweep = () => ({ tw: 1.3, lean: 0.6, r: { wind: P([-0.8, 0.4, -0.3], [-0.45, 0.5, -0.74]), strike: P([0.05, -0.18, 0.98], [-0.05, 0.35, 0.94], [0.6, -0.76, 0.25]), follow: P([0.72, -0.36, 0.58], [0.95, -0.05, 0.3], [0.1, -0.95, -0.2]) } });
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
export const SWINGS = {
  wolf: {
    // A forehand from over the right shoulder, the point out at the foe as it passes the middle and on down to the left;
    // a backhand the other way; and a level sweep with the whole body. (The last of each three is the paw's own line.)
    A: { tw: 1, r: { wind: P([-0.45, 0.7, -0.2], [0.1, 0.35, -0.93]), strike: P([0.05, -0.12, 1], [0.1, 0.45, 0.89], [0.08, -0.88, 0.44]), follow: P([0.5, -0.55, 0.68], [0.72, -0.35, 0.6], [0.06, -0.86, -0.5]) } },
    B: { tw: -1, r: { wind: P([0.4, 0.45, 0.4], [0.72, 0.45, -0.52]), strike: P([-0.05, -0.12, 1], [-0.12, 0.4, 0.91], [0.05, -0.92, 0.4]), follow: P([-0.62, -0.42, 0.66], [-0.85, -0.25, 0.46], [0, -0.88, -0.47]) } },
    C: { tw: 1.4, lean: 0.6, r: { wind: P([-0.8, 0.35, -0.3], [-0.45, 0.5, -0.74]), strike: P([0.05, -0.18, 0.98], [0.02, 0.25, 0.97], [0.05, -0.97, 0.25]), follow: P([0.72, -0.36, 0.58], [0.95, -0.05, 0.3], [0.1, -0.95, -0.2]) } },
    L: { ...lunge(), l: { ready: P([0.2, -0.5, 0.85], [0, 1, 0]), wind: P([0.2, -0.5, 0.85], [0, 1, 0]), strike: P([0.45, -0.7, 0.5], [0, 1, 0]), follow: P([0.45, -0.7, 0.5], [0, 1, 0]) } },
  },
  // Each blow comes over at the foe in one plane through them, so the head drives at them face first (see chop).
  badger: {
    // Down from over the right shoulder; back down from over the left; a great sweep from the right with the whole
    // body, low across the front; and the leap, straight down. The left paw goes wherever the haft does.
    A: chop(18, 0.35, 0.5, { wind: [[-0.15, 0.95, -0.1], 125], strike: [[0.3, 0.12, 0.95], 42], follow: [[0.3, -0.62, 0.72], -12] }),
    B: chop(-34, -0.55, 0.5, { wind: [[0.12, 0.95, 0.05], 125], strike: [[0.12, 0.12, 0.98], 42], follow: [[-0.22, -0.62, 0.75], -12] }),
    C: chop(58, 1, 0.4, { wind: [[-0.75, 0.42, -0.3], 135], strike: [[0.02, 0.05, 1], 40], follow: [[0.55, -0.4, 0.73], -30] }),
    L: { ...chop(0, 0.2, 0.55, { ready: [[0.1, 0.8, 0.15], 165], wind: [[0.05, 0.95, 0.05], 120], strike: [[0.22, 0.08, 0.97], 36], follow: [[0.22, -0.62, 0.75], -14] }), leap: true },
  },
  hare: {
    A: { tw: 0.9, lean: 0.8, r: { wind: P([-0.5, -0.1, -0.35], [0.1, 0.1, 1], [-0.1, -1, 0.1]), strike: P([0.14, 0.02, 1], [0.1, 0.02, 1], [0.1, -1, 0]), follow: P([0.2, -0.05, 0.98], [0.15, -0.05, 1], [0.1, -1, 0]) } },
    B: { tw: -0.9, lean: 0.8, l: { wind: P([0.5, -0.1, -0.35], [-0.1, 0.1, 1], [0.1, -1, 0.1]), strike: P([-0.14, 0.02, 1], [-0.1, 0.02, 1], [-0.1, -1, 0]), follow: P([-0.2, -0.05, 0.98], [-0.15, -0.05, 1], [-0.1, -1, 0]) } },
    // Both knives crossed high, then swept out to either side.
    C: { tw: 0, lean: 0.9, r: { wind: P([0.25, 0.45, 0.6], [0.6, 0.5, -0.6]), strike: P([-0.5, -0.2, 0.84], [0.1, 0.95, 0.25]), follow: P([-0.9, -0.3, 0.3], [-0.2, 0.9, 0.3]) },
      l: { wind: P([-0.25, 0.45, 0.6], [-0.6, 0.5, -0.6]), strike: P([0.5, -0.2, 0.84], [-0.1, 0.95, 0.25]), follow: P([0.9, -0.3, 0.3], [0.2, 0.9, 0.3]) } },
    L: { tw: 0, lean: 0.8, r: { ready: P([-0.3, -0.95, -0.1], [0, 0.15, 1]), wind: P([-0.3, -0.95, -0.18], [0, 0.15, 1]), strike: P([-0.1, -0.05, 1], [0.02, 0.04, 1], [0, -1, 0.1]), follow: P([-0.12, -0.15, 0.98], [0.02, 0, 1], [0, -1, 0.1]) },
      l: { ready: P([0.3, -0.95, -0.1], [0, 0.15, 1]), wind: P([0.3, -0.95, -0.18], [0, 0.15, 1]), strike: P([0.1, -0.05, 1], [-0.02, 0.04, 1], [0, -1, 0.1]), follow: P([0.12, -0.15, 0.98], [-0.02, 0, 1], [0, -1, 0.1]) } },
  },
  mole: {
    A: { tw: 0, lean: 1, r: overhead() },
    B: { tw: 1, lean: 0.5, r: { wind: P([-0.5, 0.7, -0.1], [-0.1, -0.2, -0.97]), strike: P([0.3, -0.4, 0.86], [0.1, 0.9, 0.4]), follow: P([0.4, -0.85, 0.35], [0.35, 0.5, 0.8]) } },
    C: sweep(), L: leap(),
  },
};
export const SWING_KEYS = ['A', 'B', 'C', 'L', 'A']; // (a riposte, step 4, is a quick first blow)
// A maul's head (a pick's, a sword's edge) is turned about its haft so that it meets the blow face first. Each swing has the axle it
// turns on; the head, along the weapon's local Y, lies across that and the haft. The badger's come from the planes its
// blows are swung in; the others' are measured from the swings as they play (tools/scratch/face-audit.mjs prints them):
// measure again if those change. At rest it's held side-on, but for the maul, which is held as for its first blow (A) so it
// needn't turn in the paws as that starts (tools/scratch/maul-rest.mjs measures it: again if A or the rest pose change).
const BS = SWINGS.badger;
export const FACING = { badger: { A: BS.A.face, B: BS.B.face, C: BS.C.face, L: BS.L.face, rest: (164 * Math.PI) / 180, at: 0.66 },
  wolf: { A: V(1, 0.07, 0.05), B: V(0.8, -0.45, 0.4), C: V(0.7, 0.54, 0.46), rest: 0, at: 0.55 }, mole: { A: V(1, 0, 0), B: V(0.96, 0, -0.28), C: V(0.53, 0.61, 0.59), L: V(1, 0, 0), rest: 0, at: 0.54 } };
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
export function swingPhase(t, windup, recover, quick = false, heavy = false) {
  const strikeT = quick ? 0.07 : heavy ? 0.15 : 0.11, followT = quick ? 0.08 : heavy ? 0.18 : 0.13;
  const windEnd = Math.max(0.03, windup - strikeT * 0.5);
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
    (t) => (0.009 + 0.017 * (1 - Math.abs(2 * t - 1) ** 1.5)) * k, (t) => (Math.abs(2 * t - 1) < 0.12 ? MAT.rope : '#8f5a30'), 18, 7);
  body.push([bow, null, null, false]);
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
        for (const sy of [-1, 1]) { k.add(CYL(0.011, 0.015, 0.09, 8), MAT.brass, hand(0, sy * 0.072, 0.09, sy * 0.16, 0, 0)); k.add(SPH(10, 8), MAT.brass, hand(0, sy * 0.118, 0.098, 0, 0, 0, 0.02)); }
        k.add(SPH(10, 8), T.main, hand(0, 0, 0.085, 0, 0, 0, 0.0185, 0.017, 0.015));
        k.addPainted(bladeGeometry(0.71, 0.078, 0.018).applyMatrix4(hand(0, 0, 0.1, 0, 0, Math.PI / 2)));
        k.add(SPH(12, 8), MAT.brass, hand(0, 0, -0.092, 0, 0, 0, 0.031, 0.031, 0.024));
        k.add(SPH(8, 6), T.main, hand(0, 0, -0.112, 0, 0, 0, 0.014, 0.014, 0.008), true);
      } else {
        // The shield's face runs across the forearm, so its axis follows the arm (local Y). Planked behind, with two
        // battens and a strap; painted in front, with an iron rim, studs and a boss.
        const R = 0.29 * s;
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
        k.add(TOR(R * 1.0, 0.019 * s, Math.PI * 2, 34), '#8a8f94', hand(0, -0.026, 0.02, Math.PI / 2, 0, 0));
        k.add(CYL(R * 0.95, R * 0.97, 0.026, 30), T.main, hand(0, -0.044, 0.02));
        k.add(CYL(R * 0.95, R * 0.95, 0.01, 24, false, 0.25 * Math.PI, 0.5 * Math.PI), T.dark, hand(0, -0.054, 0.02), true);
        k.add(CYL(R * 0.95, R * 0.95, 0.01, 24, false, 1.25 * Math.PI, 0.5 * Math.PI), T.dark, hand(0, -0.054, 0.02), true);
        for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; k.add(SPH(6, 5), MAT.brass, hand(Math.cos(a) * R * 0.86, -0.058, 0.02 + Math.sin(a) * R * 0.86, 0, 0, 0, 0.016 * s, 0.011 * s, 0.016 * s), true); }
        k.add(TOR(R * 0.34, 0.012 * s, Math.PI * 2, 20), MAT.brass, hand(0, -0.058, 0.02, Math.PI / 2, 0, 0), true);
        k.add(SPH(16, 10), '#a9afb3', hand(0, -0.056, 0.02, 0, 0, 0, 0.083 * s, 0.066 * s, 0.083 * s));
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
        const hz = 0.68 * s, hw = 0.17 * s;
        k.add(CYL(0.125 * s, 0.125 * s, hw * 1.8, 8), MAT.woodDark, hand(0, 0, hz, 0, Math.PI / 8, 0));
        for (const y of [-1, 1]) {
          k.add(CYL(0.138 * s, 0.138 * s, 0.05 * s, 8), MAT.steelDark, hand(0, y * hw * 0.86, hz, 0, Math.PI / 8, 0));
          k.add(CYL(0.122 * s, 0.132 * s, 0.026 * s, 8), '#879299', hand(0, y * (hw + 0.016 * s), hz, y > 0 ? 0 : Math.PI, Math.PI / 8, 0));
          for (let i = 0; i < 8; i += 2) { const a = (i / 8) * Math.PI * 2; k.add(SPH(6, 5), '#9aa4aa', hand(Math.sin(a) * 0.128 * s, y * hw * 0.86, hz + Math.cos(a) * 0.128 * s, 0, 0, 0, 0.015 * s), true); }
        }
        k.add(BOX(0.06 * s, 0.07 * s, 0.1 * s), MAT.wood, hand(0, 0, hz + 0.12 * s));
        for (const z of [-0.17, -0.145]) k.add(TOR(0.03, 0.007, Math.PI * 2, 12), MAT.rope, hand(0, 0, hz + z * s, 0.2, 0, 0), true);
      }
      break;
    case 'knives':
      k.add(CYL(0.0165, 0.015, 0.105, 8), MAT.leather, hand(0, 0, 0, Math.PI / 2, 0, 0));
      for (const z of [-0.03, -0.01, 0.01, 0.03]) k.add(TOR(0.016, 0.003, Math.PI * 2, 8), T.main, hand(0, 0, z, 0.3, 0, 0), true);
      k.add(BOX(0.022, 0.1, 0.02), MAT.brass, hand(0, 0, 0.06));
      for (const sy of [-1, 1]) k.add(SPH(8, 6), MAT.brass, hand(0, sy * 0.052, 0.062, 0, 0, 0, 0.0145));
      k.add(SPH(8, 6), MAT.brass, hand(0, 0, -0.06, 0, 0, 0, 0.021));
      k.addPainted(bladeGeometry(0.27, 0.044, 0.012).applyMatrix4(hand(0, 0, 0.07, 0, 0, Math.PI / 2)));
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
        k.add(BOX(0.07 * s, 0.085 * s, 0.085 * s), '#586269', hand(0, 0, hz));
        for (const y of [-0.028, 0.028]) k.add(SPH(6, 5), '#9aa4aa', hand(0.036 * s, y * s, hz, 0, 0, 0, 0.011 * s), true);
      }
      break;
  }
}
