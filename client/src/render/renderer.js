// Scene setup and per-frame drawing for a match.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonMaterial, outlined, outlinedInstanced, painted, trs, tickToon, initToon, shared, outlineMaterial } from '../art/toon.js';
import { buildTerrain, pineGeometry, birchGeometry, bushGeometry, rockGeometry, willowGeometry, oakGeometry, makeBanner, grassField, blobShadow, windTime, grassPush, grassRipple, turfMask, turfRing, plantLook } from '../art/world.js';
import { buildSky } from '../art/sky.js';
import { setCreatureDetail } from '../art/creature3d.js';
import { makeCreature, animateCreature, setFine, creatureTemplate, strideRate, strideOff } from '../art/motion.js';
import { Pen } from '../art/paint2d.js';
import { TEAMS, MAT } from '../art/palette.js';
import { groundHeight, FORT } from '../../../shared/terrain.js';
import { SPECIES, SPECIES_IDS, EYE_H, SIGHT, COMBO, LUNGE, CRUSH, lungeFor, swingDef } from '../../../shared/species.js';
import { PieceRenderer } from './pieces.js';
import { CampRibbons } from './ribbon.js';
import { Effects } from './effects.js';
import { Viewmodel } from './viewmodel.js';
import { Butterflies } from './butterflies.js';
import { Meadow } from './meadow.js';
import { Pickups } from './pickups.js';
import { SwingTrail } from './trail.js';
import { swingPhase, BIG_SWING } from '../art/creature3d.js';
import { play, setAmbienceMood, setRain, setWindGust, setRainCover, setRiver, setCave } from '../audio.js';

// Footfalls by species: [loudness, pitch]. Badgers thud, hares patter.
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
// A creature that's just been hit flashes paper white for a few frames, with a red outline.
let FLASH_MAT = null;
const flashMat = () => FLASH_MAT || (FLASH_MAT = toonMaterial({ color: '#fff6e8', emissive: '#ffdcc0', emissiveIntensity: 0.3 }));
const FLASH_INK = '#c22f1d';
const TAU = Math.PI * 2;
const SHADE = 38; // how far the sun's shadows reach, in metres, each way
export const STEP_FEEL = { badger: [1.5, 0.65], mole: [1.15, 0.85], wolf: [1, 1], fox: [0.85, 1.12], hare: [0.7, 1.3], beaver: [1.2, 0.85] };
import { rng } from '../art/rng.js';
import { buildConquest } from './conquest.js';
import { buildOutposts } from './outposts.js';
import { buildDressing } from './dressing.js';
import { lanternPost, campfireShape } from './piece-shapes.js';
import { buildRam } from './ram.js';

export class Renderer {
  constructor(canvas, world, quality) {
    this.threats = []; // enemies whose blow, this frame, is on its way to me (poseAvatar fills it; the game empties it)
    this.quality = quality;
    this.world = world;
    const map = world.map;
    // How sharply it's drawn: as fine as the screen goes (within reason), and a step coarser each time it can't keep up.
    // Phones smooth edges for next to nothing, so they do that too.
    const touch = matchMedia('(pointer: coarse)').matches, dpr = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : touch ? 1.75 : 1);
    this.sharps = [dpr, dpr * 0.8, dpr * 0.64, 1].map((q) => Math.max(1, q)).filter((q, i, l) => l.indexOf(q) === i);
    this.sharpAt = 0; try { this.sharpAt = Math.min(this.sharps.length - 1, +sessionStorage.getItem('pw.sharp.' + quality) || 0); this.sharpLock = sessionStorage.getItem('pw.sharpLock.' + quality) === '1'; } catch {}
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high' || touch, powerPreference: 'high-performance' });
    plantLook.soft = quality === 'high' || touch; // (the picture is smoothed, so plant cards can have feathered edges)
    this.renderer.setPixelRatio(this.sharps[this.sharpAt]);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;
    initToon();

    const scene = (this.scene = new THREE.Scene());
    scene.fog = new THREE.Fog('#e6d9b9', 35, 150);
    this.camera = new THREE.PerspectiveCamera(78, 1, 0.05, 600);
    const sun = new THREE.DirectionalLight('#fff1d2', 2.3);
    sun.position.set(-46, 48, 12);
    this.sunDir = sun.position.clone();
    const hemi = new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.25);
    scene.add(sun, hemi);
    // On High the sun casts real shadows: one map that goes along with the viewer.
    if (quality === 'high') {
      const sm = this.renderer.shadowMap;
      sm.enabled = true; sm.type = THREE.PCFShadowMap; sm.autoUpdate = false;
      sun.castShadow = true;
      const sh = sun.shadow, c = sh.camera;
      sh.mapSize.set(2048, 2048); sh.bias = -0.0005; sh.normalBias = 0.07; sh.radius = 1.4; sh.intensity = 0.75;
      c.left = c.bottom = -SHADE; c.right = c.top = SHADE; c.near = 1; c.far = 190;
      scene.add(sun.target);
      this.shadows = true;
    }
    this.sky = buildSky(scene, { fine: quality === 'high' });
    this.light = { sun, hemi };
    this.tod = 0; this.todTarget = 0;

    // Effects, drifting motes and the like belong to no map in particular.
    this.fx = new Effects(scene);
    setCreatureDetail(quality === 'high');
    this.glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,200,110,0.9)'); g.addColorStop(0.4, 'rgba(255,160,70,0.35)'); g.addColorStop(1, 'rgba(255,140,60,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
    // Pollen and seeds drifting in the light around the viewer.
    {
      const n = quality === 'high' ? 160 : 60;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i++) pos[i] = (Math.random() - 0.5) * 30;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const c = document.createElement('canvas'); c.width = c.height = 32;
      const x = c.getContext('2d'); const gr = x.createRadialGradient(16, 16, 0, 16, 16, 15);
      gr.addColorStop(0, 'rgba(255,250,225,1)'); gr.addColorStop(1, 'rgba(255,250,225,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
      this.motes = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.75, fog: true }));
      // (One drifting right past your eye is still only a speck.)
      this.motes.material.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = min(gl_PointSize, scale * 0.016);\n#include <logdepthbuf_vertex>'); };
      this.motes.frustumCulled = false;
      if (quality === 'high') this.butterflies = new Butterflies(scene);
      this.moteSeed = Array.from({ length: n }, () => Math.random() * 6.28);
      scene.add(this.motes);
    }
    // Draw the hit-flash material once, out of sight, so the first hit doesn't stall on a shader compile.
    this._warm = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), flashMat());
    this._warm.position.set(0, -80, 0); this._warm.frustumCulled = false; scene.add(this._warm);
    // (And as worn by a creature, with its red outline.)
    this._warmUp = () => {
      const c = makeCreature('wolf', 0); c.root.position.y = -80; scene.add(c.root);
      const ms = c.root.children.filter((o) => o.isSkinnedMesh); ms.forEach((o) => { o.frustumCulled = false; }); if (this.shadows) { ms[0].castShadow = ms[0].receiveShadow = true; }
      // (The archer's bow and the paws of the first person too.)
      try { this.viewmodel.set('wolf', 0); this.renderer.compile(this.vmScene, this.vmCam); } catch {}
      const b = ms[0].clone(), k = ms[1].clone(); b.material = flashMat(); k.material = outlineMaterial(0.0026, FLASH_INK); b.frustumCulled = k.frustumCulled = false; c.root.add(b, k);
      this._warmC = c;
    };
    // Firelight: at dusk the nearest torches (and camp fires) really light what's round them. High only.
    if (quality === 'high') this.lamps = [0, 1, 2].map(() => { const l = new THREE.PointLight('#ff9f4a', 0, 11, 1.4); l.userData = { at: null, k: 0 }; scene.add(l); return l; });
    this.buildWorld(world);

    // First-person hands live in their own little scene drawn over the world.
    this.vmScene = new THREE.Scene();
    this.vmCam = new THREE.PerspectiveCamera(72, 1, 0.01, 10);
    const vs = new THREE.DirectionalLight('#fff1d2', 2.2); vs.position.set(-2, 4, 3);
    const vh = new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.3);
    this.vmScene.add(vs, vh);
    this.vmLights = [[vs, 2.2], [vh, 1.3]];
    this.viewmodel = new Viewmodel(this.vmScene);

    // What casts and takes shadows: everything solid, but not its ink.
    if (this.shadows) scene.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshToonMaterial) { o.receiveShadow = true; if (o.name !== 'terrain' && o.name !== 'plants' && o.name !== 'woods') o.castShadow = true; } });
    this.avatars = new Map();
    this.t = 0;
    this.resize();
    // Phones change the picture's size without saying so (bars sliding away), or say so before it has happened (a
    // turn), so the canvas itself is watched; it's resized as the next frame is drawn.
    this.sizeStale = false;
    const stale = () => { this.sizeStale = true; };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(stale).observe(canvas);
    addEventListener('resize', stale);
    for (const [t, e] of [[window, 'orientationchange'], [document, 'fullscreenchange']]) t.addEventListener(e, () => { stale(); for (const ms of [100, 400, 1000]) setTimeout(stale, ms); });
  }

  // Everything that belongs to the map: ground, trees, pieces, camps, banners. Built again for another map.
  buildWorld(world) {
    const quality = this.quality;
    if (this.mapRoot) {
      // Free everything the old map owned. (Anything shared that's drawn again is simply sent to the GPU again.)
      this.scene.remove(this.mapRoot);
      const mats = new Set();
      this.mapRoot.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); for (const m of [].concat(o.material || [])) mats.add(m); });
      for (const m of mats) { for (const k of ['map', 'alphaMap']) if (m[k] && m[k].isTexture && m[k] !== this.glowTex && m[k] !== this.fx.fireTex) m[k].dispose(); m.dispose(); }
      this.cq = null;
    }
    this.world = world;
    this.fx.world = world;
    this.fx.clearStuck?.();
    shared.caveBox.value.w = 0; // (Conquest's caves turn it back on)
    setRiver(0);
    this._fires = null;
    for (const l of this.lamps || []) { l.userData.at = null; l.userData.k = 0; l.intensity = 0; }
    const map = world.map, scene = (this.mapRoot = new THREE.Group());
    this.scene.add(scene);
    // Ground: worn paths, yards and camps (the map says where).
    const road = map.road || (() => 0);
    {
      // Needles and shade under the trees, earth round the rocks, and bare trodden ground along the foot of the walls.
      const needles = new THREE.Color('#8f7546'), earth = new THREE.Color('#9d8a56'), worn = new THREE.Color('#b09058'), shady = new THREE.Color('#6f7f42');
      const near = [];
      for (const t of map.trees) near.push({ x: t.x, z: t.z, r: 3.4 * t.s, k: 0.5, c: shady }, { x: t.x, z: t.z, r: 2 * t.s, k: 0.75, c: needles });
      for (const q of map.rocks) near.push({ x: q.x, z: q.z, r: 1.9 * q.s, k: 0.5, c: earth });
      for (const p of world.pieces) if (['log', 'post', 'panel', 'crate', 'barrel', 'stakes', 'door'].includes(p.k) && p.y < groundHeight(p.x, p.z) + 0.6) near.push({ x: p.x, z: p.z, r: 1.7, k: 0.4, c: worn });
      // By a river: dark wet mud along the waterline, pale stones in the shallows, a mossy lip above.
      const W = map.water, mud = new THREE.Color('#5e4a36'), stones = new THREE.Color('#9b9483'), bed = new THREE.Color('#6d6a58');
      const wetBank = W ? (x, z, y, c) => {
        const d = y - W.level;
        if (d < -0.5) c.lerp(bed, 0.7);
        else if (d < 0.05) c.lerp(stones, 0.55 + Math.sin(x * 3.1 + z * 2.3) * 0.15);
        else if (d < 0.45) c.lerp(mud, (1 - (d - 0.05) / 0.4) * 0.75);
      } : null;
      const t = buildTerrain(220, quality === 'high' ? 200 : 100, road, near, wetBank, quality === 'high');
      t.receiveShadow = true; scene.add(t);
      this.ground = t.userData.ground; this.groundTurf = t.material.userData.turf;
    }
    this.road = road;
    // What a footfall sounds like here: boards, wet ground, the bare earth of the road, the yard and steep banks, or grass.
    const wl = map.water ? map.water.level : -1e9;
    const stoneDecks = (map.bridges || []).filter((b) => b.kind !== 'wood');
    this.stepSound = (x, y, z) => {
      const h = groundHeight(x, z);
      // (A stone bridge sounds like stone, not boards.)
      if (y > h + 0.3) return stoneDecks.some((b) => Math.abs(x - b.x) < b.w / 2 && z > b.z0 - 0.2 && z < b.z1 + 0.2) ? 'step' : 'stepWood';
      if (h < wl + 0.02) return 'stepWet'; // (wading in the shallows)
      if (this.cq && this.cq.caveAt(x, z, y) > 0.5) return 'step'; // (bare rock and grit under the cave roofs)
      if (this.weather === 'drizzle') return 'stepWet';
      if (road(x, z) > 0.3) return 'step';
      const gx = groundHeight(x + 0.5, z) - groundHeight(x - 0.5, z), gz = groundHeight(x, z + 0.5) - groundHeight(x, z - 0.5);
      return gx * gx + gz * gz > 0.17 ? 'step' : 'stepGrass';
    };

    const worldMat = toonMaterial({ vertexColors: true, wet: true, detail: { scale: 0.42 } });
    // Trees and rocks.
    const treeMat = toonMaterial({ vertexColors: true, sway: true, wet: true, detail: { scale: 0.6, grain: 0, streak: 0.7 } });
    // Mostly pines, of two shapes, and here and there a birch turned gold.
    this.treeSpots = map.trees;
    // (By the river it's high summer: birches still green, willows over the water, an old oak on the isle.)
    const summer = map.mode === 'conquest';
    const fine = quality === 'high', kinds = [pineGeometry(7, { fine }), pineGeometry(23, { fine, tiers: fine ? 6 : 5, wide: 1.6, tall: 0.92, dark: '#2c4f31', light: '#7ea04f' }),
      birchGeometry(5, summer ? ['#8fae4f', '#a9c062', '#7a9a43'] : undefined, fine), birchGeometry(9, summer ? ['#c8a33e', '#9bb257', '#6c8a3c'] : ['#b9592c', '#d98537', '#c46a2a'], fine),
      ...(summer ? [willowGeometry(13, fine), oakGeometry(17, fine), willowGeometry(13, fine, 'body', 1), willowGeometry(13, fine, 'body', 2)] : [])];
    // (shared/pickups.js puts pine cones under the pines by this same rule: change the two together.)
    const kindOf = map.trees.map((t, i) => { const h = ((i * 2654435761) >>> 0) / 4294967296; if (t.kind === 'willow') return h < 0.56 ? 4 : h < 0.78 ? 6 : 7; if (t.kind === 'oak') return 5; if (t.kind === 'birch') return h < 0.5 ? 2 : 3; return h < 0.45 ? 0 : h < 0.8 ? 1 : h < 0.92 ? 2 : 3; });
    // Sink each trunk to the lowest ground around it so nothing floats on a slope.
    const low = (x, z, r) => Math.min(groundHeight(x - r, z - r), groundHeight(x + r, z - r), groundHeight(x - r, z + r), groundHeight(x + r, z + r), groundHeight(x, z));
    let tresses = null, tressMat = null;
    kinds.forEach((geo, k) => {
      const list = map.trees.map((t, i) => [t, i]).filter(([, i]) => kindOf[i] === k);
      if (!list.length) return;
      const trees = outlinedInstanced(geo, treeMat, list.length, 0.0018, true), c = new THREE.Color();
      list.forEach(([t, i], j) => {
        const tallish = 0.94 + ((i * 53) % 17) / 130;
        trees.mesh.setMatrixAt(j, trs(t.x, low(t.x, t.z, 0.35 * t.s) - 0.12, t.z, 0, (i * 2.3) % 6.28, 0, t.s, t.s * tallish, t.s));
        const v = 0.88 + ((i * 31) % 19) / 80; trees.mesh.setColorAt(j, c.setRGB(v * (0.97 + ((i * 7) % 5) / 60), v, v * 0.96));
      });
      trees.mesh.instanceMatrix.needsUpdate = true;
      trees.mesh.computeBoundingSphere(); trees.line.computeBoundingSphere();
      scene.add(trees.mesh, trees.line);
      // A willow's hanging tresses, as their own two-sided, unlined mesh in the same places.
      // (Kinds 6 and 7 are willows too: one with a little door between its roots, one with a rope swing.)
      if (k === 4 || k >= 6) {
        const hang = new THREE.InstancedMesh(tresses ||= willowGeometry(13, fine, 'tresses'), tressMat ||= toonMaterial({ vertexColors: true, sway: 'hang', wet: true, side: THREE.DoubleSide }), list.length);
        list.forEach(([t, i], j) => { const mm = new THREE.Matrix4(); trees.mesh.getMatrixAt(j, mm); hang.setMatrixAt(j, mm); });
        hang.instanceMatrix.needsUpdate = true; hang.computeBoundingSphere(); hang.name = 'plants';
        scene.add(hang);
      }
    });
    // The woods beyond. Past where anyone can walk, the bowl round the valley is thick with trees right out to the end
    // of the ground, thinner where they meet the fighting ground and closest at the back. They're only to be looked at:
    // no one can reach them, so the map the server knows has none of them, and nothing needs to bump into them.
    // (In eight wedges round the valley, so only the ones in view are drawn; and the back rows are plain pines with no
    // ink line, which at that distance was never seen.)
    const woods = [];
    {
      const WR = rng(map.mode === 'conquest' ? 613 : 211), rim = (map.bounds || 74) + 2.5, cells = new Map(), cell = (x, z) => Math.floor(x / 3) + ',' + Math.floor(z / 3);
      const put = (t) => { const k = cell(t.x, t.z); (cells.get(k) || cells.set(k, []).get(k)).push(t); };
      const taken = (x, z, gap) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of cells.get(cell(x + i * 3, z + j * 3)) || []) if (Math.hypot(t.x - x, t.z - z) < gap) return true; return false; };
      map.trees.forEach(put);
      for (let tries = 0, want = fine ? 1250 : 520; tries < 40000 && woods.length < want; tries++) {
        const x = (WR() - 0.5) * 214, z = (WR() - 0.5) * 214, edge = Math.max(Math.abs(x), Math.abs(z)), back = edge > 92;
        if (edge < rim || WR() > 0.3 + 0.7 * Math.min(1, (edge - rim) / 12)) continue;
        if (taken(x, z, back ? 2.7 : 3.1) || road(x, z) > 0.05 || (map.water && groundHeight(x, z) < map.water.level + 0.6)) continue;
        // (Here and there among the nearer ones a birch, for its color.)
        const t = { x, z, back, s: back ? 1.05 + WR() * 0.95 : 0.9 + WR() * 0.8, kind: !back && WR() < 0.08 ? (WR() < 0.5 ? 2 : 3) : WR() < 0.55 ? 0 : 1, turn: WR() * 6.28, wedge: Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 8) % 8 };
        put(t); woods.push(t);
      }
      const plain = fine ? [pineGeometry(7, { fine: false }), pineGeometry(23, { fine: false, tiers: 5, wide: 1.6, tall: 0.92, dark: '#2c4f31', light: '#7ea04f' })] : kinds;
      const stands = new Map(), c = new THREE.Color();
      for (const t of woods) { const k = (t.back ? 'b' : 'n') + t.kind + t.wedge; (stands.get(k) || stands.set(k, []).get(k)).push(t); }
      for (const [k, list] of stands) {
        const back = k[0] === 'b', kind = +k[1];
        const stand = back ? { mesh: new THREE.InstancedMesh(plain[kind], treeMat, list.length) } : outlinedInstanced(kinds[kind], treeMat, list.length, 0.0018, true);
        list.forEach((t, j) => {
          const n = Math.abs(Math.round(t.x * 37 + t.z * 91)), v = (back ? 0.8 : 0.86) + ((n * 31) % 19) / 80;
          stand.mesh.setMatrixAt(j, trs(t.x, low(t.x, t.z, 0.35 * t.s) - 0.12, t.z, 0, t.turn, 0, t.s, t.s * (0.94 + ((n * 53) % 17) / 130), t.s));
          stand.mesh.setColorAt(j, c.setRGB(v * (0.97 + ((n * 7) % 5) / 60), v, v * 0.96));
        });
        stand.mesh.instanceMatrix.needsUpdate = true;
        if (back) stand.mesh.name = 'woods';
        for (const o of [stand.mesh, stand.line]) if (o) { o.computeBoundingSphere(); o.boundingSphere.radius += 3; o.frustumCulled = true; scene.add(o); }
      }
    }
    const rocks = outlinedInstanced(rockGeometry(5, fine ? 2 : 1), worldMat, map.rocks.length, 0.0024);
    map.rocks.forEach((r, i) => rocks.mesh.setMatrixAt(i, trs(r.x, low(r.x, r.z, 0.6 * r.s) - 0.1, r.z, 0, i, 0, r.s, r.s * 1.2, r.s)));
    rocks.mesh.instanceMatrix.needsUpdate = true;
    rocks.mesh.computeBoundingSphere(); rocks.line.computeBoundingSphere();
    scene.add(rocks.mesh, rocks.line);
    // Stones on the bare ground: the trodden road and yard and the steep earth of the banks. No ink round them, so at a
    // distance they read as grit, not as marks drawn on the ground.
    {
      const geo = rockGeometry(11, 0), col = geo.getAttribute('color'), pos = geo.getAttribute('position'), c = new THREE.Color();
      for (let i = 0; i < col.count; i += 3) { c.set('#6f685f').lerp(new THREE.Color('#a69f8f'), Math.max(0, Math.min(1, 0.5 + pos.getY(i)))); for (let j = 0; j < 3; j++) col.setXYZ(i + j, c.r, c.g, c.b); }
      let a = 977; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
      const spots = [], near = [];
      const bare = (x, z) => {
        const gx = groundHeight(x + 0.5, z) - groundHeight(x - 0.5, z), gz = groundHeight(x, z + 0.5) - groundHeight(x, z - 0.5);
        if (road(x, z) < 0.45 && gx * gx + gz * gz < 0.2) return false;
        near.length = 0; world.boxesIn(x - 0.3, z - 0.3, x + 0.3, z + 0.3, near);
        return !near.length;
      };
      // In little gatherings, a big one or two with smaller ones round them, as loose stones lie.
      // (A share kept for the road and the yard, the bare ground fought over most, which the banks would outnumber.)
      for (let i = 0; i < 24000 && spots.length < (fine ? 1500 : 600); i++) {
        const lane = !!map.fort && spots.length < (fine ? 420 : 170), x = lane ? (rnd() - 0.5) * 16 : (rnd() - 0.5) * 150, z = lane ? FORT.z0 - 14 + rnd() * (70 - FORT.z0) : (rnd() - 0.5) * 150;
        if (!bare(x, z)) continue;
        for (let k = 0, n = 2 + Math.floor(rnd() * 5); k < n; k++) {
          const a2 = rnd() * 6.28, r = k ? 0.15 + rnd() * 0.8 : 0, sx = x + Math.cos(a2) * r, sz2 = z + Math.sin(a2) * r;
          if (k && !bare(sx, sz2)) continue;
          spots.push([sx, groundHeight(sx, sz2), sz2, k ? 0.05 + rnd() ** 2 * 0.1 : 0.1 + rnd() * 0.14]);
        }
      }
      const mesh = new THREE.InstancedMesh(geo, worldMat, spots.length), tint = new THREE.Color();
      spots.forEach(([x, h, z, sz], i) => {
        mesh.setMatrixAt(i, trs(x, h - sz * 0.15, z, (rnd() - 0.5) * 0.5, rnd() * 6.28, 0, sz * (1 + rnd() * 0.5), sz * 0.8, sz));
        const v = 0.85 + rnd() * 0.25; mesh.setColorAt(i, tint.setRGB(v, v * 0.98, v * 0.95));
      });
      mesh.instanceMatrix.needsUpdate = true; mesh.receiveShadow = true; mesh.computeBoundingSphere(); mesh.name = 'pebbles';
      scene.add(mesh);
    }
    // Soft contact shadows so trees and boulders sit in the ground.
    {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d');
      const g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
      g.addColorStop(0, 'rgba(40,30,35,0.42)'); g.addColorStop(0.6, 'rgba(40,30,35,0.18)'); g.addColorStop(1, 'rgba(40,30,35,0)');
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
      const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
      const spots = [...map.trees.map((t) => [t.x, t.z, 3.2 * t.s]), ...woods.filter((t) => !t.back).map((t) => [t.x, t.z, 3.2 * t.s]), ...map.rocks.map((r) => [r.x, r.z, 2.6 * r.s])];
      const sh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }), spots.length);
      spots.forEach(([px, pz, size], i) => sh.setMatrixAt(i, trs(px, groundHeight(px, pz) + 0.04, pz, 0, 0, 0, size)));
      sh.instanceMatrix.needsUpdate = true; sh.computeBoundingSphere();
      sh.renderOrder = 1;
      scene.add(sh);
    }
    const R = rng(8);
    const bushes = [];
    for (let i = 0; i < 70; i++) {
      const x = (R() - 0.5) * 140, z = (R() - 0.5) * 140;
      if (map.fort) {
        if (x > FORT.x0 - 3 && x < FORT.x1 + 3 && z > FORT.z0 - 3 && z < FORT.z1 + 3) continue;
        if (Math.abs(x) < 6 && z > -6 && z < 58) continue;
      } else {
        if (road(x, z) > 0.05 || (map.water && groundHeight(x, z) < map.water.level + 0.5) || world.boxesIn(x - 2, z - 2, x + 2, z + 2).length) continue;
        if ((map.flags || []).some((f) => Math.hypot(f.x - x, f.z - z) < f.r + 2)) continue;
      }
      bushes.push([x, z]);
    }
    const bm = outlinedInstanced(bushGeometry(3, quality === 'high' ? 1 : 0), worldMat, bushes.length, 0.0022);
    this.bushSpots = bushes.map(([x, z], i) => [x, z, 0.7 + (i % 5) * 0.12]);
    bushes.forEach(([x, z], i) => bm.mesh.setMatrixAt(i, trs(x, low(x, z, 0.5) - 0.1, z, 0, i, 0, 0.7 + (i % 5) * 0.12)));
    bm.mesh.instanceMatrix.needsUpdate = true;
    scene.add(bm.mesh, bm.line);
    // The well's roof and bucket, toadstools in rings and under the trees, acorns under the oaks.
    buildDressing(scene, { map, world, road, worldMat, fine });

    const blocked = (x, z) => {
      if (road(x, z) > 0.45) return true;
      if (Math.abs(groundHeight(x + 0.4, z) - groundHeight(x - 0.4, z)) + Math.abs(groundHeight(x, z + 0.4) - groundHeight(x, z - 0.4)) > 0.45) return true;
      for (const id of world.boxesIn(x - 0.5, z - 0.5, x + 0.5, z + 0.5)) return true;
      return false;
    };
    // Turf round the viewer (High only): a thick coat underfoot, thinning away over a few dozen strides.
    for (const t of this.turfTex || []) t.dispose();
    this.turf = null; this.turfTex = [this.ground.tex, this.groundTurf];
    if (quality === 'high') {
      const boxes = [];
      for (const p of world.pieces) { const g = groundHeight(p.x, p.z); if (world.alive[p.id] && p.y < g + 0.6 && p.y + p.sy > g - 0.3) boxes.push([p.x, p.z, p.sx, p.sz]); }
      const mask = turfMask(this.ground, {
        water: map.water ? map.water.level : null, boxes,
        clear: [...map.trees.map((t) => [t.x, t.z, 0.9 * t.s, 2.3 * t.s]), ...map.rocks.map((q) => [q.x, q.z, 1.05 * q.s, 1.5 * q.s]), ...bushes.map(([x, z]) => [x, z, 0.3, 0.9])],
      });
      this.turfTex.push(mask.tex);
      this.turf = turfRing(this.ground, mask); this.turfMask = mask;
      this.thinTurf();
      this.turfIn = mask.at;
      scene.add(this.turf);
    }
    const grown = grassField(scene, quality === 'high' ? 2900 : 600, 150, blocked, 6, { rich: quality === 'high', trees: map.trees, rocks: map.rocks, turf: !!this.turf, camp: !!map.fort });
    // What lives in the meadow, and what the battle does to it (clocks blown, bushes shaken, birds put up).
    this.life = new Meadow(this, scene, {
      bushes: { mesh: bm.mesh, spots: this.bushSpots }, clocks: grown.clocks || null, blooms: grown.blooms || [], fine: quality === 'high',
      leafy: map.trees.filter((t, i) => kindOf[i] >= 2).map((t) => ({ x: t.x, y: groundHeight(t.x, t.z), z: t.z, s: t.s })), hues: summer ? [2, 2, 3] : [0, 1, 3],
    });

    // Things lying about to pick up and throw.
    if (this.pickups) this.pickups.held.removeFromParent();
    this.pickups = new Pickups(scene, map, this.fx);

    this.pieces = new PieceRenderer(scene, world, quality === 'high');
    // A falling piece hitting the ground kicks up dust and thumps.
    this.pieces.onLand = (x, y, z, size) => {
      // Into the river: a splash and a plunge, not dust.
      const W = this.world.map.water;
      if (W && groundHeight(x, z) < W.level - 0.1 && y < W.level + 0.3) {
        for (let i = 0; i < 7; i++) { const ang = (i / 7) * 6.28; this.fx.puff(x + Math.cos(ang) * 0.4, W.level + 0.1, z + Math.sin(ang) * 0.4, { size: 0.22 * size, grow: 2, life: 0.6, vy: 1.8 + Math.random() * 1.2, vx: Math.cos(ang), vz: Math.sin(ang), drag: 2.2 }); }
        play('splash', [x, W.level, z], 0.4 + size * 0.3, 0.9);
        return;
      }
      this.fx.puff(x, y + 0.2, z, { size: 0.45 * size, grow: 1.7 * size, life: 1, vy: 0.3, drag: 2.5 });
      this.fx.puff(x + (Math.random() - 0.5), y + 0.15, z + (Math.random() - 0.5), { size: 0.35 * size, grow: 1.3 * size, life: 0.8, vy: 0.15, drag: 2.5 });
      if (this.t - (this._thumpT ?? -1) > 0.08) { this._thumpT = this.t; play('thump', [x, y, z], 0.35 + size * 0.3); }
    };

    // Butterflies keep above the river, and only Pinehold has a fort to keep out of.
    if (this.butterflies) { const W = map.water; this.butterflies.floor = W ? (x, z) => Math.max(groundHeight(x, z), W.level + 0.2) : null; this.butterflies.fort = map.mode !== 'conquest'; }
    this.fx.darkAt = null;
    if (map.mode === 'conquest') {
      this.flags = []; this.pennants = []; this.ring = null; this.capArc = null; this.outposts = null; this.ram = null;
      this.cq = buildConquest(this, scene, map, worldMat);
      this.fx.darkAt = (x, z, y) => this.cq.caveAt(x, z, y);
    } else {
      // The banner on its pole in the middle of the yard, and pennants on the gate towers.
      const o = map.objective;
      const pole = outlined(mergeGeometries([
        painted(new THREE.CylinderGeometry(0.08, 0.1, 6.5, 7), MAT.woodDark, trs(0, 3.25, 0)),
        painted(new THREE.SphereGeometry(0.16, 8, 6), MAT.brass, trs(0, 6.55, 0)),
      ]), worldMat, 0.0022);
      pole.position.set(o.x, o.y, o.z);
      scene.add(pole);
      this.flags = [0, 1].map((t) => { const b = makeBanner(t, 1.5, 2.2); b.visible = false; scene.add(b); return b; });
      // Pennants stand on the tower roofs (map.decor says which piece holds each one up).
      this.pennants = [];
      for (const d of map.decor.filter((q) => q.kind === 'pennant')) {
        const group = new THREE.Group();
        group.position.set(d.x, d.y, d.z);
        const stick = outlined(painted(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 5), MAT.woodDark, trs(0, 0.8, 0)), worldMat, 0.002);
        const pair = [0, 1].map((t) => { const b = makeBanner(t, 0.8, 1.2); b.position.set(0, 1.25, 0); b.visible = false; group.add(b); return b; });
        group.add(stick);
        scene.add(group);
        this.pennants.push({ group, pair, on: d.on, home: group.position.clone(), state: 'up', t: 0, vy: 0, spin: 0 });
      }
      // Lantern posts: a crooked pole with a little roofed lamp on an iron crook. The posts stand there all day; the
      // flame and its warm glow come on at dusk.
      {
        const glowTex = this.glowTex, lined = [], bare = [], flat = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
        this.torches = [];
        const spots = [[-2.9, FORT.z1 + 0.6], [2.9, FORT.z1 + 0.6], [-3, -21], [3, -21], [0, FORT.z0 - 0.8]];
        spots.forEach(([x, z], i) => {
          const post = lanternPost(i), M = new THREE.Matrix4().makeRotationY(x > 0 ? Math.PI : x < 0 ? 0 : Math.PI / 2).setPosition(x, groundHeight(x, z) - 0.04, z);
          for (const q of post.lined) lined.push(q.applyMatrix4(M));
          for (const q of post.bare) bare.push(q.applyMatrix4(M));
          const g = new THREE.Group();
          const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fx.fireTex, transparent: true, depthWrite: false }));
          flame.scale.setScalar(0.2);
          const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
          glow.scale.setScalar(3.2);
          g.add(flame, glow);
          g.position.set(...post.lamp).applyMatrix4(M);
          g.userData = { flame, glow, ph: Math.random() * 6, lampY: 0, fs: 0.2 };
          g.visible = false;
          scene.add(g); this.torches.push(g);
        });
        const posts = outlined(flat(lined), worldMat, 0.002);
        posts.add(new THREE.Mesh(flat(bare), worldMat));
        scene.add(posts);
      }
      // Capture ring drawn on the ground with ink dashes.
      const ringTex = (() => {
        const c = document.createElement('canvas'); c.width = c.height = 512;
        const pen = new Pen(c.getContext('2d'), 3);
        const x = c.getContext('2d');
        x.lineCap = 'round';
        for (let i = 0; i < 48; i++) {
          const a0 = (i / 48) * Math.PI * 2, a1 = a0 + 0.08;
          pen.line([[256 + Math.cos(a0) * 236, 256 + Math.sin(a0) * 236], [256 + Math.cos((a0 + a1) / 2) * 238, 256 + Math.sin((a0 + a1) / 2) * 238], [256 + Math.cos(a1) * 236, 256 + Math.sin(a1) * 236]], 7, '#3a2a1e');
        }
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
      })();
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(o.r * 2, o.r * 2), new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(o.x, o.y + 0.06, o.z);
      scene.add(ring);
      this.ring = ring;
      // Capture progress painted on the ground inside the ring, in the attackers' colour.
      this.capArc = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
      this.capArc.rotation.x = -Math.PI / 2; this.capArc.position.set(o.x, o.y + 0.07, o.z);
      scene.add(this.capArc);
      this.capK = -1;
      // The outposts out in the field, and the beacons that are lit when the fort opens.
      this.outposts = map.outposts ? buildOutposts(this, scene, map, worldMat, ringTex) : null;
      // The battering ram the Lodge's timber makes, once the attackers have it.
      this.ram = map.ram ? buildRam(this, scene, map, worldMat) : null;

      // The attackers' camp: tents around a fire pit.
      const tents = outlinedInstanced(tentGeometry(0), worldMat, 6, 0.0022);
      // Pitched inside the ring of ribbons that holds the attackers until the battle starts.
      [[-11, 57.5], [11, 57.5], [-10.5, 48], [10.5, 48], [-5, 63], [5, 63]].forEach(([x, z], i) => tents.mesh.setMatrixAt(i, trs(x, groundHeight(x, z) - 0.05, z, 0, i * 0.7, 0)));
      tents.mesh.instanceMatrix.needsUpdate = true;
      scene.add(tents.mesh, tents.line);
      const { fire, spot: fireSpot, flames: campFlames } = campFire(this, scene, 0, 56, worldMat);
      const campGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: '#ffb46a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 }));
      campGlow.position.set(0, 0.6, 0); campGlow.scale.setScalar(6); fire.add(campGlow);
      this.camps = [{ spot: fireSpot, flames: campFlames, glow: campGlow }];
      this.ribbons = ribbonSet([new CampRibbons(scene, world.map.pen, worldMat)], false);
    }
    // (On a second build the shadow flags are set here; the first is done with everything else in the constructor.)
    if (this.shadows && this.builtOnce) scene.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshToonMaterial) { o.receiveShadow = true; if (o.name !== 'terrain' && o.name !== 'plants' && o.name !== 'woods') o.castShadow = true; } });
    this.builtOnce = true;
    if (this.shadows) this.renderer.shadowMap.needsUpdate = true;
  }

  // How tall a view (degrees) to use for one that is `fov` on an ordinary 16:9 screen. On a phone held sideways the
  // screen is much wider than that, and the same height would pull everything toward its ends out of shape.
  viewFov(fov) {
    const wide = this.camera.aspect / (16 / 9);
    if (!this.capWide || wide <= 1) return fov;
    return (Math.atan(Math.tan((fov * Math.PI) / 360) / wide) * 360) / Math.PI;
  }

  // The picture's size on screen and the size it's drawn at, for the server's log.
  shape() { const c = this.renderer.domElement, b = c.getBoundingClientRect(); return { sw: b.width, sh: b.height, dw: c.width, dh: c.height }; }

  resize() {
    this.sizeStale = false;
    const c = this.renderer.domElement;
    const w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight, was = this.sized;
    if (was && was[0] === w && was[1] === h) return;
    this.sized = [w, h];
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vmCam.aspect = w / h; this.vmCam.updateProjectionMatrix();
  }

  // ---- match state ----
  // Weather for the match: 'fair', 'mist' or 'drizzle'. Layered under the time of day.
  setWeather(kind) {
    this.weather = kind;
    shared.wet.value = kind === 'drizzle' ? 1 : kind === 'mist' ? 0.3 : 0;
    if (kind === 'drizzle' && !this.rain) {
      const n = this.quality === 'high' ? 650 : 200;
      const geo = new THREE.PlaneGeometry(0.02, 0.7);
      this.rain = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#e6edf2', transparent: true, opacity: 0.36, depthWrite: false, side: THREE.DoubleSide }), n);
      this.rain.frustumCulled = false;
      this.rainDrops = Array.from({ length: n }, () => ({ x: (Math.random() - 0.5) * 40, y: Math.random() * 18, z: (Math.random() - 0.5) * 40 }));
      this.scene.add(this.rain);
      // Little rings where drops land on the ground near you.
      const sn = this.quality === 'high' ? 48 : 24;
      const ring = new THREE.RingGeometry(0.78, 1, 14); ring.rotateX(-Math.PI / 2);
      this.splash = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ color: '#eef3f4', transparent: true, opacity: 0.42, depthWrite: false, fog: true }), sn);
      this.splash.frustumCulled = false;
      this.splashes = Array.from({ length: sn }, () => ({ t: Math.random() * 0.45, x: 0, y: -99, z: 0, s: 1 }));
      this.scene.add(this.splash);
    }
    if (this.rain) { this.rain.visible = kind === 'drizzle'; this.splash.visible = kind === 'drizzle'; }
    setRain(kind === 'drizzle');
    this.applyTimeOfDay();
  }

  // Lend the few lamps there are to whichever fires are nearest, fading as they change hands.
  lightLamps(dt) {
    const dusk = Math.max(0, Math.min(1, (this.tod - 0.35) / 0.5)), c = this.camera.position;
    if (!this._fires) {
      this._fires = this.torches.map((t) => ({ x: t.position.x, y: t.position.y + (t.userData.lampY ?? 2.3), z: t.position.z, k: t.userData.lampK ?? 1, ph: t.userData.ph, always: !!t.userData.always }));
      for (const c of this.camps) this._fires.push({ x: c.spot[0], y: c.spot[1] + 0.7, z: c.spot[2], k: 0.62, ph: 2 });
    }
    const lit = dusk > 0 ? this._fires : this._fires.filter((f) => f.always);
    if (lit.length && !(this._lampAt > this.t)) {
      this._lampAt = this.t + 0.4;
      const near = [...lit].sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z)).slice(0, this.lamps.length);
      for (const l of this.lamps) if (l.userData.at && !near.includes(l.userData.at)) l.userData.go = true;
      for (const f of near) if (!this.lamps.some((l) => l.userData.at === f)) { const l = this.lamps.find((q) => !q.userData.at || (q.userData.go && q.userData.k < 0.05)); if (l) { l.userData.at = f; l.userData.go = false; l.position.set(f.x, f.y, f.z); } }
    }
    for (const l of this.lamps) {
      const u = l.userData, f = u.at, want = f && !u.go ? (f.always ? Math.max(0.55, dusk) : dusk) : 0;
      u.k += (want - u.k) * Math.min(1, dt * 5);
      l.intensity = f && u.k > 0.01 ? u.k * f.k * 14 * (0.88 + Math.sin(this.t * 13 + f.ph) * 0.07 + Math.sin(this.t * 7.3 + f.ph * 2) * 0.06) : 0;
    }
  }

  // The sun's shadows cover the ground around and ahead of the viewer, moving in whole steps of the map so they don't crawl.
  placeSun(now) {
    if (!this.shadows || !this.sunUse) return;
    const { sun } = this.light, c = this.camera, d = this.sunUse, f = this._sunF || (this._sunF = new THREE.Vector3());
    c.getWorldDirection(f); f.y = 0; if (f.lengthSq() > 1e-4) f.normalize();
    const cx = c.position.x + f.x * SHADE * 0.55, cz = c.position.z + f.z * SHADE * 0.55, cy = groundHeight(c.position.x, c.position.z);
    // Axes across the map, to snap along.
    const rx = this._sunR || (this._sunR = new THREE.Vector3()), up = this._sunU || (this._sunU = new THREE.Vector3());
    rx.set(0, 1, 0).cross(d).normalize(); up.crossVectors(d, rx).normalize();
    const p = this._sunP || (this._sunP = new THREE.Vector3()), step = (SHADE * 2) / 2048;
    p.set(cx, cy, cz);
    const a = p.dot(rx), b = p.dot(up);
    p.addScaledVector(rx, Math.round(a / step) * step - a).addScaledVector(up, Math.round(b / step) * step - b);
    sun.target.position.copy(p); sun.position.copy(p).addScaledVector(d, 95);
    sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
  }
  // A step coarser each time it can't keep up (judged over a few seconds of real play), but only while that helps. A
  // step that hasn't made frames at least a tenth quicker six seconds on is taken back, and no more are tried: the time
  // is going on something other than the pixels (as on an iPad, where it went down to half its sharpness and was no
  // quicker), and a soft picture for nothing looks foggy.
  keepUp(dt) {
    if (this.sharpLock || this.keepShadows) return;
    const q = dt < 0.5 ? dt : 0.016, busy = this.avatars.size > 2;
    // How long a frame takes in a fight, smoothed over a couple of seconds.
    if (busy) this.frameS = this.frameS == null ? q : this.frameS + (q - this.frameS) * Math.min(1, q / 2);
    const T = this.sharpTry;
    if (T) {
      if (busy) T.after += q;
      if (T.after < 6) return;
      this.sharpTry = null;
      if (this.frameS > T.before * 0.9) this.setSharp(T.from, true); else this.setSharp(this.sharpAt);
      return;
    }
    if (this.sharpAt >= this.sharps.length - 1) return;
    this.dragFor = busy && q > 1 / 44 ? (this.dragFor || 0) + q : Math.max(0, (this.dragFor || 0) - q * 2);
    if (this.dragFor > 4) { this.dragFor = 0; this.sharpTry = { from: this.sharpAt, before: this.frameS, after: 0 }; this.setSharp(this.sharpAt + 1, false, false); }
  }
  // Draw at sharpness step i (0 is the finest); `lock`: and stay there. Kept for the rest of the visit (`keep`; a step
  // still on trial isn't).
  setSharp(i, lock = false, keep = true) {
    if (i !== this.sharpAt) { this.sharpAt = i; this.thinTurf(); this.renderer.setPixelRatio(this.sharps[i]); }
    if (lock) this.sharpLock = true;
    if (keep) try { sessionStorage.setItem('pw.sharp.' + this.quality, i); if (lock) sessionStorage.setItem('pw.sharpLock.' + this.quality, '1'); } catch {}
  }
  dropShadows() { this.shadows = false; this.light.sun.castShadow = false; this.renderer.shadowMap.enabled = false; this.thinTurf(); this.applyTimeOfDay(); }
  // A machine that can't keep up gets less turf as well: about half once it has given up its shadows, and less again
  // with each step down in sharpness. (The tufts are in shuffled order, so drawing fewer thins it evenly.)
  // The turf laid anew in other rings (see TURF in world.js): for trying how thick it can be and what that costs.
  setTurf(levels) {
    if (!this.turf) return;
    this.scene.remove(this.turf);
    this.turf = turfRing(this.ground, this.turfMask, levels);
    for (const m of this.turf.children) m.receiveShadow = !!this.shadows;
    this.thinTurf(); this.scene.add(this.turf);
  }
  thinTurf() { if (this.turf) this.turf.userData.thin((this.shadows === false ? 0.55 : 1) * 0.72 ** (this.sharpAt || 0)); }

  // A ring spreading through the grass from (x, z): a blast, a slam, a howl. Two at once at most; a new one takes the fainter's place.
  ripple(x, z, power = 1, speed = 13, life = 0.9) {
    const l = this.ripples || (this.ripples = [{ k: 0 }, { k: 0 }]), q = l[0].k <= l[1].k ? l[0] : l[1], c = this.camera.position;
    // (Two at once is all the grass is asked to show: a new one takes the fainter's place, unless it's fainter still or too far off to see.)
    if (power <= q.k || Math.abs(x - c.x) > 55 || Math.abs(z - c.z) > 55) return;
    Object.assign(q, { x, z, power, speed, life, t: 0, k: power });
  }

  // Time of day: 0 is a bright afternoon, 1 is dusk. The second round of a match is fought at dusk.
  setTimeOfDay(k, instant = false) { this.todTarget = k; if (instant) { this.tod = k; this.applyTimeOfDay(); } }

  applyTimeOfDay() {
    const k = this.tod, L = (a, b) => new THREE.Color(a).lerp(new THREE.Color(b), k);
    const { sun, hemi } = this.light;
    sun.color.copy(L('#fff1d2', '#ffb070')); sun.intensity = 2.5 - k * 0.7;
    this.sunDir.set(-46 - k * 32, 48 - k * 34, 12 + k * 14);
    // (Low in the sky at dusk, but not so low that the shadows run on for ever.)
    sun.position.copy(this.sunDir); if (this.shadows) sun.position.y = Math.max(sun.position.y, 24);
    this.sunUse = sun.position.clone().normalize();
    // The lower the sun, the more the shadow map needs to be told to leave the ground itself alone.
    { const g = 1 / Math.max(0.25, this.sunUse.y) - 1; sun.shadow.normalBias = 0.05 + g * 0.07; sun.shadow.bias = -0.0004 - g * 0.0006; }
    hemi.color.copy(L('#d9dcef', '#9a86b8')); hemi.groundColor.copy(L('#8a7a62', '#5a4440')); hemi.intensity = 1.16 - k * 0.24;
    this.scene.fog.color.copy(L('#e6d9b9', '#d8a88a'));
    // Weather tints and thickens the air.
    const wx = this.weather || 'fair';
    if (wx === 'mist') { this.scene.fog.near = 4; this.scene.fog.far = 62; this.scene.fog.color.lerp(new THREE.Color('#e3e6df'), 0.75); sun.intensity *= 0.7; }
    else if (wx === 'drizzle') { this.scene.fog.near = 20; this.scene.fog.far = 110; this.scene.fog.color.lerp(new THREE.Color('#b9c0c2'), 0.6); sun.intensity *= 0.55; hemi.intensity *= 0.9; }
    else { this.scene.fog.near = 35; this.scene.fog.far = 150; }
    this.sky.look(k, wx, this.sunDir, this.scene.fog.color);
    // Thin, hazy or gone, by the weather.
    sun.shadow.intensity = wx === 'mist' ? 0.4 : wx === 'drizzle' ? 0.3 : 1;
    shared.cloud.value = this.shadows && wx === 'fair' ? Math.max(0, 1 - k * 1.4) : 0;
    this.placeSun(true);
    if (this.fx) this.fx.tint.copy(L('#ffffff', '#c79f90')).multiplyScalar(wx === 'drizzle' ? 0.86 : 1);
    for (const t of this.torches || []) t.visible = !!t.userData.always || k > 0.4;
    if (this.cq) this.cq.timeOfDay(k, wx);
    // At dusk the drifting motes become fireflies.
    if (this.motes) {
      const m = this.motes.material;
      m.color.copy(L('#ffffff', '#e8ff8a'));
      m.size = 0.09 + k * 0.07;
      const glow = k > 0.5;
      if ((m.blending === THREE.AdditiveBlending) !== glow) { m.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending; m.needsUpdate = true; }
    }
    setAmbienceMood(k);
  }

  setDefenders(team) {
    this.defenders = team;
    if (this.cq) return;
    this.flags.forEach((f, i) => { f.visible = i === team; });
    this.pennants.forEach((pn) => pn.pair.forEach((b, i) => { b.visible = i === team; }));
    this.outposts?.setDefenders(team);
  }

  setCapture(k, attackers, contested = false) {
    // The banner slides down the pole as the attackers hold the ring.
    const o = this.world.map.objective;
    if (!o) return;
    const kk = Math.round(Math.min(1, Math.max(0, k)) * 240) / 240;
    if (kk !== this.capK) {
      this.capK = kk; this.capArc.geometry.dispose();
      this.capArc.geometry = kk > 0 ? new THREE.RingGeometry(o.r * 0.78, o.r * 0.94, 72, 1, Math.PI / 2, Math.PI * 2 * kk) : new THREE.BufferGeometry();
    }
    if (attackers != null) this.capArc.material.color.set(TEAMS[attackers].main);
    this.capContested = !!contested;
    const top = o.y + 6.3, bottom = o.y + 2.4;
    const y = top - (top - bottom) * Math.min(1, k);
    for (const f of this.flags) f.position.set(o.x + 0.08, y, o.z);
    if (k >= 1 && attackers != null) this.flags.forEach((f, i) => { f.visible = i === attackers; });
  }

  // Anything resting on a piece goes when that piece goes.
  checkSupports(instant = false) {
    for (const pn of this.pennants) {
      if (pn.state === 'up' && !this.world.alive[pn.on]) {
        if (instant) { pn.state = 'gone'; pn.group.visible = false; continue; }
        pn.state = 'falling'; pn.t = 0; pn.vy = 2; pn.spin = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 2);
      }
    }
  }

  // A new round: everything stands again.
  resetSupports() {
    for (const pn of this.pennants) {
      pn.state = 'up'; pn.group.visible = true; pn.group.position.copy(pn.home); pn.group.rotation.set(0, 0, 0);
    }
    this.fx.clearStuck();
  }

  // A paw print where a foot came down: on the dirt road and yard, or anywhere once the rain has made mud.
  stepPrint(x, y, z, yaw, side, sp) {
    const gy = groundHeight(x, z);
    if (y > gy + 0.3) return;
    // Wading: a ring on the water and a little spray, no print.
    const W = this.world.map.water;
    if (W && gy < W.level + 0.02) {
      this.fx.puff(x, W.level + 0.08, z, { size: 0.16, grow: 2.2, life: 0.5, vy: 0.5, drag: 3 });
      if (this.fx.footprint) this.fx.footprint(x, W.level + 0.005, z, yaw, side, 0.32, 0.25, 1.2);
      return;
    }
    this.life.step(x, z, this.turfIn ? this.turfIn(x, z) : 0);
    const k = Math.min(1, this.road(x, z));
    const str = this.weather === 'drizzle' ? 0.3 + 0.35 * k : k > 0.25 ? 0.15 + 0.25 * k : 0;
    if (str <= 0) return;
    // A step covers two strides' worth of ground, so press both feet: this one ahead, the other behind.
    const size = (SPECIES[sp]?.radius || 0.42) * 0.6, life = this.weather === 'drizzle' ? 14 : 8, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    this.fx.footprint(x + fx * 0.3, gy, z + fz * 0.3, yaw, side, size, str, life);
    this.fx.footprint(x - fx * 0.5, gy, z - fz * 0.5, yaw, -side, size, str, life - 0.4);
  }

  // ---- avatars ----
  // How high the ground is under a foot (near enough: the earth, or the boards they're on).
  get underfoot() { return this._uf || (this._uf = (x, z) => groundHeight(x, z)); }
  avatar(id, sp, team, name, isAlly, player = false) {
    let a = this.avatars.get(id);
    if (a && (a.sp !== sp || a.team !== team)) { this.dropAvatar(id); a = null; }
    if (!a) {
      const c = makeCreature(sp, team);
      const group = new THREE.Group();
      const blob = blobShadow(this.shadows ? 0.42 : 0.6);
      group.add(c.root, blob);
      if (this.shadows) for (const me of c.meshes) { me.castShadow = me === c.meshes[0]; me.receiveShadow = me === c.meshes[0]; }
      const tag = nameTag(name, team, isAlly, player);
      tag.position.y = c.height + 0.45;
      group.add(tag);
      this.scene.add(group);
      a = { id, sp, team, c, group, tag, blob, swingAt: -1, lastSwingN: -1, deadAt: -1, name, phase: 0, lastT: this.t, air: false, landAt: -9, hurtAt: -9, relAt: -9, prevDraw: 0, trail: null };
      this.avatars.set(id, a);
    }
    return a;
  }

  nameTag(name, team) { return nameTag(name, team, true); }
  dropAvatar(id) { const a = this.avatars.get(id); if (a) { if (a.trail) { a.trail.clear(); a.trail.owner = null; } this.scene.remove(a.group); a.c.skeleton.dispose(); this.avatars.delete(id);
    // Its own bow and mallet are built for it alone (the body shares its model with others of its kind).
    const own = new Set(a.c.meshes);
    a.c.root.traverse((o) => { if (o.isMesh && !own.has(o) && o.geometry) o.geometry.dispose(); });
    if (a.c.meshes[0] && a.c.meshes[0].material && !a.c.meshes[0].material.uniforms) a.c.meshes[0].material.dispose();
    // What was drawn just for this one (its name, health bar and glow) goes with it; models are shared.
    for (const o of [a.tag, a.hpBar, a.rally]) { const m = o && (o.material || o.sp?.material); if (m) { m.map?.dispose(); m.dispose(); } if (o && o === a.rally) o.geometry.dispose(); }
    // Its shadow on the ground is its own too (the soft picture on it is shared).
    if (a.blob) { a.blob.geometry.dispose(); a.blob.material.dispose(); } } }

  // fl: 0 normal, 1 red outline only, 2 white body and red outline.
  setFlash(a, fl) {
    if (!a.flashParts) {
      a.flashParts = [];
      a.c.root.traverse((o) => { if (o.isMesh) a.flashParts.push({ o, orig: o.material, ink: !!o.material.uniforms?.uWidth }); });
    }
    for (const p of a.flashParts) {
      if (p.ink) p.o.material = fl ? outlineMaterial(p.orig.uniforms.uWidth.value, FLASH_INK) : p.orig;
      else p.o.material = fl === 2 ? flashMat() : p.orig;
    }
  }

  // Where an archer's bow is drawn, for arrows leaving it.
  bowOf(id) {
    const a = this.avatars.get(id), b = a && a.group.visible && a.c.parts.bow;
    return b ? b.getWorldPosition(new THREE.Vector3()) : null;
  }

  // A swing knocked away before it could land (the 'cut' event): it stops where it is.
  cutAvatar(id) {
    const a = this.avatars.get(id);
    if (a) { a.swingAt = -1; a.earlyN = null; a.glintAt = 0; a.threatUntil = 0; }
  }

  poseAvatar(a, s) {
    const dt = Math.min(0.1, this.t - a.lastT); a.lastT = this.t;
    // Struck: thrown into the recoil in a blink, held there for the beat of the blow (longer the harder it was),
    // then let spring back. (The white flash keeps its own time, so a long hold isn't a long white-out.)
    if (a.hurtHold > 0 && this.t - a.hurtAt >= 0.045) { const h = Math.min(a.hurtHold, dt); a.hurtHold -= h; a.hurtAt += h; }
    const ht = this.t - a.hurtAt, hk = a.hurtK ?? 1, ft = this.t - (a.flashAt ?? -9);
    const down = s.alive && !!s.down;
    const fl = !s.alive ? 0 : ft < 0.045 + 0.03 * hk ? 2 : ft < 0.2 || ht < 0.12 ? 1 : 0;
    if (fl !== (a.flash || 0)) { this.setFlash(a, fl); a.flash = fl; }
    a.group.position.set(s.x, s.y, s.z);
    // ...and knocked a little way back from the blow, in the drawing only (where they really stand is the server's).
    if (a.hurtFrom && ht >= 0 && ht < 0.5 && s.alive && !down) {
      const kx = s.x - a.hurtFrom[0], kz = s.z - a.hurtFrom[2], kl = Math.hypot(kx, kz);
      if (kl > 0.05) { const k = 0.11 * hk * hk * Math.sin(Math.min(1, ht / 0.05) * Math.PI / 2) * Math.exp(-Math.max(0, ht - 0.05) * 9); a.group.position.x += (kx / kl) * k; a.group.position.z += (kz / kl) * k; }
    }
    // Knocked into the river: carried off downstream on your back, bobbing, before you're gone.
    if (a.drift && !s.alive) {
      const W = this.world.map.water, R = this.world.map.river, u = this.t - a.drift.at;
      if (W && R) {
        const x = a.drift.x + (W.flow || -1) * (1.5 * u - 0.5 * Math.min(u, 1));
        a.group.position.set(x, W.level - 0.42 + Math.sin(u * 2.6) * 0.06 - Math.max(0, u - 3.2) * 0.25, R.zAt(x, a.drift.v));
        a.group.rotation.y = a.drift.yaw + Math.sin(u * 0.9) * 0.6;
      }
    } else if (s.alive && a.drift && this.t - a.drift.at > 1.5) a.drift = null; // (back in the field; just after, it's only the drawing catching up)
    // How it's really moving, in its own frame: worked out from where it's drawn, smoothed over the steps between messages.
    if (a.px == null || dt <= 0 || Math.hypot(s.x - a.px, s.z - a.pz) > 2.5) { if (dt > 0 || a.px == null) { a.vx = a.vz = a.vy = 0; } }
    else { const k = 1 - Math.exp(-dt * 16); a.vx += ((s.x - a.px) / dt - a.vx) * k; a.vz += ((s.z - a.pz) / dt - a.vz) * k; a.vy += ((s.y - a.py) / dt - a.vy) * (1 - Math.exp(-dt * 22)); }
    if (dt > 0 || a.px == null) { a.px = s.x; a.py = s.y; a.pz = s.z; }
    const sinY = Math.sin(s.yaw), cosY = Math.cos(s.yaw), vf = -a.vx * sinY - a.vz * cosY, vs = a.vx * cosY - a.vz * sinY;
    const going = Math.hypot(vf, vs);
    // Lean into turns while moving.
    const dyaw = Math.atan2(Math.sin(s.yaw - (a.lastYaw ?? s.yaw)), Math.cos(s.yaw - (a.lastYaw ?? s.yaw)));
    a.lastYaw = s.yaw;
    // Turning on the spot: the feet shuffle round.
    a.turnRate = (a.turnRate || 0) + ((dt > 0 ? Math.abs(dyaw) / dt : 0) - (a.turnRate || 0)) * Math.min(1, dt * 10);
    const shuffle = s.alive && !down && !s.air && s.speed < 0.3 ? Math.max(0, Math.min(1, (a.turnRate - 0.9) / 1.5)) : 0;
    if (shuffle > 0) a.phase += a.turnRate * dt * 1.4;
    a.bank = (a.bank || 0) + ((dt > 0 ? Math.max(-0.25, Math.min(0.25, (dyaw / dt) * 0.05 * Math.min(1, s.speed / 3))) : 0) - (a.bank || 0)) * Math.min(1, dt * 8);
    a.c.root.rotation.y = s.yaw + Math.PI;
    const sp = SPECIES[a.sp], w = sp.weapon;
    // News of a blow gets here a moment before the drawing of it does (everyone else is drawn a little in the past: see
    // interp.js). The body starts drawing back on the news and takes that much longer over it, so a blow is seen
    // coming for longer and still lands when it would have. lead: how much longer. (Not much on a steady line, where
    // the drawing is only a frame or two behind the news, about 20 ms; more on a jittery one, where it's held back.)
    const begun = (combo, lead) => {
      a.swingAt = this.t; a.lead = lead;
      // The glint is for a blow that could reach me: your cue to block. (Others' quarrels don't glint.)
      if (s.enemy && s.alive && this.threatens(s, w.range + (COMBO[combo]?.range || 0) + 1.2, Math.min(1.5, w.arc * (COMBO[combo]?.arc || 1)) + 0.25)) {
        a.glintAt = this.t + (combo === 3 ? 0 : 0.04);
        a.threatUntil = this.t + swingDef(w, combo | 0).windup + lead + 0.06; a.threatNew = true;
      }
    };
    const ea = s.early;
    if (ea && w.kind === 'melee' && a.lastSwingN !== -1 && a.earlyN == null && ea.n !== a.lastSwingN && ea.lead > 0.008 && ea.lead < 0.25 && s.alive && !s.lungeC && !down) {
      a.earlyN = ea.n; a.earlyCombo = ea.combo | 0; begun(a.earlyCombo, ea.lead);
    }
    if (s.swingN !== a.lastSwingN) {
      if (a.lastSwingN !== -1 && w.kind === 'melee') {
        if (a.earlyN === s.swingN && a.swingAt >= 0) a.lead = this.t - a.swingAt; // (already drawing back: now it's known how long for)
        else begun(s.combo | 0, 0);
      }
      if (a.lastSwingN !== -1 && w.kind === 'crossbow') a.relAt = this.t; // a crossbow's shot: the kick
      a.lastSwingN = s.swingN; a.earlyN = null;
    }
    // (News of a blow the drawing never gets to, as when the picture skips: let it go.)
    if (a.earlyN != null && !(a.swingAt >= 0 && this.t - a.swingAt < 0.3)) { a.earlyN = null; a.swingAt = -1; }
    // Which blow is being drawn: the one the news was of, until the drawing reaches it.
    const combo = a.earlyN != null ? a.earlyCombo : s.combo | 0, swN = a.earlyN != null ? a.earlyN : s.swingN;
    const sd = w.kind === 'melee' ? swingDef(w, combo) : { windup: 0.2, recover: 0.4 };
    if (w.kind === 'melee' && a.swingAt >= 0 && a.lead > 0) sd.windup += a.lead;
    // A press held into a lunge never strikes: drop the swing and draw back instead.
    if (s.lungeC) { if (!(a.lungeAt >= 0)) a.lungeAt = this.t; a.swingAt = -1; } else a.lungeAt = -1;
    // Drawn back for a lunge at me, or a badger's charge coming my way: a threat for as long as it's aimed at me.
    if (s.enemy && s.alive && !s.down && w.kind === 'melee') {
      const L = lungeFor(w), aimed = (s.lungeC && this.threatens(s, w.range + L.range + L.speed * (w.leap ? 0.42 : 0.2) + 0.6, 0.5)) || (s.charging && this.threatens(s, 9, 0.4));
      if (aimed) { if (!(a.threatUntil > this.t)) a.threatNew = true; a.threatUntil = this.t + 0.12; }
      // Drawn back far enough to smash through my guard (CRUSH): a second glint, and a creak. Time to hit or move.
      if (aimed && s.lungeC && a.lungeAt >= 0 && a.crushAt !== a.lungeAt && this.t - a.lungeAt >= CRUSH.charge * LUNGE.full) {
        a.crushAt = a.lungeAt; a.glintAt = this.t; play('creak', [s.x, s.y + 1, s.z], 0.7, 1.15);
      }
    }
    if (a.threatUntil > this.t && s.alive) this.threats.push(a);
    if (s.kicking) { if (!(a.kickAt >= 0)) { a.kickAt = this.t; if (this.camera.position.distanceTo(a.group.position) < 16) play('swing', [s.x, s.y + 0.5, s.z], 0.4, 1.25); } } else if (this.t - (a.kickAt ?? -9) > 0.5) a.kickAt = -1; // (with the whoosh of a kick, landing or not)
    if (s.building) { if (!(a.buildAt >= 0)) a.buildAt = this.t; } else a.buildAt = -1;
    if (s.nocking) { if (!(a.nockAt >= 0) || a.nockN !== s.swingN) { a.nockAt = this.t; a.nockN = s.swingN; } } else a.nockAt = -1;
    // A blow that lands holds the weapon in it for a beat.
    if (a.hold > 0 && a.swingAt >= 0) { const h = Math.min(a.hold, dt); a.hold -= h; a.swingAt += h; }
    const swingT = a.swingAt >= 0 ? this.t - a.swingAt : -1;
    if (swingT > sd.windup + sd.recover) a.swingAt = -1;
    const strikeArm = a.sp === 'hare' && combo === 1 ? 'handL' : 'handR';
    if (!s.alive && a.deadAt < 0) a.deadAt = this.t;
    // Arrows drop out in time, and a fresh life starts without them.
    if (a.stuckIn && a.stuckIn.length && (this.t - a.stuckIn[0].t > 14 || (s.alive && a.deadAt >= 0))) { const all = s.alive && a.deadAt >= 0; do { a.stuckIn.shift().m.removeFromParent(); } while (all && a.stuckIn.length); }
    // Back in the field: up with a hop out of a puff.
    if (s.alive && a.deadAt >= 0) { a.bornAt = this.t; if (this.camera.position.distanceTo(a.group.position) < 40) this.fx.puff(s.x, s.y + 0.5, s.z, { size: 0.5, grow: 1.5, life: 0.55, vy: 0.3 }); }
    if (s.alive) a.deadAt = -1;
    // Knocked down, up again, or out from the ground (which leaves them lying as they are).
    if (down && !(a.downAt >= 0)) { a.downAt = this.t - (s.downA || 0); a.upAt = -9; }
    else if (s.alive && !down && a.downAt >= 0) { a.downAt = -1; a.upAt = this.t; }
    const lying = a.downAt >= 0;
    // Stride by distance covered, so feet don't slide at any speed.
    const before = a.phase;
    a.phase += (down ? s.speed * 2.7 : strideRate(a.sp, going)) * dt;
    // A footfall each time a foot comes down, for creatures close enough to hear.
    if (s.alive && !down && !s.air && (Math.floor(before / TAU) !== Math.floor(a.phase / TAU) || Math.floor(before / TAU + strideOff(a.sp)) !== Math.floor(a.phase / TAU + strideOff(a.sp))) && this.camera.position.distanceTo(a.group.position) < 16) {
      const st = STEP_FEEL[a.sp] || STEP_FEEL.wolf;
      if (!s.charging) play(this.stepSound(s.x, s.y, s.z), [s.x, s.y, s.z], 0.45 * st[0], st[1] * (0.95 + Math.random() * 0.1)); // (a charge's sound has its own feet)
      this.stepPrint(s.x, s.y, s.z, s.yaw, Math.floor(before / TAU) !== Math.floor(a.phase / TAU) ? 1 : -1, a.sp);
      if (going > 4.2 && this.weather !== 'drizzle' && !(this.turfIn && this.turfIn(s.x, s.z) > 0.5)) this.fx.dust(s.x - a.vx * 0.05, s.y, s.z - a.vz * 0.05, a.sp === 'badger' ? 0.3 : 0.2); // (off turf, it's blades that fly: see stepPrint)
      if (!s.charging && (a.sp === 'wolf' || a.sp === 'badger') && Math.random() < 0.6) play('jingle', [s.x, s.y + 1, s.z], 0.35, 0.92 + Math.random() * 0.16);
    }
    if (s.blocking && !a.wasBlocking && this.camera.position.distanceTo(a.group.position) < 12) play('guardUp', [s.x, s.y + 1, s.z], 0.8, a.sp === 'hare' ? 1.5 : a.sp === 'badger' ? 0.8 : 1);
    a.wasBlocking = s.blocking;
    // Landing: a squash and a little dust.
    if (a.air && !s.air && s.alive && !down) {
      a.landAt = this.t;
      const W = this.world.map.water, near = this.camera.position.distanceTo(a.group.position) < 16;
      // Into the shallows: a splash, not dust.
      if (W && groundHeight(s.x, s.z) < W.level + 0.02 && s.y < W.level + 0.3) {
        if (near) play('splash', [s.x, W.level, s.z], 0.45, 1.5);
        for (let i = 0; i < 5; i++) { const ang = (i / 5) * 6.28; this.fx.puff(s.x + Math.cos(ang) * 0.3, W.level + 0.08, s.z + Math.sin(ang) * 0.3, { size: 0.16, grow: 2, life: 0.5, vy: 1.4 + Math.random(), vx: Math.cos(ang) * 0.8, vz: Math.sin(ang) * 0.8, drag: 2.5 }); }
      } else {
        if (near) play('land', [s.x, s.y, s.z], 0.5 * (STEP_FEEL[a.sp] || [1])[0], (STEP_FEEL[a.sp] || [1, 1])[1]);
        this.fx.puff(s.x, s.y + 0.1, s.z, { size: 0.35, grow: 1.1, life: 0.45, vy: 0.3 });
      }
    }
    a.air = s.air;
    if (a.prevDraw > 0 && s.draw === 0 && !s.kicking) a.relAt = this.t;
    a.prevDraw = s.draw;
    // Idle habits every so often when standing about.
    if (s.alive && !down && s.speed < 0.3) {
      a.fidgetWait = (a.fidgetWait ?? 3 + Math.random() * 5) - dt;
      if (a.fidgetWait <= 0) { a.fidget = ['look', 'look', 'sniff', 'shift', 'shrug', 'own', 'own'][Math.floor(Math.random() * 7)]; a.fidgetAt = this.t; a.fidgetWait = 4 + Math.random() * 6; }
    }
    // A soft ring underfoot while rallied by a howl.
    if (s.rallied && s.alive) {
      if (!a.rally) {
        const c = document.createElement('canvas'); c.width = c.height = 64;
        const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 14, 32, 32, 31);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.7, 'rgba(210,225,255,0.55)'); g.addColorStop(1, 'rgba(210,225,255,0)');
        x.fillStyle = g; x.fillRect(0, 0, 64, 64);
        a.rally = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        a.rally.rotation.x = -Math.PI / 2; a.rally.position.y = 0.06; a.group.add(a.rally);
      }
      a.rally.visible = true; a.rally.material.opacity = 0.6 + Math.sin(this.t * 6) * 0.25;
    } else if (a.rally) a.rally.visible = false;
    // Something picked up is held over the head (and the name moves up out of its way).
    if ((s.carry | 0) !== (a.carryId | 0)) {
      if (a.carried) a.group.remove(a.carried);
      a.carryId = s.carry | 0; a.carried = a.carryId ? this.pickups.item(a.carryId) : null;
      if (a.carried) { if (a.carryId === 3) a.carried.rotation.z = Math.PI / 2; a.group.add(a.carried); }
      a.tag.position.y = a.c.height + 0.45 + (a.carried ? 0.5 : 0);
    }
    if (a.carried) {
      a.carried.visible = s.alive && !down; a.carried.position.y = a.c.height + CARRY_UP[a.carryId] + Math.sin(this.t * 5 + a.id) * 0.02;
      // (A hive brings its bees along.)
      if (a.carryId === 4 && a.carried.visible && a.group.visible) { const w = a.carried.getWorldPosition(this._cw || (this._cw = new THREE.Vector3())); this.pickups.buzz(w.x, w.y, w.z); }
    }
    // A pumpkin that landed on them (wear()): pulled down over the eyes, wobbling, until it falls to bits.
    if (a.hatUntil) {
      if (this.t < a.hatUntil && s.alive && !down) {
        const hb = a.c.parts.head, F = a.c.F, base = F.hy - F.neckY + F.hry * 0.42;
        if (!a.hat || a.hat.gold !== !!a.hatGold) { if (a.hat && a.hat.parent) a.hat.parent.remove(a.hat); a.hat = this.pickups.item(a.hatGold ? 5 : 2); a.hat.gold = !!a.hatGold; }
        if (a.hat.parent !== hb) { const k = (F.hrx / 0.25) * 1.08; a.hat.scale.set(k, k * 1.3, k); hb.add(a.hat); }
        const e = Math.min(1, (this.t - a.hatAt) * 6), w = Math.max(0, 1 - (this.t - a.hatAt) * 0.9);
        a.hat.position.set(0, base + (1 - e) * 0.35, F.hz * 0.6);
        a.hat.rotation.set(Math.sin(this.t * 13 + a.id) * 0.1 * w, a.id * 1.3, Math.sin(this.t * 11 + a.id * 2) * 0.12 * w);
      } else {
        if (a.hat && a.hat.parent) {
          const p = a.hat.getWorldPosition(this._cw || (this._cw = new THREE.Vector3()));
          if (a.group.visible) { this.fx.splinters(p.x, p.y, p.z, a.hat.gold ? '#f6cf3a' : '#e8862e', 6, 3, 0.15); this.fx.splinters(p.x, p.y, p.z, a.hat.gold ? '#fff6c8' : '#f4c27a', 3, 2.2, 0.1); }
          a.hat.parent.remove(a.hat);
        }
        a.hatUntil = 0;
      }
    }
    // Cartoon stars circle a stunned head.
    if ((s.stunned || down) && s.alive) {
      if (!a.dizzy) { a.dizzy = this.fx.dizzyStars(); a.group.add(a.dizzy); }
      a.dizzy.position.set(down ? -Math.sin(s.yaw) * 0.6 : 0, down ? 0.85 : a.c.height + 0.1, down ? -Math.cos(s.yaw) * 0.6 : 0);
      a.dizzy.visible = !down || this.t - a.downAt > 0.5; a.dizzy.rotation.y = this.t * 5;
    } else if (a.dizzy) a.dizzy.visible = false;
    // Heads turn toward the nearest enemy they could see, close by; friends glance at you when you walk up.
    {
      if (!(a.lookAt > this.t)) {
        a.lookAt = this.t + 0.2;
        a.lookTo = null;
        const inView = (x, y, z) => {
          const rel = Math.atan2(-(x - s.x), -(z - s.z)) - s.yaw;
          if (Math.abs(Math.atan2(Math.sin(rel), Math.cos(rel))) > SIGHT.half) return false;
          const dx = x - s.x, dy = y - (s.y + EYE_H), dz = z - s.z, d = Math.hypot(dx, dy, dz) || 1;
          return !this.world.raycast(s.x, s.y + EYE_H, s.z, dx / d, dy / d, dz / d, d - 0.4);
        };
        if (s.alive && !down && this.camera.position.distanceTo(a.group.position) < 40) {
          let best = 10;
          for (const o of this.avatars.values()) {
            if (o === a || o.team === a.team || o.deadAt >= 0 || o.downAt >= 0 || !o.group.visible) continue;
            const p = o.group.position, d = Math.hypot(p.x - s.x, p.z - s.z);
            if (d < best && inView(p.x, p.y + 1, p.z)) { best = d; a.lookTo = [p.x, p.z, o]; }
          }
          const c = this.camera.position, dc = Math.hypot(c.x - s.x, c.z - s.z);
          if (!this.selfDown && dc > 0.8 && (s.enemy ? dc < best : !a.lookTo && dc < 5) && inView(c.x, c.y - 0.3, c.z)) a.lookTo = [c.x, c.z, 0];
        }
      }
      let want = 0;
      if (a.lookTo && s.alive && !down) {
        const o = a.lookTo[2], tx = o ? o.group.position.x : this.camera.position.x, tz = o ? o.group.position.z : this.camera.position.z;
        const rel = Math.atan2(-(tx - s.x), -(tz - s.z)) - s.yaw;
        want = Math.max(-1, Math.min(1, Math.atan2(Math.sin(rel), Math.cos(rel))));
      }
      a.look = (a.look || 0) + (want - (a.look || 0)) * Math.min(1, dt * 5);
    }
    // Which way the last blow pushed us, in the creature's own frame (forward, right).
    let hPF = -1, hPR = 0;
    if (a.hurtFrom) {
      const px = s.x - a.hurtFrom[0], pz = s.z - a.hurtFrom[2], pl = Math.hypot(px, pz);
      if (pl > 0.05) { hPF = (px * -Math.sin(s.yaw) + pz * -Math.cos(s.yaw)) / pl; hPR = (px * -Math.cos(s.yaw) + pz * Math.sin(s.yaw)) / pl; }
    }
    const camD = this.camera.position.distanceTo(a.group.position), near = camD < 24;
    if (this.quality === 'high') { if (a.c.fine ? camD > 21 : camD < 18) setFine(a.c, !a.c.fine); }
    // Far away, or behind the viewer, they needn't move on every frame.
    const cam = this.camera, e = cam.matrixWorld.elements, ahead = -(e[8] * (s.x - cam.position.x) + e[9] * (s.y + 0.8 - cam.position.y) + e[10] * (s.z - cam.position.z));
    a.due = (a.due ?? 0) - 1;
    const rest = camD < 3 ? 0 : ahead < -1.5 ? 4 : camD > 45 ? 2 : camD > 26 ? 1 : 0;
    if (a.due < 0 || (rest === 0)) { a.due = rest;
    animateCreature(a.c, {
      shuffle, gust: shared.gust.value, cheer: this.cheer && s.alive ? (a.team === this.cheer.team ? 1 : -1) : s.alive && this.t - (a.cheerAt ?? -9) < 1.3 ? 1 : 0, cheerT: this.cheer ? Math.max(0, this.t - this.cheer.at - (a.id % 5) * 0.13) : Math.max(0, this.t - (a.cheerAt ?? -9)),
      hurtPF: hPF, hurtPR: hPR, look: a.look, fidget: a.fidget, fidgetT: this.t - (a.fidgetAt ?? -9), fall: a.fall, bank: a.bank, abil: a.abil, abilT: this.t - (a.abilAt ?? -9),
      t: this.t + a.id * 0.37, phase: a.phase, speed: down ? s.speed : going, vf, vs, vy: a.vy, wx: s.x, wy: s.y, wz: s.z, ground: near ? this.underfoot : null, guardHitT: this.t - (a.guardAt ?? -9), hurtK: a.hurtK ?? 1, landed: true, hp: s.hpFrac, dashing: s.dashing && s.alive, swingT, swingN: swN, combo, windup: sd.windup, recover: sd.recover,
      lungeC: s.lungeC && s.alive, lungeCT: this.t - a.lungeAt, lunging: s.lunging && s.alive, nocking: s.nocking && s.alive, nockU: w.nock ? Math.min(1, (this.t - a.nockAt) / w.nock) : 0, building: s.building && s.alive, buildT: this.t - a.buildAt,
      draw: s.draw, relT: this.t - a.relAt < 1 ? this.t - a.relAt : -1, blocking: s.blocking, stunned: s.stunned, charging: s.charging,
      downT: lying ? (a.deadAt >= 0 ? Math.max(this.t - a.downAt, 0.4) : this.t - a.downAt) : -1, upT: this.t - (a.upAt ?? -9), helping: s.helping && s.alive, kickT: s.alive && !down && a.kickAt >= 0 ? this.t - a.kickAt : -1,
      deadT: a.deadAt >= 0 ? this.t - a.deadAt : -1, pitch: s.pitch || 0, air: s.air && s.alive, landT: this.t - a.landAt, hurtT: this.t - a.hurtAt,
    });
    }
    { const u = (this.t - (a.bornAt ?? -9)) / 0.42; if (u >= 0 && u < 1) { const q = 1 - Math.exp(-u * 6) * Math.cos(u * 9); a.c.root.scale.multiplyScalar(Math.max(0.02, q)); } }
    // A glint on an enemy's weapon as the swing begins: your cue to block.
    if (a.glintAt && this.t >= a.glintAt) {
      a.glintAt = 0;
      const arm = a.c.parts[strikeArm];
      if (arm.userData.tip && this.camera.position.distanceTo(a.group.position) < 14) {
        a.group.updateMatrixWorld(true);
        const tip = arm.localToWorld(arm.userData.tip.clone());
        this.fx.glint(tip.x, tip.y, tip.z);
      }
    }
    // The ground shakes a little when a badger charges past.
    if (s.charging && s.enemy) { const cd = this.camera.position.distanceTo(a.group.position); if (cd < 7) this.fx.shakeTo(0.42 * (1 - cd / 9)); }
    // Motion smear on nearby swings.
    if (swingT >= 0 && a.c.parts) {
      const [k0, , f] = swingPhase(swingT, sd.windup, sd.recover, a.sp === 'hare', combo === 2 || (combo === 3 && !!w.leap), true, BIG_SWING.has(a.sp));
      const near = this.camera.position.distanceTo(a.group.position) < 20;
      if (near && ((k0 === 'wind' && f > 0.3) || k0 === 'strike')) { // the strike and its follow-through
        const arm = a.c.parts[strikeArm];
        if (arm.userData.tip) {
          if (!a.trail) a.trail = this.trailFor(a);
          a.group.updateMatrixWorld(true);
          const tip = arm.localToWorld(arm.userData.tip.clone());
          a.trail.push(tip, arm.localToWorld(arm.userData.tipBase.clone()).lerp(tip, 0.7), this.t);
        }
      }
    }
    // A dashing hare leaves a trail of little puffs.
    if (s.dashing && s.alive) { a.trailT = (a.trailT ?? 0) - dt; if (a.trailT <= 0) { a.trailT = 0.025; this.fx.puff(s.x, s.y + 0.5 + Math.random() * 0.5, s.z, { size: 0.3, grow: 0.8, life: 0.35, vx: 0, vy: 0.2, vz: 0, tex: this.fx.puffTex[2] }); } }
    // Dust from a charge or a lunge; a runner kicks up a little at each footfall (above).
    if (s.alive && !s.air && (s.charging || s.lunging) && camD < 28) { a.dustT = (a.dustT ?? 0) - dt; if (a.dustT <= 0) { a.dustT = 0.06; this.fx.dust(s.x, s.y, s.z, 0.45); } }
    a.tag.visible = s.alive && s.showTag;
    a.tag.position.y = down ? 1.15 : a.c.height + 0.45;
    if (a.hpBar) {
      const show = s.alive && this.t < (a.hpUntil || 0) && s.hpFrac != null;
      a.hpBar.sp.visible = show;
      // What the last blow took stays on the bar, pale, for a moment, then drains away.
      const hb = a.hpBar;
      if (hb.was == null || s.hpFrac > hb.was || !show) { hb.was = s.hpFrac; hb.wasAt = this.t; }
      else if (s.hpFrac < hb.was) { if (hb.seen !== s.hpFrac) { hb.seen = s.hpFrac; hb.wasAt = this.t; } if (this.t - hb.wasAt > 0.45) hb.was = Math.max(s.hpFrac, hb.was - dt * 1.4); }
      if (show) this.drawHealth(a, s.hpFrac, s.guard, s.guardOut, hb.was);
      a.hpBar.sp.position.y = down ? 1.0 : a.c.height + 0.25;
    }
    // Knocked out: topple, then vanish in a puff of stars.
    const gone = !s.alive && this.t - a.deadAt > (a.drift ? 4.6 : lying ? 1.4 : 2.2);
    if (gone && !a.poofed) { a.poofed = true; if (a.drift) { const p = a.group.position; this.fx.puff(p.x, this.world.map.water.level + 0.1, p.z, { size: 0.4, grow: 1.6, life: 0.6, vy: 0.4 }); } else this.fx.poof(s.x, s.y, s.z); }
    if (s.alive) a.poofed = false;
    if (gone) a.downAt = -1;
    a.group.visible = !gone;
  }

  // A small pool of smears for other creatures' swings.
  trailFor(a) {
    this.trails = this.trails || [];
    let tr = this.trails.find((x) => !x.owner || x.owner.trail !== x);
    if (!tr) {
      if (this.trails.length >= 8) { tr = this.trails.reduce((o, x) => (x.lastUse < o.lastUse ? x : o)); if (tr.owner) tr.owner.trail = null; }
      else { tr = new SwingTrail(this.scene); this.trails.push(tr); }
    }
    tr.clear(); tr.owner = a; tr.lastUse = this.t;
    return tr;
  }

  // from: where the blow came from, so the creature recoils away from it.
  // For defenders: a mallet floating over the nearest breach, seen through walls, so you can find it.
  breachMark(at) {
    if (!this.mark) {
      const c = document.createElement('canvas'); c.width = c.height = 96;
      const x = c.getContext('2d'); x.lineJoin = x.lineCap = 'round';
      x.beginPath(); x.arc(48, 48, 40, 0, 7); x.fillStyle = 'rgba(242,228,196,.92)'; x.fill(); x.lineWidth = 5; x.strokeStyle = '#2a1d15'; x.stroke();
      x.translate(48, 50); x.rotate(0.7);
      x.lineWidth = 13; x.strokeStyle = '#2a1d15'; x.beginPath(); x.moveTo(0, 26); x.lineTo(0, -8); x.stroke();
      x.lineWidth = 7; x.strokeStyle = '#b07a46'; x.stroke();
      x.beginPath(); x.roundRect(-20, -26, 40, 20, 5); x.fillStyle = '#7a4e2b'; x.fill(); x.lineWidth = 4.5; x.strokeStyle = '#2a1d15'; x.stroke();
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      this.mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false }));
      this.mark.renderOrder = 8; this.scene.add(this.mark); this.markK = 0;
    }
    this._mp = this._mp || new THREE.Vector3();
    if (at) this._mp.set(at[0], at[1] + Math.sin(this.t * 2.6) * 0.1, at[2]);
    const d = at ? this._mp.distanceTo(this.camera.position) : 0;
    // Fades out close up (the prompt takes over) and far away.
    const want = at ? Math.max(0, Math.min(1, (d - 3.2) / 2)) * Math.max(0, Math.min(1, (46 - d) / 8)) * 0.85 : 0;
    const mdt = Math.min(0.2, Math.max(0, this.t - (this.markT ?? this.t))); this.markT = this.t;
    this.markK += (want - this.markK) * Math.min(1, mdt * 7);
    this.mark.visible = this.markK > 0.02;
    if (!this.mark.visible) return;
    if (at) this.mark.position.copy(this._mp);
    this.mark.material.opacity = this.markK;
    this.mark.scale.setScalar(Math.max(0.6, d * 0.075));
  }

  // A fallen friend calls for help: their mark flares (see fallenMarks).
  // A pumpkin lands on this creature's head and stays there for `secs`.
  wear(id, secs, gold = false) { const a = this.avatars.get(id); if (a) { a.hatAt = this.t; a.hatUntil = this.t + secs; a.hatGold = gold; } }
  callMark(id) { (this.calls || (this.calls = new Map())).set(id, this.t); }
  // Over each fallen friend: a paw print in a ring that runs down with their time (gold, filling, while they're being
  // helped up), seen through walls so you can find them. list: [{ id, x, y, z, left, help }].
  fallenMarks(list) {
    const M = this.fmarks || (this.fmarks = new Map()), keep = new Set();
    for (const f of list) {
      keep.add(f.id);
      let m = M.get(f.id);
      if (!m) {
        const c = document.createElement('canvas'); c.width = c.height = 96;
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
        sp.renderOrder = 9; this.scene.add(sp);
        M.set(f.id, (m = { c, tex, sp, key: '' }));
      }
      const key = Math.round(f.left * 40) + ':' + Math.round(f.help * 40);
      if (key !== m.key) {
        m.key = key;
        const x = m.c.getContext('2d'), busy = f.help > 0;
        x.clearRect(0, 0, 96, 96); x.lineCap = 'round';
        x.beginPath(); x.arc(48, 48, 34, 0, 7); x.fillStyle = busy ? 'rgba(251,225,178,.96)' : 'rgba(242,228,196,.94)'; x.fill();
        x.lineWidth = 13; x.strokeStyle = '#2a1d15'; x.beginPath(); x.arc(48, 48, 38, 0, 7); x.stroke();
        x.lineWidth = 8; x.strokeStyle = busy ? '#d9a23f' : f.left < 0.35 ? '#e0552f' : '#c0502c';
        x.beginPath(); x.arc(48, 48, 38, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (busy ? f.help : f.left)); x.stroke();
        x.fillStyle = busy ? '#8a5f14' : '#8f3517';
        x.beginPath(); x.ellipse(48, 57, 13, 10.5, 0, 0, 7); x.fill();
        for (const [px, py, r] of [[31, 47, 5.5], [42, 36, 6], [54, 36, 6], [65, 47, 5.5]]) { x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); }
        m.tex.needsUpdate = true;
      }
      const d = this.camera.position.distanceTo(m.sp.position.set(f.x, f.y + 1.75 + Math.sin(this.t * 3 + f.id) * 0.06, f.z));
      const near = Math.max(0, Math.min(1, (d - 1.2) / 1.2)), far = Math.max(0, Math.min(1, (60 - d) / 12));
      // Just called for help: the mark swells and rings twice, and shows from further off.
      const cu = (this.t - (this.calls?.get(f.id) ?? -9)) / 1.6, call = cu >= 0 && cu < 1 ? Math.abs(Math.sin(cu * Math.PI * 2)) * (1 - cu) : 0;
      m.sp.material.opacity = Math.max(near * far * (f.left < 0.35 && !(f.help > 0) ? 0.7 + 0.3 * Math.sin(this.t * 9) : 0.95), call ? near : 0);
      m.sp.visible = m.sp.material.opacity > 0.02;
      m.sp.scale.setScalar(Math.max(0.55, d * 0.06) * (1 + call * 0.7));
    }
    for (const [id, m] of M) if (!keep.has(id)) { this.scene.remove(m.sp); m.tex.dispose(); m.sp.material.dispose(); M.delete(id); }
  }

  // An arrow that found its mark stays in them a while.
  // (twig: one of a beaver's sticks rather than an arrow: shorter, further out, more scattered.)
  arrowInto(id, from, twig = false) {
    const a = this.avatars.get(id), body = a && a.c.parts.body;
    if (!body || !from || !a.group.visible) return;
    const p = a.group.position, d = new THREE.Vector3(p.x - from[0], (p.y + 0.8 - from[1]) * 0.6, p.z - from[2]).normalize();
    const m = new THREE.Mesh((twig ? this.fx.twigMesh : this.fx.arrowMesh).geometry, this.fx.arrowMat);
    body.updateWorldMatrix(true, false);
    const sp = twig ? 0.34 : 0.22;
    const r = new THREE.Vector3((Math.random() - 0.5) * sp, (a.c.height || 1.4) * (0.42 + Math.random() * (twig ? 0.3 : 0.16)), (Math.random() - 0.5) * sp);
    const at = body.worldToLocal(r.add(p).addScaledVector(d, twig ? -0.36 : -0.38));
    d.add(new THREE.Vector3((Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2)).normalize();
    const q = body.getWorldQuaternion(new THREE.Quaternion()).invert();
    m.position.copy(at); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.applyQuaternion(q)); m.scale.setScalar(twig ? 0.9 : 0.72);
    body.add(m);
    (a.stuckIn || (a.stuckIn = [])).push({ m, t: this.t });
    if (a.stuckIn.length > 4) { const o = a.stuckIn.shift(); o.m.removeFromParent(); }
  }

  holdAvatar(id, secs) { const a = this.avatars.get(id); if (a) a.hold = secs; }
  // k: how hard (about 0.75 a light blow, 1.3 a heavy one, 1.6 one that fells them); hold: seconds frozen in the recoil.
  hurtAvatar(id, from = null, k = 1, hold = 0) { const a = this.avatars.get(id); if (a) { a.hurtAt = a.flashAt = this.t; a.hurtFrom = from; a.hurtK = k; a.hurtHold = hold; } }
  // Could a blow from a creature standing and facing as in s reach me? reach: metres; arc: radians either side.
  threatens(s, reach, arc) {
    const f = this.selfFeet;
    if (!f || this.selfDown) return false;
    const dx = f[0] - s.x, dz = f[2] - s.z, d = Math.hypot(dx, dz);
    if (d > reach || Math.abs(f[1] - s.y) > 2.2) return false;
    return d < 0.9 || (dx * -Math.sin(s.yaw) + dz * -Math.cos(s.yaw)) / d > Math.cos(arc);
  }
  // A blow that landed on someone's guard.
  guardAvatar(id) { const a = this.avatars.get(id); if (a) a.guardAt = this.t; }
  abilityAvatar(id, kind) { const a = this.avatars.get(id); if (a) { a.abil = kind; a.abilAt = this.t; } }

  // A small health bar over an enemy you've just hit, for a few seconds.
  showHealth(id) {
    const a = this.avatars.get(id);
    if (!a) return;
    if (!a.hpBar) {
      const c = document.createElement('canvas'); c.width = 96; c.height = 24;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
      sp.scale.set(0.8, 0.2, 1); sp.position.y = a.c.height + 0.25; sp.renderOrder = 6;
      a.group.add(sp);
      a.hpBar = { sp, c, tex, shown: -1 };
    }
    a.hpUntil = this.t + 3;
  }

  // Health, with the guard (if it has one) as a thin blue line beneath, red while it's worn out.
  drawHealth(a, frac, guard, out, was = frac) {
    const b = a.hpBar, k = Math.round(frac * 40), gk = guard == null ? -1 : Math.round(guard * 30) + (out ? 100 : 0), wk = Math.round(was * 40);
    if (b.shown === k && b.shownG === gk && b.shownW === wk) return;
    b.shown = k; b.shownG = gk; b.shownW = wk;
    const x = b.c.getContext('2d');
    x.clearRect(0, 0, 96, 24);
    x.fillStyle = '#f6ecd4'; x.strokeStyle = '#2a1d15'; x.lineWidth = 3;
    x.beginPath(); x.roundRect(2, 2, 92, gk < 0 ? 12 : 20, 4); x.fill(); x.stroke();
    if (was > frac) { x.fillStyle = '#f2d27a'; x.beginPath(); x.roundRect(5, 5, Math.max(0, 86 * was), 6, 2); x.fill(); }
    x.fillStyle = frac < 0.35 ? '#c0502c' : '#6b8a3e';
    x.beginPath(); x.roundRect(5, 5, Math.max(0, 86 * frac), 6, 2); x.fill();
    if (gk >= 0) { x.fillStyle = out ? '#c0502c' : '#4d7396'; x.beginPath(); x.roundRect(5, 14, Math.max(0, 86 * guard), 5, 2); x.fill(); }
    b.tex.needsUpdate = true;
  }

  // Which way a knocked-out creature falls, from where the blow came.
  // Swept away by the river (see poseAvatar).
  setDrift(id, x, z) {
    const a = this.avatars.get(id), R = this.world.map.river;
    if (!a || !R) return;
    a.drift = { at: this.t, x, v: R.riverV(x, z), yaw: a.group.rotation.y };
    a.fall = 'back';
  }

  setFall(id, from) {
    const a = this.avatars.get(id);
    if (!a) return;
    if (!from) { a.fall = 'back'; return; }
    const yaw = a.lastYaw != null ? a.lastYaw + Math.PI : a.c.root.rotation.y; // model faces +Z after the yaw
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const dx = from[0] - a.group.position.x, dz = from[2] - a.group.position.z, l = Math.hypot(dx, dz) || 1;
    const front = (fx * dx + fz * dz) / l, side = (fz * dx - fx * dz) / l;
    a.fall = front > 0.5 ? 'back' : front < -0.5 ? 'front' : side > 0 ? 'left' : 'right';
  }

  // ---- first-person hands ----
  setViewmodel(sp, team) { this.viewmodel.set(sp, team); }
  animateViewmodel(p, moving) {
    const vm = this.viewmodel, sw = vm.sway || { x: 0, y: 0 }, push = vm.push || { f: 0, s: 0 };
    // Both paws swing round together behind a turn, and tip into a strafe.
    this.vmCam.rotation.set(sw.y * 0.5 - push.f * 0.02, -sw.x * 0.7, -sw.x * 0.5 + push.s * 0.03, 'YXZ');
    vm.update(p, moving, this.t);
    // Something picked up fills both paws: it's what shows, until it's thrown.
    this.pickups.hold(p.carry | 0, this.t, this.vmScene);
    if (vm.cur) vm.cur.group.visible = !p.carry;
  }

  render(dt, showVm) {
    if (this.sizeStale) this.resize();
    this.t += dt;
    tickToon(dt);
    windTime.value = this.t;
    // Gusts come and go every half minute or so; trees lean into them and the wind swells with them.
    {
      const wx = this.weather === 'mist' ? 0.35 : this.weather === 'drizzle' ? 1.25 : 1;
      const g = Math.max(0, Math.sin(this.t * 0.21) * 0.65 + Math.sin(this.t * 0.53 + 1.7) * 0.35) ** 1.5 * wx;
      shared.wind.value = this.t; shared.gust.value = g;
      if ((this._gustN = (this._gustN || 0) + 1) % 15 === 0) setWindGust(g);
      // The banner snaps in the wind when you're near it, faster in a gust.
      {
        const c = this.camera.position;
        let ob = this.world.map.objective, bd = ob ? Math.hypot(ob.x - c.x, ob.z - c.z) : 1e9;
        for (const f of this.world.map.flags || []) { const d = Math.hypot(f.x - c.x, f.z - c.z); if (d < bd && !f.cave) { bd = d; ob = f; } }
        if (ob && bd < 16 && this.t > (this._flapAt || 0)) { play('flap', [ob.x, ob.y + 5, ob.z], 0.45 + g * 0.6, 0.9 + Math.random() * 0.2); this._flapAt = this.t + Math.max(0.3, 1.2 - g * 0.8) * (0.7 + Math.random() * 0.6); }
      }
      // Leaves blow past in a gust.
      if (g > 0.45 && Math.random() < dt * 7 * g) this.fx.windLeaf(this.camera.position, g);
      // In a strong gust the nearest pine creaks now and then.
      if (g > 0.55 && this.t > (this._creakAt || 0)) {
        const c = this.camera.position;
        let best = null, bd = 15;
        for (const tr of this.treeSpots) { const d = Math.hypot(tr.x - c.x, tr.z - c.z); if (d < bd) { bd = d; best = tr; } }
        if (best) play('pineCreak', [best.x, (best.y ?? groundHeight(best.x, best.z)) + 4, best.z], 1.0, 0.9 + Math.random() * 0.2);
        this._creakAt = this.t + 5 + Math.random() * 7;
      }
    }
    // Rings spread through the grass.
    {
      (this.ripples || []).forEach((q, i) => {
        if (q.k > 0) { q.t += dt; q.k = q.t >= q.life ? 0 : q.power * (1 - q.t / q.life) ** 1.5; }
        grassRipple.value[i].set(q.x || 0, q.z || 0, (q.t || 0) * (q.speed || 0), q.k);
      });
    }
    this.pickups.update(Math.min(dt, 0.05), this.t, this.camera, this.fx.flying);
    // Creatures push the grass aside as they walk through it (the nearest eight to the camera).
    {
      const c = this.camera.position, arr = grassPush.value, cand = this._pushC || (this._pushC = []);
      cand.length = 0;
      const f = this.selfFeet;
      if (f && f[1] - groundHeight(f[0], f[2]) < 0.5) cand.push([f[0], f[2], 0, 1]);
      for (const a of this.avatars.values()) {
        if (!a.group.visible) continue;
        const p = a.group.position, d = Math.hypot(p.x - c.x, p.z - c.z);
        if (d > 25 || p.y - groundHeight(p.x, p.z) > 0.5) continue;
        cand.push([p.x, p.z, d, a.deadAt >= 0 ? 1.4 : 1.05]);
      }
      cand.sort((u, v) => u[2] - v[2]);
      for (let i = 0; i < 8; i++) { const q = cand[i]; if (q) arr[i].set(q[0], q[1], q[3], 1); else arr[i].w = 0; }
      const fair = (this.weather || 'fair') === 'fair';
      this.life.update(Math.min(dt, 0.05), this.t, this.camera, cand, { gust: shared.gust.value, fair, day: this.tod < 0.5, tint: this.fx.tint });
    }
    if (this.rain && this.rain.visible) {
      // Under a roof the rain goes dull and stops falling right around you.
      if ((this._coverT = (this._coverT || 0) - dt) <= 0) {
        const cp = this.camera.position;
        this._coverT = 0.25;
        this.covered = !!this.world.raycast(cp.x, cp.y + 0.3, cp.z, 0, 1, 0, 14, { noTrees: true });
        setRainCover(this.covered ? 1 : 0);
      }
      // Rain falls on a slant around the viewer and wraps back to the top.
      // (Each streak turns its flat side to the eye; near ones are thin and the very nearest are left out.)
      const c = this.camera.position, m = this._rm || (this._rm = new THREE.Matrix4()), e = m.elements, k0 = Math.hypot(1.6, 15), ux = -1.6 / k0, uy = 15 / k0;
      this.rainDrops.forEach((d, i) => {
        d.y -= dt * 15; d.x += dt * 1.6;
        if (d.y < c.y - 3) { d.y = c.y + 12 + Math.random() * 6; d.x = c.x + (Math.random() - 0.5) * 40; d.z = c.z + (Math.random() - 0.5) * 40; }
        if (Math.abs(d.x - c.x) > 22) d.x = c.x + (Math.random() - 0.5) * 40;
        if (Math.abs(d.z - c.z) > 22) d.z = c.z + (Math.random() - 0.5) * 40;
        const tx = c.x - d.x, tz = c.z - d.z, near = Math.hypot(tx, tz);
        if (near < 1.3 || (this.covered && near < 3)) { this.rain.setMatrixAt(i, ZERO_M); return; }
        // (None falling through a cave's roof.)
        if (this.cq && this.cq.caveAt(d.x, d.z, d.y) > 0.25) { this.rain.setMatrixAt(i, ZERO_M); return; }
        const w = Math.min(1.5, 0.28 + near * 0.06), l = Math.min(1.15, 0.5 + near * 0.06);
        let rx = uy * tz, ry = -ux * tz, rz = -uy * tx; const rl = Math.hypot(rx, ry, rz) || 1; rx *= w / rl; ry *= w / rl; rz *= w / rl;
        e[0] = rx; e[1] = ry; e[2] = rz; e[4] = ux * l; e[5] = uy * l; e[6] = 0; e[8] = tx / near; e[9] = 0; e[10] = tz / near; e[12] = d.x; e[13] = d.y; e[14] = d.z;
        this.rain.setMatrixAt(i, m);
      });
      this.rain.instanceMatrix.needsUpdate = true;
      // Splashes: each ring spreads and vanishes, then pops up somewhere else nearby.
      const fw = this.camera.getWorldDirection(this._sf || (this._sf = new THREE.Vector3())), yaw = Math.atan2(fw.x, fw.z);
      const eq = this._sq || (this._sq = new THREE.Quaternion()), sc = this._sv || (this._sv = new THREE.Vector3()), sp = this._sp || (this._sp = new THREE.Vector3());
      this.splashes.forEach((d, i) => {
        d.t += dt;
        if (d.t > 0.45) {
          d.t = Math.random() * 0.1;
          const a = yaw + (Math.random() - 0.5) * 2.6, r = 1.5 + Math.random() * 11;
          d.x = c.x + Math.sin(a) * r; d.z = c.z + Math.cos(a) * r;
          d.y = Math.max(groundHeight(d.x, d.z), this.world.map.water ? this.world.map.water.level : -1e9) + 0.03; d.s = 0.7 + Math.random() * 0.6;
          // No splashes under a roof.
          if (this.world.raycast(d.x, d.y + 0.2, d.z, 0, 1, 0, 12, { noTrees: true })) d.y = -99;
        }
        const k = d.t / 0.45, r = (0.03 + k * 0.15) * d.s;
        m.compose(sp.set(d.x, d.y, d.z), eq, sc.set(r, 1, r));
        this.splash.setMatrixAt(i, k > 0.92 ? ZERO_M : m);
      });
      this.splash.instanceMatrix.needsUpdate = true;
    }
    if (Math.abs(this.todTarget - this.tod) > 0.001) { this.tod += Math.sign(this.todTarget - this.tod) * Math.min(Math.abs(this.todTarget - this.tod), dt * 0.25); this.applyTimeOfDay(); }
    for (const t of this.torches) if (t.visible) { const u = t.userData, f = 0.85 + Math.sin(this.t * 13 + u.ph) * 0.08 + Math.sin(this.t * 7.3 + u.ph * 2) * 0.07, fs = u.fs ?? 0.42; u.flame.scale.set(fs * f, fs * 1.2 * f, 1); u.glow.material.opacity = 0.75 * f; }
    if (this.lamps) this.lightLamps(dt);
    this.sky.update(this.t, this.camera);
    // (By the river, whose battles all run late in the day, they're out through the golden afternoon too.)
    if (this.butterflies) this.butterflies.update(Math.min(dt, 0.05), this.t, this.camera.position, (this.weather || 'fair') === 'fair' && this.tod < (this.cq ? 0.55 : 0.35), this._pushC);
    // Motes drift and wrap around the camera so there are always some nearby.
    {
      const p = this.motes.geometry.getAttribute('position'), c = this.camera.position;
      for (let i = 0; i < p.count; i++) {
        const sd = this.moteSeed[i];
        let x = p.getX(i) + Math.sin(this.t * 0.3 + sd) * dt * 0.4 + dt * 0.25, y = p.getY(i) + Math.sin(this.t * 0.5 + sd * 2) * dt * 0.15, z = p.getZ(i) + Math.cos(this.t * 0.27 + sd) * dt * 0.4;
        const wrap = (v, o) => (v - o > 15 ? v - 30 : v - o < -15 ? v + 30 : v);
        x = wrap(x, c.x); z = wrap(z, c.z); y = wrap(y, c.y + 4);
        p.setXYZ(i, x, y, z);
      }
      p.needsUpdate = true;
    }
    this.pieces.update(dt);
    this.ribbons.update(dt, this.t, shared.gust.value, this.prepLeft ?? null, this.camera.position, (this._rl || (this._rl = new THREE.Color())).set('#ffffff').lerp(this._rd || (this._rd = new THREE.Color('#b08a8c')), this.tod || 0));
    if (this._warm) { this._warmN = (this._warmN || 0) + 1; if (this._warmN === 2) this._warmUp(); if (this.quality === 'high' && this._warmN > 3 && this._warmN < 14) creatureTemplate(SPECIES_IDS[(this._warmN - 4) % 5], this._warmN < 9 ? 0 : 1, false); if (this._warmN > 20) { this.scene.remove(this._warm, this._warmC.root); this._warmC.skeleton.dispose(); this._warm = this._warmC = null; } }
    this.fx.update(dt, this.camera);
    for (const tr of this.trails || []) { if (tr.owner && tr.owner.trail === tr) tr.lastUse = this.t; tr.update(this.t); }
    this.flagT = (this.flagT || 0) + dt * (1 + 0.7 * shared.gust.value);
    for (const f of this.flags) f.userData.wave(this.flagT, 1 + shared.gust.value * 1.2);
    if (this.outposts) this.outposts.update(dt, this.t, shared.gust.value, this.flagT);
    if (this.ram) this.ram.update(dt, this.t, this.flagT, shared.gust.value);
    for (const pn of this.pennants) {
      if (pn.state === 'up') { for (const b of pn.pair) if (b.visible) b.userData.wave(this.flagT * 1.3, 1 + shared.gust.value * 1.2); continue; }
      if (pn.state !== 'falling') continue;
      // Topple: tip over and drop with the roof, then gone in a puff.
      pn.t += dt; pn.vy -= 16 * dt;
      pn.group.position.y += pn.vy * dt;
      pn.group.rotation.z += pn.spin * dt; pn.group.rotation.x += pn.spin * 0.4 * dt;
      const floor = groundHeight(pn.group.position.x, pn.group.position.z);
      if (pn.t > 1.4 || pn.group.position.y < floor) {
        pn.state = 'gone'; pn.group.visible = false;
        this.fx.puff(pn.group.position.x, Math.max(floor, pn.group.position.y) + 0.3, pn.group.position.z, { size: 0.7, grow: 1.8, life: 0.8 });
      }
    }
    for (const camp of this.camps) {
      const [fx0, fy0, fz0] = camp.spot, c = this.camera.position, fd = Math.hypot(c.x - fx0, c.z - fz0);
      if (Math.random() < dt * 4 && fd < 120) this.fx.puff(fx0, fy0 + 1.0, fz0, { vy: 1.2, vx: 0.2, vz: 0, size: 0.4, grow: 1.4, life: 1.8, tex: this.fx.smokeTex[0] });
      if (fd < 70) {
        for (const f of camp.flames) {
          const u = f.userData, k = 0.85 + Math.sin(this.t * 11 + u.ph) * 0.1 + Math.sin(this.t * 6.7 + u.ph * 1.7) * 0.08;
          f.scale.set(u.sc * k * 0.85, u.sc * k * (1.05 + Math.sin(this.t * 9 + u.ph) * 0.1), 1);
          f.position.y = u.y + (k - 0.85) * 0.3;
        }
        // Embers float up out of the fire.
        if (Math.random() < dt * 5) this.fx.ember(fx0 + (Math.random() - 0.5) * 0.4, fy0 + 0.6, fz0 + (Math.random() - 0.5) * 0.4);
        // A crackle now and then when you're close enough to hear it.
        if (fd < 22 && this.t > (this._crackleAt || 0)) { play('crackle', [fx0, fy0 + 0.4, fz0], 0.8, 0.9 + Math.random() * 0.25); this._crackleAt = this.t + 0.25 + Math.random() * 0.9; }
      }
      camp.glow.material.opacity = Math.max(0, (this.tod - 0.25) / 0.75) * (0.55 + Math.sin(this.t * 13) * 0.05);
    }
    // The ring turns slowly while a capture is under way; the progress arc throbs when it's contested.
    if (this.ring) {
      if (this.capK > 0 && !this.capContested) this.ring.rotation.z += dt * 0.3;
      this.capArc.material.opacity = this.capContested ? 0.4 + 0.35 * Math.abs(Math.sin(this.t * 7)) : 0.72;
    }
    if (this.cq) this.cq.update(dt, this.t, shared.gust.value);
    // Your own paws are as dim as wherever you're standing (in a cave, mostly).
    {
      const c = this.camera.position, dark = this.cq ? this.cq.caveAt(c.x, c.z, c.y - 1.2) : 0;
      this.vmDark = (this.vmDark || 0) + (dark - (this.vmDark || 0)) * Math.min(1, dt * 4);
      for (const [l, base] of this.vmLights) l.intensity = base * (1 - 0.62 * this.vmDark);
      setCave(Math.round(this.vmDark * 20) / 20);
    }
    const r = this.renderer;
    if (this.shadows) {
      // Too much for this machine? Then do without. (Judged over a few seconds of real play.)
      const fast = dt < 0.5 ? dt : 0.016;
      this.slowFor = this.avatars.size > 2 && fast > 1 / 42 ? (this.slowFor || 0) + fast : Math.max(0, (this.slowFor || 0) - fast * 2);
      if (this.slowFor > 5 && !this.keepShadows) this.dropShadows();
      else if (((this._sf2 = (this._sf2 || 0) + 1) & 1) || fast > 1 / 70) { this.placeSun(); r.shadowMap.needsUpdate = true; }
    }
    else this.keepUp(dt);
    // The turf is laid where the viewer is looking, as the last thing before the picture's drawn.
    if (this.turf) this.turf.userData.place(this.camera);
    r.clear();
    r.render(this.scene, this.camera);
    if (showVm && this.viewmodel.cur) { r.clearDepth(); r.render(this.vmScene, this.vmCam); }
  }
}

// A camp tent (canvas in strips, laced flap, a pennant in the side's colour), standing on its own feet.
export function tentGeometry(team = 0) {
  return mergeGeometries([
    // Canvas in strips, sagging a little between the poles, the flap laced open on the dark inside.
    ...[0, 1, 2].map((i) => {
      const y0 = i * 0.8, R0 = 1.8 * (1 - y0 / 2.4), R1 = Math.max(0.02, 1.8 * (1 - (y0 + 0.8) / 2.4));
      const g = new THREE.CylinderGeometry(R1, R0, 0.8, 12, 1, true), p = g.getAttribute('position');
      for (let k = 0; k < p.count; k++) { const x = p.getX(k), z = p.getZ(k), a = Math.atan2(x, z), q = ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2), f = (Math.cos(Math.PI / 4) / Math.cos(q - Math.PI / 4)) * (1 - 0.05 * Math.sin(q * 2) * (i < 2 || p.getY(k) < 0 ? 1 : 0)); p.setX(k, x * f); p.setZ(k, z * f); }
      g.computeVertexNormals();
      return painted(g, ['#d9caa6', '#e6dabb', '#efe5cb'][i], trs(0, y0 + 0.4, 0, 0, Math.PI / 4, 0));
    }),
    painted(new THREE.TorusGeometry(1.27, 0.045, 4, 4), TEAMS[team].main, trs(0, 0.03, 0, Math.PI / 2, 0, Math.PI / 4, 1.42, 1.42, 1)),
    painted(new THREE.ConeGeometry(0.46, 1.25, 3), '#3a2c22', trs(0, 0.62, 0.86, -0.5, 0, 0, 1, 1, 0.35)),
    painted(new THREE.ConeGeometry(0.2, 1.2, 3), '#f3ead2', trs(-0.36, 0.6, 1.04, -0.5, 0.5, 0.12, 1, 1, 0.3)),
    painted(new THREE.ConeGeometry(0.2, 1.2, 3), '#f3ead2', trs(0.36, 0.6, 1.04, -0.5, -0.5, -0.12, 1, 1, 0.3)),
    painted(new THREE.CylinderGeometry(0.05, 0.06, 3.1, 6), MAT.woodDark, trs(0, 1.5, 0)),
    painted(new THREE.SphereGeometry(0.09, 8, 6), MAT.brass, trs(0, 3.05, 0)),
    painted(new THREE.ConeGeometry(0.22, 0.5, 3), TEAMS[team].main, trs(0.24, 2.72, 0, 0, 0, -Math.PI / 2, 1, 1, 0.12)),
    ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([x, z]) => [painted(new THREE.CylinderGeometry(0.012, 0.012, 1.35, 4), MAT.rope, trs(x * 1.5, 0.42, z * 1.5, z * 0.78, 0, -x * 0.78)), painted(new THREE.CylinderGeometry(0.035, 0.02, 0.35, 5), MAT.woodDark, trs(x * 1.92, 0.1, z * 1.92, z * -0.25, 0, x * 0.25))]),
  ].map((g) => (g.index ? g : g)));
}

// Logs leaning together in a ring of stones, with flames dancing on them and a glow for dusk.
// (seats: stumps to sit on round it; a camp that brings its own leaves them out.)
export function campFire(r, scene, x, z, worldMat, seats = true) {
  const gy = groundHeight(x, z), shape = campfireShape(seats, (dx, dz) => groundHeight(x + dx, z + dz) - gy), flat = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  const fire = outlined(flat(shape.lined), worldMat, 0.002);
  fire.add(new THREE.Mesh(flat(shape.bare), worldMat));
  fire.position.set(x, groundHeight(x, z), z); scene.add(fire);
  const spot = [x, groundHeight(x, z) + 0.3, z];
  // Five tongues of flame, big and small, some the other way round.
  const flames = [[0, 0.84, 0, 1.3], [-0.22, 0.62, 0.14, 0.88], [0.22, 0.6, -0.12, 0.82], [0.06, 0.5, 0.26, 0.62], [-0.08, 0.48, -0.26, 0.56]].map(([fx, fy, fz, sc], i) => {
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: i % 2 ? r.fx.fireTexFlip : r.fx.fireTex, transparent: true, depthWrite: false }));
    f.position.set(fx, fy, fz); f.scale.setScalar(sc); f.userData = { sc, ph: i * 2.1, y: fy };
    fire.add(f); return f;
  });
  return { fire, spot, flames };
}

// How far over the top of a head each thing picked up is carried, so it rests there (by its number: shared/pickups.js).
const CARRY_UP = [0, 0.15, 0.16, 0.11, 0.23, 0.16];

// The ribbons round one camp (Siege) or both (Conquest, each in its own side's colours), driven as one.
function ribbonSet(list, own) {
  return {
    list,
    reset(team, down) { list.forEach((r, i) => r.reset(own ? i : team, down)); },
    snap() { let any = false; for (const r of list) any = r.snap() || any; return any; },
    update(...a) { for (const r of list) r.update(...a); },
  };
}
export { ribbonSet };

// Floating name over a creature: allies by name in team colour, foes unlabelled.
// (player: one of us, not a bot: a gold star before the name, so friends can find each other in the crowd.)
function nameTag(name, team, isAlly, player = false) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.font = '800 30px "Alegreya Sans", system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  const star = player ? 15 : 0, mid = 128 + star;
  x.lineWidth = 7; x.strokeStyle = '#f6ecd4'; x.strokeText(name, mid, 32);
  x.fillStyle = TEAMS[team].dark; x.fillText(name, mid, 32);
  if (player) {
    const cx = Math.max(17, mid - x.measureText(name).width / 2 - 19), cy = 31;
    x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 6 : 13.5; x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r); } x.closePath();
    x.lineWidth = 6; x.strokeStyle = '#2a1d15'; x.stroke(); x.fillStyle = '#f2b93b'; x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(1.2, 0.3, 1);
  s.renderOrder = 5;
  return s;
}
