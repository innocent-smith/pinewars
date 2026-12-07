# Siege in two stages

Design spec for turning a Siege round into two stages: take two outposts in the field, then storm the fort. Phase 1
builds the stages on today's Pinehold. The tougher gate and walls (Phase 2) and the moat (Phase 3) come after it.

## Why

At 16 a side, a Siege round is one crowd running one road to one gate. Nothing happens in the field, the flanks are
empty, and the fight starts and ends at the same spot. Walls break about three times faster than the gate, so nobody
uses the gate. Two stages give the round a middle, put fighting on both flanks, and give attackers three ways in once
they reach the fort: the gate, the west wall from the Lodge, and the east wall from the Well.

## The round, beat by beat

| Beat | Attackers | Defenders | Clock |
| --- | --- | --- | --- |
| Prep (8 s) | Wait in camp | Wait on the berm outside the south wall | — |
| Stage 1: outposts | Take the Lodge (west) and the Well (east), in either order | Hold both. Come back on the berm, or at the garrison behind an outpost while it isn't being taken | 2:00 |
| First outpost falls | Fallen attackers can come back there | One left to hold | +1:00 |
| Second outpost falls | Come back at either outpost, now close to the fort | Fall back. Spawn moves to the muster ground behind the fort | Resets to 4:00 |
| Stage 2: the fort | Break in and take the banner (today's rules) | Hold the banner | Counts down |
| Overtime | While attackers outnumber defenders in a ring they've begun, the clock holds at 0:00 | Even the numbers or clear the ring to end it | Up to 30 s |

Stage 1 can't be skipped: the banner can't be taken until both outposts fall. Walls and the gate can still be broken
during stage 1. That's a fair gamble: the defenders spawn right outside them.

## Rules and numbers

All tunable, in `SIEGE` next to `ROUND` in `server/game.js`.

| Rule | Value | Notes |
| --- | --- | --- |
| Outpost ring | r 6.5 | The Lodge's ring is centered on the cabin, so you can fight inside it. The Well's ring is centered on the well. |
| Outpost capture | 20 s | Same rule as the banner. Attackers who outnumber defenders in the ring pull it down, faster with more of them, slowed by the defenders' share. A tie holds it. With no attacker in the ring, it creeps back at 0.2/s. |
| A taken outpost | stays taken | No recapture: the round only moves forward. |
| Stage 1 clock | 120 s, +60 s for the first outpost | Taking one outpost is worth time; stalling at the first isn't. |
| Stage 2 clock | reset to 240 s | So stage 2 always gets a real fight, however long stage 1 took. |
| Overtime | up to 30 s | Holds only while attackers outnumber defenders in the ring of an outpost or banner they've started on, so it rewards a push that's winning, not one body standing in a crowd. Ends 1 s after that stops. Taking an outpost in overtime resets it. |
| Banner | unchanged | 20 s, ring r 6.5, outnumber rule. |
| Respawn waits | unchanged | Attackers 4 s, defenders 8 s. |

### Where you come back

| | Stage 1 | Stage 2 |
| --- | --- | --- |
| Attackers | Camp, or a taken outpost if it's nearer where you fell | The taken outpost nearer where you fell |
| Defenders | The nearest of: the west or east half of the berm outside the south wall (20 spots), or the garrison behind an outpost they still hold, unless attackers outnumber them in its ring | The muster ground (as today) |

"Nearer where you fell" needs no menu. A player beaten back from the west wall comes back at the Lodge and goes again.
The Conquest Q/E spawn choice could be added later if players want it.

The garrisons are what make stage 1 a fight. With defenders only on the berm, the first wave of attackers won the
open-field clash before help could arrive, and both outposts fell in nearly every round. With a garrison behind each
outpost, the defenders who fall there come straight back, until attackers outnumber them in the ring: then the
garrison is shut (the same rule Conquest uses for spawning at a banner), so a winning push isn't undone by defenders
appearing at its back. At round start every defender begins on the berm.

### Scoring

A round's result is the time to take the banner, or "held". Tiebreak (`best`) is the furthest the attackers got, on one
scale of 0 to 60. Each outpost is worth 20, counted in part while it's being pulled down. The banner adds its 0 to 20
on top. `winner()` keeps its shape. The results screen says it in words, e.g. "took both outposts and got the banner
40% down".

## Show, don't tell

The rule for every change of state: a player who never reads text should still see it in the world, hear it, and find
it in the HUD at a glance. Use text only where an instruction is needed once (the round-start call to action).

| Moment | In the world | Sound | HUD |
| --- | --- | --- | --- |
| Round starts | Each outpost has a pole with the defenders' banner and an inked ring, the same look as the fort's. The fort's ring isn't drawn yet, so it reads as "not yet". | Horn (today's) | Call to action names the outposts once ("Take the Lodge and the Well" / "Hold the Lodge and the Well"). Two outpost marks, an axe and a bucket, where the banner bar was. |
| Outpost being pulled down | Its banner slides down the pole. The capture arc fills on its ring in the attackers' color and pulses when contested. | The outpost's bell rings, heard from where it is, so a defender at the other outpost hears which one. Today's rising capture ticks. | Its mark fills in the attackers' color and pulses when contested. |
| Outpost falls | The defenders' banner drops away and the attackers' runs up. A ring of the attackers' color bursts out across the ground and the outpost's ring fades: there's nothing left to stand on it for. A signal fire lights beside the pole and sends up a tall smoke column you can see from the fort and the other outpost. Leaves burst, nearby attackers roar. | The bell's last ring and the fire catching, heard from where it is. A rising call for attackers, falling notes for defenders | Its mark turns solid with a stamp. The clock rolls up by a minute: you watch the digits count. |
| Fallen attackers come back | They appear at the signal fire, not the camp | | |
| Stage 2 begins | Beacon fires flare on the fort's towers, then burn on. The fort's ring draws itself in round the banner, with a burst of the attackers' color. Defenders now appear on the muster ground, attackers at the outposts. | War horn, then the drum. Attackers roar | The two marks shrink beside the banner bar, which grows in. The clock rolls up to 4:00. |
| Banner being pulled down | Today's banner, arc and pulse | Today's | Today's bar |
| Overtime | | Fast drum keeps going | Clock sits at 0:00 and pulses |

Late joiners get the stage, the outposts and the fires in their first message, so the world they land in is already
right.

## Bots

- **Attackers, stage 1:** split between the outposts, re-choosing every few seconds. Once one falls, everyone goes for
  the other. In an outpost's ring they spread round it and only fight what comes close (within 3.5 m), so they stand
  on it rather than chase.
- **Defenders, stage 1:** each guards an outpost, standing on the attackers' side of it and watching that way. When
  one is being pulled down, three in four go to it. One that comes back at a garrison guards that outpost. They don't
  man the walls or mend in stage 1 unless the fort's under attack.
- **Stage 2:** today's behavior. Attackers come from both outposts, so they reach the fort from both flanks.
- **Fixed on the way:** defender bots used to path through their own walls and smash them (about 635 damage a round
  from badgers alone). They now route round them. Moles' kegs still hurt their own side's walls, as they always did.

## How we'll know it works

Bot battles, 16 a side, seeded, fast-forwarded on the server code alone. Results from the last tuning run, 60 rounds:

| Measure | Target | Result |
| --- | --- | --- |
| Both outposts fall | 40–70% of rounds | 72% |
| Time to take both (when they fall) | median 1:30–2:30 | 1:35 |
| At least one outpost falls | 75%+ of rounds | 97% |
| Banner taken | 25–45% of rounds | 23% (14 of the 43 rounds that reached the fort) |
| Time spent in stage 2, when reached | median 2:00 or more | 4:00 |
| Shortest round | 1:30 or more | 1:39 |
| Attackers' time split between the outposts in stage 1 | neither under 30% | Lodge 35–62% in all but 3 rounds |
| Overtime | rare and short | 11 rounds of 60, 2–11 s |
| Server step | worst under 33 ms; mean within 20% of today | Mean 0.27 → 0.40 ms (missed: +48%, still about 1% of a 33 ms tick). No step over 20 ms in a match run alone |

The slower step is the bots' sight checks: a fight in open field has long, clear lines of sight, and each one marches
the terrain every half meter. Route searches are not the cause (defenders' searches fail 1.6% of the time, worst
5.8 ms). If the server ever needs the time back, bots' sight checks could march the terrain more coarsely; it's
server-only, so it can't upset what players' screens predict.

Where attackers first broke into the fort in stage 2: west wall 15 rounds, gate 11, east wall 10, south wall 7. The
round now reaches the fort from every side, which was the point.

Bots run a little hot on the first two rows and a little cold on the banner. That's the right way round to be wrong
before people play it: bots pick up a dropped outpost fight more readily than people will, and people find the gaps in
a fort that bots walk past. The Well falls first twice as often as the Lodge (40 to 18): it's open ground, where the
Lodge has the cabin to fight round. Cover at the Well is an art question (below).

`npm test` runs `tools/test/siege-stages.mjs`: hand-placed creatures check the banner is locked in stage 1, an even
fight holds an outpost and two on one takes it, the time it adds, every spawn rule for both sides, the garrison shut
while it's being taken, stage 2, late joiners, overtime starting and ending, round 2, and the tiebreak.

Bots don't tell us whether people can read it. Questions for the first human playtest:

1. Without the call to action, would you have known where to go?
2. When the first outpost fell, did the defenders at the other one notice? How?
3. Did you notice stage 2 begin before you saw the banner bar?
4. In stage 2, did anyone attack from a flank instead of the gate?

## Phase 2: the gate, the walls and the ram

### The problem, measured

In 64 bot rounds on Phase 1, once the fort opened, the first wall piece broke a median 11 s later, the first
attacker was inside by 13 s, and the gate was down by 14 s (in 30 of the 40 rounds that reached it). A badger's maul
does 147 to a palisade log that has 160, so one blow opens the wall anywhere. A gate door has 520, so it's no weaker
than the wall either side of it and it's watched by both towers. Nobody has a reason to pick the gate, and the walls
aren't really walls.

### The choice we want

| Way in | Speed | Cost |
| --- | --- | --- |
| **Ram the gate** | Fastest once it's there: the gate bursts open, both doors at once | The ram is slow and has to be pushed up the causeway under both towers. Defenders can stand in its way, roll it back, or break it |
| **Pick at a wall** | Slow: a badger needs about four blows a log, and a mending defender can keep up with a mole | Quiet. Anywhere along 120 m of wall, so it splits the defenders |
| **Keg it** | Quick: one keg opens about 3 m of wall | Moles only, one every 11 s, from close in. A keg alone won't open the gate |
| **The sally port** | Open already | Round the back of the fort, past the muster ground where defenders come back |

### Rules and numbers

In `SIEGE`, `RAM` and the map, all tunable.

| Rule | Value | Was |
| --- | --- | --- |
| Palisade log | 800, five times as tough (480 at first: see "Tougher still") | 160 |
| Gate door (each of two) | 1500, three times as tough | 520 |
| Mending | as much faster as each is tougher, so a mended wall feels the same | |
| A keg | twice as much against the wall, so one opens a gap about a meter wide; half as much again against the gate | |
| Blows, arrows and a badger's charge | unchanged, so five times slower against the wall and three times against the gate | |

**The ram.** When the Lodge falls, its woodcutters' timber becomes a ram: a covered frame on four wheels with a
log slung inside, standing by the Lodge's woodpile. It runs on a fixed track, out past the woodpile, onto the road, up
the causeway to the gate, about 40 m.

- **Pushing.** It moves while attackers beside it outnumber the defenders beside it: the same rule as every ring, at
  0.9 m/s for one pusher, faster with more, slower uphill. With nobody pushing it stays put, except on the causeway,
  where it rolls back down. Once it's up against the gate it stays there, manned or not, until it's broken.
- **At the gate.** While attackers man it, it swings every 2.4 s and hits both doors for 300. That's five blows, 12 s,
  to burst the gate. Once the gate is down the ram stays in the gateway, and the doors can't be raised again while it's
  there.
- **Breaking it.** It has 900. Defenders' blows and kegs break it, with arrows counting for a quarter, as against any
  wood. The roof stops arrows, so pushers under it are covered from the walls. A broken ram falls apart where it
  stands, and a new one is ready at the woodpile 40 s later.
- **In its way.** Hay (there's a bale at the foot of the causeway) and beavers' barricades, either side's, are
  crushed as it rolls into them. A barricade thrown up where it stands still waits until it moves.

### Show, don't tell

| Moment | In the world | Sound | HUD |
| --- | --- | --- | --- |
| The Lodge falls | The ram is knocked together beside the woodpile: its frame, roof and log appear in turn, with an attackers' pennant on top | Hammering from the woodpile | |
| Being pushed | Wheels turn and kick up dust; it tilts with the ground | Creak and drag, from where it is | |
| Rolling back | Same, backward | Same | |
| Swinging at the gate | The log draws back and slams forward; the doors shudder and splinter, dust bursts out | A deep thump and a crack at the gate | The gate mark wears down (today's) |
| The gate bursts | Today's door break, both at once | Today's, louder | Today's |
| Rolling over a barricade | The barricade bursts and its sections topple away from the ram (today's barricade break) | Today's: a crack and the rustle of sticks | |
| The ram breaks | It falls apart into planks where it stands | Collapse | |
| A new ram | Knocked together again at the woodpile | Hammering | |

### Bots

- **Attackers:** once the ram is there, a few (a quarter, up to five) push it. Each has a spot beside it, and like an
  attacker in a ring, only fights what comes right up to it. Once the gate is down they go for the banner. The others
  go on as today, so some still pick at walls and throw kegs.
- **Defenders:** once the ram is on the causeway, the ones near the gate go out to meet it, stand in its way and hit
  it.

### How we'll know it works

| Measure | Phase 1 | Target |
| --- | --- | --- |
| First attacker inside, after the fort opens | median 13 s | 40–90 s |
| Gate broken | 30 of 40 rounds, median 14 s | most rounds, mostly by the ram |
| How attackers get in | gate 19, south wall 16, other 5 | the gate most often, with every wall and the sally port still used |
| Banner taken | 27% of rounds | 25–45% (unchanged) |

### Results

Bot battles, 16 a side, 32 seeded matches (64 rounds) each, on the Phase 1 code and on this one, both with the Beaver.

| Measure | Phase 1 | Phase 2 |
| --- | --- | --- |
| Rounds reaching the fort | 40 of 64 | 44 of 64 |
| First wall or gate piece broken, after the fort opens | median 12 s | median 27 s (blows 21, kegs 15, the ram 5) |
| First attacker inside | median 14 s, through a broken wall or the gate | median 21 s, nearly always one bot through the sally port |
| Gate broken | 29 of 40 rounds, median 17 s | 38 of 44, median 61 s; by the ram in 21, blows in 16 |
| The ram | | reached the gate in 40 of 44 rounds, median 40 s after the fort opened; broken 68 times, 18 of them on the way |
| Attackers coming into the fort, all round | south wall 47%, gate 22%, west and east 22%, sally port 9% | gate 35%, south wall 33%, sally port 24%, west, east and north 8% |
| Banner taken | 26 of 64 rounds (41%) | 18 of 64 (28%) |

What it says:

- **The walls hold and the gate is the way in.** The fort's first piece goes a median 27 s after it opens rather than
  12 s, the gate takes a minute to fall rather than 17 s, the ram breaks it more often than anything else, and more
  attackers come in by the gate than any other way.
- **The fort is harder to take.** The banner rate falls from 41% to 28%: still inside its target, but nearer the bottom.
  If people find it too hard, the walls come down a little first (the spec's order), not the ram up.
- **The first-attacker-inside target was the wrong measure.** With the walls tough, the first one in is a lone bot
  that runs round to the sally port, about 20 s after the fort opens, whatever the walls are like. What matters is
  how the attackers come in over the round.
- **The sally port's share went up and the flank walls went quiet.** The east and west walls stand on the motte's bank
  and are now too slow to break from there. The sally port is the one way in that needs nothing broken. A defender
  post just inside it didn't change that. Whether it wants a door belongs with the moat (Phase 3), which changes how
  the fort is reached anyway.
- **The ram nearly always reaches the gate.** Defenders inside a shut fort can only get out to it by the sally port and
  round the walls, about 25 s, so bots mostly meet it at the gate and break it there, often after it has done its
  work. A new one comes 40 s later. People will do better, with kegs from the gate towers and by fighting the pushers
  on the berm.
- **No measurable cost on the server.** Step times moved between 0.4 and 0.8 ms from run to run on either code.

**Bots, as built.** A quarter of the attackers, up to five, less any players already at it, push the ram once the fort
is open and while the gate stands. They're chosen nearest first every couple of seconds and kept on while they live,
and they only fight what comes within 3.5 m. Up to four defender fighters, nearest its head by the way round (from
inside a shut fort that's out through the sally port), go out to it once it's on the causeway, stand beside its head
and hack at it, and fight whoever's right there. Defenders also now spread over
their posts in the fort by their place in the side (by id, half the posts were empty in a bot-filled room), and one post
is just inside the sally port.

**Decided.** The ram can be pushed, and can batter the gate, while the Well still stands: a reward for an attacking
side that splits up (Erik, 2026-12-06). Bots only push it once the fort is open.

**Decided.** The ram crushes a beaver's barricade, either side's, as it rolls into it, rather than being stopped until
it's smashed (Erik, 2026-12-06).

### Tougher still

Erik asked for the walls to be tougher again. Measured first on today's code (with the Beaver, the riposte and 40
barricades), a keg turned out to be what opens the wall: about 9,100 of the attackers' damage to it in a round, against
2,400 from blows. So how tough the wall is matters less than what a keg does to it. Four versions, 64 rounds each:

| | As it was | Ram crushes barricades | Wall 800, keg 1.5× | Wall 800, keg 2.5× | **Wall 800, keg 2×** |
| --- | --- | --- | --- | --- | --- |
| Logs one keg opens | 6 | 6 | none | 6 | **2** |
| First piece broken, after the fort opens | 44 s | 44 s | 57 s | 49 s | **51 s** |
| Gate broken | 32 of 36, 57 s | 33 of 36, 57 s | 37 of 40, 60 s | 36 of 39, 55 s | **37 of 42, 55 s** |
| Attackers in by the gate | 26% | 27% | 46% | 32% | **40%** |
| South wall | 41% | 39% | 9% | 32% | **20%** |
| Sally port | 27% | 27% | 43% | 30% | **38%** |
| Other walls | 7% | 7% | 1% | 6% | **3%** |
| Banner taken | 17 of 64 (27%) | 17 (27%) | 28 (44%) | 24 (38%) | **28 (44%)** |

We took the last: the palisade five times as tough as plain logs, and a keg twice as strong against it. The gate is
now plainly the way in, a keg still opens a gap worth throwing it for, and the south wall is still used. A keg doing
nothing alone (1.5×) leaves the walls almost unused; one opening the same hole as before (2.5×) changes little.

- **The banner rate went up, not down**, from 27% to 44%: the top of its target. The fear was a stalemate. These
  numbers don't say why; one guess is that attackers now come in together at the gate rather than strung out through
  gaps. (Any change to the code reshuffles the seeded matches: even the rounds reaching the fort, which none of this
  touches, ran from 36 to 42. So 17 against 28 is probably a real change, but not a precise one.)
- **The sally port is now the second way in**, at 38%, and needs nothing broken. It's the next thing to look at if the
  fort turns out too easy: a door on it is the obvious lever, and still belongs with the moat.
- **The ram crushing barricades changed nothing measurable** with bots, who rarely throw one in its path.

**Open.** The sally port, above.

### What could go wrong

- **The fort becomes a stalemate.** Tougher walls could push the banner below its target, since it already sits near
  the bottom of it. The ram is the counterweight. If that's not enough, the walls get less tough before the ram gets
  stronger. (Measured, the opposite happened: see "Tougher still".)
- **Bots won't push the ram well enough to show its value**, though people would. If so, it shows up as rams that
  rarely reach the gate, and needs better bots rather than a stronger ram.
- **A ram that can't be stopped is boring; one that's always broken is pointless.** Its health and the defenders'
  blows set that balance. It's measured as how often a ram is broken before it reaches the gate.

**An alternative we didn't take:** make the gate the weak point by numbers alone, with doors weaker than the wall
either side of them, and no ram. It's far less work. But it leaves the gate a plain damage race, and the ram makes
breaking in a team job that defenders can see coming and answer.

## Phases

1. **Stages on today's map (this work).** Outposts, stage rules, spawns, bots, signals, tuning. New things drawn:
   two poles, two rings, two signal fires, the tower beacons. All built from today's pieces.
2. **Gate and walls.** Walls much tougher, so the gate becomes the weak point, and a ram from the Lodge's timber to
   break it. The choice becomes: ram the gate (fast, exposed), pick at a wall (slow, hidden), or keg it (costly).
3. **Moat.** A moat round the fort with one bridge to the gate. Taking the Well opens its sluice and drains the moat
   on that side. Needs Pinehold terrain changes and art.

## For innocent-smith

- Art for the outposts: the poles, the signal fires and the tower beacons are placeholders in today's style.
- Names: "the Lodge" and "the Well" are working names.
- Cover at the Well: it falls first twice as often as the Lodge, being open ground. A low wall, a cart or a woodpile
  inside its ring would even them up.
- The outposts' spawn spots (a garrison toward the fort, a back spawn away from it, ten each) were placed by hand on
  clear, flat ground. Any scenery moved near them should keep them clear.
- Phase 3 changes Pinehold's terrain, so it needs a talk first.
