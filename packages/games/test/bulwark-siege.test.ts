// Tower of Ryan's Siege mode on hexes, and what Classic keeps: road-layers plan by A* and lay road only
// where that comes cheaper, smashers hurt and knock down towers and go through one only when that is quicker, a
// tower never closes any way in's road to the gate, nobody is ever stuck or walks where it can't,
// and the tower limits. Plus: the same commands play the same game, tick for tick.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mulberry32 } from "@journey-to-code/rules";
import {
  BULWARK_BOT_MAX_TOWERS,
  BULWARK_BOT_UPGRADE_AT,
  BULWARK_BUILD_ON_ROAD,
  BULWARK_CREEPS,
  BULWARK_HEX,
  BULWARK_PRESETS,
  BULWARK_ROAD_DREAD,
  BULWARK_ROAD_REACH,
  BULWARK_ROAD_SHARE,
  BULWARK_ROAD_TICKS,
  bulwark,
  hexAt,
  hexDistance,
  hexNeighbours,
  type BulwarkInput,
  type BulwarkState,
  type CreepKind,
  type TowerKind,
} from "../src/index.js";

const { cols: COLS, rows: ROWS, width: HEX_W, rowStep: ROW_STEP, left: LEFT, top: TOP, radius: R } = BULWARK_HEX;
const CLASSIC = BULWARK_PRESETS[0]!;
const SIEGE = BULWARK_PRESETS.find((p) => p.id === "siege")!;
let n = 0;
const cmd = (c: BulwarkInput["cmd"], col = 0, row = 0, kind: TowerKind = "dart"): BulwarkInput => ({ n: ++n, cmd: c, col, row, kind });
const nope = (s: BulwarkState) => s.events.find((e) => e.kind === "nope")?.text;
const at = (cell: number): [number, number] => [cell % COLS, Math.floor(cell / COLS)];
const mid = (cell: number): [number, number] => [LEFT + HEX_W * (cell % COLS) + (Math.floor(cell / COLS) & 1 ? HEX_W / 2 : 0), TOP + ROW_STEP * Math.floor(cell / COLS)];
const ALL = Array.from({ length: COLS * ROWS }, (_, c) => c);
/** A Siege game with the waves held off, so a test has the field to itself. */
function quiet(seed = 1, rules = SIEGE) {
  const s = bulwark.newGame(bulwark.normalize(rules), 1, seed);
  bulwark.step(s, []);
  s.next!.at = 1e9;
  s.bank = 100_000;
  return s;
}
/** A walker put down in the middle of road hex `cell`, as the game's walkers are. */
function walker(s: BulwarkState, kind: CreepKind, cell: number, hp = 1e7) {
  const [x, y] = mid(cell);
  const c = { id: s.nextId++, kind, d: 0, hp, max: hp, slow: 0, slowTo: 10, bounty: 1, x, y, door: 0, fx: x, fy: y, to: cell, part: HEX_W, hold: 0, smash: s.rules.mode === "siege" ? BULWARK_CREEPS[kind].smash : 0 };
  s.creeps.push(c);
  return c;
}
/** The hex a walker is standing in, or -1 off the field. */
const hexUnder = (c: { x: number; y: number }) => (c.y < TOP - R || c.y > TOP + ROW_STEP * (ROWS - 1) + R ? -1 : hexAt(c.x, c.y));
const isRoad = (s: BulwarkState, cell: number) => s.road.includes(cell) || s.laid.includes(cell);
const ground = (s: BulwarkState, cell: number) => cell >= 0 && !isRoad(s, cell) && !s.towers.some((t) => t.row * COLS + t.col === cell);
/** Hexes to the gate over open road, leaving out `without`. */
function toGate(s: BulwarkState, without = -1): Map<number, number> {
  const blocked = new Set(s.towers.filter((t) => t.kind !== "trap").map((t) => t.row * COLS + t.col));
  const dist = new Map<number, number>();
  if (s.exit === without || blocked.has(s.exit)) return dist;
  dist.set(s.exit, 0);
  const q = [s.exit];
  for (let i = 0; i < q.length; i++) for (const x of hexNeighbours(q[i]!)) if (isRoad(s, x) && x !== without && !blocked.has(x) && !dist.has(x)) (dist.set(x, dist.get(q[i]!)! + 1), q.push(x));
  return dist;
}
/**
 * A road hex c on the first road with a way round it to lay: two hexes of bare ground g1, g2, side
 * by side, g1 beside the hex before c and g2 beside the hex after it.
 */
function bypass(s: BulwarkState): { c: number; before: number; lane: [number, number] } {
  const p = s.paths[0]!;
  for (let i = 3; i < p.length - 3; i++) {
    const [a, c, b] = [p[i - 1]!, p[i]!, p[i + 1]!];
    for (const g1 of hexNeighbours(c)) {
      for (const g2 of hexNeighbours(c)) {
        if (g1 === g2 || !ground(s, g1) || !ground(s, g2) || hexDistance(g1, g2) !== 1) continue;
        if (hexDistance(g1, a) !== 1 || hexDistance(g2, b) !== 1) continue;
        // Only the road it is meant to join: nothing else beside the lane.
        if ([g1, g2].some((g) => hexNeighbours(g).some((x) => isRoad(s, x) && ![a, c, b].includes(x)))) continue;
        return { c, before: p[i - 2]!, lane: [g1, g2] };
      }
    }
  }
  throw new Error("no road with room round it");
}
const layLane = (s: BulwarkState, lane: readonly number[]) => {
  s.laid.push(...lane);
  s.ways++;
};

describe("Tower of Ryan: the same commands, the same game", () => {
  it("replays recorded games tick for tick, from the commands alone", () => {
    // Recorded on this code: the computer player's commands, and how it ended.
    const games = JSON.parse(readFileSync(new URL("./fixtures/bulwark-replays.json", import.meta.url), "utf8")) as {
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
          if (BULWARK_PRESETS[g.preset]!.mode === "classic") expect(["struck", "tower-down", "laid", "roadworks"]).not.toContain(e.kind);
        }
      }
      expect({ tick: s.tick, wave: s.wave, bank: s.bank, lives: s.lives, kills: s.kills, leaked: s.leaked, scores: s.scores, creeps: s.creeps.length, leaks, pops, rng: s.rng }).toEqual(g.end);
      if (BULWARK_PRESETS[g.preset]!.mode === "classic") {
        expect(s.laid).toEqual([]);
        expect(s.ways).toBe(0);
        expect(s.towers.every((t) => t.hp === t.maxHp)).toBe(true);
      }
    }
  });

  it("is Classic by default, and rules saved before there were modes are Classic", () => {
    expect(bulwark.normalize(undefined).mode).toBe("classic");
    expect(bulwark.normalize({ id: "grim", name: "Grim", lives: 10, gold: 200, toughness: 125, interest: true }).mode).toBe("classic");
    expect(BULWARK_PRESETS.filter((p) => !["siege", "original", "wild", "lanes", "rivals", "traitor"].includes(p.id)).every((p) => p.mode === "classic")).toBe(true);
    expect(bulwark.normalize({ id: "standard", mode: "siege" }).mode).toBe("siege");
    expect(bulwark.normalize({ id: "standard", mode: "lava" }).mode).toBe("classic");
    expect(bulwark.validate({ ...CLASSIC, mode: "lava" as never })).toHaveLength(1);
  });

  it("keeps Classic's towers off every road, and the roads in the view closed", () => {
    const s = quiet(3, CLASSIC);
    for (const cell of [...s.entries, s.exit, ...s.road.slice(0, 10)]) {
      bulwark.step(s, [cmd("build", ...at(cell))]);
      expect(nope(s)).toBe("Only walls and spikes go on the road");
    }
    expect(bulwark.view(s).build!.closed).toEqual(s.road);
    expect(bulwark.view(s).build!.laid).toBeUndefined();
  });
});

describe("Tower of Ryan: Siege on hexes", () => {
  it("plans the cheapest way by A*, lays road only where that beats the road, and walks it", () => {
    let found: { s: BulwarkState; from: number; plan: number[] } | null = null;
    for (let seed = 1; seed <= 12 && !found; seed++) {
      const s = quiet(seed);
      for (const here of s.road.filter((c) => c !== s.exit)) {
        const g = walker(s, "grunt", here);
        bulwark.step(s, []);
        if (g.plan?.some((p) => !isRoad(s, p))) {
          found = { s, from: here, plan: [...g.plan] };
          break;
        }
        s.creeps = [];
        s.events = [];
      }
    }
    expect(found).not.toBeNull();
    const { s, from, plan } = found!;
    const bare = plan.filter((p) => !isRoad(s, p));
    expect(bare.length).toBeLessThanOrEqual(BULWARK_ROAD_REACH);
    // The whole way to the gate, one hex after another.
    expect(plan.at(-1)).toBe(s.exit);
    [from, ...plan].slice(1).forEach((p, i) => expect(hexDistance([from, ...plan][i]!, p)).toBe(1));
    // With no towers about, the price is time (laying counted at the wave's share): less than the road as it is.
    const walk = Math.ceil(HEX_W / BULWARK_CREEPS.grunt.speed);
    expect(plan.length * walk + bare.length * Math.ceil(BULWARK_ROAD_TICKS / BULWARK_ROAD_SHARE)).toBeLessThan(toGate(s).get(from)! * walk);
    const walked = new Set<number>();
    const tick = () => {
      bulwark.step(s, []);
      if (s.creeps[0]) walked.add(hexUnder(s.creeps[0]));
    };
    for (let t = 0; t < plan.length * (BULWARK_ROAD_TICKS + 60) + 400 && s.creeps.length; t++) tick();
    expect(s.laid).toEqual(bare);
    expect(bulwark.view(s).build!.laid).toEqual(bare);
    expect(plan.every((p) => walked.has(p))).toBe(true);
  });

  it("goes round where the towers reach when that is worth it, never paying more than the way they cover", () => {
    // Its price for a way: the time, and the hurt in reach of towers at BULWARK_ROAD_DREAD ticks a point.
    const dangerOf = (s: BulwarkState) => {
      const d = new Map<number, number>();
      for (const t of s.towers) {
        const lv = ([{ range: 2, dmg: 9, cool: 18 }, { range: 3, dmg: 17, cool: 16 }, { range: 3, dmg: 32, cool: 13 }] as const)[t.level - 1]!;
        for (const c of ALL) if (hexDistance(t.row * COLS + t.col, c) <= lv.range) d.set(c, (d.get(c) ?? 0) + Math.round((lv.dmg * 256) / lv.cool));
      }
      return d;
    };
    const walk = Math.ceil(HEX_W / BULWARK_CREEPS.grunt.speed);
    const price = (s: BulwarkState, d: Map<number, number>, from: number, way: number[], laid: Set<number>) => {
      let sum = 0;
      let at = from;
      for (const p of way) {
        const spend = (cell: number, ticks: number) => ticks + Math.floor((ticks * (d.get(cell) ?? 0) * BULWARK_ROAD_DREAD) / 256);
        if (laid.has(p)) sum += Math.ceil(BULWARK_ROAD_TICKS / BULWARK_ROAD_SHARE) + spend(at, BULWARK_ROAD_TICKS) - BULWARK_ROAD_TICKS;
        sum += spend(p, walk);
        at = p;
      }
      return sum;
    };
    let dodged = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const s = quiet(seed);
      // Darts beside the first road, half way down.
      const p = s.paths[0]!;
      for (const r of p.slice(Math.floor(p.length / 3), Math.floor(p.length / 3) + 5))
        for (const g of hexNeighbours(r)) if (ground(s, g) && s.towers.length < 4) bulwark.step(s, [cmd("build", ...at(g), "dart")]);
      const d = dangerOf(s);
      const g = walker(s, "grunt", p[2]!);
      bulwark.step(s, []);
      expect(g.plan).toBeDefined();
      const way = g.plan!;
      const laid = new Set(way.filter((c) => !isRoad(s, c)));
      // The shortest way along the road: downhill on hexes to the gate.
      const dist = toGate(s);
      const shortest: number[] = [];
      for (let atCell = p[2]!; atCell !== s.exit; ) {
        atCell = hexNeighbours(atCell).find((n) => dist.get(n) === dist.get(atCell)! - 1)!;
        shortest.push(atCell);
      }
      expect(price(s, d, p[2]!, way, laid)).toBeLessThanOrEqual(price(s, d, p[2]!, shortest, new Set()));
      const hurt = (w: number[]) => w.reduce((sum, c) => sum + (d.get(c) ?? 0), 0);
      if (hurt(way) < hurt(shortest)) dodged++;
    }
    expect(dodged).toBeGreaterThan(0);
  });

  it("lays no road when there is no cheaper way, nor any kind that doesn't lay road, nor in Classic", () => {
    const s = quiet(2);
    // Beside the gate nothing can be shorter.
    walker(s, "grunt", hexNeighbours(s.exit).find((c) => s.road.includes(c))!);
    for (let t = 0; t < 300; t++) bulwark.step(s, []);
    expect(s.laid).toEqual([]);
    for (const rules of [SIEGE, CLASSIC]) {
      const t2 = quiet(2, rules);
      for (const here of t2.road.filter((c) => c !== t2.exit)) walker(t2, rules === SIEGE ? "runner" : "grunt", here);
      for (let t = 0; t < 2000 && t2.creeps.length; t++) {
        bulwark.step(t2, []);
        expect(t2.events.some((e) => e.kind === "laid" || e.kind === "roadworks")).toBe(false);
      }
      expect(t2.laid).toEqual([]);
    }
    expect(Object.entries(BULWARK_CREEPS).filter(([, k]) => k.roadworks).map(([kind]) => kind)).toEqual(["grunt", "bridger"]);
    expect(Object.entries(BULWARK_CREEPS).filter(([, k]) => k.roadworks && !k.wild).map(([kind]) => kind)).toEqual(["grunt"]);
  });

  it("gives towers hit points, and smashers on a hex beside one wear it down and knock it over, leaving nothing behind", () => {
    const s = quiet(4);
    const road = s.paths[0]![8]!;
    const spot = hexNeighbours(road).find((c) => ground(s, c))!;
    bulwark.step(s, [cmd("build", ...at(spot), "dart")]);
    const tower = s.towers[0]!;
    expect(tower.hp).toBe(tower.maxHp);
    bulwark.step(s, [cmd("upgrade", ...at(spot))]);
    expect(tower.maxHp).toBeGreaterThan(150);
    const full = bulwark.view(s).build!.built[0]!.sell;
    const ways = s.ways;
    const brute = walker(s, "brute", road);
    const bank = s.bank;
    let struck = 0;
    for (let t = 0; t < 30_000 && s.towers.length; t++) {
      // Keep it where it is, so it is the blows we are watching.
      [brute.x, brute.y] = mid(road);
      brute.fx = brute.x;
      brute.fy = brute.y;
      brute.to = road;
      brute.part = 0;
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
    expect(s.events.find((e) => e.kind === "tower-down")).toMatchObject({ amount: 2 });
    const v = bulwark.view(s);
    expect(v.build!.built).toHaveLength(0);
    expect(v.things.some((t) => t.id === tower.id)).toBe(false);
    expect(s.bank).toBe(bank);
    expect(s.ways).toBeGreaterThan(ways);
    s.creeps = [];
    bulwark.step(s, [cmd("build", ...at(spot), "frost")]);
    expect(s.towers).toHaveLength(1);
  });

  it("never lets a smasher touch a tower two hexes off, nor a kind that doesn't smash any tower", () => {
    const s = quiet(4);
    const road = s.paths[0]![8]!;
    const two = ALL.find((c) => hexDistance(c, road) === 2 && ground(s, c) && hexNeighbours(c).every((x) => !isRoad(s, x)))!;
    const one = hexNeighbours(road).find((c) => ground(s, c))!;
    bulwark.step(s, [cmd("build", ...at(two), "dart")]);
    const b = walker(s, "brute", road);
    for (let t = 0; t < 400; t++) {
      [b.x, b.y] = mid(road);
      b.fx = b.x;
      b.fy = b.y;
      b.part = 0;
      b.to = road;
      bulwark.step(s, []);
    }
    expect(s.towers[0]!.hp).toBe(s.towers[0]!.maxHp);
    s.creeps = [];
    bulwark.step(s, [cmd("build", ...at(one), "dart")]);
    for (const kind of ["grunt", "runner", "swarm"] as const) walker(s, kind, road);
    for (let t = 0; t < 2000; t++) bulwark.step(s, []);
    expect(s.towers.every((t) => t.hp === t.maxHp)).toBe(true);
  });

  it("goes through a tower in its way only when that is quicker than going round", () => {
    for (const weak of [true, false]) {
      const s = quiet(4);
      const { c, before, lane } = bypass(s);
      layLane(s, lane);
      bulwark.step(s, [cmd("build", ...at(c), "dart")]);
      expect(s.towers).toHaveLength(1);
      const tower = s.towers[0]!;
      if (weak) tower.hp = 1;
      else tower.hp = tower.maxHp = 100_000;
      s.ways++;
      const brute = walker(s, "brute", before);
      const runner = walker(s, "runner", before);
      const went = new Map<number, Set<number>>([[brute.id, new Set()], [runner.id, new Set()]]);
      let runnerThroughStanding = false;
      for (let t = 0; t < 1500; t++) {
        bulwark.step(s, []);
        for (const k of s.creeps) went.get(k.id)?.add(hexUnder(k));
        if (s.towers.length && s.creeps.some((k) => k.id === runner.id && hexUnder(k) === c)) runnerThroughStanding = true;
      }
      // The runner never goes through the tower while it stands (once a brute has knocked it down, the way is open).
      expect(runnerThroughStanding).toBe(false);
      expect(lane.some((g) => went.get(runner.id)!.has(g))).toBe(true);
      // The brute goes through when the tower is next to nothing, and round when it would take an age.
      expect(went.get(brute.id)!.has(c)).toBe(weak);
      expect(lane.some((g) => went.get(brute.id)!.has(g))).toBe(!weak);
      expect(s.towers.length).toBe(weak ? 0 : 1);
    }
  });

  it("lets towers go on the road, but never so as to cut any way in off from the gate", () => {
    let checked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = quiet(seed);
      // The gate, and every way in.
      for (const cell of [s.exit, ...s.entries]) {
        bulwark.step(s, [cmd("build", ...at(cell))]);
        expect(nope(s)).toBe("That would close the way");
      }
      // A hex on a second way in's own road, before it joins the others: blocking it would leave
      // the first way in its road, but cut the second one off. Still no.
      const own = s.paths[1]!.slice(1, -1).find((cell) => {
        const without = toGate(s, cell);
        return !without.has(s.entries[1]!) && without.has(s.entries[0]!);
      });
      if (own !== undefined) {
        bulwark.step(s, [cmd("build", ...at(own))]);
        expect(nope(s)).toBe("That would close the way");
        checked++;
      }
      expect(s.towers).toHaveLength(0);
      // Where a way round is left, it may.
      const fresh = quiet(seed);
      const { c, lane } = bypass(fresh);
      layLane(fresh, lane);
      bulwark.step(fresh, [cmd("build", ...at(c))]);
      expect(fresh.towers).toHaveLength(1);
      for (const e of fresh.entries) expect(toGate(fresh).has(e)).toBe(true);
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("never builds where somebody is, nor where a walker that can't smash would be left with no way out", () => {
    const s = quiet(5);
    const { c, lane } = bypass(s);
    layLane(s, lane);
    walker(s, "grunt", c);
    bulwark.step(s, [cmd("build", ...at(c))]);
    expect(nope(s)).toBe("Something is in the way");
    s.creeps = [];
    bulwark.step(s, [cmd("build", ...at(c))]);
    expect(s.towers).toHaveLength(1);
    // A runner on the way round, and the far end of the way round shut: it would be shut in.
    walker(s, "runner", lane[0]);
    bulwark.step(s, [cmd("build", ...at(lane[1]))]);
    expect(nope(s)).toBe("That would close the way");
    expect(bulwark.view(s).build!.closed).toEqual([]);
  });

  it("keeps every walker on road, never back and forth, never stuck, by every way in, and every game can end", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = bulwark.newGame(bulwark.normalize({ ...SIEGE, lives: 50 }), 1, seed);
      const rand = mulberry32(seed);
      const last = new Map<number, { cells: number[]; ways: number[]; born: number }>();
      const doors = new Set<number>();
      let roadDrops = 0;
      for (let t = 0; t < 60 * 60 * 8 && s.phase === "play"; t++) {
        let input = bulwark.bot(s, 0, { skill: 0.8, sloppy: 0 } as never, rand);
        // A player who keeps trying to wall the roads off, as a player in Siege will.
        if (t % 300 === 150) {
          const all = [...s.road, ...s.laid];
          const cell = all[Math.floor(rand() * all.length)]!;
          input = { n: (s.seen[0] ?? 0) + 1, cmd: "build", col: cell % COLS, row: Math.floor(cell / COLS), kind: "dart" };
          roadDrops++;
        }
        bulwark.step(s, [input]);
        if (t % 60 === 0) for (const e of s.entries) expect(toGate(s).has(e)).toBe(true);
        for (const c of s.creeps) {
          if (c.kind === "flyer") continue;
          doors.add(c.door);
          const here = hexUnder(c);
          if (here >= 0) {
            expect(isRoad(s, here)).toBe(true);
            expect(s.towers.some((tw) => tw.kind !== "trap" && tw.row * COLS + tw.col === here)).toBe(false);
          }
          const seen = last.get(c.id) ?? { cells: [], ways: [], born: s.tick };
          if (here >= 0 && seen.cells.at(-1) !== here) {
            // Back to the hex it just left, with the ground unchanged since it was last there: never.
            if (seen.cells.at(-2) === here) expect(seen.ways.at(-2)).not.toBe(s.ways);
            seen.cells.push(here);
            seen.ways.push(s.ways);
          }
          last.set(c.id, seen);
          expect(s.tick - seen.born).toBeLessThan(60 * 120);
        }
      }
      expect(roadDrops).toBeGreaterThan(10);
      expect(doors.size).toBe(s.entries.length);
      expect(s.wave).toBeGreaterThan(3);
      expect(s.kills + s.leaked).toBeGreaterThan(50);
    }
  }, 30_000);

  it("works the ways down out only when the ground changes", () => {
    const s = quiet(6);
    for (const here of s.road.slice(5, 20)) walker(s, "runner", here);
    const ways = s.ways;
    for (let t = 0; t < 300; t++) bulwark.step(s, []);
    expect(s.ways).toBe(ways);
    const spot = ALL.find((c) => ground(s, c))!;
    bulwark.step(s, [cmd("build", ...at(spot))]);
    expect(s.ways).toBe(ways + 1);
  });
});

describe("Tower of Ryan: how many towers", () => {
  it("has its limits as named numbers", () => {
    expect(BULWARK_BOT_UPGRADE_AT).toBe(36);
    expect(BULWARK_BOT_MAX_TOWERS).toBe(90);
    expect(BULWARK_BUILD_ON_ROAD).toEqual({ classic: false, siege: true, wild: true, original: false });
  });

  it("is bounded by room: every hex but road in Classic, and in Siege road too where every way in keeps a way down", () => {
    const fill = (rules: typeof CLASSIC, seed: number) => {
      const s = quiet(seed, rules);
      s.bank = 1e7;
      for (let cell = 0; cell < COLS * ROWS; cell++) bulwark.step(s, [cmd("build", ...at(cell))]);
      return s;
    };
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const classic = fill(CLASSIC, seed);
      expect(classic.towers).toHaveLength(COLS * ROWS - classic.road.length);
      const siege = fill(SIEGE, seed);
      expect(siege.towers.length).toBeGreaterThanOrEqual(classic.towers.length);
      for (const e of siege.entries) expect(toGate(siege).has(e)).toBe(true);
      // Where a road splits round a hex, one lane can be built over.
      if (siege.paths.length > siege.entries.length) expect(siege.towers.length).toBeGreaterThan(classic.towers.length);
    }
  });

  it("keeps the computer player under its own limit", () => {
    for (const rules of [CLASSIC, SIEGE]) {
      const s = quiet(9, rules);
      s.bank = 1e9;
      const rand = mulberry32(1);
      for (let t = 0; t < 60 * 400; t++) bulwark.step(s, [bulwark.bot(s, 0, { skill: 1, sloppy: 0 } as never, rand)]);
      expect(s.towers.length).toBeLessThanOrEqual(BULWARK_BOT_MAX_TOWERS);
      expect(s.towers.length).toBeGreaterThan(60);
    }
  });
});
