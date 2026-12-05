// Choosing a side and a creature: before a quick battle, and in the middle of one.
import { SPECIES, SPECIES_IDS } from '../../shared/species.js';
import { Preview } from './preview.js';

const ICON = {
  attack: '<svg viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l16 16M27 4L11 20"/><path d="M16.5 22.5l6-6M9.5 16.5l6 6"/><path d="M21 21l6 6M11 21l-6 6"/></g></svg>',
  defend: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3l11 3.5v9c0 7-4.5 11-11 13.5C9.5 26.5 5 22.5 5 15.5v-9z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M16 8v15M10 13.5h12" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
};
const TEAM_NAME = ['Russet', 'Bluebell'];

export class Picker {
  // pic(species, team): a portrait. onChange: told after every pick.
  constructor(el, pic, onChange) {
    this.el = el; this.pic = pic; this.onChange = onChange;
    this.team = 0; this.sp = 'wolf'; this.attackers = 0; this.shut = [false, false];
    el.classList.add('picker');
    el.innerHTML = '<div class="sides" role="group" aria-label="Side"></div><div class="pick-creatures"><div class="pick-row" role="group" aria-label="Creature"></div><div class="pick-detail"></div></div><div class="pick-view" aria-hidden="true"></div>';
    this.sideBtns = ['attack', 'defend'].map((role) => {
      const b = document.createElement('button');
      b.className = 'side'; b.dataset.role = role;
      b.innerHTML = `<i class="side-icon">${ICON[role]}</i><span><b></b><small></small></span>`;
      b.addEventListener('click', () => this.setTeam(this.teamOf(role)));
      el.querySelector('.sides').appendChild(b);
      return b;
    });
    this.spBtns = SPECIES_IDS.map((id) => {
      const b = document.createElement('button');
      b.className = 'pick'; b.dataset.sp = id;
      b.innerHTML = `<img alt=""><b>${SPECIES[id].name}</b><small>${SPECIES[id].role}</small>`;
      b.addEventListener('click', () => this.setSpecies(id));
      el.querySelector('.pick-row').appendChild(b);
      return b;
    });
    this.detail = el.querySelector('.pick-detail'); this.viewEl = el.querySelector('.pick-view');
  }

  teamOf(role) { return role === 'attack' ? this.attackers : 1 - this.attackers; }
  setTeam(team) { if (this.shut[team] && team !== this.team) return; this.team = team; this.draw(); this.onChange(); }
  setSpecies(sp) { this.sp = sp; this.draw(); this.onChange(); }

  // words(role, team): { title, text } for each side's button. shut: sides that can't be chosen.
  show({ team = this.team, sp = this.sp, attackers = this.attackers, shut = [false, false], words }) {
    this.team = team; this.sp = sp; this.attackers = attackers; this.shut = shut;
    if (words) this.words = words;
    this.draw();
  }

  // Updated in place, so nothing loses its place under a controller or keyboard.
  draw() {
    const put = (e, k, v) => { if (e[k] !== v) e[k] = v; };
    this.el.dataset.team = this.team;
    // (The view is only there where there's room for it.)
    requestAnimationFrame(() => { if (this.viewEl.offsetParent !== null) Preview.in(this.viewEl).show(this.sp, this.team); });
    for (const b of this.sideBtns) {
      const team = this.teamOf(b.dataset.role), w = this.words(b.dataset.role, team);
      b.setAttribute('aria-pressed', String(team === this.team));
      b.dataset.team = team;
      b.disabled = this.shut[team] && team !== this.team;
      put(b.querySelector('b'), 'textContent', w.title);
      put(b.querySelector('small'), 'textContent', w.text);
    }
    for (const b of this.spBtns) {
      b.setAttribute('aria-pressed', String(b.dataset.sp === this.sp));
      const src = this.pic(b.dataset.sp, this.team), img = b.querySelector('img');
      if (src && img.getAttribute('src') !== src) img.src = src;
    }
    if (this.shown !== this.sp) {
      this.shown = this.sp;
      const s = SPECIES[this.sp];
      this.detail.innerHTML = `<p>${s.blurb}</p>${s.kick ? '<p><b>Kick:</b> In place of a block. Shoves back whoever is in front and hurts them a little.</p>' : ''}<p><b>${s.ability.name}:</b> ${s.ability.desc}</p><div class="bars"><span class="stat">Health<i style="--v:${Math.round((s.hp / 180) * 100)}%"></i></span><span class="stat">Speed<i style="--v:${Math.round((s.speed / 6.6) * 100)}%"></i></span>${s.block ? `<span class="stat">Block<i style="--v:${Math.round((s.block.guard / 200) * 100)}%"></i></span>` : ''}</div>`;
    }
  }

  // Number keys pick a creature, left and right a side. Returns whether the key was one of these.
  key(code) {
    const n = /^Digit([1-5])$/.exec(code);
    if (n) { this.setSpecies(SPECIES_IDS[+n[1] - 1]); return true; }
    if (code === 'ArrowLeft') { this.setTeam(this.teamOf('attack')); return true; }
    if (code === 'ArrowRight') { this.setTeam(this.teamOf('defend')); return true; }
    return false;
  }
}

export { TEAM_NAME };
