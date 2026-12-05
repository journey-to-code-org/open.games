// Tower of Ryan (`bulwark` in code, its first name): a tower defence, the second game on the arcade kit. A road winds down the field, a
// different one every game; wave after wave walks it; whatever reaches the bottom costs a life.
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
// Everything in the state is a whole number: positions in field units (6000 by 8000, cells of
// 500), timers in ticks. A seat's input is a command with a number on it, and a command is carried
// out once: when its number is new. So an input can be held for as long as a room likes without
// anything being built twice.
import type { PlayStyle } from "@journey-to-code/rules";
import { heading8, points, type ArcadeBuild, type ArcadeEvent, type ArcadeGame, type ArcadeSummary, type ArcadeThing, type ArcadeView } from "./arcade.js";
import { nextRandom, who, type BaseRules } from "./table.js";

export const BULWARK_FIELD = { width: 6000, height: 8000 };
export const BULWARK_GRID = { cols: 12, rows: 16, cell: 500 };
const W = BULWARK_FIELD.width;
const H = BULWARK_FIELD.height;
const { cols: COLS, rows: ROWS, cell: CELL } = BULWARK_GRID;
const RATE = 60;
const MAX_CREEPS = 320;
/** Ticks between the last of one wave coming on and the next wave starting by itself. */
const BREATH = RATE * 12;
const FIRST_BREATH = RATE * 20;
const TONES = ["blue", "red", "green", "gold"];

/**
 * How the game is played. Classic: the road is the road, towers stand beside it, and nothing touches
 * a tower. Siege: towers may stand on the road too, and the waves fight back: some smash towers,
 * some lay new road, and they all find their own way down (see "Siege" below).
 */
export type BulwarkMode = "classic" | "siege";
export const BULWARK_MODES: BulwarkMode[] = ["classic", "siege"];

export interface BulwarkRules extends BaseRules {
  /** How many may get through. */
  lives: number;
  /** Gold to start with. */
  gold: number;
  /** How much the waves can take, as a percentage. */
  toughness: number;
  /** Gold in the bank earns 4% at the start of each wave (150 at most). */
  interest: boolean;
  /** Classic, or Siege. Rules saved before there were modes are Classic. */
  mode: BulwarkMode;
}

export const BULWARK_PRESETS: BulwarkRules[] = [
  { id: "standard", name: "Standard", lives: 20, gold: 220, toughness: 100, interest: true, mode: "classic" },
  { id: "gentle", name: "Gentle", lives: 30, gold: 300, toughness: 80, interest: true, mode: "classic" },
  { id: "grim", name: "Grim", lives: 10, gold: 200, toughness: 125, interest: true, mode: "classic" },
  { id: "lastgate", name: "Last gate", lives: 1, gold: 260, toughness: 100, interest: false, mode: "classic" },
  { id: "siege", name: "Siege", lives: 20, gold: 300, toughness: 100, interest: true, mode: "siege" },
];

// ---- How many towers ----------------------------------------------------------------------------
//
// No rule has ever capped how many towers a player builds: what capped it was room, every square
// that is not road. These are the numbers that do bound it (see DESIGN-CHANGES.md for old and new).

/** Siege only: towers may stand on road squares too, as long as a way down is left open. Classic keeps them off the road. */
export const BULWARK_BUILD_ON_ROAD: Record<BulwarkMode, boolean> = { classic: false, siege: true };
/** The computer player stops putting up new towers and turns to upgrading once there are this many (was 26). */
export const BULWARK_BOT_UPGRADE_AT = 36;
/** The computer player builds no more than this many towers, whatever its gold (was 60). */
export const BULWARK_BOT_MAX_TOWERS = 90;

export type TowerKind = "dart" | "mortar" | "frost" | "tesla" | "sniper";
export const BULWARK_TOWERS: TowerKind[] = ["dart", "mortar", "frost", "tesla", "sniper"];

/** What a seat asks for. It is carried out on the tick its `n` is first seen, and not again. */
export interface BulwarkInput {
  /** A number that is different for every command a seat gives: one more each time will do. */
  n: number;
  cmd: "none" | "build" | "upgrade" | "sell" | "send";
  /** The cell: for building, where; for upgrading and selling, whose. */
  col: number;
  row: number;
  /** For building: what. */
  kind: TowerKind;
}

interface Level {
  cost: number;
  range: number;
  dmg: number;
  /** Ticks between shots. */
  cool: number;
  /** Mortar: how far the blast reaches. Tesla: how many it jumps to. Frost: speed left, in tenths. */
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
      { cost: 50, range: 1400, dmg: 9, cool: 18, extra: 0, hp: 150 },
      { cost: 50, range: 1500, dmg: 17, cool: 16, extra: 0, hp: 240 },
      { cost: 110, range: 1700, dmg: 32, cool: 13, extra: 0, hp: 380 },
    ],
  },
  mortar: {
    label: "Mortar",
    hint: "A slow shell that hits everything near where it lands. Cannot hit flyers.",
    tone: "orange",
    levels: [
      { cost: 120, range: 1800, dmg: 38, cool: 84, extra: 550, hp: 260 },
      { cost: 120, range: 2000, dmg: 70, cool: 78, extra: 600, hp: 400 },
      { cost: 250, range: 2200, dmg: 130, cool: 70, extra: 700, hp: 620 },
    ],
  },
  frost: {
    label: "Frost",
    hint: "Slows everything in reach, flyers too. Hardly hurts.",
    tone: "teal",
    levels: [
      { cost: 90, range: 1100, dmg: 2, cool: 30, extra: 6, hp: 180 },
      { cost: 90, range: 1300, dmg: 4, cool: 30, extra: 5, hp: 290 },
      { cost: 190, range: 1500, dmg: 8, cool: 30, extra: 4, hp: 450 },
    ],
  },
  tesla: {
    label: "Tesla",
    hint: "Lightning that jumps from one to the next, straight through armour.",
    tone: "purple",
    levels: [
      { cost: 160, range: 1300, dmg: 14, cool: 26, extra: 3, hp: 200 },
      { cost: 160, range: 1400, dmg: 22, cool: 24, extra: 4, hp: 330 },
      { cost: 330, range: 1500, dmg: 34, cool: 22, extra: 6, hp: 500 },
    ],
  },
  sniper: {
    label: "Sniper",
    hint: "Reaches across the field and picks the strongest. Slow to reload.",
    tone: "gold",
    levels: [
      { cost: 140, range: 3200, dmg: 90, cool: 110, extra: 0, hp: 160 },
      { cost: 140, range: 3600, dmg: 180, cool: 104, extra: 0, hp: 260 },
      { cost: 290, range: 4000, dmg: 360, cool: 96, extra: 0, hp: 400 },
    ],
  },
};

export type CreepKind = "grunt" | "runner" | "swarm" | "brute" | "flyer" | "boss";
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
}
const CREEPS: Record<CreepKind, CreepData> = {
  grunt: { hp: 60, speed: 14, bounty: 6, armour: 0, r: 150, lives: 1, tone: "red", from: 1, plural: "grunts", smash: 0, roadworks: true },
  runner: { hp: 36, speed: 26, bounty: 6, armour: 0, r: 120, lives: 1, tone: "orange", from: 2, plural: "runners", smash: 0, roadworks: false },
  swarm: { hp: 16, speed: 19, bounty: 3, armour: 0, r: 90, lives: 1, tone: "pink", from: 3, plural: "swarmers", smash: 0, roadworks: false },
  brute: { hp: 340, speed: 9, bounty: 22, armour: 4, r: 210, lives: 2, tone: "grey", from: 5, plural: "brutes", smash: 12, roadworks: false },
  flyer: { hp: 70, speed: 18, bounty: 10, armour: 0, r: 140, lives: 1, tone: "blue", from: 7, plural: "flyers", smash: 0, roadworks: false },
  boss: { hp: 3200, speed: 7, bounty: 220, armour: 5, r: 320, lives: 10, tone: "crimson", from: 10, plural: "bosses", smash: 60, roadworks: false },
};
/** Every kind that comes down the field and what it does, for tuning and for tests. Read only. */
export const BULWARK_CREEPS: Readonly<Record<CreepKind, Readonly<CreepData>>> = CREEPS;

// ---- Siege's numbers ----------------------------------------------------------------------------

/** Ticks between one blow at a tower and the next. */
const SMASH_COOL = 90;
/** How near a smasher must be to a tower's middle to hit it in passing: the squares straight beside it, not the corners. */
const SMASH_REACH = 560;
/** Ticks to lay one square of road. */
export const BULWARK_ROAD_TICKS = 240;
/** How many pieces of roadworks may be going on at once, across the whole field. */
export const BULWARK_ROAD_CREWS = 1;
/** The most squares of new road one piece of roadworks lays. */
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
}
interface Creep {
  id: number;
  kind: CreepKind;
  /** How far along its way it is, in field units. In Siege, for a walker: how near the gate, worked out each tick. */
  d: number;
  hp: number;
  max: number;
  /** Ticks of slowing left, and the speed it leaves, in tenths. */
  slow: number;
  slowTo: number;
  bounty: number;
  /** Siege, walkers only: where it is, in field units, */
  x?: number;
  y?: number;
  /** the square it is walking to (−1: out through the gate), */
  to?: number;
  /** ticks until it can strike a tower again, and how hard it strikes (0: never), */
  hold?: number;
  smash?: number;
  /** and, for a kind that lays road, the squares it means to lay, the first being laid now, with the ticks it has left. */
  plan?: number[];
  work?: number;
}
interface Spawn {
  at: number;
  kind: CreepKind;
}

export interface BulwarkState {
  rules: BulwarkRules;
  seats: number;
  rng: number;
  tick: number;
  phase: "play" | "over";
  /** The road, as cells (row × 12 + col), from the top of the field to the bottom. */
  road: number[];
  /** Siege: squares of road the waves have laid, in the order they were laid. Always empty in Classic. */
  laid: number[];
  /** Siege: one more every time the ground changes (a tower up or down, road laid), so the ways down are worked out again. */
  ways: number;
  /** The wave that is on now, or the last that was. */
  wave: number;
  /** What is still to come on of the wave that is on. */
  queue: Spawn[];
  /** The wave after: what is in it, and the tick it starts by itself. Null while one is coming on. */
  next: { wave: number; at: number; spawns: Spawn[] } | null;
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
}

const IDLE: BulwarkInput = { n: 0, cmd: "none", col: 0, row: 0, kind: "dart" };
const clamp = (n: number, low: number, high: number) => (n < low ? low : n > high ? high : n);
const whole = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) + 0 : 0);
const CMDS = ["none", "build", "upgrade", "sell", "send"];

function safeInput(given: unknown): BulwarkInput {
  if (!given || typeof given !== "object") return IDLE;
  const g = given as Record<string, unknown>;
  const cmd = CMDS.includes(g.cmd as string) ? (g.cmd as BulwarkInput["cmd"]) : "none";
  return {
    n: clamp(whole(g.n), 0, 2 ** 31 - 1),
    cmd,
    col: clamp(whole(g.col), 0, COLS - 1),
    row: clamp(whole(g.row), 0, ROWS - 1),
    kind: BULWARK_TOWERS.includes(g.kind as TowerKind) ? (g.kind as TowerKind) : "dart",
  };
}

function say(s: BulwarkState, kind: string, x: number, y: number, more: Partial<ArcadeEvent> = {}) {
  if (s.events.length < 120) s.events.push({ kind, x, y, ...more });
}
const centre = (col: number, row: number): [number, number] => [col * CELL + CELL / 2, row * CELL + CELL / 2];
const towerAt = (s: BulwarkState, col: number, row: number) => s.towers.find((t) => t.col === col && t.row === row);
const levelOf = (t: Tower) => TOWERS[t.kind].levels[t.level - 1]!;

// ---- The road ------------------------------------------------------------------------------------

/**
 * A road from the top of the field to the bottom, winding from side to side: down a little, across
 * to the far side, down a little more, back again. Runs across are at least three rows apart, so
 * there is always ground between them to build on.
 */
function layRoad(rand: () => number): number[] {
  const pick = (low: number, high: number) => low + Math.floor(rand() * (high - low + 1));
  const cells: number[] = [];
  let col = pick(2, COLS - 3);
  let row = 0;
  let left = rand() < 0.5;
  let turn = pick(1, 2);
  cells.push(col);
  while (true) {
    while (row < Math.min(turn, ROWS - 1)) cells.push(++row * COLS + col);
    if (row >= ROWS - 1 || turn > ROWS - 3) break;
    const to = left ? pick(0, 2) : pick(COLS - 3, COLS - 1);
    while (col !== to) {
      col += to > col ? 1 : -1;
      cells.push(row * COLS + col);
    }
    left = !left;
    turn += pick(3, 4);
  }
  while (row < ROWS - 1) cells.push(++row * COLS + col);
  return cells;
}

/** The road as points to walk: in above the first cell, through every cell's middle, out below the last. */
function waypoints(road: readonly number[]): [number, number][] {
  const first = road[0]!;
  const last = road[road.length - 1]!;
  return [[(first % COLS) * CELL + CELL / 2, -CELL / 2], ...road.map((c) => centre(c % COLS, Math.floor(c / COLS))), [(last % COLS) * CELL + CELL / 2, H + CELL / 2]];
}
const roadLength = (road: readonly number[]) => (road.length + 1) * CELL;
/** The straight line a flyer takes, from where the road comes in to where it goes out. */
function flightLength(wp: readonly [number, number][]) {
  const [ax, ay] = wp[0]!;
  const [bx, by] = wp[wp.length - 1]!;
  return Math.round(Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)));
}

/** Where a creep is. Walkers are on the road; flyers go straight over everything. */
function place(c: Creep, wp: readonly [number, number][], flight: number): [number, number] {
  // Siege's walkers keep where they are themselves.
  if (c.x !== undefined) return [c.x, c.y!];
  if (c.kind === "flyer") {
    const [ax, ay] = wp[0]!;
    const [bx, by] = wp[wp.length - 1]!;
    const d = Math.min(c.d, flight);
    return [ax + Math.round(((bx - ax) * d) / flight), ay + Math.round(((by - ay) * d) / flight)];
  }
  const i = Math.min(Math.floor(c.d / CELL), wp.length - 2);
  const part = c.d - i * CELL;
  const [ax, ay] = wp[i]!;
  const [bx, by] = wp[i + 1]!;
  // Every stretch is one cell long and straight along x or y, so this is exact.
  return [ax + Math.sign(bx - ax) * Math.min(part, CELL), ay + Math.sign(by - ay) * Math.min(part, CELL)];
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
    row("boss", wave / 10, 150, end + 40);
    row("runner", 6 + Math.floor(wave / 3), 16, end + 120);
  } else {
    const open = (Object.keys(CREEPS) as CreepKind[]).filter((k) => k !== "boss" && CREEPS[k].from <= wave);
    const main = open[Math.floor(rand() * open.length)]!;
    const size: Record<CreepKind, number> = { grunt: 8 + wave, runner: 7 + wave, swarm: 16 + wave * 2, brute: 2 + Math.floor(wave / 3), flyer: 5 + Math.floor(wave / 2), boss: 0 };
    const gap: Record<CreepKind, number> = { grunt: 28, runner: 20, swarm: 9, brute: 70, flyer: 30, boss: 0 };
    let end = row(main, size[main], Math.max(6, gap[main] - Math.floor(wave / 4)), 0);
    if (wave >= 4) {
      const side = open[Math.floor(rand() * open.length)]!;
      end = row(side, Math.round(size[side] / 2), Math.max(6, gap[side] - Math.floor(wave / 4)), Math.floor(end / 2));
    }
  }
  return spawns.sort((a, b) => a.at - b.at);
}

/** "12 grunts, 6 runners". */
function preview(spawns: readonly Spawn[]): string {
  const count = new Map<CreepKind, number>();
  for (const sp of spawns) count.set(sp.kind, (count.get(sp.kind) ?? 0) + 1);
  return [...count].map(([kind, n]) => (n === 1 ? `1 ${kind}` : `${n} ${CREEPS[kind].plural}`)).join(", ");
}

const sendBonus = (s: BulwarkState) => (s.next ? Math.max(0, Math.floor(((s.next.at - s.tick) * (4 + s.next.wave)) / (RATE * 4))) : 0);

function startWave(s: BulwarkState, early: boolean, seat = 0) {
  if (!s.next) return;
  const mid: [number, number] = [W / 2, H / 2];
  if (early) {
    const bonus = sendBonus(s);
    if (bonus > 0) {
      s.bank += bonus;
      s.scores[seat] = s.scores[seat]! + bonus * 5;
      say(s, "send", ...mid, { seat, amount: bonus, text: `Sent early +${bonus}` });
    }
  }
  if (s.wave > 0) {
    // A wave seen off: pay for the bank, and points for everyone still watching the gate.
    const pay = 20 + 5 * s.wave;
    s.bank += pay;
    const share = s.wave * 50;
    s.scores = s.scores.map((n) => n + share);
    say(s, "pay", W / 2, H - 1000, { amount: pay, text: `Wave ${s.wave} held +${pay}` });
  }
  if (s.rules.interest && s.next.wave > 1) {
    const earned = Math.min(150, Math.floor(s.bank / 25));
    if (earned > 0) {
      s.bank += earned;
      say(s, "interest", W / 2, H - 700, { amount: earned, text: `Interest +${earned}` });
    }
  }
  s.wave = s.next.wave;
  s.queue = s.next.spawns.map((sp) => ({ at: s.tick + 1 + sp.at, kind: sp.kind }));
  s.next = null;
  s.banner = { text: s.wave % 10 === 0 ? "Boss wave" : `Wave ${s.wave}`, until: s.tick + 110 };
  say(s, "wave", ...mid, { amount: s.wave });
}

function spawn(s: BulwarkState, kind: CreepKind) {
  if (s.creeps.length >= MAX_CREEPS) return;
  const base = CREEPS[kind];
  const n = s.wave - 1;
  // Tougher every wave, and faster than the gold comes in: sooner or later the gate falls.
  const hp = Math.max(1, Math.round((base.hp * (100 + 12 * n + 2 * n * n) * s.rules.toughness) / 10_000));
  const c: Creep = { id: s.nextId++, kind, d: 0, hp, max: hp, slow: 0, slowTo: 10, bounty: base.bounty + Math.floor((base.bounty * n) / 12) };
  if (siege(s) && kind !== "flyer") {
    // In above the road's first square, as in Classic, and from there its own way down.
    const [x] = cellCentre(ENTRY(s));
    Object.assign(c, { x, y: -CELL / 2, to: ENTRY(s), hold: 0, smash: smashOf(s, kind) });
  }
  s.creeps.push(c);
}

// ---- Siege: the ways down -----------------------------------------------------------------------
//
// In Siege a walker is not tied to the road as it was laid: it walks from square to square, on road
// (the first road and any the waves have laid), towards the gate, the way a shared map of distances
// says. The maps are worked out once each time the ground changes (`ways` goes up) and kept beside
// the state, never in it, so nothing is worked out per creep per tick:
//
//   - `walk`: squares to the gate for one who goes round towers. A tower on a road square blocks it.
//   - `smash` (one for each kind that smashes): ticks to the gate for one who may go through a tower
//     instead, a tower costing the ticks it takes that kind to knock it down. It goes through only
//     where that is quicker than going round.
//   - `goal`: squares to the gate along road, towers or not: how near the gate a walker is, for the
//     towers to pick the one furthest along.
//
// Every walker steps only to a square strictly nearer the gate by its own map, so it can't go back
// and forth; a tower can't go up where it would leave a walker with no way down, so none is ever
// stuck; and the gate can always be reached, so a game can always end.

const FAR = 1_000_000_000;
const ENTRY = (s: BulwarkState) => s.road[0]!;
const EXIT = (s: BulwarkState) => s.road[s.road.length - 1]!;
const siege = (s: BulwarkState) => s.rules.mode === "siege";
/** The squares next to a square, in a fixed order: down, left, right, up. */
function around(cell: number): number[] {
  const col = cell % COLS;
  const row = Math.floor(cell / COLS);
  const out: number[] = [];
  if (row < ROWS - 1) out.push(cell + COLS);
  if (col > 0) out.push(cell - 1);
  if (col < COLS - 1) out.push(cell + 1);
  if (row > 0) out.push(cell - COLS);
  return out;
}
const cellCentre = (cell: number): [number, number] => centre(cell % COLS, Math.floor(cell / COLS));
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

/** Squares to the gate, one a step, over road squares `open` says may be walked. */
function stepsToGate(s: BulwarkState, road: Uint8Array, open: (cell: number) => boolean): Int32Array {
  const dist = new Int32Array(COLS * ROWS).fill(FAR);
  const exit = EXIT(s);
  if (!open(exit)) return dist;
  dist[exit] = 0;
  const queue = [exit];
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
  const exit = EXIT(s);
  // dist[c]: ticks from the middle of c (anything that stood on c already down) to out through the
  // gate. Stepping from n into its neighbour m costs `entering(m)`: the walk, and the tower on m.
  dist[exit] = Math.ceil(CELL / CREEPS[kind].speed);
  // A plain Dijkstra: 192 squares, so picking the nearest by looking at them all is cheap enough.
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
  s.towers.forEach((t, i) => (tower[t.row * COLS + t.col] = i));
  const ways: Ways = {
    ways: s.ways,
    road,
    tower,
    walk: stepsToGate(s, road, (c) => tower[c]! < 0),
    goal: stepsToGate(s, road, () => true),
    smash: new Map(),
  };
  for (const kind of Object.keys(CREEPS) as CreepKind[]) if (CREEPS[kind].smash > 0) ways.smash.set(kind, ticksToGate(s, road, tower, kind));
  kept.set(s, ways);
  return ways;
}
/** The ground changed: work the ways down out again when next they are wanted. */
const groundChanged = (s: BulwarkState) => void (s.ways++, kept.delete(s));

/** The square a walker is in: the one it is walking to, or the one it is in the middle of. */
const squareOf = (c: Creep) => (c.to !== undefined && c.to >= 0 ? c.to : -1);

/**
 * Would a tower on `cell` leave every walker that can't smash a way down? The road's way in must
 * still reach the gate, and so must the square every such walker is on or walking to.
 */
function leavesAWay(s: BulwarkState, cell: number): boolean {
  const w = waysOf(s);
  const walk = stepsToGate(s, w.road, (c) => c !== cell && w.tower[c]! < 0);
  if (walk[ENTRY(s)]! >= FAR) return false;
  for (const c of s.creeps) {
    if (c.kind === "flyer" || (c.smash ?? 0) > 0) continue;
    const sq = squareOf(c);
    if (sq >= 0 && walk[sq]! >= FAR) return false;
  }
  return true;
}

/** A walker's square is taken by a creep standing on or walking into it. */
const trodden = (s: BulwarkState, cell: number) => s.creeps.some((c) => c.kind !== "flyer" && (squareOf(c) === cell || (c.x !== undefined && Math.floor(c.y! / CELL) * COLS + Math.floor(c.x / CELL) === cell && c.y! >= 0)));

/**
 * Roadworks. A kind that lays road, standing in the middle of road square `here`, looks for a
 * shorter way to the gate that it could lay: up to BULWARK_ROAD_REACH squares of bare ground (no
 * tower, nobody else's roadworks), from `here` to a road square that is open and nearer the gate.
 * It counts only if the whole way, new road and old, is strictly fewer squares than the way it
 * has. The shortest such way wins (then the one with less to lay, then the first found).
 */
function planRoad(s: BulwarkState, here: number, w: Ways): number[] | null {
  const now = w.walk[here]!;
  if (now >= FAR) return null;
  const taken = new Set<number>();
  let crews = 0;
  for (const c of s.creeps) {
    if (c.plan?.length) crews++;
    for (const p of c.plan ?? []) taken.add(p);
  }
  if (crews >= BULWARK_ROAD_CREWS) return null;
  const ground = (cell: number) => !w.road[cell] && w.tower[cell]! < 0 && !taken.has(cell);
  const from = new Map<number, number>([[here, -1]]);
  let edge = [here];
  let best: { total: number; laid: number; end: number } | null = null;
  for (let depth = 1; depth <= BULWARK_ROAD_REACH && edge.length; depth++) {
    const next: number[] = [];
    for (const at of edge) {
      for (const g of around(at)) {
        if (from.has(g) || !ground(g)) continue;
        from.set(g, at);
        next.push(g);
        for (const r of around(g)) {
          if (r === here || !w.road[r] || w.tower[r]! >= 0 || w.walk[r]! >= FAR) continue;
          const total = depth + 1 + w.walk[r]!;
          if (total < now && (!best || total < best.total)) best = { total, laid: depth, end: g };
        }
      }
    }
    edge = next;
  }
  if (!best) return null;
  const plan: number[] = [];
  for (let at = best.end; at !== here; at = from.get(at)!) plan.unshift(at);
  return plan;
}

/** A tower knocked down: gone, every trace of it, and the ground changes. Nothing is paid back. */
function wreck(s: BulwarkState, t: Tower) {
  const [x, y] = centre(t.col, t.row);
  s.towers = s.towers.filter((o) => o !== t);
  groundChanged(s);
  say(s, "tower-down", x, y, { seat: t.seat, tone: TOWERS[t.kind].tone, text: `${TOWERS[t.kind].label} lost` });
}

/** A blow at a tower. */
function strike(s: BulwarkState, c: Creep, t: Tower) {
  const blow = c.smash ?? 0;
  if (blow <= 0) return;
  c.hold = SMASH_COOL;
  t.hp = Math.max(0, t.hp - blow);
  const [x, y] = centre(t.col, t.row);
  say(s, "struck", c.x ?? x, c.y ?? y, { to: [x, y], amount: Math.round((t.hp * 1000) / t.maxHp), tone: TOWERS[t.kind].tone });
  if (t.hp <= 0) wreck(s, t);
}

/**
 * A walker in the middle of square `here` decides where next: the next square of its roadworks,
 * or a square strictly nearer the gate by its own map. Returns the square to walk to, -1 for out
 * through the gate, or null to stay where it is this tick (laying road, smashing what is in the
 * way, or, which the rules above keep from ever happening, nowhere to go).
 */
function decide(s: BulwarkState, c: Creep, here: number): number | null {
  const w = waysOf(s);
  const data = CREEPS[c.kind];
  // Roadworks first: lay the next square, then walk onto it.
  if (data.roadworks && !c.plan?.length) {
    const plan = planRoad(s, here, w);
    if (plan) {
      c.plan = plan;
      c.work = BULWARK_ROAD_TICKS;
      say(s, "roadworks", ...cellCentre(plan[0]!), { amount: plan.length });
    }
  }
  if (c.plan?.length) {
    const next = c.plan[0]!;
    if (w.tower[next]! >= 0 || !around(here).includes(next)) {
      // Built over, or it lost its place: give it up.
      c.plan = undefined;
      c.work = undefined;
    } else if (w.road[next]) {
      c.plan.shift();
      if (!c.plan.length) c.plan = c.work = undefined;
      else c.work = BULWARK_ROAD_TICKS;
      return next;
    } else {
      c.work = (c.work ?? BULWARK_ROAD_TICKS) - 1;
      if (c.work > 0) return null;
      s.laid.push(next);
      groundChanged(s);
      say(s, "laid", ...cellCentre(next), { amount: c.plan.length - 1 });
      return null; // walked onto next tick, once the ground is worked out again
    }
  }
  if (here === EXIT(s)) {
    // The gate: through it, unless a tower stands in it, and then only a smasher gets out.
    return -1;
  }
  const blow = c.smash ?? 0;
  const map = blow > 0 ? w.smash.get(c.kind)! : w.walk;
  // Only ever a square strictly nearer by its own map (so it can't go back and forth), and of
  // those the cheapest to step into and on from.
  const cost = (n: number) => (blow > 0 ? entering(s, w.tower, c.kind, n) : 0) + map[n]!;
  let best = -1;
  for (const n of around(here)) {
    if (!w.road[n] || map[n]! >= FAR || (blow <= 0 && w.tower[n]! >= 0)) continue;
    if (map[n]! < map[here]! && (best < 0 || cost(n) < cost(best))) best = n;
  }
  if (best < 0) return null;
  const standing = w.tower[best]!;
  if (standing >= 0) {
    // In the way, and quicker to go through: knock it down first.
    if ((c.hold ?? 0) <= 0) strike(s, c, s.towers[standing]!);
    return null;
  }
  return best;
}

/** One tick of a walker in Siege. False once it is through the gate. */
function walkSiege(s: BulwarkState, c: Creep): boolean {
  const data = CREEPS[c.kind];
  if ((c.hold ?? 0) > 0) c.hold!--;
  let budget = c.slow > 0 ? Math.max(1, Math.floor((data.speed * c.slowTo) / 10)) : data.speed;
  for (let leg = 0; leg < 3 && budget > 0; leg++) {
    const to = c.to!;
    const [tx, ty] = to >= 0 ? cellCentre(to) : [c.x!, H + CELL / 2];
    const gap = Math.abs(tx - c.x!) + Math.abs(ty - c.y!);
    const go = Math.min(gap, budget);
    c.x! += Math.sign(tx - c.x!) * Math.min(go, Math.abs(tx - c.x!));
    c.y! += Math.sign(ty - c.y!) * Math.min(go, Math.abs(ty - c.y!));
    budget -= go;
    if (go < gap) break;
    if (to < 0) return false;
    const next = decide(s, c, to);
    if (next === null) break;
    c.to = next;
  }
  // Smashers hit what they pass: the nearest tower in reach, without stopping.
  if ((c.smash ?? 0) > 0 && (c.hold ?? 0) <= 0) {
    let near: Tower | null = null;
    let nearD = SMASH_REACH * SMASH_REACH + 1;
    for (const t of s.towers) {
      const [x, y] = centre(t.col, t.row);
      const d = (x - c.x!) * (x - c.x!) + (y - c.y!) * (y - c.y!);
      if (d < nearD || (d === nearD && near && t.id < near.id)) {
        near = t;
        nearD = d;
      }
    }
    if (near) strike(s, c, near);
  }
  // How near the gate, for the towers: further along is a bigger number, as in Classic.
  const w = waysOf(s);
  const sq = c.to! >= 0 ? c.to! : EXIT(s);
  const [sx, sy] = cellCentre(sq);
  const rest = (c.to! < 0 ? 0 : (w.goal[sq]! >= FAR ? COLS * ROWS : w.goal[sq]!) + 1) * CELL + Math.abs(sx - c.x!) + Math.abs(sy - c.y!);
  c.d = Math.max(0, COLS * ROWS * CELL - rest);
  return c.y! < H + CELL / 2;
}

// ---- Commands ------------------------------------------------------------------------------------

function obey(s: BulwarkState, seat: number, input: BulwarkInput) {
  const [x, y] = centre(input.col, input.row);
  const refuse = (text: string) => say(s, "nope", x, y, { seat, text });
  if (input.cmd === "send") {
    if (s.next) startWave(s, true, seat);
    return;
  }
  const standing = towerAt(s, input.col, input.row);
  if (input.cmd === "build") {
    const level = TOWERS[input.kind].levels[0];
    const cell = input.row * COLS + input.col;
    if (!BULWARK_BUILD_ON_ROAD[s.rules.mode] && s.road.includes(cell)) return refuse("That's the road");
    if (standing) return refuse("Something is there");
    if (s.bank < level.cost) return refuse("Not enough gold");
    if (siege(s)) {
      if (trodden(s, cell)) return refuse("Something is in the way");
      if (waysOf(s).road[cell] && !leavesAWay(s, cell)) return refuse("That would close the way");
    }
    s.bank -= level.cost;
    s.towers.push({ id: s.nextId++, kind: input.kind, col: input.col, row: input.row, level: 1, cool: 0, spent: level.cost, seat, aim: 27000, hp: level.hp, maxHp: level.hp });
    if (siege(s)) groundChanged(s);
    say(s, "built", x, y, { seat, tone: TOWERS[input.kind].tone });
  } else if (input.cmd === "upgrade") {
    if (!standing) return refuse("Nothing there");
    const level = TOWERS[standing.kind].levels[standing.level];
    if (!level) return refuse("As good as it gets");
    if (s.bank < level.cost) return refuse("Not enough gold");
    s.bank -= level.cost;
    standing.level++;
    standing.spent += level.cost;
    // Stronger walls too: what it has taken stays taken.
    standing.hp += level.hp - standing.maxHp;
    standing.maxHp = level.hp;
    if (siege(s)) groundChanged(s);
    say(s, "upgraded", x, y, { seat, amount: standing.level, tone: TOWERS[standing.kind].tone });
  } else if (input.cmd === "sell") {
    if (!standing) return refuse("Nothing there");
    // A tower that has been hurt sells for less: 70% of what went in, times what is left of it.
    const back = sellValue(standing);
    s.bank += back;
    s.towers = s.towers.filter((t) => t !== standing);
    if (siege(s)) groundChanged(s);
    say(s, "sold", x, y, { seat, amount: back, text: `+${back}` });
  }
}
const sellValue = (t: Tower) => (t.hp >= t.maxHp ? Math.floor((t.spent * 7) / 10) : Math.floor((t.spent * 7 * t.hp) / (10 * t.maxHp)));

// ---- A tick --------------------------------------------------------------------------------------

function hurt(s: BulwarkState, c: Creep, dmg: number, piercing: boolean, seat: number) {
  if (c.hp <= 0) return;
  const through = piercing ? dmg : Math.max(1, dmg - CREEPS[c.kind].armour * 2);
  c.hp -= through;
  if (c.hp <= 0) {
    s.bank += c.bounty;
    s.kills++;
    s.scores[seat] = s.scores[seat]! + c.bounty * 10;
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
  while (s.queue.length && s.queue[0]!.at <= s.tick) spawn(s, s.queue.shift()!.kind);
  if (!s.queue.length && !s.next) s.next = { wave: s.wave + 1, at: s.tick + (s.wave === 0 ? FIRST_BREATH : BREATH), spawns: composeWave(s, s.wave + 1) };
  if (s.next && s.tick >= s.next.at) startWave(s, false);

  const wp = waypoints(s.road);
  const flight = flightLength(wp);
  const walk = roadLength(s.road);

  // Everything walks, or flies. What gets to the end is through the gate.
  const spots = new Map<Creep, [number, number]>();
  const gate = siege(s);
  s.creeps = s.creeps.filter((c) => {
    let through: boolean;
    if (gate && c.x !== undefined) {
      through = !walkSiege(s, c);
      if (c.slow > 0) c.slow--;
    } else {
      const speed = CREEPS[c.kind].speed;
      c.d += c.slow > 0 ? Math.max(1, Math.floor((speed * c.slowTo) / 10)) : speed;
      if (c.slow > 0) c.slow--;
      through = c.d >= (c.kind === "flyer" ? flight : walk);
    }
    if (through) {
      s.lives -= CREEPS[c.kind].lives;
      s.leaked++;
      say(s, "leak", wp[wp.length - 1]![0], H - 150, { amount: CREEPS[c.kind].lives, text: `−${CREEPS[c.kind].lives}` });
      return false;
    }
    return true;
  });
  // Where everything is once all have moved (in Siege a tower knocked down mid-tick changes nothing here).
  for (const c of s.creeps) spots.set(c, place(c, wp, flight));

  // The towers.
  for (const t of s.towers) {
    if (t.cool > 0) {
      t.cool--;
      continue;
    }
    const level = levelOf(t);
    const [tx, ty] = centre(t.col, t.row);
    const reach = level.range * level.range;
    const inReach = (c: Creep) => {
      const [x, y] = spots.get(c)!;
      return c.hp > 0 && (x - tx) * (x - tx) + (y - ty) * (y - ty) <= reach;
    };
    if (t.kind === "frost") {
      let any = false;
      for (const c of s.creeps) {
        if (!inReach(c)) continue;
        any = true;
        // The coldest tower in reach is the one that counts.
        c.slowTo = Math.min(c.slow > 0 ? c.slowTo : 10, level.extra);
        c.slow = 45;
        hurt(s, c, level.dmg, true, t.seat);
      }
      if (any) {
        t.cool = level.cool;
        say(s, "frost", tx, ty, { amount: level.range });
      }
      continue;
    }
    // Who to fire at: the one furthest along, or for a sniper the one with most left in it.
    let target: Creep | null = null;
    for (const c of s.creeps) {
      if (!inReach(c) || (t.kind === "mortar" && c.kind === "flyer")) continue;
      if (!target || (t.kind === "sniper" ? c.hp > target.hp || (c.hp === target.hp && c.d > target.d) : c.d > target.d)) target = c;
    }
    if (!target) continue;
    t.cool = level.cool;
    const [x, y] = spots.get(target)!;
    t.aim = heading8(x - tx, y - ty);
    const tone = TOWERS[t.kind].tone;
    if (t.kind === "mortar") {
      const blast = level.extra * level.extra;
      for (const c of s.creeps) {
        if (c.kind === "flyer" || c.hp <= 0) continue;
        const [cx, cy] = spots.get(c)!;
        if ((cx - x) * (cx - x) + (cy - y) * (cy - y) <= blast) hurt(s, c, level.dmg, false, t.seat);
      }
      say(s, "shell", tx, ty, { to: [x, y], amount: level.extra, tone });
    } else if (t.kind === "tesla") {
      // It jumps from one to the nearest it hasn't touched, a little weaker each time.
      const struck = new Set<Creep>();
      let from: [number, number] = [tx, ty];
      let at: Creep | null = target;
      let dmg = level.dmg;
      for (let jump = 0; at && jump < level.extra; jump++) {
        struck.add(at);
        const here: [number, number] = spots.get(at)!;
        hurt(s, at, dmg, true, t.seat);
        say(s, "zap", from[0], from[1], { to: here, tone });
        from = here;
        dmg = Math.max(1, Math.floor((dmg * 8) / 10));
        let nearest: Creep | null = null;
        let nearestD = 800 * 800;
        for (const c of s.creeps) {
          if (struck.has(c) || c.hp <= 0) continue;
          const [cx, cy] = spots.get(c)!;
          const dist = (cx - here[0]) * (cx - here[0]) + (cy - here[1]) * (cy - here[1]);
          if (dist < nearestD || (dist === nearestD && nearest && c.id < nearest.id)) {
            nearestD = dist;
            nearest = c;
          }
        }
        at = nearest;
      }
    } else {
      hurt(s, target, level.dmg, false, t.seat);
      say(s, t.kind === "sniper" ? "snipe" : "shot", tx, ty, { to: [x, y], tone });
    }
  }

  s.creeps = s.creeps.filter((c) => {
    if (c.hp > 0) return true;
    const [x, y] = spots.get(c)!;
    say(s, c.kind === "boss" ? "boss-down" : "pop", x, y, { amount: CREEPS[c.kind].r, tone: CREEPS[c.kind].tone, ...(c.bounty >= 8 ? { text: `+${c.bounty}` } : {}) });
    return false;
  });

  if (s.lives <= 0) {
    s.lives = 0;
    s.phase = "over";
    s.banner = { text: "The gate has fallen", until: Number.MAX_SAFE_INTEGER };
    say(s, "over", W / 2, H / 2);
  }
}

// ---- The view ------------------------------------------------------------------------------------

const crew = (s: BulwarkState) => s.scores.reduce((sum, n) => sum + n, 0);

function buildOf(s: BulwarkState): ArcadeBuild {
  return {
    cols: COLS,
    rows: ROWS,
    cell: CELL,
    road: waypoints(s.road),
    // In Siege the road may be built on too, where a way down is left: the game says no when it isn't.
    closed: BULWARK_BUILD_ON_ROAD[s.rules.mode] ? [] : s.road,
    ...(siege(s) ? { laid: [...s.laid], works: s.creeps.flatMap((c) => (c.plan?.length ? [c.plan[0]!] : [])) } : {}),
    bank: s.bank,
    lives: s.lives,
    shop: BULWARK_TOWERS.map((key) => ({ key, label: TOWERS[key].label, cost: TOWERS[key].levels[0].cost, hint: TOWERS[key].hint, range: TOWERS[key].levels[0].range, tone: TOWERS[key].tone })),
    built: s.towers.map((t) => ({ id: t.id, col: t.col, row: t.row, key: t.kind, label: TOWERS[t.kind].label, level: t.level, maxLevel: 3, upgrade: TOWERS[t.kind].levels[t.level]?.cost ?? null, sell: sellValue(t), range: levelOf(t).range, seat: t.seat, ...(t.hp < t.maxHp ? { health: Math.round((t.hp * 1000) / t.maxHp) } : {}) })),
    next: s.next && s.phase === "play" ? { wave: s.next.wave, inTicks: Math.max(0, s.next.at - s.tick), bonus: sendBonus(s), preview: preview(s.next.spawns) } : null,
  };
}

function view(s: BulwarkState): ArcadeView {
  const wp = waypoints(s.road);
  const flight = flightLength(wp);
  const things: ArcadeThing[] = [];
  for (const t of s.towers) {
    const [x, y] = centre(t.col, t.row);
    things.push({ id: t.id, kind: `tower:${t.kind}`, x, y, r: 200, tone: TOWERS[t.kind].tone, angle: t.aim, level: t.level, range: levelOf(t).range, seat: t.seat, ...(t.hp < t.maxHp ? { health: Math.round((t.hp * 1000) / t.maxHp) } : {}) });
  }
  // Walkers first, flyers over them, the ones nearest the gate on top.
  for (const c of [...s.creeps].sort((a, b) => Number(a.kind === "flyer") - Number(b.kind === "flyer") || a.d - b.d)) {
    const [x, y] = place(c, wp, flight);
    things.push({ id: c.id, kind: `creep:${c.kind}`, x, y, r: CREEPS[c.kind].r, tone: CREEPS[c.kind].tone, health: Math.max(0, Math.round((c.hp * 1000) / c.max)), ...(c.slow > 0 ? { mark: "slowed" } : {}) });
  }
  const boss = s.creeps.find((c) => c.kind === "boss");
  return {
    game: "bulwark",
    tick: s.tick,
    rate: RATE,
    seats: s.seats,
    field: BULWARK_FIELD,
    things,
    pilots: s.scores.map((score, seat) => ({
      seat,
      playing: s.phase === "play",
      score,
      lives: s.lives,
      stats: [
        { key: "gold", label: "Gold", value: s.bank },
        { key: "towers", label: "Towers", value: s.towers.filter((t) => t.seat === seat).length },
      ],
    })),
    score: crew(s),
    stage: s.wave === 0 ? "Get ready" : s.wave % 10 === 0 ? `Wave ${s.wave} · Boss` : `Wave ${s.wave}`,
    ...(boss ? { boss: { name: "The Ram", health: Math.max(0, Math.round((boss.hp * 1000) / boss.max)) } } : {}),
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
 * A computer player: it builds down a list of towers, each where it covers the most road that is
 * least covered already, upgrades once the field is filling up, and sends the next wave early
 * when nothing is left on the road. It gives one command at a time and waits for it to be seen.
 */
function bot(s: BulwarkState, seat: number, style: PlayStyle, rand: () => number = Math.random): BulwarkInput {
  if (s.phase === "over" || seat >= s.seats) return IDLE;
  const held = { ...IDLE, n: s.seen[seat] ?? 0 };
  // It thinks a few times a second, not every tick, and each seat on its own beat.
  if ((s.tick + seat * 7) % 20 !== 0) return held;
  const skill = style.skill ?? 0.7;
  const act = (cmd: BulwarkInput["cmd"], col = 0, row = 0, kind: TowerKind = "dart"): BulwarkInput => ({ n: (s.seen[seat] ?? 0) + 1, cmd, col, row, kind });
  if (rand() < (style.sloppy ?? 0.05) * 0.5) return held;

  // What it covers: the road, and in Siege the road the waves have laid as well.
  const wp = [...waypoints(s.road), ...s.laid.map(cellCentre)];
  const mine = s.towers.filter((t) => t.seat === seat);
  const kind = PLAN[s.towers.length % PLAN.length]!;
  // Siege: road being laid is a short cut past everything, so a dart goes where it is being laid.
  if (siege(s) && s.towers.length < BULWARK_BOT_MAX_TOWERS && s.bank >= TOWERS.dart.levels[0].cost) {
    for (const c of s.creeps) {
      const at = c.plan?.[0];
      if (at !== undefined && !towerAt(s, at % COLS, Math.floor(at / COLS)) && !trodden(s, at)) return act("build", at % COLS, Math.floor(at / COLS), "dart");
    }
  }
  const wantUpgrades = s.towers.length >= 5 + Math.floor(s.wave / 2) || s.towers.length >= BULWARK_BOT_UPGRADE_AT;
  if (!wantUpgrades && s.bank >= TOWERS[kind].levels[0].cost) {
    const range = TOWERS[kind].levels[0].range;
    let best = -1;
    let bestScore = -Infinity;
    for (let cell = 0; cell < COLS * ROWS; cell++) {
      const col = cell % COLS;
      const row = Math.floor(cell / COLS);
      if (s.road.includes(cell) || s.laid.includes(cell) || towerAt(s, col, row)) continue;
      const [x, y] = centre(col, row);
      let score = 0;
      for (const [px, py] of wp) if ((px - x) * (px - x) + (py - y) * (py - y) <= range * range) score += 10;
      // Spread out: a spot already watched by its own kind is worth less.
      for (const t of s.towers) {
        const [ox, oy] = centre(t.col, t.row);
        const near = Math.abs(ox - x) + Math.abs(oy - y);
        if (near < 1600) score -= t.kind === kind ? 14 : 3;
      }
      score += rand() * (1.2 - skill) * 30;
      if (score > bestScore) {
        bestScore = score;
        best = cell;
      }
    }
    if (best >= 0) return act("build", best % COLS, Math.floor(best / COLS), kind);
  }
  if (wantUpgrades || s.bank >= 400) {
    const can = (mine.length ? mine : s.towers).filter((t) => t.level < 3 && s.bank >= TOWERS[t.kind].levels[t.level]!.cost);
    const pick = can.sort((a, b) => TOWERS[a.kind].levels[a.level]!.cost - TOWERS[b.kind].levels[b.level]!.cost || a.id - b.id)[0];
    if (pick) return act("upgrade", pick.col, pick.row);
    if (wantUpgrades && s.towers.length < BULWARK_BOT_MAX_TOWERS && s.bank >= TOWERS[kind].levels[0].cost + 200) {
      // Everything it can afford to improve is improved: back to building.
      for (let cell = 0; cell < COLS * ROWS; cell++) {
        const col = cell % COLS;
        const row = Math.floor(cell / COLS);
        if (s.road.includes(cell) || s.laid.includes(cell) || towerAt(s, col, row)) continue;
        const [x, y] = centre(col, row);
        if (wp.some(([px, py]) => Math.abs(px - x) + Math.abs(py - y) <= CELL)) return act("build", col, row, kind);
      }
    }
  }
  if (s.next && !s.creeps.length && s.next.at - s.tick > 90 && skill >= 0.5 && s.towers.length >= 2 && seat === 0) return act("send");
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
  };
}

export const bulwark: ArcadeGame<BulwarkRules, BulwarkState, BulwarkInput> = {
  id: "bulwark",
  name: "Tower of Ryan",
  emoji: "🏯",
  category: "arcade",
  blurb: "Build towers, hold the road, send the next wave if you dare",
  tagline: "A tower defence with no end: a new road every game, waves on a clock, and gold that grows if you can bear not to spend it. Hold the gate alone or with up to four.",
  seats: { min: 1, max: 4, default: 1 },
  teams: false,
  presets: BULWARK_PRESETS,
  fields: [
    { key: "mode", label: "Mode", hint: "Classic: towers beside the road, and nothing touches them. Siege: build on the road too, but brutes and bosses smash towers and grunts lay new road", kind: "choice", options: [["classic", "Classic"], ["siege", "Siege"]] },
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
    if (!BULWARK_MODES.includes(rules.mode)) problems.push("The mode must be Classic or Siege.");
    return problems;
  },
  describe(rules) {
    return [
      `${rules.lives === 1 ? "One life: the first through the gate ends it" : `${rules.lives} lives: each one through the gate costs one, a brute two and a boss ten`}. You start with ${rules.gold} gold.`,
      rules.toughness === 100 ? "Waves are as tough as usual, and tougher every wave." : `Waves are ${rules.toughness}% as tough as usual, and tougher every wave.`,
      "The next wave comes on a clock. Sending it early pays gold and points for the time you gave up.",
      rules.interest ? "Gold in the bank earns 4% at the start of each wave, 150 at most." : "No interest on gold in the bank.",
      "Every wave you hold pays gold, more each time. Every tower can be upgraded twice, and sold for 70% of what went into it.",
      "Every tenth wave is a boss. Flyers ignore the road, and mortars cannot hit them.",
      ...(rules.mode === "siege"
        ? [
            "Siege: towers may go on the road too, so long as a way down is left. Walkers find their own way to the gate.",
            "Brutes and bosses smash towers they pass, and go straight through one in their way when that is quicker than going round. A tower knocked down is gone, with nothing back.",
            "Grunts lay new road where it gives them a shorter way down, a square at a time. Anything can walk it, and you can build on it.",
          ]
        : []),
    ];
  },
  controls: [
    "Pick a tower from the shop, then tap or click a square beside the road to build it there.",
    "Tap a tower to see its reach, upgrade it or sell it.",
    "Keys 1 to 5 pick a tower, U upgrades, S sells, Space sends the next wave early.",
    "The road is different every game. Flyers go straight from where it starts to where it ends.",
  ],
  rate: RATE,
  newGame(rules, seats, seed) {
    const count = clamp(Math.trunc(seats) || 1, 1, 4);
    const s: BulwarkState = {
      rules,
      seats: count,
      rng: seed >>> 0,
      tick: 0,
      phase: "play",
      road: [],
      laid: [],
      ways: 0,
      wave: 0,
      queue: [],
      next: null,
      bank: rules.gold,
      lives: rules.lives,
      towers: [],
      creeps: [],
      nextId: 1,
      scores: Array.from({ length: count }, () => 0),
      seen: Array.from({ length: count }, () => 0),
      leaked: 0,
      kills: 0,
      banner: null,
      events: [],
    };
    s.road = layRoad(nextRandom(s));
    return s;
  },
  idle: IDLE,
  input: safeInput,
  step,
  view,
  bot,
  summary,
};
