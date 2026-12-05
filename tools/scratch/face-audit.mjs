// node face-audit.mjs [x|y]   (which local axis the badger's head runs along)
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs'; import esbuild from 'esbuild'; import { writeFileSync } from 'node:fs';
const S = process.env.OUT || '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad';
await esbuild.build({ entryPoints: ['/home/jake/pinewars/tools/scratch/face-audit.js'], bundle: true, outfile: S + '/face.bundle.js', format: 'iife', logLevel: 'error' }); writeFileSync(S + '/face.html', `<!doctype html><body><script>window.BADGER_AXIS='${process.argv[2] || 'y'}'</script><script src="face.bundle.js"></script>`);
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] });
const p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.goto(`file://${S}/face.html`); await p.waitForFunction('window.OUT', null, { timeout: 30000 });
for (const [k, v] of Object.entries(await p.evaluate(() => window.OUT))) console.log(k.padEnd(14), String(v.hit).padStart(3) + '°', 'sp', v.sp, 'v', JSON.stringify(v.v), 'haft', JSON.stringify(v.haft), v.n ? 'plane ' + JSON.stringify(v.n) : '', '|', v.strike);
await b.close();
