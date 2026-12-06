# Pine Wars

A multiplayer browser battle game with woodland creatures, drawn in a hand-inked toon style.
Two warbands, Russet and Bluebell, fight it out in one of two kinds of battle (Quick battle and the
lobby let you choose). Bots fill any empty places.

- **Siege of Pinehold**: the sides take turns attacking and defending a palisade fort on a hill.
  Attackers break in and take the banner; defenders hold out until the clock runs down; then swap.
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

## Controls (mouse and keyboard)

- **WASD**: move. **Mouse**: look.
- **Left click**: attack (hold to lunge). **Right click**: block.
- **Space**: jump. **E** (or Q, Shift): your creature's skill.
- **F**: build or mend. **B**: switch creature or side.
- **Tab**: scoreboard. **Esc**: pause.
- Conquest, when knocked out: **Q** and **E** choose where to come back (your camp or a banner you hold).

Controllers and phone touch controls work too.

## Running it yourself

Needs Node 20 or newer.

```bash
npm install
npm run build     # bundles client/ into dist/
npm start         # serves the game on http://localhost:3008
```

## What's where

- `client/` the game page: rendering (Three.js), creatures, input, sound, menus
- `server/` the Node server: serves `dist/` and runs rooms over WebSockets
- `shared/` the game rules and maps, used by both: `map.js` Pinehold, `brackenford.js` Brackenford,
  `maps.js` which map each kind of battle uses (every room runs on its own map)
- `client/src/render/conquest.js` Brackenford's scenery (river, bridges, caves, banners); `client/src/minimap.js`
  the Conquest map in the corner
- `tools/` build script, network and balance tests (`tools/netsim/`), and view/check scripts (`tools/scratch/`)
- `npm test` runs the fast rule checks from `tools/netsim/` plus seeded bots-only Conquest battles
  (`tools/test/conquest-sim.mjs`) in about half a minute; `npm test -- conquest` runs only matching ones.
  GitHub Actions runs the build and `npm test` on every push (`.github/workflows/test.yml`)
- `deploy.sh`, `Dockerfile`, `deploy/` how the live site is shipped (specific to Jake's server)
