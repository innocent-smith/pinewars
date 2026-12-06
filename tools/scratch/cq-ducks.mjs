// The ducks (or WHAT=frogs): find them, watch from a few metres, then step in close and watch them scatter.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
const PORT = 3095;
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 400)); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const p = await b.newPage({ viewport: { width: 1000, height: 562 } });
p.on('pageerror', (e) => errs.push('PAGE ' + e.message));
await p.addInitScript(() => { localStorage.setItem('pw.settings', JSON.stringify({ quality: 'high' })); localStorage.setItem('pw.battle', '"conquest"'); });
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#mu-mode button[data-mode="conquest"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.world.map.id === 'brackenford', null, { timeout: 120000 });
await p.evaluate((what) => {
  const r = window.__pw.renderer;
  window.__who = () => (what === 'fish' ? (() => { const f = r.cq.shoal.fish.find((q) => q.live); return f ? { x: f.x, z: f.z, g: { visible: true } } : { x: 0, z: 0, g: { visible: false } }; })() : what === 'frogs' ? r.cq.frogs.find((f) => f.state === 'sit') && { x: r.cq.frogs[3].x, z: r.cq.frogs[3].z, g: { visible: true } } : { x: r.cq.ducks[0].x, z: r.cq.ducks[0].z, g: { visible: r.cq.duck.state === 'paddle' } });
  document.querySelectorAll('#hud').forEach((e) => { e.style.visibility = 'hidden'; });
  // A camera that hangs back from the ducks at a set distance, on the bank side.
  window.__cam = { d: 9, fixed: null };
  const orig = r.render.bind(r);
  r.render = (dt) => {
    const D = window.__who(), C = window.__cam;
    if (!C.fixed && D.g.visible) { const R = window.__pw.world.map.river, dz = Math.sign(D.z - R.rz(D.x)) || 1; C.fixed = [D.x + 5, D.z - dz * 7.5, D.x, D.z]; }
    if (C.fixed) { const [x, z, tx, tz] = C.fixed, g = window.__pw.world.ground(x, z); r.camera.position.set(x, Math.max(g, -1) + 1.6, z); r.camera.lookAt(tx, -0.9, tz); r.camera.updateMatrixWorld(); }
    orig(dt, false);
  };
}, process.env.WHAT || 'ducks');
await p.waitForTimeout(1500);
const files = [];
const sd0 = await p.evaluate(() => window.__pw.renderer.cq.duck.sd);
console.log('home bank before', sd0);
const shot = async (n) => { const f = `tools/scratch/out/ducks-${n}.png`; await p.screenshot({ path: f }); files.push(f); };
await shot(0); await p.waitForTimeout(1200); await shot(1);
// Step in close: the camera moves to 4 m (it counts as someone near).
await p.evaluate((what) => { const D = window.__who(), C = window.__cam; C.fixed = what === 'frogs' ? [D.x + 1.2, C.fixed[1] + (D.z - C.fixed[1]) * 0.7, D.x, D.z] : [D.x + 2.5, C.fixed[1] + (D.z - C.fixed[1]) * 0.55, D.x, D.z]; }, process.env.WHAT || 'ducks');
for (let i = 2; i < 6; i++) { await p.waitForTimeout(+(process.env.GAP || 450)); await shot(i); }
console.log('errors', errs.join(' | ') || 'none', await p.evaluate((what) => JSON.stringify(what === 'frogs' ? window.__pw.renderer.cq.frogs.map((f) => f.state) : what === 'ducks' ? (({ sd, v, flee }) => ({ sd, v: +v.toFixed(2), flee: +flee.toFixed(1) }))(window.__pw.renderer.cq.duck) : 'ok'), process.env.WHAT || 'ducks'));
await b.close(); srv.kill('SIGTERM');
execSync(`ffmpeg -y -loglevel error ${files.map((f) => `-i ${f}`).join(' ')} -filter_complex "${files.map((_, i) => `[${i}:v]scale=500:281[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % 2) * 500}_${Math.floor(i / 2) * 281}`).join('|')}" tools/scratch/out/ducks.png`);
setTimeout(() => process.exit(0), 300);
