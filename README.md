# Pine Wars

A multiplayer browser battle game with woodland creatures, drawn in a hand-inked toon style.
Two warbands, Russet and Bluebell, fight it out in one of two kinds of battle (Quick battle and the
lobby let you choose). Battles are 16 a side unless the host picks fewer (2 to 16); bots fill any empty places.

- **Siege of Pinehold**: the sides take turns attacking and defending a palisade fort on a hill.
  Attackers first take two outposts in the field (the Lodge and the Well), then break in and take the banner,
  each by outnumbering the defenders in its ring; defenders hold out until the clock runs down; then swap.
  See [docs/siege-stages.md](docs/siege-stages.md).
- **Conquest at Brackenford**: a river valley with five banners (a mill and a cave on each bank, and a
  ruined shrine on an isle mid-river). Stand in a banner's ring to take it. Each side has tickets: every
  creature knocked out costs one, and a side holding fewer banners loses more as the clock runs. The
  river can't be waded; three bridges cross it, and anyone knocked off one is swept away.

Play it at **https://pinewars.jrheaton.com** (no login; make a room and send the invite link).

## The creatures

| Creature | Role | Fights with |
| --- | --- | --- |
| Wolf | Soldier | Sword and shield, all-rounder |
| Badger | Warden | Maul |
| Hare | Skirmisher | Knives, double jump, dash |
| Fox | Archer | Bow |
| Mole | Sapper | Pick and powder kegs |
| Beaver | Builder | Stick crossbow (a short-range spray), barricades |

The beaver's crossbow looses a bundle of eight sticks in a spread: deadly up close, weak past about ten metres,
and it reloads after every shot. Its skill throws up a barricade of woven sticks in front of it that stops
arrows, blades and bodies until the other side smashes it (its own side can't; any blow counts against the
whole of it, and it comes down all at once). A beaver keeps two standing; building a third takes down its oldest. Numbers live in
`shared/species.js` (`beaver`, `BAR`); barricades are pieces kept in spare slots at the end of every map's piece
list (`withSlots` in `shared/maps.js`, `placeBar`/`barSpot` in `shared/physics.js`), and bots path round them or
smash through like any wall (`Nav.barricade`). Test: `node tools/netsim/beaver-test.mjs`.

## Blocking, and the perfect block

A guard held up stops what comes from the front and wears down as it does; a blow held on it opens a moment to hit
straight back (the riposte). A guard raised on a fresh press no more than 0.3 s before the blow lands is a **perfect
block**: it costs the guard nothing (and gives a little back), whoever swung is off balance for half a second (a
badger's charge stops dead), and the riposte that answers it does 1.3 times the harm. Nothing is lost by not trying: a
guard that was up already blocks as it always did. Flicking the guard doesn't find it (0.8 s from one raise before the
next can be perfect), a kick is never met perfectly, and a bot's guard, which goes up the moment it sees a swing, only
counts as one a fifth of the time. Numbers: `PERFECT` in `shared/species.js`; the rule is `keen` in `shared/sim.js` and
`damage` in `server/game.js`. Test: `node tools/netsim/perfect-test.mjs`.

## A fight, not a pile-on

Three rules to make a fight last long enough to be one.

**Bots take turns.** Only one bot swings a blade at any one creature at a time. A bot asks before each swing it
starts; a yes is good for one run of blows (a combo, or a lunge). If another bot was waiting when that run ends it
stands aside: nobody starts a swing at that creature for 0.4 s, and it can't ask again for a second. Whoever has waited
longest goes next. Those waiting circle just outside their own reach, behind their guard half the time, and when a bot
picks who to go for, a foe one of its side is already at counts as 5 m farther off, so a crowd spreads out. With nobody
waiting (one against one) nothing changes. Players swing when they like, bows and crossbows shoot when they like, a
riposte is nobody's turn, and anyone may hit a creature on the ground. Numbers: `TURNS` in `shared/species.js`; the rule is `myTurn` in
`server/game.js`, asked from `fight` in `server/bot.js`. Test: `node tools/netsim/turns-test.mjs`.

**Health comes back.** A creature on its feet that nothing has landed on for 5 s (its guard counts) gets a tenth of
its health back each second. On the ground nothing comes back; a friend has to get you up. Numbers: `REGEN`.

**Heavy blows throw you back.** The third blow of a combo, a lunge and a leap throw whoever they catch about 0.7 m
back and off their feet for a moment (5 m/s along the ground, 2 m/s up); a guard that stops the blow stops this too.
Numbers: `SHOVE`. Test for both: `node tools/netsim/regen-test.mjs`.

Two tools measure what a fight is, for comparing one build with another (reports, not tests).
`node tools/netsim/fights.mjs . [conquest|siege] [size] [battles] [seed]` plays bot battles and reports how long a
fight lasts from the first blow to the ground, how many foes were in it, how many fell without landing a blow, and how
creatures went out. `node tools/netsim/outnumbered.mjs . [duels] [seed]` puts a scripted player (real inputs: one that
mashes, one that guards, one that does nothing) against one, two and three bots. Measured 2026-12-09 against the build
before, bots only, 16 a side on Brackenford: the middle fight went from 1.1 s to 1.7 s, fights over in under a second
from 47% to 27%, fights begun at full health from 47% to 70%, and a wolf doing nothing against two wolves lasted 2.3 s
where it had lasted 1.0 s (against three, 2.4 s for 0.5 s). Siege captures at 16 a side didn't move (32% and 28% of 60
rounds). Small battles lean a little more to the side that's winning, because its creatures heal between fights: the
winner of a 6-a-side Conquest kept 48% of its tickets where it had kept 40% (80 battles each).

## Who wins the exchange

Three more rules, so that a fight is a matter of what you do when and not of who clicks faster. Together they make a
triangle: a quick blow beats a charged one, a charged one beats a guard, a guard beats a quick blow. They ship
together or not at all: with the first rule alone, a creature that only ever guarded won 86% of its fights.

**A blade that lands first knocks the other's blow away.** A clean hit from a blade on a creature that is winding up
a swing, drawing back for a lunge or drawing a bow stops it, and for 0.5 s the creature reels: it can't start a blow
or a draw (a press is kept, and the blow begins as the reeling ends). It can guard, and a blow held on the guard ends
the reeling and opens the riposte as ever. With two wolves, the second blow of a combo lands 0.54 s after the first
(and the third 0.83 s after that) and a fresh swing from the creature just struck would take 0.88 s, so being hit
means guard, not swing back. Past
stopping: a lunge or leap already let go, a riposte, and a blow that would have landed in the same instant (both
land). Only a blade does it, not an arrow, a kick or a thrown thing. Numbers: `REEL`. The server tells the page with
`['cut', victim, by]`.

**A blow drawn well back smashes through a held guard.** A lunge or leap drawn back 60% of the way or more (0.71 s of
holding the button) breaks a guard outright, whatever was left of it, and 60% of the blow's harm lands. A perfect
block still stops it. Less than that and the guard holds it as before. Numbers: `CRUSH`. Told as `['gb', victim, by,
1]`, after the blow.

**A swing that hits nothing costs.** A blow that lands on no creature, no guard and no wood takes 1.4 times as long to
recover from, and no combo follows it: the next blow starts the combo again once the recovery is over. Numbers:
`MISS`.

Bots play it (`WITS`): one struck from the front gets its guard up while it reels (a little over half the time) and
holds it about a second; one that finds a foe sat behind a guard draws right back and smashes it (half the time, and
thinks again every second or so); one that sees a foe drawing back either darts in with a quick blow or backs out of
reach; and it doesn't swing straight into a guard that has only just gone up. Its riposte comes a little later than
it did (0.26 to 0.5 s), so a player whose blow was stopped has time to guard. Kid Gloves does the first two for the
child: guard when struck and hit straight back, and smash a guard that stays up.

What the player sees: the ring at the crosshair fills as a blade is drawn back and turns gold when the blow will
smash a guard (with a small bright ring to it); a foe's blade glints a second time, and creaks, when its draw-back
at you passes the same mark; struck first, your weapon is knocked aside with a clatter and the crosshair goes askew
and red for as long as you reel; "Stopped!" and "Smash!" hang over the creature it happened to. The first three
times each happens to you, a line says what it was and what to do.

Test: `node tools/netsim/reel-test.mjs` (50 checks). Measured 2026-12-09 against the round before, with the same two
tools. A scripted wolf against one bot wolf (300 duels each): mashing won 43% where it had won 51%, only ever
guarding 21% for 68%, guarding when struck and hitting back 62% for 49%, and a plan that also darts in on a
draw-back and smashes a held guard 61%; those fights last 4 to 6 s. Sixteen a side on Brackenford, bots only: blows
that are half of a trade (each lands on the other within 0.35 s) fell from 35% of clean blows to 7%, the middle fight
went from 1.7 s to 2.0 s, and creatures that fell without landing a blow rose from 47% to 55%, since a struck bot that
doesn't guard no longer gets its swing in. Outnumbered is about as it was: a wolf doing nothing against two lasts
2.8 s (2.3 s), and nothing a lone wolf does beats two more than one time in ten. Balance didn't move beyond the
noise: Siege captures at 16 a side 37% of 60 rounds (28%, and 32% before that), and the winner of a Conquest kept
71%, 50% and 33% of its tickets at 2, 6 and 16 a side (70%, 48%, 35%). One block of sixteen 16-a-side battles went
15 to 1 to Bluebell; eighty more split 43 to 37, so that was the seeds.

**A longer wind-up, a quicker cut** (later the same day, after playing the above). Every blade's wind-up grew: wolf
0.28 to 0.38 s, badger 0.36 to 0.44 s, mole 0.30 to 0.40 s, hare 0.12 to 0.16 s (`windup` in `SPECIES`). The cut
itself is drawn in two thirds of the time it took (0.14 to 0.09 s; the heavy third blow 0.19 to 0.12 s; the hare 0.08
to 0.055 s: `swingTimes` in `client/src/art/creature3d.js`), so a wolf's blade now rises for 0.31 s where it rose for
0.17 s. A full wolf combo does 49 harm a second where it did 58 (badger 60 for 67, mole 35 for 40, hare 56 for 64).
Three numbers had to move with it, and will again if wind-ups change: the riposte's share of the wind-up
(`RIPOSTE.wind` 0.55 to 0.41), so hitting back off a block is as quick as it was; the reel (`REEL.time` 0.4 to
0.5 s), or a wolf struck by the second blow of a combo could swing back and land before the third; and the full
draw-back (`LUNGE.full` 0.6 to 0.75 s, with the bots' struck guard held 0.9 to 1.4 s), or a quick blow no longer
lands in time to stop a charge it sees coming. Without the last two, mashing against a bot won 50% and the reading
plan 43%. With them, the same 300 duels: mashing 40%, only guarding 17%, guarding when struck and hitting back 50%,
the reading plan 61%; fights last 5 to 6 s. Sixteen a side: the middle fight 1.9 s, 38 knockdowns a minute
(41), trades 9% of clean blows, 54% fall without landing a blow, and more swings hit nothing (43% for 38%). Siege
captures 33% of 60 rounds; the Conquest winner kept 67%, 47% and 33% of its tickets at 2, 6 and 16 a side. The
scripted fighter in `tools/netsim/outnumbered.mjs` now holds its guard for as long as a fresh blow of its foe's
would take, where it held it a flat 0.8 s.

## Things to pick up and throw

Both fields have things lying about that a player can take and throw: **pine cones** under the pines (12 harm, thrown
fast and flat), **pumpkins** by the buildings (34, heavy: it knocks them back), **fish** on the bank by Brackenford's
weirs (14, and they reel for 0.45 s) and a **beehive** on a stump each side of the field (8, then a swarm 3.2 m across
that stings every foe of whoever threw it for 4 every half second, for 6 s; no guard stops a sting). Stand within 1.8 m
and press the mend button (F, Y, or the Grab button on a phone) to take one; the attack button throws it, and does
nothing else until it has. Another turns up where it lay after 15 to 45 s. A guard stops a thrown thing as it does an
arrow (a perfect block too); being knocked down drops it. Players only: bots take nothing and throw nothing, and only
walk out of a foe's bees. A whole hive keeps a few bees about it, on its stump, over a carrier's head and in the air.
A hive needn't be picked up: an arrow, a Beaver's sticks, a thrown thing or a keg's blast that reaches one on its stump
knocks it off there and lets the bees out for the side of whoever did it (a stray shot counts), and the stump stays
bare until another hive turns up. Bees inside a Fox's smoke go drowsy: they sink, slow down and sting nobody until the
smoke clears. A pumpkin that lands on a standing creature who isn't guarding stays on its head for 3.2 s (`hat`), and a
player wearing one sees the field through its carved face for the first 2.2 s (`blind`); being knocked down or out
takes it off. The harm and the knockback are as before. A pumpkin lying where it grew is fair game like a hive: a shot
or a blast bursts it, harming nobody (`GOURD`, `burstGourd`). And now and then a pumpkin comes up **golden** (`GOLD`:
one in 14, rolled when a round starts and each time one grows back): it twinkles where it lies, the feed tells
everyone who found it, it throws and hits like any pumpkin, bursts in a shower of gold, and stays on a head for 5 s.
A fish that lands full in a standing foe's face says Slap!; one thrown into the river swims off.
Numbers and where they lie (worked out from the map, the same on the server and the page): `shared/pickups.js`; the
rules are `grab`, `throwItem`, `stepItem` and `stepPickups` in `server/game.js`, and `carry` in `shared/sim.js`; drawn
by `client/src/render/pickups.js`; `hitHive` and `burstHive` in `server/game.js` are the hive coming off its stump.
Test: `node tools/netsim/pickup-test.mjs`.

## Before the horn

While a battle musters (the countdown, with the attackers held inside the ribbons) nobody can hurt or shove anybody on
the other side: arrows, blades, kicks, charges, kegs, thrown things and bees all do nothing until the horn. What's in
the air still flies and lands. The rule is `truce` in `server/game.js`. Test: `node tools/netsim/truce-test.mjs`.

## Cheering, and calling for help

**C** (D-pad down on a controller, the Cheer button on a phone) throws your creature's arms up with a shout. Up to five
bots of your side within 11 m cheer back a moment later (once the horn has gone, only those with no foe within 14 m);
other players answer by cheering themselves. It changes nothing in the fight. Knocked down, the same button calls for
help instead: a mark goes up over you, and for the next 6 s your side's bots come from as far as 28 m to get you up,
where they'd otherwise come from 16. Numbers: `CHEER` in `shared/species.js`; the rule is `cheer` in `server/game.js`
and `helpUp` in `server/bot.js`. Test: `node tools/netsim/cheer-test.mjs`.

Three more things hang on the cheer, none of which changes the fight. **A high five:** two of a side who cheer within
1.2 s of each other, no more than 2.4 m apart, clap paws (`['hi', a, b, ms]`; of several, the one in front of whoever
cheered last). **Thanks:** a bot that's been got back up turns to its helper and cheers them; a player's own cheer
within 4 s of getting up says it for them (the fifth field of `['ch']`). **A bot's call:** a bot knocked down with a
player of its side within 14 m calls to them a moment after it falls (at most one such call a side every 5 s): it
flares the mark over it and brings no bot any sooner. A friend got up with 3 s or less to spare is told as "just in
time" (`DOWN.close`, the fourth field of `['up']`).

## Honors

When a battle ends everyone is named for what they did best. The server counts, for each creature: knockouts and the
longest run of them, perfect blocks, ripostes landed, the farthest arrow that hit, shots to the head, throws on target,
bee stings, friends got back up (and how many of those with moments to spare), wood mended and broken, seconds on the
banner, kicks, harm taken, cheers, high fives, golden pumpkins found and times knocked out. Each honor has a par (about a good battle's worth); a creature's honor is the one where it did most
against par. Players choose before bots, and where it's close (within 60% of their best) take one nobody has yet, so
a table of friends hears different honors read out. Anyone with nothing to show is Good company. The results screen
shows yours first, then the other players' (five at most), then the best of the bots' to make three. A player's name
tag in the field has a gold star before it, so friends can find each other among the bots. The list and the choosing:
`shared/honors.js`; the counting: `stats`, `tally` and `score` in `server/game.js`. Test:
`node tools/test/honors-check.mjs`.

## Controls (mouse and keyboard)

- **WASD**: move. **Mouse**: look.
- **Left click**: attack (hold to lunge). **Right click** or **Q** (hold): block.
- **Space**: jump. **E** (or Shift): your creature's skill.
- **F**: build or mend, or pick up what's lying beside you (left click throws it). **B**: switch creature or side.
- **C**: cheer, or call for help when knocked down.
- **Tab**: scoreboard. **Esc**: pause.
- Conquest, when knocked out: **Q** and **E** choose where to come back (your camp or a banner you hold).

Controllers and phone touch controls work too.

## N64 controller

Choose **N64** beside Kid Gloves when picking a creature, or in **Settings**. Each couch seat remembers
its choice. Selecting one of these two options switches the other off. Switch both off for twin sticks.

- Push the **stick** forward or back to walk. Lean left or right to turn. **C left/right** strafe and **C up/down** aim vertically.
- Pull **Z** to attack or throw. Hold and release to lunge or shoot an arrow. Each crossbow shot needs a new pull.
- **R** blocks or kicks, **A** jumps, **B** uses a skill and **L** picks up, helps or mends.
- **D-pad up** switches creature or side, **down** cheers or calls for help, **left** shows scores. **Start** pauses.
  When knocked out, use left/right to pick a creature and **L/R** to choose a Conquest spawn.

Aim assist eases the view toward visible foes near the crosshair. Turning or looking up or down takes
priority on that axis. Choose **Off**, **Light** (default) or **Strong** in Settings. You handle every attack.

The standard layout uses the left trigger for Z, the right stick for C and the bumpers for L/R. For adapters
with different button numbers, use **Set up as N64** in Pines Arcade and launch Pine Wars there.
The Arcade sends the taught layout by controller slot. The game reads the buttons directly, including in
couch play. See `client/src/n64.js`, `input.js` and `ClientGame.aimAssist`. Run `npm test -- n64` for the
controller, aiming and firing checks.

## Kid Gloves

A setting for one player (its switch is on the choosing screen, in the lobby and in Settings; it's kept on that
device) that makes the game playable by a small child with one stick, like the easy steering in a kart game:

- **Push the stick to go.** Up runs ahead, a lean curves that way, hard to the side turns on the spot, and pulling back
  walks backwards. Let go and you stop. Either stick on a controller, or the arrow keys.
- **On a touch screen, tap where to go.** There's no stick: the creature walks to the spot that was tapped (by the same
  way-finding, round trees and walls and over the bridges), with a golden ring on it, and stops there. Tap a foe and it
  goes after them; tap a crate, or a wall you're storming, and it breaks it. Keep a finger down and it keeps heading for
  whatever is under the finger, so sliding the finger steers and holding it out to one side turns round that way.
- **The way is followed for you** while the stick is up: to the outpost, banner or fort being fought over, by its
  bridges, round trees and walls, over little ledges with a hop, and never off the edge of a bridge. Golden paw prints
  lead the way.
- **Foes are fought for you.** One in front (or right beside you) is turned to and attacked: blows, arrows (and a kick
  for one too close), crossbow sprays, and the creature's skill when it fits. Attackers break through walls in the way.
- **Standing still** next to a fallen friend gets them up; defending, by a broken wall, mends it.
- **It guards when it's hit.** Struck by a blade, it puts its guard up for the blow that follows and hits straight back
  off it; and when the one in front sits behind a guard, it draws back far enough to smash through.
- Any button attacks too. Buttons mashed while knocked out change nothing; the knocked-out kid comes back as the same
  creature by themselves.

It's all done on the page as input (`client/src/kidgloves.js`), so to the server a Kid Gloves player is an ordinary one.
Test: `node tools/scratch/kid-live.mjs` and `kid-live2.mjs` (a local `PW_DEV=1` server, a pretend controller), and
`kid-tap.mjs` (the same with a pretend iPad's touches).

## Couch play

Up to four players on one screen, a controller each: the couch button on the title screen (hidden on phones) opens
`/couch`. A controller nobody is using presses **A** to sit down. One player fills the screen, two get the top and
bottom halves, three or four get a quarter each (with three, the empty quarter says who can join).

Each panel is the game page itself in a frame (`/?seat=N`), so it plays exactly as the game does alone and the server
sees four ordinary players. `client/src/couch.js` (the couch page) seats players, hands each panel its own controller,
lays them out and keeps them together: the lowest-numbered player leads (picks the battle on their own title screen)
and the rest follow them into their room; the others' title screens just say who's picking. Before joining, a
follower chooses a side and creature on the game's own pick screen (each side says which couch players are on it
already); the join asks the server for that side (`team` in the hello), which it gives if there's room on it.
Leave, in a player's own menu, gets that player up (their panel goes); the last one up brings back the start screen.
Only the leader's panel makes sound, or every noise would play four times.

`client/src/seat.js` sets a panel up before anything else runs: controller only (no keys, mouse or touch), its own
storage from player 2 on (name, creature, settings, Kid Gloves, tips seen: each stored under `seatN:`), and its own
focus (a page has only one focused frame, so the button a controller is on is marked with a `vfocus` class and stands
in for `document.activeElement`). Test: `node tools/scratch/couch-test.mjs` (a local `PW_DEV=1` server, four pretend
controllers). Every panel runs its own copy of the game on one browser thread, so four take a good deal more
computer than one.

## Running it yourself

Needs Node 20 or newer.

```bash
npm install
npm run build     # bundles client/ into dist/
npm start         # serves the game on http://localhost:3008
```

### The sound lab

```bash
npm run lab       # builds with the lab, then serves; open http://localhost:3008/soundlab.html
```

The lab plays every sound in the game through the game's own mix, sorted by creature and by moment. Pick a moment and it loops on a stage with the game's own creatures and effects. Each sound fires on the frame where the game plays it, and its mark lights up on the timeline. Slow it to ½× or ¼× to check the sync, drop in your own file to compare it with the game's take at matched loudness (or load a whole folder: a file named for a sound, such as `step_grass_03.wav`, lands on that sound as one of its variants, and `jingle_keys_03.wav` as a variant of the option "keys", so you can switch between options on the stage), and copy your notes out as Markdown. A plain `npm run build` leaves the lab out, so it never ships.

## Shipping

**Merging into `main` ships it.** A merged pull request (or a push to main) is the go-ahead: there's no separate step. The server checks main every two minutes. It deploys the newest commit once GitHub's tests have passed on it, even if people are playing: battles in progress end, and their pages reload to the new version. Then it checks the new copy came up and goes back to the old one if it didn't (`deploy/auto-deploy.sh`). Everything on main goes out together, so only merge what's ready to be live; keep unfinished work on a branch. A commit the tests fail on never goes out; the next one that passes does. `/build.json` on the site names the commit that's live.

```bash
tools/ship.sh            # what's live, who's playing, and what's on main that isn't live yet
```

**Tell the players.** The scroll button on the title screen (beside Settings) opens the game's updates, and players who haven't read the newest one see a dot on it. When something players will notice goes to main, add a line for it to `client/src/updates.js` in the same pull request: today's entry at the top if there is one, a new dated entry if not. Write it for players (what they'll see or feel, a line each, no code names); `npm test` checks the file is well formed.

`deploy.sh` still deploys straight from Jake's box when that's needed (GitHub down, say). The self-deploy never swaps what's up for something older.

One-time setup, on a box that can reach pve: `deploy/install-auto-deploy.sh` (and again after any change to `deploy/auto-deploy.sh` or its timer, since the server never updates its own copy). It logs to `/docker/pinewars/auto-deploy.log` in CT 105.

## What's where

- `client/` the game page: rendering (Three.js), creatures, input, sound, menus
- `server/` the Node server: serves `dist/` and runs rooms over WebSockets
- `shared/` the game rules and maps, used by both: `map.js` Pinehold, `brackenford.js` Brackenford,
  `maps.js` which map each kind of battle uses (every room runs on its own map)
- `client/src/render/conquest.js` Brackenford's scenery (river, bridges, caves, banners, weirs, and the wildlife:
  ducks, frogs, fish, bats, the heron); `client/src/minimap.js` the Conquest map in the corner
- Things to pick up and throw: `shared/pickups.js` (what each does, and where they lie on a map) and
  `client/src/render/pickups.js` (how they look lying, carried, thrown, and the bees)
- Conquest's opening fly-over (`introCam`) and end-of-battle view over the valley (`endCam`) are in `client/src/game.js`
- The grass, both maps: `client/src/art/world.js` paints blades onto the ground (`turfTexture`), keeps a ring of turf
  tufts round the camera (`turfRing`, High only, kept off roads, water, floors and tree shade by `turfMask`, and thinned
  by `Renderer.thinTurf` on a machine that can't keep up) and plants the tall clumps and flowers (`grassField`).
  `client/src/render/meadow.js` is what lives in it and what a battle does to it: dandelion clocks, bushes that shake,
  birds feeding on the ground, falling leaves, clippings off a blade's swing; `Renderer.ripple` flattens a ring of
  grass round a blast
- The sky: `client/src/art/sky.js`. A dome whose shader does the wash of color, high streaks, stars and a gray day's
  cloud deck; a ring of mountains and the clouds, both painted as shape (which way each point faces) and colored by
  the shader from where the sun is; the sun, the moon, the birds. `look(k, weather, light, fog)` sets all of it for an
  hour and a weather, from `Renderer.applyTimeOfDay`
- The woods beyond the fighting ground: in `Renderer.buildWorld`, about 1,250 trees (520 on Fast) past `map.bounds`.
  They are scenery only: the map the server knows has none of them, so they block nothing
- The copses inside the fighting ground: `COPSES` at the top of `shared/map.js` and of `shared/brackenford.js`
  (`[x, z, how far across, how many, kind]`), grown by `copse` and `margin` in `shared/map.js`. These are real trees:
  the server knows them, they block bodies and arrows, and pine cones lie under the pines among them. They are
  planted after every other tree and boulder, so the older ones keep their place in `map.trees` (a tree's kind, and
  which pines have cones, go by that place)
- What the world costs to draw, to compare two builds: `tools/scratch/world-bench.js` (it runs in the page; how is in
  its first lines)
- Brackenford pictures from a local server: `node tools/scratch/cq-view.mjs <tag> [quality] [spots] [time of day]`
  (spots named in the file; `e-*` ones are at eye height), plus `cq-live.mjs` (take a banner, get knocked out, come
  back), `cq-end.mjs` (a battle's end and results), `cq-intro.mjs`, `cq-bats.mjs`, `cq-ducks.mjs` (`WHAT=frogs|fish`),
  `cq-rails.mjs`; `cq-fuzz-client.mjs [seconds]` drives you round Brackenford with random keys, drops and knock-outs and
  fails on any page error or stalled frames (it catches a script error in the frame loop, which freezes the game)
- `tools/` build script, network and balance tests (`tools/netsim/`), and view/check scripts (`tools/scratch/`)
- `npm test` runs the fast rule checks from `tools/netsim/` plus seeded bots-only Conquest battles
  (`tools/test/conquest-sim.mjs`) in about half a minute; `npm test -- conquest` runs only matching ones.
  GitHub Actions runs the build and `npm test` on every push (`.github/workflows/test.yml`)
- `deploy/auto-deploy.sh`, `tools/ship.sh` (status), `deploy.sh`, `Dockerfile`, `deploy/` how the live site is shipped
  (see Shipping; the server side is specific to Jake's server)
