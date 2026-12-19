// Couch play (Jake 2026-12-11: "add couch play, but for 2-4 players"). Runs a local server from this copy's dist/
// (npm run build first) and drives /couch with four pretend controllers:
// seats by A, layouts for 1-4, menus steered by each panel's own controller (four highlighted buttons at once),
// followers choosing a side (each side says which couch players are on it) and going into the leader's room on it,
// a battle where each panel moves only by its own stick, a fourth player
// dropping in mid-battle, Leave, sitting back down, the lead (and the sound) passing on, and no page errors.
// Pictures in tools/scratch/out/couch-*.png.   node tools/scratch/couch-test.mjs
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs'; import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url'; import { mkdirSync } from 'node:fs';
const root = fileURLToPath(new URL('../..', import.meta.url)); const OUT = root + 'tools/scratch/out/'; mkdirSync(OUT, { recursive: true });
const PORT = +(process.env.PORT || 3074); const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
let fails = 0; const ok = (w, v, x = '') => { if (!v) fails++; console.log(v ? 'ok  ' : 'FAIL', w, v ? '' : JSON.stringify(x)); };
const end = async (code) => { try { await b.close(); } catch {} srv.kill('SIGTERM'); process.exit(code); };
process.on('uncaughtException', async (e) => {
  console.log('TEST ERROR', e.message);
  // What each panel was showing, to see why.
  try {
    for (const n of [1, 2, 3, 4]) {
      const f = await frame(n);
      if (f) console.log(`seat ${n}:`, JSON.stringify(await f.evaluate(() => { const a = document.activeElement, r = window.__pw.room; return { screen: document.body.dataset.screen, muster: !document.querySelector('#muster').hidden, on: a && (a.id || a.className), go: document.querySelector('#btn-mu-go').textContent.trim(), err: document.querySelector('#title-err').textContent, note: document.querySelector('#mu-note').textContent, room: r && r.code, team: r && r.roster.find((q) => q.id === r.you)?.team, active: window.__pw.game.active, overlays: ['results', 'switch', 'pause', 'settings', 'howto', 'updates', 'lost'].filter((id) => !document.querySelector('#' + id).hidden) }; })));
    }
    console.log('errors:', JSON.stringify(await p.evaluate(() => window.__allErrs || [])));
  } catch (x) { console.log('(no dump:', x.message, ')'); }
  end(1);
});
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const c = await b.newContext({ viewport: { width: 800, height: 450 } }); const p = await c.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await c.addInitScript(() => {
  // Every panel on Fast graphics (seat 1 keeps the usual keys; the others' are their own).
  for (const k of ['pw.settings', 'seat2:pw.settings', 'seat3:pw.settings', 'seat4:pw.settings']) localStorage.setItem(k, JSON.stringify({ quality: 'low' }));
  // Errors in any panel land in one list on the couch page.
  addEventListener('error', (e) => { try { (window.top.__allErrs = window.top.__allErrs || []).push(String(e.message)); } catch {} });
  addEventListener('unhandledrejection', (e) => { try { (window.top.__allErrs = window.top.__allErrs || []).push('rejection: ' + String(e.reason && e.reason.message || e.reason)); } catch {} });
  // Count sound engines made in each frame.
  const AC = window.AudioContext; window.__acs = 0;
  if (AC) window.AudioContext = class extends AC { constructor(...a) { super(...a); window.__acs++; } };
  if (window !== window.top) return;
  const btn = () => ({ pressed: false, value: 0 });
  window.__pads = [0, 1, 2, 3].map((i) => ({ connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn), mapping: 'standard', id: 'fake ' + i, index: i, timestamp: 0 }));
  navigator.getGamepads = () => window.__pads;
});
await p.goto(`http://localhost:${PORT}/couch`);
// (A headless page here draws about a frame a second: hold each press long enough for a frame to see it.)
const press = async (pad, i, ms = 2000) => { await p.evaluate(([pad, i]) => { window.__pads[pad].buttons[i] = { pressed: true, value: 1 }; }, [pad, i]); await p.waitForTimeout(ms); await p.evaluate(([pad, i]) => { window.__pads[pad].buttons[i] = { pressed: false, value: 0 }; }, [pad, i]); await p.waitForTimeout(ms); };
const stick = (pad, x, y) => p.evaluate(([pad, x, y]) => { window.__pads[pad].axes[0] = x; window.__pads[pad].axes[1] = y; }, [pad, x, y]);
const seat = (n) => p.frameLocator(`.cell[data-seat="${n}"] iframe`);
const frame = async (n) => (await p.$(`.cell[data-seat="${n}"] iframe`))?.contentFrame();
const inSeat = async (n, fn, arg) => (await frame(n)).evaluate(fn, arg);
const loaded = (n) => p.waitForFunction((n) => { const w = document.querySelector(`.cell[data-seat="${n}"] iframe`)?.contentWindow; return w && w.__seat && w.document.querySelector('#loading')?.classList.contains('gone'); }, n, { timeout: 120000, polling: 200 });
const box = (n) => p.evaluate((n) => { const r = document.querySelector(`.cell[data-seat="${n}"]`)?.getBoundingClientRect(); return r && [r.x, r.y, r.width, r.height].map(Math.round); }, n);
const near = (a, e) => a && e.every((v, i) => Math.abs(a[i] - v) <= 2);
const shot = (name) => p.screenshot({ path: OUT + `couch-${name}.png` });
// A follower's side picker: up, and what each side says ([[team, who's there], ...]).
const picking = async (n) => (await frame(n)).waitForFunction(() => !document.querySelector('#muster').hidden, null, { timeout: 60000, polling: 200 });
const sides = (n) => inSeat(n, () => [...document.querySelectorAll('#mu-pick .side')].map((b) => [+b.dataset.team, b.querySelector('small').textContent]));
const sidesSay = async (n, want) => { try { await (await frame(n)).waitForFunction((w) => JSON.stringify([...document.querySelectorAll('#mu-pick .side')].map((b) => [+b.dataset.team, b.querySelector('small').textContent])) === w, JSON.stringify(want), { timeout: 15000, polling: 200 }); return true; } catch { return false; } };
const teamOf = (n) => inSeat(n, () => { const r = window.__pw.room; return r ? r.roster.find((q) => q.id === r.you)?.team : null; });
const onNow = (n) => inSeat(n, () => document.activeElement?.id || document.activeElement?.dataset?.team || '');

ok('start screen shows with nobody seated', await p.isVisible('#couch-start'));
// --- seat 1 ---
await press(0, 0);
ok('A on a controller seats player 1', await p.$('.cell[data-seat="1"]') !== null);
ok('start screen goes', !(await p.isVisible('#couch-start')));
ok('player 1 fills the screen', near(await box(1), [0, 0, 800, 450]), await box(1));
await loaded(1);
ok('player 1 leads (its title menu shows)', await inSeat(1, () => document.documentElement.classList.contains('lead') && !!document.querySelector('#btn-quick').offsetParent));
ok('panels hide Couch play and the room-code box', await inSeat(1, () => !document.querySelector('#btn-couch').offsetParent && !document.querySelector('.join-row').offsetParent));
// --- seat 2 ---
await press(1, 0);
await loaded(2);
ok('two players: one above the other', near(await box(1), [0, 0, 800, 224]) && near(await box(2), [0, 226, 800, 224]), [await box(1), await box(2)]);
ok('player 2 waits for player 1 (menu hidden)', await inSeat(2, () => !document.documentElement.classList.contains('lead') && !!document.querySelector('#seat-wait').offsetParent && !document.querySelector('#btn-quick').offsetParent));
// Both steer their menus at once, each with its own controller and its own highlighted button.
await press(0, 13); await press(1, 13); await press(0, 13); await press(0, 13);
const f1 = await inSeat(1, () => document.activeElement.id), f2 = await inSeat(2, () => document.activeElement.id);
ok('each panel keeps its own controller place (P1 three down, P2 one down)', f1 === 'btn-quick' && f2 === 'name', [f1, f2]);
ok('the place is marked', await inSeat(1, () => getComputedStyle(document.querySelector('#btn-quick')).outlineStyle === 'solid') && await inSeat(2, () => getComputedStyle(document.querySelector('#name')).outlineStyle === 'solid'));
await shot('2-title');
// P1 makes a room with the controller: down once more to Make a room, then A.
await press(0, 13);
ok('P1 is on Make a room', (await inSeat(1, () => document.activeElement.id)) === 'btn-create');
await press(0, 0);
// P2 uses the N64 layout. After picking a side, step back past Kid Gloves and N64 to join.
await picking(2);
ok("player 2 picks a side first (no kind of battle, no Back, the button joins player 1)", await inSeat(2, () => !document.querySelector('#mu-mode').offsetParent && !document.querySelector('#btn-mu-back').offsetParent && document.querySelector('#btn-mu-go').textContent.trim() === 'Join Player 1'));
ok("the sides say where player 1 is", await sidesSay(2, [[0, 'Player 1'], [1, '']]), await sides(2));
await press(1, 12); await press(1, 0);
ok('only P2 plays with N64 controls', await inSeat(2, () => __pw.input.n64 && !__pw.game.kid) && await inSeat(1, () => !__pw.input.n64));
await press(1, 12); await press(1, 12);
ok('up past the control options: on Bluebell', (await onNow(2)) === '1', await onNow(2));
await press(1, 0); await press(1, 13); await press(1, 13); await press(1, 13);
ok('down three times: back on the button', (await onNow(2)) === 'btn-mu-go', await onNow(2));
await press(1, 0);
await p.waitForFunction(() => { const w = (n) => document.querySelector(`.cell[data-seat="${n}"] iframe`).contentWindow.__pw.room; return w(1) && w(2) && w(1).code === w(2).code; }, null, { timeout: 30000, polling: 200 });
ok('player 2 follows player 1 into the room', true);
ok('on the side player 2 picked (Bluebell; player 1 Russet)', (await teamOf(2)) === 1 && (await teamOf(1)) === 0, [await teamOf(1), await teamOf(2)]);
ok('player 2 keeps its own name (and the rest) apart from player 1', await p.evaluate(() => !!localStorage.getItem('pw.name') && !!localStorage.getItem('seat2:pw.name')), await p.evaluate(() => Object.keys(localStorage)));
// --- seat 3 ---
await press(2, 0);
await loaded(3);
ok('three players: quarters, player 3 bottom left', near(await box(1), [0, 0, 399, 224]) && near(await box(2), [401, 0, 399, 224]) && near(await box(3), [0, 226, 399, 224]), [await box(1), await box(2), await box(3)]);
ok('the empty quarter asks for player 4', /Player 4\?/.test(await p.textContent('.cell.empty')));
await picking(3);
ok("player 3's sides say who's on each", await sidesSay(3, [[0, 'Player 1'], [1, 'Player 2']]), await sides(3));
ok('and it shows (not just in the page)', await inSeat(3, () => [...document.querySelectorAll('#mu-pick .side small')].filter((s) => s.textContent).every((s) => getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().height > 8)));
await shot('3-pick-side');
await press(2, 0);
await p.waitForFunction(() => { const w = (n) => document.querySelector(`.cell[data-seat="${n}"] iframe`).contentWindow.__pw.room; return w(3) && w(3).code === w(1).code; }, null, { timeout: 30000, polling: 200 });
ok('player 3 follows into the room', true);
ok('A straight away: player 3 on the side shown first (Russet)', (await teamOf(3)) === 0, await teamOf(3));
await shot('3-lobby');
// A small battle (two a side), started by the host.
await inSeat(1, () => { window.__pw.net.send({ t: 'settings', size: 2 }); });
await p.waitForTimeout(500);
await inSeat(1, () => document.querySelector('#btn-start').click());
for (const n of [1, 2, 3]) await p.waitForFunction((n) => { const g = document.querySelector(`.cell[data-seat="${n}"] iframe`).contentWindow.__pw.game; return g.active && g.pred; }, n, { timeout: 90000, polling: 250 });
ok('everyone is in the battle', true);
// Get through the muster horn: dev 'live' starts the battle at once.
await inSeat(1, () => window.__pw.net.send({ t: 'dev', live: 1 }));
await p.waitForTimeout(1500);
const pos = () => Promise.all([1, 2, 3].map((n) => inSeat(n, () => { const q = window.__pw.game.pred; return q ? [q.x, q.z] : null; })));
const before = await pos();
await stick(1, 0, -1); await p.waitForTimeout(6000); await stick(1, 0, 0); await p.waitForTimeout(800);
const after = await pos(), moved = before.map((a, i) => a && after[i] ? Math.hypot(after[i][0] - a[0], after[i][1] - a[1]) : -1);
ok("only player 2 moves on player 2's stick", moved[1] > 1 && moved[0] < 0.3 && moved[2] < 0.3, moved);
ok('every panel shows controller buttons', (await Promise.all([1, 2, 3].map((n) => inSeat(n, () => document.body.classList.contains('pad'))))).every(Boolean));
// --- seat 4, mid-battle ---
await press(3, 0);
await loaded(4);
await picking(4);
ok("mid-battle, player 4's sides say who's on each", await sidesSay(4, [[0, 'Players 1 and 3'], [1, 'Player 2']]), await sides(4));
await press(3, 0);
await p.waitForFunction(() => { const g = document.querySelector(`.cell[data-seat="4"] iframe`).contentWindow.__pw.game; return g.active; }, null, { timeout: 90000, polling: 250 });
ok('player 4 drops into the battle under way', true);
ok('four quarters, no empty one', near(await box(4), [401, 226, 399, 224]) && !(await p.$('.cell.empty')), await box(4));
await shot('4-battle');
// And at the size of a TV (1920 x 1080): each quarter is then 960 x 540.
await p.setViewportSize({ width: 1920, height: 1080 }); await p.waitForTimeout(12000); await shot('4-battle-tv');
await p.setViewportSize({ width: 800, height: 450 }); await p.waitForTimeout(4000);
const acs = await Promise.all([1, 2, 3, 4].map((n) => inSeat(n, () => window.__acs)));
ok("only the leader's panel makes sound", acs[0] >= 1 && acs.slice(1).every((x) => x === 0), acs);
// Each player's pause menu is their own. (Four panels in a battle draw slower still here: hold presses longer.)
const HOLD = 3500;
await press(2, 9, HOLD);
ok("P3's Start opens P3's pause menu only", await inSeat(3, () => !document.querySelector('#pause').hidden) && await inSeat(1, () => document.querySelector('#pause').hidden));
await press(2, 9, HOLD);
// --- P2 gets up ---
await inSeat(2, () => document.querySelector('#btn-p-leave').click());
await p.waitForTimeout(600);
ok('Leave takes player 2 off the couch', !(await p.$('.cell[data-seat="2"]')));
ok('their quarter waits for a player 2', /Player 2\?/.test(await p.textContent('.cell.empty')) && near(await p.evaluate(() => { const r = document.querySelector('.cell.empty').getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }), [401, 0, 399, 224]));
// The A that pressed Leave is still down at first: only a fresh press sits back down.
// Room for more on each side, so player 2 can come back on the other side from the one they left.
await inSeat(1, () => { window.__pw.net.send({ t: 'settings', size: 4 }); });
await press(1, 0);
await loaded(2);
await picking(2);
ok('player 2 comes back to the side they had (remembered)', (await inSeat(2, () => window.__pw.ui.muster.team)) === 1);
await inSeat(2, () => document.querySelector('#mu-pick .side[data-team="0"]').click());
await press(1, 0, HOLD);
await p.waitForFunction(() => { const g = document.querySelector(`.cell[data-seat="2"] iframe`).contentWindow.__pw.game; return g.active; }, null, { timeout: 90000, polling: 250 });
ok('A again: back on the couch and into the battle', true);
ok('on the side picked now (Russet), not the one they left', (await teamOf(2)) === 0, await teamOf(2));
// --- the leader gets up: player 2 leads now, and has the sound ---
await inSeat(1, () => document.querySelector('#btn-p-leave').click());
await p.waitForTimeout(1200);
ok('player 2 leads after player 1 goes', await inSeat(2, () => document.documentElement.classList.contains('lead')));
const acs2 = await Promise.all([2, 3, 4].map((n) => inSeat(n, () => window.__acs)));
ok('the sound moves to player 2', acs2[0] >= 1 && acs2[1] === 0 && acs2[2] === 0, acs2);
await shot('3-after-leave');
// --- everyone gets up: back to the start ---
for (const n of [2, 3, 4]) { await inSeat(n, () => document.querySelector('#btn-p-leave').click()); await p.waitForTimeout(300); }
await p.waitForTimeout(500);
ok('last one up: the start screen again', await p.isVisible('#couch-start') && !(await p.$('.cell')));
const frameErrs = [...errs, ...(await p.evaluate(() => window.__allErrs || []))];
ok('no page errors', !frameErrs.length, frameErrs.slice(0, 5));
console.log(fails ? `${fails} FAILED` : 'all passed');
await end(fails ? 1 : 0);
