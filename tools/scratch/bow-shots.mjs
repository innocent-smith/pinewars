// The fox's bow in the states that matter, tiled: rest, half draw, full draw, loosed, and fetching the next arrow.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { execSync } from 'node:child_process';
const S = '/home/jake/pinewars/tools/scratch/out';
execSync('npx esbuild tools/scratch/vm-test.js --bundle --format=esm --outfile=tools/scratch/vm-test.bundle.js --log-level=error', { cwd: '/home/jake/pinewars' });
const [W, H] = (process.env.SIZE || '640x360').split('x').map(Number);
const full = [[1, {}], [1.2, { draw: 0.4 }], [1.6, { draw: 0.85 }]];
const rel = (dt) => [...full, [1.61, { draw: 0, nockT: 1.3 }], [1.61 + dt, { draw: 0, nockT: Math.max(0.001, 1.3 - dt) }]];
const all = {
  rest: [[1, {}]], half: [[1, {}], [1.2, { draw: 0.25 }]], full, loosed: rel(0.04), flick: rel(0.14), reach: rel(0.35), at: rel(0.6), down1: rel(0.85), down2: rel(1.0), down3: rel(1.1), set: rel(1.22), ready: [...rel(1.29), [3.0, {}], [3.5, {}]],
};
const want = process.argv[2] ? process.argv[2].split(',') : Object.keys(all);
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage({ viewport: { width: W, height: H } });
pg.on('pageerror', (e) => console.log('ERR', e.message));
await pg.goto('file:///home/jake/pinewars/tools/scratch/vm-test.html');
await pg.waitForFunction('window.READY');
for (const n of want) {
  await pg.evaluate(([f]) => window.shot('fox', f), [[[0.1, {}], ...all[n]]]);
  await pg.screenshot({ path: `${S}/bow-${n}.png` });
}
await b.close();
const n = want.length, cols = Math.min(3, n), rows = Math.ceil(n / cols);
execSync(`ffmpeg -loglevel error -y ${want.map((w) => `-i ${S}/bow-${w}.png`).join(' ')} -filter_complex "${want.map((_, i) => `[${i}]`).join('')}xstack=inputs=${n}:fill=black:layout=${want.map((_, i) => `${(i % cols) * W}_${Math.floor(i / cols) * H}`).join('|')}" -frames:v 1 ${S}/bow-sheet.png`);
