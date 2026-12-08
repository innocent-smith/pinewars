// The world's small touches, none of which anyone can bump into or break: the well's roof and windlass, and what
// lies on the forest floor (toadstools, in rings where the meadow's quiet and in ones and twos at the feet of trees;
// acorns under the broad trees). A woodland isn't only grass and trees.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { trs, outlineGeometry, outlineMaterial, outlinedInstanced } from '../art/toon.js';
import { mixHex } from '../art/palette.js';
import { groundHeight } from '../../../shared/terrain.js';
import { shapeFor, beam, toadstool, tint, roundLog, rope, acorn, ball, lump, lay, between } from './piece-shapes.js';

const flat = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));

// Over the well: two posts, a windlass with its rope and bucket, a little roof with an acorn on it, and dark water
// down inside the stones.
function wellGeometry() {
  const lined = [], bare = [];
  const add = (g, m) => { if (m) g.applyMatrix4(m); lined.push(g); };
  for (const sd of [-1, 1]) for (const g of roundLog(0.1, 0.085, 2.6, { sides: 8, rings: 3, seed: 4 + sd, bark: '#6f4427', foot: 0.5, wob: 0.03 })) add(g, trs(sd * 1.42, 0, 0, 0, sd, sd * 0.05));
  for (const g of roundLog(0.075, 0.07, 3.3, { sides: 8, rings: 1, seed: 9, bark: '#8a5a36', foot: 0.01, top: 'none', wob: 0.02 })) add(g, trs(-1.65, 1.85, 0, 0, 0, -Math.PI / 2));
  add(beam(0.05, 0.36, 0.05, 'y', '#5f666b'), trs(1.7, 1.69, 0));
  add(beam(0.28, 0.055, 0.055, 'x', '#b98a55'), trs(1.84, 1.53, 0));
  for (let i = 0; i < 5; i++) bare.push(rope(0.085, 0, 0.028, 8, 0).applyMatrix4(trs(-0.14 + i * 0.07, 1.85, 0, 0, 0, Math.PI / 2)));
  bare.push(tint(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 4), '#d2b87e', trs(0.03, 1.55, 0.085)));
  // The bucket, staved and hooped, with water in it.
  const bx = 0.03, bz = 0.085;
  add(tint(new THREE.CylinderGeometry(0.21, 0.16, 0.3, 9, 1, true), (x, y, z, i) => (Math.floor(i / 6) % 2 ? '#a8743f' : '#93632f'), trs(bx, 1.02, bz)));
  add(tint(new THREE.CircleGeometry(0.16, 9), '#5a3a1e', trs(bx, 0.87, bz, Math.PI / 2, 0, 0)));
  bare.push(tint(new THREE.CircleGeometry(0.195, 9), '#3c6a78', trs(bx, 1.13, bz, -Math.PI / 2, 0, 0)));
  for (const [y, r] of [[1.1, 0.207], [0.94, 0.18]]) bare.push(tint(new THREE.CylinderGeometry(r + 0.006, r, 0.035, 9, 1, true), '#5f666b', trs(bx, y, bz)));
  bare.push(tint(new THREE.TorusGeometry(0.2, 0.012, 4, 8, Math.PI), '#5f666b', trs(bx, 1.16, bz)));
  bare.push(tint(new THREE.CircleGeometry(0.98, 12), (x, y) => mixHex('#27474f', '#3c6a78', Math.max(0, y)), trs(0, 0.42, 0, -Math.PI / 2, 0, 0)));
  // The roof (the same swept shingles as the towers', an acorn on top), sat a little askew.
  const roof = shapeFor('roof', 2.5, 1.5, 1.5), M = trs(0, 2.3, 0, 0.02, 0.06, 0.035, 2.5 * 1.15, 1.5, 1.5 * 1.15);
  roof.geo.applyMatrix4(M); roof.lined.applyMatrix4(M);
  const L = flat(lined);
  return { geo: flat([L, flat(bare), roof.geo]), lined: flat([L, roof.lined]) };
}

// ---- things somebody made, and somebody lives in ----
// A small bird, sitting: m places it (it looks along +z). breast: a robin's red, or null for a crow all of one color.
function bird(m, s, body, breast, beak = '#3a3128') {
  const lined = [ball(0.075 * s, body, m.clone().multiply(trs(0, 0.07 * s, 0, -0.3, 0, 0, 0.9, 0.9, 1.35))), ball(0.05 * s, body, m.clone().multiply(trs(0, 0.145 * s, 0.06 * s)))];
  const bare = [tint(new THREE.ConeGeometry(0.015 * s, 0.055 * s, 4), beak, m.clone().multiply(trs(0, 0.145 * s, 0.128 * s, Math.PI / 2, 0, 0))), tint(new THREE.BoxGeometry(0.045 * s, 0.012 * s, 0.12 * s), mixHex(body, '#000000', 0.2), m.clone().multiply(trs(0, 0.09 * s, -0.125 * s, 0.35, 0, 0)))];
  if (breast) bare.push(ball(0.058 * s, breast, m.clone().multiply(trs(0, 0.065 * s, 0.045 * s, 0, 0, 0, 0.9, 0.95, 1))));
  for (const sd of [-1, 1]) bare.push(ball(0.01 * s, breast ? '#17120e' : '#e8e2d0', m.clone().multiply(trs(sd * 0.034 * s, 0.158 * s, 0.092 * s))));
  return { lined, bare };
}
// A toadstool somebody has moved into: a stout stem with a round-topped door, a red cap with a lit window in it and
// a crooked chimney, a stone for a doorstep.
function toadHouse(door = '#3f7a8c') {
  const lined = [], bare = [];
  lined.push(tint(new THREE.CylinderGeometry(0.27, 0.37, 0.62, 9, 2), (x, y) => mixHex('#efe6cf', '#c9bb97', Math.max(0, 0.1 - y) * 2), trs(0, 0.31, 0)));
  lined.push(tint(new THREE.SphereGeometry(0.68, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), (x, y) => mixHex('#c5442e', '#8e2a1e', Math.max(0, 1 - y / 0.68) * 0.5), trs(0, 0.56, 0, 0, 0, 0, 1, 0.78, 1)));
  lined.push(tint(new THREE.CircleGeometry(0.68, 10), '#e9dcc0', trs(0, 0.56, 0, Math.PI / 2, 0, 0)));
  for (const [a, e, k] of [[0.9, 0.45, 0.11], [2.5, 0.8, 0.09], [4.0, 0.5, 0.12], [5.3, 0.95, 0.085], [3.2, 1.15, 0.08], [0.2, 1.1, 0.075], [5.0, 0.15, 0.1]]) bare.push(ball(k, '#f6efdc', trs(Math.cos(a) * Math.sin(e) * 0.68, 0.56 + Math.cos(e) * 0.68 * 0.78, Math.sin(a) * Math.sin(e) * 0.68, 0, 0, 0, 1, 0.45, 1), 6, 3));
  // The door, and its step.
  const D = trs(0, 0.02, 0.325, -0.08, 0, 0);
  for (const [w, h, d, c, z] of [[0.27, 0.42, 0.05, '#4a3524', 0], [0.2, 0.36, 0.05, door, 0.02]]) {
    lined.push(tint(new THREE.BoxGeometry(w, h - w / 2, d), c, D.clone().multiply(trs(0, (h - w / 2) / 2, z))));
    lined.push(tint(new THREE.CylinderGeometry(w / 2, w / 2, d, 9, 1, false, -Math.PI / 2, Math.PI), c, D.clone().multiply(trs(0, h - w / 2, z, Math.PI / 2, 0, 0))));
  }
  bare.push(ball(0.02, '#f0d27a', D.clone().multiply(trs(0.06, 0.17, 0.055))));
  lined.push(lump(0.34, 0.07, 0.24, 31, '#a39b88', 0.3, 0.3, [2, 1, 2]).applyMatrix4(trs(0.02, 0.02, 0.52, 0, 0.2, 0)));
  // The window in the cap, lit.
  const W = lay([0, 0.56 + 0.68 * 0.78 * Math.sin(0.62), 0.68 * Math.cos(0.62)], [0, 0.62, 0.8], 0, 0.0);
  lined.push(tint(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 10), '#4a3524', W.clone().multiply(trs(0, 0, 0, Math.PI / 2, 0, 0))));
  bare.push(tint(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 10), '#ffd879', W.clone().multiply(trs(0, 0, 0.005, Math.PI / 2, 0, 0))));
  bare.push(tint(new THREE.BoxGeometry(0.17, 0.016, 0.07), '#4a3524', W.clone()), tint(new THREE.BoxGeometry(0.016, 0.17, 0.07), '#4a3524', W.clone()));
  // The chimney, not quite upright.
  lined.push(tint(new THREE.CylinderGeometry(0.05, 0.065, 0.36, 6), '#8f8d85', trs(-0.3, 1.02, -0.18, 0.1, 0, 0.22)));
  lined.push(tint(new THREE.CylinderGeometry(0.075, 0.065, 0.05, 6), '#6f6d66', trs(-0.335, 1.2, -0.2, 0.1, 0, 0.22)));
  return { lined, bare };
}
// A house for birds, up a pole: a little box with a hole and a perch under a pitched roof, and the tenant on the ridge.
function birdhouse(roof = '#c4523b', wall = '#e6cf8a') {
  const lined = [], bare = [], H = 2.05;
  for (const g of roundLog(0.04, 0.03, H, { sides: 6, rings: 3, seed: 8, bark: '#7a5a36', top: 'none', wob: 0.1 })) lined.push(g);
  lined.push(beam(0.32, 0.035, 0.28, 'x', '#b98a55').applyMatrix4(trs(0, H, 0)));
  lined.push(tint(new THREE.BoxGeometry(0.25, 0.24, 0.2), (x, y) => mixHex(wall, '#b79a55', y < -0.06 ? 0.35 : 0), trs(0, H + 0.137, 0)));
  // (The gable ends, to fill the triangle under the roof.)
  for (const z of [-0.1, 0.1]) lined.push(tint(new THREE.CylinderGeometry(0.145, 0.145, 0.004, 3), wall, trs(0, H + 0.3, z, Math.PI / 2, 0, 0, 1, 1, 0.55)));
  for (const sd of [-1, 1]) lined.push(beam(0.23, 0.03, 0.3, 'z', roof).applyMatrix4(trs(sd * 0.075, H + 0.33, 0, 0, 0, -sd * 0.72)));
  bare.push(tint(new THREE.CircleGeometry(0.045, 8), '#2c2018', trs(0, H + 0.16, 0.102)));
  bare.push(tint(new THREE.CylinderGeometry(0.01, 0.01, 0.09, 4), '#7a5a36', trs(0, H + 0.085, 0.14, Math.PI / 2, 0, 0)));
  const b = bird(trs(0.02, H + 0.385, -0.02, 0, 0.7, 0), 0.95, '#7b6248', '#e0703a'); lined.push(...b.lined); bare.push(...b.bare);
  return { lined, bare };
}
// A scarecrow that the crows have stopped believing in: two sticks, a sack for a head with button eyes and a stitched
// mouth, a straw hat, a patched coat stuffed with straw. One crow has taken an arm for a perch.
function scarecrow() {
  const lined = [], bare = [], STRAW = '#dcb860';
  for (const g of roundLog(0.055, 0.045, 2.0, { sides: 6, rings: 2, seed: 3, bark: '#7a5a36', top: 'flat', wob: 0.08 })) lined.push(g.applyMatrix4(trs(0, 0, 0, 0, 0, 0.04)));
  for (const g of roundLog(0.04, 0.032, 1.56, { sides: 6, rings: 1, seed: 5, bark: '#7a5a36', top: 'flat', foot: 0.01, wob: 0.08 })) lined.push(g.applyMatrix4(trs(0.78, 1.4, 0, 0, 0, Math.PI / 2 + 0.07)));
  lined.push(tint(new THREE.CylinderGeometry(0.2, 0.33, 0.78, 7, 2), (x, y, z) => mixHex('#6f86a0', '#566b84', Math.sin(Math.atan2(z, x) * 4) * 0.5 + 0.5), trs(-0.04, 1.06, 0)));
  for (const sd of [-1, 1]) {
    lined.push(tint(new THREE.CylinderGeometry(0.085, 0.11, 0.56, 6), '#6f86a0', trs(sd * 0.42, 1.43 + sd * 0.03, 0, 0, 0, Math.PI / 2 + 0.07)));
    for (let i = 0; i < 5; i++) bare.push(tint(new THREE.ConeGeometry(0.02, 0.2, 3), i % 2 ? STRAW : '#c9a24a', trs(sd * 0.76, 1.44 + sd * 0.05 + (i - 2) * 0.012, (i - 2) * 0.03, 0.3 * (i - 2), 0, -sd * (Math.PI / 2 - 0.2 * (i - 2)))));
  }
  for (let i = 0; i < 7; i++) bare.push(tint(new THREE.ConeGeometry(0.022, 0.22, 3), i % 2 ? STRAW : '#c9a24a', trs(-0.04 + Math.cos(i * 0.9) * 0.24, 0.66, Math.sin(i * 0.9) * 0.24, Math.PI + Math.sin(i * 0.9) * 0.4, 0, -Math.cos(i * 0.9) * 0.4)));
  bare.push(tint(new THREE.BoxGeometry(0.12, 0.11, 0.02), '#c4523b', trs(-0.12, 1.0, 0.27, -0.16, -0.3, 0.1)), tint(new THREE.BoxGeometry(0.09, 0.1, 0.02), '#e2c15a', trs(0.08, 1.22, 0.215, -0.16, 0.3, -0.2)));
  bare.push(rope(0.245, 0.86, 0.022, 9, 0.06).applyMatrix4(trs(-0.04, 0, 0)));
  lined.push(ball(0.2, '#e3d3a8', trs(0.0, 1.7, 0, 0, 0, 0.06, 1, 1.05, 0.95), 8, 6));
  for (const sd of [-1, 1]) bare.push(ball(0.028, '#2c2018', trs(sd * 0.075, 1.75, 0.172, 0, 0, 0, 1, 1, 0.5)));
  bare.push(tint(new THREE.BoxGeometry(0.13, 0.012, 0.012), '#2c2018', trs(0, 1.64, 0.186)));
  for (const dx of [-0.045, 0, 0.045]) bare.push(tint(new THREE.BoxGeometry(0.01, 0.045, 0.012), '#2c2018', trs(dx, 1.64, 0.188)));
  lined.push(tint(new THREE.CylinderGeometry(0.36, 0.38, 0.03, 10), STRAW, trs(0.01, 1.87, 0, 0.1, 0, 0.12)));
  lined.push(tint(new THREE.ConeGeometry(0.21, 0.36, 8), (x, y) => (y < -0.1 ? '#c4523b' : STRAW), trs(0.03, 2.04, 0.0, 0.1, 0, 0.16)));
  const c = bird(trs(0.62, 1.42, 0, 0, 0.5, 0), 1.5, '#2b2a30', null, '#e0a93a'); lined.push(...c.lined); bare.push(...c.bare);
  return { lined, bare };
}
// Washing on a line between two poles a to b (meters apart along x from the origin): what a camp of small creatures
// hangs out. A sock, a shirt, a nightcap, a pair of trousers.
function washing(span) {
  const lined = [], bare = [], sag = (t) => 1.62 - Math.sin(t * Math.PI) * 0.2;
  for (const x of [0, span]) for (const g of roundLog(0.045, 0.035, 1.75, { sides: 6, rings: 2, seed: 12 + x, bark: '#7a5a36', top: 'point', point: 0.12, wob: 0.08 })) lined.push(g.applyMatrix4(trs(x, 0, 0, 0, 0, x ? -0.05 : 0.05)));
  for (let i = 0; i < 8; i++) { const t0 = i / 8, t1 = (i + 1) / 8; bare.push(tint(new THREE.CylinderGeometry(0.008, 0.008, Math.hypot(span / 8, sag(t1) - sag(t0)) * 1.02, 3), '#d2b87e', between(t0 * span, sag(t0), 0, t1 * span, sag(t1), 0))); }
  const hang = (t, g, drop) => { g.applyMatrix4(trs(t * span, sag(t) - drop * 1.5, 0, 0, 0, (0.5 - t) * 0.12, 1.5, 1.5, 1.5)); lined.push(g); bare.push(tint(new THREE.BoxGeometry(0.02, 0.06, 0.03), '#b98a55', trs(t * span, sag(t), 0))); };
  hang(0.16, tint(new THREE.BoxGeometry(0.1, 0.3, 0.02, 1, 5, 1), (x, y) => (Math.floor((y + 0.15) / 0.06) % 2 ? '#c4523b' : '#f0e4c8')), 0.15);
  { const g = mergeGeometries([tint(new THREE.BoxGeometry(0.3, 0.34, 0.02), '#e9dcc0'), tint(new THREE.BoxGeometry(0.16, 0.11, 0.02), '#e9dcc0', trs(-0.2, 0.1, 0, 0, 0, 0.5)), tint(new THREE.BoxGeometry(0.16, 0.11, 0.02), '#e9dcc0', trs(0.2, 0.1, 0, 0, 0, -0.5))]); hang(0.4, g, 0.18); }
  hang(0.62, tint(new THREE.ConeGeometry(0.1, 0.32, 5), (x, y) => (y > 0.1 ? '#f0e4c8' : '#5c7fa8'), trs(0, 0, 0, Math.PI, 0, 0, 1, 1, 0.3)), 0.17);
  { const g = mergeGeometries([tint(new THREE.BoxGeometry(0.28, 0.12, 0.02), '#7a8f5a'), tint(new THREE.BoxGeometry(0.12, 0.28, 0.02), '#7a8f5a', trs(-0.08, -0.18, 0)), tint(new THREE.BoxGeometry(0.12, 0.28, 0.02), '#7a8f5a', trs(0.08, -0.18, 0))]); hang(0.84, g, 0.08); }
  return { lined, bare };
}

// (Which trees are pines: the rule the page draws them by, kindOf in renderer.js. No fir cones are strewn here:
// a cone on the ground is a thing to pick up and throw, shared/pickups.js.)
const isPine = (t, i) => !t.kind && ((i * 2654435761) >>> 0) / 4294967296 < 0.8;

// world: the collision world; road(x, z): how trodden the ground is there, 0 to 1.
export function buildDressing(scene, { map, world, road, worldMat, fine }) {
  const out = [];
  const well = (map.outposts || []).find((o) => o.id === 'well');
  if (well && fine) {
    const w = wellGeometry(), mesh = new THREE.Mesh(w.geo, worldMat), line = new THREE.Mesh(outlineGeometry(w.lined), outlineMaterial(0.0021));
    mesh.position.set(well.x, well.y, well.z); line.position.copy(mesh.position);
    scene.add(mesh, line); out.push(mesh, line);
  }
  let a = 4219; const rnd = () => ((a = (a * 16807) % 2147483647) / 2147483647);
  const level = map.water ? map.water.level + 0.25 : -Infinity;
  const open = (x, z, pad = 0.4) => {
    if (road(x, z) > 0.25 || groundHeight(x, z) < level) return false;
    if (Math.abs(groundHeight(x + 0.4, z) - groundHeight(x - 0.4, z)) + Math.abs(groundHeight(x, z + 0.4) - groundHeight(x, z - 0.4)) > 0.4) return false;
    return !world.boxesIn(x - pad, z - pad, x + pad, z + pad).length;
  };
  // Toadstools: [x, z, size, turn]. Rings first (a meadow's quiet corner, well clear of anything built)...
  const red = [], brown = [], ringAt = [];
  for (let tries = 0, rings = 0; tries < 400 && rings < (fine ? 7 : 4); tries++) {
    const x = (rnd() - 0.5) * 130, z = (rnd() - 0.5) * 130, r = 1.15 + rnd() * 0.7;
    if (!open(x, z, 3) || map.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3.2) || (map.fort && Math.abs(x) < 9 && z > -6 && z < 60)) continue;
    rings++; ringAt.push([x, z]);
    const n = 9 + Math.floor(rnd() * 5), gap = Math.floor(rnd() * n);
    for (let i = 0; i < n; i++) { if (i === gap) continue; const t = (i / n) * 6.283 + rnd() * 0.25, rr = r * (0.94 + rnd() * 0.12); red.push([x + Math.cos(t) * rr, z + Math.sin(t) * rr, 0.6 + rnd() * 0.55, rnd() * 6.283]); }
  }
  // ...then in ones and twos at the feet of trees, red under the pines and brown under the rest.
  if (fine) map.trees.forEach((t, i) => {
    if (rnd() < 0.45) return;
    for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) {
      const d = (0.55 + rnd() * 0.9) * t.s, an = rnd() * 6.283, x = t.x + Math.cos(an) * d, z = t.z + Math.sin(an) * d;
      if (open(x, z, 0.2)) (isPine(t, i) && i % 3 ? red : brown).push([x, z, 0.5 + rnd() * 0.6, rnd() * 6.283]);
    }
  });
  for (const [list, cap] of [[red, '#c5442e'], [brown, '#a8743f']]) {
    if (!list.length) continue;
    const t = toadstool(0.26, 0.15, cap), L = flat(t.lined), im = outlinedInstanced(flat([L, flat(t.bare)]), worldMat, list.length, 0.0019, false, L);
    list.forEach(([x, z, s, turn], i) => im.mesh.setMatrixAt(i, trs(x, groundHeight(x, z) - 0.02, z, (rnd() - 0.5) * 0.3, turn, (rnd() - 0.5) * 0.3, s, s * (0.8 + rnd() * 0.5), s)));
    im.mesh.instanceMatrix.needsUpdate = true; im.mesh.computeBoundingSphere(); im.line.computeBoundingSphere();
    im.mesh.frustumCulled = im.line.frustumCulled = true;
    scene.add(im.mesh, im.line); out.push(im.mesh, im.line);
  }
  // Acorns, dropped under the broad trees. (No ink: they're grit, like pebbles.)
  if (fine) {
    const nuts = [];
    map.trees.forEach((t, i) => {
      if (isPine(t, i)) return;
      for (let k = 0, n = 3 + Math.floor(rnd() * 5); k < n; k++) {
        const d = (0.5 + rnd() * 1.9) * t.s, an = rnd() * 6.283, x = t.x + Math.cos(an) * d, z = t.z + Math.sin(an) * d;
        if (open(x, z, 0.15)) nuts.push([x, z]);
      }
    });
    if (nuts.length) {
      const im = new THREE.InstancedMesh(flat(acorn(0.5)), worldMat, nuts.length);
      nuts.forEach(([x, z], i) => { const sc = 0.13 * (0.8 + rnd() * 0.5); im.setMatrixAt(i, trs(x, groundHeight(x, z) + 0.05, z, 1.2 + rnd() * 0.7, rnd() * 6.283, rnd() * 6.283, sc, sc, sc)); });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.name = 'pebbles';
      scene.add(im); out.push(im);
    }
  }
  // ---- and what the valley's own folk have put up, on High: nobody fights over any of it ----
  if (fine) {
    const lined = [], bare = [], marks = [], near = (x, z, d) => map.trees.some((t) => Math.hypot(t.x - x, t.z - z) < d);
    const set = (shape, m) => { for (const g of shape.lined) lined.push(g.applyMatrix4(m)); for (const g of shape.bare) bare.push(g.applyMatrix4(m)); };
    // (marks: what was put where, for anyone looking for them: [what, x, z, the way it faces].)
    const stand = (x, z, turn, s = 1, what = '') => { marks.push([what, x, z, turn]); return trs(x, groundHeight(x, z) - 0.03, z, 0, turn, 0, s, s, s); };
    // Somebody lives in the middle of the first few fairy rings.
    ringAt.slice(0, 3).forEach(([x, z], i) => set(toadHouse(['#3f7a8c', '#d9a23f', '#6f8a4a'][i]), stand(x, z, Math.atan2(-x, 40 - z) + i, 0.95 + i * 0.1, 'toadhouse')));
    // Houses for birds on poles, near the broad trees.
    let houses = 0;
    map.trees.forEach((t, i) => {
      if (houses >= 7 || isPine(t, i) || t.kind || i % 3) return;
      const an = (i * 1.7) % 6.283, x = t.x + Math.cos(an) * 1.9 * t.s, z = t.z + Math.sin(an) * 1.9 * t.s;
      if (!open(x, z, 0.5) || near(x, z, 1.2)) return;
      set(birdhouse(['#c4523b', '#3f7a8c', '#d9a23f'][houses % 3], houses % 2 ? '#e6cf8a' : '#efe3c8'), stand(x, z, an + 2.2, 1, 'birdhouse')); houses++;
    });
    // One scarecrow, out in the open where the crows can laugh at it.
    for (const [x, z] of map.fort ? [[-24, 31], [25, 33], [-30, 26], [30, 40], [-18, 44]] : [[-22, 36], [22, 38], [-28, 42], [16, 44], [-12, 40]]) {
      if (!open(x, z, 1.2) || near(x, z, 2.5)) continue;
      set(scarecrow(), stand(x, z, Math.atan2(-x, 50 - z), 1, 'scarecrow')); break;
    }
    // Washing out to dry beside the besiegers' tents.
    if (map.fort && open(-11.8, 50.9, 0.3) && open(-11.8, 54.3, 0.3)) { marks.push(['washing', -11.8, 52.6, Math.PI / 2]); set(washing(3.4), trs(-11.8, groundHeight(-11.8, 52.6) - 0.03, 50.9, 0, -Math.PI / 2, 0)); }
    if (lined.length) {
      const L = flat(lined), mesh = new THREE.Mesh(flat([L, flat(bare)]), worldMat), line = new THREE.Mesh(outlineGeometry(L), outlineMaterial(0.002));
      mesh.name = 'folk'; mesh.userData.marks = marks;
      scene.add(mesh, line); out.push(mesh, line);
    }
  }
  return out;
}
