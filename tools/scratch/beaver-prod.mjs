// The Beaver on the live site: quick battle as a beaver, a few shots, a barricade, then leave. Refuses while anyone
// is playing (it opens a room on the live server). Screenshots to $OUT (default the session scratchpad).
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const URL = process.env.URL || 'https://pinewars.jrheaton.com/';
const S = process.env.OUT || '/tmp/claude-1000/-home-jake/baa1139a-63b3-4c2d-b3b0-4bc275fd12a0/scratchpad';
const h = await (await fetch(URL + 'health')).json();
if (h.players > 0 && process.env.FORCE !== '1') { console.log(`${h.players} playing on the live site; not testing.`); process.exit(2); }
console.log('live build', h.build);
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const p = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await p.addInitScript(() => localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low' })));
await p.goto(URL, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 90000 });
await p.click('#btn-quick'); await p.click('.side[data-role="attack"]');
await p.click('#mu-pick .pick[data-sp="beaver"]'); await p.waitForTimeout(400);
await p.screenshot({ path: `${S}/bprod-muster.png` });
await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 60000 });
await p.evaluate(() => { const P = window.__pw; window.__cmd = {}; P.input.sample = () => ({ mx: 0, mz: 0, dyaw: 0, dpitch: 0, attack: false, block: false, jump: false, ability: false, build: false, ...window.__cmd }); });
await p.waitForTimeout(2000);
const sp = await p.evaluate(() => window.__pw.game.pred.species);
console.log('playing as', sp);
// Frame rate here (a software-drawn page with a full battle can be slow), then the trigger held for 6 s:
// held, it looses each time the next bundle is in (every 1.35 s), so about four.
const fps = await p.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / 2); }; requestAnimationFrame(f); }));
console.log('frames a second on this page:', fps);
const n0 = await p.evaluate(() => window.__pw.game.pred.swingN);
await p.evaluate(() => { window.__cmd = { attack: true }; }); await p.waitForTimeout(6000);
await p.evaluate(() => { window.__cmd = {}; });
await p.screenshot({ path: `${S}/bprod-shots.png` });
const n1 = await p.evaluate(() => window.__pw.game.pred.swingN);
console.log('shots loosed with the trigger held 6 s:', (n1 - n0 + 256) % 256);
// A barricade: try a few headings until one has room.
let bars = 0;
for (let i = 0; i < 6 && !bars; i++) {
  await p.evaluate((i) => { const g = window.__pw.game; g.yaw = i * 1.05; g.pitch = -0.1; window.__cmd = { ability: true }; }, i);
  await p.waitForTimeout(200); await p.evaluate(() => { window.__cmd = {}; });
  await p.waitForTimeout(1500);
  bars = await p.evaluate(() => window.__pw.game.world.barsUp().length);
}
await p.screenshot({ path: `${S}/bprod-bar.png` });
console.log('barricades standing:', bars);
console.log('errors', errs.join(' | ') || 'none');
await b.close();
