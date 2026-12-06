// Mending, by the rules: a defender raises broken logs and the gate, an attacker can't, a body in the gap holds
// it open, damage is made good, the round resets it, and late joiners are told. Arg: repo root.
const root = process.argv[2] || '/home/jake/pinewars'; const { Game } = await import(root + '/server/game.js'); const { BTN, SIM_DT } = await import(root + '/shared/sim.js'); const { MEND } = await import(root + '/shared/species.js'); const { KINDS } = await import(root + '/shared/map.js');
const noop = () => {}; const g = new Game(new Proxy({}, { get: () => noop })); let ok = 0, bad = 0; const check = (n, c, x = '') => { if (c) ok++; else bad++; console.log(c ? 'ok  ' : 'FAIL', n, x); };
g.addPlayer({ id: 1, name: 'd', team: 1, species: 'wolf' }); g.addPlayer({ id: 2, name: 'a', team: 0, species: 'wolf' }); g.phase = 'live'; g.phaseT = 300;
const D = g.players.get(1), A = g.players.get(2), w = g.world, pcs = w.pieces, F = g.map.fort; let seq = 0;
const put = (P, x, z, yaw) => { Object.assign(P.st, { x, z, y: F.floor + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true }); };
const hold = (P, secs, b, yaw) => { let n = 0; for (; n < secs * 30; n++) { g.queueInput(P.id, [[++seq, 0, 0, yaw, 0, b, P.spawnN]]); g.step(); const e = g.snapshot().ev; for (const x of e) if (x[0] === 'rb') return (n + 1) / 30; } return null; };
const logs = pcs.filter((p) => p.k === 'log' && p.wall && Math.abs(p.z - F.z1) < 0.01 && p.x > 3 && p.x < 5).sort((a, b) => a.x - b.x); const log = logs[1], door = pcs.find((p) => p.k === 'door');
put(A, 30, 40, 0);
const brk = (p) => { g.damagePiece(p.id, 1e5, null, p.x, p.y, p.z); g.snapshot(); };
brk(log); check('log broke', !w.alive[log.id] && g.brokenSince.includes(log.id));
// South wall faces +z: a defender inside looks toward +z (yaw pi).
put(D, log.x, F.z1 - 1.4, Math.PI); let t = hold(D, 5, BTN.build, Math.PI); check('defender raises a broken log', w.alive[log.id] === 1 && t != null, `in ${t?.toFixed(2)}s at ${w.hp[log.id]}/${log.hp} hp`); check('no longer listed as broken', !g.brokenSince.includes(log.id));
hold(D, 2, BTN.build, Math.PI); check('then made whole', w.hp[log.id] >= log.hp - 1, w.hp[log.id]);
brk(log); put(D, 30, 45, 0); put(A, log.x, F.z1 + 1.4, 0); t = hold(A, 4, BTN.build, 0); check("an attacker can't", !w.alive[log.id] && !g.work.size);
put(A, log.x, F.z1, 0); put(D, log.x, F.z1 - 1.4, Math.PI); const keep = setInterval(noop, 1e6); let held = true; for (let i = 0; i < 4 * 30; i++) { put(A, log.x, F.z1, 0); put(D, log.x, F.z1 - 1.4, Math.PI); g.queueInput(1, [[++seq, 0, 0, Math.PI, 0, BTN.build, D.spawnN]]); g.step(); g.snapshot(); if (w.alive[log.id]) held = false; } clearInterval(keep);
check('a body in the gap holds it open', held, `work ${g.work.get(log.id)}`); put(A, 30, 40, 0); t = hold(D, 1, BTN.build, Math.PI); check('and it goes up as soon as they step out', w.alive[log.id] === 1, `${t?.toFixed(2)}s`);
brk(door); put(D, door.x, F.z1 - 1.5, Math.PI); t = hold(D, 9, BTN.build, Math.PI); check('gate door goes back up', w.alive[door.id] === 1, `in ${t?.toFixed(2)}s at ${w.hp[door.id]}/${door.hp}`);
// Busy paws: no blow lands while mending.
brk(log); put(D, log.x, F.z1 - 1.4, Math.PI); const n0 = D.st.swingN; hold(D, 1, BTN.build | BTN.attack, Math.PI); check("can't attack while mending", D.st.swingN === n0); check('others are shown mending', !!(g.snapshot().p.find((x) => x[0] === 1)[7] & 1024));
const init = g.initFor(); check('late joiner told of half-raised log', init.work.some(([id, k]) => id === log.id && k > 20), JSON.stringify(init.work));
put(D, 30, 45, 0); const f0 = D.st.draw; void f0; hold(D, 0.5, BTN.build, 0); check('nothing in reach, nothing happens', D.st.build === -1);
g.startRound(1); check('new round: everything stands, work cleared', w.alive[log.id] === 1 && !g.work.size);
// Two defenders are twice as quick.
g.addPlayer({ id: 3, name: 'd2', team: 0, species: 'mole' }); g.phase = 'live'; g.phaseT = 300; const D1 = g.players.get(2), D2 = g.players.get(3); D1.lastSeq = 0; brk(log); put(D1, log.x - 0.5, F.z1 - 1.4, Math.PI); put(D2, log.x + 0.5, F.z1 - 1.4, Math.PI); put(g.players.get(1), 30, 45, 0);
let n = 0; const q = { 2: 5000, 3: 5000 }; D1.lastSeq = D2.lastSeq = 5000; for (; n < 150 && !w.alive[log.id]; n++) { for (const P of [D1, D2]) g.queueInput(P.id, [[++q[P.id], 0, 0, Math.PI, 0, BTN.build, P.spawnN]]); g.step(); g.snapshot(); } check('two defenders are quicker', n / 30 < MEND.raise.log * 0.65, `${(n / 30).toFixed(2)}s`);
{ g.phase="live"; const d2 = pcs.find((p) => p.k === "door"); w.alive[d2.id] = 1; w.hp[d2.id] = 100; g.struck.set(d2.id, g.time); const PX = g.players.get(2); put(PX, d2.x, F.z1 - 1.5, Math.PI); let q2 = 9000; PX.lastSeq = q2; for (let i = 0; i < 30; i++) { g.struck.set(d2.id, g.time); g.queueInput(2, [[++q2, 0, 0, Math.PI, 0, BTN.build, PX.spawnN]]); g.step(); g.snapshot(); } const slow = w.hp[d2.id] - 100; w.hp[d2.id] = 100; for (let i = 0; i < 70; i++) { g.queueInput(2, [[++q2, 0, 0, Math.PI, 0, BTN.build, PX.spawnN]]); g.step(); g.snapshot(); if (i === 39) w.hp[d2.id] = 100; } const fast = w.hp[d2.id] - 100; /* (a tougher door mends as much faster) */ const k = d2.hp / KINDS.door.hp; check("bracing is slower while it is being struck", slow > 30 * k && slow < 60 * k && fast > 110 * k, `${slow.toFixed(0)} vs ${fast.toFixed(0)} a second`); }
console.log(`${ok} ok, ${bad} failed`); process.exit(bad ? 1 : 0);
