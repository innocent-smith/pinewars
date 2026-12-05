// Looses an arrow in a local game and steps the picture by hand, to see where it leaves from and goes.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
const S = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad', PORT = 3033;
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => { localStorage.setItem('pw.species', JSON.stringify('fox')); });
await p.goto(`http://localhost:${PORT}/`); await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 90000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go'); await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g?.[2] === 'live', null, { timeout: 60000 });
await p.evaluate(() => { const g = window.__pw.game; g.yaw = 0; g.pitch = 0.04; window.__atk = true; g.input.sample = () => ({ dyaw: 0, dpitch: 0, mx: 0, mz: 0, attack: window.__atk, block: false, jump: false, ability: false }); });
await p.waitForFunction(() => window.__pw.game.pred && window.__pw.game.pred.draw >= 0.85, null, { timeout: 60000 }); await p.waitForTimeout(500);
// Freeze the page's own loop, then let go and step by hand.
srv.kill('SIGSTOP');
const out = await p.evaluate(() => { window.__raf = window.requestAnimationFrame; window.requestAnimationFrame = () => 0; return true; });
await p.waitForTimeout(1500);
await p.evaluate(() => { window.__atk = false; window.__pw.game.acc = 0; window.__pw.game.frame(0.034); });
const log = [];
for (let i = 0; i < 6; i++) {
  log.push(await p.evaluate(() => { const g = window.__pw.game, fx = g.r.fx, cam = g.r.camera; return [...fx.flying.values()].filter((f) => f.mine).map((f) => { const left = Math.max(0, 1 - f.age * Math.hypot(f.vx, f.vy, f.vz) / f.od), e = left * left; const v = cam.position.clone().set(f.x + f.ox * e, f.y + f.oy * e, f.z + f.oz * e).project(cam); return { id: f.id, age: +f.age.toFixed(3), screen: [+(400 + v.x * 400).toFixed(0), +(225 - v.y * 225).toFixed(0)] }; }); }));
  await p.screenshot({ path: `${S}/arrow-${i}.png` });
  await p.evaluate(() => window.__pw.game.r.render(0.0167, true));
}
console.log(JSON.stringify(log));
srv.kill('SIGCONT'); await p.waitForTimeout(700);
console.log('after the server heard:', await p.evaluate(() => { window.__pw.game.frame(0.01); return [...window.__pw.game.r.fx.flying.entries()].map(([k, f]) => [k, !!f.mine, f.id ?? null, f.stopT ?? null]); }));
await p.evaluate(() => { window.requestAnimationFrame = window.__raf; let l = performance.now(); const f = (n) => { window.__pw.game.frame(Math.min(0.1, (n - l) / 1000)); l = n; requestAnimationFrame(f); }; requestAnimationFrame(f); });
await p.waitForTimeout(4000);
console.log('four seconds on: flying', await p.evaluate(() => [...window.__pw.game.r.fx.flying.values()].filter((f) => f.mine).length), 'stuck', await p.evaluate(() => window.__pw.game.r.fx.stuck.length), 'stat', JSON.stringify(await p.evaluate(() => window.__pw.game.stat)), 'errors', errs.join('|') || 'none');
await b.close(); srv.kill('SIGTERM');
execSync(`ffmpeg -loglevel error -y ${[0, 1, 2, 3, 4, 5].map((i) => `-i ${S}/arrow-${i}.png`).join(' ')} -filter_complex "[0][1][2][3][4][5]xstack=inputs=6:layout=0_0|800_0|1600_0|0_450|800_450|1600_450,crop=2400:900,scale=2400:-1" -frames:v 1 ${S}/arrow-sheet.png`);
process.exit(0);
