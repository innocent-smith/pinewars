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
// Two rings spreading through the grass from a blast, a slam or a howl: (x, z, how far out the ring is, strength).
export const grassRipple = { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] };
// Wind running over the meadow in bands going downwind (the way the trees lean), bent so they never look ruled:
// 0 between gusts, 1 on a crest. And what a ripple does to a plant standing at p.
const WAVE_GLSL = `
uniform vec4 uRipple[2];
float pwWave(vec2 p, float t) {
  float along = dot(p, vec2(0.85, 0.53)), across = dot(p, vec2(-0.53, 0.85));
  float s = sin(along * 0.19 - t * 1.25 + sin(across * 0.11 + t * 0.17) * 1.9) * 0.62 + sin(along * 0.43 - t * 2.1 + across * 0.21) * 0.38;
  return smoothstep(0.1, 0.95, s);
}
vec3 pwRipple(vec2 p) {
  vec3 o = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 dv = p - uRipple[i].xy;
    float dl = length(dv);
    float f = (1.0 - smoothstep(0.0, 1.5, abs(dl - uRipple[i].z))) * uRipple[i].w;
    o.xz += dv / max(dl, 0.05) * f * 0.5;
    o.y -= f * 0.2;
  }
  return o;
}
`;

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
export function buildTerrain(size = 220, seg = 110, pathFn = () => 0, near = [], tintFn = null, fine = true) {
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const uv = g.getAttribute('uv');
  const c = new THREE.Color(), a = new THREE.Color(GROUND.grass), b = new THREE.Color(GROUND.grassDark), l = new THREE.Color(GROUND.grassLight), d = new THREE.Color(GROUND.dirt), dd = new THREE.Color(GROUND.dirtDark);
  const dry = new THREE.Color('#c4b262'), lush = new THREE.Color('#78993f'), moss = new THREE.Color('#8a9a3c');
  // How grassy each corner is (1 turf, 0 the bare road or a steep bank), for whatever grows on it.
  const grassy = new Float32Array(pos.count).fill(1);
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
    if (p > 0) { c.lerp(d, Math.min(1, p)).lerp(dd, Math.min(1, p) * Math.max(0, n2 - 0.5) * 0.9); grassy[i] = 1 - Math.min(1, Math.max(0, (p - 0.16) / 0.3)); }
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
      grassy[i] *= 1 - k;
    }
    if (tintFn) tintFn(x, z, y, c, slope);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = toonMaterial({ vertexColors: true, map: strokeTexture(), contours: true, wet: true });
  // Turf drawn into the grass itself: blades in tussocks close to, a mottle of them far off. Nothing on bare earth.
  {
    const base = m.onBeforeCompile, key = m.customProgramCacheKey(), turf = { value: turfTexture() };
    m.userData.turf = turf.value;
    m.onBeforeCompile = (sh) => {
      base(sh);
      sh.uniforms.uTurf = turf; sh.uniforms.uDetail = shared.detail;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uTurf;\nuniform sampler2D uDetail;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            ${fine ? `vec3 gd = texture2D(uDetail, vWorldAt.xz / 3.3).rgb, gd2 = texture2D(uDetail, vWorldAt.zx / 11.0 + 0.21).rgb;
            // (Where the grass gives out isn't a clean fade: it comes and goes with the grain of the ground.)
            float grassK = 1.0 - smoothstep(0.07, 0.14, diffuseColor.r - diffuseColor.g + (gd2.r - 0.5) * 0.1 + (gd.r - 0.5) * 0.05);` : 'float grassK = 1.0 - smoothstep(0.05, 0.16, diffuseColor.r - diffuseColor.g);'}
            ${fine ? 'vec3 tf = texture2D(uTurf, vWorldAt.xz / 4.6).rgb * 0.62 + texture2D(uTurf, vWorldAt.zx / 19.0 + 0.37).rgb * 0.5;' : 'vec3 tf = texture2D(uTurf, vWorldAt.xz / 4.6).rgb * 1.12;'}
            diffuseColor.rgb *= mix(vec3(1.0), tf, grassK);
            ${fine ? `// Bare earth: grit and small stones in it, and the streaks of where it's been trodden and washed.
            diffuseColor.rgb *= mix(1.0, (0.84 + 0.32 * gd.r) * mix(0.7, 1.0, gd.b) * (0.9 + 0.2 * gd2.r), 1.0 - grassK);
            // Close to, the ground under the turf is in the turf's shade, so the blades stand out of it. (Only as far
            // as the turf is thick: past that the bare ground would show as a dark band round the viewer.)
            diffuseColor.rgb *= 1.0 - 0.2 * grassK * (1.0 - smoothstep(4.0, 11.0, distance(vWorldAt.xyz, cameraPosition)));` : ''}
          }`);
    };
    m.customProgramCacheKey = () => key + '-turf' + (fine ? 4 : 1);
  }
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'terrain';
  // The ground as a picture for the turf to read: its colour, and its height in the fourth place.
  const n1 = seg + 1, px = new Uint16Array(pos.count * 4), H = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < pos.count; i++) { px[i * 4] = H(col[i * 3]); px[i * 4 + 1] = H(col[i * 3 + 1]); px[i * 4 + 2] = H(col[i * 3 + 2]); px[i * 4 + 3] = H(pos.getY(i)); }
  const tex = new THREE.DataTexture(px, n1, n1, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const heights = new Float32Array(pos.count); for (let i = 0; i < pos.count; i++) heights[i] = pos.getY(i);
  mesh.userData.ground = { tex, size, seg, grassy, heights };
  return mesh;
}

// Blades of grass in tussocks, to be multiplied into the ground's colour (mid grey leaves it as it is). It tiles.
function turfTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'), r = rng(19);
  x.fillStyle = 'rgb(226,226,222)'; x.fillRect(0, 0, S, S);
  const stroke = (px, py, a, l, w, col) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      if (px + ox < -40 || px + ox > S + 40 || py + oy < -40 || py + oy > S + 40) continue;
      x.fillStyle = col; x.beginPath();
      const bx = px + ox, by = py + oy, tx = bx + Math.cos(a) * l, ty = by + Math.sin(a) * l, nx = -Math.sin(a) * w, ny = Math.cos(a) * w;
      x.moveTo(bx - nx, by - ny); x.quadraticCurveTo(bx + (tx - bx) * 0.5 - nx * 0.8, by + (ty - by) * 0.5 - ny * 0.8, tx, ty); x.quadraticCurveTo(bx + (tx - bx) * 0.5 + nx * 0.8, by + (ty - by) * 0.5 + ny * 0.8, bx + nx, by + ny); x.fill();
    }
  };
  // Soft shade under each tussock first, then its blades: dark ones low, pale ones over them.
  const clumps = Array.from({ length: 430 }, () => [r() * S, r() * S, 8 + r() * 15, r() * 6.283]);
  for (const [cx, cy, R] of clumps) for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
    if (cx + ox < -60 || cx + ox > S + 60 || cy + oy < -60 || cy + oy > S + 60) continue;
    const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, R * 1.5); g.addColorStop(0, 'rgba(150,160,120,0.34)'); g.addColorStop(1, 'rgba(150,160,120,0)');
    x.fillStyle = g; x.fillRect(cx + ox - R * 1.5, cy + oy - R * 1.5, R * 3, R * 3);
  }
  for (const [cx, cy, R, lean] of clumps) {
    const n = 7 + Math.floor(r() * 8);
    for (let i = 0; i < n; i++) {
      const a = lean + (r() - 0.5) * 1.7, d = r() * R * 0.7, l = R * (0.5 + r() * 0.7), q = r() * 6.283;
      const bx = cx + Math.cos(q) * d, by = cy + Math.sin(q) * d;
      stroke(bx, by, a, l, 2.1 + r() * 1.2, `rgba(118,136,88,${0.5 + r() * 0.3})`);
      stroke(bx + 0.8, by - 0.8, a + 0.06, l * 0.86, 1.1 + r() * 0.8, `rgba(250,255,220,${0.34 + r() * 0.36})`);
    }
  }
  // Loose blades between.
  for (let i = 0; i < 2200; i++) { const pale = r() < 0.4; stroke(r() * S, r() * S, r() * 6.283, 5 + r() * 9, 1 + r() * 1.1, pale ? `rgba(250,255,224,${0.2 + r() * 0.3})` : `rgba(126,140,94,${0.24 + r() * 0.3})`); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
  return t;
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

// A limb: a tube along a line of points, thick at its foot and thin at its tip. rAt(u), colorAt(x, y, z).
function limb(pts, rAt, colorAt, sides = 7, n = 8) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const fr = curve.computeFrenetFrames(n, false), P = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const c = curve.getPointAt(i / n), rr = rAt(i / n), N1 = fr.normals[i], B1 = fr.binormals[i];
    for (let k = 0; k < sides; k++) { const a = (k / sides) * 6.283, ca = Math.cos(a) * rr, sa = Math.sin(a) * rr; P.push(c.x + N1.x * ca + B1.x * sa, c.y + N1.y * ca + B1.y * sa, c.z + N1.z * ca + B1.z * sa); }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < sides; k++) { const a = i * sides + k, b = i * sides + ((k + 1) % sides); idx.push(a, b, a + sides, b, b + sides, a + sides); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(idx); g.computeVertexNormals();
  return tint(g, colorAt);
}

// A weeping willow: a gnarled trunk leaning out on spread roots, boughs arching up and over, a soft mop of a crown,
// and curtains of leafy strands hanging from under its rim nearly to the ground, paler toward their tips.
// part: 'body' (inked) or 'tresses' (the strands: two-sided, no ink, and they swing: aHang says how far).
// kind: 0 as it grows; 1 somebody lives in it (a round door between the roots, a window, a lantern by the door);
// 2 a swing hangs from a bough.
export function willowGeometry(seed, fine = true, part = 'body', kind = 0) {
  const r = rng(seed);
  const bark = (x, y, z) => mixHex(mixHex('#4b392a', '#7a6149', Math.min(1, y / 3.4)), '#8f7a5c', N(x * 5 + y * 1.3, z * 5) > 0.62 ? 0.35 : 0);
  const TOP = [0.34, 3.05, 0.06], fat = kind === 1 ? 1.3 : 1;   // (a stouter trunk when somebody lives in it)
  const parts = [limb([[0, -0.15, 0], [0.04, 0.6, 0.02], [0.2, 1.7, 0.1], [0.36, 2.5, 0.08], TOP], (u) => (0.2 + 0.26 * (1 - u) ** 3 + 0.03 * Math.sin(u * 9)) * (1 + (fat - 1) * (1 - u * 0.7)), bark, 9, 9)];
  // Roots like toes, gripping the bank.
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.3 + r() * 0.3, l = 0.7 + r() * 0.35; parts.push(limb([[Math.cos(a) * 0.2, 0.42, Math.sin(a) * 0.2], [Math.cos(a) * 0.48, 0.13, Math.sin(a) * 0.48], [Math.cos(a) * (0.5 + l), -0.12, Math.sin(a) * (0.5 + l)]], (u) => 0.15 - u * 0.1, bark, 6, 4)); }
  // A knot hole, and a burl below it.
  if (kind !== 1) {
    parts.push(painted(new THREE.SphereGeometry(0.13, 7, 5), '#2c2018', trs(0.12, 1.62, 0.3, 0, 0, 0, 0.8, 1.15, 0.35)));
    parts.push(painted(new THREE.TorusGeometry(0.13, 0.04, 5, 9), '#806750', trs(0.12, 1.62, 0.31, 0, 0, 0, 0.85, 1.2, 1)));
  }
  parts.push(painted(new THREE.SphereGeometry(0.16, 6, 4), '#6b5440', trs(-0.2, 0.95, 0.14, 0, 0, 0, 1, 0.8, 0.8)));
  // Boughs arching up and out, then over; a leader up the middle. Each one's far end is where a curtain hangs from.
  const ends = [], nb = 6;
  for (let i = 0; i < nb; i++) {
    const a = (i / nb) * 6.283 + 0.4 + r() * 0.35, out = 2.0 + r() * 0.5, cx = Math.cos(a), cz = Math.sin(a), up = 1.35 + r() * 0.35;
    const e = [TOP[0] + cx * out, TOP[1] + up * 0.72, TOP[2] + cz * out];
    ends.push([a, e]);
    parts.push(limb([TOP, [TOP[0] + cx * out * 0.3, TOP[1] + up * 0.72, TOP[2] + cz * out * 0.3], [TOP[0] + cx * out * 0.7, TOP[1] + up, TOP[2] + cz * out * 0.7], e], (u) => 0.13 - u * 0.09, bark, 6, 6));
  }
  parts.push(limb([TOP, [TOP[0] - 0.05, TOP[1] + 1.0, TOP[2]], [TOP[0] + 0.05, TOP[1] + 1.9, TOP[2]]], (u) => 0.13 - u * 0.08, bark, 6, 4));
  // The crown is a dome, not a parasol: one full mop on top, and round it a lobe over each bough that droops down
  // over the side, so the whole reads as a head of hair.
  const leafy = (yy, k) => mixHex(mixHex('#55783a', '#86a548', Math.max(0, Math.min(1, 0.5 + yy * 0.7))), '#c0d06e', Math.max(0, yy) ** 2 * 0.75 + k * 0.1);
  const blob = (x, y, z, sx, sy, sz, sag, i) => {
    const g = new THREE.IcosahedronGeometry(1, fine ? 2 : 1); g.deleteAttribute('normal'); g.deleteAttribute('uv');
    const m = mergeVertices(g, 1e-3), p = m.getAttribute('position'), a = Math.atan2(z - TOP[2], x - TOP[0]), ox = Math.cos(a), oz = Math.sin(a);
    for (let k = 0; k < p.count; k++) {
      const px = p.getX(k), py = p.getY(k), pz = p.getZ(k);
      const q = 0.86 + N(px * 2.2 + i * 9 + seed, pz * 2.2 + py * 2) * 0.3, o = px * ox + pz * oz;
      p.setXYZ(k, px * q, py * q - Math.max(0, o + 0.15) ** 2 * sag, pz * q);
    }
    m.computeVertexNormals();
    return tint(m, (px, py) => leafy(py, (i % 3) * 0.4), trs(x, y, z, 0, 0, 0, sx, sy, sz));
  };
  parts.push(blob(TOP[0], TOP[1] + 1.8, TOP[2], 1.75, 1.2, 1.75, 0, 0));
  ends.forEach(([a, e], i) => parts.push(blob(TOP[0] + Math.cos(a) * 1.62, TOP[1] + 1.02 + r() * 0.12, TOP[2] + Math.sin(a) * 1.62, 1.3 + r() * 0.12, 1.0, 1.3 + r() * 0.12, 0.62, i + 1)));
  if (kind === 1) {
    // Somebody's front door: round-topped, set between two roots, with a knob, a step, a lit window over it and a
    // lantern on a hook.
    const D = trs(0.0, 0.0, 0.56, -0.1, 0, 0, 1.3, 1.3, 1.3);
    const arch = (w, h, d, c, z) => [painted(new THREE.BoxGeometry(w, h - w / 2, d), c, D.clone().multiply(trs(0, (h - w / 2) / 2, z))), painted(new THREE.CylinderGeometry(w / 2, w / 2, d, 9, 1, false, -Math.PI / 2, Math.PI), c, D.clone().multiply(trs(0, h - w / 2, z, Math.PI / 2, 0, 0)))];
    parts.push(...arch(0.5, 0.78, 0.07, '#4a3524', -0.02), ...arch(0.4, 0.7, 0.07, '#d9a23f', 0.02));
    for (const dx of [-0.067, 0.067]) parts.push(painted(new THREE.BoxGeometry(0.012, 0.6, 0.02), '#a8772a', D.clone().multiply(trs(dx, 0.31, 0.05))));
    parts.push(painted(new THREE.SphereGeometry(0.035, 6, 5), '#f0d27a', D.clone().multiply(trs(0.12, 0.34, 0.075))));
    for (const y of [0.16, 0.5]) parts.push(painted(new THREE.BoxGeometry(0.3, 0.035, 0.015), '#3c3630', D.clone().multiply(trs(-0.04, y, 0.06))));
    parts.push(painted(new THREE.CylinderGeometry(0.42, 0.46, 0.09, 8), '#a39b88', trs(0.02, 0.0, 0.98, 0, 0, 0, 1, 1, 0.7)));
    parts.push(painted(new THREE.CylinderGeometry(0.27, 0.3, 0.07, 7), '#b5ad9a', trs(0.34, -0.03, 1.5, 0, 0.5, 0, 1, 1, 0.75)));
    // A porch over it: the cap of a red toadstool, spotted.
    const Pc = trs(0, 1.2, 0.6, 0.42, 0, 0, 0.9, 0.9, 0.9);
    parts.push(painted(new THREE.SphereGeometry(0.5, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#c4523b', Pc.clone().multiply(trs(0, 0, 0, 0, 0, 0, 1, 0.55, 0.8))));
    parts.push(painted(new THREE.CylinderGeometry(0.46, 0.5, 0.04, 10), '#efe3c8', Pc.clone().multiply(trs(0, -0.01, 0, 0, 0, 0, 1, 1, 0.8))));
    for (const [sx, sy, sz, sr] of [[-0.22, 0.2, 0.2, 0.07], [0.2, 0.19, 0.24, 0.06], [0.0, 0.26, 0.08, 0.075], [0.03, 0.14, 0.34, 0.05], [-0.36, 0.1, 0.02, 0.05], [0.37, 0.1, 0.0, 0.05]]) parts.push(painted(new THREE.SphereGeometry(sr, 6, 4), '#f4ead2', Pc.clone().multiply(trs(sx, sy, sz, 0, 0, 0, 1, 0.5, 1))));
    // The window, up the trunk.
    const Wn = trs(0.29, 2.1, 0.34, -0.05, 0, 0, 1.15, 1.15, 1.15);
    parts.push(painted(new THREE.CylinderGeometry(0.15, 0.15, 0.07, 10), '#4a3524', Wn.clone().multiply(trs(0, 0, 0, Math.PI / 2, 0, 0))));
    parts.push(painted(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), '#ffd879', Wn.clone().multiply(trs(0, 0, 0.005, Math.PI / 2, 0, 0))));
    parts.push(painted(new THREE.BoxGeometry(0.22, 0.02, 0.1), '#4a3524', Wn.clone()), painted(new THREE.BoxGeometry(0.02, 0.22, 0.1), '#4a3524', Wn.clone()));
    // The lantern: an iron crook out of the bark, a little roofed lamp on it.
    parts.push(limb([[-0.2, 0.95, 0.2], [-0.6, 1.12, 0.42], [-0.7, 0.96, 0.52]], () => 0.016, () => '#3a342e', 4, 4));
    parts.push(painted(new THREE.ConeGeometry(0.085, 0.07, 4), '#3a342e', trs(-0.7, 0.89, 0.52, 0, 0.6, 0)));
    parts.push(painted(new THREE.BoxGeometry(0.09, 0.11, 0.09), '#ffd879', trs(-0.7, 0.8, 0.52, 0, 0.6, 0)));
    parts.push(painted(new THREE.BoxGeometry(0.12, 0.02, 0.12), '#3a342e', trs(-0.7, 0.735, 0.52, 0, 0.6, 0)));
  }
  if (kind === 2) {
    // A swing: two ropes down from the stoutest bough to a plank seat.
    const a = Math.PI / 2, bx = TOP[0] + Math.cos(a) * 1.55, bz = TOP[2] + Math.sin(a) * 1.55, by = TOP[1] + 1.5, tx = -Math.sin(a), tz = Math.cos(a);
    for (const s of [-0.24, 0.24]) parts.push(painted(new THREE.CylinderGeometry(0.014, 0.014, by - 0.72, 4), '#c8b48a', trs(bx + tx * s, (by + 0.72) / 2, bz + tz * s)));
    parts.push(painted(new THREE.BoxGeometry(0.62, 0.05, 0.2), '#b08a5a', trs(bx, 0.72, bz, 0, -a + Math.PI / 2, 0)));
  }
  if (part !== 'tresses') return mergeGeometries(parts.map((g) => (g.index ? g : mergeVertices(g))), false);
  // The strands. Each is a thin stem with slim leaves off it to either side, turned its own way so no curtain goes
  // edge-on to the eye. They pour over the shoulders of the dome and hang in curtains from under its rim, with gaps
  // between where the trunk shows through, and a few further in.
  const P = [], C = [], H = [], col = new THREE.Color();
  const tri = (a, b, c, ca, cb, cc, ha, hb, hc) => { P.push(...a, ...b, ...c); for (const q of [ca, cb, cc]) { col.set(q); C.push(col.r, col.g, col.b); } H.push(ha, hb, hc); };
  const strand = (ax, ay, az, a, len, w0, bow) => {
    const n = fine ? 6 : 3, dx = Math.cos(a), dz = Math.sin(a), tw = a + Math.PI / 2 + (r() - 0.5) * 2.2, tx = Math.cos(tw), tz = Math.sin(tw);
    const curl = (r() - 0.5) * 0.5, tone = r(), wob = r() * 6.3, wag = 0.05 + r() * 0.05;
    const at = (u) => { const o = bow * Math.sin(Math.min(1, u * 1.6) * Math.PI * 0.5) + curl * u * u * u * 0.5, w = Math.sin(u * 4.2 + wob) * wag * u; return [ax + dx * o - dz * w, ay - len * u, az + dz * o + dx * w]; };
    const hue = (u) => mixHex(mixHex('#587a31', '#8aa84a', tone), '#c9d877', u * u * 0.85), hang = (u) => u * u * (0.35 + len * 0.16);
    for (let i = 0; i < n; i++) {
      const u0 = i / n, u1 = (i + 1) / n, p0 = at(u0), p1 = at(u1), w = w0 * (1 - u0 * 0.55) * 0.5, w1 = i === n - 1 ? 0 : w0 * (1 - u1 * 0.55) * 0.5;
      const L0 = [p0[0] - tx * w, p0[1], p0[2] - tz * w], R0 = [p0[0] + tx * w, p0[1], p0[2] + tz * w], L1 = [p1[0] - tx * w1, p1[1], p1[2] - tz * w1], R1 = [p1[0] + tx * w1, p1[1], p1[2] + tz * w1];
      tri(L0, R0, L1, hue(u0), hue(u0), hue(u1), hang(u0), hang(u0), hang(u1));
      if (w1) tri(R0, R1, L1, hue(u0), hue(u1), hue(u1), hang(u0), hang(u1), hang(u1));
      // A slim leaf to each side, pointing down and a little out.
      for (const s of fine ? [-1, 1] : [i % 2 ? 1 : -1]) {
        const um = u0 + (s > 0 ? 0.25 : 0.72) / n, pm = at(um), ll = (0.3 + r() * 0.14) * (fine ? 1 : 1.5), lw = (0.075 + r() * 0.035) * (fine ? 1 : 1.5), ue = Math.min(1, um + ll / len);
        const off = (k, d) => [pm[0] + tx * s * lw * k, pm[1] - ll * d, pm[2] + tz * s * lw * k];
        const tip = off(1.7, 1), c0 = hue(um), c1 = hue(Math.min(1, um + 0.25));
        tri([pm[0], pm[1] + 0.03, pm[2]], off(1.45, 0.4), tip, c0, mixHex(c0, '#dbe58f', 0.32), c1, hang(um), hang(um), hang(ue));
        tri([pm[0], pm[1] + 0.03, pm[2]], tip, off(0.45, 0.58), c0, c1, mixHex(c0, '#3f5c27', 0.28), hang(um), hang(ue), hang(um));
      }
    }
  };
  const hem = (a) => 0.7 + 0.35 * Math.sin(a * 3 + seed) + r() * 0.55, RIM = TOP[1] + 0.42;
  // The curtain is drawn back on one side (where a door or a swing would be), like hair parted off a face.
  const part0 = (a) => Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2)));
  ends.forEach(([a0]) => {
    // Under the rim: the curtain proper.
    for (let k = 0, per = fine ? 12 : 5; k < per; k++) {
      const f = (k + 0.5) / per - 0.5, a = a0 + f * 0.98 + (r() - 0.5) * 0.06, R = 2.45 + r() * 0.5 - Math.abs(f) * 0.55, top = RIM - 0.1 + r() * 0.5 + Math.abs(f) * 0.3;
      const gap = part0(a);
      if (gap < 0.36) { r(); r(); r(); continue; }
      strand(TOP[0] + Math.cos(a) * R, top, TOP[2] + Math.sin(a) * R, a, Math.max(0.8, top - hem(a) - Math.max(0, 0.8 - gap) * 2.8), 0.05 + r() * 0.03, 0.2 + r() * 0.2);
    }
    // Over the shoulder: strands that start up on the lobe and pour off it.
    for (let k = 0, per = fine ? 5 : 2; k < per; k++) {
      const f = (k + 0.5) / per - 0.5, a = a0 + f * 0.9 + (r() - 0.5) * 0.1, R = 2.0 + r() * 0.35, top = TOP[1] + 1.3 + r() * 0.35;
      const full = Math.max(1.8, top - hem(a) - 0.5 - r() * 0.6);
      strand(TOP[0] + Math.cos(a) * R, top, TOP[2] + Math.sin(a) * R, a, part0(a) < 0.55 ? Math.min(full, 1.25) : full, 0.05, 0.95 + r() * 0.25);
    }
  });
  for (let k = 0, n = fine ? 12 : 5; k < n; k++) { const a = (k / n) * 6.283 + r() * 0.4, R = 1.0 + r() * 0.9, top = TOP[1] + 0.5 + r() * 0.4; if (part0(a) < 0.8) continue; strand(TOP[0] + Math.cos(a) * R, top, TOP[2] + Math.sin(a) * R, a, 1.1 + r() * 1.1, 0.05, 0.1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aHang', new THREE.Float32BufferAttribute(H, 1));
  g.computeVertexNormals();
  return g;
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
// plantLook.soft: the picture is being smoothed (MSAA), so a card's cut-out edge can be feathered instead of stepped.
export const plantLook = { soft: false };
export function plantField(scene, tex, spots, { w = 0.9, h = 0.68, sway = 1, color = '#fffdf2', cards = 2, lit = true, yOf = null } = {}) {
  const list = [];
  for (let i = 0; i < cards; i++) { const p = new THREE.PlaneGeometry(w, h); p.translate(0, h / 2, 0); p.rotateY((i / cards) * Math.PI); list.push(p); }
  const geo = mergeGeometries(list, false);
  { const n = geo.getAttribute('normal'); for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); }
  const mat = lit ? toonMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, color }) : new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, fog: true, color });
  mat.alphaToCoverage = plantLook.soft;
  const base = lit ? mat.onBeforeCompile : null;
  mat.onBeforeCompile = (sh) => {
    if (base) { base(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/normal \*= faceDirection;/g, '')); }
    sh.uniforms.uTime = windTime;
    sh.uniforms.uGust = shared.gust;
    sh.uniforms.uPush = grassPush;
    sh.uniforms.uRipple = grassRipple;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uGust;\nuniform vec4 uPush[8];' + WAVE_GLSL)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 ip = vec3(instanceMatrix[3]);
          float gust = sin(uTime * 0.6 + ip.x * 0.05) * 0.5 + 0.7 + uGust * 0.9;
          float k = position.y * position.y * 2.2 * ${sway.toFixed(2)};
          float sw = sin(uTime * 1.9 + ip.x * 0.35 + ip.z * 0.27) * 0.12 * gust + uGust * 0.16;
          vec3 wo = vec3(0.85, 0.0, 0.53) * sw + vec3(-0.53, 0.0, 0.85) * cos(uTime * 1.5 + ip.z * 0.31) * 0.07 * gust;
          // A gust's crest bows everything over as it passes, and a blast flattens a ring of it.
          float wave = pwWave(ip.xz, uTime) * (0.4 + uGust * 0.8);
          wo += vec3(0.85, -0.25, 0.53) * wave * 0.2 + pwRipple(ip.xz);
          #ifdef USE_INSTANCING_COLOR
            vColor.rgb *= 1.0 + wave * 0.1 * min(1.0, position.y * 3.0);
          #endif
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
  mat.customProgramCacheKey = () => 'pw-plant3' + sway + lit;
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

// (Drawn at twice the size it's laid out at, for a cleaner edge; and darker toward the root, as a clump is.)
export function plantTexture(w, h, draw, k = 2) {
  const c = document.createElement('canvas'); c.width = w * k; c.height = h * k;
  const x = c.getContext('2d');
  x.scale(k, k);
  draw(x, new Pen(x, 77));
  x.globalCompositeOperation = 'source-atop';
  const g = x.createLinearGradient(0, h, 0, h * 0.35); g.addColorStop(0, 'rgba(38,58,24,0.5)'); g.addColorStop(1, 'rgba(38,58,24,0)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
export const stemLine = (x, x0, y0, x1, y1, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.lineCap = 'round'; x.beginPath(); x.moveTo(x0, y0); x.quadraticCurveTo((x0 + x1) / 2 + (x1 - x0) * 0.1, (y0 + y1) / 2, x1, y1); x.stroke(); };
export const blade = (x, bx, by, tx, ty, w, col) => { x.fillStyle = col; x.beginPath(); x.moveTo(bx - w, by); x.quadraticCurveTo(bx - w * 0.6 + (tx - bx) * 0.35, (by + ty) / 2, tx, ty); x.quadraticCurveTo(bx + w + (tx - bx) * 0.45, (by + ty) / 2 + 4, bx + w, by); x.fill(); };

// ---------- turf ----------

// Where turf grows, as a picture for it to read: red is how much of it (none on the road or a steep bank, under
// water, in under a wall, or in the bare shade close round a trunk), green how lush it is just there.
// clear: [x, z, r0, r1] rounds with none inside r0, growing back out to r1.
export function turfMask(ground, { water = null, boxes = [], clear = [], res = 512 } = {}) {
  const { size, seg, grassy, heights } = ground, n1 = seg + 1, step = size / seg, half = size / 2, cell = size / res;
  const px = new Uint8Array(res * res * 2);
  for (let j = 0; j < res; j++) {
    const z = -half + (j + 0.5) * cell, fz = Math.min(seg - 1e-3, (z + half) / step), iz = Math.floor(fz), tz = fz - iz;
    for (let i = 0; i < res; i++) {
      const x = -half + (i + 0.5) * cell, fx = Math.min(seg - 1e-3, (x + half) / step), ix = Math.floor(fx), tx = fx - ix;
      const a = iz * n1 + ix, b = a + n1, w = (l) => (l[a] * (1 - tx) + l[a + 1] * tx) * (1 - tz) + (l[b] * (1 - tx) + l[b + 1] * tx) * tz;
      let g = w(grassy);
      if (water != null) g *= Math.min(1, Math.max(0, (w(heights) - water - 0.1) / 0.3));
      const at = (j * res + i) * 2;
      px[at] = g * 255;
      // (Long in some places, cropped short in others, in patches a few strides across.)
      px[at + 1] = Math.min(1, Math.max(0, N(x * 0.11 + 5, z * 0.11 + 70) * 1.5 - 0.3 + (N(x * 0.5, z * 0.5 + 9) - 0.5) * 0.35)) * 255;
    }
  }
  const cellOf = (v) => Math.floor((v + half) / cell);
  for (const [x, z, sx, sz] of boxes) {
    for (let j = Math.max(0, cellOf(z - sz / 2 - 0.25) - 1); j <= Math.min(res - 1, cellOf(z + sz / 2 + 0.25) + 1); j++)
      for (let i = Math.max(0, cellOf(x - sx / 2 - 0.25) - 1); i <= Math.min(res - 1, cellOf(x + sx / 2 + 0.25) + 1); i++) px[(j * res + i) * 2] = 0;
  }
  for (const [x, z, r0, r1] of clear) {
    for (let j = Math.max(0, cellOf(z - r1)); j <= Math.min(res - 1, cellOf(z + r1)); j++)
      for (let i = Math.max(0, cellOf(x - r1)); i <= Math.min(res - 1, cellOf(x + r1)); i++) {
        const d = Math.hypot(-half + (i + 0.5) * cell - x, -half + (j + 0.5) * cell - z), at = (j * res + i) * 2;
        if (d < r1) px[at] = Math.min(px[at], 255 * Math.max(0, (d - r0) / (r1 - r0)));
      }
  }
  const tex = new THREE.DataTexture(px, res, res, THREE.RGFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  // How much turf there is at a spot (0 to 1), for anything that wants to know whether it's standing in grass.
  const at = (x, z) => { const i = cellOf(x), j = cellOf(z); return i < 0 || j < 0 || i >= res || j >= res ? 0 : px[(j * res + i) * 2] / 255; };
  return { tex, at };
}

// Turf: tufts of blades over the ground near the viewer, and nowhere else, in three rings laid one over another.
// The inner ring is a thick coat underfoot that gives out a few strides off; the middle one carries on to where a
// blade is a dozen dots tall; the outer one is a scatter of broad one-triangle blades that, seen along the ground,
// still close up into grass. So the blades are spent where the eye can count them.
// A ring is laid in square tiles, every tile the same few hundred tufts (turned its own way, so neighbors don't
// repeat), and each frame only the tiles in view and in reach are drawn: nothing behind the viewer, nothing on the
// road. Each tuft has its own distance to give out at, so a ring thins away instead of ending at a line, and a tile
// far enough off to have lost some of its tufts for good draws only the ones it has left, each blade as a single
// triangle once it's too far off for its curve to show. What a frame of this costs goes by the triangles that land
// on the screen (measured: tools/scratch/vq-shots.mjs with AB), so that is what is saved, and it's what makes a
// meadow thick at your feet cost no more than a thin one spread evenly round you did.
// Every blade takes the color of the ground under it (paler toward its tip), so the turf is part of the ground
// and not laid on it. Lit as the ground is, shaded by what shades the ground, bowed by the wind, parted by feet and
// flattened by blasts. No texture of its own.
//   tile: its side in meters; per: tufts to a square meter; reach: where the last tuft gives out; full: how far
//   (of reach) every tuft stands; blades: to a tuft; tris: to a blade (3 curves it, 1 is a spike); spread: how far
//   the blades stand from the middle; wide: a blade's breadth; broad: how much broader the last tufts standing
//   get; root: how dark a blade is at its foot; flower: one tuft in so many can flower (0: none do).
//   bands: [how far off a tile's nearest corner is, triangles to a blade there]: a tile in a band draws only the
//   tufts still standing at that distance.
export const TURF = [
  { tile: 2, per: 40, reach: 10.5, full: 0.3, blades: 4, tris: 3, spread: 1.3, wide: 1.15, broad: 0.4, root: 0.56, push: true, flower: 0, bands: [[0, 3], [4.6, 1], [7.4, 1]] },
  { tile: 4, per: 10, reach: 21, full: 0.33, blades: 6, tris: 3, spread: 1, wide: 1, broad: 0.8, root: 0.56, push: true, flower: 5, bands: [[0, 3], [5.2, 1], [10, 1], [15, 1]] },
  { tile: 8, per: 3, reach: 38, full: 0.36, blades: 4, tris: 1, spread: 1.5, wide: 1.7, broad: 1.2, root: 0.64, push: false, flower: 0, bands: [[0, 1], [17, 1], [27, 1]] },
];
export function turfRing(ground, mask, levels = TURF) {
  const group = new THREE.Group(), rings = levels.map((lv, i) => turfLevel(ground, mask, lv));
  // (Nearest first, so what's behind isn't colored in only to be covered; all of it before the ground.)
  let order = -rings.reduce((n, ring) => n + ring.meshes.length, 0);
  for (const ring of rings) for (const m of ring.meshes) { m.renderOrder = order++; group.add(m); }
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), box = new THREE.Box3();
  // Which tiles to draw this frame, for a viewer at the camera.
  group.userData.place = (cam) => {
    cam.updateMatrixWorld();
    fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const ring of rings) ring.place(cam.position, fr, box);
  };
  // A machine that can't keep up draws this share of each tile's tufts (the short-lived ones go first).
  group.userData.thin = (k) => { for (const ring of rings) ring.thin(k); };
  return group;
}
function turfLevel(ground, mask, { tile, per, reach, full, blades, tris, spread, wide, broad, root, push, flower, bands: cuts }) {
  const r = rng(41 + Math.round(tile * 7));
  // One tile: its tufts where they stand in it, shuffled, and in order of how far off each lasts (longest first).
  const N = Math.round(per * tile * tile), g = Math.ceil(Math.sqrt(N)), cell = tile / g, slots = Array.from({ length: g * g }, (_, i) => i);
  for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
  const lasts = Array.from({ length: N }, () => r()).sort((a, b) => b - a), mine = (z) => reach * (full + (1 - full) * (1 - Math.sqrt(1 - z)));
  // (Two ways of joining up the same corners: every blade whole, or every blade as one triangle, root to tip.
  // ends: how much of each list the first so-many tufts take.)
  const P = [], B = [], I = [], I1 = [], Q = [], U = [], ends = [0], ends1 = [0];
  for (let t = 0; t < N; t++) {
    const s = slots[t], tuft = [((s % g) + r()) * cell, (Math.floor(s / g) + r()) * cell, lasts[t], r()];
    // A tuft: blades leaning out from a middle, each turned its own way. A blade is three triangles: broad at the
    // root, narrowing at the waist and bending over further toward the point, so it reads as a curved, tapered leaf.
    // (Chunky ones: a few bold blades suit this world better than a haze of hairs.)
    let tip0 = [0, 0.27, 0];
    const a0 = r() * 6.283;
    for (let b = 0; b < blades; b++) {
      const a = a0 + (b / blades) * 6.283 + r() * 0.9, out = b ? (0.03 + r() * 0.11) * spread : 0, lean = 0.07 + r() * 0.17 + (b ? 0 : -0.04);
      const h = (b ? 0.5 + r() * 0.5 : 1) * 0.28, w = (0.022 + r() * 0.015) * wide, face = a + 1.57 + (r() - 0.5) * 1.8, sd = b % 2 ? 1 : -1;
      const bx = Math.cos(a) * out, bz = Math.sin(a) * out, shade = (r() - 0.5) * 0.24, fx = Math.cos(face) * w * sd, fz = Math.sin(face) * w * sd;
      const at = (t, k) => [bx + Math.cos(a) * lean * t * t + fx * k, h * t, bz + Math.sin(a) * lean * t * t + fz * k], v0 = P.length / 3;
      if (tris === 1) {
        P.push(...at(0, -1), ...at(0, 1), ...at(1, 0));
        B.push(0, shade, 0, 0, shade, 0, 1, shade, 0);
        I.push(v0, v0 + 1, v0 + 2); I1.push(v0, v0 + 1, v0 + 2);
      } else {
        P.push(...at(0, -1), ...at(0, 1), ...at(0.52, -0.74), ...at(0.52, 0.74), ...at(1, 0));
        B.push(0, shade, 0, 0, shade, 0, 0.52, shade, 0, 0.52, shade, 0, 1, shade, 0);
        I.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2, v0 + 2, v0 + 3, v0 + 4); I1.push(v0, v0 + 1, v0 + 4);
      }
      if (!b) tip0 = at(1, 0);
    }
    // A flower's head on the tallest blade of the odd tuft: a middle and six petals' worth of rim. (Only the tufts
    // that can flower carry one; which of those do, and what as, is the tile's own affair: see below.)
    const blooms = flower && t % flower === 0;
    if (blooms) {
      const v0 = P.length / 3;
      P.push(...tip0); B.push(1, 0, 2);
      for (let i = 0; i < 6; i++) { P.push(...tip0); B.push(1, 0, 1); const f = [v0, v0 + 1 + i, v0 + 1 + ((i + 1) % 6)]; I.push(...f); I1.push(...f); }
    }
    while (Q.length < (P.length / 3) * 2) Q.push(0, 0);
    if (blooms) for (let i = 0; i < 6; i++) { const at = (P.length / 3 - 6 + i) * 2; Q[at] = Math.cos(i * 1.047); Q[at + 1] = Math.sin(i * 1.047); }
    while (U.length < (P.length / 3) * 4) U.push(...tuft);
    ends.push(I.length); ends1.push(I1.length);
  }
  const attrs = {
    position: new THREE.Float32BufferAttribute(P, 3), normal: new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3),
    aBlade: new THREE.Float32BufferAttribute(B, 3), aTuft: new THREE.Float32BufferAttribute(U, 4), ...(flower ? { aPetal: new THREE.Float32BufferAttribute(Q, 2) } : {}),
  };
  const index = new THREE.Uint16BufferAttribute(I, 1), index1 = new THREE.Uint16BufferAttribute(I1, 1);
  const mat = toonMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const base = mat.onBeforeCompile, gs = ground.size, n1 = ground.seg + 1, half = gs / 2;
  const uGround = { value: ground.tex }, uMask = { value: mask.tex };
  mat.onBeforeCompile = (sh) => {
    base(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(/normal \*= faceDirection;/g, ''));
    Object.assign(sh.uniforms, { uTime: windTime, uGust: shared.gust, uPush: grassPush, uRipple: grassRipple, uGround, uMask });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aTile;
        attribute vec4 aTuft;
        attribute vec3 aBlade;
        ${flower ? 'attribute vec2 aPetal;' : ''}
        uniform float uTime;
        uniform float uGust;
        uniform vec4 uPush[8];
        uniform sampler2D uGround;
        uniform sampler2D uMask;
        ${WAVE_GLSL}`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(0.0, -400.0, 0.0);
        {
          const float TILE = ${tile.toFixed(1)}, REACH = ${reach.toFixed(1)}, FULL = ${full.toFixed(3)};
          // Where this tuft is in the world: its place in its tile, the tile turned one of four ways (and the two
          // numbers of its own shifted by the tile's), so that no two tiles side by side are the same.
          vec2 th = fract(sin(vec2(dot(aTile, vec2(12.9898, 78.233)), dot(aTile, vec2(39.346, 11.135)))) * 43758.5453);
          vec2 o = aTuft.xy - TILE * 0.5;
          o = th.x < 0.25 ? o : th.x < 0.5 ? vec2(-o.y, o.x) : th.x < 0.75 ? -o : vec2(o.y, -o.x);
          vec2 at = aTile + TILE * 0.5 + o;
          float own = fract(aTuft.w + th.y), own2 = fract(aTuft.z * 91.7 + th.x * 13.3);
          vec4 gr = texture2D(uGround, (at + ${half.toFixed(1)}) * ${(ground.seg / (gs * n1)).toFixed(8)} + ${(0.5 / n1).toFixed(8)});
          vec2 mk = texture2D(uMask, (at + ${half.toFixed(1)}) / ${gs.toFixed(1)}).rg;
          float far = distance(vec3(at.x, gr.a, at.y), cameraPosition);
          // Each tuft has its own distance to give out at (most of them early, a few lasting right out to the
          // edge), so the turf thins away; the ones left stand a little broader, to cover for those gone.
          float mine = REACH * (FULL + (1.0 - FULL) * (1.0 - sqrt(1.0 - aTuft.z)));
          float size = smoothstep(0.12, 0.6, mk.r) * (1.0 - smoothstep(mine * 0.8, mine, far));
          if (size > 0.02) {
            // A patch's own character, the same for every tuft in it: here longer and lusher, there short and sun-dried.
            float pn = 0.5 + 0.25 * (sin(at.x * 0.21 + sin(at.y * 0.16) * 1.7) + sin(at.y * 0.27 + sin(at.x * 0.12) * 2.1));
            float pn2 = 0.5 + 0.25 * (sin(at.x * 0.83 + sin(at.y * 0.61) * 1.3) + sin(at.y * 1.07 + sin(at.x * 0.55) * 1.9));
            // And tussocks a stride across: the grass stands up in some and lies low, in their shade, between.
            float tus = 0.5 + 0.5 * sin(at.x * 4.7 + sin(at.y * 3.1) * 1.9) * sin(at.y * 5.3 + sin(at.x * 2.7) * 1.7);
            float tall = (0.55 + mk.g * 0.95) * (0.8 + own * 0.45) * mix(0.55, 1.0, mk.r) * mix(0.8, 1.28, pn2) * mix(0.8, 1.14, tus);
            float broad = 1.0 + smoothstep(REACH * 0.3, REACH, far) * ${broad.toFixed(2)};
            vec3 lp = vec3(position.x * broad, position.y * tall, position.z * broad) * size;
            // The wind: a small shiver of its own, the gusts' crests running over, and whatever's pushing through.
            float k = pow(aBlade.x, 1.5) * tall * size * 0.5;
            float wave = pwWave(at, uTime) * (0.4 + uGust * 0.8);
            vec3 wo = vec3(0.85, 0.0, 0.53) * (sin(uTime * 2.3 + at.x * 0.9 + at.y * 0.7 + own * 6.0) * 0.1 * (0.6 + uGust) + uGust * 0.12);
            wo += vec3(0.85, -0.3, 0.53) * wave * 0.34 + pwRipple(at) * 1.5;
            ${push ? `for (int i = 0; i < 8; i++) {
              vec2 dv = at - uPush[i].xy;
              float dl = length(dv);
              float f = (1.0 - smoothstep(uPush[i].z * 0.3, uPush[i].z, dl)) * uPush[i].w;
              wo.xz += dv / max(dl, 0.05) * f * 0.5;
              wo.y -= f * 0.3;
            }` : ''}
            // The ground's own color, pushed lusher or drier as the patch is; down in the tuft it's in its own shade,
            // and the tips catch the sun (paler still on a gust's crest).
            float dryK = smoothstep(0.3, 0.8, pn * 0.65 + own * 0.35);
            vec3 hue = mix(gr.rgb * vec3(0.9, 1.02, 0.82), gr.rgb * vec3(1.09, 1.06, 0.78), dryK);
            vec3 tip = hue * vec3(1.11, 1.18, 0.9) + vec3(0.02, 0.03, 0.0);
            vColor.rgb = mix(hue * ${root.toFixed(2)}, tip, pow(aBlade.x, 0.8)) * (1.0 + aBlade.y + (own - 0.5) * 0.2) * mix(0.87, 1.05, tus) * (1.0 + wave * 0.16 * aBlade.x);
            ${flower ? `if (aBlade.z > 0.5) {
              // Two in three of the tufts that can flower do: daisies mostly, buttercups, the odd bit of lilac.
              float pick = fract(own2 * 91.7 + own * 13.3);
              float fs = 0.036 * (0.8 + pick * 0.5) * step(0.34, fract(own * 57.3 + own2 * 7.1)) * step(0.5, mk.r) * size * (1.0 + smoothstep(REACH * 0.2, REACH * 0.8, far) * 0.8);
              lp += vec3(aPetal.x * fs, aBlade.z > 1.5 ? fs * 0.3 : 0.0, aPetal.y * fs);
              vec3 petal = pick < 0.55 ? vec3(1.0, 0.99, 0.93) : pick < 0.82 ? vec3(1.0, 0.82, 0.24) : vec3(0.76, 0.62, 0.9);
              vColor.rgb = aBlade.z > 1.5 ? (pick < 0.55 ? vec3(0.96, 0.72, 0.18) : petal * 0.72) : petal;
            }` : ''}
            transformed = vec3(at.x, gr.a - 0.02, at.y) + lp + wo * k;
          }
        }`);
  };
  mat.customProgramCacheKey = () => ['pw-turf5', tile, reach, full, broad, root, push, flower, gs, n1].join('-');
  // The same tile drawn by a mesh for each band of distance, each with its own list of where its tiles are and
  // its own share of the tufts: all of them close to, only the longest-lasting far off.
  const CAP = Math.ceil(((2 * reach) / tile + 2) ** 2);
  const bands = cuts.map(([from, whole]) => {
    const geo = new THREE.InstancedBufferGeometry(), lite = whole < 3 || tris === 1;
    for (const k in attrs) geo.setAttribute(k, attrs[k]);
    geo.setIndex(lite ? index1 : index);
    const at = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 2), 2); at.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aTile', at); geo.instanceCount = 0;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'plants'; mesh.frustumCulled = false; mesh.visible = false;
    // (A tuft has shrunk to nothing by its own distance, so a tile whose nearest corner is past that never shows it.)
    return { geo, at, mesh, from: from * from, ends: lite ? ends1 : ends, tufts: lasts.filter((z) => mine(z) > from).length, n: 0 };
  });
  // The lie of the land under every tile there could be: whether anything grows there at all, and how low and how
  // high the ground runs (for telling what's in view).
  const n = Math.ceil(gs / tile), has = new Uint8Array(n * n), lo = new Float32Array(n * n), hi = new Float32Array(n * n), step = gs / ground.seg;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = j * n + i, x0 = i * tile - half, z0 = j * tile - half;
    let a = Infinity, b = -Infinity;
    for (let jz = Math.max(0, Math.floor((z0 + half) / step)); jz <= Math.min(ground.seg, Math.ceil((z0 + tile + half) / step)); jz++)
      for (let ix = Math.max(0, Math.floor((x0 + half) / step)); ix <= Math.min(ground.seg, Math.ceil((x0 + tile + half) / step)); ix++) { const y = ground.heights[jz * n1 + ix]; if (y < a) a = y; if (y > b) b = y; }
    lo[q] = a; hi[q] = b;
    for (let z = z0; z <= z0 + tile && !has[q]; z += 0.4) for (let x = x0; x <= x0 + tile; x += 0.4) if (mask.at(x, z) > 0.1) { has[q] = 1; break; }
  }
  const dist = new Float32Array(CAP), spot = new Float32Array(CAP * 2), order = [], byDist = (a, b) => dist[a] - dist[b], R2 = reach * reach;
  return {
    meshes: bands.map((b) => b.mesh),
    thin(k) { for (const b of bands) b.geo.setDrawRange(0, b.ends[Math.max(1, Math.round(b.tufts * k))]); },
    place(c, fr, box) {
      let m = 0;
      const i1 = Math.min(n - 1, Math.floor((c.x + reach + half) / tile)), j1 = Math.min(n - 1, Math.floor((c.z + reach + half) / tile));
      for (let j = Math.max(0, Math.floor((c.z - reach + half) / tile)); j <= j1; j++) for (let i = Math.max(0, Math.floor((c.x - reach + half) / tile)); i <= i1; i++) {
        const q = j * n + i;
        if (!has[q]) continue;
        const x0 = i * tile - half, z0 = j * tile - half;
        const dx = Math.max(x0 - c.x, 0, c.x - x0 - tile), dz = Math.max(z0 - c.z, 0, c.z - z0 - tile), dy = Math.max(lo[q] - c.y, 0, c.y - hi[q]), d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= R2 || m >= CAP) continue;
        // (Room round the tile for blades that lean out of it, bow to the wind or are pushed aside.)
        box.min.set(x0 - 0.6, lo[q] - 0.1, z0 - 0.6); box.max.set(x0 + tile + 0.6, hi[q] + 0.8, z0 + tile + 0.6);
        if (!fr.intersectsBox(box)) continue;
        dist[m] = d2; spot[m * 2] = x0; spot[m * 2 + 1] = z0; m++;
      }
      order.length = m;
      for (let k = 0; k < m; k++) order[k] = k;
      order.sort(byDist);
      for (const b of bands) b.n = 0;
      for (let k = 0; k < m; k++) {
        const t = order[k];
        let b = bands[0];
        for (let q = 1; q < bands.length && dist[t] >= bands[q].from; q++) b = bands[q];
        b.at.array[b.n * 2] = spot[t * 2]; b.at.array[b.n * 2 + 1] = spot[t * 2 + 1]; b.n++;
      }
      for (const b of bands) { b.geo.instanceCount = b.n; b.mesh.visible = b.n > 0; if (b.n) b.at.needsUpdate = true; }
    },
  };
}
export function grassField(scene, count, area, avoid = () => false, seed = 5, { rich = true, trees = [], rocks = [], turf = false } = {}) {
  const r = rng(seed);
  const patch = (n, fit, size) => { const out = []; for (let i = 0; i < n * 5 && out.length < n; i++) { const x = (r() - 0.5) * area, z = (r() - 0.5) * area; if (!fit(x, z) || avoid(x, z)) continue; out.push([x, z, size()]); } return out; };
  // Tall clumps, thicker in some places than others.
  const tall = patch(count, (x, z) => N(x * 0.06 + 11, z * 0.06 + 5) + r() * 0.45 > 0.6, () => 0.6 + r() * 0.75);
  plantField(scene, plantTexture(128, 96, (x, pen) => {
    for (let i = 0; i < 13; i++) { const bx = 14 + i * 8 + pen.rand(-3, 3), lean = pen.rand(-20, 20), h = 44 + pen.rand(0, 44); blade(x, bx, 96, bx + lean, 96 - h, 4.1, '#46602a'); blade(x, bx, 96, bx + lean * 0.96, 98 - h, 3.1, ['#7d9845', '#9fb35a', '#6d8a3c', '#b4bd66'][i % 4]); }
  }), tall, { lit: rich });
  if (!rich) return {};
  // Short, soft turf between, with no ink to it (where the turf that goes with the viewer isn't doing that job).
  if (!turf) plantField(scene, plantTexture(128, 64, (x, pen) => { for (let i = 0; i < 26; i++) { const bx = 4 + i * 4.7 + pen.rand(-2, 2), h = 22 + pen.rand(0, 30); blade(x, bx, 64, bx + pen.rand(-12, 12), 64 - h, 2.6, ['#93a653', '#a9b562', '#83994a', '#bcc06d'][i % 4]); } }),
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
  // (Where each one is, and its colour, is kept: running through them knocks petals loose.)
  const blooms = [];
  for (const [i, tex] of [flower('#fffaf0', '#e6b23c', 9, true), flower('#f3cb45', '#c98a1e', 6, false), flower('#d2563f', '#4a2418', 5, true), spike].entries()) {
    const spots = patch([150, 170, 90, 120][i], (x, z) => N(x * 0.09 + 17 * i, z * 0.09 + 31 * i) > 0.66, () => 0.55 + r() * 0.3);
    plantField(scene, tex, spots, { w: 0.6, h: 0.6, sway: 0.9 });
    for (const [x, z] of spots) blooms.push([x, z, ['#fffaf0', '#f3cb45', '#d2563f', '#a68acb'][i]]);
  }
  // Dandelion clocks in drifts of their own: balls of down on thin stalks, which don't outlast being run through.
  const clockSpots = patch(210, (x, z) => N(x * 0.08 + 91, z * 0.08 + 13) > 0.6, () => 0.7 + r() * 0.35);
  const clocks = { spots: clockSpots, mesh: plantField(scene, plantTexture(96, 128, (x, pen) => {
    for (let i = 0; i < 5; i++) blade(x, 30 + i * 9, 128, 30 + i * 9 + pen.rand(-16, 16), 94 + pen.rand(-8, 8), 4.5, i % 2 ? '#6f8f40' : '#84a04a');
    for (const [fx, fy, R] of [[28, 44, 15], [58, 22, 17], [76, 58, 13]]) {
      stemLine(x, 48 + (fx - 48) * 0.3, 128, fx, fy, 2.6, '#8a9a58');
      // A ball of down: soft at the rim (a ring of small tufts, no outline), threads running in to the seed head.
      x.fillStyle = '#efece0'; x.beginPath(); x.arc(fx, fy, R * 0.84, 0, 7); x.fill();
      x.fillStyle = '#fbf9f0'; for (let k = 0; k < 20; k++) { const a = (k / 20) * 6.283 + fx; x.beginPath(); x.arc(fx + Math.cos(a) * R * 0.86, fy + Math.sin(a) * R * 0.86, R * 0.15, 0, 7); x.fill(); }
      x.beginPath(); x.arc(fx - R * 0.15, fy - R * 0.2, R * 0.5, 0, 7); x.fill();
      x.strokeStyle = 'rgba(170,165,150,.6)'; x.lineWidth = 0.9;
      for (let k = 0; k < 14; k++) { const a = (k / 14) * 6.283 + fx; x.beginPath(); x.moveTo(fx + Math.cos(a) * R * 0.22, fy + Math.sin(a) * R * 0.22); x.lineTo(fx + Math.cos(a) * R * 0.78, fy + Math.sin(a) * R * 0.78); x.stroke(); }
      x.fillStyle = '#a89a78'; x.beginPath(); x.arc(fx, fy, R * 0.17, 0, 7); x.fill();
    }
  }), clockSpots, { w: 0.42, h: 0.56, sway: 1 }) };
  // Ferns and mushrooms about the trees; a few by the rocks.
  const about = (list, n, r0, r1, size) => { const out = []; for (let i = 0; i < n && list.length; i++) { const t = list[Math.floor(r() * list.length)], a = r() * 6.28, d = r0 + r() * (r1 - r0), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d; if (!avoid(x, z)) out.push([x, z, size()]); } return out; };
  plantField(scene, plantTexture(128, 96, (x) => {
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.36, L = 78 - Math.abs(i - 3) * 5, ex = 64 + Math.cos(a) * L, ey = 96 + Math.sin(a) * L; stemLine(x, 64, 96, ex, ey, 2.4, '#4c6b33'); for (let k = 2; k < 11; k++) { const u = k / 11, px = 64 + (ex - 64) * u, py = 96 + (ey - 96) * u, w = 15 * (1 - u) + 4; for (const sg of [-1, 1]) { x.fillStyle = i % 2 ? '#6f9145' : '#5c7f3c'; x.beginPath(); x.ellipse(px + Math.cos(a + sg * 1.1) * w * 0.55, py + Math.sin(a + sg * 1.1) * w * 0.55, w * 0.6, 2.8, a + sg * 1.1, 0, 7); x.fill(); } } }
  }), about(trees, 230, 0.7, 2.4, () => 0.7 + r() * 0.6), { w: 1.1, h: 0.75, cards: 3, sway: 0.5 });
  plantField(scene, plantTexture(64, 64, (x) => { for (const [mx, my, R] of [[20, 34, 11], [42, 24, 15], [52, 46, 8]]) { x.fillStyle = '#efe3c8'; x.strokeStyle = '#4a342a'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(mx - R * 0.3, 64); x.lineTo(mx - R * 0.24, my); x.lineTo(mx + R * 0.24, my); x.lineTo(mx + R * 0.3, 64); x.fill(); x.stroke(); x.fillStyle = '#b5482f'; x.beginPath(); x.ellipse(mx, my, R, R * 0.8, 0, Math.PI, 0); x.closePath(); x.fill(); x.stroke(); x.fillStyle = '#f5e8cf'; for (const [dx, dy] of [[-0.45, -0.3], [0.2, -0.5], [0.5, -0.18]]) { x.beginPath(); x.arc(mx + dx * R, my + dy * R, R * 0.14, 0, 7); x.fill(); } } }),
    about(trees, 70, 0.5, 1.5, () => 0.7 + r() * 0.5), { w: 0.42, h: 0.42, sway: 0 });
  plantField(scene, plantTexture(128, 96, (x, pen) => { for (let i = 0; i < 12; i++) blade(x, 18 + i * 8, 96, 18 + i * 8 + pen.rand(-22, 22), 34 + pen.rand(-12, 16), 4, ['#8d8f4b', '#a89b55', '#75853f'][i % 3]); }), about(rocks, 150, 0.8, 1.8, () => 0.5 + r() * 0.5));
  return { blooms, clocks };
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
