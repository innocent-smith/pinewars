// What the first and second matches after a start cost, in ms.
const root = process.argv[2] || '/home/jake/pinewars';
const { Room } = await import(root + '/server/room.js');
let warm = null; try { ({ warm } = await import(root + '/server/room.js')); } catch {}
if (warm && process.argv[3] === 'warm') { const a = performance.now(); warm(); console.log('warm-up', (performance.now() - a).toFixed(0)); }
for (let i = 0; i < 3; i++) {
  const r = new Room('T' + i, () => {}); const c = { id: i + 1, name: 'x', species: 'fox', send() {}, sendRaw() {}, ws: {} };
  r.settings.size = 6; r.settings.bots = true;
  let a = performance.now(); r.join(c); r.start(c); r.stop(); const t0 = performance.now() - a;
  const g = r.game, t = []; for (let k = 0; k < 1200; k++) { a = performance.now(); g.step(); if (k % 2) r.sendSnapshot(); t.push(performance.now() - a); }
  const s = [...t].sort((x, y) => y - x); console.log('match', i, 'start', t0.toFixed(0), 'ms; slowest ticks', s.slice(0, 5).map((x) => x.toFixed(1)).join(' '), '>20ms', t.filter((x) => x > 20).length);
}
process.exit(0);
