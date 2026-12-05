// Do blows and arrows land on what the player saw? A lagging player aims dead at a foe running past, as drawn on
// their screen (line delay + playback delay), and strikes or shoots. Arg: repo root, one-way delay ms, playback delay ms.
const root = process.argv[2], one = +(process.argv[3] || 45), back = +(process.argv[4] || 130); const { Game } = await import(root + '/server/game.js'); const { BTN } = await import(root + '/shared/sim.js'); const { SPECIES, EYE_H } = await import(root + '/shared/species.js'); const { groundHeight } = await import(root + '/shared/terrain.js'); const noop = () => {};
function trial(sp, dist, speed, lead) {
  const g = new Game(new Proxy({}, { get: () => noop })); g.addPlayer({ id: 1, name: 'a', team: 0, species: sp }); g.addPlayer({ id: 2, name: 'b', team: 1, species: 'wolf' }); g.phase = 'live'; g.phaseT = 300; const A = g.players.get(1), B = g.players.get(2); let hits = 0, shots = 0; const dm = g.damage.bind(g); g.damage = (Q, P, d, c, o) => { if (Q === B && P === A) hits++; }; void dm; let fired = 0; const fa = g.fireArrow.bind(g); g.fireArrow = (P, c) => { fa(P, c); fired++; };
  const X = 20, Z = 48, track = []; let seq = 0; const q = []; let fireAt = 60, press = false;
  for (let n = 0; n < 900; n++) {
    const now = g.time * 1000; B.alive = true; B.hp = 999; const phase = (n % 120) / 30; const bx = X + (phase - 2) * speed; Object.assign(B.st, { x: bx, z: Z - dist, y: groundHeight(bx, Z - dist) + 0.02, vx: 0, vz: 0, vy: 0, onGround: true });
    track.push({ t: now, x: bx }); Object.assign(A.st, { x: X, z: Z, y: groundHeight(X, Z) + 0.02, vx: 0, vz: 0, vy: 0, onGround: true });
    // What the player sees now: the foe as it was (one-way delay + playback delay) ago.
    const vt = now - one - back; const s = [...track].reverse().find((k) => k.t <= vt) || track[0]; const f = dist / SPECIES[sp].weapon.speedMax || 0; const ax = s.x + (sp === 'fox' && lead ? speed * f : 0);
    const inWin = Math.abs(s.x - X) < (sp === 'fox' ? 3 : 0.35); const dx = ax - X, dz = -dist, yaw = Math.atan2(-dx, -dz), ey = A.st.y + EYE_H, ty = B.st.y + 0.95, dh = Math.hypot(dx, dz); const pitch = Math.atan2(ty - ey, dh) + (sp === 'fox' ? 0.5 * 9.8 * f * f / dh : 0);
    let b = 0; if (sp === 'fox') { const st = A.st; if (st.draw < 0.84 || !inWin) b = BTN.attack; else { shots++; } if (!inWin && st.draw >= 0.84) b = BTN.attack; } else { const w = SPECIES[sp].weapon.windup; const when = (s.x - X) + speed * (w + 0.0); if (when > -0.2 && when < 0.12 + speed / 30 && !press) { b = BTN.attack; press = true; shots++; } if (phase < 0.2) press = false; }
    q.push({ at: now + one, m: [[++seq, 0, 0, yaw, pitch, b, A.spawnN]], v: Math.round(vt) }); while (q.length && q[0].at <= now) { const k = q.shift(); g.queueInput(1, k.m, process.env.OLD ? undefined : k.v); }
    g.step(); g.events = [];
  }
  return [hits, sp === 'fox' ? fired : shots];
}
const out = []; for (const [sp, d, v] of [['wolf', 2.0, 5], ['badger', 2.2, 5], ['hare', 1.7, 6], ['fox', 18, 5], ['fox', 30, 5]]) { const [h, s] = trial(sp, d, v, true); out.push(`${sp}@${d}m ${h}/${s}`); }
console.log(process.env.OLD ? 'judged now   ' : 'judged as seen', `delay ${one}+${back}ms:`, out.join('  '));
