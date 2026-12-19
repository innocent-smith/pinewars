// The Arcade knows which raw buttons the player taught as A, Z, C, etc. The game still polls each
// controller locally. Standalone play uses the standard layout (Z on LT, C on the right stick).
let slots = {};
export function listenForLayouts() {
  if (parent === window) return;
  addEventListener('message', (e) => {
    if (e.source === parent && e.origin === 'https://arcade.jrheaton.com' && e.data?.type === 'pinewars:n64') {
      slots = e.data.slots || {};
    }
  });
}

// Translate taught buttons, signed axes and D-pad hats once, before the menu and battle controls diverge.
// Leave skipped controls unbound, especially Z: an unrelated button must never fire a shot.
const buttons = ['A', 'B', null, null, 'L', 'R', 'Z', null, null, 'Start', null, null,
  'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right'];
const down = { pressed: true, value: 1 }, up = { pressed: false, value: 0 };
export function mappedPad(p, sources = slots[p.index]) {
  if (!sources) return p;
  const value = (name) => {
    const s = sources[name];
    if (!s) return 0;
    if (s.t === 'b') {
      const b = p.buttons[s.i];
      return b && (b.pressed || b.value > 0.5) ? 1 : 0;
    }
    const v = p.axes[s.i];
    if (v == null) return 0;
    return s.t === 'h' ? +(Math.abs(v - s.v) < 0.15) : Math.max(0, v * s.s);
  };
  return {
    buttons: buttons.map((name) => name && value(name) > 0.5 ? down : up),
    axes: [value('Stick right') - value('Stick left'), value('Stick down') - value('Stick up'),
      value('C right') - value('C left'), value('C down') - value('C up')],
    vibrationActuator: p.vibrationActuator,
  };
}
