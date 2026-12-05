// Force drizzle and look at the ground ahead for the splash rings.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/rv';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; window.__pw.renderer.setWeather('drizzle'); const g = window.__pw.game; g.pitch = -0.45; });
await p.waitForTimeout(1500);
for (let i = 0; i < 2; i++) { await p.screenshot({ path: OUT + '-' + i + '.png' }); await p.waitForTimeout(200); }
console.log(await p.evaluate(() => window.__pw.renderer.splashes.slice(0, 3).map((d) => [d.t.toFixed(2), d.x.toFixed(1), d.z.toFixed(1)]).join(' | ') + ' cam ' + window.__pw.renderer.camera.position.toArray().map((v) => v.toFixed(1))));
await browser.close();
