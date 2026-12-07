// Screens (title, lobby, results, menus) and the in-battle HUD.
import { SPECIES, SPECIES_IDS, RESPAWN, KICK, RIPOSTE } from '../../shared/species.js';
import { TEAMS } from './art/palette.js';
import { Picker, TEAM_NAME } from './picker.js';
import { Minimap } from './minimap.js';
import { mapFor, MODE_MAP } from '../../shared/maps.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (t) => { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const withA = (w) => (w === 'knives' ? w : (/^[aeiou]/.test(w) ? 'an ' : 'a ') + w);
const CAUSE = { wolf: 'sword', badger: 'maul', hare: 'knives', fox: 'arrow', arrow: 'arrow', mole: 'pick', beaver: 'stick crossbow', sticks: 'stick crossbow', kick: 'kick', keg: 'powder keg', cone: 'pine cone', pumpkin: 'pumpkin', fish: 'fish', hive: 'beehive', bees: 'swarm of bees', charge: 'bulldozed', fall: 'fell', swap: 'switched sides', change: 'changed creature', finish: 'finished', bled: 'is out', quit: 'gave up', river: 'dunked' };
const TEAM_COL = ['#c0502c', '#3d6d9b'];

export class UI {
  constructor() {
    this.portraits = [{}, {}]; // by side
    this.onPick = null;
    this.hmT = 0; this.toastT = 0; this.bannerT = 0; this.hurtT = 0;
    this.lastHud = {};
    this.mode = 'kbm';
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
  anyOverlay() { return ['results', 'switch', 'pause', 'settings', 'howto', 'lost'].some((id) => !$('#' + id).hidden); }

  // ---------- choosing a side and a creature ----------
  openMuster(team, sp, mode = 'siege') {
    this.muster ||= new Picker($('#mu-pick'), (s, t) => this.pic(s, t), () => this.onTap && this.onTap());
    this.muster.show({ team, sp, attackers: 0, words: this.musterWords(mode) });
    this.setMusterMode(mode);
    this.musterBusy('');
    this.show('muster');
    $('#btn-mu-go').focus({ preventScroll: true });
  }
  musterWords(mode) {
    return mode === 'conquest'
      ? (role, t) => (t === 0 ? { title: 'Russet', text: 'Camp on the south bank' } : { title: 'Bluebell', text: 'Camp on the north bank' })
      : (role) => (role === 'attack' ? { title: 'Attack first', text: 'Take the outposts, then storm the fort' } : { title: 'Defend first', text: 'Hold the outposts, then the fort' });
  }
  setMusterMode(mode) {
    this.muster.mode = mode;
    $$('#mu-mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    this.muster.show({ words: this.musterWords(mode) });
    if (!$('#btn-mu-go').disabled) this.musterBusy('');
  }
  musterBusy(text, err = false) {
    $('#btn-mu-go').disabled = !!text && !err;
    $('#btn-mu-go').textContent = text && !err ? text : 'To battle';
    const cq = this.muster && this.muster.mode === 'conquest';
    $('#mu-note').textContent = err ? text : cq ? 'Take and hold the banners. Three bridges cross the river.' : 'Sides swap after the first round.';
    $('#mu-note').classList.toggle('err', err);
  }

  openSwitch(room, game) {
    const me = room.roster.find((p) => p.id === room.you), self = game.self;
    if (!me) return false;
    this.swap ||= new Picker($('#sw-pick'), (s, t) => this.pic(s, t), () => { this.onTap && this.onTap(); this.drawSwitch(); });
    this.swap.team = me.team; this.swap.sp = self && !self.alive ? self.want : self ? self.species : me.sp;
    this.drawSwitch(room, game);
    this.overlay('switch', true);
    $('#sw-pick .pick[aria-pressed="true"]').focus({ preventScroll: true });
    return true;
  }

  // Kept up to date while it's open: places come and go, and so does the battle.
  drawSwitch(room = this.swRoom, game = this.swGame) {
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
      if (cq) return { title, text: t === me.team ? `${t === 0 ? 'South' : 'North'} bank. You're here` : n >= size ? `Full: ${n} of ${size} are players` : `${t === 0 ? 'South' : 'North'} bank. ${n === 0 ? 'No players yet' : n === 1 ? '1 player' : n + ' players'}, room for ${size - n}` };
      if (t === me.team) return { title, text: `${TEAM_NAME[t]}. You're here` };
      return { title, text: over ? TEAM_NAME[t] : n >= size ? `${TEAM_NAME[t]}. Full: ${n} of ${size} are players` : `${TEAM_NAME[t]}. ${n === 0 ? 'No players yet' : n === 1 ? '1 player' : n + ' players'}, room for ${size - n}` };
    };
    k.show({ attackers: atk, shut, words });
    const side = k.team !== me.team, now = self.alive ? self.species : self.want, other = k.sp !== now;
    const as = `a ${SPECIES[k.sp].name}`, where = cq ? `with ${TEAM_NAME[k.team]}` : k.team === atk ? 'attacking' : 'defending', secs = cq ? 6 : k.team === atk ? RESPAWN.attack : RESPAWN.defend;
    $('#btn-sw-go').disabled = !side && !other;
    $('#btn-sw-go').textContent = side && other ? 'Switch both' : side ? 'Switch sides' : 'Switch creature';
    $('#sw-note').textContent = !side && !other ? "Pick a different creature or side."
      : over ? `The battle is over. You'd be ${as} next time.`
      : phase === 'end' ? `You'll start the next round as ${as}${side ? `, with ${TEAM_NAME[k.team]}` : ''}.`
      : phase === 'prep' ? `The battle hasn't started, so you'll be back right away as ${as}${side ? `, ${where}` : ''}.`
      : !self.alive ? `You'll come back as ${as}${side ? `, ${where}, in ${secs} seconds` : ''}.`
      : `This knocks you out. You'll be back in ${secs} seconds as ${as}${side ? `, ${where}` : ''}.`;
  }

  // ---------- Conquest ----------
  // Tickets, the five banners, the time, the banner you're on, and markers over the banners in the world.
  updateCq(s, set) {
    const v = s.cq, flags = s.flags || [], start = s.tickets0 || Math.max(v[0], v[1], 1);
    if (s.map) {
      this.minimap ||= new Minimap($('#minimap'));
      $('#minimap').hidden = false;
      this.minimap.draw({ map: s.map, cq: v, me: s.me, team: s.myTeam, allies: s.allies, bars: s.bars, pick: s.out ? this.spawnPick(s) : null }, performance.now());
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
    set('#cq-time', 'cqtime', s.phase === 'prep' ? `Get ready ${fmtTime(s.phaseT)}` : s.phase === 'end' ? 'Battle over' : fmtTime(s.phaseT), (e, x) => { e.textContent = x; });
    const wrap = $('#cq-flags');
    if (wrap.children.length !== flags.length) wrap.innerHTML = flags.map((f) => `<div class="cqf" title="${esc(f.name)}"><span>${f.id}</span></div>`).join('');
    flags.forEach((f, i) => {
      const own = v[2 + i * 4], c = v[3 + i * 4] / 100, cont = v[4 + i * 4], el = wrap.children[i];
      const key = `${own}|${Math.round(c * 50)}|${cont}|${s.zone === i}`;
      if (el.dataset.k === key) return;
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

  // Knocked out in Conquest: come back at the camp or at one of our banners.
  spawnChoice(s) {
    const v = s.cq, flags = s.flags || [], me = s.myTeam, want = s.spawnAt ?? -1;
    const ok = flags.map((f, i) => v[2 + i * 4] === me && !v[4 + i * 4] && v[5 + i * 4] !== 1 - me);
    const key = `${me}|${want}|${ok.join('')}`;
    const box = $('#dead-spawn');
    if (box.hidden) box.hidden = false;
    if (box.dataset.k === key) return;
    box.dataset.k = key;
    // Built once, then updated in place, so a controller doesn't lose its place on them.
    const row = $('#spawn-row');
    if (row.children.length !== flags.length + 1 || row.dataset.team !== String(me)) {
      row.dataset.team = me;
      const btn = (i, label, name) => `<button data-i="${i}" data-team="${me}" class="${i < 0 ? 'camp' : ''}"><b>${label}</b>${esc(name)}</button>`;
      row.innerHTML = btn(-1, '⌂', 'Camp') + flags.map((f, i) => btn(i, f.id, f.name)).join('');
      for (const b of row.children) b.onclick = () => { if (!b.disabled && this.onSpawnAt) this.onSpawnAt(+b.dataset.i); };
    }
    for (const b of row.children) { const i = +b.dataset.i; b.setAttribute('aria-pressed', String(want === i)); b.disabled = i >= 0 && !ok[i]; }
    this.spawnOk = ok;
  }
  // Q and E (LB and RB on a controller) step through where to come back.
  cycleSpawn(dir, current) {
    const ok = this.spawnOk || [], list = [-1, ...ok.map((o, i) => (o ? i : null)).filter((i) => i != null)];
    const at = Math.max(0, list.indexOf(current));
    const next = list[(at + dir + list.length) % list.length];
    if (next !== current && this.onSpawnAt) this.onSpawnAt(next);
  }

  // ---------- species cards ----------
  speciesCards(el, selected, onPick, compact = false, team = 0) {
    el.innerHTML = '';
    for (const id of SPECIES_IDS) {
      const s = SPECIES[id];
      const b = document.createElement('button');
      b.className = compact ? '' : 'sp-card';
      b.dataset.sp = id;
      b.setAttribute('aria-pressed', String(id === selected));
      const pic = this.pic(id, team), img = pic ? `<img src="${pic}" alt="">` : '';
      if (compact) b.innerHTML = `${img}<span>${s.name}</span>`;
      else {
        const hp = Math.round((s.hp / 180) * 100), spd = Math.round((s.speed / 6.6) * 100);
        b.innerHTML = `${img}<b>${s.name}</b><span class="role">${s.role}</span><span class="blurb">${esc(s.blurb)}</span>
          <span class="stat">Health<i style="--v:${hp}%"></i></span><span class="stat">Speed<i style="--v:${spd}%"></i></span>
          <span class="abil"><b>${s.ability.name}:</b> ${esc(s.ability.desc)}</span>`;
      }
      b.addEventListener('click', () => { onPick(id); });
      el.appendChild(b);
    }
  }

  // ---------- lobby ----------
  renderLobby(room, onPick) {
    $('#room-code').textContent = room.code;
    // Played on the home network's own address, an invite still has to work for someone who isn't there.
    const home = /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(location.hostname);
    const link = `${home ? 'https://pinewars.jrheaton.com' : location.origin}/r/${room.code}`;
    $('#invite-link').value = link;
    $('#btn-share').hidden = !navigator.share;
    const me = room.roster.find((p) => p.id === room.you);
    for (const team of [0, 1]) {
      const ul = $(`.team[data-team="${team}"] ul`);
      const list = room.roster.filter((p) => p.team === team);
      ul.innerHTML = list.map((p) => `<li class="${p.id === room.you ? 'me' : ''}">${this.img(p.sp, p.team)}<span class="nm">${esc(p.name)}</span>${p.host ? '<span class="tagb">Host</span>' : ''}${p.bot ? '<span class="tagb">Bot</span>' : ''}</li>`).join('')
        || '<li><span class="empty">Nobody yet</span></li>';
      if (room.settings.bots && room.state === 'lobby') {
        const n = Math.max(0, room.settings.size - list.length);
        if (n) ul.insertAdjacentHTML('beforeend', `<li><span class="empty">+ ${n} bot${n > 1 ? 's' : ''} when the battle starts</span></li>`);
      }
    }
    this.speciesCards($('#species'), me ? me.sp : 'wolf', onPick, false, me ? me.team : 0);
    const other = me ? 1 - me.team : 1, full = room.roster.filter((p) => !p.bot && p.team === other).length >= room.settings.size;
    $('#btn-switch').disabled = full;
    $('#btn-switch').textContent = full ? `${TEAM_NAME[other]} is full` : 'Switch sides';
    const host = room.host === room.you;
    $('#host-settings').hidden = !host;
    $('#wait-host').hidden = host;
    const hp = room.roster.find((p) => p.id === room.host);
    $('#host-name').textContent = hp ? hp.name : 'the host';
    $$('#seg-size button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.size === room.settings.size)));
    $$('#seg-bots button').forEach((b) => b.setAttribute('aria-pressed', String(!!+b.dataset.bots === room.settings.bots)));
    const cq = room.settings.mode === 'conquest';
    // A picture of the battlefield.
    if (this.previewed !== (room.settings.mode || 'siege')) {
      this.previewed = room.settings.mode || 'siege';
      try { Minimap.preview($('#map-preview'), mapFor(MODE_MAP[this.previewed])); } catch {}
      $('#map-name').textContent = cq ? 'Brackenford' : 'Pinehold';
      $('#map-blurb').textContent = cq ? 'Five banners along a river: two mills, two caves, and a shrine on an isle. Three bridges cross the water.' : 'A log fort on a hill. One side storms it while the other holds it, then they swap.';
    }
    $$('#seg-mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === (room.settings.mode || 'siege'))));
    $('#room-mode').textContent = cq ? '· Conquest at Brackenford' : '· Siege of Pinehold';
    $('.team[data-team="0"] .first').textContent = cq ? 'South bank camp' : 'Attacks first';
    $('.team[data-team="1"] .first').textContent = cq ? 'North bank camp' : 'Defends first';
    $('#btn-start').disabled = room.state !== 'lobby';
    $('#btn-start').textContent = room.state === 'lobby' ? 'Start the battle' : 'Battle in progress…';
  }

  // ---------- results ----------
  showResults(over, me) {
    if (!over || over.winner === null) return;
    const w = over.winner;
    $('#res-title').textContent = w === -1 ? 'A draw!' : `${TEAM_NAME[w]} wins!`;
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
    // Awards: who fought, wrecked and held the banner the most.
    const who = new Map(over.roster.map((p) => [p.id, p]));
    const best = (key) => over.board.reduce((o, b) => (b[key] > (o ? o[key] : 0) ? b : o), null);
    const award = (title, b, what) => {
      if (!b) return '';
      const p = who.get(b.id); if (!p) return '';
      return `<div class="award">${this.img(p.sp, p.team)}<div><span>${title}</span><b class="t${p.team}">${esc(p.name)}</b><small>${what(b)}</small></div></div>`;
    };
    $('#res-awards').innerHTML = award('Best brawler', best('k'), (b) => `${b.k} knockouts`) + award('Best wrecker', best('w'), (b) => `${b.w} wood broken`) + award('Banner bearer', best('c'), (b) => `${b.c}s on the banner`) + ((best('m')?.m || 0) > 0 ? award('Best carpenter', best('m'), (b) => `${b.m} wood mended`) : '') + ((best('u')?.u || 0) > 0 ? award('Best friend', best('u'), (b) => `${b.u} friend${b.u > 1 ? 's' : ''} got back up`) : '');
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
  spawned(sp, team) {
    $('#dead').hidden = true; $('#down').hidden = true;
    const s = SPECIES[sp];
    $('#hud-portrait').src = this.pic(sp, team);
    $('#dead-species').innerHTML = '';
    $('#hud-species').textContent = s.name;
    $('#hud-ab-name').textContent = s.ability.name;
    // The first time out with each creature, a word on how it fights. (With Kid Gloves on, a word on that instead.)
    this.told = this.told || new Set();
    if (this.kid) this.kidTip();
    else if (!this.told.has(sp)) {
      this.told.add(sp);
      const press = this.mode === 'touch' ? 'Attack' : this.mode === 'pad' ? 'RT' : 'click';
      let tip = { fox: `Hold ${press} to draw, let go to loose. You reload after every shot. ${this.mode === 'touch' ? 'The Kick button shoves' : this.mode === 'pad' ? 'LT kicks' : 'Right click or Q kicks'} a foe back.`, badger: `Quick ${press}s chain three blows. Hold, then let go, for a leaping smash.`, mole: `Quick ${press}s chain three blows. Hold, then let go, for a leaping smash.`, beaver: `${press === 'click' ? 'Click' : press} to loose a spray of sticks: deadly up close, weak far off. ${this.mode === 'touch' ? 'Skill' : this.mode === 'pad' ? 'X' : 'E'} throws up a barricade in front of you.` }[sp] || `Quick ${press}s chain three blows. Hold, then let go, to lunge.`;
      // Anyone with a guard and a melee weapon can hit back off it (the beaver's guard is for a crossbow).
      const rip = s.block && s.weapon.kind === 'melee';
      if (rip) tip += ` Block a blow, then ${press} to hit straight back.`;
      clearTimeout(this.tipT); this.tipT = setTimeout(() => this.toast(tip, (sp === 'fox' || sp === 'beaver' ? 5200 : 4200) + (rip ? 1400 : 0)), 1500);
    }
  }

  // Once a visit (or when it's just been switched on): how Kid Gloves plays.
  kidTip(now) {
    if (this.kidTold && !now) return;
    this.kidTold = true;
    const how = this.mode === 'touch' ? 'Put a thumb anywhere and slide it' : this.mode === 'pad' ? 'Push the stick' : 'Push the stick (or the arrow keys)';
    clearTimeout(this.tipT); this.tipT = setTimeout(() => this.toast(`Kid Gloves: ${how} to go. Your creature finds the way, turns to foes and fights by itself. Follow the paw prints!`, 6000), now ? 200 : 1500);
  }

  setInputMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    $('#hud-ab-key').textContent = mode === 'pad' ? 'X' : 'E';
    $('#down-key').textContent = mode === 'pad' ? 'A' : 'Space';
    document.body.classList.toggle('touch', mode === 'touch');
    document.body.classList.toggle('pad', mode === 'pad');
    $('#touch').hidden = mode !== 'touch';
  }

  helpKey() { return this.mode === 'pad' ? 'Y' : this.mode === 'touch' ? 'Help' : 'F'; }
  mendKey() { return this.mode === 'pad' ? 'Y' : this.mode === 'touch' ? 'Mend' : 'F'; }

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

  hitmarker(head, blocked) {
    const h = $('#hitmarker');
    h.classList.toggle('head', head);
    h.classList.add('on');
    clearTimeout(this.hmT);
    this.hmT = setTimeout(() => h.classList.remove('on'), blocked ? 60 : 140);
  }

  hurt() {
    const h = $('#hurt');
    h.style.opacity = '1';
    clearTimeout(this.hurtT);
    this.hurtT = setTimeout(() => { h.style.opacity = '0'; }, 160);
  }

  // Point a red arc at where the blow came from (angle relative to where you're looking).
  damageFrom(rel) {
    const el = $('#dmgdir');
    el.style.transform = `rotate(${(-rel * 180) / Math.PI}deg)`;
    el.classList.add('on');
    clearTimeout(this.dmgT);
    this.dmgT = setTimeout(() => el.classList.remove('on'), 120);
  }

  killfeed(killer, victim, cause, kt, vt, mine, ks, vs) {
    const el = document.createElement('div');
    if (mine) el.className = 'mine';
    const how = CAUSE[cause] || 'knocked out';
    const pic = (sp, team) => this.img(sp, team);
    el.innerHTML = killer && killer !== victim
      ? `${pic(ks, kt)}<span class="t${kt}">${esc(killer)}</span><span class="how">${how}</span>${pic(vs, vt)}<span class="t${vt}">${esc(victim)}</span>`
      : `${pic(vs, vt)}<span class="t${vt}">${esc(victim)}</span><span class="how">${cause === 'finish' ? 'is out' : cause === 'river' ? 'fell in the river' : ['swap', 'change', 'bled', 'quit'].includes(cause) ? how : 'is down'}</span>`;
    const feed = $('#killfeed');
    feed.appendChild(el);
    while (feed.children.length > 5) feed.firstChild.remove();
    setTimeout(() => el.remove(), 6000);
  }

  died(killer, cause, killerSp, killerTeam, attacking) {
    $('#dead-title').textContent = 'Knocked out';
    $('#dead-sub').innerHTML = (killer ? this.img(killerSp, killerTeam, 'by') : '') +
      esc(cause === 'river' ? (killer ? `${killer} knocked you into the river.` : 'The river swept you away.') : cause === 'swap' ? (this.cqMode ? 'You\'re on the other side now.' : `You're ${attacking ? 'attacking' : 'defending'} now.`) : cause === 'change' ? 'Changing creature.' : cause === 'bled' ? 'Nobody reached you in time.' : cause === 'quit' ? 'You gave up.' : cause === 'finish' ? (killer ? `${killer} finished you off.` : 'Finished off.') : killer ? `${killer} got you with ${withA(CAUSE[cause] === 'bulldozed' ? 'charge' : CAUSE[cause] || 'blow')}.` : 'You took a tumble.');
    $('#dead').hidden = false; $('#down').hidden = true;
    this.deadPick = null;
  }

  // On the ground: who did it, how long there is, and what can be done.
  knockedDown(killer, cause, killerSp, killerTeam) {
    $('#down-sub').innerHTML = (killer ? this.img(killerSp, killerTeam, 'by') : '') + esc(killer ? `${killer} got you with ${withA(CAUSE[cause] === 'bulldozed' ? 'charge' : CAUSE[cause] || 'blow')}.` : 'You took a tumble.');
    this.lastHud.downHelp = null;
  }
  backUp() { $('#down').hidden = true; }

  guardHit() { const g = $('#hud-guard'); g.classList.add('hit'); clearTimeout(this.ghT); this.ghT = setTimeout(() => g.classList.remove('hit'), 140); }
  guardBroke() { this.toast('Block broken! It needs a moment to come back', 2600); }
  // Something picked up: the first time, a word on what to do with it.
  picked(name) {
    if (this.toldPick) return;
    this.toldPick = true;
    const press = this.mode === 'touch' ? 'Attack' : this.mode === 'pad' ? 'RT' : 'Click';
    this.toast(`You picked up a ${name}. ${press} to throw it${name === 'beehive' ? ': the bees sting every foe near where it breaks.' : '.'}`, 4200);
  }
  stung() { if (this.toldStung) return; this.toldStung = true; this.toast('Bees! Get out of the swarm.', 2600); }
  // A perfect block. mine: I made it (the guard bars flash gold); otherwise it was made against my blow. Either way,
  // the first time, a word on what just happened.
  guardPerfect(mine) {
    if (mine) {
      const G = [$('#hud-guard'), $('#guard-aim')];
      for (const g of G) { g.classList.remove('perfect'); void g.offsetWidth; g.classList.add('perfect'); }
      clearTimeout(this.gpT); this.gpT = setTimeout(() => G.forEach((g) => g.classList.remove('perfect')), 700);
    }
    this.toldPerfect = this.toldPerfect || {};
    if (this.toldPerfect[mine]) return;
    this.toldPerfect[mine] = true;
    this.toast(mine ? 'Perfect block! A guard raised just before the blow costs nothing and leaves them reeling. Hit back now for more.' : 'They blocked that perfectly: guard up at the last moment. You reel for a moment.', mine ? 4600 : 3600);
  }

  // Time is being added to the clock (an outpost taken, the fort opened): roll up to it when it arrives.
  timeAdded() { this.rollArmed = performance.now() + 2000; }
  // An outpost falls: its mark stamps down in the attackers' color.
  postFell(i) { const e = $(`#hud-post-${i}`); if (!e) return; e.classList.remove('just'); void e.offsetWidth; e.classList.add('just'); setTimeout(() => e.classList.remove('just'), 950); }
  // The fort opens: the banner's bar grows in beside the outposts' marks.
  fortOpens() { const e = $('.capture'); e.classList.remove('opening'); void e.offsetWidth; e.classList.add('opening'); setTimeout(() => e.classList.remove('opening'), 1400); }

  toast(text, ms = 2200) {
    const t = $('#toast');
    t.textContent = text; t.style.opacity = '1';
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => { t.style.opacity = '0'; }, ms);
  }

  banner(title, sub, ms = 2800) {
    const b = $('#banner');
    b.querySelector('h2').textContent = title;
    b.querySelector('p').textContent = sub || '';
    b.hidden = false;
    b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => { b.hidden = true; }, ms);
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
      set('#hud-round', 'round', s.round, (e, v) => { e.textContent = `Round ${v + 1} of 2`; });
      set('#hud-role', 'role', atk, (e, v) => { e.textContent = v ? 'Attacking' : 'Defending'; e.className = v ? 'atk' : 'def'; });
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
      const label = s.phase === 'prep' ? `Get ready ${fmtTime(s.phaseT)}` : s.phase === 'end' ? 'Round over' : fmtTime(shown);
      set('#hud-time', 'time', label, (e, v) => { e.textContent = v; });
      set('#hud-time', 'ot', s.overtime && s.phase === 'live', (e, v) => { e.classList.toggle('ot', v); });
      // The outposts: a mark for each until the fort opens; then the banner's bar, with the marks small beside it.
      const posts = s.posts?.length ? s.posts : null;
      set('#hud-posts', 'postsOn', !!posts, (e, v) => { e.hidden = !v; });
      set('.capture', 'capStage', posts ? s.stage : 2, (e, v) => { e.classList.toggle('stage1', v === 1); e.classList.toggle('fort', !!posts && v === 2); });
      if (posts) posts.forEach((v, i) => {
        const k = v < 0 ? 1 : v / 100, cont = !!(s.postCont & (1 << i));
        set(`#hud-post-${i}`, `post${i}`, `${v}|${cont}|${s.attackers}`, (e) => { e.style.setProperty('--k', k); e.style.setProperty('--atk', TEAMS[s.attackers].main); e.classList.toggle('taken', v < 0); e.classList.toggle('cont', cont); });
      });
      set('#hud-cap', 'cap', Math.round(s.progress * 100), (e, v) => { e.style.width = v + '%'; e.style.background = TEAMS[s.attackers].main; });
      const capText = s.contested ? 'Contested!' : s.progress > 0 ? `Banner ${Math.round(s.progress * 100)}%` : atk ? 'Take the banner' : 'Guard the banner';
      set('#hud-cap-text', 'capText', capText, (e, v) => { e.textContent = v; });
    }
    // A friend to help up, or something to mend, in front of you.
    // (Failing those: something within reach to pick up, or the thing in your paws to throw.)
    const m = s.mend, h = s.help, pk = m || h || this.kid ? null : s.pick;
    set('#mend', 'mendOn', !!(m || h || pk), (e, v) => { e.hidden = !v; });
    set('#mend', 'mendBtn', !!(m || h || (pk && pk.take)), (e, v) => { document.body.classList.toggle('canmend', v); });
    set('.tb.build', 'helpBtn', h ? 'Help' : pk ? 'Grab' : 'Mend', (e, v) => { e.textContent = v; });
    set('#mend-key', 'mendKey', h ? this.helpKey() : pk ? (pk.carry ? (this.mode === 'pad' ? 'RT' : this.mode === 'touch' ? 'Attack' : 'Click') : this.mode === 'pad' ? 'Y' : this.mode === 'touch' ? 'Grab' : 'F') : this.mendKey(), (e, v) => { e.textContent = v; });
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
    if (!s.cq) {
      // How the gate's doing.
      const gt = s.gateUp ? (s.gate > 0.995 ? 'Gate holds' : `Gate ${Math.max(1, Math.round(s.gate * 100))}%`) : s.gateWork > 0 ? `Gate rising ${Math.round(s.gateWork * 100)}%` : 'Gate down';
      set('#hud-gate', 'gate', gt, (e, v) => { e.textContent = v; e.className = s.gateUp ? (s.gate < 0.4 ? 'hurt' : '') : 'down'; });
    }
    const self = s.self, p = s.pred;
    // On the ground.
    const dn = s.down;
    set('#down', 'downOn', !!dn, (e, v) => { e.hidden = !v; $('.tb.jump').textContent = v ? 'Give up' : 'Jump'; });
    if (dn) {
      const on = dn.by || dn.help > 0;
      set('#down-bar', 'downB', !!on, (e, v) => { e.classList.toggle('helped', v); });
      set('#down-left', 'downP', Math.round((on ? dn.help : dn.left) * 100), (e, v) => { e.style.width = v + '%'; });
      set('#down-help', 'downHelp', dn.by ? `${dn.by} is getting you up` : 'A friend can get you back up', (e, v) => { e.textContent = v; });
      set('#down-quit', 'downQ', Math.round(dn.quit * 100), (e, v) => { e.style.width = v + '%'; });
    }
    if (self) {
      const max = SPECIES[self.species] ? SPECIES[self.species].hp : 100;
      const hp = Math.max(0, self.hp);
      set('#hud-hp', 'hp', hp, (e, v) => { e.style.width = (v / max) * 100 + '%'; e.classList.toggle('low', v / max < 0.35); });
      set('#hud-hp-text', 'hpt', hp, (e, v) => { e.textContent = v; });
      if (!self.alive) {
        if (s.cq) this.spawnChoice(s);
        const t = Math.ceil(self.respawn / 10);
        $('#dead-title').textContent = s.phase === 'end' ? (s.cq ? 'Battle over' : 'Round over') : t > 0 ? `Back in ${t}` : 'Getting up…';
        const want = self.want + s.myTeam;
        if (L.deadWant !== want || !$('#dead-species').children.length) {
          L.deadWant = want;
          this.speciesCards($('#dead-species'), self.want, (sp) => this.onPick && this.onPick(sp), true, s.myTeam);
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
      set('.tb.ability', 'tbcd', Math.round(k * 50), (e, v) => { e.style.setProperty('--cd', v * 2 + '%'); e.classList.toggle('out', v > 0); });
      set('#hud-ab-cd', 'abcd', Math.round(k * 100), (e, v) => {
        const was = e.parentElement.classList.contains('ready');
        e.style.height = v + '%'; e.parentElement.classList.toggle('ready', v === 0);
        // The skill coming back: a pulse and a soft chime.
        if (v === 0 && !was && this.onReady) { e.parentElement.classList.remove('pulse'); void e.parentElement.offsetWidth; e.parentElement.classList.add('pulse'); this.onReady(); }
      });
      set('#hud-buff', 'buff', p.buffT > 0, (e, v) => { e.hidden = !v; });
      // The guard: what's left of it, and whether it's out until it comes back.
      const bl = SPECIES[p.species].block;
      const kicks = !!SPECIES[p.species].kick;
      set('#hud-guard', 'gShow', !!bl || kicks, (e, v) => { e.style.display = v ? '' : 'none'; });
      set('.tb.block', 'kickBtn', kicks, (e, v) => { e.textContent = v ? 'Kick' : 'Block'; $('#hud-guard').classList.toggle('kick', v); });
      // The Fox kicks instead: the bar is how soon it can again.
      if (kicks) {
        set('#hud-guard-fill', 'gk', Math.round((1 - p.kickCd / KICK.cd) * 100), (e, v) => { e.style.width = v + '%'; });
        set('#hud-guard', 'gOut', 'kick', (e) => { e.classList.remove('out'); $('#guard-aim').classList.remove('out'); $('#hud-guard-text').textContent = 'Kick'; });
      }
      if (bl) {
        const k = Math.round((p.guard / bl.guard) * 100);
        set('#hud-guard-fill', 'gk', k, (e, v) => { e.style.width = v + '%'; $('#guard-aim i').style.width = v + '%'; });
        set('#hud-guard', 'gOut', p.guardOut, (e, v) => { e.classList.toggle('out', v); $('#guard-aim').classList.toggle('out', v); $('#hud-guard-text').textContent = v ? 'Broken' : 'Block'; });
      }
      set('#guard-aim', 'gAim', !!bl && !p.down && (p.blocking || p.guardOut || p.guard < bl.guard - 0.5 || p.ripT > 0), (e, v) => { e.classList.toggle('on', v); });
      // A blow just held on the guard: gold while the attack button will riposte.
      set('#guard-aim', 'gRip', !!bl && !p.down && p.ripT > 0, (e, v) => { e.classList.toggle('rip', v); });
      // ...and, so it can't be missed in a melee: a ring at the crosshair running down with the moment left, the button
      // to press, a gold edge to the screen and a chime as it opens, and the first time ever, a word on what it is.
      const ripOn = !!bl && !p.down && p.ripT > 0;
      set('#rip', 'rip', ripOn, (e, v) => {
        e.classList.toggle('on', v); $('.tb.attack')?.classList.toggle('rip', v);
        if (!v) return;
        $('#rip-key').textContent = this.mode === 'touch' ? 'Attack!' : this.mode === 'pad' ? 'RT!' : 'Click!';
        const f = $('#rip-flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
        if (this.onRiposte) this.onRiposte();
        let told = true; try { told = !!localStorage.getItem('pw-riposte'); localStorage.setItem('pw-riposte', '1'); } catch {}
        if (!told) this.toast(`Your guard held! ${this.mode === 'touch' ? 'Tap Attack' : this.mode === 'pad' ? 'Press RT' : 'Click'} now to hit straight back.`, 3200);
      });
      if (ripOn) set('#rip-ring', 'ripK', Math.round(Math.min(1, p.ripT / RIPOSTE.window) * 40), (e, v) => { e.setAttribute('stroke-dashoffset', String(194.8 * (1 - v / 40))); });
      // A guard just raised glints for as long as a blow met on it would be a perfect block.
      set('#guard-aim', 'gKeen', !!bl && !p.down && p.keen > 0, (e, v) => { e.classList.toggle('keen', v); });
      const w = SPECIES[p.species].weapon;
      const draw = w.kind === 'bow' ? p.draw / w.draw : 0;
      set('#draw-ring', 'draw', Math.round(draw * 40), (e, v) => { e.setAttribute('stroke-dashoffset', String(75.4 * (1 - v / 40))); });
      // The bow: whether there's an arrow on the string, and a bar that fills while the next is fetched.
      // (The crossbow's the same, with a bundle of sticks.)
      const bow = w.kind === 'bow' || w.kind === 'crossbow';
      set('#hud-quiver', 'qshow', bow, (e, v) => { e.hidden = !v; });
      if (bow) {
        const busy = p.nockT > 0;
        set('#hud-q-fill', 'qf', busy ? Math.round((1 - p.nockT / w.nock) * 50) : 0, (e, v) => { e.style.width = v * 2 + '%'; });
        set('#hud-q-label', 'ql', busy ? 'Reloading' : w.kind === 'bow' ? 'Arrow ready' : 'Sticks loaded', (e, v) => { e.textContent = v; e.parentElement.classList.toggle('busy', busy); });
      }
    }
  }
}
