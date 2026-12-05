// Records three idle sockets side by side (no room), 15 pings a second each, so "use whichever arrives first"
// can be judged on real data. Stops at once if anyone starts playing.
import WebSocket from 'ws';
import { writeFileSync } from 'node:fs';
const secs = +(process.argv[2] || 300), out = process.argv[3], N = 3;
const busy = async () => { try { return (await (await fetch('http://192.168.68.105:3008/health')).json()).players > 0; } catch { return false; } };
if (await busy()) { console.log('players on'); process.exit(1); }
const rec = [...Array(N)].map(() => []), colo = []; const socks = [];
await Promise.all([...Array(N)].map((_, i) => new Promise((ok) => { const ws = new WebSocket('wss://pinewars.jrheaton.com/ws'); socks[i] = ws; ws.on('upgrade', (r) => { colo[i] = (r.headers['cf-ray'] || '').split('-')[1]; }); ws.on('open', ok); ws.on('message', (d) => { const m = JSON.parse(d); rec[i][m.c[0]] = +(performance.now() - m.c[1]).toFixed(1); }); ws.on('error', ok); })));
let n = 0; const t0 = performance.now();
const t = setInterval(() => { while (performance.now() >= t0 + n * (1000 / 15)) { const s = JSON.stringify({ t: 'ping', c: [n, performance.now()] }); for (const w of socks) if (w.readyState === 1) w.send(s); n++; } }, 4);
const end = async () => { clearInterval(t); clearInterval(b); await new Promise((r) => setTimeout(r, 2500)); writeFileSync(out, JSON.stringify({ colo, n, rec })); for (const w of socks) w.terminate(); process.exit(0); };
const b = setInterval(async () => { if (await busy()) end(); }, 4000);
setTimeout(end, secs * 1000);
