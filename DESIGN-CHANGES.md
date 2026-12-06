# Design changes: Tower of Ryan (`bulwark`)

The calls made where a request left room, and why, newest first. The screens and sounds are in
open.parlor (its own `DESIGN-CHANGES.md`, on the branch of the same name).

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
