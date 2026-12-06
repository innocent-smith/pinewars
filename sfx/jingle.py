"""Pine Wars: four options for the chain mail jingle (wolves and badgers).

The game plays `jingle` on about 60% of a wolf's or badger's steps, and on blows landing, at a rate of 0.92-1.08.
So whichever option wins plays two or three times a second while a creature runs: each has to be short (under a
stride, 0.22 s at a run), quiet under the step, peak on the footfall, and vary enough not to tire.

Ids are jingle_<option>, so the sound lab's "Load a folder" offers each one as an option of `jingle`.

- keys:  recorded keys standing in for mail: two takes layered a few ms apart for density, the top and the
         handling thump taken off.
- rings: no recordings: a shower of tiny damped metal rings and the scrape of them sliding. If it wins, it could go
         back into synth.js as a procedural sound, with nothing to download.
- mix:   the keys, the ring shower over them, and a little leather under the mail.
- heavy: badger weight: keys a fifth lower, a leather bag of rocks rattling at a run, bigger rings.

Run: python3 jingle.py [1|2|3] saves that round to jingle.json (round 2, which holds keys_more, by default), then render with the skill's sfx.py.
"""
import random
import os
import sys
sys.path.insert(0, os.path.expanduser('~/.sfx-skill/sfx-skill/skills/sound-effects/scripts'))
from sfxkit import *  # noqa: E402,F403

DEV = 'fsd50k-dev'
LEN = 0.24                      # under a stride at a run
TRIM = -8                       # quiet under the step (the lab matches loudness anyway)

# Sharp strikes (under 20 ms to the peak) from 'Keys.wav', the one recording the library tags as chainmail.
KEYS = [take('137252', 0.413, 6.8), take('137252', 4.914, 6.6), take('137252', 7.070, 3.3),
        take('137252', 8.105, 8.3), take('137252', 14.219, 4.9), take('137252', 15.457, 0.0)]
# A second set from two other key recordings, layered a few ms later to make the cluster denser.
KEYS2 = [take('51443', 0.659, 2.0), take('51443', 0.827, 5.4), take('166007', 1.028, 5.8),
         take('51443', 1.014, 5.7), take('166007', 2.071, 0.0), take('137252', 3.980, 10.2)]
# 'Running with leather bag filled with rocks': a rattle at a running pace, from just before each peak.
ROCKS = [take('391882', 0.205, 2.9), take('391882', 0.485, 4.8), take('391882', 7.258, 12.2),
         take('391882', 7.522, 0.0), take('391882', 8.121, 5.0), take('391882', 8.399, 2.8)]
# 'Leather.wav': creaks, for the padding under the mail.
LEATHER = [take('127555', 1.782, 6.7), take('127555', 3.560, 4.4), take('127555', 3.876, 1.8),
           take('127555', 4.309, 4.4), take('127555', 4.607, 1.3), take('127555', 2.771, 7.0)]


def rings(seed, n, lo, hi, spread, t_d, gain):
    """A shower of small damped rings: front-loaded in time, each with its own pitch and level. Each variant draws
    every ring's level again (vary gain_db is per layer), so no two variants ring the same pattern."""
    r = random.Random(seed)
    out = []
    for i in range(n):
        t = spread * (r.random() ** 1.8)             # most of them right on the footfall
        hz = lo * (hi / lo) ** r.random()
        out.append(modal(round(t, 4), 0.09, round(hz), t_d, modes=3, hardness=0.9, detune=25,
                         ratios=[1, 1.59, 2.14], gain=round(gain - 10 * (t / spread) - 6 * r.random(), 1)))
    return out


def scrape(gain, lo=2500, hi=5500):
    """The rings sliding over each other: a short band of noise, sharp on the footfall."""
    return noise(0.0, 0.11, 'white', env=decay(0.11, attack=0.002), filt=bp((lo * hi) ** 0.5, q=1.2), gain=gain)


VARY = {'pitch_cents': 40, 'gain_db': 4.0, 'time_pct': 8}
round_1 = [
    sound('jingle_keys', 'foley', 'Recorded keys standing in for mail, made denser and darker.', [
        rec(DEV, KEYS, 0.0, 0.18, env=clip(0.18, 0.002, 0.08), filt=hp(1500)),
        rec(DEV, KEYS2, 0.012, 0.17, gain=-5, env=clip(0.17, 0.002, 0.07), filt=hp(1800)),
    ], chain={'eq': {'high_cut_hz': 7500, 'peak': {'hz': 3500, 'gain_db': 4, 'q': 0.8}}},
       variants=6, vary=VARY, trim_db=TRIM),

    sound('jingle_rings', 'foley', 'No recordings: a shower of tiny damped rings and the scrape of them sliding.', [
        *rings(11, 22, 2600, 7800, 0.12, 120, -8),
        scrape(0),
    ], chain={'eq': {'low_cut_hz': 1200}}, variants=6, vary=VARY, trim_db=TRIM),

    sound('jingle_mix', 'foley', 'The keys, the ring shower over them, and a little leather under the mail.', [
        rec(DEV, KEYS, 0.0, LEN, gain=-2, env=clip(LEN, 0.002, 0.1), filt=hp(1500)),
        *rings(23, 14, 2600, 7800, 0.1, 120, -14),
        rec(DEV, LEATHER, 0.0, 0.16, gain=-16, env=clip(0.16, 0.004, 0.08), filt=bp(1200, q=0.8)),
        scrape(-6),
    ], chain={'eq': {'high_shelf': {'hz': 7000, 'gain_db': -4}}}, variants=6, vary=VARY, trim_db=TRIM),

    sound('jingle_heavy', 'foley', 'Badger weight: bigger rings, keys a fifth lower, a bag of rocks rattling at a run.', [
        rec(DEV, KEYS, 0.0, LEN + 0.04, cents=-700, env=clip(LEN + 0.04, 0.002, 0.12), filt=hp(700)),
        rec(DEV, ROCKS, 0.0, LEN, gain=-6, env=clip(LEN, 0.003, 0.1), filt=hp(300)),
        *rings(37, 16, 1300, 4200, 0.14, 160, -12),
        scrape(-4, 1200, 3200),
    ], variants=6, vary=VARY, trim_db=TRIM),
]


# Round 2. Heard: "keys sounds right, but it needs a bit more bits: right now it sounds like a couple of bits moving
# but it should sound like a bunch." So more pieces, not louder ones: several different key strikes stacked a few ms
# apart, each layer detuned a little and quieter the later it comes, so they read as one shake of many small pieces
# rather than an echo. Every layer draws its six takes from its own part of the pool, so no variant repeats a strike.
EV = 'fsd50k-eval'
POOL = [take('137252', 0.413, 6.8), take('157916', 1.303, 1.1, library=EV), take('166007', 1.028, 5.8),
        take('51444', 0.379, 2.3), take('137252', 7.070, 3.3), take('157916', 3.498, 4.1, library=EV),
        take('51443', 0.659, 2.0), take('166007', 1.973, 5.4), take('137252', 4.914, 6.6),
        take('157916', 8.171, 4.2, library=EV), take('51444', 0.508, 1.6), take('348956', 0.729, 0.0),
        take('137252', 14.219, 4.9), take('166007', 2.071, 0.0), take('157916', 8.620, 6.0, library=EV),
        take('51443', 0.827, 5.4), take('137252', 15.457, 0.0), take('157916', 12.683, 0.0, library=EV),
        take('166007', 1.411, 8.7), take('51443', 1.014, 5.7), take('157916', 9.657, 8.2, library=EV),
        take('137252', 8.105, 8.3), take('166007', 1.870, 8.8), take('405699', 0.027, 0.0),
        take('157916', 3.388, 9.9, library=EV), take('137252', 3.980, 10.2), take('166007', 1.124, 9.9),
        take('157916', 5.487, 9.7, library=EV), take('138043', 7.106, 9.1), take('137252', 9.000, 11.9),
        take('157916', 8.053, 10.1, library=EV), take('166007', 1.615, 11.0), take('51444', 0.900, 11.7),
        take('157916', 6.945, 10.5, library=EV), take('137252', 11.449, 11.8), take('157916', 8.732, 11.4, library=EV)]


def bunch(starts, gains, cents, filt=hp(1500), pool=POOL):
    """One shake of many pieces: a layer per start, each taking its six strikes from its own turn of the pool, so a
    variant never stacks the same strike twice."""
    return [rec(DEV, [pool[(5 * k + v) % len(pool)] for v in range(6)], t, 0.15, gain=g, cents=c,
                env=clip(0.15, 0.002, 0.07), filt=filt)
            for k, (t, g, c) in enumerate(zip(starts, gains, cents))]


# The middle of a continuous key shake: already dozens of small ticks, placed so its densest moment is ~30 ms in.
SHAKE = [take('166007', 1.384, 8.7), take('166007', 1.598, 11.0), take('166007', 1.781, 4.5),
         take('166007', 1.946, 5.4), take('137252', 3.790, 3.5), take('137252', 4.577, 9.2)]


def shake(gain, filt=hp(1800)):
    return rec(DEV, SHAKE, 0.0, 0.13, gain=gain, env=decay(0.13, attack=0.006), filt=filt)


KEYS_EQ = {'eq': {'high_cut_hz': 7500, 'peak': {'hz': 3500, 'gain_db': 4, 'q': 0.8}}}
# Round 2, first try (jingle_3): strikes 3-9 dB apart over 34-52 ms. Counting ticks showed the first strike masking
# the rest (7 ticks for keys, 10 and 9 for these), so: flatter levels, a longer spread, smaller pieces (some layers
# pitched up), and a shake under it all.
round_2 = [
    round_1[0],   # jingle_keys as it was, to compare against
    sound('jingle_keys_more', 'foley', 'Keys: five strikes over 46 ms, some smaller, a shake under them.', [
        *bunch([0, 0.008, 0.019, 0.031, 0.046], [0, -1.5, -2.5, -3.5, -5], [0, 250, -100, 400, 150]),
        shake(-4),
    ], chain=KEYS_EQ, variants=6, vary=VARY, trim_db=TRIM),
    sound('jingle_keys_most', 'foley', 'Keys: seven strikes over 75 ms, many of them small, a shake under them.', [
        *bunch([0, 0.005, 0.012, 0.022, 0.034, 0.051, 0.075], [0, -1, -1.5, -2.5, -3, -4, -5.5],
               [0, 300, -100, 500, 200, 400, 0]),
        shake(-2),
    ], chain=KEYS_EQ, variants=6, vary=VARY, trim_db=TRIM),
]

# Round 3. Heard: "I like keys_more, but I don't like the higher notes. It should be more muffled." So keys_more's
# strikes, spread and levels, with no layer pitched up (a little down instead, so the strikes still don't line up),
# no presence lift, the top taken off, and more of each piece's lower body let through.
LOWER = [0, -80, -150, -40, -200]
# 157916 at 12.683 s carries most of its energy at 0.8-1.2 kHz: the bright versions' high-pass hides it, these would
# let it through as a thump, so here it gives way to a clean take from the same recording.
DULL_POOL = [POOL[1] if i == 17 else t for i, t in enumerate(POOL)]


def muffled(sid, notes, cut, low):
    # A two-pole cut alone leaves most of a key's energy above 5 kHz, so each layer is low-passed as well (four poles
    # in all) and the high-pass moves to the chain.
    return sound(sid, 'foley', notes, [
        *bunch([0, 0.008, 0.019, 0.031, 0.046], [0, -1.5, -2.5, -3.5, -5], LOWER, filt=lp(cut), pool=DULL_POOL),
        shake(-4, filt=lp(cut)),
    ], chain={'eq': {'low_cut_hz': low, 'high_cut_hz': cut}}, variants=6, vary=VARY, trim_db=TRIM)


round_3 = [
    round_2[1],   # jingle_keys_more as it was, to compare against
    muffled('jingle_muffled', 'keys_more with nothing pitched up and the top off from about 4.5 kHz.', 4500, 1000),
    muffled('jingle_muffled_more', 'keys_more under cloth: nothing pitched up, the top off from about 2.8 kHz, '
            'more of the lower body.', 2800, 800),
]

ROUNDS = {
    '2': (round_2, 'Round 2: keys was right but sounded like a couple of bits; these stack more of them.', {}),
    '3': (round_3, 'Round 3: keys_more was right, but without the higher notes and more muffled. Heard: muffling was the '
                   'wrong direction; keys_more stays.',
          # a limiter's 25 ms hold would duck the strikes after the peakiest one
          {'level': {'limit_db': 0}}),
}

if sys.argv[1:] == ['1']:
    save('jingle.json', 'Pine Wars: chain mail options', round_1, variants=6, flows=[
        {'name': 'keys, four steps', 'sounds': ['jingle_keys'] * 4, 'gap': 0.1},
        {'name': 'rings, four steps', 'sounds': ['jingle_rings'] * 4, 'gap': 0.1},
        {'name': 'mix, four steps', 'sounds': ['jingle_mix'] * 4, 'gap': 0.1},
        {'name': 'heavy, four steps', 'sounds': ['jingle_heavy'] * 4, 'gap': 0.1},
    ], notes='Four directions for one sound. Listen in the lab on Footsteps (On dirt, with a wolf or badger) and on Combat.')
else:
    chosen, note, more = ROUNDS[(sys.argv[1:] or ['2'])[0]]
    save('jingle.json', 'Pine Wars: chain mail options', chosen, variants=6, flows=[
        {'name': x['id'], 'sounds': [x['id']] * 4, 'gap': 0.1} for x in chosen
    ], notes=note, **more)
