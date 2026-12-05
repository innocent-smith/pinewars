// Live check against a local server (PW_DEV=1, port 3018). The attack button is scripted frame by
// frame (headless rendering is only a few frames a second): tap through a combo, hold for a lunge,
// then as the fox empty the quiver and refill it. Logs each new swing the client predicts.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const OUT = '/tmp/claude-1000/-home-jake/7b43e590-d98c-46c3-8c62-b0707f179015/scratchpad/live';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const p = await browser.newPage({ viewport: { width: 800, height: 450 } });
const errs = [];
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:3018/', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw && window.__pw.game.active && window.__pw.game.pred && window.__pw.game.g && window.__pw.game.g[2] === 'live', null, { timeout: 60000 });
const until = async (fn, arg, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.evaluate(fn, arg)) return; await p.waitForTimeout(40); } throw new Error('timed out waiting for ' + fn); };
await p.evaluate(() => {
  window.__pw.input.locked = true;
  const inp = window.__pw.input, orig = inp.sample.bind(inp);
  window.__script = []; window.__log = [];
  let lastN = -1, lastL = false, lastA = -1, lastR = false;
  inp.sample = (dt) => {
    const r = orig(dt);
    if (window.__script.length) r.attack = window.__script.shift(); else r.attack = false;
    const q = window.__pw.game.pred;
    if (q) {
      if (q.swingN !== lastN) { window.__log.push(q.species === 'fox' ? 'shot' : 'swing' + q.combo); lastN = q.swingN; }
      if ((q.lungeC >= 0) !== lastL) { lastL = q.lungeC >= 0; if (lastL) window.__log.push('charge'); }
      if ((q.refillT > 0) !== lastR) { lastR = q.refillT > 0; window.__log.push(lastR ? 'refill' : 'refilled'); }
      if (q.arrows !== lastA) { lastA = q.arrows; window.__log.push('arrows' + q.arrows); }
    }
    return r;
  };
});
const run = async (script) => { await p.evaluate((s) => { window.__script = s; }, script); await until(() => window.__script.length === 0); };
const T = true, F = false, rep = (v, n) => Array(n).fill(v);
const log = async (label) => console.log(label, (await p.evaluate(() => window.__log.splice(0))).join(' '));
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: 1.2, z: 40, y: 3 }));
await until(() => window.__pw.game.self?.alive && window.__pw.game.pred);
await p.waitForTimeout(1500); await log('settle');
// Three quick taps, a frame down and three up each.
await run([T, F, T, F, T, ...rep(F, 12)]);
await log('taps');
await run([...rep(T, 6)]);
await p.screenshot({ path: `${OUT}-charge.png` });
await run([F, F]);
await p.screenshot({ path: `${OUT}-lunge.png` });
await run(rep(F, 10));
await log('hold');
// The fox.
await p.evaluate(() => { window.__pw.net.send({ t: 'species', sp: 'fox' }); window.__pw.net.send({ t: 'dev', x: 1.2, z: 40, y: -40 }); });
await until(() => window.__pw.game.pred && window.__pw.game.pred.species === 'fox' && window.__pw.game.self?.alive, null, 40000);
await p.evaluate(() => window.__pw.net.send({ t: 'dev', x: 1.2, z: 40, y: 3 }));
await p.waitForTimeout(1500); await log('fox');
for (let i = 0; i < 5; i++) await run([...rep(T, 3), ...rep(F, 3)]);
await log('5 shots');
await p.screenshot({ path: `${OUT}-empty.png` });
await run([T, F, F, F, F]);
await p.screenshot({ path: `${OUT}-refill.png` });
await until(() => window.__pw.game.pred.refillT <= 0);
await p.waitForTimeout(500);
await log('refill');
await p.screenshot({ path: `${OUT}-full.png` });
console.log('server says arrows', await p.evaluate(() => window.__pw.game.self?.arrows));
console.log('errors:', errs.join(' | ') || 'none');
await browser.close();
