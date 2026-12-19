// The match as seen from one player: predicts your own movement, interpolates everyone else,
// and turns server events into sounds, effects and HUD feedback.
import * as THREE from 'three';
import { World, rayCyl } from '../../shared/physics.js';
import { MAP } from './map-instance.js';
import { stepPlayer, newPlayerState, helpTarget, SIM_DT, PREDICTED, BTN } from '../../shared/sim.js';
import { SPECIES, SPECIES_IDS, EYE_H, DOWN, BAR, CHEER, LUNGE, CRUSH, swingDef, sprayOf } from '../../shared/species.js';
import { play, setListener, voice, hush, setMuffle, setOccluder, setRush, stopMusic } from './audio.js';
import { ITEMS, ITEM_IDS } from '../../shared/pickups.js';
const STREAKS = { 3: 'Three', 5: 'Five', 8: 'Eight', 12: 'Twelve' }; // knockouts in a row worth a word
import { KINDS } from '../../shared/map.js';
import { groundHeight } from '../../shared/terrain.js';
import { newClock, onSnap, pick } from './interp.js';
import { STEP_FEEL } from './render/renderer.js';
import { BIG_SWING, swingTimes } from './art/creature3d.js';
import { KidGloves } from './kidgloves.js';
// How far a step carries each of them, and how the view goes with it: up and down, side to side, and tipping.
const STEP_LEN = { wolf: 1.85, badger: 1.6, hare: 2.4, fox: 1.95, mole: 1.35, beaver: 1.45 };
// How far a big blow takes the view with it, in radians: [turn, roll, tip] as the weapon is drawn back, and as the blow
// goes through. Scaled by the Motion setting like every other movement of the view.
const SWING_VIEW = { light: { back: [0.02, 0.032, 0.012], thru: [0.045, 0.075, 0.028], fov: 2.4 }, heavy: { back: [0.036, 0.05, 0.022], thru: [0.06, 0.1, 0.062], fov: 3.8 }, by: { hare: 0.6, badger: 1.15 } };
const BOB = { wolf: [0.024, 0.016, 0.0045], badger: [0.032, 0.03, 0.009], hare: [0.038, 0.008, 0.003], fox: [0.017, 0.012, 0.0035], mole: [0.02, 0.018, 0.006], beaver: [0.026, 0.026, 0.008] };
import { LOOKS } from './art/palette.js';

const SWING_SOUND = { wolf: 'swing', badger: 'heavySwing', hare: 'swingLight', mole: 'pickSwing' };
const HIT_SOUND = { badger: 'hitHeavy', fox: 'hitArrow', hare: 'hitKnife', mole: 'hitPick' };
// What each weapon sounds like on a timber wall, and on each kind of guard.
const WALL_SOUND = { wolf: 'chop', hare: 'chop', badger: 'knockHeavy', mole: 'knock' };
const GUARD_SOUND = { wolf: 'clang', badger: 'tock', hare: 'ting', mole: 'tock', beaver: 'tock' };
const ARMOURED = new Set(['wolf', 'badger']);
const GUARD_PITCH = { wolf: 1, badger: 0.8, hare: 1.5, mole: 0.95, beaver: 1.05 };
const MAT_HIT = { stone: 'stoneHit', straw: 'strawHit', wood: 'knock' };
// A barricade section as the server sends it ([x, y, z] in centimetres, its turn in thousandths), or 0 for one left out.
const barSeg = (s) => (s ? { x: s[0] / 100, y: s[1] / 100, z: s[2] / 100, ry: s[3] / 1000 } : null);
const MAT_BREAK = { stone: 'crumble', straw: 'rustleBreak', wood: 'crack' };

const lerp = (a, b, t) => a + (b - a) * t;
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export class ClientGame {
  constructor({ renderer, world, net, input, hud }) {
    this.r = renderer; this.world = world; this.net = net; this.input = input; this.hud = hud;
    // Sounds from behind a wall or over the brow of the hill come through muffled.
    setOccluder((L, p) => {
      const tx = p[0] - L.x, ty = p[1] + 0.5 - L.y, tz = p[2] - L.z, d = Math.hypot(tx, ty, tz);
      if (d < 2.5) return 0;
      return this.world.raycast(L.x, L.y, L.z, tx / d, ty / d, tz / d, d - 1.3, { noTrees: true }) ? 1 : 0;
    });
    this.me = null; this.roster = new Map(); this.downBy = new Map();
    this.pred = null; this.pending = []; this.seq = 0; this.acc = 0; this.sendBuf = [];
    this.prev = null; this.smooth = { x: 0, y: 0, z: 0 };
    this.yaw = Math.PI; this.pitch = 0;
    this.snaps = []; this.clock = newClock();
    this.self = null; this.spawnN = 0;
    this.g = null; this.gAt = 0;
    this.sb = new Map();
    this.deathAt = null; this.killer = null;
    this.stepAcc = 0; this.moving = 0;
    this.stride = 0; this.dip = { x: 0, v: 0 }; this.push = { f: 0, s: 0 }; this.vlf = 0; this.vls = 0;
    this.fallen = []; this.tp = 0; // friends on the ground, and how far the view has drawn back to show me on it
    this.active = false;
    this.lastHurt = 0;
    // Kid Gloves (a setting): the whole game on one stick, steered, aimed and fought for you. See kidgloves.js.
    this.kid = false; this.kidGloves = new KidGloves(this);
    this.newStat();
    // Any key or click cuts the opening fly-over short.
    const skip = () => { if (this.introCam && this.introCam.skip == null) this.introCam.skip = this.introCam.t; };
    addEventListener('keydown', skip); addEventListener('mousedown', skip); addEventListener('touchstart', skip, { passive: true });
  }

  // A move as the server will run it. Attackers are held at their camp until the battle starts; a move made
  // now reaches the server about a round trip after the last news, so the line lifts that much early.
  cmd(c) {
    const g = this.g, cmd = cmdOf(c);
    const cq = this.mode === 'conquest', atk = g && (cq || this.myTeam() === g[1]);
    cmd.pen = atk && g[2] === 'prep' && g[3] / 10 - (c[0] - (this.self ? this.self.ack : c[0])) * SIM_DT > 0 ? (cq ? this.world.map.pens[this.myTeam()] : this.world.map.pen) : null;
    cmd.out = cq && g && g[2] === 'live' ? this.world.map.pens[1 - this.myTeam()] : null;
    // (In Conquest anyone may mend.)
    cmd.defend = !!g && (cq || !atk) && g[2] !== 'end';
    cmd.help = (cmd.b & BTN.build) && this.pred && this.fallen.length ? helpTarget({ x: this.pred.x, y: this.pred.y, z: this.pred.z, yaw: cmd.yaw }, this.fallen, this.world) : 0;
    return cmd;
  }

  // How the game is running, for the server's log: frame rate, waits for news, time others stood still.
  newStat() { this.stat = { at: performance.now(), frames: 0, slow: 0, worst: 0, gap: 0, gaps: 0, still: 0, fix: 0 }; }
  report(late) {
    const s = this.stat, secs = (performance.now() - s.at) / 1000;
    this.newStat();
    if (secs < 5 || document.hidden) return;
    this.net.send({ t: 'stat', fps: s.frames / secs, slow: s.slow, worst: s.worst, gap: s.gap, gaps: s.gaps, still: s.still, fix: s.fix, late, ...this.r.shape() });
  }

  setRoster(list, me) {
    this.me = me;
    this.roster = new Map(list.map((p) => [p.id, p]));
  }

  // Another map: the collision world for it (the renderer is given the same one).
  setWorld(world) { this.world = world; this.walls = null; this.doors = null; }

  // Fresh round: pieces back to whole, then whatever the server says is broken or damaged.
  init(msg) {
    this.mode = msg.mode || 'siege';
    // (What the last battle said of its round is no news of this one: left to stand, a battle left while it raged
    // would cut the next one's ribbons before its first word came.)
    this.g = null; this.lastCount = null; this.r.prepLeft = null;
    this.evQ = []; this.lastTm = null; this.hpHold = null;
    this.cqv = msg.cq || null; this.tickets0 = msg.tickets0 || 0; this.cqWarned = {}; this.cqLead = undefined;
    this.endCamOff();
    this.hud.cqLast = null; // (so a battle joined under way doesn't show its tickets 'dropping' from the last one's)
    // A Conquest battle just mustering: the view glides in over the valley while everyone gets ready.
    this.introCam = this.mode === 'conquest' && msg.phase === 'prep' && this.motion !== 0 ? { t: -0.3, dur: 7.6 } : null;
    if (this.introCam) { document.body.classList.add('endcam'); this.hud.banner('Brackenford', 'Five banners, three bridges, one river.', 5200); }
    if (this.cqv) this.r.cq?.setFlags(this.cqv);
    const w = this.world;
    w.reset();
    if (this.kid) { this.kidGloves.prepare(w); this.kidGloves.reset(); }
    for (const id of msg.broken || []) { w.alive[id] = 0; w.hp[id] = 0; }
    for (const [id, hp] of msg.damaged || []) w.hp[id] = hp;
    // Barricades standing: where each section is, and what's left of the whole.
    for (const [b, hp, ...segs] of msg.bars || []) { w.placeBar(b, segs.map(barSeg)); for (const id of w.barIds(b)) if (w.alive[id]) w.hp[id] = hp; }
    this.r.pieces.syncAll(msg.work || []);
    this.r.ribbons.reset(msg.attackers, msg.phase !== 'prep');
    this.r.resetSupports();
    this.r.checkSupports(true);
    this.r.setDefenders(1 - msg.attackers);
    // Siege's stages as they stand: the outposts, then the fort (quietly: this is joining, or a new round).
    this.stage = msg.stage ?? 2; this.lastPosts = null;
    if (this.r.outposts) { this.r.outposts.setPosts(msg.posts || [], 0, msg.attackers); this.r.outposts.setStage(this.stage, true); }
    this.r.ram?.set(msg.ram, msg.attackers, true);
    // The room code picks the weather, so everyone in a room sees the same sky.
    const code = this.roomCode || '';
    let h = 0; for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    this.r.setWeather(['fair', 'fair', 'mist', 'drizzle', 'fair'][h % 5]);
    // Round one in the afternoon, round two at dusk (eased in during the swap). By the river it's late in the day:
    // gold, then sunset, then dusk, as the room code falls.
    if (this.mode === 'conquest') this.r.setTimeOfDay([0.36, 0.5, 0.64, 0.82][(h >> 3) % 4], true);
    else this.r.setTimeOfDay(msg.round === 1 ? 0.9 : 0, msg.round === 0);
    this.r.setCapture(0);
    this.r.cheer = null;
    this.pred = null; this.pending = []; this.snaps = []; this.clock = newClock();
    if (!this.active) { this.newStat(); this.snapAt = this.frameAt = 0; this.streak = 0; this.nemesis = 0; }
    this.active = true;
  }

  // (The haze it thinned isn't put back here: whatever comes next, the next battle or the title, sets its own weather,
  // and putting back the battle's would fog the title.)
  endCamOff() {
    this.endCam = null; document.body.classList.remove('endcam');
  }
  stop() { this.active = false; this.speedLines(0); setMuffle(false); setRush(0); document.body.classList.remove('ko', 'down'); this.endCamOff(); this.fallen = []; this.tp = 0; this.r.fallenMarks([]); for (const id of [...this.r.avatars.keys()]) this.r.dropAvatar(id); }

  // ---------- network in ----------
  onSnapshot(s) {
    const now = performance.now();
    const st = this.stat;
    if (this.snapAt) { const gap = now - this.snapAt; if (gap > st.gap) st.gap = gap; if (gap > 200) st.gaps++; }
    this.snapAt = now;
    onSnap(this.clock, s.tm, now);
    const players = new Map();
    for (const p of s.p) players.set(p[0], p);
    // News of others' blows, ahead of the drawing of them: the body can start drawing back at once (see poseAvatar).
    // due: when, by the clock they're drawn on, the drawing gets there.
    { const last = this.snaps[this.snaps.length - 1];
      if (last) for (const p of s.p) { const q = last.players.get(p[0]); if (q && q[8] !== p[8] && p[0] !== this.me) (this.swNews ||= new Map()).set(p[0], { n: p[8], combo: p[13] | 0, due: last.tm }); } }
    this.snaps.push({ tm: s.tm, players });
    if (this.snaps.length > 60) this.snaps.shift();
    // Your own arrows are already in the air on screen: learn the server's numbers for them first.
    for (const e of s.ev) if (e[0] === 'fire' && e[1] === this.me) this.r.fx.nameArrow(e[2]);
    if (s.pr) this.r.fx.setProjectiles(s.pr, (id) => this.r.bowOf(id));
    // Things to pick up: which are there, and any bees about.
    if (s.pk != null) this.r.pickups.set(s.pk, s.pg || 0);
    this.r.pickups.swarms(s.bz || []);
    if (s.sb) for (const [id, k, d, w, c, m, u] of s.sb) this.sb.set(id, { k, d, w, c, m, u });
    const prevG = this.g;
    this.g = s.g; this.gAt = now;
    if (s.cq) { this.cqv = s.cq; this.r.cq?.setFlags(s.cq); }
    if (prevG && prevG[0] !== s.g[0]) this.r.setDefenders(1 - s.g[1]);
    if (this.r.outposts && s.g[7]) {
      this.r.outposts.setPosts(s.g[7], s.g[8], s.g[1]);
      // (Missed the moment the fort opened? Then just show it open.)
      if (s.g[6] !== this.stage && !s.ev.some((e) => e[0] === 'stage')) { this.stage = s.g[6]; this.r.outposts.setStage(this.stage, true); }
    }
    this.r.ram?.set(s.g[10], s.g[1]);
    const mine = this.myTeam();
    this.fallen = s.p.filter((p) => (p[7] & 2049) === 2049 && p[11] === mine && p[0] !== this.me).map((p) => ({ id: p[0], x: p[1] / 100, y: p[2] / 100, z: p[3] / 100, left: p[15] / 100, help: p[16] / 100, by: p[17] }));
    this.meRow = players.get(this.me);
    const hpWas = this.self?.hp;
    this.reconcile(s.me);
    // Everyone else is drawn a moment in the past (interp.js), so what their bodies do is heard and seen then too: a
    // blow's thwack, flash and jolt come as the blade is seen to land, not a tenth of a second before the swing.
    // What I do myself, and anything that changes the world, plays at once.
    const due = this.lastTm ?? s.tm, live = !document.hidden && now - (this.frameAt || 0) < 400, pairs = new Set();
    this.lastTm = s.tm;
    for (const e of s.ev) {
      if (live && this.drawnLate(e, pairs)) {
        (this.evQ ||= []).push([due, e]);
        // (My own health waits for the blow that took it, too: the number doesn't drop before I'm seen to be hit.)
        if (e[0] === 'hit' && e[2] === this.me && hpWas != null && !this.hpHold) this.hpHold = { hp: hpWas, due };
      } else this.event(e);
    }
  }

  // Is this something another creature's body did, to be shown when the drawing of it gets there?
  // pairs: the blows held back in this batch, so a guard broken or a creature felled by one comes with it.
  drawnLate(e, pairs) {
    const me = this.me, melee = (id) => id && id !== me && SPECIES[this.speciesOf(id)]?.weapon.kind === 'melee';
    switch (e[0]) {
      case 'sw': case 'crash': case 'dj': case 'thr': case 'grab': return e[1] !== me;
      case 'kick': if (e[1] === me) return false; pairs.add(e[1] + '>' + e[2]); return true;
      case 'hit': { // (arrows, sticks and thrown things are in the air in real time; a blade or a boot isn't)
        const [, att, tgt, , , , , , kicked] = e;
        if (!att || att === me || kicked === 2 || !(kicked === 1 || melee(att))) return false;
        pairs.add(att + '>' + tgt); return true;
      }
      case 'gb': case 'cut': return pairs.has(e[2] + '>' + e[1]);
      case 'down': case 'die': return pairs.has(e[2] + '>' + e[1]);
      case 'up': return e[1] !== me && e[2] !== me;
    }
    return false;
  }
  // Play what was held back, once the drawing has reached it.
  playDrawn() {
    const q = this.evQ, pt = this.clock.pt ?? Infinity;
    if (this.hpHold && (this.hpHold.due <= pt || !q || !q.length)) this.hpHold = null;
    if (!q || !q.length) return;
    while (q.length && q[0][0] <= pt) this.event(q.shift()[1]);
  }

  reconcile(me) {
    if (!me) return;
    this.self = me;
    if (!me.alive) {
      if (this.pred) { this.deathAt = { x: this.pred.x, y: this.pred.y, z: this.pred.z, yaw: this.yaw }; this.setDown(false); setMuffle(true); document.body.classList.add('ko'); }
      this.pred = null; this.pending = [];
      return;
    }
    if (!this.pred || me.spawnN !== this.spawnN) {
      this.spawnN = me.spawnN;
      this.pred = newPlayerState(me.species, me.x, me.y, me.z, 0);
      for (const k of PREDICTED) this.pred[k] = me[k];
      this.pending = []; this.tp = 0; this.setDown(!!me.down);
      // Face the fort (attackers) or the yard (defenders) on spawn; in Conquest, the middle of the field.
      const atk = this.g && this.myTeam() === this.g[1];
      const o = this.world.map.objective;
      this.yaw = this.mode === 'conquest' ? Math.atan2(me.x, me.z) : atk ? (this.stage === 2 && o ? Math.atan2(me.x - o.x, me.z - o.z) : 0) : Math.PI; this.pitch = 0;
      this.prev = { x: me.x, y: me.y, z: me.z };
      this.smooth = { x: 0, y: 0, z: 0 };
      this.deathAt = null; this.deathLook = null;
      if (!me.down) setMuffle(false); document.body.classList.remove('ko');
      this.hud.fadeIn();
      this.r.setViewmodel(me.species, this.myTeam());
      this.hud.spawned(me.species, this.myTeam(), this.g?.[2] === 'prep');
      // Come back at a banner: a swirl of leaves where you appear, and a bright note.
      if (this.mode === 'conquest') {
        const f = this.world.map.flags.find((q) => Math.hypot(q.x - me.x, q.z - me.z) < q.r + 3);
        if (f) { this.r.fx.leafBurst(me.x, me.y + 1.2, me.z, 18); play('ribbon', null, 0.5, 1.2); }
      }
      // The first Conquest battle on this device: a word on how it works.
      // (Joining a battle already under way, there's no opening title to wait for.)
      if (this.mode === 'conquest' && this.g?.[2] === 'live') this.cqTip(1500);
      play('spawn', null, 0.7);
      return;
    }
    const p = this.pred;
    const bx = p.x, by = p.y, bz = p.z;
    for (const k of PREDICTED) p[k] = me[k];
    this.setDown(!!me.down);
    this.pending = this.pending.filter((c) => c[0] > me.ack);
    for (const c of this.pending) stepPlayer(p, this.cmd(c), this.world, SIM_DT);
    const ex = bx - p.x, ey = by - p.y, ez = bz - p.z;
    if (Math.hypot(ex, ey, ez) > 0.3) this.stat.fix++;
    // The step being drawn runs from prev to here, so both ends move by the correction; smooth then bleeds
    // the whole of it away. (Moving only this end made the view twitch and twitch back.)
    if (this.prev) { this.prev.x -= ex; this.prev.y -= ey; this.prev.z -= ez; }
    if (Math.hypot(ex, ey, ez) > 2.5) this.smooth = { x: 0, y: 0, z: 0 };
    else { this.smooth.x += ex; this.smooth.y += ey; this.smooth.z += ez; }
  }

  // On the ground, or back up.
  setDown(on) {
    if (!!this.isDown === on) return;
    this.isDown = on; this.r.selfDown = on;
    document.body.classList.toggle('down', on);
    setMuffle(on);
    if (!on) this.dip = { x: 0, v: 0 };
  }

  // Hand-inked speed lines round the edge of the view while dashing or charging.
  speedLines(on) {
    const el = this.slEl || (this.slEl = document.getElementById('speedlines'));
    if (!el) return;
    if (on && !this.slDrawn) {
      this.slDrawn = true;
      el.width = 960; el.height = 540;
      const x = el.getContext('2d');
      x.strokeStyle = 'rgba(42,29,21,0.55)'; x.lineCap = 'round';
      for (let i = 0; i < 70; i++) {
        // From an inner ellipse (clear middle) out past the screen edge.
        const a = Math.random() * Math.PI * 2, r0 = 0.62 + Math.random() * 0.15, r1 = r0 + 0.25 + Math.random() * 0.4;
        x.lineWidth = 1.2 + Math.random() * 2.6;
        x.beginPath(); x.moveTo(480 + Math.cos(a) * r0 * 480, 270 + Math.sin(a) * r0 * 270); x.lineTo(480 + Math.cos(a) * r1 * 480, 270 + Math.sin(a) * r1 * 270); x.stroke();
      }
    }
    el.style.opacity = on ? '1' : '0';
  }

  // My blow landed on something solid: freeze the weapon a beat and jolt the view.
  feelImpact(stop, shake) {
    if (!this.pred || SPECIES[this.pred.species].weapon.kind !== 'melee') return;
    this.r.viewmodel.hitStop(this.r.t, stop); this.r.fx.shake(0.75 * Math.sqrt(shake)); this.kickBy(0.01, 0, -1.5); this.input.rumble(0.35, 0.5, 70);
  }

  // The blow of mine that puts one on the ground: the longest beat of all, a ring round the marker, and the valley
  // goes quiet round it for a moment.
  felled() {
    this.hud.hitmarker(null, false, 2);
    if (this.pred && SPECIES[this.pred.species].weapon.kind === 'melee') this.r.viewmodel.hitStop(this.r.t, 0.15);
    this.r.fx.shakeTo(0.62); this.kickBy(0, 0, -3); hush(0.45);
  }

  // Blows on their way to me (renderer.threats, filled as the others were drawn). The swinger's own voice as it starts,
  // so one from behind is heard coming; and a pale arc on the ring for one I can't see, which turns red if it lands.
  tellThreats() {
    const T = this.r.threats;
    if (!T.length) return;
    const p = this.pred, cam = this.r.camera;
    if (p && !p.down) {
      const half = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) * 0.8;
      for (const a of T) {
        const g = a.group.position;
        if (a.threatNew) { a.threatNew = false; a.toldAt = this.r.t; voice(a.sp, 'attack', [g.x, g.y + 1, g.z], a.id, 1.1); }
        const rel = Math.atan2(g.x - p.x, g.z - p.z) - (this.yaw + Math.PI);
        if (Math.abs(Math.atan2(Math.sin(rel), Math.cos(rel))) > half) this.hud.arc(a.id, rel, 'warn', 160, [g.x, g.y, g.z]);
      }
    }
    T.length = 0;
  }

  // A cheer (C, D-pad down, the Cheer button): nothing but show. Mine is seen and heard here at once; everyone else's
  // comes with the server's news. Knocked down, the same button calls for help; knocked out, it does nothing.
  cheer() {
    const now = performance.now();
    if (!this.active || !this.pred || this.introCam || now - (this.cheeredAt || 0) < CHEER.gap * 1000) return;
    this.cheeredAt = now;
    this.net.send({ t: 'cheer' });
    this.hud.coach.did('cheer');
    this.cheerFeel(this.me, this.pred.down ? 1 : 0);
  }
  // to: the one this cheer thanks, for getting them back on their feet.
  cheerFeel(id, down, to = 0) {
    const mine = id === this.me, sp = this.speciesOf(id), pos = mine && !down ? null : this.posOf(id);
    if (!mine && !pos) return;
    if (down) {
      // A call for help: a yelp, and the mark over them flares for their friends to see.
      voice(sp, 'hurt', mine ? null : pos, id, 1.15);
      this.r.callMark(id);
      if (mine) { this.input.rumble(0.2, 0.3, 80); this.hud.called(); }
      return;
    }
    voice(sp, 'cry', pos, id);
    if (mine) { this.cheerUntil = this.r.t + 1.25; this.kickBy(-0.02, 0, -1.5); this.input.rumble(0.25, 0.35, 90); return; }
    const a = this.r.avatars.get(id);
    if (a) { a.cheerAt = this.r.t; this.r.fx.starBurst(pos[0], pos[1] + (a.c.height || 1.6) - 0.5, pos[2], 3, false, 1.6); }
    if (to) {
      this.r.fx.word('thanks', pos[0], pos[1] + (a?.c.height || 1.6) - 0.3, pos[2], 0.75);
      if (to === this.me && !this.roster.get(id)?.bot) this.hud.toast(`${this.nameOf(id)} says thanks`);
    }
  }
  // Two paws meeting between two cheering friends: stars, a clap, and a word over it.
  highFive(a, b) {
    const pa = this.posOf(a), pb = this.posOf(b);
    if (!pa || !pb) return;
    const mine = a === this.me || b === this.me, fx = this.r.fx;
    const x = (pa[0] + pb[0]) / 2, z = (pa[2] + pb[2]) / 2, y = Math.max(pa[1], pb[1]) + 0.75, at = mine ? null : [x, y, z];
    for (const id of [a, b]) { const av = this.r.avatars.get(id); if (av) av.cheerAt = this.r.t; }
    fx.starBurst(x, y, z, 9, true, 3.2); fx.flash(x, y, z, 0.7, 0, 0.12);
    fx.word('five', x, y + 0.45, z, 0.85);
    play('knock', at, 0.8, 1.9); play('ting', at, 0.5, 1.5);
    if (mine) { this.cheerUntil = Math.max(this.cheerUntil || 0, this.r.t + 0.9); this.kickBy(-0.012, 0, 1.5); this.input.rumble(0.5, 0.6, 90); this.hud.toast(`High five, ${this.nameOf(a === this.me ? b : a)}!`, 1500); }
  }

  // Somebody has the golden pumpkin (picked it up, or burst it where it lay): a line in the feed for all, and bells.
  foundGold(id, x, y, z) {
    const mine = id === this.me, r = this.roster.get(id);
    this.hud.news(this.nameOf(id), r?.team, this.speciesOf(id), 'found the golden pumpkin', mine);
    this.r.fx.starBurst(x, y, z, 10, true, 4);
    play('ready', mine ? null : [x, y, z], 0.9); play('jingle', mine ? null : [x, y, z], 1, 0.9);
    if (mine) this.input.rumble(0.4, 0.6, 140);
  }

  // A leaping overhead blow coming down: dust, a thump and a shake for anyone close. (Called for your own
  // as you predict it, and for others from the server.)
  leapSlam(id = this.me) {
    if (id == null || (id !== this.me && !SPECIES[this.speciesOf(id)]?.weapon.leap)) return;
    const mine = id === this.me;
    if (mine && !this.pred) return;
    const av = mine ? null : this.r.avatars.get(id);
    if (!mine && !av) return;
    const x = mine ? this.pred.x : av.group.position.x, z = mine ? this.pred.z : av.group.position.z, yaw = mine ? this.yaw : av.lastYaw || 0;
    const px = x - Math.sin(yaw) * 1.3, pz = z - Math.cos(yaw) * 1.3, py = mine ? this.pred.y : av.group.position.y;
    for (let i = 0; i < 6; i++) this.r.fx.dust(px + (Math.random() - 0.5) * 0.9, py, pz + (Math.random() - 0.5) * 0.9, 0.4);
    this.r.ripple(px, pz, 0.85, 10, 0.6); this.r.life.blast(px, pz, 2.6, 0.6); // (the grass round it flattens, and springs back)
    play('thump', mine ? null : [px, py, pz], mine ? 0.8 : 0.9);
    const d = this.r.camera.position.distanceTo({ x: px, y: py, z: pz });
    if (d < 8) this.r.fx.shake(mine ? 0.5 : 0.45 * (1 - d / 8));
  }

  // A charge coming up short against a wall.
  crashFeel(x, y, z, mine) {
    play('thump', mine ? null : [x, y + 0.9, z], 1, 0.8); play('knock', mine ? null : [x, y + 0.9, z], 1, 0.7);
    for (let i = 0; i < 5; i++) this.r.fx.dust(x + (Math.random() - 0.5), y, z + (Math.random() - 0.5), 0.4);
    if (mine) { this.kickBy(0.06, (Math.random() - 0.5) * 0.06, -5); this.r.fx.shake(0.62); this.input.rumble(1, 0.5, 200); }
    else { const d = this.r.camera.position.distanceTo({ x, y, z }); if (d < 9) this.r.fx.shake(0.48 * (1 - d / 9)); }
  }

  // The whoosh of a blow: the heavy third strike is deeper and longer, the lunge a rushing thrust.
  swingSound(sp, kind, pos, vol) {
    const base = SWING_SOUND[sp] || 'swing';
    if (kind === 3) { play(sp === 'badger' ? 'heavySwing' : base, pos, vol * 1.15, 0.78); play('heavySwing', pos, vol * 0.5, 1.2); }
    else if (kind === 4) { play(base, pos, vol, 0.9); play('dash', pos, vol * 0.6, 1.1); }
    else if (kind === 5) { play(base, pos, vol, 1.18); play('dash', pos, vol * 0.4, 1.4); }
    else play(base, pos, vol, kind === 2 ? 1.08 : 1);
  }

  // A weapon swinging behind a turn: a loose spring that overshoots a touch and settles.
  settle(o, dt) {
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (let i = 0; i < n; i++) { o.vx += (-150 * o.x - 15 * o.vx) * h; o.vy += (-150 * o.y - 15 * o.vy) * h; o.x += o.vx * h; o.y += o.vy * h; }
  }

  // One stride drives everything that goes with walking: the view, the paws and the footfalls.
  strideOn(dt) {
    const p = this.pred;
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (let i = 0; i < n; i++) { this.dip.v += (-170 * this.dip.x - 17 * this.dip.v) * h; this.dip.x += this.dip.v * h; }
    this.dip.x = Math.max(-0.2, Math.min(0.06, this.dip.x));
    if (!p || p.down) { this.moving = 0; this.push = { f: 0, s: 0 }; return; }
    const sp = p.species, top = SPECIES[sp].speed, hs = Math.hypot(p.vx, p.vz), on = p.onGround && hs > 0.6 && !(p.dashT > 0);
    this.moving += ((on ? Math.min(1, 0.35 + 0.65 * (hs / top)) : 0) - this.moving) * Math.min(1, dt * 9);
    const was = this.stride;
    if (on) this.stride += (Math.PI * Math.min(hs, top * 1.6) * dt) / STEP_LEN[sp];
    if (on && Math.floor(was / Math.PI) !== Math.floor(this.stride / Math.PI)) {
      const sf = STEP_FEEL[sp] || STEP_FEEL.wolf, heard = !(p.chargeT > 0); // (a charge's sound has its own feet)
      if (heard) play(this.r.stepSound(p.x, p.y, p.z), null, 0.5 * sf[0], sf[1] * (0.95 + Math.random() * 0.1));
      this.printSide = -(this.printSide || 1); this.r.stepPrint(p.x, p.y, p.z, this.yaw, this.printSide, sp);
      if (heard && (sp === 'wolf' || sp === 'badger') && Math.random() < 0.5) play('jingle', null, 0.2, 0.92 + Math.random() * 0.16);
    }
    // Starting, stopping and strafing: what you carry is a moment behind.
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), vf = -p.vx * sy - p.vz * cy, vs = p.vx * cy - p.vz * sy, k = Math.min(1, dt * 7);
    this.vlf += (vf - this.vlf) * k; this.vls += (vs - this.vls) * k;
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const want = { f: cl((vf - this.vlf) / 4), s: cl((vs - this.vls) / 4) + cl(vs / top) * 0.3 };
    this.push.f += (want.f - this.push.f) * Math.min(1, dt * 12); this.push.s += (want.s - this.push.s) * Math.min(1, dt * 12);
  }

  kickYaw(v) { this.kickBy(0, 0, 0); this.kick.yaw = (this.kick.yaw || 0) + v; }
  kickBy(pitch, roll, fov) { const k = this.kick || (this.kick = { pitch: 0, roll: 0, fov: 0 }); k.pitch += pitch; k.roll += roll; k.fov += fov; }

  speciesOf(id) {
    const last = this.snaps[this.snaps.length - 1];
    const p = last && last.players.get(id);
    return p ? SPECIES_IDS[p[9]] : (this.roster.get(id) || {}).sp;
  }

  // Which side I'm on: as of the last news of the battle, so it changes at the same moment as everything else in it.
  myTeam() {
    const s = this.snaps && this.snaps[this.snaps.length - 1], p = s && s.players.get(this.me);
    if (p) return p[11];
    const r = this.roster.get(this.me);
    return r ? r.team : 0;
  }

  posOf(id) {
    if (id === this.me && this.pred) return [this.pred.x, this.pred.y + 1, this.pred.z];
    // (Where it's drawn, if it is: that's where a blow on it is seen to land.)
    const av = id !== this.me && this.r.avatars.get(id);
    if (av && av.group.visible && av.deadAt < 0) { const g = av.group.position; return [g.x, g.y + 1, g.z]; }
    const last = this.snaps[this.snaps.length - 1];
    const p = last && last.players.get(id);
    return p ? [p[1] / 100, p[2] / 100 + 1, p[3] / 100] : null;
  }
  nameOf(id) { const r = this.roster.get(id); return r ? r.name : 'Someone'; }

  // A crossbow's bundle let go from the eye at (x, y, z), shot number n: each stick goes the way the server judged it,
  // drawn from `from` (the crossbow's nose) to where it meets a wall, the ground or someone, or drops at its range.
  spraySticks(x, y, z, yaw, pitch, n, shooter, from) {
    // (Sticks pass friends by, as on the server: only the other side's bodies stop them.)
    const w = SPECIES.beaver.weapon, ways = [], bodies = [], row = this.snaps[this.snaps.length - 1]?.players.get(shooter), side = shooter === this.me ? this.myTeam() : row ? row[11] : -1;
    for (const [id, a] of this.r.avatars) if (id !== shooter && a.group.visible && a.team !== side) bodies.push(a.group.position);
    if (shooter !== this.me && this.pred && !this.pred.down && this.myTeam() !== side) bodies.push({ x: this.pred.x, y: this.pred.y, z: this.pred.z });
    let near = null;
    for (const [oy, op] of sprayOf(n, w)) {
      const yw = yaw + oy, pt = Math.max(-1.5, Math.min(1.5, pitch + op)), cp = Math.cos(pt);
      const dx = -Math.sin(yw) * cp, dy = Math.sin(pt), dz = -Math.cos(yw) * cp;
      const hit = this.world.raycast(x, y, z, dx, dy, dz, w.range, { arrow: true });
      let t = hit ? hit.t : w.range, end = hit ? (hit.kind === 'terrain' ? 'ground' : 'wall') : 'none', piece = hit && hit.kind === 'piece' ? hit.id : -1;
      for (const b of bodies) { const tt = rayCyl(x, y, z, dx, dy, dz, b.x, b.z, 0.46, b.y, b.y + 1.65); if (tt !== null && tt < t) { t = tt; end = 'body'; piece = -1; } }
      const ex = x + dx * t, ey = y + dy * t, ez = z + dz * t, lx = ex - from.x, ly = ey - from.y, lz = ez - from.z, l = Math.hypot(lx, ly, lz) || 1;
      ways.push({ dx: lx / l, dy: ly / l, dz: lz / l, t: l, end, piece });
      if (end === 'wall' && (!near || t < near[3])) near = [ex, ey, ez, t];
    }
    // Someone else's sticks going past close by: they whiz.
    if (shooter !== this.me && this.pred && !this.pred.down) {
      const hx = this.pred.x, hy = this.pred.y + EYE_H, hz = this.pred.z;
      let best = null;
      for (const wy of ways) {
        const t = Math.max(0, Math.min(wy.t, (hx - from.x) * wy.dx + (hy - from.y) * wy.dy + (hz - from.z) * wy.dz));
        const px = from.x + wy.dx * t, py = from.y + wy.dy * t, pz = from.z + wy.dz * t, d = Math.hypot(px - hx, py - hy, pz - hz);
        if (d < 1.4 && d > 0.35 && (!best || d < best[3])) best = [px, py, pz, d, t];
      }
      if (best) setTimeout(() => play('whiz', best.slice(0, 3), 0.7, 1.25), (best[4] / 66) * 1000);
    }
    this.r.fx.spray(from.x, from.y, from.z, ways);
    if (shooter !== this.me) this.r.fx.puff(from.x, from.y, from.z, { size: 0.22, grow: 1.6, life: 0.35, vy: 0.2 }); // (my own would fill the view)
    else this.r.fx.splinters(from.x + (from.x - x) * 1.5, from.y + (from.y - y) * 0.5, from.z + (from.z - z) * 1.5, '#8a6038', 3, 1.5, 0.04); // bark flying off the bundle
    if (near) setTimeout(() => play('sticksIn', near.slice(0, 3), 0.8), (near[3] / 66) * 1000);
  }
  // The crossbow's loose: a deep twang, the stock's clack, and the bundle spraying out.
  xbowSound(pos) { play('xbow', pos, 1); }

  event(e) {
    const fx = this.r.fx;
    const me = this.me;
    switch (e[0]) {
      case 'sw': if (e[2] === 4) this.leapSlam(e[1] === me ? null : e[1]); if (e[1] !== me) { const sp = this.speciesOf(e[1]), pos = this.posOf(e[1]); if (pos) this.r.life.swing(pos[0], pos[2], this.r.avatars.get(e[1])?.lastYaw ?? 0); this.swingSound(sp, e[2] || 1, pos, 0.8); if (!(this.r.avatars.get(e[1])?.toldAt > this.r.t - 0.9) && Math.random() < (e[2] >= 3 ? 0.7 : 0.3)) voice(sp, 'attack', pos, e[1]); } break;
      case 'fire': if (e[1] !== me) play('twang', this.posOf(e[1])); break;
      case 'shot': { // a beaver's crossbow (my own was drawn as I pulled the trigger)
        if (e[1] === me) break;
        const x = e[2] / 100, y = e[3] / 100, z = e[4] / 100, yaw = e[5] / 1000, pitch = e[6] / 1000;
        const cp = Math.cos(pitch), fx2 = -Math.sin(yaw) * cp, fz2 = -Math.cos(yaw) * cp;
        this.spraySticks(x, y, z, yaw, pitch, e[7], e[1], { x: x + fx2 * 0.55, y: y - 0.32 + Math.sin(pitch) * 0.55, z: z + fz2 * 0.55 });
        this.xbowSound([x, y, z]);
        break;
      }
      case 'nobar': // mine had no room after all (bodies in the way that couldn't be moved): the skill came back
        if (e[1] === me && performance.now() - (this.noRoomAt || 0) > 1500) { this.noRoomAt = performance.now(); this.hud.toast('No room for a barricade there'); play('knock', null, 0.35, 0.7); }
        break;
      case 'bar': { // a barricade going up
        const [, b, owner, ...segs] = e, S = segs.map(barSeg);
        this.world.placeBar(b, S);
        (this.barOwner ||= new Map()).set(b, owner);
        this.world.barIds(b).forEach((id, k) => this.r.pieces.rise(id, Math.abs(k - (BAR.segs - 1) / 2) * 0.05));
        let mid = null;
        for (const s of S) if (s) { mid = mid || s; fx.puff(s.x, s.y + 0.15, s.z, { size: 0.55, grow: 1.7, life: 0.75, vy: 0.3 }); fx.splinters(s.x, s.y + 0.6, s.z, '#7a5232', 2, 2.5, 0.12); }
        if (S[(BAR.segs - 1) / 2]) mid = S[(BAR.segs - 1) / 2];
        if (mid) play('barricade', [mid.x, mid.y + 0.8, mid.z], 1.1);
        if (owner === me) { this.input.rumble(0.3, 0.45, 120); fx.shake(0.26); }
        break;
      }
      case 'hit': {
        const [, att, tgt, dmg, blocked, head, heavy, worn, kicked, rip] = e; // (a kick has its own sound and look, below)
        const pos = this.posOf(tgt);
        // A bee sting is a prick, not a blow: a spark and a yelp, and a nip at my own view.
        if (kicked === 2) {
          if (pos && tgt !== me) { fx.starBurst(pos[0], pos[1] + 0.5, pos[2], 1, true, 1.6); if (Math.random() < 0.3) voice(this.speciesOf(tgt), 'hurt', pos, tgt); }
          if (att === me && tgt !== me) { this.hud.hitmarker(false, false); this.r.showHealth(tgt); }
          if (tgt === me) { this.kickBy(0.012, (Math.random() - 0.5) * 0.03, 0.6); this.input.rumble(0.3, 0.3, 60); this.hud.hurt(dmg, null, this); if (Math.random() < 0.5) play('hurt', null, 0.5, 1.3); this.hud.stung(); }
          break;
        }
        const hard = !!heavy || dmg > 40; // a blow that counts: the third of a combo, a lunge, a backstab, a full draw
        if (att !== me && !kicked) this.r.holdAvatar(att, blocked === 2 ? 0.16 : blocked ? 0.07 : hard ? 0.1 : 0.05);
        if (blocked) {
          const perfect = blocked === 2; // a guard raised just as the blow came in (PERFECT in shared/species.js)
          this.r.guardAvatar(tgt);
          // A perfect block rings: the sword clash, pitched right up, whatever the guard is made of.
          if (perfect) play('clang', pos, 1.15, 1.6);
          else play(GUARD_SOUND[this.speciesOf(tgt)] || 'clang', pos, 1, (worn || 0) > 45 ? 0.84 : null);
          if ((worn || 0) > 45) play('knockHeavy', pos, 0.45);
          if (this.speciesOf(att) === 'fox' && !kicked) play('thunk', pos, 0.9);
          if (tgt === me && this.pred) {
            // I parried: sparks right in front of me.
            const c = this.r.camera.position, f = { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
            fx.starBurst(c.x + f.x * 0.9, c.y - 0.25, c.z + f.z * 0.9, perfect ? 12 : 6, true, perfect ? 4 : 2.5);
            // (A perfect one hardly moves me: it's whoever swung that reels.)
            const w = perfect ? 0.4 : Math.min(1.6, 0.6 + (worn || 0) / 60);
            this.kickBy(0.015 * w, (Math.random() - 0.5) * 0.02 * w, -1 * w); this.input.rumble(perfect ? 0.9 : 0.5, perfect ? 0.5 : 0.2, perfect ? 140 : 90);
            this.r.viewmodel.jolt(this.r.t);
            if (perfect) {
              // The word for it hangs between us, a little above where I'm looking.
              const ap = this.posOf(att); let wx = c.x + f.x * 1.8, wz = c.z + f.z * 1.8;
              if (ap) { const dx = ap[0] - c.x, dz = ap[2] - c.z, d = Math.hypot(dx, dz) || 1, k = Math.min(d, 2) / d; wx = c.x + dx * k; wz = c.z + dz * k; }
              fx.word('perfect', wx, c.y + 0.3, wz, 0.8);
              this.hud.guardPerfect(true);
            } else this.hud.guardHit();
          } else if (pos) { const ap = this.posOf(att), d = ap ? Math.hypot(ap[0] - pos[0], ap[2] - pos[2]) || 1 : 1; fx.flash(pos[0] + (ap ? ((ap[0] - pos[0]) / d) * 0.55 : 0), pos[1] + 0.2, pos[2] + (ap ? ((ap[2] - pos[2]) / d) * 0.55 : 0), 1.2, 1); fx.word(perfect ? 'perfect' : 'clang', pos[0], pos[1] + 0.6, pos[2], perfect ? 0.85 : 0.7); fx.starBurst(pos[0], pos[1] + 0.3, pos[2], perfect ? 10 : 5, true, perfect ? 4.5 : 3.5); }
        }
        else {
          // How it looks goes by how hard it was. A light blow: a small spark, a short flinch, its sound. A hard one: the
          // big burst, the word, and whoever took it thrown right back and held there a beat.
          const ap = this.posOf(att);
          let dx = 0, dz = 0;
          if (pos && ap) { const d = Math.hypot(pos[0] - ap[0], pos[2] - ap[2]) || 1; dx = (pos[0] - ap[0]) / d; dz = (pos[2] - ap[2]) / d; }
          if (pos && tgt !== me) fx.flash(pos[0] - dx * 0.4, pos[1] + 0.25, pos[2] - dz * 0.4, hard ? 1.75 : 0.9, 0, hard ? 0.13 : 0.09);
          if (pos) {
            fx.puff(pos[0], pos[1], pos[2], { size: hard ? 0.45 : 0.28, grow: 0.9, life: 0.5 }); fx.starBurst(pos[0], pos[1] + 0.4, pos[2], hard ? 7 : 2);
            // The word goes beside them (one side, then the other), clear of their face and the bar over their head.
            if (!kicked && hard && tgt !== me && (att === me || Math.random() < 0.35)) {
              const sd = (this.wordSide = -(this.wordSide || 1)), near = att === me ? 0.7 : 0;
              fx.word('thwack', pos[0] + Math.cos(this.yaw) * near * sd, pos[1] + (near ? 0.4 : 0.7), pos[2] - Math.sin(this.yaw) * near * sd, 0.7);
            }
          }
          if (!kicked) { play(heavy ? 'hitHeavy' : HIT_SOUND[this.speciesOf(att)] || 'hit', pos, hard ? 1 : 0.85); if (ARMOURED.has(this.speciesOf(tgt))) play('jingle', pos, 1.2, 0.85); }
          this.r.hurtAvatar(tgt, ap, hard ? 1.35 : 0.7, kicked ? 0 : hard ? 0.09 : 0.035);
          if (this.speciesOf(att) === 'fox' && !kicked) this.r.arrowInto(tgt, ap);
          if (this.speciesOf(att) === 'beaver') for (let i = dmg > 40 ? 3 : dmg > 15 ? 2 : 1; i > 0; i--) this.r.arrowInto(tgt, ap, true);
          if (pos) fx.fur(pos[0], pos[1] + 0.2, pos[2], (LOOKS[this.speciesOf(tgt)] || LOOKS.wolf).fur, hard ? 6 : 2, dx, dz);
          if (tgt !== me && Math.random() < (hard ? 0.9 : 0.6)) voice(this.speciesOf(tgt), 'hurt', pos, tgt);
        }
        // A riposte that lands: a word for it, and a bright ring to the blow.
        // (Harder, and brighter, when it answers a perfect block.)
        if (rip && !blocked && pos) { fx.word('riposte', pos[0], pos[1] + 0.8, pos[2], rip === 2 ? 0.95 : 0.75); play('guardUp', pos, rip === 2 ? 1 : 0.8, rip === 2 ? 2.2 : 1.9); if (rip === 2) fx.starBurst(pos[0], pos[1] + 0.5, pos[2], 6, true, 4); }
        if (att === me && tgt !== me) {
          // My blow met a guard: a jolt back up the arm (and no combo after it).
          // Met a perfect block, it throws me right off balance.
          if (blocked && !kicked && SPECIES[this.speciesOf(me)]?.weapon.kind === 'melee') {
            const k = blocked === 2 ? 2 : 1;
            this.kickBy(0.02 * k, (Math.random() - 0.5) * 0.02 * k, -2 * k); this.r.viewmodel.jolt(this.r.t); this.input.rumble(k > 1 ? 0.8 : 0.35, k > 1 ? 0.5 : 0.2, k > 1 ? 200 : 80);
            if (k > 1) { fx.shake(0.46); this.hud.guardPerfect(false); }
          }
          this.hud.hitmarker(!!head, !!blocked, hard && !blocked ? 1 : 0); play(head ? 'headshot' : 'hitmark', null, hard ? 0.9 : 0.7, head ? null : hard ? 0.88 : 1.06);
          this.r.showHealth(tgt);
          if (!blocked) this.input.rumble(hard ? 0.45 : 0.2, hard ? 0.8 : 0.5, hard ? 130 : 55);
          if (!blocked && SPECIES[this.pred?.species || 'wolf'].weapon.kind === 'melee') { this.r.viewmodel.hitStop(this.r.t, hard ? 0.12 : 0.055); this.kickBy(0, 0, hard ? -5.2 : -2.6); fx.shake(hard ? 0.58 : 0.34); }
        }
        if (tgt === me && !blocked) {
          const from = att ? this.posOf(att) : null;
          let side = 0;
          if (from && this.pred) {
            const ang = Math.atan2(from[0] - this.pred.x, from[2] - this.pred.z);
            side = Math.sin(ang - (this.yaw + Math.PI));
            this.hud.arc(att, ang - (this.yaw + Math.PI), 'hit', 900 + Math.min(500, dmg * 8), from);
          }
          this.kickBy(0.035 + Math.min(0.05, dmg / 1500), side * 0.04, 1.5);
          this.r.viewmodel.flinch(this.r.t, 0.5 + Math.min(0.9, dmg / 50), side); this.dip.v -= Math.min(0.9, 0.25 + dmg / 70);
          this.input.rumble(0.7, 0.3, 140);
          this.hud.hurt(dmg, from, this); play('hurt', null, 0.9); fx.shake(Math.min(0.62, 0.32 + dmg / 160));
        }
        break;
      }
      case 'ch': { // a cheer, or a call for help from the ground (mine was shown as I pressed it)
        const [, id, down, wait, to] = e;
        if (id === me) break;
        if (wait) setTimeout(() => { if (this.active) this.cheerFeel(id, down, to); }, wait); else this.cheerFeel(id, down, to);
        break;
      }
      case 'hi': { // two of a side cheering side by side: a high five
        const [, a, b, wait] = e;
        setTimeout(() => { if (this.active) this.highFive(a, b); }, wait || 0);
        break;
      }
      case 'grab': { // someone took something up off the ground (shared/pickups.js)
        const [, id, i, gold] = e, p = this.world.map.pickups[i];
        if (!p) break;
        play('rustleBreak', id === me ? null : [p.x, p.y + 0.3, p.z], id === me ? 0.55 : 0.4, 1.3);
        fx.puff(p.x, p.y + 0.15, p.z, { size: 0.3, grow: 0.8, life: 0.4 });
        if (id === me) { this.input.rumble(0.2, 0.3, 60); this.hud.picked(ITEMS[p.kind].name); }
        // The golden pumpkin, found: everyone hears of it.
        if (gold) this.foundGold(id, p.x, p.y + 0.4, p.z);
        break;
      }
      case 'thr': { // ...and threw it
        const [, id] = e, pos = this.posOf(id);
        play('swingLight', id === me ? null : pos, 0.9, 0.85);
        if (id === me) { this.kickBy(-0.012, 0, 1.2); this.input.rumble(0.3, 0.2, 70); }
        break;
      }
      case 'splat': { // ...and it hit someone, or came down somewhere
        const [, item, x0, y0, z0, hitId, off, by] = e, x = x0 / 100, y = y0 / 100, z = z0 / 100, at = [x, y, z], kind = ITEM_IDS[item];
        if (kind === 'pumpkin' || kind === 'gold') {
          const gold = kind === 'gold', it = ITEMS[kind];
          play('thump', at, 1, 1.15); play('plop', at, 0.9, 0.8);
          fx.splinters(x, y, z, gold ? '#f6cf3a' : '#e8862e', gold ? 12 : 7, 3.6, 0.16); fx.splinters(x, y, z, gold ? '#fff6c8' : '#f4c27a', gold ? 8 : 4, 2.6, 0.1);
          fx.puff(x, y, z, { size: 0.5, grow: 1.4, life: 0.5 });
          // A golden one goes off like a little firework: stars, a shower of leaves, bells.
          if (gold) {
            fx.starBurst(x, y + 0.2, z, 14, true, 5); fx.leafBurst(x, y + 0.3, z, 26); fx.word('gold', x, y + 0.9, z, 1, true);
            for (let k = 0; k < 4; k++) setTimeout(() => { if (this.active) play('jingle', at, 1, 0.8 + k * 0.14); }, k * 90);
          } else fx.word('thud', x, y + 0.7, z, 0.8);
          // Landed on someone still standing: they wear it for a moment, and see out through its face (ITEMS.pumpkin.hat).
          if (hitId && off) {
            this.r.wear(hitId, it.hat, gold);
            if (hitId === me) { this.hud.pumpkined(it.blind); setTimeout(() => { if (this.active) { play('plop', null, 0.7, 1.25); play('strawHit', null, 0.5); } }, it.blind * 1000); }
          }
          // Burst where it lay, by a shot of mine or my keg (GOURD in shared/pickups.js): I feel it land.
          if (!hitId && by === me) { this.hud.hitmarker(false, false); play('hitmark', null, 0.7, 0.8); this.input.rumble(0.25, 0.35, 90); if (gold) this.foundGold(me, x, y, z); }
          else if (!hitId && by && gold) this.foundGold(by, x, y, z);
        } else if (kind === 'fish') {
          play('plop', at, 1, 1.5); play('hit', at, 0.6, 1.4);
          fx.starBurst(x, y, z, 4, true, 2.6);
          // Full in the face of someone standing: a slap. Into the water: it swims off, with a flick or two on the way.
          if (hitId) fx.word(off ? 'slap' : 'splosh', x, y + 0.7, z, 0.7, true);
          else if (this.world.water && y <= this.world.water.level + 0.06) {
            const a = Math.random() * 6.283;
            for (let k = 1; k <= 3; k++) setTimeout(() => { if (!this.active) return; const fxx = x + Math.cos(a) * k * 1.3, fzz = z + Math.sin(a) * k * 1.3; this.splash(fxx, fzz, 0.5 - k * 0.1); play('plop', [fxx, y, fzz], 0.6 - k * 0.12, 1.5 + k * 0.15); }, 320 * k + 80);
          }
        } else if (kind === 'hive') {
          play('crack', at, 0.8, 1.3); play('strawHit', at, 0.9);
          fx.splinters(x, y, z, '#e3b656', 8, 3.2, 0.14); fx.puff(x, y, z, { size: 0.5, grow: 1.2, life: 0.5 });
          // Knocked off its stump by a shot (HIVE in shared/pickups.js): whoever did it feels it land.
          if (off && by === me) { this.hud.hitmarker(false, false); play('hitmark', null, 0.7, 0.8); this.input.rumble(0.25, 0.35, 90); }
        } else {
          play('thunk', at, 0.8, 1.5);
          fx.splinters(x, y, z, '#8a5a30', 3, 2.4, 0.08); fx.puff(x, y, z, { size: 0.2, grow: 0.6, life: 0.3 });
        }
        if (hitId === me) fx.shake(kind === 'pumpkin' ? 0.42 : 0.26);
        break;
      }
      case 'kick': { // an archer's kick landing (or not)
        const [, id, tgt] = e, pos = this.posOf(id);
        if (!tgt) break;
        const at = this.posOf(tgt);
        play('kickHit', tgt === me || id === me ? null : at, 1);
        if (at) { fx.starBurst(at[0], at[1] - 0.1, at[2], 4, true, 3); fx.word('thud', at[0], at[1] + 0.6, at[2], 0.7); for (let i = 0; i < 3; i++) fx.dust(at[0] + (Math.random() - 0.5) * 0.6, at[1] - 1, at[2] + (Math.random() - 0.5) * 0.6, 0.3); }
        this.r.hurtAvatar(tgt, pos, 1.25, id === me ? 0.06 : 0.03);
        if (id === me) { this.hud.hitmarker(false, true); this.kickBy(-0.012, 0, -2); fx.shake(0.4); this.input.rumble(0.4, 0.5, 90); }
        if (tgt === me && this.pred) {
          if (pos) { const ang = Math.atan2(pos[0] - this.pred.x, pos[2] - this.pred.z); this.hud.arc(id, ang - (this.yaw + Math.PI), 'hit', 1000, pos); }
          this.kickBy(0.06, (Math.random() - 0.5) * 0.05, 4); fx.shake(0.55); this.input.rumble(0.7, 0.4, 160);
        }
        break;
      }
      case 'crash': if (e[1] !== me) this.crashFeel(e[2] / 100, e[3] / 100 - 0.9, e[4] / 100, false); break;
      case 'gb': { // a guard worn right down, or (e[3]) smashed through by a blow drawn well back
        const pos = this.posOf(e[1]), smashed = !!e[3];
        play('guardBreak', e[1] === me ? null : pos, e[1] === me ? 0.9 : 1, smashed ? 0.8 : null);
        if (e[1] === me) { this.hud.guardBroke(smashed); this.kickBy(0.04, 0.03, 3); fx.shake(smashed ? 0.62 : 0.5); this.input.rumble(0.9, 0.4, 220); }
        else if (pos) {
          fx.word(smashed ? 'smash' : 'krak', pos[0], pos[1] + 0.7, pos[2], smashed ? 0.8 : 0.6); fx.starBurst(pos[0], pos[1] + 0.2, pos[2], smashed ? 11 : 7, true, 4);
          if (e[2] === me) { this.hud.echo(smashed ? `You smashed through ${this.nameOf(e[1])}'s block` : `You broke ${this.nameOf(e[1])}'s block`); if (smashed) this.hud.coach.did('smash'); }
        }
        break;
      }
      case 'cut': { // a blow that landed first knocked away a wind-up, a draw-back or a bow's draw (REEL)
        const [, victim, by] = e, pos = this.posOf(victim);
        if (victim === me) {
          // Mine: the weapon is knocked right aside with a clatter, and the first few times, a word on what happened.
          this.r.viewmodel.flinch(this.r.t, 1.7, (this.cutSide = -(this.cutSide || 1)));
          play('knock', null, 0.8, 1.5); play('ting', null, 0.45, 0.8);
          this.input.rumble(0.6, 0.35, 120);
          if (performance.now() - (this.cutToldAt || 0) > 12000) { this.cutToldAt = performance.now(); this.hud.cutShort(SPECIES[this.speciesOf(me)] || {}); }
        } else {
          this.r.cutAvatar(victim);
          if (pos) {
            play('knock', pos, 0.7, 1.5); play('ting', pos, 0.4, 0.8);
            if (by === me || Math.random() < 0.35) fx.word('stopped', pos[0], pos[1] + 0.95, pos[2], by === me ? 0.7 : 0.55);
          }
          if (by === me) this.hud.echo(`You stopped ${this.nameOf(victim)}'s blow`);
        }
        break;
      }
      case 'down': { // knocked to the ground, but not out of it
        const [, victim, killer, cause] = e;
        const x = e[4] / 100, y = e[5] / 100, z = e[6] / 100, mine = victim === me;
        if (mine && this.pred) { const av = this.r.avatar(me, this.pred.species, this.myTeam(), this.nameOf(me), true); av.group.position.set(x, y, z); av.lastYaw = this.yaw; this.tp = 0; this.kickBy(0.12, (Math.random() - 0.5) * 0.3, 6); fx.shake(0.66); this.input.rumble(1, 0.7, 300); }
        this.r.setFall(victim, killer && killer !== victim ? this.posOf(killer) : null);
        for (let i = 0; i < 4; i++) fx.dust(x + (Math.random() - 0.5) * 0.9, y, z + (Math.random() - 0.5) * 0.9, 0.35);
        this.r.life.blast(x, z, 1.2, 0.4);
        fx.word('oof', x, y + 1.4, z, 0.8);
        play('knockout', [x, y, z], 0.8); setTimeout(() => { if (this.active) play('thump', [x, y, z], 0.7); }, 330);
        voice(this.speciesOf(victim), 'die', mine ? null : [x, y, z], victim);
        this.hud.killfeed(killer ? this.nameOf(killer) : null, this.nameOf(victim), cause, this.roster.get(killer)?.team, this.roster.get(victim)?.team, mine || killer === me, killer ? this.speciesOf(killer) : null, this.speciesOf(victim), this.nearMe(x, z));
        if (mine) { this.killer = killer; this.hud.knockedDown(killer && killer !== me ? this.nameOf(killer) : null, cause, killer ? this.speciesOf(killer) : null, this.roster.get(killer)?.team); }
        this.downBy.set(victim, killer);
        if (killer === me && !mine) {
          play('takedown', null, 0.9); this.input.rumble(0.4, 0.8, 160); this.felled();
          // A run of them without going down yourself is called out at three, five, eight and twelve; getting the one
          // who last got you is payback. (Either takes the place of the plain line a new player is shown.)
          this.streak = (this.streak || 0) + 1;
          if (victim === this.nemesis) { this.nemesis = 0; this.hud.toast(`Payback on ${this.nameOf(victim)}!`, 2400); }
          else if (STREAKS[this.streak]) this.hud.toast(`${STREAKS[this.streak]} in a row!`, 2400);
          else this.hud.echo(`You knocked down ${this.nameOf(victim)}`);
        }
        if (mine) { this.streak = 0; if (killer && killer !== me && this.roster.get(killer)?.team !== this.myTeam()) this.nemesis = killer; }
        break;
      }
      case 'up': { // a friend got them back on their feet
        const [, id, helper] = e, pos = this.posOf(id);
        play('gotUp', id === me || helper === me ? null : pos, 0.9);
        if (pos) { fx.puff(pos[0], pos[1] - 0.4, pos[2], { size: 0.5, grow: 1.4, life: 0.6 }); voice(this.speciesOf(id), 'attack', id === me ? null : pos, id); }
        // (e[3]: with moments to spare. A cheer straight after says thanks: CHEER.thanksT.)
        const close = !!e[3];
        if (id === me) { this.hud.toast(`${this.nameOf(helper)} got you back up${close ? ', just in time' : ''}. ${this.hud.cheerKey()} says thanks.`, 3000); this.input.rumble(0.3, 0.5, 120); this.hud.backUp(); }
        else if (helper === me) { this.hud.toast(close ? `Just in time! You got ${this.nameOf(id)} back up` : `You got ${this.nameOf(id)} back up`, close ? 2800 : 2200); this.input.rumble(0.3, 0.4, 100); if (close) play('ready', null, 0.8); }
        break;
      }
      case 'die': {
        const [, victim, killer, cause] = e;
        const x = e[4] / 100, y = e[5] / 100, z = e[6] / 100;
        if (e[7]) { // out from the ground
          fx.puff(x, y + 0.4, z, { size: 0.7, grow: 1.6, life: 0.8 });
          play('knockout', [x, y, z], 0.5, 0.8);
          // (One line a knockout: the feed said it when they went down, unless somebody else has finished them.)
          if (killer && killer !== this.downBy.get(victim)) this.hud.killfeed(this.nameOf(killer), this.nameOf(victim), cause === 'bled' || cause === 'quit' || cause === 'swap' || cause === 'change' ? cause : 'finish', this.roster.get(killer)?.team, this.roster.get(victim)?.team, victim === me || killer === me, this.speciesOf(killer), this.speciesOf(victim), this.nearMe(x, z));
          this.downBy.delete(victim);
          if (victim === me) { if (killer) this.killer = killer; this.hud.died(killer && killer !== me ? this.nameOf(killer) : null, cause === 'swap' || cause === 'change' || cause === 'quit' || cause === 'bled' ? cause : 'finish', killer ? this.speciesOf(killer) : null, this.roster.get(killer)?.team, this.myTeam() === this.g?.[1]); }
          else if (killer === me) this.hud.echo(`${this.nameOf(victim)} is out`);
          break;
        }
        this.r.setFall(victim, killer && killer !== victim ? this.posOf(killer) : null);
        if (cause === 'river') { this.splash(x, z, 1.4); fx.word('splosh', x, y + 1.8, z, 0.9); this.r.setDrift(victim, x, z); }
        else { fx.puff(x, y + 0.6, z, { size: 0.9, grow: 2, life: 1 }); fx.word('oof', x, y + 1.6, z, 0.8); }
        play('knockout', [x, y, z], 0.8);
        voice(this.speciesOf(victim), 'die', victim === me ? null : [x, y, z], victim);
        this.hud.killfeed(killer ? this.nameOf(killer) : null, this.nameOf(victim), cause, this.roster.get(killer)?.team, this.roster.get(victim)?.team, victim === me || killer === me, killer ? this.speciesOf(killer) : null, this.speciesOf(victim), this.nearMe(x, z));
        if (victim === me) { this.killer = killer; this.hud.died(killer && killer !== me ? this.nameOf(killer) : null, cause, killer ? this.speciesOf(killer) : null, this.roster.get(killer)?.team, this.myTeam() === this.g?.[1]); }
        if (killer === me && victim !== me) { this.hud.echo(`You knocked out ${this.nameOf(victim)}`); play('takedown', null, 0.9); this.input.rumble(0.4, 0.8, 160); this.felled(); }
        break;
      }
      case 'pd': {
        const [, id, hp] = e;
        const was = this.world.hp[id] / this.world.pieces[id].hp;
        this.world.hp[id] = hp;
        // (A barricade's sections all take it together.)
        for (const s of this.world.siblings(id)) if (s !== id && this.world.alive[s]) { this.world.hp[s] = hp; this.r.pieces.refresh(s); }
        // A badly hurt timber groans, so you can hear a wall about to give.
        if (was > 0.35 && hp / this.world.pieces[id].hp <= 0.35 && KINDS[this.world.pieces[id].k].mat === 'wood') play('groan', [e[3] / 100, e[4] / 100, e[5] / 100], 0.8);
        this.r.pieces.hit(id);
        const x = e[3] / 100, y = e[4] / 100, z = e[5] / 100;
        fx.splinters(x, y, z, this.r.pieces.colorOf(id), 3, 3, 0.12);
        if (e[6] === me) this.feelImpact(0.05, 0.12);
        const mat = KINDS[this.world.pieces[id].k].mat, by = this.speciesOf(e[6]);
        play(mat === 'wood' && WALL_SOUND[by] || MAT_HIT[mat] || 'knock', [x, y, z], mat === 'wood' && by === 'badger' ? 1.1 : 1, by === 'hare' ? 1.25 : null);
        break;
      }
      case 'pb': {
        const [, ids] = e;
        const x = e[2] / 100, y = e[3] / 100, z = e[4] / 100;
        for (const id of ids) {
          if (!this.world.alive[id]) continue;
          this.world.alive[id] = 0; this.world.hp[id] = 0;
          const p = this.world.pieces[id];
          const vol = p.sx * p.sy * p.sz;
          fx.splinters(p.x, p.y + p.sy * 0.5, p.z, this.r.pieces.colorOf(id), Math.min(10, 3 + Math.ceil(vol * 2)), 4, Math.min(0.35, 0.12 + vol * 0.05));
          // A puff where it snapped (low, so it doesn't hide the piece toppling over).
          fx.puff(p.x, p.y + Math.min(p.sy * 0.4, 0.6), p.z, { size: 0.6, grow: 1.7, life: 0.9 });
          this.r.pieces.fall(id, x, z);
          this.r.pieces.refresh(id);
        }
        // (A barricade taken down to make way for its builder's next one just falls apart.)
        if (!e[6]) fx.word('krak', x, y + 0.8, z, 0.9);
        if (ids.some((id) => this.world.pieces[id].k === 'sticks')) { play('rustleBreak', [x, y, z], 0.9, 0.75); for (const id of ids) { const p = this.world.pieces[id]; fx.splinters(p.x, p.y + 0.9, p.z, '#7a5232', 4, 3, 0.2); } }
        if (ids.some((id) => this.world.pieces[id].k === 'door')) {
          const atk = this.myTeam() === this.g?.[1];
          this.hud.echo(atk ? 'The gate is down!' : `The gate is down! ${this.hud.mendKey()} rebuilds it`); play('alarm', [0, this.world.map.fort.floor + 3, this.world.map.fort.z1], atk ? 0.5 : 1);
        }
        if (e[5] === me) this.feelImpact(0.08, 0.3);
        play(MAT_BREAK[KINDS[this.world.pieces[ids[0]].k].mat] || 'crack', [x, y, z]);
        // A whole section coming down rumbles, and you feel it if you're close.
        if (ids.length >= 4) {
          play('collapse', [x, y, z], Math.min(1.3, 0.5 + ids.length * 0.06));
          const me2 = this.pred;
          if (me2) { const k = Math.max(0, 1 - Math.hypot(me2.x - x, me2.z - z) / 22) * Math.min(1, ids.length / 10); if (k > 0) { fx.shake(0.52 * Math.sqrt(k)); if (k > 0.25) this.input.rumble(k * 0.6, k * 0.3, 300); } }
        }
        fx.unstick(ids);
        this.r.checkSupports();
        break;
      }
      case 'mw': // a broken wall being raised
      case 'mh': { // a damaged one being made good
        const id = e[1], p = this.world.pieces[id];
        if (e[0] === 'mw') { if (this.world.alive[id]) break; this.r.pieces.setWork(id, e[2] / 100); }
        else { if (!this.world.alive[id]) break; this.world.hp[id] = e[2]; this.r.pieces.refresh(id); }
        // Hammering, a few blows a second whoever's doing it.
        const now = performance.now();
        if (this.pred && this.pred.build === id) break; // my own blows sound as my mallet lands (see hammerBlow)
        if (now - ((this.hammerAt ||= new Map()).get(id) || 0) > 300) {
          this.hammerAt.set(id, now);
          const y = p.y + p.sy * (e[0] === 'mw' ? 0.12 + 0.6 * (e[2] / 100) : 0.45);
          play('hammer', [p.x, y, p.z], 0.8);
          fx.splinters(p.x, y, p.z, this.r.pieces.colorOf(id), 2, 2, 0.08);
        }
        break;
      }
      case 'rb': { // back up
        const id = e[1], p = this.world.pieces[id];
        this.world.alive[id] = 1; this.world.hp[id] = e[2];
        this.r.pieces.raise(id);
        fx.puff(p.x, p.y + 0.3, p.z, { size: 0.5, grow: 1.5, life: 0.7, vy: 0.4 });
        fx.splinters(p.x, p.y + p.sy * 0.6, p.z, this.r.pieces.colorOf(id), 4, 2.5, 0.1);
        play('raised', [p.x, p.y + 1, p.z], p.k === 'door' ? 1.2 : 0.9);
        if (p.k === 'door') this.hud.echo(this.myTeam() === this.g?.[1] ? 'The gate is back up' : e[3] === me ? 'You put the gate back up' : 'The gate is back up');
        break;
      }
      case 'ab': {
        const [, id, ab] = e;
        const pos = this.posOf(id);
        if (!pos) break;
        // A call as the skill goes off: the battle cry, but a fox throws its smoke bomb with an effort's grunt.
        if (ab !== 'howl') voice(this.speciesOf(id), ab === 'smoke' || ab === 'barricade' ? 'attack' : 'cry', id === me ? null : pos, id);
        this.r.abilityAvatar(id, ab);
        if (ab === 'howl') { fx.howl(pos[0], pos[1] - 1, pos[2]); play('howl', pos); this.r.ripple(pos[0], pos[2], 0.5, 8, 1.1); }
        if (ab === 'dash' && id !== me) play('dash', pos);
        if (ab === 'charge' && id !== me) play('charge', pos);
        if (ab === 'keg') play('fuse', pos);
        break;
      }
      case 'smoke': fx.smoke(e[1] / 100, e[2] / 100, e[3] / 100); play('smoke', [e[1] / 100, e[2] / 100, e[3] / 100]); break;
      case 'boom': {
        const x = e[1] / 100, y = e[2] / 100, z = e[3] / 100;
        fx.explosion(x, y, z); play('boom', [x, y, z], 1.4);
        this.r.ripple(x, z, 1.3, 15, 1.1); this.r.life.blast(x, z, 7, 1);
        const near = this.world.map.trees.map((t) => [t, Math.hypot(t.x - x, t.z - z)]).filter(([, d]) => d < 24).sort((a, b) => a[1] - b[1]).slice(0, 3);
        near.forEach(([t], i) => { fx.birds(t.x, t.y + 3.5 * t.s, t.z, x, z, 3 + Math.floor(Math.random() * 3)); if (i === 0) play('flutter', [t.x, t.y + 4, t.z], 0.9); });
        const p = this.pred || this.deathAt;
        if (p) { const k = Math.max(0, 1 - Math.hypot(p.x - x, p.z - z) / 25); fx.shake(0.8 * Math.sqrt(k)); if (k > 0.2) this.input.rumble(k, k, 250); }
        break;
      }
      case 'stick': {
        const x = e[1] / 100, y = e[2] / 100, z = e[3] / 100, W = this.world.map.water;
        // Into the river: a little splash, and it's gone.
        if (W && y < W.level + 0.05 && groundHeight(x, z) < W.level - 0.05) { fx.puff(x, W.level + 0.1, z, { size: 0.18, grow: 1.8, life: 0.45, vy: 1.2, drag: 3 }); play('plop', [x, W.level, z], 0.5, 1.4); break; }
        fx.stickArrow(x, y, z, e[4] / 1000, e[5] / 1000, e[6] ?? -1, e[6] === -2 && this.r.ram?.alive ? this.r.ram.group : null); play('thunk', [x, y, z], 0.7); break;
      }
      case 'fizz': { const x = e[1] / 100, y = e[2] / 100, z = e[3] / 100; this.splash(x, z, 0.7); fx.puff(x, y + 0.3, z, { size: 0.5, grow: 2, life: 1.4, vy: 0.8, tex: fx.smokeTex[0] }); play('fuse', [x, y, z], 0.5, 0.6); break; }
      case 'thud': fx.puff(e[1] / 100, e[2] / 100, e[3] / 100, { size: 0.3, grow: 0.9, life: 0.5 }); play('knock', [e[1] / 100, e[2] / 100, e[3] / 100], 0.5); break;
      case 'dj': { const pos = this.posOf(e[1]); if (pos) { fx.puff(pos[0], pos[1] - 1, pos[2], { size: 0.35, grow: 1, life: 0.4, vy: -0.5 }); play('boing', pos, 0.7); } break; }
      case 'phase': if (e[1] === 'live') {
        if (this.introCam && this.introCam.skip == null) this.introCam.skip = this.introCam.t;
        stopMusic(); play('horn'); this.roar((a) => a.team === this.myTeam(), 0.5, 1.6); this.snapRibbons();
        if (this.mode === 'conquest') { this.hud.banner('Take the banners!', this.hud.novice ? 'Hold more of the five than they do. Every banner short drains your side\'s tickets.' : '', this.hud.novice ? 4200 : 2800); this.cqTip(4600); break; }
        const atk = this.myTeam() === this.g?.[1];
        if (this.stage === 1) this.hud.banner(atk ? 'Take the Lodge and the Well!' : 'Hold the Lodge and the Well!', atk ? 'Then storm the fort.' : 'Then hold the fort.');
        else this.hud.banner(atk ? 'Storm the fort!' : 'Hold the fort!', atk ? 'Take the banner in the yard.' : this.hud.novice ? `Guard the banner. ${this.hud.mendKey()} mends broken walls.` : 'Guard the banner.');
      } break;
      case 'flag': this.flagEvent(e[1], e[2], e[3]); break;
      case 'post': this.postFell(e[1]); break;
      case 'stage': this.fortOpens(); break;
      case 'ram': this.ramMade(); break;
      case 'ramhit': this.ramHit(e[1] / 100, e[2] / 100, e[3] / 100); break;
      case 'ramd': {
        const x = e[2] / 100, y = e[3] / 100, z = e[4] / 100;
        fx.splinters(x, y, z, '#8a5b34', 3, 3, 0.12);
        play('knock', [x, y, z], 0.9, 0.8);
        if (e[5] === me) this.feelImpact(0.05, 0.12);
        break;
      }
      case 'ramx': {
        const x = e[1] / 100, y = e[2] / 100, z = e[3] / 100;
        this.r.ram?.broke(x, y, z);
        fx.unstick([-2]);
        play('collapse', [x, y + 1, z], 1); play('crack', [x, y + 1, z], 0.9, 0.8);
        fx.word('krak', x, y + 2.6, z, 1.2);
        break;
      }
      case 'round': {
        if (this.mode === 'conquest') {
          const w = e[2], mine = this.myTeam();
          this.hud.cqOver(w, this);
          play(w === -1 ? 'cheer' : w === mine ? 'cheer' : 'lose', null, 0.9);
          if (w >= 0) { this.r.cheer = { team: w, at: this.r.t }; this.roar((a) => a.team === w, 0.15, 2.4); }
          // The winners' banners burst with leaves, and after a moment the view rises to take in the valley.
          if (w >= 0) this.world.map.flags.forEach((m, i) => { if (this.cqv?.[2 + i * 4] === w) setTimeout(() => fx.leafBurst(m.x, m.y + (m.cave ? 2.8 : 6.8), m.z, m.cave ? 20 : 45), 300 + i * 260); });
          this.endCam = { at: performance.now() + 2600 };
          break;
        }
        this.hud.roundOver(e[1], e[2], this);
        const atk = e[1] === 0 ? 0 : 1, atkWon = e[2] >= 0;
        const weWon = (this.myTeam() === atk) === atkWon;
        play(weWon ? 'cheer' : 'lose', null, 0.9);
        // Everyone standing about celebrates or slumps until the next round.
        this.r.cheer = { team: atkWon ? atk : 1 - atk, at: this.r.t };
        this.roar((a) => a.team === this.r.cheer.team, 0.15, 2.4);
        if (atkWon) { const o = this.world.map.objective; fx.leafBurst(o.x, o.y + 6, o.z, 50); }
        break;
      }
    }
  }

  // Near enough to where you are (or fell) to be your business.
  nearMe(x, z, r = 30) { const a = this.pred || this.deathAt; return !a || Math.hypot(x - a.x, z - a.z) < r; }

  // A banner changing hands: taken by a side (own 0 or 1), or pulled back to nobody's (-1).
  // The first Conquest battle on this device: a word on how it works, once the opening title has gone.
  cqTip(ms) {
    let seen = null; try { seen = localStorage.getItem('pw.cqTip'); localStorage.setItem('pw.cqTip', '1'); } catch {}
    if (!seen) setTimeout(() => this.hud.toast('Stand in a banner\'s ring to take it. More of you take it faster.', 5000), ms);
  }

  flagEvent(i, own, was) {
    const m = this.world.map.flags && this.world.map.flags[i];
    if (!m) return;
    const mine = this.myTeam(), name = `${m.id}, ${m.name}`, fx = this.r.fx;
    if (own === mine) { this.hud.echo(`We took ${name}`, 2600); play('ready', null, 0.9); play('capTick', null, 0.7, 1.6); }
    else if (own >= 0) { this.hud.echo(`They took ${name}`, 2600); play('alarm', null, 0.4); }
    else if (was === mine) { this.hud.echo(`We're losing ${name}!`, 2600); play('contested', null, 0.55); }
    else if (was >= 0) { this.hud.echo(`${name} is nobody's now`, 2200); play('capTick', null, 0.6, 1.2); }
    // A burst of leaves off the top of the pole when it's taken, and a ring of its new colour across the ground.
    if (own >= 0) fx.leafBurst(m.x, m.y + (m.cave ? 2.8 : 6.8), m.z, m.cave ? 20 : 40);
    this.r.cq?.pulse(i, own);
    // Whoever took it gives a cheer.
    if (own >= 0) this.roar((a) => a.team === own && Math.hypot(a.group.position.x - m.x, a.group.position.z - m.z) < m.r + 3, 0.05, 0.9);
    if (own === mine && this.zoneLast === i && this.pred) setTimeout(() => { if (this.active && this.pred) voice(this.pred.species, 'cry', null, this.me); }, 150);
  }

  // Siege: an outpost falls to the attackers. Its bell rings out a last time, its banner comes down and theirs goes up,
  // and they light a fire beside it whose smoke can be seen across the field.
  postFell(i) {
    const o = this.world.map.outposts?.[i];
    if (!o) return;
    const atk = this.g?.[1] ?? 0, weTook = this.myTeam() === atk;
    this.r.outposts?.take(i, atk);
    play('alarm', [o.pole.x, o.pole.y + 6, o.pole.z], 1);
    play('crackle', [o.fire.x, o.y + 0.5, o.fire.z], 1, 0.8);
    if (weTook) { play('ready', null, 0.9); play('capTick', null, 0.7, 1.6); } else play('lose', null, 0.35);
    this.roar((a) => a.team === atk && Math.hypot(a.group.position.x - o.x, a.group.position.z - o.z) < o.r + 6, 0.05, 0.9);
    this.hud.postFell(i); this.hud.timeAdded();
  }

  // Both outposts taken: the fort's war horn and drums, the beacons on the gate towers, its ring drawn round the banner.
  fortOpens() {
    this.stage = 2;
    this.r.outposts?.setStage(2, false);
    play('horn', null, 1);
    [0.8, 1.25, 1.7, 2.15, 2.4].forEach((d, k) => setTimeout(() => { if (this.active) play('drum', null, k >= 3 ? 0.8 : 0.55); }, d * 1000));
    this.roar((a) => a.team === this.g?.[1], 0.4, 1.4);
    this.hud.fortOpens(); this.hud.timeAdded();
  }

  // Siege: the attackers knock a ram together from the Lodge's timber, by its woodpile.
  ramMade() {
    const ram = this.r.ram;
    if (!ram) return;
    ram.made();
    const at = ram.at();
    [0, 0.35, 0.7, 1.05].forEach((d, k) => setTimeout(() => { if (this.active) play('hammer', at, 0.8, 0.9 + k * 0.07); }, d * 1000));
    setTimeout(() => { if (this.active) play('raised', at, 0.9); }, 1500);
  }

  // The ram's log slams into the gate: a deep boom, dust off the doors and the ground, and a jolt close by.
  ramHit(x, y, z) {
    const fx = this.r.fx;
    this.r.ram?.strike();
    play('thump', [x, y, z], 1.2, 0.55); play('crack', [x, y, z], 0.7, 0.7);
    for (let i = 0; i < 6; i++) fx.dust(x + (Math.random() - 0.5) * 1.8, y - 1.15, z - Math.random() * 0.6, 0.5);
    for (let i = 0; i < 3; i++) fx.puff(x + (Math.random() - 0.5) * 1.4, y + 0.3 + Math.random() * 1.2, z - 0.3, { size: 0.4, grow: 1.6, life: 0.8, vy: -0.2 });
    fx.splinters(x, y + 0.3, z - 0.25, '#7a5236', 5, 3.5, 0.16);
    fx.word('thud', x, y + 1.4, z, 1.3);
    const d = this.r.camera.position.distanceTo({ x, y, z });
    if (d < 14) { const k = 1 - d / 14; fx.shake(0.55 * Math.sqrt(k)); if (k > 0.3) this.input.rumble(k, k * 0.6, 220); }
  }

  // The ram heard: its wheels creaking along as it's pushed or rolls back, and the ropes as its log is drawn back.
  ramSounds() {
    const ram = this.r.ram;
    if (!ram?.alive) { this.ramDraw = 0; return; }
    const now = performance.now();
    if (ram.moving && now > (this.ramRollAt || 0)) {
      this.ramRollAt = now + 600 + Math.random() * 300;
      play(Math.random() < 0.6 ? 'creak' : 'drag', ram.at(), ram.moving > 0 ? 0.55 : 0.45, ram.moving > 0 ? 0.7 + Math.random() * 0.15 : 0.9);
    }
    if (ram.draw > 0.35 && (this.ramDraw ?? 0) <= 0.35) play('creak', ram.nose(), 0.7, 0.6);
    this.ramDraw = ram.draw;
  }

  // Something big going into the river: a ring of spray and a splash.
  // What the prompt should say about things to pick up: one in paw to throw, or one within reach to take.
  pickHint() {
    const p = this.pred;
    if (!p || p.down) return null;
    if (p.carry) return { carry: ITEMS[ITEM_IDS[p.carry]]?.name || 'thing' };
    const i = this.r.pickups.near(p.x, p.y, p.z);
    return i < 0 ? null : { take: this.r.pickups.isGold(i) ? ITEMS.gold.name : ITEMS[this.world.map.pickups[i].kind].name };
  }

  splash(x, z, size = 1) {
    const L = this.world.map.water ? this.world.map.water.level : groundHeight(x, z);
    const fx = this.r.fx;
    for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; fx.puff(x + Math.cos(a) * 0.5 * size, L + 0.15, z + Math.sin(a) * 0.5 * size, { vx: Math.cos(a) * 2.6 * size, vz: Math.sin(a) * 2.6 * size, vy: 2.2 + Math.random() * 1.5, size: 0.35 * size, grow: 1.5, life: 0.75, drag: 3 }); }
    fx.puff(x, L + 0.3, z, { vy: 3.2, size: 0.6 * size, grow: 1.8, life: 0.9, drag: 2 });
    play('splash', [x, L, z], 0.9 * Math.min(1.3, size));
  }

  // Everyone (that `who` picks) calls out, one after another over a second or two.
  roar(who, from, over) {
    for (const [id, a] of this.r.avatars) {
      if (!who(a)) continue;
      setTimeout(() => { if (!this.active || a.deadAt >= 0 || !a.group.visible) return; const p = a.group.position; voice(a.sp, 'cry', [p.x, p.y + 1, p.z], id); }, (from + Math.random() * over) * 1000);
    }
  }

  // My mallet coming down on the wall: heard, seen and felt as it lands.
  hammerBlow() {
    const vm = this.r.viewmodel, id = this.pred ? this.pred.build : -1;
    if (id < 0 || !(vm.buildK > 0.5)) { this.blowN = null; return; }
    const n = Math.floor((this.r.t - vm.buildFrom) * 2.9 + 0.3); // lands at 0.7 of each stroke
    if (this.blowN == null) { this.blowN = n; return; }
    if (n === this.blowN) return;
    this.blowN = n;
    const p = this.world.pieces[id], up = this.world.alive[id], c = this.r.camera.position;
    const x = Math.max(p.x - p.sx / 2, Math.min(p.x + p.sx / 2, c.x - Math.sin(this.yaw) * 1.4)), z = Math.max(p.z - p.sz / 2, Math.min(p.z + p.sz / 2, c.z - Math.cos(this.yaw) * 1.4));
    const y = Math.min(c.y - 0.1, p.y + p.sy * (up ? 0.7 : 0.2 + 0.7 * (this.r.pieces.work.get(id) || 0)));
    play('hammer', [x, y, z], 0.9, 0.95 + Math.random() * 0.12);
    this.r.fx.splinters(x, y, z, this.r.pieces.colorOf(id), 2, 2, 0.07);
    if (up) this.r.pieces.hit(id);
    this.kickBy(0.008, 0, -0.5); this.input.rumble(0.25, 0.15, 45);
  }

  // The ribbons round the camp part, front first, with a ripple of snaps.
  snapRibbons() {
    const R = this.r.ribbons;
    if (!R.snap()) return;
    const P = this.world.map.pen || (this.world.map.pens && this.world.map.pens[this.myTeam()]);
    if (!P) return;
    for (let i = 0; i < 5; i++) {
      const a = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.5, x = P.x + Math.sin(a) * P.r, z = P.z - Math.cos(a) * P.r;
      setTimeout(() => { if (this.active) play('ribbon', [x, groundHeight(x, z) + 1, z], 1); }, i * 45);
    }
  }

  // Draw your arrow leaving the bow now; the server's account of it arrives a moment later.
  looseArrow(charge) {
    const p = this.pred, w = SPECIES[p.species].weapon, cam = this.r.camera, at = this.r.viewmodel.arrowPoint();
    if (!at) return;
    const cp = Math.cos(this.pitch), f = [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    const v = w.speedMin + (w.speedMax - w.speedMin) * charge;
    // The paws are drawn with their own lens, so scale to land on the same spot of the screen.
    const k = Math.tan((cam.fov * Math.PI) / 360) / Math.tan((this.r.vmCam.fov * Math.PI) / 360);
    at.x *= k; at.y *= k;
    cam.updateMatrixWorld();
    cam.localToWorld(at);
    this.r.fx.arrowHit ||= (x, y, z, dx, dy, dz, len) => {
      const wall = this.world.raycast(x, y, z, dx, dy, dz, len);
      let best = wall ? wall.t : null;
      const mine = this.myTeam();
      for (const a of this.r.avatars.values()) {
        if (a.team === mine || !a.group.visible) continue;
        const g = a.group.position, ax = g.x - x, az = g.z - z, dd = dx * dx + dz * dz || 1e-6;
        const t = Math.max(0, Math.min(best ?? len, (ax * dx + az * dz) / dd));
        const h = y + dy * t - g.y;
        if (h > 0 && h < (a.downAt >= 0 ? 0.8 : 1.7) && Math.hypot(x + dx * t - g.x, z + dz * t - g.z) < 0.5) best = t;
      }
      return best;
    };
    this.r.fx.launchArrow(at, p.x + f[0] * 0.4, p.y + EYE_H + f[1] * 0.4 - 0.05, p.z + f[2] * 0.4, f[0] * v, f[1] * v, f[2] * v);
  }

  // Help for aiming with a stick or a thumb (never the mouse). The usual controls have two parts:
  //  - slowdown: the view turns slower while the crosshair is on or near an enemy you can see, easing in as it closes;
  //  - tracking (controller only): while you're steering or moving, the view follows some of the enemy's drift across
  //    the screen, so strafing past someone doesn't throw your aim off. N64 replaces both with a gentle pull.
  // With a bow the spot it helps around is where the arrow would land: above the enemy for the drop, ahead of them for
  // the flight. The strength is the "Aim assist" setting (0 off, 1 light, 1.6 strong).
  aimAssist(inp, dt) {
    const none = { friction: 1, yaw: 0, pitch: 0 };
    const mode = this.input.mode, str = this.input.settings.assist ?? 1;
    const p = this.pred;
    const n64 = mode === 'pad' && inp.n64;
    if (!p || mode === 'kbm' || str <= 0 || (n64 && (p.down || this.g?.[2] === 'end' || this.introCam))) {
      this.aimPrev = null; return none;
    }
    const cam = this.r.camera, myTeam = this.myTeam(), w = SPECIES[p.species].weapon;
    const bow = w.kind === 'bow', drawing = bow && p.draw > 0;
    const range = n64 ? (bow ? 36 : w.kind === 'crossbow' ? 12 : 8.5) : bow ? 50 : 9;
    // Arrow speed for the drop: the draw so far, or a full draw if the string isn't back yet.
    const v = bow ? w.speedMin + (w.speedMax - w.speedMin) * (drawing ? Math.min(1, p.draw / w.draw) : 1) : 0;
    const cp = Math.cos(this.pitch);
    const vel = this.aimVel || (this.aimVel = new Map());
    let best = null;
    for (const [id, a] of this.r.avatars) {
      const g = a.group.position;
      // Smoothed on-screen velocity of each enemy, for leading arrows.
      let mv = vel.get(id);
      if (!mv || dt <= 0 || Math.hypot(g.x - mv.x, g.z - mv.z) > 3) { mv = { x: g.x, y: g.y, z: g.z, vx: 0, vz: 0 }; vel.set(id, mv); }
      else { const k = Math.min(1, dt * 8); mv.vx += ((g.x - mv.x) / dt - mv.vx) * k; mv.vz += ((g.z - mv.z) / dt - mv.vz) * k; mv.x = g.x; mv.y = g.y; mv.z = g.z; }
      if (a.team === myTeam || !a.group.visible || a.downAt >= 0 || (n64 && (id === this.me || a.deadAt >= 0))) continue;
      let tx = g.x - cam.position.x, ty = g.y + 0.9 - cam.position.y, tz = g.z - cam.position.z;
      const d = Math.hypot(tx, ty, tz);
      if (d > range || d < 0.6) continue;
      const bodyY = ty;
      if (bow) {
        const t = Math.hypot(tx, tz) / v;
        tx += mv.vx * t; tz += mv.vz * t; ty += 4.9 * t * t;
      }
      const yawT = Math.atan2(-tx, -tz), pitchT = Math.atan2(ty, Math.hypot(tx, tz));
      let ey = yawT - this.yaw; ey -= Math.round(ey / (2 * Math.PI)) * 2 * Math.PI;
      const ex = ey * cp, ep = pitchT - this.pitch, err = Math.hypot(ex, ep);
      // N64 gives a little more room vertically (digital C buttons), but only near the
      // crosshair. Even at arm's length there's no turning to face someone beside you.
      const cone = n64 ? (d < 3 ? 0.34 : 0.24) : Math.max(0.03, Math.atan(0.55 / d)) * (drawing ? 1.5 : 1.15);
      const e = n64 ? Math.hypot(ey, ep * 0.65) / cone : err / cone;
      if (e > (n64 ? 1 : 2.2) || (best && e >= best.e)) continue;
      // Only someone you can actually see.
      if (this.world.raycast(cam.position.x, cam.position.y, cam.position.z, (g.x - cam.position.x) / d, (n64 ? bodyY : ty) / d, (g.z - cam.position.z) / d, d - 0.6)) continue;
      best = { id, e, yawT, pitchT, ey, ep };
    }
    if (!best) { this.aimPrev = null; return none; }
    if (n64) {
      // A soft pull, not Kid Gloves' lock. Each manual look axis takes priority, and a
      // fresh visibility check every frame lets the player turn away immediately.
      this.aimPrev = null;
      const k = 1 - Math.exp(-dt * 3.5 * str * (1 - best.e * best.e));
      const limit = 0.75 * str * dt;
      const pull = (angle) => Math.max(-limit, Math.min(limit, angle * k));
      return { friction: 1, yaw: inp.dyaw ? 0 : pull(best.ey), pitch: inp.dpitch ? 0 : pull(best.ep) };
    }
    // Slowdown: full on the body, easing out to nothing at a little over twice its width.
    const u = Math.max(0, Math.min(1, (2.2 - best.e) / 1.6)), ease = u * u * (3 - 2 * u);
    const slow = Math.min(0.75, (mode === 'pad' ? 0.42 : 0.38) * str);
    let friction = 1 - slow * ease;
    if (p.down) friction *= 0.8;
    // Tracking: follow part of the target's drift since last frame, only while you're steering or moving.
    let yaw = 0, pitch = 0;
    const prev = this.aimPrev;
    const steering = Math.abs(inp.dyaw) + Math.abs(inp.dpitch) > 1e-5 || Math.abs(inp.mx) + Math.abs(inp.mz) > 0.1;
    if (mode === 'pad' && prev && prev.id === best.id && steering) {
      let dy = best.yawT - prev.yawT; dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
      const dp = best.pitchT - prev.pitchT;
      if (Math.abs(dy) < 0.15 && Math.abs(dp) < 0.15) {
        const k = Math.min(0.8, (drawing ? 0.45 : 0.3) * str) * ease;
        yaw = dy * k; pitch = dp * k;
      }
    }
    this.aimPrev = { id: best.id, yawT: best.yawT, pitchT: best.pitchT };
    return { friction, yaw, pitch };
  }

  // ---------- per frame ----------
  frame(dt) {
    if (!this.active) return;
    { const n = performance.now(), ms = n - (this.frameAt || n), s = this.stat; this.frameAt = n; s.frames++; if (ms > 50) s.slow++; if (ms > s.worst) s.worst = ms; }
    let inp = this.input.sample(dt, this.pred && SPECIES[this.pred.species].weapon.kind === 'crossbow');
    if (this.kid) inp = this.kidGloves.apply(inp, dt);
    const aim = this.kid ? { friction: 1, yaw: 0, pitch: 0 } : this.aimAssist(inp, dt), friction = aim.friction;
    this.yaw += inp.dyaw * friction + aim.yaw;
    this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + inp.dpitch * friction + aim.pitch));
    // The weapon trails behind quick turns, then catches up.
    const sw = this.vmSway || (this.vmSway = { x: 0, y: 0, vx: 0, vy: 0 });
    sw.x = Math.max(-0.09, Math.min(0.09, sw.x + inp.dyaw * friction * 0.3)); sw.y = Math.max(-0.07, Math.min(0.07, sw.y - inp.dpitch * friction * 0.3));
    this.settle(sw, dt);
    this.r.viewmodel.sway = { x: sw.x * 0.8, y: sw.y * 0.8 };
    const b = (inp.attack ? BTN.attack : 0) | (inp.block ? BTN.block : 0) | (inp.jump ? BTN.jump : 0) | (inp.ability ? BTN.ability : 0) | (inp.build ? BTN.build : 0);
    this.lastMx = inp.mx;

    // Fixed-step prediction of our own creature.
    this.acc += dt;
    let steps = 0;
    while (this.acc >= SIM_DT && steps < 5) {
      this.acc -= SIM_DT; steps++;
      this.input.zTap = false;
      if (!this.pred) { this.input.abTaps = 0; continue; } // (while you're out, E steps through where to come back, not the skill)
      const c = [++this.seq, +inp.mx.toFixed(3), +inp.mz.toFixed(3), +this.yaw.toFixed(4), +this.pitch.toFixed(4), b | (this.input.abilityStep() ? BTN.ability : 0), this.spawnN];
      this.prev = { x: this.pred.x, y: this.pred.y, z: this.pred.z };
      const wasDraw = this.pred.draw, wasLunge = this.pred.lungeC, wasNock = this.pred.nockT, wasVy = this.pred.vy;
      const wasBlock = this.pred.blocking, ev = stepPlayer(this.pred, this.cmd(c), this.world, SIM_DT);
      if (this.pred.blocking && !wasBlock) play('guardUp', null, 0.8, GUARD_PITCH[this.pred.species]);
      this.pending.push(c); this.sendBuf.push(c);
      if (this.pending.length > 90) this.pending.shift();
      const sp = this.pred.species;
      if (ev.strike) {
        this.hud.coach.did(ev.strike === 3 ? 'strike' : ev.strike === 4 ? 'lunge' : ev.strike === 5 ? 'riposte' : '');
        this.swingSound(sp, ev.strike, null, 0.7);
        if (this.pred.onGround) this.r.life.swing(this.pred.x, this.pred.z, this.yaw);
        if (Math.random() < (ev.strike >= 3 ? 0.6 : 0.2)) voice(sp, 'attack', null, this.me);
        // Weight to the big blows: the heavy sweep rolls the view with it; the lunge punches forward.
        // The view goes with the blow a little.
        if (ev.strike !== 4 && SPECIES[sp].weapon.kind === 'melee' && !BIG_SWING.has(sp)) this.kickYaw((ev.strike === 2 ? -1 : 1) * (ev.strike === 3 ? 0.03 : sp === 'hare' ? 0.006 : 0.013));
        if (ev.strike === 5) { this.kickBy(-0.012, 0, 3); this.input.rumble(0.3, 0.3, 60); }
        if (ev.strike === 3) { this.kickBy(0.02, 0, -2); this.input.rumble(0.25, 0.3, 60); }
        if (ev.strike === 4) { this.input.rumble(0.3, 0.4, 70); if (SPECIES[sp].weapon.leap) { this.leapSlam(); this.kickBy(0.035, 0, -3); } }
      }
      if (wasLunge < 0 && this.pred.lungeC >= 0) play('creak', null, 0.5, 1.6);
      // Drawn back far enough to smash through a guard (CRUSH): a small bright ring, and a tick in the hand.
      { const at = CRUSH.charge * LUNGE.full - 1e-3; if (wasLunge >= 0 && wasLunge < at && this.pred.lungeC >= at) { play('ting', null, 0.5, 1.9); this.input.rumble(0.25, 0.3, 50); } }
      if (ev.lunge != null) this.kickBy(-0.015, 0, 6 + ev.lunge * 4);
      if (ev.kicked) { this.hud.coach.did('kick'); play('swing', null, 0.45, 1.25); voice(sp, 'attack', null, this.me); this.input.rumble(0.15, 0.2, 50); }
      if (ev.kick) this.kickBy(-0.02, 0, 2.5);
      // Fetching the next arrow: a rustle as the paw reaches the quiver, the arrow sliding out, and the click onto the string.
      if (wasNock > 0) {
        const W = SPECIES[sp].weapon, n = W.nock, by = (u) => wasNock > n * (1 - u) && this.pred.nockT <= n * (1 - u);
        if (W.kind === 'crossbow') {
          // The crossbow: the string cranked back with a creak and a click, a bundle drawn from the back, dropped in.
          if (by(0.06)) play('crank', null, 0.7);
          if (by(0.38)) play('rustleBreak', null, 0.3, 1.25);
          if (ev.nocked) { play('knock', null, 0.35, 1.7); play('nock', null, 0.45, 1.15); this.input.rumble(0.06, 0.18, 30); }
        } else {
          if (by(0.3)) play('rustleBreak', null, 0.22, 1.6);
          if (by(0.5)) play('arrowOut', null, 0.5);
          if (ev.nocked) { play('nock', null, 0.6); this.input.rumble(0.05, 0.15, 30); }
        }
      }
      if (ev.shot) {
        this.hud.coach.did('spray');
        const P = this.pred, cp = Math.cos(P.pitch), f = { x: -Math.sin(P.yaw) * cp, y: Math.sin(P.pitch), z: -Math.cos(P.yaw) * cp }, rt = { x: Math.cos(P.yaw), z: -Math.sin(P.yaw) };
        const ey = P.y + EYE_H;
        this.spraySticks(P.x, ey, P.z, P.yaw, P.pitch, P.swingN, this.me, { x: P.x + f.x * 0.5 + rt.x * 0.09, y: ey + f.y * 0.5 - 0.13, z: P.z + f.z * 0.5 + rt.z * 0.09 });
        this.xbowSound(null);
        this.kickBy(0.05, (Math.random() - 0.5) * 0.012, -3.5); this.input.rumble(0.35, 0.55, 90); this.r.fx.shake(0.2);
        this.r.viewmodel.shoot?.(this.r.t);
        if (Math.random() < 0.25) voice(sp, 'attack', null, this.me);
      }
      if (ev.noRoom && performance.now() - (this.noRoomAt || 0) > 1500) { this.noRoomAt = performance.now(); this.hud.toast('No room for a barricade there'); play('knock', null, 0.35, 0.7); }
      if (wasDraw <= 0 && this.pred.draw > 0) play('creak', null, 0.8);
      const wdraw = SPECIES[sp].weapon.draw;
      if (wdraw && wasDraw < wdraw && this.pred.draw >= wdraw) { play('hitmark', null, 0.6, 1.4); this.hud.drawFull(); this.input.rumble(0.1, 0.3, 40); }
      if (ev.fire != null) { this.hud.coach.did('draw'); play('twang'); this.looseArrow(ev.fire); }
      if (ev.jumped) play(ev.jumped === 2 ? 'boing' : 'jump');
      if (ev.leapt) play('jump', null, 0.8, 0.8);
      // Knees: a push as you leave the ground, and they give as you land, the more the harder.
      if (ev.landed) {
        const W = this.world.map.water, P = this.pred;
        // (Into the shallows it's a splash.)
        if (W && groundHeight(P.x, P.z) < W.level + 0.02 && P.y < W.level + 0.3) { play('splash', null, Math.min(0.8, 0.3 - wasVy * 0.04), 1.4); for (let i = 0; i < 6; i++) { const ang = (i / 6) * 6.28; this.r.fx.puff(P.x + Math.cos(ang) * 0.35, W.level + 0.08, P.z + Math.sin(ang) * 0.35, { size: 0.18, grow: 2, life: 0.5, vy: 1.4 + Math.random(), vx: Math.cos(ang) * 0.9, vz: Math.sin(ang) * 0.9, drag: 2.5 }); } }
        else play('land', null, Math.min(1, 0.4 - wasVy * 0.05)); if (!this.pred.down) { this.dip.v -= Math.max(0.35, Math.min(2.4, -wasVy * 0.17)); if (wasVy < -9) this.input.rumble(0.3, 0.3, 90); } }
      if (ev.jumped || ev.leapt) this.dip.v += 0.45;
      if (ev.ability) { this.hud.coach.did('skill'); this.r.viewmodel.gesture(ev.ability, this.r.t); }
      if (ev.ability === 'howl') this.kickBy(0.03, 0, -2);
      if (ev.ability === 'keg' || ev.ability === 'smoke') { this.kickBy(-0.02, 0, -1.5); this.input.rumble(0.15, 0.25, 60); }
      if (ev.ability === 'dash') { play('dash', null, 1, 1.16 - 0.16 * this.pred.uses); this.kickBy(-0.012, 0, 5); this.input.rumble(0.15, 0.3, 60); }
      if (ev.ability === 'charge') play('charge');
      if (ev.ability === 'barricade') { this.kickBy(-0.03, 0, -1.5); this.input.rumble(0.2, 0.3, 80); }
      if (ev.crash) this.crashFeel(this.pred.x, this.pred.y, this.pred.z, true);
      if (this.pred.down) { this.stepAcc += Math.hypot(this.pred.vx, this.pred.vz) * SIM_DT; if (this.stepAcc > 0.75) { this.stepAcc = 0; play('drag', null, 0.5); } }
    }
    if (this.acc > SIM_DT * 5) this.acc = 0;
    // Send every step: a swing or a step reaches the server up to 33 ms sooner than batching pairs.
    // The last couple go along again, in case the message carrying them was lost (a direct line doesn't resend).
    if (this.sendBuf.length >= 1) { this.net.send({ t: 'in', c: [...(this.sentBuf || []), ...this.sendBuf], v: this.clock.pt == null ? undefined : Math.round(this.clock.pt) }); this.sentBuf = [...(this.sentBuf || []), ...this.sendBuf].slice(-2); this.sendBuf = []; }

    // Bleed off reconciliation error a bit each frame.
    const k = Math.exp(-dt * 12);
    this.smooth.x *= k; this.smooth.y *= k; this.smooth.z *= k;

    this.strideOn(dt);
    this.drawOthers();
    this.playDrawn();
    this.tellThreats();
    this.placeCamera(dt);
    this.updateHud();
    const showVm = !!this.pred && !this.pred.down && this.tp < 0.25 && !this.endCam?.from && !this.introCam;
    if (!this.pred || this.pred.down) { this.r.viewmodel.trail.clear(); this.r.viewmodel.trail2.clear(); }
    if (this.pred) {
      this.r.viewmodel.dip = this.dip.x; this.r.viewmodel.stride = this.stride; this.r.viewmodel.push = this.push;
      this.r.viewmodel.cheer = this.r.cheer ? (this.myTeam() === this.r.cheer.team ? 1 : -1) : this.r.t < (this.cheerUntil || 0) ? 1 : 0;
      this.r.animateViewmodel(this.pred, this.moving, dt);
      this.hammerBlow();
    }
    this.r.render(dt, showVm);
  }

  drawOthers() {
    if (!this.snaps.length) return;
    const now = performance.now(), dt = Math.min(0.25, (now - (this.drawnAt || now)) / 1000);
    this.drawnAt = now;
    const was = this.clock.pt;
    const { a, b, k } = pick(this.clock, this.snaps, now, dt);
    if (was != null && dt > 0 && this.clock.pt - was < dt * 200) this.stat.still += dt * 1000;
    const myTeam = this.myTeam();
    const seen = new Set();
    for (const [id, pb] of b.players) {
      const pa = a.players.get(id) || pb;
      // A respawn or a teleport isn't movement: don't slide across the map.
      const t = Math.hypot(pb[1] - pa[1], pb[3] - pa[3]) > 400 ? 1 : k;
      const isMe = id === this.me;
      if (isMe && this.pred) {
        // On the ground (and while the view draws in again) I see myself, where I've predicted I am.
        if (this.pred.down || this.tp > 0.35) { seen.add(id); this.drawMe(); } else this.r.dropAvatar(id);
        continue;
      }
      seen.add(id);
      const sp = SPECIES_IDS[pb[9]] || 'wolf';
      const info = this.roster.get(id);
      const av = this.r.avatar(id, sp, pb[11], info ? info.name : '', pb[11] === myTeam, !!info && !info.bot);
      const flags = pb[7];
      const alive = !!(flags & 1);
      let news = this.swNews?.get(id);
      if (news && news.n === pb[8]) { this.swNews.delete(id); news = null; }
      // Don't slide corpses back to spawn: freeze on the last living pose.
      this.r.poseAvatar(av, {
        x: lerp(pa[1], pb[1], t) / 100, y: lerp(pa[2], pb[2], t) / 100, z: lerp(pa[3], pb[3], t) / 100,
        yaw: lerpAngle(pa[4] / 1000, pb[4] / 1000, t), pitch: lerp(pa[5], pb[5], t) / 1000, speed: pb[12] / 10, swingN: pb[8], combo: pb[13] | 0, draw: pb[10] / 100 / (SPECIES[sp].weapon.draw || 1),
        lungeC: !!(flags & 128), nocking: !!(flags & 256), lunging: !!(flags & 512), building: !!(flags & 1024), down: !!(flags & 2048), helping: !!(flags & 4096), guardOut: !!(flags & 8192), kicking: !!(flags & 16384), guard: SPECIES[sp].block ? (pb[14] ?? 100) / 100 : null,
        blocking: !!(flags & 2), stunned: !!(flags & 8), carry: (flags >> 15) & 7, charging: !!(flags & 16), air: !(flags & 4), rallied: !!(flags & 32), dashing: !!(flags & 64), enemy: pb[11] !== myTeam, alive, showTag: pb[11] === myTeam && !isMe,
        hpFrac: Math.max(0, Math.min(1, pb[6] / (SPECIES[sp].hp || 100))),
        early: news && this.clock.pt != null ? { n: news.n, combo: news.combo, lead: (news.due - this.clock.pt) / 1000 } : null,
      });
    }
    for (const [id, av] of [...this.r.avatars]) {
      if (seen.has(id)) continue;
      // Someone who's left (a bot making way, say) goes in a puff.
      if (av.deadAt < 0 && av.group.visible) { const q = av.group.position; this.r.fx.puff(q.x, q.y + 0.8, q.z, { size: 0.9, grow: 1.8, life: 0.8 }); }
      this.r.dropAvatar(id);
    }
  }

  drawMe() {
    const p = this.pred, pv = this.prev || p, a = Math.min(1, this.acc / SIM_DT);
    const av = this.r.avatar(this.me, p.species, this.myTeam(), this.nameOf(this.me), true);
    // The body comes round after the view rather than spinning with it.
    const want = this.yaw, was = av.faceYaw ?? want, turn = Math.atan2(Math.sin(want - was), Math.cos(want - was));
    av.faceYaw = was + Math.max(-0.05, Math.min(0.05, turn * 0.08));
    this.r.poseAvatar(av, {
      x: lerp(pv.x, p.x, a) + this.smooth.x, y: lerp(pv.y, p.y, a) + this.smooth.y, z: lerp(pv.z, p.z, a) + this.smooth.z,
      yaw: p.down ? av.faceYaw : this.yaw, pitch: 0, speed: Math.hypot(p.vx, p.vz), swingN: p.swingN, combo: 0, draw: 0, down: p.down, downA: p.downA, air: !p.onGround, alive: true, enemy: false, showTag: false,
    });
  }

  placeCamera(dt) {
    const cam = this.r.camera;
    const fx = this.r.fx;
    const M = this.motion ?? 1;
    // The shake: what shows goes with the square of how shaken the view is, so a light knock is a tremor and a great
    // one throws it. It turns the view (it never moves it), on a smooth wander rather than a new jump each frame, and
    // mostly as a roll, which reads as a jolt without dragging the aim about.
    const sk = fx.shakeAmt * fx.shakeAmt * M, st = performance.now() / 1000;
    const wob = (f, o) => Math.sin(st * f + o) * 0.62 + Math.sin(st * f * 1.93 + o * 2.7) * 0.38;
    const shP = wob(71, 0.3) * sk * 0.036, shY = wob(63, 2.1) * sk * 0.036, shR = wob(54, 4.4) * sk * 0.06;
    // (The arcs on the ring keep pointing at whoever they're about as I turn.)
    if (this.pred) this.hud.aimArcs(this.pred.x, this.pred.z, this.yaw);
    if (this.pred) {
      const a = Math.min(1, this.acc / SIM_DT);
      const p = this.pred, pv = this.prev || p;
      const x = lerp(pv.x, p.x, a) + this.smooth.x, y = lerp(pv.y, p.y, a) + this.smooth.y, z = lerp(pv.z, p.z, a) + this.smooth.z;
      // Lowest as each foot comes down, and over whichever it is.
      const F = BOB[p.species] || BOB.wolf, bob = -Math.cos(this.stride * 2) * F[0] * this.moving * M, over = Math.sin(this.stride) * F[1] * this.moving * M;
      const dip = this.dip.x * (M > 0.5 ? 1 : 0.4);
      cam.position.set(x + Math.cos(this.yaw) * over, y + EYE_H + bob + dip, z - Math.sin(this.yaw) * over);
      // Knocked down, the view draws back and up to show you on the ground, and comes in again as you're got up.
      this.tp = Math.max(0, Math.min(1, this.tp + (p.down ? dt / 0.6 : -dt / 0.45)));
      const tp = this.tp * this.tp * (3 - 2 * this.tp), tpPitch = Math.max(-1.1, Math.min(-0.16, this.pitch - 0.42));
      const viewPitch = lerp(this.pitch, tpPitch, tp);
      if (tp > 0) {
        const cp = Math.cos(viewPitch), bx = Math.sin(this.yaw) * cp, by = -Math.sin(viewPitch), bz = Math.cos(this.yaw) * cp, oy = y + 0.35;
        const hit = this.world.raycast(x, oy, z, bx, by, bz, 3.5, {});
        let far = Math.max(0.5, (hit ? hit.t : 3.5) - 0.3);
        // Not from inside, or behind, a bush.
        for (const [qx, qz, size] of this.r.bushSpots) {
          const ax = qx - x, az = qz - z, along = (ax * bx + az * bz) / cp;
          if (along < 0.4 || along > 4.5 || Math.abs(ax * bz - az * bx) / cp > size || (along / cp) * by + 0.35 > size * 1.3) continue;
          far = Math.max(0.9, Math.min(far, (along - size) / cp));
        }
        this.tpFar = this.tpFar == null ? far : this.tpFar + (far - this.tpFar) * Math.min(1, dt * (far < this.tpFar ? 20 : 4));
        cam.position.x = lerp(cam.position.x, x + bx * this.tpFar, tp);
        cam.position.z = lerp(cam.position.z, z + bz * this.tpFar, tp);
        cam.position.y = Math.max(lerp(cam.position.y, oy + by * this.tpFar, tp), groundHeight(cam.position.x, cam.position.z) + 0.25);
      } else this.tpFar = null;
      // Feel: kicks from being hit, a roll into strafes and swings, punches to the field of view.
      const k = this.kick || (this.kick = { pitch: 0, roll: 0, fov: 0 });
      const decay = Math.exp(-dt * 9);
      k.pitch *= decay; k.roll *= decay; k.fov *= Math.exp(-dt * 7); k.yaw = (k.yaw || 0) * Math.exp(-dt * 8);
      const strafe = this.lastMx || 0;
      this.roll = (this.roll || 0) + ((-strafe * 0.018) - (this.roll || 0)) * Math.min(1, dt * 6);
      let swingRoll = 0;
      const w = SPECIES[p.species].weapon, big = BIG_SWING.has(p.species), sv = this.swingView || (this.swingView = { yaw: 0, roll: 0, pitch: 0, fov: 0 });
      let bigYaw = 0, bigRoll = 0, bigPitch = 0, bigFov = 0;
      if (w.kind === 'melee' && p.swing >= 0 && p.combo !== 3) {
        // The view rolls with the blow: one way for the forehand, the other for the backhand, and
        // further for the heavy sweep. (A riposte is a quick forehand.)
        const dir = p.combo === 1 ? -1 : 1, sd = swingDef(w, p.combo), wu = sd.windup, heavy = p.combo === 2;
        if (big) {
          // A big blow takes the view with it, as a turn of the shoulders would: round a little the way the weapon is
          // drawn back, through with the blow as it lands, and easing back while it's recovered. u: -1 drawn right
          // back, +1 right through. (Where the blow is aimed doesn't move: this is the view only.)
          const [T, , lead] = swingTimes(p.species === 'hare', heavy, true), t0 = Math.max(0.03, wu - T * lead), t = p.swing;
          let u;
          if (t < t0) { const a = 1 - t / t0; u = a * a - 1; }
          else if (t < t0 + T) { const f = (t - t0) / T; u = 2 * f * f * (3 - 2 * f) - 1; }
          else { const a = Math.max(0, 1 - (t - t0 - T) / (sd.recover * 0.8)); u = a * a; }
          const V = SWING_VIEW[heavy ? 'heavy' : 'light'], A = u < 0 ? V.back : V.thru;
          const k = SWING_VIEW.by[p.species] || 1; // (less for a knife, more for a maul)
          bigYaw = dir * A[0] * u * k; bigRoll = dir * A[1] * u * k; bigPitch = -A[2] * u * k;
          // And it opens a little as the blade comes through, which is what makes the cut feel thrown and not placed.
          bigFov = V.fov * Math.max(0, u) * k;
        } else {
          const amt = heavy ? 0.05 : 0.022;
          const u = p.swing < wu ? -0.4 * (p.swing / wu) : Math.max(0, 1 - (p.swing - wu) / (heavy ? 0.4 : 0.25));
          swingRoll = dir * amt * u;
        }
      }
      // (Eased, so one blow's turn runs on into the next's instead of jumping.)
      { const e = Math.min(1, dt * 26); sv.yaw += (bigYaw - sv.yaw) * e; sv.roll += (bigRoll - sv.roll) * e; sv.pitch += (bigPitch - sv.pitch) * e; sv.fov = (sv.fov || 0) + (bigFov - (sv.fov || 0)) * Math.min(1, dt * 40); }
      const walkRoll = -Math.sin(this.stride) * F[2] * this.moving * M;
      cam.rotation.set(viewPitch + (k.pitch + sv.pitch) * M + (dip * 0.22 - this.push.f * 0.006) * M + shP, this.yaw + (k.yaw + sv.yaw) * M + shY, (this.roll + k.roll + swingRoll + sv.roll) * M + walkRoll + shR, 'YXZ');
      // Fox zooms as the string comes back; a dash or charge widens the view.
      const drawK = w.kind === 'bow' ? Math.min(1, p.draw / w.draw) : 0;
      const set = this.fovBase || 78, base = this.r.viewFov(set);
      let want = base - drawK * 20 * (base / set);
      if (p.dashT > 0) want += 10 * M;
      if (p.chargeT > 0) want += 7 * M;
      // (The swing's own share is added after the easing, or a cut over in a tenth of a second would be eased away.)
      cam.fov -= this.swingFov || 0;
      cam.fov += (want + k.fov * M - cam.fov) * Math.min(1, dt * 10);
      cam.fov += this.swingFov = sv.fov * M;
      this.speedLines((p.dashT > 0 || p.chargeT > 0) && M > 0.5 ? 1 : 0);
      cam.updateProjectionMatrix();
      setListener(x, y + (p.down ? 0.5 : EYE_H), z, this.yaw);
      this.r.selfFeet = [x, y, z];
      // Air rushing past: faster than a run (a dash, a charge) or a long drop.
      const sp = SPECIES[p.species].speed, hs = Math.hypot(p.vx, p.vz);
      setRush(Math.max(0, (hs - sp * 1.15) / (sp * 1.1)) + Math.max(0, (-p.vy - 7) / 9));
    } else {
      setRush(0); this.r.selfFeet = null;
      // Knocked out: drift up and back from where you fell.
      const d = this.deathAt || { x: 0, y: 10, z: 30, yaw: 0 };
      const back = 4.5, up = 3.2;
      const tx = d.x + Math.sin(d.yaw) * back, tz = d.z + Math.cos(d.yaw) * back;
      cam.position.x += (tx - cam.position.x) * Math.min(1, dt * 2);
      cam.position.y += (d.y + up - cam.position.y) * Math.min(1, dt * 2);
      cam.position.z += (tz - cam.position.z) * Math.min(1, dt * 2);
      // Look at your fallen self, turning toward whoever got you.
      const kp = this.killer && this.killer !== this.me ? this.posOf(this.killer) : null;
      this.deathLook = this.deathLook || { x: d.x, y: d.y + 0.6, z: d.z };
      const tx2 = kp ? d.x + (kp[0] - d.x) * 0.6 : d.x, ty2 = kp ? d.y + 0.6 + (kp[1] - 1 - d.y) * 0.6 : d.y + 0.6, tz2 = kp ? d.z + (kp[2] - d.z) * 0.6 : d.z;
      const lk = Math.min(1, dt * 2.5);
      this.deathLook.x += (tx2 - this.deathLook.x) * lk; this.deathLook.y += (ty2 - this.deathLook.y) * lk; this.deathLook.z += (tz2 - this.deathLook.z) * lk;
      cam.lookAt(this.deathLook.x, this.deathLook.y, this.deathLook.z);
      setListener(cam.position.x, cam.position.y, cam.position.z, d.yaw);
    }
    // A Conquest battle over: the view lifts off your shoulders and turns slowly over the valley until the results.
    const E = this.endCam;
    if (E && performance.now() > E.at) {
      const t = (performance.now() - E.at) / 1000;
      if (!E.from) {
        E.from = cam.position.clone();
        const f = cam.getWorldDirection(cam.position.clone());
        E.look = E.from.clone().addScaledVector(f, 8); E.a0 = Math.atan2(E.from.x, E.from.z); E.fov = cam.fov;
        const F = this.r.scene.fog; E.fog = [F.near, F.far];
        document.body.classList.add('endcam');
      }
      const u0 = Math.min(1, t / 5), u = u0 * u0 * (3 - 2 * u0), a = E.a0 + t * 0.045, R = 54, H = 25;
      // (Thinner haze from up here, so the far bank isn't lost.)
      this.r.scene.fog.near = E.fog[0] + 25 * u; this.r.scene.fog.far = E.fog[1] + 45 * u;
      cam.position.set(lerp(E.from.x, Math.sin(a) * R, u), lerp(E.from.y, H, u), lerp(E.from.z, Math.cos(a) * R, u));
      cam.up.set(0, 1, 0);
      cam.lookAt(lerp(E.look.x, 0, u), lerp(E.look.y, -3, u), lerp(E.look.z, 0, u));
      cam.fov = lerp(E.fov, 58, u); cam.updateProjectionMatrix();
      setListener(cam.position.x, cam.position.y, cam.position.z, a);
    }
    // The opening fly-over: in from upstream, high over the river, past the mill, down behind your camp and into
    // your own eyes. (Laid out for the south camp, and turned round for the north.)
    const I = this.introCam;
    // (Its clock runs by frames, not by the wall, so a stall as the scene first draws doesn't eat into it.)
    if (I) I.t += Math.min(dt, 1 / 24);
    if (I && I.skip != null && I.skip <= 0) { this.introCam = null; document.body.classList.remove('endcam'); }
    else if (I && I.t > 0) {
      const t = I.t;
      const end = I.skip != null ? Math.min(I.dur, I.skip + 0.8) : I.dur;
      if (t >= end) { this.introCam = null; document.body.classList.remove('endcam'); }
      else {
        if (!I.path) {
          const sg = this.myTeam() === 1 ? -1 : 1, V = (x, y, z) => new THREE.Vector3(x * sg, y, z * sg);
          I.path = new THREE.CatmullRomCurve3([V(-78, 28, -22), V(-50, 20, 8), V(-16, 13, 32), V(6, 7, 74)]);
          I.look = new THREE.CatmullRomCurve3([V(0, 0, 0), V(-22, 0, 2), V(0, 0, 10), V(0, 1, 30)]);
        }
        cam.updateMatrixWorld();
        const me = cam.position.clone(), meLook = me.clone().addScaledVector(cam.getWorldDirection(new THREE.Vector3()), 10);
        // Along the path; or, once cut short, from wherever the view was at that moment.
        let p, l, k;
        if (I.skip != null && I.from) { const k0 = Math.min(1, (t - I.skip) / 0.8); k = k0 * k0 * (3 - 2 * k0); p = I.from[0]; l = I.from[1]; }
        else {
          const u0 = Math.min(1, t / (I.dur - 1.4)), u = u0 * u0 * (3 - 2 * u0);
          const k0 = Math.max(0, Math.min(1, (t - (end - 1.7)) / 1.7)); k = k0 * k0 * (3 - 2 * k0);
          p = I.path.getPointAt(u).lerp(me, k); l = I.look.getPointAt(u).lerp(meLook, k);
          I.from = [p.clone(), l.clone()]; k = 0;
        }
        cam.position.set(lerp(p.x, me.x, k), lerp(p.y, me.y, k), lerp(p.z, me.z, k));
        cam.lookAt(lerp(l.x, meLook.x, k), lerp(l.y, meLook.y, k), lerp(l.z, meLook.z, k));
        if (k >= 0.999 || (!I.skip && t > end - 0.05)) document.body.classList.remove('endcam');
      }
    }
  }

  // Siege's outposts, heard: the bell of one being pulled down rings out across the field every few seconds (so a
  // defender at the other one knows which); close to one, its banner ticks as it comes down; a fight for it, an alarm.
  postSounds(g) {
    const now = performance.now(), P = this.pred, last = this.lastPosts || g[7];
    this.world.map.outposts.forEach((o, i) => {
      const v = g[7][i], was = last[i];
      if (v < 0 || g[2] !== 'live') return;
      const near = P && Math.hypot(P.x - o.x, P.z - o.z) < o.r + 4, cont = !!(g[8] & (1 << i));
      if (v > was && now > (this.bellAt?.[i] || 0)) { (this.bellAt ||= [])[i] = now + 2400; play('alarm', [o.pole.x, o.pole.y + 6, o.pole.z], 0.9); }
      if (near && Math.floor(v / 10) > Math.floor(was / 10)) play('capTick', null, 0.6, 1 + v / 100);
      if (near && cont && !this.postCont?.[i]) play('contested', null, 0.7);
      (this.postCont ||= [])[i] = cont;
    });
    this.lastPosts = g[7];
  }

  updateHud() {
    const g = this.g;
    if (!g) return;
    const elapsed = (performance.now() - this.gAt) / 1000;
    const phaseT = Math.max(0, g[3] / 10 - (g[2] === 'end' ? 0 : elapsed));
    const prog = g[4] / 10;
    if (g[2] === 'prep') {
      const sec = Math.ceil(phaseT);
      this.r.prepLeft = phaseT;
      if (sec <= 3 && sec >= 1 && sec !== this.lastCount) { this.lastCount = sec; play('countTick', null, 0.8); }
    } else { this.lastCount = null; this.r.prepLeft = null; if (g[2] === 'live') this.snapRibbons(); }
    // Defenders: is there a wall in front of you to mend, and how far along is it?
    let mend = null;
    // A fallen friend in front of you comes before a wall.
    let help = null;
    if (this.pred && !this.pred.down && this.fallen.length) {
      const id = this.pred.help || helpTarget({ x: this.pred.x, y: this.pred.y, z: this.pred.z, yaw: this.yaw }, this.fallen, this.world), f = id && this.fallen.find((q) => q.id === id);
      if (f) help = { name: this.nameOf(id), busy: !!this.pred.help, pct: f.help };
    }
    this.r.fallenMarks(this.pred || this.deathAt ? this.fallen : []);
    if (this.pred && !this.pred.down && !help && g[2] !== 'end' && this.myTeam() !== g[1]) {
      const id = this.pred.build >= 0 ? this.pred.build : this.world.mendTarget(this.pred);
      if (id >= 0) { const p = this.world.pieces[id], up = !!this.world.alive[id]; mend = { k: p.k, up, busy: this.pred.build >= 0, pct: up ? this.world.hp[id] / p.hp : this.r.pieces.work.get(id) || 0, blocked: !up && (this.r.pieces.work.get(id) || 0) >= 0.995 }; }
    }
    this.r.setCapture(prog / 20, g[1], !!g[5]);
    if (this.r.outposts && g[7]) this.postSounds(g);
    if (this.r.ram) this.ramSounds();
    // The banner coming down ticks, rising in pitch; a contest sounds an alarm.
    const step = Math.floor(prog);
    if (g[2] === 'live' && step > (this.lastCapStep ?? 0) && prog > 0.5) play('capTick', null, 0.6, 1 + prog / 20);
    this.lastCapStep = step;
    // War drums in the last half minute (in Conquest, also once either side is down to its last few tickets).
    const cqLow = this.mode === 'conquest' && this.cqv && Math.min(this.cqv[0], this.cqv[1]) <= 20;
    // (And on through overtime, fast.)
    const ot = g[2] === 'live' && !!g[9];
    if (g[2] === 'live' && (phaseT > 0 || ot) && (phaseT < 30 || cqLow || ot)) {
      const now = performance.now() / 1000;
      if (now >= (this.drumAt ?? 0)) {
        const fast = phaseT < 10 || ot || (cqLow && Math.min(this.cqv[0], this.cqv[1]) <= 8);
        this.drumN = (this.drumN ?? 0) + 1;
        play('drum', null, (this.drumN % (fast ? 2 : 4) === 1 ? 0.55 : 0.32) * (fast ? 1 : 0.8));
        this.drumAt = now + (fast ? 0.42 : 0.85);
      }
    } else this.drumN = 0;
    if (g[5] && !this.wasContested) play('contested', null, 0.7);
    this.wasContested = !!g[5];
    const me = this.self;
    document.body.classList.toggle('lowhp', !!(me && me.alive && !me.down && me.hp / (SPECIES[me.species]?.hp || 100) < 0.3));
    if (me && me.alive && (me.down || me.hp / (SPECIES[me.species]?.hp || 100) < 0.3)) {
      this.beatT = (this.beatT ?? 0) - 1 / 60;
      if (this.beatT <= 0) { play('heartbeat', null, 0.8); this.beatT = 0.95; }
    }
    // The breach nearest a defender (the gate counts as close).
    {
      let best = null, bd = 34;
      if (this.pred && !this.pred.down && g[2] === 'live' && this.myTeam() !== g[1] && this.mode !== 'conquest') {
        for (const p of this.walls || (this.walls = this.world.pieces.filter((q) => q.wall))) if (!this.world.alive[p.id]) { const d = Math.hypot(p.x - this.pred.x, p.z - this.pred.z) - (p.k === 'door' ? 10 : 0); if (d < bd) { bd = d; best = p; } }
      }
      this.r.breachMark(best && this.world.map.fort ? [best.x, this.world.map.fort.floor + (best.k === 'door' ? 3.0 : 3.4), best.z] : null);
    }
    const doors = this.doors || (this.doors = this.world.pieces.filter((p) => p.k === 'door'));
    let gate = 0; for (const p of doors) gate += (this.world.alive[p.id] ? this.world.hp[p.id] / p.hp : 0) / doors.length;
    const gateUp = doors.every((p) => this.world.alive[p.id]);
    // Conquest: which banner I'm on, and where each one is on screen.
    let cq = null, zone = null, marks = null;
    if (this.mode === 'conquest' && this.cqv) {
      cq = this.cqv;
      const flags = this.world.map.flags, P = this.pred;
      if (P && !P.down) flags.forEach((m, i) => { if (Math.hypot(P.x - m.x, P.z - m.z) <= m.r && Math.abs(P.y - m.y) <= (m.cave ? 2.2 : 2.8)) zone = i; });
      // On a banner that's moving: a tick at every tenth of the way, rising as it comes our way, falling as it goes.
      if (zone != null) {
        const mine = this.myTeam(), c = cq[3 + zone * 4] / 100, by = cq[5 + zone * 4], k = mine === 1 ? c : -c, step = Math.floor((k + 1) * 10);
        if (this.zoneLast === zone && step !== this.zoneStep && by >= 0) play('capTick', null, 0.55, by === mine ? 0.9 + (k + 1) * 0.35 : 0.75 + (k + 1) * 0.12);
        // The rope creaks as the banner is hauled up or down.
        const now = performance.now();
        if (by >= 0 && now > (this.ropeAt || 0)) { const m = this.world.map.flags[zone]; this.ropeAt = now + 650 + Math.random() * 500; play('creak', [m.x, m.y + (m.cave ? 2.5 : 5), m.z], 0.45, 1.3 + Math.random() * 0.3); }
        this.zoneStep = step; this.zoneLast = zone;
      } else this.zoneLast = null;
      // The balance of banners tipping one way or the other: that's what drains tickets, so say so.
      if (g[2] === 'live') {
        const held = [0, 0]; this.world.map.flags.forEach((m, i) => { const own = cq[2 + i * 4]; if (own >= 0) held[own]++; });
        const mine = this.myTeam(), lead = held[mine] > held[1 - mine] ? 1 : held[mine] < held[1 - mine] ? -1 : 0;
        const nowT = performance.now();
        if (this.cqLead !== undefined && lead !== this.cqLead && lead !== 0 && nowT > (this.leadToldAt || 0)) {
          this.leadToldAt = nowT + 20000;
          if (lead > 0) { this.hud.echo('We hold more banners: their tickets are draining', 2800); play('ready', null, 0.5); }
          else { this.hud.echo('They hold more banners: our tickets are draining!', 2800); play('alarm', null, 0.3); }
        }
        this.cqLead = lead;
      }
      // Up against their camp: say why you can't go in.
      if (this.pred && g[2] === 'live') {
        const pen = this.world.map.pens[1 - this.myTeam()], now = performance.now();
        if (Math.hypot(this.pred.x - pen.x, this.pred.z - pen.z) < pen.r + 1 && now > (this.campToldAt || 0)) { this.campToldAt = now + 9000; this.hud.toast("That's their camp: there's no way in", 2400); }
      }
      // One of ours being pulled down: say so (again only once it's been left alone a while).
      {
        const mine = this.myTeam(), now = performance.now();
        this.cqHit = this.cqHit || [];
        this.world.map.flags.forEach((m, i) => {
          const own = cq[2 + i * 4], by = cq[5 + i * 4];
          if (own === mine && by === 1 - mine) {
            if (!this.cqHit[i] || now - this.cqHit[i] > 12000) { if (zone !== i) { this.hud.echo(`${m.id}, ${m.name} is under attack!`, 2600); play('contested', null, 0.4); } }
            this.cqHit[i] = now;
          }
        });
      }
      // A side nearly out of tickets: say so, once at a quarter of what they started with and again near the end.
      const mine = this.myTeam(), start = this.tickets0 || 100;
      this.cqWarned = this.cqWarned || {};
      for (const t of [0, 1]) for (const [mark, at] of [['low', Math.max(10, Math.round(start * 0.25))], ['last', 8]]) {
        const key = t + mark;
        if (cq[t] <= at && cq[t] > 0 && !this.cqWarned[key] && g[2] === 'live') {
          this.cqWarned[key] = true;
          if (mark === 'low') this.hud.echo(t === mine ? 'Our tickets are running low! Take back the banners!' : 'Their tickets are running low. Keep the pressure on!', 3200);
          else this.hud.echo(t === mine ? 'Our last few tickets!' : 'They\'re down to their last few!', 3000);
          play(t === mine ? 'alarm' : 'ready', null, 0.5);
        }
      }
      // A dispute on the banner you're on sounds the alarm.
      const cont = zone != null && !!cq[4 + zone * 4];
      if (cont && !this.zoneCont) play('contested', null, 0.6);
      this.zoneCont = cont;
      const cam = this.r.camera, v = this._mv || (this._mv = cam.position.clone()), W = innerWidth, H = innerHeight;
      marks = flags.map((m) => {
        v.set(m.x, m.y + (m.cave ? 3.4 : 8.0), m.z);
        const d = v.distanceTo(cam.position);
        v.project(cam);
        if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) return null;
        return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, d };
      });
    }
    // Friends on the little map.
    let allies = null;
    if (cq) {
      const last = this.snaps[this.snaps.length - 1], mine = this.myTeam();
      allies = [];
      if (last) for (const row of last.players.values()) if (row[0] !== this.me && row[11] === mine && (row[7] & 1)) allies.push([row[1] / 100, row[3] / 100]);
    }
    const meAt = this.pred ? { x: this.pred.x, z: this.pred.z, yaw: this.yaw } : this.deathAt ? { x: this.deathAt.x, z: this.deathAt.z, yaw: this.deathAt.yaw } : null;
    this.hud.update({
      cq, zone, marks, flags: this.world.map.flags, tickets0: this.tickets0, spawnAt: this.spawnAt ?? -1, map: cq ? this.world.map : null, allies, me: meAt, out: !this.pred, bars: cq ? () => this.world.barsUp() : null,
      gate, gateUp, gateWork: gateUp ? 0 : Math.max(0, ...doors.map((p) => this.r.pieces.work.get(p.id) || 0)),
      round: g[0], attackers: g[1], phase: g[2], phaseT, progress: prog / 20, contested: !!g[5],
      stage: this.mode === 'conquest' ? 0 : g[6] ?? 2, posts: g[7], postCont: g[8] ?? 0, overtime: !!g[9], postNames: this.world.map.outposts?.map((o) => o.name),
      myTeam: this.myTeam(), self: this.self, hpHeld: this.hpHold && this.self?.alive ? this.hpHold.hp : null, pred: this.pred, sb: this.sb, roster: this.roster, mend, help, pick: this.pickHint(),
      down: this.pred && this.pred.down && this.meRow && this.meRow.length > 15 ? { left: this.meRow[15] / 100, help: this.meRow[16] / 100, by: this.meRow[17] ? this.nameOf(this.meRow[17]) : '', quit: Math.max(0, this.pred.quitT) / DOWN.quit } : null,
    });
  }
}

function cmdOf(c) { return { mx: c[1], mz: c[2], yaw: c[3], pitch: c[4], b: c[5] }; }
