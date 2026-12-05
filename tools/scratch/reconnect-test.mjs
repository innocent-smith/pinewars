// Against a local server started here: drop the socket mid-battle, freeze it silently, and restart the server.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
const PORT = 3031; let srv;
const logs = [];
const up = () => new Promise((r) => { srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT } }); srv.stdout.on('data', (d) => { logs.push(String(d).trim()); if (/listening/.test(d)) r(); }); srv.stderr.on('data', (d) => logs.push('ERR ' + d)); });
await up();
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => { const W = window.WebSocket; window.__socks = []; window.WebSocket = class extends W { constructor(...a) { super(...a); window.__socks.push(this); } }; });
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 60000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
const inGame = () => p.evaluate(() => ({ active: window.__pw.game.active, pred: !!window.__pw.game.pred, lost: !document.querySelector('#lost').hidden, title: document.querySelector('#lost-title').textContent, team: window.__pw.game.myTeam?.(), url: location.pathname, socks: window.__socks.length, err: document.querySelector('#title-err').textContent, kills: window.__pw.game.sb.size }));
const wait = async (f, ms, what) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await inGame(); if (f(s)) return ((Date.now() - t0) / 1000).toFixed(1) + 's'; await p.waitForTimeout(150); } return 'TIMED OUT waiting: ' + what + ' ' + JSON.stringify(await inGame()); };
console.log('in battle', await wait((s) => s.active && s.pred, 30000, 'start')); const s0 = await inGame(); console.log(s0.url, 'team', s0.team);
const open = () => p.evaluate(() => window.__socks.filter((w) => w.readyState === 1).length);
const t1 = Date.now(); while (Date.now() - t1 < 8000 && (await open()) < 2) await p.waitForTimeout(100); console.log('lines open', await open());
const spawn0 = await p.evaluate(() => window.__pw.game.spawnN);
for (const which of [0, -1]) {
  await p.evaluate((w) => window.__socks.filter((x) => x.readyState === 1).at(w).close(), which); await p.waitForTimeout(700);
  const s = await inGame(); console.log('one line closed: still playing', s.active && s.pred && !s.lost, 'same life', spawn0 === (await p.evaluate(() => window.__pw.game.spawnN)));
  const t2 = Date.now(); while (Date.now() - t2 < 9000 && (await open()) < 2) await p.waitForTimeout(100); console.log('  lines open again', await open(), 'after', ((Date.now() - t2) / 1000).toFixed(1) + 's');
}
const nSocks = (await inGame()).socks;
await p.evaluate(() => window.__socks.filter((w) => w.readyState === 1).forEach((w) => w.close())); // both at once: a drop
console.log('drop: back after', await wait((s) => s.socks > nSocks && s.active && s.pred && !s.lost, 30000, 'rejoin')); const s1 = await inGame(); console.log('  same room', s1.url === s0.url, 'same team', s1.team === s0.team);
// Silence: stop the server process, so the socket stays open but nothing comes.
srv.kill('SIGSTOP'); console.log('silence noticed after', await wait((s) => s.lost, 20000, 'watchdog')); srv.kill('SIGCONT');
console.log('  back after', await wait((s) => s.active && s.pred && !s.lost, 30000, 'rejoin 2')); const s2 = await inGame(); console.log('  same room', s2.url === s0.url, 'same team', s2.team === s0.team);
// A new version going out.
const t0 = Date.now(); srv.kill('SIGTERM'); await new Promise((r) => srv.on('exit', r)); console.log('server stopped in', Date.now() - t0, 'ms'); await up();
console.log('restart: told after', await wait((s) => /ended|updated/.test(s.err), 30000, 'message')); console.log('  says:', (await inGame()).err);
await p.click('#btn-quick'); await p.click('#btn-mu-go'); console.log('new battle', await wait((s) => s.active && s.pred, 30000, 'new'));
console.log('page errors:', errs.join(' | ') || 'none'); console.log(logs.join('\n'));
await browser.close(); srv.kill('SIGTERM'); await new Promise((r) => srv.on('exit', r)); process.exit(0);
