# Pine Wars

A multiplayer browser siege game with woodland creatures, drawn in a hand-inked toon style.
Two warbands, Russet and Bluebell, take turns attacking and defending a palisade fort: attackers
break in and take the banner, defenders hold out until the clock runs down, then the sides swap.
Bots fill any empty places.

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
- `shared/` the game rules and map, used by both
- `tools/` build script, network and balance tests (`tools/netsim/`), and view/check scripts (`tools/scratch/`)
- `deploy.sh`, `Dockerfile`, `deploy/` how the live site is shipped (specific to Jake's server)
