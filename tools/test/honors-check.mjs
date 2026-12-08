// The honors at a battle's end (shared/honors.js): everyone gets one, the right one, and friends hear different ones.
import { HONORS, HONOR, standing, pickHonors } from '../../shared/honors.js';
let n = 0, bad = 0;
const ok = (what, cond, got) => { n++; if (!cond) { bad++; console.log('FAIL', what, got === undefined ? '' : JSON.stringify(got)); } };
const z = () => ({ k: 0, d: 0, wreck: 0, cap: 0, mend: 0, up: 0, pb: 0, rip: 0, head: 0, far: 0, toss: 0, sting: 0, kick: 0, took: 0, best: 0, cheer: 0 });
const of = (o) => ({ ...z(), ...o });
const pick1 = (o) => pickHonors([{ id: 1, bot: false, stats: of(o) }])[0];

ok('every honor has a name, a picture and a line', HONORS.every((h) => h.id && h.name && h.icon && typeof h.say(3) === 'string' && h.say(1).length > 3));
ok('ids are all different', new Set(HONORS.map((h) => h.id)).size === HONORS.length);
ok('nothing done: good company', pick1({})[1] === 'company', pick1({}));
ok('a player who only went down a lot still has their own', pick1({ d: 6 })[1] === 'back', pick1({ d: 6 }));
ok('cheering alone earns the heart of the camp', pick1({ cheer: 9 })[1] === 'heart', pick1({ cheer: 9 }));
ok('a real feat beats any amount of cheering', pick1({ cheer: 400, pb: 4 })[1] === 'wall', pick1({ cheer: 400, pb: 4 }));
ok('a real feat beats going down a lot', pick1({ d: 30, up: 3 })[1] === 'friend', pick1({ d: 30, up: 3 }));
ok('a long shot is an eagle eye, with its metres', pick1({ far: 44, k: 2 })[1] === 'eagle' && pick1({ far: 44, k: 2 })[2] === 44, pick1({ far: 44, k: 2 }));
ok('a short shot is not', pick1({ far: 12 })[1] === 'company', pick1({ far: 12 }));
ok('bee stings', pick1({ sting: 14, toss: 1 })[1] === 'bees', pick1({ sting: 14, toss: 1 }));
ok('the golden pumpkin found is an honor of its own', pick1({ gold: 1, k: 3, toss: 2 })[1] === 'gold' && HONOR.gold.say(1) === 'Found the golden pumpkin', pick1({ gold: 1, k: 3, toss: 2 }));
ok('but a great battle still comes first', pick1({ gold: 1, k: 20 })[1] === 'champion', pick1({ gold: 1, k: 20 }));
ok('a rescue with moments to spare is told as such', pick1({ up: 1, nick: 1 })[1] === 'nick' && HONOR.nick.say(1) === 'A rescue with moments to spare', pick1({ up: 1, nick: 1 }));
ok('high fives alone make thick as thieves', pick1({ five: 5, cheer: 5 })[1] === 'five', pick1({ five: 5, cheer: 5 }));
ok('a real feat beats any number of high fives', pick1({ five: 300, rip: 4 })[1] === 'answer', pick1({ five: 300, rip: 4 }));
ok('one of something says it in the singular', HONOR.friend.say(1) === 'Got a friend back up' && HONOR.wall.say(1) === 'A perfect block');
ok('standing is best first and ends with company', (() => { const s = standing(of({ k: 9, pb: 2, d: 4 })); return s[0][1].id === 'champion' && s[s.length - 1][1].id === 'company'; })());

// Two friends with the same best: the second hears their next best, if it's close.
const two = pickHonors([{ id: 1, bot: false, stats: of({ k: 8, pb: 3 }) }, { id: 2, bot: false, stats: of({ k: 7, pb: 4 }) }]);
ok('friends hear different honors where it is fair', new Set(two.map((r) => r[1])).size === 2, two);
// ... but not if the next best is far behind.
const far = pickHonors([{ id: 1, bot: false, stats: of({ k: 9 }) }, { id: 2, bot: false, stats: of({ k: 8, up: 1 }) }]);
ok('nobody is fobbed off with a much lesser one', far.every((r) => r[1] === 'champion'), far);
// Players choose before bots, whatever the bots did.
const mix = pickHonors([{ id: 9, bot: true, stats: of({ k: 30, best: 12 }) }, { id: 1, bot: false, stats: of({ k: 6, best: 4 }) }]);
ok('players come first and choose first', mix[0][0] === 1 && mix[0][1] === 'streak', mix);
ok('everyone is in it once', (() => { const rows = Array.from({ length: 32 }, (_, i) => ({ id: i + 1, bot: i > 3, stats: of({ k: i % 5, d: i % 7, cap: i * 3, wreck: i * 20 }) })); const out = pickHonors(rows); return out.length === 32 && new Set(out.map((r) => r[0])).size === 32 && out.every((r) => HONOR[r[1]]); })());
console.log(bad ? `${bad} FAILED of ${n}` : `all ${n} checks pass`);
