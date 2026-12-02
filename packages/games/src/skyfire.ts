// Shitstorm (`skyfire` in code, its first name): a shoot-'em-up, the first game on the arcade kit. One to four ships at the bottom of a
// tall field, wave after wave coming down it, a boss every fifth wave, and no end: the game gets
// harder until the last ship is gone, and the score is what you play for.
//
// What makes a score:
//   - Every kill is worth its points times the pilot's multiplier. The multiplier climbs with a
//     chain of kills and falls back to ×1 when the chain's timer runs out or the ship is hit.
//   - Grazing (letting a bullet pass close without being hit) scores a little and keeps the chain
//     alive, so the brave way through a pattern is also the richer one.
//   - Medals fall from what you destroy. Each one picked up is worth more than the last, up to
//     10,000; let one fall off the bottom and the next is back to 100.
//   - A wave with nothing left alive and nothing escaped pays a bonus.
//
// Everything that feeds back into the game is a whole number: positions and speeds in field units
// (the field is 6000 wide and 8000 tall), timers in ticks. Aiming uses Math.sqrt and the physics
// core's exact `direction`, so the same seed and inputs give the same game to the bit everywhere.
import { direction } from "@journey-to-code/physics";
import type { PlayStyle } from "@journey-to-code/rules";
import { points, touching, toward, type ArcadeEvent, type ArcadeGame, type ArcadeSummary, type ArcadeThing, type ArcadeView } from "./arcade.js";
import { nextRandom, who, type BaseRules } from "./table.js";

export const SKYFIRE_FIELD = { width: 6000, height: 8000 };
const W = SKYFIRE_FIELD.width;
const H = SKYFIRE_FIELD.height;
const RATE = 60;

/** The furthest a ship moves in a tick. */
export const SKYFIRE_SPEED = 72;
const SHIP_R = 230;
/** The part of a ship that a bullet has to touch. */
const CORE = 42;
const GRAZE = 250;
const PICKUP = 420;
const MAGNET = 1150;
const HOME_Y = 6900;
const MAX_POWER = 5;
const MAX_BOMBS = 6;
const MAX_LIVES = 9;
const MAX_BULLETS = 700;
const MAX_FOES = 90;
const CHAIN_TICKS = 150;
const BOMB_TICKS = 55;
const GHOST_TICKS = 150;
const DOWN_TICKS = 70;
const MEDALS = [100, 200, 300, 500, 800, 1000, 1500, 2000, 3000, 5000, 7500, 10000];
const TONES = ["blue", "red", "green", "gold"];

export interface SkyfireRules extends BaseRules {
  /** Ships each pilot starts with. */
  lives: number;
  /** Bombs each pilot starts with, and has again after losing a ship. */
  bombs: number;
  /** How fast bullets fly, as a percentage. */
  bulletSpeed: number;
  /** Extra ships at 300,000 points, at a million, and every million and a half after. */
  extends: boolean;
  /** A mode of somebody's own: what comes down the field and how hard it is. Left off, the game is its own. */
  tuning?: SkyfireTuning;
}

/** The foes a wave can bring (a boss comes by the clock, and a shard out of a splitter). */
export const SKYFIRE_WAVE_FOES = ["drone", "dart", "gunship", "spinner", "carrier", "seeker", "splitter", "weaver", "well"] as const;
export type SkyfireWaveFoe = (typeof SKYFIRE_WAVE_FOES)[number];
/**
 * What a stage throws in on top of its waves, one to a stage: traffic across the field, a skimmer
 * dripping sludge, a canister that goes off when it is shot, and a wall of fire with a way through.
 * A stage is five waves; the fifth stage has all four, and then it is the first again.
 */
export const SKYFIRE_HAZARDS = ["commuter", "skimmer", "canister", "firewall"] as const;
export const SKYFIRE_STAGE_WAVES = 5;
/**
 * There are twelve stages, and then it is the first again. The twelfth is the last: it is not meant
 * to be got through. Everything there takes two and a half times as much, there is half as much
 * again of it, it fires nearly twice as often and a third faster, any of the hazards may come and
 * they come more than twice as often, and its boss is the worst of the twelve.
 */
export const SKYFIRE_STAGES = 12;

/**
 * What a mode of somebody's own may change. Everything is optional, and anything left off is as
 * the game has it; percentages are of the game's own (100 changes nothing). `normalize` keeps each
 * within its range, and leaves `tuning` off the rules altogether when there is nothing in it, so the
 * game's own presets are the rules they always were.
 */
export interface SkyfireTuning {
  /** For each foe a wave can bring: whether it comes at all, the first wave it may come on (1 to 30), and how often it is picked (10 to 500). */
  foes?: Partial<Record<SkyfireWaveFoe, { on?: boolean; from?: number; often?: number }>>;
  /** How much a wave brings (50 to 300). */
  waveSize?: number;
  /** How much a foe takes to bring down, the boss apart (25 to 400). */
  toughness?: number;
  /** How often they fire (50 to 250). The boss and the carrier keep their own beat. */
  fireRate?: number;
  /** How fast it gets harder, wave on wave (0 to 300): 0 is the first wave's pace for ever. */
  ramp?: number;
  /** A boss every this many waves (2 to 10), or 0 for never. */
  bossEvery?: number;
  /** How much the boss takes (25 to 400). */
  bossHealth?: number;
  /** How many seconds the boss stays before it leaves (20 to 180). */
  bossStays?: number;
  /** The guns a ship starts with (1 to 5). */
  power?: number;
  /** The crew's score for the first extra ship, in thousands (50 to 2,000). */
  firstExtend?: number;
  /** How often a stage's hazard comes (0 to 300): 0 is never. */
  hazards?: number;
}

const TUNING_RANGES = { waveSize: [50, 300], toughness: [25, 400], fireRate: [50, 250], ramp: [0, 300], bossHealth: [25, 400], bossStays: [20, 180], power: [1, 5], firstExtend: [50, 2000], hazards: [0, 300] } as const;

/** A tuning with every number whole and in range, and nothing in it that the game doesn't know; undefined when that leaves nothing. */
export function skyfireTuning(given: unknown): SkyfireTuning | undefined {
  if (!given || typeof given !== "object" || Array.isArray(given)) return undefined;
  const g = given as Record<string, unknown>;
  const out: SkyfireTuning = {};
  const number = (value: unknown, low: number, high: number) => (typeof value === "number" && Number.isFinite(value) ? clamp(Math.round(value), low, high) : undefined);
  if (g.foes && typeof g.foes === "object" && !Array.isArray(g.foes)) {
    const foes: NonNullable<SkyfireTuning["foes"]> = {};
    for (const kind of SKYFIRE_WAVE_FOES) {
      const f = (g.foes as Record<string, unknown>)[kind];
      if (!f || typeof f !== "object") continue;
      const one = f as Record<string, unknown>;
      const kept: { on?: boolean; from?: number; often?: number } = {};
      if (typeof one.on === "boolean") kept.on = one.on;
      const from = number(one.from, 1, 30);
      if (from !== undefined) kept.from = from;
      const often = number(one.often, 10, 500);
      if (often !== undefined) kept.often = often;
      if (Object.keys(kept).length) foes[kind] = kept;
    }
    if (Object.keys(foes).length) out.foes = foes;
  }
  for (const key of Object.keys(TUNING_RANGES) as (keyof typeof TUNING_RANGES)[]) {
    const n = number(g[key], TUNING_RANGES[key][0], TUNING_RANGES[key][1]);
    if (n !== undefined) out[key] = n;
  }
  if (typeof g.bossEvery === "number" && Number.isFinite(g.bossEvery)) out.bossEvery = Math.round(g.bossEvery) <= 0 ? 0 : clamp(Math.round(g.bossEvery), 2, 10);
  return Object.keys(out).length ? out : undefined;
}

export const SKYFIRE_PRESETS: SkyfireRules[] = [
  { id: "arcade", name: "Arcade", lives: 3, bombs: 3, bulletSpeed: 100, extends: true },
  { id: "cadet", name: "Cadet", lives: 5, bombs: 4, bulletSpeed: 80, extends: true },
  { id: "ace", name: "Ace", lives: 2, bombs: 2, bulletSpeed: 120, extends: true },
  { id: "oneship", name: "One ship", lives: 1, bombs: 2, bulletSpeed: 100, extends: false },
];

/** What a pilot's controls are doing during a tick. */
export interface SkyfireInput {
  /** How far to move this tick, in field units: up to `SKYFIRE_SPEED` in any direction. Less is a careful, slow move. */
  dx: number;
  dy: number;
  fire: boolean;
  /** A bomb goes off when this turns from false to true. */
  bomb: boolean;
}

type HazardKind = (typeof SKYFIRE_HAZARDS)[number];
type FoeKind = "drone" | "dart" | "gunship" | "spinner" | "carrier" | "boss" | "seeker" | "weaver" | "splitter" | "shard" | "well" | HazardKind;
type DropKind = "power" | "bomb" | "medal" | "tape" | "shield";

interface Pilot {
  x: number;
  y: number;
  lives: number;
  bombs: number;
  power: number;
  /** Ticks left in which nothing can hurt it. */
  ghost: number;
  /** Ticks until the next ship flies in, after losing one. */
  down: number;
  /** No ships left. */
  out: boolean;
  /** Ticks until the guns fire again. */
  cool: number;
  /** Ticks of bomb still burning. */
  bombing: number;
  bombHeld: boolean;
  score: number;
  chain: number;
  chainTimer: number;
  kills: number;
  grazes: number;
  /** An umbrella up: the next thing that would cost the ship takes the umbrella instead. */
  shield?: boolean;
}
interface Shot {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  seat: number;
  dmg: number;
}
interface Foe {
  id: number;
  kind: FoeKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hp: number;
  max: number;
  /** Ticks since it appeared. */
  t: number;
  /** Two numbers each kind uses its own way: a height to stop at, an angle that turns, a side to leave by. */
  a: number;
  b: number;
  /** Ticks until it fires again. */
  cool: number;
  worth: number;
  wave: number;
}
interface Bullet {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  tone: string;
  /** A bit per seat that has already grazed it. */
  grazed: number;
}
interface Drop {
  id: number;
  kind: DropKind;
  x: number;
  y: number;
}
interface Spawn {
  at: number;
  kind: FoeKind;
  x: number;
  vx: number;
  vy: number;
  a: number;
  b: number;
}

export interface SkyfireState {
  rules: SkyfireRules;
  seats: number;
  rng: number;
  tick: number;
  phase: "play" | "over";
  wave: number;
  /** Foes still to come in this wave. */
  queue: Spawn[];
  /** The tick after which the next wave starts whatever is still flying. */
  waveDeadline: number;
  /** The tick the field was first found empty, or 0: the next wave follows a breath later. */
  clearedAt: number;
  waveSpawned: number;
  waveKilled: number;
  waveEscaped: number;
  pilots: Pilot[];
  shots: Shot[];
  foes: Foe[];
  bullets: Bullet[];
  drops: Drop[];
  nextId: number;
  /** How far up the medal ladder the crew is. */
  medal: number;
  /** The crew's score at which the next extra ship comes. */
  nextExtend: number;
  /** The tick the stage's next hazard is due, or 0 for none this wave. */
  hazardAt?: number;
  banner: { text: string; until: number } | null;
  events: ArcadeEvent[];
}

const IDLE: SkyfireInput = { dx: 0, dy: 0, fire: false, bomb: false };
const clamp = (n: number, low: number, high: number) => (n < low ? low : n > high ? high : n);
const whole = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) + 0 : 0);

function safeInput(given: unknown): SkyfireInput {
  if (!given || typeof given !== "object") return IDLE;
  const g = given as Record<string, unknown>;
  let dx = clamp(whole(g.dx), -SKYFIRE_SPEED, SKYFIRE_SPEED);
  let dy = clamp(whole(g.dy), -SKYFIRE_SPEED, SKYFIRE_SPEED);
  const far = dx * dx + dy * dy;
  if (far > SKYFIRE_SPEED * SKYFIRE_SPEED) {
    // A diagonal is no faster than a straight line.
    const d = Math.sqrt(far);
    dx = Math.trunc((dx * SKYFIRE_SPEED) / d) + 0;
    dy = Math.trunc((dy * SKYFIRE_SPEED) / d) + 0;
  }
  return { dx, dy, fire: g.fire === true, bomb: g.bomb === true };
}

const startX = (seat: number, seats: number) => Math.round((W * (seat + 1)) / (seats + 1));
const multiplier = (p: Pilot) => 1 + Math.min(15, Math.floor(p.chain / 6));
/** How far along the game is, for everything that gets harder: a wave a step, unless the mode says faster or slower. */
const rank = (s: SkyfireState) => (s.rules.tuning?.ramp === undefined ? s.wave - 1 : Math.floor(((s.wave - 1) * s.rules.tuning.ramp) / 100));
/** A boss every this many waves; 0 for never. */
const bossEvery = (s: SkyfireState) => s.rules.tuning?.bossEvery ?? 5;
const bossWave = (s: SkyfireState, wave = s.wave) => bossEvery(s) > 0 && wave > 0 && wave % bossEvery(s) === 0;
/** How many bosses there have been by this wave, this one counted. */
/** Whether this wave is in the last stage of the twelve. */
const lastStage = (s: SkyfireState) => Math.floor((s.wave - 1) / SKYFIRE_STAGE_WAVES) % SKYFIRE_STAGES === SKYFIRE_STAGES - 1;
const bossCount = (s: SkyfireState) => (bossEvery(s) > 0 ? Math.floor(s.wave / bossEvery(s)) : 0);
const bossStays = (s: SkyfireState) => RATE * (s.rules.tuning?.bossStays ?? 90);
/** How long a foe waits before it fires again: the game's own, unless the mode has them fire more or less often. */
const wait = (s: SkyfireState, ticks: number) => {
  const tuned = s.rules.tuning?.fireRate === undefined ? ticks : Math.max(4, Math.round((ticks * 100) / s.rules.tuning.fireRate));
  return lastStage(s) ? Math.max(4, Math.round(tuned * 0.55)) : tuned;
};
const crewScore = (s: SkyfireState) => s.pilots.reduce((sum, p) => sum + p.score, 0);
const flying = (p: Pilot) => !p.out && p.down === 0;

/** A bullet's speed here and now: the base, the house rule, and a little more every wave. */
const bulletSpeed = (s: SkyfireState, base: number) => Math.max(8, Math.round((base * s.rules.bulletSpeed * (100 + Math.min(90, 4 * rank(s))) * (lastStage(s) ? 135 : 100)) / 1000000));

function say(s: SkyfireState, kind: string, x: number, y: number, more: Partial<ArcadeEvent> = {}) {
  if (s.events.length < 80) s.events.push({ kind, x, y, ...more });
}

function addBullet(s: SkyfireState, x: number, y: number, vx: number, vy: number, tone: string, r = 70) {
  if (s.bullets.length >= MAX_BULLETS) return;
  if (vx === 0 && vy === 0) vy = 1;
  // Adding 0 turns a rounded "minus nothing" into plain 0, which is what it becomes when a state is stored.
  s.bullets.push({ id: s.nextId++, x, y, vx: vx + 0, vy: vy + 0, r, tone, grazed: 0 });
}

/** The pilot a foe aims at: the nearest one flying, or straight down when nobody is. */
function nearestPilot(s: SkyfireState, x: number, y: number): Pilot | null {
  let best: Pilot | null = null;
  let bestD = Infinity;
  for (const p of s.pilots) {
    if (!flying(p)) continue;
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** A fan of `count` bullets aimed at the nearest pilot, `spread` hundredths of a degree apart. */
function fireFan(s: SkyfireState, x: number, y: number, count: number, spread: number, speed: number, tone: string, r = 70) {
  const target = nearestPilot(s, x, y);
  const tx = target ? target.x - x : 0;
  const ty = target ? target.y - y : 1;
  const d = Math.sqrt(tx * tx + ty * ty);
  const ux = d === 0 ? 0 : tx / d;
  const uy = d === 0 ? 1 : ty / d;
  for (let i = 0; i < count; i++) {
    const [c, sn] = direction(Math.round((i - (count - 1) / 2) * spread));
    addBullet(s, x, y, Math.round((ux * c - uy * sn) * speed), Math.round((ux * sn + uy * c) * speed), tone, r);
  }
}

/** A ring of bullets all the way round, starting at `offset`, leaving out `gap` of them from `gapAt`. */
function fireRing(s: SkyfireState, x: number, y: number, count: number, offset: number, speed: number, tone: string, gapAt = -1, gap = 0) {
  for (let i = 0; i < count; i++) {
    if (gap > 0 && (i - gapAt + count) % count < gap) continue;
    const [c, sn] = direction(offset + Math.round((36000 * i) / count));
    addBullet(s, x, y, Math.round(c * speed), Math.round(sn * speed), tone);
  }
}

// ---- Waves ---------------------------------------------------------------------------------------

const FOES: Record<FoeKind, { r: number; hp: number; worth: number }> = {
  drone: { r: 200, hp: 40, worth: 100 },
  dart: { r: 170, hp: 30, worth: 150 },
  gunship: { r: 340, hp: 600, worth: 800 },
  spinner: { r: 290, hp: 450, worth: 600 },
  carrier: { r: 540, hp: 3200, worth: 3000 },
  boss: { r: 720, hp: 15000, worth: 20000 },
  // Four that don't keep to their lanes (and what one of them breaks into): they come at you.
  seeker: { r: 190, hp: 70, worth: 200 },
  weaver: { r: 180, hp: 50, worth: 400 },
  splitter: { r: 300, hp: 260, worth: 500 },
  shard: { r: 130, hp: 20, worth: 100 },
  well: { r: 380, hp: 1400, worth: 1500 },
  // What a stage throws in. Nothing brings the wall of fire down: its hit points are never taken.
  commuter: { r: 200, hp: 30, worth: 150 },
  skimmer: { r: 260, hp: 220, worth: 500 },
  canister: { r: 210, hp: 40, worth: 300 },
  firewall: { r: 320, hp: 1, worth: 0 },
};
const HAZARD_GAP = 420;
/** A wall of fire is this many pieces across, with a way through this many wide. */
const WALL_SLOTS = 10;
const WALL_GAP = 3;
const isHazard = (kind: FoeKind): kind is HazardKind => (SKYFIRE_HAZARDS as readonly string[]).includes(kind);
/** How far a well reaches, and how far round it its going takes the bullets with it. */
export const SKYFIRE_WELL_REACH = 2600;
const WELL_SWALLOWS = 1700;
/** How many ticks a weaver can keep stepping out of the way before it has to stop for breath. */
const WEAVER_WIND = 22;

function nextWave(s: SkyfireState) {
  const rand = nextRandom(s);
  const pick = (low: number, high: number) => low + Math.floor(rand() * (high - low + 1));
  // The wave before: a bonus when nothing got away and nothing is left.
  if (s.wave > 0 && s.waveSpawned > 0 && s.waveEscaped === 0 && s.waveKilled === s.waveSpawned) {
    const bonus = 1000 * s.wave;
    for (const p of s.pilots) if (!p.out) p.score += bonus;
    say(s, "perfect", W / 2, H / 2, { amount: bonus, text: `Perfect wave +${points(bonus)}` });
  }
  s.wave++;
  // The stage's hazard: not on the first wave of all, and not with a boss.
  s.hazardAt = s.wave >= 2 && !bossWave(s) && (s.rules.tuning?.hazards ?? 100) > 0 ? s.tick + 260 : 0;
  s.waveSpawned = s.waveKilled = s.waveEscaped = 0;
  s.clearedAt = 0;
  const wave = s.wave;
  const start = s.tick + 100;
  const queue: Spawn[] = [];
  const add = (at: number, kind: FoeKind, x: number, vx = 0, vy = 0, a = 0, b = 0) => queue.push({ at, kind, x: clamp(Math.round(x), 250, W - 250), vx: vx + 0, vy, a, b });
  const mode = s.rules.tuning;
  if (bossWave(s)) {
    s.banner = { text: "Warning", until: s.tick + 150 };
    add(start + 60, "boss", W / 2, 0, 22, 1500, 0);
    s.waveDeadline = start + 60 + bossStays(s) + RATE * 5;
  } else {
    s.banner = { text: `Wave ${wave}`, until: s.tick + 110 };
    let budget = 6 + wave * 3 + (s.seats - 1) * 3;
    if (mode?.waveSize !== undefined) budget = Math.max(2, Math.round((budget * mode.waveSize) / 100));
    if (lastStage(s)) budget = Math.round(budget * 1.5);
    let at = start;
    const gap = () => pick(60, 105) - Math.min(45, wave * 3);
    while (budget > 0) {
      const options: [cost: number, from: number, make: () => void, kind?: SkyfireWaveFoe][] = [
        [2, 1, () => {
          // A column of drones, one behind the other, drifting towards the middle.
          const x = pick(700, W - 700);
          const drift = x < W / 2 ? pick(0, 5) : -pick(0, 5);
          for (let i = 0; i < 5; i++) add(at + i * 14, "drone", x, drift, 34, 0, 0);
        }, "drone"],
        [2, 1, () => {
          // A row of drones swaying from side to side.
          const n = pick(5, 7);
          for (let i = 0; i < n; i++) add(at + (i % 2) * 10, "drone", (W * (i + 1)) / (n + 1), 0, 24, 1, i % 2 ? 16 : -16);
        }, "drone"],
        [3, 1, () => {
          // Drones from both edges that dip and peel away across the field.
          const depth = pick(2200, 3600);
          for (let i = 0; i < 4; i++) {
            add(at + i * 16, "drone", 500, 6, 40, 2, depth);
            add(at + i * 16 + 8, "drone", W - 500, -6, 40, 2, -depth);
          }
        }, "drone"],
        [3, 2, () => {
          const n = pick(3, 4) + Math.min(3, Math.floor(wave / 6));
          for (let i = 0; i < n; i++) add(at + i * 22, "dart", pick(500, W - 500));
        }, "dart"],
        [4, 3, () => {
          const n = wave >= 9 ? 2 : 1;
          for (let i = 0; i < n; i++) add(at + i * 30, "gunship", n === 1 ? pick(1200, W - 1200) : i ? W - 1400 : 1400, 0, 30, pick(1200, 2400), rand() < 0.5 ? 8 : -8);
        }, "gunship"],
        [4, 4, () => {
          const n = wave >= 11 ? 2 : 1;
          for (let i = 0; i < n; i++) add(at + i * 40, "spinner", pick(900, W - 900), 0, 10, pick(0, 35999), 0);
        }, "spinner"],
        [9, 7, () => add(at, "carrier", pick(1800, W - 1800), 0, 20, 1500, rand() < 0.5 ? 5 : -5), "carrier"],
        [3, 3, () => {
          // Seekers, spread across the top: each slides towards whoever is nearest as it falls.
          const n = 4 + Math.min(3, Math.floor(wave / 5));
          for (let i = 0; i < n; i++) add(at + i * 12, "seeker", (W * (i + 1)) / (n + 1) + pick(-200, 200), 0, 30);
        }, "seeker"],
        [4, 4, () => {
          const n = wave >= 12 ? 2 : 1;
          for (let i = 0; i < n; i++) add(at + i * 50, "splitter", n === 1 ? pick(1000, W - 1000) : i ? W - 1500 : 1500, 0, 16);
        }, "splitter"],
        [3, 5, () => {
          // Weavers: they step out of the way of what you fire, until they are out of breath.
          const n = 2 + Math.min(2, Math.floor(wave / 8));
          for (let i = 0; i < n; i++) add(at + i * 26, "weaver", pick(700, W - 700), 0, 22, WEAVER_WIND, 0);
        }, "weaver"],
        // One well a wave is plenty.
        ...(queue.some((q) => q.kind === "well") ? [] : ([[6, 6, () => add(at, "well", pick(1500, W - 1500), 0, 24, pick(1500, 2500), 0), "well"]] as [number, number, () => void, SkyfireWaveFoe][])),
      ];
      let chosen: (typeof options)[number] | undefined;
      if (!mode?.foes) {
        const open = options.filter(([cost, from]) => from <= wave && cost <= budget + 1);
        chosen = open[Math.floor(rand() * open.length)];
      } else {
        // A mode of somebody's own: only the foes it has switched on, from the wave it says, as often as it says.
        const said = (kind?: SkyfireWaveFoe) => (kind ? mode.foes?.[kind] : undefined);
        const open = options.filter(([cost, from, , kind]) => said(kind)?.on !== false && (said(kind)?.from ?? from) <= wave && cost <= budget + 1);
        const total = open.reduce((sum, [, , , kind]) => sum + (said(kind)?.often ?? 100), 0);
        let roll = Math.floor(rand() * total);
        chosen = open.find(([, , , kind]) => (roll -= said(kind)?.often ?? 100) < 0);
        // Everything switched off, or nothing due yet: the wave is over, and the next one comes.
        if (!chosen) break;
      }
      const [cost, , make] = chosen ?? options[0]!;
      make();
      budget -= cost;
      at += gap();
    }
    s.waveDeadline = at + RATE * 7;
  }
  queue.sort((p, q) => p.at - q.at);
  s.queue = queue;
}

function spawn(s: SkyfireState, sp: Spawn) {
  if (s.foes.length >= MAX_FOES) return;
  const base = FOES[sp.kind];
  let hp = base.hp;
  if (sp.kind === "boss") hp = (Math.round((base.hp + 3000 * Math.min(11, Math.max(0, bossCount(s) - 1))) * (10 + 6 * (s.seats - 1))) / 10) * ((s.rules.tuning?.bossHealth ?? 100) / 100);
  else hp = Math.round((hp * (100 + 6 * rank(s)) * (100 + 50 * (s.seats - 1))) / 10000) * ((s.rules.tuning?.toughness ?? 100) / 100);
  if (lastStage(s) && sp.kind !== "boss") hp = Math.round(hp * 2.5);
  hp = Math.max(1, Math.round(hp));
  const rand = nextRandom(s);
  s.foes.push({ id: s.nextId++, kind: sp.kind, x: sp.x, y: -base.r, vx: sp.vx, vy: sp.vy, r: base.r, hp, max: hp, t: 0, a: sp.a, b: sp.b, cool: 30 + Math.floor(rand() * 90), worth: base.worth, wave: s.wave });
  s.waveSpawned++;
  if (sp.kind === "boss") say(s, "boss", sp.x, 0);
}

/** One piece of a hazard, put on the field: by the stage, or by a boss that throws them. */
function putHazard(s: SkyfireState, kind: HazardKind, x: number, y: number, vx: number, vy: number, a = 0) {
  if (s.foes.length >= MAX_FOES) return;
  const base = FOES[kind];
  const hp = kind === "firewall" ? base.hp : Math.max(1, Math.round((base.hp * (100 + 6 * rank(s)) * (s.rules.tuning?.toughness ?? 100)) / 10000));
  s.foes.push({ id: s.nextId++, kind, x, y, vx: vx + 0, vy, r: base.r, hp, max: hp, t: 0, a, b: 0, cool: 40, worth: base.worth, wave: -1 });
}
/** A wall of fire across the field at `y`, coming down, with a way through at a place of its own choosing. */
function putWall(s: SkyfireState, y: number, rand: () => number) {
  const open = Math.floor(rand() * (WALL_SLOTS - WALL_GAP + 1));
  const wide = W / WALL_SLOTS;
  const way = Math.round((open + WALL_GAP / 2) * wide);
  for (let slot = 0; slot < WALL_SLOTS; slot++) if (slot < open || slot >= open + WALL_GAP) putHazard(s, "firewall", Math.round((slot + 0.5) * wide), y, 0, 14, way);
}

/** The stage's hazard comes on. It is no part of the wave: it doesn't count towards a perfect one, and the next wave doesn't wait for it. */
function hazard(s: SkyfireState) {
  const rand = nextRandom(s);
  const pick = (low: number, high: number) => low + Math.floor(rand() * (high - low + 1));
  const stage = Math.floor((s.wave - 1) / SKYFIRE_STAGE_WAVES) % (SKYFIRE_HAZARDS.length + 1);
  const kind = (lastStage(s) ? undefined : SKYFIRE_HAZARDS[stage]) ?? SKYFIRE_HAZARDS[pick(0, SKYFIRE_HAZARDS.length - 1)]!;
  const r = rank(s);
  const put = (x: number, y: number, vx: number, vy: number, a = 0) => putHazard(s, kind, x, y, vx, vy, a);
  let x = W / 2;
  let y = 0;
  if (kind === "commuter") {
    // Three in a lane, nose to tail, straight across.
    const fromLeft = rand() < 0.5;
    const speed = 30 + Math.min(14, r);
    y = pick(1400, 4800);
    x = fromLeft ? 0 : W;
    for (let i = 0; i < 3; i++) put(fromLeft ? -300 - i * 700 : W + 300 + i * 700, y, fromLeft ? speed : -speed, 0);
  } else if (kind === "skimmer") {
    x = pick(900, W - 900);
    put(x, -FOES.skimmer.r, rand() < 0.5 ? 12 : -12, 14, pick(1300, 2200));
  } else if (kind === "canister") {
    for (let i = 0; i < 2; i++) put((x = pick(500, W - 500)), -FOES.canister.r - i * 500, pick(-5, 5), 15 + Math.min(8, r >> 1));
  } else {
    const open = pick(0, WALL_SLOTS - WALL_GAP);
    const wide = W / WALL_SLOTS;
    x = Math.round((open + WALL_GAP / 2) * wide);
    for (let slot = 0; slot < WALL_SLOTS; slot++) if (slot < open || slot >= open + WALL_GAP) put(Math.round((slot + 0.5) * wide), -FOES.firewall.r, 0, 14, x);
  }
  say(s, "hazard", x, y, { text: kind });
}

// ---- Bosses --------------------------------------------------------------------------------------

/**
 * The twelve bosses, one a stage, in the stages' order. Each has a way of moving and a way of
 * fighting that is its own, and all get worse at two thirds and at one third of what they can take
 * (`rage` 0, 1, 2). `f.cool` and `f.vx` are each boss's own to count with; `f.b` is which way it is
 * going. `loop` is how many times round the twelve the game has been.
 */
export const SKYFIRE_BOSSES = ["manager", "fatberg", "compactor", "leviathan", "eye", "redeye", "bull", "enforcer", "frycook", "audit", "bandit", "fan"] as const;
const BOSS_NAMES = ["The Micro-Manager", "King Fatberg", "The Inferno Compactor", "Blue Screen Leviathan", "The Eye of the Shitstorm", "The Red-Eye", "The Golden Bull", "The Lawn Enforcer", "The Fry Cook", "The Final Audit", "The One-Armed Bandit", "The Fan"];
const bossIndex = (s: SkyfireState) => Math.floor(Math.max(0, s.wave - 1) / SKYFIRE_STAGE_WAVES) % SKYFIRE_STAGES;

function bossFight(s: SkyfireState, f: Foe) {
  const who = SKYFIRE_BOSSES[bossIndex(s)]!;
  const left = (f.hp * 3) / f.max;
  const rage = left > 2 ? 0 : left > 1 ? 1 : 2;
  const loop = Math.floor(Math.max(0, s.wave - 1) / (SKYFIRE_STAGE_WAVES * SKYFIRE_STAGES));
  const T = f.t;
  const mouth = f.y + 350;
  const rand = nextRandom(s);
  const sp = (base: number) => bulletSpeed(s, base);
  // Everything a boss does on a beat, it does at this boss's pace: the later the boss, the quicker.
  const pace = (n: number) => (n < 8 ? n : Math.max(4, Math.round((n * (76 - bossIndex(s) * 4)) / 100)));
  const every = (n: number, at = 0) => T % pace(n) === Math.round((at * pace(n)) / Math.max(1, n)) % pace(n);
  const target = nearestPilot(s, f.x, f.y);
  const tx = target ? target.x : W / 2;
  /** Side to side, turning at the edges: true on the tick it turns. */
  const sway = (speed: number, margin = 1400) => {
    f.b = f.b >= 0 ? speed : -speed;
    f.x += f.b;
    if (f.x < margin && f.b < 0) return (f.b = speed), true;
    if (f.x > W - margin && f.b > 0) return (f.b = -speed), true;
    return false;
  };
  const toward = (x: number, speed: number) => (f.x = clamp(f.x + clamp(x - f.x, -speed, speed), 900, W - 900));
  const send = (kind: FoeKind, x: number, vx = 0, vy = 0, a = 0, b = 0) => spawn(s, { at: s.tick, kind, x: clamp(Math.round(x), 250, W - 250), vx: vx + 0, vy, a, b });
  /** Say what it is doing, for whoever draws it: a `boss-pose` event with the pose's name and how many ticks it holds it. */
  const pose = (name: string, ticks = 30) => say(s, "boss-pose", f.x, f.y, { text: name, amount: ticks });
  const spiral = (arms: number, turn: number, speed: number, tone: string) => {
    f.vx = (((f.vx + turn) % 36000) + 36000) % 36000;
    for (let k = 0; k < arms; k++) {
      const [c, sn] = direction(f.vx + Math.round((36000 * k) / arms));
      addBullet(s, f.x, f.y, Math.round(c * speed), Math.round(sn * speed), tone);
    }
  };
  switch (who) {
    case "manager": {
      // It shouts: ring after ring with a way through, the ways through never in the same place twice running, and memos aimed at you between.
      sway(10 + rage * 3);
      const beat = 62 - rage * 10;
      const count = 28 + loop * 4;
      if (every(beat)) {
        pose("blast", 24);
        fireRing(s, f.x, f.y, count, (T * 53) % 36000, sp(24), "gold", Math.floor(rand() * count), 4);
      }
      if (rage >= 1 && every(beat, beat >> 1)) fireRing(s, f.x, f.y, count, (T * 29) % 36000, sp(20), "orange", Math.floor(rand() * count), 5);
      if (every(30)) {
        pose("target", 14);
        fireFan(s, f.x, mouth, 3 + rage, 900, sp(40), "pink", 70);
      }
      if (every(13)) fireFan(s, f.x, mouth, 1, 0, sp(48), "pink", 55);
      if (rage === 2 && every(220)) for (let i = 0; i < 4; i++) send("drone", 900 + i * 1400, 0, 34);
      break;
    }
    case "fatberg": {
      // It follows you, raining sludge, and every few seconds it comes down the field after you and goes back.
      const cycle = 250 - rage * 30;
      const at = f.cool++ % cycle;
      if (at < cycle - 60) toward(tx, 7 + rage * 3);
      else f.y += at < cycle - 30 ? 72 : -72;
      if (at === cycle - 60) pose("drill", 60);
      if (every(6 - rage)) for (let i = 0; i < 2; i++) addBullet(s, f.x + Math.round((rand() * 2 - 1) * 1300), f.y + 300, Math.round((rand() - 0.5) * 12), sp(15 + Math.floor(rand() * 12)), "green", 100);
      if (rage >= 1 && every(84)) {
        pose("vent", 26);
        fireRing(s, f.x, f.y, 16 + loop * 4, (T * 71) % 36000, sp(17), "green");
      }
      if (every(20)) fireFan(s, f.x, mouth, 2 + rage, 700, sp(40), "gold", 60);
      break;
    }
    case "compactor": {
      // It goes round and round, two streams of fire turning against each other, and it throws canisters: shoot one near you and it is your problem.
      f.cool++;
      f.x = Math.round(W / 2 + Math.sin(f.cool / 70) * 1500);
      f.y = Math.round(f.a + (1 - Math.cos(f.cool / 35)) * 260);
      if (every(rage === 2 ? 3 : 4)) {
        f.vx = (f.vx + 1300) % 36000;
        for (const angle of [f.vx, 36000 - f.vx, f.vx + 18000, ...(rage >= 1 ? [18000 - f.vx] : [])]) {
          const [c, sn] = direction(angle);
          addBullet(s, f.x, f.y, Math.round(c * sp(27)), Math.round(sn * sp(27)), "orange");
        }
      }
      if (every(46)) {
        pose("fire", 16);
        fireFan(s, f.x, mouth, 3 + rage, 800, sp(38), "pink", 70);
      }
      if (every(15)) fireFan(s, f.x, mouth, 1, 0, sp(48), "gold", 55);
      if (every(170 - rage * 35)) for (const side of [-1, 1]) putHazard(s, "canister", clamp(f.x + side * 800, 300, W - 300), f.y, side * 5, 15), pose("dash", 24);
      break;
    }
    case "leviathan": {
      // It is somewhere else every couple of seconds. Three heads take turns to spit at you, columns come down with one lane left, and at the last it puts up walls.
      if (every(150 - rage * 30)) {
        f.x = 1200 + Math.floor(rand() * (W - 2400));
        pose("burst", 18);
      }
      if (every(11 - rage * 2)) fireFan(s, f.x + ((Math.floor(T / 11) % 3) - 1) * 650, mouth, 1, 0, sp(46), "blue", 60);
      if (every(105 - rage * 15)) {
        const lanes = 11;
        const free = Math.floor(rand() * (lanes - 1));
        pose("fire", 22);
        for (let lane = 0; lane < lanes; lane++) if (lane !== free && lane !== free + 1) addBullet(s, Math.round(((lane + 0.5) * W) / lanes), f.y - 200, 0, sp(30), "teal", 85);
      }
      if (rage === 2 && every(330)) putWall(s, f.y, rand);
      break;
    }
    case "eye": {
      // It sits in the middle and turns: arms of a spiral, more of them the angrier it is, the other way round in the middle third, and rings to cross as well.
      toward(W / 2, 8);
      if (every(5)) spiral(4 + rage, rage === 1 ? -700 : 700, sp(24), "purple");
      if (every(118)) {
        const count = 24 + loop * 4;
        fireRing(s, f.x, f.y, count, (T * 37) % 36000, sp(19), "gold", Math.floor(rand() * count), 4);
        pose("storm", 26);
      }
      if (rage >= 1 && T % 90 === 45) pose("vortex", 40);
      if (every(10)) fireFan(s, f.x, mouth, rage === 2 ? 3 : 1, 700, sp(46), "pink", 60);
      break;
    }
    case "redeye": {
      // It goes over fast, end to end, dropping a line of bombs with one way through that moves every pass; and it has an escort.
      if (sway(34 + rage * 6, 700) || f.cool === 0) {
        f.cool = 800 + Math.floor(rand() * (W - 1600));
        pose("bank", 26);
      }
      if (every(3) && Math.abs(f.x - f.cool) > 430) addBullet(s, f.x, f.y + 250, 0, sp(22), "orange", 85);
      if (every(26)) {
        pose("fire", 12);
        fireFan(s, f.x, mouth, 3 + rage, 800, sp(44), "pink", 60);
      }
      if (every(11)) fireFan(s, f.x, mouth, 1, 0, sp(50), "gold", 55);
      if (every(130 - rage * 30)) for (let i = 0; i < 3; i++) send("dart", 800 + Math.floor(rand() * (W - 1600)));
      break;
    }
    case "bull": {
      // It lines up on you, stops, and charges the length of the field, throwing bullets out to both sides as it comes; then back, and again, sooner each time.
      const cycle = 165 - rage * 28;
      const at = f.cool++ % cycle;
      if (at < cycle - 80) {
        toward(tx, 16);
        if (every(11)) fireFan(s, f.x, mouth, 3 + rage, 600, sp(44), "gold", 60);
        if (every(90)) fireRing(s, f.x, f.y, 20 + loop * 4, (T * 41) % 36000, sp(20), "red");
      } else if (at >= cycle - 55) {
        f.y += at < cycle - 30 ? 150 : -125;
        // Where it lands, the ground goes up.
        if (at === cycle - 55) pose("charge", 25);
        if (at === cycle - 30) {
          pose("slam", 30);
          fireRing(s, f.x, f.y, 26 + loop * 4, (T * 59) % 36000, sp(24), "gold");
        }
        if (at < cycle - 30 && T % 2 === 0) {
          addBullet(s, f.x, f.y, -sp(26), 0, "red");
          addBullet(s, f.x, f.y, sp(26), 0, "green");
        }
      }
      break;
    }
    case "enforcer": {
      // Wide slow blades across the whole field to step between, fast citations aimed at you while you do, and seekers sent after you.
      sway(16 + rage * 4);
      if (every(44 - rage * 8)) {
        pose("blast", 18);
        fireFan(s, f.x, mouth, 9 + rage * 2, 1500, sp(21), "green", 95);
      }
      if (every(12)) fireFan(s, f.x, mouth, 2, 500, sp(50), "gold", 55);
      if (T % 96 === 48) pose("flash", 14);
      if (every(210 - rage * 40)) for (let i = 0; i < 2 + rage; i++) send("seeker", 900 + Math.floor(rand() * (W - 1800)), 0, 30);
      break;
    }
    case "frycook": {
      // Oil spits from anywhere near it in slow fat bursts, and every so often a rack of fries comes straight down where you were standing.
      sway(12 + rage * 2);
      if (every(26 - rage * 5)) {
        const x = clamp(f.x + Math.round((rand() - 0.5) * 2600), 300, W - 300);
        const y = f.y + Math.round(rand() * 600);
        const speed = sp(14 + Math.floor(rand() * 8));
        const offset = Math.floor(rand() * 4000);
        for (let i = 0; i < 9; i++) {
          const [c, sn] = direction(offset + i * 4000);
          addBullet(s, x, y, Math.round(c * speed), Math.round(sn * speed), "orange", 90);
        }
      }
      const rack = T % pace(120 - rage * 20);
      if (rack === 0) {
        f.cool = tx;
        pose(rage === 2 ? "overdrive" : "fire", 22);
      }
      if (rack < 18 && rack % 6 === 0) for (let i = -2; i <= 2; i++) addBullet(s, clamp(f.cool + i * 230, 100, W - 100), f.y + 300, 0, sp(48), "gold", 60);
      break;
    }
    case "audit": {
      // Mikey's Final Audit (1 December 2026). It hovers in a figure of eight; then it either stamps
      // (pulls up over you, comes down hard, and a ring of ink goes out from where it lands) or
      // purges (stops, charges, and two beams scissor open and shut across the field). Under 30% it
      // is enraged: half as fast again, and no rest between one and the other.
      // `f.cool` is the tick of its present state, `f.vx` which: 0 hover, 1 wind up, 2 slam, 3 charge, 4 beams.
      const enraged = f.hp * 10 < f.max * 3;
      const quick = (ticks: number) => Math.round(ticks / (enraged ? 1.55 : 1));
      const state = f.vx;
      const at = f.cool++;
      const next = (to: number) => ((f.vx = to), (f.cool = 0));
      if (state === 0) {
        f.x = clamp(Math.round(f.x + Math.cos(T / 43) * 30), 900, W - 900);
        f.y = Math.round(f.a + Math.sin(T / 21) * 110 + 110);
        if (every(60)) {
          const count = 30 + loop * 4;
          fireRing(s, f.x, f.y, count, (T * 67) % 36000, sp(24), "pink", Math.floor(rand() * count), 5);
        }
        if (every(12)) fireFan(s, f.x, mouth, 1, 0, sp(46), "gold", 60);
        if (at >= quick(enraged ? 30 : 156)) {
          const stamp = rand() < 0.5;
          pose(stamp ? "stamp" : "charge", stamp ? quick(27) + 40 : quick(39));
          next(stamp ? 1 : 3);
        }
      } else if (state === 1) {
        // Up, and over you.
        toward(tx, 60);
        f.y = Math.round(f.a - Math.sin(Math.min(1, at / quick(27)) * Math.PI * 0.5) * 260);
        if (at >= quick(27)) next(2);
      } else if (state === 2) {
        // Down, slowly and then all at once; where it lands the ink goes out, and takes the bullets round it with it.
        const k = Math.min(1, at / 10);
        f.y = Math.round(f.a - 260 + k * k * k * k * k * 2400);
        if (at === 10) {
          say(s, "boss-pose", f.x, f.y, { text: "slam", amount: 30 });
          s.bullets = s.bullets.filter((b) => !touching(b.x, b.y, b.r, f.x, f.y, 1100));
          fireRing(s, f.x, f.y, 32 + loop * 4, (T * 41) % 36000, sp(22), "red", Math.floor(rand() * 32), 3);
          fireRing(s, f.x, f.y, 20, (T * 83) % 36000, sp(14), "pink");
        }
        if (at >= 39) f.y = Math.round(f.a - 260 + 2400 - ((at - 39) / 20) * 2140);
        if (at >= 59) {
          f.y = f.a;
          next(enraged ? 3 : 0);
          if (enraged) pose("charge", quick(39));
        }
      } else if (state === 3) {
        // The drawers open. Nothing is fired: this is the warning.
        toward(W / 2, 40);
        f.y = Math.round(f.y + clamp(f.a - f.y, -40, 40));
        if (at >= quick(39)) {
          pose("laser", quick(90));
          next(4);
        }
      } else {
        // Two beams from the eye, scissoring: in the middle when they are open, outside them when they shut.
        const open = 500 + Math.round(Math.abs(Math.sin((at * 2.6) / 60)) * 3600);
        for (const angle of [9000 - open, 9000 + open]) {
          const [c, sn] = direction(angle);
          addBullet(s, f.x, f.y + 200, Math.round(c * 95), Math.round(sn * 95), "red", 60);
        }
        if (at >= quick(90)) {
          next(enraged ? 1 : 0);
          if (enraged) pose("stamp", quick(27) + 40);
        }
      }
      break;
    }
    case "bandit": {
      // It spins, and what comes up is what you get: a jackpot (a ring of gold), a hand of cards (a wide fast fan), or dice (canisters). At the last, two at once.
      // (It moves in lurches: a second on, a second off.)
      if (T % 120 < 60) sway(26);
      if (every(34)) fireFan(s, f.x, mouth, 5, 900, sp(34), "blue", 70);
      if (every(10)) fireFan(s, f.x, mouth, 1, 0, sp(50), "gold", 55);
      if (every(62 - rage * 14)) {
        const first = Math.floor(rand() * 3);
        pose(rage === 2 ? "overdrive" : "jackpot", 26);
        for (const reel of rage === 2 ? [first, (first + 1 + Math.floor(rand() * 2)) % 3] : [first]) {
          if (reel === 0) {
            const count = 36 + loop * 4;
            fireRing(s, f.x, f.y, count, Math.floor(rand() * 36000), sp(30), "gold", Math.floor(rand() * count), 4);
            fireRing(s, f.x, f.y, count, Math.floor(rand() * 36000), sp(22), "gold", Math.floor(rand() * count), 4);
          } else if (reel === 1) fireFan(s, f.x, mouth, 11 + rage * 2, 800, sp(46), "pink", 65);
          else for (const side of [-1, 1]) putHazard(s, "canister", clamp(f.x + side * 900, 300, W - 300), f.y, side * 4, 16);
        }
      }
      break;
    }
    case "fan": {
      // The first of them, and the last: a spiral that never stops, walls with a way through, a stream at you, and then seekers, and then walls of fire.
      sway(14 + rage * 3);
      f.y = Math.round(f.a + (1 - Math.cos(T / 45)) * 170);
      if (every(4)) {
        spiral(3, 1300, sp(27), "blue");
        // And another the other way, from the same turning.
        for (let k = 0; k < 2; k++) {
          const [c, sn] = direction(36000 - f.vx + k * 18000);
          addBullet(s, f.x, f.y, Math.round(c * sp(22)), Math.round(sn * sp(22)), "purple");
        }
      }
      // (Its walls keep their own time, not the quickened one: any more of them and there is no room on the field for what is aimed.)
      if (T % (44 - rage * 6) === 0) {
        const count = 30 + loop * 4;
        fireRing(s, f.x, f.y, count, (T * 67) % 36000, sp(26), "pink", Math.floor(rand() * count), 4);
      }
      if (T % 5 === 0) fireFan(s, f.x, mouth, 3, 500, sp(50), "gold", 60);
      if (T % 70 === 35) {
        pose("fire", 22);
        fireFan(s, f.x, mouth, 9, 1100, sp(34), "orange", 85);
      }
      if (rage >= 1 && every(150)) for (let i = 0; i < 3; i++) send("seeker", 1000 + i * 2000, 0, 30);
      if (rage === 2 && every(210)) {
        pose("slam", 30);
        putWall(s, f.y, rand);
      }
      break;
    }
  }
}

// ---- Foes ----------------------------------------------------------------------------------------

/** Move one foe and let it fire. Returns false when it has left the field. */
function moveFoe(s: SkyfireState, f: Foe): boolean {
  f.t++;
  const r = rank(s);
  const onField = f.y > 150 && f.y < 5600;
  switch (f.kind) {
    case "drone": {
      if (f.a === 1) f.x += Math.floor(f.t / 45) % 2 ? -f.b : f.b;
      else if (f.a === 2 && f.y >= Math.abs(f.b)) {
        // Peel away: sideways faster and faster, and back up the field.
        f.vx = clamp(f.vx + (f.b > 0 ? 2 : -2), -64, 64);
        f.vy = Math.max(-26, f.vy - 2);
      }
      f.x += f.vx;
      f.y += f.vy;
      if (--f.cool <= 0 && onField) {
        fireFan(s, f.x, f.y, r >= 12 ? 3 : 1, 900, bulletSpeed(s, 38), "pink");
        f.cool = wait(s, Math.max(38, 130 - r * 6) + ((f.id * 37) % 40));
      }
      break;
    }
    case "dart": {
      if (f.t < 46) f.y += 46 - f.t;
      else if (f.t === 46) {
        const target = nearestPilot(s, f.x, f.y);
        [f.vx, f.vy] = toward(f.x, f.y, target ? target.x : f.x, target ? target.y : H, Math.min(130, 92 + r * 2));
        say(s, "dive", f.x, f.y);
      } else {
        f.x += f.vx;
        f.y += f.vy;
      }
      break;
    }
    case "gunship": {
      if (f.t > 760) f.y -= 26;
      else if (f.y < f.a) f.y += f.vy;
      else {
        f.x += f.b;
        if (f.x < 500 || f.x > W - 500) f.b = -f.b;
        if (--f.cool <= 0) {
          fireFan(s, f.x, f.y + 200, r >= 10 ? 7 : r >= 4 ? 5 : 3, 1200, bulletSpeed(s, 42), "pink", 80);
          f.cool = wait(s, Math.max(34, 84 - r * 2));
        }
      }
      break;
    }
    case "spinner": {
      f.y += f.vy;
      if (--f.cool <= 0 && f.y > 100 && f.y < 6200) {
        fireRing(s, f.x, f.y, 8 + Math.min(10, r), f.a, bulletSpeed(s, 27), "blue");
        f.a = (f.a + 1700) % 36000;
        f.cool = wait(s, Math.max(16, 26 - (r >> 2)));
      }
      break;
    }
    case "carrier": {
      if (f.t > 1500) f.y -= 20;
      else if (f.y < f.a) f.y += f.vy;
      else {
        f.x += f.b;
        if (f.x < 900 || f.x > W - 900) f.b = -f.b;
        const beat = f.t % 240;
        if (beat < 60 && beat % 6 === 0) fireFan(s, f.x, f.y + 300, 1, 0, bulletSpeed(s, 54), "gold", 60);
        if (beat === 120 && s.foes.length < MAX_FOES - 2) {
          for (const side of [-1, 1]) {
            const base = FOES.dart;
            s.foes.push({ id: s.nextId++, kind: "dart", x: f.x + side * 450, y: f.y, vx: 0, vy: 0, r: base.r, hp: base.hp, max: base.hp, t: 30, a: 0, b: 0, cool: 0, worth: base.worth, wave: -1 });
          }
        }
        if (beat === 180) fireRing(s, f.x, f.y, 14 + Math.min(10, r), (f.t * 53) % 36000, bulletSpeed(s, 24), "blue");
      }
      break;
    }
    case "boss": {
      if (f.t > bossStays(s)) {
        // Out of time: it leaves, and takes its reward with it.
        f.y -= 30;
        break;
      }
      if (f.b === 0 && f.y < f.a) {
        // On its way in (`b` is 0 until it has arrived; after that it may go where it likes).
        f.y += f.vy;
        break;
      }
      // Arrived. Which boss it is goes by the stage, and each fights in a way of its own (bossFight);
      // all of them are angrier at each third of what they can take.
      if (f.b === 0) {
        f.b = 1;
        f.vx = 0;
        f.cool = 0;
      }
      bossFight(s, f);
      break;
    }
    case "seeker": {
      // It falls, and slides towards whoever is nearest for as long as it is above them. Once past, it can't turn back.
      const target = nearestPilot(s, f.x, f.y);
      if (target && f.y < target.y - 300) f.vx = clamp(f.vx + (target.x > f.x + 40 ? 2 : target.x < f.x - 40 ? -2 : 0), -(24 + Math.min(16, r)), 24 + Math.min(16, r));
      f.x = clamp(f.x + f.vx, 150, W - 150);
      f.y += f.vy + Math.min(10, r >> 1);
      break;
    }
    case "weaver": {
      // `a` is the breath it has left, `b` counts the ticks until it gets one back, and `vx` is the way it is stepping (0: it isn't).
      const target = nearestPilot(s, f.x, f.y);
      let from: Shot | null = null;
      for (const shot of s.shots) {
        if (shot.y <= f.y || shot.y - f.y > 1900 || Math.abs(shot.x - f.x) > f.r + 190) continue;
        if (!from || shot.y < from.y) from = shot;
      }
      if (from && f.a > 0) {
        // Away from the shot, and the same way until it is clear: at the edge of the field there is nowhere to go, and it is caught.
        if (f.vx === 0) f.vx = f.x >= from.x ? 1 : -1;
        f.x = clamp(f.x + f.vx * 52, 250, W - 250);
        f.a--;
        f.b = 0;
      } else {
        f.vx = 0;
        if (target && f.y < target.y - 300) f.x += target.x > f.x + 60 ? 9 : target.x < f.x - 60 ? -9 : 0;
        if (f.a < WEAVER_WIND && ++f.b >= 3) {
          f.a++;
          f.b = 0;
        }
      }
      f.y += f.vy;
      if (--f.cool <= 0 && onField) {
        fireFan(s, f.x, f.y, 1, 0, bulletSpeed(s, 40), "pink");
        f.cool = wait(s, Math.max(60, 150 - r * 5));
      }
      break;
    }
    case "splitter": {
      f.x = clamp(f.x + (Math.floor(f.t / 50) % 2 ? -10 : 10), 300, W - 300);
      f.y += f.vy;
      if (r >= 5 && --f.cool <= 0 && onField) {
        fireRing(s, f.x, f.y, 6, (f.t * 41) % 36000, bulletSpeed(s, 26), "blue");
        f.cool = wait(s, 130);
      }
      break;
    }
    case "shard": {
      // Thrown out of a splitter, then down the field faster and faster, drifting towards whoever is nearest.
      const target = nearestPilot(s, f.x, f.y);
      if (target && f.y < target.y - 300) f.vx = clamp(f.vx + (target.x > f.x ? 1 : -1), -34, 34);
      f.vy = Math.min(48 + Math.min(14, r), f.vy + 2);
      f.x = clamp(f.x + f.vx, 120, W - 120);
      f.y += f.vy;
      break;
    }
    case "well": {
      if (f.t > 1000) f.y -= 20;
      else if (f.y < f.a) f.y += f.vy;
      else {
        // It pulls every ship in reach towards it: harder the closer the ship is, and never as hard as a ship can fly.
        for (const p of s.pilots) {
          if (!flying(p)) continue;
          const dx = f.x - p.x;
          const dy = f.y - p.y;
          const far = Math.sqrt(dx * dx + dy * dy);
          if (far >= SKYFIRE_WELL_REACH || far < 1) continue;
          const [vx, vy] = toward(p.x, p.y, f.x, f.y, 5 + Math.round(((SKYFIRE_WELL_REACH - far) * 15) / SKYFIRE_WELL_REACH));
          p.x = clamp(p.x + vx, 200, W - 200);
          p.y = clamp(p.y + vy, 500, H - 300);
        }
        // And a ring now and then, with a way through it.
        if (--f.cool <= 0) {
          const count = 16 + Math.min(8, r);
          fireRing(s, f.x, f.y, count, (f.t * 73) % 36000, bulletSpeed(s, 22), "blue", (f.t / 7) % count | 0, 3);
          f.cool = wait(s, Math.max(70, 120 - r * 2));
        }
      }
      break;
    }
    case "commuter":
      // Straight across, and off the other side.
      f.x += f.vx;
      return f.vx > 0 ? f.x < W + 500 : f.x > -500;
    case "skimmer": {
      if (f.t > 620) f.y -= 18;
      else if (f.y < f.a) f.y += f.vy;
      else {
        // Side to side, dripping: what it drips falls slowly, straight down.
        f.x += f.vx;
        if (f.x < 500 || f.x > W - 500) f.vx = -f.vx;
        if (--f.cool <= 0) {
          addBullet(s, f.x, f.y + f.r, 0, bulletSpeed(s, 20), "green", 95);
          f.cool = wait(s, Math.max(16, 30 - r));
        }
      }
      return f.y > -f.r - 100;
    }
    case "canister":
      f.x = clamp(f.x + f.vx, 250, W - 250);
      f.y += f.vy;
      break;
    case "firewall":
      f.y += f.vy;
      break;
  }
  return f.y < H + 700 && f.y > -1400 && f.x > -900 && f.x < W + 900;
}

function dropFrom(s: SkyfireState, f: Foe) {
  const rand = nextRandom(s);
  const put = (kind: DropKind, spread: number) => s.drops.push({ id: s.nextId++, kind, x: clamp(f.x + Math.floor((rand() - 0.5) * spread), 200, W - 200), y: f.y + Math.floor((rand() - 0.5) * spread) });
  switch (f.kind) {
    case "drone":
    case "dart":
      if (rand() < 0.3) put("medal", 0);
      break;
    case "gunship":
      put(rand() < 0.6 ? "power" : "medal", 0);
      put("medal", 500);
      break;
    case "spinner":
      for (let i = 0; i < 3; i++) put("medal", 600);
      if (rand() < 0.08) put("bomb", 0);
      break;
    case "carrier":
      put("power", 300);
      put("bomb", 300);
      for (let i = 0; i < 5; i++) put("medal", 1000);
      if (rand() < 0.3) put("shield", 300);
      break;
    case "boss":
      put("power", 500);
      put("power", 500);
      put("bomb", 500);
      for (let i = 0; i < 10; i++) put("medal", 1800);
      put("tape", 500);
      break;
    case "seeker":
    case "shard":
      if (rand() < 0.3) put("medal", 0);
      break;
    case "weaver":
      put("medal", 0);
      if (rand() < 0.12) put("power", 0);
      break;
    case "splitter":
      put(rand() < 0.4 ? "power" : "medal", 300);
      put("medal", 300);
      break;
    case "well":
      put("power", 300);
      if (rand() < 0.3) put("bomb", 300);
      for (let i = 0; i < 4; i++) put("medal", 900);
      if (rand() < 0.25) put("shield", 300);
      break;
    case "commuter":
      if (rand() < 0.3) put("medal", 0);
      else if (rand() < 0.08) put("tape", 0);
      break;
    case "skimmer":
      put("medal", 300);
      put("medal", 300);
      if (rand() < 0.35) put("shield", 0);
      break;
    case "canister":
      break;
  }
}

function kill(s: SkyfireState, f: Foe, seat: number) {
  const p = s.pilots[seat]!;
  p.chain++;
  p.chainTimer = CHAIN_TICKS;
  p.kills++;
  const worth = f.kind === "boss" ? f.worth * Math.max(1, bossCount(s)) : f.worth;
  const gain = worth * multiplier(p);
  p.score += gain;
  if (f.wave === s.wave) s.waveKilled++;
  say(s, f.kind === "boss" ? "boss-down" : f.r > 300 ? "big-boom" : "boom", f.x, f.y, { seat, amount: f.r, text: `+${points(gain)}` });
  dropFrom(s, f);
  // From the eighth wave the small ones get a last shot off as they go, unless they went in your face.
  if ((f.kind === "drone" || f.kind === "dart") && s.wave >= 8 && f.y < p.y - 1500 && (f.id & 1 || s.wave >= 14)) fireFan(s, f.x, f.y, 1, 0, bulletSpeed(s, 44), "gold", 60);
  if (f.kind === "boss") {
    // Its bullets go with it.
    for (const b of s.bullets) say(s, "fizz", b.x, b.y);
    s.bullets = [];
  }
  if (f.kind === "canister") {
    // It goes off: a ring of what was in it, and whatever is close by is caught in it too.
    say(s, "burst", f.x, f.y, { seat, amount: 900 });
    fireRing(s, f.x, f.y, 12, (f.id * 700) % 3000, bulletSpeed(s, 30), "orange");
    for (const g of s.foes) {
      if (g === f || g.hp <= 0 || g.kind === "firewall" || g.kind === "boss" || !touching(g.x, g.y, g.r, f.x, f.y, 900)) continue;
      g.hp -= 80;
      if (g.hp <= 0) kill(s, g, seat);
    }
  }
  if (f.kind === "well") {
    // A well takes the bullets round it with it as it goes: it is worth going for.
    s.bullets = s.bullets.filter((b) => {
      if (!touching(b.x, b.y, b.r, f.x, f.y, WELL_SWALLOWS)) return true;
      say(s, "fizz", b.x, b.y);
      return false;
    });
    say(s, "implode", f.x, f.y, { amount: WELL_SWALLOWS });
  }
  if (f.kind === "splitter" && s.foes.length < MAX_FOES - 3) {
    // It breaks into three, thrown out and up before they come down.
    const base = FOES.shard;
    for (const [vx, vy] of [[-30, -14], [0, -26], [30, -14]] as const) s.foes.push({ id: s.nextId++, kind: "shard", x: f.x, y: f.y, vx, vy, r: base.r, hp: base.hp, max: base.hp, t: 0, a: 0, b: 0, cool: 0, worth: base.worth, wave: -1 });
    say(s, "split", f.x, f.y);
  }
}

// ---- A tick --------------------------------------------------------------------------------------

/** The guns at each power: where a shot leaves the ship and how it flies. */
const GUNS: [offset: number, vx: number][][] = [
  [[-80, 0], [80, 0]],
  [[-130, 0], [0, 0], [130, 0]],
  [[-130, 0], [0, 0], [130, 0], [-170, -24], [170, 24]],
  [[-190, 0], [-65, 0], [65, 0], [190, 0], [-210, -24], [210, 24]],
  [[-190, 0], [-65, 0], [65, 0], [190, 0], [-210, -24], [210, 24], [-230, -52], [230, 52]],
];

/** An umbrella takes what would have cost the ship, once: true when there was one to take it. */
function umbrella(s: SkyfireState, p: Pilot, seat: number): boolean {
  if (!p.shield) return false;
  p.shield = false;
  p.ghost = 90;
  say(s, "shield-down", p.x, p.y, { seat, text: "Umbrella gone" });
  return true;
}

function loseShip(s: SkyfireState, p: Pilot, seat: number) {
  p.shield = false;
  p.lives--;
  p.chain = 0;
  p.chainTimer = 0;
  p.bombing = 0;
  say(s, "down", p.x, p.y, { seat });
  // The blast takes the bullets round it, and some of the ship's power is left behind to pick up.
  s.bullets = s.bullets.filter((b) => !touching(b.x, b.y, b.r, p.x, p.y, 900));
  if (p.power > 1) {
    p.power--;
    s.drops.push({ id: s.nextId++, kind: "power", x: p.x, y: Math.max(400, p.y - 900) });
  }
  if (p.lives <= 0) {
    p.lives = 0;
    p.out = true;
  } else {
    p.down = DOWN_TICKS;
    p.bombs = s.rules.bombs;
  }
}

function flyIn(s: SkyfireState, p: Pilot, seat: number) {
  p.x = startX(seat, s.seats);
  p.y = HOME_Y;
  p.ghost = GHOST_TICKS;
  p.down = 0;
  p.out = false;
}

function step(s: SkyfireState, inputs: readonly (SkyfireInput | null | undefined)[]) {
  if (s.phase === "over") return;
  s.tick++;
  s.events = [];
  if (s.banner && s.tick > s.banner.until) s.banner = null;

  // Pilots: the next ship in, moving, the bomb, the guns.
  s.pilots.forEach((p, seat) => {
    if (p.out) return;
    if (p.down > 0) {
      if (--p.down === 0) flyIn(s, p, seat);
      return;
    }
    const input = safeInput(inputs[seat]);
    p.x = clamp(p.x + input.dx, 200, W - 200);
    p.y = clamp(p.y + input.dy, 500, H - 300);
    if (p.ghost > 0) p.ghost--;
    if (input.bomb && !p.bombHeld && p.bombs > 0 && p.bombing === 0) {
      p.bombs--;
      p.bombing = BOMB_TICKS;
      p.ghost = Math.max(p.ghost, GHOST_TICKS);
      say(s, "bomb", p.x, p.y, { seat });
    }
    p.bombHeld = input.bomb;
    if (p.cool > 0) p.cool--;
    if (input.fire && p.cool === 0) {
      p.cool = 4;
      for (const [offset, vx] of GUNS[p.power - 1]!) s.shots.push({ id: s.nextId++, x: p.x + offset, y: p.y - 150, vx, vy: -190, seat, dmg: 10 });
      say(s, "shoot", p.x, p.y, { seat });
    }
    if (p.chainTimer > 0 && --p.chainTimer === 0) p.chain = 0;
  });

  // The wave: what is due comes on; when the field is empty, or time is up, the next one starts.
  while (s.queue.length && s.queue[0]!.at <= s.tick) spawn(s, s.queue.shift()!);
  if (s.wave === 0) nextWave(s);
  else if (!s.queue.length) {
    if (!s.foes.some((f) => !isHazard(f.kind)) && !s.clearedAt) s.clearedAt = s.tick;
    if ((s.clearedAt && s.tick - s.clearedAt >= 70) || s.tick > s.waveDeadline) nextWave(s);
  }

  if (s.hazardAt && s.tick >= s.hazardAt) {
    hazard(s);
    s.hazardAt = s.tick + Math.round(((lastStage(s) ? 180 : HAZARD_GAP) * 100) / (s.rules.tuning?.hazards ?? 100));
  }

  // Foes.
  const bombing = s.pilots.findIndex((p) => p.bombing > 0);
  // (What a foe sends on as it moves, a carrier's darts or a boss's canisters, is added to the list
  // while it is being gone through, and would be lost with the old list: it is kept, and moves next tick.)
  const moving = s.foes;
  const were = moving.length;
  const stayed = moving.filter((f) => {
    if (moveFoe(s, f)) return true;
    if (f.wave === s.wave) s.waveEscaped++;
    return false;
  });
  s.foes = stayed.concat(moving.slice(were));
  if (bombing >= 0) {
    // What a bomb finishes off belongs to whoever set it off.
    for (const f of s.foes) {
      if (f.hp <= 0 || f.y <= -f.r || f.kind === "firewall") continue;
      f.hp -= f.kind === "boss" ? 14 : 9;
      if (f.hp <= 0) kill(s, f, bombing);
    }
  }

  // Shots, and what they hit.
  s.shots = s.shots.filter((shot) => {
    shot.x += shot.vx;
    shot.y += shot.vy;
    if (shot.y < -200 || shot.x < -200 || shot.x > W + 200) return false;
    for (const f of s.foes) {
      if (f.hp <= 0 || f.y < -f.r / 2) continue;
      // A shot is long: it covers the ground it flew over this tick.
      if (Math.abs(shot.x - f.x) <= f.r + 70 && shot.y <= f.y + f.r + 70 && shot.y + 190 >= f.y - f.r - 70) {
        if (f.kind === "firewall") {
          // Nothing gets through a wall of fire, and nothing brings it down.
          if ((shot.id & 3) === 0) say(s, "hit", shot.x, f.y + f.r);
          return false;
        }
        f.hp -= shot.dmg;
        s.pilots[shot.seat]!.score += 10;
        if (f.hp <= 0) kill(s, f, shot.seat);
        else if ((shot.id & 3) === 0) say(s, "hit", shot.x, f.y + f.r);
        return false;
      }
    }
    return true;
  });
  s.foes = s.foes.filter((f) => f.hp > 0);

  // Bullets: a bomb turns them to nothing; otherwise they graze, or they hit.
  if (bombing >= 0) {
    for (const b of s.bullets) say(s, "fizz", b.x, b.y);
    s.bullets = [];
  }
  s.bullets = s.bullets.filter((b) => {
    b.x += b.vx;
    b.y += b.vy;
    if (b.x < -300 || b.x > W + 300 || b.y < -300 || b.y > H + 300) return false;
    for (let seat = 0; seat < s.pilots.length; seat++) {
      const p = s.pilots[seat]!;
      if (!flying(p) || !touching(b.x, b.y, b.r, p.x, p.y, GRAZE)) continue;
      if (p.ghost === 0 && touching(b.x, b.y, b.r, p.x, p.y, CORE)) {
        if (!umbrella(s, p, seat)) loseShip(s, p, seat);
        return false;
      }
      if (!(b.grazed & (1 << seat))) {
        b.grazed |= 1 << seat;
        p.grazes++;
        p.score += 20 * multiplier(p);
        if (p.chain > 0) p.chainTimer = Math.min(CHAIN_TICKS, p.chainTimer + 10);
        say(s, "graze", p.x, p.y, { seat });
      }
    }
    return true;
  });

  // Flying into a foe costs a ship too.
  s.pilots.forEach((p, seat) => {
    if (!flying(p) || p.ghost > 0) return;
    for (const f of s.foes) {
      if (touching(f.x, f.y, f.kind === "firewall" ? f.r : Math.round(f.r * 0.7), p.x, p.y, CORE)) {
        if (!umbrella(s, p, seat)) loseShip(s, p, seat);
        return;
      }
    }
  });

  // What was dropped: it falls, it is drawn to a ship close by, it is picked up or lost.
  s.drops = s.drops.filter((d) => {
    let near: Pilot | null = null;
    let nearSeat = -1;
    let nearD = MAGNET * MAGNET;
    s.pilots.forEach((p, seat) => {
      if (!flying(p)) return;
      const dist = (p.x - d.x) * (p.x - d.x) + (p.y - d.y) * (p.y - d.y);
      if (dist < nearD) {
        nearD = dist;
        near = p;
        nearSeat = seat;
      }
    });
    if (near) {
      const p = near as Pilot;
      if (nearD <= PICKUP * PICKUP) {
        collect(s, d, p, nearSeat);
        return false;
      }
      const [vx, vy] = toward(d.x, d.y, p.x, p.y, 80);
      d.x += vx;
      d.y += vy;
    } else d.y += 13;
    if (d.y > H + 200) {
      if (d.kind === "medal" && s.medal > 0) {
        s.medal = 0;
        say(s, "medal-lost", d.x, H - 200, { text: "Medal chain lost" });
      }
      return false;
    }
    return true;
  });

  for (const p of s.pilots) if (p.bombing > 0) p.bombing--;

  // Extra ships, for the crew's score: to whoever is out first, then whoever has fewest.
  if (s.rules.extends && crewScore(s) >= s.nextExtend) {
    s.nextExtend = s.nextExtend < 1_000_000 ? 1_000_000 : s.nextExtend + 1_500_000;
    const order = s.pilots.map((p, seat) => ({ p, seat })).sort((a, b) => a.p.lives - b.p.lives || a.seat - b.seat);
    const { p, seat } = order[0]!;
    if (p.lives < MAX_LIVES) {
      p.lives++;
      if (p.out) {
        flyIn(s, p, seat);
        p.bombs = Math.max(p.bombs, s.rules.bombs);
      }
      say(s, "extend", p.x, p.y, { seat, text: "Extra ship" });
    }
  }

  if (s.pilots.every((p) => p.out)) {
    s.phase = "over";
    s.banner = { text: "Game over", until: Number.MAX_SAFE_INTEGER };
    say(s, "over", W / 2, H / 2);
  }
}

function collect(s: SkyfireState, d: Drop, p: Pilot, seat: number) {
  if (d.kind === "medal") {
    const value = MEDALS[Math.min(s.medal, MEDALS.length - 1)]!;
    s.medal++;
    p.score += value;
    say(s, "medal", d.x, d.y, { seat, amount: value, text: `+${points(value)}` });
  } else if (d.kind === "power") {
    if (p.power < MAX_POWER) {
      p.power++;
      say(s, "power", d.x, d.y, { seat, text: p.power === MAX_POWER ? "Full power" : "Power up" });
    } else {
      p.score += 2000;
      say(s, "power", d.x, d.y, { seat, amount: 2000, text: "+2,000" });
    }
  } else if (d.kind === "tape") {
    // Duct tape: a ship back, if one has been lost; points otherwise.
    if (p.lives < Math.min(MAX_LIVES, s.rules.lives)) {
      p.lives++;
      say(s, "repair", d.x, d.y, { seat, text: "Patched up" });
    } else {
      p.score += 5000;
      say(s, "repair", d.x, d.y, { seat, amount: 5000, text: "+5,000" });
    }
  } else if (d.kind === "shield") {
    if (!p.shield) {
      p.shield = true;
      say(s, "shield", d.x, d.y, { seat, text: "Umbrella up" });
    } else {
      p.score += 2000;
      say(s, "shield", d.x, d.y, { seat, amount: 2000, text: "+2,000" });
    }
  } else if (p.bombs < MAX_BOMBS) {
    p.bombs++;
    say(s, "bomb-up", d.x, d.y, { seat, text: "Bomb" });
  } else {
    p.score += 2000;
    say(s, "bomb-up", d.x, d.y, { seat, amount: 2000, text: "+2,000" });
  }
}

// ---- The view ------------------------------------------------------------------------------------

const FOE_TONE: Record<FoeKind, string> = { drone: "red", dart: "orange", gunship: "purple", spinner: "teal", carrier: "grey", boss: "crimson", seeker: "green", weaver: "blue", splitter: "pink", shard: "pink", well: "purple", commuter: "gold", skimmer: "green", canister: "red", firewall: "crimson" };

function view(s: SkyfireState): ArcadeView {
  const things: ArcadeThing[] = [];
  for (const d of s.drops) things.push({ id: d.id, kind: `drop:${d.kind}`, x: d.x, y: d.y, r: 150, tone: d.kind === "medal" ? "gold" : d.kind === "power" ? "red" : d.kind === "tape" ? "white" : d.kind === "shield" ? "teal" : "green" });
  for (const f of s.foes) {
    const moving = (f.kind === "dart" && f.t > 46) || f.kind === "seeker" || f.kind === "shard" || f.kind === "commuter";
    // A well's reach is drawn only once it has stopped and is pulling.
    const pulling = f.kind === "well" && f.y >= f.a && f.t <= 1000;
    things.push({ id: f.id, kind: `foe:${f.kind}`, x: f.x, y: f.y, r: f.r, tone: FOE_TONE[f.kind], ...(f.max >= 200 ? { health: Math.max(0, Math.round((f.hp * 1000) / f.max)) } : {}), ...(moving ? { angle: headingOf(f.vx, f.kind === "dart" ? f.vy : Math.max(1, f.vy)) } : {}), ...(pulling ? { range: SKYFIRE_WELL_REACH } : {}) });
  }
  for (const shot of s.shots) things.push({ id: shot.id, kind: "shot", x: shot.x, y: shot.y, r: 70, tone: TONES[shot.seat % TONES.length]!, seat: shot.seat });
  s.pilots.forEach((p, seat) => {
    if (!flying(p)) return;
    things.push({ id: -1 - seat, kind: "ship", x: p.x, y: p.y, r: SHIP_R, core: CORE, tone: TONES[seat % TONES.length]!, seat, ...(p.ghost > 0 ? { ghost: true } : {}) });
    if (p.shield) things.push({ id: -201 - seat, kind: "shield", x: p.x, y: p.y, r: 420, tone: "teal", seat });
    if (p.bombing > 0) things.push({ id: -101 - seat, kind: "blast", x: p.x, y: p.y, r: Math.round(((BOMB_TICKS - p.bombing + 1) * 9000) / BOMB_TICKS), tone: "white", seat });
  });
  for (const b of s.bullets) things.push({ id: b.id, kind: "bullet", x: b.x, y: b.y, r: b.r, tone: b.tone });
  const boss = s.foes.find((f) => f.kind === "boss");
  return {
    game: "skyfire",
    tick: s.tick,
    rate: RATE,
    seats: s.seats,
    field: SKYFIRE_FIELD,
    things,
    pilots: s.pilots.map((p, seat) => ({
      seat,
      playing: !p.out,
      score: p.score,
      lives: p.lives,
      stats: [
        { key: "bombs", label: "Bombs", value: p.bombs, max: MAX_BOMBS },
        { key: "power", label: "Power", value: p.power, max: MAX_POWER },
        { key: "multiplier", label: "Multiplier", value: multiplier(p), max: 16 },
        { key: "chain", label: "Chain", value: Math.round((p.chainTimer * 1000) / CHAIN_TICKS), max: 1000 },
      ],
    })),
    score: crewScore(s),
    stage: bossWave(s) ? `Wave ${s.wave} · Boss` : `Wave ${Math.max(1, s.wave)}`,
    ...(boss ? { boss: { name: BOSS_NAMES[bossIndex(s)]!, health: Math.max(0, Math.round((boss.hp * 1000) / boss.max)) } } : {}),
    ...(s.banner ? { banner: s.banner.text } : {}),
    events: s.events,
    over: s.phase === "over",
  };
}

/** A heading for drawing, to the nearest eighth of a turn: nothing in the game depends on it. */
function headingOf(vx: number, vy: number): number {
  const ax = Math.abs(vx);
  const ay = Math.abs(vy);
  const steep = ay > ax * 2;
  const flat = ax > ay * 2;
  if (steep) return vy > 0 ? 9000 : 27000;
  if (flat) return vx > 0 ? 0 : 18000;
  return vx > 0 ? (vy > 0 ? 4500 : 31500) : vy > 0 ? 13500 : 22500;
}

// ---- The computer pilot --------------------------------------------------------------------------

const MOVES: [number, number][] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

/**
 * A computer pilot: it looks a little way ahead at where the bullets round it will be, and takes
 * the move that keeps it clearest, leaning towards whatever it wants to shoot or pick up. Skill
 * is how far ahead it looks; a sloppy one sometimes doesn't look at all.
 */
function bot(s: SkyfireState, seat: number, style: PlayStyle, rand: () => number = Math.random): SkyfireInput {
  const p = s.pilots[seat];
  if (!p || !flying(p) || s.phase === "over") return IDLE;
  const skill = style.skill ?? 0.7;
  if (rand() < (style.sloppy ?? 0.05)) return { dx: 0, dy: 0, fire: true, bomb: false };
  const horizon = 5 + Math.round(skill * 13);
  const reach = SKYFIRE_SPEED * horizon + 900;
  const threats: { x: number; y: number; vx: number; vy: number; r: number }[] = [];
  for (const b of s.bullets) if (Math.abs(b.x - p.x) < reach && Math.abs(b.y - p.y) < reach + 600) threats.push(b);
  for (const f of s.foes) {
    if (Math.abs(f.x - p.x) >= reach + f.r || Math.abs(f.y - p.y) >= reach + f.r + 600) continue;
    const diving = f.kind === "dart" && f.t > 46;
    const falling = f.kind === "drone" || f.kind === "spinner" || f.kind === "weaver" || f.kind === "splitter";
    // A seeker and a shard are coming its way, and it knows it.
    const hunting = f.kind === "seeker" || f.kind === "shard" || f.kind === "commuter" || f.kind === "canister" || f.kind === "firewall";
    threats.push({ x: f.x, y: f.y, vx: diving || hunting ? f.vx : 0, vy: diving || falling || hunting ? f.vy : 0, r: f.r });
  }

  // Where it would like to be: under something to shoot, or on its way to something to pick up.
  let wantX = W / 2;
  let wantY = HOME_Y;
  let lowest = -Infinity;
  for (const f of s.foes) {
    if (f.kind !== "firewall" && f.kind !== "commuter" && f.y > lowest && f.y < p.y - 300 && f.y > 0) {
      lowest = f.y;
      wantX = f.x;
    }
  }
  // A wall of fire coming: the way through it is the place to be, whatever else there is to shoot.
  const wall = s.foes.find((f) => f.kind === "firewall" && f.y < p.y + f.r);
  if (wall) wantX = wall.a;
  let nearDrop = 3000 * 3000;
  for (const d of s.drops) {
    const dist = (d.x - p.x) * (d.x - p.x) + (d.y - p.y) * (d.y - p.y);
    if (dist < nearDrop && d.y > 2600) {
      nearDrop = dist;
      wantX = d.x;
      wantY = clamp(d.y, 3200, H - 400);
    }
  }

  let best = IDLE;
  let bestCost = Infinity;
  let bestHit = Infinity;
  for (const pace of [SKYFIRE_SPEED, SKYFIRE_SPEED >> 1]) {
    for (const [mx, my] of MOVES) {
      if (pace !== SKYFIRE_SPEED && mx === 0 && my === 0) continue;
      const input = safeInput({ dx: mx * pace, dy: my * pace });
      let x = p.x;
      let y = p.y;
      let cost = 0;
      let hitAt = Infinity;
      for (let k = 1; k <= horizon; k++) {
        // It commits to a move for a few ticks, then thinks again.
        if (k <= 5) {
          x = clamp(x + input.dx, 200, W - 200);
          y = clamp(y + input.dy, 500, H - 300);
        }
        for (const t of threats) {
          const dx = t.x + t.vx * k - x;
          const dy = t.y + t.vy * k - y;
          const gap = Math.sqrt(dx * dx + dy * dy) - t.r - CORE;
          if (gap < 45) {
            if (k < hitAt) hitAt = k;
            cost += 2_000_000 / k;
          } else if (gap < 420) cost += ((420 - gap) * 6) / k;
        }
      }
      cost += Math.abs(x - wantX) * 0.6 + Math.abs(y - wantY) * 0.5 + (mx || my ? 0 : -20);
      if (cost < bestCost) {
        bestCost = cost;
        bestHit = hitAt;
        best = input;
      }
    }
  }
  const trapped = p.ghost === 0 && bestHit <= 4 && skill >= 0.3;
  return { dx: best.dx, dy: best.dy, fire: true, bomb: trapped && p.bombs > 0 && !p.bombHeld };
}

// ---- The game ------------------------------------------------------------------------------------

function summary(s: SkyfireState): ArcadeSummary {
  const scores = s.pilots.map((p) => p.score);
  const score = crewScore(s);
  return {
    game: "skyfire",
    rules: s.rules.name,
    phase: s.phase === "over" ? "over" : bossWave(s) ? "boss" : "wave",
    over: s.phase === "over",
    seats: s.seats,
    ticks: s.tick,
    score,
    scores,
    scoreLine: s.seats > 1 ? `Wave ${Math.max(1, s.wave)} · ${points(score)} (${scores.map((n, seat) => `${who(seat)} ${points(n)}`).join(" · ")})` : `Wave ${Math.max(1, s.wave)} · ${points(score)}`,
    order: scores.map((n, seat) => ({ n, seat })).sort((a, b) => b.n - a.n || a.seat - b.seat).map((e) => e.seat),
  };
}

function normalize(rules: unknown): SkyfireRules {
  const base = SKYFIRE_PRESETS[0]!;
  const given = (rules && typeof rules === "object" ? rules : {}) as Partial<SkyfireRules>;
  const preset = SKYFIRE_PRESETS.find((p) => p.id === given.id) ?? base;
  const number = (value: unknown, fallback: number, low: number, high: number) => (typeof value === "number" && Number.isFinite(value) ? clamp(Math.round(value), low, high) : fallback);
  const made: SkyfireRules = {
    id: typeof given.id === "string" ? given.id : preset.id,
    name: typeof given.name === "string" && given.name ? given.name : preset.name,
    lives: number(given.lives, preset.lives, 1, MAX_LIVES),
    bombs: number(given.bombs, preset.bombs, 0, MAX_BOMBS),
    bulletSpeed: number(given.bulletSpeed, preset.bulletSpeed, 60, 150),
    extends: typeof given.extends === "boolean" ? given.extends : preset.extends,
  };
  // A mode of somebody's own rides along, cleaned; with none, the rules have no such field at all.
  const tuning = skyfireTuning(given.tuning);
  if (!tuning) return made;
  // And it never passes for one of the game's own: a score under it is not a score under "Arcade".
  const taken = SKYFIRE_PRESETS.some((p) => p.name === made.name || p.id === made.id);
  return { ...made, ...(taken ? { id: "custom", name: "Custom" } : {}), tuning };
}

export const skyfire: ArcadeGame<SkyfireRules, SkyfireState, SkyfireInput> = {
  id: "skyfire",
  name: "Shitstorm",
  emoji: "🚀",
  category: "arcade",
  blurb: "Dodge the bullets, chain the kills, beat your score",
  tagline: "A shoot-'em-up with no end: wave after wave, a boss every fifth, and a score to beat. Fly alone or with a crew of up to four.",
  seats: { min: 1, max: 4, default: 1 },
  teams: false,
  presets: SKYFIRE_PRESETS,
  fields: [
    { key: "lives", label: "Ships", hint: "How many each pilot starts with", kind: "number", min: 1, max: MAX_LIVES },
    { key: "bombs", label: "Bombs", hint: "How many each ship carries. A bomb clears the bullets and keeps you safe for a moment", kind: "number", min: 0, max: MAX_BOMBS },
    { key: "bulletSpeed", label: "Bullet speed", kind: "choice", options: [[80, "Slow"], [100, "Normal"], [120, "Fast"], [140, "Very fast"]] },
    { key: "extends", label: "Extra ships", hint: "One at 300,000 points, one at a million and one every million and a half after, to whoever needs it most", kind: "toggle" },
  ],
  normalize,
  validate(rules) {
    const problems: string[] = [];
    if (!Number.isInteger(rules.lives) || rules.lives < 1 || rules.lives > MAX_LIVES) problems.push(`Ships must be between 1 and ${MAX_LIVES}.`);
    if (!Number.isInteger(rules.bombs) || rules.bombs < 0 || rules.bombs > MAX_BOMBS) problems.push(`Bombs must be between 0 and ${MAX_BOMBS}.`);
    if (!Number.isInteger(rules.bulletSpeed) || rules.bulletSpeed < 60 || rules.bulletSpeed > 150) problems.push("Bullet speed must be between 60% and 150%.");
    if (rules.tuning !== undefined && JSON.stringify(skyfireTuning(rules.tuning)) !== JSON.stringify(rules.tuning)) problems.push("This mode asks for something the game can't do.");
    return problems;
  },
  describe(rules) {
    return [
      `Each pilot has ${rules.lives === 1 ? "one ship" : `${rules.lives} ships`} and ${rules.bombs === 1 ? "one bomb" : `${rules.bombs} bombs`} a ship.`,
      rules.bulletSpeed === 100 ? "Bullets fly at their usual speed." : `Bullets fly at ${rules.bulletSpeed}% of their usual speed.`,
      "Kills in a chain raise your multiplier, up to ×16. Being hit, or leaving it too long between kills, puts it back to ×1.",
      "Each medal is worth more than the last, up to 10,000. Let one fall and the next is worth 100 again.",
      rules.tuning?.bossEvery === 0 ? "A wave with nothing left and nothing escaped pays a bonus. There is no boss." : `A wave with nothing left and nothing escaped pays a bonus. ${rules.tuning?.bossEvery ? `A boss every ${rules.tuning.bossEvery} waves.` : "Every fifth wave is a boss."}`,
      rules.extends ? (rules.tuning?.firstExtend ? `An extra ship at ${points(rules.tuning.firstExtend * 1000)} points, and more after.` : "An extra ship at 300,000 points, at a million, and every million and a half after.") : "No extra ships.",
      ...(rules.tuning ? ["This is a mode of the house's own: what comes down the field, and how hard, are not the game's usual."] : []),
    ];
  },
  controls: [
    "Move with the arrow keys or WASD, or drag anywhere on a touch screen: the ship follows your finger.",
    "Hold Shift to move slowly through a tight gap.",
    "Hold Z or Space to fire. On a touch screen the guns fire by themselves.",
    "Press X for a bomb, or tap with a second finger.",
    "Only the small light in the middle of your ship can be hit.",
  ],
  rate: RATE,
  newGame(rules, seats, seed) {
    const count = clamp(Math.trunc(seats) || 1, 1, 4);
    return {
      rules,
      seats: count,
      rng: seed >>> 0,
      tick: 0,
      phase: "play",
      wave: 0,
      queue: [],
      waveDeadline: 0,
      clearedAt: 0,
      waveSpawned: 0,
      waveKilled: 0,
      waveEscaped: 0,
      pilots: Array.from({ length: count }, (_, seat) => ({ x: startX(seat, count), y: HOME_Y, lives: rules.lives, bombs: rules.bombs, power: clamp(rules.tuning?.power ?? 1, 1, MAX_POWER), ghost: 90, down: 0, out: false, cool: 0, bombing: 0, bombHeld: false, score: 0, chain: 0, chainTimer: 0, kills: 0, grazes: 0 })),
      shots: [],
      foes: [],
      bullets: [],
      drops: [],
      nextId: 1,
      medal: 0,
      nextExtend: (rules.tuning?.firstExtend ?? 300) * 1000,
      banner: null,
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
