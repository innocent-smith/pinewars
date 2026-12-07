// The honors read out by the fire when a battle ends. Everyone gets one: whatever they did that stood out the most,
// worked out on the server from what it counted for each of them (server/game.js: stats), so every page shows the same.
//
// key: the count it reads. par: about what a good battle's worth of it looks like; a creature's honor is the one where
// it did the most against its par. min: the least that earns it at all. cap: the most its score may reach (3 if not
// given, so no one count runs away with it: between two at the top the earlier in this list wins. The ones anybody
// can earn just by being there stay under 1, so a real feat always comes first). icon: its picture
// (client/index.html, i-*). say: the line under the name.
const n1 = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
export const HONORS = [
  { id: 'streak', key: 'best', par: 4, min: 3, name: 'On a tear', icon: 'swords', say: (n) => `${n} knockouts in a row` },
  { id: 'champion', key: 'k', par: 7, min: 1, name: 'Champion', icon: 'swords', say: (n) => n1(n, 'A knockout', 'knockouts') },
  { id: 'wall', key: 'pb', par: 4, min: 1, name: 'Wall of oak', icon: 'shield', say: (n) => n1(n, 'A perfect block', 'perfect blocks') },
  { id: 'answer', key: 'rip', par: 4, min: 1, name: 'Quick answer', icon: 'sword', say: (n) => n1(n, 'A riposte landed', 'ripostes landed') },
  { id: 'eagle', key: 'far', par: 38, min: 22, name: 'Eagle eye', icon: 'arrow', say: (n) => `A hit from ${n} m` },
  { id: 'sharp', key: 'head', par: 4, min: 2, name: 'Sharpshooter', icon: 'arrow', say: (n) => `${n} shots to the head` },
  { id: 'arm', key: 'toss', par: 3, min: 1, name: 'Good arm', icon: 'star', say: (n) => n1(n, 'A throw on target', 'throws on target') },
  { id: 'bees', key: 'sting', par: 10, min: 3, name: 'Beekeeper', icon: 'star', say: (n) => `${n} bee stings` },
  { id: 'gold', key: 'gold', par: 0.5, min: 1, name: 'Struck gold', icon: 'star', say: () => 'Found the golden pumpkin' },
  { id: 'nick', key: 'nick', par: 2, min: 1, name: 'Just in time', icon: 'heart', say: (n) => n1(n, 'A rescue with moments to spare', 'rescues with moments to spare') },
  { id: 'friend', key: 'up', par: 3, min: 1, name: 'Friend in need', icon: 'heart', say: (n) => n1(n, 'Got a friend back up', 'friends got back up') },
  { id: 'builder', key: 'mend', par: 200, min: 40, name: 'Master builder', icon: 'hammer', say: (n) => `${n} wood mended` },
  { id: 'breaker', key: 'wreck', par: 350, min: 80, name: 'Woodbreaker', icon: 'axe', say: (n) => `${n} wood broken` },
  { id: 'bearer', key: 'cap', par: 45, min: 10, name: 'Standard bearer', icon: 'flag', say: (n) => `${n}s on the banner` },
  { id: 'boot', key: 'kick', par: 4, min: 2, name: 'Best boot', icon: 'boot', say: (n) => `${n} kicks landed` },
  { id: 'bark', key: 'took', par: 600, min: 200, cap: 0.9, name: 'Tough as bark', icon: 'shield', say: (n) => `Took ${n} damage` },
  { id: 'five', key: 'five', par: 6, min: 2, cap: 0.85, name: 'Thick as thieves', icon: 'cheer', say: (n) => `${n} high fives` },
  { id: 'heart', key: 'cheer', par: 12, min: 4, cap: 0.8, name: 'Heart of the camp', icon: 'cheer', say: (n) => `${n} cheers` },
  { id: 'back', key: 'd', par: 8, min: 3, cap: 0.7, name: 'Never stayed down', icon: 'paw', say: (n) => `Came back ${n} times` },
  { id: 'company', key: null, name: 'Good company', icon: 'paw', say: () => 'There to the end' },
];
export const HONOR = Object.fromEntries(HONORS.map((h) => [h.id, h]));

// One creature's honors, best first: [[score, honor, n], ...]. (Good company is always there, last.)
export function standing(stats) {
  const out = [];
  for (const h of HONORS) {
    if (!h.key) { out.push([0.01, h, 0]); continue; }
    const n = Math.round(stats[h.key] || 0);
    if (n < (h.min || 1)) continue;
    out.push([Math.min(h.cap ?? 3, n / h.par), h, n]);
  }
  return out.sort((a, b) => b[0] - a[0]);
}

// Who gets what. rows: [{ id, bot, stats }]. Players choose before bots, the ones with the most to show first; each
// takes the best of theirs that nobody has yet, so long as it's not far behind their very best (so a table of friends
// hears different honors read out, where it's fair to). Returns [[id, honor id, n, score], ...], players first.
export function pickHonors(rows) {
  const all = rows.map((r) => ({ r, s: standing(r.stats) }));
  all.sort((a, b) => (a.r.bot ? 1 : 0) - (b.r.bot ? 1 : 0) || b.s[0][0] - a.s[0][0]);
  const taken = new Set(), out = [];
  for (const { r, s } of all) {
    const top = s[0][0];
    const pick = s.find((e) => !taken.has(e[1].id) && e[1].key && e[0] >= top * 0.6) || s[0];
    taken.add(pick[1].id);
    out.push([r.id, pick[1].id, pick[2], Math.round(pick[0] * 100) / 100]);
  }
  return out;
}
