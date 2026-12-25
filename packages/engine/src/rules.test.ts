import { describe, expect, it } from "vitest";
import { ScenarioSchema, type Scenario } from "@cs/shared";
import nashville from "../../../scenarios/nashville-v1.json";
import { applyEvent } from "./apply.ts";
import { mapOf } from "./build.ts";
import { neighbours } from "./map.ts";
import { forecast, project } from "./project.ts";
import { reduce } from "./reduce.ts";
import { replay } from "./replay.ts";
import { regrowthFactors, resolveRound } from "./resolve.ts";
import { nextInt } from "./rng.ts";
import { createInitialState } from "./state.ts";
import {
  AT,
  SEED,
  errorCode,
  inPhase,
  lifecycle,
  lobby,
  playing,
  run,
  scenario,
  teacher,
} from "./test-helpers.ts";
import type {
  Action,
  Actor,
  Cell,
  GameEvent,
  GameState,
  Lot,
} from "./types.ts";

const as = (cityId: string): Actor => ({
  kind: "player",
  participantId: `p-${cityId}`,
  cityId,
});
type Intent = Action extends infer A
  ? A extends Action
    ? Omit<A, "actor" | "at">
    : never
  : never;
const by = (city: string, intent: Intent) =>
  ({ ...intent, actor: as(city), at: AT }) as Action;
const byTeacher = (intent: Intent) =>
  ({ ...intent, actor: teacher, at: AT }) as Action;
const bid = (city: string, lot: string, amount: number) =>
  by(city, { type: "placeBid", payload: { lot, amount } });

const lot = (id: string, resource: string, buildingType = "farm"): Lot => ({
  id,
  buildingType,
  resource,
});
const auctionOf = (...lots: Lot[]): GameState => ({
  ...playing(),
  lots,
  nextBuilding: 100,
});
const all = (state: GameState, ...actions: Action[]) =>
  actions.reduce((s, a) => run(s, a).state, state);
const advance = (state: GameState) => run(state, lifecycle("advancePhase"));

// The first plot tile of a city that touches (or does not touch) a feature kind.
function cellOf(city: string, kind: string | null): Cell {
  const map = mapOf(scenario);
  const kindOf = (id: string | null) =>
    scenario.features.find((f) => f.id === id)?.kind;
  const tile = map.tiles.find((t) => {
    if (t.plotOf !== city) return false;
    const near = neighbours(map, t.x, t.y).map((n) => kindOf(n.featureId));
    return kind === null ? near.every((k) => !k) : near.includes(kind);
  });
  if (!tile) throw new Error(`${city} has no such cell`);
  return { x: tile.x, y: tile.y };
}
const cityNear = (kind: string) =>
  scenario.cities.find((c) => {
    try {
      return !!cellOf(c.id, kind);
    } catch {
      return false;
    }
  })!.id;

function withBuilding(
  state: GameState,
  city: string,
  type: string,
  cell: Cell | null,
  running = true,
  id = "b50",
): GameState {
  return {
    ...state,
    buildings: [...state.buildings, { id, type, city, cell, running }],
  };
}
function set(
  state: GameState,
  city: string,
  resources: Record<string, number>,
  stats: Partial<GameState["cities"][string]["stats"]> = {},
): GameState {
  const c = state.cities[city]!;
  return {
    ...state,
    cities: {
      ...state.cities,
      [city]: {
        ...c,
        resources: { ...c.resources, ...resources },
        stats: { ...c.stats, ...stats },
      },
    },
  };
}
const eventsOf = <T extends GameEvent["type"]>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

// LC2 with one building changed, as the teacher's customizer allows.
function customized(id: string, change: object): Scenario {
  return ScenarioSchema.parse({
    ...scenario,
    buildings: scenario.buildings.map((b) =>
      b.id === id ? { ...b, ...change } : b,
    ),
  });
}

// A started game of a custom scenario that keeps its log.
function game(custom: Scenario) {
  let state = createInitialState(custom, SEED);
  const log: GameEvent[] = [];
  const act = (action: Action) => {
    const result = reduce(custom, state, action);
    if (!result.ok) throw new Error(`${action.type}: ${result.error.code}`);
    state = result.state;
    log.push(...result.events);
    return result.events;
  };
  act(lifecycle("startGame"));
  const plot = mapOf(custom).tiles.filter((t) => t.plotOf === "red");
  // Grants red a running building on its next free plot tile.
  const grant = (buildingType: string) => {
    const { x, y } = plot[state.buildings.length]!;
    act(
      byTeacher({
        type: "grantBuilding",
        payload: { city: "red", buildingType, cell: { x, y } },
      }),
    );
    const building = state.buildings.at(-1)!.id;
    act(byTeacher({ type: "toggleBuilding", payload: { building } }));
    return building;
  };
  // Replays the stored log, as the server does on restart.
  const replayed = () =>
    replay(custom, SEED, JSON.parse(JSON.stringify(log)) as GameEvent[]);
  return {
    act,
    grant,
    replayed,
    get state() {
      return state;
    },
  };
}

describe("opening an auction (RULE-050)", () => {
  const { min, max } = scenario.auction.lots;

  it("draws a number of lots in the scenario's range", () => {
    for (let seed = 0; seed < 50; seed++) {
      const start = { ...lobby(), seed, rng: seed };
      const { lots } = run(start, lifecycle("startGame")).state;
      expect(lots.length).toBeGreaterThanOrEqual(min);
      expect(lots.length).toBeLessThanOrEqual(max);
    }
  });

  it("keeps unsold lots and tops the auction up", () => {
    const round1 = inPhase("resolve");
    const { state } = advance(round1);
    expect(state.lots.slice(0, round1.lots.length)).toEqual(round1.lots);
    expect(state.lots.length).toBeLessThanOrEqual(max);
    expect(new Set(state.lots.map((l) => l.id)).size).toBe(state.lots.length);
  });
});

describe("bidding (RULE-051)", () => {
  const state = auctionOf(lot("b1", "clay"));

  it("takes a bid between the minimum and the stock, and clears it", () => {
    const after = all(state, bid("red", "b1", 4));
    expect(after.bids).toEqual({ b1: { red: 4 } });
    const cleared = all(
      after,
      by("red", { type: "clearBid", payload: { lot: "b1" } }),
    );
    expect(cleared.bids.b1).toEqual({});
  });

  it("refuses 0, more than the stock, and lots that are not open", () => {
    expect(errorCode(state, bid("red", "b1", 0))).toBe("INVALID_AMOUNT");
    expect(errorCode(state, bid("red", "b1", 5))).toBe("NOT_ENOUGH_RESOURCES");
    expect(errorCode(state, bid("red", "b9", 1))).toBe("UNKNOWN_LOT");
  });
});

describe("resolving bids (RULE-054, RULE-055)", () => {
  it("sells to the highest bid and puts the building in storage", () => {
    const { state } = advance(
      all(
        auctionOf(lot("b1", "clay")),
        bid("red", "b1", 2),
        bid("green", "b1", 3),
      ),
    );
    expect(state.cities.green!.resources.clay).toBe(1);
    expect(state.cities.red!.resources.clay).toBe(4);
    expect(state.buildings).toEqual([
      { id: "b1", type: "farm", city: "green", cell: null, running: false },
    ]);
    expect(state.lots).toEqual([]);
    expect(state.lotResults[0]).toMatchObject({ result: "won", city: "green" });
    expect(state.bids).toEqual({});
  });

  it("charges every tied city and keeps the lot", () => {
    const { state } = advance(
      all(
        auctionOf(lot("b1", "clay")),
        bid("red", "b1", 3),
        bid("green", "b1", 3),
      ),
    );
    const left = 4 - scenario.auction.tieCost;
    expect(state.cities.red!.resources.clay).toBe(left);
    expect(state.cities.green!.resources.clay).toBe(left);
    expect(state.lots).toHaveLength(1);
    expect(state.lotResults[0]).toMatchObject({
      result: "tie",
      tiedCities: ["green", "red"],
    });
  });

  it("re-checks stock lot by lot, so a second win can become unaffordable", () => {
    const { state } = advance(
      all(
        auctionOf(lot("b1", "clay"), lot("b2", "clay")),
        bid("red", "b1", 3),
        bid("red", "b2", 3),
        bid("green", "b2", 1),
      ),
    );
    expect(state.buildings.map((b) => [b.id, b.city])).toEqual([
      ["b1", "red"],
      ["b2", "green"],
    ]);
    expect(state.cities.red!.resources.clay).toBe(1);
  });
});

describe("ready (RULE-052)", () => {
  it("works in auction and build, and clears when the phase changes", () => {
    const ready = by("red", { type: "setReady", payload: { ready: true } });
    const state = all(playing(), ready);
    expect(state.cities.red!.ready).toBe(true);
    const build = advance(state).state;
    expect(build.cities.red!.ready).toBe(false);
    expect(errorCode(build, ready)).toBeUndefined();
    expect(errorCode(inPhase("resolve"), ready)).toBe("WRONG_PHASE");
  });

  it("clears when the game ends", () => {
    const ready = by("red", { type: "setReady", payload: { ready: true } });
    const ended = all(playing(), ready, lifecycle("endGame"));
    expect(ended.cities.red!.ready).toBe(false);
  });
});

describe("building (RULE-060 – RULE-063)", () => {
  const woodsCity = cityNear("woods");
  const near = cellOf(woodsCity, "woods");
  const place = (building: string, cell: Cell, city = woodsCity) =>
    by(city, { type: "placeBuilding", payload: { building, cell } });
  const toggle = (building: string, city = woodsCity) =>
    by(city, { type: "toggleBuilding", payload: { building } });
  const stored = withBuilding(
    inPhase("build"),
    woodsCity,
    "lumber-camp",
    null,
    false,
  );

  it("places on a free plot tile next to the feature it needs", () => {
    const state = all(stored, place("b50", near));
    expect(state.buildings[0]).toMatchObject({ cell: near, running: false });
    expect(errorCode(state, place("b50", near))).toBe("ALREADY_PLACED");
  });

  it("refuses other plots, taken tiles, a missing feature and other cities", () => {
    const other = scenario.cities.find((c) => c.id !== woodsCity)!.id;
    const { x, y } = scenario.cities.find((c) => c.id === other)!.plot;
    expect(errorCode(stored, place("b50", { x, y }))).toBe("INVALID_CELL");
    const taken = withBuilding(stored, woodsCity, "farm", near, false, "b51");
    expect(errorCode(taken, place("b50", near))).toBe("CELL_OCCUPIED");
    expect(errorCode(stored, place("b50", cellOf(woodsCity, null)))).toBe(
      "NEEDS_FEATURE",
    );
    expect(errorCode(stored, place("b50", near, other))).toBe(
      "NOT_YOUR_BUILDING",
    );
  });

  it("runs no more buildings than there are people", () => {
    const placed = all(stored, place("b50", near));
    expect(errorCode(stored, toggle("b50"))).toBe("NOT_PLACED");
    expect(errorCode(placed, toggle("b50"))).toBeUndefined();
    const empty = set(placed, woodsCity, {}, { population: 0 });
    expect(errorCode(empty, toggle("b50"))).toBe("NOT_ENOUGH_WORKERS");
  });

  it("stops the newest buildings first, whatever their workers (RULE-063)", () => {
    const custom = customized("farm", { workers: 2 });
    const stoppedAt = (population: number) => {
      const g = game(custom);
      const farm = g.grant("farm");
      const mine = g.grant("clay-mine");
      const events = g.act(
        byTeacher({
          type: "adjustCity",
          payload: { city: "red", key: "population", value: population },
        }),
      );
      const ids = { [farm]: "farm", [mine]: "mine" };
      return eventsOf(events, "building.toggled").map(
        (e) => ids[e.payload.building],
      );
    };
    // 3 workers, 2 people: the newer mine stops and the older farm fits.
    expect(stoppedAt(2)).toEqual(["mine"]);
    // 1 person: the mine stops, and the 2-worker farm still does not fit.
    expect(stoppedAt(1)).toEqual(["mine", "farm"]);
  });

  it("removes a building for good", () => {
    const state = all(
      stored,
      place("b50", near),
      by(woodsCity, { type: "removeBuilding", payload: { building: "b50" } }),
    );
    expect(state.buildings).toEqual([]);
  });
});

describe("resolution (RULE-070 – RULE-089)", () => {
  const ran = (state: GameState) =>
    eventsOf(resolveRound(scenario, state), "production.building_ran").map(
      (e) => e.payload,
    );
  const mineCity = cityNear("clay-deposit");
  const mineCell = cellOf(mineCity, "clay-deposit");

  it("pays upkeep, takes from the deposit and adds the bonus", () => {
    const state = withBuilding(
      inPhase("build"),
      mineCity,
      "clay-mine",
      mineCell,
    );
    const [r] = ran(state);
    expect(r).toMatchObject({
      inputs: { lumber: 2, food: 2 },
      outputs: { clay: 7, pollution: 1 },
      feature: "clay-deposit",
      natureBefore: { clay: 30 },
      natureAfter: { clay: 28 },
    });
    const next = advance(state).state;
    expect(next.features["clay-deposit"]!.stocks.clay).toBe(28);
    // 4 − 2 upkeep − 1 eaten by 3 people
    expect(next.cities[mineCity]!.resources).toMatchObject({
      lumber: 2,
      clay: 11,
      food: 1,
    });
  });

  it("runs a mine without the bonus once the deposit is empty", () => {
    const base = withBuilding(
      inPhase("build"),
      mineCity,
      "clay-mine",
      mineCell,
    );
    const state = {
      ...base,
      features: { ...base.features, "clay-deposit": { stocks: { clay: 1 } } },
    };
    expect(ran(state)[0]).toMatchObject({
      outputs: { clay: 5, pollution: 2 },
      feature: null,
    });
  });

  it("skips a building without upkeep, stock or workers, with the reason", () => {
    const woods = cityNear("woods");
    const cell = cellOf(woods, "woods");
    const camp = withBuilding(inPhase("build"), woods, "lumber-camp", cell);
    const reason = (s: GameState) => ran(s)[0]!.skipReason;
    expect(reason(camp)).toBeUndefined();
    expect(reason(set(camp, woods, { clay: 0 }))).toBe("upkeep");
    expect(reason(set(camp, woods, {}, { population: 0 }))).toBe("no_workers");
    const bare = {
      ...camp,
      features: Object.fromEntries(
        Object.entries(camp.features).map(([id, f]) => [
          id,
          {
            stocks: { ...f.stocks, ...("lumber" in f.stocks && { lumber: 2 }) },
          },
        ]),
      ),
    };
    expect(reason(bare)).toBe("feature_depleted");
  });

  const stats = (resources: Record<string, number>, s: object) => {
    const state = set(inPhase("build"), "red", resources, s);
    return eventsOf(resolveRound(scenario, state), "round.city_stats").find(
      (e) => e.payload.team === "red",
    )!.payload;
  };

  it("feeds people and moves happiness and population (RULE-080 – RULE-082)", () => {
    // h = (3/3 + 12) / (2 × 3) > 1 → happier; p = 6/3 > 1.5 → grows.
    const up = stats({}, { pollution: 3 });
    expect(up.after).toMatchObject({
      population: 4,
      happiness: 6,
      pollution: 2,
    });
    expect(up.after.resources.food).toBe(3);
    // Poor and polluted: unhappier, then fewer people than before.
    const down = stats(
      { food: 0, clay: 0, lumber: 1, copper: 0 },
      { pollution: 10, population: 6, happiness: 5 },
    );
    expect(down.after).toMatchObject({ population: 5, happiness: 4 });
    expect(down.after.resources.food).toBe(0);
  });

  it("treats a zero denominator as h > 1", () => {
    const r = stats({}, { pollution: 0 });
    expect(r.happinessFactor).toBeNull();
    expect(r.after.happiness).toBe(6);
  });

  it("adds crowding pollution above the threshold (RULE-084)", () => {
    expect(stats({}, { population: 10 }).after.pollution).toBe(2);
    expect(stats({}, { population: 7 }).after.pollution).toBe(0);
  });

  it("stops the newest buildings when people leave (RULE-063)", () => {
    let state = set(
      inPhase("build"),
      mineCity,
      { food: 0, clay: 0, lumber: 0, copper: 0 },
      { population: 2, happiness: 1, pollution: 9 },
    );
    const plot = mapOf(scenario).tiles.filter((t) => t.plotOf === mineCity);
    state = withBuilding(state, mineCity, "farm", plot[0]!, true, "b60");
    state = withBuilding(state, mineCity, "farm", plot[1]!, true, "b61");
    const next = advance(state).state;
    expect(next.cities[mineCity]!.stats.population).toBe(1);
    expect(next.buildings.map((b) => b.running)).toEqual([true, false]);
  });

  it("takes no more than a city has for a negative output (RULE-040, RULE-081)", () => {
    const g = game(
      customized("farm", { output: { food: 4, copper: -10, happiness: -20 } }),
    );
    g.grant("farm");
    g.act(lifecycle("advancePhase"));
    g.act(lifecycle("advancePhase"));
    const report = g.state.report!;
    expect(report.runs[0]!.outputs).toMatchObject({
      copper: -4,
      happiness: -5,
    });
    const red = report.cities.find((c) => c.city === "red")!;
    expect(red.before).toMatchObject({ happiness: 0 });
    expect(red.before.resources.copper).toBe(0);
    expect(g.state.cities.red!.resources.copper).toBe(0);
    expect(g.replayed()).toEqual(g.state);
  });

  it("takes no more people than a city has (RULE-041)", () => {
    const g = game(customized("farm", { output: { food: 4, population: -5 } }));
    g.grant("farm");
    g.act(lifecycle("advancePhase"));
    g.act(lifecycle("advancePhase"));
    const report = g.state.report!;
    expect(report.runs[0]!.outputs).toMatchObject({ population: -3 });
    const red = report.cities.find((c) => c.city === "red")!;
    expect(red.before.population).toBe(0);
    expect(g.state.cities.red!.stats.population).toBeGreaterThanOrEqual(0);
    expect(g.replayed()).toEqual(g.state);
  });

  it("lowers regrowth for pollution and thin woods (RULE-089)", () => {
    const woods = scenario.features.find((f) => f.id === "west-woods")!;
    const at = (lumber: number, p: number) =>
      regrowthFactors(woods, { lumber, animals: 30 }, p);
    expect(at(100, 4)).toEqual({ lumber: 1.1, animals: 1.2 });
    expect(at(100, 9)).toEqual({ lumber: 0.9, animals: 0.9 });
    expect(at(100, 99)).toEqual({ lumber: 0.6, animals: 0.5 });
    expect(at(29, 0).animals).toBe(0.5);
    const lake = scenario.features.find((f) => f.id === "lake")!;
    expect(regrowthFactors(lake, { fish: 50, pollution: 10 }, 0).fish).toBe(
      0.9,
    );
  });

  it("regrows with floor and no rounding error (RULE-034)", () => {
    const next = advance(inPhase("build")).state;
    expect(next.features["west-woods"]!.stocks).toEqual({
      lumber: 110,
      animals: 36,
    });
  });

  it("passes dirty water on to the cities beside it (RULE-085)", () => {
    const base = inPhase("build");
    const lake = scenario.features.find((f) => f.id === "lake")!;
    const city = cityNear(lake.kind);
    const dirty = {
      ...base,
      features: {
        ...base.features,
        lake: { stocks: { fish: 50, pollution: 30 } },
      },
    };
    const next = advance(dirty).state;
    // floor(30 × 0.7) = 21, then floor(21 / 6) = 3 to each city.
    expect(next.features.lake!.stocks.pollution).toBe(21);
    expect(next.cities[city]!.stats.pollution).toBe(3);
    const view = project(scenario, next, { kind: "team", cityId: city });
    expect(view).toMatchObject({ spill: 3, reportRound: 1 });
  });

  it("forecasts what the running buildings will do", () => {
    const state = withBuilding(
      inPhase("build"),
      mineCity,
      "clay-mine",
      mineCell,
    );
    expect(forecast(scenario, state, mineCity)).toEqual({
      lumber: -2,
      clay: 7,
      copper: 0,
      food: -3,
      pollution: 1,
    });
  });
});

describe("teacher adjustments (RULE-130 – RULE-136)", () => {
  it("changes cities, features, lots and buildings", () => {
    const state = all(
      playing(),
      byTeacher({
        type: "adjustCity",
        payload: { city: "red", key: "clay", value: 9 },
      }),
      byTeacher({
        type: "adjustCity",
        payload: { city: "red", key: "happiness", value: 2 },
      }),
      byTeacher({
        type: "adjustFeature",
        payload: { feature: "lake", stock: "fish", value: 1 },
      }),
      byTeacher({
        type: "addLot",
        payload: { buildingType: "farm", resource: "copper" },
      }),
      byTeacher({
        type: "grantBuilding",
        payload: { city: "red", buildingType: "farm" },
      }),
    );
    expect(state.cities.red!.resources.clay).toBe(9);
    expect(state.cities.red!.stats.happiness).toBe(2);
    expect(state.features.lake!.stocks.fish).toBe(1);
    expect(state.lots.at(-1)).toMatchObject({
      buildingType: "farm",
      resource: "copper",
    });
    expect(state.buildings).toHaveLength(1);

    const reset = (what: "cities" | "features" | "buildings") =>
      byTeacher({ type: "reset", payload: { what } });
    const clean = all(
      state,
      reset("cities"),
      reset("features"),
      reset("buildings"),
    );
    expect(clean.cities.red!.resources.clay).toBe(4);
    expect(clean.features.lake!.stocks.fish).toBe(50);
    expect(clean.buildings).toEqual([]);
  });

  it("stops what no longer fits after resetting cities (RULE-063, RULE-134)", () => {
    const g = game(scenario);
    g.act(
      byTeacher({
        type: "adjustCity",
        payload: { city: "red", key: "population", value: 10 },
      }),
    );
    const farms = [1, 2, 3, 4, 5].map(() => g.grant("farm"));
    const events = g.act(
      byTeacher({ type: "reset", payload: { what: "cities" } }),
    );
    const start = scenario.start.stats.population;
    expect(g.state.cities.red!.stats.population).toBe(start);
    const running = g.state.buildings.filter((b) => b.running);
    expect(running.map((b) => b.id)).toEqual(farms.slice(0, start));
    expect(
      eventsOf(events, "building.toggled").map((e) => e.payload.building),
    ).toEqual(farms.slice(start).reverse());
    expect(g.replayed()).toEqual(g.state);
  });

  it("rejects ids that do not exist", () => {
    const code = (intent: Intent) => errorCode(playing(), byTeacher(intent));
    expect(
      code({
        type: "adjustCity",
        payload: { city: "red", key: "gold", value: 1 },
      }),
    ).toBe("UNKNOWN_RESOURCE");
    expect(
      code({
        type: "grantBuilding",
        payload: { city: "constructor", buildingType: "farm" },
      }),
    ).toBe("UNKNOWN_CITY");
    expect(code({ type: "addLot", payload: { buildingType: "zoo" } })).toBe(
      "UNKNOWN_BUILDING",
    );
  });
});

// Whole games of random but legal-looking play (#104).
describe.each([
  ["lc2-default", scenario],
  ["nashville-v1", ScenarioSchema.parse(nashville)],
])("simulated games of %s", (_id, scenario) => {
  function simulate(seed: number, rounds: number) {
    let state: GameState = createInitialState(scenario, seed);
    const log: GameEvent[] = [];
    let rng = seed + 1;
    const rand = (n: number) => {
      const [v, next] = nextInt(rng, n);
      rng = next;
      return v;
    };
    const attempt = (action: Action) => {
      const result = reduce(scenario, state, action);
      if (!result.ok) return;
      expect(result.events.reduce(applyEvent, state)).toEqual(result.state);
      state = result.state;
      log.push(...result.events);
    };
    attempt(lifecycle("startGame"));
    while (state.round <= rounds && state.phase !== "ended") {
      for (const { id: city } of scenario.cities) {
        for (const l of state.lots) attempt(bid(city, l.id, rand(5)));
      }
      attempt(lifecycle("advancePhase"));
      for (const b of state.buildings) {
        const plot = mapOf(scenario).tiles.filter((t) => t.plotOf === b.city);
        const { x, y } = plot[rand(plot.length)]!;
        attempt(
          by(b.city, {
            type: "placeBuilding",
            payload: { building: b.id, cell: { x, y } },
          }),
        );
        attempt(
          by(b.city, { type: "toggleBuilding", payload: { building: b.id } }),
        );
      }
      attempt(lifecycle("advancePhase"));
      attempt(lifecycle("advancePhase"));
      check(state);
    }
    return { state, log };
  }

  function check(state: GameState) {
    const amounts = [
      ...Object.values(state.cities).flatMap((c) => [
        ...Object.values(c.resources),
        ...Object.values(c.stats),
      ]),
      ...Object.values(state.features).flatMap((f) => Object.values(f.stocks)),
    ];
    for (const n of amounts) {
      expect(Number.isInteger(n) && n >= 0, `amount ${n}`).toBe(true);
    }
    const cells = state.buildings.flatMap((b) =>
      b.cell ? [`${b.cell.x},${b.cell.y}`] : [],
    );
    expect(new Set(cells).size).toBe(cells.length);
    for (const { id } of scenario.cities) {
      const running = state.buildings.filter((b) => b.city === id && b.running);
      expect(running.length).toBeLessThanOrEqual(
        state.cities[id]!.stats.population,
      );
    }
  }

  it("keeps every amount whole and ≥ 0, and replays from the log", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { state, log } = simulate(seed, 12);
      expect(state.buildings.length).toBeGreaterThan(0);
      const stored = JSON.parse(JSON.stringify(log)) as GameEvent[];
      expect(replay(scenario, seed, stored)).toEqual(state);
    }
  });

  it("is deterministic", () => {
    expect(simulate(SEED, 5)).toEqual(simulate(SEED, 5));
  });
});
