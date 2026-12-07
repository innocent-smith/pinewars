// Before the horn nobody can hurt or shove anybody on the other side: each way of doing harm is tried while the
// battle musters (nothing comes of it) and again once it has begun (it does what it should). Arg: repo root.
const root = process.argv[2] || '/home/jake/pinewars';
const { Game } = await import(root + '/server/game.js'); const { BTN } = await import(root + '/shared/sim.js');
const { ITEMS, SWARM } = await import(root + '/shared/pickups.js');
const noop = () => {};
let fails = 0, n = 0; const ok = (w, v, x = '') => { n++; if (!v) { fails++; console.log('FAIL', w, x); } };
// list: [[team, creature], ...], numbered from 1; everyone stands inside the attackers' camp, so the ring that
// holds the attackers there while they muster moves nobody.
const mk = (list, phase) => {
  const g = new Game(new Proxy({}, { get: (t, k) => (k === 'settings' ? { mode: 'siege' } : noop) }));
  list.forEach(([team, sp], i) => g.addPlayer({ id: i + 1, name: 'p' + i, team, species: sp }));
  g.phase = phase; g.phaseT = 1e4;
  const seq = {}, w = { g, ev: [], p: (i) => g.players.get(i), where: {} };
  // inp: { id: [buttons, yaw, pitch] }; whoever `where` names is put back there first, so they don't drift.
  w.step = (inp = {}, k = 1) => {
    for (let q = 0; q < k; q++) {
      for (const P of g.players.values()) {
        const at = w.where[P.id]; if (at) Object.assign(P.st, { x: at[0], z: at[1], y: g.world.ground(at[0], at[1]) + 0.02, vx: 0, vy: 0, vz: 0, onGround: true });
        const c = inp[P.id] || [0, P.st.yaw, 0]; seq[P.id] = (seq[P.id] || 0) + 1;
        g.queueInput(P.id, [[seq[P.id], 0, 0, c[1] ?? P.st.yaw, c[2] || 0, c[0], P.spawnN]]);
      }
      g.step(); w.ev.push(...g.events); g.events = [];
    }
  };
  return w;
};
// One of each side, d metres apart in the camp, the first looking at the second (who has their back turned, so
// no guard comes into it). `who` does the harm: 0 an attacker (penned in), 1 a defender who has walked up.
const pair = (sp, d, phase, who) => {
  const probe = mk([[0, 'wolf']], phase), atk = probe.g.attackers(), pen = probe.g.map.pen;
  const w = mk([[who ? 1 - atk : atk, sp], [who ? atk : 1 - atk, 'wolf']], phase);
  w.where[1] = [pen.x, pen.z + d / 2]; w.where[2] = [pen.x, pen.z - d / 2];
  w.step({ 1: [0, 0, 0], 2: [0, 0, 0] }, 3); // (yaw 0 looks down -z: the first at the second's back)
  w.hp = w.p(2).hp; return w;
};
const hurt = (w) => w.hp - w.p(2).hp, hits = (w) => w.ev.filter((e) => e[0] === 'hit' && e[2] === 2).length;
for (const who of [0, 1]) for (const phase of ['prep', 'live']) {
  const live = phase === 'live', tag = `${who ? 'a defender' : 'an attacker'}, ${live ? 'begun' : 'mustering'}:`;
  const says = (what, w, did) => ok(`${tag} ${what}`, live ? did : !did && !hurt(w) && !hits(w), `hurt ${hurt(w)}, hits ${hits(w)}`);
  // An arrow.
  { const w = pair('fox', 8, phase, who); w.step({ 1: [BTN.attack, 0, 0.02] }, 30); w.step({ 1: [0, 0, 0.02] }, 30); says('an arrow', w, hurt(w) > 0); ok(`${tag} the arrow is loosed all the same`, w.ev.some((e) => e[0] === 'fire')); }
  // A blade.
  { const w = pair('wolf', 1.6, phase, who); w.step({ 1: [BTN.attack, 0, 0] }, 2); w.step({}, 20); says('a blade', w, hurt(w) > 0); ok(`${tag} the swing is swung all the same`, w.ev.some((e) => e[0] === 'sw')); }
  // The archer's kick: no harm, and nobody sent flying.
  { const w = pair('fox', 1.3, phase, who); delete w.where[2]; const z0 = w.p(2).st.z; w.step({ 1: [BTN.block, 0, 0] }, 2); w.step({}, 20); says('a kick', w, hurt(w) > 0); ok(`${tag} a kick ${live ? 'shoves' : 'shoves nobody'}`, (Math.abs(w.p(2).st.z - z0) > 0.5) === live, w.p(2).st.z - z0); }
  // The badger's charge: it runs past, and nobody is bowled over.
  { const w = pair('badger', 3, phase, who); delete w.where[1]; delete w.where[2]; const z0 = w.p(2).st.z; w.step({ 1: [BTN.ability, 0, 0] }, 2); w.step({}, 40); says('a charge', w, hurt(w) > 0); ok(`${tag} a charge ${live ? 'bowls them over' : 'moves nobody'}`, (Math.abs(w.p(2).st.z - z0) > 0.5) === live, w.p(2).st.z - z0); }
  // A crossbow's bundle of sticks.
  { const w = pair('beaver', 4, phase, who); w.step({ 1: [BTN.attack, 0, 0.02] }, 3); w.step({ 1: [0, 0, 0.02] }, 30); says("a crossbow's sticks", w, hurt(w) > 0); }
  // Something thrown (a pumpkin, which also knocks back; a fish, which also stuns).
  for (const kind of ['pumpkin', 'fish']) {
    const w = pair('wolf', 5, phase, who); delete w.where[2]; const z0 = w.p(2).st.z; w.p(1).st.carry = ITEMS[kind].id;
    w.step({ 1: [BTN.attack, 0, 0.06] }, 2); w.step({ 1: [0, 0, 0.06] }, 30);
    says(`a thrown ${kind}`, w, hurt(w) > 0); ok(`${tag} the ${kind} is thrown and lands all the same`, w.ev.some((e) => e[0] === 'thr') && w.ev.some((e) => e[0] === 'splat'));
    if (!live) ok(`${tag} the ${kind} knocks nobody back and stuns nobody`, Math.abs(w.p(2).st.z - z0) < 0.3 && w.p(2).st.stunT <= 0, `${w.p(2).st.z - z0} ${w.p(2).st.stunT}`);
  }
  // Bees.
  { const w = pair('wolf', 6, phase, who), q = w.p(2).st; w.g.swarms.push({ x: q.x, y: q.y + 0.8, z: q.z, t: SWARM.t, next: SWARM.every, team: w.p(1).team, owner: 1 }); w.step({}, 45); says('bees', w, hurt(w) > 0); }
}
// The horn ends it: the same arrow that did nothing a moment before lands once the battle has begun.
{
  const w = pair('fox', 8, 'prep', 1); w.g.phaseT = 2.2;
  w.step({ 1: [BTN.attack, 0, 0.02] }, 30); w.step({ 1: [0, 0, 0.02] }, 25); ok('before the horn, no harm', w.g.phase === 'prep' && !hurt(w), `${w.g.phase} ${hurt(w)}`);
  w.step({}, 40); ok('the horn sounds', w.g.phase === 'live' && w.ev.some((e) => e[0] === 'phase' && e[1] === 'live'));
  w.step({ 1: [BTN.attack, 0, 0.02] }, 30); w.step({ 1: [0, 0, 0.02] }, 30); ok('after it, the arrow lands', hurt(w) > 0, hurt(w));
}
// A creature can still come to grief by its own doing while the battle musters (the scratch tools' way of
// knocking someone down goes on working, too).
{ const w = pair('wolf', 5, 'prep', 0), P = w.p(2); w.g.damage(P, w.p(1), 30, 'wolf', { dev: true }); ok('the dev command still hurts', P.hp === w.hp - 30, P.hp); }
console.log(fails ? `${fails} of ${n} FAILED` : `all ${n} checks pass`); process.exit(0);
