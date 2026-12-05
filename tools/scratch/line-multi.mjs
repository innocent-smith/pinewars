// Several idle sockets at once, each pinging 15 times a second; shows which Cloudflare site each got.
import WebSocket from 'ws';
const secs = +(process.argv[2] || 25), N = +(process.argv[3] || 6), pad = 'x'.repeat(+(process.env.PAD || 0));
const h = await (await fetch('https://pinewars.jrheaton.com/health')).json();
if (h.players) { console.log('players on, not probing', h); process.exit(1); }
await Promise.all([...Array(N)].map((_, i) => new Promise((done) => {
  const ws = new WebSocket('wss://pinewars.jrheaton.com/ws'), r = []; let colo = '?';
  let port = 0, peer = ""; ws.on("upgrade", (res) => { port = res.socket.localPort; peer = res.socket.remoteAddress; colo = (res.headers['cf-ray'] || '').split('-')[1]; });
  ws.on('error', (e) => { console.log(e.message); done(); });
  ws.on('open', () => {
    const t = setInterval(() => ws.send(JSON.stringify({ t: 'ping', c: [performance.now(), pad] })), 66);
    ws.on('message', (d) => r.push(performance.now() - JSON.parse(d).c[0]));
    setTimeout(() => { clearInterval(t); setTimeout(() => { const s = r.sort((a, b) => a - b), q = (p) => s[Math.floor((s.length - 1) * p)].toFixed(0); console.log(i, colo, "port", port, peer, 'n', s.length, 'min/p50/p90/p98/max', q(0), q(.5), q(.9), q(.98), q(1)); ws.terminate(); done(); }, 1500); }, secs * 1000);
  });
})));
