// Skyfire's own rules: what costs a ship and what doesn't, what a bomb does, how the score is made
// (chains, grazes, medals, perfect waves), extra ships, and that a boss turns up on the fifth wave.
import { mulberry32 } from "@journey-to-code/rules";
import { describe, expect, it } from "vitest";
import { SKYFIRE_BOSSES, SKYFIRE_FIELD, SKYFIRE_PRESETS, SKYFIRE_SPEED, SKYFIRE_STAGES, SKYFIRE_WAVE_FOES, SKYFIRE_WELL_REACH, skyfire, type SkyfireInput, type SkyfireState } from "../src/index.js";

const ARCADE = SKYFIRE_PRESETS[0]!;
const still: SkyfireInput = { dx: 0, dy: 0, fire: false, bomb: false };
/** A game with the opening wave held off, so a test has the field to itself. */
function quiet(seats = 1, rules = ARCADE): SkyfireState {
  const s = skyfire.newGame(rules, seats, 1);
  skyfire.step(s, []);
  s.queue = [];
  s.waveDeadline = 1e9;
  s.clearedAt = 0;
  s.waveSpawned = 1; // "something is still to come": the next wave doesn't start
  s.foes = [];
  for (const p of s.pilots) p.ghost = 0;
  // A far-off foe that does nothing keeps the wave open.
  s.foes.push({ id: 9000, kind: "gunship", x: 3000, y: -5000, vx: 0, vy: 0, r: 10, hp: 1e6, max: 1e6, t: -1e7, a: -5000, b: 0, cool: 1e9, worth: 0, wave: -1 });
  return s;
}
const bullet = (s: SkyfireState, x: number, y: number, vx = 0, vy = 0) => s.bullets.push({ id: s.nextId++, x, y, vx, vy, r: 70, tone: "pink", grazed: 0 });
const foe = (s: SkyfireState, x: number, y: number, hp = 10) => s.foes.push({ id: s.nextId++, kind: "drone", x, y, vx: 0, vy: 0, r: 200, hp, max: hp, t: 0, a: 0, b: 0, cool: 1e9, worth: 100, wave: -1 });
const kinds = (s: SkyfireState) => s.events.map((e) => e.kind);

describe("Shitstorm (skyfire)", () => {
  it("starts every pilot at the bottom, spread across the field", () => {
    const s = skyfire.newGame(ARCADE, 4, 1);
    expect(s.pilots.map((p) => p.x)).toEqual([1200, 2400, 3600, 4800]);
    expect(s.pilots.every((p) => p.lives === 3 && p.bombs === 3 && p.power === 1)).toBe(true);
    expect(skyfire.newGame(ARCADE, 9, 1).seats).toBe(4);
    expect(skyfire.newGame(ARCADE, 0, 1).seats).toBe(1);
  });

  it("moves no faster on a diagonal, and keeps the ship on the field", () => {
    const input = skyfire.input({ dx: 999, dy: 999 });
    expect(input.dx * input.dx + input.dy * input.dy).toBeLessThanOrEqual(SKYFIRE_SPEED * SKYFIRE_SPEED);
    expect(skyfire.input({ dx: 999, dy: 0 }).dx).toBe(SKYFIRE_SPEED);
    const s = quiet();
    for (let t = 0; t < 300; t++) skyfire.step(s, [{ dx: -SKYFIRE_SPEED, dy: SKYFIRE_SPEED, fire: false, bomb: false }]);
    const p = s.pilots[0]!;
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeLessThanOrEqual(SKYFIRE_FIELD.height);
    for (let t = 0; t < 300; t++) skyfire.step(s, [{ dx: SKYFIRE_SPEED, dy: -SKYFIRE_SPEED, fire: false, bomb: false }]);
    expect(p.x).toBeLessThanOrEqual(SKYFIRE_FIELD.width);
    expect(p.y).toBeGreaterThanOrEqual(0);
  });

  it("costs a ship when a bullet reaches the middle of it, and only then", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    bullet(s, p.x + 200, p.y); // inside the ship's outline, outside its core
    skyfire.step(s, [still]);
    expect(p.lives).toBe(3);
    bullet(s, p.x, p.y);
    skyfire.step(s, [still]);
    expect(p.lives).toBe(2);
    expect(kinds(s)).toContain("down");
    // The next ship flies in after a moment and can't be hurt at first.
    expect(skyfire.view(s).things.some((t) => t.kind === "ship")).toBe(false);
    for (let t = 0; t < 80; t++) skyfire.step(s, [still]);
    expect(p.down).toBe(0);
    expect(p.ghost).toBeGreaterThan(0);
    bullet(s, p.x, p.y);
    skyfire.step(s, [still]);
    expect(p.lives).toBe(2);
    expect(skyfire.view(s).things.find((t) => t.kind === "ship")?.ghost).toBe(true);
  });

  it("scores a graze once a bullet, and keeps a chain alive with it", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    bullet(s, p.x + 200, p.y);
    skyfire.step(s, [still]);
    expect(p.grazes).toBe(1);
    expect(p.score).toBe(20);
    skyfire.step(s, [still]);
    expect(p.grazes).toBe(1);
    p.chain = 12; // ×3
    p.chainTimer = 50;
    bullet(s, p.x - 200, p.y);
    skyfire.step(s, [still]);
    expect(p.score).toBe(20 + 20 * 3);
    expect(p.chainTimer).toBeGreaterThan(50);
  });

  it("sets a bomb off once a press: it clears the bullets and keeps the ship safe", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    for (let i = 0; i < 20; i++) bullet(s, 500 + i * 250, 3000, 0, 20);
    foe(s, 3000, 2000, 50);
    const press: SkyfireInput = { ...still, bomb: true };
    skyfire.step(s, [press]);
    expect(p.bombs).toBe(2);
    expect(s.bullets).toHaveLength(0);
    expect(kinds(s)).toContain("bomb");
    expect(skyfire.view(s).things.some((t) => t.kind === "blast")).toBe(true);
    bullet(s, p.x, p.y);
    for (let t = 0; t < 120; t++) skyfire.step(s, [press]); // still held: no second bomb
    expect(p.bombs).toBe(2);
    expect(p.lives).toBe(3);
    // The foe caught in it is the bomber's kill.
    expect(p.kills).toBe(1);
    skyfire.step(s, [still]);
    skyfire.step(s, [press]);
    expect(p.bombs).toBe(1);
    p.bombs = 0;
    p.bombing = 0;
    skyfire.step(s, [still]);
    skyfire.step(s, [press]);
    expect(kinds(s)).not.toContain("bomb");
  });

  it("builds a multiplier from a chain of kills, and loses it when the chain runs out or the ship is hit", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    const fire: SkyfireInput = { ...still, fire: true };
    for (let n = 0; n < 12; n++) {
      foe(s, p.x, p.y - 1200);
      for (let t = 0; t < 12; t++) skyfire.step(s, [fire]);
    }
    expect(p.kills).toBe(12);
    expect(p.chain).toBe(12);
    const before = p.score;
    foe(s, p.x, p.y - 1200);
    for (let t = 0; t < 12 && p.kills < 13; t++) skyfire.step(s, [fire]);
    // The thirteenth kill, at ×3: 100 × 3, and 10 a hit.
    expect(p.score - before).toBeGreaterThanOrEqual(300);
    expect(skyfire.view(s).pilots[0]!.stats.find((st) => st.key === "multiplier")!.value).toBe(3);
    for (let t = 0; t < 160; t++) skyfire.step(s, [still]);
    expect(p.chain).toBe(0);
    p.chain = 30;
    p.chainTimer = 100;
    bullet(s, p.x, p.y);
    skyfire.step(s, [still]);
    expect(p.chain).toBe(0);
  });

  it("gives more guns for power, and leaves some behind when a ship is lost", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    const shotsAt = (power: number) => {
      p.power = power;
      p.cool = 0;
      s.shots = [];
      skyfire.step(s, [{ ...still, fire: true }]);
      return s.shots.length;
    };
    expect([1, 2, 3, 4, 5].map(shotsAt)).toEqual([2, 3, 5, 6, 8]);
    s.shots = [];
    p.power = 2;
    s.drops.push({ id: s.nextId++, kind: "power", x: p.x, y: p.y });
    skyfire.step(s, [still]);
    expect(p.power).toBe(3);
    bullet(s, p.x, p.y);
    skyfire.step(s, [still]);
    expect(p.power).toBe(2);
    expect(s.drops.some((d) => d.kind === "power")).toBe(true);
    // At full power a pickup is points instead.
    const t = quiet();
    const q = t.pilots[0]!;
    q.power = 5;
    t.drops.push({ id: t.nextId++, kind: "power", x: q.x, y: q.y });
    skyfire.step(t, [still]);
    expect(q.power).toBe(5);
    expect(q.score).toBe(2000);
  });

  it("pays more for each medal in a row, and starts again when one falls", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    const medal = (x: number, y: number) => s.drops.push({ id: s.nextId++, kind: "medal", x, y });
    for (let i = 0; i < 4; i++) {
      medal(p.x, p.y);
      skyfire.step(s, [still]);
    }
    expect(p.score).toBe(100 + 200 + 300 + 500);
    expect(s.medal).toBe(4);
    medal(200, SKYFIRE_FIELD.height + 190); // out of reach, about to fall off
    skyfire.step(s, [still]);
    expect(s.medal).toBe(0);
    expect(kinds(s)).toContain("medal-lost");
    medal(p.x, p.y);
    skyfire.step(s, [still]);
    expect(p.score).toBe(1100 + 100);
    // A drop close by is drawn to the ship.
    const far = { id: s.nextId++, kind: "medal" as const, x: p.x + 900, y: p.y };
    s.drops.push(far);
    skyfire.step(s, [still]);
    expect(far.x).toBeLessThan(p.x + 900);
  });

  it("costs a ship to fly into a foe", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    foe(s, p.x, p.y, 1000);
    skyfire.step(s, [still]);
    expect(p.lives).toBe(2);
  });

  it("is over when the last ship is gone, with the crew ranked by score", () => {
    const s = quiet(2);
    const [a, b] = s.pilots as [SkyfireState["pilots"][number], SkyfireState["pilots"][number]];
    a.lives = b.lives = 1;
    a.score = 500;
    b.score = 900;
    bullet(s, a.x, a.y);
    skyfire.step(s, [still, still]);
    expect(a.out).toBe(true);
    expect(skyfire.summary(s).over).toBe(false);
    expect(skyfire.view(s).pilots.map((p) => p.playing)).toEqual([false, true]);
    bullet(s, b.x, b.y);
    skyfire.step(s, [still, still]);
    const sum = skyfire.summary(s);
    expect(sum.over).toBe(true);
    expect(sum.score).toBe(1400);
    expect(sum.order).toEqual([1, 0]);
    expect(sum.scoreLine).toContain("1,400");
    expect(kinds(s)).toContain("over");
    expect(skyfire.view(s).banner).toBe("Game over");
    expect(skyfire.bot(s, 0, {})).toEqual(skyfire.idle);
  });

  it("gives an extra ship for the crew's score, to whoever is out first", () => {
    const s = quiet(2);
    const [a, b] = s.pilots as [SkyfireState["pilots"][number], SkyfireState["pilots"][number]];
    a.out = true;
    a.lives = 0;
    b.score = 299_990;
    b.x = 3000;
    foe(s, b.x, b.y - 1200);
    for (let t = 0; t < 12; t++) skyfire.step(s, [still, { ...still, fire: true }]);
    expect(a.out).toBe(false);
    expect(a.lives).toBe(1);
    expect(a.ghost).toBeGreaterThan(0);
    expect(s.nextExtend).toBe(1_000_000);
    // And none when the house rules say so.
    const t = quiet(1, SKYFIRE_PRESETS.find((p) => p.id === "oneship")!);
    t.pilots[0]!.score = 5_000_000;
    skyfire.step(t, [still]);
    expect(t.pilots[0]!.lives).toBe(1);
  });

  it("pays a bonus for a wave with nothing left and nothing escaped", () => {
    const wave = (escaped: number) => {
      const s = skyfire.newGame(ARCADE, 2, 4);
      skyfire.step(s, []);
      s.queue = [];
      s.foes = [];
      s.wave = 3;
      s.waveSpawned = 12;
      s.waveKilled = 12 - escaped;
      s.waveEscaped = escaped;
      s.pilots[1]!.out = true;
      for (let t = 0; t < 80 && s.wave === 3; t++) skyfire.step(s, [still, still]);
      expect(s.wave).toBe(4);
      return s;
    };
    const perfect = wave(0);
    expect(kinds(perfect)).toContain("perfect");
    // 1,000 a wave, to everyone still flying.
    expect(perfect.pilots.map((p) => p.score)).toEqual([3000, 0]);
    const leaky = wave(1);
    expect(kinds(leaky)).not.toContain("perfect");
    expect(leaky.pilots[0]!.score).toBe(0);
  });

  it("sends a boss on the fifth wave, with its own health bar, and rewards whoever brings it down", () => {
    const s = skyfire.newGame(SKYFIRE_PRESETS.find((p) => p.id === "cadet")!, 1, 2);
    const rand = mulberry32(2);
    let seen = false;
    let down = false;
    for (let t = 0; t < 60 * 60 * 5 && !down; t++) {
      s.pilots[0]!.ghost = 5;
      // (With guns enough to bring it down before it leaves: which waves come first, and so what they drop, is the seed's business.)
      s.pilots[0]!.power = Math.max(4, s.pilots[0]!.power);
      skyfire.step(s, [skyfire.bot(s, 0, { skill: 1, sloppy: 0 }, rand)]);
      const v = s.tick % 30 === 0 ? skyfire.view(s) : null;
      if (v?.boss) {
        seen = true;
        expect(s.wave).toBe(5);
        expect(v.boss.name).toBeTruthy();
        expect(v.stage).toContain("Boss");
        expect(skyfire.summary(s).phase).toBe("boss");
      }
      down = kinds(s).includes("boss-down");
    }
    expect(seen).toBe(true);
    expect(down).toBe(true);
    expect(s.bullets).toHaveLength(0);
    expect(s.drops.length).toBeGreaterThanOrEqual(10);
  });

  /** One of the newer foes, put where a test wants it. */
  const put = (s: SkyfireState, kind: SkyfireState["foes"][number]["kind"], x: number, y: number, more: Partial<SkyfireState["foes"][number]> = {}) => {
    const f = { id: s.nextId++, kind, x, y, vx: 0, vy: 20, r: 200, hp: 1000, max: 1000, t: 0, a: 0, b: 0, cool: 1e9, worth: 100, wave: -1, ...more };
    s.foes.push(f);
    return f;
  };

  it("has a seeker slide towards the nearest ship as it falls, and not turn back once it is past", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    const f = put(s, "seeker", p.x - 2000, 1000, { vy: 30 });
    for (let t = 0; t < 60; t++) skyfire.step(s, [still]);
    expect(f.x).toBeGreaterThan(p.x - 2000 + 600);
    expect(f.y).toBeGreaterThan(1000);
    // Below the ship it keeps the way it was going.
    const below = put(s, "seeker", p.x + 1500, p.y + 200, { vy: 30 });
    skyfire.step(s, [still]);
    skyfire.step(s, [still]);
    expect(below.vx).toBe(0);
  });

  it("has a weaver step out of the way of a shot, until it is out of breath or out of field", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    p.y = 7000;
    const f = put(s, "weaver", p.x, 4000, { a: 22, vy: 0, r: 180 });
    // Fired at steadily from right underneath, it is somewhere else when the shots get there...
    for (let t = 0; t < 30; t++) skyfire.step(s, [{ ...still, fire: true }]);
    expect(Math.abs(f.x - p.x)).toBeGreaterThan(300);
    expect(f.hp).toBe(1000);
    expect(f.a).toBeLessThan(22);
    // ...but followed, it runs out of breath, and then it is hit like anything else.
    for (let t = 0; t < 400 && f.hp === 1000; t++) {
      const dx = Math.max(-SKYFIRE_SPEED, Math.min(SKYFIRE_SPEED, f.x - p.x));
      skyfire.step(s, [{ dx, dy: 0, fire: true, bomb: false }]);
    }
    expect(f.hp).toBeLessThan(1000);
  });

  it("breaks a splitter into three shards, which don't count against a perfect wave", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    put(s, "splitter", p.x, p.y - 900, { hp: 10, max: 10, r: 300, vy: 0 });
    for (let t = 0; t < 12 && !kinds(s).includes("split"); t++) skyfire.step(s, [{ ...still, fire: true }]);
    expect(kinds(s)).toContain("split");
    const shards = s.foes.filter((f) => f.kind === "shard");
    expect(shards).toHaveLength(3);
    expect(shards.every((f) => f.wave === -1)).toBe(true);
    // Thrown up and out, and then they come down.
    const first = shards.map((f) => f.y);
    for (let t = 0; t < 40; t++) skyfire.step(s, [{ dx: SKYFIRE_SPEED, dy: 0, fire: false, bomb: false }]);
    const now = s.foes.filter((f) => f.kind === "shard");
    expect(now.length).toBeGreaterThan(0);
    for (const f of now) expect(f.y).toBeGreaterThan(Math.min(...first));
  });

  it("has a well pull a ship in reach towards it, never as hard as the ship can fly, and say how far it reaches", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    const f = put(s, "well", p.x + 1200, p.y - 900, { a: 0, vy: 0, r: 380 });
    const from = { x: p.x, y: p.y };
    skyfire.step(s, [still]);
    expect(p.x).toBeGreaterThan(from.x);
    expect(p.y).toBeLessThan(from.y);
    expect(Math.hypot(p.x - from.x, p.y - from.y)).toBeLessThan(SKYFIRE_SPEED / 2);
    expect(skyfire.view(s).things.find((t) => t.id === f.id)?.range).toBe(SKYFIRE_WELL_REACH);
    // Out of reach, a ship is left alone.
    p.x = 300;
    p.y = 7600;
    f.x = 5500;
    f.y = 1500;
    skyfire.step(s, [still]);
    expect([p.x, p.y]).toEqual([300, 7600]);
  });

  it("takes the bullets round a well with it when the well goes", () => {
    const s = quiet();
    const p = s.pilots[0]!;
    p.ghost = 600;
    const f = put(s, "well", p.x, p.y - 1200, { hp: 10, max: 10, a: 0, vy: 0, r: 380 });
    bullet(s, f.x + 900, f.y);
    bullet(s, f.x - 1000, f.y - 600);
    bullet(s, 300, 300);
    for (let t = 0; t < 12 && !kinds(s).includes("implode"); t++) skyfire.step(s, [{ ...still, fire: true }]);
    expect(kinds(s)).toContain("implode");
    expect(s.bullets).toHaveLength(1);
  });

  it("brings the newer foes on from the third wave, and never two wells in one", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      for (const wave of [2, 3, 7, 13]) {
        const s = skyfire.newGame(ARCADE, 1, seed);
        skyfire.step(s, []);
        s.wave = wave - 1;
        s.queue = [];
        s.foes = [];
        s.clearedAt = 1;
        s.tick += 100;
        skyfire.step(s, []);
        const coming = [...s.queue.map((q) => q.kind), ...s.foes.map((f) => f.kind)];
        if (wave === 2) for (const kind of coming) expect(["drone", "dart"]).toContain(kind);
        expect(coming.filter((kind) => kind === "well").length).toBeLessThanOrEqual(1);
        for (const kind of coming) seen.add(kind);
      }
    }
    for (const kind of ["seeker", "weaver", "splitter", "well"]) expect(seen, kind).toContain(kind);
  });

  describe("what a stage throws in", () => {
    /** A quiet field on some wave, with the stage's hazard just come on. */
    const thrown = (wave: number, seed = 3) => {
      const s = quiet();
      s.rng = seed;
      s.wave = wave;
      s.hazardAt = s.tick + 1;
      skyfire.step(s, [still]);
      // Only the one: no more are due.
      s.hazardAt = 0;
      return s;
    };
    /** A tick in which the next wave is kept from starting, however empty the field. */
    const hold = (s: SkyfireState, input: SkyfireInput) => {
      s.clearedAt = 0;
      skyfire.step(s, [input]);
    };
    const drop = (s: SkyfireState, kind: "tape" | "shield") => s.drops.push({ id: s.nextId++, kind, x: s.pilots[0]!.x, y: s.pilots[0]!.y });

    it("has one hazard to a stage of five waves, and says so", () => {
      for (const [wave, kind] of [[2, "commuter"], [7, "skimmer"], [12, "canister"], [17, "firewall"], [27, "commuter"]] as const) {
        const s = thrown(wave);
        expect(new Set(s.foes.map((f) => f.kind)), `wave ${wave}`).toEqual(new Set([kind]));
        expect(s.events.find((e) => e.kind === "hazard")?.text).toBe(kind);
        // It is no part of the wave (which, on this quiet field, has had one foe).
        expect(s.waveSpawned).toBe(1);
      }
      const fifth = new Set<string>();
      for (let seed = 1; seed <= 40; seed++) for (const f of thrown(22, seed).foes) fifth.add(f.kind);
      expect([...fifth].sort()).toEqual(["canister", "commuter", "firewall", "skimmer"]);
    });

    it("sets the timer for a wave, but not the first, a boss's, or a mode that wants none", () => {
      const at = (wave: number, rules = ARCADE) => {
        const s = skyfire.newGame(rules, 1, 5);
        skyfire.step(s, []);
        s.wave = wave - 1;
        s.queue = [];
        s.foes = [];
        s.clearedAt = 1;
        s.tick += 100;
        skyfire.step(s, []);
        return s.hazardAt;
      };
      expect(at(1)).toBe(0);
      expect(at(3)).toBeGreaterThan(0);
      expect(at(5)).toBe(0);
      expect(at(3, skyfire.normalize({ ...ARCADE, id: "house", tuning: { hazards: 0 } }))).toBe(0);
    });

    it("a wall of fire can't be shot down, has a way through, and costs a ship to touch", () => {
      const s = thrown(17);
      const wall = s.foes.filter((f) => f.kind === "firewall");
      expect(wall).toHaveLength(7);
      const way = wall[0]!.a;
      for (const f of wall) expect(Math.abs(f.x - way)).toBeGreaterThanOrEqual(900);
      // Bring it down to the ship's height, and shoot at it for a while from under one piece.
      const p = s.pilots[0]!;
      p.x = wall[0]!.x;
      p.y = 6900;
      p.ghost = 0;
      for (const f of wall) f.y = 3000;
      for (let i = 0; i < 60; i++) hold(s, { ...still, fire: true });
      expect(s.foes.filter((f) => f.kind === "firewall")).toHaveLength(7);
      // In the way through, it passes; under a piece, it doesn't.
      const lives = p.lives;
      p.x = way;
      for (let i = 0; i < 400 && s.foes.some((f) => f.kind === "firewall" && f.y < 7600); i++) hold(s, still);
      expect(p.lives).toBe(lives);
      const again = thrown(17);
      const q = again.pilots[0]!;
      q.ghost = 0;
      q.x = again.foes[0]!.x;
      for (let i = 0; i < 600 && q.lives === ARCADE.lives; i++) hold(again, still);
      expect(q.lives).toBe(ARCADE.lives - 1);
    });

    it("a canister goes off when it is shot: a ring, and what is close goes with it", () => {
      const s = quiet();
      s.foes.push({ id: s.nextId++, kind: "canister", x: 3000, y: 3000, vx: 0, vy: 0, r: 210, hp: 1, max: 40, t: 0, a: 0, b: 0, cool: 1e9, worth: 300, wave: -1 });
      foe(s, 3500, 3000, 20);
      foe(s, 3000, 600, 20);
      s.pilots[0]!.x = 3000;
      s.pilots[0]!.y = 3600;
      for (let i = 0; i < 6 && !kinds(s).includes("burst"); i++) skyfire.step(s, [{ ...still, fire: true }]);
      expect(kinds(s)).toContain("burst");
      expect(s.bullets.length).toBe(12);
      // The one beside it went too; the one far off did not.
      expect(s.foes.map((f) => f.y)).toEqual([600]);
    });

    it("an umbrella takes one hit, and then it is gone", () => {
      const s = quiet();
      const p = s.pilots[0]!;
      p.ghost = 0;
      drop(s, "shield");
      skyfire.step(s, [still]);
      expect(kinds(s)).toContain("shield");
      expect(skyfire.view(s).things.some((t) => t.kind === "shield")).toBe(true);
      bullet(s, p.x, p.y);
      skyfire.step(s, [still]);
      expect(kinds(s)).toContain("shield-down");
      expect(p.lives).toBe(ARCADE.lives);
      expect(skyfire.view(s).things.some((t) => t.kind === "shield")).toBe(false);
      p.ghost = 0;
      bullet(s, p.x, p.y);
      skyfire.step(s, [still]);
      expect(p.lives).toBe(ARCADE.lives - 1);
    });

    it("duct tape gives back a ship that was lost, and is points to a ship that has lost none", () => {
      const s = quiet();
      const p = s.pilots[0]!;
      drop(s, "tape");
      skyfire.step(s, [still]);
      expect(p.lives).toBe(ARCADE.lives);
      expect(p.score).toBe(5000);
      p.lives = ARCADE.lives - 1;
      drop(s, "tape");
      skyfire.step(s, [still]);
      expect(p.lives).toBe(ARCADE.lives);
      expect(s.events.find((e) => e.kind === "repair")?.text).toBe("Patched up");
    });
  });

  describe("the twelve bosses", () => {
    /** The boss of a stage, fought for a while by a ship that can't be hurt and doesn't move: what it did. */
    const fought = (stage: number, ticks = 900) => {
      const s = skyfire.newGame(ARCADE, 1, 7);
      skyfire.step(s, []);
      s.wave = stage * 5 - 1;
      s.queue = [];
      s.foes = [];
      s.clearedAt = 1;
      s.tick += 100;
      let name = "";
      let fired = 0;
      let newest = s.nextId;
      const path: number[] = [];
      const others = new Set<string>();
      for (let t = 0; t < ticks; t++) {
        s.pilots[0]!.ghost = 5;
        skyfire.step(s, [still]);
        const boss = s.foes.find((f) => f.kind === "boss");
        if (boss && t % 30 === 0) path.push(boss.x, boss.y);
        for (const f of s.foes) if (f.kind !== "boss") others.add(f.kind);
        for (const b of s.bullets) if (b.id >= newest) fired++;
        newest = s.nextId;
        name ||= skyfire.view(s).boss?.name ?? "";
      }
      return { name, fired, path: path.join(","), others: [...others].sort().join(",") };
    };
    it("are one to a stage, each by name, and no two fight alike", () => {
      expect(SKYFIRE_BOSSES).toHaveLength(SKYFIRE_STAGES);
      const fights = SKYFIRE_BOSSES.map((_, i) => fought(i + 1));
      expect(new Set(fights.map((f) => f.name)).size).toBe(12);
      expect(fights[0]!.name).toBe("The Micro-Manager");
      expect(fights[11]!.name).toBe("The Fan");
      // Where each went and how much it fired is its own.
      expect(new Set(fights.map((f) => f.path)).size).toBe(12);
      expect(new Set(fights.map((f) => f.fired)).size).toBeGreaterThanOrEqual(11);
      for (const f of fights) expect(f.fired, f.name).toBeGreaterThan(200);
      // Some bring company: the Compactor throws canisters, the Red-Eye has an escort.
      expect(fights[2]!.others).toContain("canister");
      expect(fights[5]!.others).toContain("dart");
      // Round the twelve again, it is the first one again.
      expect(fought(13, 300).name).toBe("The Micro-Manager");
    });
    it("say what they are doing, for whoever draws them", () => {
      const s = skyfire.newGame(ARCADE, 1, 7);
      skyfire.step(s, []);
      Object.assign(s, { wave: 49, queue: [], foes: [], clearedAt: 1, tick: s.tick + 100 });
      const poses = new Set<string>();
      for (let t = 0; t < 2400; t++) {
        s.pilots[0]!.ghost = 5;
        skyfire.step(s, [still]);
        for (const e of s.events) if (e.kind === "boss-pose") poses.add(e.text!);
      }
      // The Final Audit: it stamps, and it purges.
      expect([...poses].sort()).toEqual(["charge", "laser", "slam", "stamp"]);
    });
    it("come back to where they started after a charge", () => {
      // The Bull and Fatberg come down the field and go back: neither ends up lower than it began, however long it goes on.
      for (const stage of [2, 7]) {
        const heights = fought(stage, 1500).path.split(",").map(Number).filter((_, i) => i % 2 === 1);
        const rest = Math.min(...heights.slice(8));
        expect(heights.filter((y) => y === rest).length, `stage ${stage}`).toBeGreaterThan(5);
        expect(Math.max(...heights)).toBeGreaterThan(rest + 1500);
        expect(Math.max(...heights)).toBeLessThan(7000);
      }
    });
  });

  describe("the last stage of the twelve", () => {
    /** The wave that comes on when a game is taken to `wave`: what is sent, and how much each takes. */
    const sent = (wave: number, seed = 9) => {
      const s = skyfire.newGame(ARCADE, 1, seed);
      skyfire.step(s, []);
      s.wave = wave - 1;
      s.queue = [];
      s.foes = [];
      s.clearedAt = 1;
      s.tick += 100;
      skyfire.step(s, []);
      return s;
    };
    it("is waves 56 to 60, and then every twelfth stage after", () => {
      expect(SKYFIRE_STAGES).toBe(12);
      // The same seed, a stage apart: the last stage sends more, and each of it takes far more.
      const before = sent(54);
      const last = sent(59);
      expect(last.queue.length).toBeGreaterThan(before.queue.length);
      const drone = (s: SkyfireState) => {
        s.queue = [{ at: s.tick, kind: "drone", x: 3000, vx: 0, vy: 20, a: 0, b: 0 }];
        for (let i = 0; i < 3 && !s.foes.some((f) => f.kind === "drone"); i++) skyfire.step(s, []);
        return s.foes.find((f) => f.kind === "drone")!.hp;
      };
      expect(drone(last)).toBeGreaterThan(drone(before) * 2);
      // Past it, the first stage again is as it would have been.
      expect(drone(sent(62))).toBeLessThan(drone(sent(59)));
    });
    it("throws in any of the hazards, and more than twice as often", () => {
      const kinds = new Set<string>();
      for (let seed = 1; seed <= 40; seed++) {
        const s = sent(57, seed);
        s.hazardAt = s.tick + 1;
        skyfire.step(s, []);
        expect(s.hazardAt - s.tick).toBeLessThanOrEqual(180);
        for (const e of s.events) if (e.kind === "hazard") kinds.add(e.text!);
      }
      expect([...kinds].sort()).toEqual(["canister", "commuter", "firewall", "skimmer"]);
    });
  });

  describe("a mode of somebody's own", () => {
    const custom = (tuning: unknown) => skyfire.normalize({ id: "house", name: "House mode", lives: 3, bombs: 3, bulletSpeed: 100, extends: true, tuning });
    /** What a wave brings under some rules, over a dozen seeds. */
    const coming = (rules: ReturnType<typeof custom>, wave: number) => {
      const kinds: string[] = [];
      for (let seed = 1; seed <= 12; seed++) {
        const s = skyfire.newGame(rules, 1, seed);
        skyfire.step(s, []);
        s.wave = wave - 1;
        s.queue = [];
        s.foes = [];
        s.clearedAt = 1;
        s.tick += 100;
        skyfire.step(s, []);
        kinds.push(...s.queue.map((q) => q.kind), ...s.foes.map((f) => f.kind));
      }
      return kinds;
    };

    it("leaves the game's own rules exactly as they were: no tuning, no field", () => {
      for (const preset of SKYFIRE_PRESETS) {
        expect("tuning" in skyfire.normalize(preset)).toBe(false);
        expect(skyfire.normalize({ ...preset, tuning: {} })).toEqual(preset);
        expect(skyfire.normalize({ ...preset, tuning: { nonsense: 4, foes: { dragon: { on: true } } } })).toEqual(preset);
      }
    });

    it("keeps every number whole and in range, and never passes for one of the game's own", () => {
      const rules = skyfire.normalize({ ...ARCADE, tuning: { toughness: 9999, ramp: -5, power: 2.6, bossEvery: 1, foes: { well: { from: 99, often: 1 }, drone: { on: false } } } });
      expect(rules.tuning).toEqual({ toughness: 400, ramp: 0, power: 3, bossEvery: 2, foes: { drone: { on: false }, well: { from: 30, often: 10 } } });
      expect(rules.name).toBe("Custom");
      expect(rules.id).toBe("custom");
      expect(skyfire.validate(rules)).toEqual([]);
      expect(skyfire.validate({ ...rules, tuning: { toughness: 9999 } })).not.toEqual([]);
      expect(custom({ power: 4 }).name).toBe("House mode");
    });

    it("brings only the foes that are switched on, from the wave it says", () => {
      const only = custom({ foes: Object.fromEntries(SKYFIRE_WAVE_FOES.map((kind) => [kind, { on: kind === "seeker" || kind === "well", from: 1 }])) });
      const kinds = new Set(coming(only, 1));
      expect([...kinds].sort()).toEqual(["seeker", "well"]);
      const late = custom({ foes: { seeker: { from: 20 }, weaver: { on: false }, splitter: { on: false }, well: { on: false } } });
      expect(coming(late, 12)).not.toContain("seeker");
      expect(coming(late, 12)).not.toContain("weaver");
    });

    it("brings more of what is asked for more often", () => {
      const share = (often: number) => {
        const kinds = coming(custom({ foes: { dart: { often } } }), 6);
        return kinds.filter((kind) => kind === "dart").length / kinds.length;
      };
      expect(share(500)).toBeGreaterThan(share(100));
      expect(share(100)).toBeGreaterThan(share(10));
    });

    it("makes waves bigger or smaller, foes tougher, and the guns fire more or less often", () => {
      expect(coming(custom({ waveSize: 300 }), 4).length).toBeGreaterThan(coming(custom({ waveSize: 100 }), 4).length);
      expect(coming(custom({ waveSize: 50 }), 4).length).toBeLessThan(coming(custom({ waveSize: 100 }), 4).length);
      const hp = (toughness: number) => {
        const s = skyfire.newGame(custom({ toughness, foes: { drone: { often: 100 } } }), 1, 3);
        for (let t = 0; t < 400 && !s.foes.length; t++) skyfire.step(s, []);
        return s.foes[0]!.max;
      };
      expect(hp(200)).toBe(hp(100) * 2);
      const shots = (fireRate: number) => {
        const s = quiet(1, custom({ fireRate }));
        s.pilots[0]!.ghost = 1e6;
        s.foes.push({ id: s.nextId++, kind: "gunship", x: 3000, y: 2000, vx: 0, vy: 0, r: 340, hp: 1e6, max: 1e6, t: 0, a: 1000, b: 0, cool: 1, worth: 0, wave: -1 });
        for (let t = 0; t < 600; t++) skyfire.step(s, [still]);
        return s.nextId;
      };
      expect(shots(250)).toBeGreaterThan(shots(100));
      expect(shots(100)).toBeGreaterThan(shots(50));
    });

    it("sends the boss when the mode says, or never", () => {
      const third = skyfire.newGame(custom({ bossEvery: 3 }), 1, 4);
      skyfire.step(third, []);
      third.wave = 2;
      third.queue = [];
      third.foes = [];
      third.clearedAt = 1;
      third.tick += 100;
      skyfire.step(third, []);
      expect(third.queue.map((q) => q.kind)).toEqual(["boss"]);
      expect(skyfire.view(third).stage).toBe("Wave 3 · Boss");
      expect(coming(custom({ bossEvery: 0 }), 5)).not.toContain("boss");
      expect(coming(custom({ bossEvery: 0 }), 10)).not.toContain("boss");
    });

    it("starts a ship with the guns it says, and gives the first extra ship when it says", () => {
      const s = skyfire.newGame(custom({ power: 4, firstExtend: 50 }), 1, 1);
      expect(s.pilots[0]!.power).toBe(4);
      expect(s.nextExtend).toBe(50_000);
    });
  });

  it("gets harder: later waves bring more, and faster", () => {
    const count = (wave: number) => {
      const s = skyfire.newGame(ARCADE, 1, 6);
      skyfire.step(s, []);
      s.wave = wave - 1;
      s.queue = [];
      s.foes = [];
      s.clearedAt = 1;
      s.tick += 100;
      skyfire.step(s, []);
      expect(s.wave).toBe(wave);
      return s.queue.length + s.foes.length;
    };
    expect(count(12)).toBeGreaterThan(count(2));
  });
});
