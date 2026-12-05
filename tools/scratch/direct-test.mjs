// The direct home line, locally: a stand-in for Cloudflare (adds the caller's address, 90 ms each way) in front
// of a real server, and a real browser. Checks it opens, wins, survives losing the sockets, and falls back.
import http from 'node:http'; import net from 'node:net'; import { spawn } from 'node:child_process';
import { chromium } from '/home/jake/bin/portal-edits/node_modules/playwright-core/index.mjs';
const P = 3051, X = 3052, U = 3059, LAG = 90, logs = []; let visitor = '9.9.9.9'; const pairs = new Set();
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT: P, HOME_ADDR: process.env.ADDR || '192.168.68.103', HOME_PORT: U, PUBLIC_URL: `http://localhost:${X}` } });
srv.stderr.on('data', (d) => logs.push('ERR ' + d)); let exited = null; srv.on('exit', (c, s) => { exited = [c, s]; });
await new Promise((r) => srv.stdout.on('data', (d) => { logs.push(String(d).trim()); if (/listening/.test(d)) r(); }));
const px = http.createServer((q, s) => { const ip = q.url.startsWith('/whereami') ? '9.9.9.9' : visitor; const r = http.request({ port: P, path: q.url, method: q.method, headers: { ...q.headers, 'cf-connecting-ip': ip } }, (a) => { s.writeHead(a.statusCode, a.headers); a.pipe(s); }); q.pipe(r); });
px.on('upgrade', (q, a, head) => {
  const b = net.connect(P, 'localhost'); pairs.add(a); a.setNoDelay(); b.setNoDelay();
  b.write(`GET ${q.url} HTTP/1.1\r\n` + Object.entries({ ...q.headers, 'cf-connecting-ip': visitor }).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n'); b.write(head);
  for (const [x, y] of [[a, b], [b, a]]) { x.on('data', (d) => setTimeout(() => y.writable && y.write(d), LAG)); x.on('close', () => { pairs.delete(a); y.destroy(); }); x.on('error', () => {}); }
}); px.listen(X);
process.on('uncaughtException', (e) => { console.log('TEST ERROR', e.message.split('\n')[0]); srv.kill('SIGKILL'); process.exit(1); });
const b = await chromium.launch({ executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 320, height: 180 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://localhost:${X}/`); await p.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 90000 });
const look = () => p.evaluate(() => { const n = window.__pw.net, g = window.__pw.game; return { lines: n.lines.map((w) => (w.direct ? 'direct' : 'socket') + (w.readyState === 1 ? '' : '?')).join('+'), late: n.lines.map((w) => Math.round(n.merge?.lines.get(w)?.late ?? -1)), home: !!n.home, active: g.active, alive: !!g.pred, life: g.spawnN, unacked: g.pending.length, stat: g.stat && { gap: Math.round(g.stat.gap), fix: g.stat.fix } }; });
const until = async (f, ms, what) => { const t0 = Date.now(); for (;;) { const s = await look(); if (f(s)) return `${((Date.now() - t0) / 1000).toFixed(1)}s`; if (Date.now() - t0 > ms) return `TIMED OUT (${what}) ${JSON.stringify(s)}`; await p.waitForTimeout(150); } };
await p.click('#btn-quick'); await p.click('#btn-mu-go'); console.log('in battle after', await until((s) => s.active && s.alive, 30000, 'start'));
console.log('direct line open after', await until((s) => /direct(?!\?)/.test(s.lines), 20000, 'direct'));
console.log('settles to one socket + direct after', await until((s) => s.lines === 'socket+direct' || s.lines === 'direct+socket', 15000, 'settle'));
await p.waitForTimeout(6000); let s = await look(); console.log('  ', JSON.stringify(s));
const life = s.life; for (const a of pairs) a.destroy(); await p.waitForTimeout(1200); s = await look();
console.log('every socket cut: still playing', s.active && s.alive, 'same life', s.life === life, s.lines); console.log('  socket back after', await until((x) => /socket(?!\?)/.test(x.lines), 15000, 'socket'));
await p.evaluate(() => window.__pw.net.lines.find((w) => w.direct).close()); await p.waitForTimeout(800); s = await look();
console.log('direct line closed: still playing', s.active && s.alive, 'same life', s.life === life, s.lines); console.log('  direct back after', await until((x) => /direct(?!\?)/.test(x.lines), 40000, 'direct again'));
// The house's machine vanishes mid-game without a word (walked out of the house): freeze only the direct line.
await p.evaluate(() => { const d = window.__pw.net.lines.find((w) => w.direct); Object.defineProperty(d, 'heard', { get: () => performance.now() - 9000, set() {} }); }); await p.waitForTimeout(2500); s = await look();
console.log('direct line silent: dropped', !/direct(?!\?)/.test(s.lines), 'still playing', s.active && s.alive, 'same life', s.life === life, s.lines);
// Someone who isn't at home is never offered one.
visitor = '8.8.8.8'; await p.close(); const q = await b.newPage({ viewport: { width: 320, height: 180 } }); await q.goto(`http://localhost:${X}/`, { waitUntil: 'commit' }); await q.waitForFunction(() => document.querySelector('#loading').classList.contains('gone'), null, { timeout: 90000 });
await q.click('#btn-create'); await q.waitForTimeout(6000); console.log('a visitor elsewhere: told home', await q.evaluate(() => !!window.__pw.net.home), 'lines', await q.evaluate(() => window.__pw.net.lines.map((w) => (w.direct ? 'direct' : 'socket')).join('+')));
await b.close(); await new Promise((r) => setTimeout(r, 1500)); const t = Date.now(); srv.kill('SIGTERM'); while (!exited && Date.now() - t < 5000) await new Promise((r) => setTimeout(r, 50));
console.log('server stopped', JSON.stringify(exited), 'in', Date.now() - t, 'ms; page errors', errs.join('|') || 'none'); console.log(logs.join('\n')); process.exit(0);
