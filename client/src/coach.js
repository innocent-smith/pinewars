// Coach marks: how a creature fights, shown one move at a time by the crosshair. A picture of what to press and two
// or three words, which stay until the move has been done, then give way to the next. What's been learned is kept on
// this device, so each move is taught once.
import { SPECIES } from '../../shared/species.js';

const KEY = 'pw.coach';
const ic = (n) => `<svg class="ic"><use href="#i-${n}"/></svg>`;
const key = (k) => `<kbd>${k}</kbd>`;
// The Attack button wears the creature's weapon, and the Skill button its skill.
const WEAPON = { wolf: 'sword', badger: 'hammer', hare: 'knives', fox: 'arrow', mole: 'pick', beaver: 'sticks' };
const SKILL = { wolf: 'horn', badger: 'ram', hare: 'ff', fox: 'cloud', mole: 'keg', beaver: 'wall' };

// What to press, by what's in hand.
const PRESS = {
  attack: { kbm: () => ic('mouse-l'), pad: () => key('RT'), n64: () => key('Z'), touch: (sp) => ic(WEAPON[sp] || 'sword') },
  block: { kbm: () => ic('mouse-r'), pad: () => key('LT'), n64: () => key('R'), touch: () => ic('shield') },
  kick: { kbm: () => ic('mouse-r'), pad: () => key('LT'), n64: () => key('R'), touch: () => ic('boot') },
  skill: { kbm: () => key('E'), pad: () => key('X'), n64: () => key('B'), touch: (sp) => ic(SKILL[sp] || 'star') },
  cheer: { kbm: () => key('C'), pad: () => key('\u25BC'), touch: () => ic('cheer') },
};
const MOVES = {
  strike: { press: ['attack'], text: 'Strike, strike, strike' },
  lunge: { press: ['attack'], text: 'Hold, then let go' },
  block: { press: ['block'], text: 'Hold to block' },
  riposte: { press: ['block', 'attack'], text: 'Block, strike back' },
  smash: { press: ['attack'], text: 'Hold longer: smash a block' },
  draw: { press: ['attack'], text: 'Hold, then let go' },
  kick: { press: ['kick'], text: 'Kick them back' },
  spray: { press: ['attack'], text: 'Shoot up close' },
  cheer: { press: ['cheer'], text: 'Cheer' },
};
const FIRST = 4000, NEXT = 4000, ASIDE = 20000;

export class Coach {
  constructor() {
    this.done = new Set();
    try { for (const id of JSON.parse(localStorage.getItem(KEY) || '[]')) this.done.add(id); } catch {}
    this.queue = []; this.cur = null; this.nextAt = 0; this.mode = 'kbm'; this.sp = 'wolf';
  }
  get el() { return this._el || (this._el = document.querySelector('#coach')); }

  // A creature takes the field: the moves of its own that haven't been learned yet, in the order they're worth knowing.
  // (Waiting for the horn is the time to learn to cheer: then it comes first. In a fight it waits till last.)
  start(sp, mode = this.mode, prep = false) {
    this.sp = sp; this.mode = mode;
    const s = SPECIES[sp], w = s.weapon.kind, skill = 'skill:' + sp;
    const all = w === 'bow' ? ['draw', 'kick', skill] : w === 'crossbow' ? ['spray', skill, 'block'] : ['strike', 'lunge', 'block', 'riposte', 'smash', skill];
    this.queue = all.filter((id) => !this.done.has(id) && (id !== 'kick' || s.kick) && (id !== 'block' && id !== 'riposte' || s.block));
    if (!this.done.has('cheer')) { if (prep) this.queue.unshift('cheer'); else this.queue.push('cheer'); }
    this.cur = null; this.hide(); this.nextAt = performance.now() + FIRST;
  }
  stop() { this.queue = []; this.cur = null; this.hide(); }
  setMode(mode, n64) { this.mode = mode; this.n64 = n64; if (this.cur) this.draw(); }

  // The player did a move: it's learned, whether or not it was the one on show.
  did(what) {
    if (!what) return;
    const id = what === 'skill' ? 'skill:' + this.sp : what;
    if (this.done.has(id)) return;
    this.done.add(id);
    try { localStorage.setItem(KEY, JSON.stringify([...this.done])); } catch {}
    const i = this.queue.indexOf(id);
    if (i >= 0) this.queue.splice(i, 1);
    if (this.cur === id) {
      this.cur = null; this.nextAt = performance.now() + NEXT;
      const el = this.el;
      if (el && !el.hidden) { el.classList.add('done'); clearTimeout(this.t); this.t = setTimeout(() => this.hide(), 520); }
    }
  }

  // Each frame, with the fighter as predicted (none while knocked out) and whether another prompt has the floor.
  tick(p, busy) {
    const el = this.el;
    if (!el) return;
    const now = performance.now();
    if (!p || p.down) { if (this.cur && !el.hidden) el.hidden = true; return; }
    if (!this.cur) {
      if (this.queue.length && now >= this.nextAt && !busy && !el.classList.contains('done')) { this.cur = this.queue[0]; this.since = now; this.draw(); }
      return;
    }
    // Shown a good while and not done: set it aside for later, and offer the next.
    if (now - this.since > ASIDE && this.queue.length > 1) { this.queue.push(this.queue.shift()); this.cur = null; this.hide(); this.nextAt = now + 2500; return; }
    if (el.hidden === !busy) el.hidden = busy;
  }

  draw() {
    const el = this.el, id = this.cur;
    if (!el || !id) return;
    const m = id.startsWith('skill:') ? { press: ['skill'], text: SPECIES[this.sp].ability.name } : MOVES[id];
    const mode = PRESS.attack[this.mode] ? this.mode : 'kbm';
    el.className = mode;
    el.innerHTML = m.press.map((k) => {
      const button = mode === 'pad' && this.n64 ? PRESS[k].n64 || PRESS[k].pad : PRESS[k][mode];
      return `<span class="g">${button(this.sp)}</span>`;
    }).join('') + `<b>${m.text}</b>`;
    el.hidden = false;
  }
  hide() { const el = this.el; if (el) { el.hidden = true; el.classList.remove('done'); } }
}
