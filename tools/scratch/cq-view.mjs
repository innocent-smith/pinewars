// Conquest at Brackenford: starts a quick Conquest battle on a local server and photographs it.
// node tools/scratch/cq-view.mjs <tag> [quality] [spots,comma,list] [tod]
// Spots are scenery views from set places (the camera is moved, the battle carries on); 'fp' is your own view.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
const [,, tag = 'cq', quality = 'high', only = '', tod = ''] = process.argv;
const PORT = 3093;
const srv = spawn('node', ['server/index.js'], { cwd: process.env.ROOT || '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 600)); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const p = await b.newPage({ viewport: { width: 1000, height: 562 } });
p.on('pageerror', (e) => errs.push('PAGE ' + e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
p.on('console', (m) => { if (m.type() === 'error' || /THREE/.test(m.text())) errs.push(m.text().slice(0, 300)); });
await p.addInitScript((q) => { localStorage.setItem('pw.settings', JSON.stringify({ quality: q })); localStorage.setItem('pw.battle', '"conquest"'); }, quality);
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick');
await p.click('#mu-mode button[data-mode="conquest"]');
await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.world.map.id === 'brackenford', null, { timeout: 120000 });
await p.waitForTimeout(4000);
if (tod) await p.evaluate((t) => window.__pw.renderer.setTimeOfDay(+t, true), tod);
await p.evaluate((w) => window.__pw.renderer.setWeather(w), process.env.WX || 'fair');
const files = [];
const shot = async (name) => { const f = `tools/scratch/out/cq-${tag}-${name}.png`; await p.screenshot({ path: f }); files.push(f); };
// [name, camera x, y, z, look at x, y, z]
const SPOTS = [
  ['fp', null],
  ['over', 0, 60, 70, 0, 0, 0],
  ['isle', 9, 5, 24, 0, 1, 0],
  ['isle2', -16, 3.5, -2, 0, 1, 0],
  ['stone', 9, 1.2, 13, 0, 0.2, 7],
  ['wood', -38, 2.2, 13, -47, 0, -4],
  ['woodon', -47, 1.9, 9, -47, 1.2, -10],
  ['mill', -30, 3, 0, -39, 1, 6],
  ['cave', 36, 2.5, 50, 35, 1.5, 34],
  ['inside', 35.5, 1.5, 36, 35, 1.2, 28],
  ['chamber', 31.5, 1.6, 29, 38, 1.0, 30.5],
  ['camp', 0, 4, 44, 0, 2, 62],
  ['north', 0, 30, -80, 0, 0, -20],
  ['heron', 10, 1.8, 4.5, 6.4, 1.6, 1.3],
  ['millyard', -36, 1.9, 15.5, -39, 0.8, 9],
  ['millE', 36, 1.9, -15.5, 39, 0.8, -9],
  ['caveD', -36, 2.5, -50, -35, 1.5, -34],
  ['insideD', -35.5, 1.5, -36, -35, 1.2, -28],
  ['wake', -56, 1.4, -2, -47, -0.6, -4.3],
  ['wake2', -6, 1.2, 9.5, 3, -0.6, 10],
  ['mouth', 37.5, 1.8, 13, 37, 2.5, 21],
  ['west', -40, 1.8, 14, -110, 0, 0],
  ['east', 52, 1.8, -8, 110, 2, 8],
  ['south', -20, 2, 40, -40, 3, 110],
  // At eye height (a negative height is that far above the ground), along the routes players walk.
  ['e-camp', 0, -1.7, 52, 0, 1, 20],
  ['e-road', -14, -1.7, 44, -33, 1, 15],
  ['e-cavepath', 18, -1.7, 48, 34, 2, 40],
  ['e-bank', -20, -1.7, 18, 0, 0, 5],
  ['e-yard', -33, -1.7, 20, -40, 1, 4],
  ['e-isle', 0, -1.7, 3, 0, 1, -20],
  ['e-woodbr', -47, -1.7, 12, -47, 1, -20],
  ['e-dusk', 0, -1.7, 30, 0, 1, 0],
  ['e-sign', 3.5, -1.7, 47.6, 4.5, 1.7, 50.5],
  ['e-signb', 2.6, -1.6, 52.2, 4.5, 1.7, 50.5],
  ['e-sign2', 6.5, -1.7, 26, 5.2, 1.6, 21.5],
  ['e-bunting', 0, -1.4, 57, -3, 3.2, 67],
  ['e-webs', 38.3, -1.6, 29.8, 40.5, 3.1, 27.5],
  ['e-candles', 3.4, -1.3, 2.6, 5.7, 0.25, 1.35],
  ['e-weir', 52, -1.7, 12, 60, -1, 4],
  ['e-weirbr', 49.3, 2.7, 4.4, 60, -1.1, 4.2],
  ['e-fire', 2.5, -1.5, 59.5, 0, 0.6, 63],
  ['e-pool', 33.5, -1.7, 31.5, 37, 0, 29.5],
  ['e-north', 0, -1.4, -57, 3, 3.2, -67],
  ['e-shed', -26.2, -1.6, 13.4, -26.6, 0.5, 9.2],
  ['e-mouthl', 39, -1.7, 44, 36, 1.4, 38.5],
  ['e-signn', -2.5, -1.7, -47.6, -4.5, 1.7, -50.5],
  ['e-boat', -31, 6, 4.5, -32, -1.0, -0.5],
  ['e-millin', -39.5, -1.6, 8.3, -38.5, 0.6, 4.3],
  ['e-milldoor', -39, -1.7, 13, -39, 0.8, 6],
].filter((s) => !only || only.split(',').includes(s[0]));
for (const [n, x, y, z, tx, ty, tz] of SPOTS) {
  if (x == null) { await p.waitForTimeout(800); await shot(n); continue; }
  await p.evaluate(([x, y, z, tx, ty, tz]) => {
    const r = window.__pw.renderer;
    if (y < 0) { const g = window.__pw.world.ground(x, z); y = g - y; ty += g; }
    document.querySelectorAll('#hud').forEach((e) => { e.style.visibility = 'hidden'; });
    window.__pw.view = () => { r.camera.position.set(x, y, z); r.camera.lookAt(tx, ty, tz); r.camera.updateMatrixWorld(); };
    if (!r._wrapped) { r._wrapped = true; const orig = r.render.bind(r); r.render = (dt, vm) => { window.__pw.view && window.__pw.view(); orig(dt, false); }; }
  }, [x, y, z, tx, ty, tz]);
  // (Headless drawing is slow: wait for two fresh frames.)
  await p.evaluate(() => new Promise((res) => { let n = 0; const f = () => (++n >= 3 ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  await shot(n);
}
if (process.env.DIAG) console.log(await p.evaluate(() => { const r = window.__pw.renderer, out = {}; r.scene.traverse((o) => { if (!(o.isMesh || o.isSprite || o.isPoints || o.isLine) || !o.visible) return; let p = o, vis = true; while (p) { if (!p.visible) vis = false; p = p.parent; } if (!vis) return; const k = (o.isSprite ? 'sprite:' : o.isPoints ? 'points:' : o.isInstancedMesh ? 'inst:' : 'mesh:') + (o.name || (o.parent && o.parent.name) || o.material.type); out[k] = (out[k] || 0) + 1; }); return JSON.stringify(Object.entries(out).sort((a, b) => b[1] - a[1]).slice(0, 25)); }));
if (process.env.COUNT) console.log('scenery objects', await p.evaluate(() => { let n = 0, sprites = 0; window.__pw.renderer.mapRoot.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.visible) { n++; if (o.isSprite) sprites++; } }); return JSON.stringify({ n, sprites }); }));
const info = await p.evaluate(() => ({ calls: window.__pw.renderer.renderer.info.render.calls, tris: window.__pw.renderer.renderer.info.render.triangles, hud: document.querySelector('#cq-flags')?.children.length }));
console.log('errors', [...new Set(errs)].join(' | ') || 'none', 'shots', files.length, JSON.stringify(info));
await b.close(); srv.kill('SIGTERM');
if (files.length > 1) execSync(`ffmpeg -y -loglevel error ${files.map((f) => `-i ${f}`).join(' ')} -filter_complex "${files.map((_, i) => `[${i}:v]scale=500:281[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % 2) * 500}_${Math.floor(i / 2) * 281}`).join('|')}" tools/scratch/out/cq-${tag}.png`);
setTimeout(() => process.exit(0), 300);
