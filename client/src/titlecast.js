// Behind the menus: the attackers' camp at sundown, the six of them about the fire and the fort on its hill beyond.
import * as THREE from 'three';
import { makeCreature, animateCreature } from './art/motion.js';
import { blobShadow } from './art/world.js';
import { groundHeight } from '../../shared/terrain.js';
import { SHOW } from './preview.js';

export const TITLE_TOD = 0.73;
// Leave a sightline to the fire between the two rows of three. The front pair stand closer together
// in world space because they're closer to the camera, too.
const PLACES = [
  ['wolf', 0.76, 60.45, -0.3], ['badger', 3.35, 59, -0.59], ['hare', -1.86, 59.9, 0.44],
  ['fox', -0.76, 60.45, 0.23], ['mole', -3.14, 59, 0.58], ['beaver', 1.97, 59.9, -0.4],
];
const SPOT = [1.45, 60.4]; // where a creature stands for its close-up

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
      const shadow = blobShadow(this.r.shadows ? 0.58 : 0.73);
      shadow.position.y = 0.024;
      group.add(c.root, shadow);
      if (this.r.shadows) for (const me of c.meshes) { me.castShadow = me === c.meshes[0]; me.receiveShadow = me === c.meshes[0]; }
      group.position.set(x, groundHeight(x, z), z);
      this.r.scene.add(group);
      return { sp, c, group, shadow, x, z, yaw, i, at: 0, dur: 1.5 + i * 1.1, act: null, seed: i * 1.7, look: 0, lookTo: 0 };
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
    if (!a?.group.visible) return null;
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
      this.r.scene.remove(a.group); a.c.skeleton.dispose(); a.shadow.material.dispose();
      // (The bodies share their kind's model; bows, mallets and shadows are each one's own.)
      const shared = new Set(a.c.meshes);
      a.group.traverse((o) => { if (o.isSprite) { o.material.map?.dispose(); o.material.dispose(); } else if (o.isMesh && !shared.has(o) && o.geometry) o.geometry.dispose(); });
    }
    this.list = null;
    this.focus = undefined;
    this.r.camera.clearViewOffset();
    if (this.ring) { this.r.scene.remove(this.ring); this.ring.geometry.dispose(); this.ring.material.dispose(); this.ring = null; }
  }

  // A battle won: the winners (best first) take the fire, cheering, till the results are put away.
  celebrate(team, who) { this.close(); this.won = { team, who, at: this.t }; }
  rest() { if (this.won) { this.close(); this.won = null; } }

  // On the choosing screen the creature steps out alone. Keep its real pose, lighting and shadow.
  frameCast(focus) {
    if (focus === this.focus) return;
    this.focus = focus;
    for (const a of this.list) {
      a.group.visible = !focus || a.sp === focus;
      const [x, z] = focus && a.group.visible ? SPOT : [a.x, a.z];
      a.group.position.set(x, groundHeight(x, z), z);
      a.c.m = null; // replant both feet at the new spot, even for a move shorter than one stride
    }
    this.mark();
  }

  view(cam, aside, picking, dt) {
    this.frameCast(picking && !this.won ? this.chosen : null);
    const t = this.t, k = Math.min(1, dt * 5);
    const portrait = innerHeight > 520 && (innerWidth <= 760 || innerWidth <= innerHeight);
    const stage = picking?.stage;
    const ease = (v, goal) => v == null || Math.abs(goal - v) < 0.0001 ? goal : THREE.MathUtils.lerp(v, goal, k);
    this.push = ease(this.push, picking ? 1 : 0);
    const mix = (a, b) => THREE.MathUtils.lerp(a, b, this.push);
    // Move the frame sideways to make room for the signs. Turning the camera instead stretches
    // the animals at the far end of the line. A small landscape phone needs a little more room.
    const signs = THREE.MathUtils.clamp(128 / innerWidth, 0.145, 0.23);
    const shift = portrait ? 0 : picking ? 0.1 : aside > 1 ? 0.22 : aside * signs;
    this.shift = ease(this.shift, shift);

    // Height (metres) that fits the group or the individual. Keep the whole 8 m line in the
    // unobstructed part of the screen. Leave space in the close-up for ears and a speech bubble.
    const group = 4.06 / (cam.aspect * (0.47 - this.shift));
    const solo = stage ? Math.max(2.8 * innerHeight / stage.height, 2.75 / cam.aspect) : 3.38;
    // Beyond these distances the camera runs into the trees. Widen the lens there instead.
    const angle = (height, distance) => THREE.MathUtils.radToDeg(2 * Math.atan(0.5 * height / distance));
    const fov = this.r.viewFov(60);
    cam.fov = mix(Math.max(fov, angle(group, portrait ? 7.6 : 8.6)), Math.max(fov, angle(solo, 6.5)));
    const focal = 0.5 / Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5));
    const back = this.won ? 5.7 : Math.max(5.65, group * focal);
    const close = solo * focal;
    const at = mix(0, SPOT[0]), depth = mix(59, SPOT[1]);
    const z = depth + mix(back, close) + 0.1 * Math.sin(t * 0.12);
    const x = at + 0.17 * Math.sin(t * 0.18);
    const floor = groundHeight(at, depth);
    const y = Math.max(groundHeight(x, z) + 0.65, floor + mix(1.74, 1.08)) + 0.045 * Math.sin(t * 0.24);
    cam.position.set(x, y, z);
    cam.lookAt(at, floor + mix(1.74, 0.86), depth);
    const center = stage ? (stage.top + 0.53 * stage.height) / innerHeight : 0.5;
    const rise = portrait ? mix(innerHeight < 700 ? 0.15 : 0.07, 0.5 - center) : 0;
    cam.setViewOffset(innerWidth, innerHeight, -this.shift * innerWidth, rise * innerHeight, innerWidth, innerHeight);
    cam.updateMatrixWorld();
  }

  update(dt) {
    this.t += dt;
    if (!this.list) return;
    for (const a of this.list) {
      if (!a.group.visible) continue;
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
      a.c.root.rotation.y = this.focus ? (a.sp === 'fox' ? -0.73 : -0.32) : a.yaw;
      animateCreature(a.c, { t: this.t + a.i * 3.1, phase: 0, speed: 0, vf: 0, vs: 0, vy: 0, wx: a.group.position.x, wz: a.group.position.z, wy: s.y || 0, look: a.look, swingT: -1, swingN: 0, windup: 0.2, recover: 0.4, draw: 0, relT: -1, downT: -1, upT: 9, deadT: -1, pitch: 0, landT: 9, hurtT: 9, dt, ...s });
      a.c.root.position.y += s.y || 0;
    }
  }
}
