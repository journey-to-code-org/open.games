// Iceberg Ahead!: the arcade's pinball table, where you're the iceberg and the Titanic is what you
// sink. Two flippers, three pop bumpers (floes of ice), two slingshots, two ramps the ball rides up
// and over the table, a spinner up the left orbit, the seven drop targets that spell ICEBERG, three
// S-O-S lanes at the top, and the breach in the ship's hull in the middle: a kick-out that, with
// ICEBERG spelt, starts "Sink the Titanic!", a three-ball multiball with jackpots up the ramps.
// Everything you hit lets water into the ship; fill her up and she goes down, for a big award.
//
// Up to four play it, taking turns a ball each, as at a real machine: player one's first ball,
// player two's, and round again. Only the player up has controls that do anything.
//
// A seat's controls: the left flipper, the right flipper, the plunger (held to pull it back, let go
// to launch the ball), and a nudge left or right. Nudge too often and the table tilts: the
// flippers go dead until the ball drains, and that ball's bonus is lost.
//
// Everything in the state is a whole number. Positions and speeds are kept in sixteenths of a
// field unit, and a tick is played in eight parts, so a fast ball cannot pass through a flipper.
// Angles are hundredths of a degree, turned into directions by the physics package's table (no
// `Math.sin`), and a step uses only addition, multiplication, division, `Math.sqrt` and rounding.
// A ball on a ramp leaves the playfield's physics and rides the ramp's path, a step along it a
// tick, to come down where the ramp comes down.
import type { PlayStyle } from "@journey-to-code/rules";
import { direction } from "@journey-to-code/physics";
import type { ArcadeEvent, ArcadeGame, ArcadeSummary, ArcadeThing, ArcadeView } from "./arcade.js";
import { nextRandom, who, type BaseRules } from "./table.js";

export const PINBALL_FIELD = { width: 6000, height: 10000 };
export const PINBALL_RATE = 60;
export const PINBALL_BALL = 150;
const RATE = PINBALL_RATE;
const S = 16;
const PARTS = 8;
const R = PINBALL_BALL * S;
/** Fastest a ball can go: a tick's travel, in field units. */
const TOP_SPEED = 720;
/** The ball is gone below this. */
const DRAIN_Y = 10200;

// ---- The table -----------------------------------------------------------------------------------

/** A wall: a segment the ball bounces off. `kick` slingshots it away; `oneWay` only stops a ball coming down. */
export interface PinballWall {
  a: [number, number];
  b: [number, number];
  /** How bouncy (percent of the speed into it that comes back). */
  bounce: number;
  kick?: number;
  oneWay?: boolean;
  /** A rubber post or guide the screen draws thicker. */
  rubber?: boolean;
  /** Which slingshot it is, for its event. */
  sling?: "left" | "right";
}
export interface PinballBumper {
  x: number;
  y: number;
  r: number;
}
/** A drop target: a short wall that drops when hit, one letter of ICEBERG. */
export interface PinballTarget {
  letter: string;
  a: [number, number];
  b: [number, number];
}
/** A rollover lane at the top: lit when the ball rolls over it. */
export interface PinballLane {
  x: number;
  y: number;
}
export interface PinballFlipper {
  side: "left" | "right";
  x: number;
  y: number;
  /** Length, and radius at the pivot and at the tip. */
  length: number;
  pivotR: number;
  tipR: number;
  /** Angles (hundredths of a degree): at rest, and flipped up. */
  rest: number;
  up: number;
}

const mirror = (x: number) => 5500 - x;
const wall = (ax: number, ay: number, bx: number, by: number, bounce = 45, more: Partial<PinballWall> = {}): PinballWall => ({ a: [ax, ay], b: [bx, by], bounce, ...more });
/** A wall and its mirror image across the middle of the playfield. */
const pair = (ax: number, ay: number, bx: number, by: number, bounce = 45, more: Partial<PinballWall> = {}): PinballWall[] => [wall(ax, ay, bx, by, bounce, more), wall(mirror(ax), ay, mirror(bx), by, bounce, more)];

/** The top of the table: a curve, as straight pieces. */
const ARCH: [number, number][] = [
  [200, 2000],
  [260, 1500],
  [450, 1050],
  [800, 650],
  [1300, 350],
  [1900, 180],
  [2750, 120],
  [3600, 180],
  [4200, 350],
  [4700, 650],
  [5150, 1050],
  [5500, 1500],
  [5700, 2000],
];

/**
 * A ramp: its mouth on the playfield (a ball going up into it fast enough rides it), the path it
 * rides (x, y and height, field units), how many ticks the ride takes, and where it comes down, and
 * how fast.
 */
export interface PinballRamp {
  side: "left" | "right";
  mouth: { x1: number; x2: number; y1: number; y2: number };
  path: [number, number, number][];
  ticks: number;
  exit: { x: number; y: number; vx: number; vy: number };
}

const RAMPS: PinballRamp[] = [
  {
    side: "left",
    mouth: { x1: 1300, x2: 1800, y1: 3750, y2: 4300 },
    path: [
      [1550, 4000, 0],
      [1550, 2700, 420],
      [1720, 1750, 760],
      [2750, 1480, 880],
      [3850, 1700, 820],
      [4800, 2300, 700],
      [5050, 4600, 520],
      [4700, 6300, 220],
      [4190, 6900, 0],
    ],
    ticks: 80,
    exit: { x: 4190, y: 6900, vx: 0, vy: 140 },
  },
  {
    side: "right",
    mouth: { x1: 3700, x2: 4200, y1: 3750, y2: 4300 },
    path: [
      [3950, 4000, 0],
      [3950, 2700, 480],
      [3780, 1700, 880],
      [2750, 1560, 1060],
      [1650, 1760, 940],
      [700, 2300, 780],
      [450, 4600, 560],
      [800, 6300, 240],
      [1310, 6900, 0],
    ],
    ticks: 80,
    exit: { x: 1310, y: 6900, vx: 0, vy: 140 },
  },
];
/** How fast a ball must be going up into a ramp's mouth to ride it, a tick. */
const RAMP_SPEED = 250;

/** The table as it's built: what doesn't move. The screen draws it from here. */
export const PINBALL_TABLE = {
  walls: [
    // The outer walls: the arch over the top, down each side to the orbit's foot, which turns a
    // ball coming down the orbit back into the middle; then the side walls, down past the outlanes.
    ...ARCH.slice(1).map((p, i) => wall(ARCH[i]![0], ARCH[i]![1], p[0], p[1])),
    wall(200, 2000, 200, 3700),
    wall(200, 3700, 700, 4400, 50),
    wall(700, 4400, 700, 10400),
    wall(4800, 4400, 5300, 3700, 50),
    wall(4800, 4400, 4800, 10400),
    // The plunger lane: its outer wall, its inner wall (which is the right orbit's outer wall up
    // top), the stop under the ball, and the top of the lane up into the arch.
    wall(5700, 2000, 5800, 2600),
    wall(5800, 2600, 5800, 9700),
    wall(5300, 2500, 5300, 9700),
    wall(5300, 9700, 5800, 9700, 0),
    // A gate at the top of the plunger lane: a ball goes up through it, but not back down.
    wall(5300, 2500, 5700, 2000, 30, { oneWay: true }),
    // The orbits' inner walls.
    wall(700, 2000, 700, 3500, 45),
    wall(4800, 2000, 4800, 3500, 45),
    // Above each outlane, a kink in the side wall: a ball rolling down the wall is turned onto the
    // outlane's post and goes one way or the other, not straight down the outlane.
    wall(700, 6400, 810, 6680, 40),
    wall(4800, 6400, 4690, 6680, 40),
    // The outlanes' inner posts, and the inlane guides down to the flippers.
    ...pair(1080, 6950, 1080, 7850, 40, { rubber: true }),
    ...pair(1080, 7850, 1640, 8760, 30),
    // The slingshots: the face toward the middle kicks.
    wall(1550, 7100, 1900, 8250, 60, { kick: 230, rubber: true, sling: "left" }),
    wall(mirror(1550), 7100, mirror(1900), 8250, 60, { kick: 230, rubber: true, sling: "right" }),
    ...pair(1550, 7100, 1550, 7850, 40),
    ...pair(1550, 7850, 1900, 8250, 40),
    // The ramps' mouths: two sides and a back the ball meets if it's too slow to go up.
    ...RAMPS.flatMap((ramp) => [
      wall(ramp.mouth.x1, ramp.mouth.y2, ramp.mouth.x1, ramp.mouth.y1, 40),
      wall(ramp.mouth.x2, ramp.mouth.y2, ramp.mouth.x2, ramp.mouth.y1, 40),
      wall(ramp.mouth.x1, ramp.mouth.y1, ramp.mouth.x2, ramp.mouth.y1, 30),
    ]),
    // The rollover lanes' guides at the top.
    ...[1750, 2400, 3100, 3750].map((x) => wall(x, 700, x, 1250, 50, { rubber: true })),
  ] as PinballWall[],
  bumpers: [
    { x: 2200, y: 2350, r: 280 },
    { x: 3300, y: 2350, r: 280 },
    { x: 2750, y: 3050, r: 280 },
  ] as PinballBumper[],
  targets: [
    { letter: "I", a: [730, 4750], b: [730, 5200] },
    { letter: "C", a: [730, 5250], b: [730, 5700] },
    { letter: "E", a: [730, 5750], b: [730, 6200] },
    { letter: "B", a: [4770, 4600], b: [4770, 4980] },
    { letter: "E", a: [4770, 5000], b: [4770, 5380] },
    { letter: "R", a: [4770, 5400], b: [4770, 5780] },
    { letter: "G", a: [4770, 5800], b: [4770, 6180] },
  ] as PinballTarget[],
  /** The S-O-S lanes. */
  lanes: [
    { x: 2075, y: 1000 },
    { x: 2750, y: 1000 },
    { x: 3425, y: 1000 },
  ] as PinballLane[],
  /** The breach in the ship's hull: a hole that holds the ball, then kicks it out. */
  breach: { x: 2750, y: 5300, r: 230 },
  /** The spinner, up the left orbit: a ball through it spins it, faster for a faster ball. */
  spinner: { x: 450, y: 3100, r: 240 },
  ramps: RAMPS,
  /** Where the orbit is counted: high on the left, then high on the right. */
  orbit: { left: { x: 450, y: 2600 }, right: { x: 5050, y: 2600 }, r: 260 },
  flippers: [
    { side: "left", x: 1710, y: 8850, length: 920, pivotR: 170, tipR: 80, rest: 3000, up: -2700 },
    { side: "right", x: 3790, y: 8850, length: 920, pivotR: 170, tipR: 80, rest: 15000, up: 20700 },
  ] as PinballFlipper[],
  /** Where a ball waits on the plunger. */
  plunger: { x: 5550, y: 9550 },
};

const FLIP_UP = 2800;
const FLIP_DOWN = 900;
const LETTERS = "ICEBERG";
/** The water the ship takes on for each thing, out of 100: full, and she sinks. */
const WATER = { ramp: 8, breach: 12, target: 2, spinner: 1 };

// ---- Rules ---------------------------------------------------------------------------------------

export interface PinballRules extends BaseRules {
  /** Balls each player gets. */
  balls: number;
  /** Seconds after a launch in which a drained ball comes back. */
  save: number;
  /** How hard the table pulls the ball down, in percent of usual. */
  pace: number;
  /** Whether nudging too often tilts the table. */
  tilt: boolean;
}

export const PINBALL_PRESETS: PinballRules[] = [
  { id: "standard", name: "Standard", balls: 3, save: 10, pace: 100, tilt: true },
  { id: "gentle", name: "Gentle", balls: 5, save: 20, pace: 80, tilt: false },
  { id: "fast", name: "Fast", balls: 3, save: 6, pace: 125, tilt: true },
  { id: "oneball", name: "One ball", balls: 1, save: 10, pace: 100, tilt: true },
];

// ---- State ---------------------------------------------------------------------------------------

export interface PinballInput {
  left: boolean;
  right: boolean;
  /** Held: the plunger pulled back. Let go to launch. */
  launch: boolean;
  /** A nudge: -1 left, 1 right, 0 none. A nudge happens when this turns from 0. */
  nudge: number;
}

export interface PinballBall {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** On the plunger, waiting. */
  ready: boolean;
  /** Held in the breach: ticks left. */
  held: number;
  /** Riding a ramp: which, and ticks along it (-1: not on one). */
  ramp: number;
  rampTick: number;
  /** Sensors it's over now (so each counts once a pass). */
  over: string[];
  /** Ticks since it last went through the left of the orbit (0: not lately). */
  orbit: number;
  /** The top lane the skill shot asks for, still to come (-1: none). */
  skill: number;
  /** Ticks it has hardly moved (not on the plunger, in the breach, on a ramp or on a flipper). */
  still: number;
}

export interface PinballState {
  rules: PinballRules;
  seats: number;
  rng: number;
  tick: number;
  phase: "play" | "over";
  /** Whose turn: the seat up, and which of their balls it is (from 1). */
  up: number;
  ball: number;
  scores: number[];
  /** Balls each seat has had. */
  played: number[];
  /** Extra balls each seat is owed. */
  extra: number[];
  balls: PinballBall[];
  nextId: number;
  flippers: { angle: number; turn: number }[];
  /** The plunger's pull, 0 to 100. */
  pull: number;
  /** Drop targets down (ICEBERG, in order). */
  down: boolean[];
  /** Times ICEBERG has been spelt this game. */
  spelt: number;
  /** The breach lit for multiball. */
  lit: boolean;
  /** Water the ship has taken on, out of 100, and how many times she's gone down this game. */
  water: number;
  sunk: number;
  /** In multiball: each ramp lit for a jackpot; both taken, and the breach is a super jackpot. */
  rampLit: boolean[];
  superLit: boolean;
  /** The last ramp made, and when: the other one soon after is a combo. */
  lastRamp: number;
  lastRampAt: number;
  rampCombo: number;
  /** Top lanes lit. */
  lanes: boolean[];
  bonusX: number;
  /** This ball's bonus, before its multiplier. */
  bonus: number;
  /** Multiball on (more than one ball in play since it started). */
  multiball: boolean;
  /** Ticks left in which a drained ball comes back. */
  saveLeft: number;
  /** The tilt meter, and whether the table has tilted this ball. */
  tiltMeter: number;
  tilted: boolean;
  /** Inputs last tick (for the plunger let go, flipper presses, nudges). */
  was: PinballInput[];
  /** Orbits in a row (each one inside a few seconds of the last), and when the last was. */
  combo: number;
  comboAt: number;
  /** Words across the middle for a moment. */
  banner: { text: string; until: number } | null;
  /** Ticks to wait between balls (the bonus being counted). */
  pause: number;
  events: ArcadeEvent[];
}

const IDLE: PinballInput = { left: false, right: false, launch: false, nudge: 0 };
const clamp = (n: number, low: number, high: number) => (n < low ? low : n > high ? high : n);
const rnd = (n: number) => Math.round(n) + 0;
const unit = (n: number) => rnd(n / S);

function safeInput(given: unknown): PinballInput {
  const g = (given && typeof given === "object" ? given : {}) as Partial<PinballInput>;
  const nudge = g.nudge === -1 || g.nudge === 1 ? g.nudge : 0;
  return { left: g.left === true, right: g.right === true, launch: g.launch === true, nudge };
}

const say = (s: PinballState, kind: string, x: number, y: number, more: Partial<ArcadeEvent> = {}) => s.events.push({ kind, x: rnd(x), y: rnd(y), ...more });

function award(s: PinballState, points: number, x: number, y: number, kind?: string, more: Partial<ArcadeEvent> = {}) {
  if (s.tilted) return;
  s.scores[s.up] = s.scores[s.up]! + points;
  if (kind) say(s, kind, x, y, { seat: s.up, amount: points, ...more });
}

function banner(s: PinballState, text: string, seconds = 2) {
  s.banner = { text, until: s.tick + RATE * seconds };
}

/** A new ball on the plunger for the player up. */
function serve(s: PinballState) {
  const { x, y } = PINBALL_TABLE.plunger;
  s.balls.push({ id: s.nextId++, x: x * S, y: y * S, vx: 0, vy: 0, ready: true, held: 0, ramp: -1, rampTick: 0, over: [], orbit: 0, skill: -1, still: 0 });
  s.pull = 0;
}

/** A ball let go from the plunger (or kicked out of the lane in multiball): up the lane. */
function launch(s: PinballState, ball: PinballBall, pull: number) {
  ball.ready = false;
  ball.vy = -rnd((260 + 4.4 * pull) * S);
  ball.vx = 0;
  // The skill shot: the lane lit as it goes, rolled through first, is worth a lot.
  if (s.saveLeft === 0 && !s.multiball) ball.skill = Math.floor(s.tick / 20) % 3;
  s.saveLeft = s.rules.save * RATE;
  say(s, "launch", ball.x / S, ball.y / S, { amount: pull, seat: s.up });
}

// ---- Collisions ----------------------------------------------------------------------------------

/**
 * The ball against a segment (radius `wide` round it): pushed out, and its speed off the surface
 * (moving at sx, sy where it touches) bounced back by `bounce` percent. Returns the speed it came in at, or -1.
 */
function hitSegment(ball: PinballBall, ax: number, ay: number, bx: number, by: number, wideA: number, wideB: number, bounce: number, sx = 0, sy = 0, oneWay = false): number {
  const ex = bx - ax;
  const ey = by - ay;
  const len2 = ex * ex + ey * ey;
  let t = len2 > 0 ? ((ball.x - ax) * ex + (ball.y - ay) * ey) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + ex * t;
  const cy = ay + ey * t;
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const reach = R + wideA + (wideB - wideA) * t;
  const d2 = dx * dx + dy * dy;
  if (d2 >= reach * reach) return -1;
  if (oneWay && ball.vy <= 0) return -1;
  const d = Math.sqrt(d2) || 1;
  const nx = dx / d;
  const ny = dy / d;
  ball.x = cx + nx * reach;
  ball.y = cy + ny * reach;
  const rx = ball.vx - sx;
  const ry = ball.vy - sy;
  const into = rx * nx + ry * ny;
  if (into >= 0) return 0;
  // Off the surface: the speed into it bounced back, along it a touch slowed.
  const tx = rx - into * nx;
  const ty = ry - into * ny;
  ball.vx = sx + tx * 0.985 - (into * bounce * nx) / 100;
  ball.vy = sy + ty * 0.985 - (into * bounce * ny) / 100;
  return -into;
}

/** A flipper's two ends now: the pivot and the tip, in sixteenths. */
function flipperEnds(f: PinballFlipper, angle: number): [number, number, number, number] {
  const [dx, dy] = direction(((rnd(angle) % 36000) + 36000) % 36000);
  return [f.x * S, f.y * S, (f.x + dx * f.length) * S, (f.y + dy * f.length) * S];
}

const RAD = Math.PI / 18000;

function collide(s: PinballState, ball: PinballBall, part: number) {
  const T = PINBALL_TABLE;
  for (const w of T.walls) {
    const into = hitSegment(ball, w.a[0] * S, w.a[1] * S, w.b[0] * S, w.b[1] * S, w.rubber ? 40 * S : 0, w.rubber ? 40 * S : 0, w.bounce, 0, 0, w.oneWay);
    if (into > 0 && w.kick && into > 30 * S) {
      // A slingshot: kicked away from its face.
      const ex = w.b[0] - w.a[0];
      const ey = w.b[1] - w.a[1];
      const len = Math.sqrt(ex * ex + ey * ey);
      const side = w.sling === "left" ? 1 : -1;
      ball.vx += ((-ey / len) * side * -1 * w.kick * S) | 0;
      ball.vy += ((ex / len) * side * -1 * w.kick * S) | 0;
      award(s, 10, ball.x / S, ball.y / S, "sling", { text: w.sling });
      s.bonus += 10;
    } else if (into > 60 * S && part === 0) say(s, "thud", ball.x / S, ball.y / S, { amount: Math.min(100, rnd(into / S / 4)) });
  }
  for (const b of T.bumpers) {
    const dx = ball.x - b.x * S;
    const dy = ball.y - b.y * S;
    const reach = R + b.r * S;
    const d2 = dx * dx + dy * dy;
    if (d2 < reach * reach) {
      const d = Math.sqrt(d2) || 1;
      const nx = dx / d;
      const ny = dy / d;
      ball.x = b.x * S + nx * reach;
      ball.y = b.y * S + ny * reach;
      const into = ball.vx * nx + ball.vy * ny;
      // A pop bumper fires: the ball goes off it at no less than a good speed, never quite the same.
      const out = Math.max((270 + Math.floor(nextRandom(s)() * 70)) * S, -into * 0.8);
      ball.vx = ball.vx - into * nx + nx * out - nx * Math.max(0, -into) * 0;
      ball.vy = ball.vy - into * ny + ny * out;
      award(s, 100, b.x, b.y, "bumper", { amount: 100 });
      s.bonus += 25;
    }
  }
  s.down.forEach((isDown, i) => {
    if (isDown) return;
    const t = T.targets[i]!;
    const into = hitSegment(ball, t.a[0] * S, t.a[1] * S, t.b[0] * S, t.b[1] * S, 30 * S, 30 * S, 35);
    if (into > 20 * S) {
      s.down[i] = true;
      award(s, 750, (t.a[0] + t.b[0]) / 2, (t.a[1] + t.b[1]) / 2, "target", { text: t.letter });
      s.bonus += 500;
      if (s.down.every(Boolean)) spelt(s);
    }
  });
  T.flippers.forEach((f, i) => {
    const fl = s.flippers[i]!;
    const [ax, ay, bx, by] = flipperEnds(f, fl.angle);
    // Where the flipper's surface is going: its turn (a tick's worth, in parts), times how far out.
    const w = s.tilted ? 0 : (fl.turn * RAD) / 1;
    const ex = (bx - ax) / (f.length * S);
    const ey = (by - ay) / (f.length * S);
    const along = clamp(((ball.x - ax) * ex + (ball.y - ay) * ey) / S, 0, f.length);
    const px = (ax + ex * along * S - ax) / 1;
    const py = (ay + ey * along * S - ay) / 1;
    const into = hitSegment(ball, ax, ay, bx, by, f.pivotR * S, f.tipR * S, 55, -w * py, w * px);
    if (into > 120 * S && fl.turn !== 0 && part % 4 === 0) say(s, "flip-hit", ball.x / S, ball.y / S, { amount: rnd(into / S) });
  });
}

/** ICEBERG spelt: the breach lit for multiball, the targets back up. */
function spelt(s: PinballState) {
  s.spelt++;
  s.lit = true;
  s.down = s.down.map(() => false);
  award(s, 10_000 * s.spelt, PINBALL_TABLE.breach.x, PINBALL_TABLE.breach.y, "spelt", { text: "ICEBERG" });
  banner(s, "ICEBERG AHEAD! Hit the breach");
}

/** Water into the ship; full, and she goes down: a big award, and the first time, an extra ball. */
function flood(s: PinballState, much: number) {
  if (s.tilted) return;
  s.water += much;
  if (s.water < 100) return;
  s.water = 0;
  s.sunk++;
  const worth = 100_000 * s.sunk;
  award(s, worth, 2750, 5300, "sunk", { amount: worth, text: "She's going down!" });
  banner(s, s.sunk === 1 ? "TITANIC SUNK! Extra ball" : "TITANIC SUNK!", 3);
  if (s.sunk === 1) s.extra[s.up] = s.extra[s.up]! + 1;
}

/** A ball up a ramp: its points, a combo with the other ramp, the water, and in multiball a jackpot. */
function rampMade(s: PinballState, i: number) {
  const ramp = PINBALL_TABLE.ramps[i]!;
  const [x, y] = ramp.path[3]!;
  s.rampCombo = s.lastRamp >= 0 && s.lastRamp !== i && s.tick - s.lastRampAt < RATE * 5 ? s.rampCombo + 1 : 1;
  s.lastRamp = i;
  s.lastRampAt = s.tick;
  const worth = 5000 * s.rampCombo;
  award(s, worth, x, y, "ramp", { amount: worth, level: s.rampCombo, text: s.rampCombo > 1 ? `Ramp combo ×${s.rampCombo}` : ramp.side === "left" ? "Iceberg ramp" : "Funnel ramp" });
  s.bonus += 1500;
  flood(s, WATER.ramp);
  if (s.multiball && s.rampLit[i]) {
    s.rampLit[i] = false;
    const jackpot = 25_000 * Math.max(1, s.spelt);
    award(s, jackpot, x, y, "jackpot", { amount: jackpot, text: "Jackpot!" });
    banner(s, "Jackpot!");
    if (s.rampLit.every((lit) => !lit)) {
      s.superLit = true;
      banner(s, "Super jackpot at the breach!");
    }
  }
}

// ---- A tick --------------------------------------------------------------------------------------

function sensors(s: PinballState, ball: PinballBall) {
  const T = PINBALL_TABLE;
  const bx = ball.x / S;
  const by = ball.y / S;
  const near = (x: number, y: number, r: number) => (bx - x) * (bx - x) + (by - y) * (by - y) < r * r;
  const now: string[] = [];
  T.lanes.forEach((lane, i) => {
    if (!near(lane.x, lane.y, 220)) return;
    now.push(`lane${i}`);
    if (ball.over.includes(`lane${i}`)) return;
    if (ball.skill === i) {
      award(s, 25_000, lane.x, lane.y, "skill", { text: "Skill shot!" });
      banner(s, "Skill shot!");
    }
    ball.skill = -1;
    if (!s.lanes[i]) {
      s.lanes[i] = true;
      award(s, 1000, lane.x, lane.y, "lane", { level: i });
      if (s.lanes.every(Boolean)) {
        s.lanes = s.lanes.map(() => false);
        s.bonusX = Math.min(5, s.bonusX + 1);
        say(s, "bonus-x", lane.x, lane.y, { amount: s.bonusX, seat: s.up });
        banner(s, `Bonus ×${s.bonusX}`);
      }
    } else award(s, 250, lane.x, lane.y, "lane-again");
    s.bonus += 200;
  });
  // The orbit: in at the left going up, out at the right inside two seconds.
  if (near(T.orbit.left.x, T.orbit.left.y, T.orbit.r) && ball.vy < 0) ball.orbit = 1;
  if (ball.orbit > 0 && ++ball.orbit > RATE * 2) ball.orbit = 0;
  if (near(T.orbit.right.x, T.orbit.right.y, T.orbit.r) && ball.orbit > 0 && ball.vy > 0) {
    ball.orbit = 0;
    s.combo = s.tick - s.comboAt < RATE * 4 ? s.combo + 1 : 1;
    s.comboAt = s.tick;
    const worth = 2500 * s.combo * (s.multiball ? 2 : 1);
    award(s, worth, T.orbit.right.x, T.orbit.right.y, "orbit", { amount: worth, level: s.combo, text: s.combo > 1 ? `Orbit ×${s.combo}` : "Orbit" });
    s.bonus += 1000;
  }
  // The skill shot only counts on the way in.
  if (ball.skill >= 0 && by > 2600 && bx < 5300) ball.skill = -1;
  // The spinner, up the left orbit: spun by a ball through it, faster for a faster ball.
  const sp = T.spinner;
  if (near(sp.x, sp.y, sp.r)) {
    now.push("spinner");
    if (!ball.over.includes("spinner")) {
      const spins = clamp(rnd(Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy) / S / 25), 1, 30);
      award(s, 100 * spins, sp.x, sp.y, "spin", { amount: spins });
      s.bonus += 20 * spins;
      flood(s, WATER.spinner);
    }
  }
  // A ramp's mouth: in going up fast enough, and the ball rides it; too slow, and it meets the back.
  T.ramps.forEach((ramp, i) => {
    const m = ramp.mouth;
    if (bx > m.x1 + 120 && bx < m.x2 - 120 && by > m.y1 + 40 && by < m.y2 && ball.vy < -RAMP_SPEED * S) {
      ball.ramp = i;
      ball.rampTick = 0;
      ball.vx = 0;
      ball.vy = 0;
      say(s, "ramp-up", bx, by, { level: i });
    }
  });
  // The breach in the hull: a slow-enough ball drops in.
  const c = T.breach;
  if (ball.held === 0 && ball.ramp < 0 && near(c.x, c.y, c.r - 80)) {
    const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy) / S;
    if (speed < 300) {
      ball.held = RATE + RATE / 2;
      ball.x = c.x * S;
      ball.y = c.y * S;
      ball.vx = 0;
      ball.vy = 0;
      flood(s, WATER.breach);
      if (s.multiball && s.superLit) {
        s.superLit = false;
        s.rampLit = s.rampLit.map(() => true);
        const jackpot = 100_000 * Math.max(1, s.spelt);
        award(s, jackpot, c.x, c.y, "super", { text: "Super jackpot!", amount: jackpot });
        banner(s, "SUPER JACKPOT!");
      } else if (s.multiball) award(s, 5000, c.x, c.y, "breach");
      else if (s.lit) {
        s.lit = false;
        s.multiball = true;
        s.rampLit = s.rampLit.map(() => true);
        s.superLit = false;
        award(s, 20_000, c.x, c.y, "multiball", { text: "Sink the Titanic!" });
        banner(s, "SINK THE TITANIC!", 3);
        // Two more balls: one up the plunger lane, one out of the breach after this one.
        for (let i = 0; i < 2; i++) {
          const { x, y } = T.plunger;
          const more: PinballBall = { id: s.nextId++, x: (i ? c.x : x) * S, y: (i ? c.y : y) * S, vx: 0, vy: 0, ready: false, held: i ? RATE * 2 + RATE / 2 : 0, ramp: -1, rampTick: 0, over: [], orbit: 0, skill: -1, still: 0 };
          if (!i) more.vy = -rnd(620 * S);
          s.balls.push(more);
        }
        s.saveLeft = Math.max(s.saveLeft, RATE * 12);
      } else award(s, 5000, c.x, c.y, "breach");
      s.bonus += 2000;
    }
  }
  ball.over = now;
}

function endOfBall(s: PinballState) {
  const T = PINBALL_TABLE;
  const bonus = s.tilted ? 0 : s.bonus * s.bonusX;
  if (bonus) {
    s.scores[s.up] = s.scores[s.up]! + bonus;
    say(s, "bonus", T.plunger.x / 2, 6000, { seat: s.up, amount: bonus, text: `Bonus ${bonus.toLocaleString("en-US")}${s.bonusX > 1 ? ` (×${s.bonusX})` : ""}` });
  }
  say(s, "drain", 2750, 9800, { seat: s.up });
  s.played[s.up] = s.played[s.up]! + 1;
  // Bonus multiplier, lanes and the tilt go with the ball; the targets, the lit breach and the water stay.
  s.bonus = 0;
  s.bonusX = 1;
  s.lanes = s.lanes.map(() => false);
  s.tilted = false;
  s.tiltMeter = 0;
  s.multiball = false;
  s.superLit = false;
  s.rampLit = s.rampLit.map(() => false);
  s.combo = 0;
  s.rampCombo = 0;
  s.lastRamp = -1;
  // An extra ball: the same player again.
  if (s.extra[s.up]! > 0) {
    s.extra[s.up] = s.extra[s.up]! - 1;
    s.played[s.up] = s.played[s.up]! - 1;
    banner(s, "Shoot again!");
  } else {
    // The next player with balls left, round the table.
    let next = -1;
    for (let k = 1; k <= s.seats; k++) {
      const seat = (s.up + k) % s.seats;
      if (s.played[seat]! < s.rules.balls) {
        next = seat;
        break;
      }
    }
    if (next < 0) {
      s.phase = "over";
      say(s, "over", 2750, 5000);
      return;
    }
    if (next !== s.up || s.seats > 1) {
      s.up = next;
    }
    s.ball = s.played[s.up]! + 1;
    banner(s, s.seats > 1 ? `${who(s.up)}: ball ${s.ball}` : `Ball ${s.ball}`);
  }
  s.pause = RATE;
}

/** Where along a ramp's path a ball is, `at` from 0 (its mouth) to 1 (where it comes down): x, y and height. */
export function rampAt(ramp: PinballRamp, at: number): [number, number, number] {
  const path = ramp.path;
  const f = clamp(at, 0, 1) * (path.length - 1);
  const i = Math.min(path.length - 2, Math.floor(f));
  const k = f - i;
  const a = path[i]!;
  const b = path[i + 1]!;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function step(s: PinballState, inputs: readonly (PinballInput | null | undefined)[]) {
  if (s.phase === "over") return;
  s.tick++;
  s.events = [];
  if (s.banner && s.tick >= s.banner.until) s.banner = null;
  const input = safeInput(inputs[s.up] ?? IDLE);
  const was = s.was[s.up] ?? IDLE;
  const T = PINBALL_TABLE;
  // Between balls: the bonus counted, then the next ball on the plunger.
  if (s.pause > 0) {
    if (--s.pause === 0) serve(s);
    s.was = Array.from({ length: s.seats }, (_, seat) => safeInput(inputs[seat] ?? IDLE));
    return;
  }
  // The flippers: up while held (dead on a tilt), down when let go.
  T.flippers.forEach((f, i) => {
    const fl = s.flippers[i]!;
    const held = !s.tilted && (f.side === "left" ? input.left : input.right);
    const pressed = held && !(f.side === "left" ? was.left : was.right);
    const target = held ? f.up : f.rest;
    const way = Math.sign(target - fl.angle);
    const speed = held ? FLIP_UP : FLIP_DOWN;
    const turn = way * Math.min(speed, Math.abs(target - fl.angle));
    fl.turn = turn;
    if (pressed) {
      say(s, "flip", f.x, f.y, { text: f.side });
      // A flipper press moves the lit top lanes round (lane change), as on a real table.
      if (f.side === "left") s.lanes = [s.lanes[1]!, s.lanes[2]!, s.lanes[0]!];
      else s.lanes = [s.lanes[2]!, s.lanes[0]!, s.lanes[1]!];
    }
  });
  // The plunger: pulled back while held, the ball let go when it is. Left ten seconds, the
  // machine launches it itself.
  const waiting = s.balls.find((b) => b.ready);
  if (waiting) {
    waiting.still++;
    if (waiting.still > RATE * 10 && !input.launch) {
      launch(s, waiting, 50 + Math.floor(nextRandom(s)() * 30));
      s.pull = 0;
    } else if (input.launch) s.pull = Math.min(100, s.pull + 2);
    else if (was.launch && s.pull > 0) {
      launch(s, waiting, s.pull);
      s.pull = 0;
    }
  }
  // A nudge: every ball shoved a little; too many too soon and the table tilts.
  if (input.nudge !== 0 && was.nudge === 0 && !s.tilted) {
    for (const ball of s.balls) {
      if (ball.ready || ball.held) continue;
      ball.vx += input.nudge * 70 * S;
      ball.vy -= 35 * S;
    }
    say(s, "nudge", 2750, 9000, { amount: input.nudge });
    if (s.rules.tilt) {
      s.tiltMeter += 45;
      if (s.tiltMeter > 100) {
        s.tilted = true;
        banner(s, "TILT", 3);
        say(s, "tilt", 2750, 5000, { seat: s.up });
      } else if (s.tiltMeter > 55) say(s, "warning", 2750, 5000, { text: "Danger" });
    }
  }
  if (s.tiltMeter > 0) s.tiltMeter--;
  if (s.saveLeft > 0) s.saveLeft--;
  if (s.tick - s.comboAt > RATE * 4) s.combo = 0;
  const gravity = (2.8 * s.rules.pace * S) / 100 / PARTS;
  const fast = TOP_SPEED * S;
  for (let part = 0; part < PARTS; part++) {
    T.flippers.forEach((f, i) => {
      const fl = s.flippers[i]!;
      fl.angle += fl.turn / PARTS;
    });
    for (const ball of s.balls) {
      if (ball.ready) continue;
      if (ball.held > 0 || ball.ramp >= 0) continue;
      ball.vy += gravity;
      const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
      if (speed > fast) {
        ball.vx = (ball.vx * fast) / speed;
        ball.vy = (ball.vy * fast) / speed;
      }
      ball.x += ball.vx / PARTS;
      ball.y += ball.vy / PARTS;
      collide(s, ball, part);
    }
    // Two balls knock each other apart.
    for (let i = 0; i < s.balls.length; i++)
      for (let j = i + 1; j < s.balls.length; j++) {
        const a = s.balls[i]!;
        const b = s.balls[j]!;
        if (a.ready || b.ready || a.held || b.held || a.ramp >= 0 || b.ramp >= 0) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 4 * R * R || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const push = (2 * R - d) / 2;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          a.vx += rel * nx;
          a.vy += rel * ny;
          b.vx -= rel * nx;
          b.vy -= rel * ny;
        }
      }
  }
  T.flippers.forEach((f, i) => {
    const fl = s.flippers[i]!;
    fl.angle = rnd(fl.angle);
  });
  for (const ball of s.balls) {
    ball.x = rnd(ball.x);
    ball.y = rnd(ball.y);
    ball.vx = rnd(ball.vx);
    ball.vy = rnd(ball.vy);
    // On a ramp: along it, and off the end onto the inlane it comes down to.
    if (ball.ramp >= 0) {
      const ramp = PINBALL_TABLE.ramps[ball.ramp]!;
      const [x, y] = rampAt(ramp, ++ball.rampTick / ramp.ticks);
      ball.x = rnd(x * S);
      ball.y = rnd(y * S);
      if (ball.rampTick >= ramp.ticks) {
        const done = ball.ramp;
        ball.ramp = -1;
        ball.x = ramp.exit.x * S;
        ball.y = ramp.exit.y * S;
        ball.vx = ramp.exit.vx * S;
        ball.vy = ramp.exit.vy * S;
        rampMade(s, done);
      }
      continue;
    }
    if (ball.held > 0) {
      // Held in the breach, then kicked out.
      if (--ball.held === 0) {
        // Down toward the left flipper, never quite the same way, as a real kick-out feeds a flipper.
        const spread = Math.floor(nextRandom(s)() * 60) - 30;
        ball.vx = (-45 + spread) * S;
        ball.vy = 150 * S;
        ball.y += (PINBALL_TABLE.breach.r + 40) * S;
        say(s, "kick", ball.x / S, ball.y / S);
      }
      continue;
    }
    if (ball.ready) continue;
    sensors(s, ball);
    // Ball search, as a real machine does it: a ball stopped somewhere off the flippers for five
    // seconds is kicked loose.
    const onFlipper = ball.y > 8000 * S && ball.x > 1100 * S && ball.x < 4400 * S;
    ball.still = Math.abs(ball.vx) + Math.abs(ball.vy) < 6 * S && !onFlipper ? ball.still + 1 : 0;
    if (ball.still > RATE * 5) {
      ball.still = 0;
      ball.vy = -120 * S;
      ball.vx = (ball.x < 2750 * S ? 60 : -60) * S;
      say(s, "search", ball.x / S, ball.y / S);
    }
  }
  // Drained balls: gone, or (in the ball save) back on the plunger.
  const drained = s.balls.filter((b) => b.y > DRAIN_Y * S);
  if (drained.length) {
    s.balls = s.balls.filter((b) => b.y <= DRAIN_Y * S);
    for (const ball of drained) {
      if (s.saveLeft > 0 && !s.tilted && s.balls.length === 0) {
        say(s, "saved", ball.x / S, DRAIN_Y - 400, { seat: s.up, text: "Ball saved" });
        banner(s, "Ball saved");
        serve(s);
        // Saved balls go straight back up.
        const back = s.balls[s.balls.length - 1]!;
        back.ready = false;
        back.vy = -rnd(560 * S);
      } else say(s, "lost", ball.x / S, DRAIN_Y - 400, { seat: s.up });
    }
    if (s.multiball && s.balls.length <= 1) {
      s.multiball = false;
      say(s, "multiball-over", 2750, 5000);
    }
    if (s.balls.length === 0) endOfBall(s);
  }
  s.was = Array.from({ length: s.seats }, (_, seat) => safeInput(inputs[seat] ?? IDLE));
}

// ---- What's seen ---------------------------------------------------------------------------------

const TONES = ["blue", "red", "green", "gold"];

function view(s: PinballState): ArcadeView {
  const T = PINBALL_TABLE;
  const things: ArcadeThing[] = [];
  // A ball, with its height off the playfield (`level`) while it rides a ramp.
  for (const ball of s.balls) {
    const ramp = ball.ramp >= 0 ? T.ramps[ball.ramp]! : null;
    const lift = ramp ? rnd(rampAt(ramp, ball.rampTick / ramp.ticks)[2]) : 0;
    things.push({ id: 1000 + ball.id, kind: "ball", x: unit(ball.x), y: unit(ball.y), r: PINBALL_BALL, tone: "silver", ...(ball.held ? { mark: "held" } : ramp ? { mark: "ramp", level: lift } : {}) });
  }
  T.flippers.forEach((f, i) => things.push({ id: 10 + i, kind: "flipper", x: f.x, y: f.y, r: f.pivotR, core: f.tipR, range: f.length, angle: ((s.flippers[i]!.angle % 36000) + 36000) % 36000, tone: TONES[s.up % TONES.length]!, ...(s.tilted ? { ghost: true } : {}) }));
  T.targets.forEach((t, i) => things.push({ id: 20 + i, kind: "target", x: rnd((t.a[0] + t.b[0]) / 2), y: rnd((t.a[1] + t.b[1]) / 2), r: 225, label: t.letter, ...(s.down[i] ? { mark: "down" } : {}) }));
  T.lanes.forEach((l, i) => things.push({ id: 30 + i, kind: "lane", x: l.x, y: l.y, r: 110, ...(s.lanes[i] ? { mark: "lit" } : {}), ...(s.balls.some((b) => b.skill === i) ? { label: "skill" } : {}) }));
  things.push({ id: 40, kind: "breach", x: T.breach.x, y: T.breach.y, r: T.breach.r, level: s.water, ...(s.lit ? { mark: "lit" } : s.superLit ? { mark: "super" } : {}) });
  T.ramps.forEach((ramp, i) => things.push({ id: 50 + i, kind: "ramp", x: rnd((ramp.mouth.x1 + ramp.mouth.x2) / 2), y: ramp.mouth.y2, r: 250, label: ramp.side, ...(s.multiball && s.rampLit[i] ? { mark: "jackpot" } : s.lastRamp >= 0 && s.lastRamp !== i && s.tick - s.lastRampAt < RATE * 5 ? { mark: "combo" } : {}) }));
  things.push({ id: 41, kind: "plunger", x: T.plunger.x, y: T.plunger.y + PINBALL_BALL, r: 120, level: s.pull });
  return {
    game: "pinball",
    tick: s.tick,
    rate: RATE,
    seats: s.seats,
    field: PINBALL_FIELD,
    things,
    pilots: Array.from({ length: s.seats }, (_, seat) => ({
      seat,
      playing: s.phase !== "over" && seat === s.up,
      score: s.scores[seat]!,
      lives: Math.max(0, s.rules.balls - s.played[seat]! - (seat === s.up && s.phase !== "over" ? 1 : 0)) + s.extra[seat]!,
      stats: [
        { key: "ball", label: "Ball", value: seat === s.up ? s.ball : Math.min(s.rules.balls, s.played[seat]! + 1), max: s.rules.balls },
        ...(seat === s.up ? [{ key: "bonusx", label: "Bonus ×", value: s.bonusX, max: 5 }, { key: "water", label: "Water", value: s.water, max: 100 }, { key: "tilt", label: "Tilt", value: s.tiltMeter, max: 100 }] : []),
      ],
    })),
    score: Math.max(...s.scores),
    stage: s.phase === "over" ? "Game over" : s.seats > 1 ? `${who(s.up)} · ball ${s.ball} of ${s.rules.balls}` : `Ball ${s.ball} of ${s.rules.balls}`,
    ...(s.banner ? { banner: s.banner.text } : s.tilted ? { banner: "TILT" } : {}),
    events: s.events,
    over: s.phase === "over",
  };
}

function summary(s: PinballState): ArcadeSummary {
  const best = Math.max(...s.scores);
  return {
    game: "pinball",
    rules: s.rules.name,
    phase: s.phase === "over" ? "over" : `ball ${s.ball}`,
    over: s.phase === "over",
    seats: s.seats,
    ticks: s.tick,
    score: best,
    scores: [...s.scores],
    scoreLine: s.seats > 1 ? s.scores.map((n, seat) => `${who(seat)} ${n.toLocaleString("en-US")}`).join(" · ") : `${best.toLocaleString("en-US")}`,
    order: s.scores.map((n, seat) => ({ n, seat })).sort((a, b) => b.n - a.n || a.seat - b.seat).map((e) => e.seat),
  };
}

// ---- The computer player -------------------------------------------------------------------------

/**
 * Flips a flipper when a ball is coming down into its reach, holds it up to catch a slow ball (a
 * better player more often), pulls the plunger back to a good strength, and nudges a ball heading
 * for an outlane now and then. Its timing slips with `sloppy`.
 */
function bot(s: PinballState, seat: number, style: PlayStyle, rand: () => number = Math.random): PinballInput {
  if (seat !== s.up || s.phase === "over") return IDLE;
  const skill = clamp(style.skill ?? 0.5, 0, 1);
  const sloppy = clamp(style.sloppy ?? 0, 0, 1);
  const T = PINBALL_TABLE;
  const was = s.was[seat] ?? IDLE;
  const input: PinballInput = { left: false, right: false, launch: false, nudge: 0 };
  // The plunger: pull back to somewhere between 70 and 95, then let go.
  if (s.balls.some((b) => b.ready)) {
    // Not the same pull every time: the same pull would send every ball the same way round.
    const want = 60 + Math.floor(25 * skill) + Math.floor(rand() * 16);
    input.launch = s.pull < want && !(was.launch === false && s.pull > 0) && rand() < 0.95;
    return input;
  }
  // Each flipper: tried out on a copy of the table. Flip (or keep holding) when holding it for the
  // next ten ticks sends a ball near it back up the table; a worse player is slower to see it.
  const near = s.balls.filter((b) => !b.ready && !b.held && b.ramp < 0 && b.y > 7000 * S && b.vy > -150 * S);
  if (near.length && !s.tilted) {
    const late = rand() < (1 - skill) * 0.45 + sloppy * 0.3;
    for (const f of T.flippers) {
      if (late) continue;
      const side = f.side;
      const close = near.some((b) => Math.abs(b.x / S - (f.x + (side === "left" ? 1 : -1) * f.length * 0.5)) < f.length * 0.75 && b.y > (f.y - 900) * S);
      if (!close) continue;
      const tryIt = structuredClone(s) as PinballState;
      const hold: PinballInput = { left: side === "left", right: side === "right", launch: false, nudge: 0 };
      const ids = new Set(near.map((b) => b.id));
      let sent = false;
      for (let k = 0; k < 10 && !sent && tryIt.phase === "play"; k++) {
        step(tryIt, Array.from({ length: tryIt.seats }, (_, i) => (i === seat ? hold : IDLE)));
        sent = tryIt.balls.some((b) => ids.has(b.id) && b.vy < -220 * S && b.y < (f.y - 250) * S);
      }
      if (sent) {
        if (side === "left") input.left = true;
        else input.right = true;
      }
    }
  }
  // A nudge for a ball heading down an outlane (the better player knows the tilt meter).
  for (const ball of s.balls) {
    const bx = ball.x / S;
    const by = ball.y / S;
    if (by > 6800 && by < 7800 && ball.vy > 0 && s.tiltMeter < 40 && rand() < 0.15 * skill) {
      if (bx < 700) input.nudge = 1;
      else if (bx > 4800 && bx < 5300) input.nudge = -1;
    }
  }
  return input;
}

// ---- Rules made safe -----------------------------------------------------------------------------

const whole = (n: unknown, low: number, high: number, or: number) => (typeof n === "number" && Number.isFinite(n) ? clamp(Math.trunc(n), low, high) : or);

function normalize(rules: unknown): PinballRules {
  const given = (rules && typeof rules === "object" ? rules : {}) as Partial<PinballRules>;
  const preset = PINBALL_PRESETS.find((p) => p.id === given.id) ?? PINBALL_PRESETS[0]!;
  return {
    id: typeof given.id === "string" ? given.id : preset.id,
    name: typeof given.name === "string" && given.name ? given.name : preset.name,
    balls: whole(given.balls, 1, 9, preset.balls),
    save: whole(given.save, 0, 30, preset.save),
    pace: whole(given.pace, 60, 150, preset.pace),
    tilt: typeof given.tilt === "boolean" ? given.tilt : preset.tilt,
  };
}

export const pinball: ArcadeGame<PinballRules, PinballState, PinballInput> = {
  id: "pinball",
  name: "Iceberg Ahead!",
  emoji: "🧊",
  category: "arcade",
  blurb: "Pinball where you're the iceberg: sink the Titanic",
  tagline: "You're the iceberg, and the unsinkable ship is going down. Ride the ramps, spell ICEBERG, hit the breach in her hull for multiball, and fill her up with water. Up to four take turns, a ball each.",
  seats: { min: 1, max: 4, default: 1 },
  teams: false,
  presets: PINBALL_PRESETS,
  fields: [
    { key: "balls", label: "Balls", hint: "Each player's", kind: "number", min: 1, max: 9 },
    { key: "save", label: "Ball save", hint: "Seconds after a launch in which a drained ball comes back", kind: "number", min: 0, max: 30 },
    { key: "pace", label: "Pace", hint: "How hard the table pulls the ball down, in percent", kind: "number", min: 60, max: 150 },
    { key: "tilt", label: "Tilt", hint: "Nudge too often and the flippers go dead for the rest of the ball", kind: "toggle" },
  ],
  normalize,
  validate(rules) {
    const problems: string[] = [];
    if (!Number.isInteger(rules.balls) || rules.balls < 1 || rules.balls > 9) problems.push("Each player has from 1 to 9 balls.");
    if (!Number.isInteger(rules.save) || rules.save < 0 || rules.save > 30) problems.push("The ball save is from 0 to 30 seconds.");
    if (!Number.isInteger(rules.pace) || rules.pace < 60 || rules.pace > 150) problems.push("The pace is from 60 to 150 percent.");
    return problems;
  },
  describe(rules) {
    return [
      `Each player has ${rules.balls === 1 ? "one ball" : `${rules.balls} balls`}; more than one player take turns, a ball each.`,
      rules.save ? `A ball that drains within ${rules.save} seconds of its launch comes back.` : "No ball save: a drained ball is gone.",
      "Knock down all seven drop targets to spell ICEBERG and light the breach in the ship's hull. Sink a ball in it, lit, for Sink the Titanic!: a three-ball multiball with a jackpot up each ramp, and a super jackpot at the breach once both are taken.",
      "Shoot the two ramps, one after the other, for a combo. Everything lets water into the ship: fill her up and she goes down, for a big award (and the first time, an extra ball).",
      "Roll through all three S-O-S lanes for the next bonus multiplier (up to ×5); the flippers move the lit lanes round. The spinner up the left orbit pays for every turn, and the orbit round the top, again and again, is a combo.",
      "Launch into the lane that's flashing for a skill shot.",
      rules.tilt ? "Nudge to save a ball, but nudge too often and the table tilts: the flippers go dead until the ball drains, and its bonus is lost." : "Nudge as much as you like: no tilt.",
    ];
  },
  controls: [
    "Left flipper: Z, the left Shift or the left arrow. Right flipper: / (slash), the right Shift or the right arrow.",
    "Launch: hold Space or the down arrow to pull the plunger back, and let go.",
    "Nudge: X (left) or . (right).",
    "On a touch screen: the left half of the screen is the left flipper, the right half the right; hold to launch.",
  ],
  rate: RATE,
  newGame(rules, seats, seed) {
    const count = clamp(Math.trunc(seats) || 1, 1, 4);
    const s: PinballState = {
      rules,
      seats: count,
      rng: seed >>> 0,
      tick: 0,
      phase: "play",
      up: 0,
      ball: 1,
      scores: Array.from({ length: count }, () => 0),
      played: Array.from({ length: count }, () => 0),
      extra: Array.from({ length: count }, () => 0),
      balls: [],
      nextId: 1,
      flippers: PINBALL_TABLE.flippers.map((f) => ({ angle: f.rest, turn: 0 })),
      pull: 0,
      down: LETTERS.split("").map(() => false),
      spelt: 0,
      lit: false,
      lanes: [false, false, false],
      bonusX: 1,
      bonus: 0,
      multiball: false,
      saveLeft: 0,
      tiltMeter: 0,
      tilted: false,
      was: Array.from({ length: count }, () => IDLE),
      combo: 0,
      comboAt: -1000,
      water: 0,
      sunk: 0,
      rampLit: [false, false],
      superLit: false,
      lastRamp: -1,
      lastRampAt: -1000,
      rampCombo: 0,
      banner: { text: count > 1 ? `${who(0)}: ball 1` : "Ball 1", until: RATE * 2 },
      pause: 0,
      events: [],
    };
    serve(s);
    return s;
  },
  idle: IDLE,
  input: safeInput,
  step,
  view,
  bot,
  summary,
};
