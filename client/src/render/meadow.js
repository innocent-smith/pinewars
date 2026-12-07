// The meadow's small life, and what the battle does to it as it goes through:
//  - dandelion clocks that burst into seeds when anyone brushes past (or a blast goes off near them), and grow back
//  - petals knocked off the wild flowers, blades thrown up from the turf by feet and by blows, grasshoppers that
//    jump out of the way
//  - bushes that shake and shed a few leaves when someone pushes through them
//  - a few small birds feeding on the ground that take off when anyone comes close
//  - leaves coming down from the birches, oaks and willows, more of them in a gust
// All the loose bits (seeds, blades, petals, hoppers) are one cloud of points, the birds one small mesh, and the rest
// borrows what's there already, so none of this is more than a handful of draws.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundHeight } from '../../../shared/terrain.js';
import { toonMaterial, shared } from '../art/toon.js';
import { play } from '../audio.js';

const WX = 0.85, WZ = 0.53; // downwind, the way the trees lean
const SEED = 0, BLADE = 1, PETAL = 2, HOPPER = 3;
const SEEN = [36, 24, 22, 16]; // how far off each kind of bit can be made out at all: beyond that, none is spent
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const CELL = 1.5;
const key = (x, z) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);

// Things by where they are, so a creature only asks about what's beside it.
function byPlace(spots) {
  const grid = new Map();
  spots.forEach(([x, z], i) => { const k = key(x, z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  return (x, z, r, hit) => {
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++) for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      const l = grid.get(cx * 4096 + cz);
      if (l) for (const i of l) if (Math.hypot(spots[i][0] - x, spots[i][1] - z) < r) hit(i);
    }
  };
}

// A small brown bird with a red breast, beak toward +z, standing on the ground at its feet.
function birdGeometry() {
  const part = (g, m, col) => {
    g.deleteAttribute('uv'); g.applyMatrix4(m);
    const p = g.getAttribute('position'), a = new Float32Array(p.count * 3), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) { c.set(col(p.getX(i), p.getY(i), p.getZ(i))); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g.index ? g.toNonIndexed() : g;
  };
  const M = (x, y, z, sx, sy, sz, rx = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));
  return mergeGeometries([
    part(new THREE.IcosahedronGeometry(1, 1), M(0, 0.085, 0, 0.062, 0.058, 0.092, -0.25), (x, y, z) => (y < 0.07 ? '#e2d3b4' : z > 0.03 && y < 0.11 ? '#cf5a2c' : '#7d5e40')),
    part(new THREE.IcosahedronGeometry(1, 1), M(0, 0.15, 0.07, 0.043, 0.041, 0.044), (x, y, z) => (z > 0.085 && y < 0.155 ? '#cf5a2c' : '#74573b')),
    part(new THREE.ConeGeometry(0.012, 0.04, 4), M(0, 0.148, 0.126, 1, 1, 1, Math.PI / 2), () => '#3a2c22'),
    part(new THREE.BoxGeometry(0.04, 0.01, 0.1), M(0, 0.115, -0.115, 1, 1, 1, -0.5), () => '#5d4630'),
  ], false);
}

export class Meadow {
  // r: the Renderer. bushes: { mesh, spots: [x, z, size] }. clocks: { mesh, spots } (dandelion clocks) or null.
  // blooms: [x, z, colour] wild flowers. leafy: [{ x, y, z, s }] trees that drop leaves. hues: which leaf colours.
  constructor(r, scene, { bushes = null, clocks = null, blooms = [], leafy = [], hues = [0, 1, 3], fine = true } = {}) {
    this.r = r; this.fx = r.fx; this.fine = fine;
    this.t = 0; this.cam = r.camera.position; this.hoppers = false;
    // ---- loose bits ----
    const n = (this.n = fine ? 240 : 90);
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3).fill(-999), 3); this.col = new THREE.BufferAttribute(new Float32Array(n * 3), 3); this.bit = new THREE.BufferAttribute(new Float32Array(n * 4), 4);
    for (const a of [this.pos, this.col, this.bit]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('aCol', this.col); g.setAttribute('aBit', this.bit);
    this.bitMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHalf: { value: 400 }, uTint: { value: new THREE.Color(1, 1, 1) } }]),
      vertexShader: `
        attribute vec3 aCol;
        attribute vec4 aBit; // size in metres, turn, kind, how solid
        uniform float uHalf;
        varying vec3 vCol;
        varying vec3 vBit;
        #include <common>
        #include <fog_pars_vertex>
        void main() {
          vCol = aCol; vBit = aBit.yzw;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = min(aBit.x * uHalf * projectionMatrix[1][1] / max(0.25, -mvPosition.z), 40.0);
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform vec3 uTint;
        varying vec3 vCol;
        varying vec3 vBit;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float c = cos(vBit.x), s = sin(vBit.x);
          p = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
          float a;
          if (vBit.y < 0.5) {
            // A seed: a thread hanging from a tuft of down.
            float down = 1.0 - smoothstep(0.1, 0.24, length(p - vec2(0.0, -0.16)));
            float thread = (1.0 - smoothstep(0.012, 0.035, abs(p.x))) * step(-0.16, p.y) * step(p.y, 0.4);
            a = max(down * 0.92, thread * 0.75);
          } else if (vBit.y < 1.5) a = 1.0 - smoothstep(0.75, 1.0, length(p * vec2(8.5, 2.1)));   // a blade of grass
          else if (vBit.y < 2.5) a = 1.0 - smoothstep(0.8, 1.0, length(p * vec2(3.4, 2.2)));      // a petal
          else a = 1.0 - smoothstep(0.7, 1.0, length(p * vec2(2.9, 2.2)));                       // a grasshopper, mid-jump
          a *= vBit.z;
          if (a < 0.03) discard;
          gl_FragColor = vec4(vCol * uTint, a);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.bitMat);
    this.points.frustumCulled = false; this.points.visible = false; this.points.renderOrder = 2;
    scene.add(this.points);
    this.bits = Array.from({ length: n }, () => ({ on: false }));
    this.bI = 0; this.live = 0;
    this._c = new THREE.Color();

    // ---- dandelion clocks, wild flowers, bushes ----
    this.clocks = clocks;
    if (clocks) {
      this.clockNear = byPlace(clocks.spots);
      this.clockBase = clocks.spots.map((_, i) => { const m = new THREE.Matrix4(); clocks.mesh.getMatrixAt(i, m); return m; });
      this.clockGone = new Map(); // which are blown, and for how long
    }
    this.blooms = blooms; this.bloomNear = byPlace(blooms);
    this.bushes = bushes;
    if (bushes) {
      this.bushBase = bushes.spots.map((_, i) => { const m = new THREE.Matrix4(); bushes.mesh.getMatrixAt(i, m); return m; });
      this.bushIn = bushes.spots.map(() => null); // where whoever is in each was when it last shook
      this.shaking = new Map();
    }
    this.leafy = leafy; this.hues = hues;

    // ---- birds on the ground ----
    this.birdMesh = new THREE.InstancedMesh(birdGeometry(), toonMaterial({ vertexColors: true }), 5);
    for (let i = 0; i < 5; i++) this.birdMesh.setMatrixAt(i, ZERO);
    this.birdMesh.frustumCulled = false; this.birdMesh.visible = false;
    scene.add(this.birdMesh);
    this.flock = null; this.flockIn = 4 + Math.random() * 5;
    this._o = new THREE.Object3D(); this._o.rotation.order = 'YXZ';
    this._m = new THREE.Matrix4(); this._e = new THREE.Euler(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this.swings = [];
  }

  // One loose bit set going.
  bitOut(kind, x, y, z, vx, vy, vz, colour, size, life) {
    if (Math.abs(x - this.cam.x) > SEEN[kind] || Math.abs(z - this.cam.z) > SEEN[kind]) return;
    const i = this.bI; this.bI = (this.bI + 1) % this.n;
    const b = this.bits[i];
    if (!b.on) this.live++;
    Object.assign(b, { on: true, kind, x, y, z, vx, vy, vz, size, life, t: 0, turn: Math.random() * 6.283, spin: (Math.random() - 0.5) * (kind === BLADE ? 16 : 5), ph: Math.random() * 6.283 });
    this._c.set(colour); this.col.setXYZ(i, this._c.r, this._c.g, this._c.b);
    this.colDirty = true;
  }

  seeds(x, y, z, n = 7, push = 1) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = (0.3 + Math.random() * 0.9) * push; this.bitOut(SEED, x + (Math.random() - 0.5) * 0.12, y + (Math.random() - 0.5) * 0.1, z + (Math.random() - 0.5) * 0.12, Math.cos(a) * s + WX * 0.5, 0.5 + Math.random() * 0.9 * push, Math.sin(a) * s + WZ * 0.5, '#fbf8ec', 0.12 + Math.random() * 0.04, 4 + Math.random() * 3); }
  }
  // Blades of grass thrown up from (x, z), mostly along (dx, dz) if that's given.
  blades(x, z, n = 3, power = 1, dx = 0, dz = 0) {
    const y = groundHeight(x, z) + 0.12;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = (0.5 + Math.random() * 1.4) * power; this.bitOut(BLADE, x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4, Math.cos(a) * s + dx * power * 1.6, (1.4 + Math.random() * 1.8) * power, Math.sin(a) * s + dz * power * 1.6, ['#c9d070', '#e2dd98', '#a9c25a', '#d6d27e'][i % 4], 0.13 + Math.random() * 0.08, 0.7 + Math.random() * 0.5); } // (paler than the turf, as cut grass is, or they'd not show against it)
  }
  petals(x, y, z, colour, n = 3) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = 0.3 + Math.random() * 0.9; this.bitOut(PETAL, x, y, z, Math.cos(a) * s, 0.9 + Math.random() * 1.1, Math.sin(a) * s, colour, 0.06 + Math.random() * 0.025, 1.5 + Math.random() * 1.1); }
  }

  blow(i, push = 1) {
    if (this.clockGone.has(i)) return;
    const [x, z, s] = this.clocks.spots[i];
    this.clockGone.set(i, 0);
    this.clocks.mesh.setMatrixAt(i, ZERO); this.clocks.mesh.instanceMatrix.needsUpdate = true;
    this.seeds(x, groundHeight(x, z) + 0.42 * s, z, 6 + Math.floor(Math.random() * 4), push);
  }

  shake(i, loud = true) {
    if (this.shaking.has(i)) return;
    const [x, z, s] = this.bushes.spots[i], y = groundHeight(x, z);
    this.shaking.set(i, 0);
    this.fx.leafPuff(x, y + 0.6 * s, z, 3 + Math.floor(Math.random() * 3), 2, 0.8 * s);
    if (loud && this.t > (this.rustleAt || 0) && Math.hypot(x - this.cam.x, z - this.cam.z) < 18) { this.rustleAt = this.t + 0.18; play('rustleBreak', [x, y + 0.5, z], 0.2, 1.3 + Math.random() * 0.35); }
  }

  // A foot coming down at (x, z): petals off a flower beside it, blades out of the turf, a grasshopper or two.
  step(x, z, turf) {
    let any = false;
    this.bloomNear(x, z, 0.5, (i) => { if (!any) { any = true; const [bx, bz, col] = this.blooms[i]; this.petals(bx, groundHeight(bx, bz) + 0.3, bz, col, 2 + Math.floor(Math.random() * 2)); } });
    if (turf < 0.5) return;
    if (Math.random() < 0.4) this.blades(x, z, 1 + Math.floor(Math.random() * 2), 0.6);
    if (this.hoppers && Math.random() < 0.1) {
      for (let i = 0, n = 1 + Math.floor(Math.random() * 2); i < n; i++) { const a = Math.random() * 6.283, s = 1.5 + Math.random() * 1.2; this.bitOut(HOPPER, x + Math.cos(a) * 0.3, groundHeight(x, z) + 0.06, z + Math.sin(a) * 0.3, Math.cos(a) * s, 2.6 + Math.random() * 1.2, Math.sin(a) * s, '#5a7430', 0.05, 1.2); }
    }
  }

  // A blow swung at (x, z) facing yaw: when it comes round, it takes the tops off the grass in front of it.
  swing(x, z, yaw, reach = 1.2) { if (this.swings.length < 8 && Math.abs(x - this.cam.x) < 26 && Math.abs(z - this.cam.z) < 26) this.swings.push({ at: this.t + 0.17, x: x - Math.sin(yaw) * reach, z: z - Math.cos(yaw) * reach, dx: Math.cos(yaw), dz: -Math.sin(yaw) }); }

  // A blast, a slam or anything else that shakes the ground at (x, z), out to r metres.
  blast(x, z, r = 6, power = 1) {
    if (this.clocks) this.clockNear(x, z, r, (i) => this.blow(i, 1.6));
    if (this.bushes) this.bushes.spots.forEach(([bx, bz], i) => { if (Math.hypot(bx - x, bz - z) < r + 1) this.shake(i, false); });
    if (this.r.turfIn && this.r.turfIn(x, z) > 0.3) this.blades(x, z, Math.round(10 * power), 1.5 * power);
    this.bloomNear(x, z, r * 0.6, (i) => { const [bx, bz, col] = this.blooms[i]; if (Math.random() < 0.5) this.petals(bx, groundHeight(bx, bz) + 0.3, bz, col, 2); });
    if (this.flock && Math.hypot(this.flock.x - x, this.flock.z - z) < r + 14) this.flee(x, z);
  }

  flee(fromX, fromZ) {
    const f = this.flock;
    if (!f) return;
    this.fx.birds(f.x, f.y + 0.25, f.z, fromX, fromZ, f.birds.length, 0.5);
    if (Math.hypot(f.x - this.cam.x, f.z - this.cam.z) < 30) play('flutter', [f.x, f.y + 0.5, f.z], 0.55, 1.25);
    this.flock = null; this.flockIn = 9 + Math.random() * 12;
    this.birdMesh.visible = false;
  }

  // near: [x, z, distance from the viewer, …] for everyone on the ground close by, nearest first (yourself too).
  update(dt, t, cam, near, { gust = 0, fair = true, day = true, tint = null } = {}) {
    this.t = t; this.cam = cam.position;
    const c = cam.position;
    this.hoppers = fair && day;
    // Whoever's about: clocks blown as they brush past, bushes shaken as they push through.
    for (let k = 0; k < near.length && k < 14; k++) {
      const [x, z] = near[k];
      if (this.clocks) this.clockNear(x, z, 0.45, (i) => this.blow(i));
      if (this.bushes) this.bushes.spots.forEach(([bx, bz, s], i) => {
        if (Math.abs(bx - x) > 1.6 || Math.abs(bz - z) > 1.6 || Math.hypot(bx - x, bz - z) > 0.95 * s) return;
        const was = this.bushIn[i];
        if (!was || Math.hypot(was[0] - x, was[1] - z) > 0.3) { this.bushIn[i] = [x, z]; this.shake(i); }
      });
    }
    if (this.bushes && this.shaking.size) {
      for (const [i, at] of this.shaking) {
        const q = at + dt, k = Math.max(0, 1 - q / 0.5), m = this._m;
        if (k <= 0) { this.shaking.delete(i); this.bushes.mesh.setMatrixAt(i, this.bushBase[i]); continue; }
        this.shaking.set(i, q);
        this._q.setFromEuler(this._e.set(Math.cos(q * 33) * 0.07 * k, 0, Math.sin(q * 41) * 0.09 * k));
        m.compose(this._v.set(0, 0, 0), this._q, this._s.set(1 + Math.sin(q * 37) * 0.05 * k, 1 - Math.sin(q * 37) * 0.06 * k, 1 + Math.cos(q * 29) * 0.05 * k));
        this.bushes.mesh.setMatrixAt(i, m.premultiply(this.bushBase[i]));
      }
      this.bushes.mesh.instanceMatrix.needsUpdate = true;
    }
    // Clocks grow back after a while (out of sight of nobody, but slowly).
    if (this.clocks && this.clockGone.size) {
      let moved = false;
      for (const [i, at] of this.clockGone) {
        const q = at + dt;
        if (q < 40) { this.clockGone.set(i, q); continue; }
        const k = Math.min(1, (q - 40) / 4);
        this.clocks.mesh.setMatrixAt(i, this._m.copy(this.clockBase[i]).scale(this._s.set(k, k, k))); moved = true;
        if (k >= 1) this.clockGone.delete(i); else this.clockGone.set(i, q);
      }
      if (moved) this.clocks.mesh.instanceMatrix.needsUpdate = true;
    }
    // A seed or two let go on a gust, from a clock not far off.
    if (this.clocks && fair && Math.random() < dt * (0.15 + gust * 2.2)) {
      const i = Math.floor(Math.random() * this.clocks.spots.length), [x, z, s] = this.clocks.spots[i];
      if (!this.clockGone.has(i) && Math.hypot(x - c.x, z - c.z) < 22) this.seeds(x, groundHeight(x, z) + 0.42 * s, z, 1 + Math.floor(Math.random() * 2), 0.4);
    }
    // Leaves come down from the trees close by.
    if (this.leafy.length && Math.random() < dt * (fair ? 0.45 + gust * 3 : 0.2)) {
      const tr = this.leafy[Math.floor(Math.random() * this.leafy.length)];
      if (Math.hypot(tr.x - c.x, tr.z - c.z) < 30) { const a = Math.random() * 6.283, d = Math.random() * 1.5 * tr.s; this.fx.leafFall(tr.x + Math.cos(a) * d, tr.y + (3.6 + Math.random() * 1.8) * tr.s, tr.z + Math.sin(a) * d, this.hues[Math.floor(Math.random() * this.hues.length)], gust); }
    }
    // Blows coming round.
    for (let i = this.swings.length - 1; i >= 0; i--) {
      const s = this.swings[i];
      if (t < s.at) continue;
      this.swings.splice(i, 1);
      if (this.clocks) this.clockNear(s.x, s.z, 1.1, (j) => this.blow(j, 1.4));
      if (this.r.turfIn && this.r.turfIn(s.x, s.z) > 0.4) { this.blades(s.x, s.z, 5, 1, s.dx, s.dz); this.r.ripple(s.x, s.z, 0.55, 7, 0.32); }
      this.bloomNear(s.x, s.z, 0.9, (j) => { const [bx, bz, col] = this.blooms[j]; this.petals(bx, groundHeight(bx, bz) + 0.3, bz, col, 3); });
    }
    this.birds(dt, t, c, near, fair);
    this.drift(dt, gust, tint);
  }

  // The flock: down somewhere quiet ahead of the viewer, pecking and hopping about, and off at the first alarm.
  birds(dt, t, c, near, fair) {
    const f = this.flock;
    if (!f) {
      this.flockIn -= dt;
      if (this.flockIn > 0) return;
      this.flockIn = 2.5;
      if (!fair) return;
      const a = Math.random() * 6.283, d = 13 + Math.random() * 12, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, W = this.r.world.map.water;
      // On open ground, off the road, clear of the water and of anyone at all.
      if (Math.abs(x) > 68 || Math.abs(z) > 68 || (this.r.turfIn ? this.r.turfIn(x, z) < 0.6 : this.r.road(x, z) > 0.2) || (W && groundHeight(x, z) < W.level + 0.4)) return;
      if (near.some(([nx, nz]) => Math.hypot(nx - x, nz - z) < 9)) return;
      if (this.r.world.boxesIn(x - 1.5, z - 1.5, x + 1.5, z + 1.5).length) return;
      this.flock = { x, z, y: groundHeight(x, z), birds: Array.from({ length: 3 + Math.floor(Math.random() * 3) }, () => { const q = Math.random() * 6.283, e = Math.random() * 0.9; return { x: x + Math.cos(q) * e, z: z + Math.sin(q) * e, yaw: Math.random() * 6.283, next: Math.random() * 1.5, act: 'stand', at: 0 }; }) };
      this.birdMesh.visible = true;
      for (let i = this.flock.birds.length; i < 5; i++) this.birdMesh.setMatrixAt(i, ZERO);
      return;
    }
    if (Math.hypot(f.x - c.x, f.z - c.z) > 46) { this.flock = null; this.flockIn = 3; this.birdMesh.visible = false; return; }
    for (const [x, z] of near) if (Math.hypot(x - f.x, z - f.z) < 5.2) { this.flee(x, z); return; }
    const o = this._o;
    f.birds.forEach((b, i) => {
      b.next -= dt; b.at += dt;
      if (b.next <= 0) {
        const pick = Math.random();
        b.at = 0;
        if (pick < 0.5) { b.act = 'peck'; b.next = 0.5 + Math.random() * 0.5; }
        else if (pick < 0.8) { b.act = 'hop'; b.yaw += (Math.random() - 0.5) * 1.6; b.next = 0.22; b.fx = b.x; b.fz = b.z; b.tx = b.x + Math.sin(b.yaw) * 0.2; b.tz = b.z + Math.cos(b.yaw) * 0.2; if (Math.hypot(b.tx - f.x, b.tz - f.z) > 1.3) { b.yaw = Math.atan2(f.x - b.x, f.z - b.z); b.tx = b.x + Math.sin(b.yaw) * 0.2; b.tz = b.z + Math.cos(b.yaw) * 0.2; } }
        else { b.act = 'stand'; b.yaw += (Math.random() - 0.5) * 1.2; b.next = 0.3 + Math.random() * 1.1; }
      }
      let up = 0, tip = 0;
      if (b.act === 'peck') tip = Math.max(0, Math.sin(b.at * 14)) * 0.95;
      else if (b.act === 'hop') { const k = Math.min(1, b.at / 0.2); b.x = b.fx + (b.tx - b.fx) * k; b.z = b.fz + (b.tz - b.fz) * k; up = Math.sin(k * Math.PI) * 0.06; }
      o.position.set(b.x, groundHeight(b.x, b.z) + up, b.z); o.rotation.set(tip, b.yaw, 0); o.updateMatrix();
      this.birdMesh.setMatrixAt(i, o.matrix);
    });
    this.birdMesh.instanceMatrix.needsUpdate = true;
  }

  // The loose bits: each kind falls, floats or jumps in its own way.
  drift(dt, gust, tint) {
    if (!this.live) { if (this.points.visible) this.points.visible = false; return; }
    this.points.visible = true;
    const R = this.r.renderer;
    this.bitMat.uniforms.uHalf.value = R.domElement.height * 0.5;
    if (tint) this.bitMat.uniforms.uTint.value.copy(tint);
    const wind = 0.5 + gust * 2.4;
    this.bits.forEach((b, i) => {
      if (!b.on) return;
      b.t += dt;
      let solid = Math.min(1, (b.life - b.t) / 0.4);
      if (b.kind === SEED) {
        // Carried off downwind, lifting and sinking as it goes.
        const k = Math.min(1, dt * 1.6);
        b.vx += (WX * wind - b.vx) * k; b.vz += (WZ * wind - b.vz) * k; b.vy += (0.12 + Math.sin(b.t * 1.7 + b.ph) * 0.3 - b.vy) * k;
        b.turn = Math.sin(b.t * 2.2 + b.ph) * 0.35; solid = Math.min(solid, 1, b.t / 0.15);
      } else if (b.kind === PETAL) {
        b.vy = Math.max(b.vy - 3.2 * dt, -0.8); const d = Math.exp(-dt * 2); b.vx = b.vx * d + Math.sin(b.t * 5 + b.ph) * dt * 1.4; b.vz = b.vz * d + Math.cos(b.t * 4.3 + b.ph) * dt * 1.4;
        b.turn += b.spin * dt;
      } else {
        b.vy -= (b.kind === HOPPER ? 9.5 : 7.5) * dt;
        if (b.kind === BLADE) { const d = Math.exp(-dt * 1.8); b.vx *= d; b.vz *= d; b.turn += b.spin * dt; } else b.turn = Math.atan2(b.vy, 1.5) * 0.6;
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const floor = groundHeight(b.x, b.z) + 0.03;
      if (b.y < floor) { if (b.kind === SEED) { b.y = floor; b.vy = 0.2; } else if (b.kind === HOPPER) b.t = b.life; else { b.y = floor; b.vx = b.vz = b.vy = 0; b.spin = 0; } }
      if (b.t >= b.life) { b.on = false; this.live--; this.pos.setXYZ(i, 0, -999, 0); this.bit.setXYZW(i, 0, 0, 0, 0); return; }
      this.pos.setXYZ(i, b.x, b.y, b.z);
      this.bit.setXYZW(i, b.size, b.turn, b.kind, Math.max(0, solid));
    });
    this.pos.needsUpdate = true; this.bit.needsUpdate = true;
    if (this.colDirty) { this.col.needsUpdate = true; this.colDirty = false; }
  }
}
