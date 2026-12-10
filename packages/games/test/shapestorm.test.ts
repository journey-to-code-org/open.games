// Shapestorm's own rules: the guns fire where you aim, shards put the multiplier up and losing a
// ship halves it, a splitter breaks into spinners, a well pulls and swallows and bursts, a bomb
// clears the arena for nothing, more guns come with the score, and the levels come with time.
import { describe, expect, it } from "vitest";
import { SHAPESTORM_ARENA_GAP, SHAPESTORM_FIELD, SHAPESTORM_OVERFLOW_EVERY, SHAPESTORM_LEVEL_SECONDS, SHAPESTORM_NO_AIM, SHAPESTORM_PRESETS, SHAPESTORM_RESCUE_TICKS, SHAPESTORM_SPEED, SHAPESTORM_GATE_HALF, shapestorm, shapestormDaily, SHAPESTORM_SHIPS, SHAPESTORM_SHIP_PICK_TICKS, type ShapestormInput, type ShapestormState } from "../src/index.js";

const STANDARD = SHAPESTORM_PRESETS[0]!;
const still: ShapestormInput = { dx: 0, dy: 0, aim: SHAPESTORM_NO_AIM, bomb: false };
const aim = (angle: number): ShapestormInput => ({ ...still, aim: angle });

/** A game with nothing coming in for a long while, and the ship in the middle and hurtable. */
function quiet(seats = 1): ShapestormState {
  const s = shapestorm.newGame(STANDARD, seats, 1);
  s.spawnCool = s.spawnCool.map(() => 1e9);
  for (const p of s.pilots) p.ghost = 0;
  return s;
}
function shape(s: ShapestormState, kind: "drifter" | "chaser" | "dodger" | "splitter" | "spinner" | "well" | "guard" | "boss", x: number, y: number): ShapestormState["foes"][number] {
  const hp = kind === "splitter" || kind === "guard" ? 2 : kind === "well" ? 14 : kind === "boss" ? 50 : 1;
  const r = { drifter: 170, chaser: 180, dodger: 190, splitter: 230, spinner: 110, well: 300, guard: 230, boss: 700 }[kind];
  s.foes.push({ id: s.nextId++, kind, arena: 0, x, y, vx: 0, vy: 0, r, hp, max: hp, worth: kind === "well" ? 1000 : 50, t: 0, warp: 0, a: 0 });
  return s.foes[s.foes.length - 1]!;
}
const kinds = (s: ShapestormState) => s.events.map((e) => e.kind);

describe("Shapestorm", () => {
  it("fits a diagonal to the ship's speed, and takes an aim or none", () => {
    const input = shapestorm.input({ dx: 999, dy: 999, aim: 9000 });
    expect(input.dx * input.dx + input.dy * input.dy).toBeLessThanOrEqual(SHAPESTORM_SPEED * SHAPESTORM_SPEED);
    expect(input.aim).toBe(9000);
    expect(shapestorm.input({ aim: 36000 }).aim).toBe(SHAPESTORM_NO_AIM);
    expect(shapestorm.input({ aim: -5 }).aim).toBe(SHAPESTORM_NO_AIM);
  });

  it("fires where the ship aims, and only then", () => {
    const s = quiet();
    shapestorm.step(s, [still]);
    expect(s.shots).toHaveLength(0);
    shapestorm.step(s, [aim(0)]);
    expect(s.shots).toHaveLength(1);
    expect(s.shots[0]!.vx).toBeGreaterThan(0);
    expect(s.shots[0]!.vy).toBe(0);
    const t = quiet();
    shapestorm.step(t, [aim(9000)]);
    expect(t.shots[0]!.vy).toBeGreaterThan(0);
    expect(t.shots[0]!.vx).toBe(0);
  });

  it("pays for a shape by the multiplier, and the shard it leaves puts the multiplier up", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    p.mult = 3;
    shape(s, "drifter", p.x + 600, p.y).t = 2; // wandering, not about to turn
    for (let i = 0; i < 20 && s.foes.length; i++) shapestorm.step(s, [aim(0)]);
    expect(s.foes).toHaveLength(0);
    expect(p.score).toBe(150);
    expect(s.shards).toHaveLength(1);
    for (let i = 0; i < 60 && s.shards.length; i++) shapestorm.step(s, [still]);
    expect(s.shards).toHaveLength(0);
    expect(p.mult).toBe(4);
  });

  it("breaks a splitter into three spinners", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    shape(s, "splitter", p.x + 1200, p.y);
    for (let i = 0; i < 30 && !kinds(s).includes("boom"); i++) shapestorm.step(s, [aim(0)]);
    expect(s.foes.filter((f) => f.kind === "spinner")).toHaveLength(3);
  });

  it("halves the multiplier when a ship is lost, and clears what was near it", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    p.mult = 10;
    shape(s, "chaser", p.x, p.y);
    shape(s, "drifter", 200, 200);
    shapestorm.step(s, [still]);
    expect(kinds(s)).toContain("down");
    expect(p.lives).toBe(STANDARD.lives - 1);
    expect(p.mult).toBe(5);
    expect(s.foes.map((f) => f.kind)).toEqual(["drifter"]);
  });

  it("pulls ships and shapes into a well, which swallows them and bursts", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    p.x = 1000;
    p.y = 3000;
    const well = shape(s, "well", 2500, 3000);
    shapestorm.step(s, [still]);
    expect(p.x).toBeGreaterThan(1000);
    for (let i = 0; i < 12; i++) {
      const d = shape(s, "drifter", 2500, 3000);
      d.t = 2; // not about to turn
    }
    shapestorm.step(s, [still]);
    expect(kinds(s)).toContain("burst");
    expect(well.hp).toBe(0);
    expect(s.foes.filter((f) => f.kind === "spinner").length).toBe(8);
  });

  it("clears the arena with a bomb, for no points, once a press", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    for (let i = 0; i < 5; i++) shape(s, "drifter", 500 + i * 400, 500);
    shapestorm.step(s, [{ ...still, bomb: true }]);
    expect(s.foes).toHaveLength(0);
    expect(p.score).toBe(0);
    expect(p.bombs).toBe(STANDARD.bombs - 1);
    shapestorm.step(s, [{ ...still, bomb: true }]);
    expect(p.bombs).toBe(STANDARD.bombs - 1);
  });

  it("gives more guns with the score", () => {
    const fired = (score: number) => {
      const s = quiet();
      s.pilots[0]!.score = score;
      shapestorm.step(s, [aim(0)]);
      return s.shots.length;
    };
    expect([fired(0), fired(15_000), fired(60_000)]).toEqual([1, 2, 3]);
  });

  it("goes up a level every half minute", () => {
    const s = shapestorm.newGame(STANDARD, 1, 4);
    for (let i = 0; i < 60 * SHAPESTORM_LEVEL_SECONDS; i++) {
      s.pilots[0]!.ghost = 10;
      shapestorm.step(s, [still]);
    }
    expect(s.level).toBe(2);
    expect(shapestorm.view(s).stage).toBe("Level 2");
    expect(shapestorm.view(s).field).toEqual(SHAPESTORM_FIELD);
  });

  it("brings shapes in where no ship is, warping in first", () => {
    const s = shapestorm.newGame(STANDARD, 1, 9);
    for (let i = 0; i < 70; i++) shapestorm.step(s, [still]);
    expect(s.foes.length).toBeGreaterThan(0);
    const p = s.pilots[0]!;
    const fresh = s.foes.filter((f) => f.t <= 1);
    for (const f of fresh) expect(Math.hypot(f.x - p.x, f.y - p.y)).toBeGreaterThan(1000);
  });

  it("shares one multiplier in a crew flying together, and halves it for everyone when a ship is lost", () => {
    const s = quiet(2);
    const [a, b] = s.pilots;
    s.shards.push({ id: s.nextId++, arena: 0, x: a!.x, y: a!.y, vx: 0, vy: 0, life: 100 });
    shapestorm.step(s, [still, still]);
    expect(s.teamMult).toBe(2);
    expect(shapestorm.view(s).pilots.map((p) => p.stats[0]!.value)).toEqual([2, 2]);
    s.teamMult = 10;
    shape(s, "chaser", b!.x, b!.y);
    shapestorm.step(s, [still, still]);
    expect(s.teamMult).toBe(5);
    // Not together: each their own.
    const apart = shapestorm.newGame({ ...STANDARD, together: false }, 2, 1);
    apart.spawnCool = apart.spawnCool.map(() => 1e9);
    apart.shards.push({ id: apart.nextId++, arena: 0, x: apart.pilots[0]!.x, y: apart.pilots[0]!.y, vx: 0, vy: 0, life: 100 });
    shapestorm.step(apart, [still, still]);
    expect(apart.pilots.map((p) => p.mult)).toEqual([2, 1]);
  });

  it("brings a pilot out of ships back when a crewmate stays beside the wreck", () => {
    const s = quiet(2);
    const [a, b] = s.pilots;
    a!.lives = 1;
    shape(s, "chaser", a!.x, a!.y);
    shapestorm.step(s, [still, still]);
    expect(a!.out).toBe(true);
    expect(shapestorm.view(s).things.some((t) => t.kind === "wreck" && t.seat === 0)).toBe(true);
    expect(shapestorm.summary(s).over).toBe(false);
    // The crewmate flies over and stays.
    b!.x = a!.x + 200;
    b!.y = a!.y;
    for (let i = 0; i < SHAPESTORM_RESCUE_TICKS && a!.out; i++) shapestorm.step(s, [still, still]);
    expect(a!.out).toBe(false);
    expect(a!.lives).toBe(1);
    expect(kinds(s)).toContain("rescued");
    // Alone, or not together, out is out.
    const apart = shapestorm.newGame({ ...STANDARD, together: false }, 2, 1);
    expect(shapestorm.view(apart).things.some((t) => t.kind === "wreck")).toBe(false);
  });

  it("gives everyone an arena of their own in Overflow, and sends invaders to the others", () => {
    const OVERFLOW = SHAPESTORM_PRESETS.find((p) => p.overflow)!;
    const s = shapestorm.newGame(OVERFLOW, 3, 1);
    s.spawnCool = s.spawnCool.map(() => 1e9);
    for (const p of s.pilots) p.ghost = 0;
    expect(s.pilots.every((p) => p.x === SHAPESTORM_FIELD.width / 2)).toBe(true);
    expect(shapestorm.view(s).field.width).toBe(3 * SHAPESTORM_FIELD.width + 2 * SHAPESTORM_ARENA_GAP);
    // A ship is laid out in its own arena.
    expect(shapestorm.view(s).things.find((t) => t.kind === "ship" && t.seat === 2)!.x).toBe(2 * (SHAPESTORM_FIELD.width + SHAPESTORM_ARENA_GAP) + SHAPESTORM_FIELD.width / 2);
    // Seat 0 brings down a dozen; seats 1 and 2 each get a pack.
    s.pilots[0]!.pressure = SHAPESTORM_OVERFLOW_EVERY - 1;
    s.foes.push({ id: s.nextId++, kind: "drifter", arena: 0, x: 3600, y: 3000, vx: 0, vy: 0, r: 170, hp: 1, max: 1, worth: 25, t: 2, warp: 0, a: 0 });
    for (let i = 0; i < 20 && !kinds(s).includes("sent"); i++) shapestorm.step(s, [aim(0), still, still]);
    expect(kinds(s)).toContain("sent");
    expect(s.foes.filter((f) => f.kind === "invader" && f.arena === 1).length).toBeGreaterThan(2);
    expect(s.foes.filter((f) => f.kind === "invader" && f.arena === 2).length).toBeGreaterThan(2);
    expect(s.foes.some((f) => f.kind === "invader" && f.arena === 0)).toBe(false);
  });

  it("ends Overflow with the last one flying, who comes first", () => {
    const OVERFLOW = SHAPESTORM_PRESETS.find((p) => p.overflow)!;
    const s = shapestorm.newGame(OVERFLOW, 2, 1);
    s.spawnCool = s.spawnCool.map(() => 1e9);
    for (const p of s.pilots) p.ghost = 0;
    s.pilots[1]!.score = 999_999;
    s.pilots[1]!.lives = 1;
    s.foes.push({ id: s.nextId++, kind: "chaser", arena: 1, x: 3000, y: 3000, vx: 0, vy: 0, r: 180, hp: 1, max: 1, worth: 50, t: 0, warp: 0, a: 0 });
    shapestorm.step(s, [still, still]);
    expect(shapestorm.summary(s).over).toBe(true);
    expect(kinds(s)).toContain("won");
    expect(shapestorm.summary(s).order).toEqual([0, 1]);
  });

  it("hurts a snake only at the head: its tail soaks the shots up", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    // A snake lying across the ship's line of fire, its head off to one side.
    s.foes.push({ id: s.nextId++, kind: "snake", arena: 0, x: p.x + 900, y: p.y - 1200, vx: 0, vy: 0, r: 170, hp: 3, max: 3, worth: 150, t: 0, warp: 0, a: 9000, tail: Array.from({ length: 18 }, (_, i) => (i % 2 ? p.y - 1050 + (i >> 1) * 150 : p.x + 900)) });
    for (let i = 0; i < 12; i++) shapestorm.step(s, [aim(0)]);
    expect(kinds(s).concat()).not.toContain("boom");
    expect(s.foes[0]!.hp).toBe(3);
  });

  it("stops shots at a guard's shield from the front, but not from behind", () => {
    const front = quiet();
    const g = shape(front, "guard", front.pilots[0]!.x + 900, front.pilots[0]!.y);
    g.a = 18000; // facing the ship
    g.t = -1e6;
    for (let i = 0; i < 10; i++) shapestorm.step(front, [aim(0)]);
    expect(g.hp).toBe(2);
    const behind = quiet();
    const h = shape(behind, "guard", behind.pilots[0]!.x + 900, behind.pilots[0]!.y);
    h.a = 0; // facing away
    for (let i = 0; i < 6 && h.hp === 2; i++) {
      h.a = 0;
      shapestorm.step(behind, [aim(0)]);
    }
    expect(h.hp).toBeLessThan(2);
  });

  it("brings a boss every fifth level, alone, which can only be hurt with its shell open", () => {
    const s = shapestorm.newGame(STANDARD, 1, 3);
    s.tick = 60 * SHAPESTORM_LEVEL_SECONDS * 4 - 1;
    s.level = 4;
    s.pilots[0]!.ghost = 1e6;
    shapestorm.step(s, [still]);
    expect(s.level).toBe(5);
    expect(kinds(s)).toContain("boss");
    const boss = s.foes.find((f) => f.kind === "boss")!;
    expect(boss).toBeDefined();
    expect(shapestorm.view(s).things.find((t) => t.kind === "foe:boss")!.mark).toBe("closed");
    // Nothing else comes while it's there (only what it calls in).
    s.spawnCool = [1];
    shapestorm.step(s, [still]);
    expect(s.foes.filter((f) => !["boss", "bolt", "drifter"].includes(f.kind))).toHaveLength(0);
    // Shot while closed: it doesn't notice.
    boss.warp = 0;
    boss.t = 10;
    const hp = boss.hp;
    s.pilots[0]!.x = boss.x;
    s.pilots[0]!.y = boss.y + 1400;
    for (let i = 0; i < 10; i++) {
      boss.t = 10;
      shapestorm.step(s, [aim(27000)]);
    }
    expect(boss.hp).toBe(hp);
    for (let i = 0; i < 10; i++) {
      boss.t = 300;
      shapestorm.step(s, [aim(27000)]);
    }
    expect(boss.hp).toBeLessThan(hp);
  });

  it("gives a power-up for its time to whoever flies over it", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    s.powers.push({ id: s.nextId++, arena: 0, kind: "rapid", x: p.x, y: p.y, life: 100 });
    shapestorm.step(s, [still]);
    expect(p.boost?.kind).toBe("rapid");
    expect(kinds(s)).toContain("power");
    // Rapid fire: a shot every other tick.
    const before = s.shots.length;
    for (let i = 0; i < 10; i++) shapestorm.step(s, [aim(0)]);
    expect(s.shots.length - before).toBeGreaterThanOrEqual(5);
    s.tick = p.boost!.until;
    shapestorm.step(s, [still]);
    expect(p.boost).toBeNull();
  });

  it("breaks shapes against a shielded ship, for their points", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    p.boost = { kind: "shield", until: s.tick + 100 };
    shape(s, "chaser", p.x, p.y);
    shapestorm.step(s, [still]);
    expect(p.lives).toBe(STANDARD.lives);
    expect(p.score).toBeGreaterThan(0);
  });

  it("has no guns and no bombs in Pacifism", () => {
    const rules = shapestorm.normalize({ id: "pacifism", bombs: 4 });
    expect(rules.pacifism).toBe(true);
    expect(rules.bombs).toBe(0);
    const s = shapestorm.newGame(rules, 1, 1);
    s.spawnCool = [1e9];
    for (let i = 0; i < 30; i++) shapestorm.step(s, [{ ...still, aim: 0, bomb: i % 2 === 0 }]);
    expect(s.shots).toHaveLength(0);
    expect(kinds(s)).not.toContain("bomb");
  });

  it("sets a gate off when a ship flies through its beam, taking every shape round it", () => {
    const s = shapestorm.newGame(shapestorm.normalize({ id: "pacifism" }), 1, 1);
    s.spawnCool = [1e9];
    s.pilots[0]!.ghost = 0;
    s.foes.push({ id: s.nextId++, kind: "gate", arena: 0, x: 3000, y: 2600, vx: 0, vy: 0, r: 90, hp: 1, max: 1, worth: 0, t: 1, warp: 0, a: 0 });
    const near = shape(s, "chaser", 3600, 2000);
    near.warp = 0;
    const far = shape(s, "drifter", 500, 500);
    let gate = false;
    for (let i = 0; i < 12 && !gate; i++) {
      shapestorm.step(s, [{ ...still, dy: -SHAPESTORM_SPEED }]);
      gate = kinds(s).includes("gate");
    }
    expect(gate).toBe(true);
    expect(s.foes.some((f) => f.kind === "gate")).toBe(false);
    expect(s.foes).not.toContain(near);
    expect(s.foes).toContain(far);
    expect(s.pilots[0]!.score).toBeGreaterThan(0);
    expect(s.pilots[0]!.out || s.pilots[0]!.down > 0).toBe(false);
  });

  it("loses the ship that touches a gate's post", () => {
    const s = shapestorm.newGame(shapestorm.normalize({ id: "pacifism" }), 1, 1);
    s.spawnCool = [1e9];
    s.pilots[0]!.ghost = 0;
    // A post right where the ship is.
    s.foes.push({ id: s.nextId++, kind: "gate", arena: 0, x: 3000 - SHAPESTORM_GATE_HALF, y: 3000, vx: 0, vy: 0, r: 90, hp: 1, max: 1, worth: 0, t: 1, warp: 0, a: 0 });
    shapestorm.step(s, [still]);
    expect(kinds(s)).toContain("down");
  });

  it("gives everyone the same daily run, whatever the seed", () => {
    const rules = shapestorm.normalize(shapestormDaily("2026-12-10"));
    expect(rules.day).toBe("2026-12-10");
    const a = shapestorm.newGame(rules, 1, 1);
    const b = shapestorm.newGame(rules, 1, 999);
    for (let i = 0; i < 600; i++) {
      shapestorm.step(a, [still]);
      shapestorm.step(b, [still]);
    }
    expect(JSON.stringify(a.foes)).toBe(JSON.stringify(b.foes));
    const other = shapestorm.newGame(shapestorm.normalize(shapestormDaily("2026-12-11")), 1, 1);
    for (let i = 0; i < 600; i++) shapestorm.step(other, [still]);
    expect(JSON.stringify(other.foes)).not.toBe(JSON.stringify(a.foes));
    expect(shapestorm.normalize({ id: "daily", day: "not a day" }).day).toBeUndefined();
  });

  it("flies each ship its own way: speed, shots, hits and its pull on shards", () => {
    const rules = shapestorm.normalize({ ...STANDARD, ships: ["dart", "hammer", "comet", "nonsense"] });
    expect(rules.ships).toEqual(["dart", "hammer", "comet", "arrow"]);
    expect(shapestorm.normalize({ ...STANDARD, ships: ["arrow"] }).ships).toBeUndefined();
    const s = shapestorm.newGame(rules, 4, 1);
    s.spawnCool = [1e9];
    s.powerCool = 1e9;
    expect(s.pilots[1]!.bombs).toBe(STANDARD.bombs + 1);
    const at = s.pilots.map((p) => p.x);
    shapestorm.step(s, [{ ...still, dx: SHAPESTORM_SPEED }, { ...still, dx: SHAPESTORM_SPEED }, still, still]);
    expect(s.pilots[0]!.x - at[0]!).toBe(SHAPESTORM_SHIPS.dart.speed);
    expect(s.pilots[1]!.x - at[1]!).toBe(SHAPESTORM_SHIPS.hammer.speed);
    expect(shapestorm.view(s).things.find((t) => t.kind === "ship" && t.seat === 1)?.label).toBe("hammer");
    // The Hammer's shot takes two off: a guard from behind goes in one.
    const h = shapestorm.newGame(shapestorm.normalize({ ...STANDARD, ships: ["hammer"] }), 1, 1);
    h.spawnCool = [1e9];
    const guard = shape(h, "guard", 3000, 2400);
    // Facing away, its back to the guns.
    guard.a = 27000;
    let gone = false;
    let hits = 0;
    for (let i = 0; i < 12 && !gone; i++) {
      shapestorm.step(h, [aim(27000)]);
      hits += kinds(h).filter((k) => k === "hit").length;
      gone = !h.foes.includes(guard);
    }
    expect(gone).toBe(true);
    expect(hits).toBe(0);
    // The Comet draws a shard in from further than an Arrow does.
    for (const [ship, pulled] of [["arrow", false], ["comet", true]] as const) {
      const c = shapestorm.newGame(shapestorm.normalize({ ...STANDARD, ships: [ship] }), 1, 1);
      c.spawnCool = [1e9];
      c.shards.push({ id: c.nextId++, arena: 0, x: 3000 + 1300, y: 3000, vx: 0, vy: 0, life: 200 });
      shapestorm.step(c, [still]);
      expect(c.shards[0]!.x < 4300).toBe(pulled);
    }
  });

  it("steers a computer pilot in curves, and swings its guns round rather than jumping", () => {
    const s = shapestorm.newGame(STANDARD, 1, 7);
    let last: ShapestormInput | null = null;
    let worst = 0;
    for (let i = 0; i < 3000 && s.phase === "play"; i++) {
      const input = shapestorm.bot(s, 0, { skill: 0.8, sloppy: 0 } as never, () => 0.5);
      if (last && (last.dx || last.dy) && (input.dx || input.dy)) {
        let d = Math.abs(Math.atan2(input.dy, input.dx) - Math.atan2(last.dy, last.dx));
        if (d > Math.PI) d = Math.PI * 2 - d;
        worst = Math.max(worst, (d * 180) / Math.PI);
      }
      last = input;
      shapestorm.step(s, [input]);
    }
    expect(worst).toBeLessThanOrEqual(42);
  });

  it("has a computer pilot bomb its way out when it's hemmed in, not before", () => {
    const s = quiet();
    expect(shapestorm.bot(s, 0, { skill: 0.9, sloppy: 0 } as never, () => 0.5).bomb).toBe(false);
    for (let i = 0; i < 12; i++) {
      const [dx, dy] = [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)];
      shape(s, "chaser", 3000 + Math.round(dx * 420), 3000 + Math.round(dy * 420));
    }
    expect(shapestorm.bot(s, 0, { skill: 0.9, sloppy: 0 } as never, () => 0.5).bomb).toBe(true);
  });

  it("lets a pilot change ship with their controls at the start, and only then", () => {
    const s = shapestorm.newGame(STANDARD, 2, 1);
    s.spawnCool = [1e9];
    shapestorm.step(s, [{ ...still, ship: "hammer" }, shapestorm.input({ ...still, ship: "nonsense" })]);
    expect(s.pilots.map((p) => p.ship)).toEqual(["hammer", "arrow"]);
    expect(s.pilots[0]!.bombs).toBe(STANDARD.bombs + 1);
    expect(kinds(s)).toContain("ship");
    shapestorm.step(s, [{ ...still, ship: "dart" }, still]);
    expect(s.pilots[0]!.ship).toBe("dart");
    expect(s.pilots[0]!.bombs).toBe(STANDARD.bombs);
    while (s.tick <= SHAPESTORM_SHIP_PICK_TICKS) shapestorm.step(s, [still, still]);
    shapestorm.step(s, [{ ...still, ship: "comet" }, still]);
    expect(s.pilots[0]!.ship).toBe("dart");
  });

  it("brings the Shell, the Hydra and the Lance in turn, every fifth level", () => {
    const met: string[] = [];
    for (const level of [5, 10, 15, 20]) {
      const s = quiet();
      s.tick = (level - 1) * SHAPESTORM_LEVEL_SECONDS * 60 - 1;
      s.level = level - 1;
      shapestorm.step(s, [still]);
      met.push(s.foes.find((f) => f.kind === "boss")?.boss ?? "none");
    }
    expect(met).toEqual(["shell", "hydra", "lance", "shell"]);
  });

  it("breaks the Hydra into three, each of those into two, and it's down with the last piece", () => {
    const s = quiet();
    const hydra = shape(s, "boss", 3000, 1200);
    hydra.boss = "hydra";
    hydra.gen = 0;
    hydra.hp = 1;
    // Shoot whatever piece of it is left, straight from where it is (each piece waits a moment first).
    let pieces = 0;
    for (let round = 0; round < 12; round++) {
      const piece = s.foes.find((f) => f.kind === "boss" && f.hp > 0);
      if (!piece) break;
      piece.hp = 1;
      piece.warp = 0;
      s.shots.push({ id: s.nextId++, seat: 0, arena: 0, x: piece.x, y: piece.y, vx: 0, vy: 0, life: 2 });
      shapestorm.step(s, [still]);
      pieces++;
      if (round === 0) expect(s.foes.filter((f) => f.kind === "boss" && f.gen === 1)).toHaveLength(3);
      if (kinds(s).includes("boss-down")) break;
      expect(kinds(s)).toContain("boss-split");
    }
    expect(pieces).toBe(1 + 3 + 6);
    expect(s.foes.some((f) => f.kind === "boss")).toBe(false);
  });

  it("aims the Lance's beam harmlessly, then sweeps it, and the sweep takes a ship", () => {
    const s = quiet();
    const lance = shape(s, "boss", 3000, 1500);
    lance.boss = "lance";
    lance.next = 1;
    lance.hp = lance.max = 999;
    lance.t = -1;
    const p = s.pilots[0]!;
    p.x = 3000;
    p.y = 4000;
    // Aimed at the ship: shown, and harmless while aimed.
    shapestorm.step(s, [still]);
    const beam = shapestorm.view(s).things.find((t) => t.kind === "beam");
    expect(beam?.mark).toBe("aim");
    for (let i = 0; i < 80; i++) shapestorm.step(s, [still]);
    expect(p.lives).toBe(STANDARD.lives);
    // Then it fires: anyone still on the line goes.
    let down = false;
    for (let i = 0; i < 30 && !down; i++) {
      shapestorm.step(s, [still]);
      down = kinds(s).includes("down");
    }
    expect(down).toBe(true);
  });
});
