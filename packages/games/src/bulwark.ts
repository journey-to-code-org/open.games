// Tower of Ryan (`bulwark` in code, its first name): a tower defence, the second game on the arcade kit. Roads wind down the field from
// two or three ways in to one gate, different every game; wave after wave walks them; whatever reaches the gate costs a life.
// You build towers beside the road with the gold the fallen leave, and the waves never stop: they
// get tougher until the last life is gone, and the score is what you play for.
//
// What makes it a game of nerve:
//   - The next wave comes on a clock, whether the last is dealt with or not. Sending it early
//     pays gold and points for every second you gave up.
//   - Gold kept in the bank earns interest at the start of each wave, so everything spent now is
//     a little less later.
//   - Each tower is good at one thing. Darts are cheap, mortars hit crowds but not the air, frost
//     slows, tesla jumps between the small and ignores armour, snipers reach across the field.
//
// One to four people play the same field from one bank and one set of lives. More hands make
// nothing easier or harder but the arguing: the waves and the gold are the same.
//
// Everything in the state is a whole number: positions in field units (6000 by 8000, laid out in
// hexagons: see "The hexes" below), timers in ticks. A seat's input is a command with a number on it, and a command is carried
// out once: when its number is new. So an input can be held for as long as a room likes without
// anything being built twice.
import type { PlayStyle } from "@journey-to-code/rules";
import { heading8, points, type ArcadeBuild, type ArcadeEvent, type ArcadeGame, type ArcadeSummary, type ArcadeThing, type ArcadeView } from "./arcade.js";
import { nextRandom, who, type BaseRules } from "./table.js";
import { originalBulwark, type OriginalBulwarkState } from "./bulwark-original.js";
import {
  BOT_MUTATOR_TASTE,
  BULWARK_ASCENSION,
  BULWARK_ASCENSION_CLEAR,
  BULWARK_MUTATOR,
  BULWARK_MUTATORS,
  BULWARK_WEATHER,
  BULWARK_WEATHERS,
  NEMESIS_NAMES,
  RYAN_GRUMBLES,
  bulwarkDailySeed,
  isBulwarkDay,
  type BulwarkMutator,
  type BulwarkWeather,
} from "./bulwark-wild.js";

export const BULWARK_FIELD = { width: 6000, height: 8000 };
/**
 * The hexes: pointy-topped, in 17 rows of 11, every odd row set half a hex to the right ("odd-r").
 * A cell is still numbered row × 11 + col, and commands still name a col and a row. The middle of
 * cell (col, row) is at x = left + width × col (+ width / 2 on an odd row), y = top + rowStep × row.
 * A hex is 520 across and rows are 450 apart: a hex of radius 300 to within a unit, so every middle
 * is a whole number. Distance between cells is counted in hexes (see `hexDistance`).
 */
export const BULWARK_HEX = { cols: 11, rows: 17, width: 520, rowStep: 450, left: 270, top: 400, radius: 300 };
/** @deprecated The field is hexes now (see BULWARK_HEX): this is its columns, rows and a hex's width, for code written for squares. */
export const BULWARK_GRID = { cols: BULWARK_HEX.cols, rows: BULWARK_HEX.rows, cell: BULWARK_HEX.width };
const W = BULWARK_FIELD.width;
const H = BULWARK_FIELD.height;
const { cols: COLS, rows: ROWS, width: HEX_W, rowStep: ROW_STEP, left: LEFT, top: TOP } = BULWARK_HEX;
/** How far a walker goes from one hex's middle to the next, near enough (520 across, 520 on the slant). */
const CELL = HEX_W;
const RATE = 60;
const MAX_CREEPS = 320;
/** Ticks between the last of one wave coming on and the next wave starting by itself. */
const BREATH = RATE * 12;
const FIRST_BREATH = RATE * 20;
const TONES = ["blue", "red", "green", "gold"];

/**
 * How the game is played. Classic: the roads are the roads, towers stand beside them, and nothing
 * touches a tower. Siege: towers may stand on the road too, and the waves fight back: some smash
 * towers, some lay new road (see "Siege" below). Wild: Siege and then some: more kinds of creep,
 * bait and walls, Ryan himself, towers that work together, weather, mutators drafted after every
 * boss, and a nemesis (see "Wild" below). Original: the game as it was first made, before Siege and
 * hexes, on a grid of squares with one road, played by that version's own code
 * (`bulwark-original.ts`), exactly as it played then.
 */
export type BulwarkMode = "classic" | "siege" | "wild" | "original";
export const BULWARK_MODES: BulwarkMode[] = ["classic", "siege", "wild", "original"];
/**
 * How more than one play together (one seat plays as "together" whatever this says).
 *   together: one bank, one set of lives, one gate, as ever.
 *   lanes: shared roads. Each seat looks after one way in, and builds only on its side of the top
 *     half; the bottom half, where the roads join, is everyone's. One bank, one set of lives.
 *   rivals: every seat has its own gold and its own lives, and its own copy of every wave coming in
 *     at its own way in. Gold buys raids on the others. The last with lives left wins.
 *   traitor: together, but one seat (three or more playing) is secretly on the waves' side: its
 *     towers miss half their shots, and it can spend the shared gold sending creeps.
 */
export type BulwarkCrew = "together" | "lanes" | "rivals" | "traitor";
export const BULWARK_CREWS: BulwarkCrew[] = ["together", "lanes", "rivals", "traitor"];

export interface BulwarkRules extends BaseRules {
  /** How many may get through. */
  lives: number;
  /** Gold to start with. */
  gold: number;
  /** How much the waves can take, as a percentage. */
  toughness: number;
  /** Gold in the bank earns 4% at the start of each wave (150 at most). */
  interest: boolean;
  /** Classic, Siege, Wild or Original. Rules saved before there were modes are Classic. */
  mode: BulwarkMode;
  /** Ascension: 0 to 10 levels of handicap (BULWARK_ASCENSION). Not in the Original. */
  ascension: number;
  /** How more than one play together. Not in the Original. */
  crew: BulwarkCrew;
  /** The daily run: the day ("2026-12-06") whose field and waves everybody gets, whatever the seed. */
  day?: string;
  /** A named field (BULWARK_MAPS) in place of one laid from the seed. Not in the Original. */
  map?: BulwarkMap;
}

/** Named fields: the same roads every time, whatever the seed (the waves still come from the seed). */
export type BulwarkMap = "valley" | "caves" | "shortcut" | "tangle";
export const BULWARK_MAPS: Record<BulwarkMap, { label: string; hint: string; seed: number }> = {
  valley: { label: "Long Valley", hint: "Two roads, long and winding: room to build, time to shoot.", seed: 3091 },
  caves: { label: "Three Caves", hint: "Three ways in, all of them long: cover them all.", seed: 1233 },
  shortcut: { label: "The Short Cut", hint: "One way in runs nearly straight to the gate. Hard.", seed: 4 },
  tangle: { label: "The Tangle", hint: "The most road of any field: roads splitting and joining everywhere.", seed: 256 },
};
export const BULWARK_MAP_KEYS = Object.keys(BULWARK_MAPS) as BulwarkMap[];

const plain = { ascension: 0, crew: "together" } as const;
export const BULWARK_PRESETS: BulwarkRules[] = [
  { id: "standard", name: "Standard", lives: 20, gold: 220, toughness: 100, interest: true, mode: "classic", ...plain },
  { id: "gentle", name: "Gentle", lives: 30, gold: 300, toughness: 80, interest: true, mode: "classic", ...plain },
  { id: "grim", name: "Grim", lives: 10, gold: 200, toughness: 125, interest: true, mode: "classic", ...plain },
  { id: "lastgate", name: "Last gate", lives: 1, gold: 260, toughness: 100, interest: false, mode: "classic", ...plain },
  { id: "siege", name: "Siege", lives: 20, gold: 300, toughness: 100, interest: true, mode: "siege", ...plain },
  { id: "original", name: "Original", lives: 20, gold: 220, toughness: 100, interest: true, mode: "original", ...plain },
  { id: "wild", name: "Wild", lives: 20, gold: 300, toughness: 100, interest: true, mode: "wild", ...plain },
  { id: "lanes", name: "Shared roads", lives: 20, gold: 300, toughness: 100, interest: true, mode: "wild", ascension: 0, crew: "lanes" },
  { id: "rivals", name: "Rivals", lives: 15, gold: 260, toughness: 100, interest: true, mode: "wild", ascension: 0, crew: "rivals" },
  { id: "traitor", name: "Traitor", lives: 20, gold: 300, toughness: 100, interest: true, mode: "wild", ascension: 0, crew: "traitor" },
];
/** The daily run's rules for a day: Wild, as it comes, the same for everybody. */
export const bulwarkDaily = (day: string): BulwarkRules => ({ id: "daily", name: `Daily ${day}`, lives: 20, gold: 300, toughness: 100, interest: true, mode: "wild", ascension: 0, crew: "together", day });

// ---- How many towers ----------------------------------------------------------------------------
//
// No rule has ever capped how many towers a player builds: what capped it was room, every hex
// that is not road. These are the numbers that do bound it (see DESIGN-CHANGES.md for old and new).

/** Siege only: towers may stand on road hexes too, as long as every way in keeps a way to the gate. Classic keeps them off the road. */
export const BULWARK_BUILD_ON_ROAD: Record<BulwarkMode, boolean> = { classic: false, siege: true, wild: true, original: false };
/** The computer player stops putting up new towers and turns to upgrading once there are this many (was 26). */
export const BULWARK_BOT_UPGRADE_AT = 36;
/** The computer player builds no more than this many towers, whatever its gold (was 60). */
export const BULWARK_BOT_MAX_TOWERS = 90;

export type TowerKind = "dart" | "mortar" | "frost" | "tesla" | "sniper" | "bait" | "wall" | "trap" | "mine" | "beacon" | "ballista";
/** The towers that shoot. */
export const BULWARK_TOWERS: TowerKind[] = ["dart", "mortar", "frost", "tesla", "sniper"];
/**
 * What there is to build in Classic: the towers that shoot, spikes (the only thing that may go on
 * the road there), a gold mine and a beacon. No walls: Classic's waves never smash or lay road, and
 * its roads split only round a hex into two lanes of the same length, so on most fields a wall did
 * nothing but send them down the other lane. Original keeps to the towers that shoot.
 */
export const BULWARK_CLASSIC_TOWERS: TowerKind[] = [...BULWARK_TOWERS, "ballista", "trap", "mine", "beacon"];
/** What there is to build in Siege and Wild: all that, walls the smashers must break or the waves dig round, and bait. */
export const BULWARK_SIEGE_TOWERS: TowerKind[] = [...BULWARK_TOWERS, "ballista", "wall", "trap", "mine", "beacon", "bait"];
/** What may go on the road where it is in the shop: walls block it (Siege and Wild), spikes don't. */
export const BULWARK_ROAD_KINDS: TowerKind[] = ["wall", "trap"];
/** @deprecated Wild has what Siege has: BULWARK_SIEGE_TOWERS. */
export const BULWARK_WILD_TOWERS: TowerKind[] = BULWARK_SIEGE_TOWERS;
const TOWER_KINDS: TowerKind[] = BULWARK_SIEGE_TOWERS;

/** What a seat asks for. It is carried out on the tick its `n` is first seen, and not again. */
export interface BulwarkInput {
  /** A number that is different for every command a seat gives: one more each time will do. */
  n: number;
  /**
   * build, upgrade, sell (the hex at col, row); send (the next wave, early). Wild: hero (Ryan walks
   * to col, row; "build" with kind "ryan" is the same), pick (mutator number col, 0 to 2). Rivals
   * and the traitor: raid (send creeps at seat col; the traitor's go at the gate). Undo: the last
   * thing this seat built, back for everything it cost (see `undoable`).
   */
  cmd: "none" | "build" | "upgrade" | "sell" | "send" | "hero" | "pick" | "raid" | "power" | "undo";
  /** The cell: for building, where; for upgrading and selling, whose. */
  col: number;
  row: number;
  /** For building: what ("ryan": not a tower, but where Ryan goes). */
  kind: TowerKind | "ryan";
  /** For a power: which (a meteor falls on col, row; a blizzard is the whole field). */
  power?: BulwarkPower;
}

/** Powers called down for gold, every mode but the Original: a meteor on a hex, a blizzard over the field. */
export type BulwarkPower = "meteor" | "freeze";
export const BULWARK_POWERS: BulwarkPower[] = ["meteor", "freeze"];
export const BULWARK_POWER: Record<BulwarkPower, { label: string; hint: string; tone: string; aimed: boolean; cool: number; cost: (wave: number) => number }> = {
  meteor: {
    label: "Meteor",
    hint: "Pick a hex: a second later a meteor lands there, smashing everything on it and the hexes round it (half as hard two hexes out). Flyers too.",
    tone: "orange",
    aimed: true,
    cool: 60 * 35,
    cost: (wave) => 40 + 8 * wave,
  },
  freeze: {
    label: "Blizzard",
    hint: "Everything on the field slows to a crawl for four seconds (bosses less so). For when it's about to go wrong.",
    tone: "cyan",
    aimed: false,
    cool: 60 * 50,
    cost: (wave) => 60 + 6 * wave,
  },
};
/** Ticks between calling a meteor down and it landing. */
export const BULWARK_METEOR_FALL = 50;
/** Wild: kills a tower needs for each stripe, and what each stripe adds to its damage (percent). */
export const BULWARK_RANKS = [10, 30, 80];
export const BULWARK_RANK_BOOST = 12;
const rankOf = (kills: number) => BULWARK_RANKS.filter((n) => kills >= n).length;
const RANK_NAMES = ["", "Veteran", "Elite", "Legend"];

/** Wild's contracts: a bounty on a wave, paid if it holds. */
export type BulwarkContract = "flawless" | "frugal" | "quick";
export const BULWARK_CONTRACTS: BulwarkContract[] = ["flawless", "frugal", "quick"];
export const BULWARK_CONTRACT: Record<BulwarkContract, { label: string; hint: string }> = {
  flawless: { label: "Not one through", hint: "Let nothing through the gate this wave." },
  frugal: { label: "Make do", hint: "Build and upgrade nothing this wave." },
  quick: { label: "Against the clock", hint: "Clear the whole wave before the clock runs out." },
};
/** Seconds a quick contract gives, from the wave's start. */
const QUICK_SECONDS = 45;

interface Level {
  cost: number;
  /** How far it reaches, in hexes: a creep is in reach when the hex it is in is this many steps away or fewer. */
  range: number;
  dmg: number;
  /** Ticks between shots. */
  cool: number;
  /** Mortar: how far the blast reaches, in hexes from where the shell lands. Tesla: how many it jumps to. Frost: speed left, in tenths. */
  extra: number;
  /** How much it can take before it falls. Only Siege's smashers ever hurt a tower. */
  hp: number;
}
const TOWERS: Record<TowerKind, { label: string; hint: string; tone: string; levels: [Level, Level, Level] }> = {
  dart: {
    label: "Dart",
    hint: "Cheap and quick, one target at a time. Armour shrugs most of it off.",
    tone: "green",
    levels: [
      { cost: 50, range: 2, dmg: 9, cool: 18, extra: 0, hp: 150 },
      { cost: 50, range: 3, dmg: 17, cool: 16, extra: 0, hp: 240 },
      { cost: 110, range: 3, dmg: 32, cool: 13, extra: 0, hp: 380 },
    ],
  },
  mortar: {
    label: "Mortar",
    hint: "A slow shell that hits everything near where it lands. Cannot hit flyers.",
    tone: "orange",
    levels: [
      { cost: 120, range: 3, dmg: 38, cool: 84, extra: 1, hp: 260 },
      { cost: 120, range: 3, dmg: 70, cool: 78, extra: 1, hp: 400 },
      { cost: 250, range: 4, dmg: 130, cool: 70, extra: 1, hp: 620 },
    ],
  },
  frost: {
    label: "Frost",
    hint: "Slows everything in reach, flyers too. Hardly hurts.",
    tone: "teal",
    levels: [
      { cost: 90, range: 2, dmg: 2, cool: 30, extra: 6, hp: 180 },
      { cost: 90, range: 2, dmg: 4, cool: 30, extra: 5, hp: 290 },
      { cost: 190, range: 3, dmg: 8, cool: 30, extra: 4, hp: 450 },
    ],
  },
  tesla: {
    label: "Tesla",
    hint: "Lightning that jumps from one to the next, straight through armour.",
    tone: "purple",
    levels: [
      { cost: 160, range: 2, dmg: 14, cool: 26, extra: 3, hp: 200 },
      { cost: 160, range: 2, dmg: 22, cool: 24, extra: 4, hp: 330 },
      { cost: 330, range: 3, dmg: 34, cool: 22, extra: 6, hp: 500 },
    ],
  },
  sniper: {
    label: "Sniper",
    hint: "Reaches across the field and picks the strongest. Slow to reload.",
    tone: "gold",
    levels: [
      { cost: 140, range: 6, dmg: 90, cool: 110, extra: 0, hp: 160 },
      { cost: 140, range: 6, dmg: 180, cool: 104, extra: 0, hp: 260 },
      { cost: 290, range: 7, dmg: 360, cool: 96, extra: 0, hp: 400 },
    ],
  },
  bait: {
    label: "Bait",
    hint: "Build it off the road near where brutes walk. Smashers within a few hexes stop to smash it first (gremlins go for it too), so your towers get longer at them.",
    tone: "pink",
    levels: [
      { cost: 35, range: 0, dmg: 0, cool: 60, extra: 3, hp: 500 },
      { cost: 40, range: 0, dmg: 0, cool: 60, extra: 4, hp: 800 },
      { cost: 70, range: 0, dmg: 0, cool: 60, extra: 5, hp: 1200 },
    ],
  },
  wall: {
    label: "Wall",
    hint: "Build it on the road to block that hex: the waves walk the long way round. Wall a maze past your towers (you can't close a way in). Walls side by side join up.",
    tone: "grey",
    levels: [
      { cost: 15, range: 0, dmg: 0, cool: 60, extra: 0, hp: 300 },
      { cost: 25, range: 0, dmg: 0, cool: 60, extra: 0, hp: 600 },
      { cost: 45, range: 0, dmg: 0, cool: 60, extra: 0, hp: 1000 },
    ],
  },
  ballista: {
    label: "Ballista",
    hint: "For flyers: a giant crossbow that goes for anything in the air first, and hits it three times as hard. Fine against the rest. Build it near the gate, where flyers come straight for.",
    tone: "teal",
    levels: [
      { cost: 70, range: 3, dmg: 16, cool: 30, extra: 300, hp: 300 },
      { cost: 65, range: 3, dmg: 28, cool: 27, extra: 300, hp: 420 },
      { cost: 120, range: 4, dmg: 48, cool: 24, extra: 300, hp: 560 },
    ],
  },
  trap: {
    label: "Spikes",
    hint: "Build it on the road: it doesn't block, it stabs everything that walks over it (not flyers). Best where roads join and every wave passes.",
    tone: "red",
    levels: [
      { cost: 60, range: 0, dmg: 26, cool: 24, extra: 0, hp: 220 },
      { cost: 50, range: 0, dmg: 46, cool: 22, extra: 0, hp: 320 },
      { cost: 90, range: 0, dmg: 84, cool: 20, extra: 0, hp: 460 },
    ],
  },
  mine: {
    label: "Gold mine",
    hint: "Build it away from the road: it pays gold at the start of every wave (more each level). Gremlins can smell it.",
    tone: "gold",
    levels: [
      { cost: 100, range: 0, dmg: 0, cool: 60, extra: 12, hp: 300 },
      { cost: 90, range: 0, dmg: 0, cool: 60, extra: 22, hp: 420 },
      { cost: 160, range: 0, dmg: 0, cool: 60, extra: 36, hp: 600 },
    ],
  },
  beacon: {
    label: "Beacon",
    hint: "Build it in the middle of your towers: every tower on the six hexes round it does more damage (a fifth more, then more each level).",
    tone: "teal",
    levels: [
      { cost: 120, range: 1, dmg: 0, cool: 60, extra: 20, hp: 260 },
      { cost: 110, range: 1, dmg: 0, cool: 60, extra: 32, hp: 380 },
      { cost: 200, range: 1, dmg: 0, cool: 60, extra: 48, hp: 540 },
    ],
  },
};

export type CreepKind = "grunt" | "runner" | "swarm" | "brute" | "flyer" | "boss" | "saboteur" | "healer" | "bridger" | "gremlin" | "splitter" | "splitling" | "mum";
export interface CreepData {
  hp: number;
  speed: number;
  bounty: number;
  armour: number;
  r: number;
  lives: number;
  tone: string;
  from: number;
  plural: string;
  /**
   * Siege only. What one blow does to a tower, on the first wave (more each wave after); 0 for a kind
   * that never touches a tower. A kind with this smashes towers it passes, and goes through a tower
   * on its way when that is quicker than going round.
   */
  smash: number;
  /** Siege only. It lays new road where that makes its way down shorter. */
  roadworks: boolean;
  /** Only in Wild. */
  wild?: boolean;
}
const CREEPS: Record<CreepKind, CreepData> = {
  grunt: { hp: 60, speed: 14, bounty: 6, armour: 0, r: 150, lives: 1, tone: "red", from: 1, plural: "grunts", smash: 0, roadworks: true },
  runner: { hp: 36, speed: 26, bounty: 6, armour: 0, r: 120, lives: 1, tone: "orange", from: 2, plural: "runners", smash: 0, roadworks: false },
  swarm: { hp: 16, speed: 19, bounty: 3, armour: 0, r: 90, lives: 1, tone: "pink", from: 3, plural: "swarmers", smash: 0, roadworks: false },
  brute: { hp: 340, speed: 9, bounty: 22, armour: 4, r: 210, lives: 2, tone: "grey", from: 5, plural: "brutes", smash: 12, roadworks: false },
  flyer: { hp: 70, speed: 18, bounty: 10, armour: 0, r: 140, lives: 1, tone: "blue", from: 7, plural: "flyers", smash: 0, roadworks: false },
  boss: { hp: 3200, speed: 7, bounty: 220, armour: 5, r: 320, lives: 10, tone: "crimson", from: 10, plural: "bosses", smash: 60, roadworks: false },
  // Wild's. A saboteur tunnels under where towers reach; a healer patches up what is near it; a
  // bridger lays short planks of road, fast; a gremlin goes for the richest tower and steals gold;
  // a splitter bursts into two splitlings. Mum comes only with her own weather.
  saboteur: { hp: 50, speed: 15, bounty: 9, armour: 0, r: 140, lives: 1, tone: "brown", from: 6, plural: "saboteurs", smash: 0, roadworks: false, wild: true },
  healer: { hp: 70, speed: 12, bounty: 12, armour: 0, r: 150, lives: 1, tone: "lime", from: 8, plural: "healers", smash: 0, roadworks: false, wild: true },
  bridger: { hp: 80, speed: 13, bounty: 10, armour: 1, r: 160, lives: 1, tone: "amber", from: 9, plural: "bridgers", smash: 0, roadworks: true, wild: true },
  gremlin: { hp: 45, speed: 20, bounty: 8, armour: 0, r: 110, lives: 1, tone: "olive", from: 5, plural: "gremlins", smash: 0, roadworks: false, wild: true },
  splitter: { hp: 110, speed: 12, bounty: 8, armour: 0, r: 180, lives: 1, tone: "violet", from: 4, plural: "splitters", smash: 0, roadworks: false, wild: true },
  splitling: { hp: 40, speed: 22, bounty: 2, armour: 0, r: 100, lives: 1, tone: "violet", from: 999, plural: "splitlings", smash: 0, roadworks: false, wild: true },
  mum: { hp: 900, speed: 5, bounty: 30, armour: 2, r: 220, lives: 0, tone: "pink", from: 999, plural: "mums", smash: 0, roadworks: false, wild: true },
};
/** Every kind that comes down the field and what it does, for tuning and for tests. Read only. */
export const BULWARK_CREEPS: Readonly<Record<CreepKind, Readonly<CreepData>>> = CREEPS;

// ---- Siege's numbers ----------------------------------------------------------------------------

/** Ticks between one blow at a tower and the next. */
const SMASH_COOL = 90;
/** How near a smasher must be to a tower to hit it in passing, in hexes: the six around its own. */
const SMASH_REACH = 1;
/** How far tesla lightning can jump from one creep to the next, in hexes. */
const TESLA_HOP = 2;
/** Ticks to lay one hex of road. */
export const BULWARK_ROAD_TICKS = 240;
/** How many pieces of roadworks may be going on at once, across the whole field. */
export const BULWARK_ROAD_CREWS = 1;
/** The most hexes of new road one piece of roadworks lays. */
export const BULWARK_ROAD_REACH = 4;

interface Tower {
  id: number;
  kind: TowerKind;
  col: number;
  row: number;
  /** 1 to 3. */
  level: number;
  /** Ticks until it can fire again. */
  cool: number;
  /** All the gold put into it. */
  spent: number;
  seat: number;
  /** Which way it last fired, for drawing. */
  aim: number;
  /** What it can still take, and the most it can (Siege's smashers are the only thing that hurt it). */
  hp: number;
  maxHp: number;
  /** Wild: what it has brought down (its stripes come of it). */
  kills?: number;
  /** It has hit something: it can't be taken back (`undo`) for all it cost. */
  used?: true;
}
interface Creep {
  id: number;
  kind: CreepKind;
  /** How near the gate it is, bigger nearer, for the towers to pick the one furthest along: worked out each tick. */
  d: number;
  hp: number;
  max: number;
  /** Ticks of slowing left, and the speed it leaves, in tenths. */
  slow: number;
  slowTo: number;
  bounty: number;
  /** Where it is, in field units. */
  x: number;
  y: number;
  /** The way in it came by (an index into `entries`). */
  door: number;
  /** A walker: where it set off from on this step (field units), the cell it is walking to (−1: out through the gate), and how far along the step it is (a step is CELL long). A flyer: how far along its flight, in `part`. */
  fx: number;
  fy: number;
  to: number;
  part: number;
  /** Ticks until it can strike a tower again, and how hard it strikes (0: never; only in Siege). */
  hold: number;
  smash: number;
  /**
   * Siege, a kind that lays road: its way to the gate, hex by hex, road to walk and ground to lay;
   * the ticks left on the hex being laid; and the count of changes to the ground (`ways`) it was
   * planned on, so it plans again when the ground changes.
   */
  plan?: number[];
  work?: number;
  planned?: number;
  /** Wild. A saboteur: hexes it has still to go underground (out of reach of everything), and hexes before it can dig again. */
  under?: number;
  dig?: number;
  /** Wild. A gremlin: the gold it carries, and how many times it has stolen (99: done, running for the gate). */
  pouch?: number;
  stolen?: number;
  /** Wild. The nemesis: its name, and how many times it has got through. */
  name?: string;
  rank?: number;
  /** Rivals: the seat whose lives it costs. */
  owner?: number;
  /** Its speed, as a percentage of its kind's (weather, mutators, ascension). */
  pace?: number;
  /** Wild: a boss gone wild at half strength: faster, and it called for help. */
  enraged?: boolean;
  /** Wild: an elite's gift (shielded, armoured, swift, regenerating), and a shielded one's hits it can still shrug off. */
  elite?: BulwarkElite;
  shield?: number;
}
/** Wild's elites, from wave 8: a gift each. */
export type BulwarkElite = "shielded" | "armoured" | "swift" | "regen";
export const BULWARK_ELITES: BulwarkElite[] = ["shielded", "armoured", "swift", "regen"];
/** Wild's elites: what each is called on the field, and from which wave they come. */
export const BULWARK_ELITE: Record<BulwarkElite, { label: string; tone: string }> = {
  shielded: { label: "Shielded", tone: "cyan" },
  armoured: { label: "Armoured", tone: "grey" },
  swift: { label: "Swift", tone: "orange" },
  regen: { label: "Regenerating", tone: "lime" },
};
/** Wild: elites come from this wave on, one in 25 at first and one more in 100 each wave, up to one in three. */
export const BULWARK_ELITE_FROM = 8;
const eliteChance = (wave: number) => Math.min(33, 4 + (wave - BULWARK_ELITE_FROM));
/** Hits a shielded elite shrugs off before it's hurt at all. */
const SHIELD_HITS = 4;
interface Spawn {
  at: number;
  kind: CreepKind;
  /** Rivals: whose it is. */
  owner?: number;
  /** Wild: the nemesis, come back. */
  nemesis?: boolean;
}

export interface BulwarkState {
  /** What each seat built last, and in which wave: it can be taken back while that wave is the last to start (`undoable`). */
  lastBuilt?: ({ id: number; wave: number } | null)[];
  rules: BulwarkRules;
  seats: number;
  rng: number;
  tick: number;
  phase: "play" | "over";
  /** Every road cell (row × 11 + col), as laid. */
  road: number[];
  /** The ways in, on the top row; the gate, on the bottom row; and each road as laid, for drawing. */
  entries: number[];
  exit: number;
  paths: number[][];
  /** How many walkers and flyers have come on: each comes in at the next way in, round and round. */
  spawned: number;
  /** Siege: hexes of road the waves have laid, in the order they were laid. Always empty in Classic. */
  laid: number[];
  /** Siege: one more every time the ground changes (a tower up or down, road laid), so the ways down are worked out again. */
  ways: number;
  /** The wave that is on now, or the last that was. */
  wave: number;
  /** What is still to come on of the wave that is on. */
  queue: Spawn[];
  /** The wave after: what is in it, and the tick it starts by itself. Null while one is coming on. */
  next: { wave: number; at: number; spawns: Spawn[]; weather?: BulwarkWeather | null } | null;
  bank: number;
  lives: number;
  towers: Tower[];
  creeps: Creep[];
  nextId: number;
  /** Each seat's score: what its own towers brought down, and its share of the bonuses. */
  scores: number[];
  /** The last command number seen from each seat. */
  seen: number[];
  leaked: number;
  kills: number;
  banner: { text: string; until: number } | null;
  events: ArcadeEvent[];
  // ---- Wild, ascension and crews: empty, null or -1 where they don't come in. ----
  /** Wild: the mutators drafted so far, and the three on offer now (null when none are). */
  mutators: BulwarkMutator[];
  offer: BulwarkMutator[] | null;
  /** Wild: the weather of the wave that is on. */
  weather: BulwarkWeather | null;
  /** Wild: the creep that got through, to come back next wave. */
  nemesis: { kind: CreepKind; name: string; rank: number } | null;
  /** Wild: Ryan. Where he is, where he is going (field units), his reload, who sent him last, and when he next grumbles. */
  hero: { x: number; y: number; tx: number; ty: number; cool: number; seat: number; grumble: number } | null;
  /** Rivals: each seat's gold and lives (the shared `bank` and `lives` are not used). */
  banks: number[];
  livesBy: number[];
  /** Shared roads: which way in (an index into `entries`) each hex's building belongs to, -1 for everyone's. */
  zones: number[];
  /** The traitor's seat, or -1. */
  traitor: number;
  /** The highest wave that cleared this game's level of ascension, once reached. */
  cleared: boolean;
  // ---- Powers and contracts: missing until first used, so older states read the same. ----
  /** The tick from which each seat may call each power again. */
  ready?: Partial<Record<BulwarkPower, number[]>>;
  /** Meteors on their way down: where, when they land, and whose. */
  meteors?: { cell: number; at: number; seat: number }[];
  /** Wild: this wave's contract, if it has one. */
  contract?: { kind: BulwarkContract; reward: number; broken: boolean; until: number } | null;
  /** Wild: waves held in a row with nothing through, and whether something has got through this wave. */
  streak?: number;
  leakedThisWave?: boolean;
}

const IDLE: BulwarkInput = { n: 0, cmd: "none", col: 0, row: 0, kind: "dart" };
const clamp = (n: number, low: number, high: number) => (n < low ? low : n > high ? high : n);
const whole = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) + 0 : 0);
const CMDS = ["none", "build", "upgrade", "sell", "send", "hero", "pick", "raid", "power", "undo"];

function safeInput(given: unknown): BulwarkInput {
  if (!given || typeof given !== "object") return IDLE;
  const g = given as Record<string, unknown>;
  const cmd = CMDS.includes(g.cmd as string) ? (g.cmd as BulwarkInput["cmd"]) : "none";
  return {
    n: clamp(whole(g.n), 0, 2 ** 31 - 1),
    cmd,
    col: clamp(whole(g.col), 0, COLS - 1),
    row: clamp(whole(g.row), 0, ROWS - 1),
    kind: g.kind === "ryan" ? "ryan" : TOWER_KINDS.includes(g.kind as TowerKind) ? (g.kind as TowerKind) : "dart",
    ...(cmd === "power" && BULWARK_POWERS.includes(g.power as BulwarkPower) ? { power: g.power as BulwarkPower } : {}),
  };
}

function say(s: BulwarkState, kind: string, x: number, y: number, more: Partial<ArcadeEvent> = {}) {
  if (s.events.length < 120) s.events.push({ kind, x, y, ...more });
}
const centre = (col: number, row: number): [number, number] => [LEFT + HEX_W * col + (row & 1 ? HEX_W / 2 : 0), TOP + ROW_STEP * row];
const towerAt = (s: BulwarkState, col: number, row: number) => s.towers.find((t) => t.col === col && t.row === row);
const levelOf = (t: Tower) => TOWERS[t.kind].levels[t.level - 1]!;

// ---- Modes, crews and what changes the numbers ----------------------------------------------------

const wild = (s: BulwarkState) => s.rules.mode === "wild";
/** More than one seat, each with its own gold and lives. */
const rivals = (s: BulwarkState) => s.rules.crew === "rivals" && s.seats > 1;
/** More than one seat, each looking after a way in. */
const lanes = (s: BulwarkState) => s.rules.crew === "lanes" && s.seats > 1;
const has = (s: BulwarkState, m: BulwarkMutator) => s.mutators.includes(m);
const asc = (s: BulwarkState) => s.rules.ascension ?? 0;
/** The gold a seat has to spend: its own in Rivals, everyone's otherwise. */
const purse = (s: BulwarkState, seat: number) => (rivals(s) ? (s.banks[seat] ?? 0) : s.bank);
/** Gold in (or out, when negative) for a seat. */
function earn(s: BulwarkState, seat: number, amount: number) {
  if (rivals(s)) s.banks[seat] = Math.max(0, (s.banks[seat] ?? 0) + amount);
  else s.bank = Math.max(0, s.bank + amount);
}
/** What building a kind, or taking it to `level` (1 to 3), costs: mutators and ascension included. */
function costOf(s: BulwarkState, kind: TowerKind, level: number): number {
  let cost = TOWERS[kind].levels[level - 1]!.cost;
  if (has(s, "longarms")) cost = Math.ceil((cost * 125) / 100);
  if (has(s, "pincher")) cost = Math.ceil((cost * 80) / 100);
  if (asc(s) >= 8) cost = Math.ceil((cost * 110) / 100);
  return cost;
}
/** How much more (or less) towers can take, in percent: Glass cannons halves it, Thick walls doubles it. */
const toughOf = (s: BulwarkState) => (has(s, "glass") ? 50 : 100) * (has(s, "thick") ? 2 : 1);
/** What a tower can take at a level, as things stand. */
const hpAt = (s: BulwarkState, kind: TowerKind, level: number) => Math.max(1, Math.round((TOWERS[kind].levels[level - 1]!.hp * toughOf(s)) / 100));
/** A tower's numbers as they are now: its level's, with Wild's combos, mutators and fog. */
/** What there is to build in this game. */
const shopKinds = (s: BulwarkState): TowerKind[] => (s.rules.mode === "original" ? BULWARK_TOWERS : siege(s) ? BULWARK_SIEGE_TOWERS : BULWARK_CLASSIC_TOWERS);
/** Why a kind can't be built in this game, or undefined if it can. */
function lockOf(s: BulwarkState, kind: TowerKind): string | undefined {
  if (shopKinds(s).includes(kind)) return undefined;
  if (s.rules.mode === "original") return "Not in Original: try Standard, Siege or Wild";
  if (kind === "bait") return "Only in Siege and Wild, where brutes smash towers";
  if (kind === "wall") return "Only in Siege and Wild, where the waves smash and dig";
  return "Not in this game";
}

function stat(s: BulwarkState, t: Tower, near?: Map<number, Tower>): Level {
  const base = levelOf(t);
  let { range, dmg, cool } = base;
  const { extra, cost, hp } = base;
  if (range > 0) {
    if (wild(s)) {
      const by = near ?? towersByCell(s);
      const beside = around(t.row * COLS + t.col).flatMap((c) => (by.has(c) ? [by.get(c)!] : []));
      if (t.kind === "mortar" && beside.some((o) => o.kind === "sniper")) range++;
      if (t.kind === "dart" && beside.filter((o) => o.kind === "dart").length >= 2) cool = Math.ceil((cool * 3) / 4);
    }
    if (has(s, "longarms")) range++;
    if (has(s, "overclock")) cool = Math.ceil(cool / 2);
    if (has(s, "glass")) dmg = Math.ceil((dmg * 3) / 2);
    if (s.weather === "fog") range = Math.max(1, range - 1);
  }
  // Wild: stripes, for what it has brought down.
  if (dmg > 0 && t.kills && wild(s)) {
    const rank = rankOf(t.kills);
    if (rank) dmg = Math.round((dmg * (100 + BULWARK_RANK_BOOST * rank)) / 100);
  }
  // A beacon beside it: more damage, by the best beacon's share.
  if (dmg > 0 && s.towers.some((o) => o.kind === "beacon")) {
    let boost = 0;
    const by = near ?? towersByCell(s);
    for (const c of around(t.row * COLS + t.col)) {
      const b = by.get(c);
      if (b?.kind === "beacon") boost = Math.max(boost, levelOf(b).extra);
    }
    if (boost) dmg = Math.round((dmg * (100 + boost)) / 100);
  }
  return { range, dmg, cool, extra, cost, hp };
}
const towersByCell = (s: BulwarkState) => new Map(s.towers.map((t) => [t.row * COLS + t.col, t] as const));
/** Wild: what a tower and its neighbours make together, for the screen: "Shatter", "Spotter", "Pack". */
function comboOf(s: BulwarkState, t: Tower, by: Map<number, Tower>): string | undefined {
  if (!wild(s)) return undefined;
  const beside = around(t.row * COLS + t.col).flatMap((c) => (by.has(c) ? [by.get(c)!] : []));
  if (t.kind === "tesla" && beside.some((o) => o.kind === "frost")) return "Shatter";
  if (t.kind === "frost" && beside.some((o) => o.kind === "tesla")) return "Shatter";
  if (t.kind === "mortar" && beside.some((o) => o.kind === "sniper")) return "Spotter";
  if (t.kind === "sniper" && beside.some((o) => o.kind === "mortar")) return "Spotter";
  if (t.kind === "dart" && beside.filter((o) => o.kind === "dart").length >= 2) return "Pack";
  return undefined;
}
/** Shared roads: the way in a seat looks after, as an index into `entries`. */
const laneOf = (s: BulwarkState, seat: number) => seat % Math.max(1, s.entries.length);
/** Whether a seat may build on a hex: anywhere, but in Shared roads only on its own side up top. */
const mayBuild = (s: BulwarkState, seat: number, cell: number) => !lanes(s) || s.zones[cell]! < 0 || s.zones[cell] === laneOf(s, seat);

// ---- The hexes -----------------------------------------------------------------------------------

const cellCentre = (cell: number): [number, number] => centre(cell % COLS, Math.floor(cell / COLS));
/** Axial co-ordinates (q, r) of a cell, for counting hexes between two. */
const axial = (cell: number): [number, number] => {
  const col = cell % COLS;
  const row = Math.floor(cell / COLS);
  return [col - (row - (row & 1)) / 2, row];
};
/** How many hex steps from one cell to another. */
export function hexDistance(a: number, b: number): number {
  const [aq, ar] = axial(a);
  const [bq, br] = axial(b);
  const dq = aq - bq;
  const dr = ar - br;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}
/** The six cells around a cell (fewer at the edge), in a fixed order: down-left, down-right, left, right, up-left, up-right. */
export function hexNeighbours(cell: number): number[] {
  const col = cell % COLS;
  const row = Math.floor(cell / COLS);
  const odd = row & 1;
  const steps: [number, number][] = odd
    ? [[0, 1], [1, 1], [-1, 0], [1, 0], [0, -1], [1, -1]]
    : [[-1, 1], [0, 1], [-1, 0], [1, 0], [-1, -1], [0, -1]];
  const out: number[] = [];
  for (const [dc, dr] of steps) {
    const c = col + dc;
    const r = row + dr;
    if (c >= 0 && c < COLS && r >= 0 && r < ROWS) out.push(r * COLS + c);
  }
  return out;
}
const around = hexNeighbours;
/**
 * The cell a point is in: the one whose middle is nearest, worked out in whole numbers (ties to the
 * lower cell). A point off the field counts as in the nearest cell at the edge.
 */
export function hexAt(x: number, y: number): number {
  const guess = clamp(Math.round((y - TOP) / ROW_STEP), 0, ROWS - 1);
  let best = -1;
  let bestD = Infinity;
  for (let row = Math.max(0, guess - 1); row <= Math.min(ROWS - 1, guess + 1); row++) {
    const near = clamp(Math.round((x - LEFT - (row & 1 ? HEX_W / 2 : 0)) / HEX_W), 0, COLS - 1);
    for (let col = Math.max(0, near - 1); col <= Math.min(COLS - 1, near + 1); col++) {
      const [cx, cy] = centre(col, row);
      const d = (cx - x) * (cx - x) + (cy - y) * (cy - y);
      const cell = row * COLS + col;
      if (d < bestD || (d === bestD && cell < best)) {
        bestD = d;
        best = cell;
      }
    }
  }
  return best;
}

// ---- The roads -----------------------------------------------------------------------------------
//
// Two or three ways in along the top, one gate at the bottom. Each way in has its own band of
// columns across the top half of the field (bands a column apart, so roads in neighbouring bands
// never touch), and its road winds down inside it the hex way: legs down-left or down-right on the
// slant, short steps across, every leg turning 60° or 120° from the last. Below the merging row
// the first road winds the same way across the whole width and on the slant to the gate, and each
// other road winds on until it comes up against a road already there and joins it: a junction.
// Now and then, from an even row with a column of room either side, a road splits round a single
// hex and meets itself again four rows down: two lanes of the same length. A road never touches
// itself but where it steps from, so there is always ground to build on between its turns.

/** Straight down a row: with odd rows set right, the same column is always a neighbour below. */
const below = (cell: number) => cell + COLS;
/** The four ways a road may go: across either way, or down on either slant (never up). */
type Dir = "E" | "W" | "DL" | "DR";
const DIRS: Dir[] = ["DL", "DR", "E", "W"];
/** Across the way it just came would be going back: the only turn a road may not make. */
const REVERSE: Partial<Record<Dir, Dir>> = { E: "W", W: "E" };
/** One hex on from `cell` in direction `d`, or -1 off the field. */
function hexStep(cell: number, d: Dir): number {
  const col = cell % COLS;
  const row = Math.floor(cell / COLS);
  const odd = row & 1;
  const [c, r] = d === "E" ? [col + 1, row] : d === "W" ? [col - 1, row] : d === "DL" ? [odd ? col : col - 1, row + 1] : [odd ? col + 1 : col, row + 1];
  return c >= 0 && c < COLS && r < ROWS ? r * COLS + c : -1;
}

interface Roads {
  /** Every road cell, in the order laid, no cell twice. */
  cells: number[];
  /** The ways in, on the top row, left to right. */
  entries: number[];
  /** The gate, on the bottom row. */
  exit: number;
  /** Each road as laid: first the roads from each way in (to the gate, or to the junction where it joins another), then the second lanes of splits. */
  paths: number[][];
}

function layRoads(rand: () => number): Roads {
  const pick = (low: number, high: number) => low + Math.floor(rand() * (high - low + 1));
  const count = rand() < 0.5 ? 2 : 3;
  // Bands of columns, a column of ground between each: 2 ways in, 0–4 and 6–10; 3, 0–2, 4–6 and 8–10.
  const band = Math.floor((COLS - (count - 1)) / count);
  const bands = Array.from({ length: count }, (_, i) => [i * (band + 1), i * (band + 1) + band - 1] as const);
  const entries = bands.map(([lo, hi]) => pick(lo, hi));
  const merge = pick(6, 8);
  const gateCol = pick(Math.floor(COLS / 2) - 1, Math.floor(COLS / 2) + 1);
  const exit = (ROWS - 1) * COLS + gateCol;
  const road = new Set<number>();
  const cells: number[] = [];
  const paths: number[][] = [];
  const lanes: number[][] = [];
  const lay = (path: number[], cell: number) => {
    path.push(cell);
    if (!road.has(cell)) {
      road.add(cell);
      cells.push(cell);
    }
  };

  entries.forEach((entry, which) => {
    const [lo, hi] = bands[which]!;
    const path: number[] = [];
    paths.push(path);
    /** This road's own cells, its split lanes too. */
    const mine = new Set<number>([entry]);
    const first = which === 0;
    let at = entry;
    lay(path, at);
    let done = false;
    const rowOf = () => Math.floor(at / COLS);
    const colOf = () => at % COLS;
    /** Joining: onto a road already there, or beside one, is a junction (never for the first road). */
    const stepTo = (cell: number) => {
      const meets = !first && road.has(cell) && !mine.has(cell);
      at = cell;
      mine.add(at);
      lay(path, at);
      if (meets) {
        done = true;
        return;
      }
      if (!first) {
        const next = around(at).find((n) => road.has(n) && !mine.has(n));
        if (next !== undefined) {
          lay(path, next);
          done = true;
        }
      }
    };
    /** Round a hex: from an even row, two lanes of four steps that meet again four rows down. */
    const split = (low: number, high: number): boolean => {
      const col = colOf();
      const row = rowOf();
      if (row % 2 || col - 1 < low || col + 1 > high || row + 4 > ROWS - 1) return false;
      const c = (cc: number, rr: number) => rr * COLS + cc;
      const leftLane = [c(col - 1, row + 1), c(col - 1, row + 2), c(col - 1, row + 3)];
      const rightLane = [c(col, row + 1), c(col + 1, row + 2), c(col, row + 3)];
      const meet = c(col, row + 4);
      const all = [...leftLane, ...rightLane, meet, c(col, row + 2)];
      // Only on bare ground, and not beside another road (it would join it instead).
      if (all.some((cell) => road.has(cell) || around(cell).some((n) => road.has(n) && !mine.has(n)))) return false;
      // Nor beside this road's own hexes, but where it leaves from.
      if (all.some((cell) => around(cell).some((n) => n !== at && mine.has(n)))) return false;
      const lane: number[] = [at];
      for (const cell of rightLane) {
        lane.push(cell);
        road.add(cell);
        cells.push(cell);
        mine.add(cell);
      }
      lane.push(meet);
      lanes.push(lane);
      for (const cell of leftLane) {
        mine.add(cell);
        lay(path, cell);
      }
      at = meet;
      mine.add(at);
      lay(path, at);
      return true;
    };
    /**
     * May this road take `cell` next: on the field, in columns low to high, and touching none of
     * itself but the hex it steps from and the one before that (three hexes meet at every corner,
     * so any turn touches the hex before it; anything further back would be a short cut).
     */
    const free = (cell: number, low: number, high: number) => {
      const before = path.length >= 2 ? path[path.length - 2]! : -1;
      return cell >= 0 && cell % COLS >= low && cell % COLS <= high && !mine.has(cell) && around(cell).every((n) => n === at || n === before || !mine.has(n));
    };
    /**
     * Wind down between columns low and high to row `until`, the hex way: sweeping towards one
     * side on the slant (legs of two or three hexes) and across that way (two to four), every leg
     * turning 60° or 120° from the last, and back the other way on reaching the
     * side: switchbacks. Sometimes a split round a hex.
     */
    const wind = (low: number, high: number, until: number, splits: number) => {
      let last: Dir | null = null;
      let right = colOf() - low < high - colOf();
      for (let guard = 0; guard < 400 && !done && rowOf() < until; guard++) {
        // At the side it was going to (or as near as it can get): turn back.
        if (right ? colOf() >= high - (high - low > 3 ? 1 : 0) : colOf() <= low + (high - low > 3 ? 1 : 0)) right = !right;
        if (until - rowOf() >= 4 && rand() < splits && split(low, high)) {
          last = null;
          continue;
        }
        const slant: Dir = right ? "DR" : "DL";
        const across: Dir = right ? "E" : "W";
        const weight = (d: Dir) => (d === slant ? 3 : d === across ? 4 : d === "DL" || d === "DR" ? 1 : 0);
        const ways = DIRS.filter((d) => weight(d) > 0 && d !== last && !(last && REVERSE[last] === d) && free(hexStep(at, d), low, high));
        if (!ways.length) {
          // Boxed in: straight down (always new ground, never back up), and try the other way.
          stepTo(below(at));
          last = null;
          right = !right;
          continue;
        }
        let roll = rand() * ways.reduce((sum, d) => sum + weight(d), 0);
        const d = ways.find((w) => (roll -= weight(w)) < 0) ?? ways[0]!;
        const legs = d === "DL" || d === "DR" ? pick(2, 3) : pick(2, 4);
        for (let k = 0; k < legs && !done; k++) {
          const next = hexStep(at, d);
          if (!free(next, low, high) || Math.floor(next / COLS) > until) break;
          stepTo(next);
        }
        last = d;
      }
    };
    // The top half, in its own band; the bottom half across the whole width.
    wind(lo, hi, merge, 0.12);
    if (!done) wind(0, COLS - 1, ROWS - 3, 0.12);
    // The last stretch: on the slant towards the gate, then along the bottom row to it (another
    // road has nearly always joined by now; if not, this takes it there too).
    for (let guard = 0; guard < 40 && !done && rowOf() < ROWS - 1; guard++) {
      const d: Dir = colOf() > gateCol ? "DL" : colOf() < gateCol ? "DR" : rand() < 0.5 ? "DL" : "DR";
      const next = hexStep(at, d);
      stepTo(next >= 0 && !mine.has(next) ? next : below(at));
    }
    while (!done && colOf() !== gateCol) stepTo(at + (gateCol > colOf() ? 1 : -1));
  });
  return { cells, entries, exit, paths: [...paths, ...lanes] };
}

/** A road as points to walk: in above its first cell, through every cell's middle. */
function waypoints(path: readonly number[], s?: BulwarkState): [number, number][] {
  const pts = path.map(cellCentre);
  const [fx, fy] = pts[0]!;
  const out: [number, number][] = s && s.entries.includes(path[0]!) ? [[fx, fy - CELL], ...pts] : pts;
  if (s && path[path.length - 1] === s.exit) {
    const [lx, ly] = pts[pts.length - 1]!;
    out.push([lx, ly + CELL]);
  }
  return out;
}
/** Where a flyer comes in and where it goes out: over its way in, and under the gate. */
function flight(s: BulwarkState, entry: number): { from: [number, number]; to: [number, number]; length: number } {
  const [ax, ay0] = cellCentre(entry);
  const [bx, by0] = cellCentre(s.exit);
  const from: [number, number] = [ax, ay0 - CELL];
  const to: [number, number] = [bx, by0 + CELL];
  return { from, to, length: Math.round(Math.sqrt((to[0] - from[0]) ** 2 + (to[1] - from[1]) ** 2)) };
}

// ---- Waves ---------------------------------------------------------------------------------------

/** What the wave after `wave - 1` holds: worked out when its clock starts, so it can be shown. */
function composeWave(s: BulwarkState, wave: number): Spawn[] {
  const rand = nextRandom(s);
  const spawns: Spawn[] = [];
  const row = (kind: CreepKind, count: number, gap: number, from: number) => {
    for (let i = 0; i < count; i++) spawns.push({ at: from + i * gap, kind });
    return from + count * gap;
  };
  if (wave % 10 === 0) {
    const end = row("grunt", 8 + Math.floor(wave / 2), 22, 0);
    row("boss", wave / 10 + (asc(s) >= 7 ? 1 : 0), 150, end + 40);
    row("runner", 6 + Math.floor(wave / 3), 16, end + 120);
  } else {
    const open = (Object.keys(CREEPS) as CreepKind[]).filter((k) => k !== "boss" && CREEPS[k].from <= wave && (!CREEPS[k].wild || wild(s)));
    const main = open[Math.floor(rand() * open.length)]!;
    const size: Record<CreepKind, number> = {
      grunt: 8 + wave, runner: 7 + wave, swarm: 16 + wave * 2, brute: 2 + Math.floor(wave / 3), flyer: 5 + Math.floor(wave / 2), boss: 0,
      saboteur: 6 + Math.floor(wave / 2), healer: 2 + Math.floor(wave / 4), bridger: 3 + Math.floor(wave / 4), gremlin: 4 + Math.floor(wave / 3), splitter: 5 + Math.floor(wave / 2), splitling: 0, mum: 0,
    };
    const gap: Record<CreepKind, number> = { grunt: 28, runner: 20, swarm: 9, brute: 70, flyer: 30, boss: 0, saboteur: 40, healer: 80, bridger: 70, gremlin: 45, splitter: 40, splitling: 20, mum: 200 };
    let end = row(main, size[main], Math.max(6, gap[main] - Math.floor(wave / 4)), 0);
    if (wave >= 4) {
      const side = open[Math.floor(rand() * open.length)]!;
      end = row(side, Math.round(size[side] / 2), Math.max(6, gap[side] - Math.floor(wave / 4)), Math.floor(end / 2));
    }
  }
  return spawns.sort((a, b) => a.at - b.at);
}

/**
 * Wild: the weather that comes with wave `wave` (none on a boss wave, or before the third), and what
 * it does to the wave: Ryan's mum takes the wave over; a gold rush packs it twice as thick. The
 * nemesis, if one got through, leads the wave.
 */
function wildWave(s: BulwarkState, wave: number, spawns: Spawn[]): { spawns: Spawn[]; weather: BulwarkWeather | null } {
  const rand = nextRandom(s);
  let weather: BulwarkWeather | null = null;
  if (wave >= 3 && wave % 10 !== 0 && rand() < (asc(s) >= 5 ? 0.45 : 0.3)) weather = BULWARK_WEATHERS[Math.floor(rand() * BULWARK_WEATHERS.length)]!;
  let out = spawns;
  if (weather === "mum") out = Array.from({ length: 2 + Math.floor(wave / 6) }, (_, i) => ({ at: i * 200, kind: "mum" as CreepKind }));
  else if (weather === "rush") out = spawns.map((sp) => ({ ...sp, at: Math.floor(sp.at / 2) }));
  if (s.nemesis) out = [{ at: 0, kind: s.nemesis.kind, nemesis: true }, ...out.map((sp) => ({ ...sp, at: sp.at + 30 }))];
  return { spawns: out, weather };
}

/** "12 grunts, 6 runners". */
function preview(spawns: readonly Spawn[], s?: BulwarkState): string {
  const count = new Map<CreepKind, number>();
  for (const sp of spawns) if (!sp.nemesis) count.set(sp.kind, (count.get(sp.kind) ?? 0) + 1);
  const words = [...count].map(([kind, n]) => (n === 1 ? `1 ${kind}` : `${n} ${CREEPS[kind].plural}`));
  if (s?.nemesis && spawns.some((sp) => sp.nemesis)) words.unshift(`${s.nemesis.name} is back`);
  return words.join(", ");
}

/** What a wave brings, kind by kind in the order they first come, for the screens to picture: the nemesis by name. */
function coming(spawns: readonly Spawn[], s: BulwarkState): { kind: string; count: number; tone: string; label?: string }[] {
  const out: { kind: string; count: number; tone: string; label?: string }[] = [];
  for (const sp of spawns) {
    const name = sp.nemesis && s.nemesis ? s.nemesis.name : undefined;
    const have = out.find((o) => o.kind === sp.kind && o.label === name);
    if (have) have.count++;
    else out.push({ kind: sp.kind, count: 1, tone: CREEPS[sp.kind].tone, ...(name ? { label: name } : {}) });
  }
  return out;
}

const sendBonus = (s: BulwarkState) => (s.next ? Math.max(0, Math.floor(((s.next.at - s.tick) * (4 + s.next.wave)) / (RATE * 4))) : 0);
/** Seats still in the game: in Rivals, those with lives left; otherwise everyone. */
const playing = (s: BulwarkState) => Array.from({ length: s.seats }, (_, seat) => seat).filter((seat) => !rivals(s) || s.livesBy[seat]! > 0);

function startWave(s: BulwarkState, early: boolean, seat = 0) {
  if (!s.next) return;
  const mid: [number, number] = [W / 2, H / 2];
  if (early) {
    const bonus = sendBonus(s);
    if (bonus > 0) {
      earn(s, seat, bonus);
      s.scores[seat] = s.scores[seat]! + bonus * 5;
      say(s, "send", ...mid, { seat, amount: bonus, text: `Sent early +${bonus}` });
    }
  }
  if (s.wave > 0) {
    // A wave seen off: pay for the bank, and points for everyone still watching the gate.
    const pay = has(s, "compound") ? 0 : 20 + 5 * s.wave;
    for (const who of rivals(s) ? playing(s) : [0]) earn(s, who, pay);
    const share = s.wave * 50;
    s.scores = s.scores.map((n, who) => (rivals(s) && s.livesBy[who]! <= 0 ? n : n + share));
    if (pay > 0) say(s, "pay", W / 2, H - 1000, { amount: pay, text: `Wave ${s.wave} held +${pay}` });
    // Gold mines pay whoever built them.
    for (const t of s.towers) {
      if (t.kind !== "mine") continue;
      const dug = levelOf(t).extra;
      earn(s, t.seat, dug);
      say(s, "mined", ...centre(t.col, t.row), { amount: dug, text: `+${dug}`, tone: "gold", seat: t.seat });
    }
    // Wild: a boss wave held, and three mutators to choose between (one still on offer is taken as is).
    if (wild(s) && s.wave % 10 === 0) {
      if (s.offer) pickMutator(s, 0, -1);
      const left = BULWARK_MUTATORS.filter((m) => !s.mutators.includes(m));
      const rand = nextRandom(s);
      const offer: BulwarkMutator[] = [];
      while (offer.length < 3 && left.length) offer.push(left.splice(Math.floor(rand() * left.length), 1)[0]!);
      if (offer.length) {
        s.offer = offer;
        say(s, "offer", ...mid, { text: "Pick a mutator" });
      }
    }
    // Overclock's upkeep.
    if (has(s, "overclock")) {
      const by = new Map<number, number>();
      for (const t of s.towers) by.set(rivals(s) ? t.seat : 0, (by.get(rivals(s) ? t.seat : 0) ?? 0) + 2);
      for (const [who, owed] of by) earn(s, who, -owed);
      if (by.size) say(s, "upkeep", W / 2, H - 850, { amount: [...by.values()].reduce((a, b) => a + b, 0), text: "Upkeep" });
    }
  }
  if (s.rules.interest && asc(s) < 6 && s.next.wave > 1) {
    for (const who of rivals(s) ? playing(s) : [0]) {
      const bank = purse(s, who);
      const earned = has(s, "compound") ? Math.min(300, Math.floor((bank * 2) / 25)) : Math.min(150, Math.floor(bank / 25));
      if (earned > 0) {
        earn(s, who, earned);
        say(s, "interest", W / 2, H - 700, { amount: earned, text: `Interest +${earned}`, ...(rivals(s) ? { seat: who } : {}) });
      }
    }
  }
  settleContract(s);
  settleStreak(s);
  s.wave = s.next.wave;
  // Rivals: every seat still in gets its own copy of the wave, at its own way in.
  const spawns = rivals(s) ? s.next.spawns.flatMap((sp) => playing(s).map((owner) => ({ ...sp, owner }))) : s.next.spawns;
  s.queue = spawns.map((sp) => ({ ...sp, at: s.tick + 1 + sp.at }));
  if (wild(s)) {
    s.weather = s.next.weather ?? null;
    if (s.weather) {
      say(s, s.weather, ...mid, { text: BULWARK_WEATHER[s.weather].label, tone: BULWARK_WEATHER[s.weather].tone });
      if (s.weather === "quake") quake(s);
    }
  }
  s.next = null;
  offerContract(s);
  s.banner = { text: s.wave % 10 === 0 ? "Boss wave" : s.weather ? `Wave ${s.wave} · ${BULWARK_WEATHER[s.weather].label}` : `Wave ${s.wave}`, until: s.tick + 110 };
  say(s, "wave", ...mid, { amount: s.wave });
  if (!s.cleared && s.wave >= BULWARK_ASCENSION_CLEAR) {
    s.cleared = true;
    say(s, "cleared", ...mid, { amount: asc(s), text: asc(s) ? `Ascension ${asc(s)} cleared` : "Wave 30: ascension unlocked" });
  }
}

/** A mutator taken (number `i` of the three on offer) by `seat` (-1: nobody chose, so the first). */
function pickMutator(s: BulwarkState, i: number, seat: number) {
  if (!s.offer) return;
  const m = s.offer[clamp(i, 0, s.offer.length - 1)]!;
  const before = toughOf(s);
  s.mutators.push(m);
  s.offer = null;
  // What towers can take changes with it, in proportion.
  const after = toughOf(s);
  if (after !== before) {
    for (const t of s.towers) {
      t.maxHp = hpAt(s, t.kind, t.level);
      t.hp = Math.max(1, Math.min(t.maxHp, Math.round((t.hp * after) / before)));
    }
  }
  say(s, "mutator", W / 2, H / 2, { text: BULWARK_MUTATOR[m].label, tone: BULWARK_MUTATOR[m].tone, ...(seat >= 0 ? { seat } : {}) });
}

/**
 * Wild's earthquake: every tower shaken (a fifth of what it can take, never down), and the ground
 * cracks open up to two hexes of new road, each a bare hex between two road hexes far apart on the
 * way down (a short cut that wasn't there).
 */
function quake(s: BulwarkState) {
  for (const t of s.towers) t.hp = Math.max(1, t.hp - Math.floor(t.maxHp / 5));
  const rand = nextRandom(s);
  const w = waysOf(s);
  const cracks: number[] = [];
  for (let cell = 0; cell < COLS * ROWS; cell++) {
    if (w.road[cell] || w.tower[cell]! >= 0) continue;
    const roads = around(cell).filter((n) => w.road[n] && w.goal[n]! < FAR);
    if (roads.length < 2) continue;
    const far = Math.max(...roads.map((n) => w.goal[n]!)) - Math.min(...roads.map((n) => w.goal[n]!));
    if (far >= 4) cracks.push(cell);
  }
  for (let i = 0; i < 2 && cracks.length; i++) {
    const cell = cracks.splice(Math.floor(rand() * cracks.length), 1)[0]!;
    s.laid.push(cell);
    say(s, "laid", ...cellCentre(cell), { amount: 0, text: "Crack!" });
  }
  groundChanged(s);
  say(s, "quake", W / 2, H / 2, { amount: cracks.length });
}

function spawn(s: BulwarkState, kind: CreepKind, more: { owner?: number; nemesis?: boolean } = {}) {
  if (s.creeps.length >= MAX_CREEPS) return;
  const base = CREEPS[kind];
  const n = s.wave - 1;
  // Tougher every wave, and faster than the gold comes in: sooner or later the gate falls.
  const tough = (s.rules.toughness * (100 + 10 * asc(s))) / 100;
  let hp = Math.max(1, Math.round((base.hp * (100 + 12 * n + 2 * n * n) * tough) / 10_000));
  let bounty = base.bounty + Math.floor((base.bounty * n) / 12);
  let pace = 100;
  if (has(s, "small")) (hp = Math.max(1, Math.round((hp * 70) / 100)), (pace += 30));
  if (has(s, "fatcats")) (hp = Math.round((hp * 125) / 100), (bounty = Math.round((bounty * 150) / 100)));
  if (s.weather === "rush") (bounty *= 3, (pace += 50));
  if (asc(s) >= 9) pace += 10;
  if (kind === "mum") hp *= 6;
  // Each comes in at the next way in, round and round (in Rivals, its seat's own).
  const door = more.owner !== undefined ? laneOf(s, more.owner) : s.spawned++ % s.entries.length;
  const entry = s.entries[door]!;
  const [ex, ey] = cellCentre(entry);
  const fy = ey - CELL;
  const c: Creep = {
    id: s.nextId++, kind, d: 0, hp, max: hp, slow: 0, slowTo: 10, bounty,
    x: ex, y: fy, door, fx: ex, fy, to: kind === "flyer" ? -1 : entry, part: 0, hold: 0, smash: siege(s) ? smashOf(s, kind) : 0,
  };
  // Wild: now and then an elite, with a gift, worth twice the gold.
  if (wild(s) && s.wave >= BULWARK_ELITE_FROM && !more.nemesis && kind !== "boss" && kind !== "mum" && kind !== "splitling") {
    const rand = nextRandom(s);
    if (rand() * 100 < eliteChance(s.wave)) {
      const elite = BULWARK_ELITES[Math.floor(rand() * BULWARK_ELITES.length)]!;
      c.elite = elite;
      c.bounty *= 2;
      if (elite === "shielded") c.shield = SHIELD_HITS;
      if (elite === "swift") pace += 40;
      if (elite === "armoured" || elite === "regen") c.hp = c.max = Math.round((hp * 130) / 100);
    }
  }
  if (pace !== 100) c.pace = pace;
  if (more.owner !== undefined) c.owner = more.owner;
  if (more.nemesis && s.nemesis) {
    // The nemesis: much more in it, worth much more, with a name and a hat for every time it got through.
    c.hp = c.max = hp * (2 + s.nemesis.rank);
    c.bounty = bounty * (5 + s.nemesis.rank);
    c.name = s.nemesis.name;
    c.rank = s.nemesis.rank;
    say(s, "nemesis", ex, ey, { text: `${s.nemesis.name} is back`, amount: s.nemesis.rank });
  }
  s.creeps.push(c);
}

// ---- The ways down ------------------------------------------------------------------------------
//
// Every walker, in both modes, walks from hex to hex of road (the roads as laid, and in Siege any
// the waves lay) towards the gate, the way a shared map of distances says. The maps are worked out
// once each time the ground changes (`ways` goes up) and kept beside the state, never in it, so
// nothing is worked out per creep per tick:
//
//   - `walk`: hexes to the gate for one who goes round towers. A tower on a road hex blocks it.
//   - `smash` (Siege, one for each kind that smashes): ticks to the gate for one who may go through
//     a tower instead, a tower costing the ticks it takes that kind to knock it down. It goes
//     through only where that is quicker than going round.
//   - `goal`: hexes to the gate along road, towers or not: how near the gate a walker is, for the
//     towers to pick the one furthest along.
//
// A walker only ever steps to a hex strictly nearer the gate by its own map, so it can't go back and
// forth. Where two are equally near (the two lanes round a hex, say), which it takes is settled by
// its number and where it is, so the waves spread over both. A tower can't go up where it would
// leave a way in, or a walker that can't smash, with no road to the gate (and in Classic not on road
// at all), so nobody is ever stuck and every game can end.

const FAR = 1_000_000_000;
/** Siege's rules: in Siege, and in Wild, which is Siege and more. */
const siege = (s: BulwarkState) => s.rules.mode === "siege" || s.rules.mode === "wild";
/** Ticks a kind takes to lay a hex of road, and the most it lays in one go: a bridger lays short planks, fast. */
const layTicks = (kind: CreepKind) => (kind === "bridger" ? 80 : BULWARK_ROAD_TICKS);
const reachOf = (kind: CreepKind) => (kind === "bridger" ? 2 : BULWARK_ROAD_REACH);
/** Ticks it takes a kind to knock a tower with `hp` down, a blow every SMASH_COOL. */
const smashTicks = (hp: number, blow: number) => Math.ceil(hp / Math.max(1, blow)) * SMASH_COOL;

interface Ways {
  ways: number;
  road: Uint8Array;
  tower: Int32Array;
  walk: Int32Array;
  goal: Int32Array;
  smash: Map<CreepKind, Int32Array>;
}
const kept = new WeakMap<BulwarkState, Ways>();

/** Hexes to the gate, one a step, over road hexes `open` says may be walked. */
function stepsToGate(s: BulwarkState, road: Uint8Array, open: (cell: number) => boolean): Int32Array {
  const dist = new Int32Array(COLS * ROWS).fill(FAR);
  if (!open(s.exit)) return dist;
  dist[s.exit] = 0;
  const queue = [s.exit];
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!;
    for (const n of around(at)) {
      if (!road[n] || dist[n] !== FAR || !open(n)) continue;
      dist[n] = dist[at]! + 1;
      queue.push(n);
    }
  }
  return dist;
}

/** Ticks to the gate for a kind that smashes, towers costing what they take to knock down. */
function ticksToGate(s: BulwarkState, road: Uint8Array, tower: Int32Array, kind: CreepKind): Int32Array {
  const dist = new Int32Array(COLS * ROWS).fill(FAR);
  const done = new Uint8Array(COLS * ROWS);
  // dist[c]: ticks from the middle of c (anything that stood on c already down) to out through the
  // gate. Stepping from n into its neighbour m costs `entering(m)`: the walk, and the tower on m.
  dist[s.exit] = Math.ceil(CELL / CREEPS[kind].speed);
  // A plain Dijkstra: 187 hexes, so picking the nearest by looking at them all is cheap enough.
  for (;;) {
    let at = -1;
    for (let c = 0; c < dist.length; c++) if (!done[c] && road[c] && dist[c]! < FAR && (at < 0 || dist[c]! < dist[at]!)) at = c;
    if (at < 0) break;
    done[at] = 1;
    const into = dist[at]! + entering(s, tower, kind, at);
    for (const n of around(at)) if (road[n] && !done[n] && into < dist[n]!) dist[n] = into;
  }
  return dist;
}
/** Ticks for a kind that smashes to step into `cell`'s middle: the walk, and knocking down what stands there. */
function entering(s: BulwarkState, tower: Int32Array, kind: CreepKind, cell: number): number {
  const walk = Math.ceil(CELL / CREEPS[kind].speed);
  const t = tower[cell]!;
  return t >= 0 ? walk + smashTicks(s.towers[t]!.hp, smashOf(s, kind)) : walk;
}

/** What a kind's blow does on this wave: a little more every wave, like everything else. */
const smashOf = (s: BulwarkState, kind: CreepKind) => {
  const n = Math.max(0, s.wave - 1);
  return Math.round((CREEPS[kind].smash * (100 + 6 * n)) / 100);
};

function waysOf(s: BulwarkState): Ways {
  const have = kept.get(s);
  if (have && have.ways === s.ways) return have;
  const road = new Uint8Array(COLS * ROWS);
  for (const c of s.road) road[c] = 1;
  for (const c of s.laid) road[c] = 1;
  const tower = new Int32Array(COLS * ROWS).fill(-1);
  // Spikes are walked over: they don't stand in anyone's way.
  s.towers.forEach((t, i) => t.kind !== "trap" && (tower[t.row * COLS + t.col] = i));
  const ways: Ways = {
    ways: s.ways,
    road,
    tower,
    walk: stepsToGate(s, road, (c) => tower[c]! < 0),
    goal: stepsToGate(s, road, () => true),
    smash: new Map(),
  };
  if (siege(s)) for (const kind of Object.keys(CREEPS) as CreepKind[]) if (CREEPS[kind].smash > 0) ways.smash.set(kind, ticksToGate(s, road, tower, kind));
  kept.set(s, ways);
  return ways;
}
/** The ground changed: work the ways down out again when next they are wanted. */
const groundChanged = (s: BulwarkState) => void (s.ways++, kept.delete(s));
/** Does building (or selling) one of these change the ways down? In Siege anything; in Classic only a wall. */
const shiftsGround = (s: BulwarkState, kind: TowerKind) => siege(s) || kind === "wall";

/** The hex a walker is on or walking into (−1 for one going out through the gate, and for a flyer). */
const hexOf = (c: Creep) => (c.kind !== "flyer" && c.to >= 0 ? c.to : -1);

/**
 * Would a tower on `cell` leave a way down? Every way in must still reach the gate, and so must the
 * hex every walker that can't smash is on or walking to.
 */
function leavesAWay(s: BulwarkState, cell: number): boolean {
  const w = waysOf(s);
  const walk = stepsToGate(s, w.road, (c) => c !== cell && w.tower[c]! < 0);
  if (s.entries.some((e) => walk[e]! >= FAR)) return false;
  for (const c of s.creeps) {
    if (c.kind === "flyer" || c.smash > 0) continue;
    const sq = hexOf(c);
    if (sq >= 0 && walk[sq]! >= FAR) return false;
  }
  return true;
}

/** A hex is taken by a walker standing on or walking into it. */
const trodden = (s: BulwarkState, cell: number) =>
  s.creeps.some((c) => c.kind !== "flyer" && (hexOf(c) === cell || (c.y >= TOP - ROW_STEP && hexAt(c.x, c.y) === cell)));

// ---- Roadworks: A* ---------------------------------------------------------------------------
//
// A kind that lays road plans its way to the gate by A*, over (hex, hexes of new road laid so far).
// Every step is priced in ticks: walking into a road hex takes the walk; laying a bare hex takes
// BULWARK_ROAD_TICKS stood on the hex before it (counted at a share, BULWARK_ROAD_SHARE, since the
// whole wave walks it after), then the walk onto it. On top of that, time spent
// where towers reach is priced by the hurt they would do in it (DREAD ticks a point), so a way
// round a kill zone can beat the straight one. The guess of what is left, hexes to the gate times
// the walk, never comes to more than the real price, so the way A* finds is the cheapest there is.
// It digs only when that way, new road and old, is cheaper than the cheapest along the road there
// is now, priced the same way.

/** Ticks a point of hurt is worth to a road-layer weighing one way against another. */
export const BULWARK_ROAD_DREAD = 20;
const DREAD = BULWARK_ROAD_DREAD;
/**
 * Road laid is road for the whole wave behind, so a road-layer counts only this share of the time
 * laying takes (1 in BULWARK_ROAD_SHARE). The hurt it takes standing there laying it is its own, and
 * counts in full.
 */
export const BULWARK_ROAD_SHARE = 4;
/** How much hurt the towers do in each hex, in points every 256 ticks, by the level each is at. */
const dangers = new WeakMap<BulwarkState, { key: string; d: Int32Array }>();
function danger(s: BulwarkState): Int32Array {
  // The same until the ground, the weather or the mutators change: kept beside the state, like the ways.
  const key = `${s.ways}|${s.towers.length}|${s.weather}|${s.mutators.join()}`;
  const have = dangers.get(s);
  if (have?.key === key) return have.d;
  const d = new Int32Array(COLS * ROWS);
  dangers.set(s, { key, d });
  const by = towersByCell(s);
  for (const t of s.towers) {
    const level = stat(s, t, by);
    if (level.dmg <= 0) continue;
    const rate = Math.round((level.dmg * 256) / level.cool);
    const home = t.row * COLS + t.col;
    for (let c = 0; c < d.length; c++) if (hexDistance(home, c) <= level.range) d[c] = d[c]! + rate;
  }
  return d;
}
/** The price, in ticks, of spending `ticks` in hex `cell`. */
const exposed = (d: Int32Array, cell: number, ticks: number) => ticks + Math.floor((ticks * d[cell]! * DREAD) / 256);

/** The price of laying a hex while standing on `cell`: a share of the time, and all the hurt. */
const layPrice = (d: Int32Array, cell: number, kind: CreepKind) =>
  Math.ceil(layTicks(kind) / BULWARK_ROAD_SHARE) + Math.floor((layTicks(kind) * d[cell]! * DREAD) / 256);

/** The cheapest way to the gate for a road-layer from road hex `here`, laying at most `reach` hexes: its price, and the hexes in order (not `here`). */
function aStar(s: BulwarkState, w: Ways, d: Int32Array, here: number, behind: number, reach: number, kind: CreepKind, bare: (cell: number) => boolean): { price: number; path: number[] } | null {
  const walk = Math.ceil(CELL / CREEPS[kind].speed);
  const layers = reach + 1;
  const node = (cell: number, laid: number) => cell * layers + laid;
  const best = new Int32Array(COLS * ROWS * layers).fill(FAR);
  const back = new Int32Array(COLS * ROWS * layers).fill(-1);
  const closed = new Uint8Array(COLS * ROWS * layers);
  const guess = (cell: number) => hexDistance(cell, s.exit) * walk;
  // A binary heap of [f, order, node]: lowest f first, then the first found, so it is the same every time.
  const heap: number[][] = [];
  let order = 0;
  const push = (f: number, n: number) => {
    const item = [f, order++, n];
    let i = heap.push(item) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]![0]! < f || (heap[p]![0]! === f && heap[p]![1]! < item[1]!)) break;
      heap[i] = heap[p]!;
      i = p;
    }
    heap[i] = item;
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= heap.length) break;
        const r = l + 1;
        const c = r < heap.length && (heap[r]![0]! < heap[l]![0]! || (heap[r]![0]! === heap[l]![0]! && heap[r]![1]! < heap[l]![1]!)) ? r : l;
        if (last[0]! < heap[c]![0]! || (last[0]! === heap[c]![0]! && last[1]! < heap[c]![1]!)) break;
        heap[i] = heap[c]!;
        i = c;
      }
      heap[i] = last;
    }
    return top;
  };
  const start = node(here, 0);
  best[start] = 0;
  push(guess(here), start);
  while (heap.length) {
    const [, , n] = pop() as [number, number, number];
    if (closed[n]) continue;
    closed[n] = 1;
    const at = Math.floor(n / layers);
    const laid = n % layers;
    if (at === s.exit) {
      const path: number[] = [];
      for (let m = n; m !== start; m = back[m]!) path.unshift(Math.floor(m / layers));
      return { price: best[n]!, path };
    }
    for (const g of around(at)) {
      if (g === behind) continue;
      let price: number;
      let next: number;
      if (w.road[g] && w.tower[g]! < 0) {
        price = best[n]! + exposed(d, g, walk);
        next = node(g, laid);
      } else if (laid < reach && bare(g)) {
        price = best[n]! + layPrice(d, at, kind) + exposed(d, g, walk);
        next = node(g, laid + 1);
      } else continue;
      if (closed[next] || price >= best[next]!) continue;
      best[next] = price;
      back[next] = n;
      push(price + guess(g), next);
    }
  }
  return null;
}

/**
 * Roadworks. A kind that lays road, standing in the middle of road hex `here`, plans by A* the
 * cheapest way to the gate, priced in time and in the hurt the towers would do: along the road as it
 * is, or, when no other crew is at work, laying up to BULWARK_ROAD_REACH hexes of bare ground (no
 * tower, nobody else's roadworks) where that comes cheaper. Never back the way it came (`behind`).
 * The plan is the whole way, road it walks and ground it lays, in order; null when there is none.
 */
function planRoad(s: BulwarkState, me: Creep, here: number, behind: number, w: Ways): number[] | null {
  const taken = new Set<number>();
  let crews = 0;
  for (const c of s.creeps) {
    if (c === me || !c.plan) continue;
    const ground = c.plan.filter((p) => !w.road[p]);
    // Bridgers are a crew of their own: one of each kind at a time.
    if (ground.length && c.kind === me.kind) crews++;
    for (const p of ground) taken.add(p);
  }
  const bare = (cell: number) => !w.road[cell] && w.tower[cell]! < 0 && !taken.has(cell);
  const d = danger(s);
  const stay = aStar(s, w, d, here, behind, 0, me.kind, bare);
  if (crews >= BULWARK_ROAD_CREWS) return stay?.path ?? null;
  const dig = aStar(s, w, d, here, behind, reachOf(me.kind), me.kind, bare);
  return (dig && (!stay || dig.price < stay.price) ? dig : stay)?.path ?? null;
}

/** The hex a road-layer is laying, or is on its way to lay: the first of its plan that isn't road yet. */
function worksOf(c: Creep, road: Uint8Array): number | undefined {
  return c.plan?.find((cell) => !road[cell]);
}

/** A tower knocked down: gone, every trace of it, and the ground changes. Nothing is paid back. */
function wreck(s: BulwarkState, t: Tower) {
  const [x, y] = centre(t.col, t.row);
  s.towers = s.towers.filter((o) => o !== t);
  groundChanged(s);
  say(s, "tower-down", x, y, { seat: t.seat, tone: TOWERS[t.kind].tone, text: `${TOWERS[t.kind].label} lost`, amount: t.level });
}

/** A blow at a tower. */
function strike(s: BulwarkState, c: Creep, t: Tower) {
  if (c.smash <= 0) return;
  c.hold = SMASH_COOL;
  t.hp = Math.max(0, t.hp - c.smash);
  const [x, y] = centre(t.col, t.row);
  say(s, "struck", c.x, c.y, { to: [x, y], amount: Math.round((t.hp * 1000) / t.maxHp), tone: TOWERS[t.kind].tone });
  if (t.hp <= 0) wreck(s, t);
}

/** A number from 0 to n − 1 settled by who and where: which of two equal ways a walker takes. */
const choose = (c: Creep, here: number, n: number) => ((Math.imul(c.id, 2654435761) ^ Math.imul(here + 1, 40503)) >>> 0) % n;

/**
 * A walker in the middle of hex `here` decides where next: the next hex of its roadworks, or a hex
 * strictly nearer the gate by its own map. Returns the hex to walk to, -1 for out through the gate,
 * or null to stay where it is this tick (laying road, smashing what is in the way, or, which the
 * rules above keep from ever happening, nowhere to go).
 */
function decide(s: BulwarkState, c: Creep, here: number): number | null {
  const w = waysOf(s);
  const data = CREEPS[c.kind];
  // Road-layers (Siege) go by their own plan: planned again at a hex's middle when the ground has
  // changed since, unless it is part way through laying a hex.
  if (siege(s) && data.roadworks && (!c.plan?.length || (c.planned !== s.ways && w.road[c.plan[0]!]))) {
    const digging = c.plan?.some((p) => !w.road[p]) ?? false;
    const from = hexAt(c.fx, c.fy);
    const plan = planRoad(s, c, here, from === here ? -1 : from, w);
    c.plan = plan?.length ? plan : undefined;
    c.planned = c.plan ? s.ways : undefined;
    c.work = c.plan ? layTicks(c.kind) : undefined;
    const at = worksOf(c, w.road);
    if (at !== undefined && !digging) say(s, "roadworks", ...cellCentre(at), { amount: c.plan!.filter((p) => !w.road[p]).length });
  }
  if (c.plan?.length) {
    const next = c.plan[0]!;
    if (w.tower[next]! >= 0 || !around(here).includes(next)) {
      // Built over, or it lost its place: give it up.
      c.plan = c.work = c.planned = undefined;
    } else if (w.road[next]) {
      c.plan.shift();
      if (!c.plan.length) c.plan = c.work = c.planned = undefined;
      else c.work = layTicks(c.kind);
      return next;
    } else {
      c.work = (c.work ?? layTicks(c.kind)) - 1;
      if (c.work > 0) return null;
      s.laid.push(next);
      groundChanged(s);
      say(s, "laid", ...cellCentre(next), { amount: c.plan.filter((p) => p !== next && !w.road[p]).length });
      return null; // walked onto next tick, once the ground is worked out again
    }
  }
  if (here === s.exit) return -1;
  if (siege(s)) {
    const own = wildStep(s, c, here, w);
    if (own !== undefined) return own;
  }
  const blow = c.smash;
  const map = blow > 0 ? w.smash.get(c.kind)! : w.walk;
  // Only ever a hex strictly nearer by its own map (so it can't go back and forth), and of those
  // the cheapest to step into and on from; between equals, its own choice.
  const cost = (n: number) => (blow > 0 ? entering(s, w.tower, c.kind, n) : 0) + map[n]!;
  const ways: number[] = [];
  for (const n of around(here)) {
    if (!w.road[n] || map[n]! >= FAR || (blow <= 0 && w.tower[n]! >= 0) || map[n]! >= map[here]!) continue;
    if (!ways.length || cost(n) < cost(ways[0]!)) ways.splice(0, ways.length, n);
    else if (cost(n) === cost(ways[0]!)) ways.push(n);
  }
  if (!ways.length) return null;
  const best = ways[ways.length > 1 ? choose(c, here, ways.length) : 0]!;
  const standing = w.tower[best]!;
  if (standing >= 0) {
    // In the way, and quicker to go through: knock it down first.
    if (c.hold <= 0) strike(s, c, s.towers[standing]!);
    return null;
  }
  return best;
}

/** The richest tower on the field, to a gremlin: bait looks worth 400 more than went into it. */
function richest(s: BulwarkState): Tower | null {
  let best: Tower | null = null;
  const worth = (t: Tower) => t.spent + (t.kind === "bait" ? 400 : t.kind === "mine" ? 200 : 0);
  for (const t of s.towers) if (!best || worth(t) > worth(best) || (worth(t) === worth(best) && t.id < best.id)) best = t;
  return best;
}

/** Among road hexes around `here` with no tower, those that bring `far` down the most (strictly); between equals, its own choice. */
function nearerBy(c: Creep, here: number, w: Ways, far: (cell: number) => number): number | null {
  const now = far(here);
  let best: number[] = [];
  let bestFar = now;
  for (const n of around(here)) {
    if (!w.road[n] || w.tower[n]! >= 0) continue;
    const f = far(n);
    if (f < bestFar) (best = [n]), (bestFar = f);
    else if (f === bestFar && best.length) best.push(n);
  }
  if (!best.length) return null;
  return best[best.length > 1 ? choose(c, here, best.length) : 0]!;
}

/**
 * Wild's walkers with minds of their own, at the middle of road hex `here`. Returns where to go (as
 * `decide` does), or undefined to go the usual way.
 *   - A saboteur near where a tower reaches digs in and goes three hexes underground, out of reach
 *     of everything and through towers too, by the road as laid; then it comes up (never on a
 *     tower) and can't dig again for four hexes.
 *   - A gremlin goes for the richest tower (bait looks richest of all), and from beside it steals
 *     gold every second, five times or until there is none; then it runs for the gate with it. Kill
 *     it to get the gold back.
 *   - A smasher with bait in reach (its lure) goes to it and stays smashing until it is down.
 */
function wildStep(s: BulwarkState, c: Creep, here: number, w: Ways): number | null | undefined {
  if (c.kind === "saboteur") {
    if ((c.under ?? 0) <= 0 && (c.dig ?? 0) <= 0) {
      const by = towersByCell(s);
      const watched = s.towers.some((t) => {
        const st = stat(s, t, by);
        return st.dmg > 0 && hexDistance(t.row * COLS + t.col, here) <= st.range + 1;
      });
      if (watched) {
        c.under = 3;
        say(s, "burrow", ...cellCentre(here), { tone: "brown" });
      }
    }
    if ((c.under ?? 0) > 0) {
      let next = -1;
      for (const n of around(here)) if (w.road[n] && w.goal[n]! < w.goal[here]! && (next < 0 || w.goal[n]! < w.goal[next]! || (w.goal[n] === w.goal[next] && n < next))) next = n;
      if (next < 0) return undefined;
      c.under = c.under! - 1;
      if (c.under <= 0) {
        if (w.tower[next]! >= 0) c.under = 1;
        else {
          c.under = undefined;
          c.dig = 4;
          say(s, "surface", ...cellCentre(next), { tone: "brown" });
        }
      }
      return next;
    }
    if ((c.dig ?? 0) > 0) c.dig = c.dig! - 1;
    return undefined;
  }
  if (c.kind === "gremlin" && (c.stolen ?? 0) < 99) {
    const target = richest(s);
    if (!target) return undefined;
    const home = target.row * COLS + target.col;
    if (hexDistance(here, home) <= 1) {
      if (c.hold <= 0) {
        const take = Math.min(purse(s, target.seat), 4 + s.wave);
        if (take > 0) {
          earn(s, target.seat, -take);
          c.pouch = (c.pouch ?? 0) + take;
          say(s, "steal", ...centre(target.col, target.row), { amount: take, text: `−${take}`, seat: target.seat });
        }
        c.stolen = (c.stolen ?? 0) + 1;
        c.hold = RATE;
        if (c.stolen >= 5 || purse(s, target.seat) <= 0) c.stolen = 99;
      }
      return null;
    }
    // By road (round towers), to the nearest hex beside it.
    const dist = new Int32Array(COLS * ROWS).fill(FAR);
    const queue: number[] = [];
    for (const n of around(home)) if (w.road[n] && w.tower[n]! < 0) (dist[n] = 0), queue.push(n);
    for (let i = 0; i < queue.length; i++) for (const n of around(queue[i]!)) if (w.road[n] && w.tower[n]! < 0 && dist[n] === FAR) (dist[n] = dist[queue[i]!]! + 1), queue.push(n);
    if (dist[here]! >= FAR) return undefined;
    return nearerBy(c, here, w, (n) => dist[n]!) ?? undefined;
  }
  if (c.smash > 0) {
    let bait: Tower | null = null;
    let baitD = FAR;
    for (const t of s.towers) {
      if (t.kind !== "bait") continue;
      const d = hexDistance(here, t.row * COLS + t.col);
      if (d <= levelOf(t).extra && (d < baitD || (d === baitD && bait && t.id < bait.id))) (bait = t), (baitD = d);
    }
    if (!bait) return undefined;
    if (baitD <= SMASH_REACH) return null;
    const home = bait.row * COLS + bait.col;
    return nearerBy(c, here, w, (n) => hexDistance(n, home)) ?? undefined;
  }
  return undefined;
}

/** A creep's speed this tick: its kind's, its pace, and frost. */
function speedOf(c: Creep): number {
  const base = c.pace ? Math.max(1, Math.round((CREEPS[c.kind].speed * c.pace) / 100)) : CREEPS[c.kind].speed;
  return c.slow > 0 ? Math.max(1, Math.floor((base * c.slowTo) / 10)) : base;
}

/** Where along a step a walker is: from (fx, fy) towards its hex, `part` of CELL. Exact in whole numbers. */
function onStep(c: Creep): [number, number] {
  const [tx, ty] = c.to >= 0 ? cellCentre(c.to) : [c.fx, c.fy + CELL];
  return [c.fx + Math.round(((tx - c.fx) * c.part) / CELL), c.fy + Math.round(((ty - c.fy) * c.part) / CELL)];
}

/** One tick of a walker. False once it is through the gate. */
function walk(s: BulwarkState, c: Creep): boolean {
  if (c.hold > 0) c.hold--;
  let budget = speedOf(c);
  for (let leg = 0; leg < 3 && budget > 0; leg++) {
    const go = Math.min(CELL - c.part, budget);
    c.part += go;
    budget -= go;
    if (c.part < CELL) break;
    // In the middle of the hex it was walking to (or out through the gate).
    if (c.to < 0) return false;
    [c.x, c.y] = cellCentre(c.to);
    const next = decide(s, c, c.to);
    if (next === null) {
      // Staying: it stands in the middle until it goes on.
      c.part = CELL;
      break;
    }
    c.fx = c.x;
    c.fy = c.y;
    c.to = next;
    c.part = 0;
  }
  if (c.part < CELL) [c.x, c.y] = onStep(c);
  // Smashers hit what they pass: the nearest tower on a hex beside theirs, without stopping.
  if (c.smash > 0 && c.hold <= 0) {
    const hex = hexAt(c.x, c.y);
    let near: Tower | null = null;
    let nearD = Infinity;
    // Bait first, whatever else is near.
    const baited = siege(s) && s.towers.some((t) => t.kind === "bait" && hexDistance(t.row * COLS + t.col, hex) <= SMASH_REACH);
    for (const t of s.towers) {
      const cell = t.row * COLS + t.col;
      if (hexDistance(cell, hex) > SMASH_REACH || (baited && t.kind !== "bait")) continue;
      const [x, y] = centre(t.col, t.row);
      const d = (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y);
      if (d < nearD || (d === nearD && near && t.id < near.id)) {
        near = t;
        nearD = d;
      }
    }
    if (near) strike(s, c, near);
  }
  // How near the gate, for the towers: further along is a bigger number.
  const w = waysOf(s);
  const sq = c.to >= 0 ? c.to : s.exit;
  const [sx, sy] = cellCentre(sq);
  const left = c.to < 0 ? 0 : (w.goal[sq]! >= FAR ? COLS * ROWS : w.goal[sq]!) * CELL;
  c.d = Math.max(0, 2 * COLS * ROWS * CELL - left - Math.abs(sx - c.x) - Math.abs(sy - c.y));
  return true;
}

/** One tick of a flyer: straight from over its way in to under the gate. False once it is through. */
function fly(s: BulwarkState, c: Creep): boolean {
  const { from, to, length } = flight(s, s.entries[c.door]!);
  c.part += speedOf(c);
  if (c.part >= length) return false;
  c.x = from[0] + Math.round(((to[0] - from[0]) * c.part) / length);
  c.y = from[1] + Math.round(((to[1] - from[1]) * c.part) / length);
  c.d = Math.max(0, 2 * COLS * ROWS * CELL - (length - c.part));
  return true;
}

// ---- Commands ------------------------------------------------------------------------------------

function obey(s: BulwarkState, seat: number, input: BulwarkInput) {
  const [x, y] = centre(input.col, input.row);
  const refuse = (text: string) => say(s, "nope", x, y, { seat, text });
  if (rivals(s) && s.livesBy[seat]! <= 0) return;
  if (input.cmd === "send") {
    if (s.next) startWave(s, true, seat);
    return;
  }
  if (input.cmd === "hero" || (input.cmd === "build" && input.kind === "ryan")) {
    if (!s.hero) return refuse("Ryan isn't here");
    s.hero.tx = x;
    s.hero.ty = y;
    s.hero.seat = seat;
    // One time in three he has something to say about it.
    if (nextRandom(s)() < 1 / 3) grumble(s);
    return;
  }
  if (input.cmd === "pick") {
    if (!s.offer) return refuse("Nothing to pick");
    pickMutator(s, input.col, seat);
    return;
  }
  if (input.cmd === "raid") return raid(s, seat, input.col);
  if (input.cmd === "power") return callPower(s, seat, input.power, input.row * COLS + input.col);
  if (input.cmd === "undo") {
    const back = undoable(s, seat);
    if (!back) return refuse("Nothing to take back");
    const [ux, uy] = centre(back.col, back.row);
    earn(s, seat, back.spent);
    s.towers = s.towers.filter((t) => t !== back);
    s.lastBuilt![seat] = null;
    if (shiftsGround(s, back.kind)) groundChanged(s);
    say(s, "sold", ux, uy, { seat, amount: back.spent, text: `+${back.spent}` });
    return;
  }
  const standing = towerAt(s, input.col, input.row);
  const kind = input.kind === "ryan" ? "dart" : input.kind;
  if (input.cmd === "build") {
    const cost = costOf(s, kind, 1);
    const cell = input.row * COLS + input.col;
    const lock = lockOf(s, kind);
    if (lock) return refuse(lock);
    const onRoad = waysOf(s).road[cell] === 1;
    if (onRoad && !BULWARK_BUILD_ON_ROAD[s.rules.mode] && !BULWARK_ROAD_KINDS.includes(kind)) return refuse(shopKinds(s).includes("wall") ? "Only walls and spikes go on the road" : "Only spikes go on the road");
    if (kind === "trap" && !onRoad) return refuse("Spikes go on the road");
    if (standing) return refuse("Something is there");
    if (!mayBuild(s, seat, cell)) return refuse(`That's ${who(s.zones[cell]! % s.seats)}'s side`);
    if (purse(s, seat) < cost) return refuse("Not enough gold");
    if (kind !== "trap" && (siege(s) || onRoad)) {
      if (trodden(s, cell)) return refuse("Something is in the way");
      if (onRoad && !leavesAWay(s, cell)) return refuse("That would close the way");
    }
    earn(s, seat, -cost);
    const hp = hpAt(s, kind, 1);
    const id = s.nextId++;
    s.towers.push({ id, kind, col: input.col, row: input.row, level: 1, cool: 0, spent: cost, seat, aim: 27000, hp, maxHp: hp });
    (s.lastBuilt ??= Array.from({ length: s.seats }, () => null))[seat] = { id, wave: s.wave };
    if (shiftsGround(s, kind)) groundChanged(s);
    breakContract(s, "frugal");
    say(s, "built", x, y, { seat, tone: TOWERS[kind].tone, level: 1 });
  } else if (input.cmd === "upgrade") {
    if (!standing) return refuse("Nothing there");
    if (rivals(s) && standing.seat !== seat) return refuse("Not yours");
    if (!TOWERS[standing.kind].levels[standing.level]) return refuse("As good as it gets");
    const cost = costOf(s, standing.kind, standing.level + 1);
    if (purse(s, seat) < cost) return refuse("Not enough gold");
    earn(s, seat, -cost);
    standing.level++;
    standing.spent += cost;
    // Stronger walls too: what it has taken stays taken.
    const hp = hpAt(s, standing.kind, standing.level);
    standing.hp += hp - standing.maxHp;
    standing.maxHp = hp;
    if (shiftsGround(s, standing.kind)) groundChanged(s);
    breakContract(s, "frugal");
    say(s, "upgraded", x, y, { seat, amount: standing.level, tone: TOWERS[standing.kind].tone, level: standing.level });
  } else if (input.cmd === "sell") {
    if (!standing) return refuse("Nothing there");
    if (rivals(s) && standing.seat !== seat) return refuse("Not yours");
    if (has(s, "thick")) return refuse("Thick walls: they can't be sold");
    // A tower that has been hurt sells for less: 70% of what went in, times what is left of it.
    const back = sellValue(standing, s);
    earn(s, seat, back);
    s.towers = s.towers.filter((t) => t !== standing);
    if (shiftsGround(s, standing.kind)) groundChanged(s);
    say(s, "sold", x, y, { seat, amount: back, text: `+${back}` });
  }
}
/** Kinds that change a wave without hitting anything: taken back only with nothing on the field. */
const QUIET_KINDS: TowerKind[] = ["wall", "bait", "beacon", "mine"];

/**
 * What `seat` can take back for all it cost: the last thing it built, if no wave has started since,
 * it hasn't hit anything (or, for a wall and the like, nothing is on the field), and it's whole.
 */
function undoable(s: BulwarkState, seat: number): Tower | null {
  const last = s.lastBuilt?.[seat];
  if (!last || last.wave !== s.wave || s.phase === "over") return null;
  const t = s.towers.find((x) => x.id === last.id);
  if (!t || t.used || t.hp < t.maxHp) return null;
  if (QUIET_KINDS.includes(t.kind) && s.creeps.some((c) => c.hp > 0)) return null;
  return t;
}

const sellValue = (t: Tower, s?: BulwarkState) => {
  const share = s && has(s, "pincher") ? 4 : 7;
  return t.hp >= t.maxHp ? Math.floor((t.spent * share) / 10) : Math.floor((t.spent * share * t.hp) / (10 * t.maxHp));
};

/** A power called down by `seat` (a meteor on `cell`). */
function callPower(s: BulwarkState, seat: number, power: BulwarkPower | undefined, cell: number) {
  const [x, y] = cellCentre(cell);
  if (!power) return say(s, "nope", x, y, { seat, text: "Which power?" });
  const p = BULWARK_POWER[power];
  const ready = s.ready?.[power]?.[seat] ?? 0;
  if (s.tick < ready) return say(s, "nope", x, y, { seat, text: `${p.label} in ${Math.ceil((ready - s.tick) / RATE)}s` });
  const cost = p.cost(Math.max(1, s.wave));
  if (purse(s, seat) < cost) return say(s, "nope", x, y, { seat, text: "Not enough gold" });
  earn(s, seat, -cost);
  s.ready ??= {};
  const by = (s.ready[power] ??= Array.from({ length: s.seats }, () => 0));
  by[seat] = s.tick + p.cool;
  if (power === "meteor") {
    (s.meteors ??= []).push({ cell, at: s.tick + BULWARK_METEOR_FALL, seat });
    say(s, "meteor", x, y, { seat, amount: BULWARK_METEOR_FALL, tone: p.tone });
  } else {
    for (const c of s.creeps) {
      c.slowTo = Math.min(c.slow > 0 ? c.slowTo : 10, c.kind === "boss" ? 6 : 3);
      c.slow = Math.max(c.slow, RATE * 4);
    }
    say(s, "blizzard", W / 2, H / 2, { seat, tone: p.tone, text: "Blizzard!" });
  }
}
/** How hard a meteor lands on this wave: about what a creep of the wave can take, and more. */
const meteorHit = (wave: number) => {
  const n = Math.max(0, wave - 1);
  return Math.round((150 * (100 + 12 * n + 2 * n * n)) / 100);
};
/** Meteors that are due land. */
function landMeteors(s: BulwarkState, hexes: Map<Creep, number>) {
  if (!s.meteors?.length) return;
  const due = s.meteors.filter((m) => m.at <= s.tick);
  if (!due.length) return;
  s.meteors = s.meteors.filter((m) => m.at > s.tick);
  const full = meteorHit(s.wave);
  for (const m of due) {
    let any = 0;
    let dealt = 0;
    for (const c of s.creeps) {
      if (c.hp <= 0 || c.under) continue;
      const d = hexDistance(m.cell, hexes.get(c)!);
      if (d > 2) continue;
      const was = c.hp;
      hurt(s, c, d <= 1 ? full : Math.floor(full / 2), true, m.seat);
      dealt += was - Math.max(0, c.hp);
      any++;
    }
    say(s, "meteor-hit", ...cellCentre(m.cell), { seat: m.seat, amount: any, tone: "orange", hurt: dealt });
  }
}

// ---- Wild's contracts ----------------------------------------------------------------------------

/** A contract of this kind, if it is the one on, can no longer be met. */
function breakContract(s: BulwarkState, kind: BulwarkContract) {
  const c = s.contract;
  if (!c || c.kind !== kind || c.broken) return;
  c.broken = true;
  say(s, "contract-broken", W / 2, H / 2 - 600, { text: `Contract broken: ${BULWARK_CONTRACT[kind].label}`, tone: "red" });
}
/** The wave that was on is over: its contract paid if it held. */
function settleContract(s: BulwarkState) {
  const c = s.contract;
  if (!c) return;
  if (c.kind === "quick" && (s.creeps.length || s.queue.length)) breakContract(s, "quick");
  if (!c.broken) {
    for (const who of rivals(s) ? playing(s) : [0]) earn(s, who, c.reward);
    s.scores = s.scores.map((n, who) => (rivals(s) && s.livesBy[who]! <= 0 ? n : n + c.reward * 5));
    say(s, "contract-paid", W / 2, H / 2 - 600, { amount: c.reward, text: `${BULWARK_CONTRACT[c.kind].label} +${c.reward}`, tone: "gold" });
  }
  s.contract = null;
}
/** Wild: gold for each wave in a row held with nothing through, this many per wave of the streak, up to ten. */
export const BULWARK_STREAK_GOLD = 4;
/** Wild: the wave that was on is over: held with nothing through, the streak grows and pays. */
function settleStreak(s: BulwarkState) {
  if (!wild(s) || s.wave <= 0) return;
  if (s.leakedThisWave) {
    s.leakedThisWave = false;
    return;
  }
  s.streak = (s.streak ?? 0) + 1;
  const gold = BULWARK_STREAK_GOLD * Math.min(10, s.streak);
  for (const who of rivals(s) ? playing(s) : [0]) earn(s, who, gold);
  s.scores = s.scores.map((n, who) => (rivals(s) && s.livesBy[who]! <= 0 ? n : n + gold * 5));
  say(s, "streak", W / 2, H / 2 - 400, { amount: s.streak, text: `Perfect ×${s.streak} +${gold}`, tone: "gold" });
}

/** Wild: a contract for the wave starting now (from the third, never a boss's), one time in two. */
function offerContract(s: BulwarkState) {
  if (!wild(s) || s.wave < 3 || s.wave % 10 === 0) return;
  const rand = nextRandom(s);
  if (rand() < 0.5) return;
  const kind = BULWARK_CONTRACTS[Math.floor(rand() * BULWARK_CONTRACTS.length)]!;
  s.contract = { kind, reward: 30 + 10 * s.wave, broken: false, until: s.tick + RATE * QUICK_SECONDS };
  say(s, "contract", W / 2, H / 2 - 600, { text: `Contract: ${BULWARK_CONTRACT[kind].label}`, amount: s.contract.reward, tone: "gold" });
}

/** What a raid costs on this wave. */
const raidCost = (s: BulwarkState) => 60 + 6 * s.wave;
/** How many runners a raid sends. */
const RAID_SIZE = 6;
/**
 * A raid: Rivals, gold for six runners down another seat's way in, on top of its wave; the
 * traitor, the shared gold for six runners at the gate (and nobody is told who sent them).
 */
function raid(s: BulwarkState, seat: number, target: number) {
  const mid: [number, number] = [W / 2, H / 2];
  const traitor = s.rules.crew === "traitor" && seat === s.traitor;
  if (!rivals(s) && !traitor) return say(s, "nope", ...mid, { seat, text: "No raids in this game" });
  const at = clamp(target, 0, s.seats - 1);
  if (rivals(s) && (at === seat || s.livesBy[at]! <= 0)) return say(s, "nope", ...mid, { seat, text: "Pick someone still standing" });
  const cost = raidCost(s);
  if (purse(s, seat) < cost) return say(s, "nope", ...mid, { seat, text: "Not enough gold" });
  earn(s, seat, -cost);
  for (let i = 0; i < RAID_SIZE; i++) s.queue.push({ at: s.tick + 20 + i * 18, kind: "runner", ...(rivals(s) ? { owner: at } : {}) });
  s.queue.sort((a, b) => a.at - b.at);
  say(s, "raid", ...cellCentre(s.entries[rivals(s) ? laneOf(s, at) : 0]!), rivals(s) ? { seat, amount: at, text: `${who(seat)} raids ${who(at)}` } : { text: "Somebody sent runners!" });
}

/** Ryan says something. */
function grumble(s: BulwarkState) {
  if (!s.hero) return;
  const line = RYAN_GRUMBLES[Math.floor(nextRandom(s)() * RYAN_GRUMBLES.length)]!;
  s.hero.grumble = s.tick + RATE * 15;
  say(s, "grumble", s.hero.x, s.hero.y - 300, { text: line, tone: "gold" });
}

// ---- A tick --------------------------------------------------------------------------------------

function hurt(s: BulwarkState, c: Creep, dmg: number, piercing: boolean, seat: number) {
  if (c.hp <= 0) return;
  if ((c.shield ?? 0) > 0) {
    c.shield!--;
    if (!c.shield) say(s, "unshield", c.x, c.y, { tone: "cyan" });
    return;
  }
  // An armoured elite: five more armour, and lightning still goes straight through.
  const armour = CREEPS[c.kind].armour + (c.elite === "armoured" ? 5 : 0);
  const through = piercing ? dmg : Math.max(1, dmg - armour * 2);
  c.hp -= through;
  // Wild: a boss brought to half goes wild: half again as fast, and it calls in runners.
  if (c.kind === "boss" && wild(s) && !c.enraged && c.hp > 0 && c.hp * 2 <= c.max) {
    c.enraged = true;
    c.pace = (c.pace ?? 100) + 50;
    for (let i = 0; i < 5; i++) s.queue.push({ at: s.tick + 10 + i * 14, kind: "runner", ...(c.owner !== undefined ? { owner: c.owner } : {}) });
    s.queue.sort((a, b) => a.at - b.at);
    say(s, "enraged", c.x, c.y, { text: "The boss is furious!", tone: "crimson" });
  }
  if (c.hp <= 0) {
    earn(s, seat, c.bounty + (c.pouch ?? 0));
    s.kills++;
    s.scores[seat] = s.scores[seat]! + c.bounty * 10;
  }
}

/** Ryan's walk speed, and how hard and how often he hits: everything on his hex and the six around it. */
const RYAN_SPEED = 9;
const RYAN_COOL = 50;
const ryanHit = (s: BulwarkState) => 30 + 8 * Math.max(1, s.wave);

/** Wild: a tick of Ryan. He walks straight to where he was sent, over anything, and hits what is near him (not flyers, nor what is underground). */
function heroTick(s: BulwarkState, hexes: Map<Creep, number>) {
  const h = s.hero;
  if (!h) return;
  const dx = h.tx - h.x;
  const dy = h.ty - h.y;
  const far = Math.round(Math.sqrt(dx * dx + dy * dy));
  if (far <= RYAN_SPEED) [h.x, h.y] = [h.tx, h.ty];
  else [h.x, h.y] = [h.x + Math.round((dx * RYAN_SPEED) / far), h.y + Math.round((dy * RYAN_SPEED) / far)];
  if (h.cool > 0) h.cool--;
  else {
    const home = hexAt(h.x, h.y);
    const near = s.creeps.filter((c) => c.kind !== "flyer" && !c.under && c.hp > 0 && hexDistance(home, hexes.get(c)!) <= 1);
    if (near.length) {
      for (const c of near) hurt(s, c, ryanHit(s), false, h.seat);
      h.cool = RYAN_COOL;
      say(s, "slam", h.x, h.y, { amount: near.length, tone: "gold" });
    }
  }
  if (s.tick >= h.grumble) grumble(s);
}

/** Wild: healers patch up everything on their hex and the six around it, a twentieth of what it can take, every second. */
function healTick(s: BulwarkState, hexes: Map<Creep, number>) {
  // Regenerating elites: a fiftieth of what's in them back every second.
  if (s.tick % RATE === 0) for (const c of s.creeps) if (c.elite === "regen" && c.hp > 0 && c.hp < c.max) c.hp = Math.min(c.max, c.hp + Math.max(1, Math.floor(c.max / 50)));
  for (const healer of s.creeps) {
    if (healer.kind !== "healer" || healer.hold > 0 || healer.hp <= 0) continue;
    const home = hexes.get(healer)!;
    let any = 0;
    for (const c of s.creeps) {
      if (c === healer || c.hp <= 0 || c.hp >= c.max || c.kind === "flyer" || hexDistance(home, hexes.get(c)!) > 1) continue;
      c.hp = Math.min(c.max, c.hp + Math.max(1, Math.floor(c.max / 20)));
      any++;
    }
    if (any) {
      healer.hold = RATE;
      say(s, "heal", healer.x, healer.y, { amount: any, tone: "lime" });
    }
  }
}

/** Something got through the gate. */
function through(s: BulwarkState, c: Creep) {
  const [gx, gy] = cellCentre(s.exit);
  const at: [number, number] = [gx, Math.min(H - 150, gy + CELL)];
  s.leaked++;
  if (c.kind !== "mum") {
    breakContract(s, "flawless");
    // Wild: the perfect streak is over.
    if (wild(s) && !s.leakedThisWave) {
      s.leakedThisWave = true;
      if ((s.streak ?? 0) >= 3) say(s, "streak-lost", W / 2, H / 2 - 400, { amount: s.streak, text: `Streak lost (${s.streak})`, tone: "red" });
      s.streak = 0;
    }
  }
  if (c.kind === "mum") {
    // Mum costs no lives, only dignity: points off everyone (and gold off nobody).
    const off = 200 * Math.max(1, s.wave);
    s.scores = s.scores.map((n) => Math.max(0, n - off));
    say(s, "leak", ...at, { amount: 0, text: "Mum got through. Embarrassing." });
    return;
  }
  // Wild: a boss costs lives by the fight left in it, two at the least: every hit on it counts.
  const lost = c.kind === "boss" && wild(s) ? Math.max(2, Math.ceil((CREEPS.boss.lives * Math.max(0, c.hp)) / c.max)) : CREEPS[c.kind].lives;
  if (rivals(s) && c.owner !== undefined) s.livesBy[c.owner] = Math.max(0, s.livesBy[c.owner]! - lost);
  else s.lives -= lost;
  say(s, "leak", ...at, { amount: lost, text: `−${lost}`, ...(c.owner !== undefined ? { seat: c.owner } : {}) });
  // Wild: it comes back next wave, with a name, and a hat for every time it has got through.
  if (wild(s) && c.kind !== "boss" && c.kind !== "splitling") {
    if (c.name) s.nemesis = { kind: c.kind, name: c.name, rank: (c.rank ?? 1) + 1 };
    else if (!s.nemesis) s.nemesis = { kind: c.kind, name: NEMESIS_NAMES[Math.floor(nextRandom(s)() * NEMESIS_NAMES.length)]!, rank: 1 };
  }
}

function step(s: BulwarkState, inputs: readonly (BulwarkInput | null | undefined)[]) {
  if (s.phase === "over") return;
  s.tick++;
  s.events = [];
  if (s.banner && s.tick > s.banner.until) s.banner = null;

  for (let seat = 0; seat < s.seats; seat++) {
    const input = safeInput(inputs[seat]);
    if (input.n === s.seen[seat]) continue;
    s.seen[seat] = input.n;
    if (input.cmd !== "none") obey(s, seat, input);
  }

  // The wave: what is due comes on. Once the last has, the clock starts for the next.
  while (s.queue.length && s.queue[0]!.at <= s.tick) {
    const sp = s.queue.shift()!;
    spawn(s, sp.kind, sp.owner !== undefined || sp.nemesis ? { ...(sp.owner !== undefined ? { owner: sp.owner } : {}), ...(sp.nemesis ? { nemesis: true } : {}) } : {});
  }
  if (!s.queue.length && !s.next) {
    const wave = s.wave + 1;
    const breath = s.wave === 0 ? FIRST_BREATH : asc(s) >= 3 ? RATE * 9 : BREATH;
    const spawns = composeWave(s, wave);
    if (wild(s)) {
      const w = wildWave(s, wave, spawns);
      s.next = { wave, at: s.tick + breath, spawns: w.spawns, weather: w.weather };
    } else s.next = { wave, at: s.tick + breath, spawns };
  }
  if (s.next && s.tick >= s.next.at) startWave(s, false);

  // Everything walks, or flies. What gets to the end is through the gate.
  s.creeps = s.creeps.filter((c) => {
    const out = c.kind === "flyer" ? !fly(s, c) : !walk(s, c);
    if (c.slow > 0) c.slow--;
    if (out) through(s, c);
    return !out;
  });
  // The hex each is in, once all have moved.
  const hexes = new Map<Creep, number>();
  for (const c of s.creeps) hexes.set(c, hexAt(c.x, c.y));
  if (wild(s)) {
    heroTick(s, hexes);
    healTick(s, hexes);
  }

  landMeteors(s, hexes);
  if (s.contract?.kind === "quick" && !s.contract.broken && s.tick > s.contract.until && (s.creeps.length || s.queue.length)) breakContract(s, "quick");

  // The towers.
  const by = wild(s) || s.towers.some((t) => t.kind === "beacon") ? towersByCell(s) : undefined;
  const traitorRand = s.rules.crew === "traitor" && s.traitor >= 0 ? nextRandom(s) : null;
  for (const t of s.towers) {
    if (t.cool > 0) {
      t.cool--;
      continue;
    }
    const level = stat(s, t, by);
    if (level.dmg <= 0) continue;
    const [tx, ty] = centre(t.col, t.row);
    const home = t.row * COLS + t.col;
    const inReach = (c: Creep) => c.hp > 0 && !c.under && hexDistance(home, hexes.get(c)!) <= level.range;
    // The traitor's towers miss half their shots (and say nothing about it).
    const misses = traitorRand !== null && t.seat === s.traitor && traitorRand() < 0.5;
    const hit = (c: Creep, dmg: number, piercing: boolean) => {
      if (misses) return;
      const alive = c.hp > 0;
      t.used = true;
      hurt(s, c, dmg, piercing, t.seat);
      if (alive && c.hp <= 0 && wild(s)) {
        const before = rankOf(t.kills ?? 0);
        t.kills = (t.kills ?? 0) + 1;
        const after = rankOf(t.kills);
        if (after > before) say(s, "promoted", tx, ty, { level: after, text: RANK_NAMES[after]!, tone: "gold", seat: t.seat });
      }
    };
    if (t.kind === "trap") {
      // Spikes: everything walking over the hex, at once.
      let any = false;
      for (const c of s.creeps) {
        if (c.kind === "flyer" || c.hp <= 0 || c.under || hexes.get(c) !== home) continue;
        any = true;
        hit(c, level.dmg, false);
      }
      if (any) {
        t.cool = level.cool;
        say(s, "spikes", tx, ty, { tone: TOWERS.trap.tone, level: t.level });
      }
      continue;
    }
    if (t.kind === "frost") {
      let any = false;
      for (const c of s.creeps) {
        if (!inReach(c)) continue;
        any = true;
        // The coldest tower in reach is the one that counts.
        c.slowTo = Math.min(c.slow > 0 ? c.slowTo : 10, level.extra);
        c.slow = 45;
        hit(c, level.dmg, true);
      }
      if (any) {
        t.cool = level.cool;
        say(s, "frost", tx, ty, { amount: level.range, level: t.level });
      }
      continue;
    }
    // Who to fire at: the one furthest along, or for a sniper the one with most left in it.
    // A ballista: anything in the air first.
    let target: Creep | null = null;
    for (const c of s.creeps) {
      if (!inReach(c) || (t.kind === "mortar" && c.kind === "flyer")) continue;
      if (t.kind === "ballista" && target && (target.kind === "flyer") !== (c.kind === "flyer")) {
        if (c.kind === "flyer") target = c;
        continue;
      }
      if (!target || (t.kind === "sniper" ? c.hp > target.hp || (c.hp === target.hp && c.d > target.d) : c.d > target.d)) target = c;
    }
    if (!target) continue;
    t.cool = level.cool;
    const { x, y } = target;
    t.aim = heading8(x - tx, y - ty);
    const tone = TOWERS[t.kind].tone;
    if (t.kind === "mortar") {
      // Everything on the hex where it lands and within `extra` hexes of it.
      const landed = hexes.get(target)!;
      for (const c of s.creeps) {
        if (c.kind === "flyer" || c.hp <= 0 || c.under) continue;
        if (hexDistance(landed, hexes.get(c)!) <= level.extra) hit(c, level.dmg, false);
      }
      say(s, "shell", tx, ty, { to: [x, y], amount: level.extra, tone, level: t.level });
    } else if (t.kind === "tesla") {
      // It jumps from one to the nearest it hasn't touched, a little weaker each time. Wild: with a
      // frost tower beside it, what is slowed takes it twice over (Shatter).
      const shatter = wild(s) && around(home).some((n) => by?.get(n)?.kind === "frost");
      const struck = new Set<Creep>();
      let from: [number, number] = [tx, ty];
      let at: Creep | null = target;
      let dmg = level.dmg;
      for (let jump = 0; at && jump < level.extra; jump++) {
        struck.add(at);
        const here: [number, number] = [at.x, at.y];
        const hex = hexes.get(at)!;
        hit(at, shatter && at.slow > 0 ? dmg * 2 : dmg, true);
        say(s, "zap", from[0], from[1], { to: here, tone, amount: jump + 1, level: t.level });
        from = here;
        dmg = Math.max(1, Math.floor((dmg * 8) / 10));
        // On to the nearest not yet touched within TESLA_HOP hexes: fewest hexes, then nearest, then first.
        let nearest: Creep | null = null;
        let nearestHex = TESLA_HOP + 1;
        let nearestD = Infinity;
        for (const c of s.creeps) {
          if (struck.has(c) || c.hp <= 0 || c.under) continue;
          const hops = hexDistance(hex, hexes.get(c)!);
          if (hops > TESLA_HOP) continue;
          const dist = (c.x - here[0]) * (c.x - here[0]) + (c.y - here[1]) * (c.y - here[1]);
          if (hops < nearestHex || (hops === nearestHex && (dist < nearestD || (dist === nearestD && nearest && c.id < nearest.id)))) {
            nearestHex = hops;
            nearestD = dist;
            nearest = c;
          }
        }
        at = nearest;
      }
    } else {
      const was = Math.max(0, target.hp);
      // A ballista's bolt hits a flyer `extra` percent as hard.
      hit(target, t.kind === "ballista" && target.kind === "flyer" ? Math.round((level.dmg * level.extra) / 100) : level.dmg, false);
      // A sniper's shot says how much it took off: the screens show the big ones.
      say(s, t.kind === "sniper" ? "snipe" : t.kind === "ballista" ? "bolt" : "shot", tx, ty, { to: [x, y], tone, level: t.level, ...(t.kind === "sniper" ? { hurt: was - Math.max(0, target.hp) } : {}) });
    }
  }

  const born: Creep[] = [];
  s.creeps = s.creeps.filter((c) => {
    if (c.hp > 0) return true;
    const { x, y } = c;
    say(s, c.kind === "boss" ? "boss-down" : "pop", x, y, { amount: CREEPS[c.kind].r, tone: CREEPS[c.kind].tone, ...(c.bounty >= 8 ? { text: `+${c.bounty}` } : {}) });
    if (c.pouch) say(s, "pouch", x, y, { amount: c.pouch, text: `+${c.pouch} back` });
    if (c.name) {
      if (s.nemesis?.name === c.name) s.nemesis = null;
      say(s, "nemesis-down", x, y, { text: `${c.name} is gone for good`, amount: c.rank ?? 1 });
    }
    // A splitter bursts into two splitlings, each with a third of what it had, carrying on its step.
    if (c.kind === "splitter") {
      for (let i = 0; i < 2 && s.creeps.length + born.length < MAX_CREEPS; i++) {
        const hp = Math.max(1, Math.round((c.max * 35) / 100));
        born.push({ ...c, id: s.nextId++, kind: "splitling", hp, max: hp, bounty: Math.max(1, Math.floor(c.bounty / 4)), slow: 0, slowTo: 10, hold: 0, smash: 0, part: Math.min(CELL, c.part + i * 60), name: undefined, rank: undefined, pouch: undefined });
      }
      say(s, "splitter", x, y, { tone: "violet" });
    }
    return false;
  });
  for (const c of born) {
    delete c.name;
    delete c.rank;
    delete c.pouch;
    delete c.elite;
    delete c.shield;
    delete c.enraged;
    if (c.plan) delete c.plan;
    s.creeps.push(c);
  }

  if (rivals(s)) {
    const left = playing(s);
    for (let seat = 0; seat < s.seats; seat++) {
      if (s.livesBy[seat]! <= 0 && s.towers.some((t) => t.seat === seat)) {
        // Out: its towers crumble.
        s.towers = s.towers.filter((t) => t.seat !== seat);
        if (siege(s)) groundChanged(s);
        say(s, "out", W / 2, H / 2, { seat, text: `${who(seat)} is out` });
      }
    }
    if (left.length <= 1) {
      if (left.length === 1) s.scores[left[0]!] = s.scores[left[0]!]! + 5000;
      s.phase = "over";
      s.banner = { text: left.length === 1 ? `${who(left[0]!)} holds out` : "Every gate has fallen", until: Number.MAX_SAFE_INTEGER };
      say(s, "over", W / 2, H / 2);
    }
  } else if (s.lives <= 0) {
    s.lives = 0;
    s.phase = "over";
    s.banner = { text: s.rules.crew === "traitor" && s.traitor >= 0 ? `The gate has fallen. ${who(s.traitor)} was the traitor` : "The gate has fallen", until: Number.MAX_SAFE_INTEGER };
    if (s.rules.crew === "traitor" && s.traitor >= 0) s.scores[s.traitor] = s.scores[s.traitor]! + 10_000;
    say(s, "over", W / 2, H / 2);
  }
}

// ---- The view ------------------------------------------------------------------------------------

const crew = (s: BulwarkState) => s.scores.reduce((sum, n) => sum + n, 0);

function buildOf(s: BulwarkState): ArcadeBuild {
  const by = towersByCell(s);
  const open = shopKinds(s);
  // What isn't in this game is still shown, locked, with where to find it (Original shows only its own).
  // Walls aren't shown where they're not sold: in Classic they would do nothing.
  const listed = s.rules.mode === "original" ? open : BULWARK_SIEGE_TOWERS.filter((k) => k !== "wall" || open.includes(k));
  const shop: ArcadeBuild["shop"] = listed.map((key) => {
    const lock = open.includes(key) ? undefined : lockOf(s, key);
    return { key, label: TOWERS[key].label, cost: costOf(s, key, 1), hint: TOWERS[key].hint, range: TOWERS[key].levels[0].range, tone: TOWERS[key].tone, ...(BULWARK_ROAD_KINDS.includes(key) ? { road: true } : {}), ...(lock ? { locked: lock } : {}) };
  });
  if (s.hero) shop.push({ key: "ryan", label: "Ryan", cost: 0, hint: "Not a tower: Ryan himself. Pick him, then tap where he should go. He hits everything on his hex and the six around it.", range: 1, tone: "gold" });
  const named = <K extends string>(table: Record<K, { label: string; hint: string; tone: string }>, key: K) => ({ key, ...table[key] });
  return {
    cols: COLS,
    rows: ROWS,
    cell: HEX_W,
    road: waypoints(s.paths[0]!, s),
    shape: "hex",
    hex: { left: LEFT, top: TOP, rowStep: ROW_STEP, radius: BULWARK_HEX.radius },
    roads: s.paths.map((p) => waypoints(p, s)),
    entries: [...s.entries],
    exit: s.exit,
    // In Siege the road may be built on too, where a way down is left: the game says no when it isn't.
    closed: BULWARK_BUILD_ON_ROAD[s.rules.mode] ? [] : s.road,
    ...(siege(s)
      ? {
          laid: [...s.laid],
          works: s.creeps.flatMap((c) => {
            const at = worksOf(c, waysOf(s).road);
            return at === undefined ? [] : [at];
          }),
        }
      : {}),
    bank: rivals(s) ? s.banks[0]! : s.bank,
    lives: rivals(s) ? s.livesBy[0]! : s.lives,
    shop,
    // What each seat could take back now (null where nothing): the tower, and what it'd give back.
    undo: Array.from({ length: s.seats }, (_, seat) => {
      const t = undoable(s, seat);
      return t ? { col: t.col, row: t.row, label: TOWERS[t.kind].label, back: t.spent } : null;
    }),
    built: s.towers.map((t) => {
      const next = TOWERS[t.kind].levels[t.level] ? costOf(s, t.kind, t.level + 1) : null;
      const combo = comboOf(s, t, by);
      return { id: t.id, col: t.col, row: t.row, key: t.kind, label: TOWERS[t.kind].label, level: t.level, maxLevel: 3, upgrade: next, sell: has(s, "thick") ? 0 : sellValue(t, s), range: stat(s, t, by).range, seat: t.seat, ...(t.hp < t.maxHp ? { health: Math.round((t.hp * 1000) / t.maxHp) } : {}), ...(combo ? { combo } : {}), ...(t.kills ? { kills: t.kills, rank: rankOf(t.kills) } : {}) };
    }),
    next:
      s.next && s.phase === "play"
        ? { wave: s.next.wave, inTicks: Math.max(0, s.next.at - s.tick), bonus: sendBonus(s), preview: preview(s.next.spawns, s), coming: coming(s.next.spawns, s), ...(s.next.weather ? { weather: named(BULWARK_WEATHER, s.next.weather) } : {}) }
        : null,
    ...(rivals(s) ? { banks: [...s.banks], livesBy: [...s.livesBy] } : {}),
    ...(s.offer ? { offer: s.offer.map((m) => named(BULWARK_MUTATOR, m)) } : {}),
    ...(s.mutators.length ? { mutators: s.mutators.map((m) => named(BULWARK_MUTATOR, m)) } : {}),
    ...(s.weather ? { weather: named(BULWARK_WEATHER, s.weather) } : {}),
    ...(lanes(s) ? { zones: [...s.zones] } : {}),
    ...(lanes(s) || rivals(s) ? { lanes: Array.from({ length: s.seats }, (_, seat) => laneOf(s, seat)) } : {}),
    ...(rivals(s) || (s.rules.crew === "traitor" && s.traitor >= 0) ? { raid: raidCost(s) } : {}),
    powers: BULWARK_POWERS.map((key) => {
      const p = BULWARK_POWER[key];
      return { key, label: p.label, hint: p.hint, cost: p.cost(Math.max(1, s.wave)), tone: p.tone, aimed: p.aimed, wait: Array.from({ length: s.seats }, (_, seat) => Math.max(0, (s.ready?.[key]?.[seat] ?? 0) - s.tick)) };
    }),
    ...(s.streak ? { streak: s.streak } : {}),
    ...(s.contract
      ? {
          contract: {
            key: s.contract.kind,
            label: BULWARK_CONTRACT[s.contract.kind].label,
            hint: BULWARK_CONTRACT[s.contract.kind].hint,
            reward: s.contract.reward,
            broken: s.contract.broken,
            ...(s.contract.kind === "quick" ? { inTicks: Math.max(0, s.contract.until - s.tick) } : {}),
          },
        }
      : {}),
    ...(s.rules.crew === "traitor" && s.traitor >= 0
      ? {
          secrets: Array.from({ length: s.seats }, (_, seat) => ({
            seat,
            ...(seat === s.traitor ? { raid: true } : {}),
            text:
              seat === s.traitor
                ? "You are the traitor. Your towers miss half their shots, and you can spend the gold on raids at the gate (R). Let the gate fall without being found out."
                : "One of you is a traitor: their towers miss half their shots, and they can send runners. Watch the gold.",
          })),
        }
      : {}),
  };
}

function view(s: BulwarkState): ArcadeView {
  const things: ArcadeThing[] = [];
  const by = towersByCell(s);
  for (const t of s.towers) {
    const [x, y] = centre(t.col, t.row);
    const combo = comboOf(s, t, by);
    const rank = t.kills ? rankOf(t.kills) : 0;
    things.push({ id: t.id, kind: `tower:${t.kind}`, x, y, r: 200, tone: TOWERS[t.kind].tone, angle: t.aim, level: t.level, range: stat(s, t, by).range, seat: t.seat, ...(t.hp < t.maxHp ? { health: Math.round((t.hp * 1000) / t.maxHp) } : {}), ...(combo ? { mark: "combo" } : {}), ...(rank ? { rank } : {}) });
  }
  // Meteors on their way down: where they'll land, and how long until (in `level`, ticks).
  for (const [i, m] of (s.meteors ?? []).entries()) {
    const [x, y] = cellCentre(m.cell);
    things.push({ id: -1000 - i, kind: "fx:meteor", x, y, r: HEX_W * 2, tone: "orange", level: Math.max(0, m.at - s.tick), seat: m.seat });
  }
  // Walkers first, flyers over them, the ones nearest the gate on top.
  for (const c of [...s.creeps].sort((a, b) => Number(a.kind === "flyer") - Number(b.kind === "flyer") || a.d - b.d)) {
    const { x, y } = c;
    const mark = c.under ? "under" : c.name ? "nemesis" : c.elite ? "elite" : c.slow > 0 ? "slowed" : undefined;
    things.push({
      id: c.id,
      kind: `creep:${c.kind}`,
      x,
      y,
      r: CREEPS[c.kind].r + (c.rank ? 30 * Math.min(4, c.rank) : 0),
      tone: CREEPS[c.kind].tone,
      health: Math.max(0, Math.round((c.hp * 1000) / c.max)),
      ...(mark ? { mark } : {}),
      ...(c.under ? { ghost: true } : {}),
      ...(c.name ? { label: c.name, level: c.rank } : c.elite ? { label: BULWARK_ELITE[c.elite].label, ...((c.shield ?? 0) > 0 ? { level: c.shield } : {}) } : {}),
      ...(c.owner !== undefined ? { seat: c.owner } : {}),
    });
  }
  if (s.hero) {
    const h = s.hero;
    things.push({ id: 0, kind: "hero:ryan", x: h.x, y: h.y, r: 230, tone: "gold", angle: heading8(h.tx - h.x || 1, h.ty - h.y), range: 1, level: 1, ...(h.cool > RYAN_COOL - 12 ? { mark: "slam" } : {}) });
  }
  const boss = s.creeps.find((c) => c.kind === "boss");
  const nemesis = !boss ? s.creeps.find((c) => c.name) : undefined;
  return {
    game: "bulwark",
    tick: s.tick,
    rate: RATE,
    seats: s.seats,
    field: BULWARK_FIELD,
    things,
    pilots: s.scores.map((score, seat) => ({
      seat,
      playing: s.phase === "play" && (!rivals(s) || s.livesBy[seat]! > 0),
      score,
      lives: rivals(s) ? s.livesBy[seat]! : s.lives,
      stats: [
        { key: "gold", label: "Gold", value: purse(s, seat) },
        { key: "towers", label: "Towers", value: s.towers.filter((t) => t.seat === seat).length },
      ],
    })),
    score: crew(s),
    stage: s.wave === 0 ? "Get ready" : s.wave % 10 === 0 ? `Wave ${s.wave} · Boss` : s.weather ? `Wave ${s.wave} · ${BULWARK_WEATHER[s.weather].label}` : `Wave ${s.wave}`,
    ...(boss ? { boss: { name: "The Ram", health: Math.max(0, Math.round((boss.hp * 1000) / boss.max)) } } : nemesis ? { boss: { name: nemesis.name!, health: Math.max(0, Math.round((nemesis.hp * 1000) / nemesis.max)) } } : {}),
    ...(s.banner ? { banner: s.banner.text } : {}),
    build: buildOf(s),
    events: s.events,
    over: s.phase === "over",
  };
}

// ---- The computer player -------------------------------------------------------------------------

/** What it builds, in order, round and round. */
const PLAN: TowerKind[] = ["dart", "dart", "frost", "mortar", "dart", "tesla", "sniper", "mortar", "tesla"];

/**
 * A computer player: it builds down a list of towers, each on the hex that covers the most road
 * least covered already, upgrades once the field is filling up, and sends the next wave early
 * when nothing is left on the road. It gives one command at a time and waits for it to be seen.
 */
function bot(s: BulwarkState, seat: number, style: PlayStyle, rand: () => number = Math.random): BulwarkInput {
  if (s.phase === "over" || seat >= s.seats || (rivals(s) && s.livesBy[seat]! <= 0)) return IDLE;
  const held = { ...IDLE, n: s.seen[seat] ?? 0 };
  // It thinks a few times a second, not every tick, and each seat on its own beat.
  if ((s.tick + seat * 7) % 20 !== 0) return held;
  const skill = style.skill ?? 0.7;
  const act = (cmd: BulwarkInput["cmd"], col = 0, row = 0, kind: TowerKind = "dart", power?: BulwarkPower): BulwarkInput => ({ n: (s.seen[seat] ?? 0) + 1, cmd, col, row, kind, ...(power ? { power } : {}) });
  if (rand() < (style.sloppy ?? 0.05) * 0.5) return held;
  const gold = purse(s, seat);
  const first = playing(s)[0] ?? 0;

  // Wild: a mutator to its taste; Ryan sent to whatever is furthest along on foot.
  if (s.offer && seat === first) {
    const pick = BOT_MUTATOR_TASTE.find((m) => s.offer!.includes(m));
    return act("pick", s.offer.indexOf(pick ?? s.offer[0]!));
  }
  if (s.hero && seat === first && s.tick % 300 < 20) {
    const lead = s.creeps.filter((c) => c.kind !== "flyer" && !c.under).sort((a, b) => b.d - a.d || a.id - b.id)[0];
    if (lead) {
      const cell = hexAt(lead.x, lead.y);
      const [hx, hy] = cellCentre(cell);
      if (Math.abs(hx - s.hero.tx) + Math.abs(hy - s.hero.ty) > CELL) return act("hero", cell % COLS, Math.floor(cell / COLS));
    }
  }
  // Powers, once it knows what it's doing: a blizzard when a crowd is near the gate, a meteor on the thickest crowd.
  if (skill >= 0.6 && s.wave >= 4 && (s.creeps.length >= 6 || s.creeps.some((c) => c.kind === "boss")) && s.rules.mode !== "original") {
    const ready = (p: BulwarkPower) => s.tick >= (s.ready?.[p]?.[seat] ?? 0) && gold >= BULWARK_POWER[p].cost(s.wave) + 60;
    const goal = waysOf(s).goal;
    const hexOfC = (c: Creep) => (c.to >= 0 ? c.to : hexAt(c.x, c.y));
    if (ready("freeze") && s.creeps.filter((c) => c.kind !== "flyer" && c.to >= 0 && goal[c.to]! <= 3).length >= 5) return act("power", 0, 0, "dart", "freeze");
    // A boss getting near the gate gets the meteor, crowd or no crowd: where it will be when it lands.
    const boss = s.creeps.find((c) => c.kind === "boss" && c.to >= 0 && goal[c.to]! <= 8);
    if (boss && s.tick >= (s.ready?.meteor?.[seat] ?? 0) && gold >= BULWARK_POWER.meteor.cost(s.wave)) return act("power", boss.to % COLS, Math.floor(boss.to / COLS), "dart", "meteor");
    if (ready("meteor")) {
      let best = -1;
      let most = 0;
      for (const c of s.creeps) {
        if (c.under) continue;
        const at = hexOfC(c);
        const n = s.creeps.filter((o) => !o.under && hexDistance(at, hexOfC(o)) <= 1).length + (c.kind === "boss" ? 4 : 0);
        if (n > most) (most = n), (best = at);
      }
      if (best >= 0 && most >= 7) return act("power", best % COLS, Math.floor(best / COLS), "dart", "meteor");
    }
  }
  // Raids: a rival with gold to spare sends runners at whoever has most lives; the traitor, now and then, at the gate.
  if (rivals(s) && gold >= raidCost(s) + 400 && s.wave >= 3 && s.tick % 600 < 20) {
    const target = playing(s).filter((o) => o !== seat).sort((a, b) => s.livesBy[b]! - s.livesBy[a]! || a - b)[0];
    if (target !== undefined) return act("raid", target);
  }
  if (s.rules.crew === "traitor" && seat === s.traitor && gold >= raidCost(s) + 150 && s.wave >= 2 && rand() < 0.04) return act("raid");

  // What it covers: the roads, and in Siege the road the waves have laid as well.
  const roads = [...s.road, ...s.laid];
  const isRoad = new Uint8Array(COLS * ROWS);
  for (const c of roads) isRoad[c] = 1;
  // How many ways in send their waves over each road hex (by the way they walk): where roads have
  // joined, every wave passes, so a tower there is worth more.
  const traffic = new Uint8Array(COLS * ROWS);
  const walkMap = waysOf(s).walk;
  for (const e of s.entries) {
    for (let at = e, guard = 0; at >= 0 && guard < COLS * ROWS; guard++) {
      traffic[at] = traffic[at]! + 1;
      if (at === s.exit) break;
      at = around(at).find((n) => walkMap[n]! === walkMap[at]! - 1) ?? -1;
    }
  }
  const mine = s.towers.filter((t) => t.seat === seat);
  const kind = PLAN[s.towers.length % PLAN.length]!;
  // Siege: road being laid is a short cut past everything, so a dart goes where it is being laid.
  if (siege(s) && s.towers.length < BULWARK_BOT_MAX_TOWERS && gold >= costOf(s, "dart", 1)) {
    for (const c of s.creeps) {
      const at = worksOf(c, waysOf(s).road);
      if (at !== undefined && !towerAt(s, at % COLS, Math.floor(at / COLS)) && !trodden(s, at) && mayBuild(s, seat, at)) return act("build", at % COLS, Math.floor(at / COLS), "dart");
    }
  }
  const wantUpgrades = s.towers.length >= 5 + Math.floor(s.wave / 2) || s.towers.length >= BULWARK_BOT_UPGRADE_AT;
  // Siege: a dart's worth kept back, for road being laid.
  // A boss next: a meteor's worth kept back, to call down on it.
  const bossNext = !!s.next && s.next.wave % 10 === 0 && s.rules.mode !== "original" && skill >= 0.6;
  const reserve = (siege(s) ? costOf(s, "dart", 1) : 0) + (bossNext || s.creeps.some((c) => c.kind === "boss") ? BULWARK_POWER.meteor.cost(Math.max(1, s.wave)) : 0);
  // The rest of the shop, once it knows what it's doing: spikes where every wave passes, a mine
  // early on, a beacon in among its towers.
  if (skill >= 0.5 && mine.length >= 4 && s.towers.length < BULWARK_BOT_MAX_TOWERS) {
    const count = (k: TowerKind) => mine.filter((t) => t.kind === k).length;
    const open = (cell: number) => !towerAt(s, cell % COLS, Math.floor(cell / COLS)) && mayBuild(s, seat, cell);
    const pickCell = (cells: number[], score: (cell: number) => number) => {
      let best = -1;
      let bestScore = 0;
      for (const cell of cells) {
        const n = score(cell) + rand() * (1.2 - skill);
        if (n > bestScore) (bestScore = n), (best = cell);
      }
      return best;
    };
    // Only what it wants and can pay for is looked for a place for.
    const can = (k: TowerKind) => !lockOf(s, k) && gold >= costOf(s, k, 1) + reserve;
    const fighters = () => s.towers.filter((t) => levelOf(t).dmg > 0 && levelOf(t).range > 0).map((t) => t.row * COLS + t.col);
    const allCells = () => Array.from({ length: COLS * ROWS }, (_, c) => c);
    let cell = -1;
    let k: TowerKind = "mine";
    if (count("mine") < 1 + Math.floor(s.wave / 12) && s.wave >= 2 && s.wave <= 24 && can("mine")) {
      const nearRoad = new Uint8Array(COLS * ROWS);
      for (const r of roads) for (const n of [r, ...around(r)]) nearRoad[n] = 1;
      cell = pickCell(allCells().filter((c) => !nearRoad[c] && open(c)), () => 1);
    }
    if (cell < 0 && count("trap") < Math.floor(mine.length / 6) && can("trap")) {
      const f = fighters();
      k = "trap";
      cell = pickCell(roads.filter((c) => c !== s.exit && !s.entries.includes(c) && open(c) && !trodden(s, c)), (c) => traffic[c]! * 4 + f.filter((x) => hexDistance(x, c) <= 2).length);
    }
    if (cell < 0 && count("beacon") < Math.floor(mine.length / 8) && can("beacon")) {
      const f = new Set(fighters());
      k = "beacon";
      cell = pickCell(allCells().filter((c) => !isRoad[c] && open(c)), (c) => { const n = around(c).filter((x) => f.has(x)).length; return n >= 3 ? n : 0; });
    }
    // Flyers about: a ballista near the gate, where they all come.
    if (cell < 0 && s.wave >= 6 && count("ballista") < 1 + Math.floor(s.wave / 12) && can("ballista")) {
      k = "ballista";
      const reach = TOWERS.ballista.levels[0].range;
      cell = pickCell(allCells().filter((c) => !isRoad[c] && open(c) && hexDistance(c, s.exit) <= 5), (c) => 10 - hexDistance(c, s.exit) + roads.filter((r) => hexDistance(r, c) <= reach).length * 0.3);
    }
    // Walls on the road where they send the waves furthest round, past its towers.
    if (cell < 0 && skill >= 0.7 && count("wall") < Math.min(4, Math.floor(mine.length / 5)) && can("wall")) {
      const w = waysOf(s);
      const total = (shut: number) => {
        const walk = stepsToGate(s, w.road, (c) => c !== shut && w.tower[c]! < 0);
        let sum = 0;
        for (const e of s.entries) {
          if (walk[e]! >= FAR) return -1;
          sum += walk[e]!;
        }
        return sum;
      };
      const now = total(-1);
      const f = fighters();
      let best = -1;
      let most = 1;
      for (const c of roads) {
        if (c === s.exit || s.entries.includes(c) || !open(c) || trodden(s, c) || w.tower[c]! >= 0) continue;
        const longer = total(c) - now;
        // Only worth it where the way round runs past its towers.
        const n = longer > 1 ? longer * (1 + f.filter((x) => hexDistance(x, c) <= 3).length * 0.2) : 0;
        if (n > most && leavesAWay(s, c)) (most = n), (best = c);
      }
      if (best >= 0) (cell = best), (k = "wall");
    }
    if (cell >= 0) return act("build", cell % COLS, Math.floor(cell / COLS), k);
  }
  if (!wantUpgrades && gold >= costOf(s, kind, 1) + reserve) {
    const range = TOWERS[kind].levels[0].range;
    let best = -1;
    let bestScore = -Infinity;
    for (let cell = 0; cell < COLS * ROWS; cell++) {
      const col = cell % COLS;
      const row = Math.floor(cell / COLS);
      if (isRoad[cell] || towerAt(s, col, row) || !mayBuild(s, seat, cell)) continue;
      let score = 0;
      for (const r of roads) if (hexDistance(cell, r) <= range) score += 4 + 6 * traffic[r]!;
      // Spread out: a spot already watched by its own kind is worth less.
      for (const t of s.towers) if (hexDistance(cell, t.row * COLS + t.col) <= 3) score -= t.kind === kind ? 14 : 3;
      score += rand() * (1.2 - skill) * 30;
      if (score > bestScore) {
        bestScore = score;
        best = cell;
      }
    }
    if (best >= 0) return act("build", best % COLS, Math.floor(best / COLS), kind);
  }
  if (wantUpgrades || gold >= 400) {
    const can = (mine.length || rivals(s) ? mine : s.towers).filter((t) => t.level < 3 && TOWERS[t.kind].levels[0].dmg > 0 && gold >= costOf(s, t.kind, t.level + 1) + reserve);
    const pick = can.sort((a, b) => costOf(s, a.kind, a.level + 1) - costOf(s, b.kind, b.level + 1) || a.id - b.id)[0];
    if (pick) return act("upgrade", pick.col, pick.row);
    if (wantUpgrades && s.towers.length < BULWARK_BOT_MAX_TOWERS && gold >= costOf(s, kind, 1) + 200) {
      // Everything it can afford to improve is improved: back to building.
      for (let cell = 0; cell < COLS * ROWS; cell++) {
        const col = cell % COLS;
        const row = Math.floor(cell / COLS);
        if (isRoad[cell] || towerAt(s, col, row) || !mayBuild(s, seat, cell)) continue;
        if (around(cell).some((n) => isRoad[n])) return act("build", col, row, kind);
      }
    }
  }
  if (s.next && !s.creeps.length && s.next.at - s.tick > 90 && skill >= 0.5 && s.towers.length >= 2 && seat === first) return act("send");
  return held;
}

// ---- The game ------------------------------------------------------------------------------------

function summary(s: BulwarkState): ArcadeSummary {
  const score = crew(s);
  return {
    game: "bulwark",
    rules: s.rules.name,
    phase: s.phase === "over" ? "over" : s.wave === 0 ? "building" : s.wave % 10 === 0 ? "boss" : "wave",
    over: s.phase === "over",
    seats: s.seats,
    ticks: s.tick,
    score,
    scores: [...s.scores],
    scoreLine: s.seats > 1 ? `Wave ${s.wave} · ${points(score)} (${s.scores.map((n, seat) => `${who(seat)} ${points(n)}`).join(" · ")})` : `Wave ${s.wave} · ${points(score)}`,
    order: s.scores.map((n, seat) => ({ n, seat })).sort((a, b) => b.n - a.n || a.seat - b.seat).map((e) => e.seat),
  };
}

function normalize(rules: unknown): BulwarkRules {
  const given = (rules && typeof rules === "object" ? rules : {}) as Partial<BulwarkRules>;
  const preset = BULWARK_PRESETS.find((p) => p.id === given.id) ?? BULWARK_PRESETS[0]!;
  const number = (value: unknown, fallback: number, low: number, high: number) => (typeof value === "number" && Number.isFinite(value) ? clamp(Math.round(value), low, high) : fallback);
  return {
    id: typeof given.id === "string" ? given.id : preset.id,
    name: typeof given.name === "string" && given.name ? given.name : preset.name,
    lives: number(given.lives, preset.lives, 1, 50),
    gold: number(given.gold, preset.gold, 100, 1000),
    toughness: number(given.toughness, preset.toughness, 50, 200),
    interest: typeof given.interest === "boolean" ? given.interest : preset.interest,
    mode: BULWARK_MODES.includes(given.mode as BulwarkMode) ? (given.mode as BulwarkMode) : preset.mode,
    ascension: number(given.ascension, preset.ascension ?? 0, 0, BULWARK_ASCENSION.length - 1),
    crew: BULWARK_CREWS.includes(given.crew as BulwarkCrew) ? (given.crew as BulwarkCrew) : (preset.crew ?? "together"),
    ...(isBulwarkDay(given.day) ? { day: given.day } : {}),
    // A daily run's field is the day's: no named field over it.
    ...(BULWARK_MAP_KEYS.includes(given.map as BulwarkMap) && !isBulwarkDay(given.day) ? { map: given.map as BulwarkMap } : {}),
  };
}

/**
 * Shared roads: whose side each hex is on. The top half (above the middle row) belongs to the way in
 * whose road comes nearest it (hexes, then the lower way in); the bottom half is everyone's (-1).
 */
function zonesOf(s: BulwarkState): number[] {
  const half = Math.floor(ROWS / 2);
  const roadOf = s.entries.map((_, i) => s.paths[i]!.filter((c) => Math.floor(c / COLS) < half));
  return Array.from({ length: COLS * ROWS }, (_, cell) => {
    if (Math.floor(cell / COLS) >= half) return -1;
    let best = -1;
    let bestD = FAR;
    roadOf.forEach((cells, i) => {
      const d = Math.min(...cells.map((c) => hexDistance(c, cell)));
      if (d < bestD) (best = i), (bestD = d);
    });
    return best;
  });
}

/** A game of Tower of Ryan: on hexes (Classic, Siege), or the Original on squares. */
export type AnyBulwarkState = BulwarkState | OriginalBulwarkState;
const isOriginal = (s: AnyBulwarkState): s is OriginalBulwarkState => (s.rules as { mode?: string }).mode === "original";
/** Room for either grid's cells: each game takes what is on its own grid from it. */
function anyInput(given: unknown): BulwarkInput {
  const own = safeInput(given);
  const g = (given && typeof given === "object" ? given : {}) as Record<string, unknown>;
  return { ...own, col: clamp(whole(g.col), 0, Math.max(COLS, 12) - 1), row: clamp(whole(g.row), 0, Math.max(ROWS, 16) - 1) };
}

export const bulwark: ArcadeGame<BulwarkRules, AnyBulwarkState, BulwarkInput> = {
  id: "bulwark",
  name: "Tower of Ryan",
  emoji: "🏯",
  category: "arcade",
  blurb: "Build towers, hold the road, send the next wave if you dare",
  tagline: "A tower defence with no end: new roads every game, waves on a clock, and gold that grows if you can bear not to spend it. Hold the gate alone or with up to four.",
  seats: { min: 1, max: 4, default: 1 },
  teams: false,
  presets: BULWARK_PRESETS,
  fields: [
    { key: "mode", label: "Mode", hint: "Classic: hexes, roads from two or three ways in, towers beside them. Siege: build on the road too, but brutes and bosses smash towers and grunts lay new road. Wild: Siege and then some: new creeps, bait and walls, Ryan himself, combos, weather, mutators and a nemesis. Original: the first Tower of Ryan, squares and one road", kind: "choice", options: [["classic", "Classic"], ["siege", "Siege"], ["wild", "Wild"], ["original", "Original"]] },
    { key: "crew", label: "Playing together", hint: "Together: one bank, one gate. Shared roads: each looks after a way in. Rivals: your own gold, lives and waves, and raids on each other. Traitor: one of you (three or more) is secretly on the waves' side", kind: "choice", options: [["together", "Together"], ["lanes", "Shared roads"], ["rivals", "Rivals"], ["traitor", "Traitor"]] },
    { key: "ascension", label: "Ascension", hint: "Levels of handicap, each on top of those below. Reach wave 30 to clear one", kind: "choice", options: BULWARK_ASCENSION.map((_, i) => [i, i === 0 ? "None" : String(i)] as [number, string]) },
    { key: "lives", label: "Lives", hint: "How many may get through the gate", kind: "number", min: 1, max: 50 },
    { key: "gold", label: "Starting gold", kind: "choice", options: [[200, "200"], [220, "220"], [260, "260"], [300, "300"], [400, "400"]] },
    { key: "toughness", label: "Waves", kind: "choice", options: [[80, "Softer"], [100, "Normal"], [125, "Tougher"], [150, "Brutal"]] },
    { key: "interest", label: "Interest", hint: "Gold in the bank earns 4% at the start of each wave, 150 at most", kind: "toggle" },
  ],
  normalize,
  validate(rules) {
    const problems: string[] = [];
    if (!Number.isInteger(rules.lives) || rules.lives < 1 || rules.lives > 50) problems.push("Lives must be between 1 and 50.");
    if (!Number.isInteger(rules.gold) || rules.gold < 100 || rules.gold > 1000) problems.push("Starting gold must be between 100 and 1,000.");
    if (!Number.isInteger(rules.toughness) || rules.toughness < 50 || rules.toughness > 200) problems.push("Toughness must be between 50% and 200%.");
    if (!BULWARK_MODES.includes(rules.mode)) problems.push("The mode must be Classic, Siege, Wild or Original.");
    if (!Number.isInteger(rules.ascension) || rules.ascension < 0 || rules.ascension >= BULWARK_ASCENSION.length) problems.push(`Ascension must be between 0 and ${BULWARK_ASCENSION.length - 1}.`);
    if (!BULWARK_CREWS.includes(rules.crew)) problems.push("Playing together must be Together, Shared roads, Rivals or Traitor.");
    return problems;
  },
  describe(rules) {
    if (rules.mode === "original") return ["The Original: the first Tower of Ryan, on a grid of squares with one road, as it was before Siege and hexes.", ...originalBulwark.describe!(rules)];
    return [
      `${rules.lives === 1 ? "One life: the first through the gate ends it" : `${rules.lives} lives: each one through the gate costs one, a brute two and a boss ten`}. You start with ${rules.gold} gold.`,
      rules.toughness === 100 ? "Waves are as tough as usual, and tougher every wave." : `Waves are ${rules.toughness}% as tough as usual, and tougher every wave.`,
      "The next wave comes on a clock. Sending it early pays gold and points for the time you gave up.",
      rules.interest ? "Gold in the bank earns 4% at the start of each wave, 150 at most." : "No interest on gold in the bank.",
      "Every wave you hold pays gold, more each time. Every tower can be upgraded twice, and sold for 70% of what went into it.",
      "The field is hexes, and every tower's reach is counted in them. Waves come in by every way in, round and round.",
      "Every tenth wave is a boss. Flyers ignore the roads, and mortars cannot hit them.",
      "Two powers for gold, each once in a while: a meteor on a hex, and a blizzard that slows the whole field.",
      `Besides towers: ${rules.mode === "siege" || rules.mode === "wild" ? "walls block a hex of road so the waves walk the long way round or smash through (never closing the last way), " : ""}spikes on the road stab whatever walks over them, a gold mine pays every wave, and a beacon makes the towers round it hit harder.`,
      ...(rules.mode === "siege" || rules.mode === "wild"
        ? [
            `${rules.mode === "wild" ? "Wild is Siege and more. " : "Siege: "}Towers may go on the road too, so long as every way in keeps a way to the gate.`,
            "Brutes and bosses smash towers they pass, and go straight through one in their way when that is quicker than going round. A tower knocked down is gone, with nothing back.",
            "Grunts lay new road where it gives them a cheaper way down, a hex at a time. Anything can walk it, and you can build on it.",
            "Bait, off the road near where brutes walk, draws them off to smash it instead.",
          ]
        : []),
      ...(rules.mode === "wild"
        ? [
            "New creeps: saboteurs tunnel under where towers reach, healers patch up what is near them, bridgers lay planks of road fast, gremlins steal gold from your richest tower, and splitters burst in two.",
            "From wave 8 some creeps are elites: shielded, armoured, swift or regenerating, and worth twice the gold.",
            "Towers earn stripes for what they bring down (10, 30 and 80), each a little more damage. A boss at half strength goes wild: faster, and it calls in runners.",
            "Hold waves in a row with nothing through for a perfect streak: each pays more gold than the last, up to ten, until something gets through.",
            "Some waves come with a contract: hold it to its terms (nothing through, build nothing, or clear it against the clock) for a bounty.",
            "Bait lures smashers and gremlins. Towers beside each other work together: frost and tesla shatter, a mortar spotted by a sniper reaches further, and a pack of darts shoots faster.",
            "Ryan himself walks the walls: send him where it's worst. He grumbles.",
            "Some waves bring weather: an earthquake, fog, a gold rush, or Ryan's mum. After every boss, pick one of three mutators. Whatever gets through comes back next wave with a name, and a hat.",
          ]
        : []),
      ...(rules.ascension > 0 ? [`Ascension ${rules.ascension}: ${BULWARK_ASCENSION.slice(1, rules.ascension + 1).join(" ")}`] : []),
      ...(rules.crew === "lanes" ? ["Shared roads: each of you looks after a way in, and builds only on your side of the top half. The bottom half, where the roads join, is everyone's."] : []),
      ...(rules.crew === "rivals" ? ["Rivals: everyone has their own gold, lives and copy of every wave, at their own way in. Raids send runners down someone else's. The last with lives left wins."] : []),
      ...(rules.crew === "traitor" ? ["Traitor: with three or more, one of you is secretly on the waves' side. Their towers miss half their shots, and they can spend the gold on runners at the gate."] : []),
      ...(rules.day ? [`The daily run for ${rules.day}: the same field and waves for everyone who plays it today.`] : []),
    ];
  },
  controls: [
    "Pick a tower from the shop, then tap or click a hex beside a road to build it there.",
    "Tap a tower to see its reach, upgrade it or sell it.",
    "Keys 1 to 5 (to 8 in Wild) pick a tower or Ryan, U upgrades, S sells, Space sends the next wave early, Z takes back what you just built, F plays faster.",
    "The roads are different every game: two or three ways in, joining on the way down to one gate. Flyers go straight from over their way in to the gate.",
  ],
  rate: RATE,
  newGame(rules, seats, seed): AnyBulwarkState {
    if (rules.mode === "original") return originalBulwark.newGame(rules, seats, seed);
    const count = clamp(Math.trunc(seats) || 1, 1, 4);
    const lvl = rules.ascension ?? 0;
    // Ascension: less gold (2), fewer lives (4), one life (10).
    const gold = lvl >= 2 ? Math.round((rules.gold * 85) / 100) : rules.gold;
    const lives = lvl >= 10 ? 1 : lvl >= 4 ? Math.max(1, Math.round((rules.lives * 75) / 100)) : rules.lives;
    const s: BulwarkState = {
      rules,
      seats: count,
      // The daily run is the day's, whatever seed it is given.
      rng: (rules.day && isBulwarkDay(rules.day) ? bulwarkDailySeed(rules.day) : seed) >>> 0,
      tick: 0,
      phase: "play",
      road: [],
      entries: [],
      exit: 0,
      paths: [],
      spawned: 0,
      laid: [],
      ways: 0,
      wave: 0,
      queue: [],
      next: null,
      bank: gold,
      lives,
      towers: [],
      creeps: [],
      nextId: 1,
      scores: Array.from({ length: count }, () => 0),
      seen: Array.from({ length: count }, () => 0),
      leaked: 0,
      kills: 0,
      banner: null,
      events: [],
      mutators: [],
      offer: null,
      weather: null,
      nemesis: null,
      hero: null,
      banks: [],
      livesBy: [],
      zones: [],
      traitor: -1,
      cleared: false,
    };
    // A named field's roads are its own; anything else's come from the seed.
    const named = rules.map && BULWARK_MAPS[rules.map];
    const roads = named ? layRoads(nextRandom({ rng: named.seed })) : layRoads(nextRandom(s));
    s.road = roads.cells;
    s.entries = roads.entries;
    s.exit = roads.exit;
    s.paths = roads.paths;
    if (rivals(s)) {
      s.banks = Array.from({ length: count }, () => gold);
      s.livesBy = Array.from({ length: count }, () => lives);
    }
    if (lanes(s)) s.zones = zonesOf(s);
    if (rules.crew === "traitor" && count >= 3) s.traitor = Math.floor(nextRandom(s)() * count);
    if (rules.mode === "wild") {
      const [gx, gy] = cellCentre(s.exit);
      s.hero = { x: gx, y: gy - ROW_STEP, tx: gx, ty: gy - ROW_STEP, cool: 0, seat: 0, grumble: RATE * 30 };
    }
    return s;
  },
  idle: IDLE,
  input: anyInput,
  // The Original takes its own commands: a new one (hero, pick, raid) is nothing to it.
  step: (s, inputs) => (isOriginal(s) ? originalBulwark.step(s, inputs as never) : step(s, inputs)),
  view: (s) => (isOriginal(s) ? originalBulwark.view(s) : view(s)),
  bot: (s, seat, style, rand) => (isOriginal(s) ? originalBulwark.bot!(s, seat, style, rand) : bot(s, seat, style, rand)),
  summary: (s) => (isOriginal(s) ? originalBulwark.summary(s) : summary(s)),
};
