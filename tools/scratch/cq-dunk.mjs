// Someone knocked into the river at Brackenford: watch the splash and the body carried off downstream.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
const [,, tag = 'dunk'] = process.argv;
const PORT = 3098;
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
let log = ''; srv.stdout.on('data', (d) => { log += d; });
await new Promise((r) => { const t = setInterval(() => { if (/listening/.test(log)) { clearInterval(t); r(); } }, 100); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const p = await b.newPage({ viewport: { width: 1000, height: 562 } });
p.on('pageerror', (e) => errs.push('PAGE ' + e.message));
await p.addInitScript(() => { localStorage.setItem('pw.settings', JSON.stringify({ quality: 'high' })); });
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#mu-mode button[data-mode="conquest"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.world.map.id === 'brackenford', null, { timeout: 120000 });
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
await dev({ live: 1 }); await p.evaluate(() => window.__pw.renderer.setWeather('fair'));
await p.waitForTimeout(2000);
// Stand on the south bank facing the river; a foe is set down in front, over deep water, and falls in.
const at = await p.evaluate(() => { const m = window.__pw.world.map, x = 22; return { x, z: m.river.zAt(x, m.river.halfW(x) + 3.6), zw: m.river.zAt(x, m.river.halfW(x) - 2) }; });
await dev({ x: at.x, z: at.z, y: 2 });
await dev({ away: 'foes' });
await p.waitForTimeout(2500);
await p.evaluate((at) => {
  const g = window.__pw.game, r = window.__pw.renderer; g.yaw = 0; g.pitch = 0;
  document.querySelector('#hud').style.visibility = 'hidden';
  window.__pw.view = () => { r.camera.position.set(at.x + 4, 3.2, at.z + 3); r.camera.lookAt(at.x - 5, -1, at.zw); };
  const orig = r.render.bind(r); r.render = (dt, vm) => { window.__pw.view(); orig(dt, false); };
}, at);
await dev({ near: 'foe', d: 4.2, ang: 0, still: true });
const files = [];
for (let i = 0; i < 6; i++) { await p.waitForTimeout(800); console.log(await p.evaluate(() => { const r = window.__pw.renderer, out = []; for (const a of r.avatars.values()) if (a.drift) out.push(`drift ${a.group.position.x.toFixed(1)},${a.group.position.y.toFixed(2)},${a.group.position.z.toFixed(1)} visible ${a.group.visible}`); return out.join(' | ') || 'no drifting body'; })); }
for (let i = 0; i < 4; i++) { await p.waitForTimeout(1200); const f = `tools/scratch/out/dunk-${tag}-${i}.png`; await p.screenshot({ path: f }); files.push(f); }
console.log('errors', [...new Set(errs)].join(' | ') || 'none');
console.log(log.split('\n').filter((l) => /CRASH/.test(l)).join('\n') || 'server clean');
await b.close(); srv.kill('SIGTERM');
execSync(`ffmpeg -y -loglevel error ${files.map((f) => `-i ${f}`).join(' ')} -filter_complex "${files.map((_, i) => `[${i}:v]scale=500:281[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=0_0|500_0|0_281|500_281" tools/scratch/out/dunk-${tag}.png`);
setTimeout(() => process.exit(0), 300);
