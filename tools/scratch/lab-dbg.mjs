import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 1400, height: 800 } });
await p.goto('file:///home/jake/pinewars/dist/stylelab-local.html');
await p.waitForFunction('window.DONE');
await p.evaluate(() => window.__lab.setMode('fp'));
await p.waitForTimeout(300);
console.log(await p.evaluate(() => [...document.querySelectorAll('#ov-a canvas')].map((c) => { const r = c.getBoundingClientRect(); const d = c.getContext('2d').getImageData(0, 0, 640, 480).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return c.className + ' ' + JSON.stringify([r.x, r.y, r.width, r.height].map(Math.round)) + ' opaque=' + n + ' ' + getComputedStyle(c).transform; }).join('\n')));
await browser.close();
