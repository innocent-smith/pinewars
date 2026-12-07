// The creature being chosen, alive: it stands, looks about and runs through its moves in a small view of its own.
import * as THREE from 'three';
import { makeCreature, animateCreature, strideRate } from './art/motion.js';
import { SPECIES, swingDef } from '../../shared/species.js';

// What each of them shows off, in turn: [seconds, state(t), metres a second forward]. Blank stretches are just standing.
const strike = (sp, step) => { const d = swingDef(SPECIES[sp].weapon, step); return [d.windup + d.recover * (step === 2 ? 1.15 : 0.62), (t) => ({ swingT: t, swingN: 1 + step, combo: step, windup: d.windup, recover: d.recover })]; };
const hop = (sp) => { const vy = SPECIES[sp].jump, T = (2 * vy) / 22; return [T + 0.35, (t) => (t < T ? { air: true, y: vy * t - 11 * t * t, vy: vy - 22 * t } : { landT: t - T })]; };
const run = (sp, secs = 1.8) => [secs, () => ({}), SPECIES[sp].speed];
const rest = (secs, fidget) => [secs, (t) => (fidget ? { fidget, fidgetT: t - 0.4 } : {})];
const guard = [1.1, (t) => ({ blocking: true, guardHitT: t > 0.45 ? t - 0.45 : 9 })];
export const SHOW = {
  wolf: (s) => [strike(s, 0), strike(s, 1), strike(s, 2), rest(3.2, 'own'), guard, rest(1.2), [1.3, (t) => ({ abil: 'howl', abilT: t })], rest(1.5, 'sniff'), run(s), rest(1.5)],
  badger: (s) => [strike(s, 0), strike(s, 1), strike(s, 2), rest(3.4, 'own'), guard, rest(1), run(s), [1.1, () => ({ charging: true }), 10], rest(1.8, 'look')],
  hare: (s) => [strike(s, 0), strike(s, 1), strike(s, 2), rest(3.1, 'own'), run(s, 1.5), [0.2, () => ({ dashing: true }), 17], [0.12, () => ({}), 8], [0.2, () => ({ dashing: true }), 17], run(s, 0.8), rest(1.2), hop(s), rest(1.4, 'sniff')],
  fox: () => [[0.95, (t) => ({ draw: Math.min(1, t / 0.85) })], [0.45, (t) => ({ relT: t })], [1.3, (t) => ({ nocking: true, nockU: Math.min(1, t / 1.3) })], rest(3, 'own'), [0.5, (t) => ({ kickT: t })], rest(1), run('fox'), rest(1.8, 'sniff')],
  mole: (s) => [strike(s, 0), strike(s, 1), strike(s, 2), rest(3.1, 'own'), guard, rest(0.8), [0.6, (t) => ({ abil: 'keg', abilT: t })], rest(1.4, 'sniff'), run(s), rest(1.4)],
  beaver: (s) => { const n = SPECIES.beaver.weapon.nock; return [rest(0.8), [0.45, (t) => ({ relT: t })], [n, (t) => ({ nocking: true, nockU: Math.min(1, t / n) })], rest(2.6, 'own'), guard, rest(0.8), [0.9, (t) => ({ abil: 'barricade', abilT: t })], rest(1.2, 'sniff'), run(s), rest(1.4)]; },
};

let one = null; // a single view, moved to whichever screen is open
export class Preview {
  static in(host) { one = one || new Preview(); one.attach(host); return one; }

  attach(host) {
    if (this.host === host) return;
    this.host = host;
    if (this.canvas) host.appendChild(this.canvas);
  }

  show(sp, team) {
    const fresh = sp !== this.sp;
    if (!fresh && team === this.team && this.c) return this.wake();
    this.sp = sp; this.team = team; this.want = true;
    if (fresh) { this.at = 0; this.i = 0; }
    this.wake();
  }

  start() {
    if (this.r) return true;
    const canvas = document.createElement('canvas'); canvas.setAttribute('aria-hidden', 'true');
    let r; try { r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { this.broken = true; return false; }
    r.outputColorSpace = THREE.SRGBColorSpace; r.setClearColor(0x000000, 0);
    this.canvas = canvas; this.r = r; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
    const sun = new THREE.DirectionalLight('#fff1d2', 2.5); sun.position.set(-3, 4, 4); this.scene.add(sun, new THREE.HemisphereLight('#d9dcef', '#8a7a62', 1.2));
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 4, 32, 32, 31); g.addColorStop(0, 'rgba(60,42,30,.4)'); g.addColorStop(1, 'rgba(60,42,30,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 0.005; this.scene.add(m); this.blob = m;
    this.holder = new THREE.Group(); this.scene.add(this.holder);
    this.host.appendChild(canvas); this.yaw = 0; this.t = 0;
    return true;
  }

  // Runs only while it can be seen, and lets go of everything a little after.
  wake() {
    if (this.on || this.broken) return;
    this.on = true; let last = performance.now(), gone = 0;
    const frame = (now) => {
      const seen = this.host.isConnected && this.host.offsetParent !== null && this.host.clientWidth > 20;
      const raw = Math.max(0, (now - last) / 1000), dt = Math.min(0.05, raw); last = now;
      if (!seen) { gone += raw; if (gone > 0.6) { this.on = false; this.drop(); return; } requestAnimationFrame(frame); return; }
      gone = 0;
      if (!this.start()) { this.on = false; return; }
      this.draw(dt); requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  drop() {
    if (!this.r) return;
    if (this.c) { this.holder.remove(this.c.root); this.c.skeleton.dispose(); this.c = null; }
    this.canvas.remove(); this.r.dispose(); try { this.r.forceContextLoss(); } catch {}
    this.r = this.canvas = null; this.want = true;
  }

  draw(dt) {
    const w = this.host.clientWidth, h = this.host.clientHeight, pr = Math.min(2, window.devicePixelRatio || 1);
    if (this.w !== w || this.h !== h || this.pr !== pr) { this.w = w; this.h = h; this.pr = pr; this.r.setPixelRatio(pr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    if (this.want || !this.c) {
      this.want = false;
      if (this.c) { this.holder.remove(this.c.root); this.c.skeleton.dispose(); }
      this.c = makeCreature(this.sp, this.team); this.holder.add(this.c.root); this.phase = 0; this.z = 0; this.v = 0;
    }
    const list = (this.lists || (this.lists = {}))[this.sp] || (this.lists[this.sp] = SHOW[this.sp](this.sp));
    this.t += dt; this.at += dt;
    if (this.at > list[this.i % list.length][0]) { this.at -= list[this.i % list.length][0]; this.i++; }
    const [, state, speed = 0] = list[this.i % list.length], s = state(this.at);
    this.v += (speed - this.v) * Math.min(1, dt * (speed > 12 ? 30 : 9));
    if (this.v < 0.05) this.v = 0;
    this.phase += strideRate(this.sp, this.v) * dt; this.z += this.v * dt;
    // Running, it turns side on a little, so the stride shows.
    const yawWant = this.v > 1.5 ? 0.95 : 0.42 + Math.sin(this.t * 0.4) * 0.18;
    this.yaw += (yawWant - this.yaw) * Math.min(1, dt * 3);
    this.c.root.rotation.y = this.yaw;
    animateCreature(this.c, { t: this.t, phase: this.phase, speed: this.v, vf: this.v, vs: 0, vy: 0, wx: Math.sin(this.yaw) * this.z, wz: Math.cos(this.yaw) * this.z, wy: s.y || 0, swingT: -1, swingN: 0, windup: 0.2, recover: 0.4, draw: 0, relT: -1, downT: -1, upT: 9, deadT: -1, pitch: 0, landT: 9, hurtT: 9, ...s });
    this.c.root.position.y += s.y || 0;
    this.blob.material.opacity = 1 - Math.min(0.7, (s.y || 0) * 0.8);
    const H = this.c.height, tall = this.sp === 'hare' ? 1.78 : Math.max(1.45, H * 0.92 + 0.1);
    const d = (tall * 0.56) / Math.tan((this.cam.fov * Math.PI) / 360) * Math.max(1, 0.92 / this.cam.aspect);
    this.cam.position.set(0, tall * 0.66, d); this.cam.lookAt(0, tall * 0.48, 0);
    this.r.render(this.scene, this.cam);
  }
}
