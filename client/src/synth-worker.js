// Makes the game's sounds on a thread of its own, a take at a time, most-wanted first: the first takes of everything,
// then the rest. Told { takes } (the most of each) to start; answers { name, take, data }.
import { SOUNDS, render } from './synth.js';
const FIRST = ['ui', 'step', 'stepGrass', 'swing', 'hit', 'clang', 'knock', 'stepWood', 'swingLight', 'heavySwing', 'pickSwing', 'twang', 'thunk', 'jingle', 'land', 'jump'];
self.onmessage = (e) => {
  const most = e.data.takes, names = [...FIRST, ...Object.keys(SOUNDS).filter((n) => !FIRST.includes(n))];
  const jobs = [];
  for (let k = 0; k < most; k++) for (const n of names) if (k < SOUNDS[n][0]) jobs.push([n, k]);
  const next = () => {
    const j = jobs.shift();
    if (!j) { self.postMessage({ done: true }); return; }
    let data = null; try { data = render(j[0], j[1]); } catch {}
    if (data) self.postMessage({ name: j[0], take: j[1], data }, [data.buffer]);
    setTimeout(next, 0);
  };
  next();
};
