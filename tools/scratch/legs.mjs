// Which leg is slow? Keep-alive requests to Cloudflare's own page (no tunnel) and to /health (through it).
import https from 'node:https';
const secs = +(process.argv[2] || 30), fam = +(process.argv[3] || 0);
const run = (name, path) => new Promise((done) => {
  const agent = new https.Agent({ keepAlive: true, maxSockets: 1 }); const r = []; const end = performance.now() + secs * 1000; let ip = '';
  const go = () => {
    if (performance.now() > end) { const s = r.slice(2).sort((a, b) => a - b), q = (p) => s[Math.floor((s.length - 1) * p)].toFixed(0); console.log(name.padEnd(14), ip, 'n', s.length, 'min/p50/p90/p98/max', q(0), q(.5), q(.9), q(.98), q(1)); agent.destroy(); return done(); }
    const a = performance.now();
    const rq = https.get({ host: 'pinewars.jrheaton.com', path, agent, family: fam || undefined }, (res) => { ip = res.socket.remoteFamily + ' ' + (res.headers['cf-ray'] || '').split('-')[1]; res.resume(); res.on('end', () => { r.push(performance.now() - a); setTimeout(go, 60); }); });
    rq.on('error', (e) => { console.log(name, e.message); setTimeout(go, 500); });
  };
  go();
});
await Promise.all([run('edge only', '/cdn-cgi/trace'), run('through tunnel', '/health')]);
