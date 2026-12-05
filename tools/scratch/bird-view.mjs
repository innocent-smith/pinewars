// Startled birds: burst a flock out of the tree nearest the view and screenshot it.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/bird';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred, null, { timeout: 40000 });
const info = await p.evaluate(() => {
  window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0;
  const g = window.__pw.game, me = g.pred;
  const t = window.__pw.world.map.trees.map((t) => [t, Math.hypot(t.x - me.x, t.z - me.z)]).filter(([, d]) => d > 6 && d < 30).sort((a, b) => a[1] - b[1])[0][0];
  g.yaw = Math.atan2(-(t.x - me.x), -(t.z - me.z)); g.pitch = 0.25;
  window.__tree = t;
  return [t.x, t.z];
});
await p.waitForTimeout(600);
await p.evaluate(() => { const t = window.__tree, g = window.__pw.game, me = g.pred; const rx = Math.cos(g.yaw), rz = -Math.sin(g.yaw); window.__pw.renderer.fx.birds(t.x, t.y + 3.5 * t.s, t.z, t.x - rx * 6, t.z - rz * 6, 5); });
for (let i = 1; i <= 3; i++) { await p.waitForTimeout(300); await p.screenshot({ path: OUT + '-' + i + '.png' }); }
await browser.close();
