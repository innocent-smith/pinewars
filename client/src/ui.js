// Screens (title, lobby, results, menus) and the in-battle HUD.
import { SPECIES, SPECIES_IDS, RESPAWN, KICK, RIPOSTE, LUNGE, CRUSH } from '../../shared/species.js';
import { TEAMS } from './art/palette.js';
import { Picker, TEAM_NAME } from './picker.js';
import { Minimap } from './minimap.js';
import { mapFor, MODE_MAP } from '../../shared/maps.js';
import { Coach } from './coach.js';
import { HONOR } from '../../shared/honors.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (t) => { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const withA = (w) => (w === 'knives' ? w : (/^[aeiou]/.test(w) ? 'an ' : 'a ') + w);
const CAUSE = { wolf: 'sword', badger: 'maul', hare: 'knives', fox: 'arrow', arrow: 'arrow', mole: 'pick', beaver: 'stick crossbow', sticks: 'stick crossbow', kick: 'kick', keg: 'powder keg', cone: 'pine cone', pumpkin: 'pumpkin', gold: 'golden pumpkin', fish: 'fish', hive: 'beehive', bees: 'swarm of bees', charge: 'bulldozed', fall: 'fell', swap: 'switched sides', change: 'changed creature', finish: 'finished', bled: 'is out', quit: 'gave up', river: 'dunked' };
const TEAM_COL = ['#c0502c', '#3d6d9b'];
// Pictures (drawn once in index.html) for what did it, and for each creature's skill with a short name for its button.
const CAUSE_IC = { wolf: 'sword', badger: 'hammer', hare: 'knives', fox: 'arrow', arrow: 'arrow', mole: 'pick', beaver: 'sticks', sticks: 'sticks', kick: 'boot', keg: 'keg', charge: 'ram', fall: 'fall', river: 'drop', finish: 'sword' };
export const SKILL = { wolf: ['horn', 'Howl'], badger: ['ram', 'Bulldoze'], hare: ['ff', 'Bound'], fox: ['cloud', 'Smoke'], mole: ['keg', 'Keg'], beaver: ['wall', 'Barricade'] };
export const ic = (n) => `<svg class="ic"><use href="#i-${n}"/></svg>`;
const useIc = (el, n) => { const u = el && el.querySelector('use'); if (u && u.getAttribute('href') !== '#i-' + n) u.setAttribute('href', '#i-' + n); };

// One arc of the ring round the crosshair (ui.arc): ink under, and the color over it (style.css: red, or pale for a warning).
const ARC = '<svg viewBox="-100 -100 200 200" aria-hidden="true"><path d="M-33 -84 A90 90 0 0 1 33 -84" fill="none" stroke="#2a1d15" stroke-width="11" stroke-linecap="round"/><path d="M-33 -84 A90 90 0 0 1 33 -84" fill="none" stroke-width="6.5" stroke-linecap="round"/></svg>';

export class UI {
  constructor() {
    this.portraits = [{}, {}]; // by side
    this.onPick = null;
    this.hmT = 0; this.toastT = 0; this.bannerT = 0; this.hurtT = 0;
    this.lastHud = {};
    this.mode = 'kbm';
    this.musterGoWord = 'To battle'; // (couch play: 'Join Player 1')
    this.coach = new Coach();
  }

  setPortraits(p, team = 0) {
    this.portraits[team] = p;
    for (const k of [this.muster, this.swap]) if (k && k.words) k.draw();
  }
  pic(sp, team) { return (this.portraits[team] || {})[sp] || this.portraits[0][sp] || ''; }

  show(name) {
    document.body.dataset.screen = name;
    $('#title').hidden = name !== 'title';
    $('#muster').hidden = name !== 'muster';
    $('#lobby').hidden = name !== 'lobby';
    $('#hud').hidden = name !== 'game';
    document.body.classList.toggle('playing', name === 'game');
  }

  img(sp, team, cls = '') { const p = this.pic(sp, team); return p ? `<img${cls ? ` class="${cls}"` : ''} src="${p}" alt="">` : ''; }

  overlay(id, on) { $('#' + id).hidden = !on; }
  anyOverlay() { return ['results', 'switch', 'pause', 'settings', 'howto', 'updates', 'lost'].some((id) => !$('#' + id).hidden); }

  // ---------- choosing a side and a creature ----------
  openMuster(team, sp, mode = 'siege') {
    this.muster ||= new Picker($('#mu-pick'), (s, t) => this.pic(s, t), (what) => { this.onTap && this.onTap(); this.onPicked && this.onPicked(what, this.muster); });
    this.muster.show({ team, sp, attackers: 0, words: this.musterWords(mode) });
    this.setMusterMode(mode);
    this.musterBusy('');
    this.show('muster');
    $('#btn-mu-go').focus({ preventScroll: true });
  }
  musterWords(mode) {
    return mode === 'conquest'
      ? (role, t) => ({ title: TEAM_NAME[t], text: t === 0 ? 'South bank' : 'North bank', icon: 'banner' })
      : (role, t) => ({ title: role === 'attack' ? 'Attack first' : 'Defend first', text: TEAM_NAME[t] });
  }
  setMusterMode(mode) {
    this.muster.mode = mode;
    $$('#mu-mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    this.muster.show({ words: this.musterWords(mode) });
    if (!$('#btn-mu-go').disabled) this.musterBusy('');
  }
  musterBusy(text, err = false) {
    $('#btn-mu-go').disabled = !!text && !err;
    $('#btn-mu-go span').textContent = text && !err ? text : this.musterGoWord;
    $('#mu-note').textContent = err ? text : '';
    $('#mu-note').classList.toggle('err', err);
  }

  // The same screen in three places: switching in the middle of a battle (which costs a knockout, so it's confirmed),
  // and choosing in the lobby (which takes effect at once).
  swapPicker() {
    return this.swap ||= new Picker($('#sw-pick'), (s, t) => this.pic(s, t), (what) => {
      this.onTap && this.onTap(); this.onPicked && this.onPicked(what, this.swap);
      if (this.swLobby) { this.onLobbyPick && this.onLobbyPick(what, this.swap); this.drawLobbyPick(); } else this.drawSwitch();
    });
  }
  openSwitch(room, game) {
    const me = room.roster.find((p) => p.id === room.you), self = game.self;
    if (!me) return false;
    const k = this.swapPicker();
    this.swLobby = false;
    k.team = me.team; k.sp = self && !self.alive ? self.want : self ? self.species : me.sp;
    this.drawSwitch(room, game);
    this.overlay('switch', true);
    $('#sw-pick .face[aria-pressed="true"]').focus({ preventScroll: true });
    return true;
  }
  openLobbyPick(room) {
    const me = room.roster.find((p) => p.id === room.you);
    if (!me) return false;
    const k = this.swapPicker();
    this.swLobby = true;
    k.team = me.team; k.sp = me.sp;
    this.drawLobbyPick(room);
    this.overlay('switch', true);
    $('#sw-pick .face[aria-pressed="true"]').focus({ preventScroll: true });
    return true;
  }
  drawLobbyPick(room = this.swRoom) {
    this.swRoom = room;
    const me = room.roster.find((p) => p.id === room.you), size = room.settings.size, k = this.swap;
    if (!me) return;
    const players = [0, 1].map((t) => room.roster.filter((p) => !p.bot && p.team === t).length);
    const shut = [0, 1].map((t) => t !== me.team && players[t] >= size);
    const cq = room.settings.mode === 'conquest';
    k.team = me.team;
    k.show({ attackers: 0, shut, words: (role, t) => ({ title: cq ? TEAM_NAME[t] : role === 'attack' ? 'Attack first' : 'Defend first', icon: cq ? 'banner' : undefined, text: t === me.team ? "You're here" : shut[t] ? 'Full' : cq ? '' : TEAM_NAME[t] }) });
    $('#btn-sw-go').disabled = false; $('#btn-sw-go span').textContent = 'Done';
    $('#sw-note').textContent = '';
  }

  // Kept up to date while it's open: places come and go, and so does the battle.
  drawSwitch(room = this.swRoom, game = this.swGame) {
    if (this.swLobby) return this.drawLobbyPick(room);
    this.swRoom = room; this.swGame = game;
    const me = room.roster.find((p) => p.id === room.you), g = game.g, self = game.self, size = room.settings.size;
    if (!me || !g || !self) return;
    const [round, atk, phase] = g, k = this.swap;
    const players = [0, 1].map((t) => room.roster.filter((p) => !p.bot && p.team === t).length);
    const over = (round === 1 || game.mode === 'conquest') && phase === 'end';
    const shut = [0, 1].map((t) => t !== me.team && (over || players[t] >= size));
    if (shut[k.team]) k.team = me.team;
    const cq = game.mode === 'conquest';
    const words = (role, t) => {
      const n = players[t], title = cq ? TEAM_NAME[t] : role === 'attack' ? 'Attack' : 'Defend';
      return { title, icon: cq ? 'banner' : undefined, text: t === me.team ? "You're here" : over ? '' : n >= size ? 'Full' : `Room for ${size - n}` };
    };
    k.show({ attackers: atk, shut, words });
    const side = k.team !== me.team, now = self.alive ? self.species : self.want, other = k.sp !== now;
    const as = `a ${SPECIES[k.sp].name}`, where = cq ? `with ${TEAM_NAME[k.team]}` : k.team === atk ? 'attacking' : 'defending', secs = cq ? 6 : k.team === atk ? RESPAWN.attack : RESPAWN.defend;
    $('#btn-sw-go').disabled = !side && !other;
    $('#btn-sw-go span').textContent = side && other ? 'Switch both' : side ? 'Switch sides' : 'Switch creature';
    // What switching costs, in a line: it's the one thing here a picture can't say.
    $('#sw-note').textContent = !side && !other ? ''
      : over ? `You'd be ${as} next time.`
      : phase === 'end' ? `You'll start the next round as ${as}${side ? `, with ${TEAM_NAME[k.team]}` : ''}.`
      : phase === 'prep' ? `You'll be back right away as ${as}${side ? `, ${where}` : ''}.`
      : !self.alive ? `You'll come back as ${as}${side ? `, ${where}, in ${secs} seconds` : ''}.`
      : `This knocks you out. Back in ${secs} seconds as ${as}${side ? `, ${where}` : ''}.`;
  }

  // ---------- Conquest ----------
  // Tickets, the five banners, the time, the banner you're on, and markers over the banners in the world.
  updateCq(s, set) {
    const v = s.cq, flags = s.flags || [], start = s.tickets0 || Math.max(v[0], v[1], 1);
    if (s.map) {
      this.minimap ||= new Minimap($('#minimap'));
      $('#minimap').hidden = false;
      this.minimap.draw({ map: s.map, cq: v, me: s.me, team: s.myTeam, allies: s.allies, bars: s.bars, pick: s.out ? this.spawnPick(s) : null, open: s.out ? this.spawnOk : null, fell: !!s.out }, performance.now());
    }
    for (const t of [0, 1]) {
      // Each ticket lost drops off the count, and the count flinches.
      const was = this.cqLast?.[t];
      if (was != null && v[t] < was && s.phase !== 'prep') {
        const side = $(`.cq-side.t${t}`), n = $(`#cq-n${t}`), d = document.createElement('i');
        d.className = 'cq-drop'; d.textContent = `−${was - v[t]}`;
        d.style.left = `${n.offsetLeft + n.offsetWidth / 2 + (Math.random() - 0.5) * 14}px`;
        side.appendChild(d); setTimeout(() => d.remove(), 1000);
        n.classList.remove('hit'); void n.offsetWidth; n.classList.add('hit');
      }
      (this.cqLast ||= [null, null])[t] = v[t];
      set(`#cq-n${t}`, 'cqn' + t, v[t], (e, x) => { e.textContent = x; });
      set(`#cq-b${t}`, 'cqb' + t, Math.round((v[t] / start) * 200), (e, x) => { e.style.width = Math.min(100, x / 2) + '%'; });
    }
    // A side holding fewer banners is bleeding tickets.
    const held = [0, 0];
    flags.forEach((f, i) => { const own = v[2 + i * 4]; if (own >= 0) held[own]++; });
    set('.cq-side.t0', 'cqbl0', held[0] < held[1], (e, x) => e.classList.toggle('bleed', x));
    set('.cq-side.t1', 'cqbl1', held[1] < held[0], (e, x) => e.classList.toggle('bleed', x));
    set('#cq-time', 'cqtime', s.phase === 'end' ? '' : fmtTime(s.phaseT), (e, x) => { e.textContent = x; });
    set('#cq-time', 'cqprep', s.phase === 'prep', (e, x) => { e.classList.toggle('prep', x); });
    const low = Math.max(10, Math.round(start * 0.25));
    for (const t of [0, 1]) set(`.cq-side.t${t}`, 'cqlow' + t, s.phase === 'live' && v[t] <= low, (e, x) => e.classList.toggle('low', x));
    const wrap = $('#cq-flags');
    if (wrap.children.length !== flags.length) wrap.innerHTML = flags.map((f) => `<div class="cqf" title="${esc(f.name)}"><span>${f.id}</span></div>`).join('');
    flags.forEach((f, i) => {
      const own = v[2 + i * 4], c = v[3 + i * 4] / 100, cont = v[4 + i * 4], el = wrap.children[i];
      const key = `${own}|${Math.round(c * 50)}|${cont}|${s.zone === i}`;
      if (el.dataset.k === key) return;
      // Changing hands: it stamps down in its new color.
      if (el.dataset.own != null && el.dataset.own !== String(own) && own >= 0) { el.classList.remove('just'); void el.offsetWidth; el.classList.add('just'); setTimeout(() => el.classList.remove('just'), 950); }
      el.dataset.k = key; el.dataset.own = own;
      el.style.setProperty('--k', Math.abs(c).toFixed(2));
      el.style.setProperty('--c', c > 0 ? TEAM_COL[1] : c < 0 ? TEAM_COL[0] : 'transparent');
      el.classList.toggle('cont', !!cont);
      el.classList.toggle('here', s.zone === i);
    });
    // On a banner: how it's going.
    const z = s.zone;
    set('#cq-zone', 'cqzOn', z != null && s.phase === 'live', (e, x) => { e.hidden = !x; });
    if (z != null) {
      const f = flags[z], own = v[2 + z * 4], c = v[3 + z * 4] / 100, cont = v[4 + z * 4], by = v[5 + z * 4], me = s.myTeam;
      const mineK = me === 1 ? c : -c; // how far it's ours (-1 theirs .. 1 ours)
      const text = cont ? `${f.id}, ${f.name}: contested!` : own === me && mineK > 0.995 ? `Holding ${f.id}, ${f.name}` : by === me ? (own === 1 - me ? `Pulling down their banner at ${f.id}` : `Taking ${f.id}, ${f.name}`) : by === 1 - me ? `Losing ${f.id}, ${f.name}!` : `${f.id}, ${f.name}`;
      set('#cq-zone-text', 'cqzt', text, (e, x) => { e.textContent = x; });
      set('#cq-zone-bar', 'cqzb', Math.round(Math.abs(c) * 100) + (c > 0 ? 1000 : 0), (e) => { e.style.width = Math.round(Math.abs(c) * 100) + '%'; e.style.background = c > 0 ? TEAM_COL[1] : TEAM_COL[0]; });
      set('#cq-zone', 'cqzc', !!cont, (e, x) => e.classList.toggle('cont', x));
    }
    // Markers over the banners, where they are on screen.
    const marks = $('#cq-marks');
    if (marks.children.length !== flags.length) marks.innerHTML = flags.map((f) => `<div class="cqm"><b>${f.id}</b><em>${esc(f.name)}</em><small></small></div>`).join('');
    const cx = innerWidth / 2, cy = innerHeight / 2;
    (s.marks || []).forEach((m, i) => {
      const el = marks.children[i];
      if (!el) return;
      if (!m || i === z) { if (el.dataset.at !== 'off') { el.dataset.at = 'off'; el.style.transform = 'translate(-999px,-999px)'; } return; }
      el.dataset.at = 'on';
      el.style.transform = `translate(${Math.round(m.x - 14)}px, ${Math.round(m.y - 14)}px)`;
      const own = String(v[2 + i * 4]), cont = !!v[4 + i * 4], d = `${Math.round(m.d)}m`;
      if (el.dataset.own !== own) el.dataset.own = own;
      el.classList.toggle('cont', cont);
      el.classList.toggle('far', m.d > 60);
      // Looked at (near the middle of the view): its name too.
      el.classList.toggle('look', Math.hypot(m.x - cx, m.y - cy) < Math.min(110, innerWidth * 0.1));
      const sm = el.lastChild; if (sm.textContent !== d) sm.textContent = d;
    });
  }

  // Where you'll really come back: the banner you picked if it can still take you, else the camp (as the server does).
  spawnPick(s) {
    const i = s.spawnAt ?? -1, v = s.cq, me = s.myTeam;
    return i >= 0 && v && v[2 + i * 4] === me && !v[4 + i * 4] && v[5 + i * 4] !== 1 - me ? i : -1;
  }

  // Knocked out in Conquest: come back at the camp or at one of our banners. The little map grows, shows which are
  // open (the rest go faint) and rings the choice; a tap on it picks the nearest open one.
  spawnChoice(s) {
    const v = s.cq, flags = s.flags || [], me = s.myTeam;
    this.spawnOk = flags.map((f, i) => v[2 + i * 4] === me && !v[4 + i * 4] && v[5 + i * 4] !== 1 - me);
    const box = $('#dead-spawn');
    if (box.hidden) box.hidden = false;
    if (!this.mapTap) {
      this.mapTap = true;
      $('#minimap').addEventListener('pointerdown', (e) => {
        const last = this.spawnFrom;
        if (!last || !document.body.classList.contains('ko') || !this.minimap) return;
        const r = e.currentTarget.getBoundingClientRect(), [wx, wz] = this.minimap.world((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, last.map, last.team);
        const pen = last.map.pens?.[last.team];
        const spots = [...(pen ? [[-1, pen.x, pen.z]] : []), ...last.map.flags.map((f, i) => [i, f.x, f.z]).filter(([i]) => this.spawnOk[i])];
        let best = null, bd = Infinity;
        for (const [i, x, z] of spots) { const d = Math.hypot(x - wx, z - wz); if (d < bd) { bd = d; best = i; } }
        if (best != null && this.onSpawnAt) this.onSpawnAt(best);
      });
    }
    this.spawnFrom = { map: s.map, team: me };
  }
  // Q and E (LB and RB on a controller) step through where to come back.
  cycleSpawn(dir, current) {
    const ok = this.spawnOk || [], list = [-1, ...ok.map((o, i) => (o ? i : null)).filter((i) => i != null)];
    const at = Math.max(0, list.indexOf(current));
    const next = list[(at + dir + list.length) % list.length];
    if (next !== current && this.onSpawnAt) this.onSpawnAt(next);
  }

  // ---------- knocked out: who to come back as ----------
  // The faces are made once and then marked in place: rebuilt on every pick, a controller or keyboard lost its place.
  speciesCards(el, selected, team = 0) {
    if (el.children.length !== SPECIES_IDS.length) {
      el.innerHTML = '';
      SPECIES_IDS.forEach((id, i) => {
        const b = document.createElement('button');
        b.className = 'face'; b.dataset.sp = id;
        b.innerHTML = `<span class="tok"><img alt=""></span><b>${SPECIES[id].name}</b><kbd>${i + 1}</kbd>`;
        b.addEventListener('click', () => this.chooseBack(id));
        el.appendChild(b);
      });
    }
    for (const b of el.children) {
      const on = String(b.dataset.sp === selected), tok = b.firstChild, img = tok.firstChild, pic = this.pic(b.dataset.sp, team);
      if (b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on);
      if (tok.className !== `tok t${team}`) tok.className = `tok t${team}`;
      if (pic && img.getAttribute('src') !== pic) img.src = pic;
    }
  }
  // A pick shows at once; the server's word on it follows a moment later.
  chooseBack(sp) {
    if (!SPECIES[sp]) return;
    this.deadPick = { sp, until: performance.now() + 1500 };
    this.deadChosen = sp;
    this.speciesCards($('#dead-species'), sp, this.deadTeam);
    if (this.onPick) this.onPick(sp);
  }
  // Left and right on a controller step through the faces (and round again).
  stepBack(dir) {
    const n = SPECIES_IDS.length, i = Math.max(0, SPECIES_IDS.indexOf(this.deadChosen));
    this.chooseBack(SPECIES_IDS[(i + dir + n) % n]);
  }

  // ---------- lobby: two camps of faces ----------
  renderLobby(room) {
    $('#room-code').textContent = room.code;
    // Played on the home network's own address, an invite still has to work for someone who isn't there.
    const home = /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(location.hostname);
    $('#invite-link').value = `${home ? 'https://pinewars.jrheaton.com' : location.origin}/r/${room.code}`;
    $('#btn-share').hidden = !navigator.share;
    const me = room.roster.find((p) => p.id === room.you), host = room.host === room.you, lobby = room.state === 'lobby';
    const cq = room.settings.mode === 'conquest', size = room.settings.size;
    for (const team of [0, 1]) {
      const box = $(`.team[data-team="${team}"]`), list = room.roster.filter((p) => p.team === team);
      const face = (p) => { const pic = this.pic(p.sp, p.team); return `<span class="tok t${p.team}">${pic ? `<img src="${pic}" alt="">` : ''}</span>`; };
      // Everyone here, then one seat standing for the bots that will fill the rest when the battle starts.
      const ghosts = room.settings.bots && lobby ? Math.max(0, size - list.length) : 0;
      box.querySelector('.seats').innerHTML = list.map((p) => (p.id === room.you
        ? `<button class="seat me" id="btn-me" aria-label="Choose your creature and side" title="Choose your creature and side">${face(p)}<b>${esc(p.name)}</b></button>`
        : `<div class="seat${p.bot ? ' bot' : ''}${p.host ? ' host' : ''}">${face(p)}<b>${esc(p.name)}</b></div>`)).join('')
        + (ghosts ? `<div class="seat ghost"><span class="tok">+${ghosts}</span><b>${ghosts === 1 ? 'Bot' : 'Bots'}</b></div>` : '');
      box.classList.toggle('many', list.length + (ghosts ? 1 : 0) > 8);
      useIc(box.querySelector('h2'), cq ? 'flag' : team === 0 ? 'swords' : 'shield');
      box.querySelector('h2').title = cq ? (team === 0 ? 'South bank camp' : 'North bank camp') : team === 0 ? 'Attacks first' : 'Defends first';
    }
    const mine = $('#btn-me');
    if (mine) mine.onclick = () => this.onLobbyToken && this.onLobbyToken();
    const other = me ? 1 - me.team : 1, full = room.roster.filter((p) => !p.bot && p.team === other).length >= size;
    $('#btn-switch').disabled = full;
    $('#btn-switch').title = full ? `${TEAM_NAME[other]} is full` : 'Switch sides';
    $('#btn-switch').setAttribute('aria-label', $('#btn-switch').title);
    // The kind of battle: the host's to choose; everyone else sees which it is.
    $$('#seg-mode button').forEach((b) => { const on = b.dataset.mode === (room.settings.mode || 'siege'); b.setAttribute('aria-pressed', String(on)); b.disabled = !host; b.hidden = !host && !on; });
    $('#btn-room').hidden = !host;
    if (!host) { $('#host-settings').hidden = true; $('#btn-room').setAttribute('aria-expanded', 'false'); }
    $('#btn-start').hidden = !host;
    $('#wait-host').hidden = host;
    const hp = room.roster.find((p) => p.id === room.host);
    $('#host-name').textContent = hp ? hp.name : 'the host';
    $$('#seg-size button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.size === size)));
    $$('#seg-bots button').forEach((b) => b.setAttribute('aria-pressed', String(!!+b.dataset.bots === room.settings.bots)));
    $('#btn-start').disabled = !lobby;
    $('#btn-start b').textContent = lobby ? 'Start' : 'Battle in progress';
  }

  // ---------- results ----------
  showResults(over, me, host = false) {
    if (!over || over.winner === null) return;
    const w = over.winner;
    $('#res-title').textContent = w === -1 ? 'A draw!' : `${TEAM_NAME[w]} wins!`;
    $('#res-title').className = w >= 0 ? `t${w}` : '';
    const cq = over.mode === 'conquest';
    const parts = cq ? [`${TEAM_NAME[0]} ended with ${Math.max(0, over.results[0])} tickets, ${TEAM_NAME[1]} with ${Math.max(0, over.results[1])}`, ...(over.held ? [`At the end ${TEAM_NAME[0]} held ${over.held.filter((h) => h === 0).length} of the banners and ${TEAM_NAME[1]} ${over.held.filter((h) => h === 1).length}`] : [])] : over.results.map((r, i) => {
      const atk = TEAM_NAME[i === 0 ? 0 : 1];
      if (r >= 0) return `${atk} took the banner in ${fmtTime(r)}`;
      // How far they got: the outposts, then how far down the banner came.
      const n = over.posts?.[i], of = over.postsOf;
      if (!of) return `${atk} didn't take the banner${over.best ? ` (got ${Math.round(Math.min(100, over.best[i] * 5))}% of the way)` : ''}`;
      if (n < of) return n === 0 ? `${atk} didn't take an outpost` : `${atk} took ${n === 1 ? 'one outpost' : `${n} outposts`} of ${of}`;
      const pct = Math.round(Math.min(100, Math.max(0, (over.best[i] - 20 * of) * 5)));
      return pct > 0 ? `${atk} took ${of === 2 ? 'both outposts' : 'the outposts'} and got the banner ${pct}% down` : `${atk} took ${of === 2 ? 'both outposts' : 'the outposts'} but not the banner`;
    });
    $('#res-sub').textContent = parts.join('. ') + '.';
    this.ticketChart(cq ? over : null);
    this.fillBoard($('#res-board'), over.board.map((b) => [b.id, b.k, b.d, b.w, b.c, b.m]), new Map(over.roster.map((p) => [p.id, p])), me);
    // Three faces, each with one picture and one number: who fought, wrecked and held the banner the most.
    const who = new Map(over.roster.map((p) => [p.id, p]));
    const best = (key) => over.board.reduce((o, b) => (b[key] > (o ? o[key] : 0) ? b : o), null);
    const medal = (title, icon, b, n) => {
      const p = b && who.get(b.id); if (!p) return '';
      const pic = this.pic(p.sp, p.team);
      return `<figure class="medal" title="${title}"><span class="tok t${p.team}">${pic ? `<img src="${pic}" alt="">` : ''}</span><b>${esc(p.name)}</b><span>${ic(icon)}${n}</span></figure>`;
    };
    // The honors by the fire (shared/honors.js): everyone has one. Mine first, then the other players', then the
    // best of the bots' to make three. Each comes up in turn. (An older server sends none: the three faces as before.)
    const hs = (over.honors || []).filter((h) => who.has(h[0]));
    clearTimeout(this.honorT);
    if (hs.length) {
      const bots = hs.filter((h) => who.get(h[0]).bot).sort((a, b) => b[3] - a[3]);
      const row = [...hs.filter((h) => h[0] === me), ...hs.filter((h) => h[0] !== me && !who.get(h[0]).bot)].slice(0, 5);
      for (const pass of [0, 1]) for (const b of bots) { if (row.length >= 3) break; if (row.includes(b) || (!pass && row.some((r) => r[1] === b[1]))) continue; row.push(b); } // (different honors first)
      $('#res-awards').innerHTML = row.map(([id, hid, n], i) => {
        const p = who.get(id), h = HONOR[hid] || HONOR.company, pic = this.pic(p.sp, p.team);
        return `<figure class="medal honor${id === me ? ' me' : ''}" style="--i:${i}"><span class="tok t${p.team}">${pic ? `<img src="${pic}" alt="">` : ''}</span><b>${esc(p.name)}</b><em>${h.name}</em><span>${ic(h.icon)}${h.say(n)}</span></figure>`;
      }).join('');
      let i = 0; const next = () => { if ($('#results').hidden || i >= row.length) return; if (this.onHonor) this.onHonor(i, row[i][0] === me); i++; this.honorT = setTimeout(next, 220); };
      this.honorT = setTimeout(next, 600);
    } else $('#res-awards').innerHTML = medal('Most knockouts', 'swords', best('k'), best('k')?.k) + medal('Most wood broken', 'hammer', best('w'), best('w')?.w) + medal('Longest on the banner', 'flag', best('c'), `${best('c')?.c}s`);
    $('#results').dataset.team = w;
    $('#btn-res-again').hidden = !host;
    $('#btn-res-close').classList.toggle('primary', !host);
    $('#res-scores').hidden = true; $('#btn-res-scores').setAttribute('aria-expanded', 'false');
    this.overlay('results', true);
  }

  // Conquest: both sides' tickets over the battle, inked on paper.
  ticketChart(over) {
    const cv = $('#res-chart');
    const h = over && over.hist;
    cv.hidden = !(h && h.length > 2);
    if (cv.hidden) return;
    const x = cv.getContext('2d'), W = cv.width, H = cv.height, pad = 12, top = Math.max(over.tickets0 || 0, ...h.map((r) => Math.max(r[1], r[2])), 1), end = Math.max(...h.map((r) => r[0]), 1);
    x.clearRect(0, 0, W, H);
    const px = (t) => pad + (t / end) * (W - pad * 2), py = (v) => H - pad - (v / top) * (H - pad * 2);
    x.strokeStyle = 'rgba(42,29,21,.25)'; x.lineWidth = 1; x.setLineDash([3, 4]);
    for (const k of [0.5, 1]) { x.beginPath(); x.moveTo(pad, py(top * k)); x.lineTo(W - pad, py(top * k)); x.stroke(); }
    x.setLineDash([]);
    x.strokeStyle = '#2a1d15'; x.lineWidth = 2; x.beginPath(); x.moveTo(pad, H - pad); x.lineTo(W - pad, H - pad); x.stroke();
    for (const t of [0, 1]) {
      x.strokeStyle = TEAM_COL[t]; x.lineWidth = 3.2; x.lineJoin = 'round'; x.beginPath();
      h.forEach((r, i) => { const X = px(r[0]), Y = py(r[1 + t]); if (i) x.lineTo(X, Y); else x.moveTo(X, Y); });
      x.stroke();
      const last = h[h.length - 1];
      x.fillStyle = TEAM_COL[t]; x.font = '800 15px "Alegreya Sans", sans-serif'; x.textAlign = 'right';
      x.fillText(`${TEAM_NAME[t]} ${last[1 + t]}`, W - pad, Math.max(14, Math.min(H - 16, py(last[1 + t]) - 6 + (t ? 12 : 0))));
    }
  }

  fillBoard(table, rows, roster, me) {
    const stats = new Map(rows.map((r) => [r[0], r]));
    let html = '<tr><th>Name</th><th>Knockouts</th><th>Knocked out</th><th>Wrecked</th><th>Mended</th><th>On banner</th></tr>';
    for (const team of [0, 1]) {
      html += `<tr class="head t${team}"><td colspan="6">${TEAM_NAME[team]}</td></tr>`;
      const people = [...roster.values()].filter((p) => p.team === team).sort((a, b) => ((stats.get(b.id) || [])[1] || 0) - ((stats.get(a.id) || [])[1] || 0));
      for (const p of people) {
        const s = stats.get(p.id) || [p.id, 0, 0, 0, 0, 0];
        const pic = this.img(p.sp, p.team, 'pic');
        html += `<tr class="t${team}${p.id === me ? ' me' : ''}"><td>${pic}${esc(p.name)}${p.bot ? ' <span class="tagb">Bot</span>' : ''}</td><td>${s[1]}</td><td>${s[2]}</td><td>${s[3]}</td><td>${s[5] || 0}</td><td>${s[4]}s</td></tr>`;
      }
    }
    table.innerHTML = html;
    // A big battle's rows are packed closer, so both sides fit on screen together.
    table.classList.toggle('many', roster.size > 20);
  }

  // ---------- HUD ----------
  spawned(sp, team, prep = false) {
    this.unpumpkin();
    $('#dead').hidden = true; $('#down').hidden = true;
    const s = SPECIES[sp], [abIc, abShort] = SKILL[sp] || ['star', 'Skill'];
    $('#hud-portrait').src = this.pic(sp, team);
    this.lastSpawn = [sp, team];
    $('#dead-species').innerHTML = '';
    $('#hud-ab-name').textContent = s.ability.name;
    useIc($('#hud-ability'), abIc);
    const tb = $('.tb.ability'); useIc(tb, abIc); tb.querySelector('b').textContent = abShort;
    useIc($('.tb.attack'), CAUSE_IC[sp] || 'sword');
    // How it fights is shown a move at a time by the crosshair. (With Kid Gloves on, a word on that instead.)
    if (this.kid) { this.coach.stop(); this.kidTip(); } else this.coach.start(sp, this.mode, prep);
  }

  // Once a visit (or when it's just been switched on): how Kid Gloves plays.
  kidTip(now) {
    if (this.kidTold && !now) return;
    this.kidTold = true;
    const how = this.mode === 'pad' ? 'Push the stick to go' : 'Push the stick (or the arrow keys) to go';
    const say = this.mode === 'touch'
      ? 'Kid Gloves: Tap where you want to go, or tap a foe to go after them. Your creature finds the way and fights by itself. Follow the paw prints!'
      : `Kid Gloves: ${how}. Your creature finds the way, turns to foes and fights by itself. Follow the paw prints!`;
    clearTimeout(this.tipT); this.tipT = setTimeout(() => this.toast(say, 6000), now ? 200 : 1500);
  }

  setInputMode(mode, n64) {
    if (mode === this.mode && n64 === this.n64) return;
    this.mode = mode; this.n64 = n64;
    $('#hud-ab-key').textContent = mode === 'pad' ? (n64 ? 'B' : 'X') : 'E';
    for (const key of $$('[data-n64]')) {
      key.dataset.standard ??= key.textContent;
      key.textContent = n64 ? key.dataset.n64 : key.dataset.standard;
    }
    $('#down-key').textContent = mode === 'pad' ? 'A' : 'Space';
    $('#down-call-key').textContent = mode === 'pad' ? '\u25BC' : 'C';
    document.body.classList.toggle('touch', mode === 'touch');
    document.body.classList.toggle('pad', mode === 'pad');
    $('#touch').hidden = mode !== 'touch';
    this.coach.setMode(mode, n64);
  }

  // A player's first few battles: the words ride along with the pictures.
  setNovice(v) { this.novice = !!v; document.body.classList.toggle('novice', this.novice); }

  attackKey() { return this.mode === 'pad' ? (this.n64 ? 'Z' : 'RT') : this.mode === 'touch' ? 'Attack' : 'Click'; }
  mendKey(touch = 'Mend') { return this.mode === 'pad' ? (this.n64 ? 'L' : 'Y') : this.mode === 'touch' ? touch : 'F'; }
  cheerKey() { return this.mode === 'pad' ? 'D-pad down' : this.mode === 'touch' ? 'Cheer' : 'C'; }

  // Back in the fight: the page fades in from paper.
  fadeIn() {
    const f = $('#fade');
    if (!f) return;
    f.style.transition = 'none'; f.style.opacity = '1';
    void f.offsetWidth;
    f.style.transition = 'opacity .45s ease-out'; f.style.opacity = '0';
  }

  // The bow is fully drawn: flash the aiming ring.
  drawFull() {
    const r = $('#draw-ring');
    r.classList.remove('full'); void r.getBoundingClientRect(); r.classList.add('full');
  }

  // tier: 0 a light blow, 1 a hard one (it pops), 2 the one that put them on the ground (a ring round it).
  hitmarker(head, blocked, tier = 0) {
    const h = $('#hitmarker');
    if (tier < 2 && h.classList.contains('down') && h.classList.contains('on')) return; // (the ring isn't cut short by the blow's own marker)
    h.classList.toggle('head', head == null ? h.classList.contains('on') && h.classList.contains('head') : !!head); // (null: as the blow just marked it)
    h.classList.remove('on', 'hard', 'down'); void h.getBoundingClientRect();
    if (tier) h.classList.add(tier > 1 ? 'down' : 'hard');
    h.classList.add('on');
    clearTimeout(this.hmT);
    this.hmT = setTimeout(() => h.classList.remove('on'), blocked ? 60 : tier > 1 ? 420 : tier ? 200 : 130);
  }

  hurt() {
    const h = $('#hurt');
    h.style.opacity = '1';
    clearTimeout(this.hurtT);
    this.hurtT = setTimeout(() => { h.style.opacity = '0'; }, 160);
  }

  // Arcs on a ring round the crosshair: red for a blow that landed, pale for one on its way from where you can't see.
  // rel: the angle from where you're looking; key: whose blow (one arc each, four at most); hold: ms before it fades;
  // from: where they stand, so the arc keeps pointing at them as you turn (aimArcs). A warning that lands turns red.
  arc(key, rel, kind = 'hit', hold = 900, from = null) {
    const host = $('#dmgdir'), now = performance.now(), A = this.arcs || (this.arcs = []);
    let a = A.find((q) => q.key === key && q.until > now - 500);
    if (!a) {
      if (A.length < 4) { a = { el: document.createElement('i') }; a.el.innerHTML = ARC; host.appendChild(a.el); A.push(a); }
      else a = A.reduce((m, q) => (q.until < m.until ? q : m));
      a.key = key; a.kind = null; a.until = 0;
    }
    a.from = from;
    if (!(kind === 'warn' && a.kind === 'hit' && a.until > now)) { // (red stays red while it shows)
      a.until = Math.max(a.until, now + hold);
      if (kind === 'hit' || a.kind !== kind || !a.on) {
        if (kind === 'hit' && a.on) { a.el.className = ''; void a.el.offsetWidth; } // (each blow that lands pops it again)
        a.el.className = kind + ' on'; a.kind = kind; a.on = true;
      }
    }
    this.turnArc(a, rel);
    if (!this.arcT) this.arcT = setInterval(() => {
      const t = performance.now(); let live = false;
      for (const q of A) { if (q.on && q.until <= t) { q.on = false; q.el.classList.remove('on'); } if (q.on) live = true; }
      if (!live) { clearInterval(this.arcT); this.arcT = null; }
    }, 50);
  }
  // Straight behind says nothing about which way to turn: an arc there sits at the nearer of the two back corners.
  turnArc(a, rel) {
    let r = Math.atan2(Math.sin(rel), Math.cos(rel));
    if (Math.abs(r) > 2.36) r = (r < 0 ? -1 : 1) * 2.36;
    if (a.rel != null && Math.abs(r - a.rel) < 0.01) return;
    a.rel = r; a.el.style.transform = `rotate(${(-r * 180) / Math.PI}deg)`;
  }
  aimArcs(x, z, yaw) {
    if (!this.arcT) return;
    for (const a of this.arcs) if (a.on && a.from) this.turnArc(a, Math.atan2(a.from[0] - x, a.from[2] - z) - (yaw + Math.PI));
  }
  clearArcs() { for (const a of this.arcs || []) { a.on = false; a.until = 0; a.el.classList.remove('on'); } }

  // Knockouts you were in, or near enough to matter: two at a time. Both names stay; the weapon is a picture.
  killfeed(killer, victim, cause, kt, vt, mine, ks, vs, near = true) {
    if (!mine && !near) return;
    if (['swap', 'change', 'bled', 'quit'].includes(cause) || (cause === 'finish' && !mine)) return;
    const el = document.createElement('div');
    if (mine) el.className = 'mine';
    const face = (sp, team) => { const p = this.pic(sp, team); return p ? `<img class="t${team}" src="${p}" alt="">` : ''; };
    const how = ic(CAUSE_IC[cause] || 'star');
    el.title = CAUSE[cause] || '';
    el.innerHTML = killer && killer !== victim
      ? `${face(ks, kt)}<span class="t${kt}">${esc(killer)}</span>${how}${face(vs, vt)}<span class="t${vt}">${esc(victim)}</span>`
      : `${how}${face(vs, vt)}<span class="t${vt}">${esc(victim)}</span>`;
    const feed = $('#killfeed');
    feed.appendChild(el);
    while (feed.children.length > 2) feed.firstChild.remove();
    setTimeout(() => el.remove(), 6000);
  }

  // A line of news in the same place, for the few things everyone should hear of (the golden pumpkin, found).
  news(name, team, sp, text, mine = false) {
    const el = document.createElement('div');
    el.className = 'news' + (mine ? ' mine' : '');
    const p = this.pic(sp, team);
    el.innerHTML = `${p ? `<img class="t${team}" src="${p}" alt="">` : ''}<span class="t${team}">${esc(name)}</span><span class="what">${esc(text)}</span>`;
    const feed = $('#killfeed');
    feed.appendChild(el);
    while (feed.children.length > 2) feed.firstChild.remove();
    setTimeout(() => el.remove(), 6000);
  }

  // Who got you: their face and name, what with, and yours.
  gotBy(killer, cause, killerSp, killerTeam) {
    const mine = this.lastSpawn ? `<img class="me" src="${this.pic(this.lastSpawn[0], this.lastSpawn[1])}" alt="">` : '';
    const words = { swap: 'Switching sides', change: 'Changing creature', bled: 'No help came', quit: 'Gave up' }[cause];
    if (words) return `${ic(cause === 'swap' || cause === 'change' ? 'swap' : 'heart')}<span>${words}</span>`;
    const how = ic(CAUSE_IC[cause] || 'fall');
    return killer ? `<img class="t${killerTeam}" src="${this.pic(killerSp, killerTeam)}" alt=""><span class="t${killerTeam}">${esc(killer)}</span>${how}${mine}` : `${how}${mine}`;
  }
  died(killer, cause, killerSp, killerTeam) {
    this.unpumpkin();
    $('#dead-sub').innerHTML = this.gotBy(killer, cause, killerSp, killerTeam);
    $('#dead-sub').title = CAUSE[cause] || '';
    $('#dead').hidden = false; $('#down').hidden = true;
    this.lastHud.deadT = null;
  }

  // On the ground: who did it, how long there is, and what can be done.
  knockedDown(killer, cause, killerSp, killerTeam) {
    this.unpumpkin();
    $('#down-sub').innerHTML = this.gotBy(killer, cause, killerSp, killerTeam);
    this.lastHud.downHelp = null;
  }
  backUp() { $('#down').hidden = true; }
  // A pumpkin landed on my head: I see out through its carved face for `secs`, then it falls apart.
  pumpkined(secs) {
    const e = $('#pumpkined'); clearTimeout(this.pkT); clearTimeout(this.pkT2);
    e.classList.remove('off'); e.hidden = false;
    this.pkT = setTimeout(() => { e.classList.add('off'); this.pkT2 = setTimeout(() => { e.hidden = true; }, 320); }, secs * 1000);
  }
  unpumpkin() { clearTimeout(this.pkT); clearTimeout(this.pkT2); $('#pumpkined').hidden = true; }
  // I called for help from the ground: the card rings once.
  called() { const d = $('#down'); d.classList.remove('called'); void d.offsetWidth; d.classList.add('called'); }

  guardHit() { const g = $('#guard-aim'); g.classList.add('hit'); clearTimeout(this.ghT); this.ghT = setTimeout(() => g.classList.remove('hit'), 140); }
  guardBroke(smashed) {
    if (smashed) this.teach('pw-smash', 'Smashed through! A blow drawn right back breaks a block. Hit them while they draw it back, or step away.', 4200);
    else this.echo('Block broken! It needs a moment to come back', 2600);
  }
  // My swing (or draw) knocked away by a blow that landed first.
  cutShort(sp) {
    const m = this.mode, what = sp.weapon?.kind === 'bow' ? 'shot' : 'swing';
    const next = sp.block ? `${m === 'touch' ? 'Hold Block' : m === 'pad' ? (this.n64 ? 'Hold R' : 'Hold LT') : 'Hold right click'} to stop the next blow.` : sp.kick ? 'Kick them back, or get clear.' : 'Get clear of them.';
    this.teach('pw-cut', `They hit first: your ${what} is knocked away. ${next}`, 3800);
  }
  // A rule said in words: the first few times it comes up on this device, whoever is playing; after that, only to a
  // newcomer.
  teach(key, text, ms = 3200, times = 3) {
    let n = times; try { n = +(localStorage.getItem(key) || 0); if (n < times) localStorage.setItem(key, String(n + 1)); } catch {}
    if (n < times) this.toast(text, ms); else this.echo(text, ms);
  }
  // Something picked up. The prompt says what throws it; the first hive gets a word on what it does.
  picked(name) {
    if (name !== 'beehive' || this.toldHive) return;
    this.toldHive = true;
    this.toast('The bees sting every foe near where it breaks.', 3600);
  }
  stung() { if (this.toldStung) return; this.toldStung = true; this.toast('Bees! Get out of the swarm.', 2600); }
  // A perfect block. mine: I made it (the guard by the crosshair flashes gold); otherwise it was made against my
  // blow. Either way, the first time, a word on what just happened.
  guardPerfect(mine) {
    if (mine) {
      const g = $('#guard-aim');
      g.classList.remove('perfect'); void g.offsetWidth; g.classList.add('perfect');
      clearTimeout(this.gpT); this.gpT = setTimeout(() => g.classList.remove('perfect'), 700);
    }
    this.toldPerfect = this.toldPerfect || {};
    if (this.toldPerfect[mine]) return;
    this.toldPerfect[mine] = true;
    this.toast(mine ? 'Perfect block! Raised just in time: hit back now.' : 'They blocked that perfectly. You reel for a moment.', mine ? 3600 : 3200);
  }

  // Time is being added to the clock (an outpost taken, the fort opened): roll up to it when it arrives.
  timeAdded() { this.rollArmed = performance.now() + 2000; }
  // An outpost falls: its mark stamps down in the attackers' color.
  postFell(i) { const e = $(`#hud-post-${i}`); if (!e) return; e.classList.remove('just'); void e.offsetWidth; e.classList.add('just'); setTimeout(() => e.classList.remove('just'), 950); }
  // The fort opens: the banner's mark stamps in as the one to go for now.
  fortOpens() { const e = $('#hud-flag'); e.classList.remove('just'); void e.offsetWidth; e.classList.add('just'); setTimeout(() => e.classList.remove('just'), 950); }

  // One line of words at a time, and none while a title is up. A new one waits until the one showing has had a
  // moment; only the latest waits (older news is stale by then).
  toast(text, ms = 2200) {
    const now = performance.now(), hold = Math.max(this.quietUntil || 0, (this.toastAt || 0) + 1200);
    clearTimeout(this.toastQ);
    if (now < hold) { this.toastQ = setTimeout(() => this.toast(text, ms), hold - now + 20); return; }
    const t = $('#toast');
    t.textContent = text; t.style.opacity = '1';
    this.toastAt = now;
    document.body.classList.add('toasting');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => { t.style.opacity = '0'; document.body.classList.remove('toasting'); }, ms);
  }
  // Words for what a picture or a sound has already said: only while a player is new.
  echo(text, ms) { if (this.novice) this.toast(text, ms); }

  banner(title, sub, ms = 2800) {
    const b = $('#banner');
    b.querySelector('h2').textContent = title;
    b.querySelector('p').textContent = sub || '';
    b.hidden = false;
    b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => { b.hidden = true; }, ms);
    // The title has the floor.
    this.quietUntil = performance.now() + Math.min(ms, 3200);
    clearTimeout(this.toastT); $('#toast').style.opacity = '0'; document.body.classList.remove('toasting');
  }

  roundOver(round, took, game) {
    const atk = round === 0 ? 0 : 1;
    const mine = game.myTeam() === atk;
    if (took >= 0) this.banner(`${TEAM_NAME[atk]} took the banner!`, `In ${fmtTime(took)}.${round === 0 ? ' Swap sides!' : ''}`, 6000);
    else this.banner(`${TEAM_NAME[1 - atk]} held Pinehold!`, round === 0 ? 'Swap sides!' : '', 6000);
    void mine;
  }

  cqOver(w, game) {
    const mine = game.myTeam();
    if (w === -1) this.banner('A draw!', 'Neither side could break the other.', 7000);
    else this.banner(`${TEAM_NAME[w]} wins Brackenford!`, w === mine ? 'The river is ours.' : 'The river is theirs, this time.', 7000);
  }

  showBoard(on, game) {
    $('#board').hidden = !on;
    if (on && game) {
      const rows = [...game.sb.entries()].map(([id, s]) => [id, s.k, s.d, s.w, s.c, s.m]);
      this.fillBoard($('#board table'), rows, game.roster, game.me);
    }
  }

  update(s) {
    const L = this.lastHud;
    const set = (sel, key, val, fn) => { if (L[key] !== val) { L[key] = val; fn($(sel), val); } };
    this.cqMode = !!s.cq;
    set('#cq-top', 'cqOn', !!s.cq, (e, v) => { e.hidden = !v; document.body.classList.toggle('cq', v); if (!v) { $('#cq-zone').hidden = true; $('#cq-marks').innerHTML = ''; $('#dead-spawn').hidden = true; $('#minimap').hidden = true; } });
    if (s.cq) this.updateCq(s, set);
    const atk = s.myTeam === s.attackers;
    if (!s.cq) {
      // Your part (swords or a shield, in your color) and a dot for each round begun.
      set('#hud-round', 'round', s.round, (e, v) => { [...e.children].forEach((d, i) => d.classList.toggle('on', i <= v)); });
      set('#hud-role', 'role', `${atk}|${s.myTeam}`, (e) => { useIc(e, atk ? 'swords' : 'shield'); e.className = `role t${s.myTeam}`; e.title = atk ? 'Attacking' : 'Defending'; $('#hud-role-word').textContent = atk ? 'Attack' : 'Defend'; });
      // Time added (an outpost taken, the fort opened): the clock rolls up to it rather than jumping. In overtime it
      // sits at nothing and throbs.
      const now = performance.now();
      // (Only when told time was added: the clock also jumps up after a stall in the news from the server.)
      if (this.rollArmed > now && s.phase === 'live' && this.clockPhase === 'live' && this.clockLast != null && s.phaseT > this.clockLast + 4) {
        this.rollArmed = 0;
        this.clockRoll = { from: this.clockLast, at: now };
        const t = $('#hud-time'); t.classList.remove('added'); void t.offsetWidth; t.classList.add('added');
      }
      this.clockLast = s.phaseT; this.clockPhase = s.phase;
      let shown = s.phaseT;
      if (this.clockRoll) { const k = (now - this.clockRoll.at) / 1100; if (k >= 1 || s.phase !== 'live') this.clockRoll = null; else shown = this.clockRoll.from + (s.phaseT - this.clockRoll.from) * k * k * (3 - 2 * k); }
      set('#hud-time', 'time', s.phase === 'end' ? '' : fmtTime(shown), (e, v) => { e.textContent = v; });
      set('#hud-time', 'prep', s.phase === 'prep', (e, v) => { e.classList.toggle('prep', v); });
      set('#hud-time', 'ot', s.overtime && s.phase === 'live', (e, v) => { e.classList.toggle('ot', v); });
      // The way in, left to right: each outpost, the gate, the banner. A ring fills in the attackers' color as a thing
      // is taken (or broken) and stamps solid when it falls; the one being fought over swells.
      const posts = s.posts?.length ? s.posts : null, stage = posts ? s.stage : 2, col = TEAMS[s.attackers].main;
      for (const i of [0, 1]) {
        const v = posts ? posts[i] : null, cont = !!(s.postCont & (1 << i));
        set(`#hud-post-${i}`, `post${i}`, v == null ? 'none' : `${v}|${cont}|${s.attackers}|${stage}`, (e) => {
          e.hidden = v == null;
          if (v == null) return;
          e.style.setProperty('--k', v < 0 ? 1 : v / 100); e.style.setProperty('--c', col);
          e.classList.toggle('taken', v < 0); e.classList.toggle('cont', cont); e.classList.toggle('live', stage === 1 && (v > 0 || cont));
          if (s.postNames?.[i]) { e.title = s.postNames[i]; e.lastElementChild.textContent = s.postNames[i].replace(/^the /i, ''); }
        });
      }
      // The gate: its ring is the damage done; down, it's solid; going back up, the ring unwinds.
      const gk = s.gateUp ? 1 - s.gate : 1 - s.gateWork;
      set('#hud-gate', 'gate', `${s.gateUp}|${Math.round(gk * 50)}|${stage}|${s.attackers}`, (e) => {
        e.style.setProperty('--k', gk.toFixed(2)); e.style.setProperty('--c', col);
        e.classList.toggle('taken', !s.gateUp && s.gateWork <= 0); e.classList.toggle('hurt', s.gateUp ? s.gate < 0.4 : s.gateWork > 0);
        e.classList.toggle('dim', stage === 1 && s.gateUp && s.gate > 0.995);
        e.title = s.gateUp ? (s.gate > 0.995 ? 'The gate holds' : `The gate: ${Math.max(1, Math.round(s.gate * 100))}%`) : 'The gate is down';
      });
      set('#hud-flag', 'flag', `${Math.round(s.progress * 100)}|${s.contested}|${stage}|${s.attackers}`, (e) => {
        e.style.setProperty('--k', s.progress.toFixed(2)); e.style.setProperty('--c', col);
        e.classList.toggle('cont', !!s.contested); e.classList.toggle('live', stage === 2); e.classList.toggle('dim', stage === 1);
      });
    }
    // A friend to help up, or something to mend, in front of you.
    // (Failing those: something within reach to pick up, or the thing in your paws to throw.)
    const m = s.mend, h = s.help, pk = m || h || this.kid ? null : s.pick;
    set('#mend', 'mendOn', !!(m || h || pk), (e, v) => { e.hidden = !v; });
    set('#mend', 'mendBtn', !!(m || h || (pk && pk.take)), (e, v) => { document.body.classList.toggle('canmend', v); });
    set('.tb.build', 'helpBtn', h ? 'Help' : pk ? 'Grab' : 'Mend', (e, v) => { e.querySelector('b').textContent = v; useIc(e, v === 'Help' ? 'heart' : v === 'Grab' ? 'paw' : 'hammer'); });
    set('#mend-key', 'mendKey', pk?.carry ? this.attackKey() : this.mendKey(h ? 'Help' : pk ? 'Grab' : 'Mend'), (e, v) => { e.textContent = v; });
    if (pk) {
      set('#mend-text', 'mendT', pk.carry ? `Throw the ${pk.carry}` : `Pick up the ${pk.take}`, (e, v) => { e.textContent = v; });
      set('#mend-bar', 'mendP', 0, (e, v) => { e.style.width = v + '%'; });
      set('#mend', 'mendB', false, (e, v) => { e.classList.toggle('busy', v); });
    }
    if (h) {
      set('#mend-text', 'mendT', h.busy ? `Getting ${h.name} up` : `${this.kid ? 'Stand still' : 'Hold'} to get ${h.name} up`, (e, v) => { e.textContent = v; });
      set('#mend-bar', 'mendP', Math.round(h.pct * 100), (e, v) => { e.style.width = v + '%'; });
      set('#mend', 'mendB', h.busy, (e, v) => { e.classList.toggle('busy', v); });
    } else if (m) {
      const what = m.k === 'door' ? 'gate' : 'wall';
      const text = m.blocked ? "Someone's in the way" : m.busy ? (m.up ? `Mending the ${what}` : `Rebuilding the ${what}`) : m.up ? `${this.kid ? 'Stand still' : 'Hold'} to mend the ${what}` : `${this.kid ? 'Stand still' : 'Hold'} to rebuild the ${what}`;
      set('#mend-text', 'mendT', text, (e, v) => { e.textContent = v; });
      set('#mend-bar', 'mendP', Math.round(m.pct * 100), (e, v) => { e.style.width = v + '%'; });
      set('#mend', 'mendB', m.busy, (e, v) => { e.classList.toggle('busy', v); });
    }
    const self = s.self, p = s.pred;
    // On the ground.
    const dn = s.down;
    set('#down', 'downOn', !!dn, (e, v) => { e.hidden = !v; $('.tb.jump b').textContent = v ? 'Give up' : 'Jump'; $('.tb.cheer b').textContent = v ? 'Help!' : 'Cheer'; });
    if (dn) {
      const on = dn.by || dn.help > 0;
      set('#down-bar', 'downB', !!on, (e, v) => { e.classList.toggle('helped', v); });
      set('#down-left', 'downP', Math.round((on ? dn.help : dn.left) * 100), (e, v) => { e.style.width = v + '%'; });
      set('#down-help', 'downHelp', dn.by ? `${dn.by} is getting you up` : 'A friend can get you back up', (e, v) => { e.textContent = v; });
      set('#down-quit', 'downQ', Math.round(dn.quit * 100), (e, v) => { e.style.width = v + '%'; });
    }
    if (self) {
      const max = SPECIES[self.species] ? SPECIES[self.species].hp : 100;
      const hp = Math.max(0, s.hpHeld ?? self.hp);
      // Health: the ring round your portrait (a bar on a phone), red when it's low. The number shows for a moment
      // whenever it changes.
      set('#hud-hp', 'hp', `${hp}/${max}`, (e) => {
        const k = Math.min(1, hp / max), box = $('#hud-vitals');
        e.style.width = k * 100 + '%';
        box.style.setProperty('--hp', k.toFixed(3)); box.classList.toggle('low', k < 0.35);
        $('#hud-hp-text').textContent = hp;
        box.classList.add('chg'); clearTimeout(this.hpT); this.hpT = setTimeout(() => box.classList.remove('chg'), 1600);
      });
      if (!self.alive) {
        if (s.cq) this.spawnChoice(s);
        // How long: a number in a ring that winds down. (None between rounds: the title says why.)
        const t = Math.ceil(self.respawn / 10), end = s.phase === 'end';
        set('#dead-title', 'deadT', end ? -1 : t, (e, v) => {
          if (v > (this.deadMax || 0) || L.deadWas == null || v > L.deadWas) this.deadMax = Math.max(v, 1);
          L.deadWas = v;
          e.hidden = v < 0; e.textContent = v > 0 ? v : '';
          e.style.setProperty('--k', v > 0 ? (v / this.deadMax).toFixed(2) : 0);
        });
        // (Until the server has heard a pick, the pick is what shows.)
        if (this.deadPick && (this.deadPick.sp === self.want || performance.now() > this.deadPick.until)) this.deadPick = null;
        const chosen = this.deadPick ? this.deadPick.sp : self.want, want = chosen + s.myTeam;
        this.deadChosen = chosen; this.deadTeam = s.myTeam;
        if (L.deadWant !== want || $('#dead-species').children.length !== SPECIES_IDS.length) {
          L.deadWant = want;
          this.speciesCards($('#dead-species'), chosen, s.myTeam);
        }
      }
    }
    if (p) {
      const ab = SPECIES[p.species].ability;
      // One that can be used several times running shows how many are left, and isn't out until they're all gone.
      const many = ab.uses > 1;
      const k = p.cd > 0 && !(many && p.uses > 0) ? p.cd / ab.cd : 0;
      set('#hud-ab-uses', 'abN', many ? p.uses : -1, (e, v) => {
        const pips = v < 0 ? '' : Array.from({ length: ab.uses }, (_, i) => `<b class="${i < v ? '' : 'spent'}"></b>`).join('');
        e.innerHTML = pips; $('#touch-uses').innerHTML = pips;
        // One coming back while others were still ready.
        if (v > (L.abWas ?? 0) && L.abWas > 0 && this.onReady) this.onReady();
        L.abWas = v;
      });
      set('#hud-ab-uses', 'abNext', many && p.cd > 0 ? Math.round((1 - p.cd / ab.cd) * 20) : -1, (e, v) => {
        for (const el of [e, $('#touch-uses')]) el.style.setProperty('--next', v < 0 ? '100%' : v * 5 + '%');
      });
      // The skill's button is its own clock: a dark wedge sweeps away as it comes back, then a pulse and a soft chime.
      set('#hud-ability', 'abcd', Math.round(k * 100), (e, v) => {
        const was = e.classList.contains('out'), tb = $('.tb.ability');
        for (const el of [e, tb]) {
          el.style.setProperty('--cd', (v / 100).toFixed(2)); el.classList.toggle('out', v > 0);
          if (v === 0 && was) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
        }
        if (v === 0 && was && this.onReady) this.onReady();
      });
      set('#hud-buff', 'buff', p.buffT > 0, (e, v) => { e.hidden = !v; $('#hud-vitals').classList.toggle('buff', v); });
      // The guard, by the crosshair: what's left of it, and whether it's out until it comes back.
      const bl = SPECIES[p.species].block;
      const kicks = !!SPECIES[p.species].kick;
      set('.tb.block', 'kickBtn', kicks, (e, v) => { e.querySelector('b').textContent = v ? 'Kick' : 'Block'; useIc(e, v ? 'boot' : 'shield'); $('#guard-aim').classList.toggle('kick', v); });
      if (kicks) {
        // The Fox kicks instead: the same mark (and a wedge on the button) show how soon it can again.
        const kc = Math.round((p.kickCd / KICK.cd) * 50);
        set('#guard-aim i', 'gk', 'k' + kc, (e) => { e.style.width = 100 - kc * 2 + '%'; const tb = $('.tb.block'); tb.style.setProperty('--cd', (kc / 50).toFixed(2)); tb.classList.toggle('out', kc > 0); });
        set('#guard-aim', 'gOut', 'kick', (e) => { e.classList.remove('out'); });
      } else if (bl) {
        const gk = Math.round((p.guard / bl.guard) * 100);
        set('#guard-aim i', 'gk', gk, (e, v) => { e.style.width = v + '%'; if (p.guardOut) $('.tb.block').style.setProperty('--cd', (1 - v / 100).toFixed(2)); });
        set('#guard-aim', 'gOut', p.guardOut, (e, v) => { e.classList.toggle('out', v); $('.tb.block').classList.toggle('out', v); });
      }
      set('#guard-aim', 'gAim', !p.down && (kicks ? p.kickCd > 0 : !!bl && (p.blocking || p.guardOut || p.guard < bl.guard - 0.5 || p.ripT > 0)), (e, v) => { e.classList.toggle('on', v); });
      // A blow just held on the guard: gold while the attack button will riposte.
      set('#guard-aim', 'gRip', !!bl && !p.down && p.ripT > 0, (e, v) => { e.classList.toggle('rip', v); });
      if (p.blocking) this.coach.did('block');
      // ...and, so it can't be missed in a melee: a ring at the crosshair running down with the moment left, the button
      // to press, a gold edge to the screen and a chime as it opens, and the first time ever, a word on what it is.
      const ripOn = !!bl && !p.down && p.ripT > 0;
      set('#rip', 'rip', ripOn, (e, v) => {
        e.classList.toggle('on', v); $('.tb.attack')?.classList.toggle('rip', v);
        if (!v) return;
        $('#rip-key').textContent = this.attackKey() + '!';
        const f = $('#rip-flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
        if (this.onRiposte) this.onRiposte();
        let told = true; try { told = !!localStorage.getItem('pw-riposte'); localStorage.setItem('pw-riposte', '1'); } catch {}
        if (!told) this.toast(`Your guard held! ${this.mode === 'touch' ? 'Tap Attack' : this.mode === 'pad' ? 'Press ' + this.attackKey() : 'Click'} now to hit straight back.`, 3200);
      });
      if (ripOn) set('#rip-ring', 'ripK', Math.round(Math.min(1, p.ripT / RIPOSTE.window) * 40), (e, v) => { e.setAttribute('stroke-dashoffset', String(194.8 * (1 - v / 40))); });
      // A guard just raised glints for as long as a blow met on it would be a perfect block.
      set('#guard-aim', 'gKeen', !!bl && !p.down && p.keen > 0, (e, v) => { e.classList.toggle('keen', v); });
      const w = SPECIES[p.species].weapon;
      // The ring at the crosshair fills as a bow is drawn, or as a blade is drawn back for a lunge: gold once that blow
      // will smash through a guard (CRUSH).
      const back = w.kind === 'melee' && !p.down && p.lungeC >= 0;
      const draw = w.kind === 'bow' ? p.draw / w.draw : back ? p.lungeC / LUNGE.full : 0;
      set('#draw-ring', 'draw', Math.round(draw * 40), (e, v) => { e.setAttribute('stroke-dashoffset', String(75.4 * (1 - v / 40))); });
      set('#draw-ring', 'crush', back && p.lungeC >= CRUSH.charge * LUNGE.full - 1e-3, (e, v) => { e.classList.toggle('crush', v); });
      // Reeling from a blow that landed first: no swing of mine will start till it passes. The crosshair is knocked
      // askew for as long, and the attack button dims.
      set('#crosshair', 'reel', !p.down && p.reelT > 0, (e, v) => { e.classList.toggle('reel', v); $('.tb.attack')?.classList.toggle('reel', v); });
      // The arrow on the string (or the bundle in the crossbow) is the "ready". This fills, by the crosshair, only
      // while the next one is fetched.
      const busy = (w.kind === 'bow' || w.kind === 'crossbow') && p.nockT > 0 && !p.down;
      set('#hud-quiver', 'qshow', busy, (e, v) => { e.hidden = !v; });
      if (busy) set('#hud-q-fill', 'qf', Math.round((1 - p.nockT / w.nock) * 50), (e, v) => { e.style.width = v * 2 + '%'; });
    }
    this.coach.tick(p, !!(s.mend || s.help || pk));
  }
}
