// Shapestorm: a twin-stick shooter in a square arena. Move with one stick, aim with the other, and
// the guns fire where you aim. Shapes warp in from everywhere, more and faster the longer you last;
// what you bring down leaves a shard behind, and every shard you pick up puts your multiplier up one.
// One to four ships share the arena. Flying together (the default), a crew shares one multiplier,
// and a pilot whose last ship is gone leaves a wreck a crewmate can bring back by staying beside it.
//
// Overflow is the other way to play with others: each pilot has an arena of their own, side by side,
// and every dozen shapes you bring down sends a pack of invaders into everyone else's. Last one
// flying wins.
//
// The shapes:
//   - Drifter: wanders, and bounces off the walls. Harmless unless you fly into it.
//   - Chaser: comes straight for the nearest ship, quicker the longer the game goes.
//   - Dodger: comes for you too, and steps aside from shots coming its way.
//   - Splitter: takes two hits, and breaks into three spinners that wheel in fast.
//   - Well: sits and pulls: ships, shapes and shards towards it. It swallows the shapes it pulls
//     in and grows, and when it's swallowed too many it bursts into spinners. Worth a lot to shoot down.
//   - Snake: weaves in with a tail behind it. Only its head can be hurt; the tail soaks up shots
//     and is as deadly to touch as the rest.
//   - Layer: drifts across the arena leaving mines behind it, which sit until they're shot or fade.
//   - Guard: turns to face you behind a shield that stops shots from the front. Get round it.
//   - Boss: every fifth level, one big shape alone in the arena. Its shell opens and closes; only
//     open can it be hurt. It throws rings of bolts and calls in drifters.
//
// Power-ups drift in now and then, for ten seconds each: rapid fire, a wider spread, shots that
// bounce off the walls, or a shield that shapes break against.
//
// What makes a score:
//   - Every shape brought down is worth its points times your multiplier.
//   - A shard picked up is one more on the multiplier, up to ×99. Losing a ship halves it.
//   - Extra ships and bombs come with the score, each further off than the last (the multiplier
//     makes scores climb fast: a fixed step would hand out a ship a minute).
//
// Everything that feeds back into the game is a whole number: positions and speeds in field units
// (the arena is 6000 across), timers in ticks. Aim is an angle in hundredths of a degree, turned
// into a direction by the physics core's exact `direction`, so the same seed and inputs give the same
// game to the bit everywhere.
import { direction } from "@journey-to-code/physics";
import type { PlayStyle } from "@journey-to-code/rules";
import { points, touching, toward, type ArcadeEvent, type ArcadeGame, type ArcadeSummary, type ArcadeThing, type ArcadeView } from "./arcade.js";
import { nextRandom, who, type BaseRules } from "./table.js";
import { bulwarkDailySeed, isBulwarkDay } from "./bulwark-wild.js";

export const SHAPESTORM_FIELD = { width: 6000, height: 6000 };
/** The furthest a ship flies in a tick, in any direction. */
export const SHAPESTORM_SPEED = 50;
/** No aim: the guns are quiet. */
export const SHAPESTORM_NO_AIM = -1;
/** The shapes. */
export const SHAPESTORM_SHAPES = ["drifter", "chaser", "dodger", "splitter", "spinner", "well", "invader", "snake", "layer", "mine", "guard", "boss", "bolt", "gate"] as const;
/** What a power-up gives, for ten seconds (the shield, seven). */
export const SHAPESTORM_POWERS = ["rapid", "spread", "bounce", "shield"] as const;
export type ShapestormPower = (typeof SHAPESTORM_POWERS)[number];
/** A boss comes every this many levels. */
export const SHAPESTORM_BOSS_EVERY = 5;
/**
 * The bosses, in the order they come (then round again): the Shell, which can only be hurt open;
 * the Hydra, always open but breaking into three, each of those into two; and the Lance, which
 * aims a beam and sweeps it round the arena.
 */
export const SHAPESTORM_BOSSES = ["shell", "hydra", "lance"] as const;
export type ShapestormBoss = (typeof SHAPESTORM_BOSSES)[number];
/** The Lance's beam: how far it reaches from the boss, and its turn: aimed (harmless), sweeping, resting, in ticks. */
export const SHAPESTORM_BEAM_REACH = 5200;
const LANCE_AIM = 90;
const LANCE_SWEEP = 180;
const LANCE_REST = 70;
const LANCE_TURN = 70;
const BEAM_WIDE = 70;
export type ShapestormShape = (typeof SHAPESTORM_SHAPES)[number];
/** How far a well pulls. */
export const SHAPESTORM_WELL_REACH = 2400;
/** A level every this many seconds: more shapes, and faster. */
export const SHAPESTORM_LEVEL_SECONDS = 30;

const W = SHAPESTORM_FIELD.width;
const H = SHAPESTORM_FIELD.height;
const RATE = 60;
const TONES = ["blue", "red", "green", "gold"];
const SHIP_R = 150;

/**
 * The ships to choose from. Each flies and fires its own way: how far it moves a tick at full
 * stick, a shot every so many ticks, how fast and far its shots go and how hard they hit, how much
 * bigger or smaller it is to hit than the Arrow, how far it draws shards in, and bombs to start with
 * on top of the rules'.
 */
export const SHAPESTORM_SHIPS = {
  arrow: { name: "Arrow", blurb: "All-rounder: steady guns, steady speed.", speed: 50, fire: 5, shot: 120, life: 60, power: 1, hull: 0, magnet: 900, bombs: 0 },
  dart: { name: "Dart", blurb: "Quick and small, with long, quick shots, a little slower to fire.", speed: 62, fire: 6, shot: 150, life: 55, power: 1, hull: -25, magnet: 900, bombs: 0 },
  hammer: { name: "Hammer", blurb: "Slower and bigger, but every shot hits twice as hard, and a bomb to spare.", speed: 45, fire: 6, shot: 110, life: 60, power: 2, hull: 15, magnet: 900, bombs: 1 },
  comet: { name: "Comet", blurb: "Draws shards in from much further, with short-range guns.", speed: 50, fire: 5, shot: 120, life: 30, power: 1, hull: 0, magnet: 1500, bombs: 0 },
} as const;
export type ShapestormShip = keyof typeof SHAPESTORM_SHIPS;
export const SHAPESTORM_SHIP_IDS = Object.keys(SHAPESTORM_SHIPS) as ShapestormShip[];
const isShip = (id: unknown): id is ShapestormShip => typeof id === "string" && id in SHAPESTORM_SHIPS;
/** A pilot's ship, by seat. */
const shipOf = (s: ShapestormState, seat: number) => SHAPESTORM_SHIPS[s.pilots[seat]?.ship ?? "arrow"];
/** How long at the start a pilot may still change ship (with `ship` in their controls): the opening banner. */
export const SHAPESTORM_SHIP_PICK_TICKS = 120;
const WARP_TICKS = 50;
const DOWN_TICKS = 90;
const GHOST_TICKS = 150;
const SHARD_LIFE = 300;
const SHARD_MAGNET = 900;
const SHARD_PICKUP = 280;
const MAX_MULT = 99;
const MAX_FOES = 120;
const MAX_SHARDS = 160;
const MAX_LIVES = 9;
const MAX_BOMBS = 6;
/** How close a crewmate has to stay to a wreck, and for how long, to bring its pilot back. */
export const SHAPESTORM_RESCUE_REACH = 600;
export const SHAPESTORM_RESCUE_TICKS = 150;
/** Overflow: the gap between one pilot's arena and the next, in field units, as the view lays them out. */
export const SHAPESTORM_ARENA_GAP = 600;
/** Overflow: shapes brought down (a well counts five) for each pack of invaders sent to everyone else. */
export const SHAPESTORM_OVERFLOW_EVERY = 12;
/** A snake's tail: how many pieces, and how far apart. */
const SNAKE_PIECES = 9;
const SNAKE_GAP = 150;
/** A guard's shield covers this many hundredths of a degree either side of where it faces. */
const GUARD_SHIELD = 7000;
/** A boss's shell: closed this long, then open this long, over and over. */
const BOSS_CLOSED = 240;
const BOSS_OPEN = 180;
/** How long a power-up lasts once picked up, and lies about before it fades. */
const POWER_TICKS = 600;
const SHIELD_TICKS = 420;
const POWER_LIES = 600;
/** Shapes swallowed by a well before it bursts. */
const WELL_BURST = 12;
/** Pacifism: half a gate's length, the reach of its blast, and how far from the beam a ship sets it off. */
export const SHAPESTORM_GATE_HALF = 450;
export const SHAPESTORM_GATE_BLAST = 1500;
const GATE_POST = 90;
const GATE_BEAM = 100;

export interface ShapestormRules extends BaseRules {
  /** Ships each pilot starts with. */
  lives: number;
  /** Bombs each pilot starts with. */
  bombs: number;
  /** How fast the shapes move, as a percentage. */
  pace: number;
  /** Overflow: an arena each, and what you bring down sends invaders to everyone else. Last one flying wins. */
  overflow: boolean;
  /** A crew flies together: one multiplier for everyone, and a pilot out of ships can be brought back by a crewmate. Alone, it changes nothing. */
  together: boolean;
  /** Extra ships and bombs with the score: a ship at 100,000, 250,000 and on, each two and a half times the last; a bomb at 150,000, then three times the last each time. */
  extras: boolean;
  /** Pacifism: no guns and no bombs. Fly through a gate's beam to blow up every shape round it; touch its posts and the ship's gone. */
  pacifism: boolean;
  /** The daily run: the day ("2026-12-10") whose shapes everybody gets, whatever the seed. */
  day?: string;
  /** Each seat's ship (`SHAPESTORM_SHIPS`), in seat order; an Arrow for any not given. */
  ships?: ShapestormShip[];
}

export const SHAPESTORM_PRESETS: ShapestormRules[] = [
  { id: "standard", name: "Standard", lives: 3, bombs: 3, pace: 100, overflow: false, together: true, extras: true, pacifism: false },
  { id: "gentle", name: "Gentle", lives: 5, bombs: 5, pace: 80, overflow: false, together: true, extras: true, pacifism: false },
  { id: "frantic", name: "Frantic", lives: 3, bombs: 2, pace: 125, overflow: false, together: true, extras: true, pacifism: false },
  { id: "onelife", name: "One life", lives: 1, bombs: 3, pace: 100, overflow: false, together: true, extras: false, pacifism: false },
  { id: "overflow", name: "Overflow", lives: 3, bombs: 2, pace: 100, overflow: true, together: false, extras: true, pacifism: false },
  { id: "pacifism", name: "Pacifism", lives: 1, bombs: 0, pace: 100, overflow: false, together: true, extras: false, pacifism: true },
];

/** The daily run's rules for a day: Standard, with the same shapes for everybody who plays it. */
export const shapestormDaily = (day: string): ShapestormRules => ({ ...SHAPESTORM_PRESETS[0]!, id: "daily", name: `Daily ${day}`, day });

/** What a pilot's controls are doing during a tick. */
export interface ShapestormInput {
  /** How far to move this tick, in field units: up to `SHAPESTORM_SPEED` in any direction. */
  dx: number;
  dy: number;
  /** Where the guns point, in hundredths of a degree (0 along +x, 9000 down), or `SHAPESTORM_NO_AIM` to hold fire. */
  aim: number;
  /** A bomb goes off when this turns from false to true. */
  bomb: boolean;
  /**
   * A ship to fly instead, in the first `SHAPESTORM_SHIP_PICK_TICKS`: how each person at a live
   * table flies the ship they chose, whatever the host's rules say. Ignored after.
   */
  ship?: ShapestormShip;
}

interface Pilot {
  x: number;
  y: number;
  /** Which way the ship points, for drawing: the last aim, or the way it last flew. */
  facing: number;
  lives: number;
  bombs: number;
  out: boolean;
  /** Ticks until a lost ship is back. */
  down: number;
  /** Ticks it can't be hurt. */
  ghost: number;
  cool: number;
  bombHeld: boolean;
  score: number;
  mult: number;
  kills: number;
  shards: number;
  nextLife: number;
  nextBomb: number;
  /** Out of ships, flying together: how long a crewmate has stayed beside the wreck. */
  rescue: number;
  /** Overflow: shapes brought down towards the next pack sent to everyone else. */
  pressure: number;
  /** The tick the last ship went, or 0 while still flying (Overflow's order: the last out wins). */
  outAt: number;
  /** A power-up working now, and the tick it runs out. */
  boost: { kind: ShapestormPower; until: number } | null;
  /** The ship it flies. */
  ship: ShapestormShip;
  /** How far it moved last tick (for a computer pilot's steering, which turns rather than snaps). */
  vx: number;
  vy: number;
}

interface Shot {
  id: number;
  seat: number;
  arena: number;
  /** Bounces off a wall once (the bounce power-up). */
  bounce?: boolean;
  /** How much a hit takes off, if more than one (the Hammer's). */
  power?: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

interface Foe {
  id: number;
  kind: ShapestormShape;
  /** Whose arena it's in (always 0 unless it's Overflow). */
  arena: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hp: number;
  max: number;
  worth: number;
  /** Ticks since it arrived. */
  t: number;
  /** Ticks still warping in: it can't hurt or be hurt. */
  warp: number;
  /** A drifter's heading, a spinner's wheel, a well's swallowed count, a guard's facing, a layer's count to its next mine. */
  a: number;
  /** A snake's tail: each piece's place, x then y, nearest the head first. */
  tail?: number[];
  /** A layer's ticks to its next mine; the Lance's sweep, one way (1) or the other (-1). */
  next?: number;
  /** Which boss it is, and (the Hydra) how many times it has broken. */
  boss?: ShapestormBoss;
  gen?: number;
}

interface PowerUp {
  id: number;
  arena: number;
  kind: ShapestormPower;
  x: number;
  y: number;
  life: number;
}

interface Shard {
  id: number;
  arena: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

export interface ShapestormState {
  rules: ShapestormRules;
  seats: number;
  rng: number;
  tick: number;
  phase: "play" | "over";
  pilots: Pilot[];
  shots: Shot[];
  foes: Foe[];
  shards: Shard[];
  nextId: number;
  /** Ticks until the next lot of shapes warps into each arena. */
  spawnCool: number[];
  /** Power-ups lying in the arenas, and ticks until the next comes. */
  powers: PowerUp[];
  powerCool: number;
  /** The level reached, from 1. */
  level: number;
  /** The crew's multiplier, flying together. */
  teamMult: number;
  banner: { text: string; until: number } | null;
  events: ArcadeEvent[];
}

const IDLE: ShapestormInput = { dx: 0, dy: 0, aim: SHAPESTORM_NO_AIM, bomb: false };
const clamp = (n: number, low: number, high: number) => (n < low ? low : n > high ? high : n);
/** Rounding that never leaves a -0 in the state (it would compare as a different state). */
const rnd = (n: number) => Math.round(n) + 0;
const cut = (n: number) => Math.trunc(n) + 0;
const whole = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? cut(n) : 0);

function safeInput(given: unknown): ShapestormInput {
  if (!given || typeof given !== "object") return IDLE;
  const g = given as Record<string, unknown>;
  let dx = clamp(whole(g.dx), -SHAPESTORM_SPEED, SHAPESTORM_SPEED);
  let dy = clamp(whole(g.dy), -SHAPESTORM_SPEED, SHAPESTORM_SPEED);
  const far = dx * dx + dy * dy;
  if (far > SHAPESTORM_SPEED * SHAPESTORM_SPEED) {
    // A diagonal is no faster than a straight line.
    const d = Math.sqrt(far);
    dx = cut((dx * SHAPESTORM_SPEED) / d) + 0;
    dy = cut((dy * SHAPESTORM_SPEED) / d) + 0;
  }
  const aimed = whole(g.aim);
  const aim = typeof g.aim === "number" && Number.isFinite(g.aim) && aimed >= 0 && aimed < 36000 ? aimed : SHAPESTORM_NO_AIM;
  return { dx, dy, aim, bomb: g.bomb === true, ...(isShip(g.ship) ? { ship: g.ship } : {}) };
}

const FOES: Record<ShapestormShape, { r: number; hp: number; worth: number; tone: string }> = {
  drifter: { r: 170, hp: 1, worth: 25, tone: "purple" },
  chaser: { r: 180, hp: 1, worth: 50, tone: "blue" },
  dodger: { r: 190, hp: 1, worth: 100, tone: "green" },
  splitter: { r: 230, hp: 2, worth: 100, tone: "pink" },
  invader: { r: 170, hp: 1, worth: 75, tone: "orange" },
  snake: { r: 170, hp: 3, worth: 150, tone: "cyan" },
  layer: { r: 220, hp: 2, worth: 150, tone: "yellow" },
  mine: { r: 110, hp: 1, worth: 10, tone: "red" },
  guard: { r: 230, hp: 2, worth: 200, tone: "silver" },
  gate: { r: GATE_POST, hp: 1, worth: 0, tone: "yellow" },
  boss: { r: 700, hp: 80, worth: 25_000, tone: "red" },
  bolt: { r: 70, hp: 1, worth: 0, tone: "pink" },
  spinner: { r: 110, hp: 1, worth: 50, tone: "pink" },
  well: { r: 300, hp: 14, worth: 1000, tone: "red" },
};

const rank = (s: ShapestormState) => s.level - 1;
/** A speed for a shape, by the game's pace and how far it's got. */
const speed = (s: ShapestormState, base: number, perLevel: number, most: number) => rnd((Math.min(most, base + perLevel * rank(s)) * s.rules.pace * (s.rules.pacifism ? 0.8 : 1)) / 100);
const flying = (p: Pilot) => !p.out && p.down === 0;
const crewScore = (s: ShapestormState) => s.pilots.reduce((sum, p) => sum + p.score, 0);
/** Flying as a crew: one multiplier, and rescues. */
const together = (s: ShapestormState) => s.rules.together && !s.rules.overflow && s.seats > 1;
/** How many arenas: one, or (Overflow) one a pilot. */
const arenas = (s: ShapestormState) => (s.rules.overflow ? s.seats : 1);
const arenaOf = (s: ShapestormState, seat: number) => (s.rules.overflow ? seat : 0);
/** Where an arena starts across the view's field. */
const arenaX = (arena: number) => arena * (W + SHAPESTORM_ARENA_GAP);
const multOf = (s: ShapestormState, p: Pilot) => (together(s) ? s.teamMult : p.mult);
const startAt = (seat: number, seats: number, overflow = false): [number, number] => (seats === 1 || overflow ? [W / 2, H / 2] : [[2000, 2000], [4000, 4000], [4000, 2000], [2000, 4000]][seat] as [number, number]);

/** Something for the screen to hear: where it happened in its arena, laid out across the view's field as the things are. */
function say(s: ShapestormState, kind: string, x: number, y: number, more: Partial<ArcadeEvent> = {}, arena = 0) {
  s.events.push({ kind, x: x + arenaX(arena), y, ...more });
}

function nearestPilot(s: ShapestormState, x: number, y: number, arena: number): Pilot | null {
  let best: Pilot | null = null;
  let bestD = Infinity;
  for (const [seat, p] of s.pilots.entries()) {
    if (!flying(p) || arenaOf(s, seat) !== arena) continue;
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function add(s: ShapestormState, kind: ShapestormShape, x: number, y: number, arena: number) {
  if (s.foes.length >= MAX_FOES) return;
  const base = FOES[kind];
  const r = base.r;
  const fx = clamp(rnd(x), r, W - r);
  const fy = clamp(rnd(y), r, H - r);
  const quick = kind === "spinner" || kind === "mine" || kind === "bolt";
  s.foes.push({ id: s.nextId++, kind, arena, x: fx, y: fy, vx: 0, vy: 0, r, hp: base.hp, max: base.hp, worth: base.worth, t: 0, warp: quick ? 0 : kind === "boss" ? WARP_TICKS * 2 : WARP_TICKS, a: 0, ...(kind === "layer" ? { next: 60 } : {}), ...(kind === "snake" ? { tail: Array.from({ length: SNAKE_PIECES * 2 }, (_, i) => (i % 2 ? fy : fx)) } : {}) });
}

/** Somewhere at least `gap` from every ship (or as far as can be found). */
function clearSpot(s: ShapestormState, rand: () => number, gap: number, arena: number): [number, number] {
  let best: [number, number] = [300, 300];
  let bestD = -1;
  for (let i = 0; i < 12; i++) {
    const x = 300 + Math.floor(rand() * (W - 600));
    const y = 300 + Math.floor(rand() * (H - 600));
    let near = Infinity;
    for (const [seat, p] of s.pilots.entries()) if (flying(p) && arenaOf(s, seat) === arena) near = Math.min(near, Math.sqrt((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y)));
    if (near >= gap) return [x, y];
    if (near > bestD) {
      bestD = near;
      best = [x, y];
    }
  }
  return best;
}

/** Which shape comes, by how far the game has got. */
function pickShape(s: ShapestormState, rand: () => number): ShapestormShape {
  const r = rank(s);
  const weights: [ShapestormShape, number][] = [
    ["drifter", 4],
    ["chaser", 5],
    ["dodger", r >= 1 ? 4 : 0],
    ["splitter", r >= 2 ? 3 : 0],
    ["snake", r >= 2 ? 2 : 0],
    ["layer", r >= 3 ? 1 : 0],
    ["guard", r >= 4 ? 2 : 0],
  ];
  const total = weights.reduce((n, [, w]) => n + w, 0);
  let roll = rand() * total;
  for (const [kind, w] of weights) {
    roll -= w;
    if (roll < 0) return kind;
  }
  return "chaser";
}

/** The next lot: shapes scattered about, a swarm from the corners, a ring round a ship, or a well. */
function spawnWave(s: ShapestormState, arena: number) {
  const rand = nextRandom(s);
  if (s.rules.pacifism) return pacifistWave(s, arena, rand);
  // A boss has the arena to itself (and what it calls in).
  if (s.foes.some((f) => f.kind === "boss" && f.arena === arena)) {
    s.spawnCool[arena] = 120;
    return;
  }
  const r = rank(s);
  const roll = rand();
  const wells = s.foes.filter((f) => f.kind === "well" && f.arena === arena).length;
  if (r >= 1 && wells < Math.min(3, 1 + Math.floor(r / 3)) && roll < 0.12) {
    const [x, y] = clearSpot(s, rand, 2200, arena);
    add(s, "well", x, y, arena);
  } else if (roll < 0.3) {
    // A swarm from every corner at once.
    const kind = rand() < 0.5 ? "chaser" : r >= 2 ? "dodger" : "drifter";
    const each = Math.min(6, 1 + Math.floor(r / 2));
    for (const [cx, cy] of [[400, 400], [W - 400, 400], [400, H - 400], [W - 400, H - 400]] as const) for (let i = 0; i < each; i++) add(s, kind, cx + (i % 3) * 180, cy + Math.floor(i / 3) * 180, arena);
  } else if (r >= 2 && roll < 0.5) {
    // A ring round one of the ships: don't stand still.
    const live = s.pilots.filter((p, seat) => flying(p) && arenaOf(s, seat) === arena);
    const p = live[Math.floor(rand() * live.length)];
    if (p) {
      const count = Math.min(14, 6 + r);
      for (let i = 0; i < count; i++) {
        const [cx, cy] = direction(Math.floor((36000 * i) / count));
        add(s, "chaser", p.x + rnd(cx * 1700), p.y + rnd(cy * 1700), arena);
      }
    }
  } else {
    const count = Math.min(20, 4 + 2 * r + Math.floor(rand() * (3 + r)));
    for (let i = 0; i < count; i++) {
      const [x, y] = clearSpot(s, rand, 1600, arena);
      add(s, pickShape(s, rand), x, y, arena);
    }
  }
  s.spawnCool[arena] = Math.max(40, 130 - r * 10) + Math.floor(rand() * 40);
}

/** Pacifism's next lot: gates topped up, then a swarm of chasers (drifters, early on) along one or two walls. */
function pacifistWave(s: ShapestormState, arena: number, rand: () => number) {
  const r = rank(s);
  const gates = s.foes.filter((f) => f.kind === "gate" && f.arena === arena).length;
  for (let i = gates; i < Math.min(8, 3 + Math.floor(r / 2)); i++) {
    const [x, y] = clearSpot(s, rand, 1400, arena);
    add(s, "gate", clamp(x, 700, W - 700), clamp(y, 700, H - 700), arena);
    const gate = s.foes[s.foes.length - 1];
    if (gate?.kind === "gate") gate.a = Math.floor(rand() * 18000);
  }
  const count = Math.min(30, 4 + 2 * r + Math.floor(rand() * 3));
  const walls = r >= 2 && rand() < 0.5 ? 2 : 1;
  // Along the wall furthest from the ships first, so there's room to get to a gate.
  const live = s.pilots.filter((p, seat) => flying(p) && arenaOf(s, seat) === arena);
  const mx = live.length ? live.reduce((n, p) => n + p.x, 0) / live.length : W / 2;
  const my = live.length ? live.reduce((n, p) => n + p.y, 0) / live.length : H / 2;
  const gaps = [my, W - mx, H - my, mx];
  const far = gaps.indexOf(Math.max(...gaps));
  const first = rand() < 0.7 ? far : Math.floor(rand() * 4);
  for (let w = 0; w < walls; w++) {
    const wall = (first + w * 2) % 4;
    for (let i = 0; i < Math.ceil(count / walls); i++) {
      const along = 400 + Math.floor(((W - 800) * (i + 0.5)) / Math.ceil(count / walls));
      const [x, y] = wall === 0 ? [along, 300] : wall === 1 ? [W - 300, along] : wall === 2 ? [along, H - 300] : [300, along];
      add(s, r < 1 && i % 3 === 0 ? "drifter" : "chaser", x, y, arena);
    }
  }
  s.spawnCool[arena] = Math.max(140, 320 - r * 15) + Math.floor(rand() * 60);
}

/** A gate's two posts. */
function posts(f: Foe): [number, number, number, number] {
  const [dx, dy] = direction(f.a);
  return [f.x + rnd(dx * SHAPESTORM_GATE_HALF), f.y + rnd(dy * SHAPESTORM_GATE_HALF), f.x - rnd(dx * SHAPESTORM_GATE_HALF), f.y - rnd(dy * SHAPESTORM_GATE_HALF)];
}

/** How far a point is from a gate's beam (Infinity beyond its posts), in field units. */
function offBeam(f: Foe, x: number, y: number): number {
  const [dx, dy] = direction(f.a);
  const along = (x - f.x) * dx + (y - f.y) * dy;
  if (Math.abs(along) > SHAPESTORM_GATE_HALF - GATE_POST - 30) return Infinity;
  return Math.abs((x - f.x) * -dy + (y - f.y) * dx);
}

/** A gate set off: everything round it goes, for its points and its shards. */
function blowGate(s: ShapestormState, gate: Foe, seat: number) {
  gate.hp = 0;
  const p = s.pilots[seat]!;
  let caught = 0;
  for (const f of s.foes)
    if (f.hp > 0 && f.kind !== "gate" && f.warp === 0 && f.arena === gate.arena && (f.x - gate.x) * (f.x - gate.x) + (f.y - gate.y) * (f.y - gate.y) < SHAPESTORM_GATE_BLAST * SHAPESTORM_GATE_BLAST) {
      kill(s, f, seat);
      caught++;
    }
  say(s, "gate", gate.x, gate.y, { seat, amount: caught, tone: FOES.gate.tone, ...(caught > 0 ? { text: `${caught} caught` } : {}) }, gate.arena);
  void p;
}

function dropShards(s: ShapestormState, x: number, y: number, count: number, arena: number) {
  const rand = nextRandom(s);
  for (let i = 0; i < count && s.shards.length < MAX_SHARDS; i++) {
    const [dx, dy] = direction(Math.floor(rand() * 36000));
    const push = count > 1 ? 10 + Math.floor(rand() * 14) : 0;
    s.shards.push({ id: s.nextId++, arena, x, y, vx: rnd(dx * push), vy: rnd(dy * push), life: SHARD_LIFE });
  }
}

/** A shape brought down: points to whoever's shot it was, a shard (or several) left behind. */
function kill(s: ShapestormState, f: Foe, seat: number | null) {
  f.hp = 0;
  const p = seat === null ? null : s.pilots[seat]!;
  const gained = p ? f.worth * multOf(s, p) : 0;
  if (p) {
    p.score += gained;
    p.kills++;
  }
  // A Hydra breaks: into three, then each of those into two, until the last piece is down.
  const breaks = f.kind === "boss" && f.boss === "hydra" && (f.gen ?? 0) < 2;
  if (breaks) {
    const gen = (f.gen ?? 0) + 1;
    const pieces = gen === 1 ? 3 : 2;
    for (let i = 0; i < pieces; i++) {
      const [dx, dy] = direction((i * Math.floor(36000 / pieces) + (s.tick % 36000) * 7) % 36000);
      const before = s.foes.length;
      add(s, "boss", f.x + rnd(dx * f.r * 0.6), f.y + rnd(dy * f.r * 0.6), f.arena);
      if (s.foes.length === before) continue;
      const piece = s.foes[s.foes.length - 1]!;
      piece.boss = "hydra";
      piece.gen = gen;
      piece.r = gen === 1 ? 430 : 260;
      piece.hp = piece.max = Math.max(4, Math.ceil(f.max * (gen === 1 ? 0.45 : 0.5)));
      piece.worth = Math.floor(f.worth / 4);
      piece.warp = 20;
      piece.vx = rnd(dx * 30);
      piece.vy = rnd(dy * 30);
    }
  }
  const last = f.kind === "boss" && !breaks && !s.foes.some((o) => o !== f && o.kind === "boss" && o.hp > 0 && o.arena === f.arena);
  const kind = f.kind === "boss" ? (last ? "boss-down" : "boss-split") : f.kind === "well" ? "big-boom" : "boom";
  say(s, kind, f.x, f.y, { tone: FOES[f.kind].tone, ...(p && seat !== null ? { seat, amount: gained, text: `+${points(gained)}` } : {}) }, f.arena);
  // A mine leaves nothing (a layer would be a shard farm otherwise); a well ten, a boss a shower (a Hydra's pieces, a few each).
  if (p && f.kind !== "mine") dropShards(s, f.x, f.y, f.kind === "boss" ? (last ? 30 : 5) : f.kind === "well" ? 10 : 1, f.arena);
  if (last) {
    // What it called in goes with it.
    for (const o of s.foes) if (o.arena === f.arena && (o.kind === "bolt" || o.kind === "mine") && o.hp > 0) o.hp = 0;
    s.spawnCool[f.arena] = 90;
  }
  // Overflow: every dozen down sends a pack of invaders into everyone else's arena.
  if (p && seat !== null && s.rules.overflow && s.seats > 1) {
    p.pressure += f.kind === "well" ? 5 : 1;
    while (p.pressure >= SHAPESTORM_OVERFLOW_EVERY) {
      p.pressure -= SHAPESTORM_OVERFLOW_EVERY;
      const pack = 3 + Math.min(5, rank(s));
      say(s, "sent", p.x, p.y, { seat, amount: pack, text: `Sent ${pack}!` }, f.arena);
      s.pilots.forEach((o, other) => {
        if (other === seat || !flying(o)) return;
        const arena = arenaOf(s, other);
        // From the corner furthest from them.
        const cx = o.x < W / 2 ? W - 500 : 500;
        const cy = o.y < H / 2 ? H - 500 : 500;
        for (let i = 0; i < pack; i++) add(s, "invader", cx + (i % 3) * 200 * (cx > W / 2 ? -1 : 1), cy + Math.floor(i / 3) * 200 * (cy > H / 2 ? -1 : 1), arena);
        say(s, "incoming", cx, cy, { seat: other, amount: pack, tone: "orange" }, arena);
      });
    }
  }
  if (f.kind === "splitter") {
    // Three spinners, wheeling out from where it was.
    for (let i = 0; i < 3; i++) {
      const [dx, dy] = direction(i * 12000 + (s.tick % 12000));
      add(s, "spinner", f.x + rnd(dx * 220), f.y + rnd(dy * 220), f.arena);
      const spun = s.foes[s.foes.length - 1];
      if (spun?.kind === "spinner") spun.a = i * 12000;
    }
  }
}

/**
 * Which way it is from one place to another, in hundredths of a degree, from the physics core's
 * exact directions (never `Math.atan2`, whose last digit isn't the same everywhere): the best of
 * every ten degrees, then of every degree either side of it.
 */
/** A Shell boss with its shell shut: shots stop at it. */
const closedShell = (f: Foe) => f.kind === "boss" && (f.boss ?? "shell") === "shell" && f.t % (BOSS_CLOSED + BOSS_OPEN) < BOSS_CLOSED;

/** Where the Lance's beam is in its turn: "aim" (shown, harmless), "sweep" (deadly) or "rest". */
function lancePhase(f: Foe): "aim" | "sweep" | "rest" {
  const at = f.t % (LANCE_AIM + LANCE_SWEEP + LANCE_REST);
  return at < LANCE_AIM ? "aim" : at < LANCE_AIM + LANCE_SWEEP ? "sweep" : "rest";
}

/** How far a point is from the Lance's beam (Infinity behind the boss or past its reach). */
function offLance(f: Foe, x: number, y: number): number {
  const [dx, dy] = direction(f.a);
  const along = (x - f.x) * dx + (y - f.y) * dy;
  if (along < f.r * 0.5 || along > SHAPESTORM_BEAM_REACH) return Infinity;
  return Math.abs((x - f.x) * -dy + (y - f.y) * dx);
}

function bearing(x: number, y: number, tx: number, ty: number): number {
  const dx = tx - x;
  const dy = ty - y;
  if (dx === 0 && dy === 0) return 0;
  const best = (from: number, to: number, step: number) => {
    let at = from;
    let most = -Infinity;
    for (let a = from; a <= to; a += step) {
      const [cx, cy] = direction(((a % 36000) + 36000) % 36000);
      const dot = dx * cx + dy * cy;
      if (dot > most) {
        most = dot;
        at = a;
      }
    }
    return at;
  };
  const near = best(0, 35000, 1000);
  return ((best(near - 900, near + 900, 100) % 36000) + 36000) % 36000;
}

/** An angle turned towards another, by at most `step`, the short way round. */
function turnTowards(from: number, to: number, step: number): number {
  const diff = ((to - from + 54000) % 36000) - 18000;
  return (from + clamp(diff, -step, step) + 36000) % 36000;
}

function moveFoe(s: ShapestormState, f: Foe) {
  f.t++;
  if (f.warp > 0) {
    f.warp--;
    return;
  }
  const target = nearestPilot(s, f.x, f.y, f.arena);
  const rand = nextRandom(s);
  switch (f.kind) {
    case "gate": {
      // A gate drifts slowly about, turning as it goes, and turns back off the walls.
      if (f.t === 1 || f.t % 120 === 0) {
        const [dx, dy] = direction(Math.floor(rand() * 36000));
        f.vx = rnd(dx * 6);
        f.vy = rnd(dy * 6);
      }
      if (f.x < 700 || f.x > W - 700) f.vx = f.x < 700 ? Math.abs(f.vx) : -Math.abs(f.vx);
      if (f.y < 700 || f.y > H - 700) f.vy = f.y < 700 ? Math.abs(f.vy) : -Math.abs(f.vy);
      f.a = (f.a + 30) % 36000;
      break;
    }
    case "drifter": {
      if (f.t % 40 === 1) f.a = (f.a + Math.floor(rand() * 9000) - 4500 + 36000) % 36000;
      const [dx, dy] = direction(f.a);
      const pace = speed(s, 14, 1, 22);
      f.vx = rnd(dx * pace);
      f.vy = rnd(dy * pace);
      break;
    }
    case "chaser":
    case "invader":
    case "splitter": {
      if (!target) break;
      // A chaser gets going: slow at first, then at full pace.
      const most = f.kind === "invader" ? speed(s, 30, 2, 44) : f.kind === "chaser" ? speed(s, 24, 2, 40) : speed(s, 20, 1, 30);
      const pace = Math.min(most, 6 + Math.floor(f.t / 4));
      [f.vx, f.vy] = toward(f.x, f.y, target.x, target.y, pace);
      break;
    }
    case "dodger": {
      if (!target) break;
      let [vx, vy] = toward(f.x, f.y, target.x, target.y, speed(s, 26, 2, 38));
      // A shot heading its way: a quick step sideways, away from its line.
      for (const shot of s.shots) {
        if (shot.arena !== f.arena) continue;
        const rx = f.x - shot.x;
        const ry = f.y - shot.y;
        const ahead = rx * shot.vx + ry * shot.vy;
        if (ahead <= 0 || rx * rx + ry * ry > 800 * 800) continue;
        const side = shot.vx * ry - shot.vy * rx >= 0 ? 1 : -1;
        const [px, py] = toward(0, 0, -shot.vy * side, shot.vx * side, 70);
        vx = px;
        vy = py;
        break;
      }
      f.vx = vx;
      f.vy = vy;
      break;
    }
    case "spinner": {
      if (!target) break;
      // Wheels in: towards the ship, with a turn that comes round and round.
      f.a = (f.a + 900) % 36000;
      const [wx, wy] = direction(f.a);
      const [tx, ty] = toward(f.x, f.y, target.x, target.y, speed(s, 34, 2, 48));
      f.vx = tx + rnd(wx * 22);
      f.vy = ty + rnd(wy * 22);
      break;
    }
    case "well":
    case "mine":
      f.vx = 0;
      f.vy = 0;
      // A mine fades after twenty seconds, unshot.
      if (f.kind === "mine" && f.t > RATE * 20) f.hp = 0;
      break;
    case "snake": {
      if (!target) break;
      // Weaves: towards the ship, swinging from side to side.
      const pace = speed(s, 30, 2, 44);
      // Turns towards the ship a little each tick (a snake can't turn on the spot), weaving.
      const want = bearing(f.x, f.y, target.x, target.y);
      const weave = (f.t % 60 < 30 ? 1 : -1) * 2400;
      f.a = turnTowards(f.a, (want + weave + 36000) % 36000, 260);
      const [dx, dy] = direction(f.a);
      f.vx = rnd(dx * pace);
      f.vy = rnd(dy * pace);
      break;
    }
    case "layer": {
      // Drifts in a straight line, bouncing off the walls, and leaves a mine every so often.
      if (f.t === 1) f.a = Math.floor(rand() * 36000);
      const [dx, dy] = direction(f.a);
      const pace = speed(s, 12, 1, 18);
      f.vx = rnd(dx * pace);
      f.vy = rnd(dy * pace);
      f.next = (f.next ?? 60) - 1;
      if (f.next <= 0) {
        f.next = Math.max(50, 110 - rank(s) * 5);
        add(s, "mine", f.x, f.y, f.arena);
      }
      break;
    }
    case "guard": {
      if (!target) break;
      // Turns slowly to face you, shield first, and comes on.
      f.a = turnTowards(f.a, bearing(f.x, f.y, target.x, target.y), 140);
      const [dx, dy] = direction(f.a);
      const pace = speed(s, 18, 1, 26);
      f.vx = rnd(dx * pace);
      f.vy = rnd(dy * pace);
      break;
    }
    case "boss": {
      if (f.boss === "hydra") {
        // Heads for the nearest ship, quicker the more it has broken; the whole one fires a fan at it, the halves a shot.
        if (!target) break;
        const gen = f.gen ?? 0;
        const [vx, vy] = toward(f.x, f.y, target.x, target.y, speed(s, [7, 13, 21][gen]!, 1, [10, 18, 28][gen]!));
        f.vx = vx;
        f.vy = vy;
        const every = gen === 0 ? 90 : 140;
        if (gen < 2 && f.t % every === every - 1) {
          const aim = bearing(f.x, f.y, target.x, target.y);
          for (const off of gen === 0 ? [-1600, -800, 0, 800, 1600] : [0]) {
            const [bx, by] = direction((aim + off + 36000) % 36000);
            add(s, "bolt", f.x + rnd(bx * (f.r + 80)), f.y + rnd(by * (f.r + 80)), f.arena);
            const bolt = s.foes[s.foes.length - 1];
            if (bolt?.kind === "bolt") {
              const pace = speed(s, 28, 1, 36);
              bolt.vx = rnd(bx * pace);
              bolt.vy = rnd(by * pace);
            }
          }
          say(s, "volley", f.x, f.y, {}, f.arena);
        }
        break;
      }
      if (f.boss === "lance") {
        // Keeps to the middle. Aims its beam at the nearest ship (shown, harmless), sweeps it round,
        // the other way each time, then rests, with a ring of bolts and chasers called in.
        const [vx, vy] = toward(f.x, f.y, W / 2, H / 2, speed(s, 6, 0, 6));
        f.vx = vx;
        f.vy = vy;
        const at = f.t % (LANCE_AIM + LANCE_SWEEP + LANCE_REST);
        if (at === 0) {
          if (target) f.a = bearing(f.x, f.y, target.x, target.y);
          f.next = -(f.next ?? 1);
          say(s, "beam-aim", f.x, f.y, {}, f.arena);
        } else if (at === LANCE_AIM) say(s, "beam", f.x, f.y, {}, f.arena);
        else if (at > LANCE_AIM && at < LANCE_AIM + LANCE_SWEEP) f.a = (f.a + (f.next ?? 1) * rnd((LANCE_TURN * Math.min(130, s.rules.pace)) / 100) + 36000) % 36000;
        else if (at === LANCE_AIM + LANCE_SWEEP) {
          for (let i = 0; i < 8; i++) {
            const [bx, by] = direction((i * 4500 + f.t * 11) % 36000);
            add(s, "bolt", f.x + rnd(bx * (f.r + 80)), f.y + rnd(by * (f.r + 80)), f.arena);
            const bolt = s.foes[s.foes.length - 1];
            if (bolt?.kind === "bolt") {
              bolt.vx = rnd(bx * 24);
              bolt.vy = rnd(by * 24);
            }
          }
          for (let i = 0; i < 2 + Math.min(4, rank(s) / SHAPESTORM_BOSS_EVERY); i++) {
            const [dx, dy] = direction(Math.floor(rand() * 36000));
            add(s, "chaser", f.x + rnd(dx * 2200), f.y + rnd(dy * 2200), f.arena);
          }
          say(s, "volley", f.x, f.y, {}, f.arena);
        }
        break;
      }
      // Circles the middle of the arena slowly; its shell closed, then open; a ring of bolts now and
      // then, and drifters called in.
      const round = (f.t * 30) % 36000;
      const [cx, cy] = direction(round);
      const [vx, vy] = toward(f.x, f.y, W / 2 + rnd(cx * 1200), H / 2 + rnd(cy * 1200), speed(s, 10, 0, 10));
      f.vx = vx;
      f.vy = vy;
      if (f.t % 75 === 0) {
        const count = 10 + Math.min(8, Math.floor(rank(s) / SHAPESTORM_BOSS_EVERY) * 2);
        const turn = (f.t * 37) % 3600;
        for (let i = 0; i < count; i++) {
          const angle = (turn + Math.floor((36000 * i) / count)) % 36000;
          const [bx, by] = direction(angle);
          add(s, "bolt", f.x + rnd(bx * (f.r + 80)), f.y + rnd(by * (f.r + 80)), f.arena);
          const bolt = s.foes[s.foes.length - 1];
          if (bolt?.kind === "bolt") {
            const pace = speed(s, 26, 1, 34);
            bolt.vx = rnd(bx * pace);
            bolt.vy = rnd(by * pace);
          }
        }
        say(s, "volley", f.x, f.y, {}, f.arena);
      }
      if (f.t % 300 === 150) for (let i = 0; i < 3; i++) {
        const [dx, dy] = direction(Math.floor(rand() * 36000));
        add(s, "drifter", f.x + rnd(dx * 1500), f.y + rnd(dy * 1500), f.arena);
      }
      break;
    }
    case "bolt":
      // Straight on, until it reaches a wall or has flown four seconds.
      if (f.t > RATE * 4) f.hp = 0;
      break;
  }
  f.x += f.vx;
  f.y += f.vy;
  if (f.kind === "bolt" && (f.x < f.r || f.x > W - f.r || f.y < f.r || f.y > H - f.r)) f.hp = 0;
  if (f.tail) {
    // Each piece of the tail follows the one ahead of it, a gap apart.
    let [px, py] = [f.x, f.y];
    for (let i = 0; i < f.tail.length; i += 2) {
      const dx = px - f.tail[i]!;
      const dy = py - f.tail[i + 1]!;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > SNAKE_GAP) {
        f.tail[i] = f.tail[i]! + rnd((dx * (d - SNAKE_GAP)) / d);
        f.tail[i + 1] = f.tail[i + 1]! + rnd((dy * (d - SNAKE_GAP)) / d);
      }
      px = f.tail[i]!;
      py = f.tail[i + 1]!;
    }
  }
  if (f.x < f.r || f.x > W - f.r) {
    f.x = clamp(f.x, f.r, W - f.r);
    if (f.kind === "drifter") f.a = (54000 - f.a) % 36000;
  }
  if (f.y < f.r || f.y > H - f.r) {
    f.y = clamp(f.y, f.r, H - f.r);
    if (f.kind === "drifter") f.a = (36000 - f.a) % 36000;
  }
}

/** A well pulls everything near it in, and swallows the shapes that reach it. */
function pull(s: ShapestormState, well: Foe) {
  if (well.warp > 0 || well.hp <= 0) return;
  const reach = SHAPESTORM_WELL_REACH;
  const tug = (x: number, y: number, most: number): [number, number] => {
    const dx = well.x - x;
    const dy = well.y - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d >= reach || d === 0) return [0, 0];
    const strength = rnd((most * (reach - d)) / reach);
    return [rnd((dx * strength) / d), rnd((dy * strength) / d)];
  };
  for (const [seat, p] of s.pilots.entries()) {
    if (!flying(p) || arenaOf(s, seat) !== well.arena) continue;
    const [px, py] = tug(p.x, p.y, 16);
    p.x = clamp(p.x + px, SHIP_R, W - SHIP_R);
    p.y = clamp(p.y + py, SHIP_R, H - SHIP_R);
  }
  for (const f of s.foes) {
    if (f === well || f.kind === "well" || f.kind === "boss" || f.kind === "bolt" || f.hp <= 0 || f.warp > 0 || f.arena !== well.arena) continue;
    const [fx, fy] = tug(f.x, f.y, 24);
    f.x += fx;
    f.y += fy;
    if (touching(f.x, f.y, 1, well.x, well.y, well.r)) {
      // Swallowed: the well grows, and gets tougher.
      f.hp = 0;
      well.a++;
      well.hp += 2;
      well.max = Math.max(well.max, well.hp);
      well.r = Math.min(520, well.r + 14);
      say(s, "swallow", well.x, well.y, {}, well.arena);
    }
  }
  for (const shard of s.shards) {
    if (shard.arena !== well.arena) continue;
    const [sx, sy] = tug(shard.x, shard.y, 20);
    shard.x += sx;
    shard.y += sy;
  }
  if (well.a >= WELL_BURST) {
    // Too much: it bursts, and what it swallowed comes out spinning.
    well.hp = 0;
    say(s, "burst", well.x, well.y, { tone: "red" }, well.arena);
    for (let i = 0; i < 8; i++) {
      const [dx, dy] = direction(i * 4500);
      add(s, "spinner", well.x + rnd(dx * 300), well.y + rnd(dy * 300), well.arena);
      const spun = s.foes[s.foes.length - 1];
      if (spun?.kind === "spinner") spun.a = i * 4500;
    }
  }
}

function loseShip(s: ShapestormState, seat: number) {
  const p = s.pilots[seat]!;
  p.lives--;
  if (together(s)) s.teamMult = Math.max(1, Math.floor(s.teamMult / 2));
  else p.mult = Math.max(1, Math.floor(p.mult / 2));
  const arena = arenaOf(s, seat);
  say(s, "down", p.x, p.y, { seat, tone: TONES[seat % TONES.length]! }, arena);
  // Everything near where it went down goes with it, so the next ship isn't straight back into it.
  for (const f of s.foes) if (f.hp > 0 && f.arena === arena && f.kind !== "boss" && f.kind !== "gate" && (f.x - p.x) * (f.x - p.x) + (f.y - p.y) * (f.y - p.y) < 2200 * 2200) f.hp = 0;
  if (p.lives <= 0) {
    p.out = true;
    p.outAt = s.tick;
    say(s, "out", p.x, p.y, { seat }, arena);
  } else p.down = DOWN_TICKS;
}

function step(s: ShapestormState, inputs: readonly (ShapestormInput | null | undefined)[]) {
  if (s.phase === "over") return;
  s.events = [];
  s.tick++;
  const level = 1 + Math.floor(s.tick / (RATE * SHAPESTORM_LEVEL_SECONDS));
  if (level > s.level) {
    s.level = level;
    s.banner = { text: `Level ${level}`, until: s.tick + RATE * 2 };
    say(s, "level", W / 2, H / 2, { amount: level });
    // Every fifth level, a boss in every arena someone's flying in: tougher each time, and for a crew.
    if (level % SHAPESTORM_BOSS_EVERY === 0 && !s.rules.pacifism)
      for (let arena = 0; arena < arenas(s); arena++) {
        // Everyone still in it counts, a ship lost a moment ago included.
        const crew = s.pilots.filter((p, seat) => !p.out && arenaOf(s, seat) === arena).length;
        if (!crew) continue;
        add(s, "boss", W / 2, 900, arena);
        const boss = s.foes[s.foes.length - 1]!;
        const style = SHAPESTORM_BOSSES[(level / SHAPESTORM_BOSS_EVERY - 1) % SHAPESTORM_BOSSES.length]!;
        boss.boss = style;
        // The Hydra's pieces add up (it's always open), and the Lance is always open too: their own hit points.
        const hp = (100 + 50 * (level / SHAPESTORM_BOSS_EVERY - 1)) * (1 + 0.5 * (crew - 1));
        boss.hp = boss.max = rnd(style === "hydra" ? hp * 0.6 : style === "lance" ? hp * 1.6 : hp);
        if (style === "hydra") boss.gen = 0;
        if (style === "lance") {
          boss.next = 1;
          // Its beam's turn counted from when it's arrived.
          boss.t = -boss.warp;
        }
        s.banner = { text: style === "hydra" ? "Boss: the Hydra!" : style === "lance" ? "Boss: the Lance!" : "Boss!", until: s.tick + RATE * 2 };
        say(s, "boss", W / 2, 900, { text: style }, arena);
      }
  }
  if (s.banner && s.tick > s.banner.until) s.banner = null;

  // The ships: back from being lost, moved, firing, bombing.
  s.pilots.forEach((p, seat) => {
    if (p.out) return;
    const input = safeInput(inputs[seat] ?? IDLE);
    if (p.ghost > 0) p.ghost--;
    if (p.down > 0) {
      p.down--;
      if (p.down === 0) {
        [p.x, p.y] = startAt(seat, s.seats, s.rules.overflow);
        p.ghost = GHOST_TICKS;
        say(s, "back", p.x, p.y, { seat }, arenaOf(s, seat));
      }
      p.bombHeld = input.bomb;
      return;
    }
    const arena = arenaOf(s, seat);
    // A ship chosen at the start, in place of the rules' (its spare bomb with it, or without).
    if (input.ship && input.ship !== p.ship && s.tick <= SHAPESTORM_SHIP_PICK_TICKS) {
      if (!s.rules.pacifism) p.bombs = clamp(p.bombs - SHAPESTORM_SHIPS[p.ship].bombs + SHAPESTORM_SHIPS[input.ship].bombs, 0, MAX_BOMBS);
      p.ship = input.ship;
      say(s, "ship", p.x, p.y, { seat, text: SHAPESTORM_SHIPS[p.ship].name }, arena);
    }
    const ship = shipOf(s, seat);
    // Full stick is the ship's own speed.
    const mx = ship.speed === SHAPESTORM_SPEED ? input.dx : rnd((input.dx * ship.speed) / SHAPESTORM_SPEED);
    const my = ship.speed === SHAPESTORM_SPEED ? input.dy : rnd((input.dy * ship.speed) / SHAPESTORM_SPEED);
    const was = [p.x, p.y];
    p.x = clamp(p.x + mx, SHIP_R, W - SHIP_R);
    p.y = clamp(p.y + my, SHIP_R, H - SHIP_R);
    p.vx = p.x - was[0]!;
    p.vy = p.y - was[1]!;
    if (input.aim >= 0 && !s.rules.pacifism) p.facing = input.aim;
    // No guns: the ship points the way it flies.
    else if (s.rules.pacifism && (input.dx || input.dy)) p.facing = bearing(0, 0, input.dx, input.dy);
    if (p.cool > 0) p.cool--;
    if (input.aim >= 0 && p.cool === 0 && !s.rules.pacifism) {
      const boost = p.boost && p.boost.until > s.tick ? p.boost.kind : null;
      p.cool = boost === "rapid" ? Math.max(2, ship.fire - 3) : ship.fire;
      // More guns with the score: two side by side at 15,000, a spread of three at 60,000; and the spread power-up adds two wide.
      const guns = p.score >= 60_000 ? 3 : p.score >= 15_000 ? 2 : 1;
      const angles = [...(guns === 3 ? [input.aim - 500, input.aim, input.aim + 500] : [input.aim]), ...(boost === "spread" ? [input.aim - 1400, input.aim + 1400] : [])];
      for (const angle of angles) {
        const [dx, dy] = direction(((angle % 36000) + 36000) % 36000);
        const vx = rnd(dx * ship.shot);
        const vy = rnd(dy * ship.shot);
        const extra = { ...(boost === "bounce" ? { bounce: true } : {}), ...(ship.power > 1 ? { power: ship.power } : {}) };
        if (guns === 2) {
          const ox = rnd(-dy * 70);
          const oy = rnd(dx * 70);
          s.shots.push({ id: s.nextId++, seat, arena, x: p.x + ox, y: p.y + oy, vx, vy, life: ship.life, ...extra });
          s.shots.push({ id: s.nextId++, seat, arena, x: p.x - ox, y: p.y - oy, vx, vy, life: ship.life, ...extra });
        } else s.shots.push({ id: s.nextId++, seat, arena, x: p.x, y: p.y, vx, vy, life: ship.life, ...extra });
      }
      say(s, "shoot", p.x, p.y, { seat }, arena);
    }
    if (input.bomb && !p.bombHeld && p.bombs > 0) {
      // Everything in the arena goes, for no points; a moment's safety after.
      p.bombs--;
      p.ghost = Math.max(p.ghost, 60);
      // A boss only takes a knock from it.
      for (const f of s.foes)
        if (f.hp > 0 && f.arena === arena) {
          if (f.kind === "boss") f.hp = Math.max(1, f.hp - 12);
          else if (f.kind !== "gate") f.hp = 0;
        }
      say(s, "bomb", p.x, p.y, { seat }, arena);
    }
    p.bombHeld = input.bomb;
  });

  // The shots fly, and hit the first shape they reach.
  for (const shot of s.shots) {
    shot.x += shot.vx;
    shot.y += shot.vy;
    shot.life--;
    if (shot.x < 0 || shot.x > W || shot.y < 0 || shot.y > H) {
      // A bouncing shot turns back off the wall, once, with a little more life.
      if (shot.bounce) {
        if (shot.x < 0 || shot.x > W) shot.vx = -shot.vx;
        if (shot.y < 0 || shot.y > H) shot.vy = -shot.vy;
        shot.x = clamp(shot.x, 0, W);
        shot.y = clamp(shot.y, 0, H);
        delete shot.bounce;
        shot.life = Math.max(shot.life, 30);
      } else shot.life = 0;
    }
    if (shot.life <= 0) continue;
    for (const f of s.foes) {
      if (f.hp <= 0 || f.warp > 0 || f.arena !== shot.arena || f.kind === "bolt") continue;
      // A snake's tail soaks up shots.
      if (f.tail) {
        let soaked = false;
        for (let i = 0; i < f.tail.length && !soaked; i += 2) if (touching(shot.x, shot.y, 40, f.tail[i]!, f.tail[i + 1]!, 110)) soaked = true;
        if (soaked) {
          shot.life = 0;
          say(s, "clang", shot.x, shot.y, { tone: FOES[f.kind].tone }, f.arena);
          break;
        }
      }
      if (!touching(shot.x, shot.y, 40, f.x, f.y, f.r)) continue;
      shot.life = 0;
      // A guard's shield stops a shot from the front; a boss's closed shell, any.
      const shielded = (f.kind === "guard" && Math.abs(((bearing(f.x, f.y, shot.x - shot.vx * 3, shot.y - shot.vy * 3) - f.a + 54000) % 36000) - 18000) <= GUARD_SHIELD) || (f.kind === "boss" && closedShell(f));
      if (shielded) {
        say(s, "clang", shot.x, shot.y, { tone: FOES[f.kind].tone }, f.arena);
        break;
      }
      f.hp -= shot.power ?? 1;
      if (f.hp <= 0) kill(s, f, shot.seat);
      else say(s, "hit", f.x, f.y, { tone: FOES[f.kind].tone }, f.arena);
      break;
    }
  }
  s.shots = s.shots.filter((shot) => shot.life > 0);

  // The shapes: in, moving, pulling.
  for (let arena = 0; arena < arenas(s); arena++) if (--s.spawnCool[arena]! <= 0 && s.pilots.some((p, seat) => flying(p) && arenaOf(s, seat) === arena)) spawnWave(s, arena);
  for (const f of s.foes) if (f.hp > 0) moveFoe(s, f);
  for (const f of s.foes) if (f.kind === "well" && f.hp > 0) pull(s, f);
  s.foes = s.foes.filter((f) => f.hp > 0);

  // Ships against shapes.
  s.pilots.forEach((p, seat) => {
    if (!flying(p)) return;
    const arena = arenaOf(s, seat);
    // With the shield power-up, shapes break against the ship (all but a boss, and a snake's tail), for their points.
    if (p.boost?.kind === "shield" && p.boost.until > s.tick) {
      for (const f of s.foes) if (f.hp > 0 && f.warp === 0 && f.arena === arena && f.kind !== "boss" && f.kind !== "gate" && touching(p.x, p.y, SHIP_R + 60, f.x, f.y, f.r)) kill(s, f, f.kind === "bolt" ? null : seat);
      return;
    }
    // Pacifism: through a gate's beam sets it off; its posts are as deadly as any shape.
    if (s.rules.pacifism)
      for (const f of s.foes)
        if (f.kind === "gate" && f.hp > 0 && f.warp === 0 && f.arena === arena && offBeam(f, p.x, p.y) < GATE_BEAM) blowGate(s, f, seat);
    if (p.ghost > 0) return;
    const hull0 = SHIP_R - 40 + shipOf(s, seat).hull;
    const lanced = s.foes.some((f) => f.boss === "lance" && f.hp > 0 && f.warp === 0 && f.arena === arena && lancePhase(f) === "sweep" && offLance(f, p.x, p.y) < BEAM_WIDE + hull0);
    if (lanced) return loseShip(s, seat);
    const onPost = s.foes.some((f) => {
      if (f.kind !== "gate" || f.hp <= 0 || f.warp > 0 || f.arena !== arena) return false;
      const [ax, ay, bx, by] = posts(f);
      const hull = SHIP_R - 40 + shipOf(s, seat).hull;
      return touching(p.x, p.y, hull, ax, ay, GATE_POST) || touching(p.x, p.y, hull, bx, by, GATE_POST);
    });
    const hull = SHIP_R - 40 + shipOf(s, seat).hull;
    const hit = onPost || s.foes.some((f) => f.hp > 0 && f.warp === 0 && f.arena === arena && f.kind !== "gate" && (touching(p.x, p.y, hull, f.x, f.y, rnd(f.r * 0.8)) || (!!f.tail && f.tail.some((_, i) => i % 2 === 0 && touching(p.x, p.y, hull, f.tail![i]!, f.tail![i + 1]!, 100)))));
    if (hit) loseShip(s, seat);
  });
  s.foes = s.foes.filter((f) => f.hp > 0);

  // Shards: drifting to a stop, drawn to a ship close by, gone if nobody comes.
  for (const shard of s.shards) {
    shard.x = clamp(shard.x + shard.vx, 100, W - 100);
    shard.y = clamp(shard.y + shard.vy, 100, H - 100);
    shard.vx = cut((shard.vx * 9) / 10);
    shard.vy = cut((shard.vy * 9) / 10);
    shard.life--;
    let near: { p: Pilot; seat: number; d: number } | null = null;
    s.pilots.forEach((p, seat) => {
      if (!flying(p) || arenaOf(s, seat) !== shard.arena) return;
      const d = Math.sqrt((p.x - shard.x) * (p.x - shard.x) + (p.y - shard.y) * (p.y - shard.y));
      // How far a ship draws a shard counts, not just how near it is: the nearest that reaches it gets it.
      if (d < shipOf(s, seat).magnet && (!near || d < near.d)) near = { p, seat, d };
    });
    const got = near as { p: Pilot; seat: number; d: number } | null;
    if (!got) continue;
    if (got.d < SHARD_PICKUP + (shipOf(s, got.seat).magnet > SHARD_MAGNET ? 120 : 0)) {
      shard.life = 0;
      got.p.shards++;
      if (together(s)) {
        if (s.teamMult < MAX_MULT) s.teamMult++;
      } else if (got.p.mult < MAX_MULT) got.p.mult++;
      say(s, "shard", shard.x, shard.y, { seat: got.seat, amount: multOf(s, got.p) }, shard.arena);
    } else {
      const [mx, my] = toward(shard.x, shard.y, got.p.x, got.p.y, 40);
      shard.x += mx;
      shard.y += my;
    }
  }
  s.shards = s.shards.filter((shard) => shard.life > 0);

  // Power-ups: now and then one drifts into an arena someone's flying in; fly over it to take it.
  if (!s.rules.pacifism && --s.powerCool <= 0) {
    const rand = nextRandom(s);
    s.powerCool = RATE * (22 + Math.floor(rand() * 18));
    for (let arena = 0; arena < arenas(s); arena++) {
      if (!s.pilots.some((p, seat) => flying(p) && arenaOf(s, seat) === arena)) continue;
      const [x, y] = clearSpot(s, rand, 1400, arena);
      s.powers.push({ id: s.nextId++, arena, kind: SHAPESTORM_POWERS[Math.floor(rand() * SHAPESTORM_POWERS.length)]!, x, y, life: POWER_LIES });
      say(s, "power-in", x, y, {}, arena);
    }
  }
  for (const pw of s.powers) {
    pw.life--;
    s.pilots.forEach((p, seat) => {
      if (pw.life <= 0 || !flying(p) || arenaOf(s, seat) !== pw.arena || !touching(p.x, p.y, SHIP_R, pw.x, pw.y, 220)) return;
      pw.life = 0;
      p.boost = { kind: pw.kind, until: s.tick + (pw.kind === "shield" ? SHIELD_TICKS : POWER_TICKS) };
      say(s, "power", pw.x, pw.y, { seat, text: { rapid: "Rapid fire!", spread: "Wide spread!", bounce: "Bouncing shots!", shield: "Shield!" }[pw.kind] }, pw.arena);
    });
  }
  s.powers = s.powers.filter((pw) => pw.life > 0);
  s.pilots.forEach((p, seat) => {
    if (p.boost && p.boost.until <= s.tick) {
      p.boost = null;
      say(s, "power-out", p.x, p.y, { seat }, arenaOf(s, seat));
    }
  });

  // Extras, with the score.
  if (s.rules.extras)
    s.pilots.forEach((p, seat) => {
      if (p.out) return;
      while (p.score >= p.nextLife) {
        p.nextLife = rnd(p.nextLife * 2.5);
        if (p.lives < MAX_LIVES) {
          p.lives++;
          say(s, "extend", p.x, p.y, { seat, text: "Extra ship!" }, arenaOf(s, seat));
        }
      }
      while (p.score >= p.nextBomb) {
        p.nextBomb *= 3;
        if (p.bombs < MAX_BOMBS) {
          p.bombs++;
          say(s, "bomb-up", p.x, p.y, { seat, text: "+1 bomb" }, arenaOf(s, seat));
        }
      }
    });

  // Wrecks: a crewmate staying beside one brings its pilot back, with a ship, after a moment.
  if (together(s))
    s.pilots.forEach((p, seat) => {
      if (!p.out) return;
      const helped = s.pilots.some((o) => o !== p && flying(o) && touching(o.x, o.y, 0, p.x, p.y, SHAPESTORM_RESCUE_REACH));
      p.rescue = helped ? p.rescue + 1 : Math.max(0, p.rescue - 2);
      if (p.rescue >= SHAPESTORM_RESCUE_TICKS) {
        p.out = false;
        p.rescue = 0;
        p.lives = 1;
        p.ghost = GHOST_TICKS;
        say(s, "rescued", p.x, p.y, { seat, tone: TONES[seat % TONES.length]!, text: "Back in!" });
      }
    });

  // Overflow among two or more: the last one flying has won, and it's over.
  const standing = s.pilots.filter((p) => !p.out).length;
  if (standing === 0 || (s.rules.overflow && s.seats > 1 && standing === 1)) {
    s.phase = "over";
    if (standing === 1) {
      const seat = s.pilots.findIndex((p) => !p.out);
      say(s, "won", W / 2, H / 2, { seat, text: "Last one flying!" }, arenaOf(s, seat));
    }
    say(s, "over", W / 2, H / 2);
  }
}

function view(s: ShapestormState): ArcadeView {
  const things: ArcadeThing[] = [];
  for (const shard of s.shards) things.push({ id: shard.id, kind: "shard", x: shard.x + arenaX(shard.arena), y: shard.y, r: 70, tone: "gold", ...(shard.life < 60 ? { ghost: true } : {}) });
  for (const f of s.foes)
    things.push({
      id: f.id,
      kind: `foe:${f.kind}`,
      x: f.x + arenaX(f.arena),
      y: f.y,
      r: f.r,
      tone: FOES[f.kind].tone,
      angle: f.kind === "spinner" || f.kind === "drifter" || f.kind === "guard" || f.kind === "snake" || f.kind === "layer" || f.kind === "gate" ? f.a : (f.kind === "invader" || f.kind === "bolt") && (f.vx || f.vy) ? headingOf(f.vx, f.vy) : (f.t * 150) % 36000,
      // A boss's shell, open or closed; its health.
      ...(f.kind === "boss" ? { mark: f.boss === "hydra" ? "hydra" : f.boss === "lance" ? "lance" : closedShell(f) ? "closed" : "open", health: Math.max(0, rnd((f.hp * 1000) / Math.max(1, f.max))), ...(f.gen ? { level: f.gen } : {}) } : {}),
      ...(f.warp > 0 ? { ghost: true } : {}),
      ...(f.kind === "gate" ? { range: SHAPESTORM_GATE_HALF } : {}),
      ...(f.kind === "well" ? { range: SHAPESTORM_WELL_REACH, health: Math.max(0, rnd((f.hp * 1000) / Math.max(1, f.max))) } : {}),
    });
  // The Lance's beam: aimed (a warning), sweeping (deadly), or nothing while it rests.
  for (const f of s.foes)
    if (f.boss === "lance" && f.warp === 0 && lancePhase(f) !== "rest")
      things.push({ id: 2_000_000 + f.id, kind: "beam", x: f.x + arenaX(f.arena), y: f.y, r: BEAM_WIDE, range: SHAPESTORM_BEAM_REACH, angle: f.a, tone: "red", mark: lancePhase(f) === "sweep" ? "fire" : "aim" });
  // A snake's tail, piece by piece, its own things after the head.
  for (const f of s.foes) if (f.tail) for (let i = 0; i < f.tail.length; i += 2) things.push({ id: 1_000_000 + f.id * 32 + i / 2, kind: "foe:snake-tail", x: f.tail[i]! + arenaX(f.arena), y: f.tail[i + 1]!, r: rnd(110 - i * 3), tone: FOES.snake.tone, ...(f.warp > 0 ? { ghost: true } : {}) });
  for (const pw of s.powers) things.push({ id: pw.id, kind: "power", x: pw.x + arenaX(pw.arena), y: pw.y, r: 200, mark: pw.kind, tone: pw.kind === "shield" ? "white" : pw.kind === "rapid" ? "red" : pw.kind === "spread" ? "green" : "blue", ...(pw.life < 120 ? { ghost: true } : {}) });
  for (const shot of s.shots) things.push({ id: shot.id, kind: "shot", x: shot.x + arenaX(shot.arena), y: shot.y, r: shot.power ? 60 : 40, tone: TONES[shot.seat % TONES.length]!, seat: shot.seat, angle: headingOf(shot.vx, shot.vy) });
  s.pilots.forEach((p, seat) => {
    // A pilot out of ships, flying together: the wreck, and how far a rescue has got.
    if (p.out && together(s) && s.phase !== "over") things.push({ id: -101 - seat, kind: "wreck", x: p.x, y: p.y, r: SHAPESTORM_RESCUE_REACH, tone: TONES[seat % TONES.length]!, seat, health: Math.round((p.rescue * 1000) / SHAPESTORM_RESCUE_TICKS) });
    if (!flying(p)) return;
    const boost = p.boost && p.boost.until > s.tick ? p.boost : null;
    const ship = p.ship;
    things.push({ id: -1 - seat, kind: "ship", label: ship, x: p.x + arenaX(arenaOf(s, seat)), y: p.y, ...(boost ? { mark: boost.kind, level: Math.ceil((boost.until - s.tick) / RATE) } : {}), r: SHIP_R + SHAPESTORM_SHIPS[ship].hull, core: SHIP_R - 40 + SHAPESTORM_SHIPS[ship].hull, tone: TONES[seat % TONES.length]!, seat, angle: p.facing, ...(p.ghost > 0 ? { ghost: true } : {}) });
  });
  const score = crewScore(s);
  return {
    game: "shapestorm",
    tick: s.tick,
    rate: RATE,
    seats: s.seats,
    // Overflow lays the arenas side by side, a gap between.
    field: { width: arenaX(arenas(s) - 1) + W, height: H },
    things,
    pilots: s.pilots.map((p, seat) => ({
      seat,
      playing: !p.out,
      score: p.score,
      lives: p.lives,
      stats: [
        { key: "mult", label: "×", value: multOf(s, p), max: MAX_MULT },
        { key: "bombs", label: "Bombs", value: p.bombs, max: MAX_BOMBS },
      ],
    })),
    score,
    stage: `Level ${s.level}`,
    ...(s.banner ? { banner: s.banner.text } : {}),
    events: s.events,
    over: s.phase === "over",
  };
}

/** A heading for drawing a shot, to the nearest whole degree's worth: nothing in the game depends on it. */
function headingOf(vx: number, vy: number): number {
  const a = rnd((Math.atan2(vy, vx) * 18000) / Math.PI);
  return (a + 36000) % 36000;
}

// ---- The computer pilot --------------------------------------------------------------------------

function bot(s: ShapestormState, seat: number, style: PlayStyle, rand: () => number = Math.random): ShapestormInput {
  const p = s.pilots[seat];
  if (!p || !flying(p)) return IDLE;
  const skill = style.skill ?? 0.6;
  const sloppy = style.sloppy ?? 0.1;
  // Away from every shape close by (the closer, the harder), a little towards the middle, and to shards worth fetching.
  let mx = (W / 2 - p.x) * 0.002;
  let my = (H / 2 - p.y) * 0.002;
  let target: Foe | null = null;
  let targetD = Infinity;
  let danger = Infinity;
  const arena = arenaOf(s, seat);
  for (const f of s.foes) {
    if (f.arena !== arena || f.kind === "gate") continue;
    const dx = p.x - f.x;
    const dy = p.y - f.y;
    const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    // Bolts can't be shot; a closed boss only soaks shots up (aimed at only when there's nothing else).
    const shootable = f.kind !== "bolt" && !closedShell(f);
    if (f.warp === 0 && shootable && d < targetD) {
      targetD = d;
      target = f;
    }
    if (f.warp === 0 && f.kind === "boss" && !target) target = f;
    // A snake's tail is to be kept away from too.
    if (f.tail)
      for (let i = 0; i < f.tail.length; i += 2) {
        const tx = p.x - f.tail[i]!;
        const ty = p.y - f.tail[i + 1]!;
        const td = Math.max(1, Math.sqrt(tx * tx + ty * ty));
        if (td < 700) {
          mx += (tx / td) * ((700 - td) / 700) * 1.5;
          my += (ty / td) * ((700 - td) / 700) * 1.5;
        }
      }
    if (f.kind === "well" && d < SHAPESTORM_WELL_REACH) {
      mx += (dx / d) * 1.5;
      my += (dy / d) * 1.5;
    }
    const near = f.r + 900 + 600 * skill;
    // Without guns, the look ahead below keeps the ship clear; running from everything only herds it into a corner.
    if (d < near && !s.rules.pacifism) {
      const push = ((near - d) / near) * (f.warp > 0 ? 0.5 : 2);
      mx += (dx / d) * push;
      my += (dy / d) * push;
    }
    if (f.warp === 0) danger = Math.min(danger, d - f.r);
    // The Lance's beam is as close as it is.
    if (f.boss === "lance" && f.warp === 0 && lancePhase(f) !== "rest") danger = Math.min(danger, offLance(f, p.x, p.y) - BEAM_WIDE);
  }
  // The shards: worth going for. The best one is the closest, with others round it, about to fade,
  // and nothing waiting beside it; head for it (harder for a better pilot), and the rest pull a little.
  let best: Shard | null = null;
  let bestWorth = 0;
  for (const shard of s.shards) {
    if (shard.arena !== arena) continue;
    const dx = shard.x - p.x;
    const dy = shard.y - p.y;
    const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    if (d < 1600) {
      mx += (dx / d) * 0.3;
      my += (dy / d) * 0.3;
    }
    let guarded = false;
    for (const f of s.foes) if (f.arena === arena && f.warp === 0 && f.kind !== "well" && f.kind !== "gate" && (f.x - shard.x) * (f.x - shard.x) + (f.y - shard.y) * (f.y - shard.y) < (f.r + 500) * (f.r + 500)) guarded = true;
    if (guarded) continue;
    let crowd = 1;
    for (const o of s.shards) if (o !== shard && o.arena === arena && Math.abs(o.x - shard.x) < 600 && Math.abs(o.y - shard.y) < 600) crowd++;
    // Long enough to get there before it fades?
    if (d / SHAPESTORM_SPEED > shard.life + 20) continue;
    const worth = (crowd * (shard.life < 120 ? 1.5 : 1)) / (d + 500);
    if (worth > bestWorth) {
      bestWorth = worth;
      best = shard;
    }
  }
  if (best) {
    const dx = best.x - p.x;
    const dy = best.y - p.y;
    const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    // Greedier the better the pilot, but not with a shape about to land on it.
    const pull = (1 + 1.8 * skill) * (danger < 700 ? 0.4 : 1);
    mx += (dx / d) * pull;
    my += (dy / d) * pull;
    // With a shard to fetch, the middle doesn't matter.
    mx -= (W / 2 - p.x) * 0.002;
    my -= (H / 2 - p.y) * 0.002;
  }
  // A power-up lying about: worth a detour.
  for (const pw of s.powers) {
    if (pw.arena !== arena) continue;
    const dx = pw.x - p.x;
    const dy = pw.y - p.y;
    const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    if (d < 3000 && danger > 500) {
      mx += (dx / d) * (0.8 + skill);
      my += (dy / d) * (0.8 + skill);
    }
  }
  // Pacifism: the gates. Head for the middle of the one that will take most with it, coming at it
  // square on (through, not along, the beam), and keep clear of every post.
  if (s.rules.pacifism) {
    let gate: Foe | null = null;
    let gateWorth = 0;
    for (const g of s.foes) {
      if (g.kind !== "gate" || g.arena !== arena || g.warp > 0) continue;
      let caught = 0;
      for (const f of s.foes) if (f.kind !== "gate" && f.arena === arena && f.warp === 0 && Math.abs(f.x - g.x) < SHAPESTORM_GATE_BLAST && Math.abs(f.y - g.y) < SHAPESTORM_GATE_BLAST) caught++;
      const d = Math.sqrt((g.x - p.x) * (g.x - p.x) + (g.y - p.y) * (g.y - p.y));
      const worth = (1 + caught * (0.5 + skill)) / (d + 800);
      if (worth > gateWorth) {
        gateWorth = worth;
        gate = g;
      }
      const [ax, ay, bx, by] = posts(g);
      for (const [px, py] of [[ax, ay], [bx, by]] as const) {
        const ox = p.x - px;
        const oy = p.y - py;
        const od = Math.max(1, Math.sqrt(ox * ox + oy * oy));
        if (od < 600) {
          mx += (ox / od) * ((600 - od) / 600) * 9;
          my += (oy / od) * ((600 - od) / 600) * 9;
        }
      }
    }
    if (gate) {
      // Aim for a spot a little way out on this side of the beam, square to it; once there, straight through.
      const [ux, uy] = direction(gate.a);
      const side = (p.x - gate.x) * -uy + (p.y - gate.y) * ux;
      const sign = side >= 0 ? 1 : -1;
      const across = Math.abs(side);
      const along = (p.x - gate.x) * ux + (p.y - gate.y) * uy;
      const lined = Math.abs(along) < SHAPESTORM_GATE_HALF - 220 && across < 1000;
      const tx = lined ? gate.x + uy * sign * 500 : gate.x - uy * sign * 800;
      const ty = lined ? gate.y - ux * sign * 500 : gate.y + ux * sign * 800;
      const dx = tx - p.x;
      const dy = ty - p.y;
      const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const keen = 1.5 + 2 * skill;
      mx += (dx / d) * keen;
      my += (dy / d) * keen;
      mx -= (W / 2 - p.x) * 0.002;
      my -= (H / 2 - p.y) * 0.002;
    }
    // With no guns, a wall is a trap: keep off them.
    const wall = 1500;
    if (p.x < wall) mx += ((wall - p.x) / wall) * 4;
    if (p.x > W - wall) mx -= ((p.x - (W - wall)) / wall) * 4;
    if (p.y < wall) my += ((wall - p.y) / wall) * 4;
    if (p.y > H - wall) my -= ((p.y - (H - wall)) / wall) * 4;
  }
  // Not on top of a crewmate: spread out and cover more of the arena.
  for (const [other, o] of s.pilots.entries()) {
    if (o === p || !flying(o) || arenaOf(s, other) !== arena) continue;
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    if (d < 1500) {
      mx += (dx / d) * ((1500 - d) / 1500) * 0.8;
      my += (dy / d) * ((1500 - d) / 1500) * 0.8;
    }
  }
  // A crewmate's wreck: go and stand beside it.
  if (together(s))
    for (const o of s.pilots) {
      if (o === p || !o.out) continue;
      const dx = o.x - p.x;
      const dy = o.y - p.y;
      const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      if (d > SHAPESTORM_RESCUE_REACH / 2) {
        mx += (dx / d) * 1.2;
        my += (dy / d) * 1.2;
      }
    }
  if (rand() < sloppy) {
    mx += rand() * 2 - 1;
    my += rand() * 2 - 1;
  }
  const ship = shipOf(s, seat);
  const len = Math.sqrt(mx * mx + my * my);
  // Look ahead: of sixteen ways to fly, how much each runs into over the next half second (shapes
  // where they're heading, gate posts, the walls). The way wanted counts for most; the risk takes off.
  let want = len > 0.05 ? Math.atan2(my, mx) : Math.atan2(p.vy, p.vx);
  let calm = Infinity;
  let wantedRisk = 0;
  {
    let bestScore = -Infinity;
    for (let k = 0; k < 16; k++) {
      const [ux, uy] = direction(k * 2250);
      let risk = 0;
      for (const h of [6, 14, 24, 36]) {
        const sx = clamp(p.x + ux * ship.speed * h, SHIP_R, W - SHIP_R);
        const sy = clamp(p.y + uy * ship.speed * h, SHIP_R, H - SHIP_R);
        for (const f of s.foes) {
          if (f.arena !== arena || f.warp > h) continue;
          if (f.kind === "gate") {
            const [ax, ay, bx, by] = posts(f);
            for (const [px, py] of [[ax, ay], [bx, by]] as const) {
              const clear = Math.sqrt((sx - px) * (sx - px) + (sy - py) * (sy - py)) - GATE_POST - SHIP_R;
              if (clear < 200) risk += (200 - clear) * (200 - clear) * (30 / h);
            }
            continue;
          }
          // The Lance's beam, where it will be: aimed (about to sweep from there) or sweeping round.
          if (f.boss === "lance" && lancePhase(f) !== "rest") {
            const turn = lancePhase(f) === "sweep" ? (f.next ?? 1) * LANCE_TURN * h : 0;
            const off = offLance({ ...f, a: (f.a + turn + 360000) % 36000 }, sx, sy);
            if (off < 450) risk += (450 - off) * (450 - off) * (30 / h) * 1.5;
          }
          const fx = f.x + f.vx * h;
          const fy = f.y + f.vy * h;
          const clear = Math.sqrt((sx - fx) * (sx - fx) + (sy - fy) * (sy - fy)) - f.r - SHIP_R - ship.hull;
          if (clear < 300) risk += (300 - clear) * (300 - clear) * (30 / h);
        }
        const edge = Math.min(sx, sy, W - sx, H - sy);
        if (s.rules.pacifism && edge < 700) risk += (700 - edge) * (700 - edge) * 0.15;
      }
      calm = Math.min(calm, risk);
      const toward = len > 0.05 ? (ux * mx + uy * my) / len : 0;
      if (toward > 0.92) wantedRisk = Math.max(wantedRisk, risk);
      const score = toward * 40_000 * (0.5 + skill) - risk;
      if (len > 0.05 && score > bestScore) {
        bestScore = score;
        want = Math.atan2(uy, ux);
      }
    }
  }
  // Steer rather than snap: from the way it was going, turn at most so far a tick (further when
  // something is about to hit), and ease off the stick through a tight turn, so it flies in curves.
  let dx = 0;
  let dy = 0;
  if (len > 0.05 || calm > 0) {
    const moving = p.vx !== 0 || p.vy !== 0;
    const was = moving ? Math.atan2(p.vy, p.vx) : want;
    let turn = want - was;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    const urgent = danger < 350 + ship.hull;
    const most = ((urgent ? 40 : 9 + 9 * skill) * Math.PI) / 180;
    const heading = was + Math.max(-most, Math.min(most, turn));
    const ease = 0.6 + 0.4 * Math.max(0, Math.cos(turn));
    dx = rnd(Math.cos(heading) * SHAPESTORM_SPEED * ease);
    dy = rnd(Math.sin(heading) * SHAPESTORM_SPEED * ease);
  }
  let aim: number = SHAPESTORM_NO_AIM;
  if (target && !s.rules.pacifism) {
    // Where it will be by the time a shot gets there, more or less.
    const lead = Math.min(20, rnd(targetD / ship.shot));
    const tx = target.x + target.vx * lead;
    const ty = target.y + target.vy * lead;
    const exact = (rnd((Math.atan2(ty - p.y, tx - p.x) * 18000) / Math.PI) + 36000) % 36000;
    // The guns swing round too, quicker for a better pilot, rather than jumping from one shape to the next.
    const swing = Math.round(1800 + 2700 * skill);
    const off = ((exact - p.facing + 54000) % 36000) - 18000;
    aim = (p.facing + Math.max(-swing, Math.min(swing, off)) + 36000) % 36000;
    if (rand() < sloppy) aim = (aim + Math.floor(rand() * 3000) - 1500 + 36000) % 36000;
  }
  // A bomb when there's no way out: every way to fly runs into something, and something is close.
  // A better pilot keeps one back until it's needed and doesn't waste it on a moment's crowding; with
  // bombs to spare (or about to be lost with the ship) it's freer with them. Never in a moment's safety.
  const cornered = calm > (60_000 + 140_000 * skill) * (p.bombs >= 3 ? 0.6 : 1);
  const swamped = danger < 260 + ship.hull && wantedRisk > 40_000;
  const bomb = skill >= 0.3 && p.bombs > 0 && p.ghost === 0 && !p.bombHeld && !p.boost?.kind.startsWith("shield") && (cornered || swamped || (danger < 150 + ship.hull && skill < 0.5));
  return safeInput({ dx, dy, aim, bomb });
}

// ---- The game ------------------------------------------------------------------------------------

/** How long a pilot lasted, for Overflow's order: still flying is longest. */
const lasted = (p: Pilot) => (p.out ? p.outAt : Number.MAX_SAFE_INTEGER);

function summary(s: ShapestormState): ArcadeSummary {
  const scores = s.pilots.map((p) => p.score);
  const score = crewScore(s);
  return {
    game: "shapestorm",
    rules: s.rules.name,
    phase: s.phase === "over" ? "over" : "play",
    over: s.phase === "over",
    seats: s.seats,
    ticks: s.tick,
    score,
    scores,
    scoreLine: s.seats > 1 ? `Level ${s.level} · ${points(score)} (${scores.map((n, seat) => `${who(seat)} ${points(n)}`).join(" · ")})` : `Level ${s.level} · ${points(score)}`,
    // Overflow is won by lasting: whoever's still flying, then whoever went last; a score breaks a tie. Otherwise, by score.
    order: s.rules.overflow
      ? s.pilots.map((p, seat) => ({ p, seat })).sort((a, b) => lasted(b.p) - lasted(a.p) || b.p.score - a.p.score || a.seat - b.seat).map((e) => e.seat)
      : scores.map((n, seat) => ({ n, seat })).sort((a, b) => b.n - a.n || a.seat - b.seat).map((e) => e.seat),
  };
}

function normalize(rules: unknown): ShapestormRules {
  const base = SHAPESTORM_PRESETS[0]!;
  const given = (rules && typeof rules === "object" ? rules : {}) as Partial<ShapestormRules>;
  const preset = SHAPESTORM_PRESETS.find((p) => p.id === given.id) ?? base;
  const number = (value: unknown, fallback: number, low: number, high: number) => (typeof value === "number" && Number.isFinite(value) ? clamp(rnd(value), low, high) : fallback);
  return {
    id: typeof given.id === "string" ? given.id : preset.id,
    name: typeof given.name === "string" && given.name ? given.name : preset.name,
    lives: number(given.lives, preset.lives, 1, MAX_LIVES),
    // No bombs in Pacifism.
    bombs: (typeof given.pacifism === "boolean" ? given.pacifism : preset.pacifism) ? 0 : number(given.bombs, preset.bombs, 0, MAX_BOMBS),
    pace: number(given.pace, preset.pace, 60, 150),
    overflow: typeof given.overflow === "boolean" ? given.overflow : preset.overflow,
    together: typeof given.together === "boolean" ? given.together : preset.together,
    extras: typeof given.extras === "boolean" ? given.extras : preset.extras,
    pacifism: typeof given.pacifism === "boolean" ? given.pacifism : preset.pacifism,
    ...(isBulwarkDay(given.day) ? { day: given.day } : {}),
    // Ships only when one isn't an Arrow, so rules that don't choose stay as they were.
    ...(Array.isArray(given.ships) && given.ships.slice(0, 4).some((id) => isShip(id) && id !== "arrow") ? { ships: given.ships.slice(0, 4).map((id) => (isShip(id) ? id : "arrow")) } : {}),
  };
}

export const shapestorm: ArcadeGame<ShapestormRules, ShapestormState, ShapestormInput> = {
  id: "shapestorm",
  name: "Shapestorm",
  emoji: "💠",
  category: "arcade",
  blurb: "Twin sticks, a neon arena, and shapes from every side",
  tagline: "Move with one stick, aim with the other. Shapes warp in from everywhere; what you bring down leaves a shard, and every shard puts your multiplier up. Alone or with up to four.",
  seats: { min: 1, max: 4, default: 1 },
  teams: false,
  presets: SHAPESTORM_PRESETS,
  fields: [
    { key: "lives", label: "Ships", hint: "How many each pilot starts with", kind: "number", min: 1, max: MAX_LIVES },
    { key: "bombs", label: "Bombs", hint: "How many each pilot starts with. A bomb clears the arena", kind: "number", min: 0, max: MAX_BOMBS },
    { key: "pace", label: "Pace", kind: "choice", options: [[80, "Gentle"], [100, "Normal"], [125, "Frantic"], [150, "Wild"]] },
    { key: "overflow", label: "Overflow", hint: "Versus: an arena each, and every dozen you bring down sends invaders to everyone else. Last one flying wins", kind: "toggle" },
    { key: "together", label: "Fly together", hint: "With a crew: one multiplier for everyone, and a pilot out of ships comes back if a crewmate stays beside the wreck", kind: "toggle" },
    { key: "pacifism", label: "Pacifism", hint: "No guns and no bombs: fly through gates to blow up the shapes round them", kind: "toggle" },
    { key: "extras", label: "Extras", hint: "Extra ships and bombs with the score, each further off than the last", kind: "toggle" },
  ],
  normalize,
  validate(rules) {
    const problems: string[] = [];
    if (!Number.isInteger(rules.lives) || rules.lives < 1 || rules.lives > MAX_LIVES) problems.push(`Ships must be between 1 and ${MAX_LIVES}.`);
    if (!Number.isInteger(rules.bombs) || rules.bombs < 0 || rules.bombs > MAX_BOMBS) problems.push(`Bombs must be between 0 and ${MAX_BOMBS}.`);
    if (!Number.isInteger(rules.pace) || rules.pace < 60 || rules.pace > 150) problems.push("Pace must be between 60% and 150%.");
    return problems;
  },
  describe(rules) {
    if (rules.pacifism)
      return [
        ...(rules.day ? [`The daily run for ${rules.day}: the same shapes for everyone who plays it today.`] : []),
        `Pacifism: no guns and no bombs. Each pilot has ${rules.lives === 1 ? "one ship" : `${rules.lives} ships`}.`,
        "Gates drift about the arena. Fly through one's beam and it blows up every shape round it, for their points; touch one of its posts and that ship's gone.",
        "Every shape a gate takes leaves a shard; each shard puts your multiplier up one, to ×99.",
        `Swarms come in along the walls, bigger every ${SHAPESTORM_LEVEL_SECONDS} seconds.`,
        ...(rules.overflow ? [`Overflow: everyone has an arena of their own. Every ${SHAPESTORM_OVERFLOW_EVERY} shapes you take sends a pack of invaders into everyone else's. Last one flying wins.`] : []),
      ];
    const ships = rules.ships ? [`Ships: ${rules.ships.map((id, seat) => `${who(seat)} ${SHAPESTORM_SHIPS[id].name}`).join(", ")}.`] : [];
    return [
      ...(rules.day ? [`The daily run for ${rules.day}: the same shapes for everyone who plays it today.`] : []),
      ...ships,
      `Each pilot has ${rules.lives === 1 ? "one ship" : `${rules.lives} ships`} and ${rules.bombs === 1 ? "one bomb" : `${rules.bombs} bombs`}.`,
      rules.pace === 100 ? "The shapes move at their usual pace." : `The shapes move at ${rules.pace}% of their usual pace.`,
      `A new level every ${SHAPESTORM_LEVEL_SECONDS} seconds: more shapes, and quicker.`,
      "Every shape you bring down leaves a shard. Each shard you pick up puts your multiplier up one, to ×99; losing a ship halves it.",
      "More guns with the score: two at 15,000, a spread of three at 60,000.",
      `Every ${SHAPESTORM_BOSS_EVERY}th level a boss arrives, alone: its shell opens and closes, and it can only be hurt open. Snakes (hurt only at the head), layers (who leave mines) and guards (shielded at the front) come in as the levels go up.`,
      "Power-ups drift in now and then, for ten seconds: rapid fire, a wider spread, shots that bounce off the walls, or a shield that shapes break against.",
      ...(rules.overflow ? [`Overflow: everyone has an arena of their own. Every ${SHAPESTORM_OVERFLOW_EVERY} shapes you bring down (a well counts five) sends a pack of invaders into everyone else's. Last one flying wins.`] : []),
      rules.overflow ? "Every pilot has a multiplier of their own." : rules.together ? "Flying with a crew: one multiplier for everyone, and a pilot out of ships leaves a wreck. Stay beside it for a moment and they're back, with a ship." : "Flying with a crew, every pilot has a multiplier of their own, and a pilot out of ships is out.",
      rules.extras ? "An extra ship at 100,000 points, 250,000, 625,000 and on; an extra bomb at 150,000, 450,000 and on." : "No extra ships or bombs.",
    ];
  },
  controls: [
    "Move with WASD and aim with the arrow keys, or aim with the mouse. The guns fire wherever you aim.",
    "On a touch screen, the left thumb moves and the right thumb aims and fires.",
    "Press Space, X or B for a bomb: it clears the arena, for no points.",
    "Fly over shards to pick them up: each one puts your multiplier up. Fly over a power-up to take it.",
    "In Pacifism there are no guns: fly through a gate's beam, between its posts, to set it off.",
  ],
  rate: RATE,
  newGame(rules, seats, seed) {
    const count = clamp(cut(seats) || 1, 1, 4);
    return {
      rules,
      seats: count,
      // The daily run is the day's, whatever seed it is given.
      rng: (rules.day && isBulwarkDay(rules.day) ? bulwarkDailySeed(`shapestorm:${rules.day}`) : seed) >>> 0,
      tick: 0,
      phase: "play",
      pilots: Array.from({ length: count }, (_, seat) => {
        const [x, y] = startAt(seat, count, rules.overflow);
        return { x, y, ship: rules.ships?.[seat] ?? "arrow", vx: 0, vy: 0, facing: 27000, pressure: 0, outAt: 0, boost: null, lives: rules.lives, bombs: rules.pacifism ? 0 : Math.min(MAX_BOMBS, rules.bombs + SHAPESTORM_SHIPS[rules.ships?.[seat] ?? "arrow"].bombs), out: false, down: 0, ghost: GHOST_TICKS, cool: 0, bombHeld: false, score: 0, mult: 1, kills: 0, shards: 0, nextLife: 100_000, nextBomb: 150_000, rescue: 0 };
      }),
      shots: [],
      foes: [],
      shards: [],
      nextId: 1,
      spawnCool: Array.from({ length: rules.overflow ? count : 1 }, () => 60),
      powers: [],
      powerCool: RATE * 25,
      level: 1,
      teamMult: 1,
      banner: { text: "Shapestorm", until: RATE * 2 },
      events: [],
    };
  },
  idle: IDLE,
  input: safeInput,
  step,
  view,
  bot,
  summary,
};
