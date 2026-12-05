// Can the direct-line library take the server down? A real server, and throwaway client processes that open
// lines, play, and leave every way there is (politely, by sudden death, mid-handshake, with junk offers).
import { spawn } from 'node:child_process'; import WebSocket from 'ws'; import { fileURLToPath } from 'node:url';
const P = 3071, U = 3079, me = fileURLToPath(import.meta.url);
if (process.argv[2] === 'client') {
  const nd = (await import('node-datachannel')).default; const how = process.argv[3], build = process.argv[4];
  const ws = new WebSocket(`ws://localhost:${P}/ws`, { headers: { 'cf-connecting-ip': '9.9.9.9' } }); let pc, dc, got = 0, seq = 0;
  ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', mode: 'quick', name: 'S', build, sid: 's' + Math.random() })));
  ws.on('message', (d) => { const m = JSON.parse(d);
    if (m.t === 'home') {
      if (how === 'junk') { for (const sdp of ['', 'v=0', 'x'.repeat(5000), 'v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n']) ws.send(JSON.stringify({ t: 'rtc', sdp })); setTimeout(() => process.exit(0), 900); return; }
      pc = new nd.PeerConnection('c', { iceServers: [] });
      pc.onLocalDescription((sdp, type) => { if (type === 'offer') { ws.send(JSON.stringify({ t: 'rtc', sdp: sdp.split(/\r?\n/).filter((l) => l && !l.startsWith('a=candidate')).join('\r\n') + '\r\n' })); if (how === 'halfway') setTimeout(() => process.kill(process.pid, 'SIGKILL'), 5 + Math.random() * 60); } });
      dc = pc.createDataChannel('line', { unordered: true, maxRetransmits: 0 });
      dc.onOpen(() => { setInterval(() => { try { dc.sendMessage(JSON.stringify({ t: 'in', c: [[++seq, 0, 1, 0, 0, 0, 1]] })); if (how === 'junkmsg') { dc.sendMessage('{'); dc.sendMessage('x'.repeat(20000)); dc.sendMessageBinary(Buffer.alloc(100)); } } catch {} }, 33); });
      dc.onMessage(() => { if (++got === 25) { if (how === 'polite') { dc.close(); pc.close(); setTimeout(() => process.kill(process.pid, 'SIGKILL'), 100); } else if (how === 'wsfirst') { ws.terminate(); setTimeout(() => process.kill(process.pid, 'SIGKILL'), 400); } else process.kill(process.pid, 'SIGKILL'); } });
    } if (how === 'x') return; if (m.t === 'rtc') try { pc.setRemoteDescription(m.sdp, 'answer'); } catch (e) { console.log('client', e.message); } });
  setTimeout(() => process.kill(process.pid, 'SIGKILL'), 9000);
} else {
  const rounds = +(process.argv[2] || 40); const logs = [];
  const px = (await import('node:http')).createServer((q, s) => { import('node:http').then((h) => h.request({ port: P, path: q.url, headers: { 'cf-connecting-ip': '9.9.9.9' } }, (a) => { s.writeHead(204); s.end(); a.resume(); }).end()); }).listen(P + 1);
  const up = async () => { const srv = spawn('node', ['server/index.js'], { cwd: '/home/jake/pinewars', env: { ...process.env, PORT: P, HOME_ADDR: '127.0.0.1', HOME_PORT: U, PUBLIC_URL: `http://localhost:${P + 1}` } }); srv.stderr.on('data', (d) => logs.push('ERR ' + d)); srv.stdout.on('data', (d) => logs.push(String(d).trim())); srv.done = new Promise((r) => srv.on('exit', (c, s) => r([c, s]))); for (let i = 0; i < 60; i++) { try { const j = await (await fetch(`http://localhost:${P}/health`)).json(); srv.build = j.build; break; } catch { await new Promise((r) => setTimeout(r, 100)); } } return srv; };
  let srv = await up(), dead = null; srv.done.then((x) => { dead = x; });
  const hows = ['polite', 'sudden', 'halfway', 'junk', 'junkmsg', 'wsfirst'], n = {};
  for (let i = 0; i < rounds && !dead; i++) await Promise.all([0, 1, 2, 3].map((k) => new Promise((r) => { const how = hows[(i * 4 + k) % hows.length]; n[how] = (n[how] || 0) + 1; const c = spawn('node', [me, 'client', how, srv.build], { cwd: '/home/jake/pinewars' }); c.on('exit', r); })));
  await new Promise((r) => setTimeout(r, 12000)); const h = dead ? null : await (await fetch(`http://localhost:${P}/health`)).json();
  console.log('clients', JSON.stringify(n), dead ? 'SERVER DIED ' + JSON.stringify(dead) : 'server alive', JSON.stringify(h), 'direct opened', logs.filter((l) => /direct line open/.test(l)).length, 'closed', logs.filter((l) => /direct line closed/.test(l)).length, 'other', logs.filter((l) => /ERR|CRASH|failed/.test(l)).slice(0, 3));
  if (!dead) { const m = (await import('node:fs')).readFileSync(`/proc/${srv.pid}/status`, 'utf8'); console.log('memory', m.match(/VmRSS:\s+(\d+)/)[1] / 1024 | 0, 'MB, threads', m.match(/Threads:\s+(\d+)/)[1]); srv.kill('SIGTERM'); console.log('stop after stress', JSON.stringify(await srv.done)); }
  const ends = {}; for (let i = 0; i < 8; i++) { srv = await up(); const c = spawn('node', [me, 'client', 'stay', srv.build], { cwd: '/home/jake/pinewars' }); await new Promise((r) => setTimeout(r, 1600)); srv.kill('SIGTERM'); const e = JSON.stringify(await srv.done); ends[e] = (ends[e] || 0) + 1; c.kill('SIGKILL'); }
  console.log('stops while a line is open', JSON.stringify(ends)); process.exit(0);
}
