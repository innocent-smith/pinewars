// Prep phase at the camp: force the end-of-round cheer (your team) then the slump, looking at teammates.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/cheer';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.r.avatars.size > 2, null, { timeout: 40000 });
const aim = async () => p.evaluate(() => {
  const g = window.__pw.game, r = g.r, me = g.pred, mt = g.myTeam();
  let best = null, bd = 99;
  for (const a of r.avatars.values()) { if (a.team !== mt) continue; const d = Math.hypot(a.group.position.x - me.x, a.group.position.z - me.z); if (d > 1.5 && d < bd) { bd = d; best = a; } }
  if (best) { g.yaw = Math.atan2(-(best.group.position.x - me.x), -(best.group.position.z - me.z)); g.pitch = -0.12; }
  return 'phase ' + g.g[2] + ' nearest mate ' + bd.toFixed(1);
});
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; });
for (const [i, who] of [[0, 'mine'], [1, 'theirs']]) {
  await p.evaluate((who) => { const g = window.__pw.game; g.r.cheer = { team: who === 'mine' ? g.myTeam() : 1 - g.myTeam(), at: g.r.t }; }, who);
  console.log(await aim());
  await p.waitForTimeout(6000);
  await p.screenshot({ path: OUT + '-' + i + '.png' });
}
// Grass around your own feet, looking straight down.
await p.evaluate(() => { const g = window.__pw.game; g.r.cheer = null; g.pitch = -1.35; });
await p.waitForTimeout(500);
await p.screenshot({ path: OUT + '-2.png' });
await browser.close();
