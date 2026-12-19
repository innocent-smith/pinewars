// One place that turns keyboard + mouse, controllers and touch into the same few actions:
// move, look, attack, block, jump, ability (+ scoreboard and pause).
import { mappedPad } from './n64.js';

export class Input {
  constructor(canvas, touchRoot) {
    this.canvas = canvas;
    this.keys = Object.create(null);
    this.mouseL = false; this.mouseR = false;
    this.lookX = 0; this.lookY = 0; // mouse
    this.touchX = 0; this.touchY = 0; // thumb on the look side of the screen
    this.locked = false;
    this.enabled = false;
    // Look speed for each way of looking, so a mouse, a controller and a thumb can each feel right; assist is aim help
    // for sticks and thumbs (0 off, 1 light, 1.6 strong).
    this.settings = { sensMouse: 1, sensPad: 1, sensTouch: 1, invertY: false, assist: 1 };
    this.mode = matchMedia('(pointer: coarse)').matches ? 'touch' : 'kbm';
    this.onPause = null; this.onBoard = null; this.onSwitch = null; this.onCheer = null;
    this.padPrev = [];
    this.padLookX = 0; this.padLookY = 0;
    // Kid Gloves: one stick moves (either stick on a controller), and every button attacks. On a touch screen there's no
    // stick: a finger on the picture marks where to go (kidTouch: where it is, whether it's still down, and a count of
    // touches so a quick tap between two frames isn't missed). The steering, aiming and the rest are done in kidgloves.js.
    this.kid = false;
    this.n64 = false;
    this.kidTouch = null;
    // Couch play (seat.js): a panel on a shared screen plays by the controller the couch page gives it, and nothing else.
    this.padFrom = null;

    addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      this.keys[e.code] = true; this.mode = 'kbm';
      if (!this.enabled) return;
      // Each press of a skill key is a press of its own, even with the other skill key held or a tap quicker than one
      // step. (Q isn't one: it blocks, for anyone on a trackpad with no easy right click.)
      if (!e.repeat && !this.kid && (e.code === 'KeyE' || e.code === 'ShiftLeft')) this.abTaps = Math.min(3, (this.abTaps || 0) + 1);
      // C cheers (or, knocked down, calls for help).
      if (e.code === 'KeyC' && !e.repeat && this.onCheer) this.onCheer();
      if (e.code === 'Tab') { e.preventDefault(); this.onBoard && this.onBoard(true); }
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'Tab' && this.enabled) { e.preventDefault(); this.onBoard && this.onBoard(false); }
    });
    addEventListener('blur', () => { this.keys = Object.create(null); this.mouseL = this.mouseR = false; this.abTaps = 0; if (this.kidTouch) this.kidTouch.down = false; });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      this.mode = 'kbm';
      if (!this.locked) { this.lock(); return; }
      if (e.button === 0) this.mouseL = true;
      if (e.button === 2) this.mouseR = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseL = false; if (e.button === 2) this.mouseR = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.locked || !this.enabled) return;
      this.lookX += e.movementX; this.lookY += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      // Escape releases the lock: treat that as asking for the pause menu.
      if (was && !this.locked && this.enabled && this.mode === 'kbm' && this.onPause) this.onPause();
    });
    this.setupTouch(touchRoot);
  }

  lock() {
    if (this.mode === 'touch' || this.padFrom) return;
    try { const p = this.canvas.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch(() => { try { this.canvas.requestPointerLock(); } catch {} }); } catch {}
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  // ---------- touch ----------
  setupTouch(root) {
    this.t = { move: null, look: null, attack: null, held: { attack: false, block: false, jump: false, ability: false, build: false } };
    if (!root) return;
    this.touchRoot = root;
    const stick = root.querySelector('.stick'), knob = root.querySelector('.knob');
    const zoneOf = (x) => (x < innerWidth * 0.42 ? 'move' : 'look');
    root.addEventListener('touchstart', (e) => {
      this.mode = 'touch';
      for (const tc of e.changedTouches) {
        const btn = tc.target.closest && tc.target.closest('[data-touch]');
        if (btn) {
          const k = btn.dataset.touch;
          if (k === 'board') { this.onBoard && this.onBoard('toggle'); continue; }
          if (k === 'pause') { this.onPause && this.onPause(); continue; }
          if (k === 'switch') { this.onSwitch && this.onSwitch(); continue; }
          if (k === 'cheer') { this.onCheer && this.onCheer(); btn.classList.add('down'); setTimeout(() => btn.classList.remove('down'), 160); continue; }
          this.t.held[k] = true; btn.classList.add('down');
          if (k === 'attack') this.t.attack = { id: tc.identifier, x: tc.clientX, y: tc.clientY, el: btn };
          else (this.t.btns || (this.t.btns = new Map())).set(tc.identifier, { k, el: btn, x: tc.clientX, y: tc.clientY, far: 0 });
          continue;
        }
        // (Kid Gloves: a finger on the picture is where to go. The newest finger is the one that counts.)
        if (this.kid) {
          this.kidTouch = { id: tc.identifier, x: tc.clientX, y: tc.clientY, ox: tc.clientX, oy: tc.clientY, at: performance.now(), down: true, seq: (this.kidTouch ? this.kidTouch.seq : 0) + 1 };
          continue;
        }
        if (zoneOf(tc.clientX) === 'move' && !this.t.move) {
          this.t.move = { id: tc.identifier, ox: tc.clientX, oy: tc.clientY, x: tc.clientX, y: tc.clientY };
          stick.style.left = tc.clientX + 'px'; stick.style.top = tc.clientY + 'px'; stick.classList.add('on');
          knob.style.transform = 'translate(-50%, -50%)';
        } else if (!this.t.look) this.t.look = { id: tc.identifier, x: tc.clientX, y: tc.clientY };
      }
      e.preventDefault();
    }, { passive: false });
    root.addEventListener('touchmove', (e) => {
      for (const tc of e.changedTouches) {
        const m = this.t.move, l = this.t.look, a = this.t.attack, kt = this.kidTouch;
        if (kt && kt.down && tc.identifier === kt.id) { kt.x = tc.clientX; kt.y = tc.clientY; }
        else if (m && tc.identifier === m.id) {
          m.x = tc.clientX; m.y = tc.clientY;
          let dx = m.x - m.ox, dy = m.y - m.oy; const d = Math.hypot(dx, dy), max = 56;
          // Past the rim the stick comes along with the thumb, so turning back takes hold at once.
          if (d > max) { m.ox = m.x - (dx / d) * max; m.oy = m.y - (dy / d) * max; stick.style.left = m.ox + 'px'; stick.style.top = m.oy + 'px'; dx = m.x - m.ox; dy = m.y - m.oy; }
          knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        } else if (l && tc.identifier === l.id) {
          this.touchX += (tc.clientX - l.x) * 2.2; this.touchY += (tc.clientY - l.y) * 2.2;
          l.x = tc.clientX; l.y = tc.clientY;
        } else if (a && tc.identifier === a.id) {
          // Dragging the attack button also aims.
          this.touchX += (tc.clientX - a.x) * 2.2; this.touchY += (tc.clientY - a.y) * 2.2;
          a.x = tc.clientX; a.y = tc.clientY;
        } else {
          // So does dragging any other held button (Block, Jump, Skill, Mend), once the thumb has plainly moved:
          // a tap that slips a little turns nothing.
          const h = this.t.btns && this.t.btns.get(tc.identifier);
          if (h) {
            const dx = tc.clientX - h.x, dy = tc.clientY - h.y;
            if (h.far >= 10) { this.touchX += dx * 2.2; this.touchY += dy * 2.2; } else h.far += Math.hypot(dx, dy);
            h.x = tc.clientX; h.y = tc.clientY;
          }
        }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const tc of e.changedTouches) {
        if (this.t.move && tc.identifier === this.t.move.id) { this.t.move = null; stick.classList.remove('on'); }
        if (this.t.look && tc.identifier === this.t.look.id) this.t.look = null;
        if (this.kidTouch && this.kidTouch.id === tc.identifier) this.kidTouch.down = false;
        if (this.t.attack && tc.identifier === this.t.attack.id) { this.t.held.attack = false; this.t.attack.el.classList.remove('down'); this.t.attack = null; }
        const b = this.t.btns && this.t.btns.get(tc.identifier);
        if (b) { this.t.held[b.k] = false; b.el.classList.remove('down'); this.t.btns.delete(tc.identifier); }
      }
    };
    root.addEventListener('touchend', end);
    root.addEventListener('touchcancel', end);
  }

  // ---------- controllers ----------
  pad(useLayout = true) {
    if (this.padFrom) return this.padFrom(useLayout);
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return useLayout ? mappedPad(p) : p;
    return null;
  }

  // Edge-triggered controller buttons for menus: returns a list of pressed indexes since last call.
  padPressed() {
    const p = this.pad();
    if (!p) return [];
    const now = p.buttons.map((b) => b.pressed);
    const out = [];
    now.forEach((v, i) => { if (v && !this.padPrev[i]) out.push(i); });
    // Left stick as a d-pad in menus.
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    const dir = Math.abs(ay) > 0.6 ? (ay < 0 ? 12 : 13) : Math.abs(ax) > 0.6 ? (ax < 0 ? 14 : 15) : -1;
    if (dir >= 0 && this.stickDir !== dir) out.push(dir);
    this.stickDir = dir;
    this.padPrev = now;
    this.backHeld = now[1]; // Back closes a menu, so don't count it as a fresh B skill on returning.
    // Steering the menus with a controller means you'll play with it: show its buttons from the first moment.
    if (out.length) this.mode = 'pad';
    return out;
  }

  // The skill button for one game step: down for one step per press, then up for at least one, so presses in a
  // row each count and none falls between steps.
  abilityStep() {
    const on = (this.abTaps || 0) > 0 && !this.abOut;
    if (on) this.abTaps--;
    this.abOut = on;
    return on;
  }

  // ---------- per-step sample ----------
  sample(dt, crossbow = false) {
    if (this.paused) { this.lookX = this.lookY = this.touchX = this.touchY = 0; this.abTaps = 0; this.zTap = false; return { mx: 0, mz: 0, dyaw: 0, dpitch: 0, attack: false, block: false, jump: false, ability: false, build: false }; }
    const k = this.keys;
    let mx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    let mz = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    let attack = this.mouseL, block = this.mouseR || !!k.KeyQ, jump = !!k.Space, ability = false, build = !!k.KeyF;
    const abSrc = [];
    const S = this.settings;
    let dyaw = -(this.lookX * S.sensMouse + this.touchX * S.sensTouch) * 0.0022;
    let dpitch = -(this.lookY * S.sensMouse + this.touchY * S.sensTouch) * 0.0022;
    if (!this.locked && this.mode === 'kbm') { attack = block = false; }

    // Touch.
    const m = this.t.move;
    if (m) { const dx = m.x - m.ox, dy = m.y - m.oy, d = Math.hypot(dx, dy); if (d > 6) { const kk = Math.min(1, d / 56); mx += (dx / d) * kk; mz -= (dy / d) * kk; } }
    const th = this.t.held;
    attack = attack || th.attack; block = block || th.block; jump = jump || th.jump; abSrc.push(!!th.ability); build = build || th.build;
    // Kid Gloves on a keyboard: Space or Enter attack too; nothing else but moving.
    if (this.kid) { attack = attack || !!k.Space || !!k.Enter || !!k.NumpadEnter; block = jump = build = false; abSrc.length = 0; }

    // Controller.
    const p = this.pad(this.n64 || this.kid);
    if (!p || !this.n64) this.zHeld = this.zTap = false;
    if (p) {
      const dz = (x, y) => { const l = Math.hypot(x, y); if (l < 0.16) return [0, 0]; const s = (l - 0.16) / 0.84 / l; return [x * s, y * s]; };
      const [lx, ly] = dz(p.axes[0] || 0, p.axes[1] || 0);
      const [rx, ry] = dz(p.axes[2] || 0, p.axes[3] || 0);
      const b = (i) => !!(p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.35));
      const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.6);
      if (lx || ly || rx || ry || p.buttons.some((x) => x.pressed) || (this.n64 && b(6))) this.mode = 'pad';
      if (this.kid) {
        // Either stick moves (whichever is pushed further); any face button, bumper, trigger or stick click attacks.
        const [ux, uy] = Math.hypot(rx, ry) > Math.hypot(lx, ly) ? [rx, ry] : [lx, ly];
        mx += ux; mz -= uy;
        attack = attack || [0, 1, 2, 3, 4, 5, 6, 7, 10, 11].some(b);
      } else if (this.n64) {
        // Single stick: push to walk, lean to turn. The C buttons strafe and look up/down.
        mz -= ly; mx += rx;
        dyaw -= curve(lx) * 3.3 * S.sensPad * dt;
        dpitch -= ry * 1.45 * S.sensPad * dt;
        // Keep a Z tap until a simulation step sees it. Even across a reload the crossbow
        // needs a fresh pull. A bow or a lunge instead needs the whole hold and release.
        const z = b(6);
        if (z && !this.zHeld) this.zTap = true;
        this.zHeld = z;
        attack = attack || !!this.zTap || (z && !crossbow);
        if (!b(1)) this.backHeld = false;
        block = block || b(5); jump = jump || b(0); abSrc.push(b(1) && !this.backHeld); build = build || b(4);
      } else {
        mx += lx; mz -= ly;
        dyaw -= curve(rx) * 3.3 * S.sensPad * dt;
        dpitch -= curve(ry) * 2.3 * S.sensPad * dt;
        attack = attack || b(7); block = block || b(6); jump = jump || b(0); abSrc.push(b(2), b(5), b(4)); build = build || b(3);
      }
    }
    // The skill: a press on any one source (touch button, any of three pad buttons) counts, whatever the others are doing.
    const was = this.abPrev || [];
    abSrc.forEach((on, i) => { if (on && !was[i]) this.abTaps = Math.min(3, (this.abTaps || 0) + 1); });
    this.abPrev = abSrc;
    // (The presses are handed out one per game step, by abilityStep.)
    if (this.settings.invertY) dpitch = -dpitch;
    this.lookX = this.lookY = this.touchX = this.touchY = 0;
    return { mx: Math.max(-1, Math.min(1, mx)), mz: Math.max(-1, Math.min(1, mz)), dyaw, dpitch, attack, block, jump, ability, build, n64: !!p && this.n64 && this.mode === 'pad' };
  }

  // A shake you can feel: controller rumble, or a phone buzz on touch screens.
  rumble(strong = 0.5, weak = 0.5, ms = 80) {
    if (this.settings.rumble === false) return;
    const p = this.pad();
    if (p && this.mode === 'pad' && p.vibrationActuator && p.vibrationActuator.playEffect) {
      try { p.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }); } catch {}
    } else if (this.mode === 'touch' && navigator.vibrate) {
      try { navigator.vibrate(Math.round(ms * Math.max(strong, weak))); } catch {}
    }
  }

  // Controller buttons that matter outside the 3D view (scoreboard, pause).
  padMeta() {
    const p = this.pad();
    if (!p) return { board: false, pause: false, switch: false, cheer: false };
    const b = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
    // (D-pad down cheers: with Kid Gloves on too, where every other button attacks.)
    const cheer = b(13) && !this.prevCheer; this.prevCheer = b(13);
    const pause = b(9) && !this.prevPause; this.prevPause = b(9);
    const sw = b(12) && !this.prevSwitch && !this.kid; this.prevSwitch = b(12);
    return { board: b(this.n64 ? 14 : 8), pause, switch: sw, cheer };
  }
}
