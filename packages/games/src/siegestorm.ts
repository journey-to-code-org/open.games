// Siege Storm: Shapestorm, Shitstorm and Tower of Ryan in one field. You fly a twin-stick ship over
// a field of hexes with Ryan's gate in the middle. Shapes march in along roads from the edges of the
// field, the way Tower of Ryan's creeps do, and whatever reaches the gate costs it lives. Shoot them
// where you aim, as in Shapestorm: what goes down leaves shards, and a shard picked up is gold in the
// crew's one bank and one more on the multiplier. Gold builds towers on the hexes beside the roads, and
// upgrades them, while the fight goes on. So the towers' kills leave shards too, out on the roads,
// and you have to fly out among the shapes to fetch them before they fade.
//
// Every fifth wave a boss comes down a road on its own, slowly, throwing bullet-hell patterns the
// way Shitstorm's bosses do: rings with a way through, spirals, aimed streams. Bullets only hurt
// ships. A ship that is hit (or flies into a shape) is out for three seconds, comes back at the
// gate, halves the multiplier, and the gate takes a life for it. A bomb (a flush) clears every
// bullet on the field and hurts every shape near the ship.
//
// The shapes:
//   - Trooper: walks the road. The most of any wave.
//   - Runner: walks it quickly (from wave 2).
//   - Chaser: leaves the road and comes for the nearest ship; with none flying, for the gate (wave 2).
//   - Splitter: shot down, it breaks into three runners where it was (wave 3).
//   - Brute: slow, and takes a great deal; three lives at the gate (wave 4).
//   - Gunner: walks the road and fires at the nearest ship it can reach (wave 5).
//   - Boss: every fifth wave. The Clog (rings with a gap, aimed bursts), the Shell (only open can it
//     be hurt; rings as it shuts, a spiral while open) and the Fan (two spirals turning against each
//     other, an aimed stream once it is hurt), then round again, tougher. Worse at a third of its
//     health. It leaves duct tape, which mends five of the gate's lives, and every ship a bomb.
//
// A crew (up to four) shares the bank, the multiplier and the gate. Two ships flying within
// `SIEGESTORM_TETHER_REACH` of each other are joined by a beam that hurts every shape it crosses, and
// a shape one pilot has been shooting that another brings down pays double: a crossfire.
//
// With `commander`, a crew splits the work: one seat has no ship and commands, placing, upgrading
// and selling every tower (for a fifth less), sending the waves and marking hexes for the pilots; the
// pilots fly, shoot and fetch the gold, and can't build. Anyone may mark a hex.
//
// The towers (from Tower of Ryan), each with two upgrades: Dart (quick single shots), Frost (slows
// all it hits), Mortar (slow, and hurts round where it lands) and Tesla (jumps from shape to shape).
// A tower can be sold for most of what was spent on it. Between waves there is a breath to build in;
// sending the next wave early pays gold for the seconds not waited.
//
// Everything that feeds back into the game is a whole number: positions and speeds in field units
// (the field is 6000 by 6000), timers in ticks, the aim in hundredths of a degree turned into a
// direction by the physics core's exact `direction`.
import { direction } from "@journey-to-code/physics";
import type { PlayStyle } from "@journey-to-code/rules";
import { points, touching, toward, type ArcadeBuild, type ArcadeEvent, type ArcadeGame, type ArcadeSummary, type ArcadeThing, type ArcadeView } from "./arcade.js";
import { nextRandom, who, type BaseRules } from "./table.js";

export const SIEGESTORM_FIELD = { width: 6000, height: 6000 };
/**
 * The hexes, as Tower of Ryan's: pointy-topped, in 13 rows of 11, every odd row set half a hex to
 * the right. The middle of (col, row) is at x = left + width × col (+ width / 2 on an odd row),
 * y = top + rowStep × row. The gate is the middle hex.
 */
export const SIEGESTORM_HEX = { cols: 11, rows: 13, width: 520, rowStep: 450, left: 400, top: 300, radius: 300 };
export const SIEGESTORM_GATE = { col: 5, row: 6 };
/** The furthest a ship flies in a tick. */
export const SIEGESTORM_SPEED = 50;
/** No aim: the guns are quiet. */
export const SIEGESTORM_NO_AIM = -1;
/** A boss every this many waves. */
export const SIEGESTORM_BOSS_EVERY = 5;
export const SIEGESTORM_BOSSES = ["clog", "shell", "fan"] as const;
export const SIEGESTORM_FOES = ["trooper", "runner", "chaser", "splitter", "brute", "gunner", "boss"] as const;
export const SIEGESTORM_TOWERS = ["dart", "frost", "mortar", "tesla"] as const;
export type SiegestormTower = (typeof SIEGESTORM_TOWERS)[number];
type FoeKind = (typeof SIEGESTORM_FOES)[number];
type BossKind = (typeof SIEGESTORM_BOSSES)[number];

const RATE = 60;
const W = SIEGESTORM_FIELD.width;
const H = SIEGESTORM_FIELD.height;
const { cols: COLS, rows: ROWS, width: HEX_W, rowStep: ROW_STEP, left: LEFT, top: TOP } = SIEGESTORM_HEX;
const GATE_CELL = SIEGESTORM_GATE.row * COLS + SIEGESTORM_GATE.col;
const GATE_REACH = 230;
const SHIP_R = 110;
const SHIP_CORE = 40;
const SHOT_SPEED = 170;
const SHOT_LIFE = 44;
const SHOT_R = 40;
const DOWN_TICKS = RATE * 3;
const GHOST_TICKS = RATE * 2;
const SHARD_LIFE = RATE * 10;
const SHARD_PULL = 1000;
const SHARD_TAKE = 170;
const SHARD_GOLD = 1;
/** Each tower standing puts the price of the next up by this much. */
const CROWDING = 4;
const MAX_MULT = 99;
const MAX_FOES = 260;
const MAX_BULLETS = 520;
const FIRST_BREATH = RATE * 20;
const BREATH = RATE * 12;
const BOMB_REACH = 2400;
const MAX_LIVES = 99;
const MAX_BOMBS = 9;
const TONES = ["blue", "red", "green", "gold"];
/** Two ships this close are joined by a beam that hurts the shapes it crosses. */
export const SIEGESTORM_TETHER_REACH = 2200;
const TETHER_EVERY = 8;
const TETHER_WIDTH = 60;
/** A shape brought down by one pilot within this long of another's hitting it pays double. */
const CROSSFIRE_TICKS = 45;
const SHELL_CYCLE = RATE * 7;
const SHELL_SHUT = RATE * 4;

export interface SiegestormRules extends BaseRules {
  /** The gate's lives. */
  lives: number;
  /** Gold in the bank at the start. */
  gold: number;
  /** How many roads come in: two to four. */
  ways: number;
  /** How much the shapes take, in percent. */
  toughness: number;
  /** Flushes each ship starts with. */
  bombs: number;
  /**
   * Who commands, with a crew: 0 nobody (everyone flies and builds), 1 the first seat, 2 the last.
   * The commander has no ship: they place, upgrade and sell every tower (for a fifth less), send the
   * waves, and mark hexes for the pilots; the pilots fly and fetch the gold, and can't build.
   */
  commander: number;
}

export const SIEGESTORM_PRESETS: SiegestormRules[] = [
  { id: "standard", name: "Standard", lives: 20, gold: 120, ways: 3, toughness: 100, bombs: 2, commander: 0 },
  { id: "gentle", name: "Gentle", lives: 30, gold: 180, ways: 2, toughness: 75, bombs: 3, commander: 0 },
  { id: "storm", name: "Full storm", lives: 15, gold: 120, ways: 4, toughness: 125, bombs: 2, commander: 0 },
  { id: "lastgate", name: "Last gate", lives: 1, gold: 150, ways: 3, toughness: 100, bombs: 3, commander: 0 },
  { id: "commander", name: "Commander", lives: 20, gold: 130, ways: 3, toughness: 100, bombs: 2, commander: 1 },
];

/**
 * One seat's controls: a move (`dx`, `dy`, up to `SIEGESTORM_SPEED`), an aim (hundredths of a
 * degree, or `SIEGESTORM_NO_AIM`), a bomb on the press, and an order that is carried out on the tick
 * `n` changes (as Tower of Ryan's): build a tower of `kind` on (`col`, `row`), upgrade or sell what
 * stands there, or send the next wave now.
 */
export interface SiegestormInput {
  dx: number;
  dy: number;
  aim: number;
  bomb: boolean;
  n: number;
  cmd: "none" | "build" | "upgrade" | "sell" | "send" | "mark";
  col: number;
  row: number;
  kind: SiegestormTower;
}

interface TowerSpec {
  label: string;
  hint: string;
  tone: string;
  /** Build, then each upgrade. */
  costs: [number, number, number];
  range: [number, number, number];
  cool: [number, number, number];
  damage: [number, number, number];
  /** Mortar: hurts round where it lands. Tesla: how many it jumps to. Frost: the pace it leaves, in percent. */
  extra: [number, number, number];
}

const TOWERS: Record<SiegestormTower, TowerSpec> = {
  dart: { label: "Dart", hint: "Quick single shots at the shape furthest along", tone: "blue", costs: [30, 40, 70], range: [1500, 1650, 1850], cool: [22, 18, 14], damage: [2, 3, 5], extra: [0, 0, 0] },
  frost: { label: "Frost", hint: "Slows every shape it hits for a second and a half", tone: "cyan", costs: [45, 50, 80], range: [1300, 1450, 1600], cool: [40, 34, 28], damage: [1, 1, 2], extra: [55, 45, 35] },
  mortar: { label: "Mortar", hint: "Slow, long, and hurts everything round where it lands", tone: "orange", costs: [60, 70, 110], range: [2200, 2400, 2600], cool: [90, 80, 70], damage: [4, 7, 12], extra: [480, 580, 680] },
  tesla: { label: "Tesla", hint: "Jumps from shape to shape", tone: "violet", costs: [80, 80, 120], range: [1400, 1500, 1650], cool: [50, 44, 38], damage: [3, 4, 6], extra: [3, 4, 6] },
};

interface FoeSpec {
  hp: number;
  speed: number;
  r: number;
  worth: number;
  /** Lives it takes from the gate. */
  hurt: number;
  shards: number;
  tone: string;
}

const FOES: Record<FoeKind, FoeSpec> = {
  trooper: { hp: 3, speed: 9, r: 130, worth: 50, hurt: 1, shards: 1, tone: "green" },
  runner: { hp: 2, speed: 17, r: 100, worth: 60, hurt: 1, shards: 1, tone: "cyan" },
  chaser: { hp: 2, speed: 22, r: 110, worth: 80, hurt: 1, shards: 1, tone: "violet" },
  splitter: { hp: 6, speed: 8, r: 160, worth: 150, hurt: 2, shards: 2, tone: "pink" },
  brute: { hp: 14, speed: 6, r: 210, worth: 220, hurt: 3, shards: 3, tone: "orange" },
  gunner: { hp: 5, speed: 7, r: 150, worth: 180, hurt: 2, shards: 2, tone: "red" },
  boss: { hp: 120, speed: 2, r: 380, worth: 5000, hurt: 10, shards: 25, tone: "gold" },
};

const BOSS_NAMES: Record<BossKind, string> = { clog: "The Clog", shell: "The Shell", fan: "The Fan" };

interface Ship {
  x: number;
  y: number;
  aim: number;
  cool: number;
  /** Ticks until it is back, while it is out. */
  down: number;
  ghost: number;
  bombs: number;
  score: number;
  kills: number;
  guns: number;
  bombHeld: boolean;
  /** The commander's: never flown, never on the field. */
  command?: boolean;
}

interface Foe {
  id: number;
  kind: FoeKind;
  x: number;
  y: number;
  hp: number;
  max: number;
  /** Which road, and the point along it it is walking to. */
  road: number;
  at: number;
  slow: number;
  slowPct: number;
  cool: number;
  /** Chasers: their pace now. Bosses: which boss, and its own counters. */
  pace: number;
  boss?: BossKind;
  turn: number;
  phase: number;
  /** Ticks it has been walking: how far along it is, for towers choosing a target. */
  walked: number;
  hit: number;
  /** The last pilot whose shot hit it, and when, for a crossfire. -1 for none. */
  by: number;
  byAt: number;
}

interface Shot {
  id: number;
  seat: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
}

interface Bullet {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  r: number;
}

interface Shard {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

interface Drop {
  id: number;
  kind: "tape";
  x: number;
  y: number;
  life: number;
}

interface Tower {
  id: number;
  col: number;
  row: number;
  kind: SiegestormTower;
  level: number;
  cool: number;
  spent: number;
  seat: number;
  kills: number;
}

export interface SiegestormState {
  rules: SiegestormRules;
  seats: number;
  tick: number;
  rng: number;
  phase: "play" | "over";
  wave: number;
  /** Ticks until the next wave, while waiting for it; -1 while one is coming on. */
  breath: number;
  queue: { kind: FoeKind; road: number }[];
  /** The next wave, made when the breath before it starts, so it can be shown. */
  coming: { kind: FoeKind; road: number }[];
  spawnCool: number;
  gold: number;
  lives: number;
  mult: number;
  nextId: number;
  roads: number[][];
  closed: number[];
  pilots: Ship[];
  foes: Foe[];
  shots: Shot[];
  bullets: Bullet[];
  shards: Shard[];
  drops: Drop[];
  towers: Tower[];
  /** The seat that commands, or -1 where everyone flies and builds. */
  commander: number;
  /** Hexes marked for the pilots, each for a few seconds. */
  marks: { col: number; row: number; seat: number; life: number }[];
  /** The last order number carried out for each seat. */
  seen: number[];
  bosses: number;
  banner: string;
  bannerTicks: number;
  events: ArcadeEvent[];
}

// ---- The hexes ----------------------------------------------------------------------------------

export function siegestormCellAt(col: number, row: number): [number, number] {
  return [LEFT + HEX_W * col + (row % 2 === 1 ? HEX_W / 2 : 0), TOP + ROW_STEP * row];
}

function neighbours(cell: number): number[] {
  const col = cell % COLS;
  const row = (cell - col) / COLS;
  const odd = row % 2 === 1;
  const steps = odd
    ? [[1, 0], [-1, 0], [1, -1], [0, -1], [1, 1], [0, 1]]
    : [[1, 0], [-1, 0], [0, -1], [-1, -1], [0, 1], [-1, 1]];
  const out: number[] = [];
  for (const [dc, dr] of steps) {
    const c = col + dc!;
    const r = row + dr!;
    if (c >= 0 && c < COLS && r >= 0 && r < ROWS) out.push(r * COLS + c);
  }
  return out;
}

const sq = (n: number) => n * n;
/** The hex nearest a spot. */
function cellOf(x: number, y: number): [number, number] {
  let best: [number, number] = [0, 0];
  let bestD = Infinity;
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < COLS; col++) {
      const [cx, cy] = siegestormCellAt(col, row);
      const d = sq(cx - x) + sq(cy - y);
      if (d < bestD) {
        bestD = d;
        best = [col, row];
      }
    }
  return best;
}
const cellXY = (cell: number) => siegestormCellAt(cell % COLS, Math.floor(cell / COLS));

/** The roads: from a way in on each of `ways` sides to the gate, winding by the seed. */
function layRoads(ways: number, rand: () => number): number[][] {
  const cost = Array.from({ length: COLS * ROWS }, () => 1 + Math.floor(rand() * 9));
  const sides = [0, 1, 2, 3];
  for (let i = sides.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [sides[i], sides[j]] = [sides[j]!, sides[i]!];
  }
  const roads: number[][] = [];
  const used = new Set<number>();
  for (const side of sides.slice(0, ways)) {
    let start: number;
    if (side === 0) start = 1 + Math.floor(rand() * (COLS - 2));
    else if (side === 1) start = (ROWS - 1) * COLS + 1 + Math.floor(rand() * (COLS - 2));
    else if (side === 2) start = (1 + Math.floor(rand() * (ROWS - 2))) * COLS;
    else start = (1 + Math.floor(rand() * (ROWS - 2))) * COLS + COLS - 1;
    // Roads that have been laid are cheaper to walk, so they join one another near the gate.
    const step = (cell: number) => (used.has(cell) ? 2 : cost[cell]!);
    const dist = new Array<number>(COLS * ROWS).fill(1e9);
    const from = new Array<number>(COLS * ROWS).fill(-1);
    const done = new Array<boolean>(COLS * ROWS).fill(false);
    dist[start] = 0;
    for (;;) {
      let best = -1;
      for (let c = 0; c < dist.length; c++) if (!done[c] && dist[c]! < 1e9 && (best < 0 || dist[c]! < dist[best]!)) best = c;
      if (best < 0 || best === GATE_CELL) break;
      done[best] = true;
      for (const n of neighbours(best)) {
        const d = dist[best]! + step(n);
        if (d < dist[n]!) {
          dist[n] = d;
          from[n] = best;
        }
      }
    }
    const path: number[] = [];
    for (let c = GATE_CELL; c >= 0; c = from[c]!) path.unshift(c);
    roads.push(path);
    for (const c of path) used.add(c);
  }
  return roads;
}

// ---- Making a game ------------------------------------------------------------------------------

function newShip(): Ship {
  const [x, y] = cellXY(GATE_CELL);
  return { x, y: y + 420, aim: 27000, cool: 0, down: 0, ghost: GHOST_TICKS, bombs: 0, score: 0, kills: 0, guns: 1, bombHeld: false };
}

function newGame(rules: SiegestormRules, seats: number, seed: number): SiegestormState {
  const n = Math.max(1, Math.min(4, Math.trunc(seats) || 1));
  const s: SiegestormState = {
    rules,
    seats: n,
    tick: 0,
    rng: seed >>> 0,
    phase: "play",
    wave: 0,
    breath: FIRST_BREATH,
    queue: [],
    coming: [],
    spawnCool: 0,
    gold: rules.gold,
    lives: rules.lives,
    mult: 1,
    nextId: 1,
    roads: [],
    closed: [],
    pilots: [],
    foes: [],
    shots: [],
    bullets: [],
    shards: [],
    drops: [],
    towers: [],
    seen: Array.from({ length: n }, () => 0),
    commander: n >= 2 && rules.commander === 1 ? 0 : n >= 2 && rules.commander === 2 ? n - 1 : -1,
    marks: [],
    bosses: 0,
    banner: "Hold the gate",
    bannerTicks: RATE * 3,
    events: [],
  };
  const rand = nextRandom(s);
  s.roads = layRoads(rules.ways, rand);
  s.closed = [...new Set([GATE_CELL, ...s.roads.flat()])].sort((a, b) => a - b);
  s.coming = makeWave(s, 1, rand);
  for (let i = 0; i < n; i++) {
    const ship = newShip();
    ship.bombs = rules.bombs;
    ship.x += (i - (n - 1) / 2) * 260;
    if (i === s.commander) {
      // Never on the field: held "out" for good, so nothing finds it, hits it or is picked up by it.
      ship.command = true;
      ship.down = 1;
      ship.bombs = 0;
    }
    s.pilots.push(ship);
  }
  return s;
}

// ---- Waves --------------------------------------------------------------------------------------

const isBossWave = (wave: number) => wave % SIEGESTORM_BOSS_EVERY === 0;

function makeWave(s: SiegestormState, wave: number, rand: () => number): { kind: FoeKind; road: number }[] {
  const ways = s.roads.length;
  const out: { kind: FoeKind; road: number }[] = [];
  if (isBossWave(wave)) {
    out.push({ kind: "boss", road: Math.floor(rand() * ways) });
    for (let i = 0; i < 4 + wave / 5; i++) out.push({ kind: "trooper", road: Math.floor(rand() * ways) });
    return out;
  }
  const count = 8 + wave * 3;
  const table: [FoeKind, number, number][] = [
    ["trooper", 1, 10],
    ["runner", 2, 5],
    ["chaser", 2, 3],
    ["splitter", 3, 3],
    ["brute", 4, 2],
    ["gunner", 5, 3],
  ];
  const open = table.filter(([, from]) => wave >= from);
  const total = open.reduce((t, [, , w]) => t + w, 0);
  for (let i = 0; i < count; i++) {
    let pick = rand() * total;
    let kind: FoeKind = "trooper";
    for (const [k, , w] of open) {
      if (pick < w) {
        kind = k;
        break;
      }
      pick -= w;
    }
    // Shapes come down every road in turn, a few at a time.
    out.push({ kind, road: Math.floor(i / 3) % ways });
  }
  return out;
}

function startWave(s: SiegestormState) {
  s.wave++;
  s.queue = s.coming;
  s.coming = [];
  s.breath = -1;
  s.spawnCool = 0;
  const boss = isBossWave(s.wave);
  s.banner = boss ? `Wave ${s.wave}: ${BOSS_NAMES[SIEGESTORM_BOSSES[s.bosses % SIEGESTORM_BOSSES.length]!]}` : `Wave ${s.wave}`;
  s.bannerTicks = RATE * 2;
  s.events.push({ kind: boss ? "warning" : "wave", x: W / 2, y: H / 2, amount: s.wave });
  // Every pilot still at it is paid for the wave held.
  if (s.wave > 1) for (const ship of s.pilots) ship.score += (s.wave - 1) * 100;
}

/** How much more a shape of this wave takes than one of the first, in percent. */
const waveGrowth = (wave: number) => 100 + (wave - 1) * 14 + Math.floor((wave * wave * 3) / 2);

/** How tough a shape of this wave is, for the crew flying. */
function hpFor(s: SiegestormState, kind: FoeKind): number {
  const base = FOES[kind].hp;
  const crew = 100 + (s.seats - 1) * 25;
  if (kind === "boss") {
    const nth = s.bosses;
    return Math.max(1, Math.round((base * waveGrowth(s.wave) * (100 + nth * 30) * crew * s.rules.toughness) / 100_000_000));
  }
  const growth = waveGrowth(s.wave);
  return Math.max(1, Math.round((base * growth * crew * s.rules.toughness) / 1_000_000));
}

function spawn(s: SiegestormState, kind: FoeKind, road: number, x?: number, y?: number, at = 1, walked = 0) {
  if (s.foes.length >= MAX_FOES) return;
  const path = s.roads[road]!;
  const [sx, sy] = cellXY(path[0]!);
  const hp = hpFor(s, kind);
  const foe: Foe = { id: s.nextId++, kind, x: x ?? sx, y: y ?? sy, hp, max: hp, road, at: Math.min(at, path.length - 1), slow: 0, slowPct: 100, cool: 60, pace: 6, turn: 0, phase: 0, walked, hit: 0, by: -1, byAt: 0 };
  if (kind === "boss") {
    foe.boss = SIEGESTORM_BOSSES[s.bosses % SIEGESTORM_BOSSES.length]!;
    foe.cool = 90;
    s.events.push({ kind: "boss", x: foe.x, y: foe.y, text: BOSS_NAMES[foe.boss] });
  }
  s.foes.push(foe);
  s.events.push({ kind: "warp", x: foe.x, y: foe.y, text: kind });
}

// ---- Fire ---------------------------------------------------------------------------------------

function fireBullet(s: SiegestormState, x: number, y: number, angle: number, speed: number, r = 60) {
  if (s.bullets.length >= MAX_BULLETS) return;
  const [c, sn] = direction(((Math.round(angle) % 36000) + 36000) % 36000);
  s.bullets.push({ id: s.nextId++, x, y, vx: Math.round(c * speed) + 0, vy: Math.round(sn * speed) + 0, life: RATE * 7, r });
}

/** The angle from one spot to another, in whole hundredths of a degree, found with exact operations only. */
function angleTo(fx: number, fy: number, tx: number, ty: number): number {
  // Searched on the exact direction table: the closest of 360 whole degrees, then refined to a tenth.
  const dx = tx - fx;
  const dy = ty - fy;
  if (dx === 0 && dy === 0) return 9000;
  let best = 0;
  let bestDot = -Infinity;
  const d = Math.sqrt(dx * dx + dy * dy);
  for (let a = 0; a < 36000; a += 100) {
    const [c, sn] = direction(a);
    const dot = (c * dx + sn * dy) / d;
    if (dot > bestDot) {
      bestDot = dot;
      best = a;
    }
  }
  let fine = best;
  for (let a = best - 100; a <= best + 100; a += 10) {
    const [c, sn] = direction(((a % 36000) + 36000) % 36000);
    const dot = (c * dx + sn * dy) / d;
    if (dot > bestDot) {
      bestDot = dot;
      fine = a;
    }
  }
  return ((fine % 36000) + 36000) % 36000;
}

function nearestShip(s: SiegestormState, x: number, y: number, reach = Infinity): Ship | null {
  let best: Ship | null = null;
  let bestD = reach * reach;
  for (const ship of s.pilots) {
    if (ship.down > 0) continue;
    const d = sq(ship.x - x) + sq(ship.y - y);
    if (d < bestD) {
      bestD = d;
      best = ship;
    }
  }
  return best;
}

function bossFire(s: SiegestormState, f: Foe) {
  const hurt = f.hp * 3 <= f.max;
  f.turn = (f.turn + (f.boss === "fan" ? 420 : 300)) % 36000;
  if (f.boss !== "shell" && f.cool > 0) {
    f.cool--;
    return;
  }
  const target = nearestShip(s, f.x, f.y);
  const aimAt = target ? angleTo(f.x, f.y, target.x, target.y) : 9000;
  if (f.boss === "clog") {
    // A ring with a way through towards you, then aimed bursts.
    f.phase = (f.phase + 1) % 4;
    if (f.phase === 0) {
      const n = hurt ? 24 : 18;
      for (let i = 0; i < n; i++) {
        const a = (aimAt + Math.round((36000 * i) / n)) % 36000;
        const off = Math.abs(((a - aimAt + 54000) % 36000) - 18000);
        if (off > 18000 - 2600) continue; // the gap faces the ship
        fireBullet(s, f.x, f.y, a, 22);
      }
      f.cool = hurt ? 40 : 60;
    } else {
      for (const spread of [-900, 0, 900]) fireBullet(s, f.x, f.y, aimAt + spread, 30, 50);
      f.cool = hurt ? 16 : 24;
    }
    s.events.push({ kind: "boss-fire", x: f.x, y: f.y, text: f.boss });
  } else if (f.boss === "shell") {
    // Shut for four seconds, open for three: shutting throws a ring, and open it throws a spiral.
    f.phase = (f.phase + 1) % SHELL_CYCLE;
    if (f.phase === 0) {
      const n = hurt ? 32 : 24;
      for (let i = 0; i < n; i++) fireBullet(s, f.x, f.y, f.turn + Math.round((36000 * i) / n), 20);
      s.events.push({ kind: "shut", x: f.x, y: f.y });
    } else if (f.phase === SHELL_SHUT) s.events.push({ kind: "open", x: f.x, y: f.y });
    else if (f.phase > SHELL_SHUT && f.phase % (hurt ? 6 : 9) === 0) for (let arm = 0; arm < 3; arm++) fireBullet(s, f.x, f.y, f.turn + arm * 12000, 24);
  } else {
    // The Fan: two spirals against each other, and an aimed stream once hurt.
    f.phase = (f.phase + 1) % 1000;
    for (let arm = 0; arm < 2; arm++) {
      fireBullet(s, f.x, f.y, f.turn + arm * 18000, 21);
      fireBullet(s, f.x, f.y, 36000 - f.turn + arm * 18000 + 9000, 21);
    }
    if (f.hp * 2 <= f.max && f.phase % 3 === 0) fireBullet(s, f.x, f.y, aimAt, 32, 50);
    f.cool = hurt ? 6 : 8;
    if (f.phase % 8 === 0) s.events.push({ kind: "boss-fire", x: f.x, y: f.y, text: f.boss });
  }
}

/** Whether the Shell is shut just now (it can't be hurt). */
const shut = (f: Foe) => f.boss === "shell" && f.phase < SHELL_SHUT;

// ---- Hurting shapes -----------------------------------------------------------------------------

function hurtFoe(s: SiegestormState, f: Foe, damage: number, seat: number, rand: () => number, tower?: Tower, shot = false) {
  if (f.hp <= 0) return;
  const crossfire = shot && f.by >= 0 && f.by !== seat && s.tick - f.byAt <= CROSSFIRE_TICKS;
  if (shot) {
    f.by = seat;
    f.byAt = s.tick;
  }
  if (shut(f)) {
    s.events.push({ kind: "clang", x: f.x, y: f.y });
    return;
  }
  f.hp -= damage;
  f.hit = 6;
  if (f.hp > 0) return;
  const spec = FOES[f.kind];
  const ship = s.pilots[seat] ?? s.pilots[0]!;
  const gain = spec.worth * s.mult * (crossfire ? 2 : 1);
  if (crossfire) s.events.push({ kind: "crossfire", x: f.x, y: f.y, seat, text: "Crossfire ×2" });
  ship.score += gain;
  ship.kills++;
  if (tower) tower.kills++;
  s.events.push({ kind: f.kind === "boss" ? "boss-down" : f.max >= 10 ? "big-boom" : "boom", x: f.x, y: f.y, seat, text: `+${points(gain)}`, amount: gain, tone: spec.tone });
  for (let i = 0; i < spec.shards; i++) {
    const [vx, vy] = toward(0, 0, Math.round(rand() * 2000) - 1000, Math.round(rand() * 2000) - 1000, 8 + Math.floor(rand() * 18));
    s.shards.push({ id: s.nextId++, x: f.x, y: f.y, vx, vy, life: SHARD_LIFE + Math.floor(rand() * 60) });
  }
  if (f.kind === "splitter") {
    for (let i = 0; i < 3; i++) spawn(s, "runner", f.road, f.x + (i - 1) * 120, f.y + (i - 1) * 80, f.at, f.walked);
    s.events.push({ kind: "split", x: f.x, y: f.y });
  }
  if (f.kind === "boss") {
    s.bosses++;
    s.drops.push({ id: s.nextId++, kind: "tape", x: f.x, y: f.y, life: RATE * 15 });
    for (const sh of s.pilots) sh.bombs = Math.min(MAX_BOMBS, sh.bombs + 1);
    s.bullets = [];
    s.banner = "Boss down!";
    s.bannerTicks = RATE * 2;
  }
}

// ---- The towers ---------------------------------------------------------------------------------

function towerAt(s: SiegestormState, col: number, row: number) {
  return s.towers.find((t) => t.col === col && t.row === row);
}

/** What a tower of this kind costs to build now: more for every tower already standing. */
export function siegestormBuildCost(towers: number, kind: SiegestormTower): number {
  return TOWERS[kind].costs[0] + towers * CROWDING;
}
/** A commander's towers cost a fifth less. */
const commanded = (s: SiegestormState, cost: number) => (s.commander >= 0 ? Math.round((cost * 4) / 5) : cost);
const buildCost = (s: SiegestormState, kind: SiegestormTower) => commanded(s, siegestormBuildCost(s.towers.length, kind));
const upgradeCost = (s: SiegestormState, t: Tower) => commanded(s, TOWERS[t.kind].costs[t.level]!);

function canBuild(s: SiegestormState, col: number, row: number): boolean {
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return false;
  const cell = row * COLS + col;
  return !s.closed.includes(cell) && !towerAt(s, col, row);
}

function fireTowers(s: SiegestormState, rand: () => number) {
  for (const t of s.towers) {
    if (t.cool > 0) {
      t.cool--;
      continue;
    }
    const spec = TOWERS[t.kind];
    const lv = t.level - 1;
    const [tx, ty] = siegestormCellAt(t.col, t.row);
    const reach = spec.range[lv]!;
    // The shape furthest along the road within reach (a chaser counts as far along as it has walked).
    let target: Foe | null = null;
    for (const f of s.foes) {
      if (f.hp <= 0) continue;
      if (!touching(tx, ty, reach, f.x, f.y, FOES[f.kind].r / 2)) continue;
      if (!target || f.walked > target.walked) target = f;
    }
    if (!target) continue;
    t.cool = spec.cool[lv]!;
    const damage = spec.damage[lv]!;
    if (t.kind === "dart") {
      s.events.push({ kind: "dart", x: tx, y: ty, to: [target.x, target.y], level: t.level });
      hurtFoe(s, target, damage, t.seat, rand, t);
    } else if (t.kind === "frost") {
      s.events.push({ kind: "frost", x: tx, y: ty, to: [target.x, target.y], level: t.level });
      for (const f of s.foes) {
        if (f.hp > 0 && touching(target.x, target.y, 350, f.x, f.y, 0)) {
          f.slow = 90;
          f.slowPct = Math.min(f.slowPct, spec.extra[lv]!);
          hurtFoe(s, f, damage, t.seat, rand, t);
        }
      }
    } else if (t.kind === "mortar") {
      const blast = spec.extra[lv]!;
      s.events.push({ kind: "mortar", x: tx, y: ty, to: [target.x, target.y], amount: blast, level: t.level });
      const lx = target.x;
      const ly = target.y;
      for (const f of s.foes) if (f.hp > 0 && touching(lx, ly, blast, f.x, f.y, FOES[f.kind].r / 2)) hurtFoe(s, f, damage, t.seat, rand, t);
    } else {
      // Tesla: from the target to the next nearest, and on.
      const hit = new Set<number>();
      let from: [number, number] = [tx, ty];
      let at: Foe | null = target;
      for (let j = 0; j < spec.extra[lv]! && at; j++) {
        hit.add(at.id);
        s.events.push({ kind: "zap", x: from[0], y: from[1], to: [at.x, at.y], level: t.level });
        from = [at.x, at.y];
        const struck: Foe = at;
        hurtFoe(s, struck, damage, t.seat, rand, t);
        let next: Foe | null = null;
        let nd = 900 * 900;
        for (const f of s.foes) {
          if (f.hp <= 0 || hit.has(f.id)) continue;
          const d = sq(f.x - struck.x) + sq(f.y - struck.y);
          if (d < nd) {
            nd = d;
            next = f;
          }
        }
        at = next;
      }
    }
  }
}

// ---- Crews ----------------------------------------------------------------------------------------

/** The pairs of ships flying close enough together to be joined. */
function tethers(s: SiegestormState): [number, number][] {
  const out: [number, number][] = [];
  for (let a = 0; a < s.pilots.length; a++)
    for (let b = a + 1; b < s.pilots.length; b++) {
      const A = s.pilots[a]!;
      const B = s.pilots[b]!;
      if (A.down > 0 || B.down > 0) continue;
      if (sq(A.x - B.x) + sq(A.y - B.y) <= SIEGESTORM_TETHER_REACH * SIEGESTORM_TETHER_REACH) out.push([a, b]);
    }
  return out;
}

/** How far a spot is from a line between two others. */
function nearSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.sqrt(sq(px - (ax + t * dx)) + sq(py - (ay + t * dy)));
}

// ---- Orders -------------------------------------------------------------------------------------

function obey(s: SiegestormState, seat: number, input: SiegestormInput) {
  if (input.n === s.seen[seat]) return;
  s.seen[seat] = input.n;
  const { col, row } = input;
  if (s.commander >= 0 && seat !== s.commander && (input.cmd === "build" || input.cmd === "upgrade" || input.cmd === "sell" || input.cmd === "send")) {
    s.events.push({ kind: "refused", x: 0, y: 0, seat, text: "The commander builds" });
    return;
  }
  if (input.cmd === "mark") {
    s.marks = [...s.marks.filter((m) => m.seat !== seat || s.marks.filter((o) => o.seat === seat).length < 2), { col, row, seat, life: RATE * 4 }].slice(-6);
    const [x, y] = siegestormCellAt(col, row);
    s.events.push({ kind: "mark", x, y, seat });
    return;
  }
  if (input.cmd === "build") {
    const spec = TOWERS[input.kind];
    const cost = buildCost(s, input.kind);
    if (!canBuild(s, col, row) || s.gold < cost) {
      s.events.push({ kind: "refused", x: 0, y: 0, seat });
      return;
    }
    s.gold -= cost;
    s.towers.push({ id: s.nextId++, col, row, kind: input.kind, level: 1, cool: 10, spent: cost, seat, kills: 0 });
    const [x, y] = siegestormCellAt(col, row);
    s.events.push({ kind: "built", x, y, seat, text: spec.label });
  } else if (input.cmd === "upgrade") {
    const t = towerAt(s, col, row);
    if (!t || t.level >= 3) return;
    const cost = upgradeCost(s, t);
    if (s.gold < cost) {
      s.events.push({ kind: "refused", x: 0, y: 0, seat });
      return;
    }
    s.gold -= cost;
    t.spent += cost;
    t.level++;
    const [x, y] = siegestormCellAt(col, row);
    s.events.push({ kind: "upgraded", x, y, seat, level: t.level });
  } else if (input.cmd === "sell") {
    const t = towerAt(s, col, row);
    if (!t) return;
    const back = Math.floor((t.spent * 7) / 10);
    s.gold += back;
    s.towers = s.towers.filter((o) => o !== t);
    const [x, y] = siegestormCellAt(col, row);
    s.events.push({ kind: "sold", x, y, seat, amount: back, text: `+${back}` });
  } else if (input.cmd === "send") {
    if (s.breath < 0) return;
    const bonus = Math.floor(s.breath / RATE);
    s.gold += bonus;
    for (const ship of s.pilots) ship.score += bonus * 25;
    s.events.push({ kind: "sent", x: W / 2, y: H / 2, seat, amount: bonus, text: `+${bonus} gold` });
    s.breath = 0;
  }
}

// ---- A tick -------------------------------------------------------------------------------------

function loseShip(s: SiegestormState, seat: number) {
  const ship = s.pilots[seat]!;
  ship.down = DOWN_TICKS;
  s.mult = Math.max(1, Math.floor(s.mult / 2));
  s.lives = Math.max(0, s.lives - 1);
  s.events.push({ kind: "die", x: ship.x, y: ship.y, seat });
  // The bullets round where it went down are cleared, so it isn't caught again at once elsewhere.
  s.bullets = s.bullets.filter((b) => !touching(b.x, b.y, 0, ship.x, ship.y, 900));
}

function walk(s: SiegestormState, f: Foe) {
  let speed = FOES[f.kind].speed;
  if (f.slow > 0) {
    f.slow--;
    speed = Math.max(1, Math.floor((speed * f.slowPct) / 100));
    if (f.slow === 0) f.slowPct = 100;
  }
  f.walked += speed;
  const [gx, gy] = cellXY(GATE_CELL);
  if (f.kind === "chaser") {
    f.pace = Math.min(FOES.chaser.speed, f.pace + 1);
    const ship = nearestShip(s, f.x, f.y);
    const [tx, ty] = ship ? [ship.x, ship.y] : [gx, gy];
    const [vx, vy] = toward(f.x, f.y, tx, ty, Math.min(speed, f.pace));
    f.x = Math.max(0, Math.min(W, f.x + vx));
    f.y = Math.max(0, Math.min(H, f.y + vy));
    return;
  }
  const path = s.roads[f.road]!;
  let left = speed;
  while (left > 0 && f.at < path.length) {
    const [tx, ty] = cellXY(path[f.at]!);
    const d = Math.sqrt(sq(tx - f.x) + sq(ty - f.y));
    if (d <= left) {
      f.x = tx;
      f.y = ty;
      left -= Math.floor(d);
      if (f.at === path.length - 1) break;
      f.at++;
      if (d < 1) left = 0;
    } else {
      const [vx, vy] = toward(f.x, f.y, tx, ty, left);
      f.x += vx;
      f.y += vy;
      left = 0;
    }
  }
}

function step(s: SiegestormState, inputs: readonly (SiegestormInput | null | undefined)[]) {
  if (s.phase === "over") return;
  s.events = [];
  s.tick++;
  const rand = nextRandom(s);
  if (s.bannerTicks > 0 && --s.bannerTicks === 0) s.banner = "";

  // Orders first, then flying.
  const given = Array.from({ length: s.seats }, (_, seat) => input(inputs[seat]));
  for (let seat = 0; seat < s.seats; seat++) obey(s, seat, given[seat]!);

  // The waves.
  if (s.breath > 0) s.breath--;
  if (s.breath === 0) startWave(s);
  if (s.queue.length && --s.spawnCool <= 0) {
    const next = s.queue.shift()!;
    spawn(s, next.kind, next.road);
    s.spawnCool = Math.max(6, 40 - s.wave * 2);
    // A road's next comes close behind; the next road's, a moment later.
    if (s.queue.length && s.queue[0]!.road === next.road) s.spawnCool = Math.max(10, Math.floor(s.spawnCool / 2));
  }
  if (s.breath < 0 && !s.queue.length) {
    // A boss holds the next wave back until it's gone; otherwise the breath starts once the wave is all on.
    if (!s.foes.some((f) => f.kind === "boss")) {
      s.breath = BREATH;
      s.coming = makeWave(s, s.wave + 1, rand);
      const bonus = 10 + s.wave;
      s.gold += bonus;
      s.events.push({ kind: "cleared", x: W / 2, y: H / 2, amount: s.wave, text: `+${bonus} gold` });
    }
  }

  // Ships.
  for (const m of s.marks) m.life--;
  s.marks = s.marks.filter((m) => m.life > 0);
  s.pilots.forEach((ship, seat) => {
    const input = given[seat]!;
    if (ship.command) return;
    if (ship.down > 0) {
      if (--ship.down === 0) {
        const [gx, gy] = cellXY(GATE_CELL);
        ship.x = gx;
        ship.y = gy + 420;
        ship.ghost = GHOST_TICKS;
        s.events.push({ kind: "respawn", x: ship.x, y: ship.y, seat });
      }
      ship.bombHeld = input.bomb;
      return;
    }
    if (ship.ghost > 0) ship.ghost--;
    let { dx, dy } = input;
    if (dx * dx + dy * dy > SIEGESTORM_SPEED * SIEGESTORM_SPEED) [dx, dy] = toward(0, 0, dx, dy, SIEGESTORM_SPEED);
    ship.x = Math.max(SHIP_R, Math.min(W - SHIP_R, ship.x + dx));
    ship.y = Math.max(SHIP_R, Math.min(H - SHIP_R, ship.y + dy));
    ship.guns = ship.score >= 80_000 ? 3 : ship.score >= 20_000 ? 2 : 1;
    if (input.aim !== SIEGESTORM_NO_AIM) {
      ship.aim = input.aim;
      if (ship.cool > 0) ship.cool--;
      if (ship.cool === 0) {
        ship.cool = 5;
        const spreads = ship.guns === 3 ? [-700, 0, 700] : ship.guns === 2 ? [-250, 250] : [0];
        for (const off of spreads) {
          const a = (((input.aim + off) % 36000) + 36000) % 36000;
          const [c, sn] = direction(a);
          s.shots.push({ id: s.nextId++, seat, x: ship.x, y: ship.y, vx: Math.round(c * SHOT_SPEED) + 0, vy: Math.round(sn * SHOT_SPEED) + 0, life: SHOT_LIFE, damage: 1 });
        }
        if (s.tick % 3 === 0) s.events.push({ kind: "shoot", x: ship.x, y: ship.y, seat });
      }
    } else if (ship.cool > 0) ship.cool--;
    // A flush, on the press.
    if (input.bomb && !ship.bombHeld && ship.bombs > 0) {
      ship.bombs--;
      ship.ghost = Math.max(ship.ghost, RATE);
      s.bullets = [];
      s.events.push({ kind: "bomb", x: ship.x, y: ship.y, seat, amount: BOMB_REACH });
      for (const f of s.foes) if (touching(ship.x, ship.y, BOMB_REACH, f.x, f.y, 0)) hurtFoe(s, f, f.kind === "boss" ? 6 : 10, seat, rand);
    }
    ship.bombHeld = input.bomb;
  });

  // Shots.
  for (const shot of s.shots) {
    shot.x += shot.vx;
    shot.y += shot.vy;
    shot.life--;
    if (shot.x < 0 || shot.x > W || shot.y < 0 || shot.y > H) shot.life = 0;
    if (shot.life <= 0) continue;
    for (const f of s.foes) {
      if (f.hp <= 0) continue;
      if (touching(shot.x, shot.y, SHOT_R, f.x, f.y, FOES[f.kind].r)) {
        hurtFoe(s, f, shot.damage, shot.seat, rand, undefined, true);
        shot.life = 0;
        break;
      }
    }
  }
  s.shots = s.shots.filter((sh) => sh.life > 0);

  // Towers.
  fireTowers(s, rand);

  // Crewmates close together: a beam between them, which hurts what it crosses.
  if (s.tick % TETHER_EVERY === 0)
    for (const [a, b] of tethers(s)) {
      const A = s.pilots[a]!;
      const B = s.pilots[b]!;
      for (const f of s.foes) {
        if (f.hp <= 0) continue;
        if (nearSegment(f.x, f.y, A.x, A.y, B.x, B.y) <= FOES[f.kind].r + TETHER_WIDTH) {
          hurtFoe(s, f, 1, (s.tick / TETHER_EVERY) % 2 === 0 ? a : b, rand);
          s.events.push({ kind: "tether", x: f.x, y: f.y, seat: a });
        }
      }
    }

  // Shapes.
  const [gx, gy] = cellXY(GATE_CELL);
  for (const f of s.foes) {
    if (f.hp <= 0) continue;
    if (f.hit > 0) f.hit--;
    walk(s, f);
    if (f.kind === "boss") bossFire(s, f);
    if (f.kind === "gunner") {
      if (f.cool > 0) f.cool--;
      else {
        const target = nearestShip(s, f.x, f.y, 2600);
        if (target) {
          fireBullet(s, f.x, f.y, angleTo(f.x, f.y, target.x, target.y), 26, 55);
          s.events.push({ kind: "gun", x: f.x, y: f.y });
        }
        f.cool = 150 - Math.min(80, s.wave * 3);
      }
    }
    // At the gate.
    if (touching(f.x, f.y, 0, gx, gy, GATE_REACH)) {
      const hurt = FOES[f.kind].hurt;
      s.lives = Math.max(0, s.lives - hurt);
      s.events.push({ kind: "breach", x: gx, y: gy, amount: hurt, text: `-${hurt}` });
      f.hp = 0;
      f.max = -1; // through, not brought down
      s.mult = Math.max(1, s.mult - 2);
      continue;
    }
    // Into a ship.
    for (let seat = 0; seat < s.pilots.length; seat++) {
      const ship = s.pilots[seat]!;
      if (ship.down > 0 || ship.ghost > 0) continue;
      if (touching(ship.x, ship.y, SHIP_CORE, f.x, f.y, Math.floor((FOES[f.kind].r * 4) / 5))) {
        loseShip(s, seat);
        if (f.kind !== "boss" && f.kind !== "brute") {
          f.hp = 0;
          s.events.push({ kind: "boom", x: f.x, y: f.y, tone: FOES[f.kind].tone });
        }
      }
    }
  }
  s.foes = s.foes.filter((f) => f.hp > 0);

  // Bullets.
  for (const b of s.bullets) {
    b.x += b.vx;
    b.y += b.vy;
    b.life--;
    if (b.x < -200 || b.x > W + 200 || b.y < -200 || b.y > H + 200) b.life = 0;
    if (b.life <= 0) continue;
    for (let seat = 0; seat < s.pilots.length; seat++) {
      const ship = s.pilots[seat]!;
      if (ship.down > 0 || ship.ghost > 0) continue;
      if (touching(ship.x, ship.y, SHIP_CORE, b.x, b.y, b.r)) {
        b.life = 0;
        loseShip(s, seat);
        break;
      }
    }
  }
  s.bullets = s.bullets.filter((b) => b.life > 0);

  // Shards: they drift to a stop, are drawn to a ship close by, and fade.
  for (const sh of s.shards) {
    sh.life--;
    let pulled = false;
    let taken = false;
    for (let seat = 0; seat < s.pilots.length && !taken; seat++) {
      const ship = s.pilots[seat]!;
      if (ship.down > 0) continue;
      const d2 = sq(ship.x - sh.x) + sq(ship.y - sh.y);
      if (d2 <= SHARD_TAKE * SHARD_TAKE) {
        taken = true;
        sh.life = 0;
        s.gold += SHARD_GOLD;
        s.mult = Math.min(MAX_MULT, s.mult + 1);
        ship.score += 10 * s.mult;
        s.events.push({ kind: "shard", x: sh.x, y: sh.y, seat, amount: s.mult });
      } else if (!pulled && d2 <= SHARD_PULL * SHARD_PULL) {
        pulled = true;
        const [vx, vy] = toward(sh.x, sh.y, ship.x, ship.y, 40);
        sh.vx = vx;
        sh.vy = vy;
      }
    }
    if (taken) continue;
    sh.x = Math.max(0, Math.min(W, sh.x + sh.vx));
    sh.y = Math.max(0, Math.min(H, sh.y + sh.vy));
    if (!pulled) {
      sh.vx = Math.trunc((sh.vx * 9) / 10) + 0;
      sh.vy = Math.trunc((sh.vy * 9) / 10) + 0;
    }
  }
  s.shards = s.shards.filter((sh) => sh.life > 0);

  // Tape.
  for (const d of s.drops) {
    d.life--;
    for (let seat = 0; seat < s.pilots.length; seat++) {
      const ship = s.pilots[seat]!;
      if (ship.down === 0 && touching(ship.x, ship.y, SHIP_R, d.x, d.y, 160)) {
        d.life = 0;
        s.lives = Math.min(s.rules.lives + 10, s.lives + 5);
        ship.score += 5000;
        s.events.push({ kind: "repair", x: d.x, y: d.y, seat, text: "+5 lives", amount: 5 });
        break;
      }
    }
  }
  s.drops = s.drops.filter((d) => d.life > 0);

  if (s.lives <= 0) {
    s.phase = "over";
    s.banner = "The gate has fallen";
    s.bannerTicks = 0;
    s.events.push({ kind: "over", x: gx, y: gy });
  }
}

// ---- Views and summaries ------------------------------------------------------------------------

function crewScore(s: SiegestormState) {
  return s.pilots.reduce((t, sh) => t + sh.score, 0);
}

function build(s: SiegestormState): ArcadeBuild {
  const roadPts = s.roads.map((path) => path.map((c) => cellXY(c)));
  const coming = s.breath >= 0 ? s.coming : [];
  const counts = new Map<string, number>();
  for (const c of coming) counts.set(c.kind, (counts.get(c.kind) ?? 0) + 1);
  return {
    cols: COLS,
    rows: ROWS,
    cell: HEX_W,
    shape: "hex",
    hex: { left: LEFT, top: TOP, rowStep: ROW_STEP, radius: SIEGESTORM_HEX.radius },
    road: roadPts[0]!,
    roads: roadPts,
    closed: s.closed,
    entries: s.roads.map((p) => p[0]!),
    exit: GATE_CELL,
    bank: s.gold,
    lives: s.lives,
    shop: SIEGESTORM_TOWERS.map((key) => ({ key, label: TOWERS[key].label, cost: buildCost(s, key), hint: TOWERS[key].hint, range: TOWERS[key].range[0], tone: TOWERS[key].tone })),
    built: s.towers.map((t) => ({
      id: t.id,
      col: t.col,
      row: t.row,
      key: t.kind,
      label: TOWERS[t.kind].label,
      level: t.level,
      maxLevel: 3,
      upgrade: t.level < 3 ? upgradeCost(s, t) : null,
      sell: Math.floor((t.spent * 7) / 10),
      range: TOWERS[t.kind].range[t.level - 1]!,
      seat: t.seat,
      kills: t.kills,
      rank: t.kills >= 150 ? 3 : t.kills >= 60 ? 2 : t.kills >= 20 ? 1 : 0,
    })),
    next:
      s.breath >= 0
        ? {
            wave: s.wave + 1,
            inTicks: s.breath,
            bonus: Math.floor(s.breath / RATE),
            preview: isBossWave(s.wave + 1) ? `${BOSS_NAMES[SIEGESTORM_BOSSES[s.bosses % SIEGESTORM_BOSSES.length]!]} and escorts` : `${coming.length} shapes`,
            coming: [...counts].map(([kind, count]) => ({ kind, count, tone: FOES[kind as FoeKind].tone })),
          }
        : null,
  };
}

function view(s: SiegestormState): ArcadeView {
  const things: ArcadeThing[] = [];
  const [gx, gy] = cellXY(GATE_CELL);
  things.push({ id: 0, kind: "gate", x: gx, y: gy, r: 280, health: Math.max(0, Math.min(1000, Math.round((s.lives * 1000) / Math.max(1, s.rules.lives)))) });
  for (const t of s.towers) {
    const [x, y] = siegestormCellAt(t.col, t.row);
    things.push({ id: t.id, kind: `tower:${t.kind}`, x, y, r: 200, level: t.level, range: TOWERS[t.kind].range[t.level - 1]!, seat: t.seat, tone: TOWERS[t.kind].tone });
  }
  s.marks.forEach((m, i) => {
    const [x, y] = siegestormCellAt(m.col, m.row);
    things.push({ id: 3_000_000 + i, kind: "mark", x, y, r: 300, seat: m.seat, health: Math.round((m.life * 1000) / (RATE * 4)) });
  });
  for (const sh of s.shards) things.push({ id: sh.id, kind: "shard", x: sh.x, y: sh.y, r: 45, ...(sh.life < RATE * 2 ? { ghost: true } : {}) });
  for (const d of s.drops) things.push({ id: d.id, kind: `drop:${d.kind}`, x: d.x, y: d.y, r: 150 });
  for (const f of s.foes) {
    const t: ArcadeThing = { id: f.id, kind: `foe:${f.kind}`, x: f.x, y: f.y, r: FOES[f.kind].r, tone: FOES[f.kind].tone, health: Math.max(0, Math.min(1000, Math.round((f.hp * 1000) / f.max))) };
    if (f.slow > 0) t.mark = "slowed";
    if (f.boss) {
      t.label = BOSS_NAMES[f.boss];
      t.angle = f.turn;
      if (shut(f)) t.ghost = true;
    }
    if (f.hit > 0 && !t.mark) t.mark = "hit";
    things.push(t);
  }
  s.pilots.forEach((ship, seat) => {
    if (ship.down > 0) return;
    things.push({ id: 1_000_000 + seat, kind: "ship", x: ship.x, y: ship.y, r: SHIP_R, core: SHIP_CORE, angle: ship.aim, seat, tone: TONES[seat], ...(ship.ghost > 0 ? { ghost: true } : {}) });
  });
  for (const [a, b] of tethers(s)) {
    const A = s.pilots[a]!;
    const B = s.pilots[b]!;
    things.push({ id: 2_000_000 + a * 8 + b, kind: "tether", x: Math.round((A.x + B.x) / 2), y: Math.round((A.y + B.y) / 2), r: Math.max(1, Math.round(Math.sqrt(sq(A.x - B.x) + sq(A.y - B.y)) / 2)), seat: a, level: b });
  }
  for (const sh of s.shots) things.push({ id: sh.id, kind: "shot", x: sh.x, y: sh.y, r: SHOT_R, seat: sh.seat, tone: TONES[sh.seat] });
  for (const b of s.bullets) things.push({ id: b.id, kind: "bullet", x: b.x, y: b.y, r: b.r, tone: "red" });
  const boss = s.foes.find((f) => f.kind === "boss");
  return {
    game: "siegestorm",
    tick: s.tick,
    rate: RATE,
    seats: s.seats,
    field: { ...SIEGESTORM_FIELD },
    things,
    pilots: s.pilots.map((ship, seat) => ({
      seat,
      playing: s.phase !== "over",
      score: ship.score,
      lives: s.lives,
      stats: [
        { key: "gold", label: "Gold", value: s.gold },
        { key: "mult", label: "×", value: s.mult, max: MAX_MULT },
        { key: "bombs", label: "Flushes", value: ship.bombs, max: MAX_BOMBS },
        ...(ship.command ? [{ key: "commander", label: "Commander", value: 1 }] : ship.down > 0 ? [{ key: "down", label: "Back in", value: Math.ceil(ship.down / RATE) }] : []),
      ],
    })),
    score: crewScore(s),
    stage: s.wave === 0 ? "Get ready" : `Wave ${s.wave}`,
    ...(boss ? { boss: { name: BOSS_NAMES[boss.boss!], health: Math.max(0, Math.min(1000, Math.round((boss.hp * 1000) / boss.max))) } } : {}),
    ...(s.banner ? { banner: s.banner } : {}),
    build: build(s),
    events: s.events,
    over: s.phase === "over",
  };
}

function summary(s: SiegestormState): ArcadeSummary {
  const scores = s.pilots.map((sh) => sh.score);
  const score = crewScore(s);
  return {
    game: "siegestorm",
    rules: s.rules.name,
    phase: s.phase,
    over: s.phase === "over",
    seats: s.seats,
    ticks: s.tick,
    score,
    scores,
    scoreLine: s.seats > 1 ? `Wave ${s.wave} · ${points(score)} (${scores.map((n, seat) => `${who(seat)} ${points(n)}`).join(" · ")})` : `Wave ${s.wave} · ${points(score)}`,
    order: scores.map((n, seat) => ({ n, seat })).sort((a, b) => b.n - a.n || a.seat - b.seat).map((e) => e.seat),
  };
}

// ---- Controls from outside ----------------------------------------------------------------------

const IDLE: SiegestormInput = { dx: 0, dy: 0, aim: SIEGESTORM_NO_AIM, bomb: false, n: 0, cmd: "none", col: 0, row: 0, kind: "dart" };
const CMDS = ["none", "build", "upgrade", "sell", "send", "mark"] as const;

function input(given: unknown): SiegestormInput {
  if (!given || typeof given !== "object") return IDLE;
  const g = given as Record<string, unknown>;
  const whole = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) + 0 : fallback);
  const aimGiven = whole(g.aim, -1, 35999, SIEGESTORM_NO_AIM);
  return {
    dx: whole(g.dx, -SIEGESTORM_SPEED, SIEGESTORM_SPEED, 0),
    dy: whole(g.dy, -SIEGESTORM_SPEED, SIEGESTORM_SPEED, 0),
    aim: aimGiven < 0 ? SIEGESTORM_NO_AIM : aimGiven,
    bomb: g.bomb === true,
    n: whole(g.n, 0, 1_000_000_000, 0),
    cmd: CMDS.includes(g.cmd as (typeof CMDS)[number]) ? (g.cmd as SiegestormInput["cmd"]) : "none",
    col: whole(g.col, 0, COLS - 1, 0),
    row: whole(g.row, 0, ROWS - 1, 0),
    kind: SIEGESTORM_TOWERS.includes(g.kind as SiegestormTower) ? (g.kind as SiegestormTower) : "dart",
  };
}

// ---- The computer pilot -------------------------------------------------------------------------

/** The best open hex for a tower of this reach: the one that sees the most road. */
function bestCell(s: SiegestormState, reach: number, rand: () => number): [number, number] | null {
  const roadCells = [...new Set(s.roads.flat())].filter((c) => c !== GATE_CELL).map((c) => cellXY(c));
  let best: [number, number] | null = null;
  let bestScore = -1;
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < COLS; col++) {
      if (!canBuild(s, col, row)) continue;
      const [x, y] = siegestormCellAt(col, row);
      let seen = 0;
      for (const [rx, ry] of roadCells) if (sq(rx - x) + sq(ry - y) <= reach * reach) seen++;
      // Near the gate is worth more: it is the last stand.
      const [gx, gy] = cellXY(GATE_CELL);
      const near = 3000 - Math.sqrt(sq(gx - x) + sq(gy - y));
      const score = seen * 10 + near / 300 + rand();
      if (score > bestScore) {
        bestScore = score;
        best = [col, row];
      }
    }
  return best;
}

function bot(s: SiegestormState, seat: number, style: PlayStyle, rand: () => number = Math.random): SiegestormInput {
  const skill = style.skill ?? 0.7;
  const sloppy = style.sloppy ?? 0.1;
  const ship = s.pilots[seat];
  if (!ship || s.phase === "over") return { ...IDLE, n: s.seen[seat] ?? 0 };
  let order: Pick<SiegestormInput, "n" | "cmd" | "col" | "row" | "kind"> = { n: s.seen[seat] ?? 0, cmd: "none", col: 0, row: 0, kind: "dart" };
  const commanding = s.commander === seat;
  const builds = s.commander < 0 || commanding;
  // A commander marks the hex of the shape nearest to getting through, every few seconds.
  if (commanding && s.tick % 150 === 70 && s.foes.length) {
    const [gx, gy] = cellXY(GATE_CELL);
    const worst = s.foes.reduce((a, b) => (sq(a.x - gx) + sq(a.y - gy) - (a.kind === "boss" ? 1e8 : 0) < sq(b.x - gx) + sq(b.y - gy) - (b.kind === "boss" ? 1e8 : 0) ? a : b));
    const [mc, mr] = cellOf(worst.x, worst.y);
    return input({ ...IDLE, n: (s.seen[seat] ?? 0) + 1, cmd: "mark", col: mc, row: mr });
  }
  // Orders now and then: seat by seat, so a crew doesn't all spend the same gold at once. A commander, more often.
  if (builds && s.tick % (commanding ? 25 : 45) === (seat * 11) % (commanding ? 25 : 45)) {
    const kinds: SiegestormTower[] = ["dart", "dart", "frost", "mortar", "tesla", "dart", "mortar"];
    const kind = kinds[s.towers.length % kinds.length]!;
    const weakest = [...s.towers].filter((t) => t.level < 3).sort((a, b) => a.level - b.level)[0];
    const n = (s.seen[seat] ?? 0) + 1;
    if (weakest && s.towers.length >= 5 && rand() < 0.5 && s.gold >= upgradeCost(s, weakest)) order = { n, cmd: "upgrade", col: weakest.col, row: weakest.row, kind: weakest.kind };
    else if (s.gold >= buildCost(s, kind)) {
      const cell = bestCell(s, TOWERS[kind].range[0], rand);
      if (cell) order = { n, cmd: "build", col: cell[0], row: cell[1], kind };
    } else if ((commanding || (s.commander < 0 && seat === 0)) && s.breath > RATE * 4 && skill > 0.8 && s.towers.length >= 4 && !s.foes.length && !s.shards.length && rand() < 0.35) order = { n, cmd: "send", col: 0, row: 0, kind: "dart" };
  }
  if (ship.down > 0 || ship.command) return { ...IDLE, ...order };
  // Where to be. A good pilot goes out to the fight: it picks the shape nearest to getting through
  // (or the boss), circles it at a safe distance while it shoots, darts for shards when they're close
  // and the air is clear, sweeps up what's left between waves, and waits by the road the next wave
  // comes down.
  const [gx, gy] = cellXY(GATE_CELL);
  let tx = gx + (seat - 1.5) * 300;
  let ty = gy + 500;
  let nearest: Foe | null = null;
  let nd = Infinity;
  let prey: Foe | null = null;
  let preyScore = Infinity;
  for (const f of s.foes) {
    const d = sq(f.x - ship.x) + sq(f.y - ship.y);
    if (d < nd) {
      nd = d;
      nearest = f;
    }
    // Close to the gate counts for a lot; close to me, for some; a boss, for everything.
    const marked = s.marks.some((m) => {
      if (m.seat === seat) return false;
      const [mx0, my0] = siegestormCellAt(m.col, m.row);
      return sq(f.x - mx0) + sq(f.y - my0) < 1600 * 1600;
    });
    const score = Math.sqrt(sq(f.x - gx) + sq(f.y - gy)) + Math.sqrt(d) * 0.6 - (f.kind === "boss" ? 6000 : 0) - (f.kind === "chaser" && d < 1500 * 1500 ? 2500 : 0) - (marked ? 3500 : 0);
    if (score < preyScore) {
      preyScore = score;
      prey = f;
    }
  }
  const nearBullets = s.bullets.filter((b) => sq(b.x - ship.x) + sq(b.y - ship.y) < 900 * 900).length;
  const shardReach = !s.foes.length ? 6000 : nearBullets ? 700 : 1700;
  const shard = s.shards.reduce<Shard | null>((best, sh) => {
    const d = sq(sh.x - ship.x) + sq(sh.y - ship.y);
    return d < shardReach * shardReach && (!best || d < sq(best.x - ship.x) + sq(best.y - ship.y)) ? sh : best;
  }, null);
  if (shard) {
    tx = shard.x;
    ty = shard.y;
  } else if (prey) {
    // Circle it: stand off, and slide round it, one way for even seats and the other for odd.
    const keep = FOES[prey.kind].r + (prey.kind === "boss" ? 2000 : 1000);
    const ax = ship.x - prey.x;
    const ay = ship.y - prey.y;
    const d = Math.sqrt(ax * ax + ay * ay) || 1;
    const turn = (seat % 2 ? -1 : 1) * 0.55;
    const ux = (ax / d) * Math.cos(turn) - (ay / d) * Math.sin(turn);
    const uy = (ax / d) * Math.sin(turn) + (ay / d) * Math.cos(turn);
    tx = prey.x + ux * keep;
    ty = prey.y + uy * keep;
  } else if (s.breath > 0 && s.coming.length) {
    // Between waves: out by the road the next one comes down, part of the way from the gate.
    const road = s.roads[s.coming[0]!.road]!;
    const [rx, ry] = cellXY(road[Math.floor(road.length * 0.45)]!);
    tx = rx + (seat - 1.5) * 350;
    ty = ry;
  }
  tx = Math.max(250, Math.min(W - 250, tx));
  ty = Math.max(250, Math.min(H - 250, ty));
  let mx = tx - ship.x;
  let my = ty - ship.y;
  // Keep off shapes and bullets.
  const avoid = (x: number, y: number, reach: number, weight: number) => {
    const dx = ship.x - x;
    const dy = ship.y - y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    if (d < reach) {
      mx += (dx / d) * weight * (reach - d) * skill;
      my += (dy / d) * weight * (reach - d) * skill;
    }
  };
  for (const f of s.foes) avoid(f.x, f.y, FOES[f.kind].r + 600, 7);
  // Bullets: where each is now and where it will be in a moment, so it steps out of the line, not just away.
  for (const b of s.bullets) {
    avoid(b.x + b.vx * 6, b.y + b.vy * 6, 480, 10);
    avoid(b.x + b.vx * 14, b.y + b.vy * 14, 380, 6);
  }
  const len = Math.sqrt(mx * mx + my * my);
  const quant = (v: number) => Math.round(v / 25) * 25;
  let dx = 0;
  let dy = 0;
  if (len > 60) {
    dx = quant((mx / len) * SIEGESTORM_SPEED);
    dy = quant((my / len) * SIEGESTORM_SPEED);
  }
  if (rand() < sloppy) {
    dx = quant((rand() - 0.5) * 100);
    dy = quant((rand() - 0.5) * 100);
  }
  // Aim at what it's hunting if it's in range, else at the nearest shape, to the nearest fifteen degrees.
  let aim = SIEGESTORM_NO_AIM;
  const at = prey && sq(prey.x - ship.x) + sq(prey.y - ship.y) < 3000 * 3000 && !(nearest && nd < 900 * 900) ? prey : nearest;
  if (at && sq(at.x - ship.x) + sq(at.y - ship.y) < 3200 * 3200) {
    const a = (Math.atan2(at.y - ship.y, at.x - ship.x) * 18000) / Math.PI;
    aim = ((Math.round(a / 1500) * 1500) % 36000 + 36000) % 36000;
  }
  const crowded = s.bullets.filter((b) => sq(b.x - ship.x) + sq(b.y - ship.y) < 750 * 750).length;
  const bomb = ship.bombs > 0 && crowded >= 6 && skill > 0.5;
  return input({ dx, dy, aim, bomb, ...order });
}

// ---- Rules --------------------------------------------------------------------------------------

function normalize(rules: unknown): SiegestormRules {
  const base = SIEGESTORM_PRESETS[0]!;
  const given = (rules && typeof rules === "object" ? rules : {}) as Partial<SiegestormRules>;
  const preset = SIEGESTORM_PRESETS.find((p) => p.id === given.id) ?? base;
  const number = (value: unknown, fallback: number, low: number, high: number) => (typeof value === "number" && Number.isFinite(value) ? Math.max(low, Math.min(high, Math.round(value))) : fallback);
  return {
    id: typeof given.id === "string" ? given.id : preset.id,
    name: typeof given.name === "string" && given.name ? given.name : preset.name,
    lives: number(given.lives, preset.lives, 1, MAX_LIVES),
    gold: number(given.gold, preset.gold, 0, 2000),
    ways: number(given.ways, preset.ways, 2, 4),
    toughness: number(given.toughness, preset.toughness, 50, 200),
    bombs: number(given.bombs, preset.bombs, 0, MAX_BOMBS),
    commander: number(given.commander, preset.commander, 0, 2),
  };
}

export const siegestorm: ArcadeGame<SiegestormRules, SiegestormState, SiegestormInput> = {
  id: "siegestorm",
  name: "Siege Storm",
  emoji: "🏰",
  category: "arcade",
  blurb: "Twin sticks, a tower defence, and bosses that fill the sky",
  tagline: "Shapes march the roads to Ryan's gate. Fly out and shoot them where you aim, pick up the shards they leave for gold, and build towers on the hexes while the fight goes on. Every fifth wave, a boss throws a storm of bullets. Alone or with a crew of four.",
  seats: { min: 1, max: 4, default: 1 },
  teams: false,
  presets: SIEGESTORM_PRESETS,
  fields: [
    { key: "lives", label: "Gate lives", hint: "What gets through costs lives, and so does every ship lost", kind: "number", min: 1, max: MAX_LIVES },
    { key: "gold", label: "Gold", hint: "In the bank at the start", kind: "number", min: 0, max: 2000, step: 10 },
    { key: "ways", label: "Roads", hint: "How many ways in", kind: "choice", options: [[2, "Two"], [3, "Three"], [4, "Four"]] },
    { key: "toughness", label: "Toughness", kind: "choice", options: [[75, "Soft"], [100, "Normal"], [125, "Tough"], [160, "Brutal"]] },
    { key: "bombs", label: "Flushes", hint: "Each ship starts with these. A flush clears every bullet and hurts what's near", kind: "number", min: 0, max: MAX_BOMBS },
    { key: "commander", label: "Commander", hint: "With a crew: one seat has no ship, and places every tower (for a fifth less), sends the waves and marks hexes; the pilots fly", kind: "choice", options: [[0, "Nobody: everyone flies and builds"], [1, "The first seat commands"], [2, "The last seat commands"]] },
  ],
  normalize,
  validate(rules) {
    const problems: string[] = [];
    if (!Number.isInteger(rules.lives) || rules.lives < 1 || rules.lives > MAX_LIVES) problems.push(`Gate lives must be between 1 and ${MAX_LIVES}.`);
    if (!Number.isInteger(rules.gold) || rules.gold < 0 || rules.gold > 2000) problems.push("Gold must be between 0 and 2,000.");
    if (!Number.isInteger(rules.ways) || rules.ways < 2 || rules.ways > 4) problems.push("There must be two to four roads.");
    if (!Number.isInteger(rules.toughness) || rules.toughness < 50 || rules.toughness > 200) problems.push("Toughness must be between 50% and 200%.");
    if (!Number.isInteger(rules.bombs) || rules.bombs < 0 || rules.bombs > MAX_BOMBS) problems.push(`Flushes must be between 0 and ${MAX_BOMBS}.`);
    if (![0, 1, 2].includes(rules.commander)) problems.push("Commander must be nobody, the first seat or the last.");
    return problems;
  },
  describe(rules) {
    return [
      `${rules.ways === 2 ? "Two roads" : rules.ways === 3 ? "Three roads" : "Four roads"} to the gate, which has ${rules.lives === 1 ? "one life" : `${rules.lives} lives`}; ${rules.gold} gold to start.`,
      "Shoot where you aim. Shapes leave shards: each is gold and one more on the multiplier. A ship lost halves it and costs the gate a life.",
      `Build Darts, Frosts, Mortars and Teslas beside the roads, and upgrade them twice. A boss every ${SIEGESTORM_BOSS_EVERY}th wave.`,
      ...(rules.toughness !== 100 ? [`Shapes take ${rules.toughness}% of the usual.`] : []),
      ...(rules.commander ? [`With a crew, the ${rules.commander === 1 ? "first" : "last"} seat commands: no ship, every tower theirs to place (for a fifth less), and hexes to mark for the pilots, who fly and fetch the gold. Alone, you do both.`] : []),
    ];
  },
  controls: [
    "Move: left stick, or WASD",
    "Aim and fire: right stick, or the mouse (hold the button)",
    "Flush (clears the bullets): a shoulder button, or Space",
    "Build: pick a tower, then tap a hex beside a road; tap a tower to upgrade or sell it",
    "Send the next wave early: for gold",
  ],
  rate: RATE,
  newGame,
  idle: IDLE,
  input,
  step,
  view,
  bot,
  summary,
};
