// How long the picker is up after being knocked down and out, and a pick made 3 s in: keys, controller, touch.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs'; import { spawn } from 'node:child_process';
const PORT = 3066; const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } }); await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r())); process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 1800)); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const errs = [];
for (const kind of process.argv.slice(2).length ? process.argv.slice(2) : ['keys', 'pad', 'touch']) {
  const touch = kind === 'touch', c = await b.newContext({ viewport: touch ? { width: 640, height: 320 } : { width: 480, height: 270 }, hasTouch: touch, isMobile: touch }); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((k) => { localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low' })); if (k === 'pad') { const btn = () => ({ pressed: false, value: 0 }); window.__pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn) }; navigator.getGamepads = () => [window.__pad]; } }, kind);
  await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' }); await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 90000 }); await p.click('#btn-quick'); await p.click('.side[data-role="attack"]'); await p.click('.pick[data-sp="wolf"]'); await p.click('#btn-mu-go'); await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 60000 });
  const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
  await dev({ live: 1 }); await p.waitForTimeout(500); await dev({ away: 'all', x: 30, z: 45, y: 8 }); await p.waitForTimeout(1200); await dev({ hurt: 999, facing: -1 }); await p.waitForTimeout(1500); await dev({ downT: 0.05 });
  await p.waitForFunction(() => !document.querySelector('#dead').hidden, null, { timeout: 20000, polling: 30 }); const t0 = Date.now(); const first = await p.evaluate(() => document.querySelector('#dead-title').textContent);
  await p.waitForTimeout(3000); const want = 'mole';
  if (kind === 'keys') await p.keyboard.press('Digit5');
  if (kind === 'touch') await p.tap('#dead-species [data-sp="mole"]', { timeout: 4000 });
  if (kind === 'pad') { const tap = async (i) => { await p.evaluate((i) => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await p.waitForTimeout(500); await p.evaluate((i) => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await p.waitForTimeout(500); }; await tap(14); console.log('pad focus', await p.evaluate(() => document.activeElement?.dataset?.sp)); await tap(0); }
  await p.waitForTimeout(400); const mid = await p.evaluate(() => ({ title: document.querySelector('#dead-title').textContent, pressed: document.querySelector('#dead-species [aria-pressed="true"]')?.dataset.sp }));
  if (touch) await p.screenshot({ path: 'tools/scratch/out/pick-time.png' });
  await p.waitForFunction(() => document.querySelector('#dead').hidden, null, { timeout: 20000, polling: 30 }); const up = (Date.now() - t0) / 1000; await p.waitForTimeout(500);
  console.log(kind, 'picker up', up.toFixed(1), 's; first said', first, '; after picking', JSON.stringify(mid), '; came back as', await p.evaluate(() => window.__pw.game.self.species)); await c.close();
}
console.log('errors', errs.join('|') || 'none'); await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 500);
