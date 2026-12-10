// A match of Pine Wars. Siege: two rounds on Pinehold, sides swap between them. Conquest: one battle on Brackenford
// for five banners, each side spending tickets as its creatures are knocked out and while it holds fewer banners.
import { mapFor, MODE_MAP } from '../shared/maps.js';
import { World, circleRect, rayCyl, barBox } from '../shared/physics.js';
import { SPECIES, SPECIES_IDS, EYE_H, BODY_H, COMBO, MEND, RESPAWN, GUARD, KICK, CHARGE, DOWN, BAR, STEP, RIPOSTE, PERFECT, CHEER, TURNS, REGEN, SHOVE, REEL, CRUSH, lungeFor, swingDef, sprayOf, stickDmg } from '../shared/species.js';
import { stepPlayer, newPlayerState, helpTarget, dropAll, SIM_DT, PREDICTED, BTN } from '../shared/sim.js';
import { Nav } from './nav.js';
import { Bot } from './bot.js';
import { KINDS, FORT_KEG } from '../shared/map.js';
import { RAM, NOSE, along, ends, fromRam, rayRam } from '../shared/ram.js';
import { ITEMS, ITEM_IDS, PICKUP, SWARM, HIVE, GOURD, GOLD } from '../shared/pickups.js';
import { pickHonors } from '../shared/honors.js';

export const MAP = mapFor('pinehold');
export const ROUND = { prep: 8, live: 300, end: 8, capture: 20, matchEnd: 14 };
// Siege in two stages: first the outposts in the field, then the fort. Seconds to take an outpost (for one attacker
// alone in its ring), the clock while the outposts stand, what the first one taken adds, the clock the fort starts on,
// and the most overtime a round can run while attackers are bringing a banner down.
export const SIEGE = { post: 20, stage1: 120, bonus: 60, stage2: 240, overtime: 30 };
// The furthest the attackers got, on one scale: 20 for each outpost (part of it while one is being pulled down), then
// the banner's own 0 to 20 on top.
export const siegeScore = (posts, progress) => posts.reduce((a, q) => a + (q.taken ? 20 : (20 * q.p) / SIEGE.post), 0) + progress;
// Conquest: seconds for one creature to take a neutral banner (twice that from the other side), tickets a side starts
// with, tickets a second lost per banner short (at up to 8 a side; see bleedFor), how long the battle may last, the wait
// to come back.
export const CQ = { capture: 9, tickets: (size) => Math.round(60 + size * 18), bleed: 0.3, time: 720, prep: 10, respawn: 6, crowd: 0.3, crowdMax: 2.2 };
// Bigger sides start with more tickets and knock each other out faster, so past 8 a side the drain for holding fewer
// banners grows with the tickets, and banners decide a 16 v 16 as much as an 8 v 8.
export const bleedFor = (size) => CQ.bleed * Math.max(1, CQ.tickets(size) / CQ.tickets(8));

const r2 = (v) => Math.round(v * 100);
// How squarely someone is facing a spot: 1 dead ahead, -1 directly behind.
const facingTo = (q, x, z) => { const dx = x - q.x, dz = z - q.z, l = Math.hypot(dx, dz) || 1; return (-Math.sin(q.yaw) * dx - Math.cos(q.yaw) * dz) / l; };
const bodyR = (q) => (q.down ? DOWN.r : q.r);
const REWIND = 350; // ms: the furthest back a blow or an arrow is judged against what its owner saw
const LATE_PICK = 1; // s: a pick from the knocked-out screen this soon after coming back still counts (see latePick)

export class Game {
  constructor(room) {
    this.room = room;
    this.mode = room.settings && room.settings.mode === 'conquest' ? 'conquest' : 'siege';
    this.cq = this.mode === 'conquest';
    this.map = mapFor(MODE_MAP[this.mode]);
    this.world = new World(this.map);
    this.nav = new Nav(this.world);
    this.players = new Map();
    this.projectiles = [];
    this.smokes = [];
    this.swarms = [];                           // bees out of a broken hive
    this.turns = new Map();                     // which bots are having their turn at whom (myTurn)
    this.hives = this.map.pickups.map((p, i) => (p.kind === 'hive' ? i : -1)).filter((i) => i >= 0);
    this.gourds = this.map.pickups.map((p, i) => (p.kind === 'pumpkin' ? i : -1)).filter((i) => i >= 0);
    this.targets = [...this.hives, ...this.gourds]; // what a shot can find lying there (hiveOn)
    this.pk = this.map.pickups.map(() => 0);    // seconds until each thing to pick up is back (0: it's there)
    this.gold = new Set();                      // which pumpkins are golden ones just now (GOLD in shared/pickups.js)
    this.growGold();
    this.events = [];
    this.round = 0;
    this.phase = 'prep';
    this.phaseT = ROUND.prep;
    this.progress = 0;
    this.newStages();
    this.results = [null, null]; // seconds taken to capture, or false
    this.best = [0, 0];          // furthest the attackers got in each round (tiebreak; see siegeScore)
    this.taken = [0, 0];         // outposts taken in each round
    this.time = 0;
    this.nextProj = 1;
    this.tickN = 0;
    this.over = false;
    this.brokenSince = []; // piece ids broken since the round began (sent to late joiners)
    this.doors = this.map.pieces.filter((p) => p.k === 'door');
    if (this.cq) {
      this.phaseT = CQ.prep;
      // Each banner: who holds it (-1 nobody), how far toward a side it's been pulled (-1 all Russet .. 1 all Bluebell),
      // whether it's in dispute, and who's on it.
      this.flags = this.map.flags.map(() => ({ own: -1, c: 0, cont: false, n: [0, 0], by: -1 }));
      const size = (room.settings && room.settings.size) || 6;
      this.tickets = [CQ.tickets(size), CQ.tickets(size)];
      this.ticketsStart = this.tickets[0];
      this.bleed = bleedFor(size);
    }
    this.work = new Map();  // broken wall pieces being raised: id -> how far along (0..1)
    this.struck = new Map(); // piece id -> when it was last hit
    this.mended = new Set(); // pieces whose repair has moved on since the last snapshot
    this.bars = new Array(BAR.pool).fill(null); // barricades standing: { owner, at }
  }

  // Siege: each round opens on the outposts (stage 1); once both are taken it's the fort (stage 2).
  newStages() {
    this.stage = this.cq || !this.map.outposts ? 2 : 1;
    this.posts = (this.cq ? [] : this.map.outposts || []).map(() => ({ p: 0, taken: false, cont: false }));
    this.liveT = 0; this.otT = 0; this.otGrace = 0; this.overtime = false;
    this.ram = null; // the battering ram, once the Lodge has fallen
  }

  attackers() { return this.cq ? -1 : this.round === 0 ? 0 : 1; }
  isAttacker(P) { return P.team === this.attackers(); }

  addPlayer({ id, name, team, species, bot }) {
    const P = {
      id, name, team, bot: bot ? new Bot(this, id) : null, want: species || 'wolf',
      st: null, hp: 0, alive: false, respawnT: 0.5, cmds: [], lastSeq: 0, wait: 0, idle: 0, lastCmd: null,
      hist: [], viewLag: 0, spawnAt: -1, // spawnAt: the banner to come back at in Conquest (-1 the camp)
      stats: { k: 0, d: 0, wreck: 0, cap: 0, mend: 0, up: 0, pb: 0, rip: 0, head: 0, far: 0, toss: 0, sting: 0, kick: 0, took: 0, best: 0, cheer: 0, nick: 0, five: 0, gold: 0 }, run: 0, chargeHit: new Set(), lastHitBy: null,
      downAt: -9, downT: 0, downHp: 0, revive: 0, helpAt: -9, helper: 0, // knocked down: time left, what it can still take, how far it's been helped up, and by whom
    };
    this.players.set(id, P);
    if (this.phase !== 'end') this.spawn(P);
    return P;
  }

  removePlayer(id) { this.players.delete(id); }

  // Conquest: can this side come back at that banner? It must be theirs, with no foe on it or close by.
  canSpawnAt(team, i) {
    const f = this.flags && this.flags[i], m = this.map.flags[i];
    if (!f || f.own !== team || f.n[1 - team] > 0) return false;
    for (const Q of this.players.values()) if (Q.alive && !Q.st.down && Q.team !== team && Math.hypot(Q.st.x - m.x, Q.st.z - m.z) < m.r + 5) return false;
    return true;
  }

  spawn(P) {
    const sp = SPECIES_IDS.includes(P.want) ? P.want : 'wolf';
    let list;
    if (this.cq) {
      if (P.bot) P.spawnAt = P.bot.spawnChoice();
      list = P.spawnAt >= 0 && this.phase === 'live' && this.canSpawnAt(P.team, P.spawnAt) ? this.map.spawns.flags[P.spawnAt] : this.map.spawns.base[P.team];
    } else list = this.siegeSpawns(P);
    const s = this.roomiest(list);
    const j = (this.cq && list !== this.map.spawns.base[P.team]) || list === this.map.spawns.forecourt ? 0.5 : 1.5;
    const x = s.x + (Math.random() - 0.5) * j, z = s.z + (Math.random() - 0.5) * j;
    P.st = newPlayerState(sp, x, this.world.ground(x, z) + 0.5, z, s.yaw);
    P.hp = SPECIES[sp].hp;
    P.alive = true;
    P.cmds.length = 0; P.hist.length = 0;
    P.lastCmd = null;
    P.downT = P.downHp = P.revive = P.helper = 0; P.helpAt = -9; P.hurtAt = -9;
    P.spawnN = (P.spawnN || 0) + 1; P.spawnedAt = this.time;
    if (P.bot) P.bot.onSpawn();
    this.events.push(['spawn', P.id]);
  }

  // Siege: everyone comes back at whichever of their side's grounds is nearest where they fell. While the outposts
  // stand, the defenders' grounds are the berm under the gate (either side of it), where they start the round, and the
  // garrisons of the outposts they still hold, unless it's being taken (more attackers than defenders in its ring); after,
  // the muster ground behind the fort. The attackers' are the camp and the outposts they've taken (in stage 2 only the
  // outposts, and a newcomer gets one by turns).
  siegeSpawns(P) {
    const sp = this.map.spawns, atk = this.isAttacker(P), field = this.stage === 1 && sp.forecourt.length > 0;
    if (!atk && !field) return sp.defend;
    if (!atk && !P.fell) return sp.forecourt;
    const grounds = atk ? (this.stage === 1 ? [sp.attack] : []) : (this.berm ||= [sp.forecourt.filter((q) => q.x < 0), sp.forecourt.filter((q) => q.x > 0)]).slice();
    this.posts.forEach((q, i) => {
      const o = this.map.outposts[i];
      if (atk ? q.taken : !q.taken && !this.beingTaken(o)) grounds.push(atk ? o.spawns : o.garrison);
    });
    if (!grounds.length) return sp.attack;
    const f = P.fell;
    if (!f) return grounds[this.stage === 1 ? 0 : P.id % grounds.length];
    let best = grounds[0], bd = Infinity;
    for (const g of grounds) for (const q of g) { const d = Math.hypot(q.x - f.x, q.z - f.z); if (d < bd) { bd = d; best = g; } }
    return best;
  }

  // The spawn spot with the most room round it, so a crowd coming back at once doesn't land in a heap. Any spot clear of
  // everyone by 3 m will do, picked at random among them.
  roomiest(list) {
    let best = list[0], bs = -1;
    for (const s of list) {
      let d = 9;
      for (const Q of this.players.values()) if (Q.alive) { const e = (Q.st.x - s.x) ** 2 + (Q.st.z - s.z) ** 2; if (e < d) d = e; }
      const score = d + Math.random() * 0.5;
      if (score > bs) { bs = score; best = s; }
    }
    return best;
  }

  // ---- inputs ----
  // view: the moment (server time, ms) the player's screen was showing when they made these moves.
  queueInput(id, cmds, view) {
    const P = this.players.get(id);
    if (!P || !Array.isArray(cmds)) return;
    const v = Number.isFinite(view) ? view : null;
    for (const c of cmds.slice(0, 12)) {
      if (!Array.isArray(c) || c.length < 6) continue;
      const [seq, mx, mz, yaw, pitch, b] = c;
      // Moves come down two lines; the first copy counts. They can cross on the way, so each goes in its place.
      if (!(seq > P.lastSeq) || P.cmds.some((q) => q.seq === seq) || ![mx, mz, yaw, pitch, b].every(Number.isFinite)) continue;
      let i = P.cmds.length;
      while (i > 0 && P.cmds[i - 1].seq > seq) i--;
      P.cmds.splice(i, 0, { seq, mx, mz, yaw, pitch, b, spawnN: c[6] | 0, v });
    }
    if (P.cmds.length > 40) P.cmds.splice(0, P.cmds.length - 40);
  }

  // ---- the tick ----
  step() {
    const dt = SIM_DT;
    this.time += dt;
    this.tickN++;
    this.phaseT -= dt;
    this.searches = 1; // route searches the bots may start this tick
    this.fallen = [[], []];
    for (const P of this.players.values()) if (P.alive && P.st.down) this.fallen[P.team].push({ id: P.id, x: P.st.x, y: P.st.y, z: P.st.z });

    for (const P of this.players.values()) {
      if (!P.alive) {
        P.respawnT -= dt;
        if (P.respawnT <= 0 && this.phase !== 'end') this.spawn(P);
        continue;
      }
      if (P.bot) {
        const cmd = P.bot.think(dt);
        this.runCmd(P, cmd);
      } else {
        let n = 0;
        while (P.cmds.length && n < 3) {
          // One missing in between: the slower line may still bring it, so give it a moment.
          if (P.lastSeq && P.cmds[0].seq > P.lastSeq + 1 && P.wait < 5) { P.wait++; break; }
          P.wait = 0;
          const c = P.cmds.shift();
          P.lastSeq = c.seq;
          if (c.spawnN && c.spawnN !== P.spawnN) continue; // input from a previous life
          P.viewLag = c.v == null ? 0 : Math.max(0, Math.min(REWIND, this.time * 1000 - c.v));
          this.runCmd(P, c); n++; P.idle = 0; P.lastCmd = c;
        }
        if (n === 0 && ++P.idle > 18) {
          // No input arriving. For a moment just wait: the late commands will run when they come, exactly as
          // the player saw them, so nothing is yanked back. Past that, keep physics going with a stand-in so nobody hangs mid-air. A
          // held attack or guard stays held through a short gap (a late packet), so a lunge being
          // charged or a bow being drawn isn't let go by the hiccup, but the gap doesn't count as
          // holding (see stepPlayer); after a second, everything's let go.
          const c = P.lastCmd || { yaw: P.st.yaw, pitch: P.st.pitch };
          const keep = P.idle < 49 ? (c.b | 0) & (BTN.attack | BTN.block) : 0;
          this.runCmd(P, { mx: 0, mz: 0, yaw: c.yaw, pitch: c.pitch, b: keep, idle: true });
        }
      }
      if (P.alive && P.st.y < -20) this.kill(P, null, 'fall');
      // Left alone a while, a creature on its feet gets its health back (REGEN).
      if (P.alive && !P.st.down && P.hp > 0 && this.time - P.hurtAt >= REGEN.wait) { const max = SPECIES[P.st.species].hp; if (P.hp < max) P.hp = Math.min(max, P.hp + max * REGEN.rate * dt); }
      // In over your head out in the river: swept away. Whoever knocked you in gets the credit.
      if (P.alive && this.world.water && this.world.inRiver(P.st)) {
        const by = P.lastHitBy && this.time - (P.lastHitAt ?? -9) < 6 ? this.players.get(P.lastHitBy) : null;
        this.kill(P, by && by.team !== P.team ? by : null, 'river');
      }
    }
    this.stepFallen(dt);

    // Where everyone has been lately, so blows can be judged against what their owner saw.
    const now = this.time * 1000;
    for (const P of this.players.values()) if (P.alive) { P.hist.push({ t: now, x: P.st.x, y: P.st.y, z: P.st.z, yaw: P.st.yaw }); if (P.hist.length > 16) P.hist.shift(); }
    this.stepProjectiles(dt);
    this.smokes = this.smokes.filter((s) => (s.t -= dt) > 0);
    this.stepPickups(dt);
    this.stepRound(dt);
  }

  runCmd(P, cmd) {
    const st = P.st;
    // Before the battle starts attackers are held at their camp; their own pages know the line too.
    cmd.pen = this.phase !== 'prep' ? null : this.cq ? this.map.pens[P.team] : this.isAttacker(P) ? this.map.pen : null;
    cmd.out = this.cq && this.phase === 'live' ? this.map.pens[1 - P.team] : null;
    cmd.defend = !this.isAttacker(P) && this.phase !== 'end';
    cmd.help = (cmd.b & BTN.build) && !st.down && this.fallen[P.team].length ? helpTarget({ x: st.x, y: st.y, z: st.z, yaw: cmd.yaw }, this.fallen[P.team], this.world) : 0;
    const ev = stepPlayer(st, cmd, this.world, SIM_DT);
    const sp = SPECIES[st.species];
    if (ev.strike) this.strike(P, ev.strike);
    if (ev.fire != null) this.fireArrow(P, ev.fire);
    if (ev.shot) this.shoot(P);
    if (ev.ability) this.ability(P, ev.ability, ev);
    if (ev.kick) this.kick(P);
    if (ev.jumped === 2) this.events.push(['dj', P.id]);
    if (st.build >= 0) this.mend(P, st.build, SIM_DT);
    if (st.help) this.help(P, st.help, SIM_DT);
    if (ev.quit && P.alive && st.down) this.kill(P, null, 'quit');
    if (ev.crash) this.crash(P, ev.crash);
    if (ev.threw) this.throwItem(P, ev.threw);
    // (Players only: bots leave what's lying about alone.)
    else if (!P.bot && (cmd.b & BTN.build) && !st.carry && P.alive && !st.down && st.build < 0 && !st.help && st.swing < 0 && st.lungeC < 0 && st.stunT <= 0 && st.chargeT <= 0) this.grab(P);
    if (st.chargeT > 0) this.chargeContact(P); else if (P.chargeHit.size) P.chargeHit.clear();
  }

  // A creature as it was `lag` ms ago (position and facing; the rest as it is now).
  asSeen(Q, lag) {
    const q = Q.st, h = Q.hist;
    if (lag <= 0 || h.length < 2) return q.down ? { x: q.x, y: q.y, z: q.z, yaw: q.yaw, r: bodyR(q), h: q.h } : q;
    const t = this.time * 1000 - lag;
    let i = h.length - 1;
    while (i > 0 && h[i - 1].t > t) i--;
    if (t >= h[h.length - 1].t) return q.down ? { x: q.x, y: q.y, z: q.z, yaw: q.yaw, r: bodyR(q), h: q.h } : q;
    const b = h[i], a = h[Math.max(0, i - 1)], k = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 1;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, yaw: b.yaw, r: bodyR(q), h: q.h };
  }

  eye(st) { return [st.x, st.y + EYE_H, st.z]; }
  fwd(st) { const cp = Math.cos(st.pitch); return [-Math.sin(st.yaw) * cp, Math.sin(st.pitch), -Math.cos(st.yaw) * cp]; }

  // ---- melee ----
  // kind: 1..3 the steps of a combo (3 is the heavy sweep), 4 a lunge, 5 a riposte.
  strike(P, kind = 1) {
    const st = P.st, sp = SPECIES[st.species], w = sp.weapon;
    const L = lungeFor(w);
    const c = kind === 4 ? { dmg: L.dmgMin + (L.dmgMax - L.dmgMin) * (st.lungeK || 0), arc: L.arc, range: L.range, cleave: L.cleave || 0 } : COMBO[kind - 1] || COMBO[0];
    const range = w.range + c.range, arc = Math.min(1.5, w.arc * c.arc), cleave = (w.cleave || 1) + c.cleave;
    const [ex, ey, ez] = this.eye(st);
    const f = this.fwd(st);
    const fh = Math.hypot(f[0], f[2]) || 1;
    const hx = f[0] / fh, hz = f[2] / fh;
    this.events.push(['sw', P.id, kind]);
    // The answer to a perfect block hits harder.
    const keenRip = kind === 5 && this.time < (P.keenRip || 0);
    if (kind === 5) P.keenRip = 0;
    const targets = [];
    for (const Q of this.players.values()) {
      if (!Q.alive || Q.team === P.team || this.truce) continue;
      const q = this.asSeen(Q, P.viewLag);
      const dx = q.x - ex, dz = q.z - ez;
      const d = Math.hypot(dx, dz);
      if (d > range + q.r) continue;
      const dy = (q.y + q.h * 0.6) - ey;
      if (dy < -2.0 || dy > 1.6) continue;
      const cos = d > 0.01 ? (dx * hx + dz * hz) / d : 1;
      if (d > q.r + 0.3 && cos < Math.cos(arc)) continue;
      // Something solid between us?
      const len = Math.hypot(dx, dy, dz);
      const hit = this.world.raycast(ex, ey, ez, dx / len, dy / len, dz / len, Math.max(0, len - q.r), { noTrees: false });
      if (hit) continue;
      targets.push([d, Q, q]);
    }
    targets.sort((a, b) => a[1].st.down - b[1].st.down || a[0] - b[0]); // whoever's still standing first
    let landed = false, clean = false, guarded = false;
    const heavy = kind === 3 || kind === 4;
    // A lunge or a leap drawn back far enough goes through a held guard (CRUSH).
    const crush = kind === 4 && (st.lungeK || 0) >= CRUSH.charge - 1e-6;
    for (const [, Q, seen] of targets.slice(0, cleave)) {
      let dmg = w.dmg * c.dmg * (keenRip ? PERFECT.rip : 1);
      const q = Q.st;
      // Backstab: attacker is behind the target.
      const tfx = -Math.sin(seen.yaw), tfz = -Math.cos(seen.yaw);
      const ax = st.x - seen.x, az = st.z - seen.z, al = Math.hypot(ax, az) || 1;
      const facing = (tfx * ax + tfz * az) / al;
      if (w.backstab && facing < -0.3 && !q.down) dmg *= w.backstab;
      const stopped = this.damage(Q, P, dmg, st.species, { facing, heavy, melee: true, crush, rip: kind === 5 ? (keenRip ? 2 : 1) : 0, from: [st.x, st.z] });
      // The heavy blow and the lunge throw whoever they catch back (SHOVE).
      if (heavy && Q.alive && !stopped) { q.vx += hx * SHOVE.speed; q.vz += hz * SHOVE.speed; q.vy = Math.max(q.vy, SHOVE.up); q.onGround = false; }
      landed = true;
      // (A blow that wears a guard right through has done its job.)
      if (stopped && !q.guardOut) guarded = true; else clean = true;
    }
    // Stopped by a guard and nobody else caught: the combo ends here, and the rest of the swing is sat out.
    if (guarded && !clean) { st.foil = true; st.queued = false; if (P.bot) P.bot.onFoiled(); }
    // Also strike whatever wood is in front of us: the attackers' ram, if it's the defenders swinging, or the fort.
    const hit = this.world.raycast(ex, ey, ez, f[0], f[1], f[2], range + 0.4, { noTrees: true });
    const rt = P.team !== this.attackers() ? this.rayRamT(ex, ey, ez, f[0], f[1], f[2], hit ? hit.t : range + 0.4) : null;
    let wood = true;
    if (rt != null) this.damageRam(w.dmg * c.dmg * w.structure * (st.buffT > 0 ? 1.25 : 1), P, ex + f[0] * rt, ey + f[1] * rt, ez + f[2] * rt);
    else if (hit && hit.kind === 'piece' && !this.world.pieces[hit.id].fixed && !this.ownBar(hit.id, P)) this.damagePiece(hit.id, w.dmg * c.dmg * w.structure * (st.buffT > 0 ? 1.25 : 1), P, ex + f[0] * hit.t, ey + f[1] * hit.t, ez + f[2] * hit.t);
    else { wood = false; if (!landed && hit && (hit.kind === 'terrain' || hit.kind === 'piece')) this.events.push(['thud', r2(ex + f[0] * hit.t), r2(ey + f[1] * hit.t), r2(ez + f[2] * hit.t)]); }
    // Landed on nothing at all: a longer recovery, and nothing chains on from it (MISS).
    if (!landed && !wood) { st.miss = true; st.queued = false; P.stats.miss = (P.stats.miss || 0) + 1; }
  }

  // Struck clean by a blade (REEL): the blow they were winding up is knocked away, a lunge being drawn back or a bow
  // being drawn is spoiled, and for a moment they can't begin an attack. Returns whether something was knocked away.
  reel(Q, P) {
    const q = Q.st, w = SPECIES[q.species].weapon;
    let cut = false;
    if (w.kind === 'melee') {
      // (A lunge or a leap let go, combo 3, is past stopping, and so is a riposte, combo 4: it's what a guard earns.
      // So is a blow that lands this very step.)
      if (q.lungeC >= 0) { q.lungeC = -1; cut = true; }
      else if (q.swing >= 0 && q.combo < 3 && q.swing + SIM_DT < swingDef(w, q.combo).windup - 2e-3) { q.swing = -1; cut = true; }
      if (cut) { q.combo = 0; q.comboT = 0; q.foil = false; q.miss = false; }
      q.queued = false;
    } else if (w.kind === 'bow' && q.draw > 0) { q.draw = 0; cut = true; }
    q.reelT = REEL.time;
    if (cut) { this.events.push(['cut', Q.id, P ? P.id : 0]); if (P) P.stats.cut = (P.stats.cut || 0) + 1; }
    return cut;
  }

  // ---- bots take turns (TURNS in shared/species.js) ----
  // May this bot start a swing at that foe now? Asked each step it would, and each step a swing of its own runs.
  // A yes takes a place at that foe, or keeps the one it has. Of several waiting, whoever has waited longest goes next.
  myTurn(P, T) {
    const now = this.time, st = P.st;
    let e = this.turns.get(T.id);
    if (!e) this.turns.set(T.id, (e = { by: new Map(), free: 0, line: new Map(), rest: new Map() }));
    for (const [id, h] of e.by) { const H = this.players.get(id); if (now > h.until || !H || !H.alive || H.st.down || H.team === T.team) e.by.delete(id); }
    for (const [id, w] of e.line) if (now - w.last > 0.3) e.line.delete(id); // (no longer asking)
    const busy = st.swing >= 0 || st.lungeC >= 0, h = e.by.get(P.id);
    if (h) {
      if (busy) h.swung = true;
      // Its run of blows is over and another is waiting: stand aside, and leave a beat before the next one starts.
      else if (h.swung && e.line.size) { e.by.delete(P.id); e.rest.set(P.id, now + TURNS.rest); e.free = now + TURNS.beat; return false; }
      h.until = now + TURNS.keep;
      return true;
    }
    // (A swing already on its way when the place went can't be called back; it just doesn't count as a turn.)
    if (busy) { if (e.by.size < TURNS.cap) { e.by.set(P.id, { until: now + TURNS.keep, swung: true }); return true; } return false; }
    const mine = e.line.get(P.id), since = mine ? mine.since : now;
    e.line.set(P.id, { since, last: now });
    if (e.by.size >= TURNS.cap || now < e.free || now < (e.rest.get(P.id) || 0)) return false;
    for (const [id, w] of e.line) if (id !== P.id && w.since < since && now >= (e.rest.get(id) || 0)) return false; // someone's been waiting longer
    e.line.delete(P.id);
    e.by.set(P.id, { until: now + TURNS.keep, swung: false });
    return true;
  }
  // Is one of P's own side (not P) having its turn at that foe?
  turnTaken(id, P) {
    const e = this.turns.get(id);
    if (e) for (const [by, h] of e.by) if (by !== P.id && this.time <= h.until) return true;
    return false;
  }

  // The archer's kick: whoever's nearest in front goes back, guard or no guard, with a little harm (a guard stops that).
  // With nobody standing in reach, it lands on someone on the ground there.
  kick(P) {
    const st = P.st, fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
    let best = null, seen = null, bd = 1e9;
    for (const Q of this.players.values()) {
      if (!Q.alive || Q.team === P.team || this.truce) continue;
      const q = this.asSeen(Q, P.viewLag), dx = q.x - st.x, dz = q.z - st.z, d = Math.hypot(dx, dz), rank = d + (Q.st.down ? 100 : 0);
      if (d > KICK.reach + q.r || Math.abs(q.y - st.y) > 1.3 || rank >= bd) continue;
      if (d > q.r + 0.2 && (dx * fx + dz * fz) / d < Math.cos(KICK.arc)) continue;
      const dy = q.y + q.h * 0.52 - (st.y + EYE_H), l = Math.hypot(dx, dy, dz) || 1;
      if (this.world.raycast(st.x, st.y + EYE_H, st.z, dx / l, dy / l, dz / l, Math.max(0, l - q.r))) continue;
      best = Q; seen = q; bd = rank;
    }
    this.events.push(['kick', P.id, best ? best.id : 0]);
    if (!best) return;
    const q = best.st;
    if (q.down) { this.damage(best, P, KICK.downDmg, 'kick', { from: [st.x, st.z] }); return; }
    // Straight back from the kicker; a lunge, a leap or a dash coming in is stopped short.
    let dx = q.x - st.x, dz = q.z - st.z; const d = Math.hypot(dx, dz);
    if (d < 0.2) { dx = fx; dz = fz; } else { dx /= d; dz /= d; }
    q.lungeT = 0; q.dashT = 0;
    q.vx = dx * KICK.push; q.vz = dz * KICK.push; q.vy = Math.max(q.vy, KICK.up); q.onGround = false;
    const ax = st.x - seen.x, az = st.z - seen.z, al = Math.hypot(ax, az) || 1;
    this.damage(best, P, KICK.dmg, 'kick', { facing: (-Math.sin(seen.yaw) * ax - Math.cos(seen.yaw) * az) / al, from: [st.x, st.z] });
    if (q.down) { q.vx *= 0.55; q.vz *= 0.55; } // kicked off their feet: a body slides further than someone who lands standing
  }

  // Before the horn nobody can hurt or shove anybody on the other side: no arrows into the camp or out of it, no
  // blade, no kick, nothing thrown. (Whatever's in the air just ends where it lands.)
  get truce() { return this.phase === 'prep'; }

  // o: { facing (1 = they're looking straight at where it came from; left out, it can't be guarded), head, heavy,
  //      raw (what it takes off a guard), melee (a blow, which may be riposted), rip (1 a riposte, 2 one that answers
  //      a perfect block), from [x, z] }.
  //      Returns whether it was guarded. (Q.perfectAt === this.time afterward: by a perfect block.)
  damage(Q, P, dmg, cause, o = {}) {
    if (!Q.alive) return false;
    if (this.truce && !o.dev) return true;
    Q.hurtAt = this.time; // (on them or on their guard: either way they're in a fight)
    const q = Q.st, sp = SPECIES[q.species], boost = P && P.st && P.st.buffT > 0 ? 1.25 : 1;
    dmg = Math.round(dmg * boost);
    const hit = (n, guarded = 0, head = 0, worn = 0) => this.events.push(['hit', P ? P.id : 0, Q.id, n, guarded, head, o.heavy ? 1 : 0, worn, cause === 'kick' ? 1 : cause === 'bees' ? 2 : 0, o.rip | 0]);
    // On the ground: a moment's grace, then what comes may finish them.
    if (q.down) {
      if (this.time - Q.downAt < DOWN.grace) return false;
      Q.downHp -= dmg;
      hit(dmg);
      if (Q.downHp <= 0) this.kill(Q, P, cause);
      return false;
    }
    if (P) { Q.lastHitBy = P.id; Q.lastHitAt = this.time; }
    // A guard facing the blow stops all of it, and wears down by as much.
    let crushed = false;
    if (q.blocking && sp.block && o.facing != null && o.facing > GUARD.face) {
      // Raised just as it came in: a perfect block. It holds for whatever else lands in the same moment (a second
      // blade, the rest of a crossbow's bundle). A bot's guard goes up the instant it sees a swing, so its timing
      // only counts now and then. (A kick is the answer to a guard, so there's no meeting one perfectly.)
      const again = this.time - (Q.perfectAt ?? -9) < PERFECT.window;
      let keen = q.keen > 0 && cause !== 'kick';
      if (keen && !again && Q.bot && Math.random() >= PERFECT.bot) { q.keen = 0; keen = false; }
      if (keen) {
        if (!again) { q.guard = Math.min(sp.block.guard, q.guard + Math.round(sp.block.guard * PERFECT.back)); Q.stats.pb++; }
        Q.perfectAt = this.time;
        hit(0, 2);
        if (o.melee) {
          // Whoever swung is thrown off balance, and the blow straight back will hit harder.
          if (P && P.alive && !P.st.down) { P.st.stunT = Math.max(P.st.stunT, PERFECT.stagger); P.st.lungeT = 0; }
          if (sp.weapon.kind === 'melee') { q.ripT = RIPOSTE.window; Q.keenRip = this.time + RIPOSTE.window + 0.45; }
        }
        if (o.melee) { q.reelT = 0; if (q.swing < 0) q.queued = false; } // (a blow held ends the reeling)
        if (Q.bot) Q.bot.onHurt(P, o, true);
        return true;
      }
      if (o.crush) {
        // A well-charged blow goes through a held guard: the guard breaks outright, and part of the harm lands (CRUSH).
        q.guard = 0; q.guardT = GUARD.wait; q.guardOut = true; q.blocking = false; q.keen = 0;
        crushed = true;
        dmg = Math.round(dmg * CRUSH.dmg);
        if (P) P.stats.crush = (P.stats.crush || 0) + 1;
      } else {
        const was = q.guard;
        q.guard = Math.max(0, q.guard - Math.round((o.raw ?? dmg / boost) * boost * (cause === 'badger' ? GUARD.maul : cause === 'charge' ? GUARD.charge : 1)));
        q.guardT = GUARD.wait;
        hit(0, 1, 0, Math.round(was - q.guard));
        if (q.guard <= 0) { q.guardOut = true; q.blocking = false; this.events.push(['gb', Q.id, P ? P.id : 0]); }
        // A blow met and held: a moment to hit straight back.
        else if (o.melee && sp.weapon.kind === 'melee') q.ripT = RIPOSTE.window; // (a crossbow can't answer)
        if (o.melee) { q.reelT = 0; if (q.swing < 0) q.queued = false; } // (a blow held ends the reeling)
        if (Q.bot) Q.bot.onHurt(P, o, true);
        return true;
      }
    }
    Q.stats.took = (Q.stats.took || 0) + Math.min(dmg, Math.max(0, Q.hp));
    if (P && P !== Q) this.tally(P, Q, cause, o);
    Q.hp -= dmg;
    hit(dmg, 0, o.head ? 1 : 0);
    if (crushed) this.events.push(['gb', Q.id, P ? P.id : 0, 1]); // (the 1: smashed through, not worn down)
    if (Q.hp <= 0) { if (this.phase === 'live') this.fell(Q, P, cause); else this.kill(Q, P, cause); }
    else {
      // A blade that lands clean wins the exchange: whatever they were about to do is knocked away (REEL).
      if (o.melee) this.reel(Q, P);
      if (Q.bot) Q.bot.onHurt(P, o, false);
    }
    return false;
  }

  // What a blow that landed adds to the honors read out at the end (shared/honors.js).
  tally(P, Q, cause, o) {
    const s = P.stats;
    if (o.rip) s.rip++;
    if (o.head) s.head++;
    if (cause === 'kick') s.kick++;
    else if (cause === 'bees') s.sting++;
    else if (ITEMS[cause]) s.toss++;
    if (o.far) s.far = Math.max(s.far, o.far);
  }
  // A knockout for P, a defeat for Q: the counts, and how many P has had in a row since last going down.
  // (lost: false when it's no defeat, a change of side before the horn.)
  score(Q, P, lost = true) {
    if (lost) { Q.stats.d++; Q.run = 0; }
    if (P && P !== Q) { P.stats.k++; P.stats.best = Math.max(P.stats.best || 0, P.run = (P.run || 0) + 1); }
  }

  // Knocked down: on the ground, but not out of it yet.
  fell(Q, P, cause) {
    const q = Q.st;
    Q.hp = 0;
    dropAll(q);
    q.down = true; q.downA = 0; q.quitT = -1; q.h = DOWN.h;
    Q.downAt = this.time; Q.downT = DOWN.time; Q.downHp = DOWN.hp; Q.revive = 0; Q.helper = 0; Q.helpAt = -9;
    this.score(Q, P);
    this.events.push(['down', Q.id, P ? P.id : 0, cause, r2(q.x), r2(q.y), r2(q.z)]);
    Q.callDue = 0; Q.upBy = 0;
    if (Q.bot) { Q.bot.onDown(); this.botCall(Q); }
  }
  // A bot on the ground with a player of its side close by calls to them, a moment after it falls (CHEER.botCall).
  botCall(Q) {
    const at = (this.botCallAt ||= [-9, -9]);
    if (this.time - at[Q.team] < CHEER.botGap) return;
    for (const P of this.players.values()) {
      if (P.bot || !P.alive || P.st.down || P.team !== Q.team || Math.hypot(P.st.x - Q.st.x, P.st.z - Q.st.z) > CHEER.botCall) continue;
      at[Q.team] = this.time; Q.callDue = this.time + 0.9 + Math.random() * 0.8;
      return;
    }
  }

  // Time running out for those on the ground; it stands still while a friend is at work on them.
  stepFallen(dt) {
    if (this.phase === 'end') return;
    for (const Q of this.players.values()) {
      if (!Q.alive || !Q.st.down) continue;
      if (Q.callDue && this.time >= Q.callDue) { Q.callDue = 0; if (!Q.helper) this.events.push(['ch', Q.id, 1, 0]); }
      if (this.time - Q.helpAt < 0.4) continue; // (a late message isn't letting go)
      Q.helper = 0;
      Q.revive = Math.max(0, Q.revive - dt * DOWN.undo);
      if ((Q.downT -= dt) <= 0) this.kill(Q, null, 'bled');
    }
  }

  help(P, id, dt) {
    const Q = this.players.get(id);
    if (!Q || !Q.alive || !Q.st.down || Q.team !== P.team) return;
    Q.helpAt = this.time; Q.helper = P.id;
    Q.revive = Math.min(1, Q.revive + dt / DOWN.revive);
    if (Q.revive < 1) return;
    const q = Q.st;
    q.down = false; q.downA = 0; q.quitT = -1; q.h = BODY_H;
    Q.hp = Math.round(SPECIES[q.species].hp * DOWN.back);
    const close = Q.downT <= DOWN.close; // (with moments to spare)
    Q.downT = Q.downHp = Q.revive = Q.helper = 0; Q.callDue = 0;
    P.stats.up++; if (close) P.stats.nick = (P.stats.nick || 0) + 1;
    this.events.push(['up', Q.id, P.id, close ? 1 : 0]);
    // Thanks: a bot says it at once; a player's next cheer, if it comes soon, says it for them.
    Q.upBy = P.id; Q.upAt = this.time;
    if (Q.bot) { Q.bot.onUp(); this.thank(Q, 450); }
  }
  // ['ch', who, 0, ms to wait, who it thanks]: a cheer for the one who got them up.
  thank(Q, wait = 0) {
    Q.cheerAt = this.time; Q.cheerDue = this.time + wait / 1000;
    // (A bot turns to whoever it's thanking.)
    const H = this.players.get(Q.upBy);
    if (Q.bot && H && Number.isFinite(Q.bot.yaw)) Q.st.yaw = Q.bot.yaw = Math.atan2(Q.st.x - H.st.x, Q.st.z - H.st.z);
    this.events.push(['ch', Q.id, 0, wait, Q.upBy]);
    Q.upBy = 0;
  }

  // Out of it until they come back at their own end.
  kill(Q, P, cause) {
    const was = Q.st.down, left = was ? DOWN.time - Math.max(0, Q.downT) : 0;
    dropAll(Q.st);
    Q.alive = false; Q.hp = 0; Q.st.down = false; Q.st.h = BODY_H; Q.downT = Q.revive = Q.helper = 0;
    Q.fell = cause === 'swap' || cause === 'change' ? null : { x: Q.st.x, z: Q.st.z };
    // The wait runs from when they were knocked down, but always leaves time to choose what to come back as (Jake:
    // at least five seconds, however they went out). A change of side or creature was chosen already.
    const chose = cause === 'swap' || cause === 'change';
    Q.respawnT = chose ? this.wait(Q) : Math.max(RESPAWN.pick, was ? this.wait(Q) - left : this.wait(Q));
    // Being knocked down has counted already. Changing places before the battle starts, or after it's over, isn't a defeat.
    if (!was) this.score(Q, P, this.phase === 'live' || (cause !== 'swap' && cause !== 'change'));
    // Conquest: every creature knocked out of the battle costs its side a ticket (one got back up costs nothing).
    if (this.cq && this.phase === 'live' && cause !== 'swap' && cause !== 'change') this.tickets[Q.team] = Math.max(0, this.tickets[Q.team] - 1);
    this.events.push(['die', Q.id, P ? P.id : 0, cause, r2(Q.st.x), r2(Q.st.y), r2(Q.st.z), was ? 1 : 0]);
  }

  // A cheer: nothing but show. Friends with nothing better to do answer in a moment (before the horn, the whole camp
  // does). Knocked down, the same button calls for help instead. ['ch', who, down, ms to wait before it's heard].
  cheer(id) {
    const P = this.players.get(id);
    if (!P || !P.alive || this.time - (P.cheerAt ?? -9) < CHEER.gap) return;
    P.cheerAt = this.time;
    const down = P.st.down ? 1 : 0;
    if (!down) P.stats.cheer = (P.stats.cheer || 0) + 1;
    this.events.push(['ch', P.id, down, 0]);
    if (down) { P.calledAt = this.time; return; }
    P.cheerDue = this.time;
    // Just got up: this one is thanks to whoever did it.
    if (P.upBy && this.time - (P.upAt ?? -9) < CHEER.thanksT && this.players.get(P.upBy)?.alive) { this.events.pop(); this.thank(P); }
    P.upBy = 0;
    let n = 0;
    for (const Q of this.players.values()) {
      if (n >= CHEER.answers) break;
      if (!Q.bot || !Q.alive || Q.st.down || Q.team !== P.team || this.time - (Q.cheerAt ?? -9) < CHEER.again) continue;
      if (Math.hypot(Q.st.x - P.st.x, Q.st.z - P.st.z) > CHEER.reach) continue;
      if (this.phase === 'live' && [...this.players.values()].some((F) => F.alive && F.team !== Q.team && !F.st.down && Math.hypot(F.st.x - Q.st.x, F.st.z - Q.st.z) < CHEER.clear)) continue;
      Q.cheerAt = this.time; n++;
      const wait = Math.round(250 + Math.random() * 700);
      Q.cheerDue = this.time + wait / 1000;
      this.events.push(['ch', Q.id, 0, wait]);
    }
    // A high five: the nearest friend close by who has cheered just now too (or is about to answer).
    // ['hi', one, the other, ms until their paws meet]
    if (this.time - (P.fiveAt ?? -9) < CHEER.fiveT) return;
    // (Of several, the one in front of whoever cheered last: someone they can see counts as nearer.)
    let mate = null, md = 1e9;
    const fx = -Math.sin(P.st.yaw), fz = -Math.cos(P.st.yaw);
    for (const Q of this.players.values()) {
      if (Q === P || !Q.alive || Q.st.down || Q.team !== P.team || this.time - (Q.cheerAt ?? -9) > CHEER.fiveT || this.time - (Q.fiveAt ?? -9) < CHEER.fiveT) continue;
      const dx = Q.st.x - P.st.x, dz = Q.st.z - P.st.z, d = Math.hypot(dx, dz);
      if (d > CHEER.five || Math.abs(Q.st.y - P.st.y) > 1.2) continue;
      const s = d * ((dx * fx + dz * fz) / (d || 1) > 0.5 ? 0.4 : 1);
      if (s < md) { md = s; mate = Q; }
    }
    if (!mate) return;
    P.fiveAt = mate.fiveAt = this.time;
    P.stats.five = (P.stats.five || 0) + 1; mate.stats.five = (mate.stats.five || 0) + 1;
    this.events.push(['hi', P.id, mate.id, Math.round(Math.max(0, (mate.cheerDue ?? 0) - this.time) * 1000 + 140)]);
  }

  wait(P) { return this.phase === 'prep' ? RESPAWN.prep : this.cq ? CQ.respawn : this.isAttacker(P) ? RESPAWN.attack : RESPAWN.defend; }

  // A pick made in the last moment on the knocked-out screen can reach us just after they're back. Then they come back
  // again at once as the one they picked: not knocked out, nothing counted. Only while still unhurt and just arrived.
  latePick(P) {
    if (!P.alive || P.st.down || this.phase === 'end' || P.want === P.st.species || !SPECIES_IDS.includes(P.want)) return;
    if (this.time - (P.spawnedAt ?? -9) > LATE_PICK || P.hp < SPECIES[P.st.species].hp) return;
    this.spawn(P);
  }

  // Conquest: where a player wants to come back (a banner's number, or -1 for the camp).
  setSpawn(P, i) { P.spawnAt = Number.isInteger(i) && i >= 0 && i < (this.map.flags || []).length ? i : -1; }

  // A player becoming another creature (P.want), or changing sides: it knocks out the one they are, and they
  // come back after the usual wait for the side they're on now.
  change(P, team = P.team) {
    const side = team !== P.team;
    if (side) {
      P.team = team;
      // Anything still in the air was aimed at what are now their own side.
      this.projectiles = this.projectiles.filter((pr) => pr.owner !== P.id);
    }
    if (!P.alive) { if (side) P.respawnT = this.wait(P); return; }
    // Between rounds everyone comes back afresh anyway, so only a change of side shows.
    if (side || (this.phase !== 'end' && P.want !== P.st.species)) this.kill(P, null, side ? 'swap' : 'change');
  }

  // A barricade only comes down to the other side: its own side's blows don't tell on it.
  ownBar(id, P) { const p = this.world.pieces[id]; return !!(p.slot && P && this.bars[p.bar] && this.bars[p.bar].team === P.team); }

  damagePiece(id, dmg, P, x, y, z) {
    const w = this.world;
    if (!w.alive[id] || w.pieces[id].fixed || this.ownBar(id, P)) return; // (rock and bridges can't be broken)
    w.hp[id] -= dmg;
    // A barricade's sections share what it can take.
    const bar = w.pieces[id].slot;
    if (bar) for (const s of w.siblings(id)) if (w.alive[s]) w.hp[s] = w.hp[id];
    this.struck.set(id, this.time);
    if (P) P.stats.wreck += Math.min(dmg, w.hp[id] + dmg);
    if (w.hp[id] <= 0) {
      const gone = w.destroy(id);
      // (A barricade doesn't go back up: late joiners just don't hear of it.)
      this.brokenSince.push(...gone.filter((g) => !w.pieces[g].slot));
      if (bar) this.barGone(w.pieces[id].bar, gone);
      this.events.push(['pb', gone, r2(x), r2(y), r2(z), P ? P.id : 0]);
    } else this.events.push(['pd', id, Math.round(w.hp[id]), r2(x), r2(y), r2(z), P ? P.id : 0]);
  }

  // ---- barricades ----
  // A beaver's barricade going up where the sim found room (segs: per section { x, y, z, ry } or null). Each beaver keeps
  // BAR.each; beyond that, or with the battle's whole pool in use, the oldest crumbles to make way.
  buildBar(P, segs) {
    // (Placed exactly as every page will have it: to the centimetre, and the turn to a thousandth.)
    segs = segs.map((s) => (s ? { x: Math.round(s.x * 100) / 100, y: Math.round(s.y * 100) / 100, z: Math.round(s.z * 100) / 100, ry: Math.round(s.ry * 1000) / 1000 } : null));
    const w = this.world, boxes = segs.map((s) => (s ? barBox(s.x, s.y, s.z, s.ry) : null));
    // Anyone it would spring up on is moved clear: out the far side if they can get there without going through anything,
    // else back toward the beaver; with no way clear, the sections on them are left out. (Worked out before anything
    // changes: too few sections left and it doesn't go up at all.)
    const fx = -Math.sin(P.st.yaw), fz = -Math.cos(P.st.yaw), tmp = [], ctmp = [];
    const over = (q, x, z, b) => !!b && q.y < b.y + BAR.h && q.y + q.h > b.y && circleRect(x, z, bodyR(q) + 0.02, b);
    const inIt = (q, x, z) => boxes.some((b) => over(q, x, z, b));
    const blocked = (q, x, z) => {
      const r = bodyR(q);
      if (w.deep(x, z)) return true;
      for (const i of w.boxesIn(x - r, z - r, x + r, z + r, tmp)) { const p = w.pieces[i]; if (p.y + p.sy > q.y + STEP && p.y < q.y + q.h && circleRect(x, z, r, p)) return true; }
      for (const i of w.circlesIn(x - r - 1, z - r - 1, x + r + 1, z + r + 1, ctmp)) { const c = w.circles[i]; if (c.y1 > q.y + STEP && c.y0 < q.y + q.h && Math.hypot(x - c.x, z - c.z) < c.r + r) return true; }
      return false;
    };
    const moves = [];
    for (const Q of this.players.values()) {
      const q = Q.st;
      if (!Q.alive || !inIt(q, q.x, q.z)) continue;
      let to = null;
      for (const out of [1, -1]) {
        let x = q.x, z = q.z, ok = true;
        for (let k = 0; k < 24 && inIt(q, x, z); k++) { x += fx * out * 0.1; z += fz * out * 0.1; if (blocked(q, x, z)) { ok = false; break; } }
        if (ok && !inIt(q, x, z)) { to = [q, x, z, out]; break; }
      }
      if (to) moves.push(to);
      else boxes.forEach((b, k) => { if (over(q, q.x, q.z, b)) { boxes[k] = null; segs[k] = null; } });
    }
    if (segs.filter(Boolean).length < BAR.need) {
      // No room after all: nothing goes up, and the skill comes back.
      const st = P.st, max = SPECIES[st.species].ability.uses || 1;
      st.uses = Math.min(max, st.uses + 1); if (st.uses >= max) st.cd = 0;
      this.events.push(['nobar', P.id]);
      return;
    }
    const mine = [];
    let free = -1, oldest = -1;
    this.bars.forEach((b, i) => {
      if (!b) { if (free < 0) free = i; return; }
      if (b.owner === P.id) mine.push(i);
      if (oldest < 0 || b.at < this.bars[oldest].at) oldest = i;
    });
    if (mine.length >= BAR.each) { const i = mine.reduce((a, c) => (this.bars[c].at < this.bars[a].at ? c : a)); this.crumble(i); if (free < 0) free = i; }
    if (free < 0) { this.crumble(oldest); free = oldest; }
    for (const [q, x, z, out] of moves) { q.x = x; q.z = z; q.vx = fx * out * 4.5; q.vz = fz * out * 4.5; q.vy = Math.max(q.vy, 2.5); q.onGround = false; q.lungeT = 0; q.dashT = 0; }
    w.placeBar(free, segs);
    const ids = w.barIds(free).filter((id) => w.alive[id]);
    this.nav.barricade(ids, false, P.team);
    this.bars[free] = { owner: P.id, team: P.team, at: this.time };
    this.events.push(['bar', free, P.id, ...segs.map((s) => (s ? [r2(s.x), r2(s.y), r2(s.z), Math.round(s.ry * 1000)] : 0))]);
  }
  // Taken down to make way for a newer one: it falls apart where it stands.
  crumble(b) {
    const ids = this.world.barIds(b).filter((id) => this.world.alive[id]);
    if (ids.length) { const p = this.world.pieces[ids[0]]; this.events.push(['pb', ids, r2(p.x), r2(p.y + 0.8), r2(p.z), 0, 1]); }
    for (const id of ids) this.world.destroy(id);
    this.barGone(b, ids);
  }
  barGone(b, ids) { this.nav.barricade(ids, true); this.bars[b] = null; }
  barList() { return this.world.barsUp().map((u) => [u.b, Math.round(u.hp), ...u.segs.map((s) => (s ? [r2(s[0]), r2(s[1]), r2(s[2]), Math.round(s[3] * 1000)] : 0))]); }

  // ---- mending ----
  // A defender at work on a wall: a damaged piece is made good; a broken one is raised, once it's ready and
  // nobody (on either side) is standing where it goes.
  mend(P, id, dt) {
    const w = this.world, p = w.pieces[id];
    // (A piece built tougher than its kind, like Pinehold's palisade, is made good as much faster.)
    const tough = p.hp / KINDS[p.k].hp;
    if (w.alive[id]) { const was = w.hp[id]; w.hp[id] = Math.min(p.hp, was + MEND.heal[p.k] * tough * (this.time - (this.struck.get(id) ?? -9) < MEND.struckFor ? MEND.struck : 1) * dt); P.stats.mend += w.hp[id] - was; }
    else {
      const k = Math.min(1, (this.work.get(id) || 0) + dt / MEND.raise[p.k]);
      this.work.set(id, k);
      if (k >= 1 && this.clearOf(id)) {
        w.alive[id] = 1; w.hp[id] = Math.round(p.hp * MEND.back);
        P.stats.mend += w.hp[id];
        this.work.delete(id); this.mended.delete(id);
        this.brokenSince = this.brokenSince.filter((b) => b !== id);
        this.events.push(['rb', id, w.hp[id], P.id]);
        return;
      }
    }
    this.mended.add(id);
  }

  clearOf(id) {
    const p = this.world.pieces[id];
    // A ram standing in the gateway keeps the doors from going back up.
    if (this.ram?.alive) { const e = ends(this.ramAt()); for (const k of [0, 0.5, 1]) if (circleRect(e.nx + (e.tx - e.nx) * k, e.nz + (e.tz - e.nz) * k, RAM.wide / 2, p)) return false; }
    for (const Q of this.players.values()) if (Q.alive && Q.st.y < p.y + p.sy && Q.st.y + Q.st.h > p.y && circleRect(Q.st.x, Q.st.z, Q.st.r + 0.02, p)) return false;
    return true;
  }

  // ---- abilities ----
  ability(P, id, ev = {}) {
    const st = P.st;
    this.events.push(['ab', P.id, id]);
    if (id === 'barricade' && ev.bar) this.buildBar(P, ev.bar);
    if (id === 'howl') {
      for (const Q of this.players.values()) {
        if (!Q.alive || Q.st.down || Q.team !== P.team) continue;
        if (Math.hypot(Q.st.x - st.x, Q.st.z - st.z) > 11) continue;
        Q.hp = Math.min(SPECIES[Q.st.species].hp, Q.hp + 25);
        Q.st.buffT = 6;
      }
    } else if (id === 'smoke') {
      this.smokes.push({ x: st.x, y: st.y + 1, z: st.z, r: 5.5, t: 8 });
      this.events.push(['smoke', r2(st.x), r2(st.y), r2(st.z)]);
    } else if (id === 'keg') {
      const f = this.fwd(st);
      const [ex, ey, ez] = this.eye(st);
      this.projectiles.push({ id: this.nextProj++, kind: 'keg', owner: P.id, team: P.team, x: ex + f[0] * 0.6, y: ey - 0.2, z: ez + f[2] * 0.6,
        vx: f[0] * 13 + st.vx * 0.5, vy: f[1] * 13 + 4.5, vz: f[2] * 13 + st.vz * 0.5, fuse: 2.4, life: 6 });
    }
  }

  chargeContact(P) {
    const st = P.st;
    const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
    for (const Q of this.players.values()) {
      if (!Q.alive || Q.team === P.team || P.chargeHit.has(Q.id) || this.truce) continue;
      const dx = Q.st.x - st.x, dz = Q.st.z - st.z, d = Math.hypot(dx, dz);
      if (d > st.r + Q.st.r + 0.35 || Math.abs(Q.st.y - st.y) > 1.4) continue;
      if ((dx * fx + dz * fz) / (d || 1) < 0.2) continue;
      P.chargeHit.add(Q.id);
      const stopped = this.damage(Q, P, 22, 'charge', { facing: facingTo(Q.st, st.x, st.z), from: [st.x, st.z] });
      // Met with a perfect block, a charge stops dead: the badger bounces off and reels, and they stand their ground.
      if (stopped && Q.perfectAt === this.time) {
        st.chargeT = 0; st.stunT = Math.max(st.stunT, PERFECT.charge); st.vx = -fx * CHARGE.bounce; st.vz = -fz * CHARGE.bounce;
        this.events.push(['crash', P.id, r2(st.x + fx * st.r), r2(st.y + 0.9), r2(st.z + fz * st.r)]);
        break;
      }
      // Met with a guard, a charge only shoves them back (unless it broke it).
      if (stopped && !Q.st.guardOut) { Q.st.vx = fx * 6; Q.st.vz = fz * 6; continue; }
      if (!Q.st.down) Q.st.stunT = Math.max(Q.st.stunT, 0.9);
      Q.st.vx = fx * 9; Q.st.vz = fz * 9; Q.st.vy = 5;
    }
    const px = st.x + fx * (st.r + 0.3), pz = st.z + fz * (st.r + 0.3);
    for (const id of this.world.boxesIn(px - 0.5, pz - 0.5, px + 0.5, pz + 0.5, [])) {
      const p = this.world.pieces[id];
      if (!CHARGE.light.includes(p.k) || p.y > st.y + 1.6 || p.y + p.sy < st.y + 0.3 || P.chargeHit.has('p' + id)) continue;
      P.chargeHit.add('p' + id);
      this.damagePiece(id, CHARGE.through, P, px, st.y + 1, pz);
    }
  }

  // A charge ending against a wall: what it ran into takes the blow.
  crash(P, ids) {
    const st = P.st, x = st.x - Math.sin(st.yaw) * st.r, z = st.z - Math.cos(st.yaw) * st.r;
    this.events.push(['crash', P.id, r2(x), r2(st.y + 0.9), r2(z)]);
    const bars = new Set(); // (one blow to a barricade, however many of its sections were met)
    for (const id of ids) { const p = this.world.pieces[id]; if (p.slot) { if (bars.has(p.bar)) continue; bars.add(p.bar); } this.damagePiece(id, CHARGE.wall, P, x, st.y + 1, z); }
  }

  // ---- projectiles ----
  fireArrow(P, charge) {
    const st = P.st, w = SPECIES[st.species].weapon;
    const f = this.fwd(st);
    const [ex, ey, ez] = this.eye(st);
    const v = w.speedMin + (w.speedMax - w.speedMin) * charge;
    const id = this.nextProj++;
    this.projectiles.push({ id, kind: 'arrow', owner: P.id, team: P.team, x: ex + f[0] * 0.4, y: ey + f[1] * 0.4 - 0.05, z: ez + f[2] * 0.4,
      vx: f[0] * v, vy: f[1] * v, vz: f[2] * v, dmg: w.dmgMin + (w.dmgMax - w.dmgMin) * charge, life: 4, lag: P.viewLag, ox: ex, oz: ez });
    this.events.push(['fire', P.id, id]);
  }

  // The beaver's crossbow: a bundle of sticks sprays out (sprayOf), judged at once against what the shooter saw. Every
  // stick that finds a foe counts toward one blow on them; the rest stick in whatever they meet, or drop at the end of
  // their range.
  shoot(P) {
    const st = P.st, w = SPECIES[st.species].weapon;
    const [ex, ey, ez] = this.eye(st);
    this.events.push(['shot', P.id, r2(ex), r2(ey), r2(ez), Math.round(st.yaw * 1000), Math.round(st.pitch * 1000), st.swingN]);
    const foes = [];
    for (const Q of this.players.values()) if (Q.alive && Q.team !== P.team) { const q = this.asSeen(Q, P.viewLag); if (Math.hypot(q.x - ex, q.z - ez) < w.range + 2) foes.push([Q, q]); }
    const onFoe = new Map(), onPiece = new Map();
    for (const [oy, op] of sprayOf(st.swingN, w)) {
      const yaw = st.yaw + oy, pitch = Math.max(-1.5, Math.min(1.5, st.pitch + op)), cp = Math.cos(pitch);
      const dx = -Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp;
      const wall = this.world.raycast(ex, ey, ez, dx, dy, dz, w.range, { arrow: true });
      let t = wall ? wall.t : w.range, who = null;
      for (const [Q, q] of foes) {
        const tt = rayCyl(ex, ey, ez, dx, dy, dz, q.x, q.z, bodyR(q) + 0.06, q.y, q.y + q.h + 0.1);
        if (tt !== null && tt < t) { t = tt; who = [Q, q]; }
      }
      if (who) {
        const [Q, q] = who, y = ey + dy * t, head = !Q.st.down && y > q.y + q.h * 0.78;
        const o = onFoe.get(Q) || { dmg: 0, head: false, q };
        o.dmg += stickDmg(w, t) * (head ? w.head : 1); o.head ||= head; onFoe.set(Q, o);
      } else if (this.hitHive(ex, ey, ez, dx, dy, dz, t, P.team, P.id)) {
        // (a stick that found a hive: the bees are out)
      } else if (wall && wall.kind === 'piece') {
        const o = onPiece.get(wall.id) || { dmg: 0, at: null };
        o.dmg += stickDmg(w, t) * w.structure; o.at = [ex + dx * t, ey + dy * t, ez + dz * t]; onPiece.set(wall.id, o);
      }
    }
    const hx = -Math.sin(st.yaw), hz = -Math.cos(st.yaw);
    for (const [Q, o] of onFoe) {
      const q = o.q, ax = st.x - q.x, az = st.z - q.z, al = Math.hypot(ax, az) || 1;
      const facing = (-Math.sin(q.yaw) * ax - Math.cos(q.yaw) * az) / al;
      const stopped = this.damage(Q, P, o.dmg, 'sticks', { facing, head: o.head, raw: o.dmg, heavy: o.dmg >= 45, from: [st.x, st.z] });
      // Most of a bundle at close quarters knocks them back a step.
      if (!stopped && Q.alive && !Q.st.down && o.dmg >= 40) { Q.st.vx += hx * 4; Q.st.vz += hz * 4; }
    }
    for (const [id, o] of onPiece) this.damagePiece(id, o.dmg, P, o.at[0], o.at[1], o.at[2]);
  }

  stepProjectiles(dt) {
    const keep = [];
    for (const pr of this.projectiles) {
      pr.life -= dt;
      if (pr.kind === 'arrow') { if (this.stepArrow(pr, dt) && pr.life > 0) keep.push(pr); }
      else if (pr.kind === 'keg') { if (this.stepKeg(pr, dt)) keep.push(pr); }
      else if (pr.kind === 'item') { if (this.stepItem(pr, dt) && pr.life > 0) keep.push(pr); }
    }
    this.projectiles = keep;
  }

  stepArrow(pr, dt) {
    pr.vy -= 9.8 * dt;
    const sx = pr.vx * dt, sy = pr.vy * dt, sz = pr.vz * dt, len = Math.hypot(sx, sy, sz);
    const dx = sx / len, dy = sy / len, dz = sz / len;
    let wall = this.world.raycast(pr.x, pr.y, pr.z, dx, dy, dz, len, { arrow: true });
    // The ram's roof stops arrows: those pushing it are under cover.
    const rt = this.rayRamT(pr.x, pr.y, pr.z, dx, dy, dz, wall ? wall.t : len);
    if (rt != null) wall = { t: rt, kind: 'ram' };
    const maxT = wall ? wall.t : len;
    // Players: sample along the segment.
    const owner = this.players.get(pr.owner);
    for (let t = 0; t <= maxT; t += 0.2) {
      const x = pr.x + dx * t, y = pr.y + dy * t, z = pr.z + dz * t;
      for (const Q of this.players.values()) {
        if (!Q.alive || Q.team === pr.team) continue;
        const q = this.asSeen(Q, pr.lag || 0);
        if (y < q.y || y > q.y + q.h + 0.1) continue;
        if ((x - q.x) ** 2 + (z - q.z) ** 2 > (q.r + 0.08) ** 2) continue;
        const head = !Q.st.down && y > q.y + q.h * 0.78;
        // Shields stop arrows from the front.
        const tfx = -Math.sin(q.yaw), tfz = -Math.cos(q.yaw);
        const facing = -(tfx * dx + tfz * dz) / (Math.hypot(dx, dz) || 1);
        this.damage(Q, owner || null, pr.dmg * (head ? 1.5 : 1), 'arrow', { facing, head, raw: pr.dmg, from: [q.x - dx * 14, q.z - dz * 14], far: Math.round(Math.hypot(x - pr.ox, z - pr.oz)) });
        return false;
      }
    }
    if (this.hitHive(pr.x, pr.y, pr.z, dx, dy, dz, maxT, pr.team, pr.owner)) return false;
    if (wall) {
      const x = pr.x + dx * wall.t, y = pr.y + dy * wall.t, z = pr.z + dz * wall.t;
      if (wall.kind === 'piece') this.damagePiece(wall.id, pr.dmg * 0.25, owner, x, y, z);
      if (wall.kind === 'ram' && pr.team !== this.attackers()) this.damageRam(pr.dmg * 0.25, owner, x, y, z);
      // (An arrow in the ram is sent as stuck in piece -2, so it rides along with it.)
      this.events.push(['stick', r2(x), r2(y), r2(z), Math.round(Math.atan2(dx, dz) * 1000), Math.round(Math.asin(Math.max(-1, Math.min(1, dy))) * 1000), wall.kind === 'piece' ? wall.id : wall.kind === 'ram' ? -2 : -1]);
      return false;
    }
    pr.x += sx; pr.y += sy; pr.z += sz;
    return true;
  }

  // ---- things to pick up and throw (shared/pickups.js) ----
  // The nearest one within reach that's there to take goes into P's paw.
  grab(P) {
    const st = P.st, L = this.map.pickups;
    let best = -1, bd = PICKUP.reach;
    for (let i = 0; i < L.length; i++) {
      if (this.pk[i] > 0) continue;
      const d = Math.hypot(L[i].x - st.x, L[i].z - st.z);
      if (d < bd && Math.abs(L[i].y - st.y) < 1.6) { bd = d; best = i; }
    }
    if (best < 0) return false;
    const gold = this.gold.delete(best), it = gold ? ITEMS.gold : ITEMS[L[best].kind];
    st.carry = it.id; this.pk[best] = it.back;
    if (gold) P.stats.gold = (P.stats.gold || 0) + 1;
    this.events.push(['grab', P.id, best, gold ? 1 : 0]); // (1: the golden pumpkin, found)
    return true;
  }
  // Which pumpkins come up golden: all of them afresh (i not given), or the one that's just grown back.
  growGold(i) {
    if (i == null) { this.gold.clear(); for (const k of this.gourds) this.growGold(k); return; }
    this.gold.delete(i);
    if (this.map.pickups[i].kind === 'pumpkin' && Math.random() < GOLD.odds) this.gold.add(i);
  }

  throwItem(P, id) {
    const st = P.st, it = ITEMS[ITEM_IDS[id]];
    if (!it) return;
    const f = this.fwd(st), [ex, ey, ez] = this.eye(st);
    this.projectiles.push({ id: this.nextProj++, kind: 'item', item: id, owner: P.id, team: P.team, lag: P.viewLag,
      x: ex + f[0] * 0.5, y: ey - 0.15, z: ez + f[2] * 0.5, vx: f[0] * it.speed + st.vx * 0.5, vy: f[1] * it.speed + it.up, vz: f[2] * it.speed + st.vz * 0.5, life: 5 });
    this.events.push(['thr', P.id, id]);
  }

  // One in the air: it hits the first foe in its way (a guard facing it stops it, like an arrow), or comes down
  // somewhere. Either way that's the end of it, and a hive lets its bees out there.
  stepItem(pr, dt) {
    const it = ITEMS[ITEM_IDS[pr.item]];
    pr.vy -= PICKUP.grav * dt;
    const sx = pr.vx * dt, sy = pr.vy * dt, sz = pr.vz * dt, len = Math.hypot(sx, sy, sz) || 1e-6;
    const dx = sx / len, dy = sy / len, dz = sz / len;
    const wall = this.world.raycast(pr.x, pr.y, pr.z, dx, dy, dz, len, { arrow: true });
    const maxT = wall ? wall.t : len, owner = this.players.get(pr.owner) || null;
    // ['splat', what, x, y, z, who it hit (0 nobody), 1 if it landed on them unguarded and they're still standing]
    const end = (x, y, z, Q, landed = false) => {
      this.events.push(['splat', pr.item, r2(x), r2(y), r2(z), Q ? Q.id : 0, landed ? 1 : 0]);
      if (it.swarm) this.swarms.push({ x, y: Math.max(y, this.world.ground(x, z) + 0.9), z, t: SWARM.t, next: SWARM.every, team: pr.team, owner: pr.owner });
      return false;
    };
    for (let t = 0; t <= maxT; t += 0.15) {
      const x = pr.x + dx * t, y = pr.y + dy * t, z = pr.z + dz * t;
      for (const Q of this.players.values()) {
        if (!Q.alive || Q.team === pr.team) continue;
        const q = this.asSeen(Q, pr.lag || 0);
        if (y < q.y - it.r || y > q.y + q.h + it.r) continue;
        if ((x - q.x) ** 2 + (z - q.z) ** 2 > (q.r + it.r) ** 2) continue;
        const hl = Math.hypot(dx, dz) || 1, facing = -(-Math.sin(q.yaw) * dx - Math.cos(q.yaw) * dz) / hl;
        const stopped = this.damage(Q, owner, it.dmg, ITEM_IDS[pr.item], { facing, raw: it.dmg, heavy: !!it.heavy, from: [q.x - dx * 8, q.z - dz * 8] });
        if (!stopped && Q.alive && !Q.st.down) {
          if (it.push) { Q.st.vx += (dx / hl) * it.push; Q.st.vz += (dz / hl) * it.push; Q.st.vy = Math.max(Q.st.vy, 2.5); }
          if (it.stun) { Q.st.stunT = Math.max(Q.st.stunT, it.stun); Q.st.blocking = false; }
        }
        return end(x, y, z, Q, !stopped && Q.alive && !Q.st.down);
      }
    }
    { const hv = this.hiveOn(pr.x, pr.y, pr.z, dx, dy, dz, maxT, it.r, pr.owner); if (hv >= 0) { const p = this.map.pickups[hv]; this.burstHive(hv, pr.team, pr.owner); return end(p.x, p.y + (p.kind === 'hive' ? HIVE : GOURD).up, p.z, null); } }
    if (wall) return end(pr.x + dx * wall.t, pr.y + dy * wall.t, pr.z + dz * wall.t, null);
    pr.x += sx; pr.y += sy; pr.z += sz;
    // (Out over the river, it's gone with a splash.)
    if (this.world.water && pr.y < this.world.water.level) return end(pr.x, this.world.water.level, pr.z, null);
    return true;
  }

  // A hive on its stump, or a pumpkin where it lies (HIVE, GOURD in shared/pickups.js). The first whole one a shot
  // along this line meets within len, or -1. (A golden pumpkin is for a player to find: a bot's shot passes it by.)
  hiveOn(x, y, z, dx, dy, dz, len, pad = 0, owner = 0) {
    const L = this.map.pickups, bot = this.gold.size > 0 && !!this.players.get(owner)?.bot; let best = -1, bt = len;
    for (const i of this.targets) {
      if (this.pk[i] > 0 || (bot && this.gold.has(i))) continue;
      const p = L[i], T = p.kind === 'hive' ? HIVE : GOURD, cx = p.x - x, cy = p.y + T.up - y, cz = p.z - z, t = Math.max(0, Math.min(len, cx * dx + cy * dy + cz * dz));
      if (t > bt || Math.hypot(cx - dx * t, cy - dy * t, cz - dz * t) > T.r + pad) continue;
      best = i; bt = t;
    }
    return best;
  }
  // A pumpkin shot or blown apart where it lay: gone until another grows. A golden one is found by whoever did it.
  // ['splat', pumpkin or golden pumpkin, x, y, z, 0, 0, who did it]
  burstGourd(i, owner) {
    const p = this.map.pickups[i], gold = this.gold.delete(i), P = this.players.get(owner);
    this.pk[i] = ITEMS.pumpkin.back;
    if (gold && P) P.stats.gold = (P.stats.gold || 0) + 1;
    this.events.push(['splat', (gold ? ITEMS.gold : ITEMS.pumpkin).id, r2(p.x), r2(p.y + GOURD.up), r2(p.z), 0, 0, owner || 0]);
  }
  // Knocked off its stump: gone until another is there, and its bees are out for the side that did it.
  // ['splat', hive, x, y, z, 0, 1 (off its stump), who did it]
  burstHive(i, team, owner) {
    if (this.map.pickups[i].kind !== 'hive') return this.burstGourd(i, owner);
    const p = this.map.pickups[i], y = p.y + HIVE.up;
    this.pk[i] = ITEMS.hive.back;
    this.events.push(['splat', ITEMS.hive.id, r2(p.x), r2(y), r2(p.z), 0, 1, owner || 0]);
    this.swarms.push({ x: p.x, y: Math.max(y, this.world.ground(p.x, p.z) + 0.9), z: p.z, t: SWARM.t, next: SWARM.every, team, owner });
  }
  hitHive(x, y, z, dx, dy, dz, len, team, owner) {
    const i = this.hiveOn(x, y, z, dx, dy, dz, len, 0, owner);
    if (i < 0) return false;
    this.burstHive(i, team, owner);
    return true;
  }

  stepPickups(dt) {
    for (let i = 0; i < this.pk.length; i++) if (this.pk[i] > 0 && (this.pk[i] = Math.max(0, this.pk[i] - dt)) === 0) this.growGold(i);
    const keep = [];
    for (const s of this.swarms) {
      if ((s.t -= dt) <= 0) continue;
      keep.push(s);
      // Smoke settles them: in a smoke cloud they sting nobody.
      s.calm = this.smokes.some((m) => Math.hypot(m.x - s.x, m.z - s.z) < m.r && Math.abs(m.y - s.y) < 4);
      if ((s.next -= dt) > 0) continue;
      s.next += SWARM.every;
      if (s.calm) continue;
      const owner = this.players.get(s.owner) || null;
      for (const Q of this.players.values()) {
        if (!Q.alive || Q.team === s.team || Q.st.down) continue;
        if (Math.hypot(Q.st.x - s.x, Q.st.z - s.z) > SWARM.r || Math.abs(Q.st.y + 0.8 - s.y) > 3) continue;
        this.damage(Q, owner, SWARM.dmg, 'bees');
      }
    }
    this.swarms = keep;
  }

  stepKeg(pr, dt) {
    pr.fuse -= dt;
    // In over its head in the river, the fuse drowns: no bang, just a fizz.
    if (this.world.water && pr.y < this.world.water.level - 0.1 && this.world.deep(pr.x, pr.z)) { this.events.push(['fizz', r2(pr.x), r2(this.world.water.level), r2(pr.z)]); return false; }
    if (pr.fuse <= 0) { this.explode(pr); return false; }
    pr.vy -= 18 * dt;
    const nx = pr.x + pr.vx * dt, nz = pr.z + pr.vz * dt;
    // Bounce off boxes sideways.
    const b = { x: nx, z: nz };
    for (const id of this.world.boxesIn(nx - 0.3, nz - 0.3, nx + 0.3, nz + 0.3, [])) {
      const p = this.world.pieces[id];
      if (pr.y < p.y || pr.y > p.y + p.sy) continue;
      if (circleRect(nx, nz, 0.3, p)) { pr.vx *= -0.35; pr.vz *= -0.35; b.x = pr.x; b.z = pr.z; break; }
    }
    pr.x = b.x; pr.z = b.z;
    pr.y += pr.vy * dt;
    const g = this.world.groundAt(pr.x, pr.z, 0.25, pr.y + 0.3);
    if (pr.y < g + 0.3) {
      pr.y = g + 0.3;
      if (pr.vy < -2) pr.vy *= -0.3; else pr.vy = 0;
      pr.vx *= 0.82; pr.vz *= 0.82;
    }
    return true;
  }

  explode(pr) {
    const R = 4.8;
    this.events.push(['boom', r2(pr.x), r2(pr.y), r2(pr.z)]);
    const owner = this.players.get(pr.owner) || null;
    for (const Q of this.players.values()) {
      if (!Q.alive) continue;
      const q = Q.st;
      const d = Math.hypot(q.x - pr.x, q.y + 0.8 - pr.y, q.z - pr.z);
      if (d > R) continue;
      const k = 1 - d / R;
      if ((Q.team === pr.team && Q !== owner) || this.truce) continue;
      const dmg = 92 * Math.pow(k, 0.8) * (Q === owner ? 0.3 : 1);
      const hx = (q.x - pr.x) / (d || 1), hz = (q.z - pr.z) / (d || 1);
      const push = this.damage(Q, owner, dmg, 'keg', { facing: facingTo(q, pr.x, pr.z), from: [pr.x, pr.z] }) ? 0.4 : 1;
      q.vx += hx * 10 * k * push; q.vz += hz * 10 * k * push; q.vy = Math.max(q.vy, 6 * k * push);
    }
    for (const i of this.targets) { const p = this.map.pickups[i]; if (this.gold.has(i) && this.players.get(pr.owner)?.bot) continue; if (this.pk[i] <= 0 && Math.hypot(p.x - pr.x, p.y + (p.kind === 'hive' ? HIVE : GOURD).up - pr.y, p.z - pr.z) < R) this.burstHive(i, pr.team, pr.owner); }
    const bars = new Map(); // a barricade takes the blast once, at its nearest section
    for (const id of this.world.boxesIn(pr.x - R, pr.z - R, pr.x + R, pr.z + R, [])) {
      const p = this.world.pieces[id];
      const cx = Math.max(p.x - p.sx / 2, Math.min(pr.x, p.x + p.sx / 2));
      const cy = Math.max(p.y, Math.min(pr.y, p.y + p.sy));
      const cz = Math.max(p.z - p.sz / 2, Math.min(pr.z, p.z + p.sz / 2));
      const d = Math.hypot(cx - pr.x, cy - pr.y, cz - pr.z);
      if (d > R) continue;
      if (p.slot) { const b = bars.get(p.bar); if (!b || d < b[0]) bars.set(p.bar, [d, id, cx, cy, cz]); continue; }
      // (A keg is the one thing that opens a toughened wall quickly: see FORT_KEG.)
      this.damagePiece(id, (380 * (1 - d / R) + 60) * (p.wall && p.hp > KINDS[p.k].hp ? FORT_KEG[p.k] ?? 1 : 1), owner, cx, cy, cz);
    }
    if (this.ram?.alive && pr.team !== this.attackers()) {
      const at = this.ramAt(), gy = this.world.ground(at.x, at.z), d = Math.max(0, fromRam(at, pr.x, pr.z) - RAM.wide / 2, pr.y - gy - RAM.tall);
      if (d < R) this.damageRam(380 * (1 - d / R) + 60, owner, at.x, gy + 1, at.z);
    }
    for (const [d, id, cx, cy, cz] of bars.values()) this.damagePiece(id, 380 * (1 - d / R) + 60, owner, cx, cy, cz);
  }

  // ---- rounds ----
  stepRound(dt) {
    if (this.cq) return this.stepConquest(dt);
    if (this.phase === 'prep' && this.phaseT <= 0) { this.phase = 'live'; this.phaseT = this.stage === 1 ? SIEGE.stage1 : ROUND.live; this.events.push(['phase', 'live']); }
    else if (this.phase === 'live') {
      this.liveT += dt;
      this.stepRam(dt);
      const atkTeam = this.attackers();
      // Are the attackers bringing a banner down right now? (Keeps the clock from running out under them.)
      let onIt = false;
      if (this.stage === 1) {
        this.map.outposts.forEach((o, i) => {
          const q = this.posts[i];
          if (q.taken) return;
          const { att, def, on } = this.inRing(o, atkTeam);
          if (this.pull(q, 'p', att, def, on, dt)) onIt = true;
          q.cont = att > 0 && def >= att;
          if (q.p >= SIEGE.post) this.takePost(i);
        });
      } else {
        const { att, def, on } = this.inRing(this.map.objective, atkTeam);
        if (this.pull(this, 'progress', att, def, on, dt)) onIt = true;
        this.contested = att > 0 && def >= att;
      }
      this.best[this.round] = Math.max(this.best[this.round], siegeScore(this.posts, this.progress));
      if (this.stage === 2 && this.progress >= ROUND.capture) this.endRound(this.liveT);
      else if (this.phaseT <= 0) {
        // Overtime: the clock holds at nothing while the attackers are bringing a banner down, until they've stopped a
        // moment (held, or driven off) or it's run long enough.
        this.phaseT = 0;
        this.otGrace = onIt ? 1 : this.otGrace - dt;
        this.overtime = this.otGrace > 0 && this.otT < SIEGE.overtime;
        if (this.overtime) this.otT += dt;
        else this.endRound(false);
      }
    } else if (this.phase === 'end' && this.phaseT <= 0) {
      if (this.round === 0) this.startRound(1);
      else if (!this.over) { this.over = true; this.room.onMatchOver(this.winner()); }
    }
  }

  beingTaken(o) { const { att, def } = this.inRing(o, this.attackers()); return att > def; }

  // Who's standing in a capture ring: attackers and defenders up on their feet, and the attackers among them.
  inRing(o, atkTeam) {
    let att = 0, def = 0;
    const on = [];
    for (const P of this.players.values()) {
      if (!P.alive || P.st.down) continue;
      if (Math.hypot(P.st.x - o.x, P.st.z - o.z) > o.r || Math.abs(P.st.y - o.y) > 2.5) continue;
      if (P.team === atkTeam) { att++; on.push(P); } else def++;
    }
    return { att, def, on };
  }

  // Attackers who outnumber the defenders standing in a ring bring its banner down: at full speed (quicker the more of
  // them) with no defender in it, slowed by the share of the ring the defenders hold. As many defenders as attackers
  // hold it where it is; with no attacker in it, it creeps back up. Says whether it's coming down.
  pull(obj, key, att, def, on, dt) {
    if (att > def) {
      obj[key] += dt * Math.min(2, 1 + 0.25 * (att - 1)) * (att - def) / (att + def);
      for (const P of on) P.stats.cap += dt;
      return true;
    }
    if (att === 0) obj[key] = Math.max(0, obj[key] - dt * 0.2);
    return false;
  }

  // An outpost falls: it's the attackers' from now on. The first buys them more time; the second opens the fort.
  takePost(i) {
    const q = this.posts[i];
    q.taken = true; q.p = SIEGE.post; q.cont = false;
    this.events.push(['post', i]);
    if (this.map.outposts[i].id === 'lodge' && this.map.ram) this.makeRam();
    // (Taken in overtime, the clock starts again from what it's given.)
    this.otT = 0; this.otGrace = 0; this.overtime = false;
    if (this.posts.every((p) => p.taken)) {
      this.stage = 2;
      this.phaseT = SIEGE.stage2;
      this.events.push(['stage', 2]);
    } else this.phaseT = Math.max(0, this.phaseT) + SIEGE.bonus;
  }

  // ---- the ram ----
  // A new ram stands by the Lodge's woodpile (the Lodge has just fallen, or the last ram was broken a while ago).
  makeRam() {
    this.ram = { s: 0, hp: RAM.hp, alive: true, swing: 0, moving: 0, cont: false, by: null, rebuildT: 0 };
    this.events.push(['ram']);
  }

  ramAt() { return along(this.map.ram, this.ram.s); }

  // Where a ray meets a standing ram, or null.
  rayRamT(ox, oy, oz, dx, dy, dz, maxT) {
    if (!this.ram?.alive) return null;
    const at = this.ramAt();
    return rayRam(at, this.world.ground(at.x, at.z), ox, oy, oz, dx, dy, dz, maxT);
  }

  // The ram pushed along by attackers who outnumber the defenders beside it, at a ring's pace, slower uphill. With
  // nobody pushing it stays put, except on the causeway, where it rolls back down (though not once it's up against the
  // gate: there it stays, in the gateway, until it's broken). At the gate, while it's manned, it swings at the doors. A
  // broken one is rebuilt at the woodpile a while later.
  stepRam(dt) {
    const R = this.ram;
    if (!R) return;
    if (!R.alive) { if ((R.rebuildT -= dt) <= 0) this.makeRam(); return; }
    const T = this.map.ram, at = this.ramAt(), e = ends(at), gy = this.world.ground(at.x, at.z), atk = this.attackers();
    let att = 0, def = 0;
    R.by = null;
    for (const P of this.players.values()) {
      if (!P.alive || P.st.down || Math.abs(P.st.y - gy) > 2 || fromRam(at, P.st.x, P.st.z) > RAM.beside) continue;
      if (P.team === atk) { att++; R.by ||= P; } else def++;
    }
    R.cont = att > 0 && def >= att;
    R.moving = 0;
    const grade = (this.world.ground(e.nx, e.nz) - this.world.ground(e.tx, e.tz)) / (NOSE + RAM.len / 2);
    const atGate = R.s >= T.length - 0.01;
    if (att > def && !atGate) {
      R.s = Math.min(T.length, R.s + RAM.speed * Math.min(1.8, 1 + 0.2 * (att - 1)) * ((att - def) / (att + def)) * Math.max(0.4, 1 - 1.5 * Math.max(0, grade)) * dt);
      R.moving = 1;
      // Hay, crates and barrels in its way go under it.
      for (const id of this.world.boxesIn(e.nx - 1, e.nz - 1, e.nx + 1, e.nz + 1, [])) {
        const p = this.world.pieces[id];
        if (this.world.alive[id] && CHARGE.light.includes(p.k) && circleRect(e.nx, e.nz, 0.8, p)) this.damagePiece(id, 999, R.by, e.nx, p.y + p.sy / 2, e.nz);
      }
    } else if (att === 0 && grade > 0.08 && !atGate) { R.s = Math.max(0, R.s - RAM.back * dt); R.moving = -1; }
    if (R.moving) this.ramCrush();
    // At the gate: the log draws back while it's manned, and slams into the doors.
    const doors = this.doors.filter((p) => this.world.alive[p.id]);
    if (atGate && att > def && doors.length) {
      if ((R.swing += dt / RAM.every) >= 1) { R.swing = 0; this.ramStrike(e, doors, R.by); }
    } else R.swing = Math.max(0, R.swing - dt);
  }

  // A barricade the rolling ram meets, either side's, goes down under it, whole, falling away from it. (One standing
  // where it's left, unmoving, waits until it moves again.)
  ramCrush() {
    const R = this.ram, w = this.world, at = this.ramAt(), e = ends(at), r = RAM.wide / 2;
    const hit = new Set();
    for (const id of w.boxesIn(Math.min(e.nx, e.tx) - r, Math.min(e.nz, e.tz) - r, Math.max(e.nx, e.tx) + r, Math.max(e.nz, e.tz) + r, [])) {
      const p = w.pieces[id];
      if (!p.slot || hit.has(p.bar) || !w.alive[id]) continue;
      // (Only one on the ground it rolls along: not one up on a wall-walk over it.)
      const g = w.ground(p.x, p.z);
      if (p.y > g + 0.6 || p.y + p.sy < g) continue;
      if (![0, 0.25, 0.5, 0.75, 1].some((k) => circleRect(e.nx + (e.tx - e.nx) * k, e.nz + (e.tz - e.nz) * k, r, p))) continue;
      hit.add(p.bar);
      // (Told from the nearest point of the ram's middle line, so it falls away from the ram, and up over its roof.)
      const vx = e.nx - e.tx, vz = e.nz - e.tz, k = Math.max(0, Math.min(1, ((p.x - e.tx) * vx + (p.z - e.tz) * vz) / (vx * vx + vz * vz)));
      this.damagePiece(id, 1e6, this.ownBar(id, R.by) ? null : R.by, e.tx + vx * k, g + RAM.tall - 0.6, e.tz + vz * k);
    }
  }

  ramStrike(e, doors, by) {
    const y = this.world.ground(e.nx, e.nz) + 1.2;
    this.events.push(['ramhit', r2(e.nx), r2(y), r2(e.nz)]);
    for (const p of doors) this.damagePiece(p.id, RAM.blow, by, e.nx + (p.x - e.nx) * 0.4, y, p.z);
  }

  damageRam(dmg, P, x, y, z) {
    const R = this.ram;
    if (!R?.alive) return;
    R.hp -= dmg;
    if (P) P.stats.wreck += Math.min(dmg, R.hp + dmg);
    this.events.push(['ramd', Math.max(0, Math.round(R.hp)), r2(x), r2(y), r2(z), P ? P.id : 0]);
    if (R.hp <= 0) {
      R.alive = false; R.rebuildT = RAM.rebuild; R.swing = 0; R.moving = 0;
      const at = this.ramAt();
      this.events.push(['ramx', r2(at.x), r2(this.world.ground(at.x, at.z)), r2(at.z)]);
    }
  }

  // The ram at a glance: how far along (cm), its health (-1 once broken), moving forward (1), rolling back (2), held (4),
  // and how far the log is drawn back (hundredths); or 0 before there is one.
  ramView() {
    const R = this.ram;
    return R ? [Math.round(R.s * 100), R.alive ? Math.max(0, Math.round(R.hp)) : -1, (R.moving > 0 ? 1 : 0) | (R.moving < 0 ? 2 : 0) | (R.cont ? 4 : 0), Math.round(R.swing * 100)] : 0;
  }

  // ---- conquest ----
  stepConquest(dt) {
    if (this.phase === 'prep') { if (this.phaseT <= 0) { this.phase = 'live'; this.phaseT = CQ.time; this.events.push(['phase', 'live']); } return; }
    if (this.phase === 'end') { if (this.phaseT <= 0 && !this.over) { this.over = true; this.room.onMatchOver(this.winner()); } return; }
    const held = [0, 0];
    this.map.flags.forEach((m, i) => {
      const f = this.flags[i];
      f.n[0] = f.n[1] = 0;
      const on = [[], []];
      for (const P of this.players.values()) {
        if (!P.alive || P.st.down) continue;
        if (Math.hypot(P.st.x - m.x, P.st.z - m.z) > m.r || Math.abs(P.st.y - m.y) > (m.cave ? 2.2 : 2.8)) continue;
        f.n[P.team]++; on[P.team].push(P);
      }
      const d = f.n[1] - f.n[0];
      f.cont = f.n[0] > 0 && f.n[1] > 0;
      const was = f.own, wasC = f.c;
      if (d !== 0) {
        // The side with more creatures on it pulls the banner its way, faster the more of them there are.
        const team = d > 0 ? 1 : 0, dir = team === 1 ? 1 : -1;
        const k = Math.min(CQ.crowdMax, 1 + CQ.crowd * (Math.abs(d) - 1)) / CQ.capture;
        f.c = Math.max(-1, Math.min(1, f.c + dir * k * dt));
        f.by = f.c !== wasC ? team : -1;
        if (f.c !== wasC) for (const P of on[team]) P.stats.cap += dt;
      } else if (!f.cont) {
        // Left alone, a held banner creeps back up its pole; one nobody holds drifts back to the middle.
        f.by = -1;
        const home = f.own === 1 ? 1 : f.own === 0 ? -1 : 0;
        f.c += Math.max(-0.06 * dt, Math.min(0.06 * dt, home - f.c));
      } else f.by = -1;
      if (f.c >= 1 - 1e-6) { f.c = 1; f.own = 1; }
      else if (f.c <= -1 + 1e-6) { f.c = -1; f.own = 0; }
      else if ((f.own === 0 && f.c > 0) || (f.own === 1 && f.c < 0)) f.own = -1;
      if (f.own !== was) this.events.push(['flag', i, f.own, was]);
      if (f.own >= 0) held[f.own]++;
    });
    // Short of banners: that side's tickets drain away.
    if (held[0] !== held[1]) { const lose = held[0] > held[1] ? 1 : 0; this.tickets[lose] = Math.max(0, this.tickets[lose] - this.bleed * Math.abs(held[0] - held[1]) * dt); }
    // How the tickets went, every five seconds, for the results.
    if (!this.cqHist) this.cqHist = [];
    if (this.tickN % 150 === 0) this.cqHist.push([Math.round(CQ.time - this.phaseT), Math.ceil(this.tickets[0]), Math.ceil(this.tickets[1])]);
    this.held = held;
    const out = this.tickets[0] <= 0 ? 0 : this.tickets[1] <= 0 ? 1 : -1;
    if (out >= 0 || this.phaseT <= 0) this.endConquest(out >= 0 ? 1 - out : this.tickets[0] > this.tickets[1] + 0.5 ? 0 : this.tickets[1] > this.tickets[0] + 0.5 ? 1 : -1);
  }

  endConquest(winner) {
    this.phase = 'end';
    this.phaseT = ROUND.matchEnd;
    this.cqWinner = winner;
    this.results = [Math.ceil(this.tickets[0]), Math.ceil(this.tickets[1])];
    (this.cqHist ||= []).push([Math.round(CQ.time - this.phaseT), this.results[0], this.results[1]]);
    this.events.push(['round', 0, winner]);
  }

  endRound(took) {
    this.results[this.round] = took;
    this.taken[this.round] = this.posts.filter((q) => q.taken).length;
    this.overtime = false;
    this.phase = 'end';
    this.phaseT = this.round === 0 ? ROUND.end : ROUND.matchEnd;
    this.events.push(['round', this.round, took === false ? -1 : Math.round(took)]);
  }

  startRound(r) {
    this.round = r;
    this.phase = 'prep'; this.phaseT = ROUND.prep; this.progress = 0; this.contested = false;
    this.newStages();
    for (const P of this.players.values()) P.fell = null;
    this.world.reset();
    // News of pieces from this last tick is about the world just put back: it mustn't reach anyone after the fresh start.
    this.events = this.events.filter((e) => !['bar', 'pb', 'pd', 'rb', 'mh', 'mw', 'stick'].includes(e[0]));
    this.brokenSince = []; this.work.clear(); this.mended.clear(); this.struck.clear();
    for (let b = 0; b < BAR.pool; b++) if (this.bars[b]) this.barGone(b, this.world.barIds(b)); // (world.reset took them down)
    this.projectiles = []; this.smokes = []; this.swarms = []; this.pk.fill(0); this.growGold();
    for (const P of this.players.values()) this.spawn(P);
    this.room.sendInit();
  }

  // Team 0 attacked in round 0, team 1 in round 1.
  winner() {
    if (this.cq) return this.cqWinner ?? -1;
    const [a, b] = this.results;
    if (a !== false && a != null && (b === false || b == null)) return 0;
    if (b !== false && b != null && (a === false || a == null)) return 1;
    if (a !== false && b !== false && a != null && b != null) return a < b ? 0 : b < a ? 1 : -1;
    // Neither side took the banner: whoever got closest wins.
    const [p0, p1] = this.best;
    return p0 > p1 + 0.5 ? 0 : p1 > p0 + 0.5 ? 1 : -1;
  }

  // ---- network views ----
  initFor() {
    return { broken: this.brokenSince.slice(), damaged: this.damagedList(), bars: this.barList(), work: [...this.work].map(([id, k]) => [id, Math.round(k * 100)]), round: this.round, attackers: this.attackers(), phase: this.phase,
      mode: this.mode, map: this.map.id, cq: this.cq ? this.cqView() : undefined, tickets0: this.ticketsStart, stage: this.stage, posts: this.postView(), ram: this.ramView() };
  }
  // Siege's outposts at a glance: how far each one's banner has come down, in hundredths, or -1 once taken.
  postView() { return this.posts.map((q) => (q.taken ? -1 : Math.round((q.p / SIEGE.post) * 100))); }
  // Conquest at a glance: [tickets Russet, tickets Bluebell, then per banner: holder, pull (-100..100), in dispute, pulling side].
  cqView() {
    const out = [Math.ceil(this.tickets[0]), Math.ceil(this.tickets[1])];
    for (const f of this.flags) out.push(f.own, Math.round(f.c * 100), f.cont ? 1 : 0, f.by);
    return out;
  }
  damagedList() {
    const out = [];
    const w = this.world;
    for (let i = 0; i < w.slot0; i++) if (w.alive[i] && w.hp[i] < w.pieces[i].hp) out.push([i, Math.round(w.hp[i])]);
    return out;
  }

  snapshot() {
    const ps = [];
    for (const P of this.players.values()) {
      const s = P.st;
      if (!s) continue;
      const sp = SPECIES[s.species];
      let flags = (P.alive ? 1 : 0) | (s.blocking ? 2 : 0) | (s.onGround ? 4 : 0) | (s.stunT > 0 ? 8 : 0) | (s.chargeT > 0 ? 16 : 0) | (s.buffT > 0 ? 32 : 0) | (s.dashT > 0 ? 64 : 0)
        | (s.build >= 0 && P.alive ? 1024 : 0) | (s.down && P.alive ? 2048 : 0) | (s.help && P.alive ? 4096 : 0) | (s.guardOut ? 8192 : 0) | (s.kickT >= 0 && P.alive ? 16384 : 0) | (s.lungeC >= 0 ? 128 : 0) | (s.nockT > 0 ? 256 : 0) | (s.lungeT > 0 && s.combo === 3 ? 512 : 0)
        | ((s.carry | 0) << 15); // (what's in paw to throw: three bits)
      const row = [P.id, r2(s.x), r2(s.y), r2(s.z), Math.round(s.yaw * 1000), Math.round(s.pitch * 1000), Math.max(0, Math.round(P.hp)), flags,
        s.swingN, SPECIES_IDS.indexOf(s.species), Math.round(s.draw * 100), P.team, Math.round(Math.hypot(s.vx, s.vz) * 10), s.combo | 0,
        sp.block ? Math.round((s.guard / sp.block.guard) * 100) : 0];
      // On the ground: time left and how far they've been helped up, in hundredths.
      if (s.down && P.alive) row.push(Math.round((Math.max(0, P.downT) / DOWN.time) * 100), Math.round(P.revive * 100), P.helper);
      ps.push(row);
    }
    const pr = this.projectiles.map((p) => [p.id, p.kind === 'arrow' ? 0 : p.kind === 'item' ? 1 + p.item : 1, r2(p.x), r2(p.y), r2(p.z), r2(p.vx), r2(p.vy), r2(p.vz), p.owner]);
    // Repairs under way: how far a broken piece has been raised, or how whole a damaged one is again.
    for (const id of this.mended) this.events.push(this.world.alive[id] ? ['mh', id, Math.round(this.world.hp[id])] : ['mw', id, Math.round((this.work.get(id) || 0) * 100)]);
    this.mended.clear();
    const ev = this.events;
    this.events = [];
    return {
      t: 's', tm: Math.round(this.time * 1000), p: ps, pr, ev,
      sm: this.smokes.map((s) => [r2(s.x), r2(s.y), r2(s.z), Math.round(s.t * 10)]),
      // Things to pick up: a bit for each one that's there (in the map's order). The bees: where, and tenths of a second left.
      pk: this.pk.reduce((b, t, i) => (t > 0 ? b : b | (1 << i)), 0),
      pg: this.gold.size ? [...this.gold].reduce((b, i) => b | (1 << i), 0) : undefined, // (the golden ones among them)
      bz: this.swarms.length ? this.swarms.map((s) => [r2(s.x), r2(s.y), r2(s.z), Math.round(s.t * 10), s.team, s.calm ? 1 : 0]) : undefined,
      // Siege: round, attackers, phase, clock, banner pulled, banner in dispute, stage, outposts (see postView), which
      // outposts are in dispute (a bit each), overtime, the ram (see ramView).
      g: [this.round, this.attackers(), this.phase, Math.max(0, Math.round(this.phaseT * 10)), Math.round(this.progress * 10), this.contested ? 1 : 0,
        this.stage, this.postView(), this.posts.reduce((b, q, i) => b | (q.cont ? 1 << i : 0), 0), this.overtime ? 1 : 0, this.ramView()],
      cq: this.cq ? this.cqView() : undefined,
      sb: this.tickN % 30 === 0 ? [...this.players.values()].map((P) => [P.id, P.stats.k, P.stats.d, Math.round(P.stats.wreck), Math.round(P.stats.cap), Math.round(P.stats.mend), P.stats.up]) : undefined,
    };
  }

  selfState(id) {
    const P = this.players.get(id);
    if (!P || !P.st) return null;
    const o = { ack: P.lastSeq, hp: Math.round(P.hp), alive: P.alive, respawn: Math.max(0, Math.round(P.respawnT * 10)), spawnN: P.spawnN, want: P.want };
    for (const k of PREDICTED) o[k] = typeof P.st[k] === 'number' ? Math.round(P.st[k] * 10000) / 10000 : P.st[k];
    return o;
  }

  honors() { return pickHonors([...this.players.values()].map((P) => ({ id: P.id, bot: !!P.bot, stats: P.stats }))); }

  scoreboard() {
    return [...this.players.values()].map((P) => ({ id: P.id, k: P.stats.k, d: P.stats.d, w: Math.round(P.stats.wreck), c: Math.round(P.stats.cap), m: Math.round(P.stats.mend || 0), u: P.stats.up || 0 }));
  }
}
