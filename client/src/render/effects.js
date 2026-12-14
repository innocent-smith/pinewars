// Effects in the illustrated style: splintering debris, ink-outlined dust and smoke puffs,
// comic sound words, arrows, kegs and howl rings. Everything is pooled; nothing allocates per frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Pen } from '../art/paint2d.js';
import { painted, trs, toonMaterial, outlinedInstanced, outlined } from '../art/toon.js';
import { groundHeight } from '../../../shared/terrain.js';
import { MAT } from '../art/palette.js';
import { play, listenerDistance } from '../audio.js';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), c);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A puff of cartoon smoke in four stages: whole, then eaten away from one side into crescents and wisps.
function puffTexture(seed, light, dark, line = 'rgba(58,42,30,.6)') {
  let q = seed * 7919 + 13;
  const r = () => (q = (q * 16807) % 2147483647) / 2147483647;
  const balls = [[64, 64, 27]];
  const n = 7;
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + r() * 0.5, d = 24 + r() * 7; balls.push([64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 15 + r() * 8]); }
  const eat = balls.map(([x, y, w], i) => [x, y, w * (0.8 + r() * 0.35), r()]);
  return [0, 1, 2, 3].map((stage) => canvasTex(128, 128, (x) => {
    const all = (grow) => { x.beginPath(); for (const [bx, by, br] of balls) { x.moveTo(bx + br + grow, by); x.arc(bx, by, br + grow, 0, 7); } };
    all(2); x.fillStyle = line; x.fill();
    x.globalCompositeOperation = 'destination-out'; all(0.1); x.fillStyle = '#000'; x.fill();
    x.globalCompositeOperation = 'source-over'; all(0.5);
    const g = x.createRadialGradient(50, 46, 8, 64, 64, 58); g.addColorStop(0, light); g.addColorStop(0.55, light); g.addColorStop(1, dark);
    x.fillStyle = g; x.fill();
    // A curl or two of line inside.
    if (stage < 2) { x.strokeStyle = line; x.globalAlpha = 0.5; x.lineWidth = 2; x.lineCap = 'round'; for (const [bx, by, br] of balls.slice(1, 4)) { x.beginPath(); x.arc(bx, by, br * 0.75, 0.6 + r() * 2, 2.1 + r() * 2.2); x.stroke(); } x.globalAlpha = 1; }
    if (stage) {
      // Bites out of it, from the upper right, bigger at every stage.
      x.globalCompositeOperation = 'destination-out';
      const D = [0, 50, 33, 19][stage], R = [0, 24, 35, 43][stage];
      const ex = 64 + D * 0.72, ey = 64 - D * 0.7;
      x.beginPath(); x.arc(ex, ey, R, 0, 7);
      for (const [i, [, , , j]] of eat.entries()) { const a = -2.2 + i * 0.78, q2 = R * (0.35 + j * 0.2); x.moveTo(ex + Math.cos(a) * R + q2, ey + Math.sin(a) * R); x.arc(ex + Math.cos(a) * R * 0.92, ey + Math.sin(a) * R * 0.92, q2, 0, 7); }
      x.fill();
      x.globalCompositeOperation = 'source-over';
    }
  }));
}

// Flames: a tongue of fire, hot at the heart.
function flameTexture() {
  return canvasTex(128, 128, (x) => {
    // (As a child draws fire: the tip curls over to one side, a smaller lick leaps beside it, and a spark has got away.)
    const tongue = (k, col, ink) => {
      const cx = 58, by = 119, h = 106 * k, w = 33 * k;
      x.beginPath(); x.moveTo(cx - w, by - 22 * k);
      x.bezierCurveTo(cx - w * 1.25, by - h * 0.5, cx - w * 0.2, by - h * 0.62, cx + w * 0.42, by - h);
      x.bezierCurveTo(cx + w * 0.2, by - h * 0.74, cx + w * 0.75, by - h * 0.62, cx + w * 0.9, by - h * 0.47);
      x.bezierCurveTo(cx + w * 1.02, by - h * 0.58, cx + w * 1.3, by - h * 0.66, cx + w * 1.38, by - h * 0.76);
      x.bezierCurveTo(cx + w * 1.62, by - h * 0.4, cx + w * 1.25, by - 4 * k, cx, by);
      x.bezierCurveTo(cx - w * 0.7, by, cx - w, by - 8 * k, cx - w, by - 22 * k);
      x.closePath();
      if (ink) { x.lineWidth = 4; x.lineJoin = 'round'; x.strokeStyle = 'rgba(96,40,18,.75)'; x.stroke(); }
      x.fillStyle = col; x.fill();
    };
    tongue(1, '#e8652a', true); tongue(0.76, '#f59a2f'); tongue(0.52, '#fbd35c'); tongue(0.3, '#fff6cf');
    x.beginPath(); x.moveTo(27, 24); x.quadraticCurveTo(36, 37, 27, 42); x.quadraticCurveTo(19, 37, 27, 24); x.closePath();
    x.lineWidth = 3; x.strokeStyle = 'rgba(96,40,18,.7)'; x.stroke(); x.fillStyle = '#f59a2f'; x.fill();
  });
}

// The flash of a blow landing: spikes of light, thrown out at once.
function flashTexture(core, edge, seed) {
  let q = seed; const r = () => (q = (q * 16807) % 2147483647) / 2147483647;
  return canvasTex(128, 128, (x) => {
    const n = 11; x.beginPath();
    for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * 6.283, R = i % 2 ? 17 + r() * 5 : 34 + r() * 27; x.lineTo(64 + Math.cos(a) * R, 64 + Math.sin(a) * R); }
    x.closePath(); x.fillStyle = edge; x.fill();
    x.beginPath();
    for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * 6.283, R = i % 2 ? 11 : 24 + r() * 12; x.lineTo(64 + Math.cos(a) * R, 64 + Math.sin(a) * R); }
    x.closePath(); x.fillStyle = core; x.fill();
  });
}

function wordTexture(text, fill) {
  return canvasTex(320, 128, (x) => {
    const font = (px) => { x.font = `900 ${px}px "Grenze Gotisch Variable", Georgia, serif`; };
    // As big as fits, letters, outline and tilt and all.
    let px = 74; font(px);
    while (px > 30 && x.measureText(text).width > 264) font(--px);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.lineJoin = 'round';
    x.save(); x.translate(160, 64); x.rotate(-0.08);
    x.lineWidth = 16; x.strokeStyle = '#fbf1d8'; x.strokeText(text, 0, 0);
    x.lineWidth = 7; x.strokeStyle = '#2a1d15'; x.strokeText(text, 0, 0);
    x.fillStyle = fill; x.fillText(text, 0, 0);
    x.restore();
  });
}

const WHITE = new THREE.Color('#ffffff');

// How big a comic word is for how far off it is: readable across the field, and no wall of letters when it's in your face.
const wordSize = (d) => Math.min(2.2, Math.max(0.9, d * 0.09)) * Math.min(1, Math.max(0.22, d / 3.4));

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.tint = new THREE.Color('#ffffff'); // the colour of the light on dust and smoke
    // ---- debris chunks ----
    const chunk = painted(new THREE.BoxGeometry(1, 1, 1), '#ffffff');
    const mat = toonMaterial({ vertexColors: true });
    const D = 260;
    const { mesh, line } = outlinedInstanced(chunk, mat, D, 0.0025);
    mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(mesh, line);
    this.debrisMesh = mesh; this.debrisLine = line;
    this.debris = [];
    for (let i = 0; i < D; i++) { this.debris.push({ on: false }); mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); }
    this.dI = 0;

    // ---- puffs and words (sprites) ----
    this.puffTex = [puffTexture(3, '#f7eedb', '#d9c9a8'), puffTexture(8, '#ecdfc4', '#c6b18a'), puffTexture(14, '#fbf4e4', '#ddd0b4')];
    this.smokeTex = [puffTexture(21, '#bdb8ad', '#8d887f'), puffTexture(27, '#aaa69b', '#7d7971')];
    this.blastTex = puffTexture(33, '#ffe08a', '#ee8a2c', 'rgba(110,40,16,.75)');
    this.fireTex = flameTexture();
    // (The same flame the other way round, so a fire of several isn't one flame stamped.)
    this.fireTexFlip = this.fireTex.clone(); this.fireTexFlip.wrapS = THREE.RepeatWrapping; this.fireTexFlip.repeat.x = -1; this.fireTexFlip.offset.x = 1; this.fireTexFlip.needsUpdate = true;
    this.flashTex = [flashTexture('#fffdf2', '#f7cf62', 91), flashTexture('#ffffff', '#b9d3e6', 47)];
    this.flashes = [];
    for (let i = 0; i < 10; i++) { const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex[0], transparent: true, depthWrite: false, fog: false, depthTest: true })); f.visible = false; f.renderOrder = 4; scene.add(f); this.flashes.push({ s: f, t: 9 }); }
    this.fI = 0;
    this.puffs = [];
    for (let i = 0; i < 160; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffTex[0][0], transparent: true, depthWrite: false, fog: true }));
      s.visible = false; scene.add(s);
      this.puffs.push({ s, on: false });
    }
    this.pI = 0;
    this.words = {
      krak: wordTexture('Krak!', '#e0a43c'), boom: wordTexture('BOOM!', '#e5602e'), thwack: wordTexture('Thwack!', '#f2d27a'),
      clang: wordTexture('Clang!', '#c9d3d8'), awoo: wordTexture('Awoooo!', '#cbd7ef'), thud: wordTexture('Thud', '#d8c29a'), oof: wordTexture('Oof!', '#f0b6a0'),
      splosh: wordTexture('Splosh!', '#bfe0ea'),
      riposte: wordTexture('Riposte!', '#f6d36b'), perfect: wordTexture('Perfect!', '#fff3b8'), stopped: wordTexture('Stopped!', '#bfe0ea'), smash: wordTexture('Smash!', '#e5602e'),
      thanks: wordTexture('Thanks!', '#ffd9a0'), five: wordTexture('High five!', '#f6d36b'), slap: wordTexture('Slap!', '#bfe0ea'), gold: wordTexture('Gold!', '#ffd84a'),
    };
    // Comic stars for hits, sparks for parries.
    this.starTex = [['#f6d36b', '#2a1d15'], ['#ffffff', '#5f6b72']].map(([fill, ink]) => canvasTex(64, 64, (x) => {
      x.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 11 : 28; x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
      x.closePath(); x.fillStyle = fill; x.fill(); x.lineWidth = 4; x.lineJoin = 'round'; x.strokeStyle = ink; x.stroke();
    }));
    // Leaves for celebrations: an oak leaf and a pine sprig, in a few autumn colours.
    this.leafTex = ['#d9822f', '#c2502c', '#8aa04a', '#e3b34c'].map((col, i) => canvasTex(64, 64, (x) => {
      const pen = new Pen(x, 50 + i);
      const pts = [];
      for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2, lobe = 1 + 0.18 * Math.cos(a * 5); pts.push([32 + Math.cos(a) * 12 * lobe, 32 + Math.sin(a) * 22 * lobe]); }
      pen.paint(pts, col, { ink: 2, edge: 3 });
      pen.line([[32, 12], [32, 54]], 1.5);
    }));
    // Little ink birds, two frames of wingbeat.
    this.birdTex = [0, 1].map((f) => canvasTex(64, 64, (x) => {
      const pen = new Pen(x, 90 + f);
      pen.line(f ? [[6, 33], [19, 40], [32, 30], [45, 40], [58, 33]] : [[6, 21], [19, 15], [32, 30], [45, 15], [58, 21]], 4.6);
      pen.paint([[27, 28], [37, 28], [35, 35], [29, 35]], '#2b2118', { ink: 1, edge: 1 });
    }));
    this.birdList = [];
    for (let i = 0; i < 24; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.birdTex[0], transparent: true, depthWrite: false, fog: true }));
      sp.visible = false; scene.add(sp); this.birdList.push({ s: sp, on: false });
    }
    this.bI = 0;
    // Tufts of fur knocked loose by a hit: white wisps tinted to the creature's coat.
    this.tuftTex = canvasTex(64, 64, (x) => {
      const pen = new Pen(x, 141);
      pen.paint([[8, 50], [14, 30], [28, 16], [44, 11], [58, 17], [47, 21], [54, 29], [41, 28], [45, 38], [33, 33], [26, 43], [23, 34], [14, 48]], '#ffffff', { ink: 1, edge: 1 });
    });
    this.tufts = [];
    for (let i = 0; i < 16; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tuftTex, transparent: true, depthWrite: false, fog: true }));
      sp.visible = false; scene.add(sp); this.tufts.push({ s: sp, on: false });
    }
    this.tI = 0;
    // Paw prints pressed into mud and the dirt road; each fades away after a while.
    {
      const tex = canvasTex(64, 64, (x) => {
        x.fillStyle = '#3b2a1d';
        const blob = (cx, cy, rx, ry, a = 0) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, a, 0, Math.PI * 2); x.fill(); };
        blob(32, 42, 12.5, 10.5);
        blob(16.5, 24, 4.6, 6.4, -0.35); blob(26.5, 15, 4.8, 6.6, -0.1); blob(37.5, 15, 4.8, 6.6, 0.1); blob(47.5, 24, 4.6, 6.4, 0.35);
      });
      const n = 72;
      const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
      this.printFade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      geo.setAttribute('aFade', this.printFade);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;').replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vFade;');
      };
      mat.customProgramCacheKey = () => 'pw-prints';
      this.prints = new THREE.InstancedMesh(geo, mat, n);
      this.prints.frustumCulled = false;
      this.printList = Array.from({ length: n }, () => ({ on: false }));
      this.fpI = 0;
      scene.add(this.prints);
    }
    // Golden paw prints that lead the way (Kid Gloves): bright enough to follow over grass, each glowing up and fading.
    {
      const tex = canvasTex(64, 64, (x) => {
        const blob = (cx, cy, rx, ry, a = 0) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, a, 0, Math.PI * 2); x.fill(); x.stroke(); };
        x.fillStyle = '#ffd86b'; x.strokeStyle = '#2a1d15'; x.lineWidth = 3.5;
        blob(32, 42, 12, 10);
        blob(16.5, 24, 4.6, 6.2, -0.35); blob(26.5, 15, 4.8, 6.4, -0.1); blob(37.5, 15, 4.8, 6.4, 0.1); blob(47.5, 24, 4.6, 6.2, 0.35);
      });
      const n = 24;
      const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
      this.guideFade = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      geo.setAttribute('aFade', this.guideFade);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;').replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vFade;');
      };
      mat.customProgramCacheKey = () => 'pw-guide-prints';
      this.guides = new THREE.InstancedMesh(geo, mat, n);
      this.guides.frustumCulled = false;
      this.guideList = Array.from({ length: n }, () => ({ on: false }));
      this.gpI = 0;
      scene.add(this.guides);
    }
    // Kid Gloves on a touch screen: a golden ring on the spot that was tapped (or under the foe that was), where the
    // creature is off to. Seen through anything in between, so it's never lost behind a tree.
    {
      const tex = canvasTex(128, 128, (x) => {
        x.lineCap = 'round';
        x.beginPath(); x.arc(64, 64, 50, 0, 7); x.lineWidth = 17; x.strokeStyle = '#2a1d15'; x.stroke();
        x.lineWidth = 9; x.strokeStyle = '#ffd86b'; x.stroke();
        // Four ticks pointing in, like a target's.
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
          x.beginPath(); x.moveTo(64 + c * 40, 64 + s * 40); x.lineTo(64 + c * 26, 64 + s * 26);
          x.lineWidth = 14; x.strokeStyle = '#2a1d15'; x.stroke(); x.lineWidth = 6; x.strokeStyle = '#ffd86b'; x.stroke();
        }
      });
      const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
      this.spot = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, opacity: 0 }));
      this.spot.renderOrder = 7; this.spot.visible = false; this.spot.frustumCulled = false;
      scene.add(this.spot);
      this.spotK = 0; this.spotOn = false; this.spotPop = 0;
    }
    // Embers from the camp fire: tiny bright sparks that drift up and wink out.
    this.embers = [];
    for (let i = 0; i < 18; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fireTex, color: '#ffc46b', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.visible = false; sp.scale.setScalar(0.07); scene.add(sp); this.embers.push({ s: sp, on: false });
    }
    this.eI = 0;
    this.leaves = [];
    for (let i = 0; i < 60; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.leafTex[i % 4], transparent: true, depthWrite: false, fog: true }));
      sp.visible = false; scene.add(sp); this.leaves.push({ s: sp, on: false });
    }
    this.lI = 0;
    this.stars = [];
    for (let i = 0; i < 40; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.starTex[0], transparent: true, depthWrite: false, fog: true }));
      sp.visible = false; scene.add(sp); this.stars.push({ s: sp, on: false });
    }
    this.sI = 0;
    this.wordPool = [];
    for (let i = 0; i < 14; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.words.krak, transparent: true, depthWrite: false, depthTest: false, fog: false }));
      s.visible = false; s.renderOrder = 10; scene.add(s);
      this.wordPool.push({ s, on: false });
    }
    this.wI = 0;

    // ---- arrows ----
    const arrowGeo = mergeGeometries([
      painted(new THREE.CylinderGeometry(0.017, 0.017, 0.85, 6), MAT.wood, trs(0, 0, 0, Math.PI / 2, 0, 0)),
      painted(new THREE.ConeGeometry(0.045, 0.14, 4), MAT.steelDark, trs(0, 0, 0.48, Math.PI / 2, 0, 0, 1, 1, 0.5)),
      painted(new THREE.CylinderGeometry(0.023, 0.023, 0.05, 6), '#8c6b45', trs(0, 0, 0.39, Math.PI / 2, 0, 0)),
      // Three vanes, the odd one a different colour, as fletchers do.
      ...[0, 1, 2].map((i) => painted(new THREE.BoxGeometry(0.006, 0.06, 0.17), i ? '#f2e8d2' : '#c8563a', new THREE.Matrix4().makeRotationZ((i / 3) * Math.PI * 2).multiply(trs(0, 0.042, -0.34)))),
      painted(new THREE.CylinderGeometry(0.02, 0.02, 0.03, 6), '#3b2a20', trs(0, 0, -0.43, Math.PI / 2, 0, 0)),
    ]);
    this.arrowMat = toonMaterial({ vertexColors: true });
    const A = 80;
    const am = outlinedInstanced(arrowGeo, this.arrowMat, A, 0.0018);
    scene.add(am.mesh, am.line);
    this.arrowMesh = am.mesh;
    for (let i = 0; i < A; i++) am.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    // A faint streak behind each arrow in flight.
    const streakGeo = new THREE.BoxGeometry(0.018, 0.018, 1.4); streakGeo.translate(0, 0, -0.75);
    this.streaks = new THREE.InstancedMesh(streakGeo, new THREE.MeshBasicMaterial({ color: '#fff6e0', transparent: true, opacity: 0.35, depthWrite: false }), 40);
    this.streaks.frustumCulled = false;
    for (let i = 0; i < 40; i++) this.streaks.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    scene.add(this.streaks);
    // Scorch marks where kegs went off, and the ground shockwave ring.
    this.scorchTex = canvasTex(128, 128, (x) => {
      const pen = new Pen(x, 12);
      const g = x.createRadialGradient(64, 64, 6, 64, 64, 62);
      g.addColorStop(0, 'rgba(35,25,20,0.75)'); g.addColorStop(0.6, 'rgba(45,32,24,0.45)'); g.addColorStop(1, 'rgba(45,32,24,0)');
      x.fillStyle = g; x.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + pen.rand(-0.2, 0.2), r0 = 22, r1 = 44 + pen.rand(0, 14); pen.line([[64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0], [64 + Math.cos(a) * r1, 64 + Math.sin(a) * r1]], 2.2, 'rgba(30,20,15,0.6)'); }
    });
    this.scorches = [];
    this.shockTex = canvasTex(256, 256, (x) => {
      const pen = new Pen(x, 7);
      const pts = []; for (let i = 0; i < 44; i++) { const a = (i / 44) * Math.PI * 2; pts.push([128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112]); }
      pen.line(pen.jit(pts, 3), 9, '#e9d9b6', true); pen.line(pen.jit(pts, 2), 3, '#6b5440', true);
    });
    this.stuck = []; // { m: Matrix4, t }
    this.flying = new Map(); // projectile id -> { x,y,z,vx,vy,vz,kind }
    // Sticks from a beaver's crossbow: in flight (drawn stretched along their way, so they streak), and stuck in
    // whatever they met.
    const twigGeo = mergeGeometries([
      painted(new THREE.CylinderGeometry(0.012, 0.015, 0.34, 5), '#7a5232', trs(0, 0, 0, Math.PI / 2, 0, 0)),
      painted(new THREE.CylinderGeometry(0.0125, 0.0125, 0.014, 5), '#e2c48e', trs(0, 0, 0.17, Math.PI / 2, 0, 0)),
      painted(new THREE.CylinderGeometry(0.008, 0.006, 0.08, 4), '#6b472b', trs(0.012, 0, 0.02, Math.PI / 2, 0.5, 0)),
    ]);
    const tw = outlinedInstanced(twigGeo, this.arrowMat, 160, 0.0015);
    scene.add(tw.mesh, tw.line);
    this.twigMesh = tw.mesh;
    for (let i = 0; i < 160; i++) tw.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    this.twigs = []; this.twigsStuck = [];

    // ---- kegs ----
    const kegGeo = mergeGeometries([
      painted(new THREE.LatheGeometry([[0, -0.22], [0.165, -0.215], [0.2, -0.1], [0.215, 0], [0.2, 0.1], [0.165, 0.215], [0, 0.22]].map(([r, y]) => new THREE.Vector2(r, y)), 14), MAT.wood),
      painted(new THREE.TorusGeometry(0.2, 0.02, 4, 14), MAT.steelDark, trs(0, 0.12, 0, Math.PI / 2, 0, 0)),
      painted(new THREE.TorusGeometry(0.2, 0.02, 4, 14), MAT.steelDark, trs(0, -0.12, 0, Math.PI / 2, 0, 0)),
      painted(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8), '#4a3322', trs(0, 0.23, 0)),
      painted(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 6), MAT.rope, trs(0.02, 0.29, 0, 0, 0, -0.35)),
      painted(new THREE.SphereGeometry(0.075, 10, 8), '#3a2d26', trs(0, 0, 0.18, 0, 0, 0, 1, 1, 0.5)),
    ]);
    this.kegs = [];
    for (let i = 0; i < 8; i++) {
      const g = outlined(kegGeo, toonMaterial({ vertexColors: true }), 0.0025);
      const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fireTex, transparent: true, depthWrite: false }));
      spark.scale.setScalar(0.3); spark.position.y = 0.32; g.add(spark);
      g.visible = false; scene.add(g);
      this.kegs.push({ g, spark, id: -1 });
    }

    // ---- howl rings ----
    this.rings = [];
    const ringTex = canvasTex(256, 256, (x) => {
      const pen = new Pen(x, 5);
      for (const r of [110, 92]) {
        const pts = [];
        for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; pts.push([128 + Math.cos(a) * r, 128 + Math.sin(a) * r]); }
        pen.line(pen.jit(pts, 2), r > 100 ? 6 : 3, '#e9eefb', true);
      }
    });
    this.ringTex = ringTex;
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m);
      this.rings.push({ m, t: 0, on: false });
    }

    this.smokes = [];
    this.shakeAmt = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
  }

  // ---- spawners ----
  splinters(x, y, z, color, n = 8, power = 4, size = 0.22) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      const d = this.debris[this.dI]; const idx = this.dI;
      this.dI = (this.dI + 1) % this.debris.length;
      d.on = true; d.i = idx;
      d.x = x + (Math.random() - 0.5) * 0.6; d.y = y + (Math.random() - 0.2) * 0.6; d.z = z + (Math.random() - 0.5) * 0.6;
      const a = Math.random() * Math.PI * 2, up = 0.4 + Math.random();
      d.vx = Math.cos(a) * power * (0.4 + Math.random()); d.vz = Math.sin(a) * power * (0.4 + Math.random()); d.vy = power * up;
      d.rx = Math.random() * 6; d.ry = Math.random() * 6; d.wx = (Math.random() - 0.5) * 14; d.wy = (Math.random() - 0.5) * 14;
      d.sx = size * (0.5 + Math.random()); d.sy = size * (0.3 + Math.random() * 0.4); d.sz = size * (1 + Math.random() * 2.2);
      d.t = 2.5 + Math.random() * 1.5;
      this.debrisMesh.setColorAt(idx, c.clone().multiplyScalar(0.85 + Math.random() * 0.3));
    }
    this.debrisMesh.instanceColor.needsUpdate = true;
  }

  puff(x, y, z, o = {}) {
    const p = this.puffs[this.pI]; this.pI = (this.pI + 1) % this.puffs.length;
    p.on = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = o.vx ?? (Math.random() - 0.5) * 1.5; p.vy = o.vy ?? 0.6 + Math.random(); p.vz = o.vz ?? (Math.random() - 0.5) * 1.5;
    p.t = 0; p.life = o.life ?? 0.9 + Math.random() * 0.5;
    p.s0 = o.size ?? 0.5; p.s1 = o.grow ?? p.s0 * 2.4;
    p.tex = o.tex || this.puffTex[Math.floor(Math.random() * this.puffTex.length)];
    p.s.material.map = p.tex[0]; p.stage = 0; p.s.material.color.copy(p.tex === this.blastTex ? WHITE : this.tint);
    // In under a cave's roof, dust and smoke are in the dark too.
    const dark = this.darkAt ? this.darkAt(x, z, y) : 0;
    if (dark > 0.02) p.s.material.color.multiplyScalar(1 - 0.62 * dark);
    p.rot = Math.random() * 6; p.turn = (Math.random() - 0.5) * 1.6; p.s.material.rotation = p.rot;
    p.s.visible = true;
    p.drag = o.drag ?? 1.5;
    return p;
  }

  // The instant of a blow: kind 0 for one that lands, 1 for steel on steel.
  flash(x, y, z, size = 1, kind = 0, life = 0.11) {
    const f = this.flashes[this.fI]; this.fI = (this.fI + 1) % this.flashes.length;
    f.t = 0; f.life = life; f.size = size; f.s.material.map = this.flashTex[kind]; f.s.material.rotation = Math.random() * 6.28;
    f.s.position.set(x, y, z); f.s.visible = true;
  }

  // over: this one takes the place of any word showing there (a fish in the face says Slap!, not the Thwack! of the hit).
  word(kind, x, y, z, scale = 1, over = false) {
    // Keep the comic words readable: small ones only close by, and never two on the same spot at once.
    const range = { thwack: 15, clang: 18, perfect: 24, thud: 18, awoo: 32, krak: 48, boom: 90, oof: 30, splosh: 45, thanks: 16, five: 24, slap: 30, gold: 60 }[kind] ?? 40;
    const cp = this.camPos;
    const dist = cp ? Math.hypot(x - cp.x, y - cp.y, z - cp.z) : 0;
    if (dist > range) return;
    // Words for things happening behind a wall stay hidden (an explosion's BOOM still shows).
    if (this.world && cp && kind !== 'boom' && dist > 1.5) {
      const h = this.world.raycast(cp.x, cp.y, cp.z, (x - cp.x) / dist, (y - cp.y) / dist, (z - cp.z) / dist, dist - 1);
      if (h && h.kind !== 'terrain') return;
    }
    // One word at a time per patch of screen: nothing new near a word that is still showing,
    // whether close in the world or just overlapping on screen. (Timed by the words' own clock, so a slow frame,
    // which keeps them up longer, can't let a pile build.)
    const now = (this.clock || 0) * 1000;
    this.recent = (this.recent || []).filter((r) => now - r.t < 900);
    if (over) {
      for (const w of this.wordPool) if (w.on && Math.hypot(w.x - x, w.y - y, w.z - z) < 3) { w.on = false; w.s.visible = false; }
      this.recent = this.recent.filter((r) => Math.hypot(r.x - x, r.y - y, r.z - z) >= 3);
    }
    const near = Math.max(2.5, dist * 0.12);
    if (this.recent.some((r) => Math.hypot(r.x - x, r.y - y, r.z - z) < near)) return;
    let nx = 0, ny = 0, hw = -1, hh = -1;
    if (this.cam) {
      const v = (this._wv || (this._wv = new THREE.Vector3())).set(x, y, z).project(this.cam);
      const sc = scale * wordSize(dist) * 1.15, tf = Math.tan(this.cam.fov * Math.PI / 360) * Math.max(0.5, dist);
      nx = v.x; ny = v.y; hw = (sc * 1.25) / (tf * this.cam.aspect); hh = sc * 0.5 / tf;
      // Wholly on screen: one that would hang off a side, or rise off the top, is moved in by as much as it overhangs.
      if (v.z < 1 && Math.abs(nx) < 1 + hw && Math.abs(ny) < 1 + hh) {
        const m = 0.03, top = ny + hh + 0.4 / tf;
        const dx = hw > 1 - m ? -nx : nx + hw > 1 - m ? 1 - m - hw - nx : nx - hw < m - 1 ? m - 1 + hw - nx : 0, dy = top > 1 - m ? 1 - m - top : 0;
        if (dx || dy) {
          const e = this.cam.matrixWorld.elements, ax = dx * tf * this.cam.aspect, ay = dy * tf;
          x += e[0] * ax + e[4] * ay; y += e[1] * ax + e[5] * ay; z += e[2] * ax + e[6] * ay; nx += dx; ny += dy;
        }
      }
      if (this.recent.some((r) => r.hw > 0 && Math.abs(r.nx - nx) < r.hw + hw && Math.abs(r.ny - ny) < r.hh + hh)) return;
    }
    this.recent.push({ x, y, z, t: now, nx, ny, hw, hh });
    const w = this.wordPool[this.wI]; this.wI = (this.wI + 1) % this.wordPool.length;
    w.on = true; w.t = 0; w.x = x; w.y = y; w.z = z; w.k = scale;
    w.s.material.map = this.words[kind];
    w.s.visible = true;
  }

  starBurst(x, y, z, n = 4, spark = false, power = 2.5) {
    for (let i = 0; i < n; i++) {
      const st = this.stars[this.sI]; this.sI = (this.sI + 1) % this.stars.length;
      const a = Math.random() * Math.PI * 2, up = 0.3 + Math.random();
      st.on = true; st.t = 0; st.life = 0.45 + Math.random() * 0.2; st.noFall = false;
      st.x = x; st.y = y; st.z = z;
      st.vx = Math.cos(a) * power; st.vz = Math.sin(a) * power; st.vy = up * power;
      st.size = (spark ? 0.14 : 0.24) * (0.7 + Math.random() * 0.6);
      st.s.material.map = this.starTex[spark ? 1 : 0];
      st.s.material.rotation = Math.random() * 6;
      st.spin = (Math.random() - 0.5) * 12;
      st.s.visible = true;
    }
  }

  // A burst of autumn leaves that flutter down.
  // Startled birds burst out of a tree and flap off away from (fromX, fromZ).
  birds(x, y, z, fromX, fromZ, n = 4, size = 1.05) {
    let ax = x - fromX, az = z - fromZ;
    const d = Math.hypot(ax, az) || 1; ax /= d; az /= d;
    for (let i = 0; i < n; i++) {
      const b = this.birdList[this.bI]; this.bI = (this.bI + 1) % this.birdList.length;
      b.on = true; b.t = -i * 0.07 - Math.random() * 0.1; b.life = 3.5 + Math.random();
      b.x = x + (Math.random() - 0.5) * 1.6; b.y = y + Math.random(); b.z = z + (Math.random() - 0.5) * 1.6;
      const sp = 5 + Math.random() * 3, j = (Math.random() - 0.5) * 1.3;
      b.vx = (ax * Math.cos(j) - az * Math.sin(j)) * sp; b.vz = (ax * Math.sin(j) + az * Math.cos(j)) * sp; b.vy = 3 + Math.random() * 2;
      b.ph = Math.random() * 6; b.rate = 10 + Math.random() * 5;
      b.s.scale.set(size, size, 1); b.s.visible = false;
    }
  }

  // A few tufts of fur fly off a creature that's been hit, mostly away from the blow (dx, dz).
  fur(x, y, z, color, n = 3, dx = 0, dz = 0) {
    for (let i = 0; i < n; i++) {
      const f = this.tufts[this.tI]; this.tI = (this.tI + 1) % this.tufts.length;
      const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 1.6;
      f.on = true; f.t = 0; f.life = 0.7 + Math.random() * 0.4;
      f.x = x + (Math.random() - 0.5) * 0.3; f.y = y + (Math.random() - 0.5) * 0.4; f.z = z + (Math.random() - 0.5) * 0.3;
      f.vx = Math.cos(a) * sp + dx * 2.2; f.vz = Math.sin(a) * sp + dz * 2.2; f.vy = 1 + Math.random() * 1.5;
      f.spin = (Math.random() - 0.5) * 10; f.size = 0.13 + Math.random() * 0.08;
      f.s.material.color.set(color); f.s.material.rotation = Math.random() * 6; f.s.visible = true;
    }
  }

  // One golden print on the way to go (yaw: the way it points; side: -1 left, 1 right), glowing up then fading.
  guidePrint(x, z, yaw, side, size = 0.62, life = 1.7) {
    const i = this.gpI; this.gpI = (this.gpI + 1) % this.guideList.length;
    const rx = -Math.cos(yaw), rz = Math.sin(yaw), px = x + rx * side * size * 0.5, pz = z + rz * side * size * 0.5;
    const m = this._gm || (this._gm = new THREE.Matrix4()), q = this._gq || (this._gq = new THREE.Quaternion());
    q.setFromAxisAngle(this._py || (this._py = new THREE.Vector3(0, 1, 0)), yaw + side * 0.12);
    m.compose((this._gv || (this._gv = new THREE.Vector3())).set(px, groundHeight(px, pz) + 0.05, pz), q, (this._gs || (this._gs = new THREE.Vector3())).set(size * 0.85, 1, size));
    this.guides.setMatrixAt(i, m); this.guides.instanceMatrix.needsUpdate = true;
    Object.assign(this.guideList[i], { on: true, t: 0, life });
  }

  // The ring where a Kid Gloves player is going: at (x, y, z), springing up if `pop` (a new tap). tapSpot(null) fades it.
  tapSpot(x, y, z, pop = false) {
    if (!this.spot) return;
    if (x == null) { this.spotOn = false; return; }
    this.spotOn = true; this.spot.position.set(x, y + 0.08, z);
    if (pop) this.spotPop = 1;
  }

  // side: -1 left foot, 1 right foot. yaw is the creature's facing (forward is -sin, -cos).
  footprint(x, gy, z, yaw, side, size, strength, life) {
    const i = this.fpI; this.fpI = (this.fpI + 1) % this.printList.length;
    const p = this.printList[i];
    const rx = -Math.cos(yaw), rz = Math.sin(yaw);
    const m = this._pm || (this._pm = new THREE.Matrix4()), q = this._pq || (this._pq = new THREE.Quaternion());
    q.setFromAxisAngle(this._py || (this._py = new THREE.Vector3(0, 1, 0)), yaw + side * 0.12);
    const px = x + rx * side * size * 0.45, pz = z + rz * side * size * 0.45;
    const pv = this._pv || (this._pv = new THREE.Vector3()), ps = this._ps || (this._ps = new THREE.Vector3());
    m.compose(pv.set(px, groundHeight(px, pz) + 0.03, pz), q, ps.set(size * 0.85, 1, size));
    this.prints.setMatrixAt(i, m); this.prints.instanceMatrix.needsUpdate = true;
    p.on = true; p.t = 0; p.life = life; p.str = strength;
  }

  ember(x, y, z) {
    const e = this.embers[this.eI]; this.eI = (this.eI + 1) % this.embers.length;
    e.on = true; e.t = 0; e.life = 0.9 + Math.random() * 0.8; e.x = x; e.y = y; e.z = z;
    e.vx = (Math.random() - 0.5) * 0.5; e.vz = (Math.random() - 0.5) * 0.5; e.vy = 1.2 + Math.random() * 1.2; e.ph = Math.random() * 6;
    e.s.visible = true;
  }

  // One leaf carried past the viewer on a gust, from upwind (the same wind the trees lean into).
  windLeaf(c, gust) {
    const l = this.leaves[this.lI]; this.lI = (this.lI + 1) % this.leaves.length;
    if (l.on && !l.wind) return; // don't steal a leaf from a capture burst
    const wx = 0.85, wz = 0.53, side = (Math.random() - 0.5) * 14, back = 4 + Math.random() * 5;
    l.on = true; l.wind = true; l.t = 0; l.life = 4 + Math.random() * 2;
    l.x = c.x - wx * back - wz * side; l.z = c.z - wz * back + wx * side; l.y = c.y - 0.5 + Math.random() * 4;
    const sp = 3 + gust * 4 + Math.random() * 1.5;
    l.wx = wx * sp; l.wz = wz * sp; l.vy = (Math.random() - 0.3) * 0.8;
    l.ph = Math.random() * 6; l.spin = (Math.random() - 0.5) * 9;
    l.s.visible = true; l.s.scale.setScalar(0.22 + Math.random() * 0.12);
  }

  // The next leaf of a given colour (each sprite keeps the colour it was made with), or none if it's busy with
  // something that matters more: a capture's burst still in the air.
  leafOf(hue) {
    const n = this.leaves.length;
    let i = this.lI; while (i % 4 !== hue) i = (i + 1) % n;
    this.lI = (i + 1) % n;
    const l = this.leaves[i];
    return l.on && !l.wind && l.life - l.t > 1 ? null : l;
  }

  // A few leaves shaken out of a bush r across (hue: which of the leaf colours).
  leafPuff(x, y, z, n = 3, hue = 2, r = 0.3) {
    for (let i = 0; i < n; i++) {
      const l = this.leafOf(hue);
      if (!l) continue;
      const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 1.4;
      l.wind = false; l.on = true; l.t = 0; l.life = 1.5 + Math.random();
      l.x = x + Math.cos(a) * r; l.y = y + (Math.random() - 0.3) * r * 0.5; l.z = z + Math.sin(a) * r; l.vx = Math.cos(a) * sp; l.vz = Math.sin(a) * sp; l.vy = 1.4 + Math.random() * 1.8;
      l.ph = Math.random() * 6; l.spin = (Math.random() - 0.5) * 6;
      l.s.visible = true; l.s.scale.setScalar(0.14 + Math.random() * 0.08);
    }
  }

  // One leaf let go by a tree, to come down as slowly as leaves do (pushed along a little if there's a gust).
  leafFall(x, y, z, hue = 0, gust = 0) {
    const l = this.leafOf(hue);
    if (!l || l.on) return;
    l.wind = false; l.on = true; l.t = 0; l.life = 7.5;
    l.x = x; l.y = y; l.z = z; l.vx = 0.85 * gust * 3 + (Math.random() - 0.5) * 0.6; l.vz = 0.53 * gust * 3 + (Math.random() - 0.5) * 0.6; l.vy = -0.2;
    l.ph = Math.random() * 6; l.spin = (Math.random() - 0.5) * 4;
    l.s.visible = true; l.s.scale.setScalar(0.17 + Math.random() * 0.08);
  }

  leafBurst(x, y, z, n = 40) {
    for (let i = 0; i < n; i++) {
      const l = this.leaves[this.lI]; this.lI = (this.lI + 1) % this.leaves.length;
      l.wind = false;
      const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 4;
      l.on = true; l.t = 0; l.life = 2.5 + Math.random() * 2;
      l.x = x; l.y = y; l.z = z; l.vx = Math.cos(a) * sp; l.vz = Math.sin(a) * sp; l.vy = 3 + Math.random() * 4;
      l.ph = Math.random() * 6; l.spin = (Math.random() - 0.5) * 6;
      l.s.visible = true; l.s.scale.setScalar(0.22 + Math.random() * 0.12);
    }
  }

  // A wind-up glint: one white star that pops in place on the weapon and fades.
  glint(x, y, z) {
    const st = this.stars[this.sI]; this.sI = (this.sI + 1) % this.stars.length;
    st.on = true; st.t = 0; st.life = 0.32; st.x = x; st.y = y; st.z = z; st.vx = st.vy = st.vz = 0;
    st.size = 0.42; st.spin = 6; st.s.material.map = this.starTex[1]; st.s.material.rotation = 0; st.s.visible = true; st.noFall = true;
  }

  // A knocked-out creature vanishes in a puff with stars.
  poof(x, y, z) {
    for (let i = 0; i < 5; i++) this.puff(x + (Math.random() - 0.5) * 0.6, y + 0.4 + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.6, { size: 0.7, grow: 1.9, life: 0.7 + Math.random() * 0.3 });
    this.starBurst(x, y + 0.9, z, 6, false, 2);
  }

  // Three little stars on a ring, spun over a stunned creature's head.
  dizzyStars() {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.starTex[0], transparent: true, depthWrite: false }));
      const a = (i / 3) * Math.PI * 2;
      sp.position.set(Math.cos(a) * 0.32, Math.sin(a * 2) * 0.04, Math.sin(a) * 0.32);
      sp.scale.setScalar(0.17);
      g.add(sp);
    }
    return g;
  }

  dust(x, y, z, size = 0.3) { this.puff(x, y + 0.08, z, { size, grow: size * 2.6, life: 0.5, vy: 0.25, vx: (Math.random() - 0.5) * 0.4, vz: (Math.random() - 0.5) * 0.4, tex: this.puffTex[1], drag: 3 }); }

  burst(x, y, z, color, big = false) {
    this.splinters(x, y, z, color, big ? 12 : 7, big ? 6 : 4, big ? 0.3 : 0.2);
    for (let i = 0; i < (big ? 6 : 3); i++) this.puff(x, y, z, { size: big ? 0.9 : 0.6, life: 0.9 + Math.random() * 0.6 });
  }

  explosion(x, y, z) {
    // Ground shockwave and a scorch mark that lingers.
    const ring = this.rings.find((q) => !q.on) || this.rings[0];
    ring.on = true; ring.t = 0; ring.m.material.map = this.shockTex; ring.m.position.set(x, groundHeight(x, z) + 0.12, z); ring.m.visible = true; ring.fast = true;
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: this.scorchTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    sc.rotation.x = -Math.PI / 2; sc.rotation.z = Math.random() * 6; sc.position.set(x, groundHeight(x, z) + 0.05, z);
    this.scene.add(sc); this.scorches.push({ m: sc, t: 60 });
    if (this.scorches.length > 8) { const o = this.scorches.shift(); this.scene.remove(o.m); o.m.geometry.dispose(); o.m.material.dispose(); }
    this.starBurst(x, y + 0.5, z, 8, false, 6);
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 4;
      this.puff(x, y, z, { vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: 2 + Math.random() * 4, size: 1.0, grow: 3.4, life: 1.2 + Math.random() * 0.8, tex: i < 6 ? this.blastTex : this.smokeTex[i % 2], drag: 2.5 });
    }
    this.flash(x, y + 0.4, z, 5.5, 0, 0.16);
    // Smoke rolls out low along the ground too.
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283 + Math.random() * 0.5; this.puff(x + Math.cos(a) * 0.6, groundHeight(x, z) + 0.25, z + Math.sin(a) * 0.6, { vx: Math.cos(a) * 7, vz: Math.sin(a) * 7, vy: 0.3, size: 0.6, grow: 1.9, life: 0.8 + Math.random() * 0.3, tex: this.puffTex[1], drag: 4 }); }
    this.splinters(x, y, z, '#6b5a48', 10, 7, 0.25);
    this.word('boom', x, y + 1.6, z, 1.6);
  }

  smoke(x, y, z) {
    const sm = { x, y, z, t: 8, emit: 0 };
    this.smokes.push(sm);
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 3.5;
      this.puff(x + Math.cos(a) * r, y + Math.random() * 1.5, z + Math.sin(a) * r, { vx: Math.cos(a) * 0.6, vz: Math.sin(a) * 0.6, vy: 0.2, size: 2.2, grow: 3.6, life: 3 + Math.random() * 2, tex: this.smokeTex[i % 2], drag: 0.6 });
    }
  }

  howl(x, y, z) {
    const r = this.rings.find((q) => !q.on) || this.rings[0];
    r.on = true; r.t = 0; r.m.material.map = this.ringTex; r.fast = false; r.m.position.set(x, y + 0.15, z); r.m.visible = true;
    this.word('awoo', x, y + 2.4, z, 1.1);
  }

  // Arrows stuck in a piece that just broke fall out with the splinters.
  unstick(pieceIds) {
    const gone = new Set(pieceIds);
    this.twigsStuck = this.twigsStuck.filter((s) => !gone.has(s.piece));
    this.stuck = this.stuck.filter((s) => {
      if (!gone.has(s.piece)) return true;
      const p = new THREE.Vector3().setFromMatrixPosition(s.m);
      this.splinters(p.x, p.y, p.z, '#b07a46', 2, 2.5, 0.12);
      return false;
    });
  }
  clearStuck() { this.stuck.length = 0; this.twigs.length = 0; this.twigsStuck.length = 0; }

  // A crossbow's bundle let go from (x, y, z): one stick along each way given ({ dx, dy, dz, t, end, piece }), as far as
  // t, where `end` says what stops it: 'wall' or 'ground' it sticks in, 'body' it's gone into a creature, 'none' it
  // has flown its range and tumbles down.
  spray(x, y, z, ways) {
    for (const w of ways) this.twigs.push({ ox: x, oy: y, oz: z, ...w, v: 62 + Math.random() * 12, gone: 0, falling: false, spin: Math.random() * 6 });
    if (this.twigs.length > 100) this.twigs.splice(0, this.twigs.length - 100);
  }

  // (ride: something that moves, which the arrow then moves with.)
  stickArrow(x, y, z, yaw, pitch, piece = -1, ride = null) {
    const m = new THREE.Matrix4();
    this._e.set(-pitch, yaw, 0, 'YXZ');
    this._q.setFromEuler(this._e);
    m.compose(this._v.set(x, y, z), this._q, this._s.set(1, 1, 1));
    // Push it back so the head sits in the surface.
    const back = new THREE.Vector3(0, 0, -0.3).applyQuaternion(this._q);
    m.setPosition(x + back.x, y + back.y, z + back.z);
    const s = { m, t: 25, piece };
    if (ride) { ride.updateMatrixWorld(true); s.ride = ride; s.local = new THREE.Matrix4().copy(ride.matrixWorld).invert().multiply(m); }
    this.stuck.push(s);
    if (this.stuck.length > 50) this.stuck.shift();
  }

  // Your own arrow, drawn the moment you let go rather than when the server's word of it arrives. It leaves
  // `start` (on the bow) and eases onto the true path, which begins at your eye. It stops at whatever it
  // meets on screen; the server still decides what it hit.
  launchArrow(start, x, y, z, vx, vy, vz) {
    this.flying.set('mine' + (this.mineN = (this.mineN || 0) + 1), { kind: 0, mine: true, age: 0, x, y, z, vx, vy, vz, ox: start.x - x, oy: start.y - y, oz: start.z - z, od: 10 });
  }

  // The server's number for the oldest of your arrows it hasn't named yet.
  nameArrow(id) {
    for (const [k, f] of this.flying) if (f.mine && f.id == null) { f.id = id; this.flying.delete(k); this.flying.set(id, f); return; }
  }

  // Projectiles from the server: [id, kind(0 arrow,1 keg), x,y,z,vx,vy,vz,owner] (centimetres).
  // An arrow's flight is known from the first sight of it, so later reports are ignored: following them
  // makes it lurch whenever the line hiccups. Kegs bounce, so those are followed, with the error eased away.
  // bowOf(owner) is where that archer's bow is drawn, so their arrows leave it too.
  setProjectiles(list, bowOf) {
    const seen = new Set();
    for (const p of list) {
      const id = p[0];
      seen.add(id);
      const f = this.flying.get(id);
      const st = { kind: p[1], x: p[2] / 100, y: p[3] / 100, z: p[4] / 100, vx: p[5] / 100, vy: p[6] / 100, vz: p[7] / 100, ox: 0, oy: 0, oz: 0, age: 0 };
      if (f) {
        if (f.kind === 0) continue;
        st.ox = f.x + f.ox - st.x; st.oy = f.y + f.oy - st.y; st.oz = f.z + f.oz - st.z;
        if (Math.hypot(st.ox, st.oy, st.oz) > 4) st.ox = st.oy = st.oz = 0;
        Object.assign(f, st);
        continue;
      }
      if (st.kind === 0 && bowOf) {
        const b = bowOf(p[8]);
        if (b && Math.hypot(b.x - st.x, b.y - st.y, b.z - st.z) < 9) { st.ox = b.x - st.x; st.oy = b.y - st.y; st.oz = b.z - st.z; st.od = 12; }
      }
      this.flying.set(id, st);
    }
    for (const [id, f] of this.flying) if (!seen.has(id) && !(f.mine && f.id == null)) this.flying.delete(id);
  }

  // How shaken the view is, 0..1: each jolt adds to it, and it fades by itself. What's drawn goes with its square
  // (game.js placeCamera), so a light knock barely shows and blows on top of one another build.
  shake(a) { this.shakeAmt = Math.min(1, this.shakeAmt + a); }
  shakeTo(a) { this.shakeAmt = Math.max(this.shakeAmt, Math.min(1, a)); }

  // ---- per frame ----
  update(dt, camera) {
    this.camPos = camera.position; this.cam = camera; this.clock = (this.clock || 0) + dt;
    // debris
    const m = this._m;
    for (const d of this.debris) {
      if (!d.on) continue;
      d.t -= dt;
      d.vy -= 18 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      d.rx += d.wx * dt; d.ry += d.wy * dt;
      const g = groundHeight(d.x, d.z) + d.sy * 0.5;
      if (d.y < g) { d.y = g; d.vy *= -0.3; d.vx *= 0.6; d.vz *= 0.6; d.wx *= 0.5; d.wy *= 0.5; }
      const k = d.t < 0.5 ? Math.max(0, d.t / 0.5) : 1;
      if (d.t <= 0) { d.on = false; m.makeScale(0, 0, 0); }
      else {
        this._e.set(d.rx, d.ry, 0); this._q.setFromEuler(this._e);
        m.compose(this._v.set(d.x, d.y, d.z), this._q, this._s.set(d.sx * k, d.sy * k, d.sz * k));
      }
      this.debrisMesh.setMatrixAt(d.i, m);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;

    for (const f of this.flashes) {
      if (!f.s.visible) continue;
      f.t += dt; const k = f.t / f.life;
      if (k >= 1) { f.s.visible = false; continue; }
      const sc = f.size * (0.55 + 0.45 * Math.min(1, k * 3)) * (1 - k * 0.25); f.s.scale.set(sc, sc, 1); f.s.material.opacity = 1 - k * k;
    }
    for (const p of this.puffs) {
      if (!p.on) continue;
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) { p.on = false; p.s.visible = false; continue; }
      const drag = Math.exp(-p.drag * dt);
      p.vx *= drag; p.vz *= drag; p.vy *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.s.position.set(p.x, p.y, p.z);
      // Out with a pop, then eaten away.
      const sc = p.s0 + (p.s1 - p.s0) * (1 - (1 - k) ** 2.6);
      p.s.scale.set(sc, sc, 1);
      p.s.material.rotation = p.rot + p.turn * k;
      const stage = k < 0.42 ? 0 : k < 0.64 ? 1 : k < 0.83 ? 2 : 3;
      if (stage !== p.stage) { p.stage = stage; p.s.material.map = p.tex[stage]; }
      // Dust right in front of your eyes thins out instead of blinding you.
      const near = Math.min(1, Math.max(0.15, (camera.position.distanceTo(p.s.position) - sc * 0.4) / 3));
      p.s.material.opacity = (k < 0.6 ? 0.96 : 0.96 - (k - 0.6) / 0.4 * 0.55) * near;
    }
    for (const b of this.birdList) {
      if (!b.on) continue;
      b.t += dt;
      if (b.t < 0) continue;
      if (b.t > b.life) { b.on = false; b.s.visible = false; continue; }
      b.s.visible = true;
      b.vy = Math.max(0.5, b.vy - 2.5 * dt); // a steep climb that levels off
      b.x += b.vx * dt; b.y += (b.vy + Math.sin(b.t * 7 + b.ph) * 0.6) * dt; b.z += b.vz * dt;
      b.s.position.set(b.x, b.y, b.z);
      b.s.material.map = this.birdTex[Math.floor(b.t * b.rate + b.ph) % 2];
      b.s.material.opacity = b.t > b.life - 0.8 ? (b.life - b.t) / 0.8 : 1;
    }
    for (const f of this.tufts) {
      if (!f.on) continue;
      f.t += dt;
      if (f.t > f.life) { f.on = false; f.s.visible = false; continue; }
      // Fluff: flies out fast, then floats down slowly.
      const drag = Math.exp(-dt * 4); f.vx *= drag; f.vz *= drag; f.vy = Math.max(f.vy * drag - 6 * dt, -0.7);
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
      f.s.position.set(f.x, f.y, f.z); f.s.scale.setScalar(f.size * Math.min(1, f.t / 0.06) * Math.min(1, Math.max(0.05, (camera.position.distanceTo(f.s.position) - 0.4) / 2)));
      f.s.material.rotation += f.spin * dt;
      f.s.material.opacity = f.t > f.life - 0.3 ? (f.life - f.t) / 0.3 : 1;
    }
    if (this.printList) {
      let any = false;
      this.printList.forEach((p, i) => {
        if (!p.on) return;
        p.t += dt; any = true;
        const a = p.t > p.life ? 0 : p.str * Math.min(1, p.t / 0.15) * Math.min(1, (p.life - p.t) / 3);
        if (a <= 0) p.on = false;
        this.printFade.setX(i, a);
      });
      if (any) this.printFade.needsUpdate = true;
    }
    if (this.guideList) {
      let any = false;
      this.guideList.forEach((p, i) => {
        if (!p.on) return;
        p.t += dt; any = true;
        const a = p.t > p.life ? 0 : 0.95 * Math.min(1, p.t / 0.12) * Math.min(1, (p.life - p.t) / 0.6);
        if (a <= 0) p.on = false;
        this.guideFade.setX(i, a);
      });
      if (any) this.guideFade.needsUpdate = true;
    }
    if (this.spot) {
      const k = this.spotK += ((this.spotOn ? 1 : 0) - this.spotK) * Math.min(1, dt * (this.spotOn ? 14 : 6));
      this.spotPop = Math.max(0, this.spotPop - dt * 3.5);
      this.spot.visible = k > 0.02;
      if (this.spot.visible) {
        // A gentle breathing, and a bigger ring that shrinks in when it's just been tapped. (Further off it grows, so it
        // stays a good size to see.)
        const far = Math.max(1, this.spot.position.distanceTo(camera.position) / 6);
        const s = 1.15 * far * (1 + Math.sin(this.clock * 5) * 0.06 + this.spotPop * this.spotPop * 0.9);
        this.spot.scale.set(s, 1, s); this.spot.rotation.y = this.clock * 0.8;
        this.spot.material.opacity = 0.95 * k;
      }
    }
    for (const e of this.embers) {
      if (!e.on) continue;
      e.t += dt;
      if (e.t > e.life) { e.on = false; e.s.visible = false; continue; }
      e.x += (e.vx + Math.sin(e.t * 7 + e.ph) * 0.3) * dt; e.y += e.vy * dt; e.z += (e.vz + Math.cos(e.t * 6 + e.ph) * 0.3) * dt;
      e.s.position.set(e.x, e.y, e.z);
      e.s.material.opacity = (1 - e.t / e.life) * (0.7 + 0.3 * Math.sin(e.t * 25 + e.ph));
    }
    for (const l of this.leaves) {
      if (!l.on) continue;
      l.t += dt;
      if (l.t > l.life) { l.on = false; l.s.visible = false; continue; }
      if (l.wind) {
        // Tumbling along on the gust, bobbing, slowly sinking.
        l.vy = Math.max(l.vy - 0.9 * dt, -0.5);
        l.x += (l.wx + Math.sin(l.t * 3 + l.ph) * 0.7) * dt; l.y += (l.vy + Math.sin(l.t * 4.1 + l.ph) * 0.6) * dt; l.z += (l.wz + Math.cos(l.t * 2.6 + l.ph) * 0.7) * dt;
        l.y = Math.max(l.y, groundHeight(l.x, l.z) + 0.1);
        l.s.position.set(l.x, l.y, l.z);
        l.s.material.rotation = l.spin * l.t;
        l.s.material.opacity = Math.min(1, l.t / 0.4, (l.life - l.t) / 0.6);
        continue;
      }
      // Fall slowly, swaying side to side like a real leaf.
      l.vy = Math.max(l.vy - 9 * dt, -1.1);
      const drag = Math.exp(-dt * 1.6); l.vx *= drag; l.vz *= drag;
      l.x += (l.vx + Math.sin(l.t * 3 + l.ph) * 0.9) * dt; l.y += l.vy * dt; l.z += (l.vz + Math.cos(l.t * 2.6 + l.ph) * 0.7) * dt;
      const g = groundHeight(l.x, l.z) + 0.05;
      if (l.y < g) { l.y = g; l.vy = 0; l.vx = 0; l.vz = 0; }
      l.s.position.set(l.x, l.y, l.z);
      l.s.material.rotation = Math.sin(l.t * 2 + l.ph) * 0.8 + l.spin * l.t * 0.2;
      l.s.material.opacity = l.t > l.life - 0.6 ? (l.life - l.t) / 0.6 : 1;
    }
    for (const st of this.stars) {
      if (!st.on) continue;
      st.t += dt;
      if (st.t > st.life) { st.on = false; st.s.visible = false; continue; }
      if (!st.noFall) st.vy -= 6 * dt;
      st.x += st.vx * dt; st.y += st.vy * dt; st.z += st.vz * dt;
      st.s.position.set(st.x, st.y, st.z);
      const k = st.t / st.life, sc = st.size * (k < 0.2 ? k / 0.2 : 1 - (k - 0.2) * 0.6);
      const close = Math.min(1, Math.max(0.05, (camera.position.distanceTo(st.s.position) - 0.4) / 2));
      st.s.scale.set(sc * close, sc * close, 1);
      st.s.material.rotation += st.spin * dt;
    }
    for (const w of this.wordPool) {
      if (!w.on) continue;
      w.t += dt;
      if (w.t > 0.9) { w.on = false; w.s.visible = false; continue; }
      const pop = w.t < 0.12 ? w.t / 0.12 * 1.25 : w.t < 0.2 ? 1.25 - (w.t - 0.12) / 0.08 * 0.25 : 1;
      const d = camera.position.distanceTo(this._v.set(w.x, w.y, w.z));
      // Close words keep a readable size; far ones shrink like anything else in the world.
      const sc = pop * w.k * wordSize(d);
      w.s.scale.set(sc * 2.5, sc, 1);
      w.s.position.set(w.x, w.y + w.t * 0.6, w.z);
      w.s.material.opacity = w.t > 0.65 ? 1 - (w.t - 0.65) / 0.25 : 1;
    }
    for (const r of this.rings) {
      if (!r.on) continue;
      r.t += dt;
      const life = r.fast ? 0.45 : 0.9;
      if (r.t > life) { r.on = false; r.m.visible = false; continue; }
      const sc = r.fast ? 1 + Math.sqrt(r.t / life) * 11 : 1 + r.t * 24;
      r.m.scale.set(sc, sc, 1);
      r.m.material.opacity = 1 - r.t / life;
    }
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      const sc = this.scorches[i]; sc.t -= dt;
      sc.m.material.opacity = Math.min(1, sc.t / 10);
      if (sc.t <= 0) { this.scene.remove(sc.m); sc.m.geometry.dispose(); sc.m.material.dispose(); this.scorches.splice(i, 1); }
    }
    // Smoke clouds keep breathing out puffs while they last.
    this.smokes = this.smokes.filter((s) => (s.t -= dt) > 0);
    for (const s of this.smokes) {
      s.emit -= dt;
      if (s.emit <= 0 && s.t > 1.5) {
        s.emit = 0.18;
        const a = Math.random() * Math.PI * 2, r = Math.random() * 4;
        this.puff(s.x + Math.cos(a) * r, s.y + Math.random() * 1.2, s.z + Math.sin(a) * r, { vy: 0.15, vx: 0, vz: 0, size: 2.4, grow: 3.8, life: 2.6, tex: this.smokeTex[Math.floor(Math.random() * 2)], drag: 0.4 });
      }
    }

    // Arrows: flying ones extrapolated from the last snapshot, then stuck ones.
    let ai = 0;
    const am = this.arrowMesh;
    const full = dt;
    for (const [fid, f] of this.flying) {
      // Drawn on the bow for its first frame, so the eye sees it leave.
      const dt = f.od && !f.shown ? 0 : full;
      f.shown = true;
      f.age += dt;
      if (f.mine && (f.stopT != null ? (f.stopT += dt) > 0.8 : f.id == null && f.age > 2)) { this.flying.delete(fid); continue; }
      // What's left of the way from the bow to the true path.
      const left = f.od ? Math.max(0, 1 - (f.age * Math.hypot(f.vx, f.vy, f.vz)) / f.od) : Math.exp(-dt * 8);
      const ease = f.od ? left * left : 1;
      if (!f.od) { f.ox *= left; f.oy *= left; f.oz *= left; }
      if (f.stopT == null) {
        f.vy -= (f.kind === 0 ? 9.8 : 18) * dt;
        if (f.mine && this.arrowHit && dt > 0) {
          const len = Math.hypot(f.vx, f.vy, f.vz) * dt, v = len / dt || 1;
          const t = this.arrowHit(f.x, f.y, f.z, f.vx / v, f.vy / v, f.vz / v, len);
          if (t != null) { f.x += (f.vx / v) * t; f.y += (f.vy / v) * t; f.z += (f.vz / v) * t; f.stopT = 0; }
        }
        if (f.stopT == null) { f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; }
      }
      const d = listenerDistance(f.x, f.y, f.z);
      if (f.firstD == null) f.firstD = d;
      // Someone else's arrow passing close: a whiz. A lit keg sizzles as it flies.
      if (f.kind === 0 && !f.whiz && f.firstD > 3 && d < 2.6) { f.whiz = true; play('whiz', [f.x, f.y, f.z], 0.9); }
      if (f.kind === 1 && (f.fuseT = (f.fuseT ?? 0) - dt) <= 0) { f.fuseT = 0.28; play('fuse', [f.x, f.y, f.z], 0.8); }
      if (f.kind !== 0) continue;
      if (ai >= am.count) break;
      this._v.set(f.x + f.ox * ease, f.y + f.oy * ease, f.z + f.oz * ease);
      // Pointing the way it's really moving on screen, while it eases from the bow onto its path.
      const px = f.px ?? this._v.x - f.vx, py = f.py ?? this._v.y - f.vy, pz = f.pz ?? this._v.z - f.vz;
      const mx = this._v.x - px, my = this._v.y - py, mz = this._v.z - pz;
      if (mx * mx + my * my + mz * mz > 1e-4) { f.yaw = Math.atan2(mx, mz); f.pit = Math.atan2(my, Math.hypot(mx, mz)); f.px = this._v.x; f.py = this._v.y; f.pz = this._v.z; }
      // (It spins as it flies.)
      this._e.set(-f.pit, f.yaw, f.stopT != null ? f.age : f.age * 24, 'YXZ');
      this._q.setFromEuler(this._e);
      if (ai < this.streaks.count) {
        // The streak runs back no further than where it started; your own is bolder.
        const run = f.stopT != null ? 0 : f.od ? Math.min(f.mine ? 3.4 : 1.4, f.age * Math.hypot(f.vx, f.vy, f.vz)) / 1.4 : 1, w = f.mine ? 1.7 : 1;
        m.compose(this._v, this._q, this._s.set(w, w, Math.max(0.01, run)));
        this.streaks.setMatrixAt(ai, m);
      }
      // Your own starts at the size of the one on the bow and grows to its true size as it goes.
      const sz = f.mine ? Math.min(1, 0.5 + f.age * Math.hypot(f.vx, f.vy, f.vz) * 0.12) : 1;
      m.compose(this._v, this._q, this._s.set(sz, sz, sz));
      am.setMatrixAt(ai++, m);
    }
    const nFly = ai; // streaks only for arrows still in the air
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const s = this.stuck[i];
      s.t -= dt;
      if (s.t <= 0) { this.stuck.splice(i, 1); continue; }
      if (s.ride) s.m.multiplyMatrices(s.ride.matrixWorld, s.local);
      // Newly struck, it quivers.
      const q = 25 - s.t;
      if (ai < am.count) { if (q < 0.6) { const w = Math.sin(q * 62) * Math.exp(-q * 7) * 0.09; am.setMatrixAt(ai++, m.copy(s.m).multiply(this._tip || (this._tip = new THREE.Matrix4().makeTranslation(0, 0, 0.3))).multiply((this._wob || (this._wob = new THREE.Matrix4())).makeRotationX(w)).multiply(this._untip || (this._untip = new THREE.Matrix4().makeTranslation(0, 0, -0.3)))); } else am.setMatrixAt(ai++, s.m); }
    }
    const flyingCount = Math.min(nFly, this.streaks.count);
    for (let i = flyingCount; i < this.streaks.count; i++) this.streaks.setMatrixAt(i, this._m.makeScale(0, 0, 0));
    this.streaks.instanceMatrix.needsUpdate = true;
    for (let i = ai; i < am.count; i++) am.setMatrixAt(i, m.makeScale(0, 0, 0));
    am.instanceMatrix.needsUpdate = true;

    // Crossbow sticks.
    {
      const tm = this.twigMesh, M = this._m;
      let ti = 0;
      for (let i = this.twigs.length - 1; i >= 0; i--) {
        const f = this.twigs[i];
        let stretch = 1;
        if (!f.falling) {
          const step = Math.min(f.v * dt, f.t - f.gone);
          f.gone += step; stretch = Math.max(1, Math.min(4, (f.v * dt) / 0.3));
          f.x = f.ox + f.dx * f.gone; f.y = f.oy + f.dy * f.gone; f.z = f.oz + f.dz * f.gone;
          f.yaw = Math.atan2(f.dx, f.dz); f.pit = Math.asin(Math.max(-1, Math.min(1, f.dy)));
          if (f.gone >= f.t - 1e-4) {
            if (f.end === 'none') { f.falling = true; f.vx = f.dx * f.v * 0.12; f.vy = f.dy * f.v * 0.12; f.vz = f.dz * f.v * 0.12; }
            else {
              if (f.end === 'wall' || f.end === 'ground') {
                // In, a little way, at a slant for the ground.
                this._e.set(-f.pit, f.yaw, f.spin, 'YXZ'); this._q.setFromEuler(this._e);
                const m = new THREE.Matrix4().compose(this._v.set(f.x - f.dx * 0.1, f.y - f.dy * 0.1, f.z - f.dz * 0.1), this._q, this._s.set(1, 1, 1));
                this.twigsStuck.push({ m, t: f.end === 'wall' ? 14 : 7, piece: f.piece ?? -1, q: 0 });
                if (this.twigsStuck.length > 90) this.twigsStuck.shift();
                if (Math.random() < 0.35) this.splinters(f.x, f.y, f.z, f.end === 'wall' ? '#b07a46' : '#8a7a5c', 1, 1.6, 0.06);
              }
              this.twigs.splice(i, 1); continue;
            }
          }
        } else {
          f.vy -= 18 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; f.pit -= dt * 6; f.spin += dt * 9;
          const g = groundHeight(f.x, f.z);
          if (f.y <= g + 0.02) {
            this._e.set(0.06, f.yaw + f.spin, 0, 'YXZ'); this._q.setFromEuler(this._e);
            this.twigsStuck.push({ m: new THREE.Matrix4().compose(this._v.set(f.x, g + 0.015, f.z), this._q, this._s.set(1, 1, 1)), t: 4, piece: -1, q: 1 });
            this.twigs.splice(i, 1); continue;
          }
        }
        if (ti >= tm.count) continue;
        this._e.set(-f.pit, f.yaw, f.spin + (f.falling ? 0 : f.gone * 3), 'YXZ'); this._q.setFromEuler(this._e);
        tm.setMatrixAt(ti++, M.compose(this._v.set(f.x - f.dx * 0.17 * (stretch - 1), f.y - f.dy * 0.17 * (stretch - 1), f.z - f.dz * 0.17 * (stretch - 1)), this._q, this._s.set(1, 1, stretch)));
      }
      for (let i = this.twigsStuck.length - 1; i >= 0; i--) {
        const s = this.twigsStuck[i];
        s.t -= dt;
        if (s.t <= 0) { this.twigsStuck.splice(i, 1); continue; }
        if (ti >= tm.count) continue;
        // Newly in, it quivers; at the last it shrinks away.
        s.q += dt;
        const w = s.q < 0.5 ? Math.sin(s.q * 70) * Math.exp(-s.q * 8) * 0.12 : 0, k = Math.min(1, s.t / 0.4);
        const R = this._twR || (this._twR = new THREE.Matrix4());
        tm.setMatrixAt(ti++, M.copy(s.m).multiply(R.makeRotationX(w).scale(this._s.set(k, k, k))));
      }
      for (let i = ti; i < tm.count; i++) tm.setMatrixAt(i, M.makeScale(0, 0, 0));
      tm.instanceMatrix.needsUpdate = true;
    }

    // Kegs.
    const kegList = [...this.flying.entries()].filter(([, f]) => f.kind === 1);
    this.kegs.forEach((k, i) => {
      const e = kegList[i];
      if (!e) { k.g.visible = false; return; }
      const f = e[1];
      const g = groundHeight(f.x, f.z) + 0.3;
      if (f.y < g) { f.y = g; f.vy = 0; f.vx *= 0.9; f.vz *= 0.9; }
      k.g.visible = true;
      k.g.position.set(f.x + f.ox, f.y + f.oy, f.z + f.oz);
      // It rolls the way it's going, swells as the fuse runs down, and spits sparks and smoke.
      const sp = Math.hypot(f.vx, f.vz);
      if (sp > 0.3) k.g.rotation.y = Math.atan2(f.vx, f.vz);
      k.g.rotation.x += sp * dt * 2.6;
      k.g.scale.setScalar(1 + Math.max(0, Math.sin(f.age * (9 + f.age * 8))) * 0.06 * Math.min(1, f.age));
      k.spark.scale.setScalar(0.28 + Math.random() * 0.22); k.spark.material.rotation = Math.random() * 0.6 - 0.3;
      if ((f.smT = (f.smT ?? 0) - dt) <= 0) { f.smT = 0.06; const w = k.spark.getWorldPosition(this._v); this.puff(w.x, w.y, w.z, { size: 0.14, grow: 0.42, life: 0.5, vx: 0, vz: 0, vy: 0.5, tex: this.smokeTex[0] }); if (Math.random() < 0.5) this.ember(w.x, w.y, w.z); }
    });
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 1.7);
  }
}
