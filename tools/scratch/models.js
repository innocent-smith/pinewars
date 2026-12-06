// Model sheet: every species from four angles, rendered with the game's own look.
import * as THREE from 'three';
import { makeCreature, animateCreature, setFine } from '../../client/src/art/motion.js';
import { initToon, tickToon } from '../../client/src/art/toon.js';
import { SPECIES_IDS, SPECIES, swingDef } from '../../shared/species.js';
const team = +(new URLSearchParams(location.search).get('team') || 0);
const pose = new URLSearchParams(location.search).get('pose') || 'idle';
const ONLY = new URLSearchParams(location.search).get('only');
const LIST = ONLY ? ONLY.split(',') : SPECIES_IDS;
const CW = ONLY ? 420 : 300, CH = ONLY ? 460 : 330, ANG = [0, 0.75, Math.PI / 2, Math.PI];
const canvas = document.createElement('canvas');
canvas.width = CW * ANG.length; canvas.height = CH * LIST.length;
canvas.style.cssText = `width:${canvas.width}px;height:${canvas.height}px;display:block`;
document.body.style.margin = '0'; document.body.appendChild(canvas);
const r = new THREE.WebGLRenderer({ canvas, antialias: true });
r.outputColorSpace = THREE.SRGBColorSpace; r.setClearColor('#efe2c2'); r.autoClear = false; r.clear();
initToon();
const scene = new THREE.Scene();
const sun = new THREE.DirectionalLight('#fff1d2', 2.3); sun.position.set(-3, 5, 4);
scene.add(sun, new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.25));
const cam = new THREE.PerspectiveCamera(30, CW / CH, 0.1, 30);
r.setScissorTest(true);
LIST.forEach((sp, row) => {
  const c = makeCreature(sp, team);
  if (new URLSearchParams(location.search).get('coarse')) setFine(c, false);
  scene.add(c.root);
  const st = { t: 0.35, phase: 0, speed: pose === 'walk' ? 4 : 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.5, draw: 0, relT: -1, blocking: false, stunned: false, charging: false, deadT: -1, pitch: 0, air: pose === 'air', landT: 9, hurtT: 9 };
  if (pose === 'strikeA' || pose === 'strikeB') { st.swingT = 0.2; st.swingN = pose === 'strikeB' ? 1 : 0; st.combo = pose === 'strikeB' ? 1 : 0; if (sp === 'fox') st.draw = 1; }
  // Combo steps and the lunge, at the moment the blow lands (or drawn back, for lungeReady).
  const w = SPECIES[sp].weapon;
  const at = (step, k = 0.06) => { const d = swingDef(w, step); st.combo = step; st.windup = d.windup; st.recover = d.recover; st.swingT = d.windup + k; };
  if (w.kind === 'melee') {
    if (pose === 'windC') at(2, -0.12);
    if (pose === 'strikeC') at(2, 0.05);
    if (pose === 'lungeReady') { st.lungeC = true; st.lungeCT = 0.5; }
    if (pose === 'lungeStrike') { at(3, 0.04); st.lunging = true; }
    if (pose === 'leapUp') { at(3, -0.1); st.lunging = true; st.air = true; }
    if (pose === 'leapEnd') at(3, 0.2);
    if (pose === 'sA') at(0, 0.05);
    if (pose === 'sB') at(1, 0.05);
  }
  if (pose === 'mendUp') { st.building = true; st.buildT = 0.5 / 2.9 + 1 / 2.9; }
  if (pose === 'mendDn') { st.building = true; st.buildT = 0.8 / 2.9 + 1 / 2.9; }
  if (/^nock/.test(pose)) { st.nocking = true; st.nockU = +pose.slice(4) / 100; st.relT = st.nockU * 1.3; }
  if (pose === 'windA') { st.swingT = 0.12; if (sp === 'fox') st.draw = 0.4; }
  if (pose === 'walk') st.phase = 1.2;
  if (pose === 'fire') st.relT = 0.04;
  if (/^habit/.test(pose)) { st.fidget = 'own'; st.fidgetT = +pose.slice(5) / 100; }
  if (pose === 'guard') st.blocking = true;
  if (pose === 'throw') { st.abil = { wolf: 'howl', mole: 'keg', fox: 'smoke', hare: 'dash', badger: 'charge', beaver: 'barricade' }[sp]; st.abilT = sp === 'wolf' ? 0.5 : sp === 'mole' ? 0.2 : 0.2; }
  if (pose === 'hurt') st.hurtT = 0.05;
  if (pose === 'blink') st.t = 0.065;
  if (pose === 'flick') st.t = 5.375;
  if (pose === 'cheer') { st.cheer = 1; st.cheerT = 0.62; }
  if (pose === 'slump') { st.cheer = -1; st.cheerT = 2; }
  if (pose === 'run') { st.speed = 6; st.phase = 1.2; }
  animateCreature(c, st);
  ANG.forEach((a, col) => {
    c.root.rotation.y = a;
    const h = 1.55;
    if (new URLSearchParams(location.search).get('close')) { cam.position.set(0, 1.25, 1.7); cam.lookAt(0, 1.12, 0); }
    else { cam.position.set(0, h * 0.62, ONLY ? 3.6 : 4.4); cam.lookAt(0, h * 0.5, 0); }
    const x = col * CW, y = (LIST.length - 1 - row) * CH;
    r.setViewport(x, y, CW, CH); r.setScissor(x, y, CW, CH);
    r.render(scene, cam);
  });
  scene.remove(c.root);
});
window.READY = true;
