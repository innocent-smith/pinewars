// Draw calls, triangles, and the JavaScript cost of a frame (with the GPU call stubbed out), per quality, in a live battle.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs'; import { spawn } from 'node:child_process';
const PORT = 3064; const srv = spawn('node', ['server/index.js'], { cwd: process.env.ROOT || '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } }); await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.split('\n')[0]); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const q of ['high', 'low']) {
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((qq) => { localStorage.setItem('pw.settings', JSON.stringify({ quality: qq })); }, q);
  await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' }); await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 90000 });
  await p.click('#btn-quick'); await p.click('#btn-mu-go'); await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g?.[2] === 'live', null, { timeout: 90000 });
  await p.evaluate(() => { const g = window.__pw.game; g.input.sample = () => ({ dyaw: 0, dpitch: 0, mx: 0, mz: 0, attack: false, block: false, jump: false, ability: false, build: false }); g.yaw = 0; window.__pw.net.send({ t: 'dev', x: 2, z: 12, y: 8 }); }); await p.waitForTimeout(9000);
  const r = await p.evaluate(() => {
    const R = window.__pw.renderer, gl = R.renderer; gl.info.autoReset = false; gl.info.reset(); R.render(0.016, true); const i = { calls: gl.info.render.calls, tris: gl.info.render.triangles, geos: gl.info.memory.geometries, tex: gl.info.memory.textures };
    // JavaScript only: the frame without drawing.
    const real = gl.render, realC = gl.clear; gl.render = () => {}; gl.clear = () => {}; window.__raf = requestAnimationFrame; const t = []; const g = window.__pw.game;
    for (let k = 0; k < 240; k++) { const a = performance.now(); g.frame(0.0167); t.push(performance.now() - a); }
    gl.render = real; gl.clear = realC; t.sort((x, y) => x - y); return { ...i, jsP50: t[120].toFixed(2), jsP95: t[228].toFixed(2), jsMax: t[239].toFixed(1), avatars: R.avatars.size };
  });
  // Where the JS goes: piece by piece.
  const parts = await p.evaluate(() => { const R = window.__pw.renderer, g = window.__pw.game, gl = R.renderer; const real = gl.render, rc = gl.clear; gl.render = () => {}; gl.clear = () => {}; const tm = (n, f, N = 120) => { const a = performance.now(); for (let i = 0; i < N; i++) f(); return n + ' ' + ((performance.now() - a) / N).toFixed(3); }; const o = [tm('drawOthers', () => g.drawOthers()), tm('render', () => R.render(0.0167, true)), tm('pieces', () => R.pieces.update(0.0167)), tm('fx', () => R.fx.update(0.0167, R.camera)), tm('ribbons', () => { R.ribbons.t = 1; R.ribbons.update(0.016, R.t, 0.3, null, { x: 0, z: 54 }, R.ribbons.mesh.material.color.clone()); }), tm('viewmodel', () => R.viewmodel.update(g.pred || { build: -1 }, 0, R.t)), tm('hud', () => g.updateHud())]; gl.render = real; gl.clear = rc; return o; }).catch((e) => e.message);
  console.log(q, JSON.stringify(r), JSON.stringify(parts), errs.join('|') || ''); await p.close();
}
await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 600);
