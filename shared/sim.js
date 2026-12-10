// One fixed simulation step for a player, from one input command. Pure and shared, so the client
// can predict its own movement and attacks and the server can confirm them.
import { SPECIES, BODY_H, EYE_H, GRAVITY, LUNGE, LEAP, MEND, GUARD, KICK, CHARGE, DOWN, PERFECT, swingDef, nextStep } from './species.js';

export const SIM_DT = 1 / 30;
// The server sends timers rounded, so anything this close to a threshold counts as having reached it;
// otherwise the server and a player's own prediction can disagree by a whole step.
const EPS = 2e-3;
const tickDown = (v, dt) => (v - dt < EPS ? 0 : v - dt);
export const BTN = { attack: 1, block: 2, jump: 4, ability: 8, build: 16 };

export function newPlayerState(species, x, y, z, yaw) {
  const sp = SPECIES[species];
  return {
    species, x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0, r: sp.radius, h: BODY_H,
    onGround: false, jumps: 0, prevBtn: 0, deck: false, // deck: last stood on something built (a bridge), not the ground
    swing: -1, swingN: 0, draw: 0, nockT: 0, blocking: false, // nockT: seconds until the next arrow is on the string
    combo: 0, comboT: 0, queued: false, foil: false, ripT: 0, holdT: -1, // foil: this swing was guarded, no chaining on; ripT: seconds left to riposte
    miss: false, reelT: 0, // miss: this swing landed on nothing (MISS); reelT: seconds left reeling from a blow, no attack begun (REEL)
    ownHold: false, lungeC: -1, lungeK: 0, lungeT: 0, lungeV: 0,
    cd: 0, uses: sp.ability.uses || 1, dashT: 0, // cd: seconds till the skill (or its next use) is back; uses: how many are ready
    chargeT: 0, stunT: 0, buffT: 0,
    guard: sp.block ? sp.block.guard : 0, guardT: 0, guardOut: false, // what's left of the guard, seconds till it starts coming back, worn right down
    carry: 0, // what's in paw to throw (a number from ITEM_IDS in shared/pickups.js; 0 nothing)
    keen: 0, keenCd: 0, // seconds left in which a blow met by this raise of the guard is a perfect block, and until a raise can be one again
    kickT: -1, kickCd: 0, kickN: 0, // how far into a kick, seconds until the next, and how many
    down: false, downA: 0, quitT: -1, // knocked down, for how long, and how long the give-up button has been held
    build: -1, // the wall piece being mended this step
    help: 0,   // the fallen friend being helped up this step
  };
}

// Fields the server sends back for its own player so the client can rewind and replay.
export const PREDICTED = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'onGround', 'deck', 'jumps', 'prevBtn', 'swing', 'swingN', 'draw', 'nockT', 'blocking', 'cd', 'uses', 'dashT', 'chargeT', 'stunT', 'buffT', 'species',
  'combo', 'comboT', 'queued', 'foil', 'miss', 'reelT', 'ripT', 'holdT', 'ownHold', 'lungeC', 'lungeK', 'lungeT', 'lungeV', 'guard', 'guardT', 'guardOut', 'keen', 'keenCd', 'carry', 'kickT', 'kickCd', 'kickN', 'down', 'downA', 'quitT'];

// The fallen friend someone standing here could help up: the nearest within reach that they're facing, with
// nothing solid between. fallen: [{ id, x, y, z }]. 0 if there's nobody.
export function helpTarget(p, fallen, world) {
  let best = 0, bd = DOWN.reach;
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  for (const q of fallen) {
    const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
    if (d > bd || Math.abs(q.y - p.y) > 1.4) continue;
    if (d > 0.6 && (dx * fx + dz * fz) / d < 0.3) continue;
    const dy = q.y + 0.4 - (p.y + EYE_H), l = Math.hypot(dx, dy, dz);
    if (world.raycast(p.x, p.y + EYE_H, p.z, dx / l, dy / l, dz / l, l - 0.3, { noTrees: true })) continue;
    best = q.id; bd = d;
  }
  return best;
}

// The skill coming back. One with several uses gets them back one at a time.
function cool(p, sp, dt) {
  if (p.cd <= 0) return;
  p.cd = tickDown(p.cd, dt);
  const max = sp.ability.uses || 1;
  if (p.cd === 0 && p.uses < max && ++p.uses < max) p.cd = sp.ability.cd;
}

// Everything a creature was in the middle of, dropped.
export function dropAll(p) {
  p.swing = -1; p.queued = false; p.foil = false; p.miss = false; p.reelT = 0; p.ripT = 0; p.combo = 0; p.comboT = 0; p.holdT = -1; p.ownHold = false;
  p.lungeC = -1; p.lungeT = 0; p.draw = 0; p.nockT = 0; p.kickT = -1; p.dashT = 0; p.chargeT = 0; p.stunT = 0; p.blocking = false; p.keen = 0; p.build = -1; p.help = 0; p.carry = 0;
}

// cmd: { mx, mz (-1..1 strafe/forward), yaw, pitch, b (buttons), idle (a stand-in step while input is late),
//        pen { x, z, r } (attackers are held inside it until the battle starts), out { x, z, r } (kept out of it),
//        defend (may mend walls),
//        help (id of a fallen friend in reach, or 0) }
// Returns events: { strike (1..3 combo step, 4 lunge, 5 riposte), lunge, fire (charge 0..1), shot (a crossbow loosed; swingN numbers it), nocked, ability, bar (where a barricade goes),
//   noRoom (a barricade with nowhere to stand), jumped, landed, quit, kicked (begun), kick (lands), crash (pieces a charge ran into) }
export function stepPlayer(p, cmd, world, dt = SIM_DT) {
  const sp = SPECIES[p.species];
  const ev = {};
  p.yaw = cmd.yaw; p.pitch = Math.max(-1.45, Math.min(1.45, cmd.pitch));
  let b = cmd.b | 0;
  p.h = p.down ? DOWN.h : BODY_H;
  if (p.down) return crawl(p, cmd, b, world, dt, ev);
  // Helping a fallen friend up comes before mending, and takes both paws too.
  p.help = cmd.help && (b & BTN.build) && p.stunT <= 0 && p.chargeT <= 0 && p.dashT <= 0 && p.swing < 0 && p.lungeC < 0 ? cmd.help : 0;
  if (p.help) { b &= ~(BTN.attack | BTN.block | BTN.ability); p.draw = 0; }
  // Mending a wall takes both paws: no attacking, guarding or skills while at it.
  p.build = !p.help && cmd.defend && (b & BTN.build) && p.stunT <= 0 && p.chargeT <= 0 && p.dashT <= 0 && p.swing < 0 && p.lungeC < 0 ? world.mendTarget(p) : -1;
  if (p.build >= 0) { b &= ~(BTN.attack | BTN.block | BTN.ability); p.draw = 0; }
  let pressed = b & ~p.prevBtn;
  p.prevBtn = b;
  cool(p, sp, dt);
  const reelWas = p.reelT > 0;
  for (const k of ['dashT', 'chargeT', 'stunT', 'buffT', 'comboT', 'lungeT', 'ripT', 'reelT']) if (p[k] > 0) p[k] = tickDown(p[k], dt);
  const stunned = p.stunT > 0;
  // Reeling from a blow (REEL): free to move and guard, but no attack begins until it's over.
  const reeling = p.reelT > 0;
  // Something picked up is in paw (shared/pickups.js): the attack button throws it, and does nothing else until it has.
  if (p.carry) {
    if ((pressed & BTN.attack) && !stunned && p.chargeT <= 0 && p.swing < 0 && p.lungeC < 0) { ev.threw = p.carry; p.carry = 0; }
    b &= ~BTN.attack; pressed &= ~BTN.attack; p.draw = 0;
  }

  // ---- attacks ----
  const w = sp.weapon;
  const held = !!(b & BTN.attack);
  // A stand-in step (the player's input is late) keeps buttons as they were but doesn't count toward
  // a hold, a lunge's charge or a bow's draw, so lag can't turn a tap into a hold.
  const idle = !!cmd.idle;
  // The guard comes back once it's been left alone a moment.
  if (sp.block) {
    if (p.guardT > 0) p.guardT = tickDown(p.guardT, dt);
    else if (p.guard < sp.block.guard) p.guard = Math.min(sp.block.guard, p.guard + sp.block.guard * GUARD.regen * (p.blocking ? GUARD.held : 1) * dt);
    if (p.guardOut && p.guard >= sp.block.guard - EPS) p.guardOut = false;
  }
  // The archer kicks instead: a press starts one, and it lands a moment later.
  if (sp.kick) {
    if (p.kickCd > 0) p.kickCd = tickDown(p.kickCd, dt);
    if (p.kickT >= 0) {
      const was = p.kickT;
      p.kickT += dt;
      if (stunned) p.kickT = -1;
      else if (was < KICK.wind - EPS && p.kickT >= KICK.wind - EPS) ev.kick = true;
      if (p.kickT >= KICK.time - EPS) p.kickT = -1;
    } else if ((pressed & BTN.block) && p.kickCd <= 0 && !stunned) { p.kickT = 0; p.kickCd = KICK.cd; p.kickN = (p.kickN + 1) % 256; ev.kicked = true; }
  }
  const guardWas = p.blocking;
  p.blocking = !!(sp.block && !p.guardOut && (b & BTN.block) && p.swing < 0 && p.lungeC < 0 && !stunned && p.chargeT <= 0);
  // A guard that goes up on a fresh press is keen for a moment: a blow it meets in that time is a perfect block
  // (see PERFECT). One that was up already, or comes back up by itself after a swing, is an ordinary guard.
  if (sp.block) {
    if (p.keenCd > 0) p.keenCd = tickDown(p.keenCd, dt);
    if (!p.blocking) p.keen = 0;
    else if (!guardWas && (pressed & BTN.block) && p.keenCd <= 0) { p.keen = PERFECT.window; p.keenCd = PERFECT.again; }
    else if (p.keen > 0) p.keen = tickDown(p.keen, dt);
  }
  if (w.kind === 'melee') {
    // How long the latest press has been held (-1 once let go): a tap strikes, a hold lunges.
    if (pressed & BTN.attack) p.holdT = 0; else if (held && p.holdT >= 0 && !idle) p.holdT += dt;
    if (!held) { p.holdT = -1; p.ownHold = false; }
    const free = !p.blocking && !stunned && p.chargeT <= 0;
    // ownHold: the press that began this swing is still down (a press during a swing only queues the next).
    const start = (step) => { p.combo = step; p.swing = 0; p.swingN = (p.swingN + 1) % 256; p.queued = false; p.foil = false; p.miss = false; p.comboT = 0; p.ownHold = held; };
    // A press while reeling is kept (and a button still held when it ends counts as one): the blow begins then.
    if (reeling) { if ((pressed & BTN.attack) && p.ripT <= 0) p.queued = true; }
    else if (reelWas && p.swing < 0 && p.lungeC < 0 && (p.queued || held)) { pressed |= BTN.attack; p.holdT = held ? 0 : -1; p.queued = false; }
    // Drawn back for a lunge: let go to throw yourself forward into a thrust.
    if (p.lungeC >= 0) {
      if (!free || reeling) p.lungeC = -1;
      else if (held) { if (!idle) p.lungeC = Math.min(LUNGE.full, p.lungeC + dt); }
      else {
        p.lungeK = p.lungeC / LUNGE.full; p.lungeC = -1;
        start(3);
        const L = w.leap ? LEAP : LUNGE;
        p.lungeT = w.leap ? LEAP.wind : LUNGE.time; p.lungeV = L.speed * (0.55 + 0.45 * p.lungeK);
        // A leaping blow springs off the ground; in mid-air there's nothing to spring from.
        if (w.leap && p.onGround) { p.vy = LEAP.vy; p.onGround = false; p.jumps = 1; ev.leapt = true; }
        ev.lunge = p.lungeK;
      }
    }
    if (p.swing >= 0) {
      const d = swingDef(w, p.combo, p.miss);
      const W = d.windup - EPS; // the moment the blow lands
      if (p.combo < 3 && p.swing < W && p.ownHold && p.holdT >= LUNGE.hold - EPS) {
        // Held rather than tapped: no strike; draw back for a lunge instead.
        p.swing = -1; p.lungeC = 0; p.queued = false;
      } else {
        const prev = p.swing;
        let next = prev + dt;
        // Still held at the top of the wind-up: wait there until it's clearly a tap or a hold.
        if (p.combo < 3 && p.ownHold && prev < W && next >= W) next = Math.max(prev, W - EPS);
        if (prev < W && next >= W) {
          ev.strike = p.combo + 1;
          // The heavy third blow carries you a step into it.
          if (p.combo === 2) { p.lungeT = 0.14; p.lungeV = 5; }
        }
        p.swing = next;
        // A press during a swing carries on into the next strike of the combo, unless a guard stopped this one or
        // it landed on nothing.
        if (pressed & BTN.attack) p.queued = true;
        const nx = p.foil || p.miss ? -1 : nextStep(p.combo);
        if (p.queued && nx >= 0 && p.swing >= d.chain - EPS && free && !reeling) start(nx);
        else if (p.swing >= d.windup + d.recover - EPS) {
          p.swing = -1;
          if (p.queued && free && !reeling) start(0); // pressed during the heavy blow, the lunge, a guarded one or a miss: a fresh combo
          else { p.comboT = nx >= 0 && !reeling ? 0.3 : 0; if (!reeling) p.queued = false; } // a moment longer to keep the combo going
        }
      }
    }
    if (p.swing < 0 && p.lungeC < 0 && (pressed & BTN.attack)) {
      // Just guarded a blow: hit straight back, guard up or not.
      if (p.ripT > 0 && !stunned && p.chargeT <= 0) { p.blocking = false; p.ripT = 0; p.reelT = 0; start(4); }
      else if (free && !reeling) start(p.comboT > 0 && nextStep(p.combo) >= 0 ? nextStep(p.combo) : 0);
    }
  } else if (w.kind === 'bow') {
    // A kick lowers the bow without loosing; held on, the draw starts over once it's done.
    const kicking = p.kickT >= 0;
    if (kicking) p.draw = 0;
    // One arrow at a time: after each shot the next comes out of the quiver and onto the string. The button may be
    // held meanwhile; the draw begins once it's there.
    if (p.nockT > 0) {
      p.draw = 0;
      p.nockT = tickDown(p.nockT, dt);
      if (p.nockT === 0) ev.nocked = true;
    } else if (held && !stunned && !kicking && !reeling) { if (!idle) p.draw = Math.min(w.draw, p.draw + dt); }
    else if (p.draw > 0) {
      if (!stunned && !reeling) { ev.fire = Math.min(1, p.draw / w.draw); p.nockT = w.nock; p.swingN = (p.swingN + 1) % 256; }
      p.draw = 0;
    }
  } else if (w.kind === 'crossbow') {
    // Loaded, it looses the moment the trigger's pulled (or, held through the reload, as soon as the next bundle is in).
    // Not from behind a raised guard. (A stand-in step while input is late never shoots: the player didn't.)
    if (p.nockT > 0) {
      p.nockT = tickDown(p.nockT, dt);
      if (p.nockT === 0) ev.nocked = true;
    } else if (held && !idle && !stunned && !p.blocking && !reeling) { p.swingN = (p.swingN + 1) % 256; ev.shot = true; p.nockT = w.nock; }
  }

  // ---- ability ----
  // (A dash may be cut short by the next one, but not in its first half.)
  // (A barricade needs somewhere to stand; with nowhere, the press does nothing.)
  const bar = (pressed & BTN.ability) && sp.ability.id === 'barricade' && p.uses > 0 && !stunned ? world.barSpot(p) || 0 : null;
  if (bar === 0) ev.noRoom = true;
  if ((pressed & BTN.ability) && p.uses > 0 && !stunned && p.dashT <= 0.1 + EPS && bar !== 0) {
    const id = sp.ability.id;
    if (bar) ev.bar = bar;
    p.uses--;
    if (p.cd <= 0) p.cd = sp.ability.cd;
    ev.ability = id;
    if (id === 'dash') p.dashT = 0.2;
    if (id === 'charge') p.chargeT = 1.1;
  }

  // ---- movement ----
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  // Forward is -Z at yaw 0 (camera convention).
  let mx = Math.max(-1, Math.min(1, cmd.mx || 0)), mz = Math.max(-1, Math.min(1, cmd.mz || 0));
  const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  let wx = -sy * mz + cy * mx, wz = -cy * mz - sy * mx;
  let speed = sp.speed;
  if (p.blocking) speed *= sp.block.slow;
  if (p.kickT >= 0) speed *= KICK.slow;
  if (p.build >= 0) speed *= MEND.slow;
  if (p.help) speed *= DOWN.slow;
  if (p.draw > 0) speed *= 0.6;
  if (p.swing >= 0 && w.kind === 'melee') speed *= p.combo === 2 ? 0.6 : 0.8;
  if (p.lungeC >= 0) speed *= 0.55;
  if (stunned) { wx = 0; wz = 0; }
  let accel = p.onGround ? 60 : 14;
  if (p.chargeT > 0) { wx = -sy; wz = -cy; speed = 10.5; accel = 80; }
  if (p.dashT > 0) {
    // Dash along the move direction, or forward if standing still.
    let dx = wx, dz = wz; const l = Math.hypot(dx, dz);
    if (l < 0.1) { dx = -sy; dz = -cy; } else { dx /= l; dz /= l; }
    p.vx = dx * 17; p.vz = dz * 17;
  } else if (p.lungeT > 0 && !stunned) {
    // A lunge (or the step into a heavy blow) carries you straight ahead.
    p.vx = -sy * p.lungeV; p.vz = -cy * p.lungeV;
  } else {
    // Wading through the shallows is slow going too.
    if (world.water && p.onGround && !p.deck && world.ground(p.x, p.z) < world.water.level - 0.05) speed *= 0.74;
    // Climbing a steep bank is slow going; the ramp is the quick way up.
    const wl = Math.hypot(wx, wz);
    if (p.onGround && wl > 0.1 && p.chargeT <= 0) {
      const gr = world.grade(p.x, p.z, wx / wl, wz / wl);
      if (gr > 0.18) speed *= Math.max(0.45, 1 - (gr - 0.18) * 1.1);
    }
    const tx = wx * speed, tz = wz * speed;
    const dvx = tx - p.vx, dvz = tz - p.vz, dl = Math.hypot(dvx, dvz), maxDv = accel * dt;
    if (dl > maxDv) { p.vx += (dvx / dl) * maxDv; p.vz += (dvz / dl) * maxDv; } else { p.vx = tx; p.vz = tz; }
  }

  if ((pressed & BTN.jump) && !stunned) {
    if (p.onGround) { p.vy = sp.jump; p.jumps = 1; p.onGround = false; ev.jumped = 1; }
    else if (sp.doubleJump && p.jumps < 2) { p.vy = sp.jump * 0.92; p.jumps = 2; ev.jumped = 2; }
  }
  settle(p, cmd, world, dt, ev);
  // A charge that runs square into a wall ends there, and knocks you back a step. (At a slant you slide along it.)
  if (p.chargeT > 0 && p.hitWall) {
    const hit = world.inTheWay(p, -sy, -cy);
    if (hit.length) { p.chargeT = 0; p.vx = sy * CHARGE.bounce; p.vz = cy * CHARGE.bounce; ev.crash = hit; }
  }
  return ev;
}

// Fall, move and land.
function settle(p, cmd, world, dt, ev) {
  p.vy -= GRAVITY * dt;
  const was = p.onGround;
  world.move(p, dt);
  if (cmd.out) {
    // Kept out of the other side's camp (Conquest): no waiting over those just come back.
    const dx = p.x - cmd.out.x, dz = p.z - cmd.out.z, d = Math.hypot(dx, dz) || 1e-6, min = cmd.out.r + p.r;
    if (d < min) { const nx = dx / d, nz = dz / d, vn = p.vx * nx + p.vz * nz; p.x = cmd.out.x + nx * min; p.z = cmd.out.z + nz * min; if (vn < 0) { p.vx -= vn * nx; p.vz -= vn * nz; } p.hitWall = true; }
  }
  if (cmd.pen) {
    // Held inside the ribbons at the camp.
    const dx = p.x - cmd.pen.x, dz = p.z - cmd.pen.z, d = Math.hypot(dx, dz), max = cmd.pen.r - p.r - 0.15;
    if (d > max) { const nx = dx / d, nz = dz / d, vn = p.vx * nx + p.vz * nz; p.x = cmd.pen.x + nx * max; p.z = cmd.pen.z + nz * max; if (vn > 0) { p.vx -= vn * nx; p.vz -= vn * nz; } }
  }
  if (p.onGround) { p.jumps = 0; if (!was) ev.landed = true; }
}

// Knocked down: nothing but crawling, and giving up by holding jump (a press that began on the ground).
function crawl(p, cmd, b, world, dt, ev) {
  const pressed = b & ~p.prevBtn;
  p.prevBtn = b;
  dropAll(p);
  p.downA += dt;
  cool(p, SPECIES[p.species], dt);
  for (const k of ['buffT', 'kickCd']) if (p[k] > 0) p[k] = tickDown(p[k], dt);
  if (!(b & BTN.jump)) p.quitT = -1;
  else if (pressed & BTN.jump) { if (p.downA >= DOWN.fall - EPS) p.quitT = 0; }
  else if (p.quitT >= 0 && !cmd.idle) { p.quitT += dt; if (p.quitT >= DOWN.quit - EPS) ev.quit = true; }
  let mx = Math.max(-1, Math.min(1, cmd.mx || 0)), mz = Math.max(-1, Math.min(1, cmd.mz || 0));
  const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  if (p.downA < DOWN.fall - EPS) mx = mz = 0;
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  const tx = (-sy * mz + cy * mx) * DOWN.speed, tz = (-cy * mz - sy * mx) * DOWN.speed;
  // Knocked flying, you slide to a stop.
  const dvx = tx - p.vx, dvz = tz - p.vz, dl = Math.hypot(dvx, dvz), maxDv = (p.onGround ? 14 : 2) * dt;
  if (dl > maxDv) { p.vx += (dvx / dl) * maxDv; p.vz += (dvz / dl) * maxDv; } else { p.vx = tx; p.vz = tz; }
  settle(p, cmd, world, dt, ev);
  return ev;
}
