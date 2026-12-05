// Does opening a direct line stall the server? Times the event loop while many are opened and closed.
import { monitorEventLoopDelay } from 'node:perf_hooks';
process.env.HOME_ADDR = '127.0.0.1'; process.env.HOME_PORT = '3069';
const { loadDirect, answer, closeDirect } = await import('../../server/direct.js'); await loadDirect();
const nd = (await import('node-datachannel')).default;
const h = monitorEventLoopDelay({ resolution: 1 }); let worstSync = 0, opened = 0, got = 0; const t0 = performance.now();
await new Promise((r) => setTimeout(r, 300)); h.enable();
for (let i = 0; i < 12; i++) {
  const pc = new nd.PeerConnection('client', { iceServers: [] });
  await new Promise((done) => {
    let sent = false;
    pc.onLocalDescription((sdp, type) => { if (type !== 'offer' || sent) return; sent = true;
      const a = performance.now();
      answer(sdp.split(/\r?\n/).filter((l) => l && !l.startsWith('a=candidate')).join('\r\n') + '\r\n', { onAnswer: (s) => { try { pc.setRemoteDescription(s, 'answer'); } catch (e) { console.log(e.message); } }, onLine: (l) => { opened++; l.send('{"n":1}'); }, onText() {}, onGone() {} });
      worstSync = Math.max(worstSync, performance.now() - a); });
    const dc = pc.createDataChannel('line', { unordered: true, maxRetransmits: 0 }); dc.onMessage(() => { got++; });
    setTimeout(() => { const a = performance.now(); pc.close(); worstSync = Math.max(worstSync, performance.now() - a); done(); }, 700);
  });
}
console.log(`opened ${opened} of 12, messages ${got}; longest call ${worstSync.toFixed(1)}ms; event loop worst ${(h.max / 1e6).toFixed(1)}ms p99 ${(h.percentile(99) / 1e6).toFixed(1)}ms`);
closeDirect(); process.exit(0);
