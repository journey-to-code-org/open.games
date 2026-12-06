// Bulwark's own rules: the hexes and the roads it lays, what a command does and that it is done
// once, what each tower is good at counted in hexes, what gets through the gate, the clock between
// waves, and where the gold comes from.
import { describe, expect, it } from "vitest";
import { BULWARK_CLASSIC_TOWERS, BULWARK_HEX, BULWARK_PRESETS, BULWARK_TOWERS, bulwark, hexAt, hexDistance, hexNeighbours, type BulwarkInput, type BulwarkState, type TowerKind } from "../src/index.js";

const STANDARD = BULWARK_PRESETS[0]!;
const { cols: COLS, rows: ROWS, width: HEX_W, rowStep: ROW_STEP, left: LEFT, top: TOP } = BULWARK_HEX;
let n = 0;
const cmd = (c: BulwarkInput["cmd"], col = 0, row = 0, kind: TowerKind = "dart"): BulwarkInput => ({ n: ++n, cmd: c, col, row, kind });
const kinds = (s: BulwarkState) => s.events.map((e) => e.kind);
const game = (seats = 1, rules = STANDARD, seed = 1) => bulwark.newGame(rules, seats, seed);
const at = (cell: number): [number, number] => [cell % COLS, Math.floor(cell / COLS)];
const mid = (cell: number): [number, number] => [LEFT + HEX_W * (cell % COLS) + (Math.floor(cell / COLS) & 1 ? HEX_W / 2 : 0), TOP + ROW_STEP * Math.floor(cell / COLS)];
/** Hexes to the gate over road, from every road hex. */
function toGate(s: BulwarkState, without = -1): Map<number, number> {
  const road = new Set([...s.road, ...s.laid]);
  const dist = new Map<number, number>();
  if (s.exit === without) return dist;
  dist.set(s.exit, 0);
  const q = [s.exit];
  for (let i = 0; i < q.length; i++) for (const x of hexNeighbours(q[i]!)) if (road.has(x) && x !== without && !dist.has(x)) (dist.set(x, dist.get(q[i]!)! + 1), q.push(x));
  return dist;
}
/** A hex that isn't road or taken, beside the first road's `i`th hex. */
function beside(s: BulwarkState, i: number): [number, number] {
  const cell = s.paths[0]![i]!;
  for (const x of hexNeighbours(cell)) if (!s.road.includes(x) && !s.towers.some((t) => t.row * COLS + t.col === x)) return at(x);
  throw new Error("no room beside the road");
}
/** A creep put in the middle of road hex `cell`, about to decide where next (a flyer: `part` along its flight). */
function creep(s: BulwarkState, kind: "grunt" | "flyer" | "brute" | "swarm" | "boss" | "runner" = "grunt", cell = s.paths[0]![4]!, hp = 100) {
  const [x, y] = mid(cell);
  const c = { id: s.nextId++, kind, d: 0, hp, max: hp, slow: 0, slowTo: 10, bounty: 5, x, y, door: 0, fx: x, fy: y, to: kind === "flyer" ? -1 : cell, part: kind === "flyer" ? 0 : HEX_W, hold: 0, smash: 0 };
  s.creeps.push(c);
  return c;
}
/** Hold the waves off, so a test has the road to itself. */
const quiet = (s: BulwarkState) => {
  bulwark.step(s, []);
  s.next!.at = 1e9;
  return s;
};
/** A road hex on the first road `k` hexes from a tower at (col, row): far enough down the road for a creep to stand on. */
function roadAt(s: BulwarkState, col: number, row: number, k: number): number {
  const home = row * COLS + col;
  const cell = s.road.find((r) => hexDistance(home, r) === k && r !== s.exit && !s.entries.includes(r));
  if (cell === undefined) throw new Error(`no road ${k} hexes away`);
  return cell;
}

describe("Tower of Ryan (bulwark): the hexes", () => {
  it("lays every hex's middle out on whole numbers, inside the field, and finds the hex a point is in", () => {
    for (let cell = 0; cell < COLS * ROWS; cell++) {
      const [x, y] = mid(cell);
      expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
      expect(x - HEX_W / 2).toBeGreaterThanOrEqual(0);
      expect(x + HEX_W / 2).toBeLessThanOrEqual(6000);
      expect(y + BULWARK_HEX.radius).toBeLessThanOrEqual(8000);
      expect(hexAt(x, y)).toBe(cell);
      expect(hexAt(x + 200, y - 100)).toBe(cell);
    }
    // Off the field: the nearest hex at the edge.
    expect(hexAt(-500, -500)).toBe(0);
  });

  it("counts six neighbours, each one hex away, and distance the hex way", () => {
    const middle = 8 * COLS + 5;
    expect(hexNeighbours(middle)).toHaveLength(6);
    for (const x of hexNeighbours(middle)) {
      expect(hexDistance(middle, x)).toBe(1);
      const [ax, ay] = mid(middle);
      const [bx, by] = mid(x);
      // Neighbours' middles are one hex apart, near enough, whichever way.
      expect(Math.abs(Math.hypot(ax - bx, ay - by) - HEX_W)).toBeLessThan(2);
    }
    expect(hexNeighbours(0)).toHaveLength(2);
    expect(hexDistance(0, 10)).toBe(10);
    expect(hexDistance(0, 2 * COLS)).toBe(2);
    // Odd rows sit half a hex right: (0,1) is beside (0,0) and (1,0).
    expect(hexDistance(COLS, 0)).toBe(1);
    expect(hexDistance(COLS, 1)).toBe(1);
    expect(hexDistance(COLS, 2)).toBe(2);
    // Six steps out in a ring there are six × k hexes.
    const ring = (k: number) => Array.from({ length: COLS * ROWS }, (_, c) => c).filter((c) => hexDistance(middle, c) === k).length;
    expect([ring(1), ring(2), ring(3)]).toEqual([6, 12, 18]);
  });
});

describe("Tower of Ryan (bulwark): the roads", () => {
  it("lays two or three ways in on the top row and one gate on the bottom, every way in joined to the gate", () => {
    const seen = new Set<string>();
    const ways = new Set<number>();
    let split = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const s = game(1, STANDARD, seed);
      seen.add(s.road.join(","));
      ways.add(s.entries.length);
      if (s.paths.length > s.entries.length) split++;
      expect(s.entries.every((e) => e < COLS)).toBe(true);
      expect(Math.floor(s.exit / COLS)).toBe(ROWS - 1);
      expect(new Set(s.road).size).toBe(s.road.length);
      const dist = toGate(s);
      for (const e of s.entries) expect(dist.has(e)).toBe(true);
      // Every road, as laid, is unbroken hex to hex.
      for (const p of s.paths) for (let i = 1; i < p.length; i++) expect(hexDistance(p[i - 1]!, p[i]!)).toBe(1);
      // Each road from a way in ends at the gate or on another road.
      s.paths.slice(0, s.entries.length).forEach((p, i) => {
        expect(p[0]).toBe(s.entries[i]);
        if (i === 0) expect(p.at(-1)).toBe(s.exit);
      });
      expect(COLS * ROWS - s.road.length).toBeGreaterThan(100);
    }
    expect(seen.size).toBeGreaterThan(250);
    expect([...ways].sort()).toEqual([2, 3]);
    expect(split).toBeGreaterThan(20);
    expect(game(1, STANDARD, 7).road).toEqual(game(1, STANDARD, 7).road);
  });

  it("keeps each way in's road to itself across the top of the field, so the ways down are different", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const s = game(1, STANDARD, seed);
      // From each way in, the first four hexes of its road belong to no other way in's road.
      const firsts = s.paths.slice(0, s.entries.length).map((p) => new Set(p.slice(0, 4)));
      for (let i = 0; i < firsts.length; i++) for (let j = i + 1; j < firsts.length; j++) for (const c of firsts[i]!) expect(firsts[j]!.has(c)).toBe(false);
    }
  });

  it("sends the waves in by every way in, round and round, and every one of them to the gate", () => {
    const s = game(1, STANDARD, 3);
    bulwark.step(s, []);
    bulwark.step(s, [cmd("send")]);
    const doors = new Set<number>();
    for (let t = 0; t < 600; t++) {
      bulwark.step(s, []);
      for (const c of s.creeps) doors.add(c.door);
    }
    expect(doors.size).toBe(s.entries.length);
  });

  it("splits a wave over both lanes where a road splits round a hex", () => {
    let seed = 1;
    let s = game(1, STANDARD, seed);
    while (s.paths.length === s.entries.length) s = game(1, STANDARD, ++seed);
    const lane = s.paths[s.entries.length]!;
    const fork = lane[0]!;
    const right = lane[1]!;
    quiet(s);
    let onLane = 0;
    for (let i = 0; i < 12; i++) creep(s, "runner", fork, 1e6);
    for (let t = 0; t < 120; t++) {
      bulwark.step(s, []);
      for (const c of s.creeps) if (hexAt(c.x, c.y) === right) onLane++;
    }
    expect(onLane).toBeGreaterThan(0);
    // and some took the other lane.
    expect(onLane).toBeLessThan(12 * 120);
  });
});

describe("Tower of Ryan (bulwark): play", () => {
  it("builds where there is room and gold, and says why not otherwise", () => {
    const s = quiet(game());
    const [col, row] = beside(s, 5);
    bulwark.step(s, [cmd("build", col, row, "dart")]);
    expect(s.towers).toHaveLength(1);
    expect(s.bank).toBe(STANDARD.gold - 50);
    expect(kinds(s)).toContain("built");
    bulwark.step(s, [cmd("build", col, row, "frost")]);
    expect(s.events.find((e) => e.kind === "nope")?.text).toBe("Something is there");
    // Classic: never on a road, any road.
    for (const road of [s.paths[0]![3]!, s.entries.at(-1)!, s.exit]) {
      bulwark.step(s, [cmd("build", ...at(road))]);
      expect(s.events.find((e) => e.kind === "nope")?.text).toBe("Only walls and spikes go on the road");
    }
    s.bank = 10;
    const [c2, r2] = beside(s, 12);
    bulwark.step(s, [cmd("build", c2, r2, "tesla")]);
    expect(s.events.find((e) => e.kind === "nope")?.text).toBe("Not enough gold");
    expect(s.towers).toHaveLength(1);
    expect(s.bank).toBe(10);
  });

  it("carries a command out once, however long it is held", () => {
    const s = quiet(game());
    s.bank = 5000;
    const [col, row] = beside(s, 5);
    bulwark.step(s, [cmd("build", col, row)]);
    const up = cmd("upgrade", col, row);
    for (let t = 0; t < 30; t++) bulwark.step(s, [up]);
    expect(s.towers[0]!.level).toBe(2);
    bulwark.step(s, [cmd("upgrade", col, row)]);
    expect(s.towers[0]!.level).toBe(3);
    expect(s.events.find((e) => e.kind === "upgraded")!.level).toBe(3);
    bulwark.step(s, [cmd("upgrade", col, row)]);
    expect(s.events.find((e) => e.kind === "nope")?.text).toBe("As good as it gets");
    // Sold for 70% of what went into it: 50 + 50 + 110.
    bulwark.step(s, [cmd("sell", col, row)]);
    expect(s.towers).toHaveLength(0);
    expect(s.bank).toBe(5000 - 210 + 147);
    bulwark.step(s, [cmd("sell", col, row)]);
    expect(s.events.find((e) => e.kind === "nope")?.text).toBe("Nothing there");
  });

  it("walks hex to hex of road, always nearer the gate, and what gets through costs lives", () => {
    const s = game(1, STANDARD, 2);
    bulwark.step(s, []);
    bulwark.step(s, [cmd("send")]);
    expect(s.wave).toBe(1);
    const dist = toGate(s);
    const last = new Map<number, number>();
    for (let t = 0; t < 2400; t++) {
      bulwark.step(s, []);
      for (const c of s.creeps) {
        if (c.kind === "flyer" || c.y < TOP - BULWARK_HEX.radius || c.y > TOP + ROW_STEP * (ROWS - 1) + BULWARK_HEX.radius) continue;
        const hex = hexAt(c.x, c.y);
        // On road, never off it.
        expect(dist.has(hex)).toBe(true);
        // Never further from the gate than the hex it was on before.
        if (last.has(c.id)) expect(dist.get(hex)!).toBeLessThanOrEqual(dist.get(last.get(c.id)!)! + 0);
        last.set(c.id, hex);
      }
    }
    // And what gets to the gate goes through it.
    const t = quiet(game());
    creep(t, "grunt", t.exit, 1e6);
    creep(t, "boss", t.exit, 1e6);
    for (let i = 0; i < 120; i++) bulwark.step(t, []);
    expect(t.lives).toBe(STANDARD.lives - 1 - 10);
    expect(t.leaked).toBe(2);
  });

  it("flies straight from over its way in to under the gate, over everything", () => {
    const s = quiet(game(1, STANDARD, 4));
    const f = creep(s, "flyer", s.entries[0]!, 1e6);
    f.door = s.entries.length - 1;
    const xs: number[] = [];
    for (let t = 0; t < 2000 && s.creeps.length; t++) {
      bulwark.step(s, []);
      if (s.creeps.length) xs.push(f.x);
    }
    expect(s.leaked).toBe(1);
    const [ex] = mid(s.entries.at(-1)!);
    const [gx] = mid(s.exit);
    expect(xs[0]! - ex).toBeLessThan(30);
    expect(Math.abs(xs.at(-1)! - gx)).toBeLessThan(30);
  });

  it("ends when the last life is gone", () => {
    const s = quiet(game(2, BULWARK_PRESETS.find((p) => p.id === "lastgate")!));
    s.scores = [300, 800];
    creep(s, "grunt", s.exit, 1e6);
    for (let i = 0; i < 60 && s.phase === "play"; i++) bulwark.step(s, []);
    const sum = bulwark.summary(s);
    expect(sum.over).toBe(true);
    expect(sum.order).toEqual([1, 0]);
    expect(sum.score).toBe(1100);
    expect(bulwark.view(s).banner).toBe("The gate has fallen");
    expect(bulwark.view(s).build!.next).toBeNull();
    expect(bulwark.bot(s, 0, {})).toEqual(bulwark.idle);
    expect(kinds(s)).toContain("over");
  });

  it("pays a bounty to the bank and points to whoever's tower did it", () => {
    const s = quiet(game(2));
    const [col, row] = beside(s, 6);
    bulwark.step(s, [bulwark.idle, cmd("build", col, row, "dart")]);
    const bank = s.bank;
    creep(s, "grunt", roadAt(s, col, row, 1), 5);
    for (let t = 0; t < 30 && s.creeps.length; t++) bulwark.step(s, []);
    expect(s.creeps).toHaveLength(0);
    expect(s.bank).toBe(bank + 5);
    expect(s.scores).toEqual([0, 50]);
    expect(s.kills).toBe(1);
  });
});

describe("Tower of Ryan (bulwark): towers, counted in hexes", () => {
  const withTower = (kind: TowerKind, seed = 1) => {
    const s = quiet(game(1, STANDARD, seed));
    s.bank = 1000;
    const [col, row] = beside(s, 8);
    bulwark.step(s, [cmd("build", col, row, kind)]);
    return { s, col, row, home: row * COLS + col };
  };
  /** A creep standing still on hex `cell` (it is in the middle and its next step is a long way off). */
  const still = (s: BulwarkState, kind: Parameters<typeof creep>[1], cell: number, hp = 1000) => {
    const c = creep(s, kind, cell, hp);
    c.slow = 1e6;
    c.slowTo = 0;
    return c;
  };
  /** A hex `k` steps from `home`, any hex: creeps put there for a tower to see or not. */
  const ring = (home: number, k: number, also: (c: number) => boolean = () => true) => Array.from({ length: COLS * ROWS }, (_, c) => c).find((c) => hexDistance(home, c) === k && also(c))!;

  it("reaches exactly as many hexes as its range, no further", () => {
    for (const kind of ["dart", "sniper", "tesla"] as const) {
      const { s, home } = withTower(kind);
      const range = bulwark.view(s).build!.built[0]!.range;
      const inside = still(s, "grunt", ring(home, range), 1000);
      // (Far enough from the one inside that lightning can't jump to it.)
      const outside = still(s, "grunt", ring(home, range + 1, (c) => hexDistance(c, hexAt(inside.x, inside.y)) > 2), 1000);
      bulwark.step(s, []);
      expect(inside.hp).toBeLessThan(1000);
      expect(outside.hp).toBe(1000);
    }
  });

  it("drops a mortar shell on a hex and hurts everything within a hex of it, nothing in the air", () => {
    const { s, home } = withTower("mortar");
    // Only `a` is in the mortar's reach (3 hexes), so that is where it lands; b is a hex from it, c two.
    const target = ring(home, 3);
    const near = hexNeighbours(target).find((c) => hexDistance(home, c) === 4)!;
    const two = Array.from({ length: COLS * ROWS }, (_, c) => c).find((c) => hexDistance(target, c) === 2 && hexDistance(home, c) >= 4)!;
    const a = still(s, "grunt", target);
    const b = still(s, "grunt", near);
    const c = still(s, "grunt", two);
    const flyer = creep(s, "flyer", s.entries[0]!, 1000);
    [flyer.x, flyer.y] = mid(target);
    flyer.slow = 1e6;
    flyer.slowTo = 0;
    bulwark.step(s, []);
    expect(kinds(s)).toContain("shell");
    expect(a.hp).toBeLessThan(1000);
    expect(b.hp).toBeLessThan(1000);
    expect(c.hp).toBe(1000);
    expect(flyer.hp).toBe(1000);
  });

  it("slows everything in reach with frost, and barely hurts", () => {
    const { s, home } = withTower("frost");
    const cold = still(s, "grunt", ring(home, 2));
    cold.slow = 0;
    const far = still(s, "grunt", ring(home, 3));
    far.slow = 0;
    bulwark.step(s, []);
    expect(cold.slow).toBeGreaterThan(0);
    expect(far.slow).toBe(0);
    expect(cold.hp).toBeGreaterThan(990);
    expect(bulwark.view(s).things.find((t) => t.id === cold.id)!.mark).toBe("slowed");
  });

  it("jumps tesla lightning up to two hexes from one to the next, through armour, and never three", () => {
    const { s, home } = withTower("tesla");
    const first = ring(home, 1);
    const hop = Array.from({ length: COLS * ROWS }, (_, c) => c).find((c) => hexDistance(first, c) === 2 && hexDistance(home, c) > 2)!;
    const tooFar = Array.from({ length: COLS * ROWS }, (_, c) => c).find((c) => hexDistance(first, c) === 3 && hexDistance(hop, c) === 3 && hexDistance(home, c) > 2)!;
    const a = still(s, "brute", first);
    const b = still(s, "grunt", hop);
    const c = still(s, "grunt", tooFar);
    bulwark.step(s, []);
    expect(1000 - a.hp).toBeGreaterThanOrEqual(11);
    expect(b.hp).toBeLessThan(1000);
    expect(c.hp).toBe(1000);
    expect(s.events.filter((e) => e.kind === "zap").map((e) => e.amount)).toEqual([1, 2]);
  });

  it("takes most of a dart off armour, and a sniper picks the strongest", () => {
    let { s, home } = withTower("dart");
    const tank = still(s, "brute", ring(home, 1));
    bulwark.step(s, []);
    expect(1000 - tank.hp).toBe(1);
    ({ s, home } = withTower("sniper"));
    const weak = still(s, "grunt", ring(home, 2), 50);
    const strong = still(s, "grunt", ring(home, 3), 900);
    bulwark.step(s, []);
    expect(strong.hp).toBe(810);
    expect(weak.hp).toBe(50);
    expect(s.events.find((e) => e.kind === "snipe")!.level).toBe(1);
  });
});

describe("Tower of Ryan (bulwark): waves and gold", () => {
  it("brings the next wave on a clock, shows what is in it, and pays for sending it early", () => {
    const s = game();
    bulwark.step(s, []);
    const next = bulwark.view(s).build!.next!;
    expect(next.wave).toBe(1);
    expect(next.inTicks).toBe(bulwark.rate * 20);
    expect(next.preview).toMatch(/^\d+ grunts$/);
    expect(next.bonus).toBeGreaterThan(0);
    const bank = s.bank;
    bulwark.step(s, [cmd("send")]);
    expect(s.wave).toBe(1);
    expect(s.bank).toBeGreaterThan(bank);
    expect(s.scores[0]).toBeGreaterThan(0);
    expect(kinds(s)).toEqual(expect.arrayContaining(["send", "wave"]));
    expect(bulwark.view(s).build!.next).toBeNull();
    const t = game();
    for (let i = 0; i <= bulwark.rate * 20; i++) bulwark.step(t, []);
    expect(t.wave).toBe(1);
    expect(t.bank).toBe(STANDARD.gold);
    bulwark.step(t, []);
    expect(t.creeps.length).toBeGreaterThan(0);
    while (t.queue.length) bulwark.step(t, []);
    bulwark.step(t, []);
    expect(bulwark.view(t).build!.next).toMatchObject({ wave: 2 });
  });

  it("pays for each wave held, and interest on what is in the bank", () => {
    const wave = (rules = STANDARD) => {
      const s = game(1, rules);
      bulwark.step(s, []);
      s.wave = 3;
      s.next = { wave: 4, at: s.tick + 1, spawns: [{ at: 0, kind: "grunt" }] };
      s.bank = 1000;
      bulwark.step(s, []);
      return s;
    };
    const s = wave();
    expect(s.bank).toBe(1000 + 35 + Math.floor(1035 / 25));
    expect(kinds(s)).toEqual(expect.arrayContaining(["pay", "interest"]));
    expect(s.scores[0]).toBe(150);
    expect(wave({ ...STANDARD, interest: false }).bank).toBe(1035);
    const rich = game();
    bulwark.step(rich, []);
    rich.wave = 3;
    rich.next = { wave: 4, at: rich.tick + 1, spawns: [] };
    rich.bank = 100_000;
    bulwark.step(rich, []);
    expect(rich.bank).toBe(100_000 + 35 + 150);
  });

  it("gets tougher every wave, with a boss every tenth", () => {
    const hpAt = (waveNo: number) => {
      const s = game();
      bulwark.step(s, []);
      s.wave = waveNo - 1;
      s.next = { wave: waveNo, at: s.tick + 1, spawns: [{ at: 0, kind: "grunt" }] };
      bulwark.step(s, []);
      bulwark.step(s, []);
      return s.creeps[0]!.max;
    };
    expect(hpAt(1)).toBe(60);
    expect(hpAt(10)).toBeGreaterThan(hpAt(5));
    expect(hpAt(30)).toBeGreaterThan(hpAt(10) * 4);
    const s = game();
    bulwark.step(s, []);
    s.wave = 9;
    s.next = null;
    s.queue = [];
    bulwark.step(s, []);
    expect(bulwark.view(s).build!.next!.preview).toContain("1 boss");
    s.next!.at = s.tick + 1;
    bulwark.step(s, []);
    expect(bulwark.view(s).stage).toBe("Wave 10 · Boss");
    expect(bulwark.summary(s).phase).toBe("boss");
  });

  it("describes the hexes, the roads and the shop for whoever draws it", () => {
    const s = quiet(game());
    const [col, row] = beside(s, 5);
    bulwark.step(s, [cmd("build", col, row, "sniper")]);
    const build = bulwark.view(s).build!;
    expect(build).toMatchObject({ cols: COLS, rows: ROWS, cell: HEX_W, shape: "hex", hex: { left: LEFT, top: TOP, rowStep: ROW_STEP, radius: BULWARK_HEX.radius }, bank: STANDARD.gold - 140, lives: STANDARD.lives });
    expect(build.entries).toEqual(s.entries);
    expect(build.exit).toBe(s.exit);
    expect(build.roads).toHaveLength(s.paths.length);
    // The first road, in above its way in and out below the gate.
    expect(build.road).toHaveLength(s.paths[0]!.length + 2);
    expect(build.shop.map((i) => i.key)).toEqual([...BULWARK_CLASSIC_TOWERS, "bait"]);
    expect(build.shop.filter((i) => i.locked).map((i) => i.key)).toEqual(["bait"]);
    expect(build.shop.every((i) => i.cost > 0 && i.range >= 0 && i.hint && i.label)).toBe(true);
    expect(build.closed).toEqual(s.road);
    expect(build.built).toEqual([{ id: s.towers[0]!.id, col, row, key: "sniper", label: "Sniper", level: 1, maxLevel: 3, upgrade: 140, sell: 98, range: 6, seat: 0 }]);
    expect(bulwark.view(s).things.find((t) => t.kind === "tower:sniper")).toMatchObject({ level: 1, range: 6, seat: 0 });
  });

  it("is the same game however many are playing: one bank, one gate", () => {
    const solo = game(1);
    const four = game(4);
    expect(four.road).toEqual(solo.road);
    expect(four.entries).toEqual(solo.entries);
    expect(four.bank).toBe(solo.bank);
    for (let t = 0; t < bulwark.rate * 30; t++) {
      bulwark.step(solo, []);
      bulwark.step(four, []);
    }
    expect(four.creeps.map((c) => [c.kind, c.x, c.y, c.max])).toEqual(solo.creeps.map((c) => [c.kind, c.x, c.y, c.max]));
  });
});
