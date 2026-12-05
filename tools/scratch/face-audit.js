// How squarely a weapon's striking face meets its blow: the angle between the head's axis and the way the head is
// travelling, through each strike, in both views. 0 = face on, 90 = flat of the side.
import * as THREE from 'three';
import { makeCreature, animateCreature } from '../../client/src/art/motion.js';
import { initToon } from '../../client/src/art/toon.js';
import { LOOKS } from '../../client/src/art/palette.js';
import { Viewmodel } from '../../client/src/render/viewmodel.js';
import { SPECIES, swingDef } from '../../shared/species.js';
initToon();
const V = (x, y, z) => new THREE.Vector3(x, y, z), deg = (r) => Math.round((r * 180) / Math.PI);
const HEADZ = { badger: 0.68, mole: 0.56, wolf: 0.6 }, AX = { badger: window.BADGER_AXIS || 'y', mole: 'y', wolf: 'y' };
const out = {};
const score = (rows, hit) => { const r = []; for (let i = 1; i < rows.length - 1; i++) { const v = rows[i + 1].p.clone().sub(rows[i - 1].p), h = rows[i].h; const sp = v.length() / (rows[i + 1].t - rows[i - 1].t); v.addScaledVector(h, -v.dot(h)).normalize(); r.push({ t: rows[i].t, sp, v, ang: deg(Math.acos(Math.min(1, Math.abs(v.dot(rows[i].f))))), h }); } return r; };
for (const sp of ['badger', 'mole', 'wolf']) {
  const s = LOOKS[sp].scale, off = V(0, 0, HEADZ[sp] * (sp === 'wolf' ? 1 : s)), ax = AX[sp] === 'x' ? V(1, 0, 0) : V(0, 1, 0);
  for (const step of [0, 1, 2, 3]) {
    const d = swingDef(SPECIES[sp].weapon, step), name = sp + ' ' + 'ABCL'[step];
    { // others' view
      const c = makeCreature(sp, 0), rows = []; let t = 0;
      const st = (o) => ({ t, phase: 0, speed: 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.5, draw: 0, relT: -1, blocking: false, stunned: false, charging: false, deadT: -1, pitch: 0, air: false, landT: 9, hurtT: 9, downT: -1, upT: 9, fall: 'back', vf: 0, vs: 0, yawRate: 0, dt: 1 / 120, ...o });
      const tick = (o) => { t += 1 / 120; animateCreature(c, st(o)); c.root.updateMatrixWorld(true); };
      for (let i = 0; i < 120; i++) tick({});
      if (step === 3) for (let i = 0; i < 80; i++) tick({ lungeC: true, lungeCT: i / 120 });
      const w = c.parts ? c.parts.handR : c.bones.wpnR;
      for (let u = 0; u < d.windup + d.recover; u += 1 / 120) { tick({ swingT: u, swingN: 1, combo: step, windup: d.windup, recover: d.recover, lunging: step === 3 && u < 0.2 }); const q = w.getWorldQuaternion(new THREE.Quaternion()); rows.push({ t: u, p: w.localToWorld(off.clone()), f: ax.clone().applyQuaternion(q), h: V(0, 0, 1).applyQuaternion(q) }); }
      const r = score(rows); const n = V(0, 0, 0); for (const x of r) if (x.t > d.windup - 0.06 && x.t < d.windup + 0.11) n.add(x.h.clone().cross(x.v).multiplyScalar(x.sp)); n.normalize(); const fast = r.filter((x) => x.sp > 3), at = r.reduce((a, b) => (Math.abs(b.t - d.windup) < Math.abs(a.t - d.windup) ? b : a));
      out['3rd ' + name] = { n: n.toArray().map((x) => +x.toFixed(2)),  hit: at.ang, sp: +at.sp.toFixed(1), v: at.v.toArray().map((x) => +x.toFixed(2)), haft: at.h.toArray().map((x) => +x.toFixed(2)), strike: fast.map((x) => `${x.t.toFixed(2)}:${x.ang}`).filter((_, i) => i % 3 === 0).join(' ') };
    }
    { // your own
      const scene = new THREE.Scene(), vm = new Viewmodel(scene); vm.set(sp, 0); const rows = []; let t = 0;
      const base = { species: sp, onGround: true, vy: 0, swing: -1, swingN: 0, combo: 0, blocking: false, chargeT: 0, draw: 0, lungeC: -1, lungeK: 1, nockT: 0, build: -1, kickT: -1, stunT: 0 };
      const tick = (o) => { t += 1 / 120; vm.update({ ...base, ...o }, 0, t); scene.updateMatrixWorld(true); };
      for (let i = 0; i < 60; i++) tick({});
      if (step === 3) for (let i = 0; i < 80; i++) tick({ lungeC: i / 120 });
      const arm = vm.cur.armR, bl = arm.userData.blade, o2 = off.clone().multiplyScalar({ wolf: 0.78, badger: 0.72, mole: 0.8 }[sp]);
      for (let u = 0; u < d.windup + d.recover; u += 1 / 120) { tick({ swing: u, swingN: 1, combo: step }); const q = bl.getWorldQuaternion(new THREE.Quaternion()); rows.push({ t: u, p: bl.localToWorld(o2.clone()), f: ax.clone().applyQuaternion(q), h: V(0, 0, 1).applyQuaternion(q) }); }
      const r = score(rows), fast = r.filter((x) => x.sp > 2), at = r.reduce((a, b) => (Math.abs(b.t - d.windup) < Math.abs(a.t - d.windup) ? b : a));
      out['1st ' + name] = { hit: at.ang, sp: +at.sp.toFixed(1), v: at.v.toArray().map((x) => +x.toFixed(2)), haft: at.h.toArray().map((x) => +x.toFixed(2)), strike: fast.map((x) => `${x.t.toFixed(2)}:${x.ang}`).filter((_, i) => i % 3 === 0).join(' ') };
    }
  }
}
window.OUT = out;
