// How sharply a tablet draws: a pretend iPad (a 2x screen) in a 2-a-side battle on a local server (PW_DEV=1; PORT env,
// default 3118). The renderer is handed made-up frame times, all in one go so real frames don't mix in:
//   no help: frames slow (33 fps), a step down, still as slow: it goes back to full sharpness and tries no more.
//   help:    frames slow, a step down, now quick (50 fps): the step is kept; slow again, a second step that doesn't
//            help is taken back to the first.
// Then two pictures of the same view, at full sharpness and at the coarsest step (sharp-full.png, sharp-coarse.png).
// node tools/scratch/sharp-test.mjs [outdir]
import { chromium, devices } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { mkdirSync } from 'node:fs';
const PORT = process.env.PORT || 3118, OUT = process.argv[2] || '/tmp/sharp-out';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ ...devices['iPad (gen 7) landscape'] });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => { localStorage.setItem('pw.settings', JSON.stringify({ vol: 0, music: 0 })); localStorage.setItem('pw.species', JSON.stringify('wolf')); });
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.tap('#btn-create'); await p.waitForSelector('#lobby:not([hidden])');
await p.evaluate(() => window.__pw.net.send({ t: 'settings', size: 2 })); await p.waitForTimeout(300);
await p.tap('#btn-start');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 120000 });
await p.evaluate(() => window.__pw.net.send({ t: 'dev', live: true }));
await p.waitForTimeout(3000);
console.log('setup', JSON.stringify(await p.evaluate(() => { const r = window.__pw.game.r; return { dpr: devicePixelRatio, sharps: r.sharps, at: r.sharpAt, shadows: r.shadows, avatars: r.avatars.size, quality: r.quality }; })));
const run = (plan) => p.evaluate((plan) => {
  const r = window.__pw.game.r, log = [];
  r.sharpAt = 0; r.renderer.setPixelRatio(r.sharps[0]); r.sharpLock = false; r.sharpTry = null; r.frameS = null; r.dragFor = 0;
  try { sessionStorage.removeItem('pw.sharp.' + r.quality); sessionStorage.removeItem('pw.sharpLock.' + r.quality); } catch {}
  let t = 0, was = r.sharpAt;
  for (const [secs, dt] of plan) for (let k = 0; k < secs / dt; k++) {
    r.keepUp(dt); t += dt;
    if (r.sharpAt !== was || (r.sharpLock && !log.some((l) => l.lock))) { log.push({ t: +t.toFixed(1), at: r.sharpAt, ratio: r.renderer.getPixelRatio(), lock: !!r.sharpLock, trying: !!r.sharpTry }); was = r.sharpAt; }
  }
  return { log, end: { at: r.sharpAt, ratio: r.renderer.getPixelRatio(), lock: !!r.sharpLock, kept: sessionStorage.getItem('pw.sharp.' + r.quality), keptLock: sessionStorage.getItem('pw.sharpLock.' + r.quality) } };
}, plan);
const A = await run([[5, 0.030], [8, 0.029], [10, 0.030]]);
console.log('no help:', JSON.stringify(A));
const B = await run([[5, 0.030], [8, 0.020], [6, 0.030], [8, 0.0295], [10, 0.031]]);
console.log('help:', JSON.stringify(B));
const okA = A.end.at === 0 && A.end.lock && A.log.some((l) => l.at === 1) && A.end.kept === '0' && A.end.keptLock === '1';
const okB = B.end.at === 1 && B.end.lock && B.log.some((l) => l.at === 2) && B.end.kept === '1';
// The two pictures.
const shot = async (i, name) => { await p.evaluate((i) => { const r = window.__pw.game.r; r.sharpLock = true; r.setSharp(i, false, false); }, i); await p.waitForTimeout(2500); await p.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 300, y: 200, width: 480, height: 300 } }); };
await shot(0, 'sharp-full');
await shot(3, 'sharp-coarse');
console.log('RESULTS', JSON.stringify({ noHelp: okA, help: okB }));
console.log('errors:', errs.join(' | ') || 'none');
await browser.close();
