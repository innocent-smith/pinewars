// Draws every breakable piece of the map as instanced meshes (one batch per kind), with ink outlines.
import * as THREE from 'three';
import { groundHeight } from '../../../shared/terrain.js';
const groundHeightAt = (p) => groundHeight(p.x, p.z);
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painted, trs, toonMaterial, outlinedInstanced } from '../art/toon.js';
import { shapeFor, stumpShape } from './piece-shapes.js';
import { mixHex } from '../art/palette.js';
import { BAR } from '../../../shared/species.js';

const WOOD = '#9a6338', WOOD_L = '#c58c55', WOOD_D = '#6f4427', STRAW = '#dcb860', STONE = '#b4ad9c', IRON = '#5f666b';

// Colour each corner by where it is, before the shape is placed.
function tint(geo, fn, m) {
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  const p = geo.getAttribute('position'), arr = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) { c.set(fn(p.getX(i), p.getY(i), p.getZ(i), i)); arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (m) geo.applyMatrix4(m);
  return geo;
}
// A squared roof in overlapping courses, each a little ragged along its edge. (A cone of four sides is a pyramid.)
function coursedRoof(courses, color, edge, jag, seed) {
  const parts = []; let r = seed;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < courses; i++) {
    const u0 = i / courses, u1 = Math.min(1, (i + 1) / courses), R0 = 0.72 * (1 - u0), R1 = Math.max(0.0001, 0.72 * (1 - u1) * 1.0), over = 0.035;
    const per = jag ? 7 : 1;
    const g = new THREE.CylinderGeometry(R1, R0, u1 - u0 + over, 4 * per, 1, true);
    const pos = g.getAttribute('position');
    // Square it off: points along each side go out to the straight line between corners.
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k), a = Math.atan2(x, z), q = ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2), f = Math.cos(Math.PI / 4) / Math.cos(q - Math.PI / 4);
      pos.setX(k, x * f); pos.setZ(k, z * f);
      if (pos.getY(k) < 0) { const j = jag ? (rnd() - 0.5) * jag : 0; pos.setY(k, pos.getY(k) - over * 0.6 + j); const o = 1 + 0.03 / Math.max(0.2, R0); pos.setX(k, pos.getX(k) * o); pos.setZ(k, pos.getZ(k) * o); }
    }
    g.computeVertexNormals();
    const shade = mixHex(color, edge, 0.12 * (i % 2));
    parts.push(tint(g, (x, y) => (y < 0 ? mixHex(shade, '#fff0c8', 0.12) : mixHex(shade, edge, 0.55)), trs(0, (u0 + u1) / 2, 0, 0, Math.PI / 4, 0)));
  }
  // Underside, so it isn't hollow from below.
  parts.push(tint(new THREE.CylinderGeometry(0.7, 0.7, 0.01, 4), () => edge, trs(0, 0.012, 0, 0, Math.PI / 4, 0)));
  return mergeGeometries(parts);
}
// A squared timber with its edges taken off and its ends lighter.
function timber(color, end = '#d9ab73') {
  const g = new THREE.BoxGeometry(1, 1, 1);
  return tint(g, (x, y, z) => (y > 0 ? mixHex(color, '#ffe9bd', 0.08) : mixHex(color, '#2a1a10', 0.14)), trs(0, 0.5, 0));
}

// Unit geometry for each kind: fits a 1x1x1 box from y=0 to y=1, centred on x and z.
function kindGeometry(k, fine) {
  const P = (g, c, m) => painted(g, c, m);
  switch (k) {
    case 'log': {
      // Not quite round: a rib or two, a darker wet foot, paler toward the cut point, two turns of rope.
      const n = fine ? 10 : 8, g = new THREE.CylinderGeometry(0.46, 0.5, 0.84, n, fine ? 2 : 1), p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), f = 1 + Math.sin(a * 3 + 0.6) * 0.03 + Math.sin(a * 5 + p.getY(i) * 3) * 0.02; p.setX(i, p.getX(i) * f); p.setZ(i, p.getZ(i) * f); }
      g.computeVertexNormals();
      return mergeGeometries([
        tint(g, (x, y, z) => { const a = Math.atan2(z, x), base = mixHex(WOOD, Math.sin(a * 3 + 0.6) > 0.2 ? '#b27a48' : '#7f4f2b', 0.28); const low = Math.max(0, -y - 0.14) / 0.28; return mixHex(mixHex(base, '#4d3a26', low * 0.6), '#c08a55', Math.max(0, y) * 0.35); }, trs(0, 0.42, 0)),
        tint(new THREE.ConeGeometry(0.462, 0.16, n, 1, true), (x, y) => (y > 0 ? '#e9c690' : '#c99a63'), trs(0, 0.92, 0)),
        fine ? P(new THREE.TorusGeometry(0.475, 0.026, 3, n), '#cdb27a', trs(0, 0.645, 0, Math.PI / 2, 0.06, 0)) : P(new THREE.CylinderGeometry(0.5, 0.5, 0.06, n, 1, true), '#cdb27a', trs(0, 0.655, 0)),
        ...(fine ? [P(new THREE.TorusGeometry(0.475, 0.026, 3, n), '#bda066', trs(0, 0.678, 0, Math.PI / 2, 0.06, 0))] : []),
      ]);
    }
    case 'post': return tint(new THREE.CylinderGeometry(0.45, 0.5, 1, 8, 2), (x, y, z) => mixHex(mixHex(WOOD_D, Math.sin(Math.atan2(z, x) * 3) > 0 ? '#84553a' : '#5b361f', 0.35), '#3a2a1c', Math.max(0, -y) * 0.5), trs(0, 0.5, 0));
    case 'door': {
      // Upright planks, iron straps with studs, and a brace.
      const parts = [];
      for (let i = 0; i < 4; i++) { const x = -0.375 + i * 0.25, c = i % 2 ? WOOD_L : mixHex(WOOD_L, WOOD, 0.4); parts.push(tint(new THREE.BoxGeometry(0.236, 1, 1), (px, y) => mixHex(c, '#5a3c22', Math.max(0, -y) * 0.5), trs(x, 0.5, 0))); }
      parts.push(P(new THREE.BoxGeometry(0.98, 0.98, 0.8), '#5a3820', trs(0, 0.5, 0)));
      for (const y of [0.18, 0.5, 0.82]) { parts.push(P(new THREE.BoxGeometry(1.01, 0.075, 1.15), IRON, trs(0, y, 0))); for (let i = 0; i < 5; i++) parts.push(P(new THREE.BoxGeometry(0.024, 0.024, 1.3), '#8f979c', trs(-0.4 + i * 0.2, y, 0))); }
      parts.push(P(new THREE.BoxGeometry(0.08, 0.9, 1.1), WOOD_D, trs(-0.25, 0.5, 0, 0, 0, 0.9)));
      return mergeGeometries(parts);
    }
    case 'deck': case 'step': case 'rail': return timber(WOOD_L);
    case 'panel': {
      // Boards side by side: dark seams on both faces, whichever way the panel runs.
      const parts = [tint(new THREE.BoxGeometry(1, 1, 1), (x, y) => mixHex('#b07a46', y > 0 ? '#c99457' : '#6b4526', 0.35), trs(0, 0.5, 0))];
      // (One seam, not much darker than the wood: a row of them must not read as hatching.)
      for (const o of [0]) { parts.push(P(new THREE.BoxGeometry(0.03, 0.985, 1.02), '#93663b', trs(o, 0.5, 0))); parts.push(P(new THREE.BoxGeometry(1.02, 0.985, 0.03), '#93663b', trs(0, 0.5, o))); }
      return mergeGeometries(parts);
    }
    case 'roof': return coursedRoof(5, '#95503a', '#5c2a1e', 0.03, 77);
    case 'thatch': return coursedRoof(4, STRAW, '#a27c33', 0.07, 31);
    case 'crate': {
      const parts = [];
      // Slatted sides in a frame.
      for (let i = 0; i < 4; i++) parts.push(P(new THREE.BoxGeometry(0.94, 0.226, 0.94), i % 2 ? '#c39257' : '#b78449', trs(0, 0.125 + i * 0.25, 0)));
      parts.push(P(new THREE.BoxGeometry(0.9, 0.98, 0.9), '#6d4726', trs(0, 0.5, 0)));
      for (const [x, z] of [[-0.455, -0.455], [0.455, -0.455], [-0.455, 0.455], [0.455, 0.455]]) parts.push(P(new THREE.BoxGeometry(0.1, 1.0, 0.1), WOOD_D, trs(x, 0.5, z)));
      for (const y of [0.05, 0.95]) for (const o of [-0.46, 0.46]) { parts.push(P(new THREE.BoxGeometry(0.98, 0.1, 0.08), '#84562f', trs(0, y, o))); parts.push(P(new THREE.BoxGeometry(0.08, 0.1, 0.98), '#84562f', trs(o, y, 0))); }
      for (const o of [-1, 1]) { parts.push(P(new THREE.BoxGeometry(1.16, 0.09, 0.05), '#84562f', trs(0, 0.5, o * 0.465, 0, 0, o * 0.78))); parts.push(P(new THREE.BoxGeometry(0.05, 0.09, 1.16), '#84562f', trs(o * 0.465, 0.5, 0, o * 0.78, 0, 0))); }
      return mergeGeometries(parts);
    }
    case 'barrel': {
      const prof = [[0.36, 0], [0.4, 0.04], [0.45, 0.2], [0.49, 0.4], [0.5, 0.5], [0.49, 0.6], [0.45, 0.8], [0.4, 0.96], [0.36, 0.985]].map(([r, y]) => new THREE.Vector2(r, y));
      const body = new THREE.LatheGeometry(prof, 16);
      const parts = [tint(body, (x, y, z) => { const a = Math.atan2(z, x); return mixHex(Math.round(((a + Math.PI) / (Math.PI * 2)) * 16) % 2 ? '#a8743f' : '#93632f', '#4f341c', Math.max(0, 0.35 - y) * 0.8); })];
      parts.push(P(new THREE.CylinderGeometry(0.36, 0.36, 0.02, 14), '#8a5b2e', trs(0, 0.965, 0)));
      for (const [y, r] of [[0.13, 0.435], [0.3, 0.478], [0.7, 0.478], [0.87, 0.435]]) parts.push(P(new THREE.CylinderGeometry(r + 0.012, r + 0.012, 0.055, 16, 1, true), IRON, trs(0, y, 0)));
      return mergeGeometries(parts.map((g) => g));
    }
    case 'hay': {
      const g = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4), p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = Math.sin(x * 23 + y * 17) * Math.sin(z * 19 - y * 11); const f = 0.975 + n * 0.025; p.setXYZ(i, x * f, y * f, z * f); }
      g.computeVertexNormals();
      const parts = [tint(g, (x, y, z) => mixHex(mixHex(STRAW, '#f0d58a', (Math.sin(x * 40 + z * 31 + y * 22) + 1) * 0.2), '#9a7a36', Math.max(0, -y) * 0.6), trs(0, 0.5, 0))];
      for (const o of [-0.24, 0.24]) parts.push(P(new THREE.BoxGeometry(0.035, 1.005, 1.005), '#8c6b35', trs(o, 0.5, 0)));
      return mergeGeometries(parts);
    }
    case 'stakes': {
      const parts = [P(new THREE.BoxGeometry(1, 0.1, 0.12), WOOD_D, trs(0, 0.35, 0))];
      for (let i = 0; i < 5; i++) {
        const x = -0.4 + i * 0.2;
        parts.push(P(new THREE.CylinderGeometry(0.05, 0.06, 0.8, 6), WOOD, trs(x, 0.4, 0, 0.6 * (i % 2 ? 1 : -1), 0, 0)));
        parts.push(P(new THREE.ConeGeometry(0.05, 0.22, 6), '#dcb07a', trs(x, 0.4 + Math.cos(0.6) * 0.5, Math.sin(0.6) * 0.5 * (i % 2 ? 1 : -1), 0.6 * (i % 2 ? 1 : -1), 0, 0)));
      }
      return mergeGeometries(parts);
    }
    case 'sticks': {
      // A section of a beaver's barricade: bundles of sticks laid one on another between sharpened stakes, bound with
      // cord, a few loose ends poking out. Built in metres, then fitted into the unit box (each section is drawn turned
      // to its own angle at its true size).
      const L = BAR.len, H = BAR.h, T = BAR.thick, parts = [];
      let q = 7; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
      const BARK = ['#7a5232', '#6b472b', '#8a6038', '#5f3f26', '#80583a'];
      const rows = 5, rh = (H - 0.12) / rows;
      for (let r = 0; r < rows; r++) {
        const y = 0.08 + rh * (r + 0.5), rad = Math.min(T * 0.42, rh * 0.52);
        // The bundle's core, then sticks round it, each its own length so the ends are ragged.
        parts.push(tint(new THREE.CylinderGeometry(rad * 0.78, rad * 0.82, L * 1.02, fine ? 8 : 6), () => '#4e3521', trs(0, y, 0, 0, 0, Math.PI / 2)));
        const n = fine ? 8 : 5;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + r * 0.7, rr = rad * (0.55 + rnd() * 0.25), l = L * (0.92 + rnd() * 0.26), off = (rnd() - 0.5) * L * 0.12;
          const c = BARK[(i + r) % BARK.length], sr = rad * (0.2 + rnd() * 0.08);
          parts.push(tint(new THREE.CylinderGeometry(sr, sr * 1.1, l, 4), (x, yy) => (Math.abs(yy) > l * 0.485 ? '#dcbc86' : c), trs(off, y + Math.sin(a) * rr, Math.cos(a) * rr * (T / (rad * 2.4)), 0, 0, Math.PI / 2 + (rnd() - 0.5) * 0.08)));
        }
        // Cord round it at each end (a band, not a ring: far fewer triangles for a thing this small).
        for (const x of [-L * 0.3, L * 0.3]) parts.push(tint(new THREE.CylinderGeometry(rad * 0.95, rad * 0.95, 0.026, fine ? 8 : 6, 1, true), () => '#d8c08a', trs(x, y, 0, 0, 0, Math.PI / 2)));
      }
      // Stakes at each end, sharpened, standing proud of the top.
      for (const x of [-L * 0.47, L * 0.47]) {
        parts.push(tint(new THREE.CylinderGeometry(0.035, 0.042, H + 0.04, 6), (xx, yy) => mixHex('#6f4a2c', '#3e2a1a', Math.max(0, -yy / H)), trs(x, (H + 0.04) / 2, 0)));
        parts.push(tint(new THREE.ConeGeometry(0.035, 0.13, 6), () => '#d9b47e', trs(x, H + 0.1, 0)));
      }
      // A few twigs sticking out at odd angles, so it reads as rough work.
      for (let i = 0; i < (fine ? 5 : 2); i++) {
        const y = 0.2 + rnd() * (H - 0.3), sd = rnd() < 0.5 ? -1 : 1, l = 0.2 + rnd() * 0.18;
        parts.push(tint(new THREE.CylinderGeometry(0.008, 0.012, l, 3), () => BARK[i % BARK.length], trs((rnd() - 0.5) * L * 0.8, y, sd * (T * 0.45 + l * 0.3), sd * (0.9 + rnd() * 0.5), 0, (rnd() - 0.5) * 1.2)));
      }
      const g = mergeGeometries(parts);
      g.applyMatrix4(new THREE.Matrix4().makeScale(1 / L, 1 / H, 1 / T));
      return g;
    }
    case 'logpile': {
      const parts = [];
      for (const [y, z, i] of [[0.18, -0.25, 0], [0.18, 0.25, 1], [0.5, 0, 2]]) {
        const bark = y > 0.3 ? WOOD_L : WOOD;
        parts.push(tint(new THREE.CylinderGeometry(0.19, 0.19, 0.98, 10, 1), (x, yy, zz) => mixHex(bark, Math.sin(Math.atan2(zz, x) * 3 + i) > 0 ? '#a96f3f' : '#744625', 0.3), trs(0, y, z, 0, 0, Math.PI / 2)));
        for (const e of [-1, 1]) { parts.push(P(new THREE.CylinderGeometry(0.165, 0.165, 0.02, 10), '#dfb67f', trs(e * 0.49, y, z, 0, 0, Math.PI / 2))); parts.push(P(new THREE.CylinderGeometry(0.1, 0.1, 0.024, 10), '#c08f57', trs(e * 0.491, y, z, 0, 0, Math.PI / 2))); parts.push(P(new THREE.CylinderGeometry(0.045, 0.045, 0.028, 8), '#dfb67f', trs(e * 0.492, y, z, 0, 0, Math.PI / 2))); }
      }
      return mergeGeometries(parts);
    }
    case 'pillar': {
      // A weathered column: base, a drum or two with a crack between, a worn capital on the tall ones.
      const parts = [tint(new THREE.CylinderGeometry(0.62, 0.66, 0.12, 10), () => '#9d957f', trs(0, 0.06, 0))];
      parts.push(tint(new THREE.CylinderGeometry(0.42, 0.46, 0.86, 10, 2), (x, y, z) => mixHex('#b8ae96', Math.sin(Math.atan2(z, x) * 5) > 0.4 ? '#a39a84' : '#c3b9a1', 0.5), trs(0, 0.55, 0)));
      parts.push(tint(new THREE.CylinderGeometry(0.62, 0.48, 0.1, 10), () => '#a9a08a', trs(0, 0.995, 0)));
      // Moss creeping up from the foot.
      parts.push(tint(new THREE.CylinderGeometry(0.47, 0.5, 0.18, 10, 1, true), () => '#7b8d48', trs(0, 0.2, 0)));
      return mergeGeometries(parts);
    }
    case 'ruin': {
      // Squared stones in courses, mossy on top, a few fallen out of line.
      const parts = [];
      for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
        const off = row % 2 ? 0.125 : 0, x = -0.375 + i * 0.25 + off;
        if (x > 0.45) continue;
        const c = ['#b3a88f', '#a39882', '#bdb299', '#aa9f88'][(row * 3 + i) % 4];
        parts.push(tint(new THREE.BoxGeometry(0.235, 0.31, 0.96), (px, y) => (y > 0.1 && row === 2 ? mixHex(c, '#7f9148', 0.55) : c), trs(x, 0.165 + row * 0.33, ((row + i) % 3 - 1) * 0.015)));
      }
      return mergeGeometries(parts);
    }
    case 'stone': return tint(new THREE.DodecahedronGeometry(0.55, 0), (x, y) => mixHex(STONE, y > 0.2 ? '#98a06a' : '#7d7667', y > 0.2 ? 0.45 : Math.max(0, -y) * 0.9), trs(0, 0.5, 0, 0, 0, 0, 1, 0.9, 1));
  }
  return P(new THREE.BoxGeometry(1, 1, 1), WOOD, trs(0, 0.5, 0));
}

// Some kinds draw a little differently from their collision box.
// Uprights that sag as they weaken, so you can see what's about to go.
const LEANS = new Set(['log', 'post', 'stakes', 'panel', 'sticks']);
// No two uprights quite alike: each round timber is turned its own way (so its knots and flutes fall differently),
// and a palisade log is a little thicker or thinner than the next and not quite plumb.
const hash = (id, k) => ((Math.imul(id + 1, k) >>> 0) % 4096) / 4096;
const ROUND = new Set(['log', 'post', 'stone', 'barrel']);
const _turn = new THREE.Matrix4();
// (And the gate's left leaf is its right one turned about, so the rings and the straps' leaves meet in the middle.)
const turnOf = (p) => (p.k === 'door' ? (p.x < 0 ? Math.PI : 0) : ROUND.has(p.k) && Math.abs(p.sx - p.sz) < 0.02 ? hash(p.id, 2654435761) * 6.283 : 0);
const turned = (m, p) => { const a = turnOf(p); return a ? m.multiply(_turn.makeRotationY(a)) : m; };
function instanceMatrix(p, out, dmg = 0) {
  let sx = p.sx, sy = p.sy, sz = p.sz;
  // A barricade section is drawn at its true size, turned to its own angle (its box is the upright one round that).
  if (p.k === 'sticks') {
    const h = ((p.id * 2654435761) >>> 0) / 4294967296, lean = dmg * dmg * 0.12;
    return out.copy(trs(p.x, p.y, p.z, 0, p.ry, 0, BAR.len, p.sy, BAR.thick)).multiply(trs(0, 0, 0, Math.cos(h * 6.283) * lean, 0, Math.sin(h * 6.283) * lean));
  }
  if (p.k === 'roof' || p.k === 'thatch') { sx *= 1.15; sz *= 1.15; }
  let rx = 0, rz = 0;
  if (p.k === 'log') { const g = 0.97 + hash(p.id, 40503) * 0.12; sx *= g; sz *= g; rx = (hash(p.id, 9973) - 0.5) * 0.045; rz = (hash(p.id, 7919) - 0.5) * 0.03; }
  if (dmg > 0 && LEANS.has(p.k)) {
    const h = ((p.id * 2654435761) >>> 0) / 4294967296;
    const lean = dmg * dmg * 0.16;
    rx += Math.cos(h * 6.283) * lean; rz += Math.sin(h * 6.283) * lean;
  }
  return turned(out.copy(trs(p.x, p.y, p.z, rx, 0, rz, sx, sy, sz)), p);
}

// What's left standing when a log, post or stake breaks: a jagged stump.
function stumpGeometry() {
  const g = new THREE.CylinderGeometry(0.45, 0.5, 1, 8, 1);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.4) pos.setY(i, 0.5 + (i % 3 === 0 ? 0.25 : i % 3 === 1 ? -0.1 : 0.1));
  g.computeVertexNormals();
  g.translate(0, 0.5, 0);
  return painted(g, '#8a5a36');
}
const STUMPS = new Set(['log', 'post', 'stakes', 'door']);
// How a broken piece leaves: uprights topple like felled trees, small things burst, the rest drop and tilt.
const TOPPLE = new Set(['log', 'post', 'stakes', 'panel', 'door', 'rail', 'pillar']);
const SHATTER = new Set(['crate', 'barrel', 'hay', 'stone', 'logpile', 'ruin', 'sticks']);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
// On High each kind is built at each size it comes in (piece-shapes.js); a roof is one shape stretched, as it was.
const SHAPED = new Set(['log', 'post', 'door', 'deck', 'step', 'rail', 'panel', 'roof', 'thatch', 'crate', 'barrel', 'hay', 'stakes', 'logpile', 'stone', 'pillar', 'ruin']);
// Which of a kind's variants each piece is, most of them the plain one: the odd log has fungus or a sprig on it, the
// odd crate is open and full of acorns, the odd bale has a nest. (A touch of the woods on everything.)
const VARIANTS = { log: [0, 0, 0, 1, 1, 1, 2, 3], crate: [0, 0, 1, 2], barrel: [0, 0, 1], hay: [0, 1, 2], logpile: [0, 1], stone: [0, 1, 2, 0], panel: [0, 0, 0, 0, 0, 0, 1, 2], pillar: [0, 1, 2, 1], ruin: [0, 1] };
const variantOf = (p) => { const V = VARIANTS[p.k]; return V ? V[Math.floor(hash(p.id, 7477) * V.length)] : 0; };
// (Palisade logs come in a dozen heights a hand apart: bucketed, so they share a few shapes and are stretched to fit.)
const batchKey = (p, fine) => (fine && SHAPED.has(p.k) ? `${p.k}|${p.sx.toFixed(1)}|${p.k === 'log' ? (Math.round(p.sy * 4) / 4).toFixed(2) : p.sy.toFixed(1)}|${p.sz.toFixed(1)}|${variantOf(p)}` : p.k);
// A piece's own shade, so a wall of logs or a stack of crates doesn't look stamped.
function shadeOf(p, c) {
  const v = 0.88 + hash(p.id, 37) * 0.24, w = (hash(p.id, 101) - 0.5) * 0.07;
  return c.setRGB(v * (1 + w), v * 0.985, v * (0.95 - w));
}

export class PieceRenderer {
  constructor(scene, world, fine = true) {
    this.world = world;
    this.batches = new Map();
    this.where = []; // piece id -> [batch, index]
    this.shake = new Map();
    this.falling = new Map();
    this.work = new Map(); // broken walls being raised: id -> 0..1
    this.rising = new Map(); // barricade sections just built: id -> seconds since
    this.onLand = null; // (x, y, z, size) when a falling piece hits the ground
    const mat = toonMaterial({ vertexColors: true, cracks: true, wet: true, detail: true });
    const byKind = new Map();
    // (Pieces the scenery draws itself, like rock and bridge decks, aren't drawn here.)
    world.pieces.forEach((p) => { if (p.hide) return; const key = batchKey(p, fine); if (!byKind.has(key)) byKind.set(key, []); byKind.get(key).push(p); });
    const m = new THREE.Matrix4(), c = new THREE.Color();
    for (const [k, list] of byKind) {
      const p0 = list[0], shape = fine ? shapeFor(p0.k, p0.sx, p0.sy, p0.sz, variantOf(p0)) : null;
      const geo = shape ? shape.geo : kindGeometry(p0.k, fine);
      // Per-piece damage for the crack shader (0 whole .. 1 broken).
      const dmgAttr = new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1);
      geo.setAttribute('aDmg', dmgAttr);
      // (Only the timbers themselves are inked: a line round every nail and rope strand would be a scribble.)
      const { mesh, line } = outlinedInstanced(geo, mat, list.length, 0.0021, false, shape ? shape.lined : geo);
      list.forEach((p, i) => {
        mesh.setMatrixAt(i, instanceMatrix(p, m));
        mesh.setColorAt(i, shadeOf(p, c));
        this.where[p.id] = [k, i];
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = line.frustumCulled = false;
      scene.add(mesh, line);
      this.batches.set(k, { mesh, line, dmg: dmgAttr });
    }
    this._m = m; this._c = c;
    this.barCount(); // (none built yet)
    // Stumps for broken uprights (drawing only; they're too low to block anyone).
    const ups = world.pieces.filter((p) => STUMPS.has(p.k) && p.y < groundHeightAt(p) + 0.6);
    const sg = fine ? stumpShape() : stumpGeometry();
    sg.setAttribute('aDmg', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, ups.length)), 1));
    const st = outlinedInstanced(sg, mat, ups.length, 0.0021);
    this.stumpIdx = new Map();
    ups.forEach((p, i) => { this.stumpIdx.set(p.id, i); st.mesh.setMatrixAt(i, m.makeScale(0, 0, 0)); });
    st.mesh.frustumCulled = st.line.frustumCulled = false;
    scene.add(st.mesh, st.line);
    this.stumps = st.mesh;
  }

  // Match the drawing to the collision world (after an init or a reset).
  syncAll(work = []) {
    this.work.clear(); for (const [id, k] of work) this.work.set(id, k / 100);
    for (let i = 0; i < this.world.pieces.length; i++) this.refresh(i);
  }

  // Only as many barricade slots are drawn as are in use (each would cost its whole shape, even shrunk to nothing).
  barCount() {
    const b = this.batches.get('sticks');
    if (!b) return;
    let n = 0;
    for (let id = this.world.slot0; id < this.world.pieces.length; id++) if (this.world.alive[id] || this.falling.has(id) || this.rising.has(id)) n = Math.max(n, this.where[id][1] + 1);
    b.mesh.count = b.line.count = n;
  }

  refresh(id) {
    if (!this.where[id]) return;
    const [key, i] = this.where[id];
    const b = this.batches.get(key), { mesh } = b;
    const p = this.world.pieces[id], k = p.k;
    if (k === 'sticks') this.barDirty = true;
    const dmg = 1 - this.world.hp[id] / p.hp;
    // Straw doesn't crack; everything else shows its damage as spreading ink cracks.
    b.dmg.setX(i, k === 'thatch' || k === 'hay' ? 0 : Math.min(1, Math.max(0, dmg)));
    b.dmg.needsUpdate = true;
    const wk = this.world.alive[id] ? 0 : this.work.get(id) || 0;
    if (wk > 0) {
      // Going back up: rising out of the ground as it's worked on, pale and not yet solid.
      this.falling.delete(id);
      mesh.setMatrixAt(i, turned(trs(p.x, p.y, p.z, 0, 0, Math.sin(id * 5.1) * 0.05 * (1 - wk), p.sx * 0.92, p.sy * (0.12 + 0.88 * wk), p.sz * 0.92), p));
    } else if (!this.world.alive[id]) { if (!this.falling.has(id)) mesh.setMatrixAt(i, ZERO); }
    else { this.falling.delete(id); mesh.setMatrixAt(i, instanceMatrix(p, this._m, dmg)); }
    const si = this.stumpIdx.get(id);
    if (si != null) {
      const h = 0.25 + (((id * 7919) % 100) / 100) * 0.35;
      this.stumps.setMatrixAt(si, this.world.alive[id] || wk > 0 ? this._m.makeScale(0, 0, 0) : trs(p.x, p.y, p.z, 0, id, 0, Math.min(p.sx, 0.6), h, Math.min(p.sz, 0.6)));
      this.stumps.instanceMatrix.needsUpdate = true;
    }
    // Damaged wood darkens toward charcoal.
    const v = 1 - dmg * 0.45;
    if (wk > 0) { b.dmg.setX(i, 0); mesh.setColorAt(i, this._c.setRGB(1.18, 1.12, 1.0)); }
    else { shadeOf(p, this._c); mesh.setColorAt(i, this._c.setRGB(this._c.r * v, this._c.g * v * (1 - dmg * 0.1), this._c.b * v * (1 - dmg * 0.15))); }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }

  hit(id) { if (!this.where[id]) return; this.shake.set(id, 0.25); this.refresh(id); }

  // A barricade section just built: it springs up out of the ground.
  rise(id, delay = 0) { if (this.where[id]) { this.rising.set(id, -delay); this.falling.delete(id); this.refresh(id); } }

  // How far along a broken wall is in being raised (0..1).
  setWork(id, k) { if (k > 0) this.work.set(id, k); else this.work.delete(id); this.refresh(id); }

  // Back up and solid: it settles with a little shake.
  raise(id) { this.work.delete(id); this.falling.delete(id); this.hit(id); }

  // A piece just broke: let it fall away from the blow (call before refresh).
  fall(id, ox, oz) {
    if (!this.where[id]) return;
    const p = this.world.pieces[id];
    let dx = p.x - ox, dz = p.z - oz;
    const d = Math.hypot(dx, dz);
    if (d < 0.2) { const a = Math.random() * 6.283; dx = Math.cos(a); dz = Math.sin(a); } else { dx /= d; dz /= d; }
    const j = (Math.random() - 0.5) * 0.9, c = Math.cos(j), s = Math.sin(j);
    [dx, dz] = [dx * c - dz * s, dx * s + dz * c];
    const shatter = SHATTER.has(p.k), topple = TOPPLE.has(p.k);
    // Over deep water (a bridge's rail or post), it falls in and floats off on the current instead.
    const W = this.world.map?.water, R = this.world.map?.river, bed = groundHeightAt(p);
    const float = W && R && !shatter && bed < W.level - 0.15 && p.y > W.level - 0.3 ? { v: R.riverV(p.x, p.z), flow: W.flow || -1, fx: 0, level: W.level } : null;
    const drop = Math.max(0, p.y - (float ? W.level - 0.12 : bed)), dropT = Math.sqrt((2 * drop) / 18);
    this.falling.set(id, {
      t: 0, dx, dz, shatter, topple, float,
      life: shatter ? 0.2 : float ? 9 + Math.random() * 3 : (topple ? 1.55 : 0.85) + Math.random() * 0.3 + dropT,
      tipT: (topple ? 0.72 + Math.random() * 0.15 : 0.55) + dropT,
      tip: topple ? 1.35 + Math.random() * 0.2 : 0.35 + Math.random() * 0.6,
      drop, y: 0, vy: 0, spin: (Math.random() - 0.5) * 1.2, thud: false,
    });
  }

  update(dt) {
    if (this.barDirty || this.rising.size) { this.barDirty = false; this.barCount(); }
    for (const [id, t0] of this.rising) {
      const t = t0 + dt, p = this.world.pieces[id];
      if (t >= 0.42 || !this.world.alive[id]) { this.rising.delete(id); this.refresh(id); continue; }
      this.rising.set(id, t);
      const [k, i] = this.where[id], { mesh } = this.batches.get(k);
      // Out of the ground, past its height a little, and settling back.
      const u = Math.max(0, t) / 0.42, h = u <= 0 ? 0.02 : 1 - Math.exp(-u * 7) * Math.cos(u * 11);
      mesh.setMatrixAt(i, trs(p.x, p.y - (1 - Math.min(1, h)) * 0.15, p.z, 0, p.ry || 0, Math.sin(u * 13) * 0.04 * (1 - u), BAR.len * (0.9 + 0.1 * Math.min(1, h)), p.sy * Math.max(0.02, h), BAR.thick));
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const [id, f] of this.falling) {
      const p = this.world.pieces[id];
      const [k, i] = this.where[id];
      const { mesh } = this.batches.get(k);
      f.t += dt;
      if (f.t >= f.life) { this.falling.delete(id); this.refresh(id); continue; }
      // Anything up high drops until its base meets the ground.
      if (f.y > -f.drop) {
        f.vy -= 18 * dt; f.y = Math.max(-f.drop, f.y + f.vy * dt);
        if (f.y <= -f.drop && f.drop > 0.5 && !f.thud) { f.thud = true; this.onLand?.(p.x, p.y - f.drop, p.z, Math.min(1.4, 0.5 + p.sx * p.sz * 0.15)); }
      }
      // Tipping speeds up as it goes, the way a felled tree does.
      const u = Math.min(1, f.t / f.tipT);
      // ...and gives a little bounce when it hits the ground.
      const b = f.topple && f.t > f.tipT ? Math.sin(Math.min(1, (f.t - f.tipT) / 0.22) * Math.PI) * 0.07 : 0;
      const a = f.tip * u * u * (1 - b);
      if (f.topple && u >= 1 && !f.thud) { f.thud = true; const L = p.sy * 0.85; this.onLand?.(p.x + f.dx * L, f.float ? f.float.level : groundHeightAt(p), p.z + f.dz * L, Math.min(1.4, 0.4 + p.sy * 0.2)); }
      // Then it settles into the ground and is gone.
      const fade = f.shatter ? 0 : f.life - 0.28;
      const g = f.t > fade ? (f.t - fade) / (f.life - fade) : 0;
      const sc = 1 - g * g;
      let sx = p.sx, sy = p.sy, sz = p.sz;
      if (p.k === 'roof' || p.k === 'thatch') { sx *= 1.15; sz *= 1.15; }
      if (p.k === 'sticks') { sx = BAR.len; sz = BAR.thick; } // (drawn at its own angle)
      if (f.shatter) { sx *= 1 + g * 0.4; sz *= 1 + g * 0.4; sy *= sc; } else { sx *= sc; sy *= sc; sz *= sc; }
      if (f.float) {
        // Down in the water it rides the current, bobbing and slowly turning, and sinks away at the last.
        const F = f.float;
        if (f.t > f.tipT * 0.8) { F.fx += F.flow * (0.6 + Math.min(1, (f.t - f.tipT) * 0.5) * 0.5) * dt; f.spin += dt * 0.15 * Math.sign(f.dx || 1); }
        const x = p.x + F.fx, z = this.world.map.river.zAt(x, F.v), bob = f.t > f.tipT ? Math.sin(f.t * 2.4 + id) * 0.03 : 0;
        mesh.setMatrixAt(i, turned(trs(x, p.y + f.y + bob - g * 0.3, z, a * f.dz, f.spin * u, -a * f.dx, p.sx * (g > 0 ? sc : 1), p.sy * (g > 0 ? sc : 1), p.sz * (g > 0 ? sc : 1)), p));
        mesh.instanceMatrix.needsUpdate = true;
        continue;
      }
      const slide = f.drop > 0.5 ? f.t * 0.9 : 0;
      mesh.setMatrixAt(i, turned(trs(p.x + f.dx * slide, p.y + f.y - g * 0.3, p.z + f.dz * slide, a * f.dz, (p.k === 'sticks' ? p.ry : 0) + f.spin * u, -a * f.dx, sx, sy, sz), p));
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const [id, t] of this.shake) {
      const nt = t - dt;
      const [k, i] = this.where[id];
      const { mesh } = this.batches.get(k);
      const p = this.world.pieces[id];
      if (nt <= 0 || !this.world.alive[id]) { this.shake.delete(id); this.refresh(id); continue; }
      this.shake.set(id, nt);
      const a = Math.sin(nt * 70) * nt * 0.25;
      instanceMatrix(p, this._m, 1 - this.world.hp[id] / p.hp);
      this._m.multiply(new THREE.Matrix4().makeRotationZ(a * 0.3));
      mesh.setMatrixAt(i, this._m);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  colorOf(id) {
    const k = this.world.pieces[id].k;
    return { log: WOOD, post: WOOD_D, door: WOOD_L, deck: WOOD_L, step: WOOD_L, rail: WOOD_L, panel: '#b07a46', roof: '#8b4a34', thatch: STRAW, crate: '#c39257', barrel: '#a8743f', hay: STRAW, stakes: WOOD, logpile: WOOD, stone: STONE, pillar: '#b8ae96', ruin: '#b3a88f', crag: '#8c8272', parapet: '#aea38b', arch: '#b9ae95', span: '#a8774a', abut: '#8c8272', cavetop: '#8c8272' }[k] || WOOD;
  }
}
