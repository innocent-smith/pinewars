// Seconds knocked out before coming back, by side. pick: the least there is to choose a creature in, after being knocked down.
export const RESPAWN = { attack: 4, defend: 8, prep: 1, pick: 5 };
// Gameplay numbers for each species. Art lives in client/src/art/palette.js.
export const SPECIES = {
  wolf: {
    name: 'Wolf', role: 'Soldier', blurb: 'Sword and shield. Steady in any fight.',
    hp: 120, speed: 5.0, jump: 6.6, radius: 0.42,
    weapon: { kind: 'melee', name: 'Sword', dmg: 30, range: 2.4, arc: 0.75, windup: 0.38, recover: 0.4, structure: 1.0, cleave: 1 },
    block: { guard: 200, slow: 0.55 },
    ability: { id: 'howl', name: 'Rally Howl', cd: 18, desc: 'You and allies nearby heal 25 and hit 25% harder for 6 seconds.' },
  },
  badger: {
    name: 'Badger', role: 'Warden', blurb: 'Slow and tough. The maul wrecks walls.',
    hp: 180, speed: 4.5, jump: 6.0, radius: 0.48,
    weapon: { kind: 'melee', name: 'Maul', dmg: 46, range: 2.6, arc: 0.7, windup: 0.44, recover: 0.55, structure: 3.2, cleave: 2, leap: true },
    block: { guard: 130, slow: 0.45 },
    ability: { id: 'charge', name: 'Bulldoze', cd: 12, desc: 'Charge ahead, knocking foes flat. Walls take a battering, but stop you.' },
  },
  hare: {
    name: 'Hare', role: 'Skirmisher', blurb: 'Fastest, with a double jump. Knives hit hard from behind.',
    hp: 85, speed: 6.6, jump: 7.0, radius: 0.38, doubleJump: true,
    weapon: { kind: 'melee', name: 'Twin knives', dmg: 17, range: 2.0, arc: 0.7, windup: 0.16, recover: 0.24, structure: 0.5, cleave: 1, backstab: 2.5 },
    block: { guard: 75, slow: 0.7 },
    // uses: how many can be had one after another; each comes back on its own, one every `cd` seconds.
    ability: { id: 'dash', name: 'Bound', cd: 5, uses: 3, desc: 'A quick dash in the direction you are moving. Three in a row, then one back every 5 seconds.' },
  },
  fox: {
    name: 'Fox', role: 'Archer', blurb: 'Longbow with charged shots. Keep your distance.',
    hp: 90, speed: 5.4, jump: 6.6, radius: 0.4,
    weapon: { kind: 'bow', name: 'Longbow', dmgMin: 14, dmgMax: 60, draw: 0.85, speedMin: 24, speedMax: 64, structure: 0.25, nock: 1.3 },
    block: null, kick: true, // the block button kicks instead
    ability: { id: 'smoke', name: 'Smoke Bomb', cd: 15, desc: 'Drop a thick cloud of smoke to break line of sight and slip away.' },
  },
  mole: {
    name: 'Mole', role: 'Sapper', blurb: 'Sturdy digger. Powder kegs blow holes in anything.',
    hp: 125, speed: 4.9, jump: 5.8, radius: 0.44,
    weapon: { kind: 'melee', name: 'Pick', dmg: 24, range: 2.2, arc: 0.7, windup: 0.4, recover: 0.5, structure: 2.6, cleave: 1, leap: true },
    block: { guard: 105, slow: 0.5 },
    ability: { id: 'keg', name: 'Powder Keg', cd: 11, desc: 'Throw a lit keg. It blasts walls and anyone standing near.' },
  },
  beaver: {
    name: 'Beaver', role: 'Builder', blurb: 'A crossbow that sprays a bundle of sticks: deadly up close. Throws up barricades.',
    hp: 115, speed: 4.75, jump: 6.2, radius: 0.45,
    // One bundle at a time: a pull of the trigger looses `sticks` of them in a cone `spread` radians wide (either
    // side), each doing `dmg` out to `full` metres and less beyond, down to `far` of it at `range`, where they drop.
    // nock: seconds to crank the string back and drop in the next bundle.
    weapon: { kind: 'crossbow', name: 'Stick crossbow', sticks: 8, dmg: 8, spread: 0.085, full: 4, range: 15, far: 0.25, head: 1.25, nock: 1.35, structure: 0.6 },
    block: { guard: 110, slow: 0.5 },
    ability: { id: 'barricade', name: 'Barricade', cd: 14, desc: 'Throw up a wall of woven sticks in front of you. It stops arrows and anyone trying to get by until the other side smashes it. Two can stand at once.' },
  },
};
// Melee combos: quick presses chain three strikes. Each step scales the weapon's own timing and
// reach; the third is a heavy sweep with a step into it. `chain` is how far into the recovery the
// next press may cut in.
export const COMBO = [
  { wind: 1, rec: 1, chain: 0.5, dmg: 1, arc: 1, range: 0, cleave: 0 },
  { wind: 0.9, rec: 1, chain: 0.5, dmg: 1.1, arc: 1, range: 0, cleave: 0 },
  { wind: 1.65, rec: 1.45, chain: 1, dmg: 1.7, arc: 1.9, range: 0.35, cleave: 2, step: 5 },
];
// Holding the attack button draws back for a lunge; letting go throws you forward into a thrust.
// hold: how long a press must be held before it counts as a hold; full: seconds to a full charge.
export const LUNGE = { hold: 0.26, full: 0.75, wind: 0.13, rec: 0.55, speed: 13, time: 0.2, dmgMin: 1.3, dmgMax: 1.9, range: 0.8, arc: 0.55 };
// Heavy two-fisted weapons (leap: true) don't thrust: they spring off the ground with the weapon
// overhead and bring it down as they land. `vy` is the spring; the blow falls just before landing.
export const LEAP = { wind: 0.42, rec: 0.6, vy: 5.4, speed: 8.5, dmgMin: 1.3, dmgMax: 1.9, range: 0.5, arc: 1.2, cleave: 1 };
export const lungeFor = (w) => (w.leap ? LEAP : LUNGE);
// Hitting back. A blow stopped by a guard (and landing on nobody else) ends that combo: no chaining on from it, so
// the one who swung sits out the rest of the swing. Whoever guarded it has `window` seconds in which a press of the
// attack button, guard still up or not, answers with a riposte: the first blow of a combo, but quicker (`wind` x the
// weapon's own wind-up). A combo goes on from it as from a first blow.
export const RIPOSTE = { window: 0.6, wind: 0.41 };
// The perfect block: a guard that goes up, on a fresh press of the button, no more than `window` seconds before the
// blow lands. It costs the guard nothing (and gives `back` of the whole of it back); whoever swung is thrown off
// balance for `stagger` seconds, unable to move, strike or guard (a badger's charge stops dead, `charge` seconds); and
// the riposte that answers it does `rip` times the harm. A guard that was already up stops the blow as it always
// did, so nobody loses anything by not trying for it.
// again: seconds from one raise before another can be a perfect one, so flicking the guard up and down doesn't find
// it by luck. bot: how often a bot's guard, which goes up the moment it sees a swing, counts as one.
export const PERFECT = { window: 0.3, again: 0.8, stagger: 0.5, charge: 0.8, rip: 1.3, back: 0.15, bot: 0.2 };
// The combo step a press during this one carries on into, or -1 if it ends here. (4 is the riposte.)
export const nextStep = (step) => (step === 4 ? 1 : step < 2 ? step + 1 : -1);
// Wind-up, recovery and chain point for a combo step (0..2), the lunge (3) or a riposte (4). miss: the blow landed
// on nothing, so its recovery is the longer one (MISS).
export function swingDef(w, step, miss = false) {
  const k = miss ? MISS.rec : 1;
  if (step === 3) { const L = lungeFor(w); return { windup: L.wind, recover: L.rec * k, chain: 9 }; }
  const c = COMBO[step === 4 ? 0 : step] || COMBO[0];
  const windup = w.windup * c.wind * (step === 4 ? RIPOSTE.wind : 1), recover = w.recover * c.rec * k;
  return { windup, recover, chain: windup + recover * c.chain };
}

// ---- who has the upper hand (round two of the fights) ----
// The first blow wins the exchange. A blade landing clean (not on a guard) on a creature that's winding up a blow of
// its own knocks that blow away, and so does one that catches a lunge being drawn back or a bow being drawn. (A lunge
// or a leap already let go is past stopping; so is a riposte, which is what a guard earns; and so is a blow that
// would have landed in the same instant: then both land.) Whoever is struck reels for `time` seconds: free to move and to guard, but not to begin an attack. A press
// while reeling isn't lost; the blow starts the moment the reeling ends. A blow held on the guard ends it at once,
// with the usual moment to hit back.
// With two wolves, the second blow of a combo lands 0.54 s after the first and the third 0.83 s after the second, and
// a fresh swing takes 0.38 s to land: so the one struck (0.88 s to its own blow) can't out-swing what's coming and has
// to guard it (or get out of the way). These move with the weapons' wind-ups: change one and check the others, and
// that a quick blow still lands well before a draw-back begun at the same moment can smash (CRUSH, below).
export const REEL = { time: 0.5 };
// A charged blow goes through a guard. A lunge or a leap drawn back at least `charge` of the way (0.71 s of holding
// the button) that lands on a held guard breaks it outright, and `dmg` of its harm goes through. A perfect block
// still stops all of it; so does stepping out of the way; and a quick blow that lands while it's being drawn back
// knocks it away. So: a quick blow beats a charge, a charge beats a guard, and a guard beats a quick blow.
export const CRUSH = { charge: 0.6, dmg: 0.6 };
// A swing that lands on nothing (no creature, no guard, no wood) costs: its recovery takes `rec` times as long, and
// no blow chains on from it.
export const MISS = { rec: 1.4 };
// How bots play it. struck: how often one hit by a blade from the front gets its guard up while it reels (for
// `guardFor` seconds, from..to: long enough that a player who sees it go up can answer with a charged blow). crush: how often, finding a foe sat behind its guard for `sat` seconds, it draws
// right back to smash through (and thinks again every `again` seconds while the guard stays up). cut, away: seeing its foe draw back for a lunge, how often it steps in with a quick
// blow to knock it away, or backs off out of reach (the rest of the time it stands and takes it); `see` seconds
// (from..to) before it does either. hitBack: how often it hits back off a blow its guard has held; rip: seconds
// (from..to) before it does: late enough that a
// player whose blow was stopped can get a guard up for it, once their own swing is done. press: how often it carries a
// combo on from one blow to the next. read: how often it gets its guard up for a swing it sees coming.
export const WITS = { struck: 0.55, guardFor: [0.9, 1.4], crush: 0.5, sat: 0.3, again: [0.9, 1.6], cut: 0.35, away: 0.25, see: [0.12, 0.3], hitBack: 0.45, rip: [0.26, 0.5], press: 0.5, read: 0.35 };

// Defenders mending the palisade and the gate: seconds of work to raise a broken piece, how whole it is when
// it goes back up, and how fast a damaged one is made good.
export const MEND = { reach: 2.8, raise: { log: 1.5, door: 4.5 }, back: 0.7, heal: { log: 80, door: 130 }, slow: 0.45,
  struck: 0.35, struckFor: 1.2 }; // slower going on a piece that's been hit in the last moment

// Guarding stops a blow from the front completely, but each one blocked comes off the guard (block.guard, in
// points of damage). Left alone for `wait` seconds it comes back, `regen` of the whole each second (slower while
// it's held up). Worn right down, it's gone until it has come all the way back.
// face: how squarely the blow must be met; maul, charge: weapons that wear a guard down faster.
export const GUARD = { wait: 1.0, regen: 0.24, held: 0.4, face: 0.35, maul: 1.5, charge: 2 };

// The badger's charge: run into a wall and it's over, with `wall` damage to what was hit and a step knocked back
// (`bounce`). Light clutter is smashed aside on the way, `through` damage each.
export const CHARGE = { wall: 80, bounce: 3.2, through: 150, light: ['crate', 'barrel', 'hay', 'rail'] };

// The archer's kick (the block button): whoever it catches in front is pushed back. wind: seconds to the blow; time:
// start to finish; cd: from one kick to the next; push, up: the shove, along and off the ground; dmg: what it does to
// someone standing, and downDmg to someone already on the ground (two of those finish them).
export const KICK = { dmg: 12, downDmg: 20, wind: 0.14, time: 0.42, cd: 1.2, reach: 1.7, arc: 0.85, push: 9, up: 3.4, slow: 0.5 };

// Knocked down: on the ground for `time` seconds, able to crawl, until a friend kneels by and gets you up (back on
// your feet with `back` of your health) or the time runs out. A further `hp` points of damage put you out for good.
// fall: seconds before you can crawl; grace: seconds before another blow counts; quit: seconds of holding jump to
// give up and come back sooner. h, r: how tall and how wide a body on the ground is, to a blow or an arrow.
// close: got up with no more than this many seconds left is a rescue 'just in time' (told on the page, and an honor).
export const DOWN = { time: 12, hp: 40, speed: 1.35, fall: 0.8, grace: 0.7, quit: 0.8, reach: 2.1, revive: 2.6, back: 0.4, h: 0.8, r: 0.6, undo: 0.5, slow: 0.35, close: 3 };
// A cheer (C, D-pad down, the Cheer button): nothing but show. gap: seconds between one creature's cheers. Friendly
// bots within `reach` metres answer (up to `answers` of them, each at most once in `again` seconds), unless a foe is
// within `clear` of them once the battle's on. Knocked down, the same button calls for help.
// A call for help carries: for `heard` seconds a friendly bot will come from up to `call` metres (16 otherwise).
// Two of a side who cheer within `fiveT` seconds of each other, no more than `five` metres apart, share a high five.
// A bot knocked down calls too, for a player of its side within `botCall` metres to hear (one such call on a side
// every `botGap` seconds at most): it brings no bot any sooner, it only tells the player where to go.
// thanksT: how long after being got up a cheer says thanks to whoever did it.
export const CHEER = { gap: 0.9, reach: 11, answers: 5, again: 4, clear: 14, heard: 6, call: 28, five: 2.4, fiveT: 1.2, botCall: 14, botGap: 5, thanksT: 4 };

// Bots take turns. At most `cap` of them swing a blade at any one creature at a time: a bot asks before each swing it
// starts at a foe on its feet, and keeps its place for one run of blows (a combo, or a lunge). If another was waiting
// when that run ends it stands aside: nobody starts a swing at that foe for `beat` seconds, and it can't ask again
// for `rest`. keep: how long a place lasts with no swing begun (a bot that's guarding or has backed off loses it).
// Those waiting circle `ring` metres outside their own reach, behind their guard `guard` of the time, and in choosing
// who to go for a foe one of their side is already at counts as `spread` metres farther off.
// Players swing when they like, bows and crossbows shoot when they like, and a riposte is nobody's turn.
export const TURNS = { cap: 1, keep: 0.7, beat: 0.4, rest: 1.0, ring: 0.9, guard: 0.5, spread: 5 };

// Health comes back between fights: left alone for `wait` seconds (nothing landing on them or their guard), a creature
// on its feet gets `rate` of its whole health back each second.
export const REGEN = { wait: 5, rate: 0.1 };

// The heavy blows (the third of a combo, a lunge, a leap) throw whoever they catch back: `speed` along the ground and
// `up` off it, about 0.7 m in all. A guard that stops the blow stops this too.
export const SHOVE = { speed: 5, up: 2 };

// How a bot sees: within `half` radians of where it's facing, and nothing in between.
export const SIGHT = { half: 1.05 };

export const SPECIES_IDS = ['wolf', 'badger', 'hare', 'fox', 'mole', 'beaver'];

// The beaver's barricade: `segs` woven sections side by side across where it's facing, each `len` long and `thick`
// through, `h` tall, standing `dist` from the beaver; the two at the ends turned back by `wing` radians. It shares one
// pool of `hp` across its sections, so any blow counts against the whole of it, and it all comes down together.
// Each beaver keeps `each` standing (the oldest goes when another is built); `pool` is how many a battle can hold.
// `need`: sections that must find footing for it to go up at all. `rise`: how far above or below the beaver's feet
// a section may stand.
export const BAR = { segs: 5, len: 0.68, thick: 0.4, h: 1.8, dist: 1.75, wing: 0.42, hp: 320, each: 2, pool: 40, need: 3, rise: 1.0 };

// Where each stick of the crossbow's bundle goes: offsets in yaw and pitch from the aim, the same on every machine for
// shot number n (so a player's own page draws the spray the server judged). One goes straight; the rest spread round it.
export function sprayOf(n, w) {
  let s = ((n + 1) * 2654435761) >>> 0;
  const rnd = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296);
  const out = [[0, 0]], k = w.sticks - 1, turn = rnd() * Math.PI * 2;
  for (let i = 0; i < k; i++) {
    const a = turn + (i / k) * Math.PI * 2 + (rnd() - 0.5) * 0.6, r = w.spread * (0.45 + 0.55 * Math.sqrt(rnd()));
    out.push([Math.cos(a) * r, Math.sin(a) * r * 0.8]);
  }
  return out;
}
// What one stick does at distance d.
export function stickDmg(w, d) {
  if (d <= w.full) return w.dmg;
  return w.dmg * Math.max(w.far, 1 - ((d - w.full) / (w.range - w.full)) * (1 - w.far));
}

export const BODY_H = 1.55;   // collision height
export const EYE_H = 1.32;    // camera height above the feet
export const GRAVITY = 22;
export const STEP = 0.55;     // highest ledge you can walk up without jumping
