// Can a made-up creature name (one every JS object answers to) hurt the server?
const root = process.argv[2] || '/home/jake/pinewars'; const { Room } = await import(root + '/server/room.js'); const out = [];
for (const how of ['hello', 'species', 'switch']) for (const sp of ['__proto__', 'constructor', 'toString', 'nope', null, 5, {}]) {
  const room = new Room('B', () => {}); room.run = () => {}; const c = { id: 1, name: 'x', species: how === 'hello' ? sp : 'wolf', sid: '', send() {}, sendRaw() {}, drop() {} };
  try { room.join(c); room.start(c); for (let i = 0; i < 260; i++) room.game.step(); if (how === 'species') room.setSpecies(c, sp); if (how === 'switch') { if (!room.change) { continue; } room.change(c, undefined, sp); } const P = room.game.players.get(1); P.hp = 0; if (P.alive) room.game.kill(P, null, 'fall'); for (let i = 0; i < 400; i++) { room.game.step(); if (i % 2) room.sendSnapshot(); } } catch (e) { out.push(`${how} ${String(sp)}: ${e.message}`); }
}
console.log(out.length ? 'THREW\n' + out.join('\n') : 'made-up creatures: no harm'); process.exit(0);
