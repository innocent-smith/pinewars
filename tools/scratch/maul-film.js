// The badger's blows frame by frame, with a wolf standing 1.9 m in front. ?step=1&view=foe|side|behind&n=10&sp=badger
import * as THREE from 'three';
import { makeCreature, animateCreature } from '../../client/src/art/motion.js';
import { initToon, tickToon } from '../../client/src/art/toon.js';
import { SPECIES, swingDef } from '../../shared/species.js';
const q = new URLSearchParams(location.search), step = +(q.get('step') || 0), view = q.get('view') || 'foe', N = +(q.get('n') || 10), CW = +(q.get('w') || 320), CH = +(q.get('h') || 300), sp = q.get('sp') || 'badger', ahead = +(q.get('ahead') || 1.9);
const canvas = document.createElement('canvas'); canvas.width = CW * N; canvas.height = CH; document.body.style.margin = '0'; document.body.appendChild(canvas);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); r.outputColorSpace = THREE.SRGBColorSpace; r.setClearColor('#cfd8c4'); r.autoClear = false; r.clear(); initToon(); tickToon(0.1);
const scene = new THREE.Scene(); const sun = new THREE.DirectionalLight('#fff1d2', 2.3); sun.position.set(-3, 5, 4); scene.add(sun, new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.25));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshBasicMaterial({ color: '#b3bf86' })); ground.rotation.x = -Math.PI / 2; scene.add(ground);
const cam = new THREE.PerspectiveCamera(view === 'foe' ? 60 : 32, CW / CH, 0.05, 40); r.setScissorTest(true);
const base = (t) => ({ t, phase: 0, speed: 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.5, draw: 0, relT: -1, blocking: false, stunned: false, charging: false, deadT: -1, pitch: 0, air: false, landT: 9, hurtT: 9, downT: -1, upT: 9, fall: 'back', vf: 0, vs: 0, yawRate: 0, dt: 1 / 120 });
const c = makeCreature(sp, 0); scene.add(c.root);
const foe = makeCreature('wolf', 1), fg = new THREE.Group(); fg.add(foe.root); fg.position.set(0, 0, ahead); fg.rotation.y = Math.PI; if (view !== 'foe') scene.add(fg);
const d = swingDef(SPECIES[sp].weapon, step), heavy = step >= 2, sT = heavy ? 0.15 : 0.11, fT = heavy ? 0.18 : 0.13, wE = Math.max(0.03, d.windup - sT / 2);
const t0 = +(q.get('from') ?? wE - 0.05), t1 = +(q.get('to') ?? wE + sT + fT);
let t = 0; const tick = (o) => { t += 1 / 120; animateCreature(c, { ...base(t), ...(q.get('block') ? { blocking: true } : {}), ...o }); animateCreature(foe, base(t)); scene.updateMatrixWorld(true); };
for (let i = 0; i < 120; i++) tick({});
if (step === 3) for (let i = 0; i < 80; i++) tick({ lungeC: true, lungeCT: i / 120 });
let u = 0; window.TIMES = [];
// ?combo=1: A, B and C chained as fast as they'll go, the whole run sampled.
const plan = []; { let at = 0; for (const st of [0, 1, 2]) { const dd = swingDef(SPECIES[sp].weapon, st); plan.push([at, st, dd]); at += st < 2 ? dd.windup + dd.recover * 0.5 : dd.windup + dd.recover; } plan.end = at; }
const combo = q.get('combo'), T0 = combo ? 0 : t0, T1 = combo ? plan.end : t1;
const stateAt = (u) => { if (!combo) return { swingT: u, swingN: 1, combo: step, windup: d.windup, recover: d.recover }; let p = plan[0]; for (const x of plan) if (u >= x[0]) p = x; return { swingT: u - p[0], swingN: p[1] + 1, combo: p[1], windup: p[2].windup, recover: p[2].recover }; };
for (let k = 0; k < N; k++) {
  const at = T0 + ((T1 - T0) * k) / (N - 1);
  while (u < at) { tick(stateAt(u)); u += 1 / 120; }
  { const wq = c.bones.wpnR.getWorldQuaternion(new THREE.Quaternion()), f = new THREE.Vector3(0, 1, 0).applyQuaternion(wq), h = new THREE.Vector3(0, 0, 1).applyQuaternion(wq); window.TIMES.push(at.toFixed(2) + (Math.abs(at - d.windup) < 0.02 ? '*' : '') + (q.get('dbg') ? ` f${f.toArray().map((x) => x.toFixed(2))} h${h.toArray().map((x) => x.toFixed(2))}` : '')); }
  if (view === 'foe') { cam.position.set(0.15, 1.45, ahead); cam.lookAt(0, 1.0, 0); }
  else if (view === 'side') { cam.position.set(-4.6, 1.3, ahead / 2); cam.lookAt(0, 1.0, ahead / 2); }
  else if (view === 'behind') { cam.position.set(-1.6, 2.2, -3.2); cam.lookAt(0, 1.0, ahead / 2); }
  else { cam.position.set(3.4, 1.6, 2.6); cam.lookAt(0, 1.0, ahead / 2); }
  r.setViewport(k * CW, 0, CW, CH); r.setScissor(k * CW, 0, CW, CH); r.render(scene, cam);
}
window.READY = true;
