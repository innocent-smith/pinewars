// Every creature up close: four angles, standing.
import * as THREE from 'three';
import { makeCreature, animateCreature } from '../../client/src/art/motion.js';
import { initToon, tickToon } from '../../client/src/art/toon.js';
import { SPECIES_IDS, SPECIES } from '../../shared/species.js';
const q = new URLSearchParams(location.search), LIST = (q.get('sp') || SPECIES_IDS.join(',')).split(','), team = +(q.get('team') || 0), CW = +(q.get('w') || 400), CH = +(q.get('h') || 420), head = q.get('head');
const ANG = (q.get('ang') || '0,0.7,1.57,2.7').split(',').map(Number);
const canvas = document.createElement('canvas'); canvas.width = CW * ANG.length; canvas.height = CH * LIST.length; document.body.style.margin = '0'; document.body.appendChild(canvas);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); r.outputColorSpace = THREE.SRGBColorSpace; r.setClearColor('#cfd8c4'); r.autoClear = false; r.clear(); initToon();
const scene = new THREE.Scene(); const sun = new THREE.DirectionalLight('#fff1d2', 2.3); sun.position.set(-3, 5, 4); scene.add(sun, new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.25));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ color: '#b3bf86' })); ground.rotation.x = -Math.PI / 2; scene.add(ground);
const cam = new THREE.PerspectiveCamera(24, CW / CH, 0.1, 30); r.setScissorTest(true); tickToon(0.1);
window.TRIS = {};
LIST.forEach((sp, ri) => { const c = makeCreature(sp, team); scene.add(c.root); let t = 0.35; const st = JSON.parse(q.get('s') || '{}'); for (let i = 0; i < 70; i++) { t += 1 / 60; animateCreature(c, { t, phase: 0, speed: 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.5, draw: 0, relT: -1, deadT: -1, pitch: 0, landT: 9, hurtT: 9, downT: -1, upT: 9, ...st }); }
  ANG.forEach((a, ci) => { const D = head ? 2.1 : 4.1, y = head ? c.height * 0.72 : 0.78; cam.position.set(Math.sin(a) * D, y + (head ? 0.1 : 0.5), Math.cos(a) * D); cam.lookAt(0, y, 0); const x = ci * CW, vy = (LIST.length - 1 - ri) * CH; r.setViewport(x, vy, CW, CH); r.setScissor(x, vy, CW, CH); r.render(scene, cam); }); window.TRIS[sp] = [r.info.render.triangles, r.info.render.calls, c.root.children.length]; scene.remove(c.root); });
window.SLIDE = window.TRIS; window.READY = true;
