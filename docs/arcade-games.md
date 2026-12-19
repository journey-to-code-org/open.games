---
order: 6
---

# Arcade games

The arcade kit is for games of reflexes, played in real time by one pilot or several at once: a shoot-'em-up, a tower defence, an idle clicker, a drag race, a table of air hockey. They are `ArcadeGame`s (`packages/games/src/arcade.ts`), and they sit beside the `TableGame`s, in `ARCADE_GAMES`. They are not in `KIT_GAMES`: a room that takes turns cannot run them.

## A tick where a table game has a move

A `TableGame` waits for a seat to move. An arcade game has a clock: it runs `rate` ticks a second, and each tick the engine is handed what every seat's controls are doing and moves the whole world on one step.

```ts
import { skyfire } from "@journey-to-code/games";

const state = skyfire.newGame(skyfire.normalize(null), 2, seed);   // two pilots
skyfire.step(state, [{ dx: 72, dy: 0, fire: true, bomb: false }, skyfire.idle]);
const view = skyfire.view(state);   // what everyone sees
```

| Member | Is |
| --- | --- |
| `id`, `name`, `emoji`, `category`, `blurb`, `tagline`, `seats`, `presets`, `fields`, `normalize`, `validate`, `describe` | As on a `TableGame`. `teams` is always `false`: there are no partners. The seats fly together in most, and against each other in Road to the Shootout and Air Hockey. |
| `controls` | How to play, a line per control, for a setup screen. |
| `rate` | Ticks a second. |
| `newGame(rules, seats, seed)` | A deterministic start. |
| `idle` | The controls at rest. |
| `input(given)` | Controls from outside (a browser, a room, a log), made safe: whatever is given, what comes back is an input `step` will take. |
| `step(state, inputs)` | One tick. **Changes the state it is given**, and does nothing once the game is over. |
| `view(state)` | An `ArcadeView`. Nothing is hidden: every seat sees the same one. |
| `bot(state, seat, style, rand?)` | A computer pilot's controls for this tick. |
| `summary(state)` | `over`, `score` (what a leaderboard ranks by), each seat's `scores`, `scoreLine`, `order`, `ticks`. |

`step` changing its state is the one place the arcade kit parts from the rest. A world of hundreds of bullets is stepped sixty times a second, and copying it every time would cost more than the game. `snapshot(state)` keeps a copy from before.

## Still deterministic, and why it matters more here

The same rules, seats, seed and inputs give the same game to the bit, on every machine. Three things are built on that:

- **A score can be checked.** `recorder(game, seats)` writes an `ArcadeLog` as a game is played: every time a seat's controls changed, and on which tick. Controls stay as they are until they change, so a log is short. `replay(game, rules, seats, seed, log)` plays it again, and `verifyScore(…, claimed)` says whether a claimed score is what the log earns. A leaderboard can refuse a score that was not played.
- **People can play together live.** A room hands every browser the same inputs for the same tick (lockstep). Each one steps its own copy of the game, and they cannot drift apart.
- **A game can be watched, or shown again later,** from its seed and its log alone.

So an engine's step keeps to these:

- **Whole numbers** for everything that feeds back into the game: positions, speeds, timers, health. `test/arcade.test.ts` walks every state and fails on a number that is not whole.
- **Randomness from `nextRandom(state)`**, never `Math.random`. No `Date`, no clock.
- **Exact operations only.** Addition, multiplication, division, `Math.sqrt` and `Math.round` are exactly specified. `Math.sin`, `Math.cos` and `Math.atan2` are not: use `direction(angle)` from `@journey-to-code/physics` for a whole-number angle, and `toward(fromX, fromY, toX, toY, length)` to aim.
- **Plain data.** A state survives `JSON.stringify`, so it has no `Infinity`, no `-0`, no `undefined` that matters.
- **`input` trusts nothing.** A step is only ever handed what `input` returned.

A bot is not part of the step. Its answer is an input like anyone's, so it may use floating point and `Math.random` freely.

## What everyone sees

An `ArcadeView` is one shape for every arcade game, the way a `KitView` is for cards: a `field`, the `things` on it (each a circle with an `id`, a `kind` such as `"ship"`, `"bullet"` or `"foe:drone"`, a `tone`, and sometimes a smaller `core` that is the part that can be hit, a `health`, an `angle`, a `seat`), every pilot's numbers (`score`, `lives`, and a row of named `stats`), the crew's `score`, the `stage`, a `boss` bar, a `banner`, and the `events` of this tick ("boom", "graze", "medal") for sounds and flashes. A view says what things are and where. It never says a colour value or a pixel: one screen draws every arcade game and decides what a `"foe:drone"` looks like.

`events` last one tick. A screen that steps several ticks before it draws collects them after each step.

## Shitstorm

The first arcade game, `skyfire` in code (its first name, which its id, file and exports keep): a shoot-'em-up for one to four pilots (`packages/games/src/skyfire.ts`). Waves come down a field 6000 units wide and 8000 tall, a boss every fifth, harder every wave, with no end. The score is what you play for: kills in a chain raise a multiplier up to ×16; grazing a bullet scores and keeps the chain alive; each medal picked up is worth more than the last until one is dropped; a wave with nothing left and nothing escaped pays a bonus. An input is `{ dx, dy, fire, bomb }`: how far to move this tick (up to `SKYFIRE_SPEED`), whether the guns are firing, and a bomb on the tick `bomb` turns true. Presets: Arcade, Cadet, Ace and One ship.

What comes down the field, as `foe:<kind>` things: `drone`, `dart` (it stops, then dives at whoever is nearest, with a `dive` event), `gunship`, `spinner`, `carrier` and, every fifth wave, `boss`. Four more come at you instead of keeping to a lane, from the third wave on:

- `seeker`: slides towards the nearest ship as it falls, and can't turn back once it is past. It has an `angle`.
- `weaver` (from wave 5): steps out of the way of what is fired at it, the same way until it is clear, for as long as its breath lasts; at the edge of the field it has nowhere to go.
- `splitter` (from wave 4): breaks into three `shard`s when it goes (a `split` event), which are thrown up and out and then come down fast. Shards don't count for or against a perfect wave.
- `well` (from wave 6, one a wave at most): stops, and pulls every ship within `SKYFIRE_WELL_REACH` towards it, harder the closer the ship is and never as hard as a ship can fly; its thing has a `range` while it is pulling. When it goes it takes the bullets round it with it (an `implode` event, with `fizz` for each).

**What a stage throws in (0.1.46).** A stage is five waves (`SKYFIRE_STAGE_WAVES`), and each has a hazard (`SKYFIRE_HAZARDS`) that comes on every seven seconds or so, on top of its waves: not on the first wave of all, and not with a boss. A hazard is no part of the wave (a perfect wave doesn't count it, and the next wave doesn't wait for it). When one comes there is a `hazard` event whose `text` is its kind.

- `foe:commuter` (stage 1): three in a lane, nose to tail, straight across the field. They don't fire. It has an `angle`.
- `foe:skimmer` (stage 2): comes down, goes side to side dripping slow green bullets straight down, and leaves after ten seconds.
- `foe:canister` (stage 3): falls, two at a time. Shot, it goes off (`burst`, with the reach in `amount`): a ring of twelve bullets, and any foe close by is hurt too, which can set off the next.
- `foe:firewall` (stage 4): a wall across the field, coming down, with a way through three pieces wide. Shots stop at it and nothing brings it down, a bomb included (though a bomb's few seconds of safety will take a ship through it). Touching a piece costs a ship.
- The fifth stage has any of the four, and then it is the first stage again.

Two more things are dropped. `drop:tape` gives back a ship that has been lost (`repair`; 5,000 points to a ship that has lost none): every boss leaves one. `drop:shield` puts an umbrella up (`shield`): the next thing that would cost the ship takes the umbrella instead (`shield-down`). While it is up the view has a `shield` thing at the ship, with its seat. `tuning.hazards` (0 to 300) is how often hazards come, and 0 is never.

**Twelve bosses (0.1.47).** A boss goes by the stage it ends (`SKYFIRE_BOSSES`, in the stages' order), and each fights in its own way. All of them are worse at two thirds and at one third of their health, and the later the boss the quicker its pace (the first works at three quarters of the written tempo, the last at about a third). A boss stays ninety seconds now (it was seventy-five), and takes 15,000 for the first and 3,000 more for each after.

| Stage | Boss | How it fights |
| --- | --- | --- |
| 1 | The Micro-Manager | Ring after ring with a way through, never in the same place twice; memos aimed at you between |
| 2 | King Fatberg | Follows you raining sludge, and every few seconds comes down the field after you and goes back |
| 3 | The Inferno Compactor | Goes round and round with streams of fire turning against each other, and throws canisters |
| 4 | Blue Screen Leviathan | Is somewhere else every couple of seconds; three heads spit in turn; columns come down with one lane left; walls of fire at the last |
| 5 | The Eye of the Shitstorm | Sits in the middle and turns: arms of a spiral, more of them as it is hurt, the other way round in the middle third |
| 6 | The Red-Eye | Goes over fast, end to end, dropping a line of bombs with one way through that moves each pass; has an escort of darts |
| 7 | The Golden Bull | Lines up on you, stops, and charges the length of the field throwing bullets to both sides; a ring where it lands |
| 8 | The Lawn Enforcer | Wide slow blades across the whole field, fast shots at you while you step between, and seekers |
| 9 | The Fry Cook | Oil spits from anywhere near it in slow fat bursts; a rack of fries comes straight down where you stood |
| 10 | The Final Audit | Mikey's own: hovers in a figure of eight, then either stamps (pulls up over you, comes down hard, ink goes out in a ring and takes the bullets round it) or purges (charges, then two beams scissor open and shut). Under 30% it is half as fast again and doesn't rest |
| 11 | The One-Armed Bandit | Spins, and you get what comes up: a jackpot of rings, a hand of cards, or dice (canisters). Two at once at the last |
| 12 | The Fan | Two spirals that never stop, walls with a way through, a stream at you, then seekers, then walls of fire |

A boss says what it is doing with a `boss-pose` event: `text` is the pose (`blast`, `target`, `drill`, `vent`, `fire`, `dash`, `burst`, `storm`, `vortex`, `bank`, `charge`, `slam`, `flash`, `overdrive`, `jackpot`, `stamp`, `laser`) and `amount` the ticks it holds it. `f.cool` and `f.vx` are each boss's own to count with. What a foe sends on as it moves used to be lost with the tick's list of foes; it is kept now, so a carrier's darts do come out. A boss that throws canisters or walls throws the stage hazards' own (`putHazard`), so they are drawn as those are.

**The last stage (0.1.47).** There are twelve stages (`SKYFIRE_STAGES`), and then the first again. The twelfth (waves 56 to 60, then 116 to 120, and so on) is not meant to be got through: everything there takes two and a half times as much, a wave is half as big again, it fires nearly twice as often and a third faster, any of the four hazards may come and they come more than twice as often, and its boss is The Fan, the worst of the twelve. A full-skill computer player started there with every gun is down within two waves.

**A mode of somebody's own.** Shitstorm's rules can carry `tuning` (a `SkyfireTuning`): which foes a wave may bring, each with the wave it first comes on and how often it is picked; how much a wave brings; how much a foe takes; how often they fire; how fast it all gets harder; how often the boss comes (or never), how much it takes and how long it stays; the guns a ship starts with; and the score for the first extra ship. Everything is optional and a percentage is of the game's own. `normalize` keeps each number whole and in range, drops what the game doesn't know, leaves `tuning` off altogether when nothing is left (so the game's own presets are byte for byte the rules they were, and play tick for tick as they did), and renames a tuned set of rules that calls itself one of the game's own to "Custom". `skyfireTuning(value)` is that cleaning by itself, and `SKYFIRE_WAVE_FOES` the foes it knows.

## Shapestorm

`shapestorm`: a twin-stick shooter in a square arena 6000 across, for one to four ships. An input is a move (`dx`, `dy`, up to `SHAPESTORM_SPEED` in any direction), an aim (`aim`, an angle in hundredths of a degree, or `SHAPESTORM_NO_AIM` to hold fire: the guns fire wherever you aim) and a bomb (on the press). The aim is turned into a direction by the physics core's exact `direction`, so every shot flies the same everywhere.

Shapes warp in for a moment (they can't hurt or be hurt while they do) away from the ships: scattered, from all four corners, in a ring round a ship, or a well on its own. Every `SHAPESTORM_LEVEL_SECONDS` is a new level, with more of them, sooner, and faster.

| Shape | What it does |
| --- | --- |
| Drifter | Wanders and bounces off the walls |
| Chaser | Comes for the nearest ship, getting up to speed |
| Dodger | Comes for you, and steps aside from a shot heading its way |
| Splitter | Takes two hits, and breaks into three spinners |
| Spinner | Wheels in fast |
| Well | Stays put and pulls ships, shapes and shards in (`SHAPESTORM_WELL_REACH`); swallows the shapes that reach it, growing tougher, and bursts into eight spinners after twelve |
| Snake | Weaves towards you with a tail of nine pieces following it; only the head can be hurt, and the tail soaks shots up and is deadly to touch (from level 3) |
| Layer | Drifts in straight lines, bouncing, and leaves a mine every couple of seconds; mines sit for twenty seconds unless shot, and leave no shard (from level 4) |
| Guard | Turns slowly to face you behind a shield that stops shots within 70° of its front (from level 5) |
| Boss | Every `SHAPESTORM_BOSS_EVERY`th level, one in every arena someone's in, and nothing else comes while it's there. Its shell is closed for four seconds and open for three, and only open can it be hurt; it throws a ring of bolts every second and a quarter and calls in drifters. Tougher every time, and for a crew. A bomb only knocks it. Thirty shards when it goes |
| Bolt | A boss's: flies straight until a wall or four seconds; can't be shot |

The bosses come in turn (`SHAPESTORM_BOSSES`, the boss's `mark` saying which): the **Shell** (above); the **Hydra** (`hydra`), always open, heading for the nearest ship and firing a fan of five bolts, that breaks into three when brought down (`boss-split`) and each of those into two (`level` on the thing is how many times it has broken), quicker each time, and is down (`boss-down`, the shower of shards) with its last piece; and the **Lance** (`lance`), always open, keeping to the middle, which aims a beam at the nearest ship for a second and a half (`beam-aim`; a `beam` thing with `mark` `"aim"`, harmless), sweeps it round for three seconds (`beam`; `mark` `"fire"`, deadly to any ship it crosses; the beam reaches `SHAPESTORM_BEAM_REACH`), the other way each time, then rests with a ring of bolts and chasers called in. Hit points: 100, then 50 more each boss, half again for each more pilot in the arena; a Hydra starts with 0.6 of that (its pieces add up), a Lance with 1.6.

Power-ups (`SHAPESTORM_POWERS`) drift into each arena someone's flying in every 22 to 40 seconds and lie for ten: fly over one to take it, for ten seconds (the shield, seven). Rapid fire (a shot every other tick), spread (two more shots, wide), bounce (shots turn back off a wall once) and shield (shapes break against the ship, for their points, all but a boss and a snake's tail). A shot stopped by a shield, a shell or a tail is a `clang`.

Every shape brought down pays its worth times the pilot's multiplier and leaves a shard (a well, ten). A shard drifts to a stop, is drawn to a ship close by, and is gone after five seconds; each one picked up puts that pilot's multiplier up one, to ×99. Losing a ship halves it, and clears the shapes near where it went down. More guns come with the score (two side by side at 15,000, a spread of three at 60,000), and with `extras` an extra ship at 100,000, then each at two and a half times the last, and a bomb at 150,000, then each at three times the last. A bomb clears the arena for no points. The game is over when every ship is gone.

A crew flies `together` (the default; alone it changes nothing): one multiplier for everyone (`teamMult`), raised by whoever picks up a shard and halved when anyone loses a ship, and a pilot out of ships leaves a `wreck` where the last one went down. A crewmate staying within `SHAPESTORM_RESCUE_REACH` of it for `SHAPESTORM_RESCUE_TICKS` brings them back with one ship (the wreck's `health` is how far the rescue has got; leaving lets it slip back). The game is over only when nobody is left flying to do it. With `together` off, each pilot has a multiplier of their own and out is out.

**Overflow** (`overflow`, the Overflow preset) is the versus: each pilot has an arena of their own (`arena` on every shape, shot and shard; the view lays the arenas side by side, `SHAPESTORM_ARENA_GAP` apart, so the field is as wide as all of them), each with its own spawns. Every `SHAPESTORM_OVERFLOW_EVERY` shapes a pilot brings down (a well counts five) sends a pack of invaders (orange, quick chasers; three, one more a level, up to eight) into every other flying pilot's arena, from the corner furthest from them: `sent` for the sender, `incoming` for each of them. A bomb clears only your own arena. With two or more, the game ends when one is left flying (`won`), and the order is by who lasted longest, the score breaking a tie. `together` does nothing in Overflow.

**Pacifism** (`pacifism`, the Pacifism preset: one ship, no extras) has no guns and no bombs (`bombs` is always 0). Gates (`foe:gate`, yellow, `range` half their length, `SHAPESTORM_GATE_HALF`) drift slowly about the arena, turning as they go; fly through one's beam, between its posts, and it goes off (`gate`, `amount` how many it caught), taking every shape within `SHAPESTORM_GATE_BLAST` for their points and shards. Its posts are as deadly as any shape. Swarms of chasers (with some drifters early on) come in along the wall furthest from the ships, and the shapes move at four fifths of their pace. No bosses and no power-ups. The ship points the way it flies.

**Ships** (`ships`, one a seat, from `SHAPESTORM_SHIPS`; an Arrow for any seat not given, and left out of the rules when every ship is an Arrow): the Arrow (speed 50, a shot every 5 ticks), the Dart (62, quick long shots every 6, a smaller hull), the Hammer (45, shots every 6 that take two off, a bigger hull, a bomb more) and the Comet (shards drawn from 1,500 rather than 900, short-range guns). Full stick is the ship's own speed. A pilot may also change ship with `ship` in their controls during the first `SHAPESTORM_SHIP_PICK_TICKS` (the opening banner): that's how each person at a live table, or on a daily run, flies their own choice. The view says which in the ship's `label`; a Hammer's shots are drawn bigger.

**The daily run** (`shapestormDaily(day)`, id `daily`, `day` as "2026-12-10"): Standard, with the game's random numbers from the day rather than the seed, so everyone who plays it that day gets the same shapes.

## Iceberg Ahead!

`pinball`: a pinball table 6000 across and 10000 down, where you're the iceberg and the Titanic is what you sink, for one to four players who take turns a ball each, as at a real machine (player one's first ball, player two's, and round again). An input is the left flipper and the right flipper (held), the plunger (`launch`, held to pull it back and let go to launch, strength 0 to 100 as `pull` goes up two a tick) and a nudge (`nudge`, -1 or 1, on the change from 0). Only the player up has controls that do anything; a ball left on the plunger for ten seconds is launched by the machine.

The table that doesn't move is `PINBALL_TABLE`: walls (with their bounce, the slingshots' kick and the plunger lane's one-way gate), the pop bumpers (floes of ice), the ICEBERG drop targets, the S-O-S lanes, the breach in the hull, the spinner, the orbit's sensors, the two ramps (`PinballRamp`: a mouth, a path with heights, a ride's length in ticks and where it comes down), the flippers' pivots, lengths and angles, and the plunger. A screen draws it from there, and `rampAt(ramp, at)` says where along a ramp a ball is. The view's things are what moves or lights: `ball`s (`mark` `"held"` in the breach, `"ramp"` on a ramp with `level` its height), the two `flipper`s (`angle`, `range` their length, `r` and `core` their radius at the pivot and the tip, `ghost` when tilted), the `target`s (`label` the letter, `mark` `"down"`), the `lane`s (`mark` `"lit"`, `label` `"skill"` for the skill shot's lane), the `breach` (`level` the water in the ship out of 100, `mark` `"lit"` or `"super"`), the two `ramp`s (`label` the side, `mark` `"jackpot"` or `"combo"`) and the `plunger` (`level` its pull).

The ball is a circle of radius `PINBALL_BALL`; positions and speeds are kept in sixteenths of a unit and a tick is played in eight parts, so a ball at its fastest (720 a tick) moves less than its own radius a part. A flipper is a tapering capsule turning about its pivot (2800 hundredths of a degree a tick up, 900 down); a ball hitting it bounces off the flipper's surface as it moves, so a flip at the tip sends it fastest. Pop bumpers fire the ball off at 270 to 340 a tick (the seed decides which, as the breach's kick-out), slingshots kick it away from their faces, and gravity is 2.8 a tick a tick at `pace` 100. A ball going up into a ramp's mouth faster than 250 a tick leaves the playfield and rides the ramp's path for its ticks, to come down on the other flipper's inlane; a slower one meets the back of the mouth and comes out again.

The scoring: pop bumper 100, slingshot 10, drop target 750, ICEBERG spelt 10,000 times the times spelt (the targets go back up and the breach is lit), S-O-S lane 1,000 (all three lit: the next bonus multiplier, up to ×5; a flipper press moves the lit lanes round), spinner 100 a turn, orbit 2,500 times the combo, ramp 5,000 times the combo (the other ramp inside five seconds), breach 5,000, the skill shot 25,000, Sink the Titanic! (the lit breach: three-ball multiball) 20,000, each ramp's jackpot in multiball 25,000 times the times spelt and, both taken, the breach's super jackpot 100,000 times. Water: a ramp 8, the breach 12, a target 2, a spinner pass 1; at 100 the ship goes down (`sunk`) for 100,000 times the times she's sunk, and the first time an extra ball. At the end of each ball its bonus (a share of what it hit) times the multiplier.

A ball drained within `save` seconds of its launch comes back up the lane (`saved`). Nudges move every ball and fill the tilt meter (45 a nudge, emptying one a tick): over 100, the table tilts for the rest of the ball (`tilt`): the flippers go dead, nothing scores and the bonus is lost. A ball stopped off the flippers for five seconds is kicked loose (`search`).

Events: `launch`, `flip`, `flip-hit`, `thud`, `bumper`, `sling`, `target` (`text` the letter), `spelt`, `lane`, `lane-again`, `bonus-x`, `orbit`, `spin` (`amount` the turns), `ramp-up`, `ramp`, `breach`, `kick`, `multiball`, `jackpot`, `super`, `sunk`, `multiball-over`, `skill`, `saved`, `lost`, `drain`, `bonus`, `nudge`, `warning`, `tilt`, `search`, `over`. The score is the best of the players' scores.

The computer player tries each flipper out on a copy of the table: it flips, or keeps holding, when holding that flipper for the next ten ticks sends a ball near it back up the table, and a worse player is more often a tick late. It catches a slow ball and lets a stopped one roll to be shot, pulls the plunger back a different way each time, and nudges a ball heading for an outlane now and then.

## Tower of Ryan

The second, `bulwark` in code (its first name, kept the same way): a tower defence for one to four players (`packages/games/src/bulwark.ts`). Roads wind down a field of hexes from two or three ways in to one gate, different for every seed. Waves walk them on a clock, tougher each time, with a boss every tenth, and whatever reaches the gate costs a life. Five towers (Dart, Mortar, Frost, Tesla, Sniper), each with two upgrades, are built beside the roads from one bank that everyone shares. Sending the next wave early pays gold and points; gold left in the bank earns interest. Presets: Standard, Gentle, Grim, Last gate, Siege and Original. Its rules have a `mode`: `classic` (the default, and what rules saved before there were modes are), `siege`, or `original`.

**The Original (0.1.49).** `mode: "original"` plays the game as it was before Siege and hexes (0.1.47): a grid of 12 by 16 squares, one road, walkers a distance along it, reach in field units. It is that version's own code, kept in `bulwark-original.ts` and handed the game by `bulwark.ts`, so it plays exactly as it did then; games recorded on 0.1.47 play out the same, tick for tick (tested). Its view has no `shape` (squares), as it always had.

Its input is a command, not a held control: `{ n, cmd, col, row, kind }`, where `cmd` is `build`, `upgrade`, `sell`, `send` or `none`, and in Wild and the crews also `hero` (Ryan walks to `col`, `row`; `build` with `kind: "ryan"` is the same), `pick` (mutator number `col`) and `raid` (runners at seat `col`). **A command is carried out on the tick its `n` is first seen, and not again**, so an input can be held, logged and replayed like any other without building anything twice. Give each command a new `n` (one more than the last will do). This is the pattern for any arcade game whose seats give orders instead of steering.

**The hexes and the roads (0.1.49).** The field is `BULWARK_HEX`: pointy-topped hexes in 17 rows of 11, every odd row set half a hex right ("odd-r" offset), a cell still numbered `row × 11 + col` and still named by `col` and `row` in commands. The middle of a cell is at `x = 270 + 520 × col (+ 260 on an odd row)`, `y = 400 + 450 × row`, all whole numbers. `hexDistance` counts steps between cells (through axial co-ordinates `q = col − (row − (row & 1)) / 2`, `r = row`), `hexNeighbours` gives the six around a cell, and `hexAt` the cell a point is in.

- **Roads.** They wind the hex way: slanted legs down-left or down-right, steps across, every leg turning 60° or 120° from the last, sweeping to one side and back (switchbacks), and never touching themselves except at a bend. Each way in has its own band of columns across the top half (bands a column apart, so they never touch) and winds down inside it. Below a merging row the first road sweeps across the whole width and slants in to the gate, and each other road winds on until it meets a road already laid: a junction. Now and then a road splits round one hex into two lanes of the same length. `entries`, `exit` and `paths` are in the state, and `build.entries`, `build.exit` and `build.roads` in the view. Waves come in by each way in in turn.
- **Walking.** Every walker, in both modes, steps hex to hex along road by a shared map of distances to the gate, always to a hex strictly nearer. Where two are equally near (the lanes of a split) its number and where it is settle which, so a wave spreads over both. Flyers fly straight from over their way in to under the gate.
- **Reach in hexes.** A tower reaches a creep when the hex the creep is in is no more than its `range` hexes away. A mortar shell hurts everything within `extra` hexes of where it lands (1), tesla lightning jumps up to 2 hexes from one creep to the next, frost slows everything in reach, and a Siege smasher hits towers on the six hexes around its own. In the view, `range` is in hexes and `build.shape` is `"hex"`.
- **Building.** Classic: never on road. Siege: on road only where every way in, and every walker that can't smash, keeps a way to the gate.

**Siege (0.1.48).** The same game, but the waves fight back. Towers have hit points in every mode (`hp`, more at each level), and only Siege hurts them.

- **Towers may go on the road**, wherever a way down is left: a build that would leave the way in, or any walker that can't smash, with no road to the gate is refused ("That would close the way"), and so is one on a hex somebody is standing on.
- **Walkers find their own way** from hex to hex of road, to the gate, by shared maps of distances worked out again only when the ground changes (a tower up or down, a hex of road laid: `ways` counts the changes). A walker only ever steps to a hex strictly nearer the gate by its own map, so none goes back and forth or is stuck. Flyers fly as ever.
- **Smashers** (`smash` above 0 in `BULWARK_CREEPS`: brutes and bosses) hit the nearest tower on a hex beside theirs as they pass, a blow every second and a half, harder each wave (`struck`, with what is left of the tower in `amount`). A tower in their way costs what it takes them to knock it down, and they go through it only when that is quicker than going round. A tower knocked down is gone, with nothing paid back (`tower-down`); a hurt tower sells for less.
- **Road-layers** (`roadworks` in `BULWARK_CREEPS`: grunts) plan their way to the gate by A\*, priced in ticks: the walk, `BULWARK_ROAD_TICKS` for each hex they lay (counted at 1 in `BULWARK_ROAD_SHARE`, as the wave behind walks it too), and the hurt towers would do where they reach (`BULWARK_ROAD_DREAD` ticks a point). They lay up to `BULWARK_ROAD_REACH` hexes of bare ground when that comes cheaper than the road as it is, and otherwise take the cheapest way along the road. They plan again when the ground changes, and never start back the way they came. Road is laid a hex at a time (a `roadworks` event to begin and `laid` for each hex), one crew at a time across the field. Laid road is road for everyone, is shown in the view (`build.laid`, with the next hex to be laid in `build.works`), and can be built on like any other. A tower put where road is being laid stops it.

A Siege game's `closed` is empty: any hex may be tried, and the game says why not.

**Wild (0.1.51).** `mode: "wild"` is Siege and more (its data that is only words and numbers is in `bulwark-wild.ts`):

- **Creeps** (`wild: true` in `BULWARK_CREEPS`, never in another mode):
  - Saboteurs dig in near where a tower reaches and go three hexes underground, out of reach of everything (`under`, drawn as a `ghost` with `mark: "under"`; `burrow` and `surface` events), coming up never on a tower.
  - Healers give everything on their hex and the six around it a twentieth of what it can take, every second (`heal`).
  - Bridgers lay road like grunts, but in planks of two hexes, three times as fast, as a crew of their own.
  - Gremlins go for the richest tower (bait counts 400 richer), steal from beside it every second, five times or until the gold runs out (`steal`), then run for the gate. Killing one pays back what it carried (`pouch`).
  - Splitters burst into two splitlings with 35% of what they could take (`splitter`).
- **Towers.** Bait (`range` 0) draws smashers within its lure (`extra`: 3 to 5 hexes) to stand beside it and smash it first, and looks richest to gremlins. A wall is cheap and only blocks a hex. Neither shoots.
- **Combos**, between towers on hexes side by side (`built[].combo`, `mark: "combo"` on the thing):
  - Shatter: a tesla beside a frost does double to what is slowed.
  - Spotter: a mortar beside a sniper reaches a hex further.
  - Pack: a dart with two darts beside it reloads in three quarters of the time.
- **Ryan** (`hero:ryan` among the things, and `ryan` in the shop at no cost): sent anywhere with `hero`. He walks over anything, hits everything on his hex and the six around it (not flyers, nor what is underground) every 50 ticks (`slam`), and grumbles (`grumble`, with the words in `text`).
- **Weather**, picked with a wave from the third on, never a boss's, three times in ten (`build.next.weather` before, `build.weather` during, an event of its own name when it starts):
  - earthquake: towers lose a fifth of what they can take, and up to two hexes of road crack open where they make a short cut;
  - fog: a hex off every tower's reach;
  - gold rush: twice as thick, half again as fast, three times the gold;
  - Ryan's mum: a few very slow, very tough mums who cost no lives through the gate, only 200 points a wave off everyone.
- **Mutators**: after every boss wave is held, three of `BULWARK_MUTATORS` are on offer (`build.offer`, an `offer` event). `pick` takes one; if none is picked by the next boss, the first is taken. What is in force is in `build.mutators`.
- **The nemesis**: the first creep through the gate (not a boss, splitling or mum) comes back at the head of the next wave with a name (`label` on the thing, `mark: "nemesis"`, and the `boss` bar when no boss is on), more in it and more bounty for every time it got through (`level`). Killed, it is gone (`nemesis-down`).

**Structures (0.1.52).** Besides the five towers that shoot, every mode but the Original has spikes (`trap`), gold mines and beacons, and Siege and Wild have walls and bait too (`BULWARK_CLASSIC_TOWERS`, `BULWARK_SIEGE_TOWERS`). The shop lists them all but walls, which Classic leaves out (since 0.1.67): its waves never smash or lay road, and its roads split only round a hex into two lanes of the same length, so a wall there mostly sent them down the other lane. One not in this game has `locked` (why, and where to find it), and walls and spikes have `road: true`.

- **Spikes go on the road in Classic too**, and nothing else does there; in Siege and Wild so do walls (`BULWARK_ROAD_KINDS`). A wall blocks its hex, so the waves walk another way (or a smasher breaks it), and can't go where it would close the last way in. Spikes block nothing: everything that walks over the hex is stabbed (`spikes` event), flyers excepted. Spikes go only on road.
- **A gold mine** pays its builder at the end of every wave held (`extra`: 12, 22, 36; a `mined` event over it). Gremlins think it 200 richer than it is.
- **A beacon** makes every tower on the six hexes round it do more damage (`extra`: 20%, 32%, 48%; the best beacon counts).
- **Bait** now works in Siege as in Wild.

**Powers (0.1.52, every mode but the Original).** `cmd: "power"` with `power` `meteor` (on the hex at `col`, `row`) or `freeze` (the whole field), each for gold (`BULWARK_POWER[p].cost(wave)`) and then not again for a while (35 and 50 seconds, per seat). A meteor lands `BULWARK_METEOR_FALL` ticks later (a `meteor` event when called, an `fx:meteor` thing over where it will land with the ticks left in `level`, `meteor-hit` when it lands), hitting everything within a hex for about what a creep of the wave can take, and half that two hexes out, flyers too, through armour. A blizzard (`blizzard`) slows everything to 30% for four seconds, bosses to 60%. `build.powers` lists both, with each seat's `wait`.

**Stripes, wild bosses and contracts (Wild, 0.1.52).**

- A tower that brings things down earns stripes at 10, 30 and 80 kills (`BULWARK_RANKS`), each 12% more damage (`rank` on the thing and in `built`, with `kills`; a `promoted` event).
- A boss brought to half goes wild once: half again as fast, and five runners come in behind it (`enraged`).
- From wave 3, one wave in two (never a boss's) comes with a contract (`build.contract`, `contract`, `contract-broken`, `contract-paid`): let nothing through, build and upgrade nothing, or clear the wave within 45 seconds (`inTicks`). Held, it pays `30 + 10 × wave` gold to everyone, and five times that in points.

**The ballista, named fields, wild bosses at the gate (0.1.53).**

- **The ballista** (`ballista`, every mode but the Original): a tower that goes for anything in the air first and hits it `extra` percent as hard (300: three times), and anything on foot at its plain damage. A `bolt` event per shot.
- **`rules.map`**: one of `BULWARK_MAPS` (Long Valley, Three Caves, The Short Cut, The Tangle) lays that field's roads whatever the seed; the waves still come from the seed. Not with a daily run, whose field is the day's.
- **A boss through the gate in Wild** costs lives by the fight left in it: ten at full health, two at the least.
- **The computer player:**
  - keeps a meteor's price back before and during a boss wave, and calls it on a boss nearing the gate;
  - builds a ballista near the gate once flyers come;
  - walls the road where that sends the waves furthest round past its towers.

**Perfect streaks (Wild, 0.1.53).** Every wave held with nothing through (Ryan's mum aside) adds one to `streak` and pays `4 × streak` gold (the streak counted up to ten) and five times that in points, at the start of the next wave (`streak` event). Anything through ends it (`streak-lost`, once the streak was three or more). `build.streak` shows it.

**For the screens (0.1.53).** A sniper's `snipe` event and a meteor's `meteor-hit` say in `hurt` how much they took off (so big hits can be shown), and `build.next.coming` lists what the next wave brings kind by kind (`kind`, `count`, `tone`, and the nemesis's name in `label`), in the order they first come, for a picture of the wave.

**Elites (Wild, 0.1.52).** From wave 8 (`BULWARK_ELITE_FROM`), one creep in 25, and one more in 100 each wave up to one in three, is an elite (`elite`, `mark: "elite"`, its name in `label`), worth twice the gold: shielded (shrugs off its first four hits; `level` is how many are left, an `unshield` event when it's gone), armoured (five more armour, 30% more in it), swift (40% faster) or regenerating (a fiftieth back every second, 30% more in it). Not bosses, mums, splitlings or the nemesis.

**Ascension** (`ascension`, 0 to 10, any mode but the Original): levels of handicap, each on top of those below (`BULWARK_ASCENSION`). Reaching wave 30 sets `cleared` and says so (`cleared`, with the level in `amount`); the screen keeps the highest cleared.

**The daily run**: rules with a `day` ("2026-12-06") play that day's field and waves whatever seed they are given (`bulwarkDailySeed`); `bulwarkDaily(day)` gives the day's rules. A leaderboard keyed by rules then ranks everybody's runs of that day together.

**Playing together** (`crew`, with two seats or more):

- `lanes`, shared roads: each seat looks after way in `seat % entries`, and builds only on its side of the top half (`build.zones`, `build.lanes`); the bottom half is everyone's.
- `rivals`: own gold and lives (`build.banks`, `build.livesBy`, and each pilot's), and a copy of every wave at each seat's own way in (creeps carry their `seat`). `raid` spends `build.raid` gold on six runners down another seat's way in. A seat with no lives left is out, its towers gone; the last standing gets 5,000 and the game ends.
- `traitor`, with three or more: one seat (from the seed) is secretly on the waves' side. Its towers miss half their shots, and it alone can `raid`, with the shared gold, runners at the gate. `build.secrets` has words for each seat's eyes; the screen shows each seat only its own, but anyone holding the state can read them. When the gate falls, the banner names the traitor and the traitor's score gets 10,000.

A game that builds on a grid adds `build` to its view (an `ArcadeBuild`): the grid (square unless `shape` says `"hex"`, with `hex` saying where the middles are), the `road` as points, the cells that are `closed`, the `bank` and `lives`, the `shop`, what is `built` (with each one's upgrade cost and sale value), and the wave that is `next` (when it comes, what sending it now pays, and what is in it). Shots are events with a `to`: where they went.

## Chip Stack

The third: an idle clicker against the clock, for one to four players (`packages/games/src/chipstack.ts`, `chipstack` in code). Tap the chip, buy earners that bring chips in by themselves (each costs 15% more than the last), boost them, and see how many chips the run earned when the time is up. Fast tapping builds heat; a golden chip turns up now and then for a frenzy or a windfall; cashing out sells everything for stars worth a tenth more each. Presets: Classic (8 minutes), Sprint (3), Marathon (20) and Purist (no golden chips, no heat).

Its input is a command carried out once, like Tower of Ryan's: `{ n, cmd, item }`, where `cmd` is `tap`, `buy`, `boost`, `power`, `catch`, `cashout` or `none`. The bank is kept in sixtieths of a chip, so "chips a second" is a whole number of sixtieths a tick and nothing is rounded.

A game with things to buy that are not built anywhere adds `market` to its view (an `ArcadeMarket`): the `bank`, what comes in `perSecond` and `perTap`, the `items` on offer (each with a `key`, a `group`, a cost and whether the bank covers it), the `ticksLeft` and a row of `badges` for what is running. `shortly(n)` writes a big number short: 12.4K, 3.21M.

## Road to the Shootout

The fourth, `pinkslips` in code (its first name, kept the same way), and the first where the seats are against each other: a drag race for one to four cars (`packages/games/src/pinkslips.ts`). What a seat races is what it built. Presets: Strip night (a quarter mile, three ambers half a second apart), Eighth mile, Pro tree (all three ambers at once), Flashlight drags (no lights, a flashlight that drops when it drops, and a fifth less grip), Roll race and Index 15.00.

- **A roll race** (`tree: "roll"`) starts side by side at `roll` miles an hour, each car in a gear that suits the speed. Nobody can leave early, there is no launch, and the distance is measured from where the signal came. Neutral on the shifter means "leave it where it is".
- **Index racing** (`index`, in hundredths of a second, 0 for none) is a race to a time. Run quicker than the index and you have broken out, and a breakout loses to any clean run. Between two breakouts, whoever broke out by less wins.

An input is held controls, like Shitstorm's: `{ gas, gear, stage, build }`. `gas` is the throttle, 0 to 100. `gear` is the gear asked for, 0 for neutral; in an automatic anything above neutral is drive. `stage: true` rolls the seat up to the line with `build`, and once staged a seat stays staged with that car. A seat that has not staged in twenty seconds is rolled up in a tired econobox.

A run is won or lost in three places:

- **The light.** A car that moves before the green has red-lit and loses, whatever it runs. Until the tree starts the car is held on the line, so the revs can be brought up in neutral.
- **The launch.** First gear on the green. Too few revs and it bogs. More push than the tyres will take and they spin, and a spinning tyre puts down less.
- **The shifts.** A change takes time with nothing driving the car. Past the redline the engine gets hot, and hot enough it lets go: the car coasts to a stop and goes home needing a rebuild.

First to the line with a clean run wins, so a slower car that leaves well can beat a quicker one that sleeps at the light. Times to the line are kept in millionths of a second, so two cars that cross in the same tick are still split. A score is sixty thousand less a point for each thousandth of a second from the green to the line, and nothing for a red light or a car that never got there. `pinkSlipsResults(state)` is each seat's run for whoever settles up: place, reaction, time, speed at the line, and what the run cost the engine and the tyres.

A game that is a race in lanes adds `race` to its view (an `ArcadeRace`): the `phase`, the `tree` (which ambers are lit, and whether it is green), and each lane's dashboard: revs and redline, gear, speed, boost, how hot the engine is, whether the tyres are spinning, and its reaction, time and place once it has them.

Everyone holds the whole state in a lockstep room, and that includes the tick an arm will drop. Where money or a car is riding on a race, run it where the players cannot look: the server steps the game and sends out views.

### The cars

`pinkslipscars.ts` has every model, the parts, and the drivetrain. A car at the line is a `Build`: fourteen whole numbers (`[model, intake, exhaust, cam, boost, tyres, weight, trans, final, engine, rubber, oil, fuel, plugs]`), where the parts are levels from 0, `final` is a taller, stock or shorter final drive, and `engine`, `rubber`, `oil` and `plugs` are how good each is in thousandths. `fuel` is where the mixture is set, from 0 to `FUEL_MAX`. A build that stops after `rubber` is a car with fresh oil, new plugs and the fuel set right. `safeBuild` makes one out of anything, `specOf(build)` works out the car (mass, torque curve, gearing, grip), `driveCar` moves it one tick, and `timeslip(build)` is what it runs when it is driven well.

`CAR_MODELS` is twelve cars of our own, from about 1990, in three tiers: five shitboxes (an econobox, a teacher's sedan, a wagon, a mini pickup, a minivan), four sleepers, and three that everybody wants. Front, rear and all-wheel drive put different shares of the car's weight on the driven tyres, which is why the all-wheel-drive turbo leaves hardest. A turbo takes time to spool and sighs on every shift.

Two things kill an engine besides the redline, and both show on a gauge (`oil` and `afr` in a lane's or a driver's dashboard):

- **Oil pressure.** `oilPressure(spec, rpm)` rises with the revs and is lower for old oil and a worn engine. An engine wants about a pound for every 140 revs (`oilStarved(psi, rpm)` says when it has less). With less than that it heats up and does not cool, so a tired engine on old oil has to be shifted early or it lets go.
- **The mixture.** Every part that helps an engine breathe (intake, exhaust, cam, boost) makes it want more fuel: `idealFuel(build)` is what it wants. Set `fuel` below that and it is lean: 1.5% more torque a step, and heat that builds whenever it is worked hard past its torque peak. Set it above and it is rich: 3% less torque a step, and plugs that foul. Fouled plugs cost up to a fifth of the torque.

### The garage

`pinkslipsgarage.ts` is one player's money and cars: plain data, whole numbers, no clock. It is not an `ArcadeGame`; it is what a race's builds come from and what its results go back to.

```ts
import { newGarage, garageAct, garageView, buildOf, afterRace, pinkSlips, pinkSlipsResults } from "@journey-to-code/games";

const garage = newGarage(seed);                                  // $1,200 and today's classifieds
garageAct(garage, { cmd: "buy", listing: garage.listings[0].id });
garageAct(garage, { cmd: "fit", car: garage.cars[0].id, slot: "exhaust", level: 1 });
const build = buildOf(garage.cars[0]);                           // what the race wants
// ...the race is run...
afterRace(garage, garage.cars[0].id, pinkSlipsResults(state)[seat]);
```

- `garageAct(garage, command)` carries out a command or says why not (`{ ok, message }`): `buy`, `sell`, `tool`, `fit`, `engine` (a rebuild), `tyres`, `oil`, `plugs`, `fuel`, `body`, `scrap`, `salvage`, `final` and `name`.
- **Tools.** A garage starts with none (`TOOLS`: a floor jack, a wrench set, a body hammer), and a job needs its tool: the jack for tyres, the wrenches for parts, oil, plugs and rebuilds, the hammer for bodywork. A garage saved before there were tools is given all three.
- **The tune.** Fitting a part that helps the engine breathe leaves the fuel where it was, which is now lean. `fuel` sets it, for nothing and with no tool. `dyno` sets it right for `DYNO_COST`, and `remote` for `REMOTE_TUNE_COST`: the second is for when a Remote tune run came back `tuned`, which is the caller's to check. The view gives the air-fuel ratio and whether it is lean, right or rich.
- **Bodywork.** `afterRace` takes a `damage` as well as the wear. A car bent to `UNDRIVABLE` (300) stays home until `body` straightens it. At `TOTALED` (1000) nothing straightens it: `scrap` gives an eighth of the model's worth, and `salvage` pulls the parts first for half of what they cost.
- **Sellers.** A listing's engine and tyres are the seller's word for them. Three in ten are describing a better engine than the one in the car, and you find out when it is in your garage.
- **Rix Racing.** `garage.rix` is six used parts, changed with the day, each for one tier of car and for 45% to 65% of new. `fit` with `rix: id` fits one. The view marks a part's next level with the Rix price when the shelf has it.
- **The shelf.** `garage.shelf` holds up to `SHELF_SPACE` pieces. `pull` takes the top level of a part off a car and shelves it; `bolt` fits a shelved piece to a car of the same tier when it is that car's next step, for nothing. Both need the tool the part needs.
- **Tearing down.** `strip` takes a whole car apart (wrenches and a jack): every bolt-on a level at a time, and the car itself in six pieces (`SALVAGE`: engine, gearbox, body panels, interior, wheels, glass), each as good as the car was in that respect. The shell goes to the yard for a twentieth of the model's worth. `teardownWorth(car)` is what that comes to at full prices.
- **Selling pieces.** `sellPiece` sells one for `pieceValue(garage, piece)`: its worth (`pieceWorth`) at today's rate for its kind. Most kinds go for 88% to 100%.
- **The scrappers** (`SCRAPPERS`: Ricky at Rix Racing and three others, all computer players). Each day they flood three kinds of piece, Ricky two of them, and a flooded kind goes for 52% to 68%. So what a car is worth in pieces depends on the day, and a shelf is for waiting.
- **Parts cars.** One listing in four is a parts car: it does not run, it is bent, and it is priced at 45% to 95% of what it would come to in pieces. A cheap one has a scrapper after it. Everything done in the garage is a move, and that listing is gone, to that scrapper, in two to five moves: `watching` and `movesLeft` on the listing say so, and `news` in the view says who got it.
- `newDay(garage, day)` also sets the day's rates and clears the news.
- `newDay(garage, day)` brings new classifieds and a new shelf at Rix when the day is later than the garage knew. Seven listings in ten are shitboxes. The cars everybody wants turn up about one time in twenty-five, and only ever with a blown or nearly blown engine: the way to a good one is to build it or to win it.
- `garageView(garage)` is what the player sees: each car's spec sheet (with the quarter mile it would run), what it is worth, what each repair and the next level of each part costs, and the classifieds.
- `settleUp(garage, amount)`, `takeCar(garage, id)` and `giveCar(garage, car)` are for what passes between players: a wager, and a pink slip. Pass `true` as the last argument to `takeCar` and `giveCar` when the car was sold and not lost, so it does not count as a slip. `takePiece(garage, id)` and `givePiece(garage, piece)` pass a piece from one shelf to another. The engine does not know who the other players are. Whoever runs the game joins two garages up, and a car won arrives exactly as it left, parts and wear and all.
- `loadGarage(saved)` checks a garage from storage piece by piece, and is null when it is not one.

### The Mountain Road

The other half of Road to the Shootout (`packages/games/src/mountainroad.ts`, `mountainRoad`): a run down a two-lane road in the same cars, with the same drivetrain, for one driver or two on the same road. It is an `ArcadeGame` like the rest, but it is **not in `ARCADE_GAMES`**: it is reached from the garage with a car, not from a list of games, so import it by name. Presets: Sunday drive, The run, Rush hour, Heat and Remote tune.

An input is `{ gas, brake, steer, gear, stage, build }`. `steer` is -100 (toward the drop) to 100 (toward the rock face). The rest are the drag race's.

- **Bends.** Each piece of road has a curve. A car at speed is pushed to the outside of it by the square of its speed, and steering pushes back with as much as the tyres will take and no more. Too fast for the bend and no amount of wheel holds it.
- **Traffic.** Slow cars on your side and cars coming the other way on theirs, laid down from the seed as the drivers come to them. They look where they are going: one coming at a driver in its lane brakes and takes to its verge, and one behind a slower driver waits. Hitting one costs damage by how fast you closed on it.
- **The law.** Patrol cars sit at places the seed chose, parked on the verge by the rock. Hit one and the run is over: `arrested`, and $1,000. A driver's `radar` goes from 0 to 3 as one comes near. Pass it at more than ten over the limit and it comes after you. Stop on your own side of the road and it is a ticket: $150 and twenty seconds. Stay ahead by 550 metres, or for 45 seconds, and it gives up. Let it sit on your bumper for eight seconds and you are run down: $400 and 45 seconds.
- **Deer.** `deer` to a leg stand on a verge. When a car at speed is within 110 metres, one crosses. Hitting it costs damage by your speed.
- **Pulls.** Five seconds with the throttle on the floor, in gear, without lifting, is a pull (`PULL_TICKS`). A driver's `pulls` and `pull` (thousandths of the way through the next) are in the view, and a result is `tuned` after three (`PULLS_FOR_A_TUNE`). The Remote tune preset is an empty road at night with six deer on it: a tuner on a laptop wants those three pulls.
- **Gas stations.** The road is in legs. At the end of each the car is stopped and filled, the clock waits, and the leg's time is kept. A tank lasts a little over two minutes flat out. Run dry and the run is over when the car stops rolling.
- **Damage.** In thousandths. It takes power off the car, and past 400 the car pulls to one side. At 1000 it is a wreck. The rock face scrapes; the drop ends the run at once.

First to the end wins, with tickets added to the clock. `mountainRoadResults(state)` is each driver's run for whoever settles up: how it ended (`finished`, `wrecked`, `edge`, `fuel`, `arrested`), the time, each leg, the fines, the damage, and the wear for `afterRace`.

A game that is a drive down a road adds `road` to its view (an `ArcadeRoad`): the road in pieces (where each starts, its curve and its grade), the stations, where the rock and the drop are, each driver's place on the road and dashboard (speed, revs, gear, fuel, damage, radar, the patrol car behind, the clock), the traffic, and the patrol cars that can be seen. A parked patrol car is in the view only from 180 metres.

## Air Hockey

The fifth (`packages/games/src/airhockey.ts`, `airHockey`), and the first played face to face across a table: a puck on air, a mallet each, and a goal in the middle of each short wall. The field is 6000 wide and 8000 tall. Seat 0 has the near end (the bottom) and seat 1 the far end. With one seat the far end is the house: a mallet the game moves for itself inside the step, so a game for one is still the same game for the same seed and inputs. Presets: Classic (first to 7, five minutes), Quick match, Marathon, Wide open and Tight goals.

An input is where the seat wants its mallet, in field units: `{ x, y }`. The mallet goes there no faster than `AIRHOCKEY_MALLET_SPEED` a tick and stays inside the walls and in its own half, so a screen sends the finger's place on the field and nothing else. `{ x: -1, y: -1 }` (the idle input) leaves it where it is.

- **Goals.** The puck reaching an end wall inside the mouth is a goal for the other end. The table waits a second, then puts the puck down, still, in front of the side that was scored on. Own goals count.
- **Walls and mallets.** A wall gives back nine tenths of the puck's speed. A mallet is not moved by the puck: the puck comes off it with four fifths of the closing speed turned round, on top of the mallet's own. A puck caught between a mallet and a wall stops the mallet, not the other way about.
- **Seven seconds.** A side that keeps the puck in its own half for `AIRHOCKEY_SLOW` ticks loses it: it is put down in front of the other side.
- **The clock.** First to the target wins, or whoever is ahead when the clock runs out. Level at the clock is a minute of next goal wins, and still level after that is a draw, so a game always ends.
- **The house** is gentle, fair or sharp (`house` in the rules): how fast it moves its mallet. Each end picks a new place in the far goal to shoot at with every strike, from the state's own dice, so a rally between two computer players does not repeat itself.

The state counts in sixteenths of a field unit (`AIRHOCKEY_SCALE`), and a tick is played in four parts so a fast puck cannot pass through a mallet. A seat's score in `summary` is its goals; the `score` a leaderboard ranks by is a thousand a goal and a point for each strike of the puck, up to 999.

A game played across a table adds `rink` to its view (an `ArcadeRink`): the `phase` (`play`, `goal` or `over`), `goalHalf` (half the width of a mouth), the `goals` for the near and far ends, the `target`, the `ticksLeft` on the clock, whether it is `overtime`, the two `ends` (the seat playing each, or null for the house, and where its mallet is), the `puck` with its speed (null while it is off the table after a goal), `slow` (whose half the puck is in and the ticks it has left there) and the `winner`. The puck and the mallets are in `things` as well, as `"puck"` and `"mallet"`; a mallet has a `seat` unless it is the house's. Events are `hit`, `wall`, `goal`, `serve`, `slow`, `overtime` and `over`.

Two people at one screen play it with one view and two inputs: the near end's finger and the far end's. Over a network it runs in a lockstep room like the rest.

## Zubra Quest

The sixth (`packages/games/src/zubraquest.ts`, `zubraQuest`), and the first that is an adventure: one hero, seen from above, a screen of sixteen tiles by eleven at a time. Zub finds a sword, cuts his way out of the first screen, and goes down into three dens for the three Great Stripes that Quagg stole. Each den has keys and locked doors, a prize that opens more of the land (bombs for cracked rock, a hookshot for crossing water from post to post, a bow for shutting watching stones) and a boss. With all three Stripes the keep's gate opens, and Quagg is at the end of it. Presets: The Quest, Gentle and Hero's road (three continues, fiercer foes).

The land is made from the seed (`zubraquestworld.ts`, `questWorld(seed)`): thirty screens of overworld in four regions, the caves, three dens and the keep, a different land for every seed. It is not in the state. The state has the hero, what is alive on his screen, and what has changed for good (`perm`: a door unlocked, a chest opened, rock blown open), so a stored game is small. Every land can be finished: its locks and keys are laid out so that a key can never be spent on the wrong door, and `test/zubraquest.test.ts` walks 150 lands tile by tile to check it, along with the order things must be found in.

An input is `{ dx, dy, a, b, tool }`: which way the stick is pushed (-1, 0 or 1 each), the sword, the tool, and which tool the second button uses (a place in `QUEST_TOOLS`). **A button does its thing on the tick it goes down**, so a held button is one swing. Chests, locked doors and things for sale are walked into.

- **The state's units.** A tile is 256 (`QUEST_UNIT`), sixteen to a pixel of a sixteen-pixel tile. The field is 4096 by 2816.
- **Falling.** Health is in half hearts. At none the hero gets back up at the last door he came in by (the start, or the den's first room), as often as the rules allow.
- **Rooms.** A den's room with something in it may shut its doors until it is cleared, and stays cleared. The overworld's foes are back whenever a screen is come back to, and so is its brush.
- **The end.** Beating Quagg wins. Running out of continues loses. And because a game on the kit must end, a hero whose controls are not touched for five minutes (`QUEST_SLEEP`) goes to sleep; a screen that stops stepping while nobody is there never sees it.
- **The computer player** has no plan for the land: it fights, opens chests and wanders to screens it has not seen. It earns a score; it does not finish.

A game that is an adventure adds `realm` to its view (an `ArcadeRealm`): the room's `tiles` as they stand (numbers the game gives a meaning to: `QUEST_TILE`), its `area` and `biome`, the `place`'s name, what the `hero` carries (health, coins, keys, arrows, bombs, `items`, the `tool` in hand, `relics`), the `map` of the area (which cells have been seen, and which he is in), the `message` on the screen, whether the world is standing `still`, and the `outcome` once it is over. Everything that moves is in `things`: `"hero"`, `"foe:slime"`, `"boss:maw"`, `"shot:arrow"`, `"drop:heart"`, `"item:stripe"`, `"folk:elder"`, `"ware:potion"` (its `level` is its price). A thing's `mark` says what it is doing (`"swing"`, `"tell"`, `"dazed"`, `"open"`, `"fade"`). Events are `enter` (its `amount` is the side the room was entered by), `swing`, `cut`, `hit`, `clink`, `boom`, `bigboom`, `blast`, `crumble`, `hurt`, `down`, `get`, `chest`, `pick`, `unlock`, `open`, `arrow`, `set`, `hook`, `latch`, `spit`, `tell`, `quake`, `buy`, `empty` and `over`.

## Delbie's Counter

The seventh (`packages/games/src/counter.ts`, `delbiesCounter`, id `counter`), and the first played with forms and not a stick: a shift behind the counter of Delbie's parts store. Customers come in and say what they need. The right part is looked up for their car, in the grade they asked for, and rung up in the right number; the core is charged unless the old part came back; a shop or wholesale account gets its price; and whoever pays cash gets change to the penny. Some bring a part back, and get a refund, an exchange or neither. Everyone has only so much patience. Presets: Slow Tuesday (the register works the change out), Saturday morning and Truck day.

- **The shelf** is `COUNTER_PARTS`: twelve kinds of part in two grades for each of the twelve cars in `COUNTER_VEHICLES`, each with a `sku`, a price and a core, all in cents. A screen looks parts up in it. `counterTotals(lines, coreBack, level)` is what a ticket comes to (the level's discount off, the core on untaxed, six cents on the dollar), and `counterRuling(days, opened, defective)` is the store's rule for a part brought back.
- **An input is a command and a number**: `{ n, do, sku, qty, on, level, cents }`. A command is carried out on the tick `n` changes, so a screen sends each one with a new `n` (the view's `counter.seq` is the last one carried out) and holding one does nothing. `do` is `ring` (a part and a count; ringing a part again replaces its count), `void`, `core` (`on`: the old part came back), `level`, `cash` (`cents`: the change handed back), `card`, or for a part brought back `refund`, `exchange` or `refuse`.
- **What is wanted is only in what is said.** The view's `counter.says` has the car, the part, the grade, whether the old one came back, the account and how they are paying, in words; `tender` is the cash handed over. Nothing else in the view gives the answer away.
- **Scoring.** A customer served right is 100, plus up to 100 for the patience they had left, plus 10 for each in a row before them (up to 10). Each thing wrong takes 25 and ends the run, and the customer says what it was (`counter.last.notes`). Somebody who gives up and walks leaves one star.
- **The view** adds `counter` (an `ArcadeCounter`): the `line` and each one's `mood`, `says`, `asks`, `tender`, `returning`, the `ticket` with its lines and totals, and `till`, `served`, `walked`, `mistakes`, `streak`, `stars` and `last`. `things` is empty. Events are `arrive`, `ring`, `void`, `sale`, `sorted`, `wrong`, `walk` and `over`.

## Siege Storm

`siegestorm`: Shapestorm, Shitstorm and Tower of Ryan in one field, for one to four ships (`packages/games/src/siegestorm.ts`). The field is 6000 by 6000, under Tower of Ryan's pointy-topped hexes (`SIEGESTORM_HEX`: 13 rows of 11), with the gate in the middle hex (`SIEGESTORM_GATE`). Two to four roads (`ways`) wind in to it from different sides of the field, different for every seed, and join one another as they near it.

An input is Shapestorm's twin sticks and Tower of Ryan's orders together: a move (`dx`, `dy`, up to `SIEGESTORM_SPEED`), an aim (hundredths of a degree, or `SIEGESTORM_NO_AIM`: the guns fire where you aim), a bomb (a flush, on the press), and an order carried out on the tick `n` changes: `build` a tower of `kind` on (`col`, `row`), `upgrade` or `sell` what stands there, or `send` the next wave now.

- **Waves** walk the roads to the gate on a clock: twenty seconds to build first, then twelve after each wave is all on (the next is made when that breath starts, so `build.next.coming` is exactly what will come). Whatever reaches the gate costs its lives. Sending the next wave early pays a gold a second not waited.
- **Shapes** (`foe:<kind>`): `trooper`; `runner` (wave 2); `chaser` (wave 2), which leaves the road for the nearest ship, or the gate with none flying; `splitter` (3), three runners when shot down; `brute` (4), three lives at the gate; `gunner` (5), firing at the nearest ship within 2,600. They take more every wave (`100 + 14(w − 1) + 1.5w²` percent), and a quarter more for each pilot past the first.
- **Bosses** every fifth wave, in turn (`SIEGESTORM_BOSSES`), walking a road slowly with a few troopers: the Clog (a ring with a way through towards you, then aimed bursts), the Shell (shut four seconds, when shots `clang` off it and it is `ghost` in the view, open three; a ring as it shuts, a spiral while open) and the Fan (two spirals turning against each other, an aimed stream once it is half gone). Faster at a third of their health. A boss holds the next wave back until it is down or through (ten lives). Down, it leaves `drop:tape` (five lives back to the gate) and every ship a flush.
- **Shards**: everything brought down leaves some (a brute three, a boss 25), drifting to a stop, drawn to a ship within 1,000, gone after ten seconds. One picked up is a gold in the crew's one bank and one more on the crew's multiplier (to ×99); a kill pays its worth times it. The towers' kills leave shards too, so the gold is out on the roads.
- **Ships**: a ship hit by a bullet or flying into a shape is out for three seconds and comes back at the gate; the multiplier halves and the gate loses a life. Guns grow with the score (two at 20,000, three at 80,000). A flush clears every bullet on the field and hurts every shape within 2,400.
- **A crew** shares the bank, the multiplier and the gate. Two ships within `SIEGESTORM_TETHER_REACH` (2,200) are joined by a beam (a `tether` thing: `x`, `y` the middle, `r` half its length, `seat` and `level` the two seats) that takes a life off every shape it crosses each eight ticks (a `tether` event for each). A shape one pilot has shot that another brings down within three quarters of a second pays double (`crossfire`). Each pilot's ship is in the state's `pilots`.
- **A commander** (`commander`: 0 nobody, 1 the first seat, 2 the last; the Commander preset is the first; 0.1.68). With a crew of two or more, that seat has no ship (its pilot in the state has `command`, and is never on the field): it alone places, upgrades and sells towers, all for a fifth less, and sends the waves; any other seat's order to do those is `refused` (with the words "The commander builds"). Anyone may `mark` a hex: a `mark` thing (`seat`, `health` the time left) for four seconds, two a seat at once. The computer commander builds and upgrades more often than a pilot would, and marks the shape nearest the gate every two and a half seconds; computer pilots go for the shapes near someone else's mark. Alone, there is no commander and you do both.
- **Towers** (`SIEGESTORM_TOWERS`), each upgraded twice: Dart, Frost (slows what it hits), Mortar (hurts round where it lands) and Tesla (jumps from shape to shape). Each tower standing puts the next's price up by 4 (`siegestormBuildCost`); one sells for 70% of what was spent on it. A tower shoots the shape furthest along within its reach.

The computer pilot (0.1.68) goes out to the fight: it hunts the shape nearest to getting through (or the boss), circling it at a safe distance while it shoots, darts for shards when they are close and the air is clear, sweeps up what is left between waves, and waits by the road the next wave comes down. It steps out of a bullet's line, not just away from it.

The game is over when the gate's lives are gone. The view has a `gate` thing (`health` its lives out of the rules'), `tower:<kind>`s (`level`, `range`, the builder's `seat`), `shard`s (`ghost` as they fade), `ship`s, `shot`s and `bullet`s, and Tower of Ryan's `build` (hexes, the roads, the shop at today's prices, what stands, the next wave). Events: `wave`, `warning` (a boss wave), `warp`, `boss`, `boss-fire`, `shut`, `open`, `clang`, `boom`, `big-boom`, `boss-down`, `split`, `shard`, `shoot`, `gun`, `dart`, `frost`, `mortar`, `zap`, `breach`, `die`, `respawn`, `bomb`, `tether`, `crossfire`, `repair`, `built`, `upgraded`, `sold`, `sent`, `refused`, `cleared`, `mark`, `over`. Presets: Standard, Gentle, Full storm (four roads), Last gate (one life) and Commander.

## Adding one

1. Write `packages/games/src/<game>.ts` as an `ArcadeGame<Rules, State, Input>`, starting from `skyfire.ts`.
2. Add its id to `ArcadeGameId` in `arcade.ts`, add it to `ARCADE_GAMES` in `registry.ts`, and export it from `index.ts`.
3. Write `packages/games/test/<game>.test.ts` for its own rules. `test/arcade.test.ts` already flies every registered arcade game: computer pilots play every preset at every crew size, the same seed and inputs give the same state, a log replays to the same score, a stored game carries on exactly, every number is whole, an untouched game ends, and junk controls change nothing they should not.
