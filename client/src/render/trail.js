// A short motion smear behind a swinging weapon: a ribbon between the blade's tip and base over the
// last few frames, fading out and narrowing to a point where it's oldest, so it reads as the crescent of a cut.
// Cheap: one small mesh, rewritten in place.
import * as THREE from 'three';

export class SwingTrail {
  constructor(scene, n = 12, color = '#fff4dc') {
    this.n = n;
    this.pts = [];
    const pos = new Float32Array(n * 2 * 3), col = new Float32Array(n * 2 * 4);
    const idx = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.setIndex(idx);
    this.color = new THREE.Color(color);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
  }

  push(tip, base, now) {
    const last = this.pts[this.pts.length - 1];
    if (last && last.tip.distanceToSquared(tip) < 1e-5) return;
    this.pts.push({ tip: tip.clone(), base: base.clone(), t: now });
    if (this.pts.length > this.n) this.pts.shift();
  }

  // peak: how solid it is at its newest, by the blade.
  update(now, life = 0.11, peak = 0.8) {
    this.pts = this.pts.filter((p) => now - p.t < life);
    const m = this.pts.length;
    this.mesh.visible = m >= 2;
    if (m < 2) return;
    const pos = this.mesh.geometry.getAttribute('position'), col = this.mesh.geometry.getAttribute('color');
    const c = this.color;
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[Math.min(i, m - 1)];
      const age = 1 - (now - p.t) / life;
      const a = i < m ? age * (0.15 + 0.85 * (i / (m - 1))) * peak : 0, k = (1 - age) * 0.75;
      pos.setXYZ(i * 2, p.tip.x, p.tip.y, p.tip.z);
      pos.setXYZ(i * 2 + 1, p.base.x + (p.tip.x - p.base.x) * k, p.base.y + (p.tip.y - p.base.y) * k, p.base.z + (p.tip.z - p.base.z) * k);
      col.setXYZW(i * 2, c.r, c.g, c.b, a);
      col.setXYZW(i * 2 + 1, c.r, c.g, c.b, a * 0.05);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
  }

  clear() { this.pts.length = 0; this.mesh.visible = false; }
}
