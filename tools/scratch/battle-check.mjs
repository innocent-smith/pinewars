// Forty seconds of a local battle: bot arrows leave bows, no page errors, and the server's play report.
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
const PORT = 3034, logs = [];
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT } });
srv.stderr.on('data', (d) => logs.push('ERR ' + d));
await new Promise((r) => srv.stdout.on('data', (d) => { logs.push(String(d).trim()); if (/listening/.test(d)) r(); }));
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 320, height: 180 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push('console ' + m.text()));
await p.addInitScript(() => localStorage.setItem('pw.species', JSON.stringify('fox')));
await p.goto(`http://localhost:${PORT}/`); await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 90000 });
await p.click('#btn-quick'); await p.click('#btn-mu-go'); await p.waitForFunction(() => window.__pw.game.active && window.__pw.game.pred, null, { timeout: 60000 });
await p.evaluate(() => { const g = window.__pw.game; let n = 0; window.__arr = { seen: new Set(), mine: 0, bow: 0, far: 0, maxOff: 0 }; g.input.sample = () => ({ dyaw: 0, dpitch: 0, mx: Math.sin(n / 40), mz: 1, attack: (n++ % 24) < 18, block: false, jump: false, ability: false });
  const sp = g.r.fx.setProjectiles.bind(g.r.fx); g.r.fx.setProjectiles = (l, f) => { sp(l, f); for (const x of l) if (x[1] === 0 && !window.__arr.seen.has(x[0])) { window.__arr.seen.add(x[0]); const a = g.r.fx.flying.get(x[0]); if (!a) continue; if (a.mine) window.__arr.mine++; else if (a.od) { window.__arr.bow++; window.__arr.maxOff = Math.max(window.__arr.maxOff, Math.hypot(a.ox, a.oy, a.oz)); } else window.__arr.far++; } }; });
await p.waitForTimeout(60000);
console.log('arrows: mine', await p.evaluate(() => ({ ...window.__arr, seen: window.__arr.seen.size, lines: window.__pw.net.lines.length, flying: window.__pw.game.r.fx.flying.size })), 'errors', errs.join(' | ') || 'none');
await b.close(); srv.kill('SIGTERM'); setTimeout(() => { console.log(logs.join('\n')); process.exit(0); }, 700);
