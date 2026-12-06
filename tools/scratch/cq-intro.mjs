// The opening fly-over at the start of a Conquest battle: frames through it, nothing pressed.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
const PORT = 3097;
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 400)); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1000, height: 562 } });
const errs = []; p.on('pageerror', (e) => { if (!/Pointer Lock/.test(e.message)) errs.push(e.message); });
await p.addInitScript((q) => { localStorage.setItem('pw.settings', JSON.stringify({ quality: q })); localStorage.setItem('pw.battle', '"conquest"'); localStorage.setItem('pw.cqTip', '1'); }, process.env.Q || 'medium');
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#mu-mode button[data-mode="conquest"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.introCam || (window.__pw.game.active && window.__pw.world.map.id === 'brackenford'), null, { timeout: 120000 });
const files = [];
if (process.env.POSE) {
  // Pose the fly-over at set moments (headless frames are too slow to watch it run).
  await p.waitForFunction(() => window.__pw.game.pred, null, { timeout: 60000 });
  for (const [i, t] of [0.3, 1.5, 2.7, 3.9, 5.1, 6.6].entries()) {
    await p.evaluate((t) => { window.__pw.game.introCam = { t, dur: 7.6 }; document.body.classList.add('endcam'); }, t);
    await p.evaluate(() => new Promise((res) => { let n = 0; const f = () => (++n >= 2 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
    const f = `tools/scratch/out/intro-${i}.png`; await p.screenshot({ path: f }); files.push(f);
  }
}
if (process.env.SKIP) {
  // Cut the fly-over short partway and measure how far the view moves each frame after (it should glide, not jump).
  await p.waitForFunction(() => window.__pw.game.pred, null, { timeout: 60000 });
  console.log('skip', await p.evaluate(async () => {
    const g = window.__pw.game, c = window.__pw.renderer.camera.position, raf = () => new Promise((r) => requestAnimationFrame(r));
    g.introCam = { t: 3, dur: 7.6 }; await raf(); await raf();
    const start = c.clone(); g.introCam.skip = g.introCam.t;
    let last = c.clone(), worst = 0, n = 0;
    while (g.introCam && n < 80) { await raf(); worst = Math.max(worst, c.distanceTo(last)); last = c.clone(); n++; }
    return `from ${start.toArray().map((v) => v.toFixed(0))} over ${n} frames, biggest step ${worst.toFixed(2)} m, total ${start.distanceTo(c).toFixed(1)} m`;
  }));
}
for (let i = 0; i < (process.env.POSE || process.env.SKIP ? 0 : 6); i++) {
  const f = `tools/scratch/out/intro-${i}.png`; await p.screenshot({ path: f }); files.push(f);
  console.log(i, await p.evaluate(() => { const g = window.__pw.game, c = window.__pw.renderer.camera.position; return JSON.stringify({ intro: !!g.introCam, t: g.introCam ? g.introCam.t.toFixed(1) : null, cam: [c.x, c.y, c.z].map((v) => v.toFixed(0)), phase: g.g && g.g[2] }); }));
  await p.waitForTimeout(+(process.env.GAP || 1000));
}
console.log('errors', errs.join(' | ') || 'none');
await b.close(); srv.kill('SIGTERM');
execSync(`ffmpeg -y -loglevel error ${files.map((f) => `-i ${f}`).join(' ')} -filter_complex "${files.map((_, i) => `[${i}:v]scale=500:281[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % 2) * 500}_${Math.floor(i / 2) * 281}`).join('|')}" tools/scratch/out/intro.png`);
setTimeout(() => process.exit(0), 300);
