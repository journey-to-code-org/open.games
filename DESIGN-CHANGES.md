# Design changes: Tower of Ryan (`bulwark`)

The calls made where a request left room, and why, newest first. The screens and sounds are in
open.parlor (its own `DESIGN-CHANGES.md`, on the branch of the same name).

## No walls in Classic (0.1.67)

Asked for: "tower of ryan shows walls in modes where the enemies do nothing to make them useful".

- **Classic's waves never smash a tower or lay road**, and its roads split only round a hex, into two lanes of the same length. Measured over 300 seeds: every field had hexes a wall could go on, but on 248 of them no wall made the walk to the gate any longer; it just sent the waves down the other lane. On the rest the most it added was 8 hexes.
- **Call: walls are gone from Classic's shop altogether**, not shown locked, and a build order for one is refused ("Only in Siege and Wild, where the waves smash and dig"). Classic's road takes spikes only ("Only spikes go on the road"). The Original never had them.
- **Siege and Wild keep walls**: there brutes and bosses have to break them or go round, and grunts dig new road round them, so where a wall goes matters.
- A Classic game saved with walls standing keeps them: they still block, and can be sold.

## The ballista, named fields, a fairer boss in Wild, smarter bots (0.1.53, same branch)

Asked for: the follow-up list, "implement each of these besides shipping it".

- **Flyers got through Standard more than anything but bosses.**
  - The fix is a ballista: anti-air first, three times as hard on flyers, plain against the rest.
  - Call: a new tower in every mode but the Original rather than changing an old one. Classic's and Siege's recorded games still replay, since they never built one.
  - With it, the same bots' Standard games stop leaking flyers altogether.
- **Bosses ended runs all at once.**
  - In Wild, a boss through now costs lives by the health left in it (ten at full, two at the least), so wearing one down always counts.
  - Call: Wild only; Classic and Siege keep the flat ten, so their recordings replay.
- **The computer player:**
  - keeps a meteor's price back for a boss wave and calls it on a boss nearing the gate;
  - builds a ballista near the gate once flyers come;
  - walls the road where that sends the waves furthest round past its towers.

  Teammate and rival bots now play noticeably better (the same bots' Wild runs went from around wave 22 to 32–62). The bot is only an opponent or a partner, never a recorded game, so this changes no replay.
- **Named fields:** Long Valley (two long winding roads), Three Caves (three long ways in), The Short Cut (one way in runs nearly straight to the gate) and The Tangle (the most road of any). Each was picked by measuring thousands of seeds' layouts.
  - Call: the field only, by a fixed seed of its own; the waves still come from the game's seed, so a named field plays differently each time but always on the same roads.
  - Not with the daily run.

## Perfect streaks (Wild, 0.1.53, same branch)

Asked for: "run through this game again to make sure its incredibly fun and addictive". A playtest by simulation came first: bot games at three skills, every mode, measured.

**Findings**
- Runs end almost only at bosses. In Wild, 20 of 21 lost lives' worth of leaks were bosses, and deaths bunch at waves 11–12, 21–23 and 32–33. In Standard it's bosses and flyers.
- Between bosses almost nothing gets through. The waves in between had nothing at stake.

**The change:** a perfect streak, for something to protect on every wave. Each wave held with nothing through pays more than the last (4 gold a wave of the streak, up to ten, and points), and one leak loses it.
- Calls: Wild only, so Classic and Siege games recorded before still replay exactly; the parlor's run-long goals (feats, best wave) cover every mode without touching the rules.
- Bosses are left as the walls they are: they're the runs' big moments, and the meteor is the answer to them.
- With streaks the same bots' Wild runs go a little longer (median around wave 22, some past 50); the deaths still come at bosses.

## What the screens need for a better-looking game (0.1.53, branch `feat/bulwark-looks`)

Asked for (in open.parlor): a long list of visual improvements, among them damage numbers on big hits and a wave intro picturing what's coming. Two small things the screens couldn't work out for themselves:

- `hurt` on `snipe` and `meteor-hit` events (`ArcadeEvent.hurt`): how much the shot took off. Call: only these two, the ones worth a number on screen; finishing blows are already marked by the bounty's `+N`.
- `build.next.coming`: the next wave by kind, in the order they first come, with each kind's tone and the nemesis by name. Call: the `preview` string stays as it was, for anything that reads it.

No change to play: recorded games replay as before.

## Powers, stripes, wild bosses and contracts (0.1.52, same branch)

Asked for: "keep on iterating on more fun and challenging concepts".

- **Powers, in every mode but the Original.** Something to *do* mid-wave besides build. A meteor on a hex, and a blizzard over the field.
  - Calls: they cost gold that scales with the wave and have long cooldowns (35 and 50 seconds), so they're a save, not a strategy. The meteor lands after a short delay, so aiming it ahead of a crowd is the skill.
  - Classic gets them too: they are only ever used by a command, so recorded games replay unchanged.
- **Stripes (Wild): towers that bring things down earn up to three**, each 12% more damage. Call: Wild only, so Classic and Siege balance is untouched. It makes where you build early matter later, and selling a veteran costs something.
- **A boss at half strength goes wild (Wild)**: faster, and it calls five runners. The moment a boss looks beaten is the moment it gets dangerous.
- **Contracts (Wild)**: from wave 3, one wave in two comes with optional terms for a bounty: nothing through, build nothing, or clear it in 45 seconds. Calls: optional and never punished beyond losing the bounty; never on a boss wave; one at a time; it pays everyone, as the gold does.
- **Splitlings no longer inherit an elite's gift** (a fix: they were copied whole from their splitter).
- **The computer player uses powers** (a blizzard when a crowd nears the gate, a meteor on a crowd of seven or more), so they show up in crew games and replay tests.

## Structures you can find and use, and elites (0.1.52, branch `feat/bulwark-structures`)

Asked for: "i dont see how to use the wall and other structure types so that needs improved...keep making the game more fun and challenging".

### Why they couldn't be seen

- The parlor was still on games 0.1.49, so none of Wild was there at all. Its range is raised on its own branch.
- Even on 0.1.51, walls and bait were in Wild alone, and the game starts on Standard (Classic). Most players would never meet them.

### Calls

- **Structures in every mode but the Original**, not just Wild. The Original stays exactly the first game, as was asked before.
- **Classic gets walls and spikes on the road**, and only those. Classic's rule was that nothing goes on the road; a wall off the road does nothing, so it had to be the road or no walls in Classic. Towers that shoot still stay off it. The rule that no build may close the last way in now holds in Classic too.
- **Bait stays out of Classic**, where nothing smashes, so it would do nothing. It is listed there, locked, saying where to find it, rather than hidden: the point is that players know it exists.
- **The shop lists what isn't in the game, locked, with why** (`locked`), so a player in Classic sees bait and a player anywhere can see the whole set. The Original lists only its own five.
- **New structures**, each giving a decision rather than more of the same:
  - spikes (a trap on the road that blocks nothing: cheap damage where roads join, so where you put them matters);
  - a gold mine (pays every wave: spend now or invest; gremlins go for it);
  - a beacon (more damage to the six towers round it: rewards building in clusters, which pairs with the combos).
- **Hints say where each goes**, not only what it does ("Build it on the road…", "Build it away from the road…"), since where to put it was the part players couldn't work out.
- **Elites in Wild from wave 8**, for the challenge: four gifts that each beat a different easy answer (shields beat fast weak hits, armour beats darts and mortars, swift beats a single kill zone, regeneration beats chip damage). Worth twice the gold, so they're a chance as well as a threat. Call: Wild only, so Classic and Siege keep their difficulty; and no recorded Wild games are affected in practice, since Wild never reached the parlor before this.
- **Classic and Siege games recorded before still replay tick for tick** (the fixtures pass unchanged, and Classic's ways counter only moves when a wall goes up or comes down).
- **The computer player builds them too** once it has four towers: a mine early on, spikes where every wave passes, a beacon among three or more of its towers. So the crew bots show them off, and whole games with them are replayed in the tests.
- **Speed:** the hurt map road-layers plan by is now kept until the towers, weather or mutators change, since beacons and spikes made the bots' Siege games twice as slow to work out.

## Wild, ascension, the daily run, and playing together (0.1.51, branch `feat/bulwark-wild`)

Asked for: every idea from the list, in one pass. Saboteurs, healers, bridgers, gremlins, splitters; bait, walls, combos and Ryan; earthquake, fog, gold rush and Ryan's mum; mutators drafted after bosses; a nemesis; a daily seed with a shared leaderboard; ascension; sending creeps; shared-roads co-op; and a traitor.

### Where it all goes

- **Call: a new mode, Wild**, and not changes to Classic or Siege. Wild is Siege's rules plus everything new. Classic, Siege and the Original play exactly as they did: their recorded games replay tick for tick (the existing fixtures pass unchanged), and a test plays both with two seats and finds none of it. Nothing new draws a random number in a mode it isn't in, so their seeds deal the same games.
- **Ascension, the daily run and the ways of playing together are rules of their own** (`ascension`, `day`, `crew`) and work in Classic and Siege as well as Wild. At their defaults (0, no day, together) nothing changes. Rules saved before them read as those defaults.
- **New presets:** Wild; Shared roads, Rivals and Traitor (all three in Wild); and the daily run, which is made per day by `bulwarkDaily(day)` rather than listed.

### Creeps

- **Saboteur ("tunnels under a tower").** At the middle of a hex where any tower that shoots reaches (or would one hex further), it digs in and goes three hexes underground, following the road as laid, towers or no towers. It can't be hit, slowed or chained to while under. It comes up never on a tower (one hex more if it would), and can't dig again for four hexes. Call: underground means along the road, not across country, so it can't come up somewhere walkers can't reach.
- **Healer.** Every second, a twentieth of what it can take to everything on its hex and the six around it (flyers too far up to reach).
- **Bridger ("joins branches that never touched").** Built on the A\* road-layers: the same planner, but planks of at most two hexes, laid in 80 ticks rather than 240, and as a crew of its own (one bridger crew and one grunt crew at a time). Call: not limited to joining two different roads, because the planner already lays road only where it makes a cheaper way, and with roads that branch and merge that usually means a join.
- **Gremlin ("steals from your richest tower").** Goes by road to the nearest hex beside the tower with the most gold in it (bait counts 400 more). From there it takes `4 + wave` gold a second, five times or until there is none, then runs for the gate. Kill it and its pouch comes back with the bounty; let it through and the gold is gone. In Rivals it steals from the tower's owner.
- **Splitter.** Dies into two splitlings, each with 35% of what the splitter could take, fast, and worth little. A mortar shell that kills a crowd of splitters leaves twice the crowd ("the trap").
- **Call: they come in from the waves they are named for** (saboteurs from 6, healers 8, bridgers 9, gremlins 5, splitters 4) as a wave's main or side kind, like everything else.

### Towers, combos and Ryan

- **Bait.** 35 gold, lots of hit points, no attack. A smasher whose hex is within its lure (3, 4 or 5 hexes by level) walks to it, stands beside it and smashes it before anything else. Call: it lures smashers and gremlins, not road-layers. Road-layers don't smash, and luring them would only make roadworks wander.
- **Wall.** 15 gold, no attack: a cheap blocker for mazes. The rule that no build may close a way in already stops a wall from sealing one.
- **Combos**, from towers on hexes side by side:
  - Shatter (tesla + frost: the tesla does double to anything slowed);
  - Spotter (mortar + sniper: the mortar reaches a hex further);
  - Pack (a dart with two darts beside it reloads in ¾ the time).

  Call: a third combo, Pack, because two felt thin and darts are what people build most. Both towers of a pair show the combo's name, but only one of them gets better.
- **Ryan.** One per game, from the start, free. Picked in the shop like a tower, or with the `hero` command, he walks straight to any hex, over anything, at 9 units a tick (slower than nearly everything). Every 50 ticks he hits everything on his hex and the six around it for `30 + 8 × wave`, armour counting, but not flyers or anything underground. He can't be hurt. One time in three when he's sent somewhere, and every 15 seconds anyway, he grumbles. Call: his kills count for whoever sent him last.

### Weather, mutators and the nemesis

- **Weather** comes with a wave, decided when its clock starts so it shows in the preview. It never comes before wave 3 or with a boss, and is 30% likely otherwise.
  - **Earthquake:** every tower loses a fifth of what it can take (never down to nothing). Up to two bare hexes crack open into road, each between two road hexes at least four apart along the road, so the ground shifts and every way is worked out again. Call: cracks rather than moving a whole stretch of road. Moving road under towers and walkers could strand them; a crack can only add a way.
  - **Fog:** a hex off every shooting tower's reach, never below one, for the wave.
  - **Gold rush:** the wave twice as thick (its gaps halved), half again as fast, and three times the bounty. Call: half again as fast, not twice. Twice as fast as well as twice as thick ended games on the spot.
  - **Ryan's mum:** the wave is a few mums (2 + wave ÷ 6): speed 5, six times a grunt's toughness and more. Through the gate she costs no lives, but 200 points a wave off every seat. She never becomes the nemesis.
- **Mutators.** When a boss wave is held, three of the eight not yet taken are offered (`build.offer`). Anyone can pick, and the first pick counts. If the next boss is held with the offer still open, the first is taken. Call: the clock doesn't stop for the pick; nothing in this game waits for a player, and the offer stays open for ten waves. Changes to what towers can take (Glass cannons, Thick walls) apply to towers already standing, in proportion.
- **Nemesis.** The first creep through the gate in Wild (not a boss, a splitling or mum) is remembered, with a name from a list. It leads the next wave with `(2 + rank)` times the health and `(5 + rank)` times the bounty, its name over it, the boss bar when no boss is on, and a hat for every time it has got through. Through again, it gains a rank; killed, it's gone, and the next leak makes a new one. Call: one nemesis at a time.

### Ascension and the daily run

- **Ascension** 0–10, each level on top of those below:
  1. tougher waves (a tenth a level);
  2. 15% less gold;
  3. 9-second breathers;
  4. a quarter fewer lives;
  5. more weather (45%);
  6. no interest;
  7. an extra boss on boss waves;
  8. towers 10% dearer;
  9. creeps 10% faster;
  10. one life.

  Wave 30 clears a level (`cleared`, and an event).
- **Call: "each win unlocks" is kept by the screen, not the game.** The game can't know who played what before. The rules accept any level; the parlor remembers the highest level each person cleared and offers the next.
- **The daily run** is Wild with `day: "YYYY-MM-DD"`. The seed comes from the day (FNV-1a of the date's characters), not from what the table passes in, so everyone gets the same field and waves. The parlor's house leaderboards already rank runs by rules, and the rules include the day, so each day's runs are ranked together. Runs are verified by replay as ever. Call: the day is whatever the player's own calendar says. Two people either side of midnight can be playing different days.

### Playing together

- **The existing game had no rivals at all**: one bank, one set of lives, one gate shared by everyone, and "send" meant sending the next wave early. Sending creeps at a rival therefore needed rivals first, so `crew: "rivals"` exists: own gold, own lives, and each wave copied for every seat still in, coming down that seat's own way in (`seat % entries`). The roads still merge, so your towers lower down kill everyone's creeps, and the bounty goes to whoever shot. A `raid` spends `60 + 6 × wave` on six runners down someone else's way in. Out of lives, a seat is out and its towers crumble. The last one standing gets 5,000 and the game ends.
- **Shared roads** (`crew: "lanes"`): one bank and lives as ever, but each seat looks after a way in (`seat % entries`) and can build only on its side of the top half (the hexes nearest that way in's road above the middle row). The bottom half, where the roads meet, is everyone's. Call: with more seats than ways in, seats share a side.
- **Traitor** (`crew: "traitor"`, three or more seats): one seat, picked from the seed, is the traitor. Half its towers' shots do nothing (they still fire, so it looks like bad luck). It alone can `raid`, spending the shared gold on runners at the gate, and everyone is told only that "somebody" did. When the gate falls the banner names the traitor and gives it 10,000 points, so it tops the table. **Call, and a limit: the secret is kept by the screen, not the state.** An arcade view goes to every seat alike, and the parlor sends pages the whole state, so `build.secrets` carries every seat's words and the screen shows each seat only its own. Anyone reading the state can find out. Fine among friends; not a real secret.
- **The computer player** takes part in all of it:
  - it picks mutators by a fixed taste;
  - it sends Ryan to whatever is furthest along on foot;
  - it keeps to its own side in shared roads and spends its own gold in Rivals;
  - it raids the rival with most lives when it has gold to spare, and raids the gate now and then when it is the traitor.

  Call: it never builds bait or walls.

### What it costs, and what was checked

- **Cost:** about 20 µs a tick for Wild, 18 µs for the traitor, 41 µs for shared roads with two seats, and 107 µs for three-seat Rivals (three copies of every wave).
- **Smoke run:** the computer player through Wild, shared roads, rivals, traitor and Wild at ascension 6, 6 seeds each and up to 25 minutes of game, with every number in the state checked whole all the way. It reached waves 8–54.
- **Tests (`bulwark-wild.test.ts`, 29):** each creep, tower, combo, Ryan, each weather, the mutators, the nemesis, ascension, the daily run, and the three crews, on fields held quiet. Plus whole games of Wild, shared roads, Rivals and the traitor, played back from their commands to the same state with verified scores, and Classic and Siege played with none of it.

## Road-layers that plan by A* (0.1.50, branch `feat/bulwark-astar`)

Asked for: the road-laying enemies weren't bright, and should find the best way by A*.

- **What they did before.** A grunt (the only kind that lays road) looked out up to four hexes from where it stood, by plain breadth-first search, for bare ground that joined the road again by fewer hexes. It counted hexes, not time, so a road that took far longer to lay than to walk round still won. It took no notice of towers, so it would dig straight through a kill zone.
- **Now: A\* over time and danger.** A road-layer plans its whole way to the gate by A\*, over (hex, hexes of new road laid so far, at most `BULWARK_ROAD_REACH`). Every step is priced in ticks:
  - walking into a road hex costs the walk;
  - laying a bare hex costs `BULWARK_ROAD_TICKS` standing on the hex before it, then the walk onto it;
  - time spent where towers reach costs the hurt they would do in it, at `BULWARK_ROAD_DREAD` (20) ticks a point. A tower's hurt is its damage over its reload, at its level.

  The guess of what is left (hexes to the gate × the walk) never comes to more than the real price, so the way found is the cheapest one. Ties go to the first found, so it is deterministic.
- **It digs only when that comes cheaper** than the cheapest way along the road as it is, priced the same way. Otherwise it still goes by A\*, along the road, round towers where that is worth it.
- **Call: laying counted at a quarter** (`BULWARK_ROAD_SHARE` = 4). Priced at its full 240 ticks (as long as walking about six hexes), no grunt on an empty field ever found a shortcut worth digging on twelve seeds. A road is laid for the whole wave behind, so its time is shared. The hurt the layer takes standing there counts in full, because that part is its own.
- **Call: it follows its plan all the way to the gate**, not just to the last hex it lays. Stopping there and falling back on the shortest-by-hexes map sent some grunts back a hex, because the two disagreed. It plans again at a hex's middle whenever the ground has changed (a tower built, sold or knocked down, road laid), but never part way through laying a hex.
- **Call: never back the way it came.** A plan may not start with the hex the walker just left. Unchecked, A\* sent a grunt walking back up the field to dig near a way in. That was cheapest by the numbers, but it looked absurd, and it broke the rule that no walker goes back and forth over unchanged ground.
- **Roadworks:**
  - Still one crew at a time across the field; a crew is a road-layer with ground left to lay. Its ground is kept from the others' plans.
  - `build.works`, the `roadworks` event and the computer player's dart on the roadworks all use the first hex of the plan still to be laid, which may now be a few hexes ahead of the layer.
- **What it changes.** Over 20 Siege games played by the computer player:
  - roadworks started: 458 before, 181 now;
  - hexes laid: 45 before, 55 now;
  - waves held: 12–22 before, 12–23 now.

  Far fewer works are now started and abandoned under a dart. Planning costs about 15 µs a tick.
- **Replays.** Siege games recorded on 0.1.49 play differently on 0.1.50, so the Siege replay fixture was recorded again. Classic and Original are untouched: both their recordings replay unchanged. A Siege score saved on 0.1.49 no longer verifies on this code, as with every change to Siege's rules.
- **Tests:**
  - the planner finds a way to the gate one hex at a time;
  - it digs only where that is quicker at the shared price, then lays exactly the ground it planned and walks every hex of the plan;
  - with darts beside the road, the way it picks never costs more than the shortest road, and on some seeds it takes less fire;
  - the existing rule holds that a walker never goes back and forth over unchanged ground.

## Hexes, more ways in, and roads that branch (0.1.49, branch `feat/bulwark-hex`)

### The Original mode

- **`mode: "original"`** (preset "Original") plays Tower of Ryan as it was before Siege and hexes, in games 0.1.47: 12 × 16 squares, one road, towers beside it, nothing touching them.
- **It is the old code, not a copy of how it worked.** `bulwark-original.ts` is 0.1.47's `bulwark.ts` with only its exported names changed. `bulwark.ts` hands an Original game's `newGame`, `step`, `view`, `bot` and `summary` to it. Writing the old rules again on top of the new code would have drifted; this can't.
- **Proven the same**: two games recorded on 0.1.47's code that night (the computer player's commands, and how each ended) play out in the Original exactly as they did then: tick, wave, gold, lives, kills, every seat's score and the random source's state (`bulwark-original.test.ts`). Scores are checked by replay too.
- **Commands** keep room for the Original's 12th column: the game's `input` allows columns 0–11 and rows 0–16, and each grid takes its own from that.
- **The screens** draw it with the square fallback they already had, with its own dirt road and its circular reach, as before. The new tower and creep pictures are shared by every mode.

### The grid

- **Pointy-topped hexes, "odd-r" offset rows** (`BULWARK_HEX`): 17 rows of 11, every odd row set half a hex right. Pointy-top fits a tall 6000 × 8000 field better than flat-top: rows stack 450 apart, so 17 rows fill the height with a margin, and 11 hexes 520 across (with the half-hex shift) fill the width to within 20 units.
- **Every middle is a whole number**: x = 270 + 520·col (+ 260 on an odd row), y = 400 + 450·row. A true hex of radius 300 is 519.6 across. Rounding to 520 keeps the state's numbers whole (the arcade rule), and neighbours' middles stay 520 ± 1 apart in every direction.
- **Cells keep their numbering** (row × 11 + col), and commands still send `col`, `row`, so the input and its `n` de-duplication are unchanged.
- **Distance** is counted in hexes through axial co-ordinates (q = col − (row − (row & 1)) / 2, r = row): `(|dq| + |dr| + |dq + dr|) / 2`. `hexNeighbours` gives the six around a cell, and `hexAt(x, y)` the cell a point is in, worked out in whole numbers.
- `BULWARK_GRID` is kept as a deprecated alias (cols 11, rows 17, cell 520) so code written for squares still compiles.

### Roads

- **Two or three ways in** on the top row (even odds), one gate on the bottom row near the middle.
- **They wind the hex way.** A first version kept the square map's down-and-across roads, which on hexes came out as long straight runs. Now a road is made of legs in the four directions that never go back up:
  - down-left and down-right on the slant, two or three hexes each;
  - across, two to four hexes.
  Every leg turns 60° or 120° from the last; never straight back. A road heads for one side, using the slant and across that way, and turns back on reaching it: switchbacks.
- **A road never touches itself** except at a bend. Three hexes meet at every corner, so a turn always touches the hex before it; anything further back would be a short cut. That keeps ground to build on between its turns. Boxed in, it steps straight down, which is always new ground.
- **Each way in has its own band of columns across the top half** (two: columns 0–4 and 6–10; three: 0–2, 4–6, 8–10). Bands are a column apart, so neighbouring roads never touch there, and each way in is its own pathway at the top (tested).
- **Below a merging row** (6–8, by seed) the first road winds across the whole width and slants in to the gate. Each other road winds on until it meets a road already laid: a junction.
- **Splits**: now and then (12% a leg, room allowing), from an even row with a column of room either side, a road splits round one hex into two lanes of exactly four steps and meets itself again. About a third of maps have one.
- **Checked over 500 seeds**: every way in reaches the gate, roads are unbroken, no cell is laid twice, and there are always over 100 hexes to build on. The shortest way from a way in to the gate is 16–25 hexes (median 21).

### The computer player

- It weighs each road hex by **how many ways in send their waves over it**, so towers go where roads have joined and every wave passes. Before this, on maps with three long separate roads, it spread its first towers over roads only one way in used, and lost by wave 6 on one seed.
- In Siege it keeps a **dart's worth of gold in reserve** for road being laid. Where two roads pass close, a grunt's shortcut on wave 1 could otherwise not be answered; on one seed that lost the game by wave 4.

### Movement, the same in both modes now

- **Every walker steps hex to hex by the distance map**, always to a hex strictly nearer the gate. This used to be Siege only; Classic walkers followed `d` along a single road. With branches and junctions there is no one road to follow, so Classic uses the same rule. In Classic nothing can block a road, so the map never changes.
- **Between equally near hexes** (the two lanes of a split), the choice is a hash of the creep's id and the hex it is on. That is deterministic, and spreads a wave over both lanes.
- **Waves come in by each way in in turn** (`spawned` counts). Flyers fly straight from over their own way in to under the gate.
- **Steps are exact.** A walker keeps where it set off from, the hex it is walking to, and how far along the 520-unit step it is. Its position is interpolated in whole numbers.

### Combat in hexes

- **Reach** is the hex distance from the tower's hex to the hex the creep is in. Ranges were converted from field units (old ÷ 520, rounded), then trimmed. Measuring to the creep's hex adds up to half a hex, and the first conversion made Classic far too easy: the computer player held past wave 50 on several seeds. Now: Dart 2/3/3, Mortar 3/3/4, Frost 2/2/3, Tesla 2/2/3, Sniper 6/6/7. With the winding roads and the computer player's changes, over 20 seeds it reaches waves 16–42 in Classic (13–39 on squares) and 12–22 in Siege (13–24 before).
- **Mortar splash** (`extra`): everything within 1 hex of the hex the shell lands on.
- **Tesla**: jumps to the nearest creep not yet struck within **2 hexes** (`TESLA_HOP`); fewest hexes first, then nearest, then lowest id.
- **Frost**: everything in reach, by hex.
- **Siege smash reach** (`SMASH_REACH`): towers on the 6 hexes around the smasher's own.
- Events now carry `level` (a tower's level) for the screen's sounds.

### Building

- **Classic**: never on any road hex, any way in, or the gate (always the rule; now over every road). Every way in has a route by construction (tested over 500 seeds).
- **Siege**: on a road hex only if **every** way in, and every walker that can't smash, keeps a way to the gate. A hex on one way in's own road is refused even though the other ways in are still open (tested over 40 seeds). Roadworks and smashers' maps are the same as before, over six neighbours.
- **The computer player** scores hexes by road hexes within reach, counted in hexes. Its limits (`BULWARK_BOT_UPGRADE_AT` 36, `BULWARK_BOT_MAX_TOWERS` 90) are unchanged.

### What this changes for existing games

- **Every map is new**, Classic included: the same seed lays different roads. A saved run is never played back after it is scored (the parlor verifies a run once, when it is sent), so nothing stored breaks. But best scores on the square map and the hex map now sit on the same board for the same rules.
- The replay fixture was recorded again on this code (Standard, two-seat Grim, Siege), and is now a lock on this behaviour.
- The shared arcade test that a log doesn't earn its score on another seed now uses seed 26. Tower of Ryan's log tied exactly on 22 (seat scores all different), and Chip Stack's tied on 23 and 24. A tie is a real tie, not a fault, so the test needs a seed where none tie.

### Not verified

- Balance beyond the computer player's numbers above.
- The 3-D board (three.js isn't installed here).

## Siege mode and more towers (0.1.48)

### What was there

- **Enemies** (`CREEPS` in `bulwark.ts`): grunt, runner, swarm, brute, flyer, boss.
- **Structures**: five towers (Dart, Mortar, Frost, Tesla, Sniper), three levels each. No other structures.
- **Pathing**: none to speak of. The road is laid once from the seed; a walker is a distance `d` along it, and a flyer a distance along the straight line from the road's start to its end. Towers stood beside the road and nothing could touch them.
- **Waves**: `composeWave`, `startWave`, `spawn`, on a clock in `step`.
- **Sounds**: the engine has none. It sends events (`built`, `shot`, `pop`, `leak`, `wave`…) and open.parlor's `arcade/screen.ts` plays a synthesised blip for each.

### The mode

- **Name: Siege.** `rules.mode` is `"classic"` or `"siege"`. Classic is the default, every existing preset is Classic, and rules saved before modes existed normalise to Classic.
- Picked two ways wherever a game is set up: a **Siege preset** (Standard's numbers with 300 gold, since the waves are harder) and a **Mode** choice among the rule fields, so any preset can be played as Siege.
- **Classic is untouched.** Every Siege rule is behind `siege(s)`. A test replays two Classic games recorded on the code before this change (the computer player's commands, logged) and checks they end tick for tick the same: wave, bank, lives, kills, leaks, scores, the random source's position.

### Enemies that damage structures

- **The flag is data**: `smash` on each kind in `CREEPS` (exported as `BULWARK_CREEPS`), the damage of one blow on wave 1, 0 for never. It grows 6% a wave like everything else. **Brutes (12) and bosses (60)** have it, the heavy melee kinds.
- **Towers have hit points** in every mode (`hp` and `maxHp`, set by `hp` on each tower level: Dart 150/240/380, Mortar 260/400/620, Frost 180/290/450, Tesla 200/330/500, Sniper 160/260/400). Upgrading raises the most it can take and keeps the damage it has taken. Only Siege ever hurts one.
- **How a smasher picks a target**:
  1. **In its way**: if the tower on the next square of its route is quicker to knock down than to go round, it stops and smashes it.
  2. **In reach as it passes**: otherwise it strikes the nearest tower straight beside it (within 560 units of the tower's middle: the four squares around, not the corners), without stopping.
  One blow every 90 ticks (1.5 s).
- **A tower knocked down** is removed from `towers` (so from the view's `things` and `build.built`), the ground is marked changed so routes are worked out again, a `tower-down` event is sent, and **nothing is refunded**. A hurt tower **sells** for its usual 70% times the share of hit points left. Towers hold no sounds or timers of their own, so there is nothing else to clean up; the screen draws only what the view lists.

### Road-building enemies and short cuts

The suggested reading was used.

- **Who lays road: grunts** (`roadworks: true` in `CREEPS`). Every other kind only walks.
- **When**: at the middle of each square of road, a grunt looks for up to `BULWARK_ROAD_REACH` (4) squares of bare ground (no tower, not someone else's roadworks) leading from where it stands to an open road square. It counts only if new road plus the rest of the way is **strictly fewer squares** than the way it has. Best is the shortest, then the least to lay, then the first found. "Rejoining its route" was read as rejoining any road, since the road it would rejoin is its route from there.
- **How long**: `BULWARK_ROAD_TICKS` (240 ticks, 4 s) a square, standing still while it works, then it walks onto it. If it dies or a tower is put on the next square, the work stops; squares already laid stay.
- **One crew at a time** (`BULWARK_ROAD_CREWS = 1`) across the field. With every grunt laying road at once, the first test games ended by wave 3 to 7, because a two-square cut skips a whole 10-square run of winding road and every tower beside it.
- **Laid road** is ordinary road: anything walks it, it is drawn (`build.laid`, and `build.works` for the square being laid), and **the player may build on it** under the same rule as the first road. A tower on the square being laid stops the roadworks, and that is the computer player's answer to them too.

#### Routes

- In Siege a walker has a position and the square it is walking to, not a distance along the road. Flyers are as they were.
- The routes are **shared maps** kept beside the state (a `WeakMap`, never in it), worked out again only when `ways` changes: a tower built, upgraded, sold or knocked down, or a square of road laid. They are never worked out per enemy per tick. The maps are:
  - `walk`: squares to the gate, with a tower blocking its square.
  - one `smash` map per smashing kind: ticks to the gate, where a tower costs the ticks that kind takes to knock it down (hit points at the time the map was made). Smashers go through a tower only when that is quicker.
  - `goal`: squares to the gate ignoring towers. It is used only to rank "furthest along" for tower targeting.
- **Guards**:
  - *Stuck / impossible map*: a tower may not go where it would leave the road's way in, or any walker that can't smash, without a way to the gate ("That would close the way"), or on a square somebody is on or walking into ("Something is in the way"). Laying road and losing towers only ever open ways. So the gate is always reachable and every game can end.
  - *Flipping back and forth*: a walker only steps to a square strictly nearer the gate by its own map. It can turn back only when the ground has changed (tested).
  - *Walking through what it can't*: a walker steps only onto road. A non-smasher never steps onto a tower. A smasher steps onto a tower's square only once the tower is down (tested over long games with a player trying to wall the road).

### How many towers (part 4)

**There was no numeric limit on how many towers a player can build.** Not in total, not per kind, not per player, not in the engine, the server or the screen. What bounds it is room: every square that isn't road (Classic, 12 × 16 grid). The only numbers were the computer player's own. All of them are now named constants:

| Constant | Old | New | Modes |
| --- | --- | --- | --- |
| `BULWARK_BOT_UPGRADE_AT`: the computer player turns from building to upgrading at this many towers | 26 | 36 | both |
| `BULWARK_BOT_MAX_TOWERS`: the computer player never builds more than this | 60 | 90 | both |
| `BULWARK_BUILD_ON_ROAD`: may a tower stand on a road square | no | **Siege: yes** (with a way down left); Classic: no | split by mode |

The player's room was **not raised in Classic**. The only way would be a bigger grid or a shorter road, and either changes every Classic map, and so how Classic's enemies walk, which this change must not touch. In Siege the road is open to building too. On a single road every square is the only way down, so that adds no room by itself. It does where the waves' road makes a way round. Raising the player's limit for real would need a bigger field. That is a design question for Mikey, not something to guess.

### Also

- The computer player in Siege covers laid road as well as the first road, and puts a dart where road is being laid.
- `ArcadeBuild` gained optional `laid`, `works`, and `health` on a built tower. `ArcadeThing.health` is set on a hurt tower. Both appear only when there is something to say, so Classic's views are as they were.
- `@journey-to-code/games` 0.1.47 → 0.1.48.

### Not verified

- **Balance.** Over 11 seeds the computer player lasted to waves 13 to 24 in Siege against 13 to 39 in Classic. The numbers (blow strength, hit points, laying time, one crew) were tuned only against that bot, not against people.
- Whether the routes *look* right on screen, and the sounds (open.parlor).
- The tests were run with Bun standing in for Vitest (no network here for `npm install`): 2,071 pass. Two unrelated ones, board games' resign/draw and riichi mahjong, ran past Bun's 5 s default timeout and pass with a longer one. The packages were built and type-checked with `tsc` 7, not the repo's TypeScript 5.

## Tower of Ryan: take back what you just built (0.1.53)

Asked for (in the parlor): "undo the last placement: let the last tower or wall come back for a full refund, but only before the next wave starts". The game decides it, so a run with it still plays back the same and the server's check agrees.

- A new command, `undo`: the last thing this seat built comes back for everything put into it (upgrades too). It's added at the end of the commands, so every run recorded before plays back as it did; no recorded run gives it.
- Only while it's free: no wave has started since it was built, it hasn't hit anything (a tower that has fired is the shop's to buy back at the sell price, as before), and it's whole. A wall, bait, a beacon or a gold mine changes a wave without hitting anything, so one of those comes back only with nothing on the field. Once only: there's nothing more to take back after.
- The view says, for each seat, what it could take back now (`build.undo`), so the screen shows the button only when it would work. The help line names Z for it and F for playing faster (the parlor's keys).

## Shapestorm (0.1.54)

Asked for: "replicate geometry wars using some of the shit storm engine ... focus on making it somehow multiplayer friendly", named Shapestorm. This is the first step of four (solo arena, then co-op at live tables, then Overflow versus, then the neon look): the game itself, with one to four ships sharing one arena.

- **Its own game, not a copy.** The genre (a twin-stick shooter in an arena) is open to anyone; the name, the shapes' names and the look are its own.
- **Built like Shitstorm.** The same arcade contract, whole numbers throughout, aim turned into a direction by the physics core's exact `direction` (never `Math.sin`), so logs replay, scores are checked by the server, and runs can be raced and watched like every arcade game's.
- **The input:** a move (`dx`, `dy`), an aim (an angle, or none) and a bomb. Aiming is firing, as in the genre: there's no fire button to hold, which suits two thumbs on a phone.
- **Five shapes to start** (and the spinner a splitter breaks into): drifter, chaser, dodger, splitter, well. The well is the one that matters most for play with others later: it pulls ships, shapes and shards, so it's a shared problem.
- **Shards and the multiplier** (rather than a multiplier by kill count): what you bring down leaves a shard you have to fly to. That's what will make co-op work later (whoever collects, and the team multiplier in step 2), and it keeps you moving.
- **Losing a ship** halves the multiplier rather than resetting it, and clears only the shapes near where it went down, not the whole arena: with others in the same arena, a clear of everything would be a gift to them.
- **Extras.** A fixed step (an extra ship every 75,000) handed out a ship nearly every minute, because the multiplier makes scores climb fast, so each extra is further off than the last: ships at 100,000, then two and a half times the last; bombs at 150,000, then three times the last.
- **How hard.** A level every 30 seconds, and something coming from the first second: four to six shapes every two or three seconds at the start, more and sooner every level. Computer pilots, which see everything, last about four minutes on Standard and two or three on One life; people will last less.

### Shapestorm step 2: flying together

- **One multiplier for the crew.** Whoever picks up a shard raises it for everyone, and anyone losing a ship halves it for everyone: you're paid for staying together and covering each other, not for racing each other to the shards. It's a rule (`together`, on in every preset) so a group that would rather compete can turn it off.
- **Rescues instead of sitting out.** A pilot out of ships leaves a wreck; a crewmate who stays beside it for two and a half seconds brings them back with one ship. Staying still beside a wreck in a swarm is the risk that makes it mean something. The game only ends when nobody is flying.
- Computer crewmates go to a wreck when there's one.

### Shapestorm step 3: Overflow

- **An arena each, side by side,** rather than one shared arena: nobody has to share a camera, so it works at any number, on one screen or at a table of phones, and there's no getting in each other's way.
- **What you bring down overflows into everyone else's arena:** every dozen sends a pack of invaders (bigger as the levels go up) to every rival still flying, from the corner furthest from them. A well counts five, so taking one down is worth the risk.
- **Last one flying wins,** and the game ends there: playing on alone after winning would only pad a score that isn't what's being played for. The order is by who lasted longest; the score breaks a tie. A bomb only clears your own arena.
- One run of rules: the Overflow preset (three ships, two bombs, extras on). Any preset can be made Overflow with the toggle.

### Shapestorm: computer pilots fetch the shards (0.1.55)

Asked for: "improve the ai so that it moves to gather experience nodes more frequently". A computer pilot only picked up the shards that drifted into its pull, about three in four. Now it picks one to go for, anywhere in its arena: the nearest, with others round it, about to fade, and with no shape sitting beside it; it heads there harder the better the pilot, and eases off when a shape is about to land on it. Over twelve runs of Standard it now collects about seven in eight (87–88%, from 71–74%), its multiplier climbs faster, and it lasts as long as before (four to five minutes). Going any greedier cost the best pilots a third of their life.

### Shapestorm: more to play (0.1.56)

The next phase of the list: more shapes, bosses, and power-ups. Each is meant to change how you move, not just how much there is to shoot.

- **Snake** (from level 3): only its head can be hurt, and its tail soaks shots up, so you have to get its head in your sights while keeping clear of the rest. It turns towards you a little at a time and weaves.
- **Layer** (from level 4): leaves mines across the arena as it drifts, so the ground you have to fly over shrinks. Mines leave no shard, or a layer would be a shard farm.
- **Guard** (from level 5): its shield stops shots from the front and it turns slowly to face you: you have to fly round it.
- **Bosses every fifth level:** the arena to itself (what it calls in aside); a shell closed four seconds and open three; rings of bolts; tougher each time and for a crew (half again for each pilot in its arena). A bomb only knocks it. A shower of thirty shards when it goes. They give a run peaks instead of a steady climb.
- **Power-ups,** rare (every 22–40 seconds) and short (ten seconds): rapid fire, wide spread, bouncing shots, and a shield that shapes break against for their points. In Overflow everyone gets the same chance at once.
- **Turning is exact:** a snake's and a guard's turning needs which way the ship is; that's worked out from the physics core's exact directions (the best of every ten degrees, then every degree), not `Math.atan2`, so the game still plays the same everywhere.
- Computer pilots aim at what can be hurt (not bolts, and a closed boss only when there's nothing else), keep clear of tails, and detour for power-ups. They still last about four minutes on Standard, now usually beating the first boss.

### Shapestorm: Pacifism and the daily run (0.1.57)

Asked for: "keep it going, all of the iterations". The next on the list after shapes, bosses and power-ups were more ways to play and a reason to come back each day.

- **Pacifism**: no guns, no bombs, one ship. Gates drift about; flying through a gate's beam blows up everything within 1,500 of it, for their points and shards, and its posts kill. Decided: chasers only (drifters early), coming along the wall furthest from you so there's always room to reach a gate; shapes at four fifths of their pace, since a ship that can't shoot needs the speed to herd them; no bosses or power-ups, which are built round shooting. It works with a crew and in Overflow too (taking shapes with gates sends invaders as shooting does).
- **The computer pilot in Pacifism** heads for the gate with most round it and comes at it square on, and looks half a second ahead over sixteen ways to fly rather than pushing away from every shape (which herded it into corners). Over six runs at skill 0.8 it lasts 50–200 s and gets 10–60 gates.
- **The daily run**: Standard, with the random numbers taken from the day (`shapestormDaily`), like Tower of Ryan's; the parlor keeps the streak and the best.

### Shapestorm: ships to choose, and computer pilots that steer and bomb (0.1.58)

Asked for: "more ship types to choose from, and the ai to use bombs better and more fluidly steer instead of instant turning".

- **Four ships** (`SHAPESTORM_SHIPS`), chosen per seat in the rules (`ships`): Arrow (as before), Dart (quick, small, long quick shots, a little slower to fire), Hammer (slower and bigger, shots take two off, a bomb more) and Comet (pulls shards in from much further, short-range guns). Decided: the choice lives in the rules, one a seat, so a replay and a score check fly the same ships; rules with every ship an Arrow carry no `ships` at all, so every earlier run and preset is unchanged. Over six runs each at skill 0.8 the bots last 240–276 s whichever they fly (Arrow 269, Dart 276, Hammer 240, Comet 247), the Hammer's worth coming against guards and bosses.
- **Steering**: a computer pilot now turns from the way it was flying by at most 9° to 16° a tick (by skill; 40° when something is about to hit), easing off the stick through a tight turn, so it flies in curves instead of snapping. Its guns swing round at 18° to 45° a tick rather than jumping between targets. The look-ahead over sixteen headings that Pacifism used now steers in every mode. Measured over two minutes of three runs: turns over 45° in a tick went from 1,605 to 0 (Standard) and 5,066 to 2 (Pacifism).
- **Bombs**: before, a bot bombed only with a shape already on top of it, and a third of its lost ships went with bombs unused. Now it bombs when every heading runs into something over the next half second (keeping one back longer the better it is, freer with three or more), or when it's swamped where it wants to go. Over six runs: ships lost with a bomb in hand 16 → 0, and bots last 269 s on average, from 226.

### Shapestorm: choosing a ship with the controls (0.1.59)

Asked for: each person at a live table flying the ship they chose, and the daily run on one board. The host's rules decide a live table's ships, and a daily run's rules have to be the same for everyone to share a board. So a pilot can now also change ship with `ship` in their controls during the opening banner (`SHAPESTORM_SHIP_PICK_TICKS`, two seconds), its spare bomb going or coming with it, said as a `ship` event. The controls go through the same log as everything else, so a live table, a replay and a score check all fly the same ships. Decided: only at the start, so nobody swaps to a Comet when the shards come.

### Shapestorm: three bosses (0.1.60)

Asked for: more boss types. The bosses now come in turn: the Shell (as before), the Hydra and the Lance, then round again, each asking for something different.

- **The Hydra** is always open but breaks into three, and each of those into two, every piece quicker than the last and chasing you, so the fight gets busier as it goes. Only the last piece down brings the shower of shards; the pieces leave a few each.
- **The Lance** keeps to the middle and aims a beam at you for a second and a half (shown, harmless), then sweeps it round for three seconds, the other way each time: you have to read the warning and get round behind it.
- **Tougher bosses all round**: 100 hit points for the first, 50 more each after (was 60 and 30). With the guns a player has by level 5, the first boss went down in five or six seconds; now bots take 7 to 16 seconds. Computer pilots see the beam coming (it's in their look-ahead, where it will be as it turns) and hardly lose a ship to it; a ship that sits still is taken every time.

### Wizard Pinball (0.1.61)

Asked for: "a pinball wizard game". Built as an original wizard-themed table, **Wizard Pinball** (not named after the song).

- **One table, laid out as real ones are**: an arch over the top with three rollover lanes, three pop bumpers, an orbit up each side whose foot turns the ball back into the middle, the six WIZARD drop targets on the side walls, the cauldron (a kick-out hole) in the middle, slingshots, inlanes and outlanes, and two flippers over a drain a ball's width wide. The plunger lane is on the right with a one-way gate at its top.
- **Its own physics, not the physics package's**: that package plays a whole shot through (pool, golf), and pinball needs flippers moving every tick. It's Air Hockey's way: whole numbers in sixteenths, eight parts a tick, angles through `direction`. Gravity was tuned to a real table's tilt (about a ninth of a metre a second a second at this scale; the first try, about half that, had the ball floating flat across).
- **Turns, a ball each, up to four**: what a real machine does, and the only way pinball is played by more than one. Decided: everyone shares the table as it stands (targets down stay down for the next player), which is simpler than keeping a table for each player and changes little.
- **Shaped by watching the computer player**: every ball first went straight down the middle (the flipper tips were too far apart), then down the side walls into the outlanes, and then, with a kink in the wall to turn wall-huggers onto the outlane post, nowhere at all (the kink closed the outlanes). Where it ended: both outlanes drain about as often as each other, the middle rarely. The cauldron at first kicked straight into the left outlane, and now kicks toward the left flipper.
- **The computer player tries its flips out** on a copy of the table, ten ticks ahead. Guessing from where the ball was, it drained 40% of balls down the middle; trying it out, almost none. A middling bot keeps a ball up a minute or more: steadier than people, so the Fast preset is there for anyone who finds Standard easy.
- **The arcade contract**: an idle game must end, so a ball left on the plunger ten seconds is launched by the machine; and the seed must matter, so the pop bumpers' kick and the cauldron's kick-out vary a little by it, as real ones do.

### Iceberg Ahead! (0.1.62): the pinball table again, with ramps, as the Titanic

Asked for, after seeing Wizard Pinball: a tilted 3-D table, ramps, a spinner and more shots, and the theme of Sink the Titanic (a game a friend loves, where you're the icebergs), with the Titanic by name. Wizard Pinball never went out to the parlor, so the same game (`pinball`) is now this table.

- **Two ramps** the ball rides up and over the table, crossing over each other at the top (the right one higher), each coming down on the other flipper's inlane, as real ramps come down onto a habitrail. Decided: a ball on a ramp leaves the playfield's physics and rides the ramp's path, a step a tick, rather than being bounced along a ramp's walls. That's how a real ramp behaves (the ball can't come off a habitrail) and it keeps a ramp's height out of the playfield's sums. A slow ball meets the back of the mouth and rolls out again, as a weak shot does.
- **A spinner** up the left orbit, paying for every turn; **ICEBERG** on seven drop targets (I-C-E on the left, B-E-R-G on the right); **S-O-S** for the top lanes; the cauldron is now **the breach** in the ship's hull.
- **Sink the Titanic!**, the multiball, has a jackpot up each ramp and, both taken, a super jackpot at the breach, the usual shape of a pinball multiball. **The water meter**: everything lets water into the ship (a ramp most, then the breach); full, and she goes down, for a big award and, the first time in a game, an extra ball. That gives a goal across balls that a good ball doesn't throw away.
- The pop bumpers moved up and in, to make room for the ramps' mouths.


### Draw & Guess: hints, "so close!", reactions, a gallery, more pens (0.1.63)

Asked for: record the drawings, and make it look better and more fun. Choices made: a playback after each drawing and a gallery at the end (the playback is the parlor's, drawn from the strokes); hints over time, near misses, reactions and better drawing tools.

- **Hints.** The word's letters come out in the tiles, in an order the table shuffles when the word is chosen: one for a word of three letters or fewer, two up to six, three after that, never more. With a clock they're spaced evenly through it; the engine asks the table for a `hint` move when the next is due (`deadline`), the same way it asks for the end. With no clock, one comes for every six wrong guesses.
- **So close!** A wrong guess that is the word with or without an s or es, or (for a word of four letters or more) one letter off, isn't shown to the table: it's told to whoever made it (`whisper` on the view, a field of its own for one seat) and shown to the artist, so it gives nothing away to the others.
- **Reactions.** Anyone but the artist can throw 😂 👏 🤯 🤔 😍 🔥 while it's drawn; once it's shown, the artist too. The last 24 are on the canvas, each with an id that goes up so a table can tell a new one.
- **The gallery.** Every finished drawing is kept, with who drew it, who guessed it (in order) and a count of each reaction, and handed over as `gallery` once the game is over.
- **Pens.** Seven more colours and the rubber, on the end of `CANVAS_COLORS` so old drawings keep theirs; a fourth, bigger width; and a stroke may be a `fill`, one point, the paint tipped in there. The rubber (`CANVAS_ERASER`, the last pen) rubs out back to the paper. White stays a paint: it was the old way to rub out, and a drawing made with it is drawn as it was. `readStroke` checks a stroke for any drawing game (Pass the Picture uses it too, so it has the new pens).
- **How long a stroke took** (`ms`, up to a minute) is kept with it, so a playback goes at the speed it was drawn. Anything that isn't a sensible number is dropped, not refused: it only paces a playback.
- **Reactions are capped**: twenty from one seat at one drawing, counted on the drawing (the engine has no clock to count on), so nobody can flood the table. The buttons go once a seat has thrown its twenty.
- **Pens.** Seven more colours, on the end of `CANVAS_COLORS` so old drawings keep theirs; a fourth, bigger width; white is named `CANVAS_ERASER` (it rubs out); and a stroke may be a `fill`, one point, the paint tipped in there. `readStroke` checks a stroke for any drawing game (Pass the Picture uses it too, so it has the new pens).

### Moments, and the computer players' talk at any game (0.1.64)

Asked for: make the games more fun, by shared features across every table, table sports and board & dice games first.

- **Moments.** Every table sport and board or dice game (26 of them) marks what's worth making something of, as a `Moment` on its view: a few words for a banner, whose it is, a size (1 nice, 2 big, 3 one to remember) and a mood (good, or bad for a groan). A strike, a double, a turkey; a hole in one, an eagle, a birdie, the water; the 8 or the 9 down, two in one shot, a scratch; the queen covered, a board cleared; a hanger; a 20; a touchdown and a field goal; checkmate, the queen taken, a promotion, check; a double jump, king me; corners and big flips; four (or three) in a row; stones captured; a ship sunk (only where the rules say it aloud: otherwise only a hit); a Yacht and a straight; a hit and a gammon; snake eyes and big banks at Pig; hot dice and busts; a full cargo; shutting the box; a bluff caught; a big capture at Mancala; domino!; sent back to the yard; a long run of hops; up a long ladder, down a long snake. Played through by computer players, the very common ones were taken out (a single puck knocked off, an extra turn at Mancala, a single hit at Combat) so a banner still means something.
- A taken-back move (Backgammon's undo) doesn't take back its moment: the table has already made something of it.
- **Talk about a moment.** The personas had lines only for Spades and the end of a kit game. Each voice now has lines for a moment at any game, in the games' own talk (`talk.ts`, beside `kitGreet` and `reactToKit`; at first they went in `@journey-to-code/rules`, which can't be published from the release yet, so they moved, and rules stays at 0.1.0): someone else's good one (cheered) or bad one (ribbed), their own (crowed over, groaned at). `reactToMoment` has the bot whose moment it is speak, and one other; the bigger the moment the likelier, and a small one mostly passes without a word.
- A card game's "bots play whole games" test has as long as a board game's (a minute): Riichi's four deep computer players over three seeds ran past the default five seconds on a slow machine.

### Draw & Guess: the computer players draw (0.1.65)

Reported: "the AI doesn't draw at all" (a computer player handed its turn straight on).

- A computer player now draws: `drawings.ts` has fifty-odd of the prompts as the strokes a person might use (outlines, then the paint pot inside them), checked as pictures. Every three on offer have at least one of them, in a place the table shuffles, so a computer artist always has one it knows; it picks that and draws it a stroke at a time (at about a person's pace, each stroke saying how long it took so the playback matches), the picture a little off centre and a touch bigger or smaller each drawing, and each point a hair out, so no two come out the same.
- Its drawing finished, it waits for the guesses rather than putting the pen down. That needed a word in the contract: `botWaits(state, seat)` says a computer player offered moves is waiting on the others, and `bot` then gives null without that being a stall. The word games' whole-game test honours it.
- Guessing, a computer player now gets it right more often the more of the picture there is (from about one in six at two strokes to two in three with the whole thing), takes four tries, then gives up. With nothing on the page it only guesses wild.
- More like a person's hand (asked for: "a little more humanlike"): a line is drawn through points every so often along it, drifting slowly to one side and back (a wave or two, a few thousandths, less on a short line), a straight run bowing a little; a closed shape goes a touch past where it began; an open line's ends stay put, so two strokes meant to meet still do and the paint pot keeps inside them (checked over eight seeds, 448 drawings, none flooding the page). A tap of the paint pot lands a little this way or that.
- Timed like a hand: each stroke takes as long as its length at a hand's speed, give or take, and there's a moment's look before the next (a different one each time). A guesser looks a good while first, and guesses quicker the more there is to see.
- Wrong guesses are wrong the way a person's are: often something that looks like it (an apple for a cherry, a kite for a diamond), more so the more of the picture there is; now and then the word with an s on the end ("so close!"); never the same guess twice.
