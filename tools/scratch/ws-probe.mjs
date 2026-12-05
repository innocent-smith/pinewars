// Connects as a player (quick match), sends input at 30 Hz with tap combos and held lunges, and reports:
// gaps between snapshots, game-time vs wall-time drift, and positions that jump further than a body can move.
// usage: node ws-probe.mjs <ws url> <http base for build> [seconds] [species]
import WebSocket from 'ws';
const [,, url, http, secs = '45', species = 'wolf'] = process.argv;
let build = 'dev';
try { build = (await (await fetch(http + '/health')).json()).build; } catch (e) { console.log('health failed', e.message); }
// Never add load to the live server while someone's playing.
if (!/localhost/.test(http) && !process.env.FORCE) { const h = await (await fetch(http + '/health')).json(); if (h.players > 0) { console.log('someone is playing; not probing'); process.exit(2); } }
const ws = new WebSocket(url);
let seq = 0, spawnN = 0, me = null, t0 = 0, last = 0, snaps = 0, closed = null, bytes = 0;
const gaps = [], drift = [], jumps = [], bad = [];
const prev = new Map(); let prevTm = 0, firstTm = null, firstWall = 0, ackLag = [];
let yaw = 0;
ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', mode: 'quick', name: 'Probe', species, build })));
ws.on('close', (c, r) => { closed = [c, String(r), ((performance.now() - t0) / 1000).toFixed(1)]; });
ws.on('error', (e) => bad.push('ERR ' + e.message));
ws.on('message', (d) => {
  bytes += d.length;
  const m = JSON.parse(d.toString());
  if (m.t === 'err') bad.push(JSON.stringify(m));
  if (m.t !== 's') return;
  const now = performance.now();
  if (!t0) { t0 = now; }
  if (last) gaps.push(now - last);
  last = now; snaps++;
  if (firstTm == null) { firstTm = m.tm; firstWall = now; } else drift.push((now - firstWall) - (m.tm - firstTm));
  if (m.me) { me = m.me; spawnN = m.me.spawnN; for (const k in m.me) if (m.me[k] === null) bad.push('null me.' + k); ackLag.push(seq - m.me.ack); }
  const dtm = (m.tm - prevTm) / 1000; prevTm = m.tm;
  for (const p of m.p) {
    if (p.some((v) => v === null)) bad.push('null in player ' + p[0] + ': ' + JSON.stringify(p));
    const q = prev.get(p[0]);
    if (q && (p[7] & 1) && (q[7] & 1)) {
      const d = Math.hypot(p[1] - q[1], p[3] - q[3]) / 100, v = d / Math.max(0.03, dtm);
      if (v > 20) jumps.push(`id${p[0]} sp${p[9]} ${d.toFixed(2)}m in ${(dtm * 1000) | 0}ms flags=${p[7]} combo=${p[13]}`);
    }
    prev.set(p[0], p);
  }
});
let n = 0;
const iv = setInterval(() => {
  if (ws.readyState !== 1 || !t0) return;
  n++;
  // Tap three times a second for a while, then hold for a lunge; run forward and turn slowly.
  const c = n % 150, b = c < 60 ? (c % 9 === 0 ? 1 : 0) : c > 80 && c < 105 ? 1 : 0;
  yaw += 0.01;
  ws.send(JSON.stringify({ t: 'in', c: [[++seq, 0, 1, +yaw.toFixed(4), 0, b, spawnN]] }));
}, 1000 / 30);
await new Promise((r) => setTimeout(r, +secs * 1000 + 4000));
clearInterval(iv);
const st = (a) => { if (!a.length) return 'none'; const s = [...a].sort((x, y) => x - y); const q = (k) => s[Math.min(s.length - 1, Math.floor(s.length * k))].toFixed(0); return `median ${q(0.5)} p95 ${q(0.95)} p99 ${q(0.99)} max ${q(1)}`; };
console.log(`build ${build} snapshots ${snaps} bytes ${(bytes / 1024) | 0}KB closed ${closed ? JSON.stringify(closed) : 'no'}`);
console.log('snapshot gap ms:', st(gaps), '| >150ms:', gaps.filter((g) => g > 150).length, '>400ms:', gaps.filter((g) => g > 400).length);
console.log('game clock behind wall ms:', st(drift), 'last', drift.at(-1)?.toFixed(0));
console.log('unacked inputs:', st(ackLag));
console.log('jumps:', jumps.length, jumps.slice(0, 8).join(' ; '));
console.log('bad:', bad.length, [...new Set(bad)].slice(0, 6).join(' ; '));
ws.close(); process.exit(0);
