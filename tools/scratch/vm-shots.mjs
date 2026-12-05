import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { execSync } from 'node:child_process';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/vm';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await browser.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('file:///home/jake/pinewars/tools/scratch/vm-test.html');
await p.waitForFunction('window.READY');
const cases = JSON.parse(process.argv[2] || '[["wolf",{}],["badger",{}],["hare",{}],["fox",{}],["mole",{}]]');
const files = [];
for (const [i, [sp, st]] of cases.entries()) {
  await p.evaluate(([sp, st]) => window.shot(sp, st), [sp, st]);
  const f = `${OUT}-${i}.png`; await p.screenshot({ path: f }); files.push(f);
}
await browser.close();
// Tile them into one sheet with ImageMagick if present.
try { execSync(`montage ${files.join(' ')} -tile 3x -geometry +4+4 ${OUT}-sheet.png`); console.log('sheet'); } catch { console.log(files.join('\n')); }
