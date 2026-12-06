// Collision world: terrain height function + breakable boxes + tree trunks and rocks (circles).
// Bodies are upright cylinders. Used identically by the server and for client prediction.
import { pineholdGround, makeGrade } from './terrain.js';
import { STEP, MEND, CHARGE, BAR, BODY_H } from './species.js';

const CELL = 4;

export class World {
  constructor(map) {
    this.map = map;
    // This map's own ground (rooms on different maps run side by side on the server).
    this.ground = map.ground || pineholdGround;
    this.grade = map.grade || makeGrade(this.ground);
    // A river nobody can wade: { level } (the water's surface), or null.
    this.water = map.water || null;
    // Barricade sections move about, so each World has its own copies of those (rooms share the rest).
    this.pieces = map.pieces.map((p) => (p.slot ? { ...p } : p));
    this.slot0 = map.slot0 ?? this.pieces.length;
    this.alive = new Uint8Array(this.pieces.length).fill(1);
    this.hp = new Float32Array(this.pieces.length);
    this.pieces.forEach((p, i) => { this.hp[i] = p.hp; if (p.slot) this.alive[i] = 0; });
    this.grid = new Map();
    this.circles = [];
    for (const t of map.trees) this.circles.push({ x: t.x, z: t.z, r: t.r, y0: t.y - 1, y1: t.y + 12 });
    for (const r of map.rocks) this.circles.push({ x: r.x, z: r.z, r: r.r, y0: r.y - 1, y1: r.y + r.h });
    this.cgrid = new Map();
    this.circles.forEach((c, i) => this._insert(this.cgrid, c.x - c.r, c.z - c.r, c.x + c.r, c.z + c.r, i));
    this.pieces.forEach((p, i) => { if (!p.slot) this._insert(this.grid, p.x - p.sx / 2, p.z - p.sz / 2, p.x + p.sx / 2, p.z + p.sz / 2, i); });
    this.placed = new Uint8Array(this.pieces.length); // a barricade section that's in the grid where it stands
    this.stamp = new Uint32Array(this.pieces.length);
    this.stampN = 1;
    this.dependents = this.pieces.map(() => []);
    this.pieces.forEach((p) => p.sup.forEach((s) => this.dependents[s].push(p.id)));
  }

  _insert(grid, x0, z0, x1, z1, i) {
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = cx * 4096 + cz;
        let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(i);
      }
  }

  _remove(grid, x0, z0, x1, z1, i) {
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const a = grid.get(cx * 4096 + cz), j = a ? a.indexOf(i) : -1;
        if (j >= 0) a.splice(j, 1);
      }
  }

  // ---- barricades ----
  // The sections of barricade b (piece ids).
  barIds(b) { const out = []; for (let k = 0; k < BAR.segs; k++) out.push(this.slot0 + b * BAR.segs + k); return out; }
  // The other sections of the barricade a section belongs to (itself included), or just [id] for any other piece.
  siblings(id) { const p = this.pieces[id]; return p && p.slot ? this.barIds(p.bar) : [id]; }
  // Where a beaver standing here, facing this way, would put a barricade: per section { x, y, z, ry } or null where
  // one can't stand (in a wall, a tree or deep water, beyond a wall, or off a ledge). null if too few can.
  barSpot(p) {
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = -fz, rz = fx; // ahead, and to the right
    const feet = p.onGround ? p.y : this.groundAt(p.x, p.z, p.r, p.y + 0.1);
    const out = [], tmp = [], ctmp = [], half = (BAR.segs - 1) / 2;
    let n = 0;
    for (let k = 0; k < BAR.segs; k++) {
      const o = k - half, end = Math.abs(o) >= half && half > 0 ? Math.sign(o) : 0;
      // Straight across in the middle; the end sections turned back toward the beaver, like a bracket.
      let along = o * BAR.len, back = 0;
      if (end) { const a = BAR.wing; along = Math.sign(o) * ((half - 0.5) * BAR.len + Math.cos(a) * BAR.len / 2); back = Math.sin(a) * BAR.len / 2; }
      const x = p.x + fx * (BAR.dist - back) + rx * along, z = p.z + fz * (BAR.dist - back) + rz * along;
      const ry = p.yaw - end * BAR.wing;
      out.push(null);
      if (this.deep(x, z)) continue;
      const g = this.groundAt(x, z, 0.2, feet + 0.6, tmp);
      if (Math.abs(g - feet) > BAR.rise) continue;
      // Not through a wall: the beaver must be able to reach where it goes.
      const dx = x - p.x, dz = z - p.z, dy = g + 0.8 - (feet + 1.0), l = Math.hypot(dx, dy, dz);
      if (this.raycast(p.x, feet + 1.0, p.z, dx / l, dy / l, dz / l, l, { noTrees: true })) continue;
      const box = barBox(x, g - 0.08, z, ry);
      // Not inside anything standing (a section that would be is left out: whatever's there fills the gap).
      let clear = true;
      this.boxesIn(box.x - box.sx / 2, box.z - box.sz / 2, box.x + box.sx / 2, box.z + box.sz / 2, tmp);
      for (const i of tmp) {
        const q = this.pieces[i];
        if (q.y + q.sy <= g + STEP || q.y >= g + BODY_H) continue;
        if (Math.max(q.x - q.sx / 2, box.x - box.sx / 2) < Math.min(q.x + q.sx / 2, box.x + box.sx / 2) - 0.05 && Math.max(q.z - q.sz / 2, box.z - box.sz / 2) < Math.min(q.z + q.sz / 2, box.z + box.sz / 2) - 0.05) { clear = false; break; }
      }
      if (clear) for (const i of this.circlesIn(box.x - box.sx / 2 - 1, box.z - box.sz / 2 - 1, box.x + box.sx / 2 + 1, box.z + box.sz / 2 + 1, ctmp)) {
        const c = this.circles[i];
        if (c.y1 <= g + STEP || c.y0 >= g + BODY_H) continue;
        if (circleRect(c.x, c.z, c.r, box)) { clear = false; break; }
      }
      if (!clear) continue;
      out[k] = { x, y: g - 0.08, z, ry };
      n++;
    }
    return n >= BAR.need ? out : null;
  }
  // Put barricade b up where barSpot said (sections left out stay down), whole.
  placeBar(b, segs) {
    this.clearBar(b);
    this.barIds(b).forEach((id, k) => {
      const s = segs[k];
      if (!s) return;
      const p = this.pieces[id];
      Object.assign(p, barBox(s.x, s.y, s.z, s.ry));
      this._insert(this.grid, p.x - p.sx / 2, p.z - p.sz / 2, p.x + p.sx / 2, p.z + p.sz / 2, id);
      this.placed[id] = 1; this.alive[id] = 1; this.hp[id] = p.hp;
    });
  }
  // One section of a barricade left out after all (out of the grid; the rest stand).
  dropSection(id) {
    const p = this.pieces[id];
    if (this.placed[id]) this._remove(this.grid, p.x - p.sx / 2, p.z - p.sz / 2, p.x + p.sx / 2, p.z + p.sz / 2, id);
    this.placed[id] = 0; this.alive[id] = 0; this.hp[id] = 0;
  }
  // Take barricade b down (out of the grid; nothing left of it).
  clearBar(b) {
    for (const id of this.barIds(b)) {
      const p = this.pieces[id];
      if (this.placed[id]) this._remove(this.grid, p.x - p.sx / 2, p.z - p.sz / 2, p.x + p.sx / 2, p.z + p.sz / 2, id);
      this.placed[id] = 0; this.alive[id] = 0; this.hp[id] = 0;
    }
  }
  // Barricades standing: per one, its number and sections ([x, y, z, ry] or null).
  barsUp() {
    const out = [];
    for (let b = 0; b < BAR.pool; b++) {
      const ids = this.barIds(b);
      if (!ids.some((id) => this.alive[id])) continue;
      out.push({ b, hp: Math.max(...ids.map((id) => this.hp[id])), segs: ids.map((id) => { const p = this.pieces[id]; return this.alive[id] ? [p.x, p.y, p.z, p.ry] : null; }) });
    }
    return out;
  }

  // Alive piece ids overlapping a ground-plane rectangle.
  boxesIn(x0, z0, x1, z1, out = []) {
    out.length = 0;
    const st = ++this.stampN;
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const a = this.grid.get(cx * 4096 + cz);
        if (!a) continue;
        for (const i of a) {
          if (!this.alive[i] || this.stamp[i] === st) continue;
          this.stamp[i] = st;
          const p = this.pieces[i];
          if (p.x + p.sx / 2 < x0 || p.x - p.sx / 2 > x1 || p.z + p.sz / 2 < z0 || p.z - p.sz / 2 > z1) continue;
          out.push(i);
        }
      }
    return out;
  }

  circlesIn(x0, z0, x1, z1, out = []) {
    out.length = 0;
    const seen = new Set();
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const a = this.cgrid.get(cx * 4096 + cz);
        if (a) for (const i of a) if (!seen.has(i)) { seen.add(i); out.push(i); }
      }
    return out;
  }

  // Highest walkable surface under a body of radius r whose feet are at `feetY`.
  groundAt(x, z, r, feetY, tmp = []) {
    let g = this.ground(x, z);
    this.boxesIn(x - r, z - r, x + r, z + r, tmp);
    for (const i of tmp) {
      const p = this.pieces[i];
      const top = p.y + p.sy;
      if (top > feetY + STEP) continue;
      if (!circleRect(x, z, r * 0.7, p)) continue;
      if (top > g) g = top;
    }
    return g;
  }

  // Move a body (x,y,z,vx,vy,vz,r,h) through the world for dt seconds.
  move(b, dt) {
    const tmp = this._tmp || (this._tmp = []);
    const ctmp = this._ctmp || (this._ctmp = []);
    const dist = Math.hypot(b.vx, b.vz) * dt;
    const steps = Math.max(1, Math.ceil(dist / 0.25));
    const sdt = dt / steps;
    b.hitWall = false;
    for (let s = 0; s < steps; s++) {
      const ox = b.x, oz = b.z;
      b.x += b.vx * sdt; b.z += b.vz * sdt;
      // Deep water can't be waded into from its banks: you stop at the edge (and slide along it). Only a body that
      // last stood on something built (a bridge) goes over it, and falls in if it goes off the side.
      if (this.water && !b.deck && this.deep(b.x, b.z) && !this.deep(ox, oz)) {
        if (!this.deep(b.x, oz)) { b.z = oz; b.vz = 0; }
        else if (!this.deep(ox, b.z)) { b.x = ox; b.vx = 0; }
        else { b.x = ox; b.z = oz; b.vx = 0; b.vz = 0; }
        b.hitWall = true;
      }
      // Push out of boxes we overlap at body height (anything taller than a step).
      this.boxesIn(b.x - b.r, b.z - b.r, b.x + b.r, b.z + b.r, tmp);
      for (const i of tmp) {
        const p = this.pieces[i];
        if (p.y + p.sy <= b.y + STEP || p.y >= b.y + b.h) continue;
        if (pushOutRect(b, p)) b.hitWall = true;
      }
      this.circlesIn(b.x - b.r, b.z - b.r, b.x + b.r, b.z + b.r, ctmp);
      for (const i of ctmp) {
        const c = this.circles[i];
        if (c.y1 <= b.y + STEP || c.y0 >= b.y + b.h) continue;
        const dx = b.x - c.x, dz = b.z - c.z, d = Math.hypot(dx, dz), min = c.r + b.r;
        if (d < min && d > 1e-5) { b.x = c.x + (dx / d) * min; b.z = c.z + (dz / d) * min; b.hitWall = true; }
      }
    }
    const B = this.map.bounds;
    if (b.x < -B) b.x = -B; if (b.x > B) b.x = B; if (b.z < -B) b.z = -B; if (b.z > B) b.z = B;

    // Vertical: gravity is applied by the caller; here we land, step up, and bump heads.
    const ny = b.y + b.vy * dt;
    const g = this.groundAt(b.x, b.z, b.r, Math.max(b.y, ny), tmp);
    if (ny <= g) {
      // Snap down onto the ground, or step up onto a low ledge.
      b.y = g; if (b.vy < 0) b.vy = 0; b.onGround = true;
    } else {
      // Stay glued to gentle downhill slopes when walking.
      if (b.onGround && b.vy <= 0 && ny - g < 0.35) { b.y = g; b.vy = 0; b.onGround = true; }
      else { b.y = ny; b.onGround = false; }
    }
    // Standing on something built rather than the ground itself (what lets you out over the water on a bridge).
    if (b.onGround && this.water) b.deck = g > this.ground(b.x, b.z) + 0.05;
    if (b.vy > 0) {
      this.boxesIn(b.x - b.r * 0.7, b.z - b.r * 0.7, b.x + b.r * 0.7, b.z + b.r * 0.7, tmp);
      for (const i of tmp) {
        const p = this.pieces[i];
        if (p.y > b.y + b.h * 0.5 && p.y < b.y + b.h + 0.05 && circleRect(b.x, b.z, b.r * 0.7, p)) { b.y = p.y - b.h; b.vy = 0; }
      }
    }
  }

  // Ray against terrain, boxes and trunks. Returns { t, kind, id, nx, ny, nz } or null.
  raycast(ox, oy, oz, dx, dy, dz, maxT, opts = {}) {
    let best = maxT, hit = null;
    const tmp = this._rtmp || (this._rtmp = []);
    const ex = ox + dx * maxT, ez = oz + dz * maxT;
    // Walk the grid cells the ray crosses (coarse: bounding box of short segments).
    const segs = Math.max(1, Math.ceil(maxT / 6));
    const seen = new Set();
    for (let s = 0; s < segs; s++) {
      const t0 = (s / segs) * maxT, t1 = ((s + 1) / segs) * maxT;
      if (t0 > best) break;
      const ax = ox + dx * t0, az = oz + dz * t0, bx = ox + dx * t1, bz = oz + dz * t1;
      this.boxesIn(Math.min(ax, bx) - 0.1, Math.min(az, bz) - 0.1, Math.max(ax, bx) + 0.1, Math.max(az, bz) + 0.1, tmp);
      for (const i of tmp) {
        if (seen.has(i)) continue; seen.add(i);
        if (opts.skipPiece === i) continue;
        const p = this.pieces[i];
        // A palisade log tapers to a point: arrows go between the tips.
        const top = p.y + p.sy - (opts.arrow && p.wall && p.k === 'log' ? 0.3 : 0);
        const r = rayBox(ox, oy, oz, dx, dy, dz, p.x - p.sx / 2, p.y, p.z - p.sz / 2, p.x + p.sx / 2, top, p.z + p.sz / 2);
        if (r !== null && r < best) { best = r; hit = { t: r, kind: 'piece', id: i }; }
      }
      if (!opts.noTrees) {
        const ctmp = this.circlesIn(Math.min(ax, bx) - 1, Math.min(az, bz) - 1, Math.max(ax, bx) + 1, Math.max(az, bz) + 1);
        for (const i of ctmp) {
          const c = this.circles[i];
          const r = rayCyl(ox, oy, oz, dx, dy, dz, c.x, c.z, c.r, c.y0, c.y1);
          if (r !== null && r < best) { best = r; hit = { t: r, kind: 'tree', id: i }; }
        }
      }
    }
    // Terrain: march, then refine.
    const step = 0.5;
    let prevT = 0, prevAbove = oy - this.ground(ox, oz);
    for (let t = step; t <= best; t += step) {
      const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      const above = y - this.ground(x, z);
      if (above < 0) {
        const tt = prevT + (t - prevT) * (prevAbove / (prevAbove - above));
        if (tt < best) { best = tt; hit = { t: tt, kind: 'terrain', id: -1 }; }
        break;
      }
      prevT = t; prevAbove = above;
    }
    return hit;
  }

  // Too deep to wade.
  deep(x, z) { return !!this.water && this.ground(x, z) < this.water.level - 0.3; }
  // Under the water's surface out in the deep: swept away.
  inRiver(b) { return !!this.water && b.y < this.water.level - 0.35 && this.deep(b.x, b.z); }

  // Remove a piece and everything that was resting on it. Returns the list of removed ids.
  destroy(id, out = []) {
    if (!this.alive[id]) return out;
    this.alive[id] = 0; this.hp[id] = 0; out.push(id);
    // A barricade comes down all together.
    if (this.pieces[id].slot) for (const s of this.siblings(id)) if (s !== id) this.destroy(s, out);
    for (const d of this.dependents[id]) {
      if (!this.alive[d]) continue;
      const p = this.pieces[d];
      // It comes down if any of its support groups has too few pieces left standing.
      if (p.groups.some((g) => g.ids.reduce((n, s) => n + this.alive[s], 0) < g.need)) this.destroy(d, out);
    }
    return out;
  }

  // What a body charging along (fx, fz) has run square into: standing pieces right in front of it, at body height,
  // other than light clutter. None if what it's touching is only at its shoulder, or at a slant it will slide along
  // (straight ahead, a wall met at more than about 45 degrees is further off than this).
  inTheWay(p, fx, fz) {
    const x = p.x + fx * (p.r + 0.15), z = p.z + fz * (p.r + 0.15), r = 0.26, out = [];
    let square = false;
    for (const id of this.boxesIn(x - r, z - r, x + r, z + r, [])) {
      const q = this.pieces[id];
      if (q.y + q.sy <= p.y + STEP || q.y >= p.y + p.h || CHARGE.light.includes(q.k)) continue;
      out.push(id);
      const t = rayBox(p.x, 0, p.z, fx, 0, fz, q.x - q.sx / 2, -1, q.z - q.sz / 2, q.x + q.sx / 2, 1, q.z + q.sz / 2);
      if (t !== null && t < p.r + 0.22) square = true;
    }
    return square ? out : [];
  }

  // The piece of wall or gate a defender standing here and facing that way would work on: broken ones first,
  // then damaged ones. -1 if there's nothing in reach that needs it.
  mendTarget(p) {
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), R = MEND.reach;
    let best = -1, bs = 1e9;
    for (let cx = Math.floor((p.x - R) / CELL); cx <= Math.floor((p.x + R) / CELL); cx++)
      for (let cz = Math.floor((p.z - R) / CELL); cz <= Math.floor((p.z + R) / CELL); cz++) {
        const a = this.grid.get(cx * 4096 + cz);
        if (a) for (const i of a) {
          const w = this.pieces[i];
          if (!w.wall || (this.alive[i] && this.hp[i] >= w.hp - 1) || i === best) continue;
          if (p.y > w.y + w.sy || p.y < w.y - 1.2) continue;
          const x0 = w.x - w.sx / 2, x1 = w.x + w.sx / 2, z0 = w.z - w.sz / 2, z1 = w.z + w.sz / 2;
          const d = Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(z0 - p.z, 0, p.z - z1));
          if (d > R) continue;
          // The part of it nearest to where they're looking.
          const qx = Math.max(x0, Math.min(x1, p.x + fx * 1.4)) - p.x, qz = Math.max(z0, Math.min(z1, p.z + fz * 1.4)) - p.z, l = Math.hypot(qx, qz);
          const cos = l > 0.2 ? (qx * fx + qz * fz) / l : 1;
          if (cos < 0.6) continue;
          const s = (1 - cos) * 2.5 + d * 0.3 + (this.alive[i] ? 0.5 : 0);
          if (s < bs - 1e-6 || (Math.abs(s - bs) <= 1e-6 && i < best)) { bs = s; best = i; }
        }
      }
    return best;
  }

  reset() {
    this.alive.fill(1);
    this.pieces.forEach((p, i) => { this.hp[i] = p.hp; });
    for (let b = 0; b < BAR.pool && this.slot0 < this.pieces.length; b++) this.clearBar(b);
  }
}

// A barricade section's box: one `len` long and `thick` through, turned to ry, held in the smallest upright box round it.
export function barBox(x, y, z, ry) {
  const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
  return { x, y, z, ry, sx: BAR.len * c + BAR.thick * s, sz: BAR.len * s + BAR.thick * c };
}

export function circleRect(x, z, r, p) {
  const cx = Math.max(p.x - p.sx / 2, Math.min(x, p.x + p.sx / 2));
  const cz = Math.max(p.z - p.sz / 2, Math.min(z, p.z + p.sz / 2));
  return (x - cx) ** 2 + (z - cz) ** 2 < r * r;
}

function pushOutRect(b, p) {
  const x0 = p.x - p.sx / 2, x1 = p.x + p.sx / 2, z0 = p.z - p.sz / 2, z1 = p.z + p.sz / 2;
  const cx = Math.max(x0, Math.min(b.x, x1)), cz = Math.max(z0, Math.min(b.z, z1));
  const dx = b.x - cx, dz = b.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= b.r * b.r) return false;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    b.x = cx + (dx / d) * b.r; b.z = cz + (dz / d) * b.r;
    // Remove the velocity component going into the wall.
    const nx = dx / d, nz = dz / d, vn = b.vx * nx + b.vz * nz;
    if (vn < 0) { b.vx -= vn * nx; b.vz -= vn * nz; }
  } else {
    // Centre is inside the box: leave by the nearest face.
    const l = b.x - x0, r = x1 - b.x, f = b.z - z0, k = z1 - b.z;
    const m = Math.min(l, r, f, k);
    if (m === l) b.x = x0 - b.r; else if (m === r) b.x = x1 + b.r; else if (m === f) b.z = z0 - b.r; else b.z = z1 + b.r;
  }
  return true;
}

export function rayBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
  let tmin = 0, tmax = Infinity;
  for (const [o, d, a, b] of [[ox, dx, x0, x1], [oy, dy, y0, y1], [oz, dz, z0, z1]]) {
    if (Math.abs(d) < 1e-9) { if (o < a || o > b) return null; continue; }
    let t1 = (a - o) / d, t2 = (b - o) / d;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  return tmin;
}

export function rayCyl(ox, oy, oz, dx, dy, dz, cx, cz, r, y0, y1) {
  const fx = ox - cx, fz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-9) return null;
  const b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t = (-b - sq) / (2 * a);
  if (t < 0) t = (-b + sq) / (2 * a);
  if (t < 0) return null;
  const y = oy + dy * t;
  if (y < y0 || y > y1) return null;
  return t;
}
