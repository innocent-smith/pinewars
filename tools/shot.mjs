// Screenshot a local page in headless Chromium: node tools/shot.mjs <html> <out.png> [w] [h] [waitExpr]
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const [,, page, out, w = '1400', h = '900', wait = 'window.DONE'] = process.argv;
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const p = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
p.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
p.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
await p.goto(page.startsWith('http') ? page : 'file://' + page);
try { await p.waitForFunction(wait, null, { timeout: 30000 }); } catch (e) { logs.push('wait timeout'); }
await p.waitForTimeout(+(process.env.EXTRA || 300));
await p.screenshot({ path: out, fullPage: process.env.FULL === '1' });
console.log(logs.slice(0, 30).join('\n'));
await browser.close();
