// Comic words near the screen's edges: each spawned word's on-screen box after the first frame, and a picture.
// Words at: the left edge, the right edge, the top, the middle, and the same spot twice over several slow frames.
import * as THREE from 'three';
import { Effects } from '../../client/src/render/effects.js';
import { initToon } from '../../client/src/art/toon.js';
initToon();
const W = 960, H = 540, c = document.createElement('canvas'); c.width = W; c.height = H; document.body.style.margin = '0'; document.body.appendChild(c);
const r = new THREE.WebGLRenderer({ canvas: c, antialias: true }); r.setClearColor('#9fb06a');
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(70, W / H, 0.05, 200); cam.position.set(0, 1.6, 0); cam.lookAt(0, 1.6, -10); cam.updateMatrixWorld(true);
const fx = new Effects(scene); fx.update(0.016, cam);
const tf = Math.tan((70 * Math.PI) / 360), d = 6, hx = tf * d * (W / H);
const spots = [['left', -hx * 0.99, 1.6, -d], ['right', hx * 0.99, 1.6, -d], ['top', 0, 1.6 + tf * d * 0.95, -d], ['mid', 0, 1.2, -d]];
for (const [, x, y, z] of spots) fx.word('thwack', x, y, z, 0.8);
for (let i = 0; i < 8; i++) { fx.word('clang', 2.4, 0.4, -4, 0.7); fx.update(0.1, cam); } // slow frames: 0.1 s each
fx.update(0.05, cam);
const out = [];
for (const w of fx.wordPool) if (w.on) { const p = w.s.position.clone().project(cam), sx = w.s.scale.x, sy = w.s.scale.y, dd = cam.position.distanceTo(w.s.position), t = Math.tan((70 * Math.PI) / 360) * dd; out.push(`x ${(p.x - sx / 2 / (t * W / H)).toFixed(2)}..${(p.x + sx / 2 / (t * W / H)).toFixed(2)} top ${(p.y + sy / 2 / t).toFixed(2)}`); }
r.render(scene, cam);
window.OUT = out; window.READY = true;
