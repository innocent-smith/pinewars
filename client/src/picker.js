// Choosing a side and a creature: before a quick battle, in the lobby, and in the middle of a battle. A row of faces,
// one plate that describes the chosen one, and the two sides. It's a menu laid over the scene, never part of it.
import { SPECIES, SPECIES_IDS } from '../../shared/species.js';

const ICON = {
  attack: '<svg viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4l16 16M27 4L11 20"/><path d="M16.5 22.5l6-6M9.5 16.5l6 6"/><path d="M21 21l6 6M11 21l-6 6"/></g></svg>',
  defend: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3l11 3.5v9c0 7-4.5 11-11 13.5C9.5 26.5 5 22.5 5 15.5v-9z" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/><path d="M16 8v15M10 13.5h12" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  // Conquest has no attacker or defender: each side flies its banner.
  banner: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 4v25" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M8 6h18l-5 6 5 6H8z" fill="currentColor" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/></svg>',
};
const TEAM_NAME = ['Russet', 'Bluebell'];
const SKILL_IC = { wolf: 'horn', badger: 'ram', hare: 'ff', fox: 'cloud', mole: 'keg', beaver: 'wall' };
const ic = (n) => `<svg class="ic"><use href="#i-${n}"/></svg>`;
// Health and speed as five dots, spread over the range the six creatures cover (so the dots tell them apart).
const HP = SPECIES_IDS.map((id) => SPECIES[id].hp), SPD = SPECIES_IDS.map((id) => SPECIES[id].speed);
const rank = (v, all) => { const lo = Math.min(...all), hi = Math.max(...all); return 1 + Math.round(((v - lo) / (hi - lo || 1)) * 4); };
const dots = (n) => `<span class="dots">${Array.from({ length: 5 }, (_, i) => `<i${i < n ? ' class="on"' : ''}></i>`).join('')}</span>`;

export class Picker {
  // pic(species, team): a portrait. onChange(what): told after every pick ('sp' or 'team').
  constructor(el, pic, onChange) {
    this.el = el; this.pic = pic; this.onChange = onChange;
    this.team = 0; this.sp = 'wolf'; this.attackers = 0; this.shut = [false, false];
    el.classList.add('picker');
    el.innerHTML = '<div class="faces card" role="group" aria-label="Creature"></div><div class="plate card"></div><div class="sides" role="group" aria-label="Side"></div>';
    // The clear row between the faces and the field guide on upright screens. Measure when its
    // size changes, so different lengths of text leave the model in the middle of the space.
    const stage = document.createElement('div');
    stage.className = 'pick-stage';
    el.appendChild(stage);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => { this.stage = stage.offsetHeight ? stage.getBoundingClientRect() : null; }).observe(stage);
    }
    this.sideBtns = ['attack', 'defend'].map((role) => {
      const b = document.createElement('button');
      b.className = 'side'; b.dataset.role = role;
      b.innerHTML = `<i class="side-icon">${ICON[role]}</i><b></b><small></small>`;
      b.addEventListener('click', () => this.setTeam(this.teamOf(role)));
      el.querySelector('.sides').appendChild(b);
      return b;
    });
    this.spBtns = SPECIES_IDS.map((id, i) => {
      const b = document.createElement('button');
      b.className = 'face pick'; b.dataset.sp = id;
      b.setAttribute('aria-label', `${SPECIES[id].name}, ${SPECIES[id].role}`);
      b.innerHTML = `<span class="tok"><img alt=""></span><b>${SPECIES[id].name}</b><kbd>${i + 1}</kbd>`;
      b.addEventListener('click', () => this.setSpecies(id));
      el.querySelector('.faces').appendChild(b);
      return b;
    });
    this.plate = el.querySelector('.plate');
  }

  teamOf(role) { return role === 'attack' ? this.attackers : 1 - this.attackers; }
  setTeam(team) { if (this.shut[team] && team !== this.team) return; this.team = team; this.draw(); this.onChange('team'); }
  setSpecies(sp) { this.sp = sp; this.draw(); this.onChange('sp'); }

  // words(role, team): { title, text, icon } for each side's button (icon: a name in ICON; the role's own if left out).
  // shut: sides that can't be chosen.
  show({ team = this.team, sp = this.sp, attackers = this.attackers, shut = [false, false], words }) {
    this.team = team; this.sp = sp; this.attackers = attackers; this.shut = shut;
    if (words) this.words = words;
    this.draw();
  }

  // Updated in place, so nothing loses its place under a controller or keyboard.
  draw() {
    const put = (e, k, v) => { if (e[k] !== v) e[k] = v; };
    this.el.dataset.team = this.team;
    for (const b of this.sideBtns) {
      const team = this.teamOf(b.dataset.role), w = this.words(b.dataset.role, team);
      b.setAttribute('aria-pressed', String(team === this.team));
      b.dataset.team = team;
      b.disabled = this.shut[team] && team !== this.team;
      put(b.querySelector('b'), 'textContent', w.title);
      put(b.querySelector('small'), 'textContent', w.text || '');
      const icon = ICON[w.icon] ? w.icon : b.dataset.role, i = b.querySelector('.side-icon');
      if (i.dataset.icon !== icon) { i.dataset.icon = icon; i.innerHTML = ICON[icon]; }
    }
    for (const b of this.spBtns) {
      b.setAttribute('aria-pressed', String(b.dataset.sp === this.sp));
      const src = this.pic(b.dataset.sp, this.team), img = b.querySelector('img');
      if (src && img.getAttribute('src') !== src) img.src = src;
    }
    if (this.shown !== this.sp) {
      this.shown = this.sp;
      const s = SPECIES[this.sp];
      this.plate.innerHTML = `<h3>${s.name}<small>${s.role}</small></h3><p class="p-blurb">${s.blurb}</p>`
        + `<div class="p-stat" title="Health">${ic('heart')}<span>Health</span>${dots(rank(s.hp, HP))}</div><div class="p-stat" title="Speed">${ic('ff')}<span>Speed</span>${dots(rank(s.speed, SPD))}</div>`
        + `<div class="p-abl">${ic(SKILL_IC[this.sp] || 'star')}<b>${s.ability.name}</b></div><p class="p-desc">${s.ability.desc}</p>`
        + (s.kick ? `<div class="p-abl kick">${ic('boot')}<b>Kick</b></div><p class="p-desc">In place of a block. Shoves back whoever is in front.</p>` : '');
    }
  }

  // Number keys pick a creature, left and right a side. Returns whether the key was one of these.
  key(code) {
    const n = /^Digit([1-9])$/.exec(code), sp = n && SPECIES_IDS[+n[1] - 1];
    if (sp) { this.setSpecies(sp); return true; }
    if (code === 'ArrowLeft') { this.setTeam(this.teamOf('attack')); return true; }
    if (code === 'ArrowRight') { this.setTeam(this.teamOf('defend')); return true; }
    return false;
  }
}

export { TEAM_NAME };
