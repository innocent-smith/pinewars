// What happens in each moment of the game, for the sound lab (soundlab.js): the sounds the game plays, with the gain,
// rate and timing it gives them, and how the creatures move, all on one clock (seconds from the moment's start).
// The timings come from the numbers the sim itself runs on (shared/species.js: swingDef, LUNGE, LEAP, KICK, the bow's
// draw and nock, jump speeds; render/renderer.js: when a foot comes down), so the whoosh lands on the frame the blow does.
import { SPECIES, swingDef, LUNGE, LEAP, KICK, DOWN } from '../../shared/species.js';
import { strideRate, strideOff } from './art/motion.js';

const TAU = Math.PI * 2, G = 22; // (gravity, as the sim has it)

// As in game.js and render/renderer.js: each creature's weapon, blows, guard and feet.
const SWING_SOUND = { wolf: 'swing', badger: 'heavySwing', hare: 'swingLight', mole: 'pickSwing', fox: 'swing' };
const HIT_SOUND = { wolf: 'hit', badger: 'hitHeavy', fox: 'hitArrow', hare: 'hitKnife', mole: 'hitPick' };
const WALL_SOUND = { wolf: ['chop'], hare: ['chop', 1, 1.25], badger: ['knockHeavy', 1.1], mole: ['knock'] };
const GUARD_SOUND = { wolf: 'clang', badger: 'tock', hare: 'ting', mole: 'tock' };
const GUARD_PITCH = { wolf: 1, badger: 0.8, hare: 1.5, mole: 0.95 };
const ARMOURED = new Set(['wolf', 'badger']);
export const STEP_FEEL = { badger: [1.5, 0.65], mole: [1.15, 0.85], wolf: [1, 1], fox: [0.85, 1.12], hare: [0.7, 1.3] };
export const SPECIES_LIST = ['wolf', 'badger', 'hare', 'fox', 'mole'];

// ---------- steps: what's heard (and seen) when ----------
// s: a sound; v: a creature's voice; rush: the rushing-air loop (0..1); fx: an effect on the stage, f(stage).
const s = (name, g = 1, r = null, at = 0) => ({ s: name, g, r, at });
const v = (sp, k, at = 0, g = 1) => ({ v: sp, k, at, g });
const rush = (k, at) => ({ rush: k, at });
const fx = (f, at) => ({ fx: f, at });
const jit = (r, k = 0.05) => () => r * (1 - k + Math.random() * 2 * k);
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat();
// A moment: its name, a line on when it happens, its steps and how it looks (either may be a function of who's doing it).
const cue = (name, when, steps, anim = null) => ({ name, when, steps, anim });
export const stepsOf = (c, sp) => (typeof c.steps === 'function' ? c.steps(sp) : c.steps).filter(Boolean).sort((a, b) => a.at - b.at);
export const animOf = (c, sp) => (typeof c.anim === 'function' ? c.anim(sp) : c.anim);
export const nameOf = (st) => st.s || (st.v ? `${st.v}.${st.k}` : null);

// ---------- poses over time (each returns a slice of animateCreature's state, or null when it isn't happening) ----------
const sd = (sp, step) => swingDef(SPECIES[sp].weapon, step);
const swing = (sp, step, at, n = 1) => (u) => { const d = sd(sp, step), t = u - at; return t >= 0 && t <= d.windup + d.recover ? { swingT: t, swingN: n, combo: step, windup: d.windup, recover: d.recover } : null; };
const during = (a, b, st) => (u) => (u >= a && u < b ? (typeof st === 'function' ? st(u - a) : st) : null);
const all = (...fs) => (u) => Object.assign({}, ...fs.map((f) => f && f(u)).filter(Boolean));
const hurt = (at) => (u) => (u >= at && u - at < 0.7 ? { hurtT: u - at, hurtPF: -1, hurtPR: 0 } : null);
const airtime = (vy) => (2 * vy) / G;
const hop = (at, vy) => (u) => { const t = u - at, T = airtime(vy); return t < 0 ? null : t < T ? { air: true, y: vy * t - (G / 2) * t * t, vy: vy - G * t } : { landT: t - T, landV: vy }; };
// Landing, as game.js hears it: louder the faster you come down.
const landGain = (vy) => Math.min(1, 0.4 + vy * 0.05);

// A run lasts a whole number of strides, so it loops without a hitch.
const strides = (sp, speed, min = 2.2) => { const P = TAU / strideRate(sp, speed); return Math.max(1, Math.round(min / P)) * P; };
// A footfall each time a foot comes down, as render/renderer.js hears them: when the stride phase passes a whole turn,
// or a whole turn less the second foot's offset.
function footfalls(sp, speed, len) {
  const P = TAU / strideRate(sp, speed), off = strideOff(sp), out = [];
  for (let k = 0; k * P < len; k++) for (const t of [k * P, (k + 1 - off) * P]) if (t < len - 1e-6) out.push(t);
  return out.sort((a, b) => a - b);
}
const running = (sp, speed = SPECIES[sp].speed, surface = 'grass') => ({ len: strides(sp, speed), gap: 0, run: speed, phase: (u) => strideRate(sp, speed) * u, surface });
const runSteps = (sp, sound = 'step', speed = SPECIES[sp].speed) => footfalls(sp, speed, strides(sp, speed)).flatMap((t, i) => [
  s(sound, 0.5 * STEP_FEEL[sp][0], jit(STEP_FEEL[sp][1]), t), ARMOURED.has(sp) && i % 2 ? s('jingle', 0.2, jit(1, 0.08), t) : null]);

// ---------- sounds that go together ----------
// A swing's whoosh, as game.js swingSound plays it (kind: 1, 2, 3 the combo's blows, 4 a lunge), at the moment the blow lands.
const whoosh = (sp, kind, at, g = 0.7) => { const base = SWING_SOUND[sp]; return kind === 3 ? [s(base, g * 1.15, 0.78, at), s('heavySwing', g * 0.5, 1.2, at)] : kind === 4 ? [s(base, g, 0.9, at), s('dash', g * 0.6, 1.1, at)] : [s(base, g, kind === 2 ? 1.08 : null, at)]; };
// A blow of yours landing on a wolf: the hit, its armor, your hit marker, its yelp, and the stars.
const lands = (att, at, heavy = false) => [s(heavy ? 'hitHeavy' : HIT_SOUND[att], 1, null, at), s('jingle', 1.2, 0.85, at), s('hitmark', 0.8, null, at), v('wolf', 'hurt', at + 0.02), fx((S) => S.hit('foe', heavy), at)];
const R = 1.75; // where a foe stands: within reach of any weapon
const foe = (state, sp = 'wolf', z = R) => ({ sp, z, state });
const logWall = (z, o = {}) => [-0.52, 0, 0.52].map((x, i) => ({ type: 'log', x, z: z + (i === 1 ? 0 : 0.04), ...(o.all ? o : i === 1 ? o : {}), ...(o.falls ? { fall: o.falls[i] } : {}) }));

// ---------- the creatures ----------
function melee(sp) {
  const W = SPECIES[sp].weapon, d = [0, 1, 2].map((k) => sd(sp, k)), J = SPECIES[sp].jump, leap = !!W.leap;
  const B = d[0].chain, C = B + d[1].chain, T0 = d[0].windup;
  // Held: the first blow winds up and waits at the top, is drawn back into a lunge, and let go when it's full.
  const L0 = LUNGE.hold, L1 = L0 + LUNGE.full, LW = leap ? LEAP.wind : LUNGE.wind, LR = leap ? LEAP.rec : LUNGE.rec;
  const held = (u) => (u < L0 ? { swingT: Math.min(u, T0 - 0.01), swingN: 1, combo: 0, windup: T0, recover: d[0].recover } : u < L1 ? { lungeC: true, lungeCT: u - L0 } : null);
  const loosed = (u) => { const t = u - L1; return t >= 0 && t <= LW + LR ? { swingT: t, swingN: 2, combo: 3, windup: LW, recover: LR, lunging: t < (leap ? LEAP.wind : LUNGE.time) } : null; };
  const Tb = 0.3 + sd('wolf', 0).windup; // a wolf's blow on your guard
  const [wall, wallG = 1, wallR = null] = WALL_SOUND[sp];
  return [
    cue('Strike', 'First blow of a combo', whoosh(sp, 1, T0), { len: T0 + d[0].recover + 0.45, me: swing(sp, 0, 0) }),
    cue('Second strike', null, whoosh(sp, 2, d[1].windup), { len: d[1].windup + d[1].recover + 0.45, me: swing(sp, 1, 0) }),
    cue('Heavy third strike', 'Carries a step into it', [...whoosh(sp, 3, d[2].windup), v(sp, 'attack', d[2].windup)], { len: d[2].windup + d[2].recover + 0.5, me: swing(sp, 2, 0), run: (u) => (u >= d[2].windup && u < d[2].windup + 0.14 ? 5 : 0) }),
    leap
      ? cue('Leap slam', 'Hold attack, let go: up, and down hard', [s('creak', 0.5, 1.6, L0), s('jump', 0.8, 0.8, L1), ...whoosh(sp, 4, L1 + LW), s('thump', 0.8, null, L1 + LW), fx((S) => S.dust('me', 6), L1 + LW), s('land', landGain(LEAP.vy), null, L1 + airtime(LEAP.vy))],
        { len: L1 + LW + LR + 0.4, me: all(held, loosed, hop(L1, LEAP.vy)), run: (u) => (u >= L1 && u < L1 + LEAP.wind ? LEAP.speed : 0) })
      : cue('Lunge', 'Hold attack, let go: a rushing thrust', [s('creak', 0.5, 1.6, L0), ...whoosh(sp, 4, L1 + LW)],
        { len: L1 + LW + LR + 0.45, me: all(held, loosed), run: (u) => (u >= L1 && u < L1 + LUNGE.time ? LUNGE.speed : 0) }),
    cue('Blow lands', 'On a wolf', [...whoosh(sp, 1, T0), ...lands(sp, T0)], { len: T0 + d[0].recover + 0.7, me: swing(sp, 0, 0), foe: foe(hurt(T0)) }),
    cue('Combo on a wolf', 'Three blows, as fast as they chain', [
      ...whoosh(sp, 1, T0), ...lands(sp, T0),
      ...whoosh(sp, 2, B + d[1].windup), ...lands(sp, B + d[1].windup),
      ...whoosh(sp, 3, C + d[2].windup), v(sp, 'attack', C + d[2].windup), ...lands(sp, C + d[2].windup, true)],
    { len: C + d[2].windup + d[2].recover + 0.7, me: all(swing(sp, 0, 0, 1), swing(sp, 1, B, 2), swing(sp, 2, C, 3)), foe: foe(all(hurt(T0), hurt(B + d[1].windup), hurt(C + d[2].windup))), run: (u) => (u >= C + d[2].windup && u < C + d[2].windup + 0.14 ? 5 : 0) }),
    cue('Hits a wooden wall', null, [...whoosh(sp, 1, T0), s(wall, wallG, wallR, T0), fx((S) => S.chips(1), T0)], { len: T0 + d[0].recover + 0.6, me: swing(sp, 0, 0), props: logWall(1.55, { hit: T0 }) }),
    cue('Raises guard', null, [s('guardUp', 0.8, GUARD_PITCH[sp], 0.25)], { len: 1.5, me: during(0.25, 1.3, { blocking: true }) }),
    cue('Blocks a blow', 'A wolf swings; the guard takes it', [s('guardUp', 0.8, GUARD_PITCH[sp], 0.05), s('swing', 0.8, null, Tb), s(GUARD_SOUND[sp], 1, null, Tb), fx((S) => S.block('me'), Tb)],
      { len: Tb + 0.9, me: all(during(0.05, Tb + 0.7, { blocking: true }), (u) => (u >= Tb ? { guardHitT: u - Tb } : null)), foe: foe(swing('wolf', 0, 0.3)) }),
    cue('Worn guard blocks', 'Guard close to breaking', [s('guardUp', 0.8, GUARD_PITCH[sp], 0.05), s('swing', 0.8, null, Tb), s(GUARD_SOUND[sp], 1, 0.84, Tb), s('knockHeavy', 0.45, null, Tb), fx((S) => S.block('me', true), Tb)],
      { len: Tb + 0.9, me: all(during(0.05, Tb + 0.7, { blocking: true }), (u) => (u >= Tb ? { guardHitT: u - Tb } : null)), foe: foe(swing('wolf', 0, 0.3)) }),
    cue('Running', null, runSteps(sp), running(sp)),
    cue('Jump and land', null, [s('jump', 1, null, 0.15), s('land', landGain(J), null, 0.15 + airtime(J)), fx((S) => S.dust('me', 4), 0.15 + airtime(J))], { len: 0.15 + airtime(J) + 0.6, me: hop(0.15, J) }),
  ];
}

const voices = (sp) => { const d = sd(sp === 'fox' ? 'wolf' : sp, 2); return [
  sp === 'fox'
    ? cue('Effort grunt', 'With a kick', [v(sp, 'attack', 0.1)], { len: 1.0, me: during(0.1, 0.6, (t) => ({ kickT: t })) })
    : cue('Effort grunt', 'With a heavy blow', [v(sp, 'attack', d.windup)], { len: d.windup + d.recover + 0.4, me: swing(sp, 2, 0) }),
  cue('Hurt', null, [v(sp, 'hurt', 0.15)], { len: 1.0, me: hurt(0.15) }),
  cue('Knocked out', null, [v(sp, 'die', 0.15)], { len: 2.0, me: (u) => (u >= 0.15 ? { deadT: u - 0.15, fall: 'back' } : null), reset: true }),
  cue('Battle cry', null, [v(sp, 'cry', 0.1)], { len: 1.5, me: during(0.1, 1.35, (t) => ({ cheer: 1, cheerT: t })) }),
]; };

function hareDoubleJump() {
  const J = SPECIES.hare.jump, t2 = 0.3, y1 = J * t2 - (G / 2) * t2 * t2, T2 = (J + Math.sqrt(J * J + 2 * G * y1)) / G;
  const me = (u) => { const t = u - 0.1; if (t < 0) return null; if (t < t2) return { air: true, y: J * t - (G / 2) * t * t, vy: J - G * t }; const k = t - t2; return k < T2 ? { air: true, y: y1 + J * k - (G / 2) * k * k, vy: J - G * k } : { landT: k - T2, landV: G * T2 - J }; };
  return { steps: [s('jump', 1, null, 0.1), s('boing', 1, null, 0.1 + t2), fx((S) => S.puff('me', 0.1), 0.1 + t2), s('land', landGain(G * T2 - J), null, 0.1 + t2 + T2), fx((S) => S.dust('me', 4), 0.1 + t2 + T2)], anim: { len: 0.1 + t2 + T2 + 0.6, me } };
}
const dashes = (rates) => {
  const at = rates.map((_, i) => 0.1 + i * 0.32);
  return { steps: [v('hare', 'cry', 0.1), ...rates.flatMap((r, i) => [s('dash', 1, r, at[i]), rush(0.8, at[i]), fx((S) => S.dust('me', 2), at[i])]), rush(0, at[at.length - 1] + 0.3)],
    anim: { len: at[at.length - 1] + 0.9, me: (u) => (at.some((a) => u >= a && u < a + 0.2) ? { dashing: true } : null), run: (u) => (at.some((a) => u >= a && u < a + 0.2) ? 17 : 0) } };
};

function fox() {
  const w = SPECIES.fox.weapon, D = 7, fly = (D - 0.9) / w.speedMax;
  const reload = (at) => [s('rustleBreak', 0.22, 1.6, at + w.nock * 0.3), s('arrowOut', 0.5, null, at + w.nock * 0.5), s('nock', 0.6, null, at + w.nock)];
  const nocking = (at) => (u) => (u >= at && u < at + w.nock ? { nocking: true, nockU: (u - at) / w.nock } : null);
  const drawing = (a, b) => (u) => (u >= a && u < b ? { draw: Math.min(1, (u - a) / w.draw) } : null);
  const drawn = (b) => (u) => (u < b ? { draw: 1 } : null);
  const loose = (at) => (u) => (u >= at && u - at < 0.45 ? { relT: u - at } : null);
  const arrow = (at, to, end = 'vanish') => ({ type: 'arrow', at, from: [0.12, 1.36, 0.62], to, speed: w.speedMax, end });
  const struck = (at, head = false) => [s('hitArrow', 1, null, at), s('jingle', 1.2, 0.85, at), s(head ? 'headshot' : 'hitmark', 0.8, null, at), v('wolf', 'hurt', at + 0.02), fx((S) => S.hit('foe'), at)];
  const kickAt = 0.1, kickLands = kickAt + KICK.wind;
  return [
    cue('Reaches for an arrow', 'Paw in the quiver, arrow out, nocked', reload(0.1), { len: 0.1 + w.nock + 0.4, me: nocking(0.1) }),
    cue('Draws the bow', 'Creaks, then pings at full draw', [s('creak', 0.8, null, 0.1), s('hitmark', 0.6, 1.4, 0.1 + w.draw)], { len: 0.1 + w.draw + 0.8, me: drawing(0.1, 0.1 + w.draw + 0.6) }),
    cue('Looses', 'And reaches for the next', [s('twang', 1, null, 0.3), ...reload(0.3)], { len: 0.3 + w.nock + 0.4, me: all(drawn(0.3), loose(0.3), nocking(0.3)), props: [arrow(0.3, [0.12, 1.5, 30])] }),
    cue('Whole shot on a wolf', 'Draw, full draw, loose, hit, next arrow', [s('creak', 0.8, null, 0), s('hitmark', 0.6, 1.4, w.draw), s('twang', 1, null, 1.1), ...struck(1.1 + fly), ...reload(1.1)],
      { len: 1.1 + w.nock + 0.5, me: all(drawing(0, 1.1), loose(1.1), nocking(1.1)), foe: foe(hurt(1.1 + fly), 'wolf', D), props: [arrow(1.1, [0, 1.15, D - 0.3])] }),
    cue('Arrow whizzes past', 'Shot at you, just missing', [s('twang', 0.5, null, 0.3), s('whiz', 0.9, null, 0.3 + (10 - 2.6 - 0.62) / w.speedMax)],
      { len: 1.2, me: all(drawn(0.3), loose(0.3)), props: [arrow(0.3, [0.75, 1.42, 18])], cam: { pos: [0.55, 1.45, 10], look: [0, 1.1, 0], fov: 34 } }),
    cue('Arrow lands', 'On a wolf', [s('twang', 1, null, 0.25), ...struck(0.25 + fly)], { len: 1.3, me: all(drawn(0.25), loose(0.25)), foe: foe(hurt(0.25 + fly), 'wolf', D), props: [arrow(0.25, [0, 1.15, D - 0.3])] }),
    cue('Arrow sticks in timber', null, [s('twang', 1, null, 0.25), s('thunk', 0.7, null, 0.25 + (5 - 0.9) / w.speedMax), fx((S) => S.chips(1), 0.25 + (5 - 0.9) / w.speedMax)],
      { len: 1.3, me: all(drawn(0.25), loose(0.25)), props: [...logWall(5), arrow(0.25, [0, 1.3, 5 - 0.24], 'stick')] }),
    cue('Arrow blocked', "Caught on a wolf's shield", [s('twang', 1, null, 0.25), s('clang', 1, null, 0.25 + fly), s('thunk', 0.9, null, 0.25 + fly), fx((S) => S.block('foe'), 0.25 + fly)],
      { len: 1.4, me: all(drawn(0.25), loose(0.25)), foe: foe((u) => ({ blocking: true, guardHitT: u >= 0.25 + fly ? u - 0.25 - fly : 9 }), 'wolf', D), props: [arrow(0.25, [0, 1.2, D - 0.55], 'drop')] }),
    cue('Kick', 'The leg swings, the kick lands', [s('swing', 0.45, 1.25, kickAt), v('fox', 'attack', kickAt), s('kickHit', 1, null, kickLands), fx((S) => { S.stars('foe', 4); S.word('thud', 'foe'); }, kickLands)],
      { len: 1.1, me: during(kickAt, kickAt + KICK.time + 0.1, (t) => ({ kickT: t })), foe: foe(hurt(kickLands), 'wolf', 1.35) }),
    cue('Running', null, runSteps('fox'), running('fox')),
    cue('Jump and land', null, [s('jump', 1, null, 0.15), s('land', landGain(SPECIES.fox.jump), null, 0.15 + airtime(SPECIES.fox.jump))], { len: 0.15 + airtime(SPECIES.fox.jump) + 0.6, me: hop(0.15, SPECIES.fox.jump) }),
    cue('Smoke Bomb', 'Skill', [v('fox', 'attack', 0.1), s('smoke', 1, null, 0.28), fx((S) => S.smoke([0, 0, 0.9]), 0.28)], { len: 2.4, me: (u) => (u >= 0.1 ? { abil: 'smoke', abilT: u - 0.1 } : null) }),
    ...voices('fox'),
  ];
}

function moleKeg() {
  const KT = 1.3, at = 0.1, out = at + 0.12, land = [0, 0.3, 7];
  return [
    cue('Powder Keg', 'Thrown lit, fizzing as it flies, then the blast', [v('mole', 'cry', at), s('fuse', 1, null, at), ...range(4, (i) => s('fuse', 0.8, null, at + 0.28 * (i + 1))), s('boom', 1.4, null, at + KT), fx((S) => S.boom(land), at + KT), s('flutter', 0.9, null, at + KT + 0.25)],
      { len: at + KT + 1.8, me: (u) => (u >= at ? { abil: 'keg', abilT: u - at } : null), props: [{ type: 'keg', at: out, from: [-0.35, 1.7, 0.35], to: land, T: at + KT - out, apex: 2.4 }] }),
    cue('Keg blows', 'Birds startled out of the trees', [s('boom', 1.4, null, 0.3), fx((S) => S.boom([0, 0.3, 5]), 0.3), s('flutter', 0.9, null, 0.55)], { len: 2.4, props: [{ type: 'keg', at: -1, from: [0, 0.25, 5], to: [0, 0.25, 5], T: 1.3 }] }),
  ];
}

// ---------- the shared ones ----------
function combat() {
  const w0 = sd('wolf', 0).windup, w2 = sd('wolf', 2).windup, fw = SPECIES.fox.weapon, D = 7, fly = (D - 0.9) / fw.speedMax;
  const Tr = 0.3 + w0, Tg = 0.3 + sd('badger', 2).windup, L0 = LUNGE.hold;
  const drag = 0.75 / DOWN.speed;
  return [
    cue('You land a hit', null, [...whoosh('wolf', 1, w0), ...lands('wolf', w0)], { len: w0 + sd('wolf', 0).recover + 0.7, me: swing('wolf', 0, 0), foe: foe(hurt(w0)) }),
    cue('You land a headshot', 'An arrow to the head', [s('twang', 1, null, 0.25), s('hitArrow', 1, null, 0.25 + fly), s('headshot', 0.8, null, 0.25 + fly), v('wolf', 'hurt', 0.27 + fly), fx((S) => S.hit('foe', true), 0.25 + fly)],
      { sp: 'fox', len: 1.3, me: all((u) => (u < 0.25 ? { draw: 1 } : null), (u) => (u >= 0.25 && u < 0.7 ? { relT: u - 0.25 } : null)), foe: foe(hurt(0.25 + fly), 'wolf', D), props: [{ type: 'arrow', at: 0.25, from: [0.12, 1.36, 0.62], to: [0, 1.5, D - 0.3], speed: fw.speedMax, end: 'vanish' }] }),
    cue("You're hit", 'A wolf lands a blow on you', [s('swing', 0.8, null, Tr), s('hit', 1, null, Tr), s('jingle', 1.2, 0.85, Tr), s('hurt', 0.9, null, Tr), fx((S) => S.hit('me'), Tr)], { len: Tr + 0.8, me: hurt(Tr), foe: foe(swing('wolf', 0, 0.3)) }),
    cue('Guard broken', 'A badger’s heavy blow smashes through', [s('heavySwing', 0.92, 0.78, Tg), s('heavySwing', 0.4, 1.2, Tg), s('guardBreak', 0.9, null, Tg), fx((S) => { S.block('me', true); S.stars('me', 5); }, Tg)],
      { len: Tg + 1.4, me: all(during(0, Tg, { blocking: true }), during(Tg, Tg + 1.1, { stunned: true })), foe: foe(swing('badger', 2, 0.3), 'badger', 2.0) }),
    cue('Winding up a lunge', 'Holding attack', [s('creak', 0.5, 1.6, L0)], { len: 1.8, me: (u) => (u < L0 ? { swingT: Math.min(u, w0 - 0.01), swingN: 1, combo: 0, windup: w0, recover: 0.4 } : u < 1.4 ? { lungeC: true, lungeCT: u - L0 } : null) }),
    cue('Kick lands', 'A fox’s kick', [s('swing', 0.45, 1.25, 0.1), s('kickHit', 1, null, 0.1 + KICK.wind), fx((S) => { S.stars('foe', 4); S.word('thud', 'foe'); }, 0.1 + KICK.wind)],
      { sp: 'fox', len: 1.1, me: during(0.1, 0.6, (t) => ({ kickT: t })), foe: foe(hurt(0.1 + KICK.wind), 'wolf', 1.35) }),
    cue('Knocked down', null, [s('knockout', 0.8, null, 0.2), v('wolf', 'die', 0.2), s('thump', 0.7, null, 0.53), fx((S) => S.dust('me', 4), 0.55)], { len: 2.6, me: (u) => (u >= 0.2 ? { downT: u - 0.2, fall: 'back' } : null), reset: true }),
    cue('You knocked someone out', 'Your heavy blow puts a wolf down', [...whoosh('wolf', 3, w2), ...lands('wolf', w2, true).filter((x) => !x.v), s('takedown', 0.9, null, w2), s('knockout', 0.8, null, w2), v('wolf', 'die', w2), s('thump', 0.7, null, w2 + 0.33)],
      { len: w2 + 2.4, me: swing('wolf', 2, 0), foe: foe((u) => (u >= w2 ? { downT: u - w2, fall: 'back' } : null)), reset: true }),
    cue('Helped back up', 'Hauling a fallen wolf to its feet', [s('gotUp', 0.9, null, 0.2 + DOWN.revive), v('wolf', 'attack', 0.2 + DOWN.revive), fx((S) => S.puff('foe', 0.3), 0.2 + DOWN.revive)],
      { len: 0.2 + DOWN.revive + 1.0, me: during(0.2, 0.2 + DOWN.revive, { helping: true }), foe: foe((u) => (u < 0.2 + DOWN.revive ? { downT: u + 3, fall: 'back' } : { upT: u - 0.2 - DOWN.revive }), 'wolf', 1.25), reset: true }),
    cue('Crawling while down', null, range(4, (i) => s('drag', 0.5, null, i * drag)), { len: 4 * drag, gap: 0, me: () => ({ downT: 3, fall: 'back' }), run: DOWN.speed, phase: (u) => DOWN.speed * 2.7 * u }),
    cue('Low health', 'Heartbeat under 30% health', range(4, (i) => s('heartbeat', 0.8, null, i * 0.95)), { len: 3.8, gap: 0, me: () => ({ hp: 0.2 }) }),
  ];
}

function fort() {
  const T = sd('mole', 0).windup, len = T + sd('mole', 0).recover + 1.0, me = swing('mole', 0, 0);
  const strike = (extra, props) => ({ sp: 'mole', len, me, props });
  const fw = SPECIES.fox.weapon, shot = (z) => 0.25 + (z - 0.9) / fw.speedMax, foxAim = (u) => (u < 0.25 ? { draw: 1 } : u < 0.7 ? { relT: u - 0.25 } : null);
  const blow = (sound) => [...whoosh('mole', 1, T), s(sound, 1, null, T)];
  return [
    cue('Blow on wood', null, [...blow('knock'), fx((S) => S.chips(1), T)], strike(0, logWall(1.5, { hit: T }))),
    cue('Blow on stone', null, [...blow('stoneHit'), fx((S) => S.chips(0), T)], strike(0, [{ type: 'stone', x: 0, z: 1.55, hit: T }])),
    cue('Blow on straw', null, [...blow('strawHit'), fx((S) => S.chips(0), T)], strike(0, [{ type: 'straw', x: 0, z: 1.55, hit: T }])),
    cue('Timber strained', 'Wood drops below a third of its strength', [...blow('knock'), s('groan', 0.8, null, T), fx((S) => S.chips(1), T)], strike(0, logWall(1.5, { wobble: T }))),
    cue('Wood breaks', null, [...blow('knock'), s('crack', 1, null, T), fx((S) => { S.chips(1, true); S.word('krak', 'prop1'); }, T)], strike(0, logWall(1.5, { fall: T }))),
    cue('Stone breaks', null, [...blow('stoneHit'), s('crumble', 1, null, T), fx((S) => S.chips(0, true), T)], strike(0, [{ type: 'stone', x: 0, z: 1.55, gone: T }])),
    cue('Straw breaks', null, [...blow('strawHit'), s('rustleBreak', 1, null, T), fx((S) => S.chips(0, true), T)], strike(0, [{ type: 'straw', x: 0, z: 1.55, gone: T }])),
    cue('Wall section collapses', null, [...blow('knock'), s('crack', 1, null, T), s('collapse', 0.8, null, T), fx((S) => { S.chips(1, true); S.chips(0); S.chips(2); S.word('krak', 'prop1'); }, T)], { ...strike(0, logWall(1.5, { falls: [T + 0.14, T, T + 0.26] })), len: len + 1 }),
    cue('The gate is down', null, [...blow('knock'), s('crack', 1, null, T), s('collapse', 0.8, null, T), s('alarm', 1, null, T), fx((S) => { S.chips(1, true); S.chips(0); S.chips(2); }, T)], { ...strike(0, logWall(1.5, { falls: [T + 0.1, T, T + 0.2] })), len: 2.6 }),
    cue('Arrow sticks in timber', 'A fox shoots a wall', [s('twang', 1, null, 0.25), s('thunk', 0.7, null, shot(5)), fx((S) => S.chips(1), shot(5))], { sp: 'fox', len: 1.3, me: foxAim, props: [...logWall(5), { type: 'arrow', at: 0.25, from: [0.12, 1.36, 0.62], to: [0, 1.3, 4.76], speed: fw.speedMax, end: 'stick' }] }),
    cue('Arrow hits the ground', null, [s('twang', 1, null, 0.25), s('knock', 0.5, null, 0.25 + 6 / fw.speedMax), fx((S) => S.puffAt([0, 0.1, 6]), 0.25 + 6 / fw.speedMax)], { sp: 'fox', len: 1.3, me: foxAim, props: [{ type: 'arrow', at: 0.25, from: [0.12, 1.36, 0.62], to: [0, 0.05, 6], speed: fw.speedMax, end: 'stick' }] }),
    cue('Banner flaps', null, [s('flap', 0.7, jit(1, 0.1)), s('flap', 0.8, jit(1, 0.1), 0.48), s('flap', 0.6, jit(1, 0.1), 1.05)]),
    cue('Mending', 'A mallet, about three blows a second', range(5, (i) => [s('hammer', 0.9, jit(1.01, 0.06), (i + 1 - 0.3) / 2.9), fx((S) => S.chips(1), (i + 1 - 0.3) / 2.9)]), { sp: 'mole', len: 5 / 2.9 + 0.3, me: (u) => ({ building: true, buildT: u }), props: logWall(1.25) }),
    cue('Piece raised', 'A mended log goes back up', [s('raised', 0.9, null, 0.15), fx((S) => { S.puff('prop1', 0.2); S.chips(1); }, 0.15)], { sp: 'mole', len: 1.6, me: (u) => (u < 0.15 ? { building: true, buildT: u + 1 } : null), props: logWall(1.5, { rise: [0.15, 0.4] }) }),
    cue('Gate rebuilt', null, [s('raised', 1.2, null, 0.15), fx((S) => { S.puff('prop0', 0.2); S.puff('prop1', 0.2); S.puff('prop2', 0.2); }, 0.15)], { sp: 'mole', len: 1.8, me: (u) => (u < 0.15 ? { building: true, buildT: u + 1 } : null), props: logWall(1.5, { all: true, rise: [0.15, 0.4] }) }),
  ];
}

function movement() {
  const surf = (sound, surface) => ({ steps: (sp) => runSteps(sp, sound), anim: (sp) => running(sp, SPECIES[sp].speed, surface) });
  const dj = hareDoubleJump(), H = 4, fallT = Math.sqrt((2 * H) / G), vFall = G * fallT;
  return [
    cue('On dirt', null, surf('step', 'dirt').steps, surf('step', 'dirt').anim),
    cue('In grass', null, surf('stepGrass', 'grass').steps, surf('stepGrass', 'grass').anim),
    cue('On planks', 'Walls, walkways, the fort floor', surf('stepWood', 'planks').steps, surf('stepWood', 'planks').anim),
    cue('In the wet', 'While it drizzles', surf('stepWet', 'wet').steps, surf('stepWet', 'wet').anim),
    cue('Jump and land', null, (sp) => [s('jump', 1, null, 0.15), s('land', landGain(SPECIES[sp].jump), null, 0.15 + airtime(SPECIES[sp].jump)), fx((S) => S.dust('me', 4), 0.15 + airtime(SPECIES[sp].jump))], (sp) => ({ len: 0.15 + airtime(SPECIES[sp].jump) + 0.6, me: hop(0.15, SPECIES[sp].jump) })),
    cue('Double jump', 'Hare only', dj.steps, { ...dj.anim, sp: 'hare' }),
    cue('Soft landing', 'A little hop', (sp) => [s('land', landGain(3.5), null, 0.1 + airtime(3.5))], { len: 0.1 + airtime(3.5) + 0.6, me: hop(0.1, 3.5) }),
    cue('Hard landing', 'Off a wall, four metres down', [rush(0.5, 0.25), s('land', landGain(vFall), null, 0.1 + fallT), rush(0, 0.1 + fallT), fx((S) => { S.dust('me', 7); S.shake(0.3); }, 0.1 + fallT)],
      { len: 0.1 + fallT + 0.8, me: (u) => { const t = u - 0.1; return t < 0 ? { air: true, y: H } : t < fallT ? { air: true, y: H - (G / 2) * t * t, vy: -G * t } : { landT: t - fallT, landV: vFall }; }, cam: { look: [0, 1.6, 0.4], dist: 5.6 } }),
    cue('Body hits the ground', null, (sp) => [v(sp, 'die', 0.15), s('thump', 0.6, null, 0.55), fx((S) => S.dust('me', 4), 0.55)], { len: 2.0, me: (u) => (u >= 0.15 ? { deadT: u - 0.15, fall: 'back' } : null), reset: true }),
    cue('Armor clinks', 'Wolf and badger, on some steps', (sp) => { const a = ARMOURED.has(sp) ? sp : 'wolf'; return footfalls(a, 2, strides(a, 2)).flatMap((t) => [s('step', 0.5 * STEP_FEEL[a][0] * 0.6, jit(STEP_FEEL[a][1]), t), s('jingle', 0.35, jit(1, 0.08), t)]); },
      (sp) => { const a = ARMOURED.has(sp) ? sp : 'wolf'; return { ...running(a, 2), sp: a }; }),
    cue('Rushing air', 'A hare’s three bounds', dashes([0.84, 1, 1.16]).steps, { ...dashes([0.84, 1, 1.16]).anim, sp: 'hare' }),
  ];
}

const crowdCheer = (from, k = 1) => (sp, i, u) => (u >= from[i] ? { cheer: k, cheerT: u - from[i] } : null);
const signals = () => {
  const cry = [0.5, 0.76, 0.98, 1.2, 1.42];
  return [
    cue('Round starts', 'Horn, ribbons snap, the warband roars', [s('horn'), ...range(5, (i) => s('ribbon', 1, null, i * 0.045)), ...SPECIES_LIST.map((sp, i) => v(sp, 'cry', cry[i], 0.5))], { len: 3.2, crowd: crowdCheer(cry) }),
    cue('Horn', null, [s('horn')]),
    cue('Ribbons snap', null, range(5, (i) => s('ribbon', 1, null, i * 0.045))),
    cue('Countdown', '3, 2, 1', range(3, (i) => s('countTick', 0.8, null, i))),
    cue('Last 30 seconds', 'The drum, slow', range(8, (i) => s('drum', (i % 4 === 0 ? 0.55 : 0.32) * 0.8, null, i * 0.85))),
    cue('Last 10 seconds', 'The drum, fast', range(10, (i) => s('drum', i % 2 === 0 ? 0.55 : 0.32, null, i * 0.42))),
    cue('Banner being taken', 'Ticks rise as it comes down', range(12, (i) => s('capTick', 0.6, 1 + ((i + 1) / 20) * 1.6, i * 0.33))),
    cue('Banner contested', null, [s('contested', 0.7)]),
    cue('You spawn', 'Up out of a puff', [s('spawn', 0.7, null, 0.2), fx((S) => S.puff('me', 0, true), 0.2)], { len: 1.6, me: (u) => (u < 0.2 ? { hidden: true } : null) }),
    cue("You're ready", null, [s('ready', 0.7)]),
    cue('A player joins', null, [s('join', 0.8)]),
    cue('Round won', null, [s('cheer', 0.9, null, 0.15)], { len: 3.0, crowd: crowdCheer([0.15, 0.2, 0.15, 0.25, 0.2]) }),
    cue('Round lost', null, [s('lose', 0.9, null, 0.15)], { len: 3.2, crowd: crowdCheer([0.15, 0.2, 0.15, 0.25, 0.2], -1) }),
    cue('Match won', null, [s('fanfare', 0.9, null, 0.15)], { len: 3.8, crowd: crowdCheer([0.15, 0.2, 0.15, 0.25, 0.2]) }),
    cue('Match drawn', null, [s('cheer', 0.9, null, 0.15)], { len: 3.0, crowd: crowdCheer([0.15, 0.2, 0.15, 0.25, 0.2]) }),
  ];
};

const woods = () => [
  cue('Wind', 'Always, swelling in gusts', [s('wind')]),
  cue('Rain', 'Drizzle; the roof slider dulls it', [s('rain')]),
  cue('River', 'Near the bank (slider: how near)', [s('river')]),
  cue('Evening insects', 'At dusk, under the owl and frogs', [s('evening')]),
  cue('Robin', 'Daytime', [s('robin', 0.5)]),
  cue('Chickadee', 'Daytime, and in rain', [s('chickadee', 0.5)]),
  cue('Finch', 'Daytime', [s('finch', 0.5)]),
  cue('Woodpecker', 'Daytime', [s('woodpecker', 0.5)]),
  cue('Crow', 'Daytime', [s('caw', 0.5)]),
  cue('Owl', 'Evening', [s('owl', 0.5)]),
  cue('Crickets', 'Evening', [s('cricket', 0.5)]),
  cue('Frog', 'Evening rain', [s('frog', 0.5)]),
  cue('Pine creaks', 'A tree bending in a gust', [s('pineCreak', 1, jit(1, 0.1))]),
  cue('Birds startled', 'After a blast', [s('flutter', 0.9)]),
  cue('Campfire', null, [s('crackle', 0.8, jit(1.02, 0.1)), s('crackle', 0.8, jit(1.02, 0.1), 0.52), s('crackle', 0.8, jit(1.02, 0.1), 1.15)]),
];

const menus = () => [
  cue('Button', null, [s('ui')]),
  ...SPECIES_LIST.map((sp) => cue(`Pick ${SPECIES[sp].name}`, 'And it shows off its habit', [s('ui'), v(sp, 'attack', 0.05, 0.6)], { sp, len: 2.9, cam: 'front', me: (u) => ({ fidget: 'own', fidgetT: u - 0.15 }) })),
  cue('Lute string', 'The title tune is played on this', [s('lute')]),
  cue('Flute note', 'The title tune is played on this', [s('flute')]),
];

const skills = {
  wolf: [cue('Rally Howl', 'Skill', [s('howl', 1, null, 0.1), fx((S) => S.howl('me'), 0.1)], { len: 2.9, me: (u) => (u >= 0.1 ? { abil: 'howl', abilT: u - 0.1 } : null) })],
  badger: (() => { const X = 0.1 + (4 - 1.0) / 10.5; return [
    cue('Bulldoze', 'Skill: a charge that knocks foes flat', [v('badger', 'cry', 0.1), s('charge', 1, null, 0.1), rush(0.6, 0.1), rush(0, 1.2)], { len: 1.8, me: during(0.1, 1.2, { charging: true }), run: (u) => (u >= 0.1 && u < 1.2 ? 10.5 : 0) }),
    cue('Bulldoze into a wall', 'A wall stops a charge dead', [v('badger', 'cry', 0.1), s('charge', 1, null, 0.1), s('thump', 1, 0.8, X), s('knock', 1, 0.7, X), fx((S) => { S.dust('me', 5); S.chips(1); S.shake(0.6); }, X)],
      { len: X + 1.1, me: during(0.1, X, { charging: true }), run: (u) => (u >= 0.1 && u < X ? 10.5 : u >= X && u < X + 0.25 ? -3.2 : 0), props: logWall(4, { hit: X }) }),
  ]; })(),
  hare: (() => { const dj = hareDoubleJump(), one = dashes([0.84]), three = dashes([0.84, 1, 1.16]); return [
    cue('Double jump', null, dj.steps, dj.anim),
    cue('Bound', 'Skill: a dash', one.steps, one.anim),
    cue('Bound three times', 'Pitch climbs as the dashes run out', three.steps, three.anim),
  ]; })(),
  mole: moleKeg(),
};

export const ELEMENTS = [
  ...['wolf', 'badger', 'hare'].map((sp) => ({ id: sp, sp, cues: [...melee(sp), ...skills[sp], ...voices(sp)] })),
  { id: 'fox', sp: 'fox', cues: fox() },
  { id: 'mole', sp: 'mole', cues: [...melee('mole'), ...skills.mole, ...voices('mole')] },
  { gap: true },
  { id: 'combat', name: 'Combat', cues: combat() },
  { id: 'fort', name: 'Fort and walls', cues: fort() },
  { id: 'move', name: 'Footsteps and falls', walker: true, cues: movement() },
  { id: 'woods', name: 'The woods', woods: true, cues: woods() },
  { id: 'signals', name: 'Battle signals', cues: signals() },
  { id: 'menus', name: 'Menus and music', music: true, cues: menus() },
  { gap: true },
  { id: 'voices', name: 'Voices', voices: true },
  { id: 'all', name: 'All sounds' },
];
for (const E of ELEMENTS) if (E.sp) { const S = SPECIES[E.sp]; E.name = S.name; E.meta = `${S.role} · ${S.weapon.name} · ${S.ability.name}`; }
