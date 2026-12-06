// Skill keys: holding Shift (also a skill key) mustn't swallow E, and quick taps must count. Hare: three dashes.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
const PORT = 3096;
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT, PW_DEV: '1' } });
let log = ''; srv.stdout.on('data', (d) => { log += d; });
await new Promise((r) => { const t = setInterval(() => { if (/listening/.test(log)) { clearInterval(t); r(); } }, 100); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
await p.addInitScript(() => { localStorage.setItem('pw.settings', JSON.stringify({ quality: 'low' })); localStorage.setItem('pw.species', '"hare"'); });
await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('#loading')?.classList.contains('gone'), null, { timeout: 120000 });
await p.click('#btn-quick'); await p.click('#mu-pick .pick[data-sp="hare"]'); await p.click('#btn-mu-go');
await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 120000 });
await p.evaluate(() => window.__pw.net.send({ t: 'dev', live: 1 }));
await p.waitForTimeout(3000);
const uses = () => p.evaluate(() => window.__pw.game.pred && window.__pw.game.pred.uses);
console.log('species', await p.evaluate(() => window.__pw.game.pred.species), 'uses at start', await uses());
await p.keyboard.down('ShiftLeft'); await p.waitForTimeout(1500);
console.log('after holding Shift', await uses());
await p.keyboard.down('KeyE'); await p.waitForTimeout(10); await p.keyboard.up('KeyE'); // a 10 ms tap
await p.waitForTimeout(1500);
console.log('after a quick E with Shift held', await uses());
await p.keyboard.up('ShiftLeft');
await p.keyboard.press('KeyE'); await p.waitForTimeout(1500); // (Q blocks now, so it's no longer a skill key)
console.log('after another E', await uses());
await b.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 300);
