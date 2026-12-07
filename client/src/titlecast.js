// Behind the menus: the attackers' camp at sundown, the six of them about the fire and the fort on its hill beyond.
import * as THREE from 'three';
import { makeCreature, animateCreature } from './art/motion.js';
import { blobShadow } from './art/world.js';
import { groundHeight } from '../../shared/terrain.js';
import { SHOW } from './preview.js';

export const TITLE_TOD = 0.62; // how far on the evening is
// [who, x, z, which way they face]
const PLACES = [['wolf', 1.1, 59.9, 0.35], ['badger', 3.05, 58.6, -0.2], ['hare', -0.75, 60.0, 0.75], ['fox', 0.8, 57.5, 0.15], ['mole', -1.95, 58.6, 0.7], ['beaver', 0.0, 59.25, 0.3]];

// What each says when it's pointed at or picked.
export const LINES = { wolf: 'With me!', badger: 'Hold the line.', hare: 'Catch me!', fox: 'Steady… loose!', mole: 'Mind the keg.', beaver: 'Timber!' };

const WINNERS = [[0.35, 59.5, 0.1], [1.75, 58.7, -0.15], [-1.1, 58.8, 0.45], [2.75, 57.5, -0.35], [-2.2, 57.7, 0.7]];

export class TitleCast {
  constructor(renderer) { this.r = renderer; this.list = null; this.t = 0; this.team = 0; this.chosen = null; this.eye = null; }

  open() {
    if (this.list) return;
    const won = this.won;
    this.list = (won ? won.who.slice(0, 5).map((p, i) => [p.sp, ...WINNERS[i], p.name]) : PLACES).map(([sp, x, z, yaw, name], i) => {
      const c = makeCreature(sp, won ? won.team : this.team), group = new THREE.Group();
      if (name) { const tag = this.r.nameTag(name, won.team); tag.position.y = c.height + 0.45; group.add(tag); }
      group.add(c.root, blobShadow(this.r.shadows ? 0.42 : 0.6));
      if (this.r.shadows) for (const me of c.meshes) { me.castShadow = me === c.meshes[0]; me.receiveShadow = me === c.meshes[0]; }
      group.position.set(x, groundHeight(x, z), z);
      this.r.scene.add(group);
      return { sp, c, group, yaw, i, at: 0, dur: 1.5 + i * 1.1, act: null, seed: i * 1.7, look: 0, lookTo: 0 };
    });
    // A gold ring on the ground under the one that's been chosen.
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 40), new THREE.MeshBasicMaterial({ color: 0xd9a23f, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; this.ring.renderOrder = 2;
    this.r.scene.add(this.ring);
    this.mark();
  }

  // The camp wears your side's colors.
  setTeam(team) { if (team === this.team || this.won) { this.team = team; return; } this.team = team; if (this.list) { this.close(); this.open(); } }
  // The one you've chosen: ringed, and showing off the thing it does. (null: nobody.)
  choose(sp, show = true) { this.chosen = sp; this.mark(); if (sp && show) this.flourish(sp); }
  mark() {
    if (!this.ring) return;
    const a = !this.won && this.chosen && this.list && this.list.find((o) => o.sp === this.chosen);
    this.ring.visible = !!a;
    if (a) this.ring.position.set(a.group.position.x, a.group.position.y + 0.04, a.group.position.z);
  }
  flourish(sp) {
    const a = !this.won && this.list && this.list.find((o) => o.sp === sp);
    if (!a) return;
    const moves = SHOW[sp](sp).filter((m) => !m[2]);
    a.act = moves.find((m) => { const r = m[1](0.1) || {}; return r.abil || r.draw != null; }) || moves[2] || moves[0];
    a.at = 0; a.calm = false; a.dur = a.act[0];
  }
  // Where one of them is on screen: its head (for a speech bubble) and its feet.
  spot(sp, cam) {
    const a = this.list && this.list.find((o) => o.sp === sp);
    if (!a) return null;
    const v = this._v || (this._v = new THREE.Vector3()), g = a.group.position;
    v.set(g.x, g.y + a.c.height + 0.3, g.z).project(cam);
    const top = { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
    v.set(g.x, g.y, g.z).project(cam);
    return { x: top.x, y: top.y, foot: (-v.y * 0.5 + 0.5) * innerHeight };
  }
  // Which of them is under a point on the screen, if any.
  under(px, py, cam) {
    if (!this.list || this.won) return null;
    let best = null, bd = Infinity;
    for (const a of this.list) {
      const s = this.spot(a.sp, cam); if (!s) continue;
      const h = s.foot - s.y, d = Math.abs(px - s.x);
      if (py > s.y - h * 0.1 && py < s.foot + h * 0.05 && d < h * 0.38 && d < bd) { bd = d; best = a.sp; }
    }
    return best;
  }
  // They look toward the pointer (or the last tap) for a moment.
  lookAt(px, cam) { this.eye = { px, cam, until: this.t + 2.5 }; }

  close() {
    if (!this.list) return;
    for (const a of this.list) {
      this.r.scene.remove(a.group); a.c.skeleton.dispose();
      // (The bodies share their kind's model; bows, mallets and shadows are each one's own.)
      const shared = new Set(a.c.meshes);
      a.group.traverse((o) => { if (o.isSprite) { o.material.map?.dispose(); o.material.dispose(); } else if (o.isMesh && !shared.has(o) && o.geometry) o.geometry.dispose(); });
    }
    this.list = null;
    if (this.ring) { this.r.scene.remove(this.ring); this.ring.geometry.dispose(); this.ring.material.dispose(); this.ring = null; }
  }

  // A battle won: the winners (best first) take the fire, cheering, till the results are put away.
  celebrate(team, who) { this.close(); this.won = { team, who, at: this.t }; }
  rest() { if (this.won) { this.close(); this.won = null; } }

  // The view: low by the fire, drifting a little. It eases between screens rather than cutting.
  // (aside: 1 where a menu holds the left of the screen, a fraction for less of it, 2 nearly half of it, -1 the right.
  // near: 1 pushes in toward the fire, as on the pick screen.)
  view(cam, aside, near = 0) {
    const t = this.t, tall = cam.aspect < 1, k = Math.min(1, (this.dt || 0.016) * 3.2);
    const turn = aside > 1 ? 0.36 : aside > 0 ? 0.17 * aside : aside < 0 ? -0.3 : 0;
    this.turn = this.turn == null ? turn : this.turn + (turn - this.turn) * k;
    this.push = this.push == null ? near : this.push + (near - this.push) * k;
    // (On the pick screen it drifts less and keeps to the side from which each of them stands clear of the others. On a
    // squarer screen, a tablet's, it stands further back so the whole camp is still in view.)
    const square = tall ? 0 : Math.max(0, 1.6 - cam.aspect) * 4;
    const x = -0.6 + Math.sin(t * 0.11) * 0.55 * (1 - this.push * 0.7) + this.push * 0.35, z = (tall ? 67.5 : 64.5) + square - this.push * 1.1 + Math.sin(t * 0.07) * 0.5;
    cam.position.set(x, groundHeight(x, z) + 1.6 - this.push * 0.12 + Math.sin(t * 0.13) * 0.12, z);
    cam.lookAt(0.6, groundHeight(0, 56) + (tall ? 2.4 : 1.8), 50);
    if (this.turn) cam.rotateY(this.turn);
  }

  update(dt) {
    this.t += dt; this.dt = dt;
    if (!this.list) return;
    for (const a of this.list) {
      a.at += dt;
      if (a.at > a.dur) {
        // Mostly standing about; now and then a move they're fond of.
        a.at = 0; const moves = SHOW[a.sp](a.sp).filter((m) => !m[2]);
        if (a.act && a.act[0] > 0 && !a.calm) { a.act = null; a.calm = true; a.dur = 3 + ((a.seed = (a.seed * 7.31 + 1.7) % 11) / 11) * 5; }
        else { a.seed = (a.seed * 5.17 + 2.3) % 13; a.act = moves[Math.floor((a.seed / 13) * moves.length)]; a.calm = false; a.dur = a.act[0]; }
        a.lookTo = Math.sin(a.seed * 9) * 0.5;
      }
      // Someone's pointing: heads turn that way.
      if (this.eye && this.t < this.eye.until && !this.won) { const sp = this.spot(a.sp, this.eye.cam); if (sp) a.lookTo = Math.max(-0.8, Math.min(0.8, (this.eye.px - sp.x) / (innerWidth * 0.3))); }
      a.look += (a.lookTo - a.look) * Math.min(1, dt * (this.eye && this.t < this.eye.until ? 4 : 1.5));
      const s = this.won ? { cheer: 1, cheerT: Math.max(0, this.t - this.won.at - a.i * 0.17) } : a.act && !a.calm ? a.act[1](a.at) : {};
      a.c.root.rotation.y = a.yaw;
      animateCreature(a.c, { t: this.t + a.i * 3.1, phase: 0, speed: 0, vf: 0, vs: 0, vy: 0, wx: a.group.position.x, wz: a.group.position.z, wy: s.y || 0, look: a.look, swingT: -1, swingN: 0, windup: 0.2, recover: 0.4, draw: 0, relT: -1, downT: -1, upT: 9, deadT: -1, pitch: 0, landT: 9, hurtT: 9, dt, ...s });
      a.c.root.position.y += s.y || 0;
    }
  }
}
