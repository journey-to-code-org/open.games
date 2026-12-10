// Shapestorm: a twin-stick shooter in a square arena. Move with one stick, aim with the other, and
// the guns fire where you aim. Shapes warp in from everywhere, more and faster the longer you last;
// what you bring down leaves a shard behind, and every shard you pick up puts your multiplier up one.
// One to four ships share the arena. Flying together (the default), a crew shares one multiplier,
// and a pilot whose last ship is gone leaves a wreck a crewmate can bring back by staying beside it.
//
// The shapes:
//   - Drifter: wanders, and bounces off the walls. Harmless unless you fly into it.
//   - Chaser: comes straight for the nearest ship, quicker the longer the game goes.
//   - Dodger: comes for you too, and steps aside from shots coming its way.
//   - Splitter: takes two hits, and breaks into three spinners that wheel in fast.
//   - Well: sits and pulls: ships, shapes and shards towards it. It swallows the shapes it pulls
//     in and grows, and when it's swallowed too many it bursts into spinners. Worth a lot to shoot down.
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

export const SHAPESTORM_FIELD = { width: 6000, height: 6000 };
/** The furthest a ship flies in a tick, in any direction. */
export const SHAPESTORM_SPEED = 50;
/** No aim: the guns are quiet. */
export const SHAPESTORM_NO_AIM = -1;
/** The shapes. */
export const SHAPESTORM_SHAPES = ["drifter", "chaser", "dodger", "splitter", "spinner", "well"] as const;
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
const SHOT_SPEED = 120;
const SHOT_LIFE = 60;
const FIRE_EVERY = 5;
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
/** Shapes swallowed by a well before it bursts. */
const WELL_BURST = 12;

export interface ShapestormRules extends BaseRules {
  /** Ships each pilot starts with. */
  lives: number;
  /** Bombs each pilot starts with. */
  bombs: number;
  /** How fast the shapes move, as a percentage. */
  pace: number;
  /** A crew flies together: one multiplier for everyone, and a pilot out of ships can be brought back by a crewmate. Alone, it changes nothing. */
  together: boolean;
  /** Extra ships and bombs with the score: a ship at 100,000, 250,000 and on, each two and a half times the last; a bomb at 150,000, then three times the last each time. */
  extras: boolean;
}

export const SHAPESTORM_PRESETS: ShapestormRules[] = [
  { id: "standard", name: "Standard", lives: 3, bombs: 3, pace: 100, together: true, extras: true },
  { id: "gentle", name: "Gentle", lives: 5, bombs: 5, pace: 80, together: true, extras: true },
  { id: "frantic", name: "Frantic", lives: 3, bombs: 2, pace: 125, together: true, extras: true },
  { id: "onelife", name: "One life", lives: 1, bombs: 3, pace: 100, together: true, extras: false },
];

/** What a pilot's controls are doing during a tick. */
export interface ShapestormInput {
  /** How far to move this tick, in field units: up to `SHAPESTORM_SPEED` in any direction. */
  dx: number;
  dy: number;
  /** Where the guns point, in hundredths of a degree (0 along +x, 9000 down), or `SHAPESTORM_NO_AIM` to hold fire. */
  aim: number;
  /** A bomb goes off when this turns from false to true. */
  bomb: boolean;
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
}

interface Shot {
  id: number;
  seat: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

interface Foe {
  id: number;
  kind: ShapestormShape;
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
  /** A drifter's heading, a spinner's wheel, a well's swallowed count. */
  a: number;
}

interface Shard {
  id: number;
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
  /** Ticks until the next lot of shapes warps in. */
  spawnCool: number;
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
  return { dx, dy, aim, bomb: g.bomb === true };
}

const FOES: Record<ShapestormShape, { r: number; hp: number; worth: number; tone: string }> = {
  drifter: { r: 170, hp: 1, worth: 25, tone: "purple" },
  chaser: { r: 180, hp: 1, worth: 50, tone: "blue" },
  dodger: { r: 190, hp: 1, worth: 100, tone: "green" },
  splitter: { r: 230, hp: 2, worth: 100, tone: "pink" },
  spinner: { r: 110, hp: 1, worth: 50, tone: "pink" },
  well: { r: 300, hp: 14, worth: 1000, tone: "red" },
};

const rank = (s: ShapestormState) => s.level - 1;
/** A speed for a shape, by the game's pace and how far it's got. */
const speed = (s: ShapestormState, base: number, perLevel: number, most: number) => rnd((Math.min(most, base + perLevel * rank(s)) * s.rules.pace) / 100);
const flying = (p: Pilot) => !p.out && p.down === 0;
const crewScore = (s: ShapestormState) => s.pilots.reduce((sum, p) => sum + p.score, 0);
/** Flying as a crew: one multiplier, and rescues. */
const together = (s: ShapestormState) => s.rules.together && s.seats > 1;
const multOf = (s: ShapestormState, p: Pilot) => (together(s) ? s.teamMult : p.mult);
const startAt = (seat: number, seats: number): [number, number] => (seats === 1 ? [W / 2, H / 2] : [[2000, 2000], [4000, 4000], [4000, 2000], [2000, 4000]][seat] as [number, number]);

function say(s: ShapestormState, kind: string, x: number, y: number, more: Partial<ArcadeEvent> = {}) {
  s.events.push({ kind, x, y, ...more });
}

function nearestPilot(s: ShapestormState, x: number, y: number): Pilot | null {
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

function add(s: ShapestormState, kind: ShapestormShape, x: number, y: number) {
  if (s.foes.length >= MAX_FOES) return;
  const base = FOES[kind];
  const r = base.r;
  s.foes.push({ id: s.nextId++, kind, x: clamp(rnd(x), r, W - r), y: clamp(rnd(y), r, H - r), vx: 0, vy: 0, r, hp: base.hp, max: base.hp, worth: base.worth, t: 0, warp: kind === "spinner" ? 0 : WARP_TICKS, a: 0 });
}

/** Somewhere at least `gap` from every ship (or as far as can be found). */
function clearSpot(s: ShapestormState, rand: () => number, gap: number): [number, number] {
  let best: [number, number] = [300, 300];
  let bestD = -1;
  for (let i = 0; i < 12; i++) {
    const x = 300 + Math.floor(rand() * (W - 600));
    const y = 300 + Math.floor(rand() * (H - 600));
    let near = Infinity;
    for (const p of s.pilots) if (flying(p)) near = Math.min(near, Math.sqrt((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y)));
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
function spawnWave(s: ShapestormState) {
  const rand = nextRandom(s);
  const r = rank(s);
  const roll = rand();
  const wells = s.foes.filter((f) => f.kind === "well").length;
  if (r >= 1 && wells < Math.min(3, 1 + Math.floor(r / 3)) && roll < 0.12) {
    const [x, y] = clearSpot(s, rand, 2200);
    add(s, "well", x, y);
  } else if (r >= 1 && roll < 0.35) {
    // A swarm from every corner at once.
    const kind = rand() < 0.5 ? "chaser" : r >= 2 ? "dodger" : "drifter";
    const each = Math.min(6, 1 + Math.floor(r / 2));
    for (const [cx, cy] of [[400, 400], [W - 400, 400], [400, H - 400], [W - 400, H - 400]] as const) for (let i = 0; i < each; i++) add(s, kind, cx + (i % 3) * 180, cy + Math.floor(i / 3) * 180);
  } else if (r >= 2 && roll < 0.5) {
    // A ring round one of the ships: don't stand still.
    const live = s.pilots.filter(flying);
    const p = live[Math.floor(rand() * live.length)];
    if (p) {
      const count = Math.min(14, 6 + r);
      for (let i = 0; i < count; i++) {
        const [cx, cy] = direction(Math.floor((36000 * i) / count));
        add(s, "chaser", p.x + rnd(cx * 1700), p.y + rnd(cy * 1700));
      }
    }
  } else {
    const count = Math.min(14, 2 + r + Math.floor(rand() * (2 + r)));
    for (let i = 0; i < count; i++) {
      const [x, y] = clearSpot(s, rand, 1600);
      add(s, pickShape(s, rand), x, y);
    }
  }
  s.spawnCool = Math.max(45, 160 - r * 14) + Math.floor(rand() * 60);
}

function dropShards(s: ShapestormState, x: number, y: number, count: number) {
  const rand = nextRandom(s);
  for (let i = 0; i < count && s.shards.length < MAX_SHARDS; i++) {
    const [dx, dy] = direction(Math.floor(rand() * 36000));
    const push = count > 1 ? 10 + Math.floor(rand() * 14) : 0;
    s.shards.push({ id: s.nextId++, x, y, vx: rnd(dx * push), vy: rnd(dy * push), life: SHARD_LIFE });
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
  say(s, f.kind === "well" ? "big-boom" : "boom", f.x, f.y, { tone: FOES[f.kind].tone, ...(p && seat !== null ? { seat, amount: gained, text: `+${points(gained)}` } : {}) });
  if (p) dropShards(s, f.x, f.y, f.kind === "well" ? 10 : 1);
  if (f.kind === "splitter") {
    // Three spinners, wheeling out from where it was.
    for (let i = 0; i < 3; i++) {
      const [dx, dy] = direction(i * 12000 + (s.tick % 12000));
      add(s, "spinner", f.x + rnd(dx * 220), f.y + rnd(dy * 220));
      const spun = s.foes[s.foes.length - 1];
      if (spun?.kind === "spinner") spun.a = i * 12000;
    }
  }
}

function moveFoe(s: ShapestormState, f: Foe) {
  f.t++;
  if (f.warp > 0) {
    f.warp--;
    return;
  }
  const target = nearestPilot(s, f.x, f.y);
  const rand = nextRandom(s);
  switch (f.kind) {
    case "drifter": {
      if (f.t % 40 === 1) f.a = (f.a + Math.floor(rand() * 9000) - 4500 + 36000) % 36000;
      const [dx, dy] = direction(f.a);
      const pace = speed(s, 14, 1, 22);
      f.vx = rnd(dx * pace);
      f.vy = rnd(dy * pace);
      break;
    }
    case "chaser":
    case "splitter": {
      if (!target) break;
      // A chaser gets going: slow at first, then at full pace.
      const most = f.kind === "chaser" ? speed(s, 24, 2, 40) : speed(s, 20, 1, 30);
      const pace = Math.min(most, 6 + Math.floor(f.t / 4));
      [f.vx, f.vy] = toward(f.x, f.y, target.x, target.y, pace);
      break;
    }
    case "dodger": {
      if (!target) break;
      let [vx, vy] = toward(f.x, f.y, target.x, target.y, speed(s, 26, 2, 38));
      // A shot heading its way: a quick step sideways, away from its line.
      for (const shot of s.shots) {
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
      f.vx = 0;
      f.vy = 0;
      break;
  }
  f.x += f.vx;
  f.y += f.vy;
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
  for (const p of s.pilots) {
    if (!flying(p)) continue;
    const [px, py] = tug(p.x, p.y, 16);
    p.x = clamp(p.x + px, SHIP_R, W - SHIP_R);
    p.y = clamp(p.y + py, SHIP_R, H - SHIP_R);
  }
  for (const f of s.foes) {
    if (f === well || f.kind === "well" || f.hp <= 0 || f.warp > 0) continue;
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
      say(s, "swallow", well.x, well.y);
    }
  }
  for (const shard of s.shards) {
    const [sx, sy] = tug(shard.x, shard.y, 20);
    shard.x += sx;
    shard.y += sy;
  }
  if (well.a >= WELL_BURST) {
    // Too much: it bursts, and what it swallowed comes out spinning.
    well.hp = 0;
    say(s, "burst", well.x, well.y, { tone: "red" });
    for (let i = 0; i < 8; i++) {
      const [dx, dy] = direction(i * 4500);
      add(s, "spinner", well.x + rnd(dx * 300), well.y + rnd(dy * 300));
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
  say(s, "down", p.x, p.y, { seat, tone: TONES[seat % TONES.length]! });
  // Everything near where it went down goes with it, so the next ship isn't straight back into it.
  for (const f of s.foes) if (f.hp > 0 && (f.x - p.x) * (f.x - p.x) + (f.y - p.y) * (f.y - p.y) < 2200 * 2200) f.hp = 0;
  if (p.lives <= 0) {
    p.out = true;
    say(s, "out", p.x, p.y, { seat });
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
        [p.x, p.y] = startAt(seat, s.seats);
        p.ghost = GHOST_TICKS;
        say(s, "back", p.x, p.y, { seat });
      }
      p.bombHeld = input.bomb;
      return;
    }
    p.x = clamp(p.x + input.dx, SHIP_R, W - SHIP_R);
    p.y = clamp(p.y + input.dy, SHIP_R, H - SHIP_R);
    if (input.aim >= 0) p.facing = input.aim;
    if (p.cool > 0) p.cool--;
    if (input.aim >= 0 && p.cool === 0) {
      p.cool = FIRE_EVERY;
      // More guns with the score: two side by side at 15,000, a spread of three at 60,000.
      const guns = p.score >= 60_000 ? 3 : p.score >= 15_000 ? 2 : 1;
      const angles = guns === 3 ? [input.aim - 500, input.aim, input.aim + 500] : [input.aim];
      for (const angle of angles) {
        const [dx, dy] = direction(((angle % 36000) + 36000) % 36000);
        const vx = rnd(dx * SHOT_SPEED);
        const vy = rnd(dy * SHOT_SPEED);
        if (guns === 2) {
          const ox = rnd(-dy * 70);
          const oy = rnd(dx * 70);
          s.shots.push({ id: s.nextId++, seat, x: p.x + ox, y: p.y + oy, vx, vy, life: SHOT_LIFE });
          s.shots.push({ id: s.nextId++, seat, x: p.x - ox, y: p.y - oy, vx, vy, life: SHOT_LIFE });
        } else s.shots.push({ id: s.nextId++, seat, x: p.x, y: p.y, vx, vy, life: SHOT_LIFE });
      }
      say(s, "shoot", p.x, p.y, { seat });
    }
    if (input.bomb && !p.bombHeld && p.bombs > 0) {
      // Everything on the field goes, for no points; a moment's safety after.
      p.bombs--;
      p.ghost = Math.max(p.ghost, 60);
      for (const f of s.foes) if (f.hp > 0) f.hp = 0;
      say(s, "bomb", p.x, p.y, { seat });
    }
    p.bombHeld = input.bomb;
  });

  // The shots fly, and hit the first shape they reach.
  for (const shot of s.shots) {
    shot.x += shot.vx;
    shot.y += shot.vy;
    shot.life--;
    if (shot.x < 0 || shot.x > W || shot.y < 0 || shot.y > H) shot.life = 0;
    if (shot.life <= 0) continue;
    for (const f of s.foes) {
      if (f.hp <= 0 || f.warp > 0) continue;
      if (!touching(shot.x, shot.y, 40, f.x, f.y, f.r)) continue;
      shot.life = 0;
      f.hp--;
      if (f.hp <= 0) kill(s, f, shot.seat);
      else say(s, "hit", f.x, f.y, { tone: FOES[f.kind].tone });
      break;
    }
  }
  s.shots = s.shots.filter((shot) => shot.life > 0);

  // The shapes: in, moving, pulling.
  if (--s.spawnCool <= 0 && s.pilots.some(flying)) spawnWave(s);
  for (const f of s.foes) if (f.hp > 0) moveFoe(s, f);
  for (const f of s.foes) if (f.kind === "well" && f.hp > 0) pull(s, f);
  s.foes = s.foes.filter((f) => f.hp > 0);

  // Ships against shapes.
  s.pilots.forEach((p, seat) => {
    if (!flying(p) || p.ghost > 0) return;
    if (s.foes.some((f) => f.warp === 0 && touching(p.x, p.y, SHIP_R - 40, f.x, f.y, rnd(f.r * 0.8)))) loseShip(s, seat);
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
      if (!flying(p)) return;
      const d = Math.sqrt((p.x - shard.x) * (p.x - shard.x) + (p.y - shard.y) * (p.y - shard.y));
      if (d < SHARD_MAGNET && (!near || d < near.d)) near = { p, seat, d };
    });
    const got = near as { p: Pilot; seat: number; d: number } | null;
    if (!got) continue;
    if (got.d < SHARD_PICKUP) {
      shard.life = 0;
      got.p.shards++;
      if (together(s)) {
        if (s.teamMult < MAX_MULT) s.teamMult++;
      } else if (got.p.mult < MAX_MULT) got.p.mult++;
      say(s, "shard", shard.x, shard.y, { seat: got.seat, amount: multOf(s, got.p) });
    } else {
      const [mx, my] = toward(shard.x, shard.y, got.p.x, got.p.y, 40);
      shard.x += mx;
      shard.y += my;
    }
  }
  s.shards = s.shards.filter((shard) => shard.life > 0);

  // Extras, with the score.
  if (s.rules.extras)
    s.pilots.forEach((p, seat) => {
      if (p.out) return;
      while (p.score >= p.nextLife) {
        p.nextLife = rnd(p.nextLife * 2.5);
        if (p.lives < MAX_LIVES) {
          p.lives++;
          say(s, "extend", p.x, p.y, { seat, text: "Extra ship!" });
        }
      }
      while (p.score >= p.nextBomb) {
        p.nextBomb *= 3;
        if (p.bombs < MAX_BOMBS) {
          p.bombs++;
          say(s, "bomb-up", p.x, p.y, { seat, text: "+1 bomb" });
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

  if (s.pilots.every((p) => p.out)) {
    s.phase = "over";
    say(s, "over", W / 2, H / 2);
  }
}

function view(s: ShapestormState): ArcadeView {
  const things: ArcadeThing[] = [];
  for (const shard of s.shards) things.push({ id: shard.id, kind: "shard", x: shard.x, y: shard.y, r: 70, tone: "gold", ...(shard.life < 60 ? { ghost: true } : {}) });
  for (const f of s.foes)
    things.push({
      id: f.id,
      kind: `foe:${f.kind}`,
      x: f.x,
      y: f.y,
      r: f.r,
      tone: FOES[f.kind].tone,
      angle: f.kind === "spinner" || f.kind === "drifter" ? f.a : (f.t * 150) % 36000,
      ...(f.warp > 0 ? { ghost: true } : {}),
      ...(f.kind === "well" ? { range: SHAPESTORM_WELL_REACH, health: Math.max(0, rnd((f.hp * 1000) / Math.max(1, f.max))) } : {}),
    });
  for (const shot of s.shots) things.push({ id: shot.id, kind: "shot", x: shot.x, y: shot.y, r: 40, tone: TONES[shot.seat % TONES.length]!, seat: shot.seat, angle: headingOf(shot.vx, shot.vy) });
  s.pilots.forEach((p, seat) => {
    // A pilot out of ships, flying together: the wreck, and how far a rescue has got.
    if (p.out && together(s) && s.phase !== "over") things.push({ id: -101 - seat, kind: "wreck", x: p.x, y: p.y, r: SHAPESTORM_RESCUE_REACH, tone: TONES[seat % TONES.length]!, seat, health: Math.round((p.rescue * 1000) / SHAPESTORM_RESCUE_TICKS) });
    if (!flying(p)) return;
    things.push({ id: -1 - seat, kind: "ship", x: p.x, y: p.y, r: SHIP_R, core: SHIP_R - 40, tone: TONES[seat % TONES.length]!, seat, angle: p.facing, ...(p.ghost > 0 ? { ghost: true } : {}) });
  });
  const score = crewScore(s);
  return {
    game: "shapestorm",
    tick: s.tick,
    rate: RATE,
    seats: s.seats,
    field: SHAPESTORM_FIELD,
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
  for (const f of s.foes) {
    const dx = p.x - f.x;
    const dy = p.y - f.y;
    const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    if (f.warp === 0 && d < targetD) {
      targetD = d;
      target = f;
    }
    if (f.kind === "well" && d < SHAPESTORM_WELL_REACH) {
      mx += (dx / d) * 1.5;
      my += (dy / d) * 1.5;
    }
    const near = f.r + 900 + 600 * skill;
    if (d < near) {
      const push = ((near - d) / near) * (f.warp > 0 ? 0.5 : 2);
      mx += (dx / d) * push;
      my += (dy / d) * push;
    }
    if (f.warp === 0) danger = Math.min(danger, d - f.r);
  }
  for (const shard of s.shards) {
    const dx = shard.x - p.x;
    const dy = shard.y - p.y;
    const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    if (d < 1600) {
      mx += (dx / d) * 0.4;
      my += (dy / d) * 0.4;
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
  const len = Math.sqrt(mx * mx + my * my);
  const dx = len > 0.05 ? rnd((mx / len) * SHAPESTORM_SPEED) : 0;
  const dy = len > 0.05 ? rnd((my / len) * SHAPESTORM_SPEED) : 0;
  let aim: number = SHAPESTORM_NO_AIM;
  if (target) {
    // Where it will be by the time a shot gets there, more or less.
    const lead = Math.min(20, rnd(targetD / SHOT_SPEED));
    const tx = target.x + target.vx * lead;
    const ty = target.y + target.vy * lead;
    aim = (rnd((Math.atan2(ty - p.y, tx - p.x) * 18000) / Math.PI) + 36000) % 36000;
    if (rand() < sloppy) aim = (aim + Math.floor(rand() * 3000) - 1500 + 36000) % 36000;
  }
  const bomb = skill >= 0.3 && p.bombs > 0 && p.ghost === 0 && danger < 160 && !p.bombHeld;
  return safeInput({ dx, dy, aim, bomb });
}

// ---- The game ------------------------------------------------------------------------------------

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
    order: scores.map((n, seat) => ({ n, seat })).sort((a, b) => b.n - a.n || a.seat - b.seat).map((e) => e.seat),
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
    bombs: number(given.bombs, preset.bombs, 0, MAX_BOMBS),
    pace: number(given.pace, preset.pace, 60, 150),
    together: typeof given.together === "boolean" ? given.together : preset.together,
    extras: typeof given.extras === "boolean" ? given.extras : preset.extras,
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
    { key: "together", label: "Fly together", hint: "With a crew: one multiplier for everyone, and a pilot out of ships comes back if a crewmate stays beside the wreck", kind: "toggle" },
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
    return [
      `Each pilot has ${rules.lives === 1 ? "one ship" : `${rules.lives} ships`} and ${rules.bombs === 1 ? "one bomb" : `${rules.bombs} bombs`}.`,
      rules.pace === 100 ? "The shapes move at their usual pace." : `The shapes move at ${rules.pace}% of their usual pace.`,
      `A new level every ${SHAPESTORM_LEVEL_SECONDS} seconds: more shapes, and quicker.`,
      "Every shape you bring down leaves a shard. Each shard you pick up puts your multiplier up one, to ×99; losing a ship halves it.",
      "More guns with the score: two at 15,000, a spread of three at 60,000.",
      rules.together ? "Flying with a crew: one multiplier for everyone, and a pilot out of ships leaves a wreck. Stay beside it for a moment and they're back, with a ship." : "Flying with a crew, every pilot has a multiplier of their own, and a pilot out of ships is out.",
      rules.extras ? "An extra ship at 100,000 points, 250,000, 625,000 and on; an extra bomb at 150,000, 450,000 and on." : "No extra ships or bombs.",
    ];
  },
  controls: [
    "Move with WASD and aim with the arrow keys, or aim with the mouse. The guns fire wherever you aim.",
    "On a touch screen, the left thumb moves and the right thumb aims and fires.",
    "Press Space, X or B for a bomb: it clears the arena, for no points.",
    "Fly over shards to pick them up: each one puts your multiplier up.",
  ],
  rate: RATE,
  newGame(rules, seats, seed) {
    const count = clamp(cut(seats) || 1, 1, 4);
    return {
      rules,
      seats: count,
      rng: seed >>> 0,
      tick: 0,
      phase: "play",
      pilots: Array.from({ length: count }, (_, seat) => {
        const [x, y] = startAt(seat, count);
        return { x, y, facing: 27000, lives: rules.lives, bombs: rules.bombs, out: false, down: 0, ghost: GHOST_TICKS, cool: 0, bombHeld: false, score: 0, mult: 1, kills: 0, shards: 0, nextLife: 100_000, nextBomb: 150_000, rescue: 0 };
      }),
      shots: [],
      foes: [],
      shards: [],
      nextId: 1,
      spawnCool: 60,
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
