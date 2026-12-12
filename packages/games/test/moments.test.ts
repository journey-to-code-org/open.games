// Moments: a table sport or a board game marks what's worth making something of, and its view
// hands on the latest. Played through by computer players, each game's moments are well made (an
// id one up each time, a size, a mood, a seat at the table or none), and every game has some.
import { describe, expect, it } from "vitest";
import { PERSONAS } from "@journey-to-code/rules";
import { BOARD_GAMES, SPORT_GAMES, markMoment, momentAfter, reactToMoment, type Moment, type Momentous } from "../src/index.js";

/** The games that mark moments. */
const MOMENTOUS = ["bowling", "minigolf", "billiards", "carrom", "shuffleboard", "crokinole", "flickfootball", "chess", "checkers", "reversi", "dropfour", "tictactoe", "go", "combat", "yacht", "backgammon", "pig", "tenthousand", "shipcaptaincrew", "shutthebox", "liarsdice", "mancala", "dominoes", "ludo", "chinesecheckers", "snakes"];
const STYLES = [{}, { skill: 0.3, sloppy: 0.3 }, { skill: 1, sloppy: 0 }];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyGame = { id: string; presets: unknown[]; seats: { default: number }; normalize: (r: unknown) => any; newGame: (r: any, seats: number, seed: number) => any; apply: (s: any, seat: number, m: any) => any; view: (s: any, seat: number) => { moment?: Moment | null }; bot: (s: any, seat: number, style: any) => any; summary: (s: any) => { over: boolean } };

/** Play a game through with computer players, and keep every new moment the views show. */
function momentsOf(game: AnyGame, seed: number, limit = 4000): Moment[] {
  const seats = game.seats.default;
  let s = game.newGame(game.normalize(game.presets[0]), seats, seed);
  const seen: Moment[] = [];
  for (let moves = 0; !game.summary(s).over && moves < limit; moves++) {
    let moved = false;
    for (let seat = 0; seat < seats && !moved; seat++) {
      const move = game.bot(s, seat, STYLES[(seat + moves) % STYLES.length]);
      if (!move) continue;
      s = game.apply(s, seat, move);
      moved = true;
    }
    if (!moved) break;
    // Every seat sees the same moment.
    const views = Array.from({ length: seats }, (_, seat) => game.view(s, seat).moment ?? null);
    for (const v of views) expect(v).toEqual(views[0]);
    const m = views[0];
    if (m && m.id !== seen.at(-1)?.id) seen.push(m);
  }
  return seen;
}

describe("moments", () => {
  it("are numbered one up each time, on a state changed in place or built afresh", () => {
    const s: Momentous = {};
    markMoment(s, "Strike!", 0, 2);
    markMoment(s, "Gutter ball", 1, 1, "bad");
    expect(s.moment).toEqual({ id: 2, text: "Gutter ball", seat: 1, size: 1, mood: "bad" });
    expect(momentAfter(s, "Checkmate!", 0, 3)).toEqual({ moments: 3, moment: { id: 3, text: "Checkmate!", seat: 0, size: 3, mood: "good" } });
  });

  const games = [...SPORT_GAMES, ...BOARD_GAMES].filter((g) => MOMENTOUS.includes(g.id)) as unknown as AnyGame[];
  it("are marked by every game that says it does", () => {
    expect(games.map((g) => g.id).sort()).toEqual([...MOMENTOUS].sort());
  });

  for (const game of games) {
    it(`${game.id}: comes up as it's played, well made`, () => {
      const all = [1, 7, 42, 99].flatMap((seed) => momentsOf(game, seed));
      expect(all.length, `${game.id} played four games without a moment`).toBeGreaterThan(0);
      for (const m of all) {
        expect(m.text.length).toBeGreaterThan(0);
        expect(m.text.length).toBeLessThanOrEqual(40);
        expect([1, 2, 3]).toContain(m.size);
        expect(["good", "bad"]).toContain(m.mood);
        expect(m.seat === null || (Number.isInteger(m.seat) && m.seat >= 0 && m.seat < game.seats.default)).toBe(true);
      }
    }, 120_000);
  }
});

describe("bots talking about a moment", () => {
  const cast = { bots: [1, 2, 3, 4, 5].map((seat, i) => ({ seat, name: Object.keys(PERSONAS)[i]! })) };
  const always = () => 0;

  it("crows over its own moment, and another cheers it; groans at its own bad one", () => {
    const good = reactToMoment({ seat: 2, size: 3, mood: "good" }, cast, always);
    expect(good.map((r) => r.seat)[0]).toBe(2);
    expect(good).toHaveLength(2);
    const bad = reactToMoment({ seat: 2, size: 1, mood: "bad" }, cast, always);
    expect(bad[0]!.seat).toBe(2);
    // A person's moment: only the others speak, one of them.
    expect(reactToMoment({ seat: 0, size: 3, mood: "good" }, cast, always)).toHaveLength(1);
    // Every persona has something to say, whatever their voice.
    for (const name of Object.keys(PERSONAS)) expect(reactToMoment({ seat: 9, size: 3, mood: "good" }, { bots: [{ seat: 9, name }] }, always)).toHaveLength(1);
    // A small one mostly passes without a word.
    let said = 0;
    let n = 7;
    const rand = () => ((n = (n * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 400; i++) said += reactToMoment({ seat: 0, size: 1, mood: "good" }, cast, rand).length;
    expect(said).toBeLessThan(200);
  });
});
