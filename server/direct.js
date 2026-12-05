// A direct line for players on the same home network as the server. The normal page reaches the server out
// over the internet and back; at home, a WebRTC data channel straight to this machine skips all of that. It
// carries the same numbered messages as a player's sockets (see lines.js on the page), as one more line, so
// when it isn't there nothing else changes. It's only ever offered to players whose internet address is the
// server's own, so nobody else is sent looking for a machine on their network.
const ADDR = process.env.HOME_ADDR || '', PORT = +(process.env.HOME_PORT || 3009), PUBLIC = process.env.PUBLIC_URL || '';
let nd = null;

export async function loadDirect() {
  if (!ADDR) return false;
  try { const m = await import('node-datachannel'); nd = m.default?.PeerConnection ? m.default : m; return true; }
  catch (e) { console.log(`${new Date().toISOString()} no direct lines: ${e.message.split('\n')[0]}`); return false; }
}
export const directReady = () => !!nd;
export function closeDirect() { try { nd?.cleanup(); } catch {} }

// ---- is this player at home? Ask our own public page who we look like from outside, and compare. ----
let home = '', askedAt = 0, nonce = '', asking = null;
export function sawWhoami(k, ip) { if (nonce && k === nonce && ip) home = ip; }
function ask(random) {
  askedAt = Date.now(); nonce = random();
  return fetch(`${PUBLIC}/whereami?k=${nonce}`, { signal: AbortSignal.timeout(6000) }).catch(() => {}).finally(() => { nonce = ''; asking = null; });
}
export async function isHome(ip, random) {
  if (!nd || !PUBLIC || !ip) return false;
  // The house's address changes now and then; check again if it's been a while or it doesn't match.
  const old = Date.now() - askedAt;
  if (!home || old > 600000 || (ip !== home && old > 15000)) await (asking ||= ask(random));
  return ip === home;
}

// Answers a page's offer. onAnswer(sdp) goes back to the page; onLine(line) when the channel opens; the line looks
// like a socket to the rest of the server. onText(line, text) and onGone(line) follow.
export function answer(offer, { onAnswer, onLine, onText, onGone }) {
  let pc, line = null, dc = null, done = false;
  const shut = () => {
    if (done) return; done = true;
    clearTimeout(timer);
    if (line) { line.open = false; onGone(line); }
    setTimeout(() => { try { pc.close(); } catch {} }, 0); // not from inside one of its own callbacks
  };
  const timer = setTimeout(() => { if (!line) shut(); }, 15000);
  try {
    pc = new nd.PeerConnection('home', { iceServers: [], enableIceUdpMux: true, portRangeBegin: PORT, portRangeEnd: PORT });
    pc.onLocalDescription((sdp, type) => {
      if (type !== 'answer' || done) return;
      // Inside its container this machine only knows private addresses; name the one the house can reach.
      const lines = sdp.split(/\r?\n/).filter((l) => l && !/^a=(candidate|end-of-candidates)/.test(l));
      onAnswer(lines.concat(`a=candidate:1 1 UDP 2122260223 ${ADDR} ${PORT} typ host`, 'a=end-of-candidates', '').join('\r\n'));
    });
    pc.onStateChange((s) => { if (s === 'failed' || s === 'closed' || s === 'disconnected') shut(); });
    pc.onDataChannel((ch) => {
      if (dc || done) return;
      dc = ch;
      const put = (s) => { try { if (line.open && dc.isOpen() && dc.bufferedAmount() < 128 * 1024) dc.sendMessage(s); } catch {} };
      line = {
        direct: true, open: true, c: null, msgs: 0, heard: Date.now(),
        get readyState() { return this.open ? 1 : 3; },
        get bufferedAmount() { return 0; },
        // Nothing is resent on this channel (waiting for a resend would hold up what follows), so each message
        // goes twice, a moment apart; the page drops the spare. Anything too big goes by the sockets alone.
        send(s) { if (s.length > 48000) return; put(s); setTimeout(put, 20, s); },
        close: shut, terminate: shut,
      };
      dc.onMessage((m) => { line.heard = Date.now(); if (!done && typeof m === 'string' && m.length < 32768) onText(line, m); });
      dc.onClosed(shut);
      dc.onError(shut);
      onLine(line);
    });
    pc.setRemoteDescription(offer, 'offer');
  } catch (e) { console.log(`${new Date().toISOString()} direct line failed: ${e.message}`); if (pc) shut(); else { done = true; clearTimeout(timer); } }
  return shut;
}
