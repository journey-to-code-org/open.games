// Tower of Ryan's structures: walls and spikes on the road (in Classic too), gold mines, beacons,
// bait in Siege; and Wild's elites. Each is checked on a field held quiet, then whole games with
// them in are played by the computer player and played back.
import { describe, expect, it } from "vitest";
import { mulberry32 } from "@journey-to-code/rules";
import {
  BULWARK_CLASSIC_TOWERS,
  BULWARK_CREEPS,
  BULWARK_ELITE_FROM,
  BULWARK_METEOR_FALL,
  BULWARK_POWER,
  BULWARK_RANKS,
  BULWARK_HEX,
  BULWARK_MAPS,
  BULWARK_PRESETS,
  BULWARK_ROAD_KINDS,
  BULWARK_SIEGE_TOWERS,
  BULWARK_TOWERS,
  bulwark,
  hexNeighbours,
  recorder,
  replay,
  verifyScore,
  type BulwarkInput,
  type BulwarkRules,
  type BulwarkState,
  type CreepKind,
} from "../src/index.js";

const { cols: COLS, width: HEX_W, rowStep: ROW_STEP, left: LEFT, top: TOP } = BULWARK_HEX;
const preset = (id: string) => BULWARK_PRESETS.find((p) => p.id === id)!;
const CLASSIC = preset("standard");
const SIEGE = preset("siege");
const WILD = preset("wild");
let n = 0;
const cmd = (c: BulwarkInput["cmd"], col = 0, row = 0, kind: BulwarkInput["kind"] = "dart"): BulwarkInput => ({ n: ++n, cmd: c, col, row, kind });
const at = (cell: number): [number, number] => [cell % COLS, Math.floor(cell / COLS)];
const mid = (cell: number): [number, number] => [LEFT + HEX_W * (cell % COLS) + (Math.floor(cell / COLS) & 1 ? HEX_W / 2 : 0), TOP + ROW_STEP * Math.floor(cell / COLS)];
const isRoad = (s: BulwarkState, cell: number) => s.road.includes(cell) || s.laid.includes(cell);
const ground = (s: BulwarkState, cell: number) => cell >= 0 && !isRoad(s, cell) && !s.towers.some((t) => t.row * COLS + t.col === cell);
const nope = (s: BulwarkState) => s.events.find((e) => e.kind === "nope")?.text;
const built = (s: BulwarkState, cell: number) => s.towers.find((t) => t.row * COLS + t.col === cell);

function quiet(rules: BulwarkRules, seed = 1) {
  const s = bulwark.newGame(bulwark.normalize(rules), 1, seed) as BulwarkState;
  bulwark.step(s, []);
  s.next!.at = 1e9;
  s.next!.weather = null;
  s.bank = 100_000;
  s.hero = null;
  return s;
}
function walker(s: BulwarkState, kind: CreepKind, cell: number, hp = 1e7) {
  const [x, y] = mid(cell);
  const c = { id: s.nextId++, kind, d: 0, hp, max: hp, slow: 0, slowTo: 10, bounty: 5, x, y, door: 0, fx: x, fy: y, to: cell, part: HEX_W, hold: 0, smash: BULWARK_CREEPS[kind].smash };
  s.creeps.push(c);
  return c as BulwarkState["creeps"][number];
}
const beside = (s: BulwarkState, road: number) => hexNeighbours(road).find((c) => ground(s, c))!;
const run = (s: BulwarkState, ticks: number, until?: () => boolean) => {
  for (let t = 0; t < ticks && !until?.(); t++) bulwark.step(s, []);
};
/** A road hex a wall may close, with another way round it (on a field with more than one road). */
function closable(s: BulwarkState): number | undefined {
  for (const cell of s.road) {
    if (cell === s.exit || s.entries.includes(cell)) continue;
    bulwark.step(s, [cmd("build", ...at(cell), "wall")]);
    if (built(s, cell)) {
      bulwark.step(s, [cmd("sell", ...at(cell))]);
      return cell;
    }
  }
  return undefined;
}

describe("Tower of Ryan: what there is to build", () => {
  it("shops spikes, mines and beacons in Classic, bait locked and no walls; everything in Siege; only the towers in Original", () => {
    const shop = (r: BulwarkRules) => bulwark.view(quiet(r)).build!.shop;
    expect(shop(CLASSIC).filter((i) => !i.locked).map((i) => i.key)).toEqual(BULWARK_CLASSIC_TOWERS);
    expect(shop(CLASSIC).find((i) => i.key === "bait")!.locked).toBeTruthy();
    expect(shop(CLASSIC).some((i) => i.key === "wall")).toBe(false);
    expect(shop(SIEGE).filter((i) => !i.locked).map((i) => i.key)).toEqual(BULWARK_SIEGE_TOWERS);
    expect(shop(preset("original")).map((i) => i.key)).toEqual(BULWARK_TOWERS);
    for (const i of shop(SIEGE)) expect(Boolean(i.road)).toBe(BULWARK_ROAD_KINDS.includes(i.key as never));
    // Every hint says where it goes.
    for (const i of shop(SIEGE).filter((i) => !BULWARK_TOWERS.includes(i.key as never))) expect(i.hint).toMatch(/road|Build it/);
  });

  it("lets only spikes on Classic's road", () => {
    const s = quiet(CLASSIC, 3);
    const road = s.paths[0]![5]!;
    bulwark.step(s, [cmd("build", ...at(road), "dart")]);
    expect(nope(s)).toBe("Only spikes go on the road");
    bulwark.step(s, [cmd("build", ...at(beside(s, road)), "trap")]);
    expect(nope(s)).toBe("Spikes go on the road");
    bulwark.step(s, [cmd("build", ...at(road), "trap")]);
    expect(built(s, road)?.kind).toBe("trap");
  });

  it("sells no walls in Classic, whose waves never smash or dig, and leaves Classic's ways alone", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = quiet(CLASSIC, seed);
      bulwark.step(s, [cmd("build", ...at(beside(s, s.paths[0]![4]!)), "dart")]);
      bulwark.step(s, [cmd("build", ...at(s.paths[0]![6]!), "trap")]);
      expect(s.ways).toBe(0);
      const cell = s.road.find((c) => c !== s.exit && !s.entries.includes(c) && !built(s, c))!;
      bulwark.step(s, [cmd("build", ...at(cell), "wall")]);
      expect(nope(s)).toBe("Only in Siege and Wild, where the waves smash and dig");
      expect(built(s, cell)).toBeUndefined();
      expect(s.ways).toBe(0);
    }
  });

  it("walls send Siege's walkers the long way round, and never close the last way", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = quiet(SIEGE, seed);
      const cell = closable(s);
      if (cell === undefined) continue;
      bulwark.step(s, [cmd("build", ...at(cell), "wall")]);
      expect(built(s, cell)?.kind).toBe("wall");
      const entry = s.entries.find((e) => e !== cell)!;
      const c = walker(s, "grunt", entry);
      const stepped: number[] = [];
      run(s, 4000, () => !s.creeps.includes(c) || (stepped.push(c.to), false));
      expect(stepped).not.toContain(cell);
      return;
    }
    throw new Error("no Siege field with a road a wall can close");
  });
});

describe("Tower of Ryan: spikes, mines, beacons and bait", () => {
  it("spikes are walked over, not round, and stab every walker on them but not flyers", () => {
    const s = quiet(SIEGE, 2);
    const p = s.paths[0]!;
    const spot = p[6]!;
    bulwark.step(s, [cmd("build", ...at(spot), "trap")]);
    expect(built(s, spot)?.kind).toBe("trap");
    const a = walker(s, "runner", p[5]!, 5000);
    const b = walker(s, "swarm", p[5]!, 5000);
    const f = walker(s, "flyer", p[5]!, 5000);
    const trodden: number[] = [];
    run(s, 1200, () => (trodden.push(a.to), false));
    expect(trodden).toContain(spot);
    expect(a.hp).toBeLessThan(5000);
    expect(b.hp).toBeLessThan(5000);
    expect(f.hp).toBe(5000);
  });

  it("a gold mine pays whoever built it at the end of every wave, more each level", () => {
    const s = quiet(CLASSIC);
    const spot = beside(s, s.paths[0]![8]!);
    bulwark.step(s, [cmd("build", ...at(spot), "mine")]);
    expect(built(s, spot)?.kind).toBe("mine");
    // A wave seen off: the mine's gold comes with it, as a "mined" event over the mine.
    const mined: number[] = [];
    s.wave = 3;
    s.next!.at = s.tick + 1;
    const before = s.bank;
    run(s, 2, () => s.events.some((e) => e.kind === "mined"));
    for (const e of s.events) if (e.kind === "mined") mined.push(e.amount!);
    expect(s.bank - before).toBeGreaterThanOrEqual(12);
    expect(mined.length).toBeGreaterThan(0);
    expect(mined).toEqual([12]);
  });

  it("takes back the last thing built for all it cost, until it's hit something or a wave has started", () => {
    const s = quiet(CLASSIC);
    const spot = beside(s, s.paths[0]![8]!);
    const before = s.bank;
    bulwark.step(s, [cmd("build", ...at(spot), "dart")]);
    expect(s.bank).toBeLessThan(before);
    expect(bulwark.view(s).build!.undo![0]).toMatchObject({ col: at(spot)[0], row: at(spot)[1] });
    bulwark.step(s, [cmd("undo")]);
    expect(built(s, spot)).toBeUndefined();
    expect(s.bank).toBe(before);
    // Only once: there's nothing more to take back.
    expect(bulwark.view(s).build!.undo![0]).toBeNull();
    // A tower that has hit something is the shop's to buy back, at the sell price.
    bulwark.step(s, [cmd("build", ...at(spot), "dart")]);
    walker(s, "grunt", s.paths[0]![8]!);
    run(s, 60, () => !!built(s, spot)?.used);
    expect(bulwark.view(s).build!.undo![0]).toBeNull();
    // Nor after the next wave has started.
    const other = beside(s, s.paths[0]![4]!);
    s.creeps = [];
    bulwark.step(s, [cmd("build", ...at(other), "dart")]);
    s.next!.at = s.tick + 1;
    run(s, 3, () => s.wave > 0 && s.wave !== (s.lastBuilt?.[0]?.wave ?? -1));
    expect(bulwark.view(s).build!.undo![0]).toBeNull();
  });

  it("a beacon makes the towers beside it hurt more", () => {
    const hurtBy = (withBeacon: boolean) => {
      const s = quiet(SIEGE, 4);
      const p = s.paths[0]!;
      const spot = beside(s, p[7]!);
      bulwark.step(s, [cmd("build", ...at(spot), "dart")]);
      if (withBeacon) {
        const next = hexNeighbours(spot).find((c) => ground(s, c))!;
        bulwark.step(s, [cmd("build", ...at(next), "beacon")]);
        expect(built(s, next)?.kind).toBe("beacon");
      }
      const c = walker(s, "brute", p[7]!, 1e7);
      c.smash = 0;
      c.hold = 1e9;
      run(s, 300);
      return 1e7 - c.hp;
    };
    const plain = hurtBy(false);
    const lit = hurtBy(true);
    expect(plain).toBeGreaterThan(0);
    expect(lit).toBeGreaterThan(plain);
  });

  it("bait draws Siege's brutes off to smash it", () => {
    const s = quiet(SIEGE, 5);
    const p = s.paths[0]!;
    const spot = beside(s, p[8]!);
    bulwark.step(s, [cmd("build", ...at(spot), "bait")]);
    expect(built(s, spot)?.kind).toBe("bait");
    const hp = built(s, spot)!.hp;
    walker(s, "brute", p[5]!);
    run(s, 2000, () => (built(s, spot)?.hp ?? 0) < hp);
    expect((built(s, spot)?.hp ?? 0) < hp).toBe(true);
  });
});

describe("Tower of Ryan: Wild's elites", () => {
  it("come only in Wild, from their wave, worth twice the gold, named on the field", () => {
    const tally = (rules: BulwarkRules) => {
      const s = quiet(rules, 7);
      s.wave = BULWARK_ELITE_FROM + 20;
      let elites = 0;
      for (let i = 0; i < 200; i++) {
        s.creeps = [];
        s.queue = [{ at: s.tick + 1, kind: "grunt" }] as never;
        bulwark.step(s, []);
        bulwark.step(s, []);
        const c = s.creeps[0];
        if (c?.elite) {
          elites++;
          const thing = bulwark.view(s).things.find((t) => t.id === c.id)!;
          expect(thing.label).toBeTruthy();
          expect(thing.mark).toBe("elite");
        }
      }
      return elites;
    };
    expect(tally(SIEGE)).toBe(0);
    const w = tally(WILD);
    expect(w).toBeGreaterThan(20);
    expect(w).toBeLessThan(120);
  });

  it("a shielded elite shrugs off its first hits", () => {
    const s = quiet(WILD, 8);
    const p = s.paths[0]!;
    bulwark.step(s, [cmd("build", ...at(beside(s, p[7]!)), "dart")]);
    const c = walker(s, "grunt", p[7]!, 1e6);
    c.elite = "shielded";
    c.shield = 4;
    c.hold = 1e9;
    run(s, 400, () => c.hp < 1e6);
    expect(c.shield).toBe(0);
  });
});

const power = (p: "meteor" | "freeze", cell = 0): BulwarkInput => ({ ...cmd("power", ...at(cell)), power: p });

describe("Tower of Ryan: the ballista, named fields, a wild boss at the gate", () => {
  it("a ballista hits a flyer three times as hard as anything on foot", () => {
    const bolt = (kind: "grunt" | "flyer") => {
      const s = quiet(CLASSIC, 15);
      const p = s.paths[0]!;
      const spot = beside(s, p[7]!);
      bulwark.step(s, [cmd("build", ...at(spot), "ballista")]);
      expect(built(s, spot)?.kind).toBe("ballista");
      const c = walker(s, kind, p[7]!, 1e6);
      c.hold = 1e9;
      run(s, 120, () => s.events.some((e) => e.kind === "bolt"));
      return 1e6 - c.hp;
    };
    expect(bolt("grunt")).toBe(16);
    expect(bolt("flyer")).toBe(48);
  });

  it("lays a named field the same whatever the seed, and keeps none in a daily run", () => {
    const a = bulwark.newGame(bulwark.normalize({ ...WILD, map: "valley" }), 1, 1) as BulwarkState;
    const b = bulwark.newGame(bulwark.normalize({ ...WILD, map: "valley" }), 1, 999) as BulwarkState;
    expect(a.road).toEqual(b.road);
    expect(a.entries).toEqual(b.entries);
    const c = bulwark.newGame(bulwark.normalize({ ...WILD, map: "caves" }), 1, 1) as BulwarkState;
    expect(c.entries).toHaveLength(3);
    expect(c.road).not.toEqual(a.road);
    expect(bulwark.normalize({ ...WILD, map: "nowhere" }).map).toBeUndefined();
    expect(bulwark.normalize({ ...WILD, map: "valley", day: "2026-12-06" }).map).toBeUndefined();
    expect(Object.keys(BULWARK_MAPS)).toHaveLength(4);
  });

  it("a boss through the gate in Wild costs lives by the fight left in it (two at least)", () => {
    const lose = (hp: number, rules: BulwarkRules) => {
      const s = quiet(rules, 16);
      s.lives = 20;
      const b = walker(s, "boss", s.exit, 1000);
      b.hp = hp;
      run(s, 400, () => s.lives < 20);
      return 20 - s.lives;
    };
    expect(lose(1000, WILD)).toBe(10);
    expect(lose(500, WILD)).toBe(5);
    expect(lose(50, WILD)).toBe(2);
    expect(lose(50, SIEGE)).toBe(10);
  });
});

describe("Tower of Ryan: powers", () => {
  it("a meteor lands where it was called, a moment later, on everything near, and then has to wait", () => {
    const s = quiet(CLASSIC, 3);
    s.wave = 5;
    const p = s.paths[0]!;
    const near = walker(s, "grunt", p[6]!, 1e6);
    const far = walker(s, "grunt", p[14]!, 1e6);
    for (const c of [near, far]) c.hold = 1e9;
    const gold = s.bank;
    bulwark.step(s, [power("meteor", p[6]!)]);
    expect(s.bank).toBe(gold - BULWARK_POWER.meteor.cost(5));
    expect(bulwark.view(s).things.some((t) => t.kind === "fx:meteor")).toBe(true);
    run(s, BULWARK_METEOR_FALL - 2);
    expect(near.hp).toBe(1e6);
    run(s, 3);
    expect(near.hp).toBeLessThan(1e6);
    expect(far.hp).toBe(1e6);
    expect(bulwark.view(s).build!.powers!.find((x) => x.key === "meteor")!.wait[0]).toBeGreaterThan(0);
    bulwark.step(s, [power("meteor", p[6]!)]);
    expect(nope(s)).toMatch(/Meteor in \d+s/);
  });

  it("a blizzard slows everything on the field, bosses less", () => {
    const s = quiet(SIEGE, 3);
    const p = s.paths[0]!;
    const g = walker(s, "grunt", p[3]!);
    const b = walker(s, "boss", p[9]!);
    bulwark.step(s, [power("freeze")]);
    expect(g.slow).toBeGreaterThan(200);
    expect(g.slowTo).toBe(3);
    expect(b.slowTo).toBe(6);
  });

  it("is not in the Original, and asks which power when none is said", () => {
    const s = quiet(CLASSIC);
    bulwark.step(s, [cmd("power")]);
    expect(nope(s)).toBe("Which power?");
    const o = bulwark.newGame(bulwark.normalize(preset("original")), 1, 1);
    expect(bulwark.view(o).build?.powers).toBeUndefined();
  });
});

describe("Tower of Ryan: Wild's stripes, wild bosses and contracts", () => {
  it("towers earn stripes for what they bring down, and hit harder for them", () => {
    const s = quiet(WILD, 9);
    const p = s.paths[0]!;
    const spot = beside(s, p[7]!);
    bulwark.step(s, [cmd("build", ...at(spot), "dart")]);
    const tower = built(s, spot)!;
    let promoted = 0;
    for (let i = 0; i < BULWARK_RANKS[0]! && built(s, spot); i++) {
      const c = walker(s, "grunt", p[7]!, 1);
      c.hold = 1e9;
      run(s, 120, () => ((promoted += s.events.filter((e) => e.kind === "promoted").length), !s.creeps.includes(c)));
    }
    expect(tower.kills).toBe(BULWARK_RANKS[0]);
    expect(promoted).toBe(1);
    expect(bulwark.view(s).build!.built.find((b) => b.id === tower.id)!.rank).toBe(1);
    // Classic keeps no count.
    const c = quiet(CLASSIC, 9);
    const spot2 = beside(c, c.paths[0]![7]!);
    bulwark.step(c, [cmd("build", ...at(spot2), "dart")]);
    const w = walker(c, "grunt", c.paths[0]![7]!, 1);
    w.hold = 1e9;
    run(c, 120, () => !c.creeps.includes(w));
    expect(built(c, spot2)!.kills).toBeUndefined();
  });

  it("a boss at half strength goes wild and calls runners, once", () => {
    const s = quiet(WILD, 10);
    const b = walker(s, "boss", s.paths[0]![6]!, 1000);
    b.hold = 1e9;
    b.hp = 600;
    bulwark.step(s, [power("meteor", s.paths[0]![6]!)]);
    run(s, BULWARK_METEOR_FALL + 2);
    expect(b.enraged).toBe(true);
    expect(b.pace).toBe(150);
    expect(s.queue.filter((q) => q.kind === "runner").length).toBe(5);
  });

  it("a contract pays if the wave holds to it, and breaks when it can't", () => {
    const s = quiet(WILD, 11);
    s.wave = 4;
    s.contract = { kind: "frugal", reward: 70, broken: false, until: s.tick + 1e6 };
    const gold = s.bank;
    s.creeps = [];
    s.queue = [];
    s.next!.at = s.tick + 1;
    bulwark.step(s, []);
    expect(s.bank - gold).toBeGreaterThanOrEqual(70);
    s.contract = { kind: "frugal", reward: 70, broken: false, until: s.tick + 1e6 };
    bulwark.step(s, [cmd("build", ...at(beside(s, s.paths[0]![5]!)), "dart")]);
    expect(s.contract.broken).toBe(true);
    expect(bulwark.view(s).build!.contract!.broken).toBe(true);
    s.contract = { kind: "flawless", reward: 70, broken: false, until: s.tick + 1e6 };
    const runner = walker(s, "runner", s.exit, 5);
    void runner;
    run(s, 200, () => s.contract!.broken);
    expect(s.contract.broken).toBe(true);
  });

  it("a perfect streak pays more each wave held with nothing through, and ends when something gets through", () => {
    const s = quiet(WILD, 14);
    s.wave = 3;
    // A wave seen off: the field cleared, and the next one called in.
    const wave = () => {
      for (let i = 0; i < 400 && !s.next; i++) {
        s.creeps = [];
        s.queue = [];
        bulwark.step(s, []);
      }
      s.next!.at = s.tick + 1;
      bulwark.step(s, []);
    };
    wave();
    expect(s.streak).toBe(1);
    wave();
    expect(s.streak).toBe(2);
    expect(bulwark.view(s).build!.streak).toBe(2);
    // Something through: the streak is gone, and the next wave pays no streak.
    s.streak = 4;
    walker(s, "runner", s.exit, 5);
    run(s, 200, () => s.events.some((e) => e.kind === "streak-lost"));
    expect(s.streak).toBe(0);
    wave();
    expect(s.streak ?? 0).toBe(0);
    // Not in Classic.
    const c = quiet(CLASSIC, 14);
    c.wave = 3;
    c.next!.at = c.tick + 1;
    bulwark.step(c, []);
    expect(c.streak).toBeUndefined();
  });

  it("splitlings don't inherit their splitter's gift", () => {
    const s = quiet(WILD, 12);
    const c = walker(s, "splitter", s.paths[0]![5]!, 1);
    c.elite = "shielded";
    c.shield = 0;
    c.hp = 0;
    bulwark.step(s, []);
    const kids = s.creeps.filter((x) => x.kind === "splitling");
    expect(kids.length).toBe(2);
    expect(kids.every((k) => !k.elite && !k.shield)).toBe(true);
  });
});

describe("Tower of Ryan: what the screens are told to picture", () => {
  it("says what each sniper shot and meteor took off, and what the next wave brings by kind", () => {
    const s = quiet(CLASSIC, 13);
    s.wave = 6;
    const p = s.paths[0]!;
    bulwark.step(s, [cmd("build", ...at(beside(s, p[7]!)), "sniper")]);
    const c = walker(s, "grunt", p[7]!, 1e6);
    c.hold = 1e9;
    const shots: number[] = [];
    run(s, 400, () => (s.events.forEach((e) => e.kind === "snipe" && shots.push(e.hurt!)), shots.length >= 2));
    expect(shots.length).toBeGreaterThanOrEqual(2);
    expect(shots.every((n) => n > 0)).toBe(true);
    expect(1e6 - c.hp).toBe(shots.reduce((a, b) => a + b, 0));
    // Something big standing still where the meteor falls.
    const still = walker(s, "grunt", p[4]!, 1e6);
    still.pace = 0;
    bulwark.step(s, [power("meteor", p[4]!)]);
    let landed = 0;
    run(s, BULWARK_METEOR_FALL + 3, () => (s.events.forEach((e) => e.kind === "meteor-hit" && (landed = e.hurt!)), landed > 0));
    expect(landed).toBeGreaterThan(0);
    const next = bulwark.view(s).build!.next!;
    const sum = next.coming!.reduce((a, k) => a + k.count, 0);
    expect(sum).toBe(s.next!.spawns.length);
    expect(next.coming![0]!.tone).toBeTruthy();
  });
});

describe("Tower of Ryan: whole games with all of it, played again", () => {
  for (const id of ["standard", "siege", "wild"]) {
    it(`plays ${id}, the computer building the lot, the same from its commands alone`, () => {
      const rules = preset(id);
      const state = bulwark.newGame(rules, 1, 41) as BulwarkState;
      const rand = mulberry32(41);
      const rec = recorder(bulwark, 1);
      for (let t = 0; t < bulwark.rate * 60 * 7 && !bulwark.summary(state).over; t++) bulwark.step(state, rec.tick([bulwark.bot(state, 0, { skill: 0.8, sloppy: 0 }, rand)]));
      const kinds = new Set(state.towers.map((t) => t.kind));
      expect(kinds.has("trap") || kinds.has("mine")).toBe(true);
      expect(replay(bulwark, rules, 1, 41, rec.log)).toEqual(state);
      expect(verifyScore(bulwark, rules, 1, 41, rec.log, bulwark.summary(state).score)).toBe(true);
      // Nothing walked through a wall, and nothing stood on anything but road.
      for (const c of state.creeps) if (c.kind !== "flyer" && c.to >= 0) expect(isRoad(state, c.to)).toBe(true);
    });
  }
});
