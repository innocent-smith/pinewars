// Gear sheet: every creature's weapon and shield as first person builds them, close up from three sides.
import * as THREE from 'three';
import { buildArm, buildMallet, setCreatureDetail } from '../../client/src/art/creature3d.js';
import { initToon } from '../../client/src/art/toon.js';
const Q = new URLSearchParams(location.search), team = +(Q.get('team') || 0), ONLY = Q.get('only');
// [name, species, side (-1 the right paw, 1 the left), what to frame: the whole arm's weapon or the bow]
const ITEMS = [['sword', 'wolf', -1], ['shield', 'wolf', 1], ['maul', 'badger', -1], ['knife', 'hare', -1], ['bow', 'fox', 1], ['pick', 'mole', -1], ['crossbow', 'beaver', -1], ['mallet', null, 0]].filter((i) => !ONLY || ONLY.split(',').includes(i[0]));
const SC = +(Q.get('s') || 1), CW = 560 * SC, CH = 400 * SC, VIEWS = [[1, 0.25, 0.15], [0.75, 0.5, 0.9], [-0.8, 0.45, -0.75]];
const canvas = document.createElement('canvas');
canvas.width = CW * VIEWS.length; canvas.height = CH * ITEMS.length;
canvas.style.cssText = `width:${canvas.width}px;height:${canvas.height}px;display:block`;
document.body.style.margin = '0'; document.body.appendChild(canvas);
const r = new THREE.WebGLRenderer({ canvas, antialias: true });
r.outputColorSpace = THREE.SRGBColorSpace; r.setClearColor('#efe2c2'); r.autoClear = false; r.clear();
initToon(); setCreatureDetail(true);
const scene = new THREE.Scene();
const sun = new THREE.DirectionalLight('#fff1d2', 2.2); sun.position.set(-2, 4, 3);
scene.add(sun, new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.3));
const cam = new THREE.PerspectiveCamera(26, CW / CH, 0.01, 30);
r.setScissorTest(true);
ITEMS.forEach(([name, sp, sg], row) => {
  const g = sp ? buildArm(sp, team, sg, { lenScale: 2.2, weaponScale: 1, wrist: sp !== 'fox', fingers: sp === 'fox' }).group : buildMallet();
  scene.add(g); g.updateMatrixWorld(true);
  // Frame the weapon, not the sleeve: whatever hangs off the wrist (or the bow), or the whole thing for the shield.
  const what = g.getObjectByName('bow') || g.getObjectByName('blade') || g;
  // (The shield's face looks down the arm, which hangs: so it's seen from below, then edge on, then from behind.)
  const shield = name === 'shield';
  const box = new THREE.Box3().setFromObject(shield ? g : what), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
  if (shield) { c.y = box.min.y + 0.05; }
  const dist = (shield ? 0.46 : size * 0.5) / Math.tan((cam.fov * Math.PI) / 360) * (shield ? 1 : 1.12);
  (shield ? [[0.22, -1, 0.3], [0.9, -0.5, 0.6], [0.3, 1, 0.4]] : VIEWS).forEach((v, col) => {
    const d = new THREE.Vector3(...v).normalize();
    cam.position.copy(c).addScaledVector(d, dist); cam.up.set(0, shield ? 0 : 1, shield ? 1 : 0); cam.lookAt(c);
    sun.position.copy(cam.position).add(new THREE.Vector3(-1.5, 3, 1.5));
    const x = col * CW, y = (ITEMS.length - 1 - row) * CH;
    r.setViewport(x, y, CW, CH); r.setScissor(x, y, CW, CH);
    r.render(scene, cam);
  });
  scene.remove(g);
});
window.READY = true;
