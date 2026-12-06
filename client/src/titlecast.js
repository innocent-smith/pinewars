// Behind the menus: the attackers' camp at sundown, the six of them about the fire and the fort on its hill beyond.
import * as THREE from 'three';
import { makeCreature, animateCreature } from './art/motion.js';
import { blobShadow } from './art/world.js';
import { groundHeight } from '../../shared/terrain.js';
import { SHOW } from './preview.js';

export const TITLE_TOD = 0.62; // how far on the evening is
// [who, x, z, which way they face]
const PLACES = [['wolf', 1.75, 59.9, 0.35], ['badger', 3.2, 58.7, -0.2], ['hare', -0.45, 60.0, 0.75], ['fox', 1.15, 57.5, 0.15], ['mole', -1.85, 58.6, 0.7], ['beaver', 0.3, 59.25, 0.3]];

const WINNERS = [[0.35, 59.5, 0.1], [1.75, 58.7, -0.15], [-1.1, 58.8, 0.45], [2.75, 57.5, -0.35], [-2.2, 57.7, 0.7]];

export class TitleCast {
  constructor(renderer) { this.r = renderer; this.list = null; this.t = 0; }

  open() {
    if (this.list) return;
    const won = this.won;
    this.list = (won ? won.who.slice(0, 5).map((p, i) => [p.sp, ...WINNERS[i], p.name]) : PLACES).map(([sp, x, z, yaw, name], i) => {
      const c = makeCreature(sp, won ? won.team : 0), group = new THREE.Group();
      if (name) { const tag = this.r.nameTag(name, won.team); tag.position.y = c.height + 0.45; group.add(tag); }
      group.add(c.root, blobShadow(this.r.shadows ? 0.42 : 0.6));
      if (this.r.shadows) for (const me of c.meshes) { me.castShadow = me === c.meshes[0]; me.receiveShadow = me === c.meshes[0]; }
      group.position.set(x, groundHeight(x, z), z);
      this.r.scene.add(group);
      return { sp, c, group, yaw, i, at: 0, dur: 1.5 + i * 1.1, act: null, seed: i * 1.7, look: 0, lookTo: 0 };
    });
  }

  close() {
    if (!this.list) return;
    for (const a of this.list) {
      this.r.scene.remove(a.group); a.c.skeleton.dispose();
      // (The bodies share their kind's model; bows, mallets and shadows are each one's own.)
      const shared = new Set(a.c.meshes);
      a.group.traverse((o) => { if (o.isSprite) { o.material.map?.dispose(); o.material.dispose(); } else if (o.isMesh && !shared.has(o) && o.geometry) o.geometry.dispose(); });
    }
    this.list = null;
  }

  // A battle won: the winners (best first) take the fire, cheering, till the results are put away.
  celebrate(team, who) { this.close(); this.won = { team, who, at: this.t }; }
  rest() { if (this.won) { this.close(); this.won = null; } }

  // The view: low by the fire, drifting a little.
  // (aside: 1 where a card covers the left of the screen, 2 nearly half of it, -1 the right.)
  view(cam, aside) {
    const t = this.t, tall = cam.aspect < 1;
    const x = -0.6 + Math.sin(t * 0.11) * 0.55, z = (tall ? 67.5 : 64.5) + Math.sin(t * 0.07) * 0.5;
    cam.position.set(x, groundHeight(x, z) + 1.6 + Math.sin(t * 0.13) * 0.12, z);
    cam.lookAt(0.6, groundHeight(0, 56) + (tall ? 2.4 : 1.8), 50);
    if (aside) cam.rotateY(aside > 1 ? 0.36 : aside > 0 ? 0.17 : -0.3);
  }

  update(dt) {
    this.t += dt;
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
      a.look += (a.lookTo - a.look) * Math.min(1, dt * 1.5);
      const s = this.won ? { cheer: 1, cheerT: Math.max(0, this.t - this.won.at - a.i * 0.17) } : a.act && !a.calm ? a.act[1](a.at) : {};
      a.c.root.rotation.y = a.yaw;
      animateCreature(a.c, { t: this.t + a.i * 3.1, phase: 0, speed: 0, vf: 0, vs: 0, vy: 0, wx: a.group.position.x, wz: a.group.position.z, wy: s.y || 0, look: a.look, swingT: -1, swingN: 0, windup: 0.2, recover: 0.4, draw: 0, relT: -1, downT: -1, upT: 9, deadT: -1, pitch: 0, landT: 9, hurtT: 9, dt, ...s });
      a.c.root.position.y += s.y || 0;
    }
  }
}
