import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('file:///home/jake/pinewars/tools/scratch/anim-pop.html'); await p.waitForFunction('window.READY');
for (const sp of ['wolf', 'badger', 'hare', 'mole']) {
  const r = await p.evaluate((sp) => ({ single: pops(sp, (i) => i === 5, 1.5), combo: pops(sp, (i) => i % 6 === 0 && i < 60, 3), lunge: pops(sp, (i) => i > 5 && i < 35, 2.5) }), sp);
  console.log(sp, JSON.stringify(r));
}
await browser.close();
