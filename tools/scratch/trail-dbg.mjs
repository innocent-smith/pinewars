import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => console.log(m.text()));
await p.goto('file:///home/jake/pinewars/tools/scratch/vm-test.html');
await p.waitForFunction('window.READY');
await p.evaluate(() => {
  const frames = []; for (let i = 0; i <= 14; i++) frames.push([1 + i / 60, { swing: i / 60, swingN: 0 }]);
  window.shot('wolf', frames);
});
await browser.close();
