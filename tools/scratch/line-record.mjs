// Records when each pong comes back over the public line (same rules as line-test: no room, refuses while
// anyone plays), so the playback clock can be tuned against the real jitter. Payload size like a snapshot's.
import WebSocket from 'ws';
import { writeFileSync } from 'node:fs';
const secs = +(process.argv[2] || 120), out = process.argv[3];
const h = await (await fetch('https://pinewars.jrheaton.com/health')).json();
if (h.players) { console.log('players on, not probing', h); process.exit(1); }
const pad = 'x'.repeat(+(process.env.PAD || 0));
const ws = new WebSocket('wss://pinewars.jrheaton.com/ws'); const rec = []; let n = 0;
ws.on('open', () => {
  console.log('extensions:', ws.extensions);
  const t0 = performance.now();
  const t = setInterval(() => { const due = t0 + n * (1000 / 15); if (performance.now() >= due) { ws.send(JSON.stringify({ t: 'ping', c: [n, performance.now(), pad] })); n++; } }, 4);
  ws.on('message', (d) => { const m = JSON.parse(d); rec.push([m.c[0], +m.c[1].toFixed(1), +performance.now().toFixed(1)]); });
  setTimeout(() => { clearInterval(t); setTimeout(() => { writeFileSync(out, JSON.stringify(rec)); const l = rec.map((r) => r[2] - r[1]).sort((a, b) => a - b); const q = (p) => l[Math.floor((l.length - 1) * p)].toFixed(0); console.log('n', rec.length, 'of', n, 'rtt p1/p50/p90/p98/max', q(.01), q(.5), q(.9), q(.98), q(1)); ws.terminate(); }, 2000); }, secs * 1000);
});
