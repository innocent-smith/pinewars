# Pine Wars sound designs

Recipes for the game's sounds, built from recordings with the sfx-skill. Each sound's id is the game's sound name in snake_case (`step_grass` is `stepGrass`), so the sound lab's **Load a folder** on a render's `master/` puts every file on the sound it replaces. This folder stays out of git (`.git/info/exclude`).

## The skill and the library

- The skill is at `~/.sfx-skill/sfx-skill`: a clone of github.com/owoevan-dev/sfx-skill at 0.4.0 (commit 03c0d29), used in place without installing it. Both scripts load `sfxkit` from it. Pulling a newer version can change renders, so check one against the last before going on.
- The recordings are FSD50K (CC0) in `~/.sfx-skill/library`, packs `fsd50k-dev` and `fsd50k-eval`, about 4 GB.

## Running

```bash
S=~/.sfx-skill/sfx-skill/skills/sound-effects/scripts/sfx.py
python3 jingle.py                                              # writes jingle.json
python3 $S render jingle.json --output jingle_6 --previous jingle_5
python3 $S check jingle_6 --traits
```

- `build.py` holds the steps and blows (`project.json`, renders `render_1` to `render_4`).
- `jingle.py` holds the chain mail jingle in rounds (`jingle.json`, renders `jingle_1` to `jingle_5`). `python3 jingle.py 1`, `2` or `3` saves that round, and round 2 is the default.
- A project's random seed comes from its title, so keep a title unchanged to keep earlier sounds byte-identical.
- `measure/ticks.py <renders>` counts the distinct strikes in each option; `measure/spec.py <render>` gives each variant's brightness, low end and peak time.

## Where things stand

- Jingle: **keys_more** (`jingle_4/master/jingle_keys_more_*`; `jingle_5` holds the same six files at another gain). Its pitched-up strikes stayed. Muffling it was the wrong direction (round 3).
- Steps and blows: `render_4` is the latest; none is chosen yet.
- Nothing is in the game: the lab only swaps samples in for listening.
