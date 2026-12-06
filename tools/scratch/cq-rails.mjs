// Broken rails on the west wooden bridge: they should splash into the river and drift off downstream.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
const PORT = 3098;
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 400)); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1000, height: 562 } });
const errs = []; p.on('pageerror', (e) => { if (!/Pointer Lock/.test(e.message)) errs.push(e.message); });
await p.addInitScript(() => { localStorage.setItem('pw.settings', JSON.stringify({ quality: 'medium' })); localStorage.setItem('pw.battle', '"conquest"'); localStorage.setItem('pw.cqTip', '1'); });
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#mu-mode button[data-mode="conquest"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.pred && window.__pw.world.map.id === 'brackenford', null, { timeout: 120000 });
await p.evaluate(() => {
  const r = window.__pw.renderer; window.__pw.game.introCam = null;
  document.querySelectorAll('#hud').forEach((e) => { e.style.visibility = 'hidden'; });
  const orig = r.render.bind(r); r.render = (dt) => { r.camera.position.set(-55, 1.6, -1); r.camera.lookAt(-49, -0.8, -5); r.camera.updateMatrixWorld(); orig(dt, false); };
});
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
for (const id of [14, 15, 16]) await dev({ piece: id, hx: -47, hz: -5.5 });
const files = [];
for (let i = 0; i < 6; i++) { await p.waitForTimeout(i === 0 ? 400 : 900); const f = `tools/scratch/out/rails-${i}.png`; await p.screenshot({ path: f }); files.push(f); }
console.log('errors', errs.join(' | ') || 'none', 'falling', await p.evaluate(() => window.__pw.renderer.pieces.falling.size));
await b.close(); srv.kill('SIGTERM');
execSync(`ffmpeg -y -loglevel error ${files.map((f) => `-i ${f}`).join(' ')} -filter_complex "${files.map((_, i) => `[${i}:v]scale=500:281[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % 2) * 500}_${Math.floor(i / 2) * 281}`).join('|')}" tools/scratch/out/rails.png`);
setTimeout(() => process.exit(0), 300);
