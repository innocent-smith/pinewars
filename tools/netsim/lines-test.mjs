// Two lines merged: every message once and in order, through stalls, drops, a late joiner and real gaps.
import { Merge } from '../../client/src/lines.js';
let sd = 5; const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
let bad = 0, runs = 0;
for (let run = 0; run < 400; run++) {
  let t = 0; const got = []; const m = new Merge((x) => got.push(x.n), () => t);
  const N = 300, ev = []; const lines = [{ from: 1, to: N }, { from: 1 + Math.floor(rnd() * 60), to: rnd() < 0.5 ? N : 100 + Math.floor(rnd() * 150) }, { from: 180, to: N }];
  lines.forEach((L, i) => { let at = 0; ev.push([(L.from - 1) * 66 + 1 - 0.5, 'open', i]); for (let n = L.from; n <= L.to; n++) { at = Math.max(at, n * 66 + 40 + rnd() * 50 + (rnd() < 0.03 ? 200 + rnd() * 900 : 0)); ev.push([at, 'msg', i, n]); } if (L.to < N) ev.push([at + 1, 'close', i]); });
  ev.sort((a, b) => a[0] - b[0]);
  for (const [at, k, i, n] of ev) { t = at; if (k === 'open') m.open(i); else if (k === 'close') m.close(i); else m.push(i, n, { n }); }
  runs++; if (got.length !== N || got.some((x, i) => x !== i + 1)) { bad++; if (bad < 4) console.log('run', run, 'got', got.length, 'first wrong', got.findIndex((x, i) => x !== i + 1)); }
}
console.log(`${runs} runs, ${bad} wrong`);
// A message the server never sent (a line too backed up): carry on without it.
{ let t = 0; const got = []; const m = new Merge((x) => got.push(x.n), () => t); m.open('a'); for (const n of [1, 2, 3, 6, 7]) { t += 66; m.push('a', n, { n }); } console.log('one line, gap:', got.join(',') === '1,2,3,6,7' ? 'ok' : got); }
{ let t = 0; const got = []; const m = new Merge((x) => got.push(x.n), () => t); m.open('a'); m.open('b'); m.push('b', 1, { n: 1 }); for (const n of [2, 4]) m.push('a', n, { n }); t = 2000; m.push('a', 5, { n: 5 }); console.log('silent other line, gap:', got.join(',') === '1,2,4,5' ? 'ok' : got); }
