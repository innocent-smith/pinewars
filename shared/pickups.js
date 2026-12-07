// Things lying about the field that a player can pick up and throw (bots leave them be): pine cones under the pines, pumpkins by the
// buildings, fish on the bank by Brackenford's weirs, and a beehive or two. Hold the mend button beside one to take
// it; the attack button throws it (shared/sim.js); a guard stops one like an arrow. Where they lie is worked out from
// the map, the same on the server and on every page.
//
// dmg: harm on a hit. speed, up: how hard it's thrown, and how much of that is lift (m/s). r: how big it is, for
// hitting someone. back: seconds until another is there to take. push: how hard a hit knocks them back (m/s).
// stun: seconds a hit leaves them reeling. swarm: what bursts out where a hive lands (see SWARM).
export const ITEMS = {
  cone: { id: 1, name: 'pine cone', dmg: 12, speed: 21, up: 2.5, r: 0.14, back: 15 },
  pumpkin: { id: 2, name: 'pumpkin', dmg: 34, speed: 13.5, up: 4.5, r: 0.3, back: 28, push: 6, heavy: true },
  fish: { id: 3, name: 'fish', dmg: 14, speed: 17, up: 3, r: 0.2, back: 25, stun: 0.45 },
  hive: { id: 4, name: 'beehive', dmg: 8, speed: 13, up: 4.5, r: 0.28, back: 45, swarm: true },
};
export const ITEM_IDS = ['', 'cone', 'pumpkin', 'fish', 'hive']; // what a creature carries, by number (0: nothing)
// reach: how near (m, on the flat) to take one. grav: what pulls a thrown one down (m/s2).
export const PICKUP = { reach: 1.8, grav: 18, max: 30 };
// The bees out of a broken hive: a cloud r metres across that lasts t seconds and stings every foe of whoever threw it
// for dmg every `every` seconds. No guard stops a sting.
export const SWARM = { r: 3.2, t: 6, dmg: 4, every: 0.5 };

// Where they lie on this map: [{ kind, x, y, z }], at most PICKUP.max.
export function placePickups(map) {
  const out = [], gy = map.ground, B = (map.bounds || 74) - 8;
  const mirror = map.id === 'brackenford'; // (one bank is the other turned about the middle: each side gets the same)
  const ok = (x, z) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > B) return false;
    const g = gy(x, z);
    if (map.water && g < map.water.level + 0.3) return false;
    for (const [dx, dz] of [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) if (Math.abs(gy(x + dx, z + dz) - g) > 0.6) return false;
    const F = map.fort; if (F && x > F.x0 - 3 && x < F.x1 + 3 && z > F.z0 - 3 && z < F.z1 + 3) return false;
    for (const p of map.pieces) if (!p.slot && p.y < g + 2.2 && p.y + p.sy > g - 0.4 && Math.abs(p.x - x) < p.sx / 2 + 0.7 && Math.abs(p.z - z) < p.sz / 2 + 0.7) return false;
    for (const t of map.trees) if (Math.hypot(t.x - x, t.z - z) < t.r + 0.55) return false;
    for (const q of map.rocks || []) if (Math.hypot(q.x - x, q.z - z) < q.r + 0.5) return false;
    for (const o of out) if (Math.hypot(o.x - x, o.z - z) < 1.5) return false;
    return true;
  };
  const put = (kind, x, z) => { if (out.length >= PICKUP.max || !ok(x, z)) return false; out.push({ kind, x, y: gy(x, z), z }); return true; };
  // n of them in a loose ring round a spot, starting from the side that faces the middle of the map.
  const ring = (kind, cx, cz, r, n) => {
    const a0 = Math.atan2(-cz, -cx);
    for (let k = 0, got = 0; k < 16 && got < n; k++) { const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.42, rr = r + (k % 3) * 0.5; if (put(kind, cx + Math.cos(a) * rr, cz + Math.sin(a) * rr)) got++; }
  };
  // By the foot of a tree, on the side that faces the middle.
  const byTree = (kind, t, off = 1.1) => { const d = Math.hypot(t.x, t.z) || 1; return put(kind, t.x - (t.x / d) * (t.r + off), t.z - (t.z / d) * (t.r + off)); };
  // (Which trees are pines: the rule the page draws them by, kindOf in client/src/render/renderer.js.)
  const pines = map.trees.filter((t, i) => !t.kind && ((i * 2654435761) >>> 0) / 4294967296 < 0.8);
  const nearest = (x, z, n) => map.trees.map((t) => [Math.hypot(t.x - x, t.z - z), t]).sort((a, b) => a[0] - b[0]).slice(0, n).map((e) => e[1]);

  // Pumpkins, by the buildings.
  for (const o of map.outposts || []) ring('pumpkin', o.x, o.z, o.r + 1.5, o.id === 'lodge' ? 3 : 2);
  for (const m of map.mills || []) ring('pumpkin', m.x, m.z, m.r + 4, 2);
  if (map.id === 'pinehold') ring('pumpkin', 10, 37, 1.6, 2);
  // Fish, on the bank either side of each weir.
  if (map.river) for (const wx of map.weirs || []) for (const side of [1, -1]) {
    for (let k = 0; k < 8; k++) { const x = wx + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 1.2; if (put('fish', x, map.river.zAt(x, side * (map.river.halfW(x) + 3.3)))) break; }
  }
  // A hive each side of the field, by a tree.
  for (const [hx, hz] of mirror ? [[22, 14], [-22, -14]] : [[-16, 34], [18, 30]]) for (const t of nearest(hx, hz, 6)) if (byTree('hive', t, 1.4)) break;
  // Pine cones under the pines, spread about the middle of the map.
  const cones = [];
  for (const t of pines) {
    if (cones.length >= (mirror ? 5 : 10)) break;
    if (Math.max(Math.abs(t.x), Math.abs(t.z)) > B * 0.78 || (mirror && (t.z < 0 || (t.z === 0 && t.x < 0)))) continue;
    if (map.fort && t.z < map.fort.z1 - 4) continue; // (not round the back of the fort: out in the field, where the fighting is)
    if (cones.some((c) => Math.hypot(c.x - t.x, c.z - t.z) < 12 || (mirror && Math.hypot(c.x + t.x, c.z + t.z) < 12))) continue;
    const twin = mirror ? pines.find((u) => Math.abs(u.x + t.x) < 0.01 && Math.abs(u.z + t.z) < 0.01) : null;
    if (mirror && !twin) continue;
    if (!byTree('cone', t)) continue;
    if (twin && !byTree('cone', twin)) { out.pop(); continue; }
    cones.push(t);
  }
  return out;
}
