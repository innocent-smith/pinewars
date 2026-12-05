// A creature as one skinned mesh: shapes are added in the standing pose, each tied to a bone (or blended
// between several), and drawn in two calls (the creature and its ink outline) however many parts it has.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonMaterial, outlineMaterial, painted } from './toon.js';

let rigMat = null;
const mat = () => rigMat || (rigMat = toonMaterial({ vertexColors: true, skin: true }));
const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3();
export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Rig {
  constructor() { this.bones = []; this.index = new Map(); this.lined = []; this.bare = []; this.occ = []; }

  // Every bone stands upright in the standing pose, at `pos` in the creature's own space.
  bone(name, pos, parent = null) { this.index.set(name, this.bones.length); this.bones.push({ name, pos: pos.clone(), parent }); return this; }
  posOf(name) { return this.bones[this.index.get(name)].pos; }

  // skin: a bone's name, or (point) => [[bone, weight], ...] (up to four).
  tie(geo, skin) {
    const p = geo.getAttribute('position'), n = p.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const list = typeof skin === 'string' ? [[skin, 1]] : skin(_p.fromBufferAttribute(p, i)).filter((w) => w[1] > 0.001);
      const sum = list.reduce((a, w) => a + w[1], 0) || 1;
      list.slice(0, 4).forEach(([b, w], j) => {
        const k = this.index.get(b);
        if (k === undefined) throw new Error('no bone ' + b);
        si[i * 4 + j] = k; sw[i * 4 + j] = w / sum;
      });
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    return geo;
  }

  add(geo, color, m, skin, bare = false) { return this.addPainted(painted(geo, color, m), skin, bare); }
  addPainted(geo, skin, bare = false) {
    if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
    (bare ? this.bare : this.lined).push(this.tie(geo, skin));
    return this;
  }

  // Something that adds to one bone with everything placed relative to it (a weapon in a paw).
  on(name, at = this.posOf(name)) {
    const shift = new THREE.Matrix4().makeTranslation(at.x, at.y, at.z), rig = this;
    return {
      add(geo, color, m, bare = false) { rig.add(geo, color, m ? shift.clone().multiply(m) : shift, name, bare); return this; },
      addPainted(geo, bare = false) { rig.addPainted(geo.applyMatrix4(shift), name, bare); return this; },
    };
  }

  // Big round shapes that keep the light off whatever is tucked in against them.
  shadeFrom(x, y, z, r, k = 0.5) { this.occ.push([x, y, z, r, k]); return this; }

  build(height) {
    const all = [...this.lined, ...this.bare];
    const geometry = mergeGeometries(all, false);
    // Soft painted shading: darker where parts press together and toward the ground.
    const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), c = geometry.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      _p.fromBufferAttribute(p, i); _n.fromBufferAttribute(n, i);
      let k = 1;
      for (const [x, y, z, r, s] of this.occ) {
        _d.set(x, y, z).sub(_p);
        const l = _d.length();
        if (l < r * 0.97) continue;
        const f = Math.max(0, _d.dot(_n) / l) * Math.min(1, (r / l) ** 2);
        k *= 1 - s * f;
      }
      k *= 0.88 + 0.15 * smooth(0, height * 0.75, _p.y) + 0.03 * _n.y;
      c.setXYZ(i, c.getX(i) * k, c.getY(i) * k * (0.985 + 0.015 * k), c.getZ(i) * k * (0.97 + 0.03 * k));
    }
    const outline = mergeGeometries(this.lined.map((g) => {
      const o = new THREE.BufferGeometry();
      for (const a of ['position', 'skinIndex', 'skinWeight']) o.setAttribute(a, g.getAttribute(a).clone());
      if (g.index) o.setIndex(g.index.clone());
      const m = mergeVertices(o, 1e-3);
      m.computeVertexNormals();
      return m;
    }), false);
    const inverses = this.bones.map((b) => new THREE.Matrix4().makeTranslation(-b.pos.x, -b.pos.y, -b.pos.z));
    return { geometry, outline, bones: this.bones, index: this.index, inverses };
  }
}

// A fresh one, sharing shapes and materials with its template.
export function makeRigged(tpl, lineWidth = 0.0026) {
  const root = new THREE.Group(), by = {}, bones = [], meshes = [];
  for (const b of tpl.bones) {
    const o = new THREE.Bone();
    o.name = b.name; o.userData.bind = b.pos;
    const par = b.parent ? by[b.parent] : null;
    o.position.copy(b.pos);
    if (par) o.position.sub(par.userData.bind);
    o.userData.home = o.position.clone();
    (par || root).add(o);
    by[b.name] = o; bones.push(o);
  }
  const skeleton = new THREE.Skeleton(bones, tpl.inverses);
  const sphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 2.1);
  for (const [g, m] of [[tpl.geometry, mat()], [tpl.outline, outlineMaterial(lineWidth)]]) {
    const mesh = new THREE.SkinnedMesh(g, m);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.boundingSphere = sphere;
    root.add(mesh); meshes.push(mesh);
  }
  return { root, bones: by, skeleton, meshes };
}
