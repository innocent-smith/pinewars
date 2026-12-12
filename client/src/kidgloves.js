// Kid Gloves: the whole game on one stick, for a small child. Like the easy steering in a kart game:
//  - Push the stick and you go. Up runs ahead, a lean to one side curves that way, right over to the side turns on the
//    spot, and pulling back walks you backwards (still facing the same way). Let go and you stop.
//  - The way to the fight (the next banner or outpost) is followed for you while the stick is up: round trees, rocks and
//    walls, up over a little ledge with a hop, never off the edge of a bridge. Paw prints on the ground lead the way.
//  - A foe in front (or right beside you) is turned to and fought without a button: blows for a blade, a drawn and loosed
//    arrow for the bow (a kick for one too close), a spray for the crossbow, and the creature's skill when it fits.
//    Pull back on the stick to back away from them.
//  - Standing still next to a fallen friend gets them up; defending, standing still by a broken wall mends it.
//  - Any button attacks as well, for anyone who wants to press one.
//  - On a touch screen there's no stick: touch the spot to go to and the creature walks there by itself, the same way
//    round things, and stops. Touch a foe and it goes after them. Keep a finger down and it keeps heading for whatever is
//    under it, so sliding the finger steers, and holding it out to one side turns round that way.
// All of it is done here, as input: to the server a Kid Gloves player is an ordinary one.
import * as THREE from 'three';
import { SPECIES, EYE_H, DOWN, KICK, LUNGE, CRUSH } from '../../shared/species.js';
import { Nav } from '../../server/nav.js';

const TAU = Math.PI * 2;
const wrap = (a) => a - Math.round(a / TAU) * TAU;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// The yaw that looks along (dx, dz) (forward is -sin, -cos).
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
// A turn toward `want` from `now` this frame: quick when far off, easing in at the end, never past it.
const ease = (now, want, dt, k, max) => { const e = wrap(want - now); return clamp(e * (1 - Math.exp(-dt * k)), -max * dt, max * dt); };
// The stick as a kart's: ahead of the middle it's how hard to turn and how fast to go (hard over turns on the spot);
// behind the middle, straight back walks backwards, and leaning one way as well turns that way while backing.
// Returns turn (radians a second, + is left) and fwd (-1 to 1).
function drive(sx, sy, m, a, max) {
  if (sy >= 0) return { turn: -clamp(a * 2.1, -max, max) * Math.min(1, m * 1.4), fwd: m * Math.max(0.3, Math.cos(a)) };
  return { turn: -clamp(sx, -1, 1) * max * 0.6, fwd: sy };
}
// Light clutter anyone may smash on the way.
const CLUTTER = new Set(['crate', 'barrel', 'hay']);

export class KidGloves {
  constructor(game) { this.game = game; this.nav = null; this.reset(); }

  // Ready for a battle on this world: the walking grid is worked out now (a moment's work), not mid-fight.
  prepare(world) { if (!this.nav || this.nav.world !== world) { this.nav = new Nav(world); this.path = null; this.hop = null; } }

  // A fresh life: nothing carried over.
  reset() {
    this.turnV = 0; this.uturn = null; this.target = null; this.findT = 0; this.noLockT = 0;
    this.pulseT = 0; this.stuckT = 0; this.jumpT = 0; this.kickT = 0; this.idleT = 0; this.skillAt = -9; this.guardT = 0; this.satT = 0;
    this.path = null; this.pathI = 0; this.pathT = 0; this.goal = null; this.goalAt = -9; this.printT = 0; this.printS = 0; this.side = 1;
    this.mendT = 0; this.mendYaw = null; this.tv = null; this.piece = -1; this.hop = null; this.stopAt = null; this.ownWayT = 0;
    // (Touches from before this life aren't a place to go now.)
    const T = this.game.input && this.game.input.kidTouch;
    this.touchSeq = T ? T.seq : 0; this.repickT = 0;
    this.clearTap();
  }
  clearTap(why = '') { if (this.tap) this.tapGone = why; this.tap = null; const fx = this.game.r && this.game.r.fx; if (fx && fx.tapSpot) fx.tapSpot(null); }

  // inp: this frame's input as sampled (one stick; any button = attack). Returns the input to play this frame.
  apply(inp, dt) {
    const G = this.game, p = G.pred;
    this.t = (this.t || 0) + dt;
    const out = { mx: 0, mz: 0, dyaw: inp.dyaw, dpitch: 0, attack: inp.attack, block: false, jump: false, ability: false, build: false };
    if (!p) {
      if (this.alive) this.reset();
      this.alive = false;
      const T = G.input && G.input.kidTouch; if (T) this.touchSeq = T.seq;
      return out;
    }
    this.alive = true;

    const sp = SPECIES[p.species], w = sp.weapon, team = G.myTeam(), world = G.world, g = G.g;
    const eye = { x: p.x, y: p.y + EYE_H, z: p.z };
    const live = !!g && g[2] === 'live', prep = !!g && g[2] === 'prep';
    const atk = !!g && (G.mode === 'conquest' || team === g[1]);

    // The stick: how far it's pushed (m) and which way (a: 0 up, + to the right). On a touch screen, a stick pointed
    // along the way to the spot that was touched.
    let sx = inp.mx, sy = inp.mz;
    const way = this.touchWay(inp, p, team, atk, w, dt);
    if (way) { sx = way.sx; sy = way.sy; }
    const m = Math.min(1, Math.hypot(sx, sy));
    // (Walking to a spot never goes backwards: one behind is turned round to, like the stick hard over.)
    const kx = way && sy < 0 ? (sx < 0 ? -m : m) : sx, ky = way && sy < 0 ? 0 : sy;
    const a = m < 0.2 ? 0 : Math.atan2(kx, ky);

    // Knocked down: crawl the way the stick points (no giving up: a friend may yet come).
    if (p.down) {
      this.target = null; this.uturn = null;
      if (m >= 0.2) { const d = drive(kx, ky, m, a, 1.6); out.dyaw += d.turn * dt; out.mz = d.fwd; }
      return out;
    }
    for (const k of ['jumpT', 'kickT', 'noLockT']) this[k] = Math.max(0, this[k] - dt);

    // ---- who to go for ----
    if ((this.findT -= dt) <= 0) { this.findT = 0.12; this.target = this.noLockT > 0 || !g || g[2] === 'end' ? null : this.pick(p, w, team, eye); }
    const tgt = this.target != null ? this.aimAt(this.target, p, w, eye, dt) : null;
    if (!tgt) { this.target = null; this.tv = null; }

    // ---- the way to the fight ----
    const route = live || prep ? this.route(p, team, atk, sp, dt) : null;

    let turn = 0, fwd = 0, side = 0, pitchT = -0.04, smash = -1;
    // (A turn under way: only after being stuck, see below.)
    if (this.uturn) {
      const step = Math.min(this.uturn.left, 5.2 * dt);
      out.dyaw += step * this.uturn.dir; this.uturn.left -= step; fwd = 0.25 * m;
      if (this.uturn.left <= 1e-3) this.uturn = null;
    } else if (tgt) {
      // In a fight: the view stays on them; the stick goes at them (up), round them (sideways) or backs off.
      out.dyaw += ease(G.yaw, tgt.yawT, dt, 11, 6);
      pitchT = tgt.pitchT;
      fwd = sy; side = sx * 0.85;
      // A blade just out of reach takes the last step in by itself.
      if (w.kind === 'melee' && m < 0.2 && tgt.d > w.range - 0.1 && tgt.d < w.range + 2.2) fwd = 0.75;
    } else {
      if (m >= 0.2) {
        ({ turn, fwd } = drive(kx, ky, m, a, 2.6));
        // Steered off on purpose: the way lets them be for a moment, then eases back in.
        if (Math.abs(a) > 0.6) this.ownWayT = 2.5;
        // Heading roughly ahead: the way to the fight bends you onto it (and, held up long enough, round to it even if
        // it's behind, more gently). (Not on the way to a spot that was touched: that's where they asked to go.)
        if (route && !way && !prep && Math.abs(a) < 0.6) {
          const e = wrap(route.yaw - G.yaw), k = (1 - Math.abs(a) / 0.6) * (1 - this.ownWayT / 2.5);
          turn += (Math.abs(e) < 1.6 ? clamp(e * 2.6, -2, 2) : clamp(e * 1.2, -1.2, 1.2)) * k;
        }
      }
      this.ownWayT = Math.max(0, this.ownWayT - dt);
      // Something breakable on the way that's yours to break: face it and break it. (Steering off to one side lets
      // it be: only pushing on into it, or standing there, keeps at it.)
      // (A breakable thing that was touched is the one to break, once it's near.)
      if (this.tap && this.tap.piece >= 0 && this.piece < 0) this.piece = this.tap.piece;
      smash = m >= 0.2 && Math.abs(a) > 0.7 ? -1 : this.toSmash(p, w, team, atk, way || route, fwd);
      if (smash >= 0) {
        const q = world.pieces[smash], px = clamp(p.x, q.x - q.sx / 2, q.x + q.sx / 2), pz = clamp(p.z, q.z - q.sz / 2, q.z + q.sz / 2);
        const dx = px - p.x, dz = pz - p.z, d = Math.hypot(dx, dz);
        turn = 0; this.turnV = 0;
        out.dyaw += ease(G.yaw, yawTo(dx, dz), dt, 9, 4);
        pitchT = Math.atan2(Math.min(q.y + q.sy - 0.2, eye.y - 0.1) - eye.y, Math.max(0.3, d));
        this.smashing(p, w, sp, d, Math.abs(wrap(yawTo(dx, dz) - G.yaw)), out, dt);
        if (d < this.reach(w) - 0.3) fwd = Math.min(fwd, 0);
      } else if (fwd > 0.2) turn += this.steerClear(p, world);
      this.turnV += (turn - this.turnV) * Math.min(1, dt * 10);
      out.dyaw += this.turnV * dt;
    }
    if (!tgt && smash < 0) this.piece = -1;
    out.dpitch = clamp((pitchT - G.pitch) * (1 - Math.exp(-dt * 9)), -4 * dt, 4 * dt);
    out.mz = clamp(fwd, -1, 1); out.mx = clamp(side, -1, 1);

    // ---- fighting ----
    if (tgt) this.fight(p, w, sp, tgt, out, dt);
    else this.pulseT = 0;
    if (tgt || smash >= 0) this.skill(p, sp, tgt, smash, out);

    // ---- stuck on something: a hop, then a turn the other way ----
    const hs = Math.hypot(p.vx, p.vz);
    if (out.mz > 0.4 && p.onGround && !prep && hs < sp.speed * 0.22 && p.swing < 0 && smash < 0 && !(tgt && tgt.d < this.reach(w) + 0.3)) this.stuckT += dt;
    else this.stuckT = Math.max(0, this.stuckT - dt * 2);
    if (this.stuckT > 0.3 && this.jumpT <= 0) this.jumpT = 0.75;
    if (this.stuckT > 1.5) {
      this.stuckT = 0;
      // (Walking to a spot that was touched: look for the way again, and only after the third time give it up and
      // stand, rather than turn away from it.)
      if (this.tap) { if ((this.tap.stuckN = (this.tap.stuckN || 0) + 1) >= 3) this.clearTap('stuck'); else this.tap.pathAt = -9; }
      else this.uturn = { left: 1.2, dir: this.steerClear(p, world) >= 0 ? 1 : -1 };
    }
    out.jump = this.jumpT > 0.68; // (held a moment, so a step is sure to see it)

    // ---- standing still: get a fallen friend up, or mend the wall ----
    this.idle(p, team, g, atk, tgt, smash, m, out, dt);

    // ---- never off the edge of a bridge ----
    this.keepDry(p, out);

    // ---- paw prints showing the way ----
    if (route && !tgt && !prep) this.prints(p, dt);
    return out;
  }

  // ---------- foes ----------
  reach(w) { return w.kind === 'melee' ? w.range + 0.3 : w.kind === 'crossbow' ? 9 : 34; }

  // The foe to go for: near, in front (or right beside you), and in sight. The one already chosen is kept while it can be.
  pick(p, w, team, eye) {
    const G = this.game, range = w.kind === 'bow' ? 36 : w.kind === 'crossbow' ? 12 : 8.5;
    let best = null, bs = Infinity;
    for (const [id, a] of G.r.avatars) {
      if (id === G.me || a.team === team || !a.group.visible || a.deadAt >= 0) continue;
      const q = a.group.position, dx = q.x - p.x, dz = q.z - p.z, dy = q.y + 0.9 - eye.y, d = Math.hypot(dx, dz);
      const chase = !!this.tap && this.tap.id === id, kept = id === this.target || chase, down = a.downAt >= 0;
      if (d < 0.2 || d > range * (kept ? 1.3 : 1) || Math.abs(dy) > 6) continue;
      // (Someone already down is only worth it close by.)
      if (down && d > 4) continue;
      const off = Math.abs(wrap(yawTo(dx, dz) - G.yaw));
      const cone = d < 2.4 ? 3.2 : kept ? 2.0 : d < 4 ? 1.5 : 1.05;
      if (off > cone) continue;
      const score = d + off * 4 + (down ? 6 : 0) - (kept ? 4 : 0) - (chase ? 6 : 0);
      if (score >= bs) continue;
      const l = Math.hypot(dx, dy, dz);
      if (G.world.raycast(eye.x, eye.y, eye.z, dx / l, dy / l, dz / l, Math.max(0, l - 0.5))) continue;
      best = id; bs = score;
    }
    return best;
  }

  // Where to look to hit them: their middle, or for an arrow, ahead of them and above for the drop.
  aimAt(id, p, w, eye, dt) {
    const a = this.game.r.avatars.get(id);
    if (!a || !a.group.visible || a.deadAt >= 0) return null;
    const q = a.group.position, down = a.downAt >= 0;
    // Their drift across the ground, smoothed, for leading an arrow.
    let v = this.tv;
    if (!v || v.id !== id || dt <= 0 || Math.hypot(q.x - v.x, q.z - v.z) > 3) v = this.tv = { id, x: q.x, z: q.z, vx: 0, vz: 0 };
    else { const k = Math.min(1, dt * 6); v.vx += ((q.x - v.x) / dt - v.vx) * k; v.vz += ((q.z - v.z) / dt - v.vz) * k; v.x = q.x; v.z = q.z; }
    let tx = q.x - eye.x, tz = q.z - eye.z, ty = q.y + (down ? 0.3 : 0.95) - eye.y;
    const d = Math.hypot(tx, tz);
    if (w.kind === 'bow') {
      const sp = w.speedMin + (w.speedMax - w.speedMin) * this.drawFor(d), t = d / sp;
      tx += v.vx * t; tz += v.vz * t; ty += 4.9 * t * t;
    }
    return { id, d, down, yawT: yawTo(tx, tz), pitchT: Math.atan2(ty, Math.hypot(tx, tz)) };
  }
  // How far back to draw for a shot this far: all the way for a long one, half for a close one (quicker).
  drawFor(d) { return d < 7 ? 0.45 : d < 14 ? 0.75 : 1; }

  fight(p, w, sp, tgt, out, dt) {
    const G = this.game;
    const err = Math.hypot(wrap(tgt.yawT - (G.yaw + out.dyaw)) * Math.cos(G.pitch), tgt.pitchT - (G.pitch + out.dpitch));
    const cone = Math.max(0.05, Math.atan(0.5 / Math.max(0.5, tgt.d)));
    if (w.kind === 'melee') {
      const near = tgt.d < w.range + 0.35 && err < 0.45, a = G.r.avatars.get(tgt.id);
      const tap = () => { this.pulseT += dt; out.attack = out.attack || this.pulseT % 0.18 < 0.09; };
      // Struck, and reeling from it: no blow of its own can start, so up goes the guard, and it stays up a moment for
      // the blow that follows. One held on it is answered straight away (the riposte).
      if (p.reelT > 0) this.guardT = 0.5; else this.guardT = Math.max(0, this.guardT - dt);
      // How long the one in front has sat behind its guard.
      this.satT = a && a.wasBlocking && !tgt.down && near ? this.satT + dt : 0;
      if (sp.block && !p.guardOut && this.guardT > 0 && p.lungeC < 0 && tgt.d < w.range + 2) {
        out.block = true;
        if (p.ripT > 0 && near) tap(); else this.pulseT = 0;
      } else if (p.lungeC >= 0 || (this.satT > 0.35 && p.swing < 0)) {
        // A guard in the way: draw back until the blow will smash through it (CRUSH), then let go.
        out.attack = out.attack || p.lungeC < CRUSH.charge * LUNGE.full + 0.05;
        this.pulseT = 0;
      }
      // Quick taps chain the three blows (a press held past a quarter second would draw back for a lunge instead).
      else if (near) tap();
      else this.pulseT = 0;
    } else if (w.kind === 'bow') {
      // Draw while they're there, and loose once drawn far enough and on them. (Holding through the reload is fine.)
      const want = w.draw * this.drawFor(tgt.d), ready = p.nockT <= 0 && p.draw >= want - 1e-3;
      out.attack = !(ready && err < cone * 1.3);
      // Too close for a bow: kick them back.
      if (sp.kick && tgt.d < KICK.reach + 0.45 && err < 0.7 && p.kickCd <= 0 && this.kickT <= 0) this.kickT = 0.16;
      out.block = this.kickT > 0.08;
    } else if (w.kind === 'crossbow') {
      // A spray when they're close enough for it to tell, loaded and on them.
      out.attack = out.attack || (tgt.d < 10 && p.nockT <= 0 && err < Math.max(cone, 0.06));
    }
  }

  // The skill, when it fits what's going on.
  skill(p, sp, tgt, smash, out) {
    const G = this.game;
    if (p.uses <= 0 || p.stunT > 0 || this.t - this.skillAt < 1.2) return;
    const id = sp.ability.id, d = tgt ? tgt.d : 99;
    const on = tgt && Math.abs(wrap(tgt.yawT - G.yaw)) < 0.14;
    const hp = G.self ? G.self.hp / sp.hp : 1;
    let go = false;
    if (id === 'howl') go = !!tgt && d < 6;
    else if (id === 'charge') go = (on && d > 4 && d < 11) || (smash >= 0 && this.pieceD > 1.5 && this.pieceD < 6 && this.pieceOn);
    else if (id === 'dash') go = on && d > 4 && d < 9;
    else if (id === 'smoke') go = !!tgt && d < 8 && hp < 0.4;
    else if (id === 'keg') { go = (on && d > 6 && d < 16) || (smash >= 0 && this.pieceD > 3 && this.pieceD < 12 && this.pieceOn); if (go) out.dpitch += 0.2; }
    else if (id === 'barricade') go = !!tgt && d > 4 && d < 14 && hp < 0.6;
    if (!go) return;
    this.skillAt = this.t;
    G.input.abTaps = 1; // (handed to the next game step, like a press of the skill button)
  }

  // A player's side, from the newest news.
  teamOf(id) {
    const G = this.game, s = G.snaps && G.snaps[G.snaps.length - 1], q = s && s.players.get(id);
    if (q) return q[11];
    const r = G.roster.get(id);
    return r ? r.team : -1;
  }

  // ---------- breaking through ----------
  // A piece to break: the next stretch of the way runs through it, or it's light clutter right in front. Walls only for
  // the side storming them (a defender never breaks its own), and never with a bow.
  toSmash(p, w, team, atk, route, fwd) {
    const G = this.game, world = G.world, g = G.g;
    if (w.kind === 'bow' || !g || g[2] !== 'live') return -1;
    const storm = G.mode !== 'conquest' && atk;
    const mine = (id) => {
      const q = world.pieces[id];
      if (!q || !world.alive[id] || q.fixed || q.floor) return false;
      if (q.slot) { const o = G.barOwner && G.barOwner.get(q.bar); return o != null && this.teamOf(o) !== team; }
      return CLUTTER.has(q.k) || storm;
    };
    // Still at the last one.
    if (this.piece >= 0 && mine(this.piece)) { const q = world.pieces[this.piece]; if (Math.hypot(q.x - p.x, q.z - p.z) < 4 + Math.max(q.sx, q.sz)) return this.piece; }
    this.piece = -1;
    if (route && route.blockers && storm) {
      let best = -1, bd = 1e9;
      for (const id of route.blockers) if (mine(id)) { const q = world.pieces[id], d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = id; } }
      if (best >= 0 && bd < 6) return (this.piece = best);
    }
    if (fwd > 0.2) {
      const dx = -Math.sin(G.yaw), dz = -Math.cos(G.yaw);
      const h = world.raycast(p.x, p.y + 0.8, p.z, dx, 0, dz, this.reach(w) + 0.6, { noTrees: true });
      if (h && h.kind === 'piece' && mine(h.id)) return (this.piece = h.id);
    }
    return -1;
  }
  smashing(p, w, sp, d, off, out, dt) {
    this.pieceD = d; this.pieceOn = off < 0.2;
    if (w.kind === 'melee') { if (d < this.reach(w) - 0.2 && off < 0.4) { this.pulseT += dt; out.attack = out.attack || this.pulseT % 0.18 < 0.09; } }
    else if (w.kind === 'crossbow') out.attack = out.attack || (d < 3.6 && off < 0.25 && p.nockT <= 0);
  }

  // Turning away from a tree or wall just ahead, toward the clearer side. Returns a turn (radians a second, + is left).
  steerClear(p, world) {
    const G = this.game;
    const look = (off, len) => { const y = G.yaw + off, h = world.raycast(p.x, p.y + 0.75, p.z, -Math.sin(y), 0, -Math.cos(y), len); return h ? h.t : len; };
    const c = look(0, 2.4);
    if (c >= 2.2) return 0;
    const l = look(0.55, 3), r = look(-0.55, 3);
    return (l >= r ? 1 : -1) * 2.4 * (1 - c / 2.4);
  }

  // ---------- the way ----------
  // Where the fight is: the outpost or banner that's being fought over (or still to take), nearest first, kept a while.
  goalNow(p, team) {
    const G = this.game, g = G.g, map = G.world.map;
    if (G.mode === 'conquest') {
      const cq = G.cqv;
      if (!cq || !map.flags) return null;
      let best = null, bs = Infinity;
      map.flags.forEach((f, i) => {
        const own = cq[2 + i * 4], cont = cq[4 + i * 4], by = cq[5 + i * 4];
        let s = this.walk(p.x, p.z, f.x, f.z);
        if (own === team && !cont && by !== 1 - team) s += 90; // ours and quiet
        if (this.goal && this.goal.i === i) s -= 12;
        if (s < bs) { bs = s; best = { x: f.x, z: f.z, r: f.r * (f.cave ? 0.6 : 0.8), i }; }
      });
      return best;
    }
    if (G.stage === 1 && map.outposts && g[7]) {
      let best = null, bs = Infinity;
      map.outposts.forEach((o, i) => {
        if (g[7][i] < 0) return; // taken
        let s = Math.hypot(o.x - p.x, o.z - p.z);
        if (g[8] & (1 << i)) s -= 20; // being fought over
        if (this.goal && this.goal.i === i) s -= 12;
        if (s < bs) { bs = s; best = { x: o.x, z: o.z, r: o.r * 0.7, i }; }
      });
      return best;
    }
    const o = map.objective;
    return o ? { x: o.x, z: o.z, r: o.r * 0.7, i: -1 } : null;
  }

  // The way there, looked for again every second or so. Returns the heading that follows it, and anything breakable
  // standing in its next stretch.
  route(p, team, atk, sp, dt) {
    const G = this.game, world = G.world;
    if (this.t - this.goalAt > 4 || !this.goal) { this.goal = this.goalNow(p, team); this.goalAt = this.t; this.pathT = 0; }
    const goal = this.goal;
    if (!goal) return null;
    const gd = Math.hypot(goal.x - p.x, goal.z - p.z);
    if (gd < goal.r) { this.path = null; this.hop = null; return null; } // there
    this.prepare(world);
    const nav = this.nav;
    // (Over the river, a stop at a time: the near end of a bridge, then its far end.)
    const stop = this.stopFor(p, goal);
    if (!this.stopAt || Math.hypot(stop.x - this.stopAt.x, stop.z - this.stopAt.z) > 1) { this.stopAt = stop; this.pathT = 0; }
    this.pathT -= dt;
    if (this.pathT <= 0 || !this.path) {
      this.pathT = 1.1;
      // (The side storming the fort goes through a wall if that's the way, as long as it carries something that breaks
      // walls; everyone else goes round.)
      const storm = G.mode !== 'conquest' && atk && sp.weapon.kind !== 'bow';
      const wreck = storm ? (sp.weapon.structure >= 2 ? 0.7 : sp.weapon.structure >= 1 ? 1.2 : 3) : 200;
      this.path = nav.path(p.x, p.z, stop.x, stop.z, wreck, 9000, team);
      this.pathI = 1;
    }
    const path = this.path;
    if (!path || path.length < 2) return null;
    while (this.pathI < path.length - 1 && Math.hypot(nav.cx(path[this.pathI]) - p.x, nav.cz(path[this.pathI]) - p.z) < 1.2) this.pathI++;
    // Wandered well off it: look again.
    if (Math.hypot(nav.cx(path[this.pathI]) - p.x, nav.cz(path[this.pathI]) - p.z) > 4) this.pathT = Math.min(this.pathT, 0.1);
    const wi = path[this.pathI], blockers = nav.blockers(wi, team);
    // Ahead to the furthest point that can be walked straight to.
    let li = this.pathI;
    for (let k = this.pathI + 1; k < Math.min(path.length, this.pathI + 5); k++) { if (nav.blockers(path[k], team) || nav.solid[path[k]]) break; li = k; }
    return { yaw: yawTo(nav.cx(path[li]) - p.x, nav.cz(path[li]) - p.z), blockers };
  }

  // ---------- a touch screen: going where the finger says ----------
  // The stick for this frame that walks to the spot (or foe) that was touched, relative to the view, or null with
  // nowhere to go. A new touch picks a new spot. A finger kept down (past a quick tap's length) or slid picks again
  // under it every tenth of a second, so it steers; but one that touched a foe stays on that foe while it's down (the
  // view turns to them, and they'd slide out from under it).
  touchWay(inp, p, team, atk, w, dt) {
    const G = this.game, T = G.input && G.input.kidTouch;
    // A stick (or the keys) pushed takes over from a tap. And nothing's picked while the view is a fly-over (the opening
    // one, or the one at the end): a touch that cuts it short isn't a place to go.
    if (Math.hypot(inp.mx, inp.mz) >= 0.2 || G.introCam || (G.endCam && G.endCam.from)) { if (this.tap) this.clearTap('stick or fly-over'); if (T) this.touchSeq = T.seq; return null; }
    const holding = !!T && T.down && (performance.now() - T.at > 250 || Math.hypot(T.x - T.ox, T.y - T.oy) > 12);
    if (T && T.seq !== this.touchSeq) { this.touchSeq = T.seq; this.repickT = 0.1; this.pickSpot(T.x, T.y, p, team, true); }
    else if (holding && !(this.tap && this.tap.id != null) && (this.repickT -= dt) <= 0) { this.repickT = 0.1; this.pickSpot(T.x, T.y, p, team, false); }
    const tp = this.tap;
    if (!tp) return null;
    const held = !!(T && T.down), fx = G.r && G.r.fx;
    // After a foe: wherever they've got to (and the ring under their feet), until they're out.
    if (tp.id != null) {
      const a = G.r.avatars.get(tp.id);
      if (!a || !a.group.visible || a.deadAt >= 0) { this.clearTap('foe gone'); return null; }
      const q = a.group.position;
      tp.x = q.x; tp.y = q.y; tp.z = q.z;
      if (fx) fx.tapSpot(q.x, q.y, q.z);
    }
    const d = Math.hypot(tp.x - p.x, tp.z - p.z);
    // Close enough: in reach of a foe (or in good bow or crossbow range), or on the spot.
    const near = tp.id != null ? (w.kind === 'melee' ? w.range - 0.15 : w.kind === 'crossbow' ? 7 : 22) : 0.6;
    if (d < near) { if (tp.id == null && !held) this.clearTap('there'); return { sx: 0, sy: 0, blockers: null }; }
    // The way there, over the walking grid as for the way to the fight (by a bridge if the river's between), looked
    // for again now and then, and when the spot moves.
    this.prepare(G.world);
    const nav = this.nav, stop = this.stopFor(p, { x: tp.x, z: tp.z }, tp), last = stop.x === tp.x && stop.z === tp.z;
    const moved = !tp.stop || Math.hypot(stop.x - tp.stop.x, stop.z - tp.stop.z) > 1.2;
    if (!tp.path || (moved && this.t - tp.pathAt > 0.3) || this.t - tp.pathAt > 1.1) {
      tp.stop = { x: stop.x, z: stop.z }; tp.pathAt = this.t;
      const storm = G.mode !== 'conquest' && atk && w.kind !== 'bow';
      const wreck = storm ? (w.structure >= 2 ? 0.7 : w.structure >= 1 ? 1.2 : 3) : 200;
      tp.path = nav.path(p.x, p.z, stop.x, stop.z, wreck, 9000, team) || [];
      tp.pathI = 1;
    }
    const path = tp.path;
    let yaw, blockers = null;
    if (path.length >= 2) {
      while (tp.pathI < path.length - 1 && Math.hypot(nav.cx(path[tp.pathI]) - p.x, nav.cz(path[tp.pathI]) - p.z) < 1.2) tp.pathI++;
      const wi = path[tp.pathI];
      // Wandered well off it: look again.
      if (Math.hypot(nav.cx(wi) - p.x, nav.cz(wi) - p.z) > 4) tp.pathAt = -9;
      // The spot itself can't be stood on (in a wall, a rock): the nearest square that can is as good.
      const end = path[path.length - 1];
      if (last && tp.id == null && tp.pathI >= path.length - 1 && nav.idx(tp.x, tp.z) !== end && Math.hypot(nav.cx(end) - p.x, nav.cz(end) - p.z) < 1) {
        if (!held) this.clearTap('as near as can be');
        return { sx: 0, sy: 0, blockers: null };
      }
      blockers = nav.blockers(wi, team);
      let li = tp.pathI;
      for (let k = tp.pathI + 1; k < Math.min(path.length, tp.pathI + 5); k++) { if (nav.blockers(path[k], team) || nav.solid[path[k]]) break; li = k; }
      // (The last stretch goes straight to the spot: the grid's squares are coarser than a finger.)
      yaw = last && li === path.length - 1 ? yawTo(tp.x - p.x, tp.z - p.z) : yawTo(nav.cx(path[li]) - p.x, nav.cz(path[li]) - p.z);
    } else yaw = yawTo(stop.x - p.x, stop.z - p.z);
    // Easing in to a stop on the spot.
    const k = tp.id != null ? 1 : clamp(d / 1.6, 0.4, 1), a = wrap(G.yaw - yaw);
    return { sx: Math.sin(a) * k, sy: Math.cos(a) * k, blockers };
  }

  // What's under the finger at (cx, cy) on the page: a foe (to go after), or a spot on the ground. fresh: a new touch
  // (the ring springs up, and the way is looked for anew); otherwise the finger kept down, moving the spot along.
  pickSpot(cx, cy, p, team, fresh) {
    const G = this.game, r = G.r, cam = r && r.camera, el = r && r.renderer && r.renderer.domElement, world = G.world;
    if (!cam || !el || !world) return;
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) return;
    const nx = ((cx - b.left) / b.width) * 2 - 1, ny = 1 - ((cy - b.top) / b.height) * 2;
    let spot = this.foeAt(nx, ny, b, cam, team);
    if (!spot) {
      const v = this._v || (this._v = new THREE.Vector3()), o = cam.position;
      v.set(nx, ny, 0.5).unproject(cam).sub(o).normalize();
      const hl = Math.hypot(v.x, v.z) || 1, hx = v.x / hl, hz = v.z / hl;
      const hit = world.raycast(o.x, o.y, o.z, v.x, v.y, v.z, 120);
      let x, y, z, piece = -1;
      const lvl = world.water ? world.water.level : -Infinity;
      if (hit) {
        x = o.x + v.x * hit.t; y = o.y + v.y * hit.t; z = o.z + v.z * hit.t;
        // Down through the water to the bed: where it went into the water is what was touched.
        if (y < lvl && v.y < 0 && o.y > lvl) { const tw = (lvl - o.y) / v.y; x = o.x + v.x * tw; y = lvl; z = o.z + v.z * tw; }
        const q = hit.kind === 'piece' ? world.pieces[hit.id] : null;
        // On the top of something (a bridge's deck, the walkway): that's somewhere to stand. On the side of a wall, a
        // crate or a trunk: the spot just in front of it (and a thing that breaks is the one to break).
        if (hit.kind !== 'terrain' && !(q && y > q.y + q.sy - 0.08)) {
          if (q) piece = hit.id;
          x -= hx * 0.6; z -= hz * 0.6;
          const dn = world.raycast(x, y + 1, z, 0, -1, 0, 8, { noTrees: true });
          y = dn ? y + 1 - dn.t : world.ground(x, z);
        }
      } else {
        // The sky: a good way off that way.
        x = p.x + hx * 30; z = p.z + hz * 30; y = world.ground(x, z);
      }
      // Not into the river: the bank this side of it. (Over deep water only a bridge's deck is somewhere to stand.)
      const dry = (x, z) => { if (!world.deep(x, z)) return true; const h = world.raycast(x, lvl + 2.5, z, 0, -1, 0, 3, { noTrees: true }); return !!h && h.kind === 'piece'; };
      if (!dry(x, z)) {
        const L = Math.hypot(p.x - x, p.z - z), ux = (p.x - x) / (L || 1), uz = (p.z - z) / (L || 1);
        let t = 0;
        while (t < L && !dry(x + ux * t, z + uz * t)) t += 0.5;
        if (t >= L) return;
        x += ux * (t + 0.8); z += uz * (t + 0.8); y = world.ground(x, z); piece = -1;
      }
      spot = { id: null, x, y, z, piece };
    }
    const old = this.tap;
    if (fresh || !old || old.id !== spot.id) this.tap = { ...spot, piece: spot.piece ?? -1, path: null, pathI: 1, pathAt: -9, stop: null, hop: null };
    else Object.assign(old, spot, { piece: spot.piece ?? -1 });
    const fx = r.fx;
    if (fx && fx.tapSpot) fx.tapSpot(spot.x, spot.y, spot.z, fresh);
  }

  // A foe under the finger (nx, ny: where on the picture, -1 to 1), or near enough to it for a small or far one, and in
  // sight. The nearest to the finger, if more than one.
  foeAt(nx, ny, b, cam, team) {
    const G = this.game, v = this._v2 || (this._v2 = new THREE.Vector3()), o = cam.position;
    const f = Math.tan((cam.fov * Math.PI) / 360);
    let best = null, bs = Infinity;
    for (const [id, a] of G.r.avatars) {
      if (id === G.me || a.team === team || !a.group.visible || a.deadAt >= 0) continue;
      const q = a.group.position, dx = q.x - o.x, dy = q.y + 0.8 - o.y, dz = q.z - o.z, D = Math.hypot(dx, dy, dz);
      if (D < 0.3 || D > 70) continue;
      v.set(q.x, q.y + 0.8, q.z).project(cam);
      if (v.z > 1 || v.z < -1) continue; // (behind)
      // How far the finger is from them on the page, against about how big they stand there.
      const tall = (1.3 / D / f) * (b.height / 2);
      const s = Math.hypot(((v.x - nx) * b.width) / 2 / Math.max(44, tall * 0.5), ((v.y - ny) * b.height) / 2 / Math.max(52, tall * 0.7));
      if (s > 1 || s >= bs) continue;
      if (G.world.raycast(o.x, o.y, o.z, dx / D, dy / D, dz / D, Math.max(0, D - 0.6))) continue;
      best = { id, x: q.x, y: q.y, z: q.z }; bs = s;
    }
    return best;
  }

  // ---------- the river (Brackenford) ----------
  // Which bank a spot is on (1 or -1), or the isle (0).
  bank(x, z) {
    const R = this.game.world.map.river;
    if (!R) return 1;
    const v = R.riverV(x, z);
    if (Math.hypot(x / R.isle.rx, v / R.isle.rv) < 1.05) return 0;
    return v > 0 ? 1 : -1;
  }
  // The ways over: each bridge end to end, and the bank at each end.
  hops() {
    const map = this.game.world.map;
    if (this._hops && this._hops.map === map) return this._hops.list;
    const list = [];
    for (const b of map.bridges || []) {
      const a = { x: b.x, z: b.z0 - 1.6 }, c = { x: b.x, z: b.z1 + 1.6 };
      const sa = this.bank(a.x, a.z), sc = this.bank(c.x, c.z);
      if (sa === 0) a.z = b.z0 - 0.4; if (sc === 0) c.z = b.z1 + 0.4;
      list.push({ from: a, to: c, fs: sa, ts: sc, b }, { from: c, to: a, fs: sc, ts: sa, b });
    }
    this._hops = { map, list };
    return list;
  }
  // How far it is to walk, round by a bridge if the river's between.
  walk(x, z, tx, tz) {
    if (!this.game.world.map.river) return Math.hypot(tx - x, tz - z);
    const a = this.bank(x, z), b = this.bank(tx, tz);
    if (a === b) return Math.hypot(tx - x, tz - z);
    let best = Infinity;
    for (const h of this.hops()) if (h.fs === a) best = Math.min(best, Math.hypot(h.from.x - x, h.from.z - z) + Math.hypot(tx - h.to.x, tz - h.to.z) + (h.ts !== b ? 25 : 0));
    return best;
  }
  // The next stop toward the goal: the goal itself, or with the river between, the near end of the best bridge, then
  // its far end.
  stopFor(p, goal, st = this) {
    if (!this.game.world.map.river) return goal;
    const here = this.bank(p.x, p.z), there = this.bank(goal.x, goal.z);
    if (st.hop) {
      const h = st.hop, b = h.b, onDeck = Math.abs(p.x - b.x) < b.w / 2 + 0.3 && p.z > b.z0 - 0.5 && p.z < b.z1 + 0.5;
      if (Math.hypot(h.to.x - p.x, h.to.z - p.z) < 2.2 || this.t > h.until || (here === there && !onDeck)) st.hop = null;
      else if (onDeck || Math.hypot(h.from.x - p.x, h.from.z - p.z) < 2.2) { h.on = true; return h.to; }
      else return h.on ? h.to : h.from;
    }
    if (here === there) return goal;
    let best = null, bd = Infinity;
    for (const h of this.hops()) {
      if (h.fs !== here) continue;
      const d = Math.hypot(h.from.x - p.x, h.from.z - p.z) + Math.hypot(goal.x - h.to.x, goal.z - h.to.z) + (h.ts !== there ? 12 : 0);
      if (d < bd) { bd = d; best = h; }
    }
    if (!best) return goal;
    st.hop = { ...best, on: false, until: this.t + 40 };
    return best.from;
  }

  // Paw prints stepping out along the way, from just ahead to a dozen metres on, over and over.
  prints(p, dt) {
    const G = this.game, nav = this.nav, path = this.path, fx = G.r.fx;
    if (!nav || !path || !fx || !fx.guidePrint) return;
    if ((this.printT -= dt) > 0) return;
    this.printT = 0.12;
    this.printS = this.printS > 12 ? 2 : this.printS + 0.95;
    // Walk the path that far from here.
    let x = p.x, z = p.z, left = this.printS;
    for (let k = this.pathI; k < path.length; k++) {
      const nx = nav.cx(path[k]), nz = nav.cz(path[k]), d = Math.hypot(nx - x, nz - z);
      if (d >= left) {
        const fx2 = x + ((nx - x) / d) * left, fz2 = z + ((nz - z) / d) * left;
        if (G.world.deep(fx2, fz2)) return; // (not on the water under a bridge)
        this.side = -this.side;
        fx.guidePrint(fx2, fz2, yawTo(nx - x, nz - z), this.side);
        return;
      }
      left -= d; x = nx; z = nz;
    }
    this.printS = 99; // (past the end: start again from the near end)
  }

  // ---------- standing still ----------
  idle(p, team, g, atk, tgt, smash, m, out, dt) {
    const G = this.game, world = G.world;
    if (tgt || smash >= 0 || m >= 0.2 || !g || g[2] === 'end') { this.idleT = 0; this.mendYaw = null; return; }
    this.idleT += dt;
    if (this.idleT < 0.4) return;
    // A friend on the ground close by: turn to them and help them up.
    let f = null, fd = DOWN.reach + 0.1;
    for (const q of G.fallen) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < fd && Math.abs(q.y - p.y) < 1.4) { fd = d; f = q; } }
    if (f) {
      const yw = yawTo(f.x - p.x, f.z - p.z);
      out.dyaw += ease(G.yaw, yw, dt, 8, 4);
      out.build = Math.abs(wrap(yw - G.yaw)) < 1 || fd < 0.6;
      return;
    }
    // Defending: a broken or battered wall in reach, mended. (Looked for all round, now and then.)
    const defend = G.mode === 'conquest' || !atk;
    if (!defend) return;
    if ((this.mendT -= dt) <= 0) {
      this.mendT = 0.35; this.mendYaw = null;
      for (const off of [0, 0.8, -0.8, 1.6, -1.6, Math.PI]) if (world.mendTarget({ x: p.x, y: p.y, z: p.z, yaw: G.yaw + off }) >= 0) { this.mendYaw = G.yaw + off; break; }
    }
    if (this.mendYaw == null) return;
    out.dyaw += ease(G.yaw, this.mendYaw, dt, 8, 4);
    out.build = Math.abs(wrap(this.mendYaw - G.yaw)) < 0.5;
  }

  // Over deep water nothing holds you up but a bridge: a step that would go off its edge goes along it instead.
  keepDry(p, out) {
    const G = this.game, world = G.world;
    if (!world.water) return;
    const yaw = G.yaw + out.dyaw, sy = Math.sin(yaw), cy = Math.cos(yaw);
    const wx = -sy * out.mz + cy * out.mx, wz = -cy * out.mz - sy * out.mx, l = Math.hypot(wx, wz);
    if (l < 0.05) return;
    const ok = (dx, dz) => {
      const x = p.x + dx * (p.r + 0.75), z = p.z + dz * (p.r + 0.75);
      return !world.deep(x, z) || !!world.raycast(x, p.y + 0.6, z, 0, -1, 0, 1.6, { noTrees: true });
    };
    const dx = wx / l, dz = wz / l;
    if (ok(dx, dz)) return;
    for (const r of [0.5, -0.5, 1.0, -1.0, 1.4, -1.4]) {
      const c = Math.cos(r), s = Math.sin(r), rx = dx * c - dz * s, rz = dx * s + dz * c;
      if (!ok(rx, rz)) continue;
      const k = l * Math.cos(r);
      out.mz = (-sy * rx - cy * rz) * k; out.mx = (cy * rx - sy * rz) * k;
      return;
    }
    out.mz = 0; out.mx = 0;
  }
}
