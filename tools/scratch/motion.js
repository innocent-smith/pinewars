// Motion sheet: creatures (rows) through one action over time (columns), drawn with the game's own look.
// ?act=run&sp=wolf,fox&view=side&n=10   Acts below. Steps at 1/60 s like the game, with the world moving under them.
import * as THREE from 'three';
import { makeCreature, animateCreature, strideRate } from '../../client/src/art/motion.js';
import { initToon, tickToon } from '../../client/src/art/toon.js';
import { SPECIES, SPECIES_IDS, swingDef } from '../../shared/species.js';
const q = new URLSearchParams(location.search), act = q.get('act') || 'run', LIST = (q.get('sp') || SPECIES_IDS.join(',')).split(','), view = q.get('view') || 'side', N = +(q.get('n') || 10), team = +(q.get('team') || 0), CW = +(q.get('w') || 230), CH = +(q.get('h') || 250), from = +(q.get('from') || 0), span = q.get('span') ? +q.get('span') : null;
const canvas = document.createElement('canvas'); canvas.width = CW * N; canvas.height = CH * LIST.length; document.body.style.margin = '0'; document.body.appendChild(canvas);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); r.outputColorSpace = THREE.SRGBColorSpace; r.setClearColor('#cfd8c4'); r.autoClear = false; r.clear(); initToon();
const scene = new THREE.Scene(); const sun = new THREE.DirectionalLight('#fff1d2', 2.3); sun.position.set(-3, 5, 4); scene.add(sun, new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.25));
// Ground with stripes, fixed in the world, so a sliding foot shows.
const gc = document.createElement('canvas'); gc.width = gc.height = 64; const gx = gc.getContext('2d'); gx.fillStyle = '#b3bf86'; gx.fillRect(0, 0, 64, 64); gx.fillStyle = '#a1ae74'; gx.fillRect(0, 0, 64, 32); const gt = new THREE.CanvasTexture(gc); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(1, 80); gt.colorSpace = THREE.SRGBColorSpace;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4, 40), new THREE.MeshBasicMaterial({ map: gt })); ground.rotation.x = -Math.PI / 2; scene.add(ground);
const cam = new THREE.PerspectiveCamera(26, CW / CH, 0.1, 30); r.setScissorTest(true); tickToon(0.1);
const base = () => ({ t: 0.35, phase: 0, speed: 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.5, draw: 0, relT: -1, blocking: false, stunned: false, charging: false, deadT: -1, pitch: 0, air: false, landT: 9, hurtT: 9, downT: -1, upT: 9, fall: 'back', vf: 0, vs: 0, yawRate: 0, dt: 1 / 60 });
const sw = (step) => (sp, u) => { const d = swingDef(SPECIES[sp].weapon, step); const t = u - 0.05; return t < 0 || t > d.windup + d.recover ? {} : { swingT: t, swingN: 1, combo: step, windup: d.windup, recover: d.recover, lunging: step === 3 && t < 0.2 }; };
const V = (f, s = 0) => (sp) => ({ vf: f * SPECIES[sp].speed, vs: s * SPECIES[sp].speed });
// act: [seconds, state(sp, t), move(sp, t)] ; the stride is worked out from the velocity as in the renderer.
const ACTS = {
  idle: [3, () => ({})], run: [0.8, () => ({}), V(1)], walk: [1.2, () => ({}), V(0.4)], back: [0.8, () => ({}), V(-1)], left: [0.8, () => ({}), V(0, -1)], right: [0.8, () => ({}), V(0, 1)], diag: [0.8, () => ({}), V(0.7, 0.7)],
  start: [0.8, () => ({}), (sp, t) => ({ vf: t < 0.2 ? 0 : SPECIES[sp].speed * Math.min(1, (t - 0.2) / 0.1), vs: 0 })], stop: [0.8, () => ({}), (sp, t) => ({ vf: t > 0.2 ? SPECIES[sp].speed * Math.max(0, 1 - (t - 0.2) / 0.1) : SPECIES[sp].speed, vs: 0 })],
  jump: [1.0, (sp, t) => { const vy = SPECIES[sp].jump, T = 2 * vy / 22, u = t - 0.1; return u > 0 && u < T ? { air: true, y: vy * u - 11 * u * u, vy: vy - 22 * u } : { landT: u >= T ? u - T : 9 }; }, V(0.8)],
  hop: [1.0, (sp, t) => { const vy = SPECIES[sp].jump, T = 2 * vy / 22, u = t - 0.1; return u > 0 && u < T ? { air: true, y: vy * u - 11 * u * u, vy: vy - 22 * u } : { landT: u >= T ? u - T : 9 }; }],
  A: [0.8, sw(0)], B: [0.8, sw(1)], C: [1.1, sw(2)], L: [0.9, sw(3)], LM: [0.8, sw(3), (sp, t) => ({ vf: t > 0.05 && t < 0.25 ? 11 : 0.2, vs: 0 })], runA: [0.8, sw(0), V(0.8)],
  ready: [0.7, (sp, t) => ({ lungeC: true, lungeCT: t })], block: [0.6, (sp, t) => ({ blocking: t > 0.1 })], blockwalk: [0.8, () => ({ blocking: true }), V(0.5)], blockhit: [0.7, (sp, t) => ({ blocking: true, guardHitT: t > 0.1 ? t - 0.1 : 9 })],
  hurt: [0.6, (sp, t) => ({ hurtT: t > 0.05 ? t - 0.05 : 9, hurtPF: -1, hurtPR: 0 })], hurtside: [0.6, (sp, t) => ({ hurtT: t > 0.05 ? t - 0.05 : 9, hurtPF: 0, hurtPR: 1 })],
  dash: [0.6, (sp, t) => ({ abil: 'dash', abilT: t - 0.1, dashing: t > 0.1 && t < 0.3 }), (sp, t) => ({ vf: t > 0.1 && t < 0.3 ? 17 : SPECIES[sp].speed, vs: 0 })], charge: [0.8, () => ({ charging: true }), () => ({ vf: 10.5, vs: 0 })], howl: [1.2, (sp, t) => ({ abil: 'howl', abilT: t - 0.05 })], keg: [0.6, (sp, t) => ({ abil: 'keg', abilT: t - 0.05 })], smoke: [0.6, (sp, t) => ({ abil: 'smoke', abilT: t - 0.05 })],
  own: [2.4, (sp, t) => ({ fidget: 'own', fidgetT: t })], kick: [0.5, (sp, t) => ({ kickT: t })], nock: [1.3, (sp, t) => ({ nocking: true, nockU: Math.min(1, t / 1.3) })], draw: [1.1, (sp, t) => ({ draw: Math.min(1, t / 0.85) })], loose: [0.7, (sp, t) => ({ relT: t })], stun: [0.8, () => ({ stunned: true })], cheer: [1.2, (sp, t) => ({ cheer: 1, cheerT: t })], slump: [1.2, (sp, t) => ({ cheer: -1, cheerT: t })], help: [0.8, () => ({ helping: true })], build: [0.8, (sp, t) => ({ building: true, buildT: t })], dead: [0.8, (sp, t) => ({ deadT: t, fall: q.get('fall') || 'back' })], down: [1.8, (sp, t) => ({ downT: t })], turn: [0.8, () => ({ shuffle: 1 }), (sp, t) => ({ vf: 0, vs: 0, yr: 4 })],
};
window.ACTS = Object.keys(ACTS);
const [secs, state, move] = ACTS[act], T = span ?? secs;
// How far a foot travels along the ground while it is the planted one: a measure of skating.
window.SLIDE = {};
LIST.forEach((sp, ri) => {
  const c = makeCreature(sp, team); scene.add(c.root); let t = 0.35, z = 0, x = 0, yaw = 0, phase = 0; const g = new THREE.Group(); scene.add(g); g.add(c.root);
  const STRIDE = window.STRIDE_OF ? window.STRIDE_OF(sp) : 1; let slip = 0, way = 0, prevL = null, prevR = null;
  const step = (u, dt = 1 / 60) => { const m = move ? move(sp, u) : { vf: 0, vs: 0 }; t += dt; const sp0 = Math.hypot(m.vf, m.vs); yaw += (m.yr || 0) * dt;
    phase += strideRate(sp, sp0) * dt + (sp0 < 0.5 && m.yr ? Math.abs(m.yr) * dt * 2.5 : 0); z += m.vf * dt; x -= m.vs * dt; const s = { ...base(), t, phase, speed: sp0, vf: m.vf, vs: m.vs, yawRate: m.yr || 0, dt, ...state(sp, u), wx: x, wz: z }; c.root.rotation.y = yaw; animateCreature(c, s); g.position.set(0, s.y || 0, 0);
    if (c.feet) { way += sp0 * dt; } return s; };
  for (let i = 0; i < 60; i++) step(0);
  const w0 = { z, x }; let u = 0, col = 0;
  for (let k = 0; k < N; k++) { const at = from + (T * k) / (N - 1 || 1); while (u < at - 1e-6) { step(u); u += 1 / 60; } if (u === 0) step(0);
    gt.offset.y = -((z - w0.z) * 2) % 1; const ang = { side: Math.PI / 2, front: 0.0, back: Math.PI, three: 0.7, backthree: 2.6 }[view], D = 4.2; cam.position.set(Math.sin(ang) * D, 1.25, Math.cos(ang) * D); cam.lookAt(0, act === 'hop' || act === 'jump' ? 0.95 : 0.72, 0); const vx = k * CW, vy = (LIST.length - 1 - ri) * CH; r.setViewport(vx, vy, CW, CH); r.setScissor(vx, vy, CW, CH); r.render(scene, cam); }
  scene.remove(g);
});
window.READY = true;
