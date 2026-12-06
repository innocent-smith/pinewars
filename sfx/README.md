# Pine Wars sound designs

Recipes for the game's sounds, built from recordings with the sfx-skill. Each sound's id is the game's sound name in snake_case (`step_grass` is `stepGrass`), so the sound lab's **Load a folder** on a render's `master/` puts every file on the sound it replaces. Only the scripts and notes are in git: renders and recordings stay out (`.gitignore`).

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
- `weapons.py` makes eight takes of each weapon sound from the recorded clips in `weapon_clips/` (from Downloads/Weapon SFX clips) and `impact_clips/` (from Downloads/Impacts), into `weapons_1/` as the option `clips` (or another, as `knockHeavy:debris` makes `debris`). Which clips feed which sound is the table at its top.
- `../tools/charge-options.mjs` rebuilds the badger's charge from the new recorded footsteps (`render_4/master`, or `FEET=<folder>`), played as the game would play a badger's, and a low wind: `node tools/render-sounds.mjs sfx/charge_1 --from tools/charge-options.mjs --label steps --takes 6`.
- `../tools/ship-sounds.mjs [folder]` puts a folder of picks (one option per sound, named as for the lab: `picks/` unless told otherwise) into the game: FLAC takes in `client/sounds/` with each sound's gain to the loudness of the game's own, which the build packs into `dist/sounds.bin`. Needs ffmpeg.
- `measure/ticks.py <renders>` counts the distinct strikes in each option; `measure/spec.py <render>` gives each variant's brightness, low end and peak time.

## Your recordings

The lab's **Voices** page has every creature call with a **Record** button on each. A recording becomes a take of that call's option `mine`, plays through the game's mix like any other, and lands in `mine/` here as `wolf_attack_mine_01.wav` and so on. Deleting a take moves its file into `mine/.deleted/`. Only a server started by `npm run lab` saves them (`PW_LAB=1`). The in-app browser blocks the microphone, so record in Chrome.

## Hearing them in the game

Every build plays the sounds in `client/sounds/` (put there by `tools/ship-sounds.mjs` from `picks/`, the lab's picks as of 2026-12-05) in place of the synthesized ones. A lab build (`npm run lab`) also plays whatever is picked in the lab over those: each sound's chosen option, loudness-matched and trimmed as in the lab, unless its **In moments** is off. Those picks live in the browser the lab ran in, so reload the game in that browser after changing one, and run `ship-sounds.mjs` on a new picks folder to put them in every build. The browser pane can't lock the mouse, so play in Chrome.

## Where things stand

- Jingle: **keys_more** (`jingle_4/master/jingle_keys_more_*`; `jingle_5` holds the same six files at another gain). Its pitched-up strikes stayed. Muffling it was the wrong direction (round 3).
- Steps and blows: `render_4` is the latest; none is chosen yet.
- Weapons from recordings: `weapons_1` holds 14 sounds (swings, blows, guards, the bow's creak, and the arrow clips on `thunk`, since they're an arrow sticking in wood: not into an enemy or the dirt). clip-28 sounds liquid, so no take uses it, and hitHeavy's takes 2 and 6 were dropped for it.
- knockHeavy: `clips` is Impact Board Wood Hit By Solid Metal Pole made chunkier and fuller (low-middle boost, a duller hit of the same board under it, a short dark resonance, saturation); `debris` is the separate hits of Impact Wood Hits And Debris, each cut out on its own, the short ones given the recording's debris tail back.
- chop: `debris` is the same four hits (the thin third one too), a little higher and brighter, with a short splinter tail and a board's thump under each: a blade biting into a wooden wall.
- Charge: `charge_1` (option `steps`). The game also plays a badger's ordinary footsteps during a charge (only a dash stops them), so with feet in the charge sound those should stop for a charge too. Unused clips: Sword draw, Sword draw 2, Whip 1, Throw, Sword clash 2, Sword clashing, clip-12, clip-13, clip-20, clip-30.
- In the game (2026-12-05, for the shared test): the 44 sounds in `picks/`. The weapon clips' source, Weapon SFX.wav, has no known license yet, and the Impacts pack's (Adobe Audition content) allows its sounds in a game but not its raw files on their own, so neither source folder is in git.
