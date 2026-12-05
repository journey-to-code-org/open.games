// Tower of Ryan's Siege mode, and what it must leave alone: Classic plays exactly as it did, the
// waves lay road only where it is shorter, smashers hurt and knock down towers and go through one
// only when that is quicker, nobody is ever stuck or walks where it can't, and the tower limits.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mulberry32 } from "@journey-to-code/rules";
import {
  BULWARK_BOT_MAX_TOWERS,
  BULWARK_BOT_UPGRADE_AT,
  BULWARK_BUILD_ON_ROAD,
  BULWARK_CREEPS,
  BULWARK_GRID,
  BULWARK_PRESETS,
  BULWARK_ROAD_REACH,
  BULWARK_ROAD_TICKS,
  bulwark,
  type BulwarkInput,
  type BulwarkState,
  type CreepKind,
  type TowerKind,
} from "../src/index.js";

const { cols: COLS, rows: ROWS, cell: CELL } = BULWARK_GRID;
const CLASSIC = BULWARK_PRESETS[0]!;
const SIEGE = BULWARK_PRESETS.find((p) => p.id === "siege")!;
let n = 0;
const cmd = (c: BulwarkInput["cmd"], col = 0, row = 0, kind: TowerKind = "dart"): BulwarkInput => ({ n: ++n, cmd: c, col, row, kind });
const nope = (s: BulwarkState) => s.events.find((e) => e.kind === "nope")?.text;
const at = (cell: number): [number, number] => [cell % COLS, Math.floor(cell / COLS)];
const mid = (cell: number) => [(cell % COLS) * CELL + CELL / 2, Math.floor(cell / COLS) * CELL + CELL / 2] as const;
/** A Siege game with the waves held off, so a test has the field to itself. */
function quiet(seed = 1) {
  const s = bulwark.newGame(bulwark.normalize(SIEGE), 1, seed);
  bulwark.step(s, []);
  s.next!.at = 1e9;
  s.bank = 100_000;
  return s;
}
/** A walker put down in the middle of road square `cell`, as Siege's walkers are. */
function walker(s: BulwarkState, kind: CreepKind, cell: number, hp = 1e7) {
  const [x, y] = mid(cell);
  const c = { id: s.nextId++, kind, d: 0, hp, max: hp, slow: 0, slowTo: 10, bounty: 1, x, y, to: cell, hold: 0, smash: BULWARK_CREEPS[kind].smash };
  s.creeps.push(c);
  return c;
}
/** The square a walker is standing in. */
const squareUnder = (c: { x?: number; y?: number }) => (c.y! < 0 || c.y! >= ROWS * CELL ? -1 : Math.floor(c.y! / CELL) * COLS + Math.floor(c.x! / CELL));
const isRoad = (s: BulwarkState, cell: number) => s.road.includes(cell) || s.laid.includes(cell);
const ground = (s: BulwarkState, cell: number) => cell >= 0 && cell < COLS * ROWS && !isRoad(s, cell) && !s.towers.some((t) => t.row * COLS + t.col === cell);

/** A square in the middle of a run of road across, with bare ground below it and either side of that. */
function acrossRun(s: BulwarkState): number {
  for (let i = 2; i < s.road.length - 2; i++) {
    const c = s.road[i]!;
    const [col, row] = at(c);
    if (col < 2 || col > COLS - 3 || row > ROWS - 3) continue;
    if (s.road[i - 1] !== c - 1 && s.road[i - 1] !== c + 1) continue;
    if (s.road[i + 1] !== c - 1 && s.road[i + 1] !== c + 1) continue;
    if (ground(s, c + COLS - 1) && ground(s, c + COLS) && ground(s, c + COLS + 1)) return c;
  }
  throw new Error("no run across with ground below");
}

describe("Tower of Ryan: Classic is as it was", () => {
  it("replays recorded Classic games tick for tick, with the same enemies doing the same things", () => {
    // Recorded on the code before Siege existed: the computer player's commands, and how it ended.
    const games = JSON.parse(readFileSync(new URL("./fixtures/bulwark-classic.json", import.meta.url), "utf8")) as {
      preset: number;
      seats: number;
      seed: number;
      ticks: number;
      log: [number, number, BulwarkInput["cmd"], number, number, TowerKind][];
      end: Record<string, unknown>;
    }[];
    for (const g of games) {
      const s = bulwark.newGame(bulwark.normalize(BULWARK_PRESETS[g.preset]), g.seats, g.seed);
      const held: BulwarkInput[] = Array.from({ length: g.seats }, () => bulwark.idle);
      let k = 0;
      let leaks = 0;
      let pops = 0;
      let cmdN = 0;
      for (let t = 0; t < g.ticks && s.phase === "play"; t++) {
        while (k < g.log.length && g.log[k]![0] === s.tick + 1) {
          const [, seat, c, col, row, kind] = g.log[k++]!;
          held[seat] = { n: ++cmdN, cmd: c, col, row, kind };
        }
        bulwark.step(s, held);
        for (const e of s.events) {
          if (e.kind === "leak") leaks++;
          if (e.kind === "pop" || e.kind === "boss-down") pops++;
          expect(["struck", "tower-down", "laid", "roadworks"]).not.toContain(e.kind);
        }
        for (const c of s.creeps) expect(c.x).toBeUndefined();
      }
      expect({ tick: s.tick, wave: s.wave, bank: s.bank, lives: s.lives, kills: s.kills, leaked: s.leaked, scores: s.scores, creeps: s.creeps.length, leaks, pops, rng: s.rng }).toEqual(g.end);
      expect(s.laid).toEqual([]);
      expect(s.ways).toBe(0);
      expect(s.towers.every((t) => t.hp === t.maxHp)).toBe(true);
    }
  });

  it("is the default, and rules saved before there were modes are Classic", () => {
    expect(bulwark.normalize(undefined).mode).toBe("classic");
    expect(bulwark.normalize({ id: "grim", name: "Grim", lives: 10, gold: 200, toughness: 125, interest: true }).mode).toBe("classic");
    expect(BULWARK_PRESETS.filter((p) => p.id !== "siege").every((p) => p.mode === "classic")).toBe(true);
    expect(bulwark.normalize({ id: "standard", mode: "siege" }).mode).toBe("siege");
    expect(bulwark.normalize({ id: "standard", mode: "lava" }).mode).toBe("classic");
    expect(bulwark.fields.find((f) => f.key === "mode")).toBeTruthy();
    expect(bulwark.validate({ ...CLASSIC, mode: "lava" as never })).toHaveLength(1);
  });

  it("still keeps towers off the road, and the road in the view closed", () => {
    const s = bulwark.newGame(CLASSIC, 1, 3);
    const [col, row] = at(s.road[6]!);
    bulwark.step(s, [cmd("build", col, row)]);
    expect(nope(s)).toBe("That's the road");
    expect(bulwark.view(s).build!.closed).toEqual(s.road);
    expect(bulwark.view(s).build!.laid).toBeUndefined();
  });
});

describe("Tower of Ryan: Siege", () => {
  it("lays road when a shorter way exists, and walks it", () => {
    const s = quiet(2);
    // Put a grunt on each square of the road in turn until one sees a way down it could lay that is
    // shorter than walking: on a road that winds there always is one.
    let found: { here: number; grunt: ReturnType<typeof walker> } | null = null;
    for (const here of s.road.slice(0, -1)) {
      const g = walker(s, "grunt", here);
      bulwark.step(s, []);
      if (g.plan?.length) {
        found = { here, grunt: g };
        break;
      }
      s.creeps = [];
      s.events = [];
    }
    expect(found).not.toBeNull();
    const { grunt } = found!;
    const plan = [...grunt.plan!];
    expect(plan.length).toBeGreaterThan(0);
    expect(plan.length).toBeLessThanOrEqual(BULWARK_ROAD_REACH);
    for (const p of plan) expect(isRoad(s, p)).toBe(false);
    // A square at a time, each taking its time.
    const walked = new Set<number>();
    const tick = () => {
      bulwark.step(s, []);
      if (s.creeps[0]) walked.add(squareUnder(s.creeps[0]));
    };
    for (let t = 0; t < BULWARK_ROAD_TICKS - 5; t++) tick();
    expect(s.laid).toEqual([]);
    const ways = s.ways;
    for (let t = 0; t < plan.length * (BULWARK_ROAD_TICKS + 60) + 40 && s.laid.length < plan.length; t++) tick();
    expect(s.laid).toEqual(plan);
    expect(s.ways).toBeGreaterThan(ways);
    // The road it laid is in the view, and it walks it.
    expect(bulwark.view(s).build!.laid).toEqual(plan);
    for (let t = 0; t < 400 && s.creeps.length; t++) tick();
    expect(plan.every((p) => walked.has(p))).toBe(true);
  });

  it("lays no road when there is no shorter way, nor any kind that doesn't lay road", () => {
    const s = quiet(2);
    // On the last stretch to the gate nothing can be shorter.
    walker(s, "grunt", s.road[s.road.length - 2]!);
    for (let t = 0; t < 300; t++) bulwark.step(s, []);
    expect(s.laid).toEqual([]);
    // Where a grunt would lay road, a runner just walks.
    const t2 = quiet(2);
    for (const here of t2.road.slice(0, -1)) walker(t2, "runner", here);
    for (let t = 0; t < 2000 && t2.creeps.length; t++) {
      bulwark.step(t2, []);
      expect(t2.events.some((e) => e.kind === "laid" || e.kind === "roadworks")).toBe(false);
    }
    expect(t2.laid).toEqual([]);
    expect(Object.values(BULWARK_CREEPS).filter((k) => k.roadworks)).toHaveLength(1);
  });

  it("gives towers hit points, and smashers wear them down and knock them over, leaving nothing behind", () => {
    const s = quiet(4);
    const c = acrossRun(s);
    const [col, row] = at(c + COLS);
    bulwark.step(s, [cmd("build", col, row, "dart")]);
    const tower = s.towers[0]!;
    expect(tower.hp).toBe(tower.maxHp);
    expect(tower.maxHp).toBeGreaterThan(0);
    // Upgraded, it can take more.
    bulwark.step(s, [cmd("upgrade", col, row)]);
    expect(tower.maxHp).toBeGreaterThan(150);
    const full = bulwark.view(s).build!.built[0]!.sell;
    const ways = s.ways;
    // A brute standing beside it, going nowhere (the gate is far): it strikes on its clock.
    const brute = walker(s, "brute", c);
    brute.to = c;
    const bank = s.bank;
    let struck = 0;
    for (let t = 0; t < 30_000 && s.towers.length; t++) {
      // Keep it where it is, so it is the blows we are watching.
      const [x, y] = mid(c);
      brute.x = x;
      brute.y = y;
      bulwark.step(s, []);
      struck += s.events.filter((e) => e.kind === "struck").length;
      if (struck === 1 && s.towers.length) {
        expect(tower.hp).toBeLessThan(tower.maxHp);
        expect(bulwark.view(s).build!.built[0]!.health).toBeLessThan(1000);
        expect(bulwark.view(s).build!.built[0]!.sell).toBeLessThan(full);
      }
    }
    expect(struck).toBeGreaterThan(1);
    expect(s.towers).toHaveLength(0);
    expect(s.events.some((e) => e.kind === "tower-down")).toBe(true);
    const v = bulwark.view(s);
    expect(v.build!.built).toHaveLength(0);
    expect(v.things.some((t) => t.id === tower.id)).toBe(false);
    expect(s.bank).toBe(bank);
    expect(s.ways).toBeGreaterThan(ways);
    // The square is free again.
    bulwark.step(s, [cmd("build", col, row, "frost")]);
    expect(s.towers).toHaveLength(1);
  });

  it("never touches a tower with a kind that doesn't smash", () => {
    const s = quiet(4);
    const c = acrossRun(s);
    bulwark.step(s, [cmd("build", ...at(c + COLS), "dart")]);
    for (const kind of ["grunt", "runner", "swarm"] as const) walker(s, kind, c);
    for (let t = 0; t < 2000; t++) bulwark.step(s, []);
    expect(s.towers[0]!.hp).toBe(s.towers[0]!.maxHp);
  });

  it("goes through a tower in its way only when that is quicker than going round", () => {
    for (const weak of [true, false]) {
      const s = quiet(4);
      const c = acrossRun(s);
      // A way round the square c, under it: down, along, back up.
      s.laid.push(c + COLS - 1, c + COLS, c + COLS + 1);
      s.ways++;
      bulwark.step(s, [cmd("build", ...at(c), "dart")]);
      expect(s.towers).toHaveLength(1);
      const tower = s.towers[0]!;
      if (weak) tower.hp = 1;
      else tower.hp = tower.maxHp = 100_000;
      s.ways++;
      const i = s.road.indexOf(c);
      const brute = walker(s, "brute", s.road[i - 2]!);
      const runner = walker(s, "runner", s.road[i - 2]!);
      const went = new Map<number, Set<number>>([[brute.id, new Set()], [runner.id, new Set()]]);
      for (let t = 0; t < 1500; t++) {
        bulwark.step(s, []);
        for (const k of s.creeps) went.get(k.id)?.add(squareUnder(k));
      }
      // The runner always goes round.
      expect(went.get(runner.id)!.has(c)).toBe(false);
      expect(went.get(runner.id)!.has(c + COLS)).toBe(true);
      // The brute goes through when the tower is next to nothing, and round when it would take an age.
      expect(went.get(brute.id)!.has(c)).toBe(weak);
      expect(went.get(brute.id)!.has(c + COLS)).toBe(!weak);
      expect(s.towers.length).toBe(weak ? 0 : 1);
    }
  });

  it("lets towers go on the road, but never so as to close the way down", () => {
    const s = quiet(5);
    // The first square of the road is the only way in.
    bulwark.step(s, [cmd("build", ...at(s.road[0]!))]);
    expect(nope(s)).toBe("That would close the way");
    bulwark.step(s, [cmd("build", ...at(s.road[9]!))]);
    expect(nope(s)).toBe("That would close the way");
    expect(s.towers).toHaveLength(0);
    // With a way round, it may.
    const c = acrossRun(s);
    s.laid.push(c + COLS - 1, c + COLS, c + COLS + 1);
    s.ways++;
    bulwark.step(s, [cmd("build", ...at(c))]);
    expect(s.towers).toHaveLength(1);
    // And not where somebody is standing.
    walker(s, "grunt", c + 1);
    bulwark.step(s, [cmd("build", ...at(c + 1))]);
    expect(nope(s)).toBe("Something is in the way");
    // Nor where a walker that can't smash would be left with no way out: a tower on c, a runner under
    // it on the way round, and the way round's far end shut.
    const s2 = quiet(5);
    const c2 = acrossRun(s2);
    s2.laid.push(c2 + COLS - 1, c2 + COLS, c2 + COLS + 1);
    s2.ways++;
    bulwark.step(s2, [cmd("build", ...at(c2))]);
    expect(s2.towers).toHaveLength(1);
    walker(s2, "runner", c2 + COLS);
    bulwark.step(s2, [cmd("build", ...at(c2 + COLS + 1))]);
    expect(nope(s2)).toBe("That would close the way");
    expect(s2.towers).toHaveLength(1);
    expect(bulwark.view(s2).build!.closed).toEqual([]);
  });

  it("keeps every walker on road, never back and forth, never stuck, and every game can end", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = bulwark.newGame(bulwark.normalize({ ...SIEGE, lives: 50 }), 1, seed);
      const rand = mulberry32(seed);
      const last = new Map<number, { cells: number[]; ways: number[]; born: number }>();
      let roadDrops = 0;
      for (let t = 0; t < 60 * 60 * 8 && s.phase === "play"; t++) {
        let input = bulwark.bot(s, 0, { skill: 0.8, sloppy: 0 } as never, rand);
        // A player who keeps trying to wall the road off, as a player in Siege will.
        if (t % 300 === 150) {
          const cell = [...s.road, ...s.laid][Math.floor(rand() * (s.road.length + s.laid.length))]!;
          input = { n: (s.seen[0] ?? 0) + 1, cmd: "build", col: cell % COLS, row: Math.floor(cell / COLS), kind: "dart" };
          roadDrops++;
        }
        bulwark.step(s, [input]);
        for (const c of s.creeps) {
          if (c.x === undefined) continue;
          const here = squareUnder(c);
          if (here >= 0) {
            // On road, never on a standing tower.
            expect(isRoad(s, here)).toBe(true);
            expect(s.towers.some((tw) => tw.row * COLS + tw.col === here)).toBe(false);
          }
          const seen = last.get(c.id) ?? { cells: [], ways: [], born: s.tick };
          if (here >= 0 && seen.cells.at(-1) !== here) {
            // Back to the square it just left, with the ground unchanged since it was last there: never.
            if (seen.cells.at(-2) === here) expect(seen.ways.at(-2)).not.toBe(s.ways);
            seen.cells.push(here);
            seen.ways.push(s.ways);
          }
          last.set(c.id, seen);
          // Nobody is on the field for ever: two minutes is long even for a grunt laying four squares.
          expect(s.tick - seen.born).toBeLessThan(60 * 120);
        }
      }
      expect(roadDrops).toBeGreaterThan(10);
      // The waves keep coming and going: through the gate or brought down.
      expect(s.wave).toBeGreaterThan(3);
      expect(s.kills + s.leaked).toBeGreaterThan(50);
    }
  });

  it("works the ways down out only when the ground changes", () => {
    const s = quiet(6);
    for (const here of s.road.slice(5, 20)) walker(s, "runner", here);
    const ways = s.ways;
    for (let t = 0; t < 300; t++) bulwark.step(s, []);
    expect(s.ways).toBe(ways);
    const c = acrossRun(s);
    bulwark.step(s, [cmd("build", ...at(c + COLS))]);
    expect(s.ways).toBe(ways + 1);
  });
});

describe("Tower of Ryan: how many towers", () => {
  it("has its limits as named numbers, raised", () => {
    expect(BULWARK_BOT_UPGRADE_AT).toBe(36);
    expect(BULWARK_BOT_MAX_TOWERS).toBe(90);
    expect(BULWARK_BUILD_ON_ROAD).toEqual({ classic: false, siege: true });
  });

  it("is bounded by room alone: every square but the road in Classic, and in Siege road too where a way round is left", () => {
    const fill = (rules: typeof CLASSIC, loop: boolean) => {
      const s = bulwark.newGame(rules, 1, 8);
      bulwark.step(s, []);
      s.next!.at = 1e9;
      s.bank = 1e7;
      if (loop) {
        // Road the waves laid, round a square of the first road.
        const c = acrossRun(s);
        s.laid.push(c + COLS - 1, c + COLS, c + COLS + 1);
        s.ways++;
      }
      for (let cell = 0; cell < COLS * ROWS; cell++) bulwark.step(s, [cmd("build", ...at(cell))]);
      return s;
    };
    const classic = fill(CLASSIC, false);
    expect(classic.towers).toHaveLength(COLS * ROWS - classic.road.length);
    // On one road every square of it is the only way down, so Siege fits exactly as many.
    const siege = fill(SIEGE, false);
    expect(siege.towers).toHaveLength(classic.towers.length);
    // With a way round, a square of road can take a tower, which Classic never allows.
    const looped = fill(SIEGE, true);
    expect(looped.towers.some((t) => looped.road.includes(t.row * COLS + t.col))).toBe(true);
  });

  it("keeps the computer player under its own limit", () => {
    for (const rules of [CLASSIC, SIEGE]) {
      const s = bulwark.newGame(rules, 1, 9);
      bulwark.step(s, []);
      s.next!.at = 1e9;
      s.bank = 1e9;
      const rand = mulberry32(1);
      for (let t = 0; t < 60 * 400; t++) bulwark.step(s, [bulwark.bot(s, 0, { skill: 1, sloppy: 0 } as never, rand)]);
      expect(s.towers.length).toBeLessThanOrEqual(BULWARK_BOT_MAX_TOWERS);
      expect(s.towers.length).toBeGreaterThan(60);
    }
  });
});
