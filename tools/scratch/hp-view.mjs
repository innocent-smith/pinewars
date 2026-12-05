import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred, null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; });
await p.waitForTimeout(1500);
await p.evaluate(() => {
  const g = window.__pw.game, r = window.__pw.renderer, pr = g.pred;
  let best = null, bd = 1e9;
  for (const a of r.avatars.values()) { const d = Math.hypot(a.group.position.x - pr.x, a.group.position.z - pr.z); if (d < bd && d > 1.5) { bd = d; best = a; } }
  if (best) { g.yaw = Math.atan2(-(best.group.position.x - pr.x), -(best.group.position.z - pr.z)); g.pitch = -0.05; setInterval(() => r.showHealth(best.id), 200); }
});
await p.waitForTimeout(900);
await p.screenshot({ path: '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/hpbar.png' });
await browser.close();
