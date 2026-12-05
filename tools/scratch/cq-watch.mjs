// Watch a bots' Conquest battle: the camera follows a different creature for each shot, from just behind it.
// node tools/scratch/cq-watch.mjs <tag> [shots] [quality]
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
const [,, tag = 'watch', N = '8', quality = 'high'] = process.argv;
const PORT = 3097;
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
let log = ''; srv.stdout.on('data', (d) => { log += d; });
await new Promise((r) => { const t = setInterval(() => { if (/listening/.test(log)) { clearInterval(t); r(); } }, 100); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const p = await b.newPage({ viewport: { width: 1000, height: 562 } });
p.on('pageerror', (e) => errs.push('PAGE ' + e.message));
await p.addInitScript((q) => { localStorage.setItem('pw.settings', JSON.stringify({ quality: q })); }, quality);
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#mu-mode button[data-mode="conquest"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.world.map.id === 'brackenford', null, { timeout: 120000 });
await p.evaluate(() => { window.__pw.net.send({ t: 'dev', live: 1 }); window.__pw.renderer.setWeather('fair'); document.querySelector('#hud').style.visibility = 'hidden'; });
// Put me out of the way so the bots fight among themselves.
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: 70, z: 70, y: 12 }));
const files = [];
for (let i = 0; i < +N; i++) {
  await p.waitForTimeout(9000);
  const who = await p.evaluate((i) => {
    const r = window.__pw.renderer, avs = [...r.avatars.entries()].filter(([, a]) => a.group.visible && a.deadAt < 0);
    if (!avs.length) return `none: avatars ${r.avatars.size}, active ${window.__pw.game.active}, snaps ${window.__pw.game.snaps.length}, alive ${window.__pw.game.self && window.__pw.game.self.alive}, phase ${window.__pw.game.g && window.__pw.game.g[2]}`;
    const [id, a] = avs[(i * 5) % avs.length];
    window.__pw.view = () => {
      const g = a.group.position, yaw = a.group.rotation.y;
      r.camera.position.set(g.x + Math.sin(yaw) * 3.6, g.y + 2.0, g.z + Math.cos(yaw) * 3.6);
      r.camera.lookAt(g.x - Math.sin(yaw) * 4, g.y + 1.0, g.z - Math.cos(yaw) * 4);
    };
    if (!r._wrapped) { r._wrapped = true; const orig = r.render.bind(r); r.render = (dt, vm) => { window.__pw.view && window.__pw.view(); orig(dt, false); }; }
    return `${id} ${a.sp} at ${a.group.position.x.toFixed(0)},${a.group.position.z.toFixed(0)}`;
  }, i);
  await p.evaluate(() => new Promise((res) => { let n = 0; const f = () => (++n >= 3 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  const f = `tools/scratch/out/cqw-${tag}-${i}.png`; await p.screenshot({ path: f }); files.push(f);
  console.log(i, who);
}
console.log('errors', [...new Set(errs)].join(' | ') || 'none');
await b.close(); srv.kill('SIGTERM');
execSync(`ffmpeg -y -loglevel error ${files.map((f) => `-i ${f}`).join(' ')} -filter_complex "${files.map((_, i) => `[${i}:v]scale=500:281[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % 2) * 500}_${Math.floor(i / 2) * 281}`).join('|')}" tools/scratch/out/cqw-${tag}.png`);
setTimeout(() => process.exit(0), 300);
