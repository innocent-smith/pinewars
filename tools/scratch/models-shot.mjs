import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: +(process.env.VW || 1200), height: +(process.env.VH || 1650) } });
p.on('pageerror', (e) => console.log('ERR', e.message));
const [,, team = '0', pose = 'idle', out, only = ''] = process.argv;
await p.goto(`file:///home/jake/pinewars/tools/scratch/models.html?team=${team}&pose=${pose}${only ? '&only=' + only : ''}${process.env.CLOSE ? '&close=1' : ''}${process.env.COARSE ? '&coarse=1' : ''}`);
await p.waitForFunction('window.READY', null, { timeout: 60000 });
await p.screenshot({ path: out, fullPage: true });
await browser.close();
