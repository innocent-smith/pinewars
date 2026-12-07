// Drive yourself round Brackenford for a while: random keys and clicks, dropped into the shallows, caves, bridges,
// mills and the isle, knocked out and back at banners. Any page error, or the frames stopping, is a failure.
// node tools/scratch/cq-fuzz-client.mjs [seconds]   (MODE=siege drives you round Pinehold instead; SP=beaver plays that creature;
// KID=1 plays with Kid Gloves on)
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
const SECS = +(process.argv[2] || 150), PORT = +(process.env.PORT || 3108), MODE = process.env.MODE || 'conquest', MAP = MODE === 'siege' ? 'pinehold' : 'brackenford';
const srv = spawn('node', ['server/index.js'], { cwd: process.env.ROOT || '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
let log = ''; srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; });
await new Promise((r) => { const t = setInterval(() => { if (/listening/.test(log)) { clearInterval(t); r(); } }, 100); });
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 400)); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
const errs = []; p.on('pageerror', (e) => { if (!/Pointer Lock/.test(e.message)) errs.push(e.message + ' @ ' + (e.stack || '').split('\n')[1]); });
await p.addInitScript(([m, kid]) => { localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low', kid })); localStorage.setItem('pw.battle', JSON.stringify(m)); }, [MODE, !!process.env.KID]);
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click(`#mu-mode button[data-mode="${MODE}"]`); if (process.env.SP) await p.click(`#mu-pick .pick[data-sp="${process.env.SP}"]`); await p.click('#btn-mu-go');
await p.waitForFunction((id) => window.__pw.game.pred && window.__pw.world.map.id === id, MAP, { timeout: 120000 });
await p.evaluate(() => { window.__fr = 0; const r = window.__pw.renderer, o = r.render.bind(r); r.render = (...a) => { window.__fr++; return o(...a); }; });
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
await dev({ live: 1 });
// WX=drizzle (or mist) forces the weather; in drizzle the lightning comes every few seconds.
if (process.env.WX) await p.evaluate((wx) => { window.__pw.renderer.setWeather(wx); setInterval(() => { const cq = window.__pw.renderer.cq; if (cq && cq.boltT > 3) cq.boltT = 3; }, 1000); }, process.env.WX);
const SPOTS = MODE === 'siege' ? Array.from({ length: 12 }, () => [(Math.random() - 0.5) * 70, (Math.random() - 0.5) * 70, 3]) : [[-30, 0.9, 1.2], [35, 34, 3], [36, 30, 2], [-47, -4, 3], [47, 2, 3], [0, 0, 3], [-39, 7, 2], [39, -7, 2], [-26.5, 10.5, 2], [0, 55, 3], [3, 19, 3], [-33, 15.5, 2], [60, 4.4, 4]];
const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyE', 'KeyQ', 'ShiftLeft', 'KeyF', 'KeyR', 'Digit1', 'Digit3', 'KeyB', 'Tab'];
const t0 = Date.now();
let lastFr = 0, stalls = 0, n = 0;
while (Date.now() - t0 < SECS * 1000) {
  n++;
  const r = Math.random();
  if (r < 0.25) { const [x, z, y] = SPOTS[Math.floor(Math.random() * SPOTS.length)]; await dev({ x, z, y: (await p.evaluate(([x, z]) => window.__pw.world.ground(x, z), [x, z])) + y }); }
  else if (r < 0.32) await dev({ hurt: 999 });
  else if (r < 0.4) await p.mouse.click(400, 225);
  else { const k = KEYS[Math.floor(Math.random() * KEYS.length)]; await p.keyboard.down(k); await p.waitForTimeout(100 + Math.random() * 500); await p.keyboard.up(k); }
  if (await p.evaluate(() => !document.querySelector('#switch')?.hidden)) await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  if (n % 8 === 0) { const fr = await p.evaluate(() => window.__fr); if (fr === lastFr) stalls++; lastFr = fr; }
}
const fr = await p.evaluate(() => window.__fr);
console.log(`${n} actions in ${SECS} s, ${fr} frames drawn, stalled checks ${stalls}`);
console.log('errors', [...new Set(errs)].slice(0, 6).join(' | ') || 'none');
console.log('server:', log.split('\n').filter((l) => /CRASH|Error|TypeError/.test(l)).slice(0, 4).join('\n') || 'clean');
await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 300);
