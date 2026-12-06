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
- `../tools/ship-sounds.mjs [folder]` puts a folder of picks (one option per sound, named as for the lab: `picks/` unless told otherwise, and the lab's trims in its `trims.json`) into the game: FLAC takes in `client/sounds/` with each sound's gain to the loudness of the game's own, which the build packs into `dist/sounds.bin`. A bed goes in at 32 kHz and 12 bits with dither, resampled round its loop. Needs ffmpeg.
- `beds.py [out] [only ...]` cuts seamless loops for the beds (wind, rain, river, evening insects) from the recordings listed in `sources/freesound.tsv`, into `beds_1/` unless told otherwise: `wind_breeze.wav` and so on, one option per recording (`python3 beds.py river` cuts only the river's, `river_brook` only that one). Each is one channel, its rumble taken off, the steadiest stretch of the recording (40 s of wind, 30 s of the rest) with the next 3 s crossfaded over its start, thumps and clicks pressed down, peak at -1 dB. The sources are Freesound's high-quality previews (OGG), all CC0, downloaded into `sources/freesound/` with Erik's go-ahead on 2026-12-06; `curl` them again from the ids in the list (`https://cdn.freesound.org/previews/<id ÷ 1000>/<id>_<user id>-hq.ogg`).
- `events.py [out] [only ...]` plays the battle's event sounds (round start horn, countdown, drums, banner ticks, spawn, ready, join, takedown, getting up, the endings, the alarm) on recorded instruments, and the ribbons snapping at the camp's gate on recorded cloth, into `events_1/` unless told otherwise, two to six options each (`count_tick_frame_01.wav` is countTick's option `frame`). Each is a few notes placed like the synthesized sound's and tuned to D, the menu music's key. The instruments are CC0 samples downloaded with Erik's go-ahead on 2026-12-06: 87 notes and hits from VSCO 2 CE and VCSL (github.com/sgossner, listed in `sources/instruments.tsv`, kept as `sources/instruments/<library>/<its path>`), four Freesound horns (`sources/horns.tsv`) and six cloth recordings (`sources/cloth.tsv`: canvas, a shirt, a bedsheet, a parachute, a flag), in `sources/freesound/`, and a cloth rip from the sfx-skill's FSD50K library. Fetch them again with `raw.githubusercontent.com/sgossner/<library>/master/<path>` and the Freesound preview address above. Their own pitch is measured: both libraries name middle C as C3.
- `measure/ticks.py <renders>` counts the distinct strikes in each option; `measure/spec.py <render>` gives each variant's brightness, low end and peak time.

## Your recordings

The lab's **Voices** page has every creature call with a **Record** button on each. A recording becomes a take of that call's option `mine`, plays through the game's mix like any other, and lands in `mine/` here as `wolf_attack_mine_01.wav` and so on. Deleting a take moves its file into `mine/.deleted/`. Only a server started by `npm run lab` saves them (`PW_LAB=1`). The in-app browser blocks the microphone, so record in Chrome.

## The beds

Wind, rain, the river and the evening's insects run under play as loops, not as takes (`client/src/audio.js`, "the beds"). Each is filtered noise unless a recording stands in for it: a sound named `wind`, `rain`, `river` or `evening`, shipped or picked in the lab like any other. A recording is played twice, half a loop apart, one copy on each side, so a mono loop comes out wide. Its loudness is set over the whole loop (`bedLoudness` in `client/src/lab-picks.js`) and scaled to where the noise version sat, so swapping one in keeps the balance; the lab's trim moves it from there. The game's controls act on a recording too: a gust swells the wind and opens its top, a roof dulls the rain to 1400 Hz, the river follows how near the bank you are, and the insects fade in with the evening (and the one-off cricket calls stop while they play). On the lab's **The woods** page each bed has a card and a moment; picking a take or an option switches the bed that's playing, and the **Gust**, **Roof over the rain** and **Near the river** sliders and the **Evening** switch work on it in place.

## Hearing them in the game

Every build plays the sounds in `client/sounds/` (put there by `tools/ship-sounds.mjs` from `picks/`, the lab's picks as of 2026-12-05) in place of the synthesized ones. A lab build (`npm run lab`) also plays whatever is picked in the lab over those: each sound's chosen option, loudness-matched and trimmed as in the lab, unless its **In moments** is off. Those picks live in the browser the lab ran in, so reload the game in that browser after changing one, and run `ship-sounds.mjs` on a new picks folder to put them in every build. The browser pane can't lock the mouse, so play in Chrome.

## Where things stand

- Jingle: **keys_more** (`jingle_4/master/jingle_keys_more_*`; `jingle_5` holds the same six files at another gain). Its pitched-up strikes stayed. Muffling it was the wrong direction (round 3).
- Steps and blows: `render_4` is the latest; none is chosen yet.
- Weapons from recordings: `weapons_1` holds 14 sounds (swings, blows, guards, the bow's creak, and the arrow clips on `thunk`, since they're an arrow sticking in wood: not into an enemy or the dirt). clip-28 sounds liquid, so no take uses it, and hitHeavy's takes 2 and 6 were dropped for it.
- knockHeavy: `clips` is Impact Board Wood Hit By Solid Metal Pole made chunkier and fuller (low-middle boost, a duller hit of the same board under it, a short dark resonance, saturation); `debris` is the separate hits of Impact Wood Hits And Debris, each cut out on its own, the short ones given the recording's debris tail back.
- chop: `debris` is the same four hits (the thin third one too), a little higher and brighter, with a short splinter tail and a board's thump under each: a blade biting into a wooden wall.
- Charge: `charge_1` (option `steps`). The game also plays a badger's ordinary footsteps during a charge (only a dash stops them), so with feet in the charge sound those should stop for a charge too. Unused clips: Sword draw, Sword draw 2, Whip 1, Throw, Sword clash 2, Sword clashing, clip-12, clip-13, clip-20, clip-30.
- Event sounds (2026-12-06, Erik's marks in the lab, shipped): horn **battle** (a recorded battle horn on D, one blast with the valley's echo), ribbon **sheet** (a bedsheet's snap, pitched up), countTick **frame** (also the menu music's drum now), drum **bass**, capTick **harp** (trim -10 dB), contested **drums** (it was **horn**, but Erik wants the horn only at the start of a battle, so the contest is the two frame-drum hits without it), spawn **psaltery** (trim -8 dB), ready **chime**, join **harp**, cheer **trumpet**, lose **psaltery**, fanfare **horn**, and alarm **bell** (a tubular bell on D, struck three times, added later because the synthesized bell sounded made beside the rest), all from `events_1/`; the trims are in `picks/trims.json`. takedown and gotUp weren't marked, so they stay synthesized. The first round of horns (`hornOld` in `events.py`) didn't make it.
- Voices (2026-12-06): **wild** for every creature (Erik), from `voices_1/`; the organic takes that were in `picks/` are in `picks/.replaced/`.
- Beds (2026-12-06): wind **high** (a calm pine forest), rain **soft**, river **brook** (a small stream: the river at Brackenford should sound like a creek, not a big river) and evening **woods**, copied from `beds_1/` into `picks/`. `ship-sounds.mjs` puts a bed in at 32 kHz and 12 bits (about 1 MB each, the pack 7.5 to 11 MB).
- Title theme (2026-12-06): Erik's Suno song (Pine Wars Theme test, 1:51) replaces the synthesized folk tune on the title screen, looped whole, at the old tune's level. It plays on through the muster before a battle and fades as the horn starts it. It's `client/music/theme.mp3`, the download with its tags and cover art taken off (2.6 MB); the build copies it to `dist/`, the page fetches it on its own as it loads, and `audio.js` decodes it whenever the menu music starts and lets it go in battle. A build without the file plays the old tune.
- In the game: the 60 sounds in `picks/` (44 on 2026-12-05 for the shared test, then the beds, the event sounds and the wild voices on 2026-12-06). The weapon clips' source, Weapon SFX.wav, has no known license yet, and the Impacts pack's (Adobe Audition content) allows its sounds in a game but not its raw files on their own, so neither source folder is in git.
