// World dressing in the illustrated style: painted terrain, pines, the log palisade, rocks, grass and sky.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, noise2 } from './rng.js';
import { groundHeight } from '../../../shared/terrain.js';
import { Pen, smoothPath } from './paint2d.js';
import { INK, TEAMS, darken, lighten, mixHex } from './palette.js';
import { toonMaterial, outlinedInstanced, outlined, painted, trs, outlineMaterial, outlineGeometry, shared } from './toon.js';
import { emblem } from './standee.js';

// Shared clock for wind-driven things (grass), advanced by the renderer.
export const windTime = { value: 0 };
// Up to eight creatures pushing through the grass: (x, z, radius, strength), filled by the renderer.
export const grassPush = { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 1, 0)) };

export const GROUND = {
  grass: '#a3ad5c', grassDark: '#7b8d45', grassLight: '#c6c372', dirt: '#c9a16a', dirtDark: '#a57c4c',
};

// One source of truth for the ground: the same function the server's physics uses.
const N = noise2(21);
export { groundHeight };

function strokeTexture() {
  // Tiny brush marks to break up flat ground colour; multiplied over the vertex colours.
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#f3f0e6'; x.fillRect(0, 0, 512, 512);
  const r = rng(3);
  for (let i = 0; i < 900; i++) {
    const px = r() * 512, py = r() * 512, l = 3 + r() * 6, a = -1.2 + r() * 0.5;
    x.strokeStyle = r() < 0.55 ? `rgba(90,100,45,${0.05 + r() * 0.07})` : `rgba(255,250,220,${0.14 + r() * 0.16})`;
    x.lineWidth = 1.6 + r() * 2.4; x.lineCap = 'round';
    x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + 2, py + Math.sin(a) * l * 0.5, px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
  }
  for (let i = 0; i < 60; i++) {
    const px = r() * 512, py = r() * 512, rr = 10 + r() * 40;
    const g = x.createRadialGradient(px, py, 0, px, py, rr);
    g.addColorStop(0, `rgba(80,70,30,${0.05 + r() * 0.05})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(px - rr, py - rr, rr * 2, rr * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const BANK = new THREE.Color('#b88f5d'), BANK_DARK = new THREE.Color('#8e6842'), LIP = new THREE.Color('#6f8440');

// near: [{ x, z, r, k, c }] spots where the ground is worn, shaded or strewn (round trees, under walls).
export function buildTerrain(size = 220, seg = 110, pathFn = () => 0, near = [], tintFn = null) {
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const uv = g.getAttribute('uv');
  const c = new THREE.Color(), a = new THREE.Color(GROUND.grass), b = new THREE.Color(GROUND.grassDark), l = new THREE.Color(GROUND.grassLight), d = new THREE.Color(GROUND.dirt), dd = new THREE.Color(GROUND.dirtDark);
  const dry = new THREE.Color('#c4b262'), lush = new THREE.Color('#78993f'), moss = new THREE.Color('#8a9a3c');
  // Spots, by metre square, so each corner of the ground looks only at what's near it.
  const grid = new Map();
  for (const q of near) for (let gx = Math.floor((q.x - q.r) / 4); gx <= Math.floor((q.x + q.r) / 4); gx++) for (let gz = Math.floor((q.z - q.r) / 4); gz <= Math.floor((q.z + q.r) / 4); gz++) { const key = gx * 1000 + gz; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(q); }
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, groundHeight(x, z));
    const n1 = N(x * 0.07 + 40, z * 0.07), n2 = N(x * 0.21, z * 0.21 + 7), n3 = N(x * 0.035 + 9, z * 0.035 + 80), n4 = N(x * 0.12 + 60, z * 0.12 + 33);
    c.copy(a).lerp(b, Math.max(0, n1 - 0.45) * 1.6).lerp(l, Math.max(0, n2 - 0.6) * 1.4);
    c.lerp(dry, Math.max(0, n3 - 0.55) * 1.7).lerp(lush, Math.max(0, 0.42 - n3) * 1.5).lerp(moss, Math.max(0, n4 - 0.66) * 1.6);
    for (const q of grid.get(Math.floor(x / 4) * 1000 + Math.floor(z / 4)) || []) {
      const dist = Math.hypot(x - q.x, z - q.z);
      if (dist < q.r) c.lerp(q.c, q.k * (1 - dist / q.r) ** 1.3 * (0.75 + n2 * 0.5));
    }
    const p = pathFn(x, z);
    if (p > 0) c.lerp(d, Math.min(1, p)).lerp(dd, Math.min(1, p) * Math.max(0, n2 - 0.5) * 0.9);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    uv.setXY(i, x / 7, z / 7);
  }
  g.computeVertexNormals();
  // Steep ground shows bare earth in bands, with a darker grassy lip where the slope begins.
  const nrm = g.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) {
    const slope = 1 - nrm.getY(i);
    if (slope < 0.02 && !tintFn) continue;
    const y = pos.getY(i), x = pos.getX(i), z = pos.getZ(i);
    c.setRGB(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]);
    const lip = Math.min(1, Math.max(0, (slope - 0.015) / 0.035)) * (1 - Math.min(1, Math.max(0, (slope - 0.05) / 0.04)));
    c.lerp(LIP, lip * 0.5);
    const k = Math.min(1, Math.max(0, (slope - 0.04) / 0.07));
    if (k > 0) {
      const strata = (Math.sin(y * 4.2 + N(x * 0.3, z * 0.3) * 3) * 0.5 + 0.5);
      const earth = BANK.clone().lerp(BANK_DARK, strata * 0.55 + (N(x * 0.5 + 3, z * 0.5) - 0.5) * 0.4);
      c.lerp(earth, k * 0.92);
    }
    if (tintFn) tintFn(x, z, y, c, slope);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = toonMaterial({ vertexColors: true, map: strokeTexture(), contours: true, wet: true });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'terrain';
  return mesh;
}

// ---------- pines ----------

// Colour each corner of a shape by where it is, before it's placed.
function tint(geo, fn, m) {
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  const p = geo.getAttribute('position'), arr = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { c.set(fn(p.getX(i), p.getY(i), p.getZ(i))); arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (m) geo.applyMatrix4(m);
  return geo;
}
function trunk(rt, rb, h, sides, top, bottom) {
  const g = new THREE.CylinderGeometry(rt, rb, h, sides, 3);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const u = 0.5 - p.getY(i) / h; if (u > 0.9) { const f = 1.35; p.setX(i, p.getX(i) * f); p.setZ(i, p.getZ(i) * f); } } // roots flare out
  g.computeVertexNormals();
  return tint(g, (x, y) => mixHex(bottom, top, Math.min(1, Math.max(0, 0.5 + y / h))), trs(0, h / 2, 0));
}

// Boughs in drooping, ragged skirts: dark in toward the trunk, lighter out at the tips.
function pineGeometry(seed, { tiers = 5, wide = 1.9, tall = 1.0, dark = '#274c38', light = '#6c9a55', fine = true } = {}) {
  const r = rng(seed);
  const parts = [trunk(0.12, 0.24, 2.4, 8, '#5d3c28', '#86583a')];
  const step = 4.35 / tiers;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), n = fine ? 14 : 10;
    const rad = wide - t * (wide - 0.7), h = (2.0 - t * 0.35) * tall;
    const cone = new THREE.ConeGeometry(rad, h, n, fine ? 2 : 1);
    const p = cone.getAttribute('position'), turn = r() * 6;
    const jag = Array.from({ length: n + 1 }, (_, k) => (k % 2 ? 0.74 : 1.08) * (0.9 + r() * 0.2)); jag[n] = jag[0];
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k), rr = Math.hypot(p.getX(k), p.getZ(k));
      if (rr < 0.01) continue;
      const ang = Math.atan2(p.getZ(k), p.getX(k)), j = jag[Math.round(((ang + Math.PI) / (Math.PI * 2)) * n) % n];
      const low = y < -h / 2 + 0.01;
      const kk = low ? j : 1 + (j - 1) * 0.35;
      p.setX(k, p.getX(k) * kk); p.setZ(k, p.getZ(k) * kk);
      p.setY(k, y + (low ? (j < 0.95 ? 0.2 : -0.16) : 0.04 * (j - 0.9)));
    }
    cone.computeVertexNormals();
    const base = mixHex(dark, light, t * 0.62 + r() * 0.1), tip = mixHex(base, '#b9c877', 0.34);
    parts.push(tint(cone, (x, y, z) => { const e = Math.min(1, Math.hypot(x, z) / rad); return mixHex(mixHex(base, '#1d3a2c', 0.4), tip, e * e * (y < -h * 0.4 ? 1 : 0.55)); }, trs(0, 1.45 + i * step + h / 2, 0, (r() - 0.5) * 0.05, turn, (r() - 0.5) * 0.05)));
  }
  return mergeGeometries(parts, false);
}

// A birch in autumn: a pale marked trunk under billows of leaf.
function birchGeometry(seed, hues = ['#d99a3a', '#e8bd55', '#c9772f'], fine = true) {
  const r = rng(seed);
  const parts = [tint(trunk(0.1, 0.17, 4.6, 8, '#efe6d2', '#d8cbb2'), (x, y) => '#ece3cf')];
  for (let i = 0; i < (fine ? 9 : 4); i++) { const y = 0.5 + i * (fine ? 0.44 : 0.9) + r() * 0.2, a = r() * 6.28, rr = 0.172 - (y / 4.6) * 0.06; parts.push(painted(new THREE.BoxGeometry(0.1 + r() * 0.1, 0.05 + r() * 0.04, 0.03), '#4a3c34', trs(Math.cos(a) * rr, y, Math.sin(a) * rr, 0, Math.PI / 2 - a, 0))); }
  for (const [dx, dz, a] of [[0.5, 0.1, -0.7], [-0.42, 0.25, 0.75], [0.05, -0.5, 0]]) parts.push(painted(new THREE.CylinderGeometry(0.035, 0.06, 1.2, 5), '#d9cdb6', trs(dx * 0.6, 3.6, dz * 0.6, dz * -1.2, 0, a)));
  const blobs = fine ? 9 : 4;
  for (let i = 0; i < blobs; i++) {
    const a = i * 2.4, rad = i === 0 ? 0 : 0.75 + r() * 0.45, y = 3.7 + (i / blobs) * 2.1 + r() * 0.3, sz = (fine ? 0.95 : 1.35) - (i / blobs) * 0.25 + r() * 0.25;
    const g = new THREE.IcosahedronGeometry(1, 1); const p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) { const q = 0.86 + N(p.getX(k) * 2.2 + i * 7, p.getZ(k) * 2.2 + p.getY(k) * 2) * 0.32; p.setXYZ(k, p.getX(k) * q, p.getY(k) * q * 0.86, p.getZ(k) * q); }
    const m = mergeVertices((g.deleteAttribute('normal'), g.deleteAttribute('uv'), g), 1e-3); m.computeVertexNormals();
    const hue = hues[i % hues.length];
    parts.push(tint(m, (x, yy) => mixHex(mixHex(hue, '#6e3a1c', 0.42), mixHex(hue, '#ffe9a6', 0.22), 0.5 + yy * 0.55), trs(Math.cos(a) * rad, y, Math.sin(a) * rad, 0, r() * 6, 0, sz)));
  }
  return mergeGeometries(parts.map((g) => (g.index ? g : mergeVertices(g))), false);
}

// A weeping willow: a stout, leaning trunk forking low, an airy crown, and a curtain of long, thin tresses that sweep
// down nearly to the ground, paler at their tips.
export function willowGeometry(seed, fine = true, part = 'body') {
  const r = rng(seed);
  const hang = [];
  const parts = [trunk(0.18, 0.36, 2.4, 9, '#6e5843', '#4b392a')];
  // Boughs arching up and out, then over.
  const boughs = [];
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + r() * 0.5, out = 0.9 + r() * 0.5;
    boughs.push([Math.cos(a) * out * 1.4, 4.1 + r() * 0.5, Math.sin(a) * out * 1.4]);
    parts.push(painted(new THREE.CylinderGeometry(0.06, 0.13, 2.3, 6), '#5d4836', trs(Math.cos(a) * 0.55, 3.2, Math.sin(a) * 0.55, Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55)));
  }
  // The crown: small soft clumps spread wide and thin, not one heavy dome.
  const blobs = fine ? 11 : 6;
  for (let i = 0; i < blobs; i++) {
    const a = i * 2.39 + r() * 0.4, rad = i === 0 ? 0.2 : 0.8 + r() * 1.5, y = 4.3 + r() * 0.9 - rad * 0.12, sz = 0.75 + r() * 0.35;
    const g = new THREE.IcosahedronGeometry(1, 1); g.deleteAttribute('normal'); g.deleteAttribute('uv');
    const m = mergeVertices(g, 1e-3), p = m.getAttribute('position');
    for (let k = 0; k < p.count; k++) { const q = 0.82 + N(p.getX(k) * 2.4 + i * 9 + seed, p.getZ(k) * 2.4 + p.getY(k) * 2) * 0.34; p.setXYZ(k, p.getX(k) * q, p.getY(k) * q * 0.62, p.getZ(k) * q); }
    m.computeVertexNormals();
    parts.push(tint(m, (x, yy) => mixHex('#6a8a3c', '#b9c96e', 0.42 + yy * 0.6), trs(Math.cos(a) * rad, y, Math.sin(a) * rad, 0, r() * 6, 0, sz)));
  }
  // Tresses: thin ribbons hanging in a ring under the crown's edge and a few inside, swaying with the tree.
  const n = fine ? 64 : 30;
  for (let i = 0; i < n; i++) {
    const inner = i % 4 === 3;
    const a = (i / n) * 6.283 * (inner ? 3 : 1) + r() * 0.3, R = inner ? 0.9 + r() * 0.7 : 1.7 + r() * 0.8, top = 4.4 + r() * 0.6, len = (inner ? 2.2 : 2.7) + r() * 1.3;
    const w = 0.13 + r() * 0.08;
    const g = new THREE.PlaneGeometry(w, len, 1, fine ? 3 : 2);
    const p = g.getAttribute('position');
    // Taper to a point and curve outward as it falls.
    for (let k = 0; k < p.count; k++) { const u = 0.5 - p.getY(k) / len; p.setX(k, p.getX(k) * (1 - u * 0.75)); p.setZ(k, u * u * 0.35); }
    g.translate(0, -len / 2, 0);
    hang.push(tint(g, (x, yy) => mixHex('#a7bb62', '#5e7c35', Math.max(0, Math.min(1, 1 + yy / len))), trs(Math.cos(a) * R, top, Math.sin(a) * R, 0, -a + Math.PI / 2, 0)));
  }
  // (The tresses are drawn on their own, two-sided and without ink: an outline round a thin ribbon is a black stick.)
  if (part === 'tresses') return mergeGeometries(hang, false);
  return mergeGeometries(parts.map((g) => (g.index ? g : mergeVertices(g))), false);
}

// A great old oak: a thick trunk forking into boughs, and a broad, lumpy crown.
export function oakGeometry(seed, fine = true) {
  const r = rng(seed);
  const parts = [trunk(0.34, 0.62, 3.2, 10, '#6a5440', '#4a3828')];
  for (let i = 0; i < 5; i++) { const a = i * 1.26 + r() * 0.4, l = 2.4 + r(); parts.push(painted(new THREE.CylinderGeometry(0.1, 0.24, l, 7), '#5b4634', trs(Math.cos(a) * 0.7, 3.4, Math.sin(a) * 0.7, Math.sin(a) * 0.85, 0, -Math.cos(a) * 0.85))); }
  const blobs = fine ? 11 : 6;
  for (let i = 0; i < blobs; i++) {
    const a = i * 2.4 + r(), rad = i === 0 ? 0 : 1.4 + r() * 1.6, y = 5.2 + r() * 1.6 - rad * 0.25, sz = 1.4 + r() * 0.6;
    const g = new THREE.IcosahedronGeometry(1, 1); g.deleteAttribute('normal'); g.deleteAttribute('uv');
    const m = mergeVertices(g, 1e-3), p = m.getAttribute('position');
    for (let k = 0; k < p.count; k++) { const q = 0.84 + N(p.getX(k) * 2.2 + i * 5 + seed, p.getZ(k) * 2.2 + p.getY(k) * 2) * 0.34; p.setXYZ(k, p.getX(k) * q, p.getY(k) * q * 0.8, p.getZ(k) * q); }
    m.computeVertexNormals();
    const hue = mixHex('#4c6a33', '#7e9b48', r());
    parts.push(tint(m, (x, yy) => mixHex(mixHex(hue, '#24391f', 0.4), mixHex(hue, '#d4dc8a', 0.25), 0.5 + yy * 0.5), trs(Math.cos(a) * rad, y, Math.sin(a) * rad, 0, r() * 6, 0, sz)));
  }
  return mergeGeometries(parts.map((g) => (g.index ? g : mergeVertices(g))), false);
}

function bushGeometry(seed, detail = 1) {
  const r = rng(seed);
  const parts = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.IcosahedronGeometry(1, detail);
    g.deleteAttribute('normal'); g.deleteAttribute('uv');
    const m = mergeVertices(g, 1e-3), p = m.getAttribute('position');
    for (let k = 0; k < p.count; k++) { const q = 0.85 + N(p.getX(k) * 2.4 + i * 5 + seed, p.getZ(k) * 2.4 + p.getY(k) * 2) * 0.34; p.setXYZ(k, p.getX(k) * q, p.getY(k) * q, p.getZ(k) * q); }
    m.computeVertexNormals();
    const hue = mixHex('#4d7a45', '#86a25a', r());
    parts.push(tint(m, (x, y) => mixHex(mixHex(hue, '#20402c', 0.45), mixHex(hue, '#cfd98a', 0.3), 0.5 + y * 0.5), trs((r() - 0.5) * 1.4, 0.4 + r() * 0.32, (r() - 0.5) * 1.2, 0, r() * 6, 0, 0.5 + r() * 0.36)));
  }
  // A few berries.
  for (let i = 0; i < 9 * detail; i++) { const a = r() * 6.28, e = 0.2 + r() * 1.0, rr = 0.86; parts.push(painted(new THREE.IcosahedronGeometry(0.055, 0), '#b23a2c', trs(Math.cos(a) * Math.cos(e) * rr, 0.5 + Math.sin(e) * 0.6, Math.sin(a) * Math.cos(e) * rr))); }
  return mergeGeometries(parts.map((g) => (g.index ? g : mergeVertices(g))), false);
}

function rockGeometry(seed, detail = 2) {
  // Weld the icosahedron first so neighbouring faces move together, then lump it up and facet it.
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute('normal'); base.deleteAttribute('uv');
  const g = mergeVertices(base, 1e-4);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.78 + N(x * 1.4 + seed, z * 1.4 + y) * 0.46;
    p.setXYZ(i, x * k, Math.max(-0.35, y * k * 0.72), z * k);
  }
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  // Moss on top, darker down where it meets the earth; each face one colour.
  const q = flat.getAttribute('position'), nn = flat.getAttribute('normal'), arr = new Float32Array(q.count * 3), c = new THREE.Color();
  for (let i = 0; i < q.count; i += 3) {
    const y = (q.getY(i) + q.getY(i + 1) + q.getY(i + 2)) / 3, x = q.getX(i), up = nn.getY(i);
    const m = Math.max(0, Math.min(1, (up - 0.62) * 2.2)) * (N(x * 2 + 30, q.getZ(i) * 2) > 0.42 ? 1 : 0.25);
    c.set(mixHex(mixHex('#857d6c', '#b1a995', Math.max(0, Math.min(1, 0.5 + y * 0.9))), '#7f9148', m * 0.8));
    for (let j = 0; j < 3; j++) { arr[(i + j) * 3] = c.r; arr[(i + j) * 3 + 1] = c.g; arr[(i + j) * 3 + 2] = c.b; }
  }
  flat.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return flat;
}

export function scatter(scene, placements, geoFn, toonMat, width) {
  const geo = geoFn();
  const { mesh, line } = outlinedInstanced(geo, toonMat, placements.length, width);
  const m = new THREE.Matrix4();
  placements.forEach((p, i) => { m.copy(trs(p.x, p.y, p.z, 0, p.ry || 0, 0, p.s || 1, p.sy || p.s || 1, p.s || 1)); mesh.setMatrixAt(i, m); });
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh, line);
  return { mesh, line };
}

// ---------- palisade and towers ----------

export function logGeometry(h = 3.2, r = 0.24) {
  const parts = [];
  parts.push(painted(new THREE.CylinderGeometry(r, r * 1.05, h, 8), '#8a5a36', trs(0, h / 2, 0)));
  parts.push(painted(new THREE.ConeGeometry(r, 0.55, 8), '#d9b07a', trs(0, h + 0.27, 0)));
  // A lashing band of rope.
  parts.push(painted(new THREE.TorusGeometry(r * 1.02, 0.03, 4, 10), '#cdb27a', trs(0, h * 0.78, 0, Math.PI / 2, 0, 0)));
  return mergeGeometries(parts, false);
}

export function plankGeometry(w, h, d, color = '#b98450') {
  return painted(new THREE.BoxGeometry(w, h, d), color);
}

export function towerGeometry(teamId) {
  const T = TEAMS[teamId];
  const parts = [];
  const post = '#7d5232', plank = '#c08b55';
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push(painted(new THREE.CylinderGeometry(0.16, 0.2, 5.2, 7), post, trs(x * 1.1, 2.6, z * 1.1)));
  parts.push(painted(new THREE.BoxGeometry(2.9, 0.18, 2.9), plank, trs(0, 3.6, 0)));
  for (const s of [-1, 1]) {
    parts.push(painted(new THREE.BoxGeometry(2.9, 0.8, 0.12), plank, trs(0, 4.1, s * 1.38)));
    parts.push(painted(new THREE.BoxGeometry(0.12, 0.8, 2.9), plank, trs(s * 1.38, 4.1, 0)));
  }
  // Cross braces.
  parts.push(painted(new THREE.BoxGeometry(0.1, 3.6, 0.1), post, trs(0, 1.8, 1.12, 0, 0, 0.55)));
  parts.push(painted(new THREE.BoxGeometry(0.1, 3.6, 0.1), post, trs(1.12, 1.8, 0, 0.55, 0, 0)));
  // Roof in team colour.
  parts.push(painted(new THREE.ConeGeometry(2.3, 1.6, 4), T.main, trs(0, 6.1, 0, 0, Math.PI / 4, 0)));
  parts.push(painted(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 4), post, trs(0, 7.4, 0)));
  return mergeGeometries(parts, false);
}

// Cloth banner: a drawn canvas on a plane that ripples on the CPU (few vertices, few banners).
export function makeBanner(teamId, w = 1.0, h = 1.5) {
  const T = TEAMS[teamId];
  const c = document.createElement('canvas'); c.width = 128; c.height = 192;
  const pen = new Pen(c.getContext('2d'), 9 + teamId);
  const pts = [[6, 6], [122, 6], [122, 150], [96, 186], [64, 160], [32, 186], [6, 150]];
  pen.paint(pen.jit(pts, 1), T.main, { ink: 3.5 });
  pen.line([[10, 20], [118, 20]], 4, T.trim);
  emblem(pen, 64, 88, 26, T);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(w, h, 6, 4);
  geo.translate(w / 2, -h / 2, 0);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, alphaTest: 0.5, fog: true });
  const mesh = new THREE.Mesh(geo, mat);
  // The back shows the picture turned round, so the emblem isn't mirrored from behind.
  const back = tex.clone(); back.wrapS = THREE.RepeatWrapping; back.repeat.x = -1; back.offset.x = 1; back.needsUpdate = true;
  mesh.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: back, side: THREE.BackSide, alphaTest: 0.5, fog: true })));
  const base = geo.getAttribute('position').array.slice();
  mesh.userData.wave = (t, amp = 1) => {
    const p = geo.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = base[i * 3], y = base[i * 3 + 1];
      p.setZ(i, Math.sin(t * 3 + x * 3 + y * 0.8) * 0.12 * amp * (x / w) + Math.sin(t * 5.3 + x * 5 - y) * 0.03 * (amp - 1) * (x / w));
    }
    p.needsUpdate = true;
  };
  return mesh;
}

// ---------- grass tufts ----------

function tuftTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 96;
  const pen = new Pen(c.getContext('2d'), 77);
  const x = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const bx = 20 + i * 11 + pen.rand(-3, 3), lean = pen.rand(-18, 18), h = 50 + pen.rand(0, 36);
    const pts = [[bx - 4, 94], [bx + lean * 0.5, 94 - h * 0.6], [bx + lean, 94 - h], [bx + 4 + lean * 0.4, 94 - h * 0.5], [bx + 5, 94]];
    pen.paint(pts, i % 3 ? '#7d9845' : '#9fb35a', { ink: 1.8, edge: 2 });
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Plants in painted clumps: crossed cards lit as the ground under them is (so they darken in shade and at dusk),
// swaying, and pushed aside by whoever walks through. spots: [x, z, size].
export function plantField(scene, tex, spots, { w = 0.9, h = 0.68, sway = 1, color = '#fffdf2', cards = 2, lit = true, yOf = null } = {}) {
  const list = [];
  for (let i = 0; i < cards; i++) { const p = new THREE.PlaneGeometry(w, h); p.translate(0, h / 2, 0); p.rotateY((i / cards) * Math.PI); list.push(p); }
  const geo = mergeGeometries(list, false);
  { const n = geo.getAttribute('normal'); for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); }
  const mat = lit ? toonMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, color }) : new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, fog: true, color });
  const base = lit ? mat.onBeforeCompile : null;
  mat.onBeforeCompile = (sh) => {
    if (base) { base(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/normal \*= faceDirection;/g, '')); }
    sh.uniforms.uTime = windTime;
    sh.uniforms.uGust = shared.gust;
    sh.uniforms.uPush = grassPush;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uGust;\nuniform vec4 uPush[8];')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 ip = vec3(instanceMatrix[3]);
          float gust = sin(uTime * 0.6 + ip.x * 0.05) * 0.5 + 0.7 + uGust * 0.9;
          float k = position.y * position.y * 2.2 * ${sway.toFixed(2)};
          float sw = sin(uTime * 1.9 + ip.x * 0.35 + ip.z * 0.27) * 0.12 * gust + uGust * 0.16;
          vec3 wo = vec3(0.85, 0.0, 0.53) * sw + vec3(-0.53, 0.0, 0.85) * cos(uTime * 1.5 + ip.z * 0.31) * 0.07 * gust;
          for (int i = 0; i < 8; i++) {
            vec2 dv = ip.xz - uPush[i].xy;
            float dl = length(dv);
            float f = (1.0 - smoothstep(uPush[i].z * 0.35, uPush[i].z, dl)) * uPush[i].w;
            wo.xz += dv / max(dl, 0.05) * f * 0.36;
            wo.y -= f * 0.18;
          }
          mat3 im = mat3(instanceMatrix);
          transformed += transpose(im) * (wo * k) / dot(im[0], im[0]);
        }`);
  };
  mat.customProgramCacheKey = () => 'pw-plant' + sway + lit;
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  spots.forEach(([x, z, s], i) => {
    m.copy(trs(x, (yOf ? yOf(x, z) : groundHeight(x, z)) - 0.04, z, 0, (i * 2.399) % 6.283, 0, s));
    mesh.setMatrixAt(i, m);
    const v = 0.9 + ((i * 37) % 23) / 110; mesh.setColorAt(i, c.setRGB(v, v, v * 0.97));
  });
  mesh.name = 'plants';
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

export function plantTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  draw(x, new Pen(x, 77));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
export const stemLine = (x, x0, y0, x1, y1, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.lineCap = 'round'; x.beginPath(); x.moveTo(x0, y0); x.quadraticCurveTo((x0 + x1) / 2 + (x1 - x0) * 0.1, (y0 + y1) / 2, x1, y1); x.stroke(); };
export const blade = (x, bx, by, tx, ty, w, col) => { x.fillStyle = col; x.beginPath(); x.moveTo(bx - w, by); x.quadraticCurveTo(bx - w * 0.6 + (tx - bx) * 0.35, (by + ty) / 2, tx, ty); x.quadraticCurveTo(bx + w + (tx - bx) * 0.45, (by + ty) / 2 + 4, bx + w, by); x.fill(); };

export function grassField(scene, count, area, avoid = () => false, seed = 5, { rich = true, trees = [], rocks = [] } = {}) {
  const r = rng(seed);
  const patch = (n, fit, size) => { const out = []; for (let i = 0; i < n * 5 && out.length < n; i++) { const x = (r() - 0.5) * area, z = (r() - 0.5) * area; if (!fit(x, z) || avoid(x, z)) continue; out.push([x, z, size()]); } return out; };
  // Tall clumps, thicker in some places than others.
  const tall = patch(count, (x, z) => N(x * 0.06 + 11, z * 0.06 + 5) + r() * 0.45 > 0.6, () => 0.6 + r() * 0.75);
  plantField(scene, plantTexture(128, 96, (x, pen) => {
    for (let i = 0; i < 13; i++) { const bx = 14 + i * 8 + pen.rand(-3, 3), lean = pen.rand(-20, 20), h = 44 + pen.rand(0, 44); blade(x, bx, 96, bx + lean, 96 - h, 4.6, '#3f5526'); blade(x, bx, 96, bx + lean * 0.96, 98 - h, 3, ['#7d9845', '#9fb35a', '#6d8a3c', '#b4bd66'][i % 4]); }
  }), tall, { lit: rich });
  if (!rich) return;
  // Short, soft turf between, with no ink to it.
  plantField(scene, plantTexture(128, 64, (x, pen) => { for (let i = 0; i < 26; i++) { const bx = 4 + i * 4.7 + pen.rand(-2, 2), h = 22 + pen.rand(0, 30); blade(x, bx, 64, bx + pen.rand(-12, 12), 64 - h, 2.6, ['#93a653', '#a9b562', '#83994a', '#bcc06d'][i % 4]); } }),
    patch(Math.round(count * 2.6), (x, z) => N(x * 0.05 + 3, z * 0.05 + 50) + r() * 0.5 > 0.45, () => 0.55 + r() * 0.5), { w: 0.95, h: 0.36, sway: 0.8 });
  // Wild flowers, each kind in its own drifts.
  const flower = (petal, heart, n, big) => plantTexture(96, 96, (x, pen) => {
    for (let i = 0; i < 4; i++) { blade(x, 20 + i * 18, 96, 20 + i * 18 + pen.rand(-10, 10), 58, 3, '#7f9748'); }
    for (const [fx, fy] of [[24, 36], [48, 20], [72, 38], [40, 52]].slice(0, big ? 3 : 4)) {
      stemLine(x, 48 + (fx - 48) * 0.4, 96, fx, fy, 2.4, '#5f7a38');
      const R = big ? 10 : 7.5;
      x.lineWidth = 1.2; x.strokeStyle = 'rgba(60,40,30,.55)'; x.fillStyle = petal;
      for (let k = 0; k < n; k++) { const a = (k / n) * 6.283 + fx; x.beginPath(); x.ellipse(fx + Math.cos(a) * R * 0.62, fy + Math.sin(a) * R * 0.62, R * 0.62, R * 0.4, a, 0, 7); x.fill(); x.stroke(); }
      x.beginPath(); x.arc(fx, fy, R * 0.36, 0, 7); x.fillStyle = heart; x.fill(); x.stroke();
    }
  });
  const spike = plantTexture(96, 96, (x) => { for (let i = 0; i < 5; i++) { const fx = 14 + i * 17, top = 16 + (i % 3) * 13; stemLine(x, fx, 96, fx + (i - 2) * 3, top, 2.2, '#66803c'); for (let k = 0; k < 9; k++) { x.fillStyle = k % 2 ? '#8a6bb5' : '#a68acb'; x.beginPath(); x.ellipse(fx + (i - 2) * 3 * (1 - k / 12) + (k % 2 ? 3.4 : -3.4), top + k * 5, 4, 2.9, 0, 0, 7); x.fill(); } } });
  for (const [i, tex] of [flower('#fffaf0', '#e6b23c', 9, true), flower('#f3cb45', '#c98a1e', 6, false), flower('#d2563f', '#4a2418', 5, true), spike].entries()) {
    plantField(scene, tex, patch([150, 170, 90, 120][i], (x, z) => N(x * 0.09 + 17 * i, z * 0.09 + 31 * i) > 0.66, () => 0.55 + r() * 0.3), { w: 0.6, h: 0.6, sway: 0.9 });
  }
  // Ferns and mushrooms about the trees; a few by the rocks.
  const about = (list, n, r0, r1, size) => { const out = []; for (let i = 0; i < n && list.length; i++) { const t = list[Math.floor(r() * list.length)], a = r() * 6.28, d = r0 + r() * (r1 - r0), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d; if (!avoid(x, z)) out.push([x, z, size()]); } return out; };
  plantField(scene, plantTexture(128, 96, (x) => {
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.36, L = 78 - Math.abs(i - 3) * 5, ex = 64 + Math.cos(a) * L, ey = 96 + Math.sin(a) * L; stemLine(x, 64, 96, ex, ey, 2.4, '#4c6b33'); for (let k = 2; k < 11; k++) { const u = k / 11, px = 64 + (ex - 64) * u, py = 96 + (ey - 96) * u, w = 15 * (1 - u) + 4; for (const sg of [-1, 1]) { x.fillStyle = i % 2 ? '#6f9145' : '#5c7f3c'; x.beginPath(); x.ellipse(px + Math.cos(a + sg * 1.1) * w * 0.55, py + Math.sin(a + sg * 1.1) * w * 0.55, w * 0.6, 2.8, a + sg * 1.1, 0, 7); x.fill(); } } }
  }), about(trees, 230, 0.7, 2.4, () => 0.7 + r() * 0.6), { w: 1.1, h: 0.75, cards: 3, sway: 0.5 });
  plantField(scene, plantTexture(64, 64, (x) => { for (const [mx, my, R] of [[20, 34, 11], [42, 24, 15], [52, 46, 8]]) { x.fillStyle = '#efe3c8'; x.strokeStyle = '#4a342a'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(mx - R * 0.3, 64); x.lineTo(mx - R * 0.24, my); x.lineTo(mx + R * 0.24, my); x.lineTo(mx + R * 0.3, 64); x.fill(); x.stroke(); x.fillStyle = '#b5482f'; x.beginPath(); x.ellipse(mx, my, R, R * 0.8, 0, Math.PI, 0); x.closePath(); x.fill(); x.stroke(); x.fillStyle = '#f5e8cf'; for (const [dx, dy] of [[-0.45, -0.3], [0.2, -0.5], [0.5, -0.18]]) { x.beginPath(); x.arc(mx + dx * R, my + dy * R, R * 0.14, 0, 7); x.fill(); } } }),
    about(trees, 70, 0.5, 1.5, () => 0.7 + r() * 0.5), { w: 0.42, h: 0.42, sway: 0 });
  plantField(scene, plantTexture(128, 96, (x, pen) => { for (let i = 0; i < 12; i++) blade(x, 18 + i * 8, 96, 18 + i * 8 + pen.rand(-22, 22), 34 + pen.rand(-12, 16), 4, ['#8d8f4b', '#a89b55', '#75853f'][i % 3]); }), about(rocks, 150, 0.8, 1.8, () => 0.5 + r() * 0.5));
}

// ---------- sky ----------

// A heaped summer cloud: round billows on a flat base, lit from one side, shaded under, thinly inked along the top.
function cloudTexture(seed) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d'), r = rng(seed * 7 + 1);
  const balls = [];
  const n = 8 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) { const u = i / (n - 1), hump = Math.sin(Math.PI * u) ** 0.8; balls.push([70 + u * 372 + (r() - 0.5) * 24, 186 - hump * (34 + r() * 46), 26 + hump * (28 + r() * 26)]); }
  for (let i = 0; i < 3; i++) balls.push([170 + i * 85 + (r() - 0.5) * 40, 96 + r() * 28, 38 + r() * 22]);
  const shape = (grow, dx = 0, dy = 0) => { x.beginPath(); for (const [bx, by, br] of balls) { x.moveTo(bx + dx + br + grow, by + dy); x.arc(bx + dx, by + dy, Math.max(1, br + grow), 0, 7); } };
  x.save();
  x.beginPath(); x.rect(0, 0, 512, 200); x.clip();
  shape(2.4); x.fillStyle = 'rgba(92,92,104,.75)'; x.fill();
  x.restore();
  x.save();
  x.beginPath(); x.rect(0, 0, 512, 198); x.clip();
  shape(0); x.clip();
  const g = x.createLinearGradient(0, 60, 0, 200); g.addColorStop(0, '#fffaf0'); g.addColorStop(0.55, '#f6ecd9'); g.addColorStop(1, '#c9c3c6');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  // Each billow rounded by a soft shade low on its right and a light high on its left.
  for (const [bx, by, br] of balls) {
    const s1 = x.createRadialGradient(bx - br * 0.35, by - br * 0.4, br * 0.2, bx, by, br * 1.08); s1.addColorStop(0, 'rgba(255,255,250,.55)'); s1.addColorStop(0.6, 'rgba(255,250,240,0)'); s1.addColorStop(1, 'rgba(150,145,165,.2)');
    x.fillStyle = s1; x.beginPath(); x.arc(bx, by, br, 0, 7); x.fill();
  }
  x.restore();
  // The base fades off rather than ending in a line.
  x.globalCompositeOperation = 'destination-out';
  const f = x.createLinearGradient(0, 170, 0, 202); f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, 'rgba(0,0,0,1)'); x.fillStyle = f; x.fillRect(0, 168, 512, 90);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.premultiplyAlpha = true;
  return t;
}

export function buildSky(scene) {
  const geo = new THREE.SphereGeometry(400, 24, 12);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#5f9fc4') }, mid: { value: new THREE.Color('#dbe6da') }, bot: { value: new THREE.Color('#efe0bf') }, glow: { value: new THREE.Color('#fff0c4') }, sunAt: { value: new THREE.Vector3(0, 1, 0) }, haze: { value: 1 }, stars: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top, mid, bot, glow, sunAt; uniform float haze, stars; varying vec3 vP;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main(){
        vec3 d = normalize(vP); float h = d.y;
        vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.5, h)) : mix(mid, bot, smoothstep(0.0, 0.2, -h));
        // Deeper overhead, and warm round the sun, most of all low down.
        c = mix(c, top * 0.82, smoothstep(0.45, 1.0, h) * 0.6);
        float s = max(0.0, dot(d, sunAt));
        c = mix(c, glow, haze * (0.5 * pow(s, 10.0) * (1.0 - smoothstep(0.1, 0.7, h)) + 0.35 * pow(s, 40.0)));
        // The first stars of the evening.
        if (stars > 0.01 && h > 0.08) {
          vec3 q = d * 90.0, id = floor(q); float r = hash(id);
          float st = step(0.985, r) * smoothstep(0.32, 0.05, length(fract(q) - 0.5)) * smoothstep(0.08, 0.4, h);
          c += vec3(1.0, 0.95, 0.85) * st * stars * (0.4 + 0.6 * fract(r * 91.0));
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  scene.add(sky);
  // A hand-painted sun where the light comes from.
  const sunTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(128, 128, 20, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,240,200,0.9)'); g.addColorStop(0.35, 'rgba(255,230,170,0.35)'); g.addColorStop(1, 'rgba(255,230,170,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const pen = new Pen(x, 4);
    pen.paint(pen.ell(128, 128, 38, 38, 0, 20, 0.02), '#fbe6a6', { ink: 3, edge: 6 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; pen.line([[128 + Math.cos(a) * 50, 128 + Math.sin(a) * 50], [128 + Math.cos(a) * (64 + (i % 2) * 10), 128 + Math.sin(a) * (64 + (i % 2) * 10)]], 3, '#c99a4a'); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, fog: false, depthWrite: false, transparent: true }));
  sun.position.set(-30, 50, 25).normalize().multiplyScalar(330); sun.scale.setScalar(70);
  scene.add(sun);
  // A ring of far-off hills, painted in two hazy layers, so the horizon has depth.
  const hillTex = (() => {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 256;
    const x = c.getContext('2d');
    const R = rng(44);
    for (const [base, amp, col, edge] of [[120, 70, '#a8b9b1', '#7f908a'], [170, 45, '#8ea592', '#5f7564']]) {
      const pts = [];
      for (let i = 0; i <= 64; i++) { const u = i / 64; pts.push([u * 2048, base - (Math.sin(u * Math.PI * 6 + base) * 0.5 + 0.5) * amp * (0.5 + R() * 0.5) - R() * 12]); }
      x.beginPath(); x.moveTo(0, 256); for (const [px, py] of pts) x.lineTo(px, py); x.lineTo(2048, 256); x.closePath();
      x.fillStyle = col; x.fill();
      x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.strokeStyle = edge; x.lineWidth = 3; x.stroke();
    }
    // And in front of them the far edge of the forest, pine upon pine.
    for (const [base, col, hgt, gap] of [[206, '#7d9483', 22, 9], [226, '#6b8674', 30, 12]]) {
      x.fillStyle = col; x.fillRect(0, base, 2048, 256 - base);
      for (let px = -10; px < 2060; px += gap * (0.5 + R() * 0.9)) { const h = hgt * (0.55 + R() * 0.7), w = h * 0.36; x.beginPath(); x.moveTo(px - w, base + 4); x.lineTo(px - w * 0.35, base - h * 0.4); x.lineTo(px - w * 0.6, base - h * 0.4); x.lineTo(px, base - h); x.lineTo(px + w * 0.6, base - h * 0.4); x.lineTo(px + w * 0.35, base - h * 0.4); x.lineTo(px + w, base + 4); x.fill(); }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 3; return t;
  })();
  const hills = new THREE.Mesh(new THREE.CylinderGeometry(340, 340, 80, 64, 1, true), new THREE.MeshBasicMaterial({ map: hillTex, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, opacity: 0.9 }));
  hills.position.y = 12;
  scene.add(hills);
  const r = rng(12);
  const clouds = [];
  for (let i = 0; i < 12; i++) {
    const tex = cloudTexture(30 + i);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true, premultipliedAlpha: true }));
    const a = (i / 12) * Math.PI * 2 + r() * 0.5, d = 230 + r() * 80;
    // A few great banks of it far off and low, some small scraps riding high, the rest between.
    const big = i % 4 === 1, scrap = i % 4 === 3;
    s.position.set(Math.cos(a) * d, big ? 56 + r() * 10 : scrap ? 105 + r() * 60 : 50 + r() * 60, Math.sin(a) * d);
    const k = big ? 150 + r() * 40 : scrap ? 34 + r() * 16 : 60 + r() * 45; s.scale.set(k, k * (big ? 0.56 : scrap ? 0.42 : 0.5), 1);
    s.userData.a = a; s.userData.d = d; s.userData.speed = (big ? 0.0012 : scrap ? 0.004 : 0.002) + r() * 0.002;
    scene.add(s); clouds.push(s);
  }
  // High, thin cloud: soft smears with no edge to them.
  const wispTex = [3, 8].map((seed) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d'), R = rng(seed);
    for (let i = 0; i < 26; i++) { const u = R(), px = 60 + u * 390, py = 64 + Math.sin(u * 5 + seed) * 18 + (R() - 0.5) * 24, rad = 18 + R() * 34; x.save(); x.translate(px, py); x.rotate(-0.12); x.scale(2.6, 0.36); const g = x.createRadialGradient(0, 0, 0, 0, 0, rad); g.addColorStop(0, 'rgba(255,252,244,.2)'); g.addColorStop(1, 'rgba(255,252,244,0)'); x.fillStyle = g; x.beginPath(); x.arc(0, 0, rad, 0, 7); x.fill(); x.restore(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  });
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: wispTex[i % 2], fog: false, depthWrite: false, transparent: true, opacity: 0.75 }));
    const a = (i / 6) * Math.PI * 2 + r(), d = 250; s.position.set(Math.cos(a) * d, 150 + r() * 70, Math.sin(a) * d); s.scale.set(190 + r() * 80, 46, 1);
    s.userData.a = a; s.userData.d = d; s.userData.speed = 0.0015; s.renderOrder = -1; scene.add(s); clouds.push(s);
  }
  // Birds wheeling over the forest: ink strokes with two wing positions.
  const birdTex = [0, 1].map((up) => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 32;
    const x = c.getContext('2d');
    x.strokeStyle = '#2a1d15'; x.lineWidth = 3.2; x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath();
    if (up) { x.moveTo(4, 8); x.quadraticCurveTo(18, 6, 32, 20); x.quadraticCurveTo(46, 6, 60, 8); }
    else { x.moveTo(6, 22); x.quadraticCurveTo(18, 12, 32, 18); x.quadraticCurveTo(46, 12, 58, 22); }
    x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  });
  const birds = [];
  for (let i = 0; i < 7; i++) {
    const b = new THREE.Sprite(new THREE.SpriteMaterial({ map: birdTex[0], fog: true, transparent: true, depthWrite: false }));
    b.scale.set(1.8, 0.9, 1);
    b.userData = { c: [r() * 60 - 30, -10 + r() * 40], rad: 25 + r() * 35, h: 28 + r() * 16, sp: (0.1 + r() * 0.08) * (r() < 0.5 ? -1 : 1), ph: r() * 6 };
    scene.add(b); birds.push(b);
  }
  return {
    sky, clouds, birds, sun, hills,
    update(t) {
      for (const c of clouds) { const u = c.userData; u.a += u.speed * 0.016; c.position.x = Math.cos(u.a) * u.d; c.position.z = Math.sin(u.a) * u.d; }
      for (const b of birds) {
        const u = b.userData, a = u.ph + t * u.sp;
        b.position.set(u.c[0] + Math.cos(a) * u.rad, u.h + Math.sin(t * 0.7 + u.ph) * 2, u.c[1] + Math.sin(a) * u.rad);
        // Flap a few beats, then glide.
        const flap = Math.sin(t * 1.3 + u.ph) > -0.2 ? Math.floor(t * 7 + u.ph * 3) % 2 : 0;
        b.material.map = birdTex[flap];
      }
    },
  };
}

// Soft contact shadow under feet.
let blobTex = null;
export function blobShadow(r = 0.55) {
  if (!blobTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 4, 32, 32, 31);
    g.addColorStop(0, 'rgba(50,35,40,0.42)'); g.addColorStop(1, 'rgba(50,35,40,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    blobTex = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, fog: true }));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 1;
  return m;
}

export { pineGeometry, birchGeometry, bushGeometry, rockGeometry };
