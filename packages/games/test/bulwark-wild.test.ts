// Tower of Ryan's Wild mode, ascension, the daily run, and the ways of playing together (shared
// roads, rivals, the traitor). Each new thing is checked on a field held quiet, then whole games are
// played by the computer player and played back, and Classic and Siege are checked to have none of it.
import { describe, expect, it } from "vitest";
import { mulberry32 } from "@journey-to-code/rules";
import {
  BULWARK_ASCENSION,
  BULWARK_ASCENSION_CLEAR,
  BULWARK_CREEPS,
  BULWARK_HEX,
  BULWARK_MUTATORS,
  BULWARK_PRESETS,
  BULWARK_TOWERS,
  BULWARK_WILD_TOWERS,
  NEMESIS_NAMES,
  RYAN_GRUMBLES,
  bulwark,
  bulwarkDaily,
  bulwarkDailySeed,
  hexAt,
  hexDistance,
  hexNeighbours,
  recorder,
  replay,
  verifyScore,
  type BulwarkInput,
  type BulwarkRules,
  type BulwarkState,
  type CreepKind,
  type TowerKind,
} from "../src/index.js";

const { cols: COLS, rows: ROWS, width: HEX_W, rowStep: ROW_STEP, left: LEFT, top: TOP } = BULWARK_HEX;
const preset = (id: string) => BULWARK_PRESETS.find((p) => p.id === id)!;
const WILD = preset("wild");
const SIEGE = preset("siege");
let n = 0;
const cmd = (c: BulwarkInput["cmd"], col = 0, row = 0, kind: BulwarkInput["kind"] = "dart"): BulwarkInput => ({ n: ++n, cmd: c, col, row, kind });
const at = (cell: number): [number, number] => [cell % COLS, Math.floor(cell / COLS)];
const mid = (cell: number): [number, number] => [LEFT + HEX_W * (cell % COLS) + (Math.floor(cell / COLS) & 1 ? HEX_W / 2 : 0), TOP + ROW_STEP * Math.floor(cell / COLS)];
const isRoad = (s: BulwarkState, cell: number) => s.road.includes(cell) || s.laid.includes(cell);
const ground = (s: BulwarkState, cell: number) => cell >= 0 && !isRoad(s, cell) && !s.towers.some((t) => t.row * COLS + t.col === cell);
const nope = (s: BulwarkState) => s.events.find((e) => e.kind === "nope")?.text;
const ev = (s: BulwarkState, kind: string) => s.events.filter((e) => e.kind === kind);
const seatInputs = (seats: number, seat: number, input: BulwarkInput) => Array.from({ length: seats }, (_, i) => (i === seat ? input : null));

/** A game with the waves held off and Ryan out of the way (unless wanted), so a test has the field to itself. */
function quiet(seed = 1, rules: BulwarkRules = WILD, seats = 1, keepRyan = false) {
  const s = bulwark.newGame(bulwark.normalize(rules), seats, seed) as BulwarkState;
  bulwark.step(s, []);
  s.next!.at = 1e9;
  s.next!.weather = null;
  s.bank = 100_000;
  s.banks = s.banks.map(() => 100_000);
  if (!keepRyan) s.hero = null;
  return s;
}
/** A walker put down in the middle of road hex `cell`, as the game's walkers are. */
function walker(s: BulwarkState, kind: CreepKind, cell: number, hp = 1e7) {
  const [x, y] = mid(cell);
  const c = { id: s.nextId++, kind, d: 0, hp, max: hp, slow: 0, slowTo: 10, bounty: 5, x, y, door: 0, fx: x, fy: y, to: cell, part: HEX_W, hold: 0, smash: BULWARK_CREEPS[kind].smash };
  s.creeps.push(c);
  return c as BulwarkState["creeps"][number];
}
/** A hex of bare ground beside road hex `road`. */
const beside = (s: BulwarkState, road: number) => hexNeighbours(road).find((c) => ground(s, c))!;
const run = (s: BulwarkState, ticks: number, until?: () => boolean) => {
  for (let t = 0; t < ticks && !until?.(); t++) bulwark.step(s, []);
};

describe("Tower of Ryan: Wild, its rules and presets", () => {
  it("is a mode with presets of its own, and leaves every older preset as it was", () => {
    expect(WILD.mode).toBe("wild");
    for (const id of ["wild", "lanes", "rivals", "traitor"]) expect(bulwark.validate(preset(id))).toEqual([]);
    for (const p of BULWARK_PRESETS.filter((p) => !["wild", "lanes", "rivals", "traitor"].includes(p.id))) {
      expect(p.ascension).toBe(0);
      expect(p.crew).toBe("together");
    }
    // Rules saved before any of this: no ascension, together, no day.
    const old = bulwark.normalize({ id: "grim", name: "Grim", lives: 10, gold: 200, toughness: 125, interest: true, mode: "siege" });
    expect([old.ascension, old.crew, old.day]).toEqual([0, "together", undefined]);
    expect(bulwark.normalize({ ascension: 99, crew: "pirates", day: "tomorrow" })).toMatchObject({ ascension: BULWARK_ASCENSION.length - 1, crew: "together" });
    expect(bulwark.normalize({ day: "tomorrow" }).day).toBeUndefined();
    expect(bulwark.validate({ ...WILD, ascension: 11 }).length).toBe(1);
    expect(bulwark.describe(WILD).join(" ")).toMatch(/Ryan/);
  });

  it("shops Ryan only in Wild, and shows bait locked outside Siege and Wild", () => {
    const w = quiet(1, WILD, 1, true);
    expect(bulwark.view(w).build!.shop.map((i) => i.key)).toEqual([...BULWARK_WILD_TOWERS, "ryan"]);
    const s = quiet(1, SIEGE);
    expect(bulwark.view(s).build!.shop.map((i) => i.key)).toEqual(BULWARK_WILD_TOWERS);
    expect(bulwark.view(s).build!.shop.some((i) => i.locked)).toBe(false);
    const spot = beside(s, s.paths[0]![6]!);
    bulwark.step(s, [cmd("hero", ...at(spot))]);
    expect(nope(s)).toBe("Ryan isn't here");
    expect(s.hero).toBeNull();
    const c = quiet(1, preset("standard"));
    const bait = bulwark.view(c).build!.shop.find((i) => i.key === "bait")!;
    expect(bait.locked).toMatch(/Siege and Wild/);
    bulwark.step(c, [cmd("build", ...at(beside(c, c.paths[0]![6]!)), "bait")]);
    expect(nope(c)).toBe(bait.locked);
  });
});

describe("Tower of Ryan: Wild's creeps", () => {
  it("saboteurs dig in where towers reach, can't be touched underground, and come up past them, never on a tower", () => {
    const s = quiet(3);
    const p = s.paths[0]!;
    bulwark.step(s, [cmd("build", ...at(beside(s, p[9]!)), "dart")]);
    const c = walker(s, "saboteur", p[2]!, 500);
    let dug = false;
    let surfaced = false;
    for (let t = 0; t < 3000 && s.creeps.includes(c) && !surfaced; t++) {
      bulwark.step(s, []);
      if (ev(s, "burrow").length) dug = true;
      if (c.under) {
        expect(c.hp).toBe(500);
        expect(bulwark.view(s).things.find((th) => th.id === c.id)).toMatchObject({ ghost: true, mark: "under" });
      }
      if (ev(s, "surface").length) {
        surfaced = true;
        expect(s.towers.some((tw) => tw.row * COLS + tw.col === c.to)).toBe(false);
      }
    }
    expect(dug).toBe(true);
    expect(surfaced).toBe(true);
  });

  it("healers patch up what is near them, a twentieth at a time", () => {
    const s = quiet(2);
    const cell = s.paths[0]![4]!;
    const g = walker(s, "brute", cell, 1000);
    g.hp = 500;
    walker(s, "healer", cell, 1000);
    bulwark.step(s, []);
    expect(ev(s, "heal").length).toBe(1);
    expect(g.hp).toBe(550);
    // Once a second.
    bulwark.step(s, []);
    expect(g.hp).toBe(550);
  });

  it("gremlins go for the richest tower, steal from beside it, then run; killing one gets the gold back", () => {
    const s = quiet(4);
    const p = s.paths[0]!;
    const poor = beside(s, p[3]!);
    bulwark.step(s, [cmd("build", ...at(poor), "frost")]);
    const rich = beside(s, p[10]!);
    bulwark.step(s, [cmd("build", ...at(rich), "frost")]);
    bulwark.step(s, [cmd("upgrade", ...at(rich))]);
    s.bank = 1000;
    // A sniper to catch it with later (worth less than the upgraded frost).
    bulwark.step(s, [cmd("build", ...at(beside(s, p[6]!)), "sniper")]);
    s.bank = 1000;
    const g = walker(s, "gremlin", p[1]!);
    const steals: { x: number; y: number }[] = [];
    run(s, 6000, () => {
      steals.push(...ev(s, "steal"));
      return (g.stolen ?? 0) >= 99;
    });
    expect(steals.length).toBe(5);
    for (const e of steals) expect([e.x, e.y]).toEqual(mid(rich));
    expect(g.pouch).toBe(20);
    expect(s.bank).toBe(980);
    // Caught on the way out: the gold comes back with the bounty.
    g.hp = 1;
    const before = s.bank;
    let back = 0;
    run(s, 2000, () => {
      back += ev(s, "pouch").reduce((sum, e) => sum + e.amount!, 0);
      return !s.creeps.includes(g);
    });
    expect(back).toBe(20);
    expect(s.bank - before).toBe(20 + g.bounty);
  });

  it("splitters burst into two splitlings, each with 35% of what it could take", () => {
    const s = quiet(5);
    const p = s.paths[0]!;
    bulwark.step(s, [cmd("build", ...at(beside(s, p[5]!)), "sniper")]);
    const c = walker(s, "splitter", p[4]!, 200);
    c.hp = 1;
    run(s, 300, () => ev(s, "splitter").length > 0);
    const kids = s.creeps.filter((k) => k.kind === "splitling");
    expect(kids.length).toBe(2);
    for (const k of kids) expect([k.hp, k.max]).toEqual([70, 70]);
  });

  it("brings the creep that got through back next wave, by name, tougher and with another hat each time, until it is killed", () => {
    const s = quiet(6);
    const last = s.paths[0]!.at(-2)!;
    walker(s, "grunt", last, 40);
    run(s, 200, () => ev(s, "leak").length > 0);
    expect(s.nemesis).toMatchObject({ kind: "grunt", rank: 1 });
    expect(NEMESIS_NAMES).toContain(s.nemesis!.name);
    const name = s.nemesis!.name;
    // The next wave is worked out with it at the front.
    s.next = null;
    s.queue = [];
    bulwark.step(s, []);
    expect(s.next!.spawns[0]).toMatchObject({ kind: "grunt", nemesis: true });
    expect(bulwark.view(s).build!.next!.preview.startsWith(`${name} is back`)).toBe(true);
    s.next!.at = s.tick + 1;
    run(s, 3, () => s.creeps.some((c) => c.name));
    const nem = s.creeps.find((c) => c.name)!;
    expect([nem.name, nem.rank]).toEqual([name, 1]);
    const thing = bulwark.view(s).things.find((t) => t.id === nem.id)!;
    expect([thing.label, thing.mark]).toEqual([name, "nemesis"]);
    expect(bulwark.view(s).boss?.name).toBe(name);
    // Through again: one more hat.
    s.creeps = [walker(s, "grunt", last, 40)];
    Object.assign(s.creeps[0]!, { name, rank: 1 });
    run(s, 200, () => ev(s, "leak").length > 0);
    expect(s.nemesis).toEqual({ kind: "grunt", name, rank: 2 });
    // Killed: gone for good.
    s.queue = [];
    s.creeps = [];
    const k = walker(s, "grunt", s.paths[0]![3]!, 1);
    Object.assign(k, { name, rank: 2 });
    bulwark.step(s, [cmd("build", ...at(beside(s, s.paths[0]![4]!)), "sniper")]);
    run(s, 300, () => ev(s, "nemesis-down").length > 0);
    expect(s.nemesis).toBeNull();
  });
});

describe("Tower of Ryan: bait, walls and combos", () => {
  it("bait lures a smasher in reach to stand beside it and knock it down, then it goes on", () => {
    const s = quiet(7);
    const p = s.paths[0]!;
    const spot = beside(s, p[8]!);
    bulwark.step(s, [cmd("build", ...at(spot), "bait")]);
    const bait = s.towers[0]!;
    const b = walker(s, "brute", p[3]!);
    let stood = false;
    run(s, 20_000, () => {
      if (s.towers.includes(bait) && bait.hp < bait.maxHp && hexDistance(hexAt(b.x, b.y), spot) <= 1) stood = true;
      return !s.towers.includes(bait);
    });
    expect(stood).toBe(true);
    expect(s.towers.includes(bait)).toBe(false);
    run(s, 20_000, () => !s.creeps.includes(b));
    expect(s.creeps.includes(b)).toBe(false);
  });

  it("walls are cheap, never shoot, and can't close a way in", () => {
    const s = quiet(8);
    const wall = bulwark.view(s).build!.shop.find((i) => i.key === "wall")!;
    expect(wall.cost).toBe(15);
    const p = s.paths[0]!;
    bulwark.step(s, [cmd("build", ...at(p[6]!), "wall")]);
    walker(s, "grunt", p[4]!);
    for (let t = 0; t < 300; t++) {
      bulwark.step(s, []);
      expect(ev(s, "shot").length).toBe(0);
    }
    // Every way in still reaches the gate, however many walls.
    let refused = 0;
    for (const cell of [...s.road]) {
      bulwark.step(s, [cmd("build", ...at(cell), "wall")]);
      if (nope(s) === "That would close the way") refused++;
    }
    expect(refused).toBeGreaterThan(0);
  });

  it("works towers beside each other together: Shatter, Spotter and Pack", () => {
    const s = quiet(9);
    const free = (from: number) => hexNeighbours(from).filter((c) => ground(s, c));
    // Somewhere with room for a little cluster.
    const base = Array.from({ length: COLS * ROWS }, (_, c) => c).find((c) => ground(s, c) && free(c).length >= 4)!;
    const [a, b, c] = free(base);
    bulwark.step(s, [cmd("build", ...at(base), "mortar")]);
    bulwark.step(s, [cmd("build", ...at(a!), "sniper")]);
    const built = () => bulwark.view(s).build!.built;
    const mortar = built().find((t) => t.key === "mortar")!;
    expect(mortar.combo).toBe("Spotter");
    expect(mortar.range).toBe(4);
    bulwark.step(s, [cmd("sell", ...at(base))]);
    bulwark.step(s, [cmd("sell", ...at(a!))]);
    bulwark.step(s, [cmd("build", ...at(base), "tesla")]);
    bulwark.step(s, [cmd("build", ...at(b!), "frost")]);
    expect(built().map((t) => t.combo)).toEqual(["Shatter", "Shatter"]);
    bulwark.step(s, [cmd("sell", ...at(base))]);
    bulwark.step(s, [cmd("sell", ...at(b!))]);
    for (const cell of [base, a!, c!]) bulwark.step(s, [cmd("build", ...at(cell), "dart")]);
    const pack = s.towers.find((t) => t.col === at(base)[0] && t.row === at(base)[1])!;
    expect(built().find((t) => t.id === pack.id)!.combo).toBe("Pack");
    // A pack's dart reloads in three quarters of the time.
    const road = s.road.slice().sort((x, y) => hexDistance(x, base) - hexDistance(y, base))[0]!;
    walker(s, "brute", road);
    run(s, 200, () => ev(s, "shot").some((e) => e.x === mid(base)[0] && e.y === mid(base)[1]));
    expect(pack.cool).toBe(Math.ceil((18 * 3) / 4));
    // None of it in Siege.
    const g = quiet(9, SIEGE);
    bulwark.step(g, [cmd("build", ...at(base), "mortar")]);
    bulwark.step(g, [cmd("build", ...at(a!), "sniper")]);
    expect(bulwark.view(g).build!.built.every((t) => !t.combo)).toBe(true);
  });
});

describe("Tower of Ryan: Ryan", () => {
  it("walks where he is sent, hits what is near him (not flyers), and grumbles", () => {
    const s = quiet(10, WILD, 1, true);
    expect(s.hero).not.toBeNull();
    const target = s.paths[0]![5]!;
    bulwark.step(s, [cmd("hero", ...at(target))]);
    run(s, 2000, () => s.hero!.x === mid(target)[0] && s.hero!.y === mid(target)[1]);
    expect([s.hero!.x, s.hero!.y]).toEqual(mid(target));
    // "build" with Ryan picked is the same as sending him.
    const other = s.paths[0]![7]!;
    bulwark.step(s, [cmd("build", ...at(other), "ryan")]);
    expect([s.hero!.tx, s.hero!.ty]).toEqual(mid(other));
    run(s, 2000, () => s.hero!.x === mid(other)[0] && s.hero!.y === mid(other)[1]);
    const g = walker(s, "brute", other);
    g.part = 0;
    const f = walker(s, "flyer", other);
    Object.assign(f, { to: -1, part: 0 });
    s.hero!.cool = 0;
    bulwark.step(s, []);
    expect(ev(s, "slam").length).toBe(1);
    expect(g.hp).toBeLessThan(g.max);
    expect(f.hp).toBe(f.max);
    const lines = new Set<string>();
    for (let t = 0; t < 60 * 60; t++) {
      bulwark.step(s, []);
      for (const e of ev(s, "grumble")) lines.add(e.text!);
    }
    expect(lines.size).toBeGreaterThan(0);
    for (const line of lines) expect(RYAN_GRUMBLES).toContain(line);
    expect(bulwark.view(s).things.some((t) => t.kind === "hero:ryan")).toBe(true);
  });
});

describe("Tower of Ryan: weather and mutators", () => {
  it("brings weather only from the third wave, never with a boss, and only in Wild", () => {
    let any = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const [wave, allowed] of [[2, false], [10, false], [5, true], [13, true]] as const) {
        const s = quiet(seed);
        s.wave = wave - 1;
        s.next = null;
        s.queue = [];
        bulwark.step(s, []);
        if (!allowed) expect(s.next!.weather).toBeNull();
        else if (s.next!.weather) any++;
      }
      const g = quiet(seed, SIEGE);
      g.wave = 4;
      g.next = null;
      g.queue = [];
      bulwark.step(g, []);
      expect(g.next!.weather).toBeUndefined();
    }
    expect(any).toBeGreaterThan(10);
  });

  const withWeather = (weather: BulwarkState["weather"], seed = 11) => {
    const s = quiet(seed);
    s.next = { wave: 4, at: s.tick + 1, spawns: [{ at: 0, kind: "grunt" }], weather };
    return s;
  };

  it("fog takes a hex off every tower's reach for the wave", () => {
    const s = withWeather("fog");
    bulwark.step(s, [cmd("build", ...at(beside(s, s.paths[0]![5]!)), "mortar")]);
    expect(bulwark.view(s).build!.built[0]!.range).toBe(2);
    expect(bulwark.view(s).build!.weather?.key).toBe("fog");
    expect(bulwark.view(s).stage).toMatch(/Fog/);
  });

  it("a gold rush comes faster and pays three times over", () => {
    const s = withWeather("rush");
    run(s, 3, () => s.creeps.length > 0);
    const c = s.creeps[0]!;
    expect(c.pace).toBe(150);
    const calm = withWeather(null);
    run(calm, 3, () => calm.creeps.length > 0);
    expect(c.bounty).toBe(calm.creeps[0]!.bounty * 3);
  });

  it("an earthquake shakes every tower and cracks open new road", () => {
    const s = withWeather("quake", 12);
    bulwark.step(s, [cmd("build", ...at(beside(s, s.paths[0]![5]!)), "dart")]);
    const t = s.towers[0]!;
    run(s, 3, () => ev(s, "quake").length > 0);
    expect(t.hp).toBe(t.maxHp - Math.floor(t.maxHp / 5));
    expect(s.laid.length).toBeGreaterThan(0);
    expect(s.laid.length).toBeLessThanOrEqual(2);
  });

  it("Ryan's mum costs no lives, only points", () => {
    const s = withWeather("mum");
    s.scores = [100_000];
    walker(s, "mum", s.paths[0]!.at(-2)!);
    const lives = s.lives;
    run(s, 2000, () => ev(s, "leak").length > 0);
    expect(s.lives).toBe(lives);
    expect(s.scores[0]).toBeLessThan(100_000);
    expect(s.nemesis).toBeNull();
  });

  it("offers three mutators after a boss wave is held, takes the one picked, and the first if nobody picks before the next boss", () => {
    const s = quiet(13);
    s.wave = 10;
    s.next = { wave: 11, at: s.tick + 1, spawns: [], weather: null };
    bulwark.step(s, []);
    expect(s.offer!.length).toBe(3);
    expect(new Set(s.offer).size).toBe(3);
    const offer = bulwark.view(s).build!.offer!;
    expect(offer.map((o) => o.key)).toEqual(s.offer);
    const second = s.offer![1]!;
    bulwark.step(s, [cmd("pick", 1)]);
    expect(s.mutators).toEqual([second]);
    expect(s.offer).toBeNull();
    // The next boss held with an offer not picked: the first is taken.
    s.wave = 20;
    s.next = { wave: 21, at: s.tick + 1, spawns: [], weather: null };
    bulwark.step(s, []);
    const first = s.offer![0]!;
    s.wave = 30;
    s.next = { wave: 31, at: s.tick + 1, spawns: [], weather: null };
    bulwark.step(s, []);
    expect(s.mutators).toEqual([second, first]);
    expect(s.offer!.every((m) => !s.mutators.includes(m))).toBe(true);
    // Siege: no mutators.
    const g = quiet(13, SIEGE);
    g.wave = 10;
    g.next = { wave: 11, at: g.tick + 1, spawns: [] };
    bulwark.step(g, []);
    expect(g.offer).toBeNull();
  });

  it("does what each mutator says", () => {
    const s = quiet(14);
    const spot = beside(s, s.paths[0]![6]!);
    bulwark.step(s, [cmd("build", ...at(spot), "dart")]);
    const shop = () => bulwark.view(s).build!.shop.find((i) => i.key === "dart")!.cost;
    expect(shop()).toBe(50);
    s.mutators = ["longarms"];
    expect(shop()).toBe(63);
    expect(bulwark.view(s).build!.built[0]!.range).toBe(3);
    s.mutators = ["pincher"];
    expect(shop()).toBe(40);
    expect(bulwark.view(s).build!.built[0]!.sell).toBe(20);
    s.mutators = ["thick"];
    bulwark.step(s, [cmd("sell", ...at(spot))]);
    expect(nope(s)).toMatch(/Thick walls/);
    // Picking glass halves what towers can take, there and then.
    s.mutators = [];
    s.offer = ["glass", "small", "fatcats"];
    const max = s.towers[0]!.maxHp;
    bulwark.step(s, [cmd("pick", 0)]);
    expect(s.towers[0]!.maxHp).toBe(max / 2);
    expect(BULWARK_MUTATORS.length).toBe(8);
  });
});

describe("Tower of Ryan: ascension and the daily run", () => {
  it("stacks its handicaps", () => {
    const lvl = (ascension: number) => bulwark.newGame(bulwark.normalize({ ...preset("standard"), ascension }), 1, 3) as BulwarkState;
    expect([lvl(0).bank, lvl(0).lives]).toEqual([220, 20]);
    expect(lvl(2).bank).toBe(187);
    expect(lvl(4).lives).toBe(15);
    expect(lvl(10).lives).toBe(1);
    const s = lvl(3);
    bulwark.step(s, []);
    s.queue = [];
    s.next = null;
    s.wave = 1;
    bulwark.step(s, []);
    expect(s.next!.at - s.tick).toBe(9 * 60);
    // Two bosses on the tenth wave at 7.
    const b = lvl(7);
    b.wave = 9;
    b.next = null;
    bulwark.step(b, []);
    expect(b.next!.spawns.filter((sp) => sp.kind === "boss").length).toBe(2);
  });

  it("clears a level on reaching wave 30", () => {
    const s = quiet(15, { ...WILD, ascension: 1 });
    s.wave = BULWARK_ASCENSION_CLEAR - 1;
    s.next = { wave: BULWARK_ASCENSION_CLEAR, at: s.tick + 1, spawns: [], weather: null };
    bulwark.step(s, []);
    expect(s.cleared).toBe(true);
    expect(ev(s, "cleared")[0]).toMatchObject({ amount: 1 });
  });

  it("deals everyone the same field on the same day, whatever the seed", () => {
    const day = "2026-12-06";
    const a = bulwark.newGame(bulwark.normalize(bulwarkDaily(day)), 1, 1) as BulwarkState;
    const b = bulwark.newGame(bulwark.normalize(bulwarkDaily(day)), 1, 987_654) as BulwarkState;
    expect([a.road, a.entries]).toEqual([b.road, b.entries]);
    expect(a.rules.mode).toBe("wild");
    expect(bulwarkDailySeed(day)).toBe(bulwarkDailySeed(day));
    const fields = new Set(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"].map((d) => JSON.stringify((bulwark.newGame(bulwark.normalize(bulwarkDaily(d)), 1, 1) as BulwarkState).road)));
    expect(fields.size).toBeGreaterThan(1);
    expect(bulwark.describe(bulwarkDaily(day)).join(" ")).toMatch(day);
  });
});

describe("Tower of Ryan: playing together", () => {
  it("shared roads: each seat builds on its own side up top, anyone below", () => {
    const s = quiet(16, preset("lanes"), 2);
    const view = bulwark.view(s).build!;
    expect(view.zones!.length).toBe(COLS * ROWS);
    expect(view.lanes).toEqual([0, 1]);
    const theirs = Array.from({ length: COLS * ROWS }, (_, c) => c).find((c) => s.zones[c] === 1 && ground(s, c))!;
    bulwark.step(s, seatInputs(2, 0, cmd("build", ...at(theirs), "dart")));
    expect(nope(s)).toMatch(/side/);
    bulwark.step(s, seatInputs(2, 1, cmd("build", ...at(theirs), "dart")));
    expect(s.towers.length).toBe(1);
    const shared = Array.from({ length: COLS * ROWS }, (_, c) => c).find((c) => s.zones[c] === -1 && ground(s, c))!;
    expect(Math.floor(shared / COLS)).toBeGreaterThanOrEqual(Math.floor(ROWS / 2));
    bulwark.step(s, seatInputs(2, 0, cmd("build", ...at(shared), "dart")));
    expect(s.towers.length).toBe(2);
  });

  it("rivals: own gold, own lives, own copy of every wave at their own way in, raids, and the last standing wins", () => {
    const s = quiet(17, preset("rivals"), 2);
    expect(s.banks).toEqual([100_000, 100_000]);
    const spot = beside(s, s.paths[0]![6]!);
    bulwark.step(s, seatInputs(2, 0, cmd("build", ...at(spot), "dart")));
    expect(s.banks).toEqual([100_000 - 50, 100_000]);
    // Not yours to upgrade.
    bulwark.step(s, seatInputs(2, 1, cmd("upgrade", ...at(spot))));
    expect(nope(s)).toBe("Not yours");
    // A wave: one copy each, at each seat's own way in.
    s.next = { wave: 1, at: s.tick + 1, spawns: [{ at: 0, kind: "grunt" }] };
    run(s, 3, () => s.creeps.length >= 2);
    expect(s.creeps.map((c) => [c.owner, c.door])).toEqual([
      [0, 0],
      [1, 1],
    ]);
    // A leak costs its owner.
    s.creeps = [];
    const g = walker(s, "grunt", s.paths[1]!.at(-2)!, 30);
    g.owner = 1;
    const lives = [...s.livesBy];
    run(s, 300, () => ev(s, "leak").length > 0);
    expect(s.livesBy).toEqual([lives[0], lives[1]! - 1]);
    // A raid: six runners down seat 1's way in, paid for by seat 0.
    const before = s.banks[0]!;
    const queued = s.queue.length;
    bulwark.step(s, seatInputs(2, 0, cmd("raid", 1)));
    expect(s.banks[0]).toBeLessThan(before);
    expect(s.queue.length - queued).toBe(6);
    expect(s.queue.every((q) => q.owner === 1)).toBe(true);
    bulwark.step(s, seatInputs(2, 0, cmd("raid", 0)));
    expect(nope(s)).toMatch(/still standing/);
    // Out of lives: out, towers gone, and the other wins.
    s.livesBy[1] = 0;
    s.towers.push({ ...s.towers[0]!, id: 999, seat: 1, col: 0, row: 0 });
    bulwark.step(s, []);
    expect(s.phase).toBe("over");
    expect(s.towers.some((t) => t.seat === 1)).toBe(false);
    expect(bulwark.summary(s).order[0]).toBe(0);
    // One seat alone plays it as together.
    const solo = quiet(17, preset("rivals"), 1);
    expect(solo.banks).toEqual([]);
  });

  it("the traitor: one secret seat of three or more, whose towers miss and who alone can raid the gate", () => {
    const s = quiet(18, preset("traitor"), 3);
    expect(s.traitor).toBeGreaterThanOrEqual(0);
    expect(s.traitor).toBeLessThan(3);
    expect((quiet(18, preset("traitor"), 2)).traitor).toBe(-1);
    const secrets = bulwark.view(s).build!.secrets!;
    expect(secrets.length).toBe(3);
    expect(secrets.filter((x) => /You are the traitor/.test(x.text)).map((x) => x.seat)).toEqual([s.traitor]);
    expect(secrets.filter((x) => x.raid).map((x) => x.seat)).toEqual([s.traitor]);
    const honest = (s.traitor + 1) % 3;
    bulwark.step(s, seatInputs(3, honest, cmd("raid")));
    expect(nope(s)).toBe("No raids in this game");
    const bank = s.bank;
    bulwark.step(s, seatInputs(3, s.traitor, cmd("raid")));
    expect(s.bank).toBeLessThan(bank);
    expect(ev(s, "raid")[0]!.text).toBe("Somebody sent runners!");
    // Half its shots do nothing.
    s.queue = [];
    const spot = beside(s, s.paths[0]![6]!);
    bulwark.step(s, seatInputs(3, s.traitor, cmd("build", ...at(spot), "dart")));
    const c = walker(s, "brute", s.paths[0]![6]!);
    c.part = 0;
    let shots = 0;
    run(s, 600, () => {
      shots += ev(s, "shot").length;
      return false;
    });
    const hits = Math.round((c.max - c.hp) / Math.max(1, 9 - BULWARK_CREEPS.brute.armour * 2));
    expect(shots).toBeGreaterThan(10);
    expect(hits).toBeLessThan(shots * 0.8);
    expect(hits).toBeGreaterThan(shots * 0.2);
    // Found out when the gate falls.
    s.lives = 0;
    bulwark.step(s, []);
    expect(s.banner!.text).toMatch(new RegExp(`\\{${s.traitor}\\} was the traitor`));
  });
});

describe("Tower of Ryan: whole games, played again", () => {
  for (const [id, seats] of [["wild", 1], ["lanes", 2], ["rivals", 3], ["traitor", 3]] as const) {
    it(`plays ${id} with ${seats} the same from its commands alone, every number whole`, () => {
      const rules = preset(id);
      const state = bulwark.newGame(rules, seats, 31) as BulwarkState;
      const rand = mulberry32(31);
      const rec = recorder(bulwark, seats);
      for (let t = 0; t < bulwark.rate * 60 * 6 && !bulwark.summary(state).over; t++) bulwark.step(state, rec.tick(Array.from({ length: seats }, (_, seat) => bulwark.bot(state, seat, { skill: 0.8, sloppy: 0 }, rand))));
      const whole = (v: unknown): boolean => (typeof v === "number" ? Number.isInteger(v) : Array.isArray(v) ? v.every(whole) : v && typeof v === "object" ? Object.entries(v).every(([k, x]) => k === "events" || whole(x)) : true);
      expect(whole(state)).toBe(true);
      expect(state.wave).toBeGreaterThan(3);
      expect(replay(bulwark, rules, seats, 31, rec.log)).toEqual(state);
      const score = bulwark.summary(state).score;
      expect(verifyScore(bulwark, rules, seats, 31, rec.log, score)).toBe(true);
      expect(verifyScore(bulwark, rules, seats, 31, rec.log, score + 1)).toBe(false);
    }, 30_000);
  }

  it("keeps Classic and Siege free of all of it", () => {
    for (const rules of [preset("standard"), SIEGE]) {
      const s = bulwark.newGame(rules, 2, 32) as BulwarkState;
      const rand = mulberry32(32);
      for (let t = 0; t < bulwark.rate * 60 * 6; t++) bulwark.step(s, [0, 1].map((seat) => bulwark.bot(s, seat, { skill: 0.8, sloppy: 0 }, rand)));
      expect([s.hero, s.offer, s.weather, s.nemesis, s.traitor, s.mutators, s.banks]).toEqual([null, null, null, null, -1, [], []]);
      expect(s.creeps.every((c) => !BULWARK_CREEPS[c.kind].wild)).toBe(true);
      expect(s.towers.every((t) => t.kind !== "bait" || rules.mode === "siege")).toBe(true);
    }
  });
});
