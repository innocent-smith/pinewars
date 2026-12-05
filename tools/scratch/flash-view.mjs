// Hit flash check: hold every avatar in the flash state and look at the nearest one.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/flash';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.renderer.avatars.size > 3, null, { timeout: 40000 });
await p.waitForTimeout(1500);
const look = () => p.evaluate(() => {
  window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0;
  const g = window.__pw.game, me = g.pred, r = window.__pw.renderer;
  let best = null, bd = 1e9;
  for (const a of r.avatars.values()) { if (!a.group.visible || a.id === g.me) continue; const d = Math.hypot(a.group.position.x - me.x, a.group.position.z - me.z); if (d > 1.5 && d < bd) { bd = d; best = a; } }
  g.yaw = Math.atan2(-(best.group.position.x - me.x), -(best.group.position.z - me.z)); g.pitch = -0.08;
  return [best.id, best.sp, bd.toFixed(1)];
});
console.log(JSON.stringify(await look()));
await p.waitForTimeout(400);
await p.screenshot({ path: OUT + '-0.png' });
await p.evaluate(() => { const r = window.__pw.renderer; for (const a of r.avatars.values()) a.hurtAt = r.t + 100; });
await p.waitForTimeout(400);
await p.screenshot({ path: OUT + '-1.png' });
await p.evaluate(() => { const r = window.__pw.renderer; for (const a of r.avatars.values()) a.hurtAt = -9; });
await p.waitForTimeout(400);
await p.screenshot({ path: OUT + '-2.png' });
await browser.close();
