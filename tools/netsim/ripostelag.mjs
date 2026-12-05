// Riposting over a real connection. A lagging player (the client's own prediction and reconcile, as in lagsim) holds
// a guard against a foe on the server who swings every 1.5 s; each time the player SEES their guard hold (the
// event reaching them), they press attack `react` ms later. How often does that press come out as a riposte, how
// often does it land, and how often does the player's own screen show one thing and then the other?
// Args: root, one-way ms (or 'bad' for the jittery public path), react ms, foe ('mash': swings on, 'guard': raises
// its guard the moment its swing is done).
const root = process.argv[2], oneArg = process.argv[3] || '50', react = +(process.argv[4] || 220) / 1000, foe = process.argv[5] || 'guard';
const { Game } = await import(root + '/server/game.js');
const { stepPlayer, newPlayerState, SIM_DT, PREDICTED, BTN } = await import(root + '/shared/sim.js');
const { SPECIES, RIPOSTE } = await import(root + '/shared/species.js'); if (process.env.WIN) RIPOSTE.window = +process.env.WIN; // try other windows
const { World } = await import(root + '/shared/physics.js'); const { buildMap } = await import(root + '/shared/map.js');
const { groundHeight } = await import(root + '/shared/terrain.js');
let ns = 99; const nr = () => { ns = (ns * 1103515245 + 12345) >>> 0; return ns / 4294967296; };
let stallUntil = -1;
const delay = (t) => {
  if (oneArg !== 'bad') return +oneArg / 1000;
  if (t > stallUntil && nr() < 0.0035) stallUntil = t + 0.25 + nr() * nr() * 1.3;
  return 0.04 + nr() * 0.05 + Math.max(0, stallUntil - t);
};
const noop = () => {};
const g = new Game(new Proxy({}, { get: () => noop }));
g.addPlayer({ id: 1, name: 'me', team: 0, species: 'wolf' }); g.addPlayer({ id: 2, name: 'foe', team: 1, species: 'wolf' });
g.phase = 'live'; g.phaseT = 1e5;
const me = g.players.get(1), F = g.players.get(2), world = new World(buildMap());
const X = 30, Z = 45, put = (s, x, z, yaw) => Object.assign(s, { x, z, y: groundHeight(x, z) + 0.02, vx: 0, vy: 0, vz: 0, yaw, onGround: true });
put(me.st, X, Z, Math.PI); put(F.st, X, Z + 1.8, 0);
const up = [], down = []; let lastUp = 0, lastDown = 0, pred = null, spawnN = 0, seq = 0, pending = [], fseq = 0;
const cmdOf = (c) => ({ mx: c[1], mz: c[2], yaw: c[3], pitch: c[4], b: c[5] });
const st = { cycles: 0, held: 0, pressed: 0, rip: 0, landed: 0, blockedBack: 0, predRip: 0, predWrong: 0, rewinds: 0 };
let pressAt = -1, cyc = null, heldAt = -1, startAt = -1, evBuf = []; const gaps = []; const FULL = SPECIES.wolf.block.guard;
const T = 200, FPS = 60; let tick = 0, cl = 0;
for (let f = 0; f < T * FPS; f++) {
  const t = f / FPS;
  while (tick * SIM_DT <= t) {
    while (up.length && up[0].at <= tick * SIM_DT) g.queueInput(1, [up.shift().c]);
    // The foe: a blow every 45 ticks. 'mash' presses again during it (a guard stops that chaining, so it swings
    // afresh once its swing is done); 'guard' gets its guard up the moment its swing is done, for a second.
    const k = tick % 45, fs = F.st;
    let fb = k === 3 || (foe === 'mash' && k === 12) ? BTN.attack : 0;
    if (foe === 'guard' && k > 6 && k < 40 && fs.swing < 0) fb = BTN.block;
    g.queueInput(2, [[++fseq, 0, 0, 0, 0, fb, F.spawnN]]);
    put(me.st, X, Z, me.st.yaw); put(F.st, X, Z + 1.8, 0); me.hp = F.hp = 1e4; if (k === 0) { me.st.guard = FULL; me.st.guardOut = false; F.st.guard = FULL; F.st.guardOut = false; }
    const sn = me.st.swingN; g.step(); tick++; if (me.st.swingN !== sn) { startAt = tick - 1; } // (the tick its swing began)
    for (const e of g.events) {
      if (e[0] === 'hit' && e[1] === 2 && e[2] === 1 && e[4]) { st.held++; heldAt = tick - 1; }
      if (e[0] === 'sw' && e[1] === 1 && cyc && cyc.pressed && !cyc.out) { cyc.out = e[2] === 5 ? 'rip' : 'plain'; if (cyc.out === 'rip') st.rip++; if (heldAt >= 0 && startAt >= 0) gaps.push((startAt - heldAt) * SIM_DT * 1000); }
      if (e[0] === 'hit' && e[1] === 1 && e[2] === 2 && cyc && cyc.out === 'rip' && !cyc.done) { cyc.done = true; if (e[4]) st.blockedBack++; else if (e[9]) st.landed++; }
    }
    evBuf.push(...g.events); g.events = [];
    if (tick % 2 === 0) { const s = JSON.parse(JSON.stringify({ ev: evBuf, me: g.selfState(1) })); evBuf = []; const at = Math.max(lastDown, t + delay(t)); lastDown = at; down.push({ at, s }); }
  }
  while (down.length && down[0].at <= t) {
    const s = down.shift().s, M = s.me;
    // Seeing my guard hold a blow: press `react` later.
    for (const e of s.ev) if (e[0] === 'hit' && e[1] === 2 && e[2] === 1 && e[4] && pressAt < 0) { pressAt = t + react; cyc = { pressed: false, out: null, done: false }; st.cycles++; }
    if (!pred || M.spawnN !== spawnN) { spawnN = M.spawnN; pred = newPlayerState(M.species, M.x, M.y, M.z, Math.PI); for (const k of PREDICTED) pred[k] = M[k]; pending = []; continue; }
    const bs = pred.swingN;
    for (const k of PREDICTED) pred[k] = M[k];
    pending = pending.filter((c) => c[0] > M.ack);
    for (const c of pending) stepPlayer(pred, cmdOf(c), world, SIM_DT);
    if (bs !== pred.swingN) st.rewinds++;
  }
  if (cl * SIM_DT <= t) {
    cl++;
    if (!pred) continue;
    let b = BTN.block;
    let first = false;
    if (pressAt >= 0 && t >= pressAt) { b |= BTN.attack; if (!cyc.pressed) { cyc.pressed = first = true; st.pressed++; } }
    if (pressAt >= 0 && t >= pressAt + 0.1) pressAt = -1; // let go
    const cmd = [++seq, 0, 0, Math.PI, 0, b, spawnN];
    put(pred, X, Z, Math.PI); stepPlayer(pred, cmdOf(cmd), world, SIM_DT);
    if (first && pred.combo === 4 && pred.swing >= 0 && pred.swing < 0.05) st.predRip++; // my screen: a riposte began
    pending.push(cmd); if (pending.length > 90) pending.shift();
    const at = Math.max(lastUp, t + delay(t)); lastUp = at; up.push({ at, c: cmd });
  }
}
const pc = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '-');
console.log(`one-way ${oneArg}${oneArg === 'bad' ? '' : 'ms'} react ${Math.round(react * 1000)}ms foe ${foe}: guarded ${st.held}, pressed ${st.pressed}, server made it a riposte ${pc(st.rip, st.pressed)}, riposte landed ${pc(st.landed, st.rip)}, met a guard ${pc(st.blockedBack, st.rip)}, block to riposte begun, on the server ${gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : '-'}ms | my screen showed one ${pc(st.predRip, st.pressed)}, my swing redrawn ${st.rewinds}x`);
