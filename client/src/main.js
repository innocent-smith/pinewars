// Pine Wars client entry: boots the scene, runs menus and lobby, and hands off to the match.
import { World } from '../../shared/physics.js';
import { MAP, setMap } from './map-instance.js';
import { Renderer } from './render/renderer.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { ClientGame } from './game.js';
import { Merge } from './lines.js';
import { renderPortraits } from './portraits.js';
import { TitleCast, TITLE_TOD } from './titlecast.js';
import { initAudio, makeSounds, made, renderLive, play, setVolume, setMusicVolume, loadTheme, startMusic, stopMusic, startAmbience, stopAmbience, peak, SOUND_NAMES, voice, setRush, setOccluder } from './audio.js';
import { paperCanvas } from './art/paint2d.js';
import { useRecorded } from './sound-files.js';
import { SPECIES, SPECIES_IDS } from '../../shared/species.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem('pw.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pw.' + k, JSON.stringify(v)); } catch {} },
};
const coarse = matchMedia('(pointer: coarse)').matches;
const BUILD = (document.querySelector('meta[name="pw-build"]') || {}).content || 'dev';
const settings = Object.assign({ sens: 1, invertY: false, assist: 1, fov: 78, vol: 0.7, music: 0.5, motion: 1, quality: coarse ? 'low' : 'high', kid: false }, store.get('settings', {}));

// ---------- boot ----------
$('#paper').style.backgroundImage = `url(${paperCanvas(256, 2).toDataURL()})`;
let world = new World(MAP);
const canvas = $('#view');
let renderer;
try { renderer = new Renderer(canvas, world, settings.quality); }
catch (e) { $('#loading p').textContent = "This browser can't draw the 3D forest (WebGL is off or unsupported)."; throw e; }
renderer.capWide = coarse;
const ui = new UI();
const input = new Input(canvas, $('#touch'));
// One look speed became three (mouse, controller, touch): each starts from the old one.
for (const k of ['sensMouse', 'sensPad', 'sensTouch']) if (settings[k] == null) settings[k] = settings.sens;
Reflect.deleteProperty(settings, 'sens');
for (const k of ['sensMouse', 'sensPad', 'sensTouch', 'invertY', 'assist']) input.settings[k] = settings[k];
setVolume(settings.vol);
setMusicVolume(settings.music);
loadTheme(); // the title theme, fetched now so it's there by the first click
// Up to two sockets (see lines.js). Moves go down both, and the server uses the first copy; anything else
// goes down one.
const net = {
  lines: [], merge: null, key: null,
  get up() { return this.lines.some((w) => w.readyState === 1); },
  send(o) {
    const s = JSON.stringify(o);
    // The direct line is quick but may lose one, so only moves (which go twice over) travel on it.
    for (const w of this.lines) if (w.readyState === 1 && (o.t === 'in' || !w.direct)) { w.send(s); if (o.t !== 'in') return; }
  },
  close() { const l = this.lines; this.lines = []; this.merge = null; this.key = null; this.home = false; dropDirect(); for (const w of l) try { w.close(); } catch {} },
};
const game = new ClientGame({ renderer, world, net, input, hud: ui });
game.fovBase = settings.fov;
game.motion = settings.motion;
// Kid Gloves: this player's own setting (kept on this device), shown and switched on every screen that has its switch.
function setKid(on) {
  settings.kid = !!on; input.kid = game.kid = ui.kid = settings.kid;
  document.body.classList.toggle('kid', settings.kid);
  document.querySelectorAll('.kid-toggle').forEach((b) => b.setAttribute('aria-pressed', String(settings.kid)));
  store.set('settings', settings);
}
setKid(settings.kid);
document.querySelectorAll('.kid-toggle').forEach((b) => b.addEventListener('click', () => { play('ui'); setKid(!settings.kid); if (settings.kid && game.active) ui.kidTip(true); }));
const wake = () => { initAudio(); if (!game.active) startMusic(); removeEventListener('pointerdown', wake); removeEventListener('keydown', wake); };
addEventListener('pointerdown', wake); addEventListener('keydown', wake);
ui.onReady = () => { if (game.active && game.pred) play('ready', null, 0.7); };
// A riposte open: a bright rising ding-ding nothing else makes, and two sharp buzzes on a controller.
ui.onRiposte = () => {
  if (!game.active || !game.pred) return;
  play('ting', null, 1, 1.8); setTimeout(() => play('ting', null, 1, 2.4), 75);
  input.rumble(0.9, 0.3, 55); setTimeout(() => input.rumble(0.9, 0.3, 55), 115);
};
ui.onTap = () => play('ui');
ui.onPick = (sp) => { net.send({ t: 'species', sp }); play('ui'); voice(sp, 'attack', null, -2, 0.6); };
// Conquest: where to come back (a banner's number, or -1 for the camp).
ui.onSpawnAt = (i) => { game.spawnAt = i; net.send({ t: 'spawnat', f: i }); play('ui'); };

// A battle on another map: its world and scenery replace this one's (and Pinehold comes back for the title).
function switchMap(id) {
  if (!id || world.map.id === id) return;
  setMap(id);
  world = new World(MAP);
  renderer.buildWorld(world);
  game.setWorld(world);
}

// This page's own id, so the server knows it's the same player coming back after a dropped connection.
const SID = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
let retry = 0, retryT = 0, lastMsgAt = 0, restarting = false;
let room = null, leaving = false, lastHello = null, paused = false, boardHeld = false;

// Portraits are drawn after the first frame so the loading screen paints first.
requestAnimationFrame(() => {
  ui.setPortraits(renderPortraits(0));
  if (room) renderLobbyNow();
  $('#loading').classList.add('gone');
  // The other side's colours a moment later.
  (window.requestIdleCallback || ((f) => setTimeout(f, 300)))(() => { ui.setPortraits(renderPortraits(1), 1); if (room) renderLobbyNow(); }, { timeout: 1500 });
});

// Name and invite code.
const WOOD_NAMES = ['Fernpaw', 'Mossback', 'Acornfist', 'Brambletail', 'Pinewhisker', 'Hollyfoot', 'Thistledown', 'Burrowbold', 'Sorrelsnout', 'Ashbark'];
$('#name').value = store.get('name', WOOD_NAMES[Math.floor(Math.random() * WOOD_NAMES.length)]);
const inviteCode = (location.pathname.match(/^\/r\/([A-Za-z0-9]{4,6})/) || [])[1] || new URLSearchParams(location.search).get('r');
if (inviteCode) {
  $('#invite').hidden = false; $('#invite-code').textContent = inviteCode.toUpperCase();
  $('#btn-join-invite').hidden = false; $('#code').value = inviteCode.toUpperCase();
  $('#btn-quick').classList.remove('primary');
}
ui.show('title');
setTimeout(makeSounds, 400); // on a thread of their own, as the title screen settles
// The recorded sounds, in place of the synthesized ones as they come in; then, in a lab build (`npm run lab`) only,
// the sound lab's picks over them.
const recorded = new Promise((res) => setTimeout(res, 600)).then(useRecorded).catch(() => []);
if (__LAB__) recorded.then(() => import('./lab-picks.js')).then((m) => m.usePicks()).catch(() => {});

// ---------- connection ----------
function connect(hello) {
  initAudio();
  leaving = false;
  const name = $('#name').value.trim() || 'Wanderer';
  store.set('name', name);
  lastHello = { ...hello, name, species: store.get('species', 'wolf'), build: BUILD, sid: SID };
  net.close();
  $('#title-err').textContent = 'Connecting…';
  net.merge = new Merge(handle);
  spareT = 0; spareTries = 0;
  openLine({ t: 'hello', ...lastHello });
}
function openLine(first) {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`), merge = net.merge;
  net.lines.push(ws);
  ws.onopen = () => { $('#title-err').textContent = ''; if (net.merge !== merge) return; ws.born = ws.heard = performance.now(); merge.open(ws); ws.send(JSON.stringify(first)); };
  ws.onmessage = (ev) => {
    if (net.merge !== merge) return;
    ws.heard = lastMsgAt = performance.now();
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'key') { net.key = m.key; spareT = performance.now() + 800; return; }
    if (m.t === 'home') { net.home = true; directT = 0; directTries = 0; return; }
    if (m.t === 'rtc') { if (direct && direct.pc.signalingState === 'have-local-offer') direct.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }).catch(() => dropDirect()); return; }
    merge.push(ws, m.n, m);
  };
  ws.onclose = (ev) => {
    if (net.merge !== merge) return;
    net.lines = net.lines.filter((w) => w !== ws);
    if (ev.code === 4001) net.key = null; // the server doesn't know us any more: no spare to be had
    merge.close(ws);
    if (ws.born && performance.now() - ws.born > 5000) { spareTries = 0; spareT = performance.now() + 300; }
    if (leaving || net.up) return;
    net.close();
    dropped();
  };
}
// At home the server is a few feet away: a direct line to it (WebRTC), instead of out over the internet and
// back. The server says when we're home. It's one more line; if it can't be had, the sockets carry on.
let direct = null, directT = 0, directTries = 0;
function dropDirect() {
  const d = direct; direct = null;
  if (!d) return;
  net.lines = net.lines.filter((w) => w !== d.line);
  if (net.merge) net.merge.close(d.line);
  try { d.dc.close(); } catch {} try { d.pc.close(); } catch {}
}
async function openDirect() {
  if (typeof RTCPeerConnection === 'undefined') return;
  const merge = net.merge, pc = new RTCPeerConnection({ iceServers: [] }), dc = pc.createDataChannel('line', { ordered: false, maxRetransmits: 0 });
  const line = { direct: true, get readyState() { return dc.readyState === 'open' ? 1 : 0; }, send(s) { try { if (dc.bufferedAmount < 65536) dc.send(s); } catch {} }, close() { try { dc.close(); } catch {} } };
  const me = direct = { pc, dc, line };
  const gone = () => { if (direct === me) { dropDirect(); directT = performance.now() + 2000; } };
  dc.onopen = () => { if (direct !== me || net.merge !== merge) { gone(); return; } directTries = 0; line.born = line.heard = performance.now(); merge.open(line); net.lines.push(line); };
  dc.onmessage = (ev) => { if (net.merge !== merge) return; line.heard = lastMsgAt = performance.now(); let m; try { m = JSON.parse(ev.data); } catch { return; } merge.push(line, m.n, m); };
  dc.onclose = gone;
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') gone(); };
  setTimeout(() => { if (direct === me && dc.readyState !== 'open') { dropDirect(); } }, 8000);
  try { await pc.setLocalDescription(await pc.createOffer()); if (direct === me) net.send({ t: 'rtc', sdp: pc.localDescription.sdp }); } catch { gone(); }
}

setInterval(() => { if (direct && direct.line.readyState === 1) direct.line.send('{"t":"ping"}'); }, 2000);

// Keep a second line open in a room, and swap out one that has gone quiet or runs well behind the other.
let spareT = 0, spareTries = 0, swapAt = 0;
setInterval(() => {
  const now = performance.now();
  if (!net.merge || !room || document.hidden || !net.up) return;
  if (net.home && !direct && directTries < 4 && now >= directT) { directT = now + 15000 * 2 ** directTries++; openDirect(); }
  const near = !!direct && direct.dc.readyState === 'open', socks = net.lines.filter((w) => !w.direct);
  if (near && game.active && now - direct.line.heard > 3000 && now - lastMsgAt < 1000) { dropDirect(); directT = now + 5000; return; }
  // With a direct line, one socket beside it is plenty.
  if (near && socks.length > 1 && now - direct.line.born > 3000) {
    const late = (w) => net.merge.lines.get(w)?.late ?? 1e9, w = socks.reduce((a, b) => (late(b) > late(a) ? b : a));
    w.onclose = null; net.lines = net.lines.filter((x) => x !== w); net.merge.close(w); try { w.close(); } catch {}
    return;
  }
  if (net.lines.length > 1 && game.active) {
    for (const w of socks) {
      const L = net.merge.lines.get(w);
      if (w.readyState !== 1 || !L || now - swapAt < 20000) continue;
      const quiet = now - w.heard > 4000 && now - lastMsgAt < 1000, slow = !near && L.n > 60 && L.late > 120;
      if (!quiet && !slow) continue;
      swapAt = now; spareT = now; spareTries = 0;
      w.onclose = null; net.lines = net.lines.filter((x) => x !== w); net.merge.close(w); try { w.close(); } catch {}
      break;
    }
  }
  if (socks.length < (near ? 1 : 2) && net.key && now >= spareT) {
    spareT = now + Math.min(30000, 3000 * 2 ** spareTries++);
    openLine({ t: 'line', key: net.key });
  } else if (socks.length > 1) spareTries = 0;
}, 500);

// The connection went. Mid-room, try to get back in by ourselves for half a minute before giving up.
const RETRY_AT = [300, 700, 1500, 2500, 3500, 4500, 5500, 6500];
function dropped() {
  game.stop(); input.enabled = false; ui.overlay('switch', false);
  if (!room) { input.unlock(); const msg = "Couldn't reach the server. Check your connection and try again."; $('#title-err').textContent = msg; ui.musterBusy(msg, true); return; }
  const again = retry < RETRY_AT.length;
  $('#lost-title').textContent = again ? 'Reconnecting…' : 'Lost the connection';
  $('#lost-text').textContent = restarting ? 'Pine Wars is being updated. Back in a moment.' : again ? 'The connection dropped. Getting you back into the battle.' : 'The connection to the server dropped.';
  if (!again) input.unlock();
  ui.overlay('lost', true);
  clearTimeout(retryT);
  if (again) { const code = room.code; retryT = setTimeout(() => { if (room && !net.up) connect({ mode: 'join', code }); }, Math.max(restarting ? 2000 : 0, RETRY_AT[retry++])); }
}
// A connection can die without saying so: the server sends fifteen updates a second in a battle, so
// several seconds of silence means it's gone.
setInterval(() => {
  if (!game.active || !net.merge || document.hidden || performance.now() - lastMsgAt < 6000) return;
  net.close();
  dropped();
}, 1000);

function handle(m) {
  switch (m.t) {
    case 'bye': restarting = true; break;
    case 'note': if (game.active) ui.toast(m.msg); break;
    case 'err':
      leaving = true; net.close();
      clearTimeout(retryT);
      // Coming back to a battle that's no longer there.
      if (room && m.code === 'noroom') { room = null; endMatchView(); stopAmbience(); startMusic(); m.msg = restarting ? 'Pine Wars was updated, so that battle has ended. Start a new one.' : 'That battle has ended. Start a new one.'; history.replaceState(null, '', '/'); }
      retry = 0; restarting = false; ui.overlay('lost', false);
      // This page is from an older build than the server: fetch the new one (once, to avoid a loop).
      if (m.code === 'update') {
        if (room) history.replaceState(null, '', '/');
        let tried = null;
        try { tried = sessionStorage.getItem('pw.reloadFor'); sessionStorage.setItem('pw.reloadFor', m.build || '?'); } catch {}
        if (tried !== m.build) { $('#title-err').textContent = 'Updating to the new version…'; location.reload(); return; }
      }
      ui.show('title');
      $('#title-err').textContent = m.msg;
      break;
    case 'room': {
      const first = !room;
      retry = 0; restarting = false; clearTimeout(retryT); ui.overlay('lost', false);
      // A chime when another person joins the room.
      if (room && m.roster.filter((x) => !x.bot).length > room.roster.filter((x) => !x.bot).length) play('join', null, 0.8);
      room = m;
      game.setRoster(m.roster, m.you);
      game.roomCode = m.code;
      history.replaceState(null, '', `/r/${m.code}`);
      const me = m.roster.find((p) => p.id === m.you);
      if (me) store.set('species', me.sp);
      if (m.state === 'lobby') {
        if (game.active) endMatchView();
        ui.show('lobby');
        if (first) play('ui');
      }
      renderLobbyNow();
      $('#btn-p-lobby').hidden = m.host !== m.you;
      if (!$('#switch').hidden) ui.drawSwitch(room, game);
      break;
    }
    case 'init': {
      // Another map's world takes a moment to build: put up the loading card first, so it isn't a frozen screen.
      const id = m.map || 'pinehold';
      if (id !== world.map.id) {
        const first = !pendingInit;
        pendingInit = m;
        if (first) {
          const lines = id === 'brackenford' ? ['Painting the river…', 'Filling the river…', 'Teaching the ducklings to swim…', 'Hanging the bunting…', 'Waking the bats…', 'Stacking the weir stones…'] : ['Painting the forest…'];
          $('#loading p').textContent = lines[Math.floor(Math.random() * lines.length)];
          $('#loading').classList.remove('gone');
          requestAnimationFrame(() => requestAnimationFrame(() => { const mm = pendingInit; pendingInit = null; beginInit(mm); $('#loading').classList.add('gone'); }));
        }
        break;
      }
      beginInit(m);
      break;
    }
    case 's': if (game.active) game.onSnapshot(m); break;
    case 'over':
      endMatchView();
      ui.show('lobby');
      if (m.winner !== null) {
        ui.showResults(m, room && room.you);
        if (m.winner >= 0) { const k = new Map(m.board.map((b) => [b.id, b.k])); cast.celebrate(m.winner, m.roster.filter((p) => p.team === m.winner).sort((a, b) => (k.get(b.id) || 0) - (k.get(a.id) || 0))); }
        const mine = room && room.roster.find((x) => x.id === room.you);
        play(m.winner === -1 ? 'cheer' : mine && mine.team === m.winner ? 'fanfare' : 'lose', null, 0.9);
      }
      break;
  }
}

let pendingInit = null;
function beginInit(m) {
  ui.overlay('results', false);
  if (!game.active) {
    ui.show('game');
    paused = false; ui.overlay('pause', false);
    input.enabled = true;
    if (coarse) goFullscreen(); else input.lock();
    // The menu music plays on while everyone musters, under the woods, and fades as the horn starts the battle (game.js,
    // 'phase'); joining a battle already under way, it stops now.
    if (m.phase !== 'prep') stopMusic();
    startAmbience();
  }
  switchMap(m.map || 'pinehold');
  game.init(m);
}

function endMatchView() {
  if (game.active) { stopAmbience(); startMusic(); }
  switchMap('pinehold');
  renderer.setTimeOfDay(TITLE_TOD, true);
  renderer.setWeather('fair');
  game.stop(); input.enabled = false; input.unlock();
  paused = false; ui.overlay('pause', false); ui.overlay('switch', false); ui.showBoard(false);
  $('#dead').hidden = true;
}

function renderLobbyNow() {
  if (!room) return;
  ui.renderLobby(room, (sp) => { net.send({ t: 'species', sp }); play('ui'); });
}

function goFullscreen() {
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req && !document.fullscreenElement) {
    try { const p = req.call(el, { navigationUI: 'hide' }); if (p && p.then) p.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch {} }).catch(() => {}); } catch {}
  }
}

function leaveRoom() {
  leaving = true;
  clearTimeout(retryT); retry = 0;
  net.send({ t: 'quit' });
  net.close();
  room = null;
  endMatchView();
  ['results', 'pause', 'lost'].forEach((id) => ui.overlay(id, false));
  ui.show('title');
  history.replaceState(null, '', '/');
  $('#invite').hidden = true; $('#btn-join-invite').hidden = true; $('#btn-quick').classList.add('primary');
}

// ---------- buttons ----------
const click = (sel, fn) => $(sel).addEventListener('click', (e) => { play('ui'); fn(e); });
click('#btn-quick', () => { $('#title-err').textContent = ''; ui.openMuster(store.get('side', 0) === 1 ? 1 : 0, SPECIES_IDS.includes(store.get('species')) ? store.get('species') : 'wolf', store.get('battle', 'siege') === 'conquest' ? 'conquest' : 'siege'); input.padPressed(); });
const musterGo = () => {
  if ($('#btn-mu-go').disabled) return;
  store.set('side', ui.muster.team); store.set('species', ui.muster.sp);
  ui.musterBusy('Connecting…');
  store.set('battle', ui.muster.mode);
  connect({ mode: 'quick', team: ui.muster.team, battle: ui.muster.mode });
};
const musterBack = () => { if (net.merge) { leaving = true; net.close(); } $('#title-err').textContent = ''; ui.show('title'); };
click('#btn-mu-go', musterGo);
click('#btn-mu-back', musterBack);
click('#btn-create', () => connect({ mode: 'create' }));
click('#btn-join', () => { const c = $('#code').value.trim(); if (c.length < 4) { $('#title-err').textContent = 'Type the 5-letter room code first.'; return; } connect({ mode: 'join', code: c }); });
click('#btn-join-invite', () => connect({ mode: 'join', code: inviteCode }));
$('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btn-join').click(); });
$('#name').addEventListener('keydown', (e) => { if (e.key === 'Enter') (inviteCode ? $('#btn-join-invite') : $('#btn-quick')).click(); });
click('#btn-copy', async () => {
  const v = $('#invite-link').value;
  try { await navigator.clipboard.writeText(v); $('#btn-copy').textContent = 'Copied!'; }
  catch {
    // Pages on a plain home address aren't given the clipboard, but the old way still works.
    $('#invite-link').select();
    $('#btn-copy').textContent = document.execCommand('copy') ? 'Copied!' : 'Press Ctrl+C to copy';
  }
  setTimeout(() => { $('#btn-copy').textContent = 'Copy invite link'; }, 1800);
});
click('#btn-share', () => { navigator.share({ title: 'Pine Wars', text: 'Join my Pine Wars battle!', url: $('#invite-link').value }).catch(() => {}); });
click('#btn-leave', leaveRoom);
click('#btn-switch', () => { const me = room && room.roster.find((p) => p.id === room.you); if (me) net.send({ t: 'team', team: 1 - me.team }); });
$$('#seg-size button').forEach((b) => b.addEventListener('click', () => { play('ui'); net.send({ t: 'settings', size: +b.dataset.size }); }));
$$('#seg-bots button').forEach((b) => b.addEventListener('click', () => { play('ui'); net.send({ t: 'settings', bots: !!+b.dataset.bots }); }));
$$('#seg-mode button').forEach((b) => b.addEventListener('click', () => { play('ui'); net.send({ t: 'settings', mode: b.dataset.mode }); }));
$$('#mu-mode button').forEach((b) => b.addEventListener('click', () => { play('ui'); ui.setMusterMode(b.dataset.mode); }));
click('#btn-start', () => net.send({ t: 'start' }));
click('#btn-res-close', () => ui.overlay('results', false));

function openPause() {
  if (!game.active) return;
  ui.overlay('switch', false);
  paused = true; ui.overlay('pause', true); input.unlock();
}
// Switching creature or side: from the menu, or straight from the battle.
function openSwitch() {
  if (!game.active || !room || !game.g || !$('#lost').hidden) return;
  if (!ui.openSwitch(room, game)) return;
  paused = false; ui.overlay('pause', false);
  input.unlock();
  input.padPressed(); // buttons already down aren't presses in the menu
}
function closeSwitch() { ui.overlay('switch', false); if (!coarse) input.lock(); }
function switchGo() {
  const b = $('#btn-sw-go');
  if (b.disabled) return;
  net.send({ t: 'switch', team: ui.swap.team, sp: ui.swap.sp });
  closeSwitch();
}
click('#btn-p-switch', openSwitch);
click('#btn-sw-cancel', closeSwitch);
click('#btn-sw-go', switchGo);
input.onSwitch = () => { if (!ui.anyOverlay()) openSwitch(); };
function closePause() { paused = false; ui.overlay('pause', false); if (!coarse) input.lock(); }
input.onPause = () => { if (!paused && !ui.anyOverlay()) openPause(); };
input.onBoard = (on) => { const v = on === 'toggle' ? $('#board').hidden : on; ui.showBoard(v, game); };
click('#btn-resume', closePause);
click('#btn-p-leave', leaveRoom);
click('#btn-p-lobby', () => { net.send({ t: 'lobby' }); });
click('#btn-p-settings', () => openSettings());
click('#btn-p-howto', () => ui.overlay('howto', true));
click('#btn-howto', () => ui.overlay('howto', true));
click('#btn-howto-close', () => ui.overlay('howto', false));
click('#btn-settings', () => openSettings());
click('#btn-reconnect', () => { clearTimeout(retryT); retry = 0; ui.overlay('lost', false); const code = room && room.code; room = null; if (code) connect({ mode: 'join', code }); else ui.show('title'); });
click('#btn-lost-home', () => { ui.overlay('lost', false); leaveRoom(); });

// ---------- settings ----------
function openSettings() {
  for (const [id, k] of SENS) { $('#s-' + id).value = settings[k]; $('#o-' + id).textContent = settings[k].toFixed(2); }
  $$('#seg-assist button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.a === settings.assist)));
  $('#s-invert').checked = settings.invertY;
  $('#s-fov').value = settings.fov; $('#o-fov').textContent = settings.fov + '°';
  $('#s-vol').value = settings.vol; $('#o-vol').textContent = Math.round(settings.vol * 100) + '%';
  $('#s-music').value = settings.music; $('#o-music').textContent = Math.round(settings.music * 100) + '%';
  $$('#seg-quality button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.q === settings.quality)));
  $$('#seg-motion button').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.m === settings.motion)));
  ui.overlay('settings', true);
}
const saveSettings = () => store.set('settings', settings);
const SENS = [['sens-mouse', 'sensMouse'], ['sens-pad', 'sensPad'], ['sens-touch', 'sensTouch']];
for (const [id, k] of SENS) $('#s-' + id).addEventListener('input', (e) => { settings[k] = input.settings[k] = +e.target.value; $('#o-' + id).textContent = settings[k].toFixed(2); saveSettings(); });
$$('#seg-assist button').forEach((b) => b.addEventListener('click', () => {
  settings.assist = input.settings.assist = +b.dataset.a; saveSettings();
  $$('#seg-assist button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}));
$('#s-invert').addEventListener('change', (e) => { settings.invertY = e.target.checked; input.settings.invertY = settings.invertY; saveSettings(); });
$('#s-fov').addEventListener('input', (e) => { settings.fov = +e.target.value; game.fovBase = settings.fov; $('#o-fov').textContent = settings.fov + '°'; saveSettings(); });
$('#s-vol').addEventListener('input', (e) => { settings.vol = +e.target.value; setVolume(settings.vol); $('#o-vol').textContent = Math.round(settings.vol * 100) + '%'; saveSettings(); });
$('#s-music').addEventListener('input', (e) => { settings.music = +e.target.value; setMusicVolume(settings.music); $('#o-music').textContent = Math.round(settings.music * 100) + '%'; saveSettings(); });
$$('#seg-quality button').forEach((b) => b.addEventListener('click', () => {
  settings.quality = b.dataset.q; saveSettings();
  $$('#seg-quality button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  $('#q-note').hidden = false;
}));
$$('#seg-motion button').forEach((b) => b.addEventListener('click', () => {
  settings.motion = +b.dataset.m; game.motion = settings.motion; saveSettings();
  $$('#seg-motion button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}));
click('#btn-set-close', () => ui.overlay('settings', false));

// Keys on the two choosing screens, and B to open one in battle.
addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target?.tagName === 'INPUT') return;
  const muster = !$('#muster').hidden && !ui.anyOverlay(), sw = !$('#switch').hidden;
  if (!muster && !sw) { if (e.code === 'KeyB' && game.active && !ui.anyOverlay()) openSwitch(); return; }
  const back = muster ? musterBack : closeSwitch;
  if ((muster ? ui.muster : ui.swap).key(e.code)) e.preventDefault();
  else if (e.code === 'Escape' || (sw && e.code === 'KeyB')) { e.preventDefault(); play('ui'); back(); }
  else if (e.code === 'Enter' && !/-(back|cancel)$/.test(document.activeElement?.id || '')) { e.preventDefault(); $(muster ? '#btn-mu-go' : '#btn-sw-go').click(); }
});

// While knocked out, 1-5 picks what you come back as (the mouse is captured, so no clicking).
const ORDER = ['wolf', 'badger', 'hare', 'fox', 'mole', 'beaver'];
addEventListener('keydown', (e) => {
  if (!game.active || $('#dead').hidden || ui.anyOverlay()) return;
  const n = /^Digit([1-5])$/.exec(e.code);
  if (n) { net.send({ t: 'species', sp: ORDER[+n[1] - 1] }); play('ui'); }
  // Conquest: Q and E step through where to come back.
  if (game.mode === 'conquest' && (e.code === 'KeyQ' || e.code === 'KeyE')) ui.cycleSpawn(e.code === 'KeyE' ? 1 : -1, game.spawnAt ?? -1);
});
$('#clickplay').addEventListener('click', () => { initAudio(); input.lock(); });

// ---------- controller in menus ----------
function topLayer() {
  for (const id of ['lost', 'settings', 'howto', 'pause', 'switch', 'results']) if (!$('#' + id).hidden) return $('#' + id);
  if (game.active && !$('#dead').hidden) return $('#dead');
  if (!$('#muster').hidden) return $('#muster');
  if (!$('#lobby').hidden) return $('#lobby');
  if (!$('#title').hidden) return $('#title');
  return null;
}
function padMenus() {
  const pressed = input.padPressed();
  if (!pressed.length) return;
  const layer = topLayer();
  if (!layer) return;
  // Knocked out: LB and RB step through where to come back (like Q and E), and Y opens the switch screen (like B).
  if (layer.id === 'dead') {
    // (Kid Gloves: buttons mashed while knocked out change nothing. Menu still pauses.)
    if (settings.kid) return;
    for (const b of pressed) {
      if ((b === 4 || b === 5) && game.mode === 'conquest' && !$('#dead-spawn').hidden) ui.cycleSpawn(b === 5 ? 1 : -1, game.spawnAt ?? -1);
      if (b === 3) { openSwitch(); return; }
    }
  }
  const items = [...layer.querySelectorAll('button, input')].filter((el) => !el.disabled && el.offsetParent !== null && !el.closest('[hidden]'));
  if (!items.length) return;
  let i = items.indexOf(document.activeElement);
  for (const b of pressed) {
    // Left and right nudge a slider that has focus (up and down still move between items).
    const el = document.activeElement;
    if ((b === 14 || b === 15) && el && el.type === 'range' && items.includes(el)) {
      if (b === 14) el.stepDown(); else el.stepUp();
      el.dispatchEvent(new Event('input', { bubbles: true }));
      continue;
    }
    if (b === 12 || b === 14) { i = i <= 0 ? items.length - 1 : i - 1; items[i].focus(); }
    if (b === 13 || b === 15) { i = (i + 1) % items.length; items[i].focus(); }
    if (b === 0 && i >= 0) items[i].click();
    if (b === 1) {
      if (!$('#settings').hidden) ui.overlay('settings', false);
      else if (!$('#howto').hidden) ui.overlay('howto', false);
      else if (!$('#pause').hidden) closePause();
      else if (!$('#switch').hidden) closeSwitch();
      else if (!$('#muster').hidden) musterBack();
      else if (!$('#results').hidden) ui.overlay('results', false);
    }
  }
}

// ---------- main loop ----------
let last = performance.now(), swDrawn = 0;
const cast = new TitleCast(renderer);
renderer.setTimeOfDay(TITLE_TOD, true);
function frame(now) {
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now; // (a first frame can be stamped before the page was ready)
  ui.setInputMode(input.mode);
  if (game.active) {
    cast.close();
    if (input.mode === 'pad') {
      const meta = input.padMeta();
      if (meta.pause) { if (paused) closePause(); else openPause(); }
      // (D-pad up moves between the buttons on the knocked-out screen, so there Y switches instead: see padMenus.)
      if (meta.switch && !ui.anyOverlay() && $('#dead').hidden) openSwitch();
      if (meta.board !== boardHeld) { boardHeld = meta.board; ui.showBoard(boardHeld, game); }
    }
    input.paused = paused || ui.anyOverlay();
    $('#clickplay').hidden = !(input.mode === 'kbm' && !input.locked && !paused && !ui.anyOverlay());
    game.frame(dt);
    if (!$('#board').hidden && Math.random() < 0.05) ui.showBoard(true, game);
    if (!$('#switch').hidden && now - swDrawn > 400) { swDrawn = now; ui.drawSwitch(room, game); }
    if (paused || !$('#dead').hidden || ui.anyOverlay()) padMenus();
  } else {
    // Menus: the camp at sundown. (With the title card on the left of a wide screen, the view is nudged to its right.)
    const cam = renderer.camera;
    if ($('#results').hidden) cast.rest();
    cast.open(); cast.update(dt);
    cast.view(cam, !$('#results').hidden ? (innerWidth >= 1100 && innerHeight >= 600 ? 2 : 0) : $('#title').hidden ? 0 : innerHeight <= 520 && innerWidth >= 640 ? -1 : innerWidth >= 1100 ? 1 : 0);
    const fov = renderer.viewFov(60);
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    renderer.render(dt, false);
    padMenus();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
document.addEventListener('visibilitychange', () => { if (document.hidden && game.active && !paused) openPause(); });

// Every twenty seconds of play, tell the server how it's running (see `stat` there).
setInterval(() => { if (game.active) game.report(Math.max(0, ...(net.merge ? [...net.merge.lines.values()].map((L) => L.late) : [0]))); }, 20000);

// Hooks for automated testing.
window.__pw = { cast, game, renderer, input, ui, get world() { return world; }, net, get room() { return room; }, SPECIES, audio: { made, renderLive, initAudio, play, peak, SOUND_NAMES, startMusic, stopMusic, startAmbience, voice, setRush, setOccluder } };
