// Browser-independent controller, aiming and weapon checks. The game samples the pad at display
// speed and consumes its buttons at 30 Hz. Simulate both, including taps between ticks.
import assert from 'node:assert/strict';
import { Input } from '../../client/src/input.js';
import { ClientGame } from '../../client/src/game.js';
import { mappedPad } from '../../client/src/n64.js';
import { newPlayerState, stepPlayer, SIM_DT, BTN } from '../../shared/sim.js';

let checks = 0;
function ok(test, label) { assert.ok(test, label); checks++; }
const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
const press = (index, down = true) => { pad.buttons[index].pressed = down; };
const input = Object.assign(Object.create(Input.prototype), {
  padFrom: () => pad, padPrev: [], keys: {}, mode: 'pad', n64: true,
  settings: { sensPad: 1, sensMouse: 1, sensTouch: 1, assist: 1 },
  lookX: 0, lookY: 0, touchX: 0, touchY: 0,
});
input.setupTouch(null);
const sample = (crossbow = false) => input.sample(SIM_DT, crossbow);
pad.axes = [1, 0, 0, 0];
ok(sample().dyaw < 0 && sample().mx === 0, 'stick turns in place');
pad.axes = [0, 1, -1, 0];
ok(sample().mz === -1 && sample().mx === -1 && !sample().dyaw, 'backpedal and strafe');
pad.axes = [0, -1, 0, -1];
ok(sample().mz === 1 && sample().dpitch > 0, 'advance and lift the view');
input.settings.invertY = true;
ok(sample().dpitch < 0, 'inverted C look');
pad.axes.fill(0);
for (const i of [0, 1, 4, 5, 7]) press(i);
const actions = sample();
ok(actions.jump && actions.build && actions.block && input.abilityStep() && !actions.attack, 'A B L R work without firing');
ok(!input.abilityStep(), 'a held B does not repeat the skill');
for (const b of pad.buttons) b.pressed = false;
press(1); input.padPressed(); sample();
ok(!input.abilityStep(), 'B to close a menu does not use a skill');
press(1, false); sample(); press(1); sample();
ok(input.abilityStep(), 'a fresh B does use the skill');
press(1, false);
for (const i of [9, 12, 13, 14]) press(i);
const meta = input.padMeta();
ok(meta.pause && meta.switch && meta.cheer && meta.board && !sample().attack, 'Start and D-pad');
for (const b of pad.buttons) b.pressed = false;

// A receiver taught in the Arcade can have completely different physical indices, including
// C on discrete buttons and a hat on a single axis. A second slot must see its own live input.
const sources = { A: { t: 'b', i: 1 }, Z: { t: 'b', i: 2 }, 'C right': { t: 'b', i: 8 },
  'Stick up': { t: 'a', i: 3, s: 1 }, 'D-pad down': { t: 'h', i: 2, v: 0.14 } };
press(1); press(2); press(8);
pad.axes = [0, 0, 0.143, 0.7];
const mapped = mappedPad(pad, sources);
ok(mapped.buttons[0].pressed && mapped.buttons[6].pressed && mapped.buttons[13].pressed, 'printed A, Z and hat');
ok(mapped.axes[1] === -0.7 && mapped.axes[2] === 1, 'analog stick and C buttons');
ok(!mappedPad({ buttons: [], axes: [] }, sources).buttons[6].pressed, 'slots independent');
ok(!mappedPad(pad, { ...sources, Z: null }).buttons[6].pressed, 'no guessed trigger for skipped Z');
for (const b of pad.buttons) b.pressed = false;
pad.axes.fill(0);

const foe = { team: 1, deadAt: -1, downAt: -1, group: { visible: true, position: { x: -0.6, y: 0, z: -5 } } };
let wall = false;
const game = Object.assign(Object.create(ClientGame.prototype), {
  input, yaw: 0, pitch: 0, me: 1, myTeam: () => 0, pred: newPlayerState('wolf', 0, 0, 0, 0),
  r: { camera: { position: { x: 0, y: 1.4, z: 0 } }, avatars: new Map([[2, foe]]) },
  world: { raycast: () => wall, move() {} },
});
const aim = (s = sample()) => game.aimAssist(s, SIM_DT);
const still = () => { const a = aim(); return !a.yaw && !a.pitch; };
const light = aim();
ok(light.yaw > 0 && light.yaw <= 0.75 * SIM_DT && light.pitch < 0, 'gentle pull in both axes');
ok(!aim({ ...sample(), dyaw: -0.01 }).yaw && !aim({ ...sample(), dpitch: 0.01 }).pitch, 'manual look wins');
input.settings.assist = 1.6;
ok(aim().yaw > light.yaw, 'strong increases pull');
input.settings.assist = 0;
ok(still(), 'assist off');
input.settings.assist = 1;
for (const [key, value] of [['team', 0], ['deadAt', 1], ['downAt', 1]]) {
  const before = foe[key]; foe[key] = value; ok(still(), 'ignore ' + key); foe[key] = before;
}
foe.group.visible = false; ok(still(), 'hidden'); foe.group.visible = true;
wall = true; ok(still(), 'wall'); wall = false;
foe.group.position.x = -4; ok(still(), 'outside cone'); foe.group.position.x = -0.6;
game.pred.down = true; ok(still(), 'down'); game.pred.down = false;
input.paused = true; ok(still() && !sample().attack, 'pause'); input.paused = false;
input.mode = 'kbm'; ok(still(), 'mouse');
input.mode = 'touch'; ok(still(), 'touch');
input.mode = 'pad'; input.n64 = false; press(7);
ok(still() && sample().attack, 'normal controller keeps RT and does not pull at rest');
press(7, false); input.n64 = true;

for (const sp of ['wolf', 'fox', 'beaver']) {
  const p = game.pred = newPlayerState(sp, 0, 0, 0, 0);
  const ticks = (n) => {
    for (let i = 0; i < n; i++) {
      const s = sample(sp === 'beaver'), a = aim(s);
      input.zTap = false;
      stepPlayer(p, { mx: s.mx, mz: s.mz, yaw: a.yaw, pitch: a.pitch, b: s.attack ? BTN.attack : 0 }, game.world);
    }
  };
  ticks(120);
  ok(!p.swingN && !p.draw && p.swing < 0, sp + ' never attacks a target on its own');
  press(6);
  if (sp === 'wolf') {
    sample(); press(6, false); ticks(1);
    ok(p.swingN === 1, 'Z tap between ticks attacks once');
  } else if (sp === 'fox') {
    ticks(90); ok(p.draw > 0 && !p.swingN, 'Z draws without loosing');
    press(6, false); ticks(90); ok(!p.draw && p.swingN === 1, 'release looses once');
  } else {
    ticks(120); ok(p.swingN === 1, 'holding Z through a reload never repeats a crossbow shot');
    press(6, false); ticks(1); press(6); ticks(1); ok(p.swingN === 2, 'next pull fires again');
  }
}
console.log(`N64: all ${checks} checks pass`);
