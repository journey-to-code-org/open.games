// Tower of Ryan's Original mode: the game as it was before Siege and hexes (games 0.1.47), on its
// grid of squares with one road. Games recorded on that version's code are played again here and
// must end exactly as they did then.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mulberry32 } from "@journey-to-code/rules";
import { BULWARK_PRESETS, bulwark, replay, recorder, verifyScore, type BulwarkInput, type TowerKind } from "../src/index.js";

const ORIGINAL = BULWARK_PRESETS.find((p) => p.id === "original")!;
// The presets the recorded games were played with, as the Original.
const OLD = [
  { id: "standard", name: "Standard", lives: 20, gold: 220, toughness: 100, interest: true },
  { id: "gentle", name: "Gentle", lives: 30, gold: 300, toughness: 80, interest: true },
  { id: "grim", name: "Grim", lives: 10, gold: 200, toughness: 125, interest: true },
];

describe("Tower of Ryan: the Original", () => {
  it("plays games recorded on the version before Siege exactly as they went then", () => {
    // Recorded on games 0.1.47's code: the computer player's commands, and how each game ended.
    const games = JSON.parse(readFileSync(new URL("./fixtures/bulwark-original.json", import.meta.url), "utf8")) as {
      preset: number;
      seats: number;
      seed: number;
      ticks: number;
      log: [number, number, BulwarkInput["cmd"], number, number, TowerKind][];
      end: Record<string, unknown>;
    }[];
    expect(games.length).toBeGreaterThan(1);
    for (const g of games) {
      const rules = bulwark.normalize({ ...OLD[g.preset], mode: "original" });
      const s = bulwark.newGame(rules, g.seats, g.seed) as never as Record<string, number & number[]> & { phase: string; creeps: unknown[] };
      const held: BulwarkInput[] = Array.from({ length: g.seats }, () => bulwark.idle);
      let k = 0;
      let leaks = 0;
      let pops = 0;
      let n = 0;
      for (let t = 0; t < g.ticks && s.phase === "play"; t++) {
        while (k < g.log.length && g.log[k]![0] === s.tick + 1) {
          const [, seat, cmd, col, row, kind] = g.log[k++]!;
          held[seat] = bulwark.input({ n: ++n, cmd, col, row, kind });
        }
        bulwark.step(s as never, held);
        for (const e of bulwark.view(s as never).events) {
          if (e.kind === "leak") leaks++;
          if (e.kind === "pop" || e.kind === "boss-down") pops++;
        }
      }
      expect({ tick: s.tick, wave: s.wave, bank: s.bank, lives: s.lives, kills: s.kills, leaked: s.leaked, scores: s.scores, creeps: s.creeps.length, leaks, pops, rng: s.rng }).toEqual(g.end);
    }
  });

  it("is a mode and a preset of its own, and lays one road on a grid of squares", () => {
    expect(ORIGINAL.mode).toBe("original");
    expect(bulwark.normalize({ id: "standard", mode: "original" }).mode).toBe("original");
    expect(bulwark.validate(ORIGINAL)).toEqual([]);
    expect(bulwark.fields.find((f) => f.key === "mode")!.options!.map((o) => o[0])).toEqual(["classic", "siege", "wild", "original"]);
    expect(bulwark.describe(ORIGINAL)[0]).toMatch(/Original/);
    const s = bulwark.newGame(ORIGINAL, 1, 5);
    bulwark.step(s, []);
    const build = bulwark.view(s).build!;
    expect(build).toMatchObject({ cols: 12, rows: 16, cell: 500 });
    expect(build.shape).toBeUndefined();
    expect(build.entries).toBeUndefined();
    expect(build.closed).toEqual((s as { road: number[] }).road);
    // Its last column is there to build on: a command for column 11 isn't cut down to the hexes' 10.
    expect(bulwark.input({ n: 1, cmd: "build", col: 11, row: 15, kind: "dart" }).col).toBe(11);
  });

  it("plays to the end with the computer player, and a run's score can be checked by playing it again", () => {
    for (const seats of [1, 4]) {
      const state = bulwark.newGame(ORIGINAL, seats, 21);
      const rand = mulberry32(9);
      const rec = recorder(bulwark, seats);
      for (let t = 0; t < bulwark.rate * 60 * 8 && !bulwark.summary(state).over; t++) bulwark.step(state, rec.tick(Array.from({ length: seats }, (_, seat) => bulwark.bot(state, seat, { skill: 0.7 }, rand))));
      const score = bulwark.summary(state).score;
      expect(score).toBeGreaterThan(0);
      expect(replay(bulwark, ORIGINAL, seats, 21, rec.log)).toEqual(state);
      expect(verifyScore(bulwark, ORIGINAL, seats, 21, rec.log, score)).toBe(true);
      expect(verifyScore(bulwark, ORIGINAL, seats, 21, rec.log, score + 10)).toBe(false);
    }
  });
});
