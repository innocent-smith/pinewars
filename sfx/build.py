"""Pine Wars: footsteps and combat, a first test of the sfx-skill.

Each sound's id is the game's sound name in snake_case (step_grass is stepGrass), so the sound lab's
"Load a folder" puts every render file on the sound it replaces.

The palette:
- Woodland creatures on paws in a hand-inked toon world, fighting around a palisade of pine logs.
- Mono and dry: the game positions every sound and adds its own forest reverb.
- Steps play constantly, so they stay short and soft-edged (padded feet, no boot heels).
- Blows are toon-sized: a clear contact, a short body, weight underneath, nothing that rings on.

Run: python3 build.py, then render with the skill's sfx.py.
"""
import os
import sys
sys.path.insert(0, os.path.expanduser('~/.sfx-skill/sfx-skill/skills/sound-effects/scripts'))
from sfxkit import *  # noqa: E402,F403

DEV, EVAL = 'fsd50k-dev', 'fsd50k-eval'

# Steps: one recorded run per surface, a take per step, each starting just before its strike and evened.
DIRT = [take('401346', 0.084, 8.3), take('401346', 0.484, 5.7), take('401346', 0.873, 7.2),
        take('401346', 1.657, 6.8), take('401346', 2.445, 6.4), take('401346', 2.845, 13.5)]   # running on gravel
GRASS = [take('264470', 0.209, 10.8), take('264470', 0.739, 9.0), take('264470', 1.272, 11.3),
         take('264470', 1.737, 9.8), take('264470', 2.031, 6.8), take('264470', 2.480, 2.9)]  # walking through undergrowth
WOOD = [take('369638', 0.454, 4.9), take('369638', 0.759, 5.5), take('369638', 1.425, 4.3),
        take('369638', 2.090, 3.1), take('369638', 2.769, 1.2)]                              # barefoot running on boards
WET = [take('249911', 1.407, 0.0), take('249911', 3.919, 12.6), take('249911', 4.607, 14.4),
       take('249911', 5.924, 11.9), take('249911', 6.588, 8.2)]                             # steps in a puddle

PADDED = {'eq': {'high_shelf': {'hz': 6000, 'gain_db': -4}}}   # soft feet: take the top off the scuff

sounds = [
    sound('step', 'foley', 'Dirt path: a paw on packed earth and grit, light weight under it.', [
        rec(DEV, DIRT, 0.0, 0.2, env=clip(0.2, 0.002, 0.07), filt=hp(90)),
        thump(0.004, 120, 62, 0.07, gain=-18),
    ], chain=PADDED, variants=6, vary={'pitch_cents': 40, 'gain_db': 1.0}, trim_db=-6, crackle=True),

    sound('step_grass', 'foley', 'Grass and forest floor: a soft press through leaves and stems.', [
        rec(EVAL, GRASS, 0.0, 0.2, env=clip(0.2, 0.002, 0.08), filt=lp(7000)),
        thump(0.004, 110, 58, 0.07, gain=-20),
    ], chain=PADDED, variants=6, vary={'pitch_cents': 40, 'gain_db': 1.0}, trim_db=-6, crackle=True),

    sound('step_wood', 'foley', 'Fort walkway planks: a bare pad on boards, with the hollow of the walkway under them.', [
        rec(DEV, WOOD, 0.0, 0.2, env=clip(0.2, 0.002, 0.06), filt=hp(160)),
        modal(0.002, 0.16, 380, 4, modes=6, hardness=0.45, gain=-14),
        thump(0.002, 130, 70, 0.06, gain=-24),
    ], variants=5, vary={'pitch_cents': 35, 'gain_db': 1.0}, trim_db=-6),

    sound('step_wet', 'foley', 'Mud and puddles: a splash with a little suck at the end.', [
        rec(DEV, WET, 0.0, 0.28, env=clip(0.28, 0.002, 0.09), filt=hp(100)),
        thump(0.004, 110, 60, 0.06, gain=-20),
    ], variants=5, vary={'pitch_cents': 35, 'gain_db': 1.0}, trim_db=-6),

    # The game fires a swing as the windup ends and shapes it to peak as the blade comes through: 144 ms in for a
    # swing, 249 ms for a heavy one (measured on its own takes). Each recording's loudest moment is placed there,
    # with air building up to it, so the whoosh meets the blow on the stage.
    sound('swing', 'impact', 'Sword through the air: air gathering, a recorded swoosh as the blade passes, a thin edge over it.', [
        whoosh(0.0, 0.17, 400, 2200, gain=-10, q=1.5, peak=0.85),
        rec(EVAL, [take('181263', 0.151, 1.9), take('181263', 0.985, 0.7), take('181263', 2.012, 3.4),
                   take('181263', 3.037, 2.5)], 0.12, 0.3, env=clip(0.3, 0.002, 0.08), filt=hp(250)),
        whoosh(0.10, 0.15, 2800, 6200, gain=-16, q=3, peak=0.3),
    ], variants=4, vary={'pitch_cents': 60, 'gain_db': 1.0}, peak_at=0.144),

    sound('heavy_swing', 'impact', 'Maul through the air: slower and lower, the head tumbling a little as it comes round.', [
        rec(DEV, [take('325261', 0.727), take('395264', 0.015), take('395265', 0.003)], 0.19, 0.5, cents=-500,
            env=clip(0.5, 0.004, 0.15)),
        rec(EVAL, '427823', 0.19, 0.5, offset=0.172, cents=-700, gain=-6, env=clip(0.5, 0.004, 0.15)),
        {**whoosh(0.0, 0.5, 110, 650, gain=-2, q=1.2, peak=0.5), 'tremolo': {'rate_hz': 22, 'depth': 0.35}},
    ], variants=4, vary={'pitch_cents': 50, 'gain_db': 1.0}, peak_at=0.249),

    sound('hit', 'impact', 'A sword blow landing on a creature: a toon thwack, fur and flesh, a glint of blade far under.', [
        rec(DEV, [take('348244', 0.0), take('71274', 0.095)], 0.0, 0.14, filt=hp(70), env=clip(0.14, 0.001, 0.05)),
        crack(0.0, gain=-10, cutoff=3500),
        noise(0.0, 0.09, 'pink', env=decay(0.09, attack=0.001), filt=bp(1100, q=1.0), gain=8),
        thump(0.0, 190, 62, 0.16, gain=-4),
        modal(0.002, 0.3, 2480, 40, modes=4, hardness=0.8, gain=-30),
    ], variants=4, vary={'pitch_cents': 50, 'gain_db': 1.5}, peak_at=0.01),

    sound('hit_heavy', 'impact', 'A maul blow landing: a deep body hit, a crunch of wood, real weight.', [
        rec(DEV, [take('71274', 0.095), take('346692', 0.533)], 0.0, 0.16, cents=-200, env=clip(0.16, 0.001, 0.06)),
        rec(DEV, [take('386224', 0.0), take('386223', 0.0)], 0.002, 0.25, gain=-2, filt=hp(400), env=clip(0.25, 0.001, 0.1)),
        thump(0.0, 130, 38, 0.32, gain=0),
        rumble(0.0, 200, 0.4, gain=-12),
    ], chain={'saturation': {'drive': 0.5, 'mix': 0.6}}, variants=4, vary={'pitch_cents': 40, 'gain_db': 1.5}, peak_at=0.01),

    sound('clang', 'impact', 'A blow stopped by a shield: iron rim and boss over a wooden board.', [
        rec(DEV, [take('326802', 0.0), take('326802', 0.373), take('164561', 0.242), take('326802', 0.602, 6.7)],
            0.0, 0.7, filt=hp(200), env=clip(0.7, 0.001, 0.3)),
        rec(DEV, '386226', 0.0, 0.2, gain=-6, env=clip(0.2, 0.001, 0.08)),
        thump(0.0, 220, 120, 0.1, gain=-10),
    ], variants=5, vary={'pitch_cents': 60, 'gain_db': 1.0}, peak_at=0.01),

    sound('knock', 'impact', 'A weapon striking the log wall: the blade bites, the log thunks.', [
        rec(DEV, [take('103998', 0.111, 0.1), take('103998', 0.455), take('103998', 0.785, 0.2),
                  take('103998', 1.136, 2.4), take('103998', 1.455, 2.4)], 0.0, 0.3, cents=-300,
            env=clip(0.3, 0.001, 0.1)),
        rec(DEV, '386226', 0.0, 0.15, gain=-10, env=clip(0.15, 0.001, 0.06)),
        modal(0.0, 0.3, 170, 3, modes=6, hardness=0.6, gain=-12),
        thump(0.0, 160, 90, 0.08, gain=-14),
    ], variants=5, vary={'pitch_cents': 40, 'gain_db': 1.0}, peak_at=0.01),
]

save('project.json', 'Pine Wars: steps and blows', sounds, variants=4, flows=[
    {'name': 'run on dirt', 'sounds': ['step', 'step', 'step', 'step'], 'gap': 0.1},
    {'name': 'sword combo', 'sounds': ['swing', 'hit', 'swing', 'hit', 'heavy_swing', 'hit_heavy'], 'gap': -0.1},
    {'name': 'blocked, then the wall', 'sounds': ['swing', 'clang', 'swing', 'knock'], 'gap': -0.1},
], notes='A test of the sfx-skill against the game\'s own procedural takes. Ids are the game\'s sound names in snake_case.')
