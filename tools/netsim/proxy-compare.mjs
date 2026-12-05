// A real server behind a deliberately bad line (each socket stalls on its own, as measured on the public
// route), played by a scripted client over one socket and over two.
import net from 'node:net'; import { spawn } from 'node:child_process'; import WebSocket from 'ws';
import { Merge } from '../../client/src/lines.js'; import { newClock, onSnap, pick } from '../../client/src/interp.js';
const PORT = 3041, secs = +(process.argv[2] || 60);
const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT } });
await new Promise((r) => srv.stdout.on('data', (d) => /listening/.test(d) && r()));
const px = net.createServer((a) => {
  const b = net.connect(PORT, 'localhost'); a.setNoDelay(); b.setNoDelay();
  for (const [x, y] of [[a, b], [b, a]]) { let stall = 0, last = 0; x.on('data', (d) => { const now = performance.now(); if (now > stall && Math.random() < 0.006) stall = now + 200 + Math.random() ** 2 * 900; const at = Math.max(last, now + 40 + Math.random() * 25, stall); last = at; setTimeout(() => y.writable && y.write(d), at - now); }); x.on('close', () => y.destroy()); x.on('error', () => {}); }
}).listen(PORT + 1);
const build = JSON.parse(await (await fetch(`http://localhost:${PORT}/health`)).text()).build;
const play = (two) => new Promise((done) => {
  const clock = newClock(), snaps = []; let gap = 0, gaps = 0, at = 0, still = 0, frames = 0, prev = null, n = 0, seen = 0, dup = 0, lastTm = -1, back = 0, seq = 0, spawnN = 0, ack = 0;
  const m = new Merge((msg) => {
    if (msg.t !== 's') return; const now = performance.now(); seen++; if (msg.tm <= lastTm) back++; lastTm = msg.tm;
    if (at) { gap = Math.max(gap, now - at); if (now - at > 200) gaps++; } at = now; onSnap(clock, msg.tm, now); snaps.push({ tm: msg.tm }); if (snaps.length > 60) snaps.shift(); if (msg.me) { spawnN = msg.me.spawnN; ack = msg.me.ack; }
  });
  const socks = [];
  const open = (first) => { const w = new WebSocket(`ws://localhost:${PORT + 1}/ws`); socks.push(w); w.on('open', () => { m.open(w); w.send(JSON.stringify(first)); }); w.on('message', (d) => { const x = JSON.parse(d); if (x.t === 'key') { if (two) open({ t: 'line', key: x.key }); return; } if (x.n) n++; m.push(w, x.n, x); }); };
  open({ t: 'hello', name: 'T', mode: 'quick', build, species: 'fox', sid: 's' + two });
  const inp = setInterval(() => { const s = JSON.stringify({ t: 'in', c: [[++seq, 0, 1, 0, 0, 0, spawnN]] }); for (const w of socks) if (w.readyState === 1) w.send(s); }, 33);
  const fr = setInterval(() => { if (snaps.length < 3) return; pick(clock, snaps, performance.now(), 1 / 60); if (prev != null) { frames++; if (clock.pt - prev < 3.3) still++; } prev = clock.pt; }, 1000 / 60);
  setTimeout(() => { clearInterval(inp); clearInterval(fr); console.log(two ? 'two lines' : 'one line ', `snapshots ${seen} (copies in ${n}), out of order ${back}, longest wait ${gap.toFixed(0)}ms, waits over 200ms ${gaps}, others stood still ${(100 * still / frames).toFixed(2)}%, moves reached server ${ack}/${seq}`); for (const w of socks) w.terminate(); done(); }, secs * 1000);
});
await Promise.all([play(false), play(true)]);
px.close(); srv.kill('SIGTERM'); setTimeout(() => process.exit(0), 600);
