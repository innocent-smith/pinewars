// A beaver bot fighting you, seen from in front (you're a wolf standing still): its crossbow, the spray coming at you,
// loading, maybe a barricade. Screenshots to $OUT every ~0.7 s.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
const PORT = +(process.env.PORT || 3074), S = process.env.OUT || '/tmp/claude-1000/-home-jake/baa1139a-63b3-4c2d-b3b0-4bc275fd12a0/scratchpad', N = +(process.argv[2] || 10);
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r())); srv.stderr.on('data', (d) => console.log('SERVER', String(d).slice(0, 300)));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.split('\n')[0]); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [], c = await b.newContext({ viewport: { width: 800, height: 450 } }), p = await c.newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low' })));
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 90000 });
await p.click('#btn-quick'); await p.click('.side[data-role="defend"]'); await p.click('#mu-pick .pick[data-sp="wolf"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 60000 });
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
await p.evaluate(() => { const P = window.__pw; window.__cmd = {}; P.input.sample = () => ({ mx: 0, mz: 0, dyaw: 0, dpitch: 0, attack: false, block: false, jump: false, ability: false, build: false, ...window.__cmd }); });
await dev({ live: 1 }); await p.waitForTimeout(800);
await dev({ away: 'all', x: 30, z: 45, y: 8 }); await p.waitForTimeout(1500);
await p.evaluate(() => { const g = window.__pw.game; g.yaw = 0; g.pitch = -0.05; });
await dev({ near: 'foe', sp: 'beaver', d: 7, yaw: Math.PI }); await p.waitForTimeout(800);
console.log(await p.evaluate(() => { const g = window.__pw.game, me = g.pred; return [...window.__pw.renderer.avatars.values()].map((a) => [a.sp, a.team, a.group.position.x - me.x, a.group.position.z - me.z, a.group.visible].map((v) => (typeof v === 'number' ? v.toFixed(1) : v)).join(' ')); }));
for (let i = 0; i < N; i++) { await dev({ hurt: -200 }); await p.screenshot({ path: `${S}/bvf-${i}.png` }); await p.waitForTimeout(500); }
const ev = await p.evaluate(() => window.__pw.game.world.barsUp().length);
console.log('barricades up:', ev, 'errors', errs.join(' | ') || 'none');
await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 500);
