// Knocked out with a controller (Jake 2026-12-07: picking another creature "isn't intuitive with a controller, or it
// doesn't seem to work properly"; and at least five seconds to pick). Runs a local server from this copy's dist/.
//   node tools/scratch/down-pad.mjs [pad|keys] ...      (npm run build first)
// pad:  knocked out while the stick is still pushed (that mustn't pick anything), then D-pad right twice, stick left
//       once and on round the end: the ring moves each time, the server agrees, and they come back as the last one.
// keys: number keys still pick.
// Also: how long the picker was up, and a picture of it (tools/scratch/out/down-pad.png; SHOT=1 for a bigger page).
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs'; import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url'; import { mkdirSync } from 'node:fs';
const root = fileURLToPath(new URL('../..', import.meta.url)); mkdirSync(root + 'tools/scratch/out', { recursive: true });
const PORT = +(process.env.PORT || 3071); const srv = spawn('node', ['server/index.js'], { cwd: root, env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
let fails = 0; const ok = (w, v, x = '') => { if (!v) fails++; console.log(v ? 'ok  ' : 'FAIL', w, v ? '' : JSON.stringify(x)); };
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message); srv.kill('SIGTERM'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const errs = [];
for (const kind of process.argv.slice(2).length ? process.argv.slice(2) : ['pad', 'keys']) {
  const c = await b.newContext({ viewport: process.env.SHOT ? { width: 960, height: 540 } : { width: 480, height: 270 } }); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript((k) => {
    localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low' }));
    if (k === 'pad') { const btn = () => ({ pressed: false, value: 0 }); window.__pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn), mapping: 'standard', id: 'fake', index: 0, timestamp: 0 }; navigator.getGamepads = () => [window.__pad]; }
  }, kind);
  await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
  await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 90000 });
  await p.click('#btn-quick'); await p.click(`.side[data-role="${kind === 'pad' ? 'defend' : 'attack'}"]`); await p.click('.pick[data-sp="wolf"]'); await p.click('#btn-mu-go');
  await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 60000 });
  const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
  const btn = (i, on) => p.evaluate(([i, on]) => { window.__pad.buttons[i] = { pressed: on, value: on ? 1 : 0 }; }, [i, on]);
  const axis = (v) => p.evaluate((v) => { window.__pad.axes[0] = v; }, v);
  // (A headless page here draws ~3 frames a second: hold each press long enough for a frame to see it.)
  const tap = async (i) => { await btn(i, true); await p.waitForTimeout(500); await btn(i, false); await p.waitForTimeout(500); };
  const ring = () => p.evaluate(() => document.querySelector('#dead-species [aria-pressed="true"]')?.dataset.sp);
  const want = () => p.evaluate(() => window.__pw.game.self.want);
  await dev({ live: 1 }); await p.waitForTimeout(500); await dev({ away: 'all', x: 30, z: 45, y: 8 }); await p.waitForTimeout(1200);
  const out = async (held) => { await dev({ hurt: 999, facing: -1 }); await p.waitForTimeout(600); if (held) { await axis(1); await p.waitForTimeout(600); } await dev({ downT: 0.05 }); await p.waitForFunction(() => !document.querySelector('#dead').hidden, null, { timeout: 20000, polling: 30 }); return Date.now(); };
  const back = async () => { await p.waitForFunction(() => document.querySelector('#dead').hidden, null, { timeout: 20000, polling: 30 }); await p.waitForTimeout(500); return p.evaluate(() => window.__pw.game.self.species); };
  if (kind === 'pad') {
    // (Defending: the longer wait leaves a slow headless page time for every step.)
    await out(true); await p.waitForTimeout(700);
    ok('pad: knocked out with the stick still pushed picks nothing', (await ring()) === 'wolf' && (await want()) === 'wolf', [await ring(), await want()]);
    ok('pad: body shows the controller', await p.evaluate(() => document.body.classList.contains('pad')));
    await axis(0); await p.waitForTimeout(500);
    await tap(15); ok('pad: D-pad right moves the ring', (await ring()) === 'badger', await ring());
    await tap(15); ok('pad: and again', (await ring()) === 'hare', await ring());
    ok('pad: the server has it', (await want()) === 'hare', await want());
    await tap(0); ok('pad: A changes nothing', (await ring()) === 'hare', await ring());
    let sp = await back(); ok('pad: came back as the Hare', sp === 'hare', sp);
    const t0 = await out(false); await p.waitForTimeout(500);
    ok('pad: the ring starts on what you are', (await ring()) === 'hare', await ring());
    await axis(-1); await p.waitForTimeout(500); await axis(0); await p.waitForTimeout(500);
    ok('pad: stick left steps back', (await ring()) === 'badger' && (await want()) === 'badger', [await ring(), await want()]);
    for (let i = 0; i < 3; i++) { await tap(14); if (process.env.TRACE) console.log('     after tap', i, await ring(), await p.evaluate(() => window.__pw.input.mode)); } // badger -> wolf -> beaver (round the end) -> mole
    ok('pad: round the end and on', (await ring()) === 'mole', await ring());
    const marks = await p.evaluate(() => ['::before', '::after'].map((w) => getComputedStyle(document.querySelector('#dead-species'), w).backgroundImage.slice(0, 30)));
    ok('pad: D-pad marks either side', marks.every((m) => m.startsWith('url(')), marks);
    await p.screenshot({ path: root + 'tools/scratch/out/down-pad.png' });
    sp = await back(); ok('pad: came back as the Mole', sp === 'mole', sp);
    console.log(`     (picker up ${((Date.now() - t0) / 1000).toFixed(1)} s, slow page)`);
  } else {
    const t0 = await out(false);
    await p.keyboard.press('Digit5'); await p.waitForTimeout(120); const r1 = await ring(); await p.waitForTimeout(500);
    ok('keys: 5 picks the Mole at once', r1 === 'mole' && (await want()) === 'mole', [r1, await want()]);
    await p.keyboard.press('Digit6'); await p.waitForTimeout(500);
    ok('keys: 6 the Beaver', (await ring()) === 'beaver' && (await want()) === 'beaver');
    await p.waitForFunction(() => document.querySelector('#dead').hidden, null, { timeout: 20000, polling: 30 }); const up = (Date.now() - t0) / 1000;
    ok(`keys: an attacker gets at least 5 s to pick (${up.toFixed(1)} s)`, up >= 4.9, up);
    const sp = await back(); ok('keys: came back as the Beaver', sp === 'beaver', sp);
  }
  await c.close();
}
ok('no page errors', !errs.length, errs);
console.log(fails ? `${fails} FAILED` : 'all ok'); await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 500);
