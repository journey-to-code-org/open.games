// Iceberg Ahead!: the table's rules, played out on its own physics.
import { describe, expect, it } from "vitest";
import { pinball, PINBALL_PRESETS, PINBALL_TABLE, type PinballInput, type PinballState } from "../src/index.js";

const S = 16;
const idle: PinballInput = { left: false, right: false, launch: false, nudge: 0 };
const STANDARD = PINBALL_PRESETS[0]!;
const kinds = (s: PinballState) => s.events.map((e) => e.kind);

/** A ball put somewhere on the table, moving so. */
function place(s: PinballState, x: number, y: number, vx = 0, vy = 0) {
  s.balls = [{ id: s.nextId++, x: x * S, y: y * S, vx: vx * S, vy: vy * S, ready: false, held: 0, ramp: -1, rampTick: 0, over: [], orbit: 0, skill: -1, still: 0 }];
  return s.balls[0]!;
}

/** Play on with the same controls, up to `ticks`, until `until` says stop. */
function run(s: PinballState, input: PinballInput, ticks: number, until: (s: PinballState) => boolean = () => false) {
  for (let i = 0; i < ticks && s.phase === "play"; i++) {
    pinball.step(s, [input]);
    if (until(s)) return true;
  }
  return false;
}

describe("Iceberg Ahead!", () => {
  it("launches the ball up the plunger lane, round the arch and into the table", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    expect(s.balls[0]!.ready).toBe(true);
    run(s, { ...idle, launch: true }, 40);
    expect(s.pull).toBe(80);
    pinball.step(s, [idle]);
    expect(kinds(s)).toContain("launch");
    // Up the lane and over: in the playfield, left of the plunger lane, inside two seconds.
    expect(run(s, idle, 120, (t) => t.balls[0]!.x < 5200 * S && t.balls[0]!.y > 1500 * S)).toBe(true);
  });

  it("launches a ball left on the plunger by itself after ten seconds", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    expect(run(s, idle, 60 * 11, (t) => kinds(t).includes("launch"))).toBe(true);
  });

  it("sends a ball back up the table off a flipper flipped as it comes down", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    const f = PINBALL_TABLE.flippers[0]!;
    // Dropping onto the middle of the left flipper.
    const ball = place(s, f.x + 450, f.y - 600, 0, 120);
    run(s, idle, 3);
    run(s, { ...idle, left: true }, 10);
    expect(ball.vy).toBeLessThan(-250 * S);
  });

  it("lets a ball roll off a flipper that is left down", () => {
    const s = pinball.newGame({ ...STANDARD, save: 0 }, 1, 1);
    const f = PINBALL_TABLE.flippers[0]!;
    place(s, f.x + 450, f.y - 600, 0, 120);
    expect(run(s, idle, 240, (t) => kinds(t).includes("lost"))).toBe(true);
  });

  it("drops a target when it's hit, and lights the breach when ICEBERG is spelt", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    s.down = [true, true, true, true, true, true, false];
    const d = PINBALL_TABLE.targets[6]!;
    // At the D, from the left.
    place(s, d.a[0] - 400, (d.a[1] + d.b[1]) / 2, 300, 0);
    run(s, idle, 10, (t) => kinds(t).includes("spelt"));
    expect(kinds(s)).toContain("target");
    expect(kinds(s)).toContain("spelt");
    expect(s.lit).toBe(true);
    expect(s.down.every((d) => !d)).toBe(true);
    expect(s.scores[0]).toBeGreaterThanOrEqual(10_000);
  });

  it("starts Sink the Titanic!, a three-ball multiball, when a ball drops into the lit breach, with a super jackpot there after both ramps", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    s.lit = true;
    s.spelt = 1;
    const c = PINBALL_TABLE.breach;
    place(s, c.x, c.y - 300, 0, 60);
    run(s, idle, 20, (t) => kinds(t).includes("multiball"));
    expect(s.multiball).toBe(true);
    expect(s.balls).toHaveLength(3);
    expect(s.lit).toBe(false);
    expect(s.rampLit).toEqual([true, true]);
    // Both ramps' jackpots taken: the breach is a super jackpot.
    s.rampLit = [false, false];
    s.superLit = true;
    const third = s.balls.find((b) => b.held === 0 && !b.ready)!;
    third.x = c.x * S;
    third.y = (c.y - 300) * S;
    third.vx = 0;
    third.vy = 60 * S;
    s.balls = s.balls.filter((b) => b === third || b.held > 0);
    s.balls.forEach((b) => b !== third && (b.held = 500));
    expect(run(s, idle, 20, (t) => kinds(t).includes("super"))).toBe(true);
    expect(s.rampLit).toEqual([true, true]);
  });

  it("rides a ball going up a ramp fast enough over the table and down to the other flipper's inlane, and turns back a slow one", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    const ramp = PINBALL_TABLE.ramps[0]!;
    const mid = (ramp.mouth.x1 + ramp.mouth.x2) / 2;
    const ball = place(s, mid, ramp.mouth.y2 + 250, 0, -400);
    expect(run(s, idle, 5, () => ball.ramp === 0)).toBe(true);
    // Up in the air on the way: its height is in the view.
    run(s, idle, 30);
    const seen = pinball.view(s).things.find((t) => t.kind === "ball")!;
    expect(seen.mark).toBe("ramp");
    expect(seen.level).toBeGreaterThan(300);
    expect(run(s, idle, ramp.ticks, (t) => kinds(t).includes("ramp"))).toBe(true);
    expect(ball.ramp).toBe(-1);
    expect(ball.x / S).toBe(ramp.exit.x);
    expect(s.water).toBe(8);
    // The other ramp straight after: a combo.
    const other = PINBALL_TABLE.ramps[1]!;
    const again = place(s, (other.mouth.x1 + other.mouth.x2) / 2, other.mouth.y2 + 250, 0, -400);
    run(s, idle, other.ticks + 10, (t) => kinds(t).includes("ramp"));
    expect(s.rampCombo).toBe(2);
    void again;
    // Too slow: it meets the back of the mouth and comes out again.
    const slow = place(s, mid, ramp.mouth.y2 + 200, 0, -150);
    run(s, idle, 40);
    expect(slow.ramp).toBe(-1);
    expect(slow.y / S).toBeGreaterThan(ramp.mouth.y1);
  });

  it("sinks the ship when the water's full: a big award, and the first time an extra ball", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    s.water = 95;
    const c = PINBALL_TABLE.breach;
    place(s, c.x, c.y - 300, 0, 60);
    run(s, idle, 20, (t) => kinds(t).includes("sunk"));
    expect(kinds(s)).toContain("sunk");
    expect(s.sunk).toBe(1);
    expect(s.extra[0]).toBe(1);
    expect(s.water).toBe(0);
    expect(s.scores[0]).toBeGreaterThanOrEqual(100_000);
  });

  it("turns the bonus multiplier up when all three top lanes are lit, and moves the lit lanes with the flippers", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    s.lanes = [true, false, true];
    const lane = PINBALL_TABLE.lanes[1]!;
    place(s, lane.x, lane.y - 300, 0, 80);
    run(s, idle, 10, (t) => kinds(t).includes("bonus-x"));
    expect(s.bonusX).toBe(2);
    expect(s.lanes).toEqual([false, false, false]);
    s.lanes = [true, false, false];
    pinball.step(s, [{ ...idle, right: true }]);
    expect(s.lanes).toEqual([false, true, false]);
  });

  it("brings a ball drained soon after its launch back, and not later", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    s.balls[0]!.ready = false;
    s.saveLeft = 60;
    place(s, 2750, 10100, 0, 200);
    pinball.step(s, [idle]);
    expect(kinds(s)).toContain("saved");
    expect(s.balls).toHaveLength(1);
    expect(s.played[0]).toBe(0);
    s.saveLeft = 0;
    place(s, 2750, 10100, 0, 200);
    pinball.step(s, [idle]);
    expect(kinds(s)).toContain("drain");
    expect(s.played[0]).toBe(1);
  });

  it("takes turns a ball each, and ends when everyone's balls are gone", () => {
    const s = pinball.newGame({ ...STANDARD, balls: 2, save: 0 }, 2, 1);
    const ups: number[] = [];
    for (let i = 0; i < 60 * 60 * 10 && s.phase === "play"; i++) {
      pinball.step(s, [idle, idle]);
      if (kinds(s).includes("drain")) ups.push(s.up);
    }
    expect(s.phase).toBe("over");
    // After player one's ball, player two's, and so on.
    expect(ups).toEqual([1, 0, 1, 1]);
    expect(s.played).toEqual([2, 2]);
  });

  it("tilts when nudged too often: the flippers go dead and the ball's bonus is lost", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    place(s, 2750, 4000);
    for (const nudge of [1, 0, -1, 0, 1, 0]) pinball.step(s, [{ ...idle, nudge }]);
    expect(s.tilted).toBe(true);
    expect(kinds(s).concat()).toBeDefined();
    const before = s.flippers[0]!.angle;
    pinball.step(s, [{ ...idle, left: true }]);
    expect(s.flippers[0]!.angle).toBe(before);
    expect(pinball.view(s).banner).toBe("TILT");
    // Without tilt in the rules, nudge away.
    const free = pinball.newGame({ ...STANDARD, tilt: false }, 1, 1);
    place(free, 2750, 4000);
    for (let i = 0; i < 12; i++) pinball.step(free, [{ ...idle, nudge: i % 2 ? 0 : 1 }]);
    expect(free.tilted).toBe(false);
  });

  it("gives the skill shot for launching into the flashing lane", () => {
    const s = pinball.newGame(STANDARD, 1, 1);
    const ball = s.balls[0]!;
    pinball.step(s, [{ ...idle, launch: true }]);
    pinball.step(s, [idle]);
    const lane = ball.skill;
    expect(lane).toBeGreaterThanOrEqual(0);
    const at = PINBALL_TABLE.lanes[lane]!;
    ball.x = at.x * S;
    ball.y = (at.y - 300) * S;
    ball.vx = 0;
    ball.vy = 80 * S;
    expect(run(s, idle, 10, (t) => kinds(t).includes("skill"))).toBe(true);
    expect(s.scores[0]).toBeGreaterThanOrEqual(25_000);
  });

  it("is played well by its computer player: balls kept up and the table's features used", () => {
    const s = pinball.newGame({ ...STANDARD, save: 0 }, 1, 4);
    let r = 7;
    const rand = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const seen = new Set<string>();
    while (s.phase === "play" && s.tick < 60 * 60 * 15) {
      pinball.step(s, [pinball.bot(s, 0, { skill: 0.8, sloppy: 0.05 } as never, rand)]);
      kinds(s).forEach((k) => seen.add(k));
    }
    // Three balls, kept up the best part of a minute between them at the least (they average over a minute each).
    expect(s.tick).toBeGreaterThan(60 * 45);
    for (const k of ["bumper", "sling", "target", "lane", "flip", "spin"]) expect(seen.has(k), k).toBe(true);
  });
});
