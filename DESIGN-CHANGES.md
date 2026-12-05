# Design changes: Tower of Ryan (`bulwark`), Siege mode and more towers

The calls made where the request left room, and why. The screen, the sounds and the mode picker
are in open.parlor (its own `DESIGN-CHANGES.md` on the same branch name).

## What was there

- **Enemies** (`CREEPS` in `bulwark.ts`): grunt, runner, swarm, brute, flyer, boss.
- **Structures**: five towers (Dart, Mortar, Frost, Tesla, Sniper), three levels each. No other structures.
- **Pathing**: none to speak of. The road is laid once from the seed; a walker is a distance `d` along it, and a flyer a distance along the straight line from the road's start to its end. Towers stood beside the road and nothing could touch them.
- **Waves**: `composeWave`, `startWave`, `spawn`, on a clock in `step`.
- **Sounds**: the engine has none. It sends events (`built`, `shot`, `pop`, `leak`, `wave`…) and open.parlor's `arcade/screen.ts` plays a synthesised blip for each.

## The mode

- **Name: Siege.** `rules.mode` is `"classic"` or `"siege"`. Classic is the default, every existing preset is Classic, and rules saved before modes existed normalise to Classic.
- Picked two ways wherever a game is set up: a **Siege preset** (Standard's numbers with 300 gold, since the waves are harder) and a **Mode** choice among the rule fields, so any preset can be played as Siege.
- **Classic is untouched.** Every Siege rule is behind `siege(s)`. A test replays two Classic games recorded on the code before this change (the computer player's commands, logged) and checks they end tick for tick the same: wave, bank, lives, kills, leaks, scores, the random source's position.

## Enemies that damage structures

- **The flag is data**: `smash` on each kind in `CREEPS` (exported as `BULWARK_CREEPS`), the damage of one blow on wave 1, 0 for never. It grows 6% a wave like everything else. **Brutes (12) and bosses (60)** have it, the heavy melee kinds.
- **Towers have hit points** in every mode (`hp` and `maxHp`, set by `hp` on each tower level: Dart 150/240/380, Mortar 260/400/620, Frost 180/290/450, Tesla 200/330/500, Sniper 160/260/400). Upgrading raises the most it can take and keeps the damage it has taken. Only Siege ever hurts one.
- **How a smasher picks a target**:
  1. **In its way**: if the tower on the next square of its route is quicker to knock down than to go round, it stops and smashes it.
  2. **In reach as it passes**: otherwise it strikes the nearest tower straight beside it (within 560 units of the tower's middle: the four squares around, not the corners), without stopping.
  One blow every 90 ticks (1.5 s).
- **A tower knocked down** is removed from `towers` (so from the view's `things` and `build.built`), the ground is marked changed so routes are worked out again, a `tower-down` event is sent, and **nothing is refunded**. A hurt tower **sells** for its usual 70% times the share of hit points left. Towers hold no sounds or timers of their own, so there is nothing else to clean up; the screen draws only what the view lists.

## Road-building enemies and short cuts

The suggested reading was used.

- **Who lays road: grunts** (`roadworks: true` in `CREEPS`). Every other kind only walks.
- **When**: at the middle of each square of road, a grunt looks for up to `BULWARK_ROAD_REACH` (4) squares of bare ground (no tower, not someone else's roadworks) leading from where it stands to an open road square. It counts only if new road plus the rest of the way is **strictly fewer squares** than the way it has. Best is the shortest, then the least to lay, then the first found. "Rejoining its route" was read as rejoining any road, since the road it would rejoin is its route from there.
- **How long**: `BULWARK_ROAD_TICKS` (240 ticks, 4 s) a square, standing still while it works, then it walks onto it. If it dies or a tower is put on the next square, the work stops; squares already laid stay.
- **One crew at a time** (`BULWARK_ROAD_CREWS = 1`) across the field. With every grunt laying road at once, the first test games ended by wave 3 to 7, because a two-square cut skips a whole 10-square run of winding road and every tower beside it.
- **Laid road** is ordinary road: anything walks it, it is drawn (`build.laid`, and `build.works` for the square being laid), and **the player may build on it** under the same rule as the first road. A tower on the square being laid stops the roadworks, and that is the computer player's answer to them too.

### Routes

- In Siege a walker has a position and the square it is walking to, not a distance along the road. Flyers are as they were.
- The routes are **shared maps** kept beside the state (a `WeakMap`, never in it), worked out again only when `ways` changes: a tower built, upgraded, sold or knocked down, or a square of road laid. They are never worked out per enemy per tick. The maps are:
  - `walk`: squares to the gate, with a tower blocking its square.
  - one `smash` map per smashing kind: ticks to the gate, where a tower costs the ticks that kind takes to knock it down (hit points at the time the map was made). Smashers go through a tower only when that is quicker.
  - `goal`: squares to the gate ignoring towers. It is used only to rank "furthest along" for tower targeting.
- **Guards**:
  - *Stuck / impossible map*: a tower may not go where it would leave the road's way in, or any walker that can't smash, without a way to the gate ("That would close the way"), or on a square somebody is on or walking into ("Something is in the way"). Laying road and losing towers only ever open ways. So the gate is always reachable and every game can end.
  - *Flipping back and forth*: a walker only steps to a square strictly nearer the gate by its own map. It can turn back only when the ground has changed (tested).
  - *Walking through what it can't*: a walker steps only onto road. A non-smasher never steps onto a tower. A smasher steps onto a tower's square only once the tower is down (tested over long games with a player trying to wall the road).

## How many towers (part 4)

**There was no numeric limit on how many towers a player can build.** Not in total, not per kind, not per player, not in the engine, the server or the screen. What bounds it is room: every square that isn't road (Classic, 12 × 16 grid). The only numbers were the computer player's own. All of them are now named constants:

| Constant | Old | New | Modes |
| --- | --- | --- | --- |
| `BULWARK_BOT_UPGRADE_AT`: the computer player turns from building to upgrading at this many towers | 26 | 36 | both |
| `BULWARK_BOT_MAX_TOWERS`: the computer player never builds more than this | 60 | 90 | both |
| `BULWARK_BUILD_ON_ROAD`: may a tower stand on a road square | no | **Siege: yes** (with a way down left); Classic: no | split by mode |

The player's room was **not raised in Classic**. The only way would be a bigger grid or a shorter road, and either changes every Classic map, and so how Classic's enemies walk, which this change must not touch. In Siege the road is open to building too. On a single road every square is the only way down, so that adds no room by itself. It does where the waves' road makes a way round. Raising the player's limit for real would need a bigger field. That is a design question for Mikey, not something to guess.

## Also

- The computer player in Siege covers laid road as well as the first road, and puts a dart where road is being laid.
- `ArcadeBuild` gained optional `laid`, `works`, and `health` on a built tower. `ArcadeThing.health` is set on a hurt tower. Both appear only when there is something to say, so Classic's views are as they were.
- `@journey-to-code/games` 0.1.47 → 0.1.48.

## Not verified

- **Balance.** Over 11 seeds the computer player lasted to waves 13 to 24 in Siege against 13 to 39 in Classic. The numbers (blow strength, hit points, laying time, one crew) were tuned only against that bot, not against people.
- Whether the routes *look* right on screen, and the sounds (open.parlor).
- The tests were run with Bun standing in for Vitest (no network here for `npm install`): 2,071 pass. Two unrelated ones, board games' resign/draw and riichi mahjong, ran past Bun's 5 s default timeout and pass with a longer one. The packages were built and type-checked with `tsc` 7, not the repo's TypeScript 5.
