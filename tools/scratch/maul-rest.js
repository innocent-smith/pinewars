// How far the maul's head turns in the paws from its resting hold into each blow, both views: the roll (about the haft)
// it's held at standing still, then through the swing; also the roll the blow's own face would want at the rest pose.
import * as THREE from 'three';
import { makeCreature, animateCreature } from '../../client/src/art/motion.js';
import { initToon } from '../../client/src/art/toon.js';
import { Viewmodel } from '../../client/src/render/viewmodel.js';
import { SPECIES, swingDef } from '../../shared/species.js';
initToon();
const deg = (r) => Math.round((r * 180) / Math.PI), sp = 'badger', out = {};
const wrap = (a) => { a = ((a % Math.PI) + Math.PI) % Math.PI; return a > Math.PI / 2 ? a - Math.PI : a; }; // half a turn is no turn
for (const step of [0, 1, 2]) {
  const d = swingDef(SPECIES[sp].weapon, step), name = 'ABC'[step];
  {
    const c = makeCreature(sp, 0); let t = 0;
    const st = (o) => ({ t, phase: 0, speed: 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.5, draw: 0, relT: -1, blocking: false, stunned: false, charging: false, deadT: -1, pitch: 0, air: false, landT: 9, hurtT: 9, downT: -1, upT: 9, fall: 'back', vf: 0, vs: 0, yawRate: 0, dt: 1 / 120, ...o });
    const tick = (o) => { t += 1 / 120; animateCreature(c, st(o)); c.root.updateMatrixWorld(true); };
    for (let i = 0; i < 240; i++) tick({});
    const rest = c.m.roll.at; let want;
    const row = []; for (let u = 0; u < d.windup; u += 1 / 120) { tick({ swingT: u, swingN: 1, combo: step, windup: d.windup, recover: d.recover }); row.push(c.m.roll.at); want ??= c.m.roll.want; }
    const at = (f) => deg(wrap(row[Math.min(row.length - 1, Math.round(f * (row.length - 1)))] - rest));
    out['3rd ' + name] = `rest ${deg(rest)}  face-at-rest wants ${deg(wrap(want - rest))} off rest   turn by 25% ${at(0.25)}  50% ${at(0.5)}  hit ${at(1)}`;
  }
  {
    const scene = new THREE.Scene(), vm = new Viewmodel(scene); vm.set(sp, 0); let t = 0;
    const base = { species: sp, onGround: true, vy: 0, swing: -1, swingN: 0, combo: 0, blocking: false, chargeT: 0, draw: 0, lungeC: -1, lungeK: 1, nockT: 0, build: -1, kickT: -1, stunT: 0 };
    const tick = (o) => { t += 1 / 120; vm.update({ ...base, ...o }, 0, t); scene.updateMatrixWorld(true); };
    for (let i = 0; i < 120; i++) tick({});
    const rest = vm.roll.at; let want;
    const row = []; for (let u = 0; u < d.windup; u += 1 / 120) { tick({ swing: u, swingN: 1, combo: step }); row.push(vm.roll.at); want ??= vm.roll.want; }
    const at = (f) => deg(wrap(row[Math.min(row.length - 1, Math.round(f * (row.length - 1)))] - rest));
    out['1st ' + name] = `rest ${deg(rest)}  face-at-rest wants ${deg(wrap(want - rest))} off rest   turn by 25% ${at(0.25)}  50% ${at(0.5)}  hit ${at(1)}`;
  }
}
window.OUT = out;
