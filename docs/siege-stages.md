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
