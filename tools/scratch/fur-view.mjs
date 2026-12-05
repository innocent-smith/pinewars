// Fur tufts flying off a creature in front of the camera.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/fur';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; });
await p.waitForTimeout(600);
await p.evaluate(() => {
  const r = window.__pw.renderer, c = r.camera.position, g = window.__pw.game, f = [-Math.sin(g.yaw), -Math.cos(g.yaw)];
  const x = c.x + f[0] * 2.2, z = c.z + f[1] * 2.2;
  r.fx.fur(x - 0.5, c.y - 0.2, z, '#d4702b', 5, -f[1], f[0]);
  r.fx.fur(x + 0.5, c.y - 0.2, z, '#8f949c', 5, f[1], -f[0]);
});
await p.waitForTimeout(120);
await p.screenshot({ path: OUT + '-0.png' });
await browser.close();
