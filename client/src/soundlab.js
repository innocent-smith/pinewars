// The sound lab (soundlab.html): every sound in Pine Wars, by creature and by moment, played through the game's own mix
// (audio.js: distance, panning, walls, reverb, the limiter), so what you hear here is what you'd hear in a battle.
// Any sound can be swapped for a file of your own and compared, loudness-matched, in the moments that use it.
// Built only on request: `npm run lab`, then open /soundlab.html.
import {
  initAudio, makeSounds, made, play, voice, setVolume, setMusicVolume, loadTheme, startMusic, stopMusic, startAmbience, stopAmbience,
  setAmbienceMood, setRain, setRainCover, setWindGust, setRiver, setMuffle, setRush, setListener, setOccluder, peak, setOverride, takesOf, BEDS,
} from './audio.js';
import { SOUNDS } from './synth.js';
import { mono, peakOf, gainFor, scaled } from './lab-picks.js';
import { LEVEL } from './sound-levels.js';
import { SPECIES } from '../../shared/species.js';
import { renderPortraits } from './portraits.js';
import { ELEMENTS, SPECIES_LIST, stepsOf, animOf, nameOf } from './lab-moments.js';
import { Stage } from './lab-stage.js';
import { listen } from './lab-mic.js';

const $ = (s) => document.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v != null && v !== false) e.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}
const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k)) }; } catch { return d; } };
const state = load('pw-lab', { el: 'wolf', dist: 0, side: 0, wall: false, ko: false, woods: false, evening: false, rain: false, music: false, vol: 0.7, musicVol: 0.5, walker: 'wolf', gust: 0, roof: 0, river: 0, speed: 1, loop: true });
const notes = load('pw-lab-notes', {});
const save = () => { localStorage.setItem('pw-lab', JSON.stringify(state)); localStorage.setItem('pw-lab-notes', JSON.stringify(notes)); };

// What plays when, and how it looks, comes from lab-moments.js; the stage that plays it out, from lab-stage.js.
const spOf = (E) => (E.walker ? state.walker : E.sp);

// Every made sound, as synth.js lays them out; anything new lands in "Other" so nothing goes missing.
const SECTIONS = [
  ['Weapons through the air', ['swing', 'swingLight', 'heavySwing', 'pickSwing', 'dash', 'whiz']],
  ['Blows landing', ['hit', 'hitKnife', 'hitHeavy', 'hitPick', 'hitArrow', 'kickHit', 'hurt', 'guardUp', 'clang', 'tock', 'ting', 'guardBreak']],
  ['Blows on walls', ['knock', 'chop', 'knockHeavy', 'stoneHit', 'strawHit', 'crack', 'crumble', 'rustleBreak', 'collapse', 'groan', 'thunk', 'hammer', 'raised', 'ribbon', 'alarm']],
  ['Bows', ['twang', 'creak', 'arrowOut', 'nock']],
  ['Feet, falls and bodies', ['step', 'stepGrass', 'stepWood', 'stepWet', 'jingle', 'land', 'jump', 'boing', 'thump', 'drag', 'knockout', 'charge', 'heartbeat']],
  ['Fire and powder', ['boom', 'fuse', 'smoke', 'crackle']],
  ['The woods', [...BEDS, 'flap', 'pineCreak', 'flutter', 'robin', 'chickadee', 'finch', 'woodpecker', 'caw', 'owl', 'cricket', 'frog']],
  ['Battle signals', ['drum', 'countTick', 'horn', 'contested', 'fanfare', 'cheer', 'lose', 'takedown', 'ready', 'join', 'spawn', 'gotUp', 'capTick', 'ui', 'hitmark', 'headshot']],
  ['Music', ['lute', 'flute']],
  ['Voices', ['howl', ...['wolf', 'badger', 'hare', 'fox', 'mole'].flatMap((sp) => ['attack', 'hurt', 'die', 'cry'].map((k) => `${sp}.${k}`))]],
];
{ const listed = new Set(SECTIONS.flatMap(([, l]) => l)), rest = Object.keys(SOUNDS).filter((n) => !listed.has(n)); if (rest.length) SECTIONS.push(['Other', rest]); }
for (const [, l] of SECTIONS) for (let i = l.length - 1; i >= 0; i--) if (!SOUNDS[l[i]]) l.splice(i, 1);
// The creatures' voices, by species, for the Voices page; each can be recorded into from the microphone.
const voicesOf = (sp) => [...['attack', 'hurt', 'die', 'cry'].map((k) => `${sp}.${k}`), ...(sp === 'wolf' ? ['howl'] : [])].filter((n) => SOUNDS[n]);
const VOICES = new Set(SPECIES_LIST.flatMap(voicesOf));

// Where each sound turns up, for the "used in" links.
const USED = new Map();
for (const E of ELEMENTS) for (const c of E.cues || []) for (const n of new Set(stepsOf(c, spOf(E)).map(nameOf).filter(Boolean))) {
  if (!USED.has(n)) USED.set(n, []);
  USED.get(n).push({ E, c });
}
const soundsOf = (E) => [...new Set((E.cues || []).flatMap((c) => stepsOf(c, spOf(E)).map(nameOf)).filter((n) => n && SOUNDS[n]))];

// ---------- listening ----------
let started = false;
function start() {
  if (started) return;
  started = true;
  initAudio();
  setListener(0, 1, 0, 0);
  applyAll();
  meter();
}
function applyAll() {
  if (!started) return;
  setVolume(state.vol); setMusicVolume(state.musicVol);
  state.woods ? startAmbience() : stopAmbience();
  setAmbienceMood(state.evening ? 1 : 0);
  setRiver(state.woods ? state.river : 0);
  setRain(state.rain); setRainCover(state.roof);
  state.music ? startMusic() : stopMusic();
  setMuffle(state.ko);
  setOccluder(state.wall ? () => 1 : null);
}
document.addEventListener('pointerdown', start, { capture: true });
document.addEventListener('keydown', start, { capture: true });

// The listener stands at the origin looking down -z; a sound out to the right is +x.
const where = () => { if (!state.dist) return null; const a = state.side * 0.9; return [Math.sin(a) * state.dist, 1, -Math.cos(a) * state.dist]; };
// The beds (wind, rain, river, evening) aren't played like the others: they run under everything while their switch is on.
const BED_ON = { wind: ['woods'], river: ['woods'], rain: ['rain'], evening: ['woods', 'evening'] };
function bedOn(name) {
  const off = BED_ON[name].filter((k) => !state[k]);
  for (const k of off) state[k] = true;
  if (name === 'river' && state.river < 0.2) { state.river = 0.8; rangeEls.river?.sync(); }
  if (off.length || name === 'river') { save(); applyAll(); syncChecks(); }
}
function trigger(name, g = 1, r = null) {
  if (BEDS.includes(name)) { bedOn(name); return; }
  const pos = where();
  if (name.includes('.')) { const [sp, k] = name.split('.'); voice(sp, k, pos, Math.random(), g); } else play(name, pos, g, r);
}
let last = null; // what Space plays again
// One step of a moment: a sound or a voice (its card flashes and its name shows on the stage), or the rush of air.
function fire(st) {
  if (st.rush != null) { setRush(st.rush); return; }
  const n = nameOf(st); if (!n) return;
  trigger(n, st.g, typeof st.r === 'function' ? st.r() : st.r);
  cards.get(n)?.flash();
  bar?.fired(st);
}
let timers = [];
function quiet() { timers.forEach(clearTimeout); timers = []; stage?.pause(); setRush(0); bar?.sync(); }
function playCue(c, btn) {
  start();
  if (btn) { btn.classList.add('go'); clearTimeout(btn._t); btn._t = setTimeout(() => btn.classList.remove('go'), 220); }
  const E = current(), sp = spOf(E);
  if (bar && animOf(c, sp)) { last = () => { stage.toggle(); bar.sync(); }; bar.pick(c); stage.restart(); stage.play(); bar.sync(); return; }
  quiet(); last = () => playCue(c, btn);
  for (const st of stepsOf(c, sp)) if (!st.fx) timers.push(setTimeout(() => fire(st), st.at * 1000));
}
// A take is the game's (k: its number) or one of yours ('y0', 'y1', ...).
const isYours = (k) => typeof k === 'string' && k[0] === 'y';
const yourBuf = (c, k) => c?.bufs?.[+k.slice(1) || 0] || c?.bufs?.[0];
// One take of a sound, by standing it in for the sound for a moment.
function playTake(name, k) {
  start();
  const c = cands.get(name), buf = isYours(k) ? yourBuf(c, k) : takesOf(name)[k];
  if (!buf) return null;
  if (BEDS.includes(name)) { bedOn(name); setOverride(name, isYours(k) ? [buf] : null); return null; }
  quiet();
  setOverride(name, [buf]);
  try { trigger(name); } finally { setOverride(name, c?.on ? c.bufs : null); }
  return buf;
}

// ---------- your own files, loudness-matched ----------
// Yours can be several files: the variants of one sound, which the game then picks between as it does its own takes.
// And it can come in options (a few directions for one sound, to choose between): one is in use at a time.
const cands = new Map(); // name -> { name, options: [{ label, files: [{ file, bytes }] }], opt, files, file (a label), trim, match, on, raws, bufs, pending }
const decoder = new OfflineAudioContext(1, 1, 44100);
const db = new Promise((res, rej) => { const r = indexedDB.open('pw-soundlab', 1); r.onupgradeneeded = () => r.result.createObjectStore('cands', { keyPath: 'name' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idb = async (mode, f) => { const d = await db; return new Promise((res, rej) => { const t = d.transaction('cands', mode), q = f(t.objectStore('cands')); t.oncomplete = () => res(q.result); t.onerror = () => rej(t.error); }); };
const record = (c) => ({ name: c.name, options: c.options, opt: c.opt, trim: c.trim, match: c.match, on: c.on });
const isAudio = (f) => /^audio\/|\.(wav|mp3|ogg|oga|flac|m4a|aac|webm|aiff?)$/i.test(f.type || f.name) || /\.(wav|mp3|ogg|oga|flac|m4a|aac|webm|aiff?)$/i.test(f.name);
const labelOf = (files) => (files.length === 1 ? files[0].file : `${files[0].file.replace(/[_\-\s.]?\d*\.\w+$/, '')} (${files.length})`);
const readFiles = (list) => Promise.all(list.map(async (f) => ({ file: f.name, bytes: await f.arrayBuffer() })));

// opts: [{ label, files: File[] }], one per option ('' for a sound that has just the one).
async function addCandidate(name, opts, { pick = true } = {}) {
  if (!Array.isArray(opts)) opts = [{ label: '', files: [...(opts || [])] }]; // a drop or a file picker: one option
  opts = opts.map((o) => ({ label: o.label, files: o.files.filter(isAudio) })).filter((o) => o.files.length);
  if (!opts.length) return false;
  const c = { name, options: await Promise.all(opts.map(async (o) => ({ label: o.label, files: await readFiles(o.files) }))), opt: 0, trim: 0, match: true, on: true };
  // The sound's other options stay (your recordings, other folders): a new one takes the place of one of the same name,
  // and the first new one is the one you hear.
  const old = cands.get(name)?.options || [], fresh = new Set(c.options.map((o) => o.label));
  c.options = [...old.map((o) => (fresh.has(o.label) ? c.options.find((n) => n.label === o.label) : o)), ...c.options.filter((n) => !old.some((o) => o.label === n.label))];
  c.opt = c.options.findIndex((o) => fresh.has(o.label));
  try { await openCandidate(c); } catch { alert(`Couldn't read ${opts.flatMap((o) => o.files.map((f) => f.name)).join(', ')} as audio.`); return false; }
  idb('readwrite', (st) => st.put(record(c))).catch(() => {});
  if (pick) cards.get(name)?.pick('y0'); else cards.get(name)?.update(true);
  return true;
}
async function openCandidate(c) {
  if (!c.options) c.options = [{ label: '', files: c.files || [{ file: c.file, bytes: c.bytes }] }]; // saved before options (or before variants)
  delete c.bytes;
  c.opt = Math.min(c.opt || 0, c.options.length - 1);
  c.files = c.options[c.opt].files;
  c.file = labelOf(c.files);
  c.raws = await Promise.all(c.files.map((f) => decoder.decodeAudioData(f.bytes.slice(0))));
  cands.set(c.name, c); shape(c.name);
}
async function setOption(name, i) {
  const c = cands.get(name); if (!c || i === c.opt) return;
  c.opt = i; await openCandidate(c);
  idb('readwrite', (st) => st.put(record(c))).catch(() => {});
}
// Scale yours to sound as loud as the game's own takes (so the louder one doesn't win by being louder), then the trim.
// One gain for all of your variants, so the differences between them stay as they were made.
function shape(name) {
  const c = cands.get(name); if (!c) return;
  const own = takesOf(name).filter(Boolean), bed = BEDS.includes(name);
  c.pending = c.match && !bed && !own.length;
  c.n = own.length; // (matched again as more of the game's takes are made: see poll)
  c.bufs = scaled(c.raws, gainFor(c.raws, own, c.match, c.trim, bed));
  setOverride(name, c.on ? c.bufs : null);
}
// A whole folder at once (a render from a sound tool): each file goes to the sound its name names, and files that
// differ only by a number at the end are variants of one sound. step_grass_3.wav, stepGrass-3.wav, STEPGRASS 3.wav all
// land on stepGrass. A name that starts with a sound's name and goes on is an option of that sound: jingle_keys_02.wav
// and jingle_rings_02.wav are the options "keys" and "rings" of jingle.
const keyOf = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const byKey = new Map(Object.keys(SOUNDS).map((n) => [keyOf(n), n]));
const byLength = [...byKey.keys()].sort((a, b) => b.length - a.length);
function soundOf(base) {
  const k = keyOf(base);
  if (byKey.has(k)) return { name: byKey.get(k), label: '' };
  const pre = byLength.find((p) => k.startsWith(p));
  if (!pre) return null;
  let i = 0, seen = 0; // walk past the sound's name in the file's own spelling, to keep the rest as it was written
  while (i < base.length && seen < pre.length) { if (/[a-z0-9]/i.test(base[i])) seen++; i++; }
  return { name: byKey.get(pre), label: base.slice(i).replace(/^[_\-\s.]+/, '') };
}
async function loadFolder(list) {
  const groups = new Map(), missed = new Set();
  const audio = [...list].filter(isAudio);
  // A render may hold the same sound in more than one format: keep one format per sound, WAV first.
  const rank = (f) => ['wav', 'flac', 'ogg', 'mp3'].indexOf(f.name.split('.').pop().toLowerCase()) >>> 0;
  for (const f of audio.sort((a, b) => rank(a) - rank(b))) {
    const stem = f.name.replace(/\.\w+$/, ''), m = stem.match(/^(.*?)[_\-\s.]?(\d{1,2})$/);
    const whole = soundOf(stem), at = m && soundOf(m[1]);
    const hit = whole && !whole.label ? whole : at || whole, n = hit === at && m ? +m[2] : 0;
    if (!hit) { missed.add(stem.replace(/[_\-\s.]?\d{1,2}$/, '')); continue; }
    const g = groups.get(hit.name) || new Map(), o = g.get(hit.label) || { ext: f.name.split('.').pop().toLowerCase(), files: [] };
    if (o.files.length && f.name.split('.').pop().toLowerCase() !== o.ext) continue;
    o.files.push({ f, n }); g.set(hit.label, o); groups.set(hit.name, g);
  }
  const done = [];
  for (const [name, g] of groups) {
    const opts = [...g].sort(([a], [b]) => a.localeCompare(b)).map(([label, o]) => ({ label, files: o.files.sort((a, b) => a.n - b.n).map((x) => x.f) }));
    if (await addCandidate(name, opts, { pick: false })) done.push(name);
  }
  return { done, missed: [...missed] };
}
function dropCandidate(name) {
  cands.delete(name); setOverride(name, null);
  idb('readwrite', (st) => st.delete(name)).catch(() => {});
}
// Just the option in view, when there are others.
async function dropOption(name) {
  const c = cands.get(name); if (!c) return;
  if (c.options.length < 2) { dropCandidate(name); return; }
  c.options.splice(c.opt, 1); c.opt = 0;
  await openCandidate(c); idb('readwrite', (st) => st.put(record(c))).catch(() => {});
}

// ---------- your own recordings ----------
// A call recorded on a card becomes a take of that sound's option "mine". The lab's server (npm run lab) also writes
// it into sfx/mine/ as wolf_attack_mine_01.wav and so on, numbered after what's there, to be measured beside the synth.
const MINE = 'mine';
const snake = (n) => n.replace(/\./g, '_').replace(/[A-Z]/g, (ch) => '_' + ch.toLowerCase());
const LAB = { 'x-pw-lab': '1' };
async function addRecording(name, data, sr) {
  const blob = wavData(data, sr);
  let file = null;
  try { const r = await fetch(`/lab/mine/${snake(name)}`, { method: 'POST', headers: LAB, body: blob }); if (r.ok) file = (await r.json()).file; } catch {}
  const c = cands.get(name) || { name, options: [], opt: 0, trim: 0, match: true, on: true };
  let i = c.options.findIndex((o) => o.label === MINE);
  if (i < 0) i = c.options.push({ label: MINE, files: [] }) - 1;
  const fs = c.options[i].files, n = 1 + Math.max(0, ...fs.map((f) => +(/_(\d+)\.wav$/.exec(f.file)?.[1] || 0)));
  fs.push({ file: file || `${snake(name)}_mine_${String(n).padStart(2, '0')}.wav`, bytes: await blob.arrayBuffer(), here: !file });
  c.opt = i;
  await openCandidate(c);
  idb('readwrite', (st) => st.put(record(c))).catch(() => {});
  return { file: fs.at(-1).file, saved: !!file, k: fs.length - 1 };
}
// Deleting one takes it out of sfx/mine/ too (into sfx/mine/.deleted/, in case).
async function dropRecording(name, k) {
  const c = cands.get(name), o = c?.options[c.opt];
  if (!o || o.label !== MINE || !o.files[k]) return;
  const [f] = o.files.splice(k, 1);
  if (!f.here) fetch(`/lab/mine/${f.file}`, { method: 'DELETE', headers: LAB }).catch(() => {});
  if (!o.files.length) {
    c.options.splice(c.opt, 1); c.opt = 0;
    if (!c.options.length) { dropCandidate(name); return; }
  }
  await openCandidate(c); idb('readwrite', (st) => st.put(record(c))).catch(() => {});
}
let mic = null, recCard = null; // the recording under way ({ card, stop, cancel }), and the card recorded on last (R records there again)
idb('readonly', (st) => st.getAll()).then((all) => Promise.all((all || []).filter((c) => SOUNDS[c.name]).map((c) => openCandidate(c).catch(() => {})))).then(() => { for (const c of cards.values()) c.update(true); }).catch(() => {});

// ---------- the page ----------
const cards = new Map();
const nav = $('#nav'), main = $('#main');
let portraits = {};
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const wantTakes = (n) => Math.min(SOUNDS[n][0], matchMedia('(pointer: coarse)').matches ? 2 : 6);
const db20 = (x) => `${x >= 1 ? '+' : '−'}${Math.abs(20 * Math.log10(x)).toFixed(0)} dB`;

function buildNav() {
  nav.replaceChildren(...ELEMENTS.map((E) => E.gap ? h('li', { class: 'gap' }) : h('li', {}, h('a', { href: `#${E.id}`, 'data-id': E.id },
    E.sp ? h('img', { alt: '', src: portraits[E.sp] || BLANK }) : null, E.name, E.id === 'all' ? h('span', { style: 'margin-left:auto;opacity:.6;font-weight:500' }, Object.keys(SOUNDS).length) : null))));
  for (const a of nav.querySelectorAll('a')) a.classList.toggle('on', a.dataset.id === state.el);
}

function seg(options, get, set) {
  const el = h('div', { class: 'seg', role: 'group' });
  const draw = () => { for (const b of el.children) b.setAttribute('aria-pressed', String(b.dataset.v === String(get()))); };
  for (const [val, label] of options) el.append(h('button', { 'data-v': String(val), onclick: () => { set(val); draw(); save(); } }, label));
  draw(); el.draw = draw; return el;
}
const checks = [];
function check(label, key, after) {
  const i = h('input', { type: 'checkbox' });
  const el = h('label', { class: 'chk' }, i, label);
  el.sync = () => { i.checked = !!state[key]; };
  i.onchange = () => { state[key] = i.checked; save(); start(); applyAll(); after?.(); };
  el.sync(); checks.push(el); return el;
}
const syncChecks = () => checks.forEach((c) => c.sync());
function buildListen() {
  const wall = check('Behind a wall', 'wall');
  const drawWall = () => wall.classList.toggle('off', !state.dist);
  $('#listen').replaceChildren(
    h('h3', {}, 'Where it plays'),
    seg([[0, 'On you'], [3, '3 m'], [12, '12 m'], [30, '30 m']], () => state.dist, (x) => { state.dist = x; drawWall(); }),
    seg([[-1, 'Left'], [0, 'Ahead'], [1, 'Right']], () => state.side, (x) => { state.side = x; }),
    wall,
    check('Knocked out (muffled)', 'ko'),
    h('h3', {}, 'Backdrop'),
    check('Wind and birds', 'woods'),
    check('Evening', 'evening'),
    check('Rain', 'rain'),
    check('Title music', 'music'),
  );
  drawWall();
}
const rangeEls = {};
function range(label, min, max, step, key, set) {
  const i = h('input', { type: 'range', min, max, step, value: state[key] });
  i.oninput = () => { state[key] = +i.value; start(); set(+i.value); save(); };
  i.sync = () => { i.value = state[key]; };
  rangeEls[key] = i;
  return h('label', {}, label, i);
}

// ---------- the stage: a moment played out by the game's own creatures, round and round, each sound on its frame ----------
let stage = null, bar = null;
const PLAY = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 2.5v11l9.5-5.5z" fill="currentColor"/></svg>';
const PAUSE = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="3" y="2.5" width="3.6" height="11" rx="1" fill="currentColor"/><rect x="9.4" y="2.5" width="3.6" height="11" rx="1" fill="currentColor"/></svg>';
const current = () => ELEMENTS.find((e) => e.id === state.el) || ELEMENTS[0];
function stagePanel() {
  if (bar) return bar.el;
  const log = h('div', { class: 'st-log' }), name = h('b', { class: 'st-name' }), view = h('div', { class: 'stage-view' }, log, name);
  stage = new Stage(view);
  if (stage.broken) { stage = null; return null; }
  stage.speed = state.speed; stage.loop = state.loop;
  const playB = h('button', { class: 'st-play' }), time = h('span', { class: 'st-time' });
  const head = h('i', { class: 'st-head' }), rest = h('i', { class: 'st-rest' }), track = h('div', { class: 'st-track' }, rest, head);
  const speed = seg([[1, '1×'], [0.5, '½×'], [0.25, '¼×']], () => state.speed, (x) => { state.speed = x; stage.speed = x; });
  const loopI = h('input', { type: 'checkbox' }); loopI.checked = state.loop;
  loopI.onchange = () => { state.loop = loopI.checked; stage.loop = loopI.checked; save(); };
  const el = h('section', { class: 'stage' }, view, h('div', { class: 'stage-bar' }, playB, track, time, speed, h('label', { class: 'chk' }, loopI, 'Loop')));
  let cur = null, marks = [];
  const toggle = () => { stage.toggle(); B.sync(); };
  playB.onclick = () => { start(); if (cur) { toggle(); last = toggle; } };
  // Click the track to move the playhead; click a mark to hear that sound alone.
  track.addEventListener('pointerdown', (e) => { if (e.target.closest('.st-mark')) return; const r = track.getBoundingClientRect(); stage.seek(((e.clientX - r.left) / r.width) * stage.period); });
  const B = {
    el,
    get cur() { return cur; },
    pick(c) {
      const sp = spOf(current()), anim = animOf(c, sp), steps = stepsOf(c, sp);
      cur = c; name.textContent = c.name;
      for (const x of document.querySelectorAll('.cue.sel')) x.classList.remove('sel');
      c.btn?.classList.add('sel');
      stage.set(anim, steps, sp);
      const P = stage.period;
      rest.style.left = `${(anim.len / P) * 100}%`;
      for (const m of marks) m.remove();
      marks = steps.filter(nameOf).map((st) => {
        const n = nameOf(st), m = h('button', { class: `st-mark${st.v ? ' voice' : ''}`, style: `left:${(st.at / P) * 100}%`, title: `${n}, ${st.at.toFixed(2)} s`, onclick: () => { start(); fire(st); } });
        m.st = st; track.append(m); return m;
      });
      B.sync();
    },
    fired(st) {
      const m = marks.find((x) => x.st === st);
      if (m) { m.classList.remove('hit'); void m.offsetWidth; m.classList.add('hit'); }
      if (!stage.playing) return;
      const chip = h('span', {}, nameOf(st)); log.append(chip); setTimeout(() => chip.remove(), 1000);
      while (log.children.length > 5) log.firstChild.remove();
    },
    sync() { playB.innerHTML = stage.playing ? PAUSE : PLAY; playB.title = stage.playing ? 'Pause' : 'Play'; },
  };
  stage.onStep = fire;
  stage.onTime = (u, P) => { head.style.left = `${(u / P) * 100}%`; time.textContent = `${u.toFixed(2)} s`; };
  stage.onEnd = () => B.sync();
  bar = B;
  window.lab = { stage, cands, takesOf }; // (for poking at it from the console)
  return el;
}

function show(id) {
  const E = ELEMENTS.find((e) => e.id === id) || ELEMENTS[0];
  state.el = E.id; save();
  quiet();
  for (const a of nav.querySelectorAll('a')) a.classList.toggle('on', a.dataset.id === E.id);
  cards.clear();
  const page = [h('header', { class: 'el-head' }, E.sp ? h('img', { alt: '', src: portraits[E.sp] || BLANK }) : null, h('div', {}, h('h2', {}, E.name), E.meta ? h('p', {}, E.meta) : null))];
  if (E.walker) page.push(h('div', { class: 'ctl-row' }, h('label', {}, 'Who', seg(['wolf', 'badger', 'hare', 'fox', 'mole'].map((sp) => [sp, SPECIES[sp].name]), () => state.walker, (x) => { state.walker = x; const was = stage?.playing; show(E.id); if (was && bar?.cur) { stage.play(); bar.sync(); } }))));
  if (E.woods) page.push(h('div', { class: 'ctl-row' },
    range('Gust', 0, 1.3, 0.05, 'gust', (x) => { if (!state.woods) { state.woods = true; applyAll(); syncChecks(); } setWindGust(x); }),
    range('Roof over the rain', 0, 1, 0.05, 'roof', (x) => { if (!state.rain) { state.rain = true; applyAll(); syncChecks(); } setRainCover(x); }),
    range('Near the river', 0, 1, 0.05, 'river', (x) => { if (!state.woods) { state.woods = true; applyAll(); syncChecks(); } setRiver(x); })));
  if (E.music) page.push(h('div', { class: 'ctl-row' }, range('Music volume', 0, 1, 0.01, 'musicVol', (x) => { if (!state.music) { state.music = true; applyAll(); syncChecks(); } setMusicVolume(x); })));
  const staged = E.cues?.some((c) => animOf(c, spOf(E))) && stagePanel();
  if (staged) page.push(staged);
  if (E.voices) for (const sp of SPECIES_LIST) page.push(h('header', { class: 'sp-head' }, h('img', { alt: '', src: portraits[sp] || BLANK, 'data-sp': sp }), h('h3', {}, SPECIES[sp].name)), h('div', { class: 'snds' }, voicesOf(sp).map(soundCard)));
  else if (E.cues) {
    page.push(h('h3', { class: 'sec' }, 'Moments'), h('div', { class: 'cues' }, E.cues.map((c, i) => {
      const b = h('button', { class: 'cue', title: animOf(c, spOf(E)) ? 'Play on the stage (Space pauses)' : 'Play (Space plays it again)' }, i < 10 ? h('kbd', {}, (i + 1) % 10) : null, h('b', {}, c.name), c.when ? h('small', {}, c.when) : null,
        h('span', { class: 'chain' }, [...new Set(stepsOf(c, spOf(E)).map(nameOf).filter(Boolean))].join(' · ')));
      b.onclick = () => playCue(c, b);
      c.btn = b;
      return b;
    })));
    page.push(h('h3', { class: 'sec' }, 'Sounds'), h('div', { class: 'snds' }, soundsOf(E).map(soundCard)));
  } else for (const [title, list] of SECTIONS) page.push(h('h3', { class: 'sec' }, title), h('div', { class: 'snds' }, list.map(soundCard)));
  main.replaceChildren(...page);
  main.scrollTop = 0;
  // On the stage: the moment it was showing, if it's on this page, else the first; stopped on its first sound.
  if (staged) {
    const sp = spOf(E), c = E.cues.includes(bar.cur) && animOf(bar.cur, sp) ? bar.cur : E.cues.find((x) => animOf(x, sp));
    bar.pick(c); const first = stepsOf(c, sp).find(nameOf); if (first) stage.seek(first.at);
  }
  requestAnimationFrame(() => { for (const c of cards.values()) c.update(true); });
}

// A voice card's Record row: listen, record one call, keep it as a take of "mine" (and in sfx/mine/), play it back.
function recRow(card) {
  const name = card.name;
  const btn = h('button', { class: 'rec-b', title: 'Record one call from your microphone. It starts when you do and stops when you go quiet (Space stops it, Esc cancels, R records again).' }, 'Record');
  const lvl = h('i', { class: 'lvl', hidden: true }, h('b'));
  const say = h('span', { class: 'rec-s' });
  const del = h('button', { class: 'rec-del', hidden: true, onclick: async () => { await dropRecording(name, +String(card.sel).slice(1) || 0); card.sel = cands.has(name) ? 'y0' : 0; say.textContent = ''; card.drawTakes(); card.redraw(); } }, 'Delete this take');
  const row = h('div', { class: 'rec' }, btn, lvl, say, del);
  const idle = () => { btn.textContent = 'Record'; btn.classList.remove('on'); lvl.hidden = true; };
  btn.onclick = () => (mic?.card === card ? mic.stop() : card.record());
  card.record = () => {
    start(); quiet(); mic?.cancel();
    recCard = card;
    btn.textContent = 'Stop'; btn.classList.add('on'); lvl.hidden = false; say.textContent = 'Opening the microphone…'; say.title = '';
    const m = listen({
      onState: (st, secs) => { say.textContent = st === 'wait' ? 'Listening…' : `Recording ${secs.toFixed(1)} s`; },
      onLevel: (r) => { lvl.firstChild.style.width = `${Math.max(0, Math.min(100, (20 * Math.log10(r + 1e-9) + 60) / 0.6))}%`; },
    });
    const me = { card, stop: m.stop, cancel: m.cancel };
    mic = me;
    m.done.then(async (got) => {
      if (mic === me) mic = null;
      idle();
      if (!got) { say.textContent = m.why; return; }
      const { file, saved, k } = await addRecording(name, got.data, got.sr);
      card.drawTakes(); card.pick(`y${k}`);
      say.textContent = saved ? `Saved ${file}` : 'Kept in this browser only: start the lab with npm run lab to save to sfx/mine';
      say.title = saved ? `sfx/mine/${file}` : '';
    }).catch((e) => {
      if (mic === me) mic = null;
      idle();
      say.textContent = e?.name === 'NotAllowedError' ? 'This page isn’t allowed the microphone' : e?.name === 'NotFoundError' ? 'No microphone found' : `Couldn’t record: ${e?.message || e}`;
    });
  };
  row.sync = () => { const c = cands.get(name); del.hidden = !(c && c.options[c.opt]?.label === MINE && isYours(card.sel)); };
  return row;
}

// One sound: its takes (and yours), the waveform, where it's used, and what you think of it.
function soundCard(name) {
  const card = { name, sel: 0, count: -1 };
  const el = h('article', { class: 'snd', id: `s-${name}` });
  card.el = el;
  const canvas = h('canvas');
  const meta = h('span', { class: 'meta' });
  const takes = h('div', { class: 'row' });
  const cand = h('div');
  const rec = VOICES.has(name) ? recRow(card) : null;
  const used = USED.get(name) || [];
  const note = notes[name] || {};
  const setNote = (patch) => { Object.assign(note, patch); if (!note.v && !note.t) delete notes[name]; else notes[name] = note; save(); drawVerdict(); countNotes(); };
  const ok = h('button', { class: 'ok', onclick: () => setNote({ v: note.v === 'ok' ? null : 'ok' }) }, 'Sounds right');
  const fix = h('button', { class: 'fix', onclick: () => setNote({ v: note.v === 'fix' ? null : 'fix' }) }, 'Needs work');
  const text = h('input', { placeholder: 'Note', value: note.t || '', oninput: (e) => setNote({ t: e.target.value.trim() }) });
  const drawVerdict = () => { ok.setAttribute('aria-pressed', String(note.v === 'ok')); fix.setAttribute('aria-pressed', String(note.v === 'fix')); el.classList.toggle('ok', note.v === 'ok'); el.classList.toggle('fix', note.v === 'fix'); };
  drawVerdict();
  el.append(...[ // (DOM append writes a null out as the word)
    h('div', { class: 'hd' }, h('h3', {}, name), meta),
    canvas, takes, cand, rec,
    used.length ? h('div', { class: 'used' }, 'In', used.map(({ E, c }, i) => h('a', { href: `#${E.id}`, onclick: (e) => { if (E.id === state.el) { e.preventDefault(); c.btn?.scrollIntoView({ block: 'center', behavior: 'smooth' }); } } }, `${E.id === state.el ? '' : E.name + ': '}${c.name}${i < used.length - 1 ? ',' : ''}`))) : null,
    h('div', { class: 'verdict' }, ok, fix, text),
  ].filter(Boolean));

  // Drop a file on the card to try it in this sound's place.
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); start(); addCandidate(name, e.dataTransfer.files); });

  let peaks = null, peakBuf = null, peakW = 0, playing = null;
  const shown = () => (isYours(card.sel) ? yourBuf(cands.get(name), card.sel) : takesOf(name)[card.sel]) || takesOf(name).find(Boolean);
  function draw() {
    const W = canvas.clientWidth, H = canvas.clientHeight, dpr = devicePixelRatio || 1;
    if (!W) return;
    if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const buf = shown();
    if (!buf) { g.fillStyle = '#5b4433'; g.font = '13px "Alegreya Sans", sans-serif'; g.fillText('Making…', 10, H / 2 + 4); return; }
    if (buf !== peakBuf || W !== peakW) {
      const d = mono(buf), n = d.length, m = peakOf(d) || 1; peaks = new Float32Array(W * 2);
      for (let x = 0; x < W; x++) { let lo = 0, hi = 0; for (let i = Math.floor((x * n) / W), e = Math.max(i + 1, Math.floor(((x + 1) * n) / W)); i < e; i++) { const s0 = d[i] / m; if (s0 < lo) lo = s0; if (s0 > hi) hi = s0; } peaks[x * 2] = lo; peaks[x * 2 + 1] = hi; }
      peakBuf = buf; peakW = W;
    }
    const mid = H / 2, at = playing ? (performance.now() - playing.t0) / playing.ms : -1;
    for (let x = 0; x < W; x++) {
      g.fillStyle = isYours(card.sel) ? (at >= 0 && x / W < at ? '#254a6e' : '#3d6d9b') : at >= 0 && x / W < at ? '#2a1d15' : '#7a6150';
      g.fillRect(x, mid - peaks[x * 2 + 1] * mid * 0.92, 1, Math.max(1, (peaks[x * 2 + 1] - peaks[x * 2]) * mid * 0.92));
    }
    if (at >= 0 && at <= 1) { g.fillStyle = '#c0502c'; g.fillRect(Math.round(at * W), 0, 2, H); }
    meta.textContent = BEDS.includes(name) ? `${buf.duration.toFixed(1)} s · ${isYours(card.sel) ? 'loops under play' : 'a sample of the game’s own'}` : `${buf.duration.toFixed(2)} s · plays at ${db20(LEVEL[name] ?? 0.5)}`;
  }
  function animate() { draw(); if (playing && performance.now() - playing.t0 < playing.ms) requestAnimationFrame(animate); else { playing = null; draw(); } }
  card.pick = (k, sound = true) => {
    card.sel = k; drawTakes();
    const buf = sound ? playTake(name, k) : shown();
    if (sound) last = () => card.pick(k);
    if (sound && buf) { playing = { t0: performance.now(), ms: (buf.duration * 1000) }; animate(); } else draw();
  };
  function drawTakes() {
    const list = takesOf(name), c = cands.get(name);
    const bs = [];
    for (let k = 0; k < wantTakes(name); k++) bs.push(h('button', { class: 'tk', 'aria-pressed': String(card.sel === k), disabled: !list[k], title: `Take ${k + 1}`, onclick: () => card.pick(k) }, k + 1));
    if (c) c.bufs.forEach((_, i) => bs.push(h('button', { class: 'tk yours', 'aria-pressed': String(card.sel === `y${i}` || (i === 0 && card.sel === 'y')), title: c.files[i]?.file, onclick: () => card.pick(`y${i}`) }, c.bufs.length > 1 ? `Y${i + 1}` : 'Yours')));
    bs.push(h('button', { class: 'tk play', title: c?.on ? 'Play as the game would (yours is in use)' : 'Play as the game would: a random take', onclick: () => { start(); last = () => trigger(name); trigger(name); } }, '▶'));
    const buf = isYours(card.sel) ? null : list[card.sel];
    if (buf) bs.push(h('button', { class: 'tk dl', title: `Download take ${card.sel + 1} as WAV`, onclick: () => download(`${name}-${card.sel + 1}.wav`, wav(buf)) }, '⤓'));
    takes.replaceChildren(...bs);
    if (!c) { rec?.sync(); cand.className = ''; cand.replaceChildren(h('label', { class: 'try' }, 'Try your own file…', h('input', { type: 'file', accept: 'audio/*', multiple: true, onchange: (e) => { start(); addCandidate(name, e.target.files); } }))); return; }
    const trimOut = h('output', {}, `${c.trim > 0 ? '+' : ''}${c.trim} dB`);
    const trim = h('input', { type: 'range', min: -12, max: 12, step: 1, value: c.trim, title: 'Trim', oninput: (e) => { c.trim = +e.target.value; trimOut.textContent = `${c.trim > 0 ? '+' : ''}${c.trim} dB`; }, onchange: () => { shape(name); idb('readwrite', (st) => st.put(record(c))).catch(() => {}); if (isYours(card.sel)) card.pick(card.sel); } });
    const flag = (label, key, title) => { const i = h('input', { type: 'checkbox', title }); i.checked = c[key]; i.onchange = () => { c[key] = i.checked; shape(name); idb('readwrite', (st) => st.put(record(c))).catch(() => {}); }; return h('label', { class: 'chk', title }, i, label); };
    cand.className = 'cand';
    // Options: one button each, and the file name goes (the buttons say which is in use).
    const pickOpt = async (i) => { start(); await setOption(name, i); drawTakes(); card.pick('y0'); };
    const mine = c.options[c.opt].label === MINE;
    const head = c.options.length > 1
      ? h('div', { class: 'opts', role: 'group', 'aria-label': 'Options' }, c.options.map((o, i) => h('button', { class: `opt${o.label === MINE ? ' mine' : ''}`, 'aria-pressed': String(i === c.opt), title: labelOf(o.files), onclick: () => pickOpt(i) }, o.label || `Option ${i + 1}`)))
      : h('span', { class: 'file', title: c.file }, mine ? 'Your recordings' : c.file);
    cand.replaceChildren(head, flag('In moments', 'on', 'Use yours wherever the game plays this sound'), flag('Match', 'match', 'Match the loudness of the game’s own takes'), trim, trimOut,
      // (recordings go one at a time, with Delete under the card)
      ...(mine ? [] : [h('button', { class: 'x', title: c.options.length > 1 ? `Remove the option ${c.options[c.opt].label || c.opt + 1}` : 'Remove yours', onclick: async () => { await dropOption(name); if (isYours(card.sel)) card.sel = cands.has(name) ? 'y0' : 0; drawTakes(); draw(); } }, '×')]));
    rec?.sync();
  }
  card.drawTakes = () => drawTakes();
  // Called as takes arrive: redraw only when something's changed.
  card.update = (force) => {
    const n = takesOf(name).filter(Boolean).length + (cands.has(name) ? 100 : 0);
    if (!force && n === card.count) return;
    card.count = n; drawTakes(); draw();
  };
  card.flash = () => { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); };
  card.redraw = draw;
  cards.set(name, card);
  return el;
}

// ---------- notes ----------
function countNotes() { const n = Object.keys(notes).length; $('#btn-notes').textContent = n ? `Notes (${n})` : 'Notes'; }
function notesText() {
  const where = (n) => (USED.get(n) || []).slice(0, 3).map(({ E, c }) => `${E.name}: ${c.name}`).join('; ');
  const line = (n) => { const c = cands.get(n); return `- **${n}**${notes[n].t ? ` — ${notes[n].t}` : ''}${c ? ` (trying ${c.file}${c.trim ? `, ${c.trim > 0 ? '+' : ''}${c.trim} dB` : ''})` : ''}${where(n) ? ` _(${where(n)})_` : ''}`; };
  const by = (f) => Object.keys(notes).filter(f).sort();
  const fix = by((n) => notes[n].v === 'fix'), ok = by((n) => notes[n].v === 'ok'), other = by((n) => !notes[n].v);
  const out = [`# Pine Wars sound notes, ${new Date().toISOString().slice(0, 10)}`];
  if (fix.length) out.push('', '## Needs work', ...fix.map(line));
  if (other.length) out.push('', '## Notes', ...other.map(line));
  if (ok.length) out.push('', '## Sounds right', ok.join(', '));
  if (out.length === 1) out.push('', 'No notes yet: mark sounds "Sounds right" or "Needs work", or type a note on any sound.');
  return out.join('\n');
}
$('#load-folder').onchange = async (e) => {
  start();
  const label = $('#load'), { done, missed } = await loadFolder(e.target.files);
  e.target.value = '';
  label.firstChild.textContent = `Loaded ${done.length} sound${done.length === 1 ? '' : 's'}${missed.length ? `, ${missed.length} not matched` : ''}`;
  label.title = missed.length ? `Not matched: ${missed.join(', ')}` : label.title;
  if (missed.length) console.info('Sound lab: no sound named', missed);
  clearTimeout(label._t); label._t = setTimeout(() => { label.firstChild.textContent = 'Load a folder'; }, 6000);
};
$('#btn-notes').onclick = () => { $('#notes-text').value = notesText(); $('#notes').showModal(); };
$('#btn-copy').onclick = async () => { const b = $('#btn-copy'); try { await navigator.clipboard.writeText($('#notes-text').value); b.textContent = 'Copied'; } catch { $('#notes-text').select(); b.textContent = 'Press ⌘C'; } setTimeout(() => { b.textContent = 'Copy as Markdown'; }, 1500); };

// ---------- WAV out ----------
const wav = (buf) => wavData(buf.getChannelData(0), buf.sampleRate);
function wavData(d, sr) {
  const n = d.length, v = new DataView(new ArrayBuffer(44 + n * 2)), w = (o, s0) => { for (let i = 0; i < s0.length; i++) v.setUint8(o + i, s0.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(d[i] * 32000))), true);
  return new Blob([v], { type: 'audio/wav' });
}
function download(file, blob) { const a = h('a', { href: URL.createObjectURL(blob), download: file }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

// ---------- the bar along the top ----------
function meter() {
  const bar = $('#meter'); let hold = 0;
  const tick = () => { const p = peak(); hold = Math.max(p, hold * 0.92); bar.style.width = `${Math.min(100, hold * 100)}%`; bar.classList.toggle('hot', hold > 0.97); requestAnimationFrame(tick); };
  tick();
}
const vol = $('#vol'); vol.value = state.vol;
vol.oninput = () => { state.vol = +vol.value; setVolume(state.vol); save(); };
// Making the sounds takes a few seconds: show how far along, and fill in takes as they come.
const total = Object.keys(SOUNDS).length, t0 = performance.now();
function poll() {
  const n = made(), bar = $('#making');
  bar.hidden = n >= total;
  bar.querySelector('span').textContent = `Making sounds: ${n} of ${total}`;
  bar.querySelector('b').style.width = `${(n / total) * 100}%`;
  for (const c of cards.values()) c.update();
  for (const [name, c] of cands) if (c.match && !BEDS.includes(name) && takesOf(name).filter(Boolean).length > (c.n || 0)) shape(name);
  const done = Object.keys(SOUNDS).every((k) => takesOf(k).filter(Boolean).length >= wantTakes(k));
  if (!done && performance.now() - t0 < 180000) setTimeout(poll, 400);
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (mic && (e.code === 'Space' || e.code === 'Escape')) { e.preventDefault(); e.code === 'Space' ? mic.stop() : mic.cancel(); return; }
  if (e.code === 'KeyR' && recCard && document.contains(recCard.el)) { e.preventDefault(); recCard.record(); return; }
  if (e.code === 'Space') { e.preventDefault(); document.activeElement?.blur(); last?.(); return; }
  const k = /^Digit(\d)$/.exec(e.code);
  if (k) { const E = ELEMENTS.find((x) => x.id === state.el), c = E?.cues?.[(+k[1] + 9) % 10]; if (c) { e.preventDefault(); playCue(c, c.btn); } }
});
document.addEventListener('dragover', (e) => e.preventDefault()); // (a file dropped off a card mustn't open in the tab)
document.addEventListener('drop', (e) => e.preventDefault());
let resizeT = 0;
addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { for (const c of cards.values()) c.redraw(); }, 120); });
addEventListener('hashchange', () => show(location.hash.slice(1)));

buildNav();
buildListen();
countNotes();
show(location.hash.slice(1) || state.el);
makeSounds();
loadTheme();
poll();
// Portraits come from the real 3D models; draw them once the page is up.
setTimeout(() => {
  portraits = renderPortraits(0, 128);
  for (const img of document.querySelectorAll('#nav img, .el-head img, .sp-head img')) {
    const sp = img.dataset.sp || img.closest('a')?.dataset.id || state.el;
    if (portraits[sp]) img.src = portraits[sp];
  }
}, 50);
