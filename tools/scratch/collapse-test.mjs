import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/col';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; });
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: -9, z: 8, y: 9 }));
await p.waitForTimeout(1500);
const info = await p.evaluate(() => {
  const w = window.__pw.world;
  const decor = w.map.decor[0];
  const roof = w.pieces[decor.on];
  const posts = w.pieces.filter((q) => q.k === 'post' && Math.abs(q.x - roof.x) < 1.3 && Math.abs(q.z - roof.z) < 1.3 && q.y < roof.y - 3).map((q) => q.id);
  window.__pw.game.yaw = Math.atan2(-(roof.x - window.__pw.game.pred.x), -(roof.z - window.__pw.game.pred.z));
  window.__pw.game.pitch = 0.2;
  return { roof: decor.on, posts };
});
console.log(JSON.stringify(info));
await p.waitForTimeout(600);
await p.screenshot({ path: OUT + '-0.png' });
for (const id of info.posts.slice(0, 3)) await p.evaluate((id) => window.__pw.net.send({ t: 'dev', piece: id }), id);
for (const [i, ms] of [[1, 150], [2, 250], [3, 300], [4, 1200]].entries ? [[1, 150], [2, 250], [3, 300], [4, 1200]] : []) { await p.waitForTimeout(ms); await p.screenshot({ path: OUT + '-' + i + '.png' }); }
console.log(await p.evaluate(() => JSON.stringify(window.__pw.renderer.pennants.map((q) => q.state))));
await browser.close();
