// Does the maul's head drive at the foe? Through each badger blow, both views: at each moment, the angle between the
// way the head is going and the way to the foe ("aim", 0 = straight at them), and between its face and the way it's
// going ("face", 0 = face first). Others' view: the foe's chest 1.9 m ahead. Own view: straight into the screen.
import * as THREE from 'three';
import { makeCreature, animateCreature } from '../../client/src/art/motion.js';
import { initToon } from '../../client/src/art/toon.js';
import { LOOKS } from '../../client/src/art/palette.js';
import { Viewmodel } from '../../client/src/render/viewmodel.js';
import { SPECIES, swingDef } from '../../shared/species.js';
import { swingPhase } from '../../client/src/art/creature3d.js';
initToon();
const V = (x, y, z) => new THREE.Vector3(x, y, z), deg = (r) => Math.round((r * 180) / Math.PI);
const sp = window.SP || 'badger', s = LOOKS[sp].scale, HZ = { badger: 0.68, mole: 0.56, wolf: 0.6 }[sp] * (sp === 'wolf' ? 1 : s), FOE = V(0, 1.0, 1.9);
const out = {};
function score(rows, d, step, foeOf) {
  const heavy = step === 2 || step === 3, strikeT = heavy ? 0.15 : 0.11, followT = heavy ? 0.18 : 0.13, wEnd = Math.max(0.03, d.windup - strikeT / 2);
  const res = [];
  for (let i = 1; i < rows.length - 1; i++) {
    const v = rows[i + 1].p.clone().sub(rows[i - 1].p), dt = rows[i + 1].t - rows[i - 1].t, spd = v.length() / dt; v.normalize();
    const to = foeOf(rows[i].p);
    res.push({ t: rows[i].t, spd, aim: deg(v.angleTo(to)), face: deg(Math.acos(Math.min(1, Math.abs(v.dot(rows[i].f))))), haft: rows[i].h, p: rows[i].p, v });
  }
  const at = (t) => res.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  const fast = res.filter((x) => x.t >= wEnd && x.t <= wEnd + strikeT + followT * 0.6);
  const w = fast.reduce((a, x) => a + x.spd, 0), aimAvg = Math.round(fast.reduce((a, x) => a + x.aim * x.spd, 0) / w), faceAvg = Math.round(fast.reduce((a, x) => a + x.face * x.spd, 0) / w);
  const f = (x) => `${x.aim}/${x.face}`;
  return { hit: f(at(d.windup)), key: f(at(wEnd + strikeT)), aimAvg, faceAvg, path: fast.filter((_, i) => i % 3 === 0).map((x) => `${x.t.toFixed(2)} ${x.aim}/${x.face} v${x.v.toArray().map((n) => n.toFixed(1)).join(',')} h${x.haft.toArray().map((n) => n.toFixed(1)).join(',')} p${x.p.toArray().map((n) => n.toFixed(2)).join(',')}`) };
}
for (const step of [0, 1, 2, 3]) {
  const d = swingDef(SPECIES[sp].weapon, step), name = 'ABCL'[step];
  {
    const c = makeCreature(sp, 0), rows = []; let t = 0;
    const st = (o) => ({ t, phase: 0, speed: 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.5, draw: 0, relT: -1, blocking: false, stunned: false, charging: false, deadT: -1, pitch: 0, air: false, landT: 9, hurtT: 9, downT: -1, upT: 9, fall: 'back', vf: 0, vs: 0, yawRate: 0, dt: 1 / 120, ...o });
    const tick = (o) => { t += 1 / 120; animateCreature(c, st(o)); c.root.updateMatrixWorld(true); };
    for (let i = 0; i < 120; i++) tick({});
    if (step === 3) for (let i = 0; i < 80; i++) tick({ lungeC: true, lungeCT: i / 120 });
    const w = c.bones.wpnR;
    for (let u = 0; u < d.windup + d.recover; u += 1 / 120) { tick({ swingT: u, swingN: 1, combo: step, windup: d.windup, recover: d.recover }); const q = w.getWorldQuaternion(new THREE.Quaternion()); rows.push({ t: u, p: w.localToWorld(V(0, 0, HZ)), f: V(0, 1, 0).applyQuaternion(q), h: V(0, 0, 1).applyQuaternion(q) }); }
    out['3rd ' + name] = score(rows, d, step, (p) => FOE.clone().sub(p).normalize());
  }
  {
    const scene = new THREE.Scene(), vm = new Viewmodel(scene); vm.set(sp, 0); const rows = []; let t = 0;
    const base = { species: sp, onGround: true, vy: 0, swing: -1, swingN: 0, combo: 0, blocking: false, chargeT: 0, draw: 0, lungeC: -1, lungeK: 1, nockT: 0, build: -1, kickT: -1, stunT: 0 };
    const tick = (o) => { t += 1 / 120; vm.update({ ...base, ...o }, 0, t); scene.updateMatrixWorld(true); };
    for (let i = 0; i < 60; i++) tick({});
    if (step === 3) for (let i = 0; i < 80; i++) tick({ lungeC: i / 120 });
    const bl = vm.cur.armR.userData.blade, o2 = V(0, 0, HZ * 0.72);
    for (let u = 0; u < d.windup + d.recover; u += 1 / 120) { tick({ swing: u, swingN: 1, combo: step }); const q = bl.getWorldQuaternion(new THREE.Quaternion()); rows.push({ t: u, p: bl.localToWorld(o2.clone()), f: V(0, 1, 0).applyQuaternion(q), h: V(0, 0, 1).applyQuaternion(q) }); }
    out['1st ' + name] = score(rows, d, step, () => V(0, 0, -1));
  }
}
window.OUT = out;
