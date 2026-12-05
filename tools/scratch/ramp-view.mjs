import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/ramp';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 1100, height: 620 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; });
await p.waitForTimeout(4000);
// Stand on top of a gate tower's roofline height, looking down the ramp.
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: 9, z: -3, y: 12 }));
await p.waitForTimeout(1500);
for (let i = 0; i < 3; i++) {
  await p.evaluate(() => { window.__pw.game.yaw = Math.PI - 0.35; window.__pw.game.pitch = -0.32; window.__pw.renderer.viewmodel.cur.group.visible = false; });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}-${i}.png` });
}
await browser.close();
