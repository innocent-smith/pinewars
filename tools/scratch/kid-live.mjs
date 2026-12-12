// Kid Gloves, played on a local server (PW_DEV=1; PORT env, default 3118) with a pretend controller whose stick the
// script moves. A 2-a-side room as host, Kid Gloves on. Checks, in turn:
//   way:    foes sent away, stick held up: does the kid get to the outpost the fight is at?
//   turn:   stick hard right: the view turns; let go: it stops.
//   back:   stick pulled back: the kid walks backwards, still facing the same way.
//   lock:   a foe stood to one side: does the view swing onto them, and with the stick up do blows land?
//   fox:    as the Fox, a foe 14 m ahead: arrows drawn and loosed, and do they hurt?
// Usage: [MODE=conquest] node tools/scratch/kid-live.mjs [outdir]   (screenshots go there)
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const PORT = process.env.PORT || 3118, OUT = process.argv[2] || '/tmp/kid-out';
import { mkdirSync } from 'node:fs';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const p = await browser.newPage({ viewport: { width: 800, height: 450 } });
const errs = [];
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
// A controller that's always there: window.__pad.axes / buttons are the script's to move.
await p.addInitScript(() => {
  const btn = () => ({ pressed: false, touched: false, value: 0 });
  window.__pad = { id: 'pretend pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn) };
  navigator.getGamepads = () => [window.__pad];
  localStorage.setItem('pw.settings', JSON.stringify({ kid: true, quality: 'low', vol: 0, music: 0 }));
  localStorage.setItem('pw.species', JSON.stringify('wolf'));
  localStorage.setItem('pw.name', JSON.stringify('Kiddo'));
});
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-create');
await p.waitForSelector('#lobby:not([hidden])');
await p.evaluate(() => window.__pw.net.send({ t: 'settings', size: 2 })); // (the room settings sit behind a gear now)
if (process.env.MODE === 'conquest') await p.click('#seg-mode button[data-mode="conquest"]');
await p.waitForTimeout(300);
await p.click('#btn-start');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g, null, { timeout: 60000 });
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
const stick = (x, y) => p.evaluate(([x, y]) => { window.__pad.axes[0] = x; window.__pad.axes[1] = y; }, [x, y]);
const st = () => p.evaluate(() => {
  const G = window.__pw.game, P = G.pred, K = G.kidGloves;
  return P && { x: +P.x.toFixed(2), z: +P.z.toFixed(2), y: +P.y.toFixed(2), yaw: +G.yaw.toFixed(3), pitch: +G.pitch.toFixed(3), sp: P.species, swingN: P.swingN, draw: +P.draw.toFixed(2), nock: +P.nockT.toFixed(2),
    target: K.target, goal: K.goal && { x: K.goal.x, z: K.goal.z, r: K.goal.r }, path: K.path ? K.path.length : 0, stage: G.stage, phase: G.g && G.g[2], team: G.myTeam(), atk: G.g && G.g[1], kid: G.kid, alive: !!G.self?.alive, hp: G.self?.hp };
});
const foeHp = () => p.evaluate(() => { const G = window.__pw.game, s = G.snaps[G.snaps.length - 1], me = G.myTeam(); return [...s.players.values()].filter((q) => q[11] !== me).map((q) => [q[0], q[6], (q[7] & 1) ? 'up' : 'out']); });
const wait = (ms) => p.waitForTimeout(ms);
const T0 = await st();
console.log('start', JSON.stringify(T0));
await dev({ live: true });
await wait(1500);

// ---- way ----
await dev({ away: 'foes' });
await wait(500);
let s0 = await st();
console.log('way: from', s0.x, s0.z, 'goal', JSON.stringify(s0.goal), 'stage', s0.stage, 'team', s0.team, 'attackers', s0.atk);
await stick(0, -1);
let best = 1e9, arrived = false;
for (let i = 0; i < (process.env.MODE === 'conquest' ? 90 : 60); i++) {
  await wait(1000);
  const s = await st();
  if (!s) { console.log('way: out?'); break; }
  const d = s.goal ? Math.hypot(s.goal.x - s.x, s.goal.z - s.z) : -1;
  best = Math.min(best, d);
  if (i % 5 === 0) console.log(`way t=${i + 1}s at ${s.x},${s.z} d=${d.toFixed(1)} path=${s.path} yaw=${s.yaw}`);
  if (i === 6) await p.screenshot({ path: `${OUT}/way.png` });
  if (s.goal && d < s.goal.r + 0.5) { arrived = true; console.log(`way: ARRIVED in ${i + 1}s at ${s.x},${s.z}`); break; }
}
if (!arrived) console.log('way: did not arrive; nearest', best.toFixed(1));
await stick(0, 0);
await wait(600);

// ---- turn ----
let a = await st();
await stick(1, 0); await wait(1200); await stick(0, 0); await wait(400);
let b = await st();
const dyaw = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
console.log(`turn: stick right 1.2 s turned ${dyaw.toFixed(2)} rad (negative = right), moved ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(2)} m`);
await wait(800);
const c = await st();
console.log(`turn: after letting go, yaw drift ${(c.yaw - b.yaw).toFixed(3)}, moved ${Math.hypot(c.x - b.x, c.z - b.z).toFixed(2)} m`);

// ---- back ----
a = await st();
await stick(0, 1); await wait(2500);
b = await st();
await stick(0, 0); await wait(300);
const turned = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
const fwd0 = [-Math.sin(a.yaw), -Math.cos(a.yaw)], mv = [b.x - a.x, b.z - a.z];
console.log(`back: turned ${turned.toFixed(2)} rad (should be about 0), went ${(mv[0] * fwd0[0] + mv[1] * fwd0[1]).toFixed(2)} m along the facing (negative = backwards)`);

// Back and to the left: backing while turning left (yaw goes up).
a = await st();
await stick(-0.7, 0.7); await wait(1200); await stick(0, 0); await wait(300);
b = await st();
{ const f0 = [-Math.sin(a.yaw), -Math.cos(a.yaw)]; console.log(`back-left: turned ${Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)).toFixed(2)} rad (positive = left), went ${((b.x - a.x) * f0[0] + (b.z - a.z) * f0[1]).toFixed(2)} m along the facing`); }

// ---- lock ----
await dev({ x: 0, z: 40, y: 3 });
await wait(1200);
await dev({ near: 'foe', d: 4.5, ang: 1.0, still: true, sp: 'wolf' });
await wait(300);
a = await st();
const hp0 = await foeHp();
await wait(1500);
b = await st();
console.log(`lock: target ${b.target}, yaw ${a.yaw} -> ${b.yaw} (foe was ~1.0 rad to the left), pitch ${b.pitch}`);
await p.screenshot({ path: `${OUT}/lock.png` });
await stick(0, -1); await wait(2500); await stick(0, 0); await wait(1500);
b = await st();
const hp1 = await foeHp();
console.log(`lock: swings ${b.swingN - a.swingN}, foes before ${JSON.stringify(hp0)} after ${JSON.stringify(hp1)}`);
await p.screenshot({ path: `${OUT}/fight.png` });

// ---- fox ----
await p.evaluate(() => window.__pw.net.send({ t: 'species', sp: 'fox' }));
await dev({ hurt: 999 });
await p.waitForFunction(() => window.__pw.game.pred && window.__pw.game.pred.species === 'fox' && window.__pw.game.self?.alive, null, { timeout: 60000 }).catch(() => console.log('fox: never came back as a fox'));
await dev({ x: 0, z: 40, y: 3 });
await wait(1500);
await dev({ near: 'foe', d: 14, ang: 0.25, still: true, sp: 'wolf', nth: 1 });
await wait(300);
a = await st();
const fh0 = await foeHp();
await wait(9000);
b = await st();
const fh1 = await foeHp();
console.log(`fox: target ${b.target}, shots ${(b.swingN - a.swingN + 256) % 256}, foes before ${JSON.stringify(fh0)} after ${JSON.stringify(fh1)}`);
await p.screenshot({ path: `${OUT}/fox.png` });
console.log('errors:', errs.join(' | ') || 'none');
await browser.close();
