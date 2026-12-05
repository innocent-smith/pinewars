// Grass parting: a fake creature standing 2.5 m ahead in the grass, then the same view without it.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/grass';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred, null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; window.__pw.net.send({ t: 'dev', x: -30, z: 44, y: 3 }); });
await p.waitForTimeout(1500);
// Find the grass tuft nearest a point ahead and park the fake feet on it.
const info = await p.evaluate(() => {
  const r = window.__pw.renderer, g = window.__pw.game, me = g.pred;
  const grass = r.scene.children.find((m) => m.isInstancedMesh && m.material.customProgramCacheKey && m.material.customProgramCacheKey() === 'pw-grass2');
  const M = new (r.camera.matrix.constructor)(), best = { d: 99 };
  for (let i = 0; i < grass.count; i++) { grass.getMatrixAt(i, M); const x = M.elements[12], z = M.elements[14], d = Math.hypot(x - me.x, z - me.z); if (d > 2.2 && d < 3.5 && Math.abs(d - 2.8) < best.d) Object.assign(best, { d: Math.abs(d - 2.8), x, z }); }
  window.__feet = [best.x + 0.25, 0, best.z + 0.1];
  const orig = r.render.bind(r);
  r.render = (dt, vm) => { r.selfFeet = window.__feet ? [window.__feet[0], me.y, window.__feet[2]] : null; for (const a of r.avatars.values()) a.group.visible = false; return orig(dt, vm); };
  g.yaw = Math.atan2(-(best.x - me.x), -(best.z - me.z)); g.pitch = -0.42;
  return best;
});
console.log(JSON.stringify(info));
await p.waitForTimeout(800);
await p.screenshot({ path: OUT + '-on.png' });
await p.evaluate(() => { window.__feet = null; });
await p.waitForTimeout(800);
await p.screenshot({ path: OUT + '-off.png' });
await browser.close();
