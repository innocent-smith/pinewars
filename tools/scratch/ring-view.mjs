// The capture ring with a forced progress arc (normal, then contested).
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/ring';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => {
  window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0;
  const r = window.__pw.renderer, orig = r.setCapture.bind(r);
  window.__cap = [0.45, false];
  r.setCapture = () => orig(window.__cap[0], 0, window.__cap[1]);
});
// Shoot while dropping in from high above, looking down on the ring.
for (const [i, cap] of [[0, [0.45, false]], [1, [0.8, true]]]) {
  await p.evaluate((cap) => { window.__cap = cap; const g = window.__pw.game; window.__pw.net.send({ t: 'dev', x: 5, z: -13, y: 18 }); }, cap);
  await p.waitForTimeout(450);
  await p.evaluate(() => { const g = window.__pw.game, me = g.pred || { x: 5, z: -13 }; g.yaw = Math.atan2(-(0 - me.x), -(-21 - me.z)); g.pitch = -0.95; });
  await p.waitForTimeout(150);
  await p.screenshot({ path: OUT + '-' + i + '.png' });
  await p.waitForTimeout(1500);
}
await browser.close();
