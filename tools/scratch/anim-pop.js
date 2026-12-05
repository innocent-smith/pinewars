// Plays combo / hold / lunge inputs through the sim, poses a third-person creature at 60 fps the way the
// renderer does, and reports the biggest single-frame turn of each arm and the body (degrees).
import { makeCreature, animateCreature } from '../../client/src/art/motion.js';
import { initToon } from '../../client/src/art/toon.js';
import { SPECIES, swingDef } from '../../shared/species.js';
import { stepPlayer, newPlayerState, BTN, SIM_DT } from '../../shared/sim.js';
initToon();
const flat = { move(p, dt) { p.x += p.vx * dt; p.z += p.vz * dt; p.y = 0; p.vy = 0; p.onGround = true; } };
window.pops = (sp, script, secs) => {
  const c = makeCreature(sp, 0), w = SPECIES[sp].weapon, p = newPlayerState(sp, 0, 0, 0, 0); p.onGround = true;
  let lastN = p.swingN, swingAt = -1, lungeAt = -1, simT = 0; const max = {}; const prev = {}; const worst = {};
  const D = (q) => q.clone();
  for (let f = 0; f < secs * 60; f++) {
    const t = f / 60;
    while (simT <= t) { stepPlayer(p, { mx: 0, mz: 0, yaw: 0, pitch: 0, b: script(Math.round(simT / SIM_DT)) ? BTN.attack : 0 }, flat, SIM_DT); p.x = p.z = 0; simT += SIM_DT; }
    if (p.swingN !== lastN) { swingAt = t; lastN = p.swingN; }
    const step = p.combo | 0, sd = swingDef ? swingDef(w, step) : { windup: w.windup, recover: w.recover };
    const lc = p.lungeC >= 0; if (lc) { if (lungeAt < 0) lungeAt = t; swingAt = -1; } else lungeAt = -1;
    let swingT = swingAt >= 0 ? t - swingAt : -1; if (swingT > sd.windup + sd.recover) { swingAt = -1; swingT = -1; }
    animateCreature(c, { t: 2 + t, phase: 0, speed: 0, swingT, swingN: p.swingN, combo: step, windup: sd.windup, recover: sd.recover, lungeC: lc, lungeCT: t - lungeAt, lunging: p.lungeT > 0 && step === 3, draw: 0, relT: -1, deadT: -1, landT: 9, hurtT: 9, pitch: 0, vy: p.vy, air: !p.onGround });
    for (const n of ['armL', 'armR', 'body']) { const q = D(c.parts[n].quaternion); if (prev[n]) { const a = prev[n].angleTo(q) * 57.3; if (a > (max[n] || 0)) { max[n] = a; worst[n] = t.toFixed(2); } } prev[n] = q; }
  }
  return Object.fromEntries(Object.entries(max).map(([k, v]) => [k, v.toFixed(0) + '° @' + worst[k]]));
};
window.READY = true;
