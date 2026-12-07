// Walking grid for bots. Trees and rocks block for good; breakable pieces are passable at a cost,
// so a bot whose best route runs through a wall walks up to it and smashes a way in.
import { STEP } from '../shared/species.js';

const CELL = 1, HALF = 72, N = HALF * 2 / CELL + 1;

// Everything about a map that never changes is worked out once and shared by every match on it.
const fixedByMap = new Map();
function fixedFor(world) {
  const key = world.map.id || 'pinehold';
  if (fixedByMap.has(key)) return fixedByMap.get(key);
  const groundHeight = world.ground;
  const cx = (i) => (i % N) * CELL - HALF + CELL / 2, cz = (i) => Math.floor(i / N) * CELL - HALF + CELL / 2;
  const solid = new Uint8Array(N * N), cellPieces = new Array(N * N);
  // Steepness of each cell: steep banks are slow to climb, so routes prefer the ramp.
  const steep = new Float32Array(N * N);
  const near = [];
  for (let i = 0; i < N * N; i++) {
    const x = cx(i), z = cz(i);
    // (Only trees and rocks near the cell can touch it: the world's own grid of them says which.)
    for (const ci of world.circlesIn(x - 0.45, z - 0.45, x + 0.45, z + 0.45, near)) { const c = world.circles[ci]; if (Math.hypot(c.x - x, c.z - z) < c.r + 0.45) { solid[i] = 1; break; } }
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 1) solid[i] = 1;
    // Deep water (bridges are opened up again below).
    if (world.deep(x, z) || world.deep(x + 0.45, z) || world.deep(x - 0.45, z) || world.deep(x, z + 0.45) || world.deep(x, z - 0.45)) solid[i] = 1;
    const gx = groundHeight(x + 0.5, z) - groundHeight(x - 0.5, z), gz = groundHeight(x, z + 0.5) - groundHeight(x, z - 0.5);
    steep[i] = Math.max(0, Math.hypot(gx, gz) - 0.18) * 4;
  }
  // A bridge's deck is a way across the water: open down its middle (not right to its edges, where the rails are).
  world.pieces.forEach((p) => {
    if (!p.floor) return;
    const ix0 = Math.ceil((p.x - p.sx / 2 + 0.55 + HALF) / CELL - 0.5), ix1 = Math.floor((p.x + p.sx / 2 - 0.55 + HALF) / CELL - 0.5);
    const iz0 = Math.ceil((p.z - p.sz / 2 + 0.3 + HALF) / CELL - 0.5), iz1 = Math.floor((p.z + p.sz / 2 - 0.3 + HALF) / CELL - 0.5);
    for (let x = ix0; x <= ix1; x++) for (let z = iz0; z <= iz1; z++) if (x >= 0 && z >= 0 && x < N && z < N) solid[z * N + x] = 0;
  });
  world.pieces.forEach((p, id) => {
    if (p.floor || p.under || p.slot) return; // (a footing under a bridge's deck is walked over; barricades come and go)
    const gy = groundHeight(p.x, p.z);
    // Only pieces you can neither walk over nor under get in the way.
    if (p.y + p.sy <= gy + STEP + 0.05) return;
    if (p.y >= gy + 1.6) return;
    const pad = 0.4;
    // Rock and the like can't be broken: no way through at all.
    if (p.fixed) {
      for (let x = Math.floor((p.x - p.sx / 2 - pad + HALF) / CELL); x <= Math.floor((p.x + p.sx / 2 + pad + HALF) / CELL); x++)
        for (let z = Math.floor((p.z - p.sz / 2 - pad + HALF) / CELL); z <= Math.floor((p.z + p.sz / 2 + pad + HALF) / CELL); z++)
          if (x >= 0 && z >= 0 && x < N && z < N) solid[z * N + x] = 1;
      return;
    }
    for (let x = Math.floor((p.x - p.sx / 2 - pad + HALF) / CELL); x <= Math.floor((p.x + p.sx / 2 + pad + HALF) / CELL); x++)
      for (let z = Math.floor((p.z - p.sz / 2 - pad + HALF) / CELL); z <= Math.floor((p.z + p.sz / 2 + pad + HALF) / CELL); z++) {
        if (x < 0 || z < 0 || x >= N || z >= N) continue;
        const i = z * N + x;
        (cellPieces[i] || (cellPieces[i] = [])).push(id);
      }
  });
  const out = { solid, cellPieces, steep };
  fixedByMap.set(key, out);
  return out;
}

// Working space for a search, shared by every match (searches run one at a time, start to finish).
const scratch = {
  g: new Float32Array(N * N), from: new Int32Array(N * N), seen: new Uint32Array(N * N),
  done: new Uint32Array(N * N),  // cells already settled in this search
  cs: new Uint32Array(N * N),    // each cell's cost is worked out once per search
  cc: new Float32Array(N * N),
  heap: new Int32Array(N * N * 4), hf: new Float32Array(N * N * 4),
};
let stamp = 0;

export class Nav {
  constructor(world) {
    this.world = world;
    this.N = N;
    Object.assign(this, fixedFor(world));
    Object.assign(this, scratch);
    this.extra = new Map(); // this match's barricades: cell -> section ids standing in it
    this.barTeam = new Map(); // section id -> the side whose barricade it is (they can't break it, so they go round)
  }
  // A barricade going up (ids, built by `team`) or coming down (the same ids, gone = true): the cells round each section.
  barricade(ids, gone = false, team = -1) {
    const pad = 0.4;
    for (const id of ids) {
      if (gone) this.barTeam.delete(id); else this.barTeam.set(id, team);
      const p = this.world.pieces[id];
      for (let x = Math.floor((p.x - p.sx / 2 - pad + HALF) / CELL); x <= Math.floor((p.x + p.sx / 2 + pad + HALF) / CELL); x++)
        for (let z = Math.floor((p.z - p.sz / 2 - pad + HALF) / CELL); z <= Math.floor((p.z + p.sz / 2 + pad + HALF) / CELL); z++) {
          if (x < 0 || z < 0 || x >= N || z >= N) continue;
          const i = z * N + x, a = this.extra.get(i);
          if (gone) { if (a) { const j = a.indexOf(id); if (j >= 0) a.splice(j, 1); if (!a.length) this.extra.delete(i); } }
          else if (!a) this.extra.set(i, [id]); else if (!a.includes(id)) a.push(id);
        }
    }
  }
  cx(i) { return (i % N) * CELL - HALF + CELL / 2; }
  cz(i) { return Math.floor(i / N) * CELL - HALF + CELL / 2; }
  idx(x, z) {
    const gx = Math.floor((x + HALF) / CELL), gz = Math.floor((z + HALF) / CELL);
    if (gx < 0 || gz < 0 || gx >= N || gz >= N) return -1;
    return gz * N + gx;
  }
  // Alive pieces standing in this cell.
  // (team: whose route it is; their own side's barricades aren't theirs to break.)
  blockers(i, team = -2) {
    const a = this.cellPieces[i], e = this.extra.size ? this.extra.get(i) : null;
    if (!a && !e) return null;
    let out = null;
    if (a) for (const id of a) if (this.world.alive[id]) (out || (out = [])).push(id);
    if (e) for (const id of e) if (this.world.alive[id] && this.barTeam.get(id) !== team) (out || (out = [])).push(id);
    return out;
  }
  cost(i, wreck, team = -2) {
    if (this.solid[i]) return Infinity;
    const a = this.cellPieces[i], e = this.extra.size ? this.extra.get(i) : null;
    let hp = -1;
    if (a) for (let k = 0; k < a.length; k++) if (this.world.alive[a[k]]) hp = Math.max(0, hp) + this.world.hp[a[k]];
    // (A barricade's sections share one pool, so one cell counts it once. Their own side's is a wall to them.)
    if (e) { let m = 0; for (let k = 0; k < e.length; k++) if (this.world.alive[e[k]]) { if (this.barTeam.get(e[k]) === team) return Infinity; m = Math.max(m, this.world.hp[e[k]]); } if (m > 0) hp = Math.max(0, hp) + m; }
    return hp < 0 ? 1 + this.steep[i] : 3 + (hp / 45) * wreck;
  }

  // A* from (sx,sz) to (tx,tz). `wreck` scales how much the bot minds smashing through (1 = keen).
  // Returns a list of cell indexes, or null.
  path(sx, sz, tx, tz, wreck = 1, maxNodes = 9000, team = -2) {
    let s = this.idx(sx, sz), t = this.idx(tx, tz);
    if (s < 0 || t < 0) return null;
    if (this.solid[t]) t = this.nearestOpen(t);
    if (t < 0) return null;
    // A goal right by their own side's barricade (where foes stand to hack at it): the nearest spot they can reach.
    if (this.extra.size && this.cost(t, wreck, team) === Infinity) t = this.nearestFree(t, wreck, team);
    if (t < 0) return null;
    const st = ++stamp;
    const g = this.g, from = this.from, seen = this.seen;
    const heap = this.heap, hf = this.hf, done = this.done, cs = this.cs, cc = this.cc, cap = heap.length;
    const costOf = (i) => { if (cs[i] !== st) { cs[i] = st; cc[i] = this.cost(i, wreck, team); } return cc[i]; };
    let hn = 0;
    const tx0 = t % N, tz0 = Math.floor(t / N);
    const h = (i) => { const dx = Math.abs((i % N) - tx0), dz = Math.abs(Math.floor(i / N) - tz0); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    const push = (i, f) => {
      if (hn >= cap) return;
      let k = hn++;
      while (k > 0) { const pk = (k - 1) >> 1; if (hf[pk] <= f) break; heap[k] = heap[pk]; hf[k] = hf[pk]; k = pk; }
      heap[k] = i; hf[k] = f;
    };
    const pop = () => {
      const top = heap[0]; hn--;
      const v = heap[hn], f = hf[hn];
      let k = 0;
      for (;;) { let m = k * 2 + 1; if (m >= hn) break; if (m + 1 < hn && hf[m + 1] < hf[m]) m++; if (hf[m] >= f) break; heap[k] = heap[m]; hf[k] = hf[m]; k = m; }
      heap[k] = v; hf[k] = f;
      return top;
    };
    seen[s] = st; g[s] = 0; from[s] = -1; push(s, h(s));
    let n = 0;
    const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1];
    while (hn > 0 && n < maxNodes) {
      const i = pop();
      if (done[i] === st) continue; // an older, dearer entry for a settled cell
      done[i] = st; n++;
      if (i === t) break;
      const ix = i % N, iz = Math.floor(i / N);
      for (let d = 0; d < 8; d++) {
        const nx = ix + DX[d], nz = iz + DZ[d];
        if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue;
        const j = nz * N + nx;
        if (done[j] === st) continue;
        const c = costOf(j);
        if (c === Infinity) continue;
        if (d >= 4 && (costOf(iz * N + nx) > 2 || costOf(nz * N + ix) > 2)) continue; // no corner cutting
        const ng = g[i] + c * (d >= 4 ? 1.414 : 1);
        if (seen[j] !== st || ng < g[j]) { seen[j] = st; g[j] = ng; from[j] = i; push(j, ng + h(j)); }
      }
    }
    if (seen[t] !== st) return null;
    const out = [];
    for (let i = t; i !== -1; i = from[i]) out.push(i);
    out.reverse();
    return out;
  }

  nearestFree(i, wreck, team) {
    const ix = i % N, iz = Math.floor(i / N);
    for (let r = 1; r < 6; r++)
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const x = ix + dx, z = iz + dz;
        if (x < 0 || z < 0 || x >= N || z >= N || Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (this.cost(z * N + x, wreck, team) < Infinity) return z * N + x;
      }
    return -1;
  }

  nearestOpen(i) {
    const ix = i % N, iz = Math.floor(i / N);
    for (let r = 1; r < 6; r++)
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        const x = ix + dx, z = iz + dz;
        if (x < 0 || z < 0 || x >= N || z >= N) continue;
        if (!this.solid[z * N + x]) return z * N + x;
      }
    return -1;
  }
}
