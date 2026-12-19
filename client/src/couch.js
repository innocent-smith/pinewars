// Couch play (couch.html): up to four players on one screen, a controller each. Every panel is the game itself in a
// frame (/?seat=N, set up by seat.js), so it plays just as it does alone. This page only:
// - seats a player when an unused controller presses A, and hands each panel its own controller;
// - lays the panels out: one fills the screen, two sit one above the other, three or four take quarters;
// - keeps everyone together: the lowest-numbered player leads (picks the battle on their title screen) and the others
//   follow them into their room;
// - gives the sound to the leader's panel only (four panels would play every noise four times).
import { listenForLayouts, mappedPad } from './n64.js';
listenForLayouts();
const $ = (s) => document.querySelector(s);
const seats = new Map(); // seat number -> { n, pad, cell, frame, tag, api, room, team, lead, leadNo, sound, tried, mates }
const wasA = new Map(); // controller index -> was A down at the last look
const GAP = 2; // px of ink between panels

const pads = () => (navigator.getGamepads ? [...navigator.getGamepads()] : []);
const padOf = (s) => { const p = s.pad == null ? null : pads()[s.pad]; return p && p.connected ? p : null; };

// What the panels call (they're on this site, so they can reach this page directly).
window.__couch = {
  pad(n, useLayout) { const s = seats.get(n), p = s && padOf(s); return p && useLayout ? mappedPad(p) : p; },
  report(n, r) { const s = seats.get(n); if (s) { s.room = r.room || null; s.team = s.room && (r.team === 0 || r.team === 1) ? r.team : null; } },
  leave(n) { setTimeout(() => drop(n), 0); },
};

function addSeat(pad) {
  let n = 1;
  while (seats.has(n)) n++;
  if (n > 4) return;
  const cell = document.createElement('div'), frame = document.createElement('iframe'), tag = document.createElement('span');
  cell.className = 'cell'; cell.dataset.seat = n;
  frame.src = `/?seat=${n}`; frame.title = `Player ${n}`; frame.tabIndex = -1;
  frame.allow = 'autoplay; gamepad; screen-wake-lock';
  tag.className = 'tag'; tag.textContent = `P${n}`;
  cell.append(frame, tag);
  $('#couch').append(cell);
  seats.set(n, { n, pad, cell, frame, tag, api: null, room: null, lead: null, leadNo: null, sound: null, tried: null });
  layout();
}

function drop(n) {
  const s = seats.get(n);
  if (!s) return;
  seats.delete(n);
  s.cell.remove();
  layout();
}

// Panels are only ever moved and resized, never taken out and put back: a frame moved in the page starts over.
function layout() {
  const list = [...seats.values()].sort((a, b) => a.n - b.n), k = list.length, W = innerWidth, H = innerHeight;
  $('#couch-start').hidden = k > 0;
  $('#couch').classList.toggle('solo', k === 1);
  const place = (el, x, y, w, h) => {
    const l = x ? GAP / 2 : 0, t = y ? GAP / 2 : 0, r = x + w < 1 ? GAP / 2 : 0, b = y + h < 1 ? GAP / 2 : 0;
    Object.assign(el.style, { left: x * W + l + 'px', top: y * H + t + 'px', width: w * W - l - r + 'px', height: h * H - t - b + 'px' });
  };
  // With three or four, each player keeps their own quarter (1 top left, 2 top right, 3 bottom left, 4 bottom right).
  const Q = [[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]];
  if (k === 1) place(list[0].cell, 0, 0, 1, 1);
  else if (k === 2) list.forEach((s, i) => place(s.cell, 0, i * 0.5, 1, 0.5));
  else list.forEach((s) => place(s.cell, ...Q[s.n - 1], 0.5, 0.5));
  // A quarter nobody has: who can sit there.
  let empty = $('#couch .cell.empty');
  const free = [1, 2, 3, 4].find((n) => !seats.has(n));
  if (k === 3) {
    if (!empty) { empty = document.createElement('div'); empty.className = 'cell empty'; $('#couch').append(empty); }
    empty.innerHTML = `<div class="card"><h3>Player ${free}?</h3><p>Press <span class="padglyph">A</span> to join</p></div>`;
    place(empty, ...Q[free - 1], 0.5, 0.5);
  } else if (empty) empty.remove();
  // One or two playing: a small sign, at the top or on the line between them.
  const sign = $('#couch-join');
  sign.hidden = !(k === 1 || k === 2);
  sign.classList.toggle('mid', k === 2);
}
addEventListener('resize', layout);

// Each look: an unused controller's A seats a player; then every panel is told what it needs to know.
function tick() {
  requestAnimationFrame(tick); // (first, so nothing going wrong below can stop the couch listening)
  for (const p of pads()) {
    if (!p || !p.connected) continue;
    const a = !!mappedPad(p).buttons[0]?.pressed, was = wasA.get(p.index);
    wasA.set(p.index, a);
    if (!a || was) continue;
    const all = [...seats.values()].sort((x, y) => x.n - y.n);
    if (all.some((s) => s.pad === p.index)) continue;
    // A player whose controller went away (a flat battery) takes the first one free to press A; otherwise it's a new player.
    const lost = all.find((s) => !padOf(s));
    if (lost) lost.pad = p.index;
    else if (seats.size < 4) addSeat(p.index);
  }
  sync();
}

function sync() {
  const list = [...seats.values()].sort((a, b) => a.n - b.n), lead = list[0];
  for (const s of list) {
    // (A panel that reloads, as it does for a new version of the game, comes back with a new self, at its title.)
    let api = null;
    try { api = s.frame.contentWindow && s.frame.contentWindow.__seat; } catch {}
    if (api !== s.api) { s.api = api; s.room = s.team = null; s.lead = s.leadNo = s.sound = s.tried = s.mates = null; }
    const has = !!padOf(s), label = has ? `P${s.n}` : `P${s.n} · press A on a controller`;
    if (s.tag.textContent !== label) { s.tag.textContent = label; s.tag.classList.toggle('lost', !has); }
    if (!api) continue;
    try { tell(s, api, lead); } catch (e) { console.error('couch: panel', s.n, e); }
  }
}
// Which panel leads, which one has the sound, and (for the rest) the leader's room.
function tell(s, api, lead) {
  const leads = s === lead;
  if (s.lead !== leads || s.leadNo !== lead.n) { s.lead = leads; s.leadNo = lead.n; api.lead(leads, lead.n); }
  if (s.sound !== leads) { s.sound = leads; api.sound(leads); }
  // Everyone else goes where the leader is, choosing their side first. (A try that didn't take, say the room was full,
  // is tried again now and then.)
  const code = lead.room, now = performance.now();
  if (leads) return;
  if (code && s.room !== code && (!s.tried || s.tried.code !== code || now - s.tried.at > 10000)) {
    s.tried = { code, at: now };
    api.join(code);
  }
  // The leader has no room now: anyone still choosing a side for the last one stops.
  if (!code && s.tried) { s.tried = null; api.join(null); }
  // While they choose: who on the couch is on which side there already.
  if (code) {
    const on = [[], []];
    for (const t of seats.values()) if (t !== s && t.room === code && t.team != null) on[t.team].push(t.n);
    on.forEach((a) => a.sort((x, y) => x - y));
    const k = JSON.stringify(on);
    if (s.mates !== k) { s.mates = k; if (api.mates) api.mates(on); }
  }
}
requestAnimationFrame(tick);

// The browser lets a page make sound only once someone has clicked or pressed a key on it (a controller doesn't count).
// Coming here from the game's own button counts; if it didn't, say so, and wake the sound at the first click or key.
try {
  const AC = window.AudioContext || window.webkitAudioContext, probe = AC && new AC();
  if (probe) { $('#couch-sound').hidden = probe.state === 'running'; probe.close(); }
} catch {}
const wake = () => {
  $('#couch-sound').hidden = true;
  for (const s of seats.values()) if (s.sound && s.api) s.api.sound(true);
};
addEventListener('pointerdown', wake);
addEventListener('keydown', (e) => {
  wake();
  if (e.code === 'Tab') e.preventDefault(); // (the panels take no keys)
  if (e.code === 'Escape' && !seats.size) location.href = '/';
});
layout();
