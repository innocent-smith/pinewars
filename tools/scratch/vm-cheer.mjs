// First-person view at the end of a round: won (weapon raised), then lost (arms lowered).
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/vmc';
const SP = process.env.SP || 'wolf';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.evaluate((sp) => { try { localStorage.setItem('pw-species', sp); } catch {} }, SP);
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred, null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; window.__pw.game.pitch = 0.05; });
for (const [i, who] of [[0, 'mine'], [1, 'theirs']]) {
  await p.evaluate((who) => { const g = window.__pw.game; g.r.cheer = { team: who === 'mine' ? g.myTeam() : 1 - g.myTeam(), at: g.r.t }; }, who);
  await p.waitForTimeout(5000);
  await p.screenshot({ path: OUT + '-' + i + '.png' });
}
await browser.close();
