// Replays recorded round trips (line-record.mjs or line-three.mjs) as snapshot arrivals through the client's
// playback clock: how much of the time others stand still waiting for news, and how far behind they're drawn.
import { readFileSync } from 'node:fs';
const interp = await import(process.argv[2]);
const raw = JSON.parse(readFileSync(process.argv[3], 'utf8'));
// Each trace: list of [send ms, rtt ms].
const traces = Array.isArray(raw) ? { line: raw.map((r) => [r[0] * 1000 / 15, r[2] - r[1]]) }
  : Object.fromEntries([...raw.rec.map((r, i) => [`${i} ${raw.colo[i]}`, r.map((v, n) => [n * 1000 / 15, v])]), ['first of 0,1', raw.rec[0].map((v, n) => [n * 1000 / 15, Math.min(v, raw.rec[1][n] ?? 1e9)])], ['first of 1,2', raw.rec[1].map((v, n) => [n * 1000 / 15, Math.min(v, raw.rec[2][n] ?? 1e9)])], ['first of 0,1,2', raw.rec[0].map((v, n) => [n * 1000 / 15, Math.min(v, raw.rec[1][n] ?? 1e9, raw.rec[2][n] ?? 1e9)])]]);
for (const [name, tr] of Object.entries(traces)) {
  const arr = tr.filter((x) => x && Number.isFinite(x[1])).map(([tm, rtt]) => ({ tm: Math.round(tm), at: tm + rtt }));
  let last = 0; for (const a of arr) { a.at = Math.max(a.at, last); last = a.at; }
  const c = interp.newClock(), snaps = []; let i = 0, frozen = 0, frames = 0, stalls = 0, inStall = 0, lag = 0, fast = 0, prev = null, longest = 0;
  const end = arr.at(-1).at;
  for (let now = arr[0].at; now < end; now += 1000 / 60) {
    while (i < arr.length && arr[i].at <= now) { interp.onSnap(c, arr[i].tm, now); snaps.push(arr[i++]); if (snaps.length > 60) snaps.shift(); }
    if (snaps.length < 3) continue;
    interp.pick(c, snaps, now, 1 / 60);
    if (prev != null && now > arr[0].at + 3000) {
      frames++; const d = c.pt - prev; lag += now - c.pt;
      if (d < 3) { frozen++; inStall += 16.7; if (inStall > longest) longest = inStall; } else { if (inStall > 60) stalls++; inStall = 0; }
      if (d > 16.7 * 1.5) fast++;
    }
    prev = c.pt;
  }
  const r = arr.map((a) => a.at - a.tm).sort((x, y) => x - y), q = (p) => r[Math.floor((r.length - 1) * p)].toFixed(0);
  console.log(name.padEnd(16), `rtt p50/p98/max ${q(.5)}/${q(.98)}/${q(1)}`.padEnd(32), `standing still ${(100 * frozen / frames).toFixed(2)}% (${stalls} stalls over 60ms, longest ${longest.toFixed(0)}ms), hurrying ${(100 * fast / frames).toFixed(1)}%, drawn ${(lag / frames).toFixed(0)}ms behind (vs rtt ${q(.5)})`);
}
