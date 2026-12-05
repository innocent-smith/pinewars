// How steady is the line? Sends the game's ping 30 times a second over an idle socket (no hello, so no
// room or match is opened) and reports round trips. Refuses while anyone is playing.
import WebSocket from 'ws';
const secs = +(process.argv[2] || 60);
const h = await (await fetch('https://pinewars.jrheaton.com/health')).json();
if (h.players && !process.env.FORCE) { console.log('players on, not probing', h); process.exit(1); }
const urls = process.argv.slice(3);
await Promise.all(urls.map((u) => new Promise((done) => {
  const ws = new WebSocket(u), rtt = [], gaps = []; let last = 0;
  ws.on('error', (e) => { console.log(u, 'ERR', e.message); done(); });
  ws.on('open', () => {
    const t = setInterval(() => ws.send(JSON.stringify({ t: 'ping', c: performance.now() })), 33);
    ws.on('message', (d) => { const n = performance.now(), m = JSON.parse(d); rtt.push(n - m.c); if (last) gaps.push(n - last); last = n; });
    setTimeout(() => { clearInterval(t); setTimeout(() => {
      ws.terminate();
      const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor((a.length - 1) * p)].toFixed(0);
      console.log(u.split('/')[2], 'n', rtt.length, 'rtt p50/p90/p99/max', q(rtt, .5), q(rtt, .9), q(rtt, .99), q(rtt, 1), '| gap p99/max', q(gaps, .99), q(gaps, 1), '| gaps >150ms', gaps.filter((g) => g > 150).length);
      done();
    }, 1500); }, secs * 1000);
  });
})));
