// Drop yourself into the shallows (and come back at a banner): no page errors, and the frames keep coming.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
const PORT = 3106;
const srv = spawn('node', ['server/index.js'], { cwd: process.env.ROOT || '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.slice(0, 400)); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
const errs = []; p.on('pageerror', (e) => { if (!/Pointer Lock/.test(e.message)) errs.push(e.message); });
await p.addInitScript(() => { localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low' })); localStorage.setItem('pw.battle', '"conquest"'); localStorage.setItem('pw.cqTip', '1'); });
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#mu-mode button[data-mode="conquest"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.pred && window.__pw.world.map.id === 'brackenford', null, { timeout: 120000 });
const dev = (m) => p.evaluate((m) => window.__pw.net.send({ t: 'dev', ...m }), m);
await dev({ live: 1 }); await p.waitForTimeout(1500);
await p.evaluate(() => { window.__fr = 0; const r = window.__pw.renderer, o = r.render.bind(r); r.render = (...a) => { window.__fr++; return o(...a); }; });
const frames = () => p.evaluate(() => window.__fr);
for (let i = 0; i < 3; i++) { await dev({ x: -30, z: 0.9, y: 1.2 }); await p.waitForTimeout(1500); }
const f0 = await frames(); await p.waitForTimeout(2500); const f1 = await frames();
console.log('after landing in the shallows: frames still coming', f1 > f0, `(${f0} -> ${f1})`, 'stood at', await p.evaluate(() => { const q = window.__pw.game.pred; return q ? `${q.x.toFixed(1)},${q.y.toFixed(2)},${q.z.toFixed(1)}` : 'none'; }));
console.log('errors', [...new Set(errs)].join(' | ') || 'none');
await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 300);
