// Kid Gloves on the screens: its switch on the choosing screen, in the lobby and in Settings, and a phone in battle with
// it on (only the stick, Scores and Menu). Local server (PW_DEV=1; PORT env, default 3118).
// node tools/scratch/kid-ui.mjs [outdir]
import { chromium, devices } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { mkdirSync } from 'node:fs';
const PORT = process.env.PORT || 3118, OUT = process.argv[2] || '/tmp/kid-out';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const ready = async (p) => { await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' }); await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 }); };
{
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low', vol: 0, music: 0 })));
  await ready(p);
  await p.click('#btn-quick');
  await p.waitForTimeout(600);
  await p.screenshot({ path: `${OUT}/ui-muster-off.png` });
  await p.click('#muster .kid-toggle');
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/ui-muster-on.png` });
  console.log('muster on:', await p.evaluate(() => [window.__pw.game.kid, window.__pw.input.kid, document.body.classList.contains('kid'), JSON.parse(localStorage.getItem('pw.settings')).kid]));
  await p.click('#btn-mu-back');
  await p.click('#btn-settings');
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/ui-settings.png` });
  console.log('settings shows on:', await p.evaluate(() => document.querySelector('#settings .kid-toggle').getAttribute('aria-pressed')));
  await p.click('#btn-set-close');
  await p.click('#btn-create');
  await p.waitForSelector('#lobby:not([hidden])');
  await p.waitForTimeout(600);
  await p.screenshot({ path: `${OUT}/ui-lobby.png` });
  await p.close();
}
{
  const ctx = await browser.newContext({ ...devices['Pixel 7 landscape'] });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(() => localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low', vol: 0, music: 0, kid: true })));
  await ready(p);
  await p.tap('#btn-quick');
  await p.tap('#btn-mu-go');
  await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 90000 });
  await p.evaluate(() => window.__pw.net.send({ t: 'dev', live: true }));
  await p.waitForTimeout(2500);
  // A thumb down on the right half moves you, as it would on the left.
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const a = await p.evaluate(() => ({ x: window.__pw.game.pred.x, z: window.__pw.game.pred.z }));
  await touch('touchStart', [{ x: 700, y: 250, id: 1 }]);
  for (let i = 1; i <= 6; i++) { await touch('touchMove', [{ x: 700, y: 250 - i * 10, id: 1 }]); await p.waitForTimeout(40); }
  await p.waitForTimeout(2500);
  await p.screenshot({ path: `${OUT}/ui-phone.png` });
  await touch('touchEnd', []);
  const b = await p.evaluate(() => ({ x: window.__pw.game.pred.x, z: window.__pw.game.pred.z }));
  console.log(`phone: a thumb on the right half moved you ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(2)} m`);
  console.log('phone buttons showing:', await p.evaluate(() => [...document.querySelectorAll('#touch .tb')].filter((e) => e.offsetParent !== null && getComputedStyle(e).display !== 'none').map((e) => e.dataset.touch).join(', ')));
  await ctx.close();
}
console.log('errors:', errs.join(' | ') || 'none');
await browser.close();
