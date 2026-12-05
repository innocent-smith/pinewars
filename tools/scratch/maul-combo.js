// A creature (window.SP, default the badger) through a quick A, B, C combo and then the charged leap, at 120 Hz: the fastest each arm bone moves, and when.
import * as THREE from 'three';
import { makeCreature, animateCreature } from '../../client/src/art/motion.js';
import { initToon } from '../../client/src/art/toon.js';
import { SPECIES, swingDef, COMBO } from '../../shared/species.js';
initToon();
const SP = window.SP || 'badger', c = makeCreature(SP, 0), w = SPECIES[SP].weapon; let t = 0;
const base = (o) => ({ t, phase: 0, speed: 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.5, draw: 0, relT: -1, blocking: false, stunned: false, charging: false, deadT: -1, pitch: 0, air: false, landT: 9, hurtT: 9, downT: -1, upT: 9, fall: 'back', vf: 0, vs: 0, yawRate: 0, dt: 1 / 120, ...o });
const names = ['armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'wpnR', 'wpnL'], last = {}, top = {};
const tick = (o, label) => { t += 1 / 120; animateCreature(c, base(o)); c.root.updateMatrixWorld(true); for (const n of names) { const b = c.bones[n]; if (!b) continue; const p = b.getWorldPosition(new THREE.Vector3()); if (last[n]) { const v = p.distanceTo(last[n]) * 120; if (!top[n] || v > top[n].v) top[n] = { v: +v.toFixed(1), at: label }; if (window.WATCH === n && (window.WIN ? new RegExp(window.WIN) : /^(B 0\.[4-9]|C 0\.0)/).test(label)) (window.TRACE ||= []).push(label + ':' + v.toFixed(1)); } last[n] = p; } };
for (let i = 0; i < 120; i++) tick({}, 'rest');
let n = 1;
for (const step of [0, 1, 2]) { const d = swingDef(w, step), end = step < 2 ? d.windup + d.recover * 0.5 : d.windup + d.recover + 0.3; for (let u = 0; u < end; u += 1 / 120) tick(u < d.windup + d.recover ? { swingT: u, swingN: n, combo: step, windup: d.windup, recover: d.recover } : {}, 'ABC'[step] + ' ' + u.toFixed(2)); n++; }
for (let i = 0; i < 80; i++) tick({ lungeC: true, lungeCT: i / 120 }, 'charge ' + (i / 120).toFixed(2));
{ const d = swingDef(w, 3); for (let u = 0; u < d.windup + d.recover; u += 1 / 120) tick({ swingT: u, swingN: n, combo: 3, windup: d.windup, recover: d.recover }, 'L ' + u.toFixed(2)); }
window.OUT = { ...top, trace: { v: (window.TRACE || []).join(' '), at: '' } };
