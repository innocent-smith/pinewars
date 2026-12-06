// One call from the microphone, for the sound lab's Record buttons. It listens for you to start, keeps a moment from
// just before, stops once you've gone quiet (or when told to), and trims the silence off both ends. The browser's voice
// processing is off: noise suppression and gain riding smear exactly the breath and rasp a creature's voice is made of.
const TAP = `registerProcessor('pw-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
  process([i]) {
    const c = i[0];
    if (c) for (let k = 0; k < c.length; k++) { this.b[this.n++] = c[k]; if (this.n === 1024) { this.port.postMessage(this.b); this.b = new Float32Array(1024); this.n = 0; } }
    return true;
  }
});`;
const rmsOf = (d) => { let a = 0; for (let i = 0; i < d.length; i++) a += d[i] * d[i]; return Math.sqrt(a / d.length); };
const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1] || 0;

// Returns { done, stop(), cancel(), why }. done resolves to { data, sr } once a call is recorded, or null (why says why).
// onState('wait') while it listens, onState('rec', seconds) while it records; onLevel(rms) for a meter.
export function listen({ onState, onLevel, most = 6, wait = 12 } = {}) {
  let end = null, called = null;
  const ctl = { why: '', stop: () => (end ? end(true, true) : (called = true)), cancel: () => (end ? end(false) : (called = false)) };
  ctl.done = (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    if (called !== null) { stream.getTracks().forEach((t) => t.stop()); ctl.why = 'Cancelled'; return null; }
    const ctx = new AudioContext(), sr = ctx.sampleRate, url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream), tap = new AudioWorkletNode(ctx, 'pw-tap');
    src.connect(tap); tap.connect(ctx.destination); // (it writes nothing out; the connection just keeps it running)
    return new Promise((resolve) => {
      const hop = 1024 / sr, pre = [], take = [], seen = [];
      let phase = 'floor', t = 0, floor = 0.002, got = 0, still = 0;
      end = (keep, byHand = false) => {
        if (phase === 'done') return;
        const was = phase; phase = 'done';
        tap.port.onmessage = null; src.disconnect(); tap.disconnect(); stream.getTracks().forEach((x) => x.stop()); ctx.close();
        if (!keep || was !== 'rec') { ctl.why = keep || was === 'wait' && t > wait ? 'Nothing heard' : 'Cancelled'; resolve(null); return; }
        let n = take.reduce((a, b) => a + b.length, 0);
        const data = new Float32Array(n); n = 0;
        for (const b of take) { data.set(b, n); n += b.length; }
        // Stopped by a click or a key: that's in the last moment of it.
        resolve({ data: trim(byHand ? data.subarray(0, Math.max(0, data.length - Math.round(0.12 * sr))) : data, sr, floor), sr });
      };
      tap.port.onmessage = ({ data }) => {
        const r = rmsOf(data); t += hop; onLevel?.(r);
        // The first moment is the room: how loud it is says how loud a voice has to be.
        if (phase === 'floor') { seen.push(r); if (t >= 0.3) { floor = median(seen); phase = 'wait'; onState?.('wait'); } return; }
        if (phase === 'wait') {
          pre.push(data); while (pre.length * hop > 0.35) pre.shift();
          if (r > Math.max(0.01, floor * 4)) { phase = 'rec'; take.push(...pre); onState?.('rec', 0); } else if (t > wait) end(false);
          return;
        }
        take.push(data); got += hop; onState?.('rec', got);
        still = r < Math.max(0.005, floor * 2.5) ? still + hop : 0;
        if ((still > 0.8 && got > 0.3) || got > most) end(true);
      };
      if (called !== null) end(called, true);
    });
  })();
  return ctl;
}

// Silence off both ends (keeping the breath on the way in and the tail on the way out), any offset gone, soft edges,
// and the peak at -1 dBFS.
function trim(x, sr, floor) {
  const F = Math.round(sr * 0.01), n = Math.floor(x.length / F);
  if (n < 3) return x;
  const e = new Float32Array(n);
  for (let f = 0; f < n; f++) e[f] = rmsOf(x.subarray(f * F, f * F + F));
  const th = Math.max(Math.max(...e) * 0.03, floor * 2);
  let a = 0, b = n - 1;
  while (a < b && e[a] < th) a++;
  while (b > a && e[b] < th) b--;
  const out = x.slice(Math.max(0, (a - 4) * F), Math.min(x.length, (b + 16) * F));
  const k = 1 - Math.exp((-2 * Math.PI * 30) / sr);
  let lo = out[0] || 0, peak = 0;
  for (let i = 0; i < out.length; i++) { lo += (out[i] - lo) * k; out[i] -= lo; }
  const fin = Math.round(0.004 * sr), fout = Math.min(Math.round(0.04 * sr), out.length >> 1);
  for (let i = 0; i < fin && i < out.length; i++) out[i] *= i / fin;
  for (let i = 0; i < fout; i++) out[out.length - 1 - i] *= i / fout;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] *= 0.89 / peak;
  return out;
}
