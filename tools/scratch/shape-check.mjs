// Builds every piece shape at the sizes the maps use and prints its triangle count and bounds (a quick sanity check).
import * as THREE from 'three';
import { shapeFor, stumpShape } from '../../client/src/render/piece-shapes.js';
import { mapFor } from '../../shared/maps.js';
const seen = new Map();
for (const id of ['pinehold', 'brackenford']) for (const p of mapFor(id).pieces) { if (p.hide) continue; const k = `${p.k}|${p.sx.toFixed(1)}|${p.sy.toFixed(1)}|${p.sz.toFixed(1)}`; if (!seen.has(k)) seen.set(k, { p, n: 0 }); seen.get(k).n++; }
let total = 0;
for (const [k, { p, n }] of [...seen].sort()) {
  let s; try { s = shapeFor(p.k, p.sx, p.sy, p.sz, +process.env.V || 0); } catch (e) { console.log(k, 'ERROR', e.stack.split('\n').slice(0, 3).join(' ')); continue; }
  if (!s) { console.log(k.padEnd(28), 'x' + n, '(old shape)'); continue; }
  s.geo.computeBoundingBox(); const b = s.geo.boundingBox, t = s.geo.getAttribute('position').count / 3, tl = s.lined.getAttribute('position').count / 3;
  total += (t + tl) * n;
  console.log(k.padEnd(28), ('x' + n).padEnd(5), String(t).padStart(5), 'tris', String(tl).padStart(5), 'inked', [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((v) => v.toFixed(2)).join(' '), s.geo.getAttribute('normal') ? '' : 'NO NORMALS');
}
console.log('stump', stumpShape().getAttribute('position').count / 3, '| total tris if all on screen', total);
