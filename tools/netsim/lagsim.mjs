// A lagging human against bots, in process: real Game, real stepPlayer, the client's reconcile and
// interpolation code as written. Reports how far your own creature is yanked by the server, and how
// often other creatures are DRAWN moving faster than any body can.
const root = process.argv[2], mode = process.argv[3] || 'bad', attack = process.argv[4] !== 'noattack', species = process.argv[5] || 'wolf';
const { Game } = await import(root + '/server/game.js');
const { stepPlayer, newPlayerState, SIM_DT, PREDICTED, BTN } = await import(root + '/shared/sim.js');
const { World } = await import(root + '/shared/physics.js');
const { buildMap } = await import(root + '/shared/map.js');
let interp = null; try { interp = (await import(root + '/client/src/interp.js')); } catch {}
let sd = 7; const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
Math.random = rnd; let ns = 99; const nr = () => { ns = (ns * 1103515245 + 12345) >>> 0; return ns / 4294967296; };
const noop = () => {};
const g = new Game(new Proxy({}, { get: () => noop }));
const sps = ['wolf', 'badger', 'hare', 'fox', 'mole'];
g.addPlayer({ id: 1, name: 'me', team: 0, species });
let id = 10; for (const team of [0, 1]) for (let i = 0; i < (team ? 6 : 5); i++) g.addPlayer({ id: id++, name: 'b', team, species: sps[(i + team) % 5], bot: true });
const world = new World(buildMap());
// In-order network with jitter and the odd hiccup, modelled on the measured public path.
let stallUntil = -1;
const delay = (t) => {
  if (mode === 'good' || mode === 'prep') return 0.06;
  if (t > stallUntil && nr() < 0.0035) stallUntil = t + 0.25 + nr() * nr() * 1.3;
  return 0.04 + nr() * 0.05 + Math.max(0, stallUntil - t);
};
const up = [], down = []; let lastUp = 0, lastDown = 0;
let pred = null, spawnN = 0, seq = 0, pending = [], self = null, snaps = [], offset = null, yaw = 0;
const cor = [], own = { big: 0, huge: 0, n: 0, rewinds: 0 }, oth = { frames: 0, fast: 0, back: 0, max: 0 };
let st = interp ? interp.newClock() : null;
const lastDraw = new Map();
const spawnNs = new Map();
const cmdOf = (c) => ({ mx: c[1], mz: c[2], yaw: c[3], pitch: c[4], b: c[5], pen: G && G[2] === 'prep' && G[1] === 0 && G[3] / 10 - (c[0] - (self ? self.ack : c[0])) * SIM_DT > 0 ? world.map.pen : null });
let G = null;
const T = mode === 'prep' ? 14 : 150, FPS = 60; let tick = 0, cl = 0, n = 0;
for (let f = 0; f < T * FPS; f++) {
  const t = f / FPS, nowMs = t * 1000;
  while (tick * SIM_DT <= t) {
    while (up.length && up[0].at <= tick * SIM_DT) g.queueInput(1, [up.shift().c]);
    g.step(); tick++;
    if (tick % 2 === 0) { const s = JSON.parse(JSON.stringify({ ...g.snapshot(), me: g.selfState(1) })); const at = Math.max(lastDown, t + delay(t)); lastDown = at; s.spawns = [...g.players.values()].map((P) => [P.id, P.spawnN]); down.push({ at, s }); } 
    if (g.phase === 'prep' && mode !== 'prep') { g.phaseT = 0; }
  }
  while (down.length && down[0].at <= t) {
    const s = down.shift().s; const o = s.tm - nowMs;
    if (interp) interp.onSnap(st, s.tm, nowMs); else offset = offset == null ? o : offset + (o - offset) * (o > offset ? 0.2 : 0.03);
    snaps.push({ tm: s.tm, players: new Map(s.p.map((p) => [p[0], p])), spawns: new Map(s.spawns) }); if (snaps.length > 30) snaps.shift();
    const me = s.me; self = me; G = s.g;
    for (const e of s.ev) if (e[0] === 'rb') { world.alive[e[1]] = 1; world.hp[e[1]] = e[2]; } else if (e[0] === 'pb') for (const pid of e[1]) { world.alive[pid] = 0; world.hp[pid] = 0; }
    if (!me || !me.alive) { pred = null; pending = []; continue; }
    if (!pred || me.spawnN !== spawnN) { spawnN = me.spawnN; pred = newPlayerState(me.species, me.x, me.y, me.z, 0); for (const k of PREDICTED) pred[k] = me[k]; pending = []; continue; }
    const bx = pred.x, by = pred.y, bz = pred.z, bs = pred.swingN;
    for (const k of PREDICTED) pred[k] = me[k];
    pending = pending.filter((c) => c[0] > me.ack);
    for (const c of pending) stepPlayer(pred, cmdOf(c), world, SIM_DT);
    const e = Math.hypot(bx - pred.x, by - pred.y, bz - pred.z); cor.push(e); own.n++; if (e > 0.3) own.big++; if (e > 1) own.huge++; if (bs !== pred.swingN) own.rewinds++;
  }
  if (cl * SIM_DT <= t) {
    cl++;
    if (pred) {
      let best = null, bd = 1e9; for (const P of g.players.values()) if (P.team !== 0 && P.alive) { const d = Math.hypot(P.st.x - pred.x, P.st.z - pred.z); if (d < bd) { bd = d; best = P; } }
      if (best) yaw = Math.atan2(-(best.st.x - pred.x), -(best.st.z - pred.z));
      n++; const c = n % 120; const b = attack ? (c < 60 ? (c % 8 < 2 ? BTN.attack : 0) : c > 70 && c < 92 ? BTN.attack : 0) : 0;
      const cmd = [++seq, 0.3, bd > 2 ? 1 : 0.2, mode === 'prep' ? 0 : +yaw.toFixed(4), 0, b, spawnN];
      stepPlayer(pred, cmdOf(cmd), world, SIM_DT); pending.push(cmd); if (pending.length > 90) pending.shift();
      const o = JSON.parse(JSON.stringify(cmd)); const at = Math.max(lastUp, t + delay(t)); lastUp = at; up.push({ at, c: o });
    }
  }
  if (snaps.length > 2 && t > 3) {
    let a, b, k, hold;
    if (interp) ({ a, b, k } = interp.pick(st, snaps, nowMs, 1 / FPS));
    else { const rt = nowMs + offset - 120; a = snaps[0]; b = snaps[snaps.length - 1]; for (let i = snaps.length - 1; i > 0; i--) if (snaps[i - 1].tm <= rt) { a = snaps[i - 1]; b = snaps[i]; break; } k = b.tm > a.tm ? Math.max(0, Math.min(1.5, (rt - a.tm) / (b.tm - a.tm))) : 1; }
    for (const [pid, pb] of b.players) {
      if (pid === 1 || !(pb[7] & 1)) { lastDraw.delete(pid); continue; }
      const pa = a.players.get(pid) || pb; if (!(pa[7] & 1) || a.spawns.get(pid) !== b.spawns.get(pid)) { lastDraw.delete(pid); continue; }
      const x = pa[1] + (pb[1] - pa[1]) * k, z = pa[3] + (pb[3] - pa[3]) * k, L = lastDraw.get(pid);
      if (L) { const d = Math.hypot(x - L.x, z - L.z) / 100; oth.frames++; const v = d * FPS; if (v > 22) oth.fast++; if (d > oth.max) oth.max = d; if (d > 0.06 && L.dx * (x - L.x) + L.dz * (z - L.z) < -0.5 * Math.hypot(L.dx, L.dz) * Math.hypot(x - L.x, z - L.z) && Math.hypot(L.dx, L.dz) > 6) oth.back++; lastDraw.set(pid, { x, z, dx: x - L.x, dz: z - L.z }); }
      else lastDraw.set(pid, { x, z, dx: 0, dz: 0 });
    }
  }
}
const so = [...cor].sort((a, b) => a - b);
console.log(`${root.includes('/old/') ? 'OLD' : 'NEW'} ${mode}${attack ? '' : ' noattack'} ${species}: own corrections ${own.n} >0.3m ${own.big} >1m ${own.huge} max ${so.at(-1)?.toFixed(2)} attack-rewinds ${own.rewinds} | others drawn: frames ${oth.frames} faster than 22m/s ${oth.fast} snap-backs ${oth.back} biggest single-frame move ${oth.max.toFixed(2)}m`);
