// The Beaver in a real page on a local server: first person at rest, the spray, loading, the barricade going up and
// what it looks like from the side. Screenshots to $OUT (default the session scratchpad). MODE=conquest for Brackenford.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
const PORT = +(process.env.PORT || 3071), S = process.env.OUT || '/tmp/claude-1000/-home-jake/baa1139a-63b3-4c2d-b3b0-4bc275fd12a0/scratchpad';
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.split('\n')[0]); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const c = await b.newContext({ viewport: { width: 960, height: 540 } });
const p = await c.newPage();
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await p.addInitScript((q) => localStorage.setItem('pw.settings', JSON.stringify({ quality: q })), process.env.Q || 'low');
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 90000 });
await p.click('#btn-quick'); if (process.env.MODE) await p.click(`#mu-mode button[data-mode="${process.env.MODE}"]`); else await p.click('.side[data-role="attack"]');
await p.click('#mu-pick .pick[data-sp="beaver"]'); await p.waitForTimeout(400);
await p.screenshot({ path: `${S}/bvw-muster.png` });
await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 60000 });
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
await p.evaluate(() => { const P = window.__pw; window.__cmd = {}; P.input.sample = () => ({ mx: 0, mz: 0, dyaw: 0, dpitch: 0, attack: false, block: false, jump: false, ability: false, build: false, ...window.__cmd }); });
await dev({ live: 1 }); await p.waitForTimeout(800);
await dev({ away: 'all', x: +(process.env.X || 30), z: +(process.env.Z || 45), y: 8 }); await p.waitForTimeout(1500);
await p.evaluate(() => { const g = window.__pw.game; g.yaw = 0; g.pitch = -0.04; });
await p.waitForTimeout(1500);
await p.screenshot({ path: `${S}/bvw-rest.png` });
// A foe a few metres off, and a shot at them.
await dev({ near: 'foe', sp: 'wolf', d: 5, yaw: Math.PI, still: 1 }); await p.waitForTimeout(1500);
await p.evaluate(() => { const g = window.__pw.game; g.yaw = 0; g.pitch = -0.08; });
const hp0 = await p.evaluate(() => window.__pw.game.snaps.at(-1)?.players && [...window.__pw.game.snaps.at(-1).players.values()].filter((r) => r[11] !== window.__pw.game.myTeam()).map((r) => r[6]));
await p.evaluate(() => { window.__cmd = { attack: true }; });
await p.waitForTimeout(120); await p.screenshot({ path: `${S}/bvw-shot0.png` });
await p.evaluate(() => { window.__cmd = {}; });
await p.waitForTimeout(150); await p.screenshot({ path: `${S}/bvw-shot1.png` });
await p.waitForTimeout(350); await p.screenshot({ path: `${S}/bvw-load1.png` });
await p.waitForTimeout(450); await p.screenshot({ path: `${S}/bvw-load2.png` });
await p.waitForTimeout(1500); await p.screenshot({ path: `${S}/bvw-loaded.png` });
const hp1 = await p.evaluate(() => [...window.__pw.game.snaps.at(-1).players.values()].filter((r) => r[11] !== window.__pw.game.myTeam()).map((r) => r[6]));
console.log('foe hp before/after a shot at 5 m:', hp0, hp1);
// Guard up.
await p.evaluate(() => { window.__cmd = { block: true }; }); await p.waitForTimeout(700); await p.screenshot({ path: `${S}/bvw-guard.png` }); await p.evaluate(() => { window.__cmd = {}; });
// A barricade, straight ahead.
await dev({ away: 'all' }); await p.waitForTimeout(500);
await p.evaluate(() => { const g = window.__pw.game; g.yaw = 0; g.pitch = -0.1; window.__cmd = { ability: true }; });
await p.waitForTimeout(200); await p.evaluate(() => { window.__cmd = {}; });
await p.screenshot({ path: `${S}/bvw-bar0.png` });
await p.waitForTimeout(1500); await p.screenshot({ path: `${S}/bvw-bar1.png` });
const bars = await p.evaluate(() => window.__pw.game.world.barsUp().length);
console.log('barricades standing on the page:', bars);
// From off to one side, looking at it.
const me = await p.evaluate(() => ({ x: window.__pw.game.pred.x, z: window.__pw.game.pred.z }));
await dev({ x: me.x + 3.2, z: me.z - 4.6, y: 8 }); await p.waitForTimeout(1500);
await p.evaluate(() => { const g = window.__pw.game; g.yaw = Math.atan2(3.2, -2.8) - 0.15 + Math.PI * 0; g.pitch = -0.12; });
await p.waitForTimeout(1200); await p.screenshot({ path: `${S}/bvw-bar-side.png` });
// Shoot it a few times: it's our own, so it should stay whole.
for (let i = 0; i < 3; i++) { await p.evaluate(() => { window.__cmd = { attack: true }; }); await p.waitForTimeout(150); await p.evaluate(() => { window.__cmd = {}; }); await p.waitForTimeout(1700); }
await p.screenshot({ path: `${S}/bvw-bar-shot.png` });
const hpBar = await p.evaluate(() => window.__pw.game.world.barsUp().map((u) => Math.round(u.hp)));
console.log('own barricade after three of our own shots (should be whole):', hpBar);
console.log('errors', errs.join(' | ') || 'none');
await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 500);
