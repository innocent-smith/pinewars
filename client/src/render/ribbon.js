// The ring of ribbons round the attackers' camp: sticks with two ribbons strung between them, marking where
// attackers are held until the battle starts. They pull taut and tremble through the last seconds, then snap
// in a wave from the front and whip back to hang in tatters from the sticks.
import * as THREE from 'three';
import { groundHeight } from '../../../shared/terrain.js';
import { painted, trs, outlinedInstanced } from '../art/toon.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TEAMS, MAT, lighten, darken } from '../art/palette.js';

const N = 30, SEG = 12, H = [1.08, 0.62], W = 0.11, SNAP_SPREAD = 0.3;

export class CampRibbons {
  constructor(scene, pen, mat) {
    this.pen = pen;
    this.state = 'up'; this.t = 0; this.tense = 0; this.team = 0; this.drawnTeam = -1;
    // ---- sticks: a little crooked, driven into the ground, a knot where each ribbon is tied ----
    const geo = mergeGeometries([
      painted(new THREE.CylinderGeometry(0.035, 0.05, 1.55, 6), MAT.wood, trs(0, 0.55, 0)),
      painted(new THREE.ConeGeometry(0.036, 0.1, 6), '#dcb07a', trs(0, 1.37, 0)),
      painted(new THREE.CylinderGeometry(0.062, 0.062, 0.06, 6), '#f1e3c0', trs(0, H[0], 0)),
      painted(new THREE.CylinderGeometry(0.064, 0.064, 0.06, 6), '#f1e3c0', trs(0, H[1], 0)),
    ]);
    const sticks = outlinedInstanced(geo, mat, N, 0.0022);
    this.at = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, h = Math.sin(i * 12.9898) * 43758.5453, r = h - Math.floor(h);
      const x = pen.x + Math.sin(a) * pen.r, z = pen.z + (pen.face ?? -1) * Math.cos(a) * pen.r, y = groundHeight(x, z);
      const tx = (r - 0.5) * 0.14, tz = (((r * 7) % 1) - 0.5) * 0.14;
      sticks.mesh.setMatrixAt(i, trs(x, y, z, tx, r * 6, tz));
      this.at.push({ x, y, z, tx, tz, front: Math.min(i, N - i) });
    }
    sticks.mesh.instanceMatrix.needsUpdate = true;
    scene.add(sticks.mesh, sticks.line);
    // ---- ribbons: each span is two halves (one tied to each stick), so it can part in the middle ----
    const verts = N * 2 * (SEG + 2) * 2; // spans x strands x (two halves of SEG/2+1 points) x two edges
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(verts * 3); this.col = new Float32Array(verts * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const idx = []; const half = SEG / 2 + 1; let v = 0;
    for (let s = 0; s < N * 2; s++) for (let h = 0; h < 2; h++) { for (let k = 0; k < half - 1; k++) { const b = v + k * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } v += half * 2; }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.geo = g; this.shade = new THREE.Color();
    this.paint(0); this.shape(0, 0);
  }

  paint(team) {
    this.drawnTeam = team;
    const T = TEAMS[team], cols = [[T.main, T.dark], ['#f3e6c6', '#d9c69a']];
    const half = SEG / 2 + 1, c = new THREE.Color(); let v = 0;
    for (let i = 0; i < N; i++) for (let s = 0; s < 2; s++) for (let h = 0; h < 2; h++) for (let k = 0; k < half; k++) for (let e = 0; e < 2; e++) {
      // Broad bands along the ribbon, like barber's tape, and a darker lower edge.
      const u = h === 0 ? k / SEG : 1 - k / SEG, band = Math.floor(u * 6 + i) % 2;
      c.set(s === 0 ? (band ? cols[0][0] : lighten(cols[0][0], 0.12)) : (band ? cols[1][0] : cols[1][1]));
      if (e === 1) c.set(darken('#' + c.getHexString(), 0.14));
      this.col.set([c.r, c.g, c.b], v * 3); v++;
    }
    this.geo.attributes.color.needsUpdate = true;
  }

  // A fresh round: strung up again, in the attackers' colours. Already under way: hanging in tatters.
  reset(team, down = false) { this.team = team; this.state = down ? 'down' : 'up'; this.t = down ? 60 : 0; this.tense = 0; this.shape(0, 0); }

  snap() { if (this.state !== 'up') return false; this.state = 'down'; this.t = 0; return true; }

  shape(time, gust) {
    if (this.drawnTeam !== this.team) this.paint(this.team);
    const half = SEG / 2 + 1, P = this.pos; let v = 0;
    const put = (x, y, z, up) => { P[v * 3] = x; P[v * 3 + 1] = y + up; P[v * 3 + 2] = z; v++; };
    for (let i = 0; i < N; i++) {
      const a = this.at[i], b = this.at[(i + 1) % N];
      for (let s = 0; s < 2; s++) {
        const h = H[s], ph = i * 1.7 + s * 2.3;
        const ax = a.x + a.tz * -h, ay = a.y + h, az = a.z + a.tx * h, bx = b.x + b.tz * -h, by = b.y + h, bz = b.z + b.tx * h;
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), nx = -dz / L, nz = dx / L;
        // Seconds since this span parted (negative: still whole).
        const t = this.state === 'down' ? this.t - (a.front / (N / 2)) * SNAP_SPREAD - s * 0.04 : -1;
        for (let hh = 0; hh < 2; hh++) for (let k = 0; k < half; k++) {
          const w = (k / SEG) * 2; // 0 at the stick .. 1 at the middle of the span
          const u = hh === 0 ? k / SEG : 1 - k / SEG;
          if (t < 0) {
            const tight = this.tense, sag = (0.2 - 0.17 * tight) * 4 * u * (1 - u);
            const fl = Math.sin(time * (2.6 + gust) + u * 7 + ph) * (0.05 + gust * 0.07) * (1 - tight * 0.75) * Math.sin(u * Math.PI) + (tight > 0 ? Math.sin(time * 47 + ph) * 0.012 * tight * Math.sin(u * Math.PI) : 0);
            const x = ax + dx * u + nx * fl, z = az + dz * u + nz * fl, y = ay + (by - ay) * u - sag + Math.sin(time * 1.9 + u * 5 + ph) * 0.012 * (1 + gust);
            // Twists a little along its length, so it reads as cloth.
            const tw = Math.sin(u * 6.3 + ph) * 0.5;
            put(x + nx * W * 0.5 * tw, y, z + nz * W * 0.5 * tw, W * 0.5); put(x - nx * W * 0.5 * tw, y, z - nz * W * 0.5 * tw, -W * 0.5);
          } else {
            // Parted: each half whips back past its stick, then falls and hangs, stirring in the wind.
            const sg = hh === 0 ? 1 : -1, ox = hh === 0 ? ax : bx, oy = hh === 0 ? ay : by, oz = hh === 0 ? az : bz, len = (L / 2) * w;
            const q = Math.min(1, t / 0.34), ang = (Math.PI / 2) * (1 - (1 - q) * (1 - q)) + 0.75 * Math.sin(Math.min(Math.PI, t * 7)) * Math.exp(-t * 1.6) + Math.sin(time * 1.8 + ph) * 0.07 * (1 + gust * 2) * Math.min(1, t);
            const wave = Math.sin(w * 9 - t * 22) * 0.2 * w * Math.exp(-t * 3.2), curl = 0.12 * w * w * Math.sin(ph * 3);
            const along = len * Math.cos(ang) * sg, down = len * Math.sin(ang);
            const x = ox + (dx / L) * along + nx * (wave + curl), z = oz + (dz / L) * along + nz * (wave + curl);
            let y = oy - down; const g = hh === 0 ? a.y + (b.y - a.y) * u + 0.03 : b.y + (a.y - b.y) * (1 - u) + 0.03; if (y < g) y = g; // the camp is nearly flat
            const e = W * 0.5, flat = y <= g + 0.001 ? 0.2 : 1;
            put(x + nx * e * (1 - flat), y, z + nz * e * (1 - flat), e * flat * 0.6); put(x + (dx / L) * e * 0.9 * flat, y, z + (dz / L) * e * 0.9 * flat, -e * flat * 0.6);
          }
        }
      }
    }
    this.geo.attributes.position.needsUpdate = true;
  }

  // prepLeft: seconds until the battle starts (null once it has). cam: only worth moving when someone's near.
  update(dt, time, gust, prepLeft, cam, light) {
    this.t += dt;
    this.mesh.material.color.copy(light);
    const want = this.state === 'up' && prepLeft != null ? Math.max(0, Math.min(1, (3.2 - prepLeft) / 3)) : 0;
    this.tense += (want - this.tense) * Math.min(1, dt * 6);
    const d = Math.hypot(cam.x - this.pen.x, cam.z - this.pen.z);
    if (d > 75 && !(this.state === 'down' && this.t < 3)) return;
    // Hanging still and far off, they only need a nudge now and then.
    if (this.state === 'down' && this.t > 3 && (d > 35 || (this._n = (this._n || 0) + 1) % 2)) return;
    this.shape(time, gust);
  }
}
