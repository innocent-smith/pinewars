// A strip of first-person frames while running, to see the arms pump (SP env: species).
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { execSync } from 'node:child_process';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/vmrun';
const SP = process.env.SP || 'wolf';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 480, height: 270 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('file:///home/jake/pinewars/tools/scratch/vm-test.html');
await p.waitForFunction('window.READY');
const files = [];
// Warm the run blend up for a second of frames, then take shots a quarter stride apart.
for (let i = 0; i < 6; i++) {
  const t1 = 1 + i * (Math.PI / 9.5) * 0.5;
  const frames = []; for (let t = 0; t <= t1; t += 1 / 30) frames.push([t, { moving: 1 }]);
  frames.push([t1, { moving: 1 }]);
  await p.evaluate(([sp, fr]) => window.shot(sp, fr), [SP, frames]);
  const f = `${OUT}-${i}.png`; await p.screenshot({ path: f }); files.push(f);
}
await browser.close();
execSync(`node /home/jake/pinewars/tools/tile.mjs ${OUT}-sheet.png 3 480 270 ${files.join(' ')}`);
