// Things to pick up and throw (shared/pickups.js), as drawn: where they lie, one in the air, one held over a
// creature's head or in your own paws, the few bees that keep to a hive while it's whole, and the swarm out of a
// broken one.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { painted, trs, toonMaterial, outlined, outlineGeometry, outlineMaterial } from '../art/toon.js';
import { ITEM_IDS, PICKUP, SWARM } from '../../../shared/pickups.js';

const lathe = (pts, n = 10) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
// Each about its own middle, y up, at the size it is in a paw.
function shapes() {
  const cone = mergeGeometries([
    painted(lathe([[0, -0.12], [0.065, -0.105], [0.09, -0.03], [0.08, 0.04], [0.05, 0.1], [0, 0.135]], 9), '#8a5a30'),
    ...[[-0.06, 0.088], [0, 0.092], [0.055, 0.07]].map(([y, r]) => painted(new THREE.TorusGeometry(r, 0.014, 4, 9), '#5f3d20', trs(0, y, 0, Math.PI / 2, 0, 0))),
    painted(new THREE.CylinderGeometry(0.014, 0.018, 0.05, 5), '#4a3322', trs(0, -0.135, 0)),
  ]);
  const lobes = [];
  for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; lobes.push(painted(new THREE.SphereGeometry(0.15, 8, 7), k % 2 ? '#e8862e' : '#df7a24', trs(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1, 0, 0, 0, 1, 0.86, 1))); }
  const pumpkin = mergeGeometries([...lobes,
    painted(new THREE.CylinderGeometry(0.022, 0.034, 0.1, 6), '#5d7a34', trs(0.01, 0.16, 0, 0, 0, -0.25)),
  ]);
  // The golden one (GOLD in shared/pickups.js): the same pumpkin in gold, with a bright fleck on every other lobe.
  const gl = [];
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    gl.push(painted(new THREE.SphereGeometry(0.15, 8, 7), k % 2 ? '#f6cf3a' : '#e3ad1c', trs(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1, 0, 0, 0, 1, 0.86, 1)));
    if (k % 2) gl.push(painted(new THREE.SphereGeometry(0.03, 6, 5), '#fff6c8', trs(Math.cos(a) * 0.215, 0.06, Math.sin(a) * 0.215, 0, 0, 0, 1, 1.5, 1)));
  }
  const gold = mergeGeometries([...gl, painted(new THREE.CylinderGeometry(0.022, 0.034, 0.1, 6), '#a9781a', trs(0.01, 0.16, 0, 0, 0, -0.25))]);
  const fish = mergeGeometries([
    painted(new THREE.SphereGeometry(0.1, 10, 8), '#8fb4c8', trs(0, 0, 0.02, 0, 0, 0, 0.55, 1, 2.3)),
    painted(new THREE.SphereGeometry(0.085, 8, 6), '#dfe9ea', trs(0, -0.03, 0.03, 0, 0, 0, 0.5, 0.8, 2)),
    painted(new THREE.ConeGeometry(0.11, 0.16, 4), '#6f97ad', trs(0, 0, -0.27, Math.PI / 2, 0, 0, 0.22, 1, 1)),
    painted(new THREE.ConeGeometry(0.06, 0.09, 4), '#6f97ad', trs(0, 0.1, 0, 0, 0, 0, 0.2, 1, 1)),
    painted(new THREE.SphereGeometry(0.016, 6, 5), '#2a1d15', trs(0.047, 0.025, 0.17)),
    painted(new THREE.SphereGeometry(0.016, 6, 5), '#2a1d15', trs(-0.047, 0.025, 0.17)),
  ]);
  const hive = mergeGeometries([
    painted(lathe([[0, -0.2], [0.2, -0.2], [0.225, -0.1], [0.205, 0.02], [0.155, 0.12], [0.085, 0.19], [0, 0.215]], 12), '#e3b656'),
    ...[[-0.15, 0.218], [-0.05, 0.222], [0.05, 0.195], [0.135, 0.145]].map(([y, r]) => painted(new THREE.TorusGeometry(r, 0.016, 4, 12), '#c0903a', trs(0, y, 0, Math.PI / 2, 0, 0))),
    painted(new THREE.SphereGeometry(0.06, 8, 6), '#3a2d26', trs(0, -0.12, 0.2, 0, 0, 0, 1, 1, 0.45)),
  ]);
  // (Lying under a pine there are three of them, so they show in the grass.)
  const pile = mergeGeometries([[0, 0, 0, 0, 0, 1.4, 1], [0.21, -0.01, 0.1, 0, 1.1, -1.25, 0.9], [-0.07, 0.03, -0.2, 0.35, 0, 0.1, 0.82]].map(([x, y, z, rx, ry, rz, k]) => cone.clone().applyMatrix4(trs(x, y, z, rx, ry, rz, k))));
  return [null, cone, pumpkin, fish, hive, pile, gold];
}
// What stays where one lay, taken or not: a stump under the hive, leaves round the pumpkin.
function bases() {
  const stump = mergeGeometries([
    painted(new THREE.CylinderGeometry(0.2, 0.25, 0.42, 9), '#7a5a3a', trs(0, 0.21, 0)),
    painted(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 9), '#d2b48a', trs(0, 0.425, 0)),
  ]);
  const leaves = mergeGeometries([[0.26, 0.3], [-0.3, 0.05], [0.02, -0.33]].map(([x, z], i) => painted(new THREE.SphereGeometry(0.16, 7, 5), i % 2 ? '#4f7d3a' : '#5e8f43', trs(x, 0.03, z, 0, i * 2.1, 0, 1, 0.12, 0.8))));
  return { hive: stump, pumpkin: leaves };
}
// How far off the ground its middle sits when it lies there, and how much bigger than in a paw (so it shows in the grass).
const LIE = { cone: [0.1, 1.5], pumpkin: [0.2, 1.35], fish: [0.14, 1.4], hive: [0.67, 1.2] };
const BEES = 44;
// A whole hive keeps a few bees about it wherever it is (on its stump, over a head, in the air): KEPT each, for up to
// HIVES of them at once.
const KEPT = 12, HIVES = 8;
// Where bee j of those is at time t, from the middle of a hive: round and round at about r, bobbing as it goes.
function about(j, t, r, out) {
  const s = j * 2.399, a = s + t * (2.2 + (j % 3) * 0.9) * (j % 2 ? 1 : -1), rr = r * (1 + 0.3 * Math.sin(t * 1.3 + s * 3));
  out[0] = Math.cos(a) * rr + Math.sin(t * 11 + s) * r * 0.12;
  out[1] = Math.sin(t * 2.1 + s * 5) * r * 0.6 + Math.sin(t * 13 + s * 2) * r * 0.1;
  out[2] = Math.sin(a) * rr + Math.cos(t * 9 + s) * r * 0.12;
  return out;
}

export class Pickups {
  constructor(scene, map, fx) {
    this.scene = scene; this.fx = fx; this.list = map.pickups || [];
    this.geo = shapes(); this.mat = toonMaterial({ vertexColors: true });
    this.lineGeo = this.geo.map((g) => g && outlineGeometry(g)); this.lineMat = outlineMaterial(0.0025);
    const B = bases();
    this.spots = this.list.map((p, i) => {
      const [up, k] = LIE[p.kind], m = this.mesh(p.kind === 'cone' ? 5 : ITEM_IDS.indexOf(p.kind));
      m.position.set(p.x, p.y + up * (p.kind === 'hive' ? 1 : k), p.z); m.rotation.y = i * 2.4; m.scale.setScalar(k);
      if (p.kind === 'fish') m.rotation.z = Math.PI / 2; // lying on its side
      scene.add(m);
      if (B[p.kind]) { const b = outlined(B[p.kind], this.mat, 0.0025); b.position.set(p.x, p.y, p.z); b.rotation.y = i * 1.7; scene.add(b); }
      // (A pumpkin has its golden self in the same place, shown instead when this one comes up gold.)
      let gm = null;
      if (p.kind === 'pumpkin') { gm = this.mesh(6); gm.position.copy(m.position); gm.rotation.y = m.rotation.y; gm.visible = false; scene.add(gm); }
      return { m, gm, k, kind: p.kind, on: true, gold: false, pop: 1, y: m.position.y, ph: i * 1.9, glint: 2 + (i % 5) };
    });
    this.bits = -1; this.goldBits = 0;
    // In the air: a few of each (two golden pumpkins are plenty).
    this.air = [null, [], [], [], [], []];
    for (let id = 1; id <= 5; id++) for (let i = 0; i < (id === 5 ? 2 : 5); i++) { const m = this.item(id); m.visible = false; scene.add(m); this.air[id].push(m); }
    // In my own paws.
    this.held = new THREE.Group(); this.held.visible = false; this.heldId = 0; // (joins the first-person scene when first used)
    // The bees: a few clouds of dots that mill about.
    const dot = document.createElement('canvas'); dot.width = dot.height = 32;
    { const x = dot.getContext('2d'); x.fillStyle = '#2a1d15'; x.beginPath(); x.arc(16, 16, 14, 0, 7); x.fill(); x.fillStyle = '#f2c230'; x.beginPath(); x.arc(16, 16, 9, 0, 7); x.fill(); x.fillStyle = '#2a1d15'; x.fillRect(13, 4, 6, 24); }
    const tex = new THREE.CanvasTexture(dot); tex.colorSpace = THREE.SRGBColorSpace;
    const bees = (n, size, fog) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: tex, size, transparent: true, alphaTest: 0.4, depthWrite: false, fog, sizeAttenuation: true }));
      pts.frustumCulled = false; pts.visible = false; return pts;
    };
    // The few that keep to a whole hive: out in the world, and round the one in my own paws.
    this.kept = bees(KEPT * HIVES, 0.11, true); scene.add(this.kept); this.keptAt = []; this._o = [0, 0, 0];
    this.heldBees = bees(KEPT, 0.024, false); this.heldBees.visible = true;
    this.clouds = [];
    for (let i = 0; i < 4; i++) {
      const pts = bees(BEES, 0.16, true); scene.add(pts);
      this.clouds.push({ pts, on: false, x: 0, y: 0, z: 0, k: 0, calm: 0, ph: 0, seed: Array.from({ length: BEES }, () => [Math.random() * 6.28, 0.3 + Math.random() * 0.7, Math.random() * 6.28, 1.6 + Math.random() * 2.2, Math.random() * 2 - 0.6]) });
    }
    this.bz = [];
  }

  // A fresh one of these (1 cone, 2 pumpkin, 3 fish, 4 hive).
  // (They share their shapes and paint, so one can be made and thrown away freely.)
  mesh(id) { const g = new THREE.Group(); g.add(new THREE.Mesh(this.geo[id], this.mat), new THREE.Mesh(this.lineGeo[id], this.lineMat)); return g; }
  // The same, by what a creature carries (ITEM_IDS: 5 is the golden pumpkin).
  item(id) { return this.mesh(id === 5 ? 6 : id); }

  // Which are there to take: a bit each, in the map's order. gold: which of those are golden pumpkins.
  set(bits, gold = 0) {
    if (bits === this.bits && gold === this.goldBits) return;
    this.bits = bits; this.goldBits = gold;
    this.spots.forEach((s, i) => { const on = !!((bits >> i) & 1); if (on && !s.on) s.pop = 0; s.on = on; s.gold = on && !!s.gm && !!((gold >> i) & 1); });
  }
  isGold(i) { return !!this.spots[i] && this.spots[i].gold; }
  has(i) { return !!this.spots[i] && this.spots[i].on; }
  // The nearest one within reach of someone standing here, or -1.
  near(x, y, z) {
    let best = -1, bd = PICKUP.reach;
    this.list.forEach((p, i) => { if (!this.spots[i].on) return; const d = Math.hypot(p.x - x, p.z - z); if (d < bd && Math.abs(p.y - y) < 1.6) { bd = d; best = i; } });
    return best;
  }

  // The bees, from the server: [[x, y, z, tenths left, side], ...] in centimetres.
  swarms(list) { this.bz = list; }
  // A whole hive is here this frame (its middle), about r across the bees' round: its few bees go with it.
  buzz(x, y, z, r = 0.36) { if (this.keptAt.length < HIVES * 4) this.keptAt.push(x, y, z, r); }

  // What I'm holding (0 nothing), in front of me at the bottom of the view.
  hold(id, t, vmScene) {
    if (this.held.parent !== vmScene) vmScene.add(this.held);
    if (id !== this.heldId) {
      this.held.clear(); this.heldId = id; this.heldAt = t;
      if (id) { const m = this.item(id); m.scale.setScalar([0, 1.3, 0.62, 0.9, 0.62, 0.62][id]); if (id === 3) m.rotation.set(0, 0.5, Math.PI / 2 - 0.3); this.held.add(m); if (id === 4) this.held.add(this.heldBees); }
    }
    this.held.visible = !!id;
    if (!id) return;
    const up = Math.min(1, (t - this.heldAt) * 5);
    // (Low and a little to the right, clear of the crosshair and the prompt.)
    this.held.position.set(0.17, -0.31 - (1 - up) * 0.3 + Math.sin(t * 2.2) * 0.008, -0.6);
    this.held.rotation.set(0.25, Math.sin(t * 0.9) * 0.12 + 0.3, 0);
    if (id === 4) { const a = this.heldBees.geometry.attributes.position, o = this._o; for (let j = 0; j < KEPT; j++) { about(j, t, 0.2, o); a.setXYZ(j, o[0], o[1], o[2]); } a.needsUpdate = true; }
  }

  update(dt, t, cam, flying) {
    const c = cam.position;
    for (const s of this.spots) {
      if (s.pop < 1) s.pop = Math.min(1, s.pop + dt * 3);
      s.m.visible = s.on && !s.gold;
      if (s.gm) s.gm.visible = s.gold;
      if (!s.on) continue;
      // Back again: it swells into place. A fish flaps now and then.
      const e = s.pop, big = e < 1 ? 1 + Math.sin(e * Math.PI) * 0.25 : 1;
      s.m.scale.setScalar(s.k * e * big * (1 + Math.sin(t * 2 + s.ph) * 0.03));
      // A golden one twinkles all the time, and can be made out from a good way off.
      if (s.gold) {
        s.gm.scale.copy(s.m.scale); s.gm.rotation.y += dt * 0.6;
        if ((s.glint -= dt * 5) <= 0) { s.glint = 1.6 + Math.random() * 1.6; const p = s.m.position; if (Math.hypot(p.x - c.x, p.z - c.z) < 60) this.fx.starBurst(p.x + (Math.random() - 0.5) * 0.5, p.y + 0.15 + Math.random() * 0.4, p.z + (Math.random() - 0.5) * 0.5, 1, true, 0.9); }
        continue;
      }
      if (s.kind === 'hive' && e >= 1) this.buzz(s.m.position.x, s.y, s.m.position.z, 0.42);
      if (s.kind === 'fish') { const f = Math.max(0, Math.sin(t * 1.3 + s.ph) - 0.72) * 3.5; s.m.position.y = s.y + Math.abs(Math.sin(t * 14)) * 0.12 * f; s.m.rotation.x = Math.sin(t * 20) * 0.35 * f; }
      // A glint over it now and then, so it catches the eye in the grass.
      if ((s.glint -= dt) <= 0) { s.glint = 2.6 + Math.random() * 2.4; const p = s.m.position; if (Math.hypot(p.x - c.x, p.z - c.z) < 30) this.fx.starBurst(p.x, p.y + 0.3, p.z, 1, true, 0.7); }
    }
    // In the air: tumbling along the way it's going.
    const used = [0, 0, 0, 0, 0, 0];
    if (flying) for (const f of flying.values()) {
      const id = f.kind - 1; if (id < 1 || id > 5) continue;
      const m = this.air[id][used[id]++]; if (!m) continue;
      m.visible = true; m.position.set(f.x + f.ox, f.y + f.oy, f.z + f.oz);
      m.rotation.set(f.age * 9, Math.atan2(f.vx, f.vz), id === 3 ? Math.PI / 2 : 0, 'YXZ');
      if (id === 4) this.buzz(m.position.x, m.position.y, m.position.z);
    }
    for (let id = 1; id <= 5; id++) for (let i = used[id]; i < this.air[id].length; i++) this.air[id][i].visible = false;
    // The few bees round each whole hive (the ones on stumps and in the air from just above, the carried ones from
    // the renderer as it poses whoever carries them).
    {
      const a = this.kept.geometry.attributes.position, at = this.keptAt, n = at.length / 4, o = this._o;
      for (let h = 0; h < n; h++) for (let j = 0; j < KEPT; j++) { about(j, t + h * 3.7, at[h * 4 + 3], o); a.setXYZ(h * KEPT + j, at[h * 4] + o[0], at[h * 4 + 1] + o[1], at[h * 4 + 2] + o[2]); }
      if (n) a.needsUpdate = true;
      this.kept.geometry.setDrawRange(0, n * KEPT); this.kept.visible = n > 0; at.length = 0;
    }
    // The swarm out of a broken one.
    this.clouds.forEach((cl, i) => {
      const b = this.bz[i];
      if (!b) { cl.pts.visible = false; cl.on = false; return; }
      if (!cl.on || Math.hypot(cl.x - b[0] / 100, cl.z - b[2] / 100) > 0.5) { cl.on = true; cl.k = 0; cl.calm = 0; cl.ph = 0; cl.x = b[0] / 100; cl.y = b[1] / 100; cl.z = b[2] / 100; }
      // In smoke they settle (b[5]): slow, close in, and low to the ground.
      cl.calm += ((b[5] ? 1 : 0) - cl.calm) * Math.min(1, dt * 2.5); cl.ph += dt * (1 - 0.8 * cl.calm);
      const q = cl.calm, tt = cl.ph;
      // They pour out, mill about, and thin away at the end.
      cl.k = Math.min(1, cl.k + dt * 2.2);
      const left = Math.min(1, b[3] / 10), R = SWARM.r * 0.85 * cl.k * (1 - 0.45 * q), a = cl.pts.geometry.attributes.position, jit = 1 - 0.7 * q;
      cl.seed.forEach(([ang, rad, ph, sp, h], j) => {
        const aa = ang + tt * sp * (j % 2 ? 1 : -1) * 0.6, rr = R * rad * (0.75 + 0.25 * Math.sin(tt * 1.7 + ph));
        a.setXYZ(j, cl.x + Math.cos(aa) * rr + Math.sin(tt * 9 + ph) * 0.12 * jit, cl.y + (h * 0.7 * cl.k + Math.sin(tt * 6 + ph * 2) * 0.22) * jit - 0.55 * q, cl.z + Math.sin(aa) * rr + Math.cos(tt * 8 + ph) * 0.12 * jit);
      });
      a.needsUpdate = true;
      cl.pts.geometry.setDrawRange(0, Math.max(4, Math.round(BEES * left)));
      cl.pts.visible = true;
    });
  }
}
