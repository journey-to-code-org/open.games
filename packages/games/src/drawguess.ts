// Draw & Guess: one player is shown three things to draw and picks one; they draw it on the table,
// stroke by stroke, while everyone else guesses what it is. The sooner you guess right, the more you
// score, and the artist scores for everyone who gets it. Then the next player draws.
//
// It's best with people, so `practice` is false. A computer player can draw a few dozen of the
// things (drawings.ts): every three on offer have at least one it knows, it picks that, and draws
// it a stroke at a time with a wobble of its own. Asked to guess, it guesses a little at random
// and gets it more often the more there is to see, then gives up.
//
// A turn can have a clock (the engine adds up the time the table hands each move, and asks the
// table, through `deadline`, to end the drawing when it has gone).
//
// The word's letters come out as hints while it's drawn: with a clock, one at a time as it runs
// down (the table is asked, through `deadline`, for a "hint" move when the next is due); with no
// clock, one for every six wrong guesses. A guess a letter off, or the word with or without an s,
// is "so close": it's told to the one who made it (and the artist), and isn't shown to the rest.
// Guessers can throw reactions at the drawing as it's made. Each drawing is kept, with who guessed
// it and what was thrown at it, for the gallery at the end.
import type { PlayStyle } from "@journey-to-code/rules";
import { clone, GameError, markReady, nextHandChoices, nextRandom, pickRandom, rankSeats, thinkFor, who, type BaseRules, type GameDeadline, type MoveTime, type RoundResult, type RuleField } from "./table.js";
import { CANVAS_REACTIONS, CANVAS_STROKES, readStroke, type PlayedWord, type WordDrawing, type WordGame, type WordStroke, type WordView } from "./word.js";
import { tidyWord } from "./words.js";
import { canDraw, DRAWABLE, drawingStroke, strokeMs, strokesToDraw } from "./drawings.js";

/**
 * Things that look alike, or come to mind together: a computer player's wrong guess is often one
 * of these (an apple taken for a cherry, a kite for a diamond), as a person's is.
 */
const LOOK_ALIKE: readonly string[][] = [
  ["apple", "cherry", "pear", "tomato", "ball", "orange", "pumpkin", "peach"],
  ["banana", "moon", "boat", "smile", "carrot"],
  ["pizza", "cake", "cupcake", "donut", "cookie", "pie", "sandwich", "taco"],
  ["lollipop", "candy", "balloon", "flower", "sun"],
  ["cup", "bucket", "bowl", "glass", "mug"],
  ["candle", "rocket", "pencil", "crayon", "lighthouse"],
  ["house", "barn", "church", "castle", "tent", "igloo", "door", "window"],
  ["ladder", "fence", "bridge", "railway"],
  ["umbrella", "mushroom", "hat", "tent"],
  ["clock", "watch", "wheel", "compass", "plate"],
  ["glasses", "eye", "binoculars", "goggles"],
  ["crown", "trophy", "king", "queen", "medal"],
  ["key", "lock", "arrow", "hammer"],
  ["envelope", "letter", "book", "map", "flag"],
  ["kite", "diamond", "flag", "sail"],
  ["sun", "star", "moon", "flower", "lightning"],
  ["cloud", "rain", "snowflake", "tornado", "smoke"],
  ["rainbow", "bridge", "arch", "fireworks"],
  ["snowman", "ghost", "snowball", "igloo"],
  ["tree", "cactus", "flower", "leaf", "broccoli", "mushroom"],
  ["fish", "shark", "whale", "dolphin", "bird", "submarine"],
  ["snail", "turtle", "worm", "shell"],
  ["butterfly", "bee", "bird", "ladybug", "spider"],
  ["snake", "worm", "river", "rope"],
  ["heart", "diamond", "balloon", "strawberry"],
  ["sailboat", "boat", "ship", "submarine", "anchor"],
  ["car", "truck", "bus", "train", "tractor"],
  ["bell", "trophy", "cup", "lamp"],
  ["bone", "dog", "skeleton"],
  ["egg", "ball", "balloon", "potato"],
  ["volcano", "mountain", "island", "pyramid", "campfire"],
  ["bed", "sofa", "chair", "table"],
];
/** Something like `word`, for a computer player's near guess, or null if nothing comes to mind. */
function lookAlike(word: string, rand: () => number, not: readonly string[]): string | null {
  const like = [...new Set(LOOK_ALIKE.filter((g) => g.includes(word)).flat())].filter((w) => w !== word && !not.includes(w) && DRAW_PROMPTS.includes(w));
  return like.length ? like[Math.floor(rand() * like.length)]! : null;
}

/** Where a computer player puts its drawing on the page this time: a little off centre, a touch bigger or smaller. */
const shiftOf = (s: Pick<DrawGuessState, "hand">) => ({ dx: ((s.hand * 37) % 61) - 30, dy: ((s.hand * 53) % 61) - 30, k: 0.88 + ((s.hand * 13) % 17) / 100 });

/** Things to draw: one word each, things anyone can have a go at drawing and anyone might guess. */
export const DRAW_PROMPTS: readonly string[] = (
  "apple banana cherry grapes lemon pear pineapple strawberry carrot corn mushroom pumpkin pizza cake cookie donut sandwich " +
  "sundae egg cheese bread taco popcorn cupcake lollipop teapot cup fork spoon bowl bottle candle lamp chair table bed sofa " +
  "door window house castle tent igloo bridge tower lighthouse church barn fence ladder umbrella clock watch glasses hat crown " +
  "shoe boot sock shirt dress scarf glove mitten backpack suitcase key lock hammer saw scissors pencil crayon book envelope " +
  "letter camera phone computer television radio guitar drum piano trumpet violin bell balloon kite ball bat racket skateboard " +
  "bicycle car truck bus train tractor rocket airplane helicopter boat sailboat submarine anchor wheel robot snowman sun moon star " +
  "cloud rain rainbow lightning snowflake tornado volcano mountain island beach river waterfall tree flower cactus leaf mushroom " +
  "cat dog fish bird duck owl penguin parrot chicken cow pig horse sheep goat rabbit mouse frog turtle snake lizard dinosaur " +
  "elephant giraffe lion tiger bear panda monkey zebra kangaroo camel whale shark octopus crab starfish jellyfish snail butterfly " +
  "bee spider ant ladybug worm bat dragon unicorn ghost alien pirate king queen wizard knight ninja angel mermaid vampire zombie " +
  "heart diamond arrow flag map treasure trophy medal gift present candy bone footprint fire smoke tooth nose eye ear hand foot " +
  "skeleton brain mustache beard toothbrush comb soap bathtub toilet sink fridge oven toaster microwave vacuum broom bucket " +
  "shovel rake wheelbarrow scarecrow tractor windmill globe magnet battery lightbulb telescope microscope compass hourglass " +
  "swing slide trampoline sandcastle snowball sled igloo campfire hammock picnic fireworks"
)
  .split(" ")
  .filter((word, i, all) => word && all.indexOf(word) === i);

export interface DrawGuessRules extends BaseRules {
  /** Times round the table: everyone draws this many times. */
  rounds: number;
  /** Seconds to draw, or 0 for no clock (a drawing ends when everyone has guessed or given up). */
  seconds: number;
}

export const drawClassic: DrawGuessRules = { id: "classic", name: "Once round", rounds: 1, seconds: 90 };
export const drawTwice: DrawGuessRules = { id: "twice", name: "Twice round", rounds: 2, seconds: 90 };
export const drawRelaxed: DrawGuessRules = { id: "relaxed", name: "No clock", rounds: 1, seconds: 0 };
const PRESETS = [drawClassic, drawTwice, drawRelaxed];
const ROUNDS = [1, 2, 3];
const SECONDS = [0, 60, 90, 120];
const LONGEST_GUESS = 20;

export interface DrawGuessState {
  game: "drawguess";
  rules: DrawGuessRules;
  seats: number;
  rng: number;
  /** The drawing being made, from 1. */
  hand: number;
  dealer: 0;
  phase: "choosing" | "drawing" | "turn" | "finished";
  /** Who is drawing. */
  artist: number;
  /** The three things on offer while the artist chooses, then the one chosen. Only the artist sees them until the drawing is over. */
  offer: string[];
  prompt: string;
  strokes: WordStroke[];
  /** Who has guessed it, in the order they did. */
  guessed: number[];
  /** Who has given up on this drawing. */
  passed: number[];
  /** Wrong guesses, for everyone to see. */
  guesses: { by: number; word: string }[];
  /** Guesses that were nearly it: told only to whoever made them, and the artist. */
  close?: { by: number; word: string }[];
  /** The order the word's letters come out as hints (places in the word). */
  hintOrder?: number[];
  /** Reactions thrown at this drawing. */
  reactions?: { id: number; by: number; emoji: string }[];
  /** The id the next reaction gets. */
  nextReaction?: number;
  /** How many reactions each seat has thrown at this drawing. */
  thrown?: number[];
  /** The drawings so far, for the gallery. */
  drawings?: WordDrawing[];
  /** Ms of this drawing gone by, from the time the table hands each move. */
  spent: number;
  points: number[];
  ready: boolean[];
  result: RoundResult | null;
  winners: number[] | null;
  narration: string | null;
}

export type DrawGuessMove =
  | { type: "choose"; index: number }
  | { type: "stroke"; stroke: WordStroke }
  | { type: "undo" }
  | { type: "clear" }
  | { type: "done" }
  | { type: "guess"; word: string }
  | { type: "pass" }
  | { type: "react"; emoji: string }
  | { type: "hint" }
  | { type: "next" };

const guessers = (s: DrawGuessState) => Array.from({ length: s.seats }, (_, i) => i).filter((i) => i !== s.artist);
const finishedGuessing = (s: DrawGuessState, seat: number) => s.guessed.includes(seat) || s.passed.includes(seat);
/** Points for guessing it: more the sooner, fewer as others get there first. */
const guessWorth = (order: number) => Math.max(4, 10 - order * 2);
const ARTIST_EACH = 3;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** The reactions kept on the table at once. */
const REACTIONS_KEPT = 24;
/** The most one seat may throw at one drawing: enough for any amount of fun, not a flood. */
const REACTIONS_EACH = 20;
/** Wrong guesses for each hint, with no clock. */
const GUESSES_A_HINT = 6;

/** The most letters given away as hints: a few, never most of the word. */
export function hintsFor(word: string): number {
  return word.length <= 3 ? 1 : word.length <= 6 ? 2 : 3;
}

/** How many letters are out now: with a clock, evenly through it; without, one for so many wrong guesses. */
export function hintsShown(s: Pick<DrawGuessState, "prompt" | "spent" | "rules" | "guesses" | "phase">): number {
  if (s.phase !== "drawing" || !s.prompt) return 0;
  const most = hintsFor(s.prompt);
  if (s.rules.seconds) return Math.min(most, Math.floor((s.spent * (most + 1)) / (s.rules.seconds * 1000)));
  return Math.min(most, Math.floor(s.guesses.length / GUESSES_A_HINT));
}

/** When the next hint is due (ms into the drawing), with a clock, or null. */
function nextHintAt(s: DrawGuessState): number | null {
  if (!s.rules.seconds || s.phase !== "drawing") return null;
  const most = hintsFor(s.prompt);
  const shown = hintsShown(s);
  if (shown >= most) return null;
  return Math.ceil(((shown + 1) * s.rules.seconds * 1000) / (most + 1));
}

/** Edits from one word to the other (letters put in, taken out or changed). */
function editsBetween(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** Whether a wrong guess is nearly it: the word with or without an s (or es), or (for a word of four letters or more) one letter off. */
export function nearlyIt(guess: string, word: string): boolean {
  if (guess === word) return false;
  const bare = (w: string) => w.replace(/(es|s)$/, "");
  if (bare(guess) === bare(word) || bare(guess) === word || guess === bare(word)) return true;
  return word.length >= 4 && editsBetween(guess, word) === 1;
}

function startTurn(s: DrawGuessState) {
  const rand = nextRandom(s);
  // One a computer player could draw, in a place of its own, so whoever draws always has one it knows.
  const offer: string[] = [];
  const known = pickRandom([...DRAWABLE].filter((w) => DRAW_PROMPTS.includes(w)), rand);
  while (offer.length < 2) {
    const word = pickRandom([...DRAW_PROMPTS], rand);
    if (word !== known && !offer.includes(word)) offer.push(word);
  }
  offer.splice(Math.floor(rand() * 3), 0, known);
  while (offer.length < 3) {
    const word = pickRandom([...DRAW_PROMPTS], rand);
    if (!offer.includes(word)) offer.push(word);
  }
  s.offer = offer;
  s.prompt = "";
  s.strokes = [];
  s.guessed = [];
  s.passed = [];
  s.guesses = [];
  s.close = [];
  s.reactions = [];
  s.thrown = Array<number>(s.seats).fill(0);
  s.hintOrder = [];
  s.spent = 0;
  s.result = null;
  s.ready = Array<boolean>(s.seats).fill(false);
  s.phase = "choosing";
  s.narration = `${who(s.artist)} is choosing something to draw.`;
}

export function newDrawGuess(rules: DrawGuessRules, seats: number, seed: number): DrawGuessState {
  const s = { game: "drawguess", rules, seats, rng: seed, hand: 1, dealer: 0, artist: 0, points: Array<number>(seats).fill(0), winners: null } as unknown as DrawGuessState;
  startTurn(s);
  return s;
}

function endTurn(s: DrawGuessState, why: string) {
  const scored = Array<number>(s.seats).fill(0);
  s.guessed.forEach((seat, order) => (scored[seat] = guessWorth(order)));
  scored[s.artist] = s.guessed.length * ARTIST_EACH;
  scored.forEach((n, seat) => (s.points[seat]! += n));
  // Kept for the gallery, with what was thrown at it.
  if (s.prompt) {
    const counts = new Map<string, number>();
    for (const r of s.reactions ?? []) counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);
    (s.drawings ??= []).push({ by: s.artist, word: s.prompt, strokes: s.strokes.map((x) => ({ ...x, points: [...x.points] })), guessed: [...s.guessed], ...(counts.size ? { reactions: [...counts].map(([emoji, count]) => ({ emoji, count })) } : {}) });
  }
  const word = s.prompt.toUpperCase();
  s.result = {
    key: `drawguess/${s.hand}`,
    title: `It was ${word}`,
    sides: Array.from({ length: s.seats }, (_, seat) => [seat]),
    rows: [
      { label: "This drawing", values: scored.map((n) => `+${n}`), tone: "score" },
      { label: "Points", values: s.points.map(String), tone: "total" },
    ],
  };
  s.narration = `${why} It was ${word}: ${s.guessed.length ? `${s.guessed.map(who).join(", ")} got it.` : "nobody got it."}`;
  if (s.hand >= s.seats * s.rules.rounds) {
    s.phase = "finished";
    const best = Math.max(...s.points);
    s.winners = s.points.flatMap((n, seat) => (n === best ? [seat] : []));
  } else {
    s.phase = "turn";
    s.ready = Array<boolean>(s.seats).fill(false);
  }
}

function apply(state: DrawGuessState, seat: number, move: DrawGuessMove, time?: MoveTime): DrawGuessState {
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.seats) throw new GameError("That's not a seat at this table.");
  const type = move?.type;
  if (type === "next") {
    if (state.phase !== "turn") throw new GameError("The drawing isn't finished.");
    const s = clone(state);
    if (!markReady(s.ready, seat)) return s;
    s.hand += 1;
    s.artist = (s.artist + 1) % s.seats;
    startTurn(s);
    return s;
  }
  if (type === "react") {
    // Thrown at the drawing as it's made, or at it once it's shown, by anyone but the artist.
    if (state.phase !== "drawing" && state.phase !== "turn") throw new GameError("There's no drawing to react to.");
    if (seat === state.artist && state.phase === "drawing") throw new GameError("Let the others react to it.");
    const emoji = (move as { emoji?: unknown }).emoji;
    if (typeof emoji !== "string" || !(CANVAS_REACTIONS as readonly string[]).includes(emoji)) throw new GameError("That's not one of the reactions.");
    // Counted on the drawing, not on the clock: a seat that has thrown its fill waits for the next drawing.
    if ((state.thrown?.[seat] ?? 0) >= REACTIONS_EACH) throw new GameError("That's plenty of reactions for this one!");
    const s = clone(state);
    (s.thrown ??= Array<number>(s.seats).fill(0))[seat] = (s.thrown[seat] ?? 0) + 1;
    const id = s.nextReaction ?? 1;
    s.nextReaction = id + 1;
    s.reactions = [...(s.reactions ?? []), { id, by: seat, emoji }].slice(-REACTIONS_KEPT);
    if (s.phase === "turn") {
      // A reaction once it's shown goes on the drawing kept for the gallery.
      const kept = s.drawings?.at(-1);
      if (kept) {
        const had = kept.reactions?.find((r) => r.emoji === emoji);
        if (had) had.count += 1;
        else kept.reactions = [...(kept.reactions ?? []), { emoji, count: 1 }];
      }
    }
    return s;
  }
  if (state.phase === "finished") throw new GameError("This game is over.");
  if (state.phase === "turn") throw new GameError("This drawing is finished: move on to the next.");
  const artist = seat === state.artist;
  if (type === "choose") {
    if (state.phase !== "choosing") throw new GameError("The drawing has been chosen.");
    if (!artist) throw new GameError("It's not your turn to draw.");
    const index = (move as { index: number }).index;
    if (!Number.isInteger(index) || index < 0 || index >= state.offer.length) throw new GameError("Choose one of the three.");
    const s = clone(state);
    s.prompt = s.offer[index]!;
    // The letters given away as hints, in an order of the table's.
    const rand = nextRandom(s);
    const places = Array.from(s.prompt, (_, i) => i);
    for (let i = places.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [places[i], places[j]] = [places[j]!, places[i]!];
    }
    s.hintOrder = places;
    s.phase = "drawing";
    s.narration = `${who(seat)} is drawing. ${plural(s.prompt.length, "letter")}: guess what it is!`;
    return s;
  }
  if (state.phase !== "drawing") throw new GameError(`${who(state.artist)} is still choosing.`);
  const s = clone(state);
  s.spent += Math.max(0, Math.round(time?.elapsed ?? 0));
  switch (type) {
    case "stroke": {
      if (!artist) throw new GameError("Only the artist draws.");
      const stroke = readStroke((move as { stroke?: unknown }).stroke);
      if (s.strokes.length >= CANVAS_STROKES) throw new GameError("The page is full: rub something out first.");
      s.strokes.push(stroke);
      s.narration = null;
      break;
    }
    case "hint": {
      // The clock reaching a hint: only the time it brings changes anything.
      if (!artist) throw new GameError("The hints come with the clock.");
      const before = hintsShown(state);
      if (hintsShown(s) > before) s.narration = `A letter for you: ${plural(hintsShown(s), "letter")} out.`;
      break;
    }
    case "undo":
    case "clear":
      if (!artist) throw new GameError("Only the artist draws.");
      if (!s.strokes.length) throw new GameError("There's nothing drawn yet.");
      if (type === "undo") s.strokes.pop();
      else s.strokes = [];
      break;
    case "done":
      if (!artist) throw new GameError("Only the artist can end the drawing.");
      endTurn(s, `${who(seat)} puts the pen down.`);
      return s;
    case "guess": {
      if (artist) throw new GameError("You know what it is!");
      if (finishedGuessing(s, seat)) throw new GameError(s.guessed.includes(seat) ? "You've got it already." : "You've given up on this one.");
      const word = tidyWord((move as { word?: unknown }).word);
      if (!word || word.length > LONGEST_GUESS) throw new GameError("Guess with one word.");
      if (word === s.prompt) {
        s.guessed.push(seat);
        s.narration = `${who(seat)} got it!`;
      } else if (nearlyIt(word, s.prompt)) {
        // Nearly: told to them (and the artist), not shown to the rest, so it gives nothing away.
        (s.close ??= []).push({ by: seat, word });
        s.narration = null;
      } else {
        s.guesses.push({ by: seat, word });
        s.narration = null;
      }
      break;
    }
    case "pass":
      if (artist) throw new GameError("You're drawing!");
      if (finishedGuessing(s, seat)) throw new GameError("You're finished with this one.");
      s.passed.push(seat);
      s.narration = `${who(seat)} gives up.`;
      break;
    default:
      throw new GameError("That's not a move in Draw & Guess.");
  }
  if (s.rules.seconds && s.spent >= s.rules.seconds * 1000) endTurn(s, "Time's up!");
  else if (guessers(s).every((i) => finishedGuessing(s, i))) endTurn(s, s.guessed.length === guessers(s).length ? "Everyone got it!" : "That's everyone.");
  return s;
}

function view(s: DrawGuessState, seat: number): WordView {
  const artist = seat === s.artist;
  const drawing = s.phase === "drawing";
  const shown = s.phase === "turn" || s.phase === "finished" || (artist && drawing) || s.guessed.includes(seat);
  const wrong: PlayedWord[] = drawing ? s.guesses.slice(-8).map((g) => ({ word: g.word, by: g.by, note: "no" })) : [];
  // The artist sees the near misses too; a guesser, their own.
  const close = drawing ? (s.close ?? []).filter((g) => artist || g.by === seat) : [];
  const mine = close.filter((g) => g.by === seat).at(-1);
  const hints = new Set((s.hintOrder ?? []).slice(0, hintsShown(s)));
  const left = s.rules.seconds ? Math.max(0, s.rules.seconds - Math.floor(s.spent / 1000)) : 0;
  return {
    game: "drawguess",
    seats: s.seats,
    me: seat,
    teams: false,
    phase: s.phase,
    turn: null,
    // The word as the guessers see it: its letters hidden until they have it.
    boards: s.prompt ? [{ id: "word", label: artist && drawing ? "Draw this" : "The word", cols: s.prompt.length, rows: [Array.from(s.prompt, (letter, i) => (shown ? { letter, tone: "hit" as const } : hints.has(i) ? { letter, tone: "near" as const } : { letter: "", hidden: true }))] }] : [],
    rack: null,
    keys: {},
    entry: drawing && !artist && !finishedGuessing(s, seat) ? { type: "guess", prompt: "What is it?", min: 1, max: LONGEST_GUESS } : null,
    pick: null,
    canvas: {
      strokes: s.strokes,
      draw: drawing && artist ? { type: "stroke", prompt: "Draw it! No letters or numbers." } : null,
      reactions: s.phase === "drawing" || s.phase === "turn" ? (s.reactions ?? []) : [],
      react: ((drawing && !artist) || s.phase === "turn") && (s.thrown?.[seat] ?? 0) < REACTIONS_EACH ? { type: "react", emoji: CANVAS_REACTIONS } : null,
    },
    words: [...wrong, ...(artist ? close.map((g) => ({ word: g.word, by: g.by, note: "close" })) : []), ...(s.phase === "turn" || s.phase === "finished" ? [{ word: s.prompt, by: null, note: "It was" }] : [])],
    whisper: mine && !finishedGuessing(s, seat) ? `"${mine.word}" is so close!` : null,
    gallery: s.phase === "finished" ? (s.drawings ?? []) : null,
    choices:
      s.phase === "choosing" && artist
        ? { prompt: "Choose something to draw", options: s.offer.map((word, index) => ({ label: word, move: { type: "choose", index }, primary: index === 0 })) }
        : drawing && artist
          ? {
              prompt: "",
              options: [
                ...(s.strokes.length ? [{ label: "Undo", move: { type: "undo" } }, { label: "Clear", move: { type: "clear" }, confirm: "Rub out the whole drawing?" }] : []),
                { label: "I'm done", move: { type: "done" }, confirm: "End the drawing now? Anyone who hasn't guessed misses out." },
              ],
            }
          : drawing && !finishedGuessing(s, seat)
            ? { prompt: "", options: [{ label: "Give up", move: { type: "pass" }, confirm: "Give up on this drawing?" }] }
            : s.phase === "turn"
              ? nextHandChoices(s.ready, seat, false, "Next drawing")
              : null,
    players: Array.from({ length: s.seats }, (_, i) => ({
      line: i === s.artist ? (s.phase === "choosing" ? "Choosing" : "Drawing") : s.guessed.includes(i) ? "Got it!" : s.passed.includes(i) ? "Gave up" : drawing ? "Guessing" : "",
      badge: i === s.artist && (s.phase === "choosing" || drawing) ? "🖍️" : undefined,
      done: drawing && i !== s.artist && finishedGuessing(s, i),
    })),
    info: [`Drawing ${s.hand} of ${s.seats * s.rules.rounds}`, ...(s.rules.seconds && drawing ? [`About ${left} s left`] : []), ...(drawing && !shown && hints.size ? [`${plural(hints.size, "letter")} given away`] : [])],
    narration: s.narration,
    scores: s.points.map((value, i) => ({ seats: [i], value })),
    result: s.result,
    over: s.phase === "finished" ? { winners: s.winners ?? [], title: s.winners!.length === s.seats ? "All square" : `${s.winners!.map(who).join(" and ")} ${s.winners!.length === 1 ? "wins" : "win"}` } : null,
  };
}

function bot(s: DrawGuessState, seat: number, _style: PlayStyle, rand: () => number = Math.random): DrawGuessMove | null {
  if (s.phase === "turn") return s.ready[seat] ? null : { type: "next" };
  if (s.phase === "finished") return null;
  if (seat === s.artist) {
    if (s.phase === "choosing") {
      const known = s.offer.findIndex(canDraw);
      return { type: "choose", index: known >= 0 ? known : Math.floor(rand() * s.offer.length) };
    }
    // One it can't draw (only if someone chose for it): it hands the turn on.
    if (!canDraw(s.prompt)) return { type: "done" };
    // The next stroke of its drawing, the picture placed the same for all of them: a little off
    // centre and a touch bigger or smaller, by the drawing's number. Done drawing, it waits for guesses.
    const stroke = drawingStroke(s.prompt, s.strokes.length, rand, shiftOf(s));
    return stroke ? { type: "stroke", stroke } : null;
  }
  if (s.phase !== "drawing" || finishedGuessing(s, seat)) return null;
  // The more of the picture there is, the likelier it sees what it is (with next to nothing to go
  // on, a shot in the dark); four tries, then it gives up.
  const tried = s.guesses.filter((g) => g.by === seat).length + (s.close ?? []).filter((g) => g.by === seat).length;
  if (tried >= 4) return { type: "pass" };
  const whole = strokesToDraw(s.prompt) || 12;
  const seen = Math.min(1, s.strokes.length / whole);
  if (s.strokes.length >= 2 && rand() < 0.15 + seen * 0.5) return { type: "guess", word: s.prompt };
  // Wrong, the way a person is wrong: often something that looks like it (more so the more there
  // is to see), now and then nearly the word itself ("apples"), never the same guess twice.
  const mine = [...s.guesses, ...(s.close ?? [])].filter((g) => g.by === seat).map((g) => g.word);
  const roll = rand();
  if (s.strokes.length >= 2 && roll < 0.08 && !s.prompt.endsWith("s") && !mine.includes(`${s.prompt}s`) && s.prompt.length + 1 <= LONGEST_GUESS) return { type: "guess", word: `${s.prompt}s` };
  const near = s.strokes.length >= 2 && roll < 0.25 + seen * 0.45 ? lookAlike(s.prompt, rand, mine) : null;
  return { type: "guess", word: near ?? pickRandom([...DRAW_PROMPTS].filter((w) => w !== s.prompt && !mine.includes(w)), rand) };
}

function deadline(s: DrawGuessState): GameDeadline<DrawGuessMove> | null {
  if (s.phase !== "drawing" || !s.rules.seconds) return null;
  // The next hint, if it comes before the end.
  const hint = nextHintAt(s);
  const end = s.rules.seconds * 1000;
  if (hint !== null && hint < end) return { seat: s.artist, after: Math.max(0, hint - s.spent), move: { type: "hint" }, strict: true };
  return { seat: s.artist, after: Math.max(0, end - s.spent), move: { type: "done" }, strict: true };
}

function normalize(rules: unknown): DrawGuessRules {
  const given = (rules && typeof rules === "object" ? rules : {}) as Partial<DrawGuessRules>;
  const base = PRESETS.find((p) => p.id === given.id) ?? drawClassic;
  const one = (value: unknown, allowed: number[], fallback: number) => (allowed.includes(Number(value)) ? Number(value) : fallback);
  return { id: base.id, name: base.name, rounds: one(given.rounds, ROUNDS, base.rounds), seconds: one(given.seconds, SECONDS, base.seconds) };
}

const FIELDS: RuleField<DrawGuessRules>[] = [
  { key: "rounds", label: "Times round", hint: "How many times everyone draws.", kind: "choice", options: ROUNDS.map((n) => [String(n), n === 1 ? "Once" : n === 2 ? "Twice" : "Three times"]) },
  { key: "seconds", label: "Time to draw", hint: "How long each drawing lasts. No clock: it ends when everyone has guessed or given up.", kind: "choice", options: SECONDS.map((n) => [String(n), n ? `${n} seconds` : "No clock"]) },
];

export const drawGuess: WordGame<DrawGuessRules, DrawGuessState, DrawGuessMove> = {
  id: "drawguess",
  name: "Draw & Guess",
  emoji: "🖍️",
  category: "party",
  blurb: "One draws, everyone else guesses",
  tagline: "Draw it, don't say it. Can they guess what it is?",
  seats: { min: 2, max: 8, default: 4 },
  teams: false,
  practice: false,
  presets: PRESETS,
  fields: FIELDS,
  normalize,
  validate: () => [],
  describe(r) {
    return [
      "Take turns to draw. The artist is shown three things and picks one, then draws it on the table: no letters or numbers.",
      `Everyone else guesses, one word at a time. ${r.seconds ? `The drawing lasts ${r.seconds} seconds, or until everyone has guessed or given up.` : "It lasts until everyone has guessed or given up, or the artist puts the pen down."}`,
      `The first to guess it scores 10, the next 8, and so on down to 4. The artist scores ${ARTIST_EACH} for everyone who gets it.`,
      `Everyone draws ${r.rounds === 1 ? "once" : r.rounds === 2 ? "twice" : "three times"}, and the most points wins.`,
      `Letters of the word come out as hints${r.seconds ? " as the clock runs down" : ` (one for every ${GUESSES_A_HINT} wrong guesses)`}. A guess that's nearly it is "so close!", for your eyes only.`,
      "Throw reactions at the drawing as it's made. At the end, every drawing is in the gallery, to play back.",
      "It's best with people. A computer player can draw some things, and has a go at guessing.",
    ];
  },
  newGame: newDrawGuess,
  apply,
  view,
  bot,
  // Its drawing finished, the computer artist waits for the guesses (the clock, or everyone guessing or giving up, ends it).
  botWaits: (s, seat) => s.phase === "drawing" && seat === s.artist && canDraw(s.prompt) && s.strokes.length >= strokesToDraw(s.prompt),
  // Drawing: as long as a hand takes over the next stroke, and a moment's look before it (longer
  // now and then, a little different each time). Guessing: a good look first, quicker the more
  // there is to see.
  thinkingTime: (s, seat) => {
    if (seat === s.artist) {
      if (s.phase !== "drawing" || !canDraw(s.prompt)) return thinkFor(2, 1);
      const n = s.strokes.length;
      const pause = 350 + ((n * 137 + s.hand * 71) % 9) * 110;
      return strokeMs(s.prompt, n, shiftOf(s)) + pause;
    }
    if (s.phase !== "drawing") return thinkFor(2, 1);
    const seen = Math.min(1, s.strokes.length / (strokesToDraw(s.prompt) || 12));
    return Math.round(4500 - seen * 2200);
  },
  deadline,
  summary(s) {
    const over = s.phase === "finished";
    return {
      game: "drawguess",
      rules: s.rules.name,
      phase: s.phase,
      over,
      hand: s.hand,
      scoreLine: s.points.join(" · "),
      order: over ? rankSeats(s.points.map((score, seat) => ({ seats: [seat], score }))) : null,
      winners: over ? (s.winners ?? []) : null,
      teams: false,
      seats: s.seats,
    };
  },
};
