// node maul-fwd.mjs [path]   prints, per blow and view: aim/face at the hit and at the strike key, speed-weighted averages
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs'; import esbuild from 'esbuild'; import { writeFileSync } from 'node:fs';
const S = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad';
await esbuild.build({ entryPoints: ['/home/jake/pinewars/tools/scratch/maul-fwd.js'], bundle: true, outfile: S + '/mfwd.bundle.js', format: 'iife', logLevel: 'error' }); writeFileSync(S + '/mfwd.html', `<!doctype html><body><script src="mfwd.bundle.js"></script>`);
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] });
const p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.goto(`file://${S}/mfwd.html`); await p.waitForFunction('window.OUT', null, { timeout: 30000 });
for (const [k, v] of Object.entries(await p.evaluate(() => window.OUT))) { console.log(k.padEnd(6), 'hit', v.hit.padEnd(8), 'key', v.key.padEnd(8), 'avg aim', v.aimAvg, 'face', v.faceAvg); if (process.argv[2]) for (const l of v.path) console.log('    ', l); }
await b.close();
