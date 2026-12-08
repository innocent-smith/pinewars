// The gear sheet as a picture: node tools/scratch/gear-shot.mjs <out.png> [team] [only,comma,list]
// PW_CORE names a playwright-core to use (default: the one on Jake's box). S=2 draws the sheet at twice the size.
import esbuild from 'esbuild';
import { writeFileSync } from 'node:fs';
const { chromium } = await import(process.env.PW_CORE || '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs');
const root = new URL('.', import.meta.url).pathname, [,, out = root + 'out/gear.png', team = '0', only = ''] = process.argv;
await esbuild.build({ entryPoints: [root + 'gear.js'], bundle: true, format: 'iife', outfile: root + 'gear.bundle.js', logLevel: 'warning', define: { __LAB__: 'false' } });
writeFileSync(root + 'gear.html', '<!doctype html><html><head><meta charset="utf-8"></head><body><script src="gear.bundle.js"></script></body></html>');
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const p = await b.newPage({ viewport: { width: 1680, height: 1000 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(`file://${root}gear.html?team=${team}${only ? '&only=' + only : ''}${process.env.S ? '&s=' + process.env.S : ''}`);
await p.waitForFunction('window.READY', null, { timeout: 60000 });
await p.screenshot({ path: out, fullPage: true });
await b.close();
