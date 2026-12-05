const root = process.argv[2], secs = +(process.argv[3] || 200);
const { Game } = await import(root + '/server/game.js');
const noop = () => {};
function runOnce(seed) {
  let s = seed; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const g = new Game(new Proxy({}, { get: () => noop }));
  const sps = ['wolf', 'badger', 'hare', 'fox', 'mole']; let id = 1;
  for (const team of [0, 1]) for (let i = 0; i < 6; i++) g.addPlayer({ id: id++, name: 'b', team, species: sps[(i + team) % 5], bot: true });
  const t = []; let bad = 0, jumps = 0; const prev = new Map();
  for (let n = 0; n < secs * 30; n++) {
    const a = performance.now(); g.step(); t.push(performance.now() - a);
    if (n % 2 === 0) { const b = performance.now(); JSON.stringify(g.snapshot()); t[t.length - 1] += performance.now() - b; }
    for (const P of g.players.values()) if (P.st) {
      for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) if (!Number.isFinite(P.st[k])) bad++;
      const q = prev.get(P.id);
      if (q && P.alive && q.a && P.spawnN === q.n && Math.hypot(P.st.x - q.x, P.st.z - q.z) > 0.7) jumps++;
      prev.set(P.id, { x: P.st.x, z: P.st.z, a: P.alive, n: P.spawnN });
    }
    if (g.phase === 'end' && g.round === 1) break;
  }
  return { t, bad, jumps };
}
const all = []; let bad = 0, jumps = 0;
for (const seed of [11, 22, 33]) { const r = runOnce(seed); all.push(...r.t); bad += r.bad; jumps += r.jumps; }
const so = [...all].sort((a, b) => a - b), q = (k) => so[Math.floor(so.length * k)].toFixed(2);
console.log(root.includes('old') ? 'OLD' : 'NEW', `steps ${all.length} mean ${(all.reduce((a, b) => a + b, 0) / all.length).toFixed(2)} p95 ${q(0.95)} p99 ${q(0.99)} p99.9 ${q(0.999)} max ${so.at(-1).toFixed(1)} | >33ms ${all.filter((x) => x > 33).length} >100ms ${all.filter((x) => x > 100).length} | non-finite ${bad} | >0.7m in a tick ${jumps}`);
