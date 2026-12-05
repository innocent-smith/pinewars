// A sheet of the knocked-down animation: the fall each way over time, or every creature crawling.
import * as THREE from 'three';
import { makeCreature, animateCreature } from '../../client/src/art/motion.js';
import { initToon, tickToon } from '../../client/src/art/toon.js';
import { SPECIES, SPECIES_IDS, swingDef } from '../../shared/species.js';
const q = new URLSearchParams(location.search), mode = q.get('mode') || 'fall', only = q.get('sp') || 'wolf';
const T = [0.12, 0.25, 0.38, 0.6, 0.9, 1.05, 1.2, 1.6], UP = [0.12, 0.25, 0.4];
const rows = mode === 'maul' ? ['front', 'side', 'back'] : mode === 'kick' ? ['side', 'front', 'back'] : mode === 'fall' ? ['back', 'front', 'left', 'right'] : mode === 'out' ? ['back', 'front'] : SPECIES_IDS;
const cols = mode === 'maul' ? 8 : mode === 'kick' ? 9 : mode === 'fall' ? T.length + UP.length : mode === 'out' ? 6 : 6, CW = mode === 'maul' ? 260 : 220, CH = mode === 'maul' ? 270 : 200, FROM = +(q.get('from') || 0);
const canvas = document.createElement('canvas'); canvas.width = CW * cols; canvas.height = CH * rows.length; document.body.style.margin = '0'; document.body.appendChild(canvas);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); r.outputColorSpace = THREE.SRGBColorSpace; r.setClearColor('#efe2c2'); r.autoClear = false; r.clear(); initToon();
const scene = new THREE.Scene(); const sun = new THREE.DirectionalLight('#fff1d2', 2.3); sun.position.set(-3, 5, 4); scene.add(sun, new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.25));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ color: '#b9c48a' })); ground.rotation.x = -Math.PI / 2; scene.add(ground);
const cam = new THREE.PerspectiveCamera(30, CW / CH, 0.1, 30); r.setScissorTest(true); tickToon(0.1);
const base = () => ({ t: 0.35, phase: 0, speed: 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.5, draw: 0, relT: -1, blocking: false, stunned: false, charging: false, deadT: -1, pitch: 0, air: false, landT: 9, hurtT: 9, downT: -1, upT: 9, fall: 'back' });
function shoot(c, col, row, ang, yaw) { const D = mode === 'maul' ? 4.1 : 4.6; cam.position.set(Math.sin(ang) * D, mode === 'maul' ? 1.5 : 2.1, Math.cos(ang) * D); cam.lookAt(0, mode === 'maul' ? 0.75 : 0.5, 0); const x = col * CW, y = (rows.length - 1 - row) * CH; r.setViewport(x, y, CW, CH); r.setScissor(x, y, CW, CH); r.render(scene, cam); }
// Run a creature through its life in 1/30 s steps up to the moment wanted.
function at(sp, fall, downT, upT, opt = {}) { const c = makeCreature(sp, opt.team || 0); let t = 0.35; const yaw = opt.yaw ?? 0.6; const step = (o) => { t += 1 / 30; c.root.rotation.y = yaw; animateCreature(c, { ...base(), t, fall, phase: opt.ph ? opt.ph + t * 4 : 0, speed: opt.speed || 0, ...o }); }; for (let i = 0; i < 8; i++) step({}); for (let d = 0; d <= downT; d += 1 / 30) step({ downT: d }); if (upT != null) for (let u = 0; u <= upT; u += 1 / 30) step({ upT: u }); if (opt.dead) for (let u = 0; u <= opt.dead; u += 1 / 30) step({ downT: downT + u, deadT: u }); return c; }
rows.forEach((row, ri) => {
  if (mode === 'maul') {
    const sw = (step, at) => (c, step1) => { const d = swingDef(SPECIES.badger.weapon, step); for (let u = 0; u <= at * (d.windup + d.recover) + 1e-6; u += 1 / 60) step1({ swingT: u, swingN: 1, combo: step, windup: d.windup, recover: d.recover, lunging: step === 3 }); };
    const land = (step, off) => (c, step1) => { const d = swingDef(SPECIES.badger.weapon, step); for (let u = 0; u <= d.windup + off; u += 1 / 60) step1({ swingT: u, swingN: 1, combo: step, windup: d.windup, recover: d.recover, lunging: step === 3, air: step === 3 && u < d.windup }); };
    const hold = (o, secs = 0.6) => (c, step1) => { for (let u = 0; u < secs; u += 1 / 60) step1(typeof o === 'function' ? o(u) : o); };
    const moves = [hold({}), hold({ speed: 4.5, phase: 1.2 }), hold({ speed: 4.5, phase: 4.3 }), hold({ blocking: true }), hold({ charging: true, speed: 9, phase: 1 }), land(0, -0.16), land(0, -0.08), land(0, 0), land(0, 0.08), land(0, 0.2), land(1, -0.12), land(1, 0), land(1, 0.2), land(2, -0.12), land(2, 0), land(2, 0.25), hold((u) => ({ lungeC: true, lungeCT: u })), land(3, -0.1), land(3, 0), land(3, 0.2), hold((u) => ({ building: true, buildT: u + 0.15 })), hold((u) => ({ cheer: 1, cheerT: u }))];
    moves.slice(FROM, FROM + 8).forEach((m, ci) => { const c = makeCreature('badger', 0); let t = 0.35; const step1 = (o) => { t += 1 / 60; c.root.rotation.y = 0; animateCreature(c, { ...base(), t, ...o }); }; for (let i = 0; i < 20; i++) step1({}); m(c, step1); scene.add(c.root); shoot(c, ci, ri, [0.25, 1.35, 2.8][ri]); scene.remove(c.root); });
  } else if (mode === 'kick') [0.02, 0.06, 0.1, 0.14, 0.18, 0.24, 0.3, 0.36, 0.42].forEach((k, ci) => { const c = makeCreature('fox', 0); let t = 0.35; const step = (o) => { t += 1 / 30; c.root.rotation.y = 0; animateCreature(c, { ...base(), t, ...o }); }; for (let i = 0; i < 10; i++) step({}); for (let u = 0; u <= k; u += 1 / 60) { t -= 1 / 60; step({ kickT: u }); } scene.add(c.root); shoot(c, ci, ri, [1.4, 0.4, 2.7][ri]); scene.remove(c.root); });
  else if (mode === 'fall') [...T.map((d) => at(only, row, d)), ...UP.map((u) => at(only, row, 2, u))].forEach((c, ci) => { scene.add(c.root); shoot(c, ci, ri, 0.9); scene.remove(c.root); });
  else if (mode === 'out') [0.1, 0.3, 0.6].forEach((d, ci) => { for (const [k, downT] of [[0, 0.5], [1, 3]]) { const c = at(only, row, downT, null, { dead: d }); scene.add(c.root); shoot(c, ci + k * 3, ri, 0.9); scene.remove(c.root); } });
  else [[0, 0.9, 0], [0.8, 0.9, 1.3], [1.6, 0.9, 1.3], [0.8, 2.6, 1.3], [0.8, 0, 1.3], [0.8, Math.PI, 1.3]].forEach(([ph, ang, speed], ci) => { const c = at(row, 'back', 3 + ph, null, { ph: 1, speed, yaw: 0 }); scene.add(c.root); shoot(c, ci, ri, ang); scene.remove(c.root); });
});
window.READY = true;
