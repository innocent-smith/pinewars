// Bats: stand in a cave mouth after a quiet spell and photograph them bursting out past you.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
const PORT = 3094;
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const p = await b.newPage({ viewport: { width: 1000, height: 562 } });
p.on('pageerror', (e) => errs.push('PAGE ' + e.message));
await p.addInitScript(() => { localStorage.setItem('pw.settings', JSON.stringify({ quality: 'high' })); localStorage.setItem('pw.battle', '"conquest"'); });
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#mu-mode button[data-mode="conquest"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.world.map.id === 'brackenford', null, { timeout: 120000 });
await p.waitForTimeout(2000);
const [x, y, z, tx, ty, tz] = (process.env.CAM || '35.5,1.6,37.5,35,2.4,28').split(',').map(Number);
await p.evaluate(([x, y, z, tx, ty, tz]) => {
  const r = window.__pw.renderer;
  document.querySelectorAll('#hud').forEach((e) => { e.style.visibility = 'hidden'; });
  const g = window.__pw.world.ground(x, z);
  const orig = r.render.bind(r); r.render = (dt) => { r.camera.position.set(x, g + y, z); r.camera.lookAt(tx, g + ty, tz); r.camera.updateMatrixWorld(); orig(dt, false); };
  for (const c of window.__pw.world.map.caves) c.quiet = 999;
}, [x, y, z, tx, ty, tz]);
const files = [];
for (let i = 0; i < 6; i++) { await p.waitForTimeout(+(process.env.GAP || 350)); const f = `tools/scratch/out/bats-${i}.png`; await p.screenshot({ path: f }); files.push(f); }
console.log('errors', errs.join(' | ') || 'none', await p.evaluate(() => window.__pw.renderer.cq.bats.filter((b) => b.g.visible).length));
await b.close(); srv.kill('SIGTERM');
execSync(`ffmpeg -y -loglevel error ${files.map((f) => `-i ${f}`).join(' ')} -filter_complex "${files.map((_, i) => `[${i}:v]scale=500:281[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % 2) * 500}_${Math.floor(i / 2) * 281}`).join('|')}" tools/scratch/out/bats.png`);
setTimeout(() => process.exit(0), 300);
