// From the walkway behind the south wall, how steeply can an archer shoot down over it, and how near the wall
// can they reach? Args: repo root.
const root = process.argv[2]; const { World } = await import(root + '/shared/physics.js'); const { buildMap } = await import(root + '/shared/map.js');
const { groundHeight, FORT } = await import(root + '/shared/terrain.js'); const { EYE_H } = await import(root + '/shared/species.js');
const map = buildMap(), w = new World(map); const deck = map.pieces.find((p) => p.k === 'deck' && Math.abs(p.z - (FORT.z1 - 1.35)) < 0.01); const top = deck.y + deck.sy;
const res = [];
for (let x = 9; x < 16.5; x += 0.25) {
  const z = FORT.z1 + 0.25 * -1 - 0.4 - 0.02, ey = top + EYE_H; let best = null;
  for (let deg = 0; deg < 80; deg += 1) { const a = -deg * Math.PI / 180, dy = Math.sin(a), dz = Math.cos(a); const ox = x, oy = ey + dy * 0.4 - 0.05, oz = z + dz * 0.4; const h = w.raycast(ox, oy, oz, 0, dy, dz, 30, { arrow: true, noTrees: true }); if (h && h.kind === 'terrain') best = [deg, (oz + dz * h.t) - FORT.z1]; }
  res.push(best);
}
const ok = res.filter(Boolean); console.log(root.includes('/base') ? 'BEFORE' : 'NOW', `deck ${(top - FORT.floor).toFixed(2)} above yard; spots that can shoot down over the wall ${ok.length}/${res.length}; steepest ${Math.min(...ok.map((r) => r[0]))} to ${Math.max(...ok.map((r) => r[0]))} degrees; nearest ground hit ${Math.min(...ok.map((r) => r[1])).toFixed(1)} to ${Math.max(...ok.map((r) => r[1])).toFixed(1)} m outside the wall`);
