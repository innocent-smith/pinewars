// First-person mending: each creature at the top and bottom of a hammer blow.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { execSync } from 'node:child_process';
const S = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad', W = 560, H = 315;
execSync('npx esbuild tools/scratch/vm-test.js --bundle --format=esm --outfile=tools/scratch/vm-test.bundle.js --log-level=error', { cwd: '/home/jake/pinewars' });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage({ viewport: { width: W, height: H } }); pg.on('pageerror', (e) => console.log('ERR', e.message));
await pg.goto('file:///home/jake/pinewars/tools/scratch/vm-test.html'); await pg.waitForFunction('window.READY');
const files = [];
for (const sp of ['wolf', 'badger', 'hare', 'fox', 'mole']) for (const end of [1 / 2.9 * 1.5, 1 / 2.9 * 1.8]) {
  const fr = [[0.1, {}]]; for (let i = 0; i <= 10; i++) fr.push([1 + end * (i / 10), { build: 3 }]);
  fr.splice(1, 0, [0.98, {}]);
  await pg.evaluate(([s, f]) => window.shot(s, f), [sp, fr]); const f = `${S}/mv-${sp}-${files.length % 2}.png`; await pg.screenshot({ path: f }); files.push(f);
}
await pg.evaluate(([s, f]) => window.shot(s, f), ['fox', [[0.1, {}], [1, { build: 3 }], [1.5, { build: 3 }], [1.7, {}], [2.2, {}]]]); await pg.screenshot({ path: `${S}/mv-after.png` }); files.push(`${S}/mv-after.png`);
await b.close();
execSync(`ffmpeg -loglevel error -y ${files.map((f) => '-i ' + f).join(' ')} -filter_complex "xstack=inputs=${files.length}:fill=black:layout=${files.map((_, i) => `${(i % 4) * W}_${Math.floor(i / 4) * H}`).join('|')}" -frames:v 1 ${S}/mv-sheet.png`);
