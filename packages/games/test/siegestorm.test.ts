import { describe, expect, it } from "vitest";
import { SIEGESTORM_GATE, SIEGESTORM_HEX, SIEGESTORM_NO_AIM, siegestorm, siegestormBuildCost, siegestormCellAt, type SiegestormInput, type SiegestormState } from "../src/index.js";

const fresh = (id = "standard", seats = 1, seed = 4) => siegestorm.newGame(siegestorm.normalize({ id }), seats, seed) as SiegestormState;
const order = (s: SiegestormState, seat: number, o: Partial<SiegestormInput>): SiegestormInput => siegestorm.input({ ...o, n: (s.seen[seat] ?? 0) + 1 });
const gateCell = SIEGESTORM_GATE.row * SIEGESTORM_HEX.cols + SIEGESTORM_GATE.col;
const isNeighbour = (a: number, b: number) => {
  const [ax, ay] = siegestormCellAt(a % 11, Math.floor(a / 11));
  const [bx, by] = siegestormCellAt(b % 11, Math.floor(b / 11));
  return (ax - bx) ** 2 + (ay - by) ** 2 <= 530 * 530;
};
/** An open hex beside a road. */
function openCell(s: SiegestormState): [number, number] {
  for (const c of s.roads[0]!) for (let n = 0; n < 11 * 13; n++) if (!s.closed.includes(n) && isNeighbour(c, n)) return [n % 11, Math.floor(n / 11)];
  throw new Error("no open hex");
}

describe("Siege Storm", () => {
  it("lays as many roads as the rules say, each one hex to the next, ending at the gate", () => {
    for (const ways of [2, 3, 4]) {
      for (const seed of [1, 2, 3, 99]) {
        const s = siegestorm.newGame(siegestorm.normalize({ ways }), 1, seed) as SiegestormState;
        expect(s.roads).toHaveLength(ways);
        for (const road of s.roads) {
          expect(road.at(-1)).toBe(gateCell);
          for (let i = 1; i < road.length; i++) expect(isNeighbour(road[i - 1]!, road[i]!)).toBe(true);
          for (const c of road) expect(s.closed).toContain(c);
        }
        expect(new Set(s.roads.map((r) => r[0])).size).toBe(ways);
      }
    }
  });

  it("builds on open hexes for gold, never on a road, and prices each tower more than the last", () => {
    const s = fresh();
    const [col, row] = openCell(s);
    const gold = s.gold;
    siegestorm.step(s, [order(s, 0, { cmd: "build", col, row, kind: "dart" })]);
    expect(s.towers).toHaveLength(1);
    expect(s.gold).toBe(gold - siegestormBuildCost(0, "dart"));
    const road = s.roads[0]![1]!;
    siegestorm.step(s, [order(s, 0, { cmd: "build", col: road % 11, row: Math.floor(road / 11), kind: "dart" })]);
    expect(s.towers).toHaveLength(1);
    expect(siegestormBuildCost(1, "dart")).toBeGreaterThan(siegestormBuildCost(0, "dart"));
    // Upgraded twice, then no further; sold for most of what was spent.
    s.gold = 1000;
    for (let i = 0; i < 3; i++) siegestorm.step(s, [order(s, 0, { cmd: "upgrade", col, row })]);
    expect(s.towers[0]!.level).toBe(3);
    const spent = s.towers[0]!.spent;
    const before = s.gold;
    siegestorm.step(s, [order(s, 0, { cmd: "sell", col, row })]);
    expect(s.towers).toHaveLength(0);
    expect(s.gold).toBe(before + Math.floor((spent * 7) / 10));
  });

  it("carries an order out once, on the tick its number changes", () => {
    const s = fresh();
    const [col, row] = openCell(s);
    const o = order(s, 0, { cmd: "build", col, row, kind: "frost" });
    siegestorm.step(s, [o]);
    s.gold = 1000;
    for (let i = 0; i < 10; i++) siegestorm.step(s, [o]);
    expect(s.towers).toHaveLength(1);
  });

  it("pays for sending the next wave early, and starts it", () => {
    const s = fresh();
    for (let i = 0; i < 60 * 5; i++) siegestorm.step(s, [siegestorm.idle]);
    const left = Math.floor(s.breath / 60);
    const gold = s.gold;
    siegestorm.step(s, [order(s, 0, { cmd: "send" })]);
    expect(s.gold).toBe(gold + left);
    siegestorm.step(s, [siegestorm.idle]);
    expect(s.wave).toBe(1);
  });

  it("turns a shard picked up into gold and one more on the multiplier", () => {
    const s = fresh();
    const ship = s.pilots[0]!;
    s.shards.push({ id: 9999, x: ship.x + 50, y: ship.y, vx: 0, vy: 0, life: 100 });
    const gold = s.gold;
    siegestorm.step(s, [siegestorm.idle]);
    expect(s.gold).toBe(gold + 1);
    expect(s.mult).toBe(2);
    expect(siegestorm.view(s).events.some((e) => e.kind === "shard")).toBe(true);
  });

  it("costs the gate a life and halves the multiplier when a ship is hit, and brings it back at the gate", () => {
    const s = fresh();
    const ship = s.pilots[0]!;
    ship.ghost = 0;
    s.mult = 9;
    s.bullets.push({ id: 9999, x: ship.x, y: ship.y, vx: 0, vy: 0, life: 50, r: 60 });
    const lives = s.lives;
    siegestorm.step(s, [siegestorm.idle]);
    expect(s.lives).toBe(lives - 1);
    expect(s.mult).toBe(4);
    expect(ship.down).toBeGreaterThan(0);
    expect(siegestorm.view(s).things.some((t) => t.kind === "ship")).toBe(false);
    for (let i = 0; i < 60 * 4; i++) siegestorm.step(s, [siegestorm.idle]);
    expect(ship.down).toBe(0);
    expect(siegestorm.view(s).things.some((t) => t.kind === "ship")).toBe(true);
  });

  it("brings a boss every fifth wave, and holds the next wave back until it is gone", () => {
    const s = fresh("gentle");
    let bossWave = 0;
    for (let i = 0; i < 60 * 60 * 6 && !bossWave; i++) {
      siegestorm.step(s, [siegestorm.idle]);
      if (s.foes.some((f) => f.kind === "boss")) bossWave = s.wave;
      // Keep the gate standing while we wait for it.
      s.lives = 30;
      if (s.breath > 60) s.breath = 60;
    }
    expect(bossWave).toBe(5);
    for (let i = 0; i < 60 * 20; i++) {
      siegestorm.step(s, [siegestorm.idle]);
      s.lives = 30;
      if (!s.foes.some((f) => f.kind === "boss")) break;
      expect(s.breath).toBe(-1);
    }
    expect(siegestorm.view(s).boss === undefined || s.wave === 5).toBe(true);
  });

  it("can't hurt the Shell while it is shut", () => {
    const s = fresh();
    s.wave = 5;
    const boss = { id: 777, kind: "boss" as const, x: 3000, y: 1000, hp: 100, max: 100, road: 0, at: 1, slow: 0, slowPct: 100, cool: 0, pace: 0, boss: "shell" as const, turn: 0, phase: 10, walked: 0, hit: 0 };
    s.foes.push(boss);
    s.shots.push({ id: 778, seat: 0, x: 3000, y: 1000, vx: 0, vy: 0, life: 5, damage: 1 });
    siegestorm.step(s, [siegestorm.idle]);
    expect(boss.hp).toBe(100);
    boss.phase = 60 * 5;
    s.shots.push({ id: 779, seat: 0, x: boss.x, y: boss.y, vx: 0, vy: 0, life: 5, damage: 1 });
    siegestorm.step(s, [siegestorm.idle]);
    expect(boss.hp).toBe(99);
  });

  it("fires where it is aimed, and not at all with no aim", () => {
    const s = fresh();
    siegestorm.step(s, [siegestorm.input({ aim: SIEGESTORM_NO_AIM })]);
    expect(s.shots).toHaveLength(0);
    siegestorm.step(s, [siegestorm.input({ aim: 0 })]);
    expect(s.shots.length).toBeGreaterThan(0);
    expect(s.shots[0]!.vx).toBeGreaterThan(0);
    expect(s.shots[0]!.vy).toBe(0);
  });

  it("falls when nobody defends it", () => {
    const s = fresh();
    let t = 0;
    while (!siegestorm.summary(s).over && t++ < 60 * 60 * 10) siegestorm.step(s, []);
    expect(siegestorm.summary(s).over).toBe(true);
    expect(siegestorm.view(s).banner).toBe("The gate has fallen");
  });

  it("shows the wave that is coming, as it will come", () => {
    const s = fresh();
    const coming = siegestorm.view(s).build!.next!;
    expect(coming.wave).toBe(1);
    const count = coming.coming!.reduce((n, c) => n + c.count, 0);
    expect(count).toBe(11);
    s.breath = 1;
    siegestorm.step(s, [siegestorm.idle]);
    expect(s.queue.length + s.foes.length).toBe(count);
  });
});

describe("Siege Storm's crews", () => {
  it("joins two ships flying close together with a beam that hurts what it crosses", () => {
    const s = fresh("standard", 2);
    const [a, b] = s.pilots;
    a!.x = 2000; a!.y = 1000; b!.x = 3500; b!.y = 1000;
    const foe = { id: 900, kind: "trooper" as const, x: 2750, y: 1000, hp: 50, max: 50, road: 0, at: 1, slow: 0, slowPct: 100, cool: 0, pace: 0, turn: 0, phase: 0, walked: 0, hit: 0, by: -1, byAt: 0 };
    s.foes.push(foe);
    s.tick = 7;
    siegestorm.step(s, [siegestorm.idle, siegestorm.idle]);
    expect(siegestorm.view(s).things.some((t) => t.kind === "tether")).toBe(true);
    expect(foe.hp).toBeLessThan(50);
    // Too far apart: no beam.
    b!.x = 5900;
    expect(siegestorm.view(s).things.some((t) => t.kind === "tether")).toBe(false);
  });

  it("pays double for a crossfire", () => {
    const s = fresh("standard", 2);
    s.pilots[0]!.x = 500; s.pilots[1]!.x = 5500;
    const foe = { id: 901, kind: "trooper" as const, x: 1500, y: 1200, hp: 2, max: 2, road: 0, at: 1, slow: 0, slowPct: 100, cool: 0, pace: 0, turn: 0, phase: 0, walked: 0, hit: 0, by: -1, byAt: 0 };
    s.foes.push(foe);
    s.shots.push({ id: 902, seat: 0, x: 1500, y: 1200, vx: 0, vy: 0, life: 5, damage: 1 });
    siegestorm.step(s, [siegestorm.idle, siegestorm.idle]);
    const before = s.pilots[1]!.score;
    s.shots.push({ id: 903, seat: 1, x: foe.x, y: foe.y, vx: 0, vy: 0, life: 5, damage: 1 });
    siegestorm.step(s, [siegestorm.idle, siegestorm.idle]);
    expect(foe.hp).toBeLessThanOrEqual(0);
    expect(s.pilots[1]!.score - before).toBeGreaterThanOrEqual(50 * 2);
  });
});

describe("Siege Storm's computer pilot", () => {
  it("goes out to the fight, moving and firing, rather than waiting at the gate", () => {
    const s = fresh("standard", 1, 42);
    const far: number[] = [];
    let moving = 0;
    let firing = 0;
    for (let t = 0; t < 60 * 90; t++) {
      const input = siegestorm.bot(s, 0, { skill: 1, sloppy: 0 }, () => 0.5);
      siegestorm.step(s, [input]);
      if (s.wave < 1 || s.breath >= 0) continue;
      const p = s.pilots[0]!;
      far.push(Math.hypot(p.x - 3000, p.y - 3000));
      if (input.dx || input.dy) moving++;
      if (input.aim !== SIEGESTORM_NO_AIM) firing++;
    }
    far.sort((a, b) => a - b);
    expect(far.length).toBeGreaterThan(600);
    expect(far[far.length >> 1]!).toBeGreaterThan(1400);
    expect(moving / far.length).toBeGreaterThan(0.8);
    expect(firing / far.length).toBeGreaterThan(0.35);
  });
});

describe("Siege Storm with a commander", () => {
  it("gives the first seat no ship and every tower, for a fifth less; the pilots can't build", () => {
    const s = fresh("commander", 3);
    expect(s.commander).toBe(0);
    let v = siegestorm.view(s);
    expect(v.things.filter((t) => t.kind === "ship").map((t) => t.seat).sort()).toEqual([1, 2]);
    expect(v.pilots[0]!.stats.some((x) => x.key === "commander")).toBe(true);
    const [col, row] = openCell(s);
    const gold = s.gold;
    // A pilot's order is refused.
    siegestorm.step(s, [siegestorm.idle, order(s, 1, { cmd: "build", col, row, kind: "dart" }), siegestorm.idle]);
    expect(s.towers).toHaveLength(0);
    // The commander's goes up, for four fifths of the price.
    siegestorm.step(s, [order(s, 0, { cmd: "build", col, row, kind: "dart" }), siegestorm.idle, siegestorm.idle]);
    expect(s.towers).toHaveLength(1);
    expect(s.gold).toBe(gold - Math.round((siegestormBuildCost(0, "dart") * 4) / 5));
    // Anyone may mark a hex; the mark is seen for a while, then gone.
    siegestorm.step(s, [siegestorm.idle, order(s, 1, { cmd: "mark", col: 2, row: 2 }), siegestorm.idle]);
    v = siegestorm.view(s);
    expect(v.things.some((t) => t.kind === "mark" && t.seat === 1)).toBe(true);
    for (let i = 0; i < 60 * 5; i++) siegestorm.step(s, [siegestorm.idle, siegestorm.idle, siegestorm.idle]);
    expect(siegestorm.view(s).things.some((t) => t.kind === "mark")).toBe(false);
  });

  it("puts the commander in the last seat when asked, and nobody in command alone", () => {
    expect((siegestorm.newGame(siegestorm.normalize({ id: "commander", commander: 2 }), 4, 1) as SiegestormState).commander).toBe(3);
    const alone = siegestorm.newGame(siegestorm.normalize({ id: "commander" }), 1, 1) as SiegestormState;
    expect(alone.commander).toBe(-1);
    expect(siegestorm.view(alone).things.some((t) => t.kind === "ship")).toBe(true);
  });

  it("lets a computer commander build and mark while computer pilots fly", () => {
    const s = fresh("commander", 2, 9);
    let marks = 0;
    for (let t = 0; t < 60 * 60; t++) {
      siegestorm.step(s, [siegestorm.bot(s, 0, { skill: 1, sloppy: 0 }, () => 0.5), siegestorm.bot(s, 1, { skill: 1, sloppy: 0 }, () => 0.5)]);
      marks += siegestorm.view(s).events.filter((e) => e.kind === "mark").length;
    }
    expect(s.towers.length).toBeGreaterThan(2);
    expect(s.towers.every((t) => t.seat === 0)).toBe(true);
    expect(marks).toBeGreaterThan(0);
    expect(s.pilots[1]!.score).toBeGreaterThan(0);
  });
});
