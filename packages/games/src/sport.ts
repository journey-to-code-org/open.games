// The table-sports kit: what one seat sees of any game played by striking a ball across a table,
// in one shared shape, the way KitView is for cards and BoardView is for boards. One table screen
// (SportTable in the web app) draws every such game from it on a canvas, and the same room on the
// server runs them.
//
// These games stay turn-based. A move is a shot in the physics core's whole numbers (which body,
// an angle in hundredths of a degree, a power from 0 to 1000). The engine plays the shot to rest
// with `simulate` and keeps where everything stopped; the view carries that shot and the bodies it
// started from, and each browser steps the very same simulation to animate it, landing on the
// table the server already decided. The physics core gives bit-identical results everywhere, so
// the animation is a replay and never a guess.
//
// It is shaped for more than the first game. A view is a physics world (walls, pockets, regions
// and any number of bodies of any size) with a separate description of how each part is drawn,
// and what a seat may do is one line: which body it may strike and how hard. Mini golf has one
// ball a player; eight-ball has sixteen bodies and you strike the cue ball; Carrom's striker and
// a bowling ball are bigger, heavier bodies in the same list.
import type { Body, Point, Shape, Shot, World } from "@journey-to-code/physics";
import type { BaseRules, Choices, GameOver, Moment, RoundResult, Scores, ScoreSheet, SportGameId, TableGame } from "./table.js";

/**
 * Lengths in a sport's world are tenths of a millimetre, as in the physics core's examples, so a
 * table can say "1.2 m from the cup" to someone who can't see it.
 */
export const UNITS_PER_METRE = 10000;

// ---- What is on the table, for whoever draws it -------------------------------------------------
// A view says what things are and where, in the world's own units: a timber rail this wide and
// this high, a rock, a patch of sand, a gnome. It never says a colour, a pixel or how anything is
// shaded. The table screen decides what a "rock" looks like, and a different renderer (one in
// three dimensions, say) could draw the same view its own way: that is why heights are here even
// though the physics is flat.

/** What a patch of the table is, for drawing: the table screen decides what each looks like. */
export type SportSurface = "green" | "rough" | "sand" | "water" | "slope" | "felt" | "wood" | "lane" | "lawn" | "gravel" | "paving" | "soil" | "deck";

/** What a rail, a block or a ledge is made of. */
/** What a rail is made of. A `cushion` is a pool table's: cloth over rubber, low, with the wooden frame beyond it. */
export type SportMaterial = "timber" | "brick" | "stone" | "cushion";

/** A patch of ground: scenery round the table or the surface that is played on. */
export interface SportGround {
  shape: Shape;
  surface: SportSurface;
  /**
   * How far above the ground round the table this patch stands (a terrace, a raised bed), in world
   * units. Left out: it lies on whatever was laid under it, and if it is water or sand, the
   * screen may sink it a little.
   */
  level?: number;
}

/**
 * A wall of the world that is a rail: a border with thickness, standing beside the line a ball
 * stops at. `side` is where the rail's body lies as you walk along the wall's points (with y down
 * the screen): to the left of the line, to the right, or astride it.
 */
export interface SportRail {
  wall: string;
  material: SportMaterial;
  side: "left" | "right" | "both";
  /** Across, and how high it stands, in world units. */
  width: number;
  height: number;
}

/** A closed wall of the world that is a solid thing standing on the table. */
export interface SportBlock {
  wall: string;
  kind: "rock" | "brick" | "timber" | "planter" | "pot" | "stone" | "castle" | "crate";
  /** How high it stands, in world units. */
  height: number;
}

/** A one-way wall of the world that is a step down: the ground on its open side is `drop` higher. */
export interface SportLedge {
  wall: string;
  drop: number;
  material: SportMaterial;
}

/** A tunnel of the world: what it is, and where its pipe runs if any of it shows. */
export interface SportTunnel {
  id: string;
  /** A pipe with open ends, a garden hose, or a burrow: a hole in the ground and a mound where it comes up. */
  kind: "pipe" | "hose" | "burrow";
  /** The way a ball rolls into the mouth, in hundredths of a degree: which way the opening faces. */
  enter: number;
  /** Where the pipe can be seen lying between its two ends. Left out when it runs underground or through something. */
  path?: Point[];
  /** Where the far opening is, when that isn't quite where the ball is let go (a pipe's end set in a rock face). */
  out?: Point;
}

/** The colours a ball can take. */
export type SportTone = "white" | "red" | "blue" | "gold" | "green" | "purple" | "orange" | "pink" | "maroon" | "black";

/** How one body is drawn and who it belongs to. Bodies without an entry are drawn plain. */
export interface SportBody {
  /** The body's id in the world (or a ghost's own id). */
  id: string;
  /** Whose it is (a seat), or null for something that is nobody's: an object ball, a pin, a bumper. */
  owner: number | null;
  /** What it is, in the game's own words: "ball", "cue", "striker", "pin", "toadstool". */
  kind: string;
  tone: SportTone;
  /** What a screen reader says: "your ball", "the 8 ball". */
  label: string;
  /** Drawn on it: a pool ball's number, a player's initial. */
  mark?: string;
  /** A striped pool ball. */
  striped?: boolean;
  /** How high it stands, in world units, for something that isn't a ball. */
  height?: number;
}

/**
 * Something drawn on the table that the physics of this view knows nothing about: in mini golf
 * played all at once, the other players' balls (which never collide with yours), and in turn, a
 * ball lifted out of the way of the one about to be struck. It can't be struck or hit.
 */
export interface SportGhost extends SportBody {
  x: number;
  y: number;
  r: number;
}

/** Scenery, in world units. None of it touches the ball. */
export interface SportDecor {
  kind:
    | "tee"
    | "flag"
    | "bush"
    | "flowers"
    | "rock"
    | "tree"
    | "gnome"
    | "flowerpot"
    | "wateringcan"
    | "wheelbarrow"
    | "steppingstone"
    | "lilypad"
    | "fish"
    | "reeds"
    | "duck"
    | "bucket"
    | "spade"
    | "bricks"
    | "bench"
    | "birdbath"
    | "molehill"
    | "poolring"
    | "doormat"
    | "hosereel"
    | "plank"
    | "shell";
  x: number;
  y: number;
  /** Size, for the things that have one. */
  r?: number;
  /** Which way it faces, in hundredths of a degree (0 along +x), for the things that face a way. */
  angle?: number;
  /** A length, for the things that are longer than they are wide (a plank, a bench). */
  length?: number;
  /** How high it stands, in world units. Left out: as high as such a thing usually is. */
  height?: number;
  tone?: SportTone;
}

/** Something painted flat on the table: a zone's number, a ring's worth. `size` is the height of the letters, in world units. */
export interface SportMark {
  x: number;
  y: number;
  text: string;
  size: number;
}

/** How the world is drawn. The world says where things are; this says what they are. */
export interface SportLook {
  /** The rectangle the screen fits and centres: the table and a margin round it. */
  frame: { x: number; y: number; w: number; h: number };
  /** What lies under and around everything else, as far as the screen goes. */
  base: SportSurface;
  /** Patches of ground, laid in order: the scenery first, then what is played on (the green of a hole, the cloth of a pool table). */
  ground: SportGround[];
  /**
   * What each region of the world is drawn as, in drawing order. A region left out is not drawn.
   * `rise` is for a slope: how much higher its top is than its foot, in world units.
   */
  regions: { id: string; surface: SportSurface; rise?: number }[];
  /** The walls that are rails. A wall named nowhere in the look is not drawn. */
  rails: SportRail[];
  /** Closed walls that are solid things standing on the table (a rock, a planter). */
  blocks: SportBlock[];
  ledges: SportLedge[];
  tunnels: SportTunnel[];
  /** Pockets are drawn as golf cups (with a flag) or as the pockets of a pool table. */
  pockets: "cup" | "pocket";
  decor: SportDecor[];
  /** Words and numbers painted on the table. May be left out. */
  marks?: SportMark[];
}

/** What a seat may strike now, how hard, and (where the game allows) with what spin and from where. */
export interface SportShoot {
  /** The body to strike. */
  body: string;
  /** The power may be anything from here… */
  minPower: number;
  /** …to here (1000 is the world's full shot speed). */
  maxPower: number;
  /** Side spin the shot may carry, from -maxSpin to maxSpin (see the physics' `Spin`). Left out: none. */
  maxSpin?: number;
  /** Where the body may be put before it is struck: anywhere along a line across, at this y, from `min` to `max` in x. Left out: where it is. */
  place?: { y: number; min: number; max: number };
  /** Where the game asks for a call before the shot (eight-ball's "call your shot"): the balls that may be called and the pockets. The shot then carries `call`. */
  call?: { balls: string[]; pockets: string[] };
}

/** Where one body stopped when the physics came to rest, before the game's rules moved anything. */
export interface SportRest {
  id: string;
  x: number;
  y: number;
  pocketed?: string;
  out?: string;
}

/**
 * The shot just taken, enough for a browser to play it again: put `from` in place of the bodies
 * of the view's world (see `worldBefore`), run the shot, and it ends at `rest`. After that the
 * screen shows the view's world as it is, which is `rest` with the game's rules applied (in mini
 * golf, a ball that went in the water is back where it was struck from).
 */
export interface SportShot {
  /** Counts the shots of a game from 1, so each is animated once. */
  n: number;
  seat: number;
  shot: Shot;
  /** The bodies as they were when the shot was struck. */
  from: Body[];
  rest: SportRest[];
  /** How many steps of the world's tick the shot took. */
  ticks: number;
  /** The PHYSICS_VERSION that played it. A browser on another version shows the result without stepping. */
  physics: number;
}

/**
 * A score sheet with a column per hole (or frame, or rack) and a row per player. It is the kit-wide
 * `ScoreSheet` (table.ts), which the board kit uses too.
 */
export type SportCard = ScoreSheet;

export interface SportSeat {
  /** A short line under the name: "2 strokes", "Holed in 3". */
  line: string;
  /** What this seat plays with, shown beside the name. */
  body?: SportBody;
  /** Partners: 0 or 1 (seats 0 and 2 are team 0). */
  team?: 0 | 1;
  /** Finished with this table for now: holed out, or picked up. */
  done?: boolean;
  badge?: string;
}

export interface SportView {
  game: SportGameId;
  seats: number;
  me: number;
  teams: boolean;
  phase: string;
  /** Whose shot it is, or null when everyone may shoot (each at their own ball) or nobody may. */
  turn: number | null;
  table: {
    /** Changes when the table is a different one (the next hole), so the screen fits it afresh. */
    key: string;
    /** "Hole 3: The Elbow". */
    name: string;
    /** The table at rest, as this seat's next shot would find it. */
    world: World;
    look: SportLook;
    /** How the world's bodies are drawn, by id. */
    bodies: SportBody[];
    ghosts: SportGhost[];
  };
  /** What this seat may strike now, or null. */
  shoot: SportShoot | null;
  /** The last shot on this table that this seat should see played, or null. */
  last: SportShot | null;
  card: SportCard | null;
  /** Buttons: "Next hole", "Rack them up". */
  choices: Choices | null;
  players: SportSeat[];
  /** Small facts for the table: "Par 3", "Stroke 2". */
  info: string[];
  /** What just happened, in words. */
  narration: string | null;
  /** The latest moment worth making something of (a strike, a Yacht, checkmate): see `Moment`. */
  moment?: Moment | null;
  scores: Scores;
  /** After a hole or a frame, until everyone moves on; and with `over`, the final summary. */
  result: RoundResult | null;
  /** `winners` is every seat when it's a tie. */
  over: GameOver | null;
}

/** A table sport: an engine whose seats see a `SportView`, and whose moves are shots and buttons. */
export interface SportGame<R extends BaseRules = BaseRules, S = unknown, M = Record<string, unknown>> extends TableGame<R, S, M, SportView> {
  id: SportGameId;
  /**
   * Work worth doing once before the first table opens. A JavaScript engine runs the simulation
   * slowly until it has seen it a few hundred times, and a game may keep maps of its tables; a
   * server calls this as it starts, so the first shot of the day isn't the slow one.
   */
  warmUp?(): void;
}

/** A shot as a move. The numbers are the physics core's: whole, and checked again by the engine. */
export interface ShotMove {
  type: "shot";
  body: string;
  /** Whole hundredths of a degree, 0 to 35999. 0 is along +x, 9000 along +y (down the screen). */
  angle: number;
  /** A whole number within the view's `shoot` range. */
  power: number;
  /** Side spin, a whole number within the view's `shoot.maxSpin`. Left out: none. */
  spin?: number;
  /** Where along the view's `shoot.place` line the body is put first (its x), a whole number. Left out: where it is. */
  at?: number;
  /** The ball and pocket called, when the view's `shoot.call` asks. A shot without it is a shot not called. */
  call?: { ball: string; pocket: string };
}

// ---- Helpers for engines, tables and tests ------------------------------------------------------

/** The world as it was when the view's last shot was struck: what a browser simulates from. */
export function worldBefore(view: Pick<SportView, "table" | "last">): World | null {
  return view.last ? { ...view.table.world, bodies: view.last.from } : null;
}

/** Where the bodies of a resting world are, in the short form a view carries. */
export function restOf(world: World): SportRest[] {
  return world.bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, ...(b.pocketed !== undefined ? { pocketed: b.pocketed } : {}), ...(b.out !== undefined ? { out: b.out } : {}) }));
}

/** Whether a locally stepped world ended exactly where the server said it would. */
export function sameRest(world: World, rest: SportRest[]): boolean {
  if (world.bodies.length !== rest.length) return false;
  return world.bodies.every((b, i) => {
    const r = rest[i]!;
    return b.id === r.id && b.x === r.x && b.y === r.y && b.pocketed === r.pocketed && b.out === r.out;
  });
}

/** The angle (in the physics core's hundredths of a degree) from one point towards another. */
export function angleTo(from: { x: number; y: number }, to: { x: number; y: number }): number {
  // Aiming is free to use any maths: only the rounded whole number is ever sent or simulated.
  const a = Math.round((Math.atan2(to.y - from.y, to.x - from.x) * 18000) / Math.PI);
  return ((a % 36000) + 36000) % 36000;
}

/**
 * Some of what a seat can send from a view, as moves: every button, and when it may shoot, a
 * spread of shots across the range it is offered. (There are 36 million shots; the shared tests
 * play from these.)
 */
export function sportMovesOffered(view: SportView): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  if (view.shoot) {
    const { body, minPower, maxPower } = view.shoot;
    const mid = Math.round((minPower + maxPower) / 2);
    for (const angle of [0, 4500, 9000, 13500, 18000, 22500, 27000, 31500, 35999]) for (const power of [minPower, mid, maxPower]) out.push({ type: "shot", body, angle, power });
  }
  for (const o of view.choices?.options ?? []) out.push(o.move);
  return out;
}
