// The Beaver's shot in slow motion (the page's clock stepped 1/60 s a frame): the sticks leaving the crossbow, in flight
// and stuck in a crate, first person; then the same from beside the shooter. Screenshots to $OUT.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
const PORT = +(process.env.PORT || 3072), S = process.env.OUT || '/tmp/claude-1000/-home-jake/baa1139a-63b3-4c2d-b3b0-4bc275fd12a0/scratchpad';
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.split('\n')[0]); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [], c = await b.newContext({ viewport: { width: 800, height: 450 } }), p = await c.newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low' })));
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 90000 });
await p.click('#btn-quick'); await p.click('.side[data-role="attack"]'); await p.click('#mu-pick .pick[data-sp="beaver"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 60000 });
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
await p.evaluate(() => { const P = window.__pw; window.__cmd = {}; P.input.sample = () => ({ mx: 0, mz: 0, dyaw: 0, dpitch: 0, attack: false, block: false, jump: false, ability: false, build: false, ...window.__cmd }); });
await dev({ live: 1 }); await p.waitForTimeout(800);
// Out by the crates in the field, facing one.
const X = +(process.env.X || -16), Z = +(process.env.Z || 18);
await dev({ away: 'all', x: X, z: Z, y: 8 }); await p.waitForTimeout(1800);
await dev({ near: 'foe', sp: 'wolf', d: 6, ang: 0.12, yaw: Math.PI, still: 1 }); await p.waitForTimeout(1200);
// From here the page's clock only moves when told to: __q frames of 1/60 s, then it stands still (still drawing).
await p.evaluate(() => { const g = window.__pw.game; g.yaw = +(window.YAW || 0); g.pitch = -0.05; const orig = g.frame.bind(g); window.__q = -1; g.frame = (dt) => orig(window.__q < 0 ? dt : window.__q > 0 ? (window.__q--, 1 / 60) : 0); });
await p.waitForTimeout(1200);
const step = async (n) => { await p.evaluate((n) => { window.__q = n; }, n); await p.waitForFunction(() => window.__q === 0, null, { timeout: 30000 }); await p.waitForTimeout(250); };
await p.evaluate(() => { window.__q = 0; window.__cmd = { attack: true }; });
await step(3); await p.evaluate(() => { window.__cmd = {}; });
for (let i = 0; i < 8; i++) { await p.screenshot({ path: `${S}/bvs-${i}.png` }); await step(i < 4 ? 1 : 8); }
await p.evaluate(() => { window.__q = -1; }); await p.waitForTimeout(1500);
await p.screenshot({ path: `${S}/bvs-after.png` });
console.log('errors', errs.join(' | ') || 'none');
await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 500);
