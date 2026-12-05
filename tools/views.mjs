// Visit viewpoints in a running match and screenshot each: node tools/views.mjs '[[x,z,yaw,pitch,"name"],...]'
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = process.env.OUT || '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/view';
const views = JSON.parse(process.argv[2]);
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: +(process.env.W || 1000), height: +(process.env.H || 562) } });
if (process.env.TOD) await p.addInitScript((v) => { window.__TOD = +v; }, process.env.TOD);
if (process.env.WX) await p.addInitScript((v) => { window.__WX = v; }, process.env.WX);
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.evaluate(() => { document.querySelector('#name').value = 'Viewer'; });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 40000 });
await p.evaluate(() => { window.__pw.input.locked = true; document.querySelector('#hud').style.opacity = 0; if (window.__TOD) window.__pw.renderer.setTimeOfDay(window.__TOD, true); });
for (const [x, z, yaw, pitch, name, y] of views) {
  await p.evaluate(([x, z, y]) => window.__pw.net.send({ t: 'dev', x, z, y: y ?? 12 }), [x, z, y]);
  await p.waitForTimeout(1600);
  await p.evaluate(([yaw, pitch]) => { window.__pw.game.yaw = yaw; window.__pw.game.pitch = pitch; if (window.__WX) window.__pw.renderer.setWeather(window.__WX); if (window.__TOD) window.__pw.renderer.setTimeOfDay(window.__TOD, true); }, [yaw, pitch]);
  await p.waitForTimeout(700);
  await p.screenshot({ path: `${OUT}-${name}.png` });
}
await browser.close();
