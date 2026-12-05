// Force a strong gust in fair weather and look for leaves blowing past.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/wv';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 900, height: 506 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; const r = window.__pw.renderer; r.setWeather('fair'); r.t = 34.6; const g = window.__pw.game; g.yaw = Math.atan2(0.53, 0.85) + 1.2; g.pitch = 0.05; });
await p.waitForTimeout(2500);
await p.screenshot({ path: OUT + '-0.png' });
console.log(await p.evaluate(() => { const fx = window.__pw.renderer.fx; return 'wind leaves on: ' + fx.leaves.filter((l) => l.on && l.wind).length + ' t=' + window.__pw.renderer.t.toFixed(1); }));
await browser.close();
