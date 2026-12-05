import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; });
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: -12, z: -1.5, y: 9 }));
await p.waitForTimeout(1500);
// Break a run of south-wall logs west of the gate, and damage the next few.
const ids = await p.evaluate(() => window.__pw.world.pieces.filter((q) => q.k === 'log' && Math.abs(q.z + 6) < 0.3 && q.x < -8 && q.x > -12).map((q) => q.id));
for (const id of ids.slice(0, 4)) await p.evaluate((id) => window.__pw.net.send({ t: 'dev', piece: id }), id);
await p.evaluate((ids) => { const w = window.__pw.world; for (const id of ids.slice(4)) { w.hp[id] = w.pieces[id].hp * 0.15; window.__pw.renderer.pieces.refresh(id); } }, ids);
await p.evaluate(() => { const g = window.__pw.game; g.yaw = 0.25; g.pitch = -0.12; });
await p.waitForTimeout(2500);
await p.screenshot({ path: '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/stumps.png' });
await browser.close();
