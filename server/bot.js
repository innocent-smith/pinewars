// Bots: they press the same buttons a player would (move, aim, attack, block, ability), so they obey
// the same rules. Attackers walk the cheapest route to the banner and smash through anything in the
// way; defenders hold posts inside the fort and engage whoever comes near. They know only what they could:
// foes in front of them with nothing in between (noticed after a moment), where they last saw one, and which
// way a blow came from.
import { SPECIES, EYE_H, MEND, DOWN, SIGHT, KICK, BAR, RIPOSTE, CHEER, TURNS, GUARD, LUNGE, CRUSH, WITS, swingDef, lungeFor } from '../shared/species.js';
import { BTN } from '../shared/sim.js';
import { RAM, along, ends, fromRam } from '../shared/ram.js';
import { SWARM } from '../shared/pickups.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const rnd = (a, b) => a + Math.random() * (b - a);
const MEMORY = 3; // seconds a foe who's slipped out of sight is remembered

export class Bot {
  constructor(game, id) {
    this.game = game; this.id = id;
    this.yaw = 0; this.pitch = 0;
    this.err = 0; this.errP = 0; this.errT = 0;
    this.scanT = 0; this.target = null;
    this.path = null; this.pathI = 0; this.repathT = 0; this.goal = null;
    this.stuckT = 0; this.lastX = 0; this.lastZ = 0; this.unstickT = 0;
    this.strafe = 1; this.strafeT = 0;
    this.blockUntil = 0; this.seenSwing = -1; this.ripAt = 0; // ripAt: when to hit back after guarding a blow
    this.t = 0; this.post = null; this.foxDraw = 0.85; this.jumpT = 0;
    this.chainN = -1; this.chainWant = true; this.lungeUntil = 0; this.rerouteAt = 0;
    this.homeX = rnd(-2, 2); this.homeZ = rnd(-2, 2);
    this.job = null; this.jobT = 0; this.jobStart = 0; this.gaveUp = new Map(); // the wall piece this bot is off to mend
    this.known = new Map(); // foes it has seen: id -> { first, need, sure, last, x, y, z, vx, vz, spawnN, spare }
    this.seeing = false; this.seeT = 0;  // whether its target is in view right now
    this.alarm = null;                   // struck from somewhere: turn that way
    this.watchT = 0; this.watchAt = null; this.glance = 0; this.glanceT = rnd(1, 4);
    this.tend = 0; this.tendT = 0; this.downWait = 0; this.arrowT = 0; this.drawSeen = -1;
  }

  get P() { return this.game.players.get(this.id); }

  onSpawn() {
    const P = this.P;
    this.hop = null;
    this.yaw = P.st.yaw; this.pitch = 0; this.path = null; this.goal = null; this.target = null; this.post = null;
    // A defender back at an outpost's garrison looks after that outpost first.
    const g = this.game;
    if (!g.cq && g.stage === 1 && !g.isAttacker(P)) {
      let bd = 14; this.postI = null;
      g.map.outposts.forEach((o, i) => { const d = Math.hypot(o.x - P.st.x, o.z - P.st.z); if (!g.posts[i].taken && d < bd) { bd = d; this.postI = i; this.postAt = this.t + 3; } });
    }
    this.lastX = P.st.x; this.lastZ = P.st.z; this.stuckT = 0; this.job = null;
    this.wall = null; this.wallT = 0; this.climbT = 0;
    this.known.clear(); this.alarm = null; this.seeing = false; this.tend = 0; this.watchAt = null;
    // Now and then a bot changes species between lives.
    if (Math.random() < 0.25) {
      const others = [...g.players.values()].filter((Q) => Q !== P && Q.team === P.team).map((Q) => Q.want || Q.st.species);
      P.want = pickSpecies(g.isAttacker(P), others);
    }
  }

  think(dt) {
    const g = this.game, P = this.P, st = P.st, sp = SPECIES[st.species];
    this.t += dt;
    const cmd = { mx: 0, mz: 0, yaw: this.yaw, pitch: this.pitch, b: 0 };
    // (In Conquest everyone is out to take banners.)
    const atk = g.cq ? true : g.isAttacker(P);

    if ((this.errT -= dt) <= 0) {
      this.errT = rnd(0.4, 0.8);
      // (A bow's is wider than it was: a bot's arrows were landing six times in ten, far surer than a person's.)
      const k = sp.weapon.kind === 'bow' ? 0.055 : 0.07;
      this.err = rnd(-k, k); this.errP = rnd(-k, k) * 0.6;
    }
    if ((this.strafeT -= dt) <= 0) { this.strafeT = rnd(0.6, 1.6); this.strafe = Math.random() < 0.5 ? -1 : 1; }

    if (st.down) return this.crawl(cmd, dt);

    if (g.phase === 'prep' && atk) {
      // Wait at camp, looking toward the fort (or the river): stretch the legs a little, then crowd up to the ribbons.
      const pen = g.cq ? g.map.pens[P.team] : g.map.pen, toward = g.cq ? -Math.sign(pen.z) : -1;
      if ((this.millT = (this.millT ?? rnd(0.3, 2)) - dt) <= 0) {
        const go = g.phaseT < 3.2;
        this.millT = go ? 9 : rnd(1.6, 3.6);
        this.mill = go ? { x: pen.x + rnd(-7.5, 7.5), z: pen.z + toward * (pen.r - rnd(2.2, 4.2)) } : { x: pen.x + rnd(-9, 9), z: pen.z + toward * rnd(-1, 10) };
      }
      if (this.mill && Math.hypot(this.mill.x - st.x, this.mill.z - st.z) > 0.7) { this.face(this.mill.x, this.mill.z, st.y + EYE_H, dt, cmd, 5); this.steer(this.mill.x, this.mill.z, cmd, 0.6); }
      else if (g.cq) this.face(0, 0, st.y + 2, dt, cmd, 5);
      else this.face(0, -20, st.y + 2, dt, cmd, 5);
      return cmd;
    }
    if (g.phase === 'end') return cmd;

    if ((this.scanT -= dt) <= 0) { const gap = this.alarm ? 0.1 : rnd(0.2, 0.32); this.scanT = gap; this.look(atk); this.target = this.pickTarget(atk); }
    let T = this.target != null ? g.players.get(this.target) : null;
    if (T && (!T.alive || T.team === P.team)) T = null;
    // Is it still in view? Looked at afresh ten times a second.
    if (T && (this.seeT -= dt) <= 0) { this.seeT = 0.1; this.seeing = this.canSee(T); if (this.seeing) this.note(T); }
    if (!T) this.seeing = false;
    const K = T && this.known.get(T.id);
    if (T && !K) T = null;
    // Once inside the walls, attackers go for the banner and only fight what's right on them.
    // (And while the outposts stand, attackers in the ring they're taking stay in it.)
    const o = g.cq ? null : this.ring().o, inRing = o && (g.stage === 1 ? Math.hypot(st.x - o.x, st.z - o.z) < o.r - 0.5 : st.z < g.map.fort.z1 - 1 && Math.hypot(st.x - o.x, st.z - o.z) < 16);
    if (T && atk && inRing && Math.hypot(K.x - st.x, K.z - st.z) > 3.5 && sp.weapon.kind === 'melee') T = null;
    // So do the ones seeing to the ram.
    const ramJ = this.ramJ = g.cq ? -1 : this.ramJob(atk);
    if (ramJ >= 0) this.job = null;
    if (T && ramJ >= 0 && Math.hypot(K.x - st.x, K.z - st.z) > (atk ? 3.5 : 2.5)) T = null;
    // A foe it can't see right now is only where it was last seen.
    const V = T && this.seeing ? T : null;
    if (this.startled(V, cmd, dt)) { /* turning to see who struck it */ }
    else if (this.helpUp(V, cmd, dt, atk)) { /* getting a friend up */ }
    else if (!atk && sp.weapon.kind === 'bow' && this.manWall(V, cmd, dt)) { /* up on the walkway */ }
    else if (ramJ < 0 && !atk && sp.ability.id === 'barricade' && this.plug(V, cmd, dt)) { /* barricading a breach */ }
    else if (ramJ < 0 && (!atk || this.cqMender()) && this.mend(V, cmd, dt)) { /* busy mending the wall */ }
    else if (V) this.fight(V, cmd, dt, atk);
    else if (ramJ >= 0) this.atRam(ramJ, atk, cmd, dt);
    else if (T) this.hunt(T, K, cmd, dt, atk);
    else this.travel(this.goalFor(atk), cmd, dt, atk);
    this.shunBees(cmd);

    // Holding a spot on the wall isn't being stuck.
    if (this.held) { this.held = false; this.stuckT = this.unstickT = 0; }
    // Unstick: no progress for a while while trying to move.
    const moved = Math.hypot(st.x - this.lastX, st.z - this.lastZ);
    if ((cmd.mx || cmd.mz) && !this.smashing) {
      this.stuckT = moved < 0.04 ? this.stuckT + dt : Math.max(0, this.stuckT - dt * 2);
      if (this.stuckT > 1.2) { this.unstickT = 0.7; this.stuckT = 0; this.repathT = 0; this.strafe = -this.strafe; }
    } else this.stuckT = 0;
    if (this.unstickT > 0) { this.unstickT -= dt; cmd.mx = this.strafe; cmd.mz = -0.4; if (Math.random() < 0.1) cmd.b |= BTN.jump; }
    this.lastX = st.x; this.lastZ = st.z;
    return cmd;
  }

  // ---- the bees out of a thrown hive (shared/pickups.js) ----
  // Bots leave the things lying about to the players: they don't pick them up or throw them. But nobody stands about
  // in a swarm of bees: out of it, the shortest way.
  shunBees(cmd) {
    const P = this.P, st = P.st;
    for (const s of this.game.swarms) {
      const dx = st.x - s.x, dz = st.z - s.z, d = Math.hypot(dx, dz);
      if (s.team === P.team || d > SWARM.r + 0.8 || Math.abs(st.y + 0.8 - s.y) > 3) continue;
      const a = d > 0.2 ? Math.atan2(dz, dx) : this.id;
      this.steer(st.x + Math.cos(a) * 4, st.z + Math.sin(a) * 4, cmd, 1);
      return;
    }
  }

  // ---- perception ----
  // Take in what's in front: a foe has to be in view a moment to be noticed, longer at the edge of sight or far off.
  look(atk) {
    const g = this.game, P = this.P, st = P.st, range = this.range(atk);
    for (const Q of g.players.values()) {
      if (Q.team === P.team) continue;
      const K = this.known.get(Q.id);
      if (!Q.alive || (K && K.spawnN !== Q.spawnN)) { this.known.delete(Q.id); if (!Q.alive) continue; }
      const d = Math.hypot(Q.st.x - st.x, Q.st.z - st.z);
      if (d <= range && this.canSee(Q)) this.note(Q, d / range);
      else if (K && this.t - K.last > (K.sure ? MEMORY : 0.6)) this.known.delete(Q.id);
    }
  }

  range(atk) { return SPECIES[this.P.st.species].weapon.kind === 'bow' ? 42 : atk ? 15 : 24; }

  // Seen just now.
  note(Q, far = 0) {
    const q = Q.st;
    let K = this.known.get(Q.id);
    if (!K || K.spawnN !== Q.spawnN) {
      const off = this.angleTo(q.x, q.z) / SIGHT.half;
      K = { first: this.t, need: (0.08 + 0.4 * off * off + 0.35 * far) * (this.alarm ? 0.4 : 1), sure: false, spawnN: Q.spawnN, spare: Math.random() < (this.game.isAttacker(this.P) ? 0.6 : 0.5) };
      this.known.set(Q.id, K);
    }
    if (!K.sure && this.t - K.first >= K.need) K.sure = true;
    K.last = this.t; K.looked = 0; K.x = q.x; K.y = q.y; K.z = q.z; K.vx = q.vx; K.vz = q.vz;
  }

  // Does it know (not just guess) that this foe is about?
  knows(Q) { const K = this.known.get(Q.id); return Q.alive && K && K.sure && !Q.st.down ? K : null; }

  // Who to go for, of those it has noticed.
  pickTarget(atk) {
    const g = this.game, P = this.P, st = P.st;
    const o = g.cq ? g.map.objective : this.ring().o, melee = SPECIES[st.species].weapon.kind === 'melee';
    let best = null, bs = 1e9;
    for (const [id, K] of this.known) {
      const Q = g.players.get(id);
      if (!Q || !Q.alive || Q.team === P.team || !K.sure) continue;
      // (In Conquest, one inside its own camp can't be reached.)
      if (g.cq) { const pen = g.map.pens[Q.team]; if (Math.hypot(K.x - pen.x, K.z - pen.z) < pen.r + 1) continue; }
      const d = Math.hypot(K.x - st.x, K.z - st.z);
      let score = d;
      // A foe on the ground is left be, unless it's right here, nobody else is about, and it's that sort of bot.
      if (Q.st.down) { if (K.spare || d > 3.4 || this.t - K.last > 1) continue; score += 40; }
      if (!atk && Math.hypot(K.x - o.x, K.z - o.z) < o.r + 2) score -= 12; // defenders mind the banner (or the outpost) first
      if (atk && (Q.st.build >= 0 || Q.st.help)) score -= 6; // whoever's putting the wall, or a friend, back up
      if (this.target === id) score -= 3; // stick with a target
      if (melee && !Q.st.down && g.turnTaken(id, P)) score += TURNS.spread; // one of ours is at them already: look for another
      if (this.t - K.last > 0.5) score += 8; // someone in view comes before someone who isn't
      if (score < bs) { bs = score; best = id; }
    }
    return best;
  }

  // How far round from where it's facing a spot is.
  angleTo(x, z) { const st = this.P.st; return Math.abs(wrap(Math.atan2(-(x - st.x), -(z - st.z)) - st.yaw)); }

  // In front of it, with nothing in the way (of their head or their body).
  canSee(Q) {
    const g = this.game, st = this.P.st, q = Q.st;
    if (this.angleTo(q.x, q.z) > SIGHT.half) return false;
    const ex = st.x, ey = st.y + EYE_H, ez = st.z, arrow = SPECIES[st.species].weapon.kind === 'bow';
    for (const s of g.smokes) if (segSphere(ex, ey, ez, q.x, q.y + 0.9, q.z, s.x, s.y, s.z, s.r * 0.9)) return false;
    for (const h of q.down ? [0.4] : [1.0, 1.4]) {
      const dx = q.x - ex, dy = q.y + h - ey, dz = q.z - ez, d = Math.hypot(dx, dy, dz);
      if (d < 1.2 || !g.world.raycast(ex, ey, ez, dx / d, dy / d, dz / d, d - 0.5, { arrow })) return true;
    }
    return false;
  }

  // Struck (or its guard was): it knows which way that came from, though not who or how far.
  onHurt(P, o, guarded) {
    const st = this.P.st;
    // A blow held on the guard: hit straight back, a beat later, more often than not; otherwise keep the guard up
    // a moment (a press while the chance to riposte lasts would riposte anyway).
    if (guarded && o.melee && SPECIES[st.species].weapon.kind === 'melee') {
      if (Math.random() < WITS.hitBack) this.ripAt = this.t + rnd(...WITS.rip);
      else { this.ripAt = 0; this.blockUntil = Math.max(this.blockUntil, this.t + RIPOSTE.window + 0.05); }
    }
    // Struck by a blade from in front, it reels (REEL) and can't swing back in time: most often the guard goes up to
    // meet the next blow, and it may hit back off that.
    if (!guarded && o.melee && o.facing > GUARD.face && SPECIES[st.species].block && !st.guardOut && Math.random() < WITS.struck) { this.blockUntil = Math.max(this.blockUntil, this.t + rnd(...WITS.guardFor)); this.lungeUntil = 0; }
    if (!o.from || (P && P.team === this.P.team)) return;
    const [x, z] = o.from;
    if (this.angleTo(x, z) < SIGHT.half * 0.8 && (guarded || this.seeing)) return; // it's looking that way already
    // Locked in a fight with someone else at arm's length, it may not look round at once.
    const T = this.target != null && this.seeing ? this.game.players.get(this.target) : null;
    if (T && T.alive && T !== P && Math.hypot(T.st.x - st.x, T.st.z - st.z) < 3 && Math.random() < 0.5) return;
    const at = this.t + rnd(0.2, 0.4);
    this.alarm = { x, z, at, until: at + 1.5 };
  }

  // Its own blow was guarded: the combo is over. Half the time it gets its guard up as soon as the swing is done,
  // ready for the answer.
  onFoiled() {
    const st = this.P.st, w = SPECIES[st.species].weapon;
    if (w.kind !== 'melee' || Math.random() >= 0.5) return;
    const d = swingDef(w, st.combo);
    this.blockUntil = Math.max(this.blockUntil, this.t + Math.max(0, d.windup + d.recover - st.swing) + rnd(0.25, 0.45));
  }

  onDown() { this.alarm = null; this.target = null; this.seeing = false; this.known.clear(); this.downWait = rnd(3.5, 6.5); this.tend = 0; this.job = null; }
  onUp() { this.path = null; this.scanT = 0; this.yaw = this.P.st.yaw; this.alarm = null; }

  startled(V, cmd, dt) {
    const A = this.alarm;
    if (!A) return false;
    if (this.t > A.until || this.angleTo(A.x, A.z) < 0.15) { if (this.t > A.until || this.t > A.at + 0.3) this.alarm = null; if (V) return false; }
    if (this.t < A.at || !this.alarm) return false;
    const st = this.P.st;
    this.smashing = false;
    this.face(A.x, A.z, st.y + EYE_H, dt, cmd, 5);
    cmd.mx = this.strafe * 0.5;
    return true;
  }

  // Lost sight of them: go and look where they were last seen, heading the way they were going.
  hunt(T, K, cmd, dt, atk) {
    const st = this.P.st, ago = this.t - K.last, lead = Math.min(0.5, ago);
    const x = K.x + K.vx * lead, z = K.z + K.vz * lead, d = Math.hypot(x - st.x, z - st.z);
    const bow = SPECIES[st.species].weapon.kind === 'bow';
    // There, and no sign of them: a look to either side, then forget it.
    if (K.looked || d < 1.4 || (bow && ago > 1)) {
      if (!K.looked) { K.looked = this.t; K.way = st.yaw; K.turn = Math.random() < 0.5 ? -1 : 1; }
      const u = this.t - K.looked, a = K.way + K.turn * Math.sin(u * 3.2) * 1.5;
      if (u > 1.9) { this.known.delete(T.id); return; }
      this.smashing = false;
      this.face(st.x - Math.sin(a) * 6, st.z - Math.cos(a) * 6, st.y + EYE_H, dt, cmd, 5);
      if (bow && st.draw > 0) cmd.b |= BTN.attack;
      return;
    }
    if (!bow && d > 9) { this.travel({ x, z }, cmd, dt, atk); return; }
    this.smashing = false;
    this.face(x, z, K.y + 1, dt, cmd);
    if (!bow && d > 1.2 && (atk || this.mayGo(x, z, 8))) this.steer(x, z, cmd);
    if (bow && st.draw > 0) cmd.b |= BTN.attack; // keep it drawn
  }

  // ---- on the ground ----
  // Crawl toward a friend who's coming, or the nearest one standing; give up after a while if nobody is.
  crawl(cmd, dt) {
    const g = this.game, P = this.P, st = P.st;
    this.yaw = st.yaw;
    let best = null, bd = 18, coming = P.revive > 0;
    for (const Q of g.players.values()) {
      if (Q === P || !Q.alive || Q.st.down || Q.team !== P.team) continue;
      const d = Math.hypot(Q.st.x - st.x, Q.st.z - st.z);
      if (Q.bot && Q.bot.tend === P.id) { coming = true; if (d < bd) { bd = d - 20; best = Q; } }
      else if (d < bd) { bd = d; best = Q; }
    }
    if (coming) this.downWait = Math.max(this.downWait, 1.5); else this.downWait -= dt;
    if (best) { this.face(best.st.x, best.st.z, st.y + 1, dt, cmd, 2.5); if (P.revive <= 0 && Math.hypot(best.st.x - st.x, best.st.z - st.z) > 1.2) cmd.mz = 1; }
    if (this.downWait <= 0 && st.downA > 1) cmd.b |= BTN.jump; // give up
    return cmd;
  }

  // A friend on the ground near by, and no foe on top of us: go and get them up (players first; one bot to a friend).
  helpUp(V, cmd, dt, atk) {
    const g = this.game, P = this.P, st = P.st, ring = g.cq ? null : this.ring(), o = g.cq ? (this.cqFlag != null ? g.map.flags[this.cqFlag] : { x: 1e6, z: 1e6, r: 0 }) : ring.o;
    if (g.phase !== 'live' || (V && Math.hypot(V.st.x - st.x, V.st.z - st.z) < 5.5)) { this.tend = 0; return false; }
    if ((this.tendT -= dt) <= 0) {
      this.tendT = rnd(0.3, 0.6);
      let best = 0, bs = 1e9;
      const F = g.map.fort, danger = !g.cq && ring.danger, onBanner = atk && Math.hypot(st.x - o.x, st.z - o.z) < o.r;
      for (const f of g.fallen[P.team]) {
        const Q = g.players.get(f.id);
        if (!Q || !Q.alive || !Q.st.down) continue;
        // (A player who has just called for help is heard from further off.)
        const d = Math.hypot(f.x - st.x, f.z - st.z), max = onBanner ? 4 : Q.bot ? 8 : g.time - (Q.calledAt ?? -9) < CHEER.heard ? CHEER.call : 16;
        if (d > max || Math.abs(f.y - st.y) > 3 || d / 4 > Q.downT) continue;
        if (Q.helper && Q.helper !== P.id) continue;
        // The banner comes first, and defenders don't stray outside the walls for another bot.
        if (!atk && danger && Math.hypot(f.x - o.x, f.z - o.z) > o.r - 0.5) continue;
        if (!atk && Q.bot && d > 4 && g.stage !== 1 && !(f.x > F.x0 && f.x < F.x1 && f.z > F.z0 && f.z < F.z1)) continue;
        let taken = false;
        for (const R of g.players.values()) if (R.bot && R.bot !== this && R.alive && !R.st.down && R.bot.tend === f.id) { taken = true; break; }
        if (taken) continue;
        // Not with a foe it knows of standing over them.
        let guarded = false;
        for (const R of g.players.values()) if (R.team !== P.team) { const K = this.knows(R); if (K && this.t - K.last < 1.5 && Math.hypot(K.x - f.x, K.z - f.z) < 4) { guarded = true; break; } }
        if (guarded) continue;
        const s = d - (Q.bot ? 0 : 8) - (this.tend === f.id ? 4 : 0);
        if (s < bs) { bs = s; best = f.id; }
      }
      this.tend = best;
    }
    if (!this.tend) return false;
    const Q = g.players.get(this.tend);
    if (!Q || !Q.alive || !Q.st.down) { this.tend = 0; return false; }
    const d = Math.hypot(Q.st.x - st.x, Q.st.z - st.z);
    if (d > 3) { this.travel({ x: Q.st.x, z: Q.st.z }, cmd, dt, atk); return true; }
    this.smashing = false; this.held = true;
    const off = this.face(Q.st.x, Q.st.z, Q.st.y + 0.3, dt, cmd);
    if (d > 1.3) this.steer(Q.st.x, Q.st.z, cmd);
    if (d < DOWN.reach && off < 0.9) cmd.b |= BTN.build;
    return true;
  }

  // ---- keeping watch ----
  // Standing at a post: look about. Defenders mostly watch the gate and any breach; the rest is glances all round.
  watch(cmd, dt, atk) {
    const g = this.game, st = this.P.st, F = g.map.fort;
    if ((this.watchT -= dt) <= 0 || !this.watchAt) {
      this.watchT = rnd(1.4, 3.6);
      const holes = atk ? [] : g.brokenSince.filter((id) => g.world.pieces[id].wall && g.world.pieces[id].k !== 'door');
      const r = Math.random();
      // Guarding an outpost: mostly watch the way the attackers come.
      if (!atk && !g.cq && g.stage === 1) { const o = this.ring().o; this.watchAt = r < 0.7 ? [o.x + rnd(-10, 10), o.z + rnd(10, 20)] : [st.x + rnd(-12, 12), st.z + rnd(-12, 12)]; }
      else if (!atk && r < 0.3) this.watchAt = [rnd(-2, 2), F.z1];
      else if (!atk && r < 0.6 && holes.length) { const p = g.world.pieces[holes[Math.floor(Math.random() * holes.length)]]; this.watchAt = [p.x, p.z]; }
      else { const a = st.yaw + rnd(-3.1, 3.1); this.watchAt = [st.x - Math.sin(a) * 12, st.z - Math.cos(a) * 12]; }
    }
    this.face(this.watchAt[0], this.watchAt[1], st.y + EYE_H, dt, cmd, 2.6);
  }

  // ---- archers on the wall ----
  // Some of the defending archers, some of the time, climb to the walkway behind the south wall and shoot from
  // there; they come down when the banner's in danger, or after a spell to let someone else see to it.
  manWall(T, cmd, dt) {
    const g = this.game, st = this.P.st, F = g.map.fort, top = F.floor + 2.05;
    const onDeck = st.y > top - 0.4 && st.z > F.z1 - 2.3 && st.z < F.z1 && Math.abs(st.x) > 6;
    const o = g.map.objective;
    // (Nobody goes up while the outposts stand: the defenders are all out in the field.)
    let needed = g.stage === 1 || g.contested || g.progress > 0.2;
    // Anyone it knows to be closing on the banner brings it down (unless there are plenty at home already).
    if (!needed) { let foes = 0, mates = 0; for (const Q of g.players.values()) if (Q.alive && !Q.st.down) { if (Q.team !== this.P.team) { const K = this.knows(Q); if (K && Math.hypot(K.x - o.x, K.z - o.z) < o.r + 5) foes++; } else if (Math.hypot(Q.st.x - o.x, Q.st.z - o.z) < o.r + 4) mates++; } needed = foes > mates; }
    if ((this.wallT -= dt) <= 0) {
      this.wallT = rnd(18, 34);
      let up = 0, sides = 0;
      for (const Q of g.players.values()) if (Q.bot && Q.bot !== this && Q.alive && Q.team === this.P.team && Q.bot.wall) { up++; sides += Q.bot.wall.s; }
      // At most two up there, one each side of the gate if they can; a bit over half take a turn.
      if (up < 2 && Math.random() < 0.6) { const s = onDeck ? Math.sign(st.x) : sides > 0 ? -1 : sides < 0 ? 1 : Math.random() < 0.5 ? -1 : 1; this.wall = { s, x: s * rnd(8.6, 15.5) }; this.climbT = 0; this.wallT = rnd(30, 55); }
      else this.wall = null;
    }
    if (!this.wall || needed) {
      if (!onDeck) return false;
      // Down: hop off the back of the walkway into the yard.
      this.smashing = false;
      this.face(st.x, st.z - 4, st.y + EYE_H - 1, dt, cmd); this.steer(st.x, st.z - 4, cmd);
      return true;
    }
    const W = this.wall, near = T && T.alive ? Math.hypot(T.st.x - st.x, T.st.z - st.z) : 99;
    if (!onDeck) {
      // A foe at arm's length on the way up is dealt with first.
      if (near < 14) return false;
      if ((this.climbT += dt) > 22) { this.wall = null; this.wallT = rnd(15, 25); return false; }
      const sx = W.s * 7.2, foot = F.z1 - 5.1, stairs = Math.abs(st.x - sx) < 0.75 && st.z > foot - 0.6 && st.z < F.z1 - 1.5;
      if (!stairs && Math.hypot(st.x - sx, st.z - foot) > 0.7) { this.travel({ x: sx, z: foot }, cmd, dt, false); if (Math.hypot(st.x - sx, st.z - foot) < 2) this.steer(sx, foot, cmd); return true; }
      this.smashing = false;
      this.face(sx, F.z1 + 4, st.y + EYE_H, dt, cmd); this.steer(sx + (sx - st.x), F.z1 - 1.2, cmd);
      return true;
    }
    // On the walkway: up against the wall at our spot, stepping along it now and then, shooting whoever's in view.
    this.climbT = 0; this.smashing = false; this.held = true;
    const lo = 8.4, hi = 16.6, z = F.z1 - 0.72;
    if (T && T.alive) {
      this.fightBow(T, cmd, dt, Math.max(8, Math.min(29, near)));
      cmd.mx = cmd.mz = 0;
      const tx = Math.max(lo, Math.min(hi, Math.abs(W.x) + this.strafe * 0.9)) * W.s;
      this.steer(tx, z, cmd, Math.hypot(tx - st.x, z - st.z) > 0.3 ? 0.6 : 0);
    } else {
      if ((this.watchT -= dt) <= 0) { this.watchT = rnd(1.2, 3); this.glance = rnd(-16, 16); }
      this.face(st.x + W.s * 2 + this.glance, F.z1 + 25, st.y, dt, cmd, 2.6);
      if (Math.hypot(W.x - st.x, z - st.z) > 0.3) this.steer(W.x, z, cmd, 0.7);
    }
    return true;
  }

  // ---- mending ----
  // Defenders with no attacker inside near them look after the walls, three at most so the rest keep watch: the
  // gate comes first (put back up between waves, and braced from inside while it's being hammered), then any
  // breach near them that attackers aren't coming through.
  mend(T, cmd, dt) {
    const g = this.game, P = this.P, st = P.st, w = g.world, F = g.map.fort;
    // (While the outposts stand, only those near the wall see to it, and not while their outpost is under attack.)
    const busy = SPECIES[st.species].weapon.kind === 'bow' || g.phase !== 'live' || (!g.cq && (this.ring().danger || (g.stage === 1 && st.z > F.z1 + 10))) || this.foeInside(16)
      || (T && T.alive && Math.hypot(T.st.x - st.x, T.st.z - st.z) < 7);
    if (busy) { this.job = null; return false; }
    if (this.job != null && !this.needs(this.job)) { this.job = null; this.jobT = 0; }
    if (this.job != null && this.t - this.jobStart > 16) { this.gaveUp.set(this.job, this.t + 8); this.job = null; }
    if ((this.jobT -= dt) <= 0) {
      this.jobT = rnd(0.4, 0.8);
      const job = this.pickJob();
      if (job !== this.job) { this.job = job; this.jobStart = this.t; }
    }
    if (this.job == null) return false;
    const p = w.pieces[this.job];
    let side;
    if (!F) {
      // Conquest: work from the side facing the banner (the inside of the yard).
      const f = g.map.flags[this.cqFlag ?? 0], dx = f.x - p.x, dz = f.z - p.z;
      side = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
    } else side = Math.abs(p.z - F.z1) < 0.1 ? [0, -1] : Math.abs(p.z - F.z0) < 0.1 ? [0, 1] : p.x < 0 ? [1, 0] : [-1, 0];
    // Behind the walkways the near side is boarded up, so they work from just inside it.
    const off = side[1] === -1 && Math.abs(p.x) > 6 ? 2.6 : 1.35;
    const x = p.x + side[0] * off, z = p.z + side[1] * off, d = Math.hypot(x - st.x, z - st.z);
    if (d > 2.5) { this.travel({ x, z }, cmd, dt, false); return true; }
    this.smashing = false;
    this.face(p.x, p.z, p.y + 1.2, dt, cmd);
    if (d > 0.5) this.steer(x, z, cmd, 0.8);
    const reach = Math.hypot(Math.max(Math.abs(p.x - st.x) - p.sx / 2, 0), Math.max(Math.abs(p.z - st.z) - p.sz / 2, 0));
    if (reach < MEND.reach - 0.1) cmd.b |= BTN.build;
    return true;
  }

  // Worth working on? Broken, and nobody coming through it; or the gate, damaged and still up.
  needs(id) {
    const w = this.game.world, p = w.pieces[id];
    if (w.alive[id]) return p.k === 'door' && w.hp[id] < p.hp * 0.97;
    return !this.foeNear(p, 4.5);
  }

  foeNear(p, r) {
    for (const Q of this.game.players.values()) if (Q.team !== this.P.team) { const K = this.knows(Q); if (K && Math.hypot(K.x - p.x, K.z - p.z) < r) return true; }
    return false;
  }

  foeInside(r) {
    const st = this.P.st, F = this.game.map.fort;
    for (const Q of this.game.players.values()) {
      const q = Q.team === this.P.team ? null : this.knows(Q);
      if (!q) continue;
      // (In Conquest there's no fort: any foe it knows of near by counts.)
      if (!F) { if (Math.hypot(q.x - st.x, q.z - st.z) < r) return true; continue; }
      if (q.x > F.x0 && q.x < F.x1 && q.z > F.z0 && q.z < F.z1 - 0.3 && Math.hypot(q.x - st.x, q.z - st.z) < r) return true;
    }
    return false;
  }

  pickJob() {
    const g = this.game, st = this.P.st, w = g.world, taken = new Map();
    let others = 0;
    for (const Q of g.players.values()) if (Q.bot && Q.bot !== this && Q.alive && Q.team === this.P.team && Q.bot.job != null) { others++; taken.set(Q.bot.job, (taken.get(Q.bot.job) || 0) + 1); }
    if (others >= 3) return this.job != null && this.needs(this.job) ? this.job : null;
    let best = null, bs = 1e9;
    const look = (id, bonus, share) => {
      const p = w.pieces[id];
      if ((taken.get(id) || 0) >= share || (this.gaveUp.get(id) || 0) > this.t || !this.needs(id)) return;
      const d = Math.hypot(p.x - st.x, p.z - st.z), s = d - bonus - (id === this.job ? 4 : 0);
      if (d < 13 && s < bs) { bs = s; best = id; }
    };
    for (const p of g.doors) look(p.id, w.alive[p.id] ? 24 : 30, 2);
    for (const id of g.brokenSince) if (w.pieces[id].wall && w.pieces[id].k !== 'door') look(id, 0, 1);
    return best;
  }

  goalFor(atk) {
    const g = this.game, o = g.map.objective;
    if (g.cq) return this.cqGoal();
    if (g.stage === 1) {
      const { o: q, danger, i } = this.ring(), k = this.rank();
      // A spot of its own in the ring, clear of the cabin or the well in the middle.
      if (atk || danger) { const a = k * 2.4 + i, rr = 3.8 + (k % 3) * 0.5; return { x: q.x + Math.cos(a) * rr, z: q.z + Math.sin(a) * rr }; }
      // Quiet: defenders stand guard round it, mostly on the side the attackers come from (and some in it).
      const a = ((k * 0.618) % 1 - 0.5) * 3.6, rr = 3 + (k % 4) * 1.7;
      return { x: q.x + Math.sin(a) * rr, z: q.z + Math.cos(a) * rr };
    }
    if (atk) return { x: o.x + Math.sin(this.id * 1.7) * 2, z: o.z + Math.cos(this.id * 1.3) * 2 };
    if (!this.post) {
      // The gate first, then the yard, the flanks and the sally port, so a big side spreads round the whole fort.
      // (By its place in the side, so every post is taken before any is doubled.)
      const posts = [[0, -12], [-4, -12.5], [4, -12.5], [-11, -14], [11, -14], [-3, -21], [3, -24], [-14, -23], [14, -23], [9, -17], [0, -31.5], [-6, -29], [6, -29]];
      const [x, z] = posts[this.rank() % posts.length];
      this.post = { x: x + rnd(-1, 1), z: z + rnd(-1, 1) };
    }
    // If the attackers are on the banner, everybody goes home.
    if (g.contested || g.progress > 1) return { x: o.x + this.homeX, z: o.z + this.homeZ };
    return this.post;
  }

  // ---- Siege's stages ----
  // Its place among the bots and players on its side, for sharing them out.
  rank() {
    const P = this.P;
    let k = 0;
    for (const Q of this.game.players.values()) if (Q.team === P.team && Q.id < P.id) k++;
    return k;
  }

  // Which outpost it's fighting over while they stand. Attackers split between them, then all go for whichever is left.
  // Defenders guard one each, and three in four run to one that's being pulled down. Looked at again every few
  // seconds, so nobody dithers between the two.
  postFor() {
    const g = this.game, open = [];
    g.posts.forEach((q, i) => { if (!q.taken) open.push(i); });
    if (open.length < 2) return open[0] ?? 0;
    if (this.postI != null && this.t < this.postAt) return this.postI;
    this.postAt = this.t + rnd(2.5, 4);
    const k = this.rank();
    if (!g.isAttacker(this.P)) {
      const hot = open.filter((i) => g.posts[i].cont || g.posts[i].p > 0.6);
      if (hot.length === 1 && k % 4 !== 0) return (this.postI = hot[0]);
    }
    return (this.postI = k % 2);
  }

  // The ring it's fighting over (an outpost, or the banner once they've fallen), and whether attackers are on it.
  ring() {
    const g = this.game;
    if (g.stage === 1) { const i = this.postFor(), q = g.posts[i]; return { o: g.map.outposts[i], danger: q.cont || q.p > 0.6, i }; }
    return { o: g.map.objective, danger: g.contested || g.progress > 1, i: -1 };
  }

  // How far a defender goes after a foe: not far outside the walls, or (while the outposts stand) from its outpost.
  // (One sent out to stop the ram fights round it.)
  mayGo(x, z, extra) {
    const g = this.game;
    if (z < g.map.fort.z1 + extra) return true;
    if (this.ramJ >= 0 && g.ram?.alive) { const p = along(g.map.ram, g.ram.s); if (Math.hypot(x - p.x, z - p.z) < 6 + extra / 2) return true; }
    if (g.stage !== 1) return false;
    const o = this.ring().o;
    return Math.hypot(x - o.x, z - o.z) < o.r + extra + 4;
  }

  // ---- Siege's ram ----
  // Its place in the ram's crew, or -1.
  ramJob(atk) { const c = ramCrew(this.game); return (atk ? c.atk : c.def).indexOf(this.id); }

  // Attackers push it from a spot of their own beside it, a little ahead so it keeps rolling, looking the way it's
  // going. Defenders stand beside its head, in its way, and hack at it.
  atRam(j, atk, cmd, dt) {
    const g = this.game, st = this.P.st, T = g.map.ram, R = g.ram;
    const p = along(T, Math.min(T.length, R.s + (atk ? 0.35 : 0))), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const side = j % 2 ? 1 : -1, back = atk ? [0.2, 0.2, 1.1, 1.1, -0.6][j % 5] : [-0.9, -0.9, 0.4, 0.4][j % 4];
    const lat = RAM.wide / 2 + 0.6; // (clear of its wheels, well inside reach)
    const x = p.x - fx * back + fz * side * lat, z = p.z - fz * back - fx * side * lat;
    const d = Math.hypot(x - st.x, z - st.z);
    if (d > 3) { this.travel({ x, z }, cmd, dt, atk); return; }
    this.held = true; this.smashing = false;
    if (atk) this.face(p.x + fx * 8, p.z + fz * 8, st.y + EYE_H, dt, cmd, 5);
    else { const off = this.face(p.x, p.z, g.world.ground(p.x, p.z) + 1.1, dt, cmd); if (d < 0.9 && off < 0.35) this.tap(cmd, st); }
    if (d > 0.25) this.steer(x, z, cmd, Math.min(1, d * 1.5));
  }

  // ---- aiming ----
  face(x, z, y, dt, cmd, turn = 7) {
    const st = this.P.st;
    const dx = x - st.x, dz = z - st.z, dh = Math.hypot(dx, dz);
    const wantYaw = Math.atan2(-dx, -dz) + this.err;
    const wantPitch = Math.atan2(y - (st.y + EYE_H), Math.max(0.1, dh)) + this.errP;
    const d = wrap(wantYaw - this.yaw), max = turn * dt;
    this.yaw = wrap(this.yaw + Math.max(-max, Math.min(max, d)));
    this.pitch += Math.max(-max, Math.min(max, wantPitch - this.pitch));
    cmd.yaw = this.yaw; cmd.pitch = this.pitch;
    return Math.abs(d);
  }

  // Move toward a world point while keeping whatever yaw we have.
  steer(x, z, cmd, speed = 1) {
    const st = this.P.st;
    let dx = x - st.x, dz = z - st.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.05) return;
    dx /= l; dz /= l;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    cmd.mz = (-sy * dx - cy * dz) * speed;
    cmd.mx = (cy * dx - sy * dz) * speed;
  }

  // ---- travel along the nav grid, wrecking what blocks the way ----
  travel(goal, cmd, dt, atk) {
    const g = this.game, P = this.P, st = P.st, sp = SPECIES[st.species], nav = g.nav;
    this.smashing = false;
    const gd = Math.hypot(goal.x - st.x, goal.z - st.z);
    if (gd < 1.2) { this.watch(cmd, dt, atk); return; }
    // A route search is the dearest thing on the server, so a search that fails isn't tried again until
    // its turn comes round, and only one bot in the match searches per tick (the rest carry on meanwhile).
    const goalMoved = !this.goal || Math.hypot(this.goal.x - goal.x, this.goal.z - goal.z) > 3;
    this.repathT -= dt;
    if ((goalMoved || this.repathT <= 0) && g.searches > 0) {
      g.searches--;
      // (Defenders go round, through the sally port, rather than break their own walls to get home.)
      const wreck = !atk ? 200 : sp.weapon.structure >= 2 ? 0.7 : sp.weapon.structure >= 1 ? 1.2 : 3;
      this.path = nav.path(st.x, st.z, goal.x, goal.z, wreck, 9000, P.team);
      this.pathI = 1; this.repathT = rnd(1.4, 2.2); this.goal = goal;
    }
    if (!this.path || this.pathI >= this.path.length) { this.face(goal.x, goal.z, st.y + EYE_H, dt, cmd); this.steer(goal.x, goal.z, cmd); return; }
    // Advance past reached waypoints.
    while (this.pathI < this.path.length - 1) {
      const i = this.path[this.pathI];
      if (Math.hypot(nav.cx(i) - st.x, nav.cz(i) - st.z) < 0.75) this.pathI++; else break;
    }
    const wi = this.path[this.pathI];
    const blockers = nav.blockers(wi, P.team);
    if (blockers) {
      // Something breakable stands in the way. Break it.
      let best = null, bd = 1e9;
      for (const id of blockers) {
        const p = g.world.pieces[id];
        const d = Math.hypot(p.x - st.x, p.z - st.z);
        if (d < bd) { bd = d; best = p; }
      }
      const cross = sp.weapon.kind === 'crossbow', reach = cross ? 3.6 : (sp.weapon.range || 2) + 0.2;
      const px = Math.max(best.x - best.sx / 2, Math.min(st.x, best.x + best.sx / 2));
      const pz = Math.max(best.z - best.sz / 2, Math.min(st.z, best.z + best.sz / 2));
      const close = Math.hypot(px - st.x, pz - st.z);
      const aimY = Math.min(best.y + best.sy - 0.2, st.y + EYE_H - 0.1);
      const off = this.face(px, pz, aimY, dt, cmd);
      if (close > reach - 0.6) this.steer(px, pz, cmd);
      else {
        this.smashing = true;
        if (sp.weapon.kind === 'melee' && off < 0.4) this.tap(cmd, st);
        if (cross && off < 0.25) cmd.b |= BTN.attack; // a bundle at a time, as each is loaded
        // Archers find another way: sidle along and look again every second or two.
        if (sp.weapon.kind === 'bow') { cmd.mx = this.strafe; if (this.t >= this.rerouteAt) { this.rerouteAt = this.t + rnd(1.2, 2); this.repathT = 0; } }
      }
      if (sp.ability.id === 'keg' && P.st.uses > 0 && close > 3 && close < 12 && off < 0.2) { cmd.pitch += 0.25; cmd.b |= BTN.ability; }
      if (sp.ability.id === 'charge' && P.st.uses > 0 && close < 6 && close > 1.5 && off < 0.15) cmd.b |= BTN.ability;
      return;
    }
    // Look ahead to the furthest waypoint we can walk straight to.
    let li = this.pathI;
    for (let k = this.pathI + 1; k < Math.min(this.path.length, this.pathI + 5); k++) { if (nav.blockers(this.path[k], P.team) || nav.solid[this.path[k]]) break; li = k; }
    const tx = nav.cx(this.path[li]), tz = nav.cz(this.path[li]);
    // Eyes front, with a glance to one side now and then.
    if ((this.glanceT -= dt) <= 0) { this.glanceT = this.glanceA ? rnd(2.5, 6) : rnd(0.4, 0.8); this.glanceA = this.glanceA ? 0 : rnd(0.5, 1.2) * (Math.random() < 0.5 ? -1 : 1); }
    const ga = this.glanceA || 0, gx = tx - st.x, gz = tz - st.z, gc = Math.cos(ga), gs = Math.sin(ga);
    this.face(st.x + gx * gc - gz * gs, st.z + gx * gs + gz * gc, st.y + EYE_H, dt, cmd, 6);
    this.steer(tx, tz, cmd);
    if (st.onGround && Math.random() < 0.004) cmd.b |= BTN.jump;
  }

  // ---- fighting ----
  fight(T, cmd, dt, atk) {
    const g = this.game, P = this.P, st = P.st, sp = SPECIES[st.species], q = T.st, w = sp.weapon;
    this.smashing = false;
    const dx = q.x - st.x, dz = q.z - st.z, d = Math.hypot(dx, dz);
    // Defenders don't chase far outside the walls.
    if (!atk && !this.mayGo(q.x, q.z, 10)) { this.target = null; return this.travel(this.goalFor(false), cmd, dt, false); }

    if (w.kind === 'bow') return this.fightBow(T, cmd, dt, d);
    if (w.kind === 'crossbow') return this.fightCrossbow(T, cmd, dt, d, atk);

    const off = this.face(q.x, q.z, q.y + 0.9, dt, cmd);
    const range = w.range + q.r - 0.25;
    if (d > range) {
      if (d < 9) this.steer(q.x, q.z, cmd);
      else this.travel({ x: q.x, z: q.z }, cmd, dt, atk);
      if (this.path && this.smashing) return;
      this.face(q.x, q.z, q.y + 0.9, dt, cmd);
    } else {
      // In reach: circle a little and keep a sensible gap.
      cmd.mx = this.strafe * 0.55;
      cmd.mz = d > range * 0.7 ? 0.4 : -0.5;
    }
    // Read the other fighter's swing and block it sometimes.
    const tw = SPECIES[q.species].weapon;
    const tWind = tw.kind === 'melee' ? swingDef(tw, q.combo).windup : 0;
    // (Not a lunge drawn right back: that goes through a guard. Better out of its way.)
    const smash = tw.kind === 'melee' && q.swing >= 0 && q.combo === 3 && q.lungeK >= CRUSH.charge;
    if (sp.block && !st.guardOut && q.swing >= 0 && tw.kind === 'melee' && q.swing < tWind && d < tw.range + 1 && this.seenSwing !== q.swingN) {
      this.seenSwing = q.swingN;
      if (smash) { if (this.t < this.blockUntil && Math.random() < 0.5) this.blockUntil = 0; }
      else if (Math.random() < WITS.read) this.blockUntil = this.t + tWind + 0.12;
    }
    // Its foe drawing back for a lunge: step in with a quick blow to knock it away, or get back out of reach, or
    // (the rest of the time) stand there and take it. One choice per draw, made after a moment's look.
    let cut = false;
    if (tw.kind === 'melee' && q.lungeC >= 0 && d < tw.range + 3) {
      if (this.backSeen !== q.swingN) { this.backSeen = q.swingN; const r = Math.random(); this.backPlan = r < WITS.cut ? 1 : r < WITS.cut + WITS.away ? 2 : 0; this.backAt = this.t + rnd(...WITS.see); }
      if (this.t >= this.backAt && this.backPlan) {
        if (this.backPlan === 1 && d < range + 0.4) { cut = true; this.blockUntil = 0; this.lungeUntil = 0; }
        else { cmd.mz = -1; cmd.mx = this.strafe * 0.6; }
      }
    }
    // A foe a few steps off: now and then hold the button to draw back, then lunge in.
    if (this.t >= this.lungeUntil && st.swing < 0 && st.lungeC < 0 && d > range + 0.6 && d < range + 2.6 && off < 0.2 && Math.random() < dt * 0.5) {
      this.lungeUntil = this.t + rnd(0.35, 0.75);
    }
    // An archer drawing on us: sometimes get the guard up and come on behind it.
    if (sp.block && !st.guardOut && tw.kind === 'bow' && q.draw > tw.draw * 0.35 && d > 2.5 && this.drawSeen !== q.swingN) {
      this.drawSeen = q.swingN;
      if (Math.random() < 0.45) this.blockUntil = this.t + rnd(0.7, 1.3);
    }
    // Hitting back off the guard: a fresh press, guard still up.
    if (this.ripAt && this.t >= this.ripAt) {
      this.ripAt = 0;
      if (st.ripT > 0 && !(st.prevBtn & BTN.attack) && off < 0.6) { cmd.b |= BTN.attack | (st.guardOut ? 0 : BTN.block); this.blockUntil = 0; return; }
    }
    // One blade at a time at any one foe (TURNS): it asks while a swing of its own runs, and when it's close enough
    // to start one and not behind its guard. (Hitting back off the guard, above, is nobody's turn.)
    const busy = st.swing >= 0 || st.lungeC >= 0, guarding = !!this.ripAt || this.t < this.blockUntil;
    const mine = q.down || (busy || (!guarding && d < range + TURNS.ring + 0.6) ? g.myTurn(P, T) : !g.turnTaken(T.id, P));
    if (!mine) { this.lungeUntil = 0; if (d < range + TURNS.ring + 2 && !cut) this.waitTurn(cmd, st, sp, d, range); }
    // A foe sat behind its guard: draw right back and smash through it (CRUSH). A choice made when the guard has been
    // up a moment, and again every second or so while it stays up.
    if (!q.blocking) { this.satSince = -1; this.satNext = 0; } else if (!(this.satSince >= 0)) this.satSince = this.t;
    if (mine && !guarding && q.blocking && this.t - this.satSince >= WITS.sat && this.t >= (this.satNext || 0) && this.t >= this.lungeUntil && st.swing < 0 && st.lungeC < 0 && st.reelT <= 0 && d < range + 1.5 && off < 0.3) {
      this.satNext = this.t + rnd(...WITS.again);
      if (Math.random() < WITS.crush) { this.lungeUntil = this.t + LUNGE.hold + CRUSH.charge * LUNGE.full + rnd(0.08, 0.3); this.crushing = true; }
    }
    if (this.t >= this.lungeUntil) this.crushing = false;
    if (this.ripAt && !st.guardOut) cmd.b |= BTN.block;
    // (Knocking a lunge away is nobody's turn either: it's that or be hit.)
    else if (cut && st.swing < 0 && st.lungeC < 0) { if (!(st.prevBtn & BTN.attack) && off < 0.6) cmd.b |= BTN.attack; }
    else if (this.t < this.lungeUntil) {
      cmd.b |= BTN.attack;
      if (!this.crushing) cmd.mz = Math.max(cmd.mz, 0.6);
      else {
        // Stand off as far as the blow will carry before it lands (a leap goes a good deal farther than a thrust).
        const L = lungeFor(w), at = L.speed * (0.55 + 0.45 * 0.8) * L.wind + q.r + 0.5;
        cmd.mz = d > at + 0.3 ? 0.6 : d < at - 0.2 ? -0.8 : 0; cmd.mx *= 0.4;
      }
    }
    else if (this.t < this.blockUntil && !st.guardOut) cmd.b |= BTN.block;
    // (A guard just gone up in front of it: no fresh swing into that until it has sized it up, above.)
    else if (mine && d < range + 0.4 && off < 0.45 && !(q.blocking && st.swing < 0 && this.t - this.satSince < WITS.sat)) this.tap(cmd, st);

    // Abilities.
    if (st.uses > 0) {
      const id = sp.ability.id;
      if (id === 'howl' && (P.hp < SPECIES[st.species].hp * 0.6 || this.alliesNear(10) >= 2)) cmd.b |= BTN.ability;
      if (id === 'charge' && d > 3.5 && d < 10 && off < 0.15) cmd.b |= BTN.ability;
      if (id === 'dash' && st.dashT <= 0 && d > 4 && d < 9 && off < 0.3) { cmd.mz = 1; cmd.mx = 0; cmd.b |= BTN.ability; }
      if (id === 'keg' && d > 5 && d < 14 && off < 0.2) { cmd.pitch += 0.18 + d * 0.012; cmd.b |= BTN.ability; }
    }
    if (sp.doubleJump && st.onGround && d < 5 && Math.random() < 0.01) cmd.b |= BTN.jump;
  }

  // Not its turn at this foe: circle just out of its own reach, behind the guard some of the time, and wait.
  waitTurn(cmd, st, sp, d, range) {
    const at = range + TURNS.ring;
    cmd.mx = this.strafe * 0.8;
    cmd.mz = d < at - 0.25 ? -0.6 : d > at + 0.35 ? 0.5 : 0;
    if (this.t >= (this.waitRoll || 0)) { this.waitRoll = this.t + rnd(0.8, 1.6); this.waitGuard = Math.random() < TURNS.guard; }
    if (this.waitGuard && sp.block && !st.guardOut && st.swing < 0) cmd.b |= BTN.block;
  }

  // Melee bots tap the button (held, it would draw back for a lunge). Most of the time they keep a
  // combo going with a press during each swing; otherwise they let it lapse and start over.
  tap(cmd, st) {
    if (st.prevBtn & BTN.attack) return; // let go between presses
    if (st.swing >= 0) {
      if (this.chainN !== st.swingN) { this.chainN = st.swingN; this.chainWant = Math.random() < WITS.press; }
      if (this.chainWant && !st.queued) cmd.b |= BTN.attack;
    } else if (st.lungeC < 0 && (this.chainWant || st.comboT <= 0)) cmd.b |= BTN.attack;
  }

  fightBow(T, cmd, dt, d) {
    const P = this.P, st = P.st, sp = SPECIES[st.species], w = sp.weapon, q = T.st;
    // Lead the target and lift the bow for the drop.
    const v = w.speedMax;
    const tt = d / v;
    const lx = q.x + (q.vx || 0) * tt * 0.8, lz = q.z + (q.vz || 0) * tt * 0.8;
    const hd = Math.hypot(lx - st.x, lz - st.z), hy = q.y + 1.0 - (st.y + EYE_H);
    const gg = 9.8, disc = v ** 4 - gg * (gg * hd * hd + 2 * hy * v * v);
    const lift = disc > 0 ? Math.atan((v * v - Math.sqrt(disc)) / (gg * hd)) - Math.atan2(hy, hd) : 0.1;
    const off = this.face(lx, lz, q.y + 1.0, dt, cmd, 5);
    cmd.pitch = this.pitch + lift;
    if (d < 7) { cmd.mz = -1; cmd.mx = this.strafe * 0.5; this.foxDraw = 0.3; }
    else if (d > 30 && !(this.game.cq && this.side(st.x, st.z) !== this.side(q.x, q.z))) this.travel({ x: q.x, z: q.z }, cmd, dt, this.game.isAttacker(P));
    else { cmd.mx = this.strafe * 0.45; this.foxDraw = 0.85; }
    // Draw, then loose when steady.
    // Getting the next arrow onto the string: back off from anyone near while it does.
    if (st.nockT > 0) { if (d < 10) { cmd.mz = -1; cmd.mx = this.strafe * 0.6; } }
    else if (st.draw < this.foxDraw || off > 0.08) cmd.b |= BTN.attack;
    if (st.uses > 0 && P.hp < sp.hp * 0.4 && d < 9) cmd.b |= BTN.ability;
    // Someone in its face: kick them off (a bot reacts, so not the instant they arrive).
    if (sp.kick && st.kickCd <= 0 && d < KICK.reach + q.r - 0.1 && this.angleTo(q.x, q.z) < 0.6 && Math.random() < dt * 2.2) cmd.b |= BTN.block;
  }

  // The beaver: in close, where the spray is deadly, sidestepping; it looses as soon as it's loaded and on target, and
  // keeps back from a blade while it reloads. A barricade goes up between it and an archer drawing on it from afar, or
  // when it's hurt with foes coming.
  fightCrossbow(T, cmd, dt, d, atk) {
    const P = this.P, st = P.st, sp = SPECIES[st.species], w = sp.weapon, q = T.st, tw = SPECIES[q.species].weapon;
    let off = this.face(q.x, q.z, q.y + 0.85, dt, cmd);
    if (d > 9) {
      this.travel({ x: q.x, z: q.z }, cmd, dt, atk);
      if (this.path && this.smashing) return;
      off = this.face(q.x, q.z, q.y + 0.85, dt, cmd);
    } else if (d > 4.5) { this.steer(q.x, q.z, cmd); cmd.mx = Math.max(-1, Math.min(1, cmd.mx + this.strafe * 0.35)); }
    else { cmd.mx = this.strafe * 0.6; cmd.mz = d < 2.4 ? -0.6 : 0.15; }
    if (st.nockT > 0 && d < 3.6 && tw.kind === 'melee') { cmd.mz = -0.9; cmd.mx = this.strafe * 0.5; }
    // Read a swing coming and get the guard up for it, now and then.
    const tWind = tw.kind === 'melee' ? swingDef(tw, q.combo).windup : 0;
    if (sp.block && !st.guardOut && q.swing >= 0 && tw.kind === 'melee' && q.swing < tWind && d < tw.range + 1 && this.seenSwing !== q.swingN) {
      this.seenSwing = q.swingN;
      if (Math.random() < (st.nockT > 0 ? 0.6 : 0.3)) this.blockUntil = this.t + tWind + 0.12;
    }
    if (this.t < this.blockUntil && !st.guardOut) cmd.b |= BTN.block;
    else if (st.nockT <= 0 && d < w.range * 0.75 && off < 0.1) cmd.b |= BTN.attack;
    if (st.uses > 0 && ((tw.kind === 'bow' && d > 11 && q.draw > 0) || (P.hp < sp.hp * 0.45 && d > 4 && d < 10)) && Math.random() < dt * 1.5) cmd.b |= BTN.ability;
  }

  // A defending beaver near a hole in the wall (or the gate down) walls it up from inside: it stands back from the gap,
  // faces out through it and puts a barricade across. Not with a foe right on it, and not where a barricade stands already.
  plug(V, cmd, dt) {
    const g = this.game, P = this.P, st = P.st, w = g.world, F = g.map.fort;
    // (Not while the banner's under threat or a foe's about: then it fights, the way a mender would.)
    if (g.cq || !F || st.uses <= 0 || g.phase !== 'live' || g.contested || g.progress > 1 || this.foeInside(16) || (V && Math.hypot(V.st.x - st.x, V.st.z - st.z) < 9)) { this.plugAt = null; return false; }
    if (!this.plugAt || (this.plugT -= dt) <= 0) {
      this.plugT = rnd(0.8, 1.4); this.plugAt = null;
      let best = null, bd = 14;
      for (const id of g.brokenSince) {
        const p = w.pieces[id];
        if (!p.wall || w.alive[id] || this.gaveUp.get('b' + id) > this.t) continue;
        const d = Math.hypot(p.x - st.x, p.z - st.z);
        if (d > bd) continue;
        // Outward through the gap: away from the middle of the fort, square to the wall it's in.
        const cx = (F.x0 + F.x1) / 2, cz = (F.z0 + F.z1) / 2, ox = p.x - cx, oz = p.z - cz;
        const out = Math.abs(ox) / (F.x1 - F.x0) > Math.abs(oz) / (F.z1 - F.z0) ? [Math.sign(ox), 0] : [0, Math.sign(oz)];
        // Already walled up?
        let shut = false;
        for (const u of w.barsUp()) for (const s of u.segs) if (s && Math.hypot(s[0] - p.x, s[2] - p.z) < 1.6) shut = true;
        if (shut) continue;
        // Only a gap a barricade would really go up in (a single log's is for mending).
        const sx = p.x - out[0] * (BAR.dist - 0.1), sz = p.z - out[1] * (BAR.dist - 0.1);
        if (!w.barSpot({ x: sx, z: sz, y: w.groundAt(sx, sz, 0.45, p.y + 1.2), r: 0.45, yaw: Math.atan2(-out[0], -out[1]), onGround: true })) { this.gaveUp.set('b' + id, this.t + 20); continue; }
        best = { id, x: sx, z: sz, fx: p.x + out[0] * 4, fz: p.z + out[1] * 4 }; bd = d;
      }
      this.plugAt = best;
    }
    const A = this.plugAt;
    if (!A) return false;
    const d = Math.hypot(A.x - st.x, A.z - st.z);
    if (d > 0.5) { if (d > 3) this.travel(A, cmd, dt, false); else { this.face(A.fx, A.fz, st.y + EYE_H, dt, cmd, 5); this.steer(A.x, A.z, cmd, 0.6); } return true; }
    this.smashing = false; this.held = true;
    const off = this.face(A.fx, A.fz, st.y + 1.2, dt, cmd, 5);
    if (off < 0.06 && !(st.prevBtn & BTN.ability)) {
      cmd.b |= BTN.ability;
      // If there was no room for it there, leave that gap be for a while.
      if (!w.barSpot({ ...st, yaw: cmd.yaw })) { this.gaveUp.set('b' + A.id, this.t + 12); this.plugAt = null; }
    }
    return true;
  }

  // ---- conquest ----
  // Which bank (or the isle) a spot is on: 1 south, -1 north, 0 the isle.
  side(x, z) {
    const R = this.game.map.river;
    if (!R) return 1;
    const v = R.riverV(x, z);
    if (Math.hypot(x / R.isle.rx, v / R.isle.rv) < 1.05) return 0;
    return v > 0 ? 1 : -1;
  }
  // The ways over: each bridge end to end, and which side each end is on.
  hops() {
    if (this._hops) return this._hops;
    const out = [];
    for (const b of this.game.map.bridges) {
      const a = { x: b.x, z: b.z0 - 1.6 }, c = { x: b.x, z: b.z1 + 1.6 };
      // (A span that ends on the isle ends a little way onto it.)
      const sa = this.side(a.x, a.z), sc = this.side(c.x, c.z);
      if (sa === 0) a.z = b.z0 - 0.4; if (sc === 0) c.z = b.z1 + 0.4;
      out.push({ from: a, to: c, fs: sa, ts: sc, b }, { from: c, to: a, fs: sc, ts: sa, b });
    }
    return (this._hops = out);
  }
  // How far to walk from one spot to another, going round by a bridge if the river's between.
  cqDist(x, z, tx, tz) {
    const a = this.side(x, z), b = this.side(tx, tz);
    if (a === b) return Math.hypot(tx - x, tz - z);
    let best = Infinity;
    for (const h of this.hops()) {
      if (h.fs !== a) continue;
      let d = Math.hypot(h.from.x - x, h.from.z - z) + Math.abs(h.to.z - h.from.z) + Math.hypot(tx - h.to.x, tz - h.to.z);
      if (h.ts !== b) d += 12; // a second crossing (by the isle)
      best = Math.min(best, d);
    }
    return best;
  }
  // The banner to make for: one that isn't ours first, then one of ours under threat; nearer is better, and the side
  // spreads out rather than all going for the same one. Looked at again every few seconds.
  planFlag(x, z) {
    const g = this.game, P = this.P, team = P.team, n = g.map.flags.length;
    if (!this.bias || this.bias.length !== n) this.bias = g.map.flags.map(() => rnd(0, 22));
    const crowd = new Array(n).fill(0);
    for (const Q of g.players.values()) if (Q !== P && Q.bot && Q.team === team && Q.alive && Q.bot.cqFlag != null) crowd[Q.bot.cqFlag]++;
    const score = (i) => {
      const f = g.flags[i], m = g.map.flags[i];
      let sc = this.cqDist(x, z, m.x, m.z) + this.bias[i] + crowd[i] * 13;
      if (f.own === team) sc += this.threat(i) ? -18 : 75;
      else if (f.own === -1) sc -= 6;
      return sc;
    };
    let best = 0, bs = Infinity;
    for (let i = 0; i < n; i++) { const sc = score(i); if (sc < bs) { bs = sc; best = i; } }
    // Once set on a banner, stick with it unless it's been made safe for us or something much better has come up:
    // changing its mind every few seconds would have it pacing back and forth.
    const cur = this.cqFlag;
    if (cur != null && cur !== best && !(g.flags[cur].own === team && !this.threat(cur)) && score(cur) < bs + 30 && this.t - (this.cqSince || 0) < 35) return cur;
    if (best !== cur) this.cqSince = this.t;
    return best;
  }
  // Conquest: at a banner of ours that's safe, a bot may patch up the palisade round it.
  cqMender() {
    const g = this.game;
    if (!g.cq || this.cqFlag == null) return false;
    const f = g.flags[this.cqFlag], m = g.map.flags[this.cqFlag], st = this.P.st;
    return f.own === this.P.team && !this.threat(this.cqFlag) && Math.hypot(st.x - m.x, st.z - m.z) < m.r + 8;
  }

  // One of ours with a foe on it or being pulled away.
  threat(i) {
    const f = this.game.flags[i], team = this.P.team;
    return f.n[1 - team] > 0 || f.by === 1 - team || Math.abs(f.c) < 0.97;
  }
  cqGoal() {
    const g = this.game, st = this.P.st;
    if (this.cqFlag == null || this.t >= (this.cqAt || 0)) { this.cqFlag = this.planFlag(st.x, st.z); this.cqAt = this.t + rnd(3, 6); }
    const m = g.map.flags[this.cqFlag];
    // A spot of its own on the banner, so they don't all stand on the pole.
    const a = this.id * 2.4, r = m.r * (m.cave ? 0.35 : 0.5);
    const goal = { x: m.x + Math.cos(a) * r, z: m.z + Math.sin(a) * r };
    return this.overRiver(goal);
  }
  // The next stop on the way to a goal across the river: the near end of the best bridge, then its far end.
  overRiver(goal) {
    const st = this.P.st, here = this.side(st.x, st.z), there = this.side(goal.x, goal.z);
    if (this.hop) {
      const h = this.hop, onDeck = Math.abs(st.x - h.b.x) < h.b.w / 2 + 0.3 && st.z > h.b.z0 - 0.5 && st.z < h.b.z1 + 0.5;
      // Done with it once over; given up if the goal is now on this side after all (and it isn't out on the bridge).
      if (Math.hypot(h.to.x - st.x, h.to.z - st.z) < 2.2 || this.t > h.until || (here === there && !onDeck)) this.hop = null;
      else if (onDeck || Math.hypot(h.from.x - st.x, h.from.z - st.z) < 2.2) { h.on = true; return h.to; }
      else if (h.on) return h.to;
      else return h.from;
    }
    if (here === there) return goal;
    let best = null, bd = Infinity;
    for (const h of this.hops()) {
      if (h.fs !== here) continue;
      let d = Math.hypot(h.from.x - st.x, h.from.z - st.z) + Math.hypot(goal.x - h.to.x, goal.z - h.to.z);
      if (h.ts !== there) d += 12;
      if (d < bd) { bd = d; best = h; }
    }
    if (!best) return goal;
    this.hop = { ...best, on: false, until: this.t + 40 };
    return best.from;
  }
  // Coming back: at the camp, or at whichever banner of ours is nearest the one it means to go for.
  spawnChoice() {
    const g = this.game, P = this.P;
    if (!g.cq) return -1;
    this.bias = g.map.flags.map(() => rnd(0, 22));
    this.hop = null;
    const camp = g.map.pens[P.team];
    const target = this.planFlag(camp.x, camp.z), m = g.map.flags[target];
    this.cqFlag = target; this.cqAt = this.t + rnd(4, 7);
    let best = -1, bd = this.cqDist(camp.x, camp.z, m.x, m.z);
    g.map.flags.forEach((f, i) => {
      if (!g.canSpawnAt(P.team, i)) return;
      const d = i === target ? 0 : this.cqDist(f.x, f.z, m.x, m.z) + 6;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  alliesNear(r) {
    const P = this.P;
    let n = 0;
    for (const Q of this.game.players.values()) if (Q !== P && Q.alive && !Q.st.down && Q.team === P.team && Math.hypot(Q.st.x - P.st.x, Q.st.z - P.st.z) < r) n++;
    return n;
  }
}

// Siege's ram: which bots see to it, chosen every couple of seconds and kept on for the rest of their life. Attackers: a quarter
// of the side, up to five, less any players already at it, push it while the gate stands (once the fort is open), the
// nearest first. Defenders: once it's on the causeway, the fighters nearest its head (the way round), up to four, go
// out to stop it.
function ramCrew(g) {
  const R = g.ram, was = g.ramCrew;
  if (was && was.ram === R && g.liveT >= was.t && g.liveT - was.t < 2) return was;
  const crew = g.ramCrew = { t: g.liveT, ram: R, atk: [], def: [], lives: new Map() };
  if (!R?.alive) return crew;
  const T = g.map.ram, at = along(T, R.s), e = ends(at), atkTeam = g.attackers();
  const team = (t) => [...g.players.values()].filter((Q) => Q.team === t);
  const same = was && was.ram === R ? was : { lives: new Map() };
  const pick = (list, n, far) => {
    const ok = list.filter((Q) => Q.bot && Q.alive && !Q.st.down);
    const keep = ok.filter((Q) => same.lives.get(Q.id) === Q.spawnN);
    const ids = [...keep, ...ok.filter((Q) => !keep.includes(Q)).sort((a, b) => far(a) - far(b))].slice(0, n);
    for (const Q of ids) crew.lives.set(Q.id, Q.spawnN);
    return ids.map((Q) => Q.id);
  };
  if (g.stage === 2 && g.doors.some((p) => g.world.alive[p.id])) {
    const side = team(atkTeam), on = side.filter((Q) => !Q.bot && Q.alive && !Q.st.down && fromRam(at, Q.st.x, Q.st.z) < RAM.beside).length;
    crew.atk = pick(side, Math.max(0, Math.min(5, Math.ceil(side.length / 4)) - on), (Q) => Math.hypot(Q.st.x - at.x, Q.st.z - at.z));
  }
  if (R.s > T.length - 18) {
    // (Nearest by the way round: from inside a shut fort that's out through the sally port, a long way.)
    const side = team(1 - atkTeam), F = g.map.fort, shut = g.doors.some((p) => g.world.alive[p.id]);
    const far = (Q) => Math.hypot(Q.st.x - e.nx, Q.st.z - e.nz) + (shut && Q.st.x > F.x0 && Q.st.x < F.x1 && Q.st.z > F.z0 && Q.st.z < F.z1 ? 60 : 0);
    crew.def = pick(side.filter((Q) => SPECIES[Q.st.species].weapon.kind === 'melee'), Math.min(4, Math.ceil(side.length / 5)), far);
  }
  return crew;
}

// What a bot plays next. Never past a side's share of archers (one in eight, at least one): a wall lined with foxes,
// each a surer shot than a person, made attacking a misery once battles were 16 a side. others: the creatures already
// on that side (players' too); size: how many the side will have.
export const FOX_SHARE = 1 / 8;
export function pickSpecies(attacking, others = [], size = others.length + 1) {
  let pool = attacking ? ['badger', 'mole', 'wolf', 'wolf', 'hare', 'fox', 'badger', 'wolf', 'beaver'] : ['wolf', 'wolf', 'fox', 'fox', 'badger', 'hare', 'mole', 'beaver'];
  if (others.filter((s) => s === 'fox').length >= Math.max(1, Math.round(size * FOX_SHARE))) pool = pool.filter((s) => s !== 'fox');
  return pool[Math.floor(Math.random() * pool.length)];
}

function segSphere(ax, ay, az, bx, by, bz, cx, cy, cz, r) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const l2 = dx * dx + dy * dy + dz * dz || 1;
  let t = ((cx - ax) * dx + (cy - ay) * dy + (cz - az) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  const px = ax + dx * t - cx, py = ay + dy * t - cy, pz = az + dz * t - cz;
  return px * px + py * py + pz * pz < r * r;
}
