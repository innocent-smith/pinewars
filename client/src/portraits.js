// Small portraits of each species, rendered from the real 3D models once at load.
import * as THREE from 'three';
import { makeCreature, animateCreature } from './art/motion.js';
import { SPECIES_IDS } from '../../shared/species.js';

export function renderPortraits(team = 0, size = 192) {
  const out = {};
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  let r;
  try { r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { return out; }
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight('#fff1d2', 2.4); sun.position.set(-2, 3, 4);
  scene.add(sun, new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.3));
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  for (const sp of SPECIES_IDS) {
    const c = makeCreature(sp, team);
    const pose = { t: 0.3, speed: 0, swingT: -1, windup: 0.2, recover: 0.4, weapon: '', draw: 0, blocking: false, stunned: false, charging: false, deadT: -1 };
    // (A few moments, so everything that hangs has settled.)
    for (let i = 0; i < 20; i++) animateCreature(c, { ...pose, t: 0.3 + i / 60 });
    c.root.rotation.y = sp === 'wolf' ? 0.1 : sp === 'fox' ? -0.62 : -0.42;
    scene.add(c.root);
    const h = c.height;
    // Head and shoulders, a little from the side, with the ears in.
    const back = { wolf: 0.1, badger: 0.1, hare: 0.62, fox: 0.05, mole: -0.25, beaver: -0.1 }[sp], up = { wolf: 0.69, badger: 0.74, hare: 0.71, fox: 0.7, mole: 0.74, beaver: 0.73 }[sp];
    cam.position.set(0.15, h * up + 0.05, 1.95 + back);
    cam.lookAt(0, h * up, 0);
    r.render(scene, cam);
    out[sp] = canvas.toDataURL('image/png');
    scene.remove(c.root); c.skeleton.dispose();
  }
  r.dispose();
  try { r.forceContextLoss(); } catch {}
  return out;
}
