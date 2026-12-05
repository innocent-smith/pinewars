// Drizzle in the fort yard: wet ground, puddles, and the paw prints left by walking. WX=fair for a dry look.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/wet';
const WX = process.env.WX || 'drizzle';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate((wx) => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; window.__pw.renderer.setWeather(wx); }, WX);
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: 1.2, z: 40, y: 4 }));
await p.waitForTimeout(600);
console.log(await p.evaluate(() => 'after tp ' + [window.__pw.game.pred.x, window.__pw.game.pred.y, window.__pw.game.pred.z].map((v) => v.toFixed(1)) + ' team ' + window.__pw.game.myTeam()));
// Walk a few metres north-west, then turn round to look at the trail.
await p.evaluate(() => { const g = window.__pw.game; g.yaw = 0; g.pitch = -0.2; window.__pw.input.keys.KeyW = true; });
await p.waitForTimeout(+(process.env.WALK || 7000));
await p.evaluate(() => { window.__pw.input.keys.KeyW = false; const g = window.__pw.game; g.yaw += Math.PI; g.pitch = -0.6; });
await p.waitForTimeout(400);
await p.screenshot({ path: OUT + '-0.png' });
await p.evaluate(() => { const g = window.__pw.game; g.pitch = -0.25; });
await p.waitForTimeout(300);
await p.screenshot({ path: OUT + '-1.png' });
console.log(await p.evaluate(() => { const fx = window.__pw.renderer.fx; return 'prints on: ' + fx.printList.filter((q) => q.on).length + ' pos ' + [window.__pw.game.pred.x, window.__pw.game.pred.z].map((v) => v.toFixed(1)); }));
await browser.close();
