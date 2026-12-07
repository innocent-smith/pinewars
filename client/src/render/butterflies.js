// A few butterflies over the grass on a fair day: they flit about a spot for a while, then off to another. Each is two
// wings (one instance apiece) hinged along the body. They keep near the viewer, so there are never many to draw.
import * as THREE from 'three';
import { groundHeight, FORT } from '../../../shared/terrain.js';

const HUES = ['#f6f0dc', '#f2c94c', '#e8843c', '#f6f0dc', '#8fb4dd'];
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export class Butterflies {
  constructor(scene, n = 14) {
    // One wing, hinged on its inner edge, with a little outline to it.
    const rim = [[0, -0.02], [0.035, -0.09], [0.085, -0.1], [0.105, -0.06], [0.09, -0.025], [0.13, 0.015], [0.145, 0.065], [0.11, 0.115], [0.06, 0.115], [0.02, 0.07], [0, 0.03]];
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(rim.flatMap(([x, z]) => [x, 0, -z]), 3)); geo.setIndex(rim.slice(2).flatMap((_, i) => [0, i + 1, i + 2])); // flat, x out from the body, -z ahead
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: true }), n * 2);
    this.mesh.frustumCulled = false; this.mesh.visible = false;
    const c = new THREE.Color();
    this.list = Array.from({ length: n }, (_, i) => { c.set(HUES[i % HUES.length]); this.mesh.setColorAt(i * 2, c); this.mesh.setColorAt(i * 2 + 1, c); return { x: 0, y: -99, z: 0, hx: 0, hz: 0, yaw: 0, t: Math.random() * 9, next: 0, sp: 0.8 + Math.random() * 0.6, ph: Math.random() * 6 }; });
    scene.add(this.mesh);
    this.o = new THREE.Object3D(); this.o.rotation.order = 'YXZ'; this.w = new THREE.Object3D(); this.o.add(this.w);
  }

  // near: [x, z, …] for everyone on the ground close by; a butterfly makes off from anyone who comes within reach.
  update(dt, t, cam, on, near = []) {
    this.mesh.visible = on;
    if (!on) return;
    const { o, w } = this, floor = this.floor || groundHeight, fort = this.fort !== false;
    this.list.forEach((b, i) => {
      b.t += dt;
      const far = Math.hypot(b.x - cam.x, b.z - cam.z);
      if (b.y < -50 || far > 24) { // somewhere on the grass not far off
        const a = Math.random() * Math.PI * 2, d = 6 + Math.random() * 14, x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d;
        if (Math.abs(x) > 70 || Math.abs(z) > 80 || (fort && x > FORT.x0 - 1 && x < FORT.x1 + 1 && z > FORT.z0 - 1 && z < FORT.z1 + 1)) { b.y = -99; this.mesh.setMatrixAt(i * 2, ZERO); this.mesh.setMatrixAt(i * 2 + 1, ZERO); return; }
        b.x = b.hx = x; b.z = b.hz = z; b.y = floor(x, z) + 0.6; b.next = b.t + 2;
      }
      if (b.t > b.next) { const a = Math.random() * 6.28, d = 0.6 + Math.random() * 2.6; b.hx += Math.cos(a) * d; b.hz += Math.sin(a) * d; b.next = b.t + 1 + Math.random() * 3; }
      if (far < 26 && !(b.rush > b.t)) for (let k = 0; k < near.length && k < 10; k++) {
        const ax = b.x - near[k][0], az = b.z - near[k][1], ad = Math.hypot(ax, az);
        if (ad < 1.7) { const a = Math.atan2(az, ax) + (Math.random() - 0.5) * 1.2, d = 3 + Math.random() * 2.5; b.hx = b.x + Math.cos(a) * d; b.hz = b.z + Math.sin(a) * d; b.rush = b.t + 1.3; b.next = b.t + 2.5; break; }
      }
      const rush = b.rush > b.t ? 2.6 : 1;
      // Fluttering toward it, never straight.
      const dx = b.hx - b.x + Math.sin(b.t * 2.3 + b.ph) * 0.5, dz = b.hz - b.z + Math.cos(b.t * 1.9 + b.ph) * 0.5, want = Math.atan2(-dx, -dz);
      b.yaw += Math.atan2(Math.sin(want - b.yaw), Math.cos(want - b.yaw)) * Math.min(1, dt * 4);
      b.x -= Math.sin(b.yaw) * b.sp * rush * dt; b.z -= Math.cos(b.yaw) * b.sp * rush * dt;
      const wantY = floor(b.x, b.z) + 0.55 + (rush > 1 ? 0.7 : 0) + Math.sin(b.t * 0.9 + b.ph) * 0.3 + Math.sin(b.t * 5.1 + b.ph) * 0.09;
      b.y += (wantY - b.y) * Math.min(1, dt * 3);
      const glide = rush === 1 && Math.sin(b.t * 1.3 + b.ph * 2) > 0.75, flap = glide ? 0.5 : 0.15 + 0.95 * (0.5 + 0.5 * Math.sin(b.t * 24 + b.ph));
      o.position.set(b.x, b.y, b.z); o.rotation.set(0.25, b.yaw, Math.sin(b.t * 3 + b.ph) * 0.2);
      for (const sg of [1, -1]) { w.rotation.set(0, 0, sg * flap); w.scale.set(sg * 0.72, 0.72, 0.72); o.updateMatrixWorld(true); this.mesh.setMatrixAt(i * 2 + (sg > 0 ? 0 : 1), w.matrixWorld); }
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
