// When to draw everyone else. Snapshots arrive in clumps on a poor line, and the server's clock can slip
// if it's busy, so drawing at "now minus a fixed delay" makes creatures overshoot and snap back. Instead a
// playback clock runs smoothly a little behind the newest snapshot: it never runs past what has arrived
// (creatures pause rather than fly off), it speeds up gently to catch up, and the delay grows with jitter.
const WINDOW = 150, MIN_DELAY = 110, MAX_DELAY = 500, LOST_MS = 2500;

export const newClock = () => ({ pt: null, off: null, delay: 120, win: [], low: 0 });

export function onSnap(c, tm, now) {
  const o = tm - now;
  // Five in a row well behind: the line got slower or the server's clock slipped. Start measuring afresh.
  c.low = c.off != null && o < c.off - 80 ? c.low + 1 : 0;
  c.win.push(o);
  if (c.low >= 5) { c.win = c.win.slice(-5); c.low = 0; }
  if (c.win.length > WINDOW) c.win.shift();
  c.off = Math.max(...c.win);
  const late = c.win.map((v) => c.off - v).sort((a, b) => a - b);
  const want = Math.max(MIN_DELAY, Math.min(MAX_DELAY, 80 + late[Math.floor((late.length - 1) * 0.97)]));
  c.delay += (want - c.delay) * (want > c.delay ? 0.2 : 0.02);
}

// The two snapshots to draw between, and how far along (0..1).
export function pick(c, snaps, now, dt) {
  const newest = snaps[snaps.length - 1].tm, target = now + c.off - c.delay;
  if (c.pt == null || Math.abs(target - c.pt) > LOST_MS) c.pt = target;
  else c.pt += dt * 1000 * (1 + Math.max(-0.25, Math.min(0.8, (target - c.pt) / 400)));
  if (c.pt > newest) c.pt = newest;
  let i = snaps.length - 1;
  while (i > 0 && snaps[i - 1].tm > c.pt) i--;
  const b = snaps[i], a = snaps[Math.max(0, i - 1)];
  return { a, b, k: b.tm > a.tm ? Math.max(0, Math.min(1, (c.pt - a.tm) / (b.tm - a.tm))) : 1 };
}
