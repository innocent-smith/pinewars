// The sound lab's stage: one moment of the game, played over and over by the game's own creatures, with its own effects,
// so each sound can be watched against the frame it belongs to. A moment's look comes from lab-moments.js: who does
// what when (states for animateCreature, as the game's renderer feeds it), what stands in the field, and how fast the
// one in the middle is going (it runs in place; the ground and everything on it slides past).
import * as THREE from 'three';
import { makeCreature, animateCreature, strideRate } from './art/motion.js';
import { tickToon, toonMaterial, outlined, painted, trs } from './art/toon.js';
import { logGeometry, blobShadow } from './art/world.js';
import { LOOKS } from './art/palette.js';
import { Effects } from './render/effects.js';
import { groundHeight } from '../../shared/terrain.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SPECIES_LIST } from './lab-moments.js';

// Where it stands in the world: a flat patch inside the fort, where the game's debris lands on the ground it can see.
const O = new THREE.Vector3(0, 0, -26); O.y = groundHeight(O.x, O.z);
const GAP = 0.5; // seconds of standing still between one go and the next
const TILE = 4; // metres of ground one tile of its pattern covers
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), ease = (x) => x * x * (3 - 2 * x);

// The ground underfoot, by what the moment is on.
const SURFACE = {
  grass: ['#a3ad5c', '#7b8d45', '#c6c372'], dirt: ['#c9a16a', '#a57c4c', '#dcbd8a'],
  planks: ['#b98450', '#7a4e2b', '#d2a26a'], wet: ['#8f9a52', '#5f6d3a', '#b5c2c4'],
};
function groundTexture(kind) {
  const [base, dark, light] = SURFACE[kind], N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'); let q = 7;
  const r = () => (q = (q * 16807) % 2147483647) / 2147483647;
  x.fillStyle = base; x.fillRect(0, 0, N, N);
  if (kind === 'planks') {
    const H = N / 8;
    for (let i = 0; i < 8; i++) {
      x.fillStyle = i % 2 ? light : base; x.globalAlpha = 0.35; x.fillRect(0, i * H, N, H); x.globalAlpha = 1;
      x.strokeStyle = dark; x.lineWidth = 4; x.beginPath(); x.moveTo(0, i * H); x.lineTo(N, i * H); x.stroke();
      const j = r() * N; x.lineWidth = 3; x.beginPath(); x.moveTo(j, i * H); x.lineTo(j, (i + 1) * H); x.stroke();
      x.fillStyle = dark; for (const nx of [j - 14, j + 14]) { x.beginPath(); x.arc((nx + N) % N, i * H + H / 2, 3.5, 0, 7); x.fill(); }
    }
  } else {
    // Patches, then tufts or pebbles, then (in the wet) puddles catching the sky.
    for (let i = 0; i < 26; i++) { x.fillStyle = r() < 0.5 ? dark : light; x.globalAlpha = 0.18; const px = r() * N, py = r() * N, pr = 20 + r() * 50; for (const [ox, oy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]]) { x.beginPath(); x.ellipse(px + ox, py + oy, pr * 1.4, pr, 0, 0, 7); x.fill(); } }
    x.globalAlpha = 1; x.strokeStyle = dark; x.lineCap = 'round';
    for (let i = 0; i < 170; i++) {
      const px = r() * N, py = r() * N;
      if (kind === 'dirt') { x.fillStyle = r() < 0.5 ? dark : light; x.beginPath(); x.ellipse(px, py, 3 + r() * 4, 2 + r() * 3, r() * 3, 0, 7); x.fill(); }
      else { x.lineWidth = 2.5; x.beginPath(); for (let k = -1; k <= 1; k++) { x.moveTo(px + k * 4, py); x.lineTo(px + k * 7, py - 10 - r() * 6); } x.stroke(); }
    }
    if (kind === 'wet') for (let i = 0; i < 7; i++) { x.fillStyle = light; x.globalAlpha = 0.6; x.beginPath(); x.ellipse(r() * N, r() * N, 30 + r() * 30, 12 + r() * 10, 0, 0, 7); x.fill(); }
    x.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

// The things a moment can have in it.
function arrowGeometry() {
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.012, 0.012, 0.78, 5), '#b07a46', trs(0, 0, -0.05, Math.PI / 2)),
    painted(new THREE.ConeGeometry(0.03, 0.1, 5), '#b9c3c8', trs(0, 0, 0.38, Math.PI / 2)),
    painted(new THREE.BoxGeometry(0.004, 0.06, 0.14), '#f2e4c4', trs(0, 0, -0.38)),
    painted(new THREE.BoxGeometry(0.06, 0.004, 0.14), '#c0502c', trs(0, 0, -0.38)),
  ], false);
}
function kegGeometry() {
  return mergeGeometries([
    painted(new THREE.CylinderGeometry(0.2, 0.2, 0.42, 10), '#8a5a36'),
    painted(new THREE.TorusGeometry(0.205, 0.022, 4, 12), '#3a2a1f', trs(0, 0.13, 0, Math.PI / 2)),
    painted(new THREE.TorusGeometry(0.205, 0.022, 4, 12), '#3a2a1f', trs(0, -0.13, 0, Math.PI / 2)),
    painted(new THREE.CylinderGeometry(0.015, 0.015, 0.12, 4), '#d8c08a', trs(0, 0.27, 0)),
  ], false);
}
const BUILD = {
  log: () => logGeometry(2.6, 0.25),
  stone: () => mergeGeometries([painted(new THREE.BoxGeometry(0.75, 0.5, 0.6), '#a29d93', trs(-0.38, 0.25, 0)), painted(new THREE.BoxGeometry(0.7, 0.5, 0.62), '#8f8a80', trs(0.37, 0.25, 0.01)), painted(new THREE.BoxGeometry(0.8, 0.45, 0.58), '#9a958c', trs(0.02, 0.73, 0))], false),
  straw: () => mergeGeometries([painted(new THREE.BoxGeometry(1.3, 0.75, 0.72), '#d8b65a', trs(0, 0.375, 0)), painted(new THREE.BoxGeometry(1.32, 0.06, 0.74), '#a9893c', trs(0, 0.2, 0)), painted(new THREE.BoxGeometry(1.32, 0.06, 0.74), '#a9893c', trs(0, 0.55, 0))], false),
  arrow: arrowGeometry, keg: kegGeometry,
};
const CHIPS = { log: ['#8a5a36', 1.4], stone: ['#9a958c', 0.6], straw: ['#d8b65a', 0.5] };

export class Stage {
  constructor(host) {
    this.host = host; this.speed = 1; this.loop = true; this.playing = false;
    this.onStep = () => {}; this.onTime = () => {}; this.onEnd = () => {};
    const canvas = document.createElement('canvas'); canvas.className = 'stage-canvas';
    host.prepend(canvas); this.canvas = canvas;
    try { this.r = new THREE.WebGLRenderer({ canvas, antialias: true }); } catch { this.broken = true; return; }
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color('#e6d9b9'); scene.fog = new THREE.Fog('#e6d9b9', 16, 42);
    const sun = new THREE.DirectionalLight('#fff1d2', 2.3); sun.position.set(O.x - 8, O.y + 14, O.z + 9); sun.target.position.copy(O);
    scene.add(sun, sun.target, new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.25));
    this.cam = new THREE.PerspectiveCamera(30, 2, 0.1, 120);
    // The ground, shaped like the world's own (so the debris rests on it), its pattern sliding when the moment runs.
    const g = new THREE.PlaneGeometry(70, 70, 70, 70); g.rotateX(-Math.PI / 2);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(O.x + p.getX(i), O.z + p.getZ(i)) - O.y);
    g.computeVertexNormals();
    this.tex = {}; this.groundMat = toonMaterial({ map: null });
    this.ground = new THREE.Mesh(g, this.groundMat); this.ground.position.copy(O); scene.add(this.ground);
    this.setSurface('grass');
    this.fx = new Effects(scene);
    this.field = new THREE.Group(); this.field.position.copy(O); scene.add(this.field);
    this.pool = new Map(); this.shown = []; this.props = []; this.geo = {}; this.mat = toonMaterial({ vertexColors: true });
    this.t = 0; this.u = 0; this.prev = -1; this.travel = 0; this.odo = 0; this.goes = 0; this.phase = 0;
    this.spark = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffd36b', fog: false })); this.spark.visible = false; scene.add(this.spark);
    new ResizeObserver(() => this.draw(0)).observe(host);
  }

  setSurface(kind) {
    if (this.surface === kind) return;
    this.surface = kind;
    const t = this.tex[kind] || (this.tex[kind] = groundTexture(kind)); t.repeat.set(70 / TILE, 70 / TILE);
    this.groundMat.map = t; this.groundMat.needsUpdate = true;
  }

  // A creature from the pool: one per species, side and role, so a moment with two wolves has two.
  actor(key, sp, team) {
    let a = this.pool.get(key + sp + team);
    if (!a) {
      const c = makeCreature(sp, team), holder = new THREE.Group(), blob = blobShadow(sp === 'badger' ? 0.62 : 0.52);
      holder.add(c.root); this.scene.add(holder, blob);
      a = { c, holder, blob, sp, team, phase: 0 }; this.pool.set(key + sp + team, a);
    }
    a.used = true;
    return a;
  }

  // What to play: a moment's look (anim), its steps, and who's the one in the middle.
  set(anim, steps, sp) {
    if (this.broken) return;
    this.anim = anim; this.steps = steps; this.sp = anim.sp || sp || 'wolf';
    this.len = anim.len; this.period = anim.len + (anim.gap ?? GAP);
    for (const p of this.props) this.field.remove(p.obj);
    this.props = (anim.props || []).map((d) => {
      const geo = this.geo[d.type] || (this.geo[d.type] = BUILD[d.type]());
      const obj = outlined(geo, this.mat, d.type === 'arrow' ? 0.0016 : 0.0026); this.field.add(obj);
      return { d, obj };
    });
    this.clearFx();
    this.frame();
    this.restart();
  }

  // Sweep away what the last moment left in the air.
  clearFx() {
    const fx = this.fx;
    for (const list of [fx.puffs, fx.stars, fx.wordPool, fx.tufts, fx.birdList, fx.leaves, fx.embers, fx.rings]) for (const p of list || []) { p.on = false; (p.s || p.m).visible = false; }
    for (const f of fx.flashes) f.s.visible = false;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const d of fx.debris) if (d.on) { d.on = false; fx.debrisMesh.setMatrixAt(d.i, zero); }
    fx.debrisMesh.instanceMatrix.needsUpdate = true;
    for (const sc of fx.scorches) { this.scene.remove(sc.m); sc.m.geometry.dispose(); sc.m.material.dispose(); }
    fx.scorches.length = 0; fx.smokes.length = 0; fx.recent = []; fx.shakeAmt = 0;
  }

  restart() { this.u = 0; this.prev = -1e-6; this.travel = 0; this.goes++; this.t += 1; this.draw(0); }
  play() { if (this.broken || !this.anim) return; if (!this.loop && this.u >= this.period) this.restart(); this.playing = true; this.wake(); }
  pause() { this.playing = false; }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(u) { this.u = clamp(u, 0, this.period); this.prev = this.u; this.t += 1; this.travel = 0; this.draw(0); }

  wake() {
    if (this.on) return;
    this.on = true; let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
      if (!this.playing || !this.host.isConnected) { this.on = false; return; }
      this.draw(dt); requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // Where the camera stands: beside the one in the middle, far enough off to take in everything the moment has in it.
  frame() {
    const A = this.anim, cam = A.cam || {};
    if (A.crowd || cam === 'front') { this.view = { pos: [0, 1.45, A.crowd ? 10.5 : 5.2], look: [0, A.crowd ? 0.85 : 0.8, 0], fov: 30 }; return; }
    let z1 = 1.3;
    if (A.foe) z1 = Math.max(z1, A.foe.z + 0.7);
    for (const { d } of this.props) {
      if (d.type === 'arrow') { if (d.end !== 'vanish' && d.to[2] < 9) z1 = Math.max(z1, d.to[2] + 0.6); }
      else if (d.type === 'keg') z1 = Math.max(z1, d.to[2] + 1.4);
      else z1 = Math.max(z1, d.z + 0.8);
    }
    // (and high enough for the highest it jumps)
    let top = 0; if (A.me) for (let u = 0; u < A.len; u += 0.04) top = Math.max(top, (A.me(u) || {}).y || 0);
    const z0 = -0.8, mid = cam.look ? cam.look[2] : (z0 + z1) / 2, W = z1 - z0 + 1, H = 2.7 + top, fov = cam.fov || 30, tf = Math.tan((fov * Math.PI) / 360);
    const d = cam.dist || Math.max(4.2, H / 2 / tf, W / 2 / (tf * (this.aspect || 2)) * 1.08);
    const a = 0.36, look = cam.look || [0, 0.95 + top / 2, mid];
    this.view = { pos: cam.pos || [-d * Math.cos(a), look[1] + d * 0.16, look[2] + d * Math.sin(a)], look, fov };
  }

  // A point on the stage (in its own metres) in the world.
  w(x, y, z) { return [O.x + x, O.y + y, O.z + z]; }
  // Where someone or something is: its feet (me, foe) or its base (prop0, prop1, ...).
  where(who) {
    if (who === 'me') return [0, this.meY || 0, 0];
    if (who === 'foe') return [0, this.foeY || 0, (this.anim.foe?.z ?? 2) - this.travel];
    const p = this.props[+who.slice(4)]; return p ? [p.d.x || 0, 0, p.d.z - this.travel] : [0, 0, 2];
  }
  spOf(who) { return who === 'me' ? this.sp : who === 'foe' ? this.anim.foe?.sp || 'wolf' : null; }

  // ---------- what the moments' effects call (lab-moments.js fx steps) ----------
  hit(who, heavy = false) {
    const [x, y, z] = this.where(who), other = who === 'foe' ? 0 : (this.anim.foe?.z ?? 2) - this.travel, dz = Math.sign(z - other) || 1, Y = y + 0.95, P = this.w(x, Y, z);
    this.fx.flash(P[0], P[1] + 0.25, P[2] - dz * 0.4, heavy ? 1.7 : 1.15, 0);
    this.fx.puff(P[0], P[1], P[2], { size: 0.35, grow: 0.9, life: 0.5 });
    this.fx.starBurst(P[0], P[1] + 0.4, P[2], heavy ? 6 : 3);
    this.fx.word('thwack', P[0], P[1] + 0.7, P[2], 0.6);
    this.fx.fur(P[0], P[1] + 0.2, P[2], LOOKS[this.spOf(who) || 'wolf'].fur, heavy ? 5 : 3, 0, dz);
  }
  block(who, worn = false) {
    const [x, y, z] = this.where(who), dz = who === 'foe' ? -1 : 1, P = this.w(x, y + 0.95, z);
    this.fx.flash(P[0], P[1] + 0.2, P[2] + dz * 0.55, 1.2, 1);
    this.fx.word(worn ? 'krak' : 'clang', P[0], P[1] + 0.6, P[2], 0.7);
    this.fx.starBurst(P[0], P[1] + 0.3, P[2], worn ? 8 : 5, true, worn ? 4 : 3.5);
  }
  stars(who, n = 4) { const [x, y, z] = this.where(who), P = this.w(x, y + 1.1, z); this.fx.starBurst(P[0], P[1], P[2], n, true, 3); }
  word(kind, who) { const [x, y, z] = this.where(who), P = this.w(x, y + 1.6, z); this.fx.word(kind, P[0], P[1], P[2], 0.7); }
  dust(who, n = 3) { const [x, y, z] = this.where(who); for (let i = 0; i < n; i++) { const P = this.w(x + (Math.random() - 0.5) * 0.7, y, z + (Math.random() - 0.5) * 0.7); this.fx.dust(P[0], P[1], P[2], 0.3); } }
  puff(who, dy = 0, big = false) { const [x, y, z] = this.where(who), P = this.w(x, y + dy, z); if (big) this.fx.poof(P[0], P[1], P[2]); else this.fx.puff(P[0], P[1], P[2], { size: 0.35, grow: 1.1, life: 0.45, vy: 0.3 }); }
  puffAt([x, y, z]) { const P = this.w(x, y, z - this.travel); this.fx.puff(P[0], P[1], P[2], { size: 0.3, grow: 0.9, life: 0.45, vy: 0.4 }); this.fx.dust(P[0], P[1], P[2], 0.25); }
  chips(i, big = false) {
    const p = this.props[i]; if (!p) return;
    const [col, hgt] = CHIPS[p.d.type] || CHIPS.log, P = this.w(p.d.x || 0, hgt, p.d.z - this.travel - 0.3);
    this.fx.splinters(P[0], P[1], P[2], col, big ? 12 : 5, big ? 5 : 3, big ? 0.28 : 0.16);
    if (big) for (let k = 0; k < 3; k++) this.fx.puff(P[0], P[1] - 0.4, P[2], { size: 0.6, life: 0.9 + Math.random() * 0.5 });
  }
  boom([x, y, z]) { const P = this.w(x, y, z - this.travel); this.fx.explosion(P[0], P[1], P[2]); this.fx.birds(P[0] + 6, P[1] + 4, P[2] + 8, P[0], P[2], 5); this.fx.shake(0.5); }
  smoke([x, y, z]) { const P = this.w(x, y, z); this.fx.smoke(P[0], P[1], P[2]); const s = this.fx.smokes[this.fx.smokes.length - 1]; if (s) s.t = 2; }
  howl(who) { const [x, y, z] = this.where(who), P = this.w(x, y, z); this.fx.howl(P[0], P[1], P[2]); }
  shake(a) { this.fx.shake(a); }

  // ---------- each frame ----------
  draw(dt) {
    if (this.broken || !this.anim) return;
    const w = this.host.clientWidth, h = this.host.clientHeight, pr = Math.min(2, window.devicePixelRatio || 1);
    if (w < 10 || h < 10) return;
    if (this.W !== w || this.H !== h || this.pr !== pr) {
      this.W = w; this.H = h; this.pr = pr; this.aspect = w / h; this.r.setPixelRatio(pr); this.r.setSize(w, h, false);
      this.cam.aspect = this.aspect; this.frame();
    }
    const A = this.anim, sdt = dt * (this.playing ? this.speed : 0);
    // The clock: steps whose time has come fire (sounds go to the lab, effects happen here); at the end, round again.
    const fire = (a, b) => { for (const st of this.steps) if (st.at > a && st.at <= b) { if (st.fx) st.fx(this); else this.onStep(st); } };
    if (this.playing) {
      this.u += sdt;
      if (this.u >= this.period) {
        fire(this.prev, this.period); // (what was left of this go)
        if (this.loop) { this.u -= this.period; this.prev = -1e-6; this.travel = 0; this.goes++; if (A.reset) this.t += 1; }
        else { this.u = this.prev = this.period; this.playing = false; this.onEnd(); }
      }
      fire(this.prev, this.u);
      this.prev = this.u;
    }
    const u = this.u, run = typeof A.run === 'function' ? A.run(u) : A.run || 0;
    this.travel += run * sdt; this.odo += run * sdt; this.t += sdt;
    this.setSurface(A.surface || 'grass');
    this.groundMat.map.offset.y = -this.odo / TILE; // (never wound back, so the ground runs on smoothly)
    for (const a of this.pool.values()) a.used = false;
    // Everyone in it.
    const BASE = { swingT: -1, swingN: 0, windup: 0.2, recover: 0.4, draw: 0, relT: -1, downT: -1, upT: 9, deadT: -1, pitch: 0, landT: 9, hurtT: 9, kickT: -1, vs: 0, vy: 0 };
    const pose = (a, st, x, z, yaw, vf, phase, wz) => {
      const s = { ...BASE, t: this.t, phase, speed: Math.abs(vf), vf, wx: x, wz, wy: st.y || 0, ...st };
      if (s.swingN) s.swingN += this.goes * 8; // (each go is a fresh swing, not the last one carried on)
      a.holder.position.set(O.x + x, O.y, O.z + z); a.c.root.rotation.y = yaw;
      animateCreature(a.c, s);
      a.c.root.position.y += s.y || 0;
      a.holder.visible = !s.hidden;
      a.blob.visible = !s.hidden; a.blob.position.set(O.x + x, O.y + 0.03, O.z + z); a.blob.material.opacity = 1 - Math.min(0.7, (s.y || 0) * 0.5);
      return s.y || 0;
    };
    if (A.crowd) {
      SPECIES_LIST.forEach((sp, i) => { const x = (i - 2) * 1.25; pose(this.actor('crowd', sp, i % 2 ? 1 : 0), A.crowd(sp, i, u) || {}, x, 0, 0, 0, 0, 0); });
    } else {
      const me = this.actor('me', this.sp, 0);
      this.phase = A.phase ? A.phase(u) : this.phase + strideRate(this.sp, run) * sdt;
      this.meY = pose(me, (A.me && A.me(u)) || {}, 0, 0, 0, run, this.phase, this.odo);
      if (A.foe) { const f = A.foe, z = f.z - this.travel; this.foeY = pose(this.actor('foe', f.sp, 1), (f.state && f.state(u)) || {}, 0, z, Math.PI, 0, 0, f.z); }
    }
    for (const a of this.pool.values()) if (!a.used) { a.holder.visible = false; a.blob.visible = false; }
    // What's in the field.
    this.field.position.set(O.x, O.y, O.z - this.travel);
    this.spark.visible = false;
    for (const { d, obj } of this.props) this.place(d, obj, u);
    // The camera, a little shaken by blasts, and the frame.
    const V = this.view, k = this.fx.shakeAmt || 0;
    this.cam.fov = V.fov; this.cam.updateProjectionMatrix();
    this.cam.position.set(O.x + V.pos[0] + (Math.random() - 0.5) * k * 0.2, O.y + V.pos[1] + (Math.random() - 0.5) * k * 0.2, O.z + V.pos[2]);
    this.cam.lookAt(O.x + V.look[0], O.y + V.look[1], O.z + V.look[2]);
    this.fx.update(sdt, this.cam); tickToon(dt);
    this.r.render(this.scene, this.cam);
    this.onTime(u, this.period);
  }

  place(d, obj, u) {
    obj.visible = true; obj.rotation.set(0, 0, 0);
    if (d.type === 'arrow') {
      const F = new THREE.Vector3(...d.from), T = new THREE.Vector3(...d.to), dist = F.distanceTo(T), fly = dist / d.speed, t = u - d.at;
      if (t < 0 || (d.end === 'vanish' && t >= fly)) { obj.visible = false; return; }
      const dir = T.clone().sub(F).normalize();
      if (t < fly || d.end === 'stick') { obj.position.copy(F).addScaledVector(dir, Math.min(t, fly) * d.speed); obj.lookAt(obj.position.clone().add(dir)); if (t >= fly) obj.rotation.z += Math.sin((t - fly) * 70) * 0.04 * Math.exp(-(t - fly) * 6); return; }
      // Glanced off: it springs back and drops, turning over.
      const k = t - fly, y = Math.max(0.03, T.y + 1.6 * k - 11 * k * k);
      obj.position.set(T.x, y, T.z - 1.2 * Math.min(k, 0.5));
      obj.lookAt(obj.position.clone().add(dir)); obj.rotateX(y > 0.03 ? -k * 9 : -0.4);
      return;
    }
    if (d.type === 'keg') {
      const k = (u - d.at) / d.T;
      if (k < 0 || k >= 1) { obj.visible = false; return; }
      const F = d.from, T = d.to, apex = d.apex || 0;
      obj.position.set(F[0] + (T[0] - F[0]) * k, F[1] + (T[1] - F[1]) * k + 4 * apex * k * (1 - k), F[2] + (T[2] - F[2]) * k);
      obj.rotation.x = (u - d.at) * 7;
      this.spark.visible = Math.random() < 0.8; this.spark.scale.setScalar(0.6 + Math.random() * 0.8);
      obj.updateWorldMatrix(true, false); this.spark.position.set(0, 0.34, 0).applyMatrix4(obj.matrixWorld);
      return;
    }
    // Logs, stone and straw: they shudder at a blow, sway when strained, topple, go, or rise back up.
    obj.position.set(d.x || 0, 0, d.z);
    if (d.gone != null && u >= d.gone) { obj.visible = false; return; }
    if (d.hit != null && u >= d.hit && u - d.hit < 0.35) obj.rotation.z = Math.sin((u - d.hit) * 70) * 0.035 * (1 - (u - d.hit) / 0.35);
    if (d.wobble != null && u >= d.wobble) obj.rotation.x = Math.sin((u - d.wobble) * 13) * 0.07 * Math.exp(-(u - d.wobble) * 2.5);
    let lie = 0;
    if (d.fall != null && u >= d.fall) { const k = u - d.fall; lie = k < 0.55 ? (k / 0.55) ** 2 : 1 - 0.05 * Math.exp(-(k - 0.55) * 7) * Math.abs(Math.sin((k - 0.55) * 18)); }
    if (d.rise) lie = 1 - ease(clamp((u - d.rise[0]) / (d.rise[1] - d.rise[0]), 0, 1));
    if (lie) { obj.rotation.x = (Math.PI / 2) * lie; obj.position.y = 0.25 * Math.sin((Math.PI / 2) * lie); }
  }
}
