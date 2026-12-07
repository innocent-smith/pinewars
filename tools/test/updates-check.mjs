// The Updates notes (client/src/updates.js) are well formed: real dates, newest first, one entry a day,
// a title and at least one line each, plain text (the page escapes it; only **stars** become bold).
import { UPDATES } from '../../client/src/updates.js';
let n = 0; const bad = [];
const check = (ok, what) => { n++; if (!ok) bad.push(what); };
check(Array.isArray(UPDATES) && UPDATES.length > 0, 'UPDATES is a non-empty list');
UPDATES.forEach((u, i) => {
  const at = `entry ${i} (${u && u.date})`;
  check(/^\d{4}-\d{2}-\d{2}$/.test(u.date) && !isNaN(Date.parse(u.date + 'T12:00:00Z')), `${at}: date is YYYY-MM-DD`);
  check(i === 0 || u.date < UPDATES[i - 1].date, `${at}: older than the entry above it (newest first, one per day)`);
  check(typeof u.title === 'string' && u.title.trim().length > 0, `${at}: has a title`);
  check(Array.isArray(u.items) && u.items.length > 0 && u.items.every((t) => typeof t === 'string' && t.trim()), `${at}: has lines`);
  for (const t of [u.title, ...(u.items || [])]) check(!/[<>]/.test(t) && (t.match(/\*\*/g) || []).length % 2 === 0, `${at}: plain text with paired ** in "${String(t).slice(0, 40)}"`);
});
if (bad.length) { for (const b of bad) console.log('FAIL ' + b); process.exit(1); }
console.log(`updates: ${UPDATES.length} entries, all ${n} checks pass`);
