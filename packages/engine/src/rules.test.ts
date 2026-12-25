import { describe, expect, it } from "vitest";
import { ScenarioSchema, type Scenario } from "@cs/shared";
import nashville from "../../../scenarios/nashville-v1.json";
import { applyEvent } from "./apply.ts";
import { resourcesExhausted } from "./end.ts";
import { mapOf } from "./build.ts";
import { neighbours } from "./map.ts";
import { forecast, project } from "./project.ts";
import { reduce } from "./reduce.ts";
import { replay } from "./replay.ts";
import { adjacentCities, regrowthFactors, resolveRound } from "./resolve.ts";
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

// Rules the tests above do not pin down, and fixes for where the engine
// broke them.
describe("more rules", () => {
  const plot = (city: string) =>
    mapOf(scenario).tiles.filter((t) => t.plotOf === city);
  const START_PEOPLE = scenario.start.stats.population;
  // A build-phase game where red runs one farm per person.
  function staffed(people: number): GameState {
    let state = set(inPhase("build"), "red", {}, { population: people });
    plot("red")
      .slice(0, people)
      .forEach((t, i) => {
        state = withBuilding(state, "red", "farm", t, true, `b${60 + i}`);
      });
    return state;
  }
  const ran = (state: GameState) =>
    eventsOf(resolveRound(scenario, state), "production.building_ran").map(
      (e) => e.payload,
    );
  const stopped = (events: GameEvent[]) =>
    eventsOf(events, "building.toggled").map((e) => e.payload.building);

  it("stops the newest buildings when the teacher lowers a population (RULE-132, RULE-063)", () => {
    const { state, events } = run(
      staffed(4),
      byTeacher({
        type: "adjustCity",
        payload: { city: "red", key: "population", value: 1 },
      }),
    );
    expect(stopped(events).toSorted()).toEqual(["b61", "b62", "b63"]);
    expect(state.buildings.map((b) => b.running)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it("stops the newest buildings when a city reset lowers a population (RULE-134, RULE-063)", () => {
    const people = START_PEOPLE + 2;
    const { state, events } = run(
      staffed(people),
      byTeacher({ type: "reset", payload: { what: "cities" } }),
    );
    expect(state.cities.red!.stats.population).toBe(START_PEOPLE);
    expect(stopped(events).toSorted()).toEqual([
      `b${60 + people - 2}`,
      `b${60 + people - 1}`,
    ]);
    expect(state.buildings.filter((b) => b.running)).toHaveLength(START_PEOPLE);
  });

  it("takes adjustments only from 0 to 9999 (RULE-132)", () => {
    for (const value of [-1, 10_000, 1.5]) {
      expect(
        errorCode(
          playing(),
          byTeacher({
            type: "adjustCity",
            payload: { city: "red", key: "clay", value },
          }),
        ),
      ).toBe("INVALID_AMOUNT");
      expect(
        errorCode(
          playing(),
          byTeacher({
            type: "adjustFeature",
            payload: { feature: "lake", stock: "fish", value },
          }),
        ),
      ).toBe("INVALID_AMOUNT");
    }
    expect(
      errorCode(
        playing(),
        byTeacher({
          type: "adjustCity",
          payload: { city: "red", key: "clay", value: 9999 },
        }),
      ),
    ).toBeUndefined();
  });

  it("clears ready when the game ends, as on every phase change (RULE-052)", () => {
    const ready = all(
      playing(),
      by("red", { type: "setReady", payload: { ready: true } }),
    );
    const ended = run(ready, lifecycle("endGame")).state;
    expect(ended.cities.red!.ready).toBe(false);
    expect(project(scenario, ended, { kind: "projector" }).ready.count).toBe(0);
  });

  it("never takes a resource or stat below 0 through a negative output (RULE-070, RULE-040, RULE-041)", () => {
    const takers = structuredClone(scenario);
    const def = (id: string) => takers.buildings.find((b) => b.id === id)!;
    def("hunting-camp").output = { food: 3, copper: -9, happiness: -9 };
    def("farm").adjacency!.bonusOutput = { food: 2, pollution: -5 };
    const hunter = cityNear("woods");
    const farmer = adjacentCities(scenario, "lake")[0]!;
    let state = withBuilding(
      inPhase("build"),
      hunter,
      "hunting-camp",
      cellOf(hunter, "woods"),
      true,
      "b60",
    );
    state = withBuilding(
      state,
      farmer,
      "farm",
      cellOf(farmer, "water"),
      true,
      "b61",
    );
    const result = reduce(takers, state, lifecycle("advancePhase"));
    if (!result.ok) throw new Error(result.error.code);
    const runs = eventsOf(result.events, "production.building_ran");
    expect(runs[0]!.payload.outputs).toEqual({
      food: 3,
      copper: -4,
      happiness: -5,
    });
    expect(result.state.cities[hunter]!.resources.copper).toBe(0);
    // Pollution 0 less 5 is 0, and +0: JSON has no -0, so a -0 here would
    // make the replayed state differ from the live one (RULE-004).
    expect(Object.is(runs[1]!.payload.outputs.pollution, 0)).toBe(true);
    const stored = JSON.parse(JSON.stringify(result.events)) as GameEvent[];
    expect(stored.reduce(applyEvent, state)).toEqual(result.state);
  });

  it("charges a tie no more than the bid, and keeps lots nobody can pay for (RULE-055)", () => {
    const costly = structuredClone(scenario);
    costly.auction.tieCost = 5;
    const state = all(
      auctionOf(lot("b1", "clay"), lot("b2", "copper"), lot("b3", "food")),
      bid("red", "b1", 2),
      bid("green", "b1", 2),
      bid("red", "b2", 3),
      // red can no longer pay its copper bid
      by("red", {
        type: "giftResource",
        payload: { to: "blue", resource: "copper", amount: 2 },
      }),
    );
    const result = reduce(costly, state, lifecycle("advancePhase"));
    if (!result.ok) throw new Error(result.error.code);
    const unsold = eventsOf(result.events, "auction.lot_unsold").map(
      (e) => e.payload,
    );
    expect(unsold.map((u) => [u.lot, u.reason, u.cost])).toEqual([
      ["b1", "tie", 2],
      ["b2", "no_bids", 0],
      ["b3", "no_bids", 0],
    ]);
    expect(result.state.cities.red!.resources).toMatchObject({
      clay: 2,
      copper: 2,
    });
    expect(result.state.lots.map((l) => l.id)).toEqual(["b1", "b2", "b3"]);
  });

  it("keeps one bid per city and lot; a new bid replaces it (RULE-051)", () => {
    const state = all(
      auctionOf(lot("b1", "clay")),
      bid("red", "b1", 2),
      bid("red", "b1", 3),
    );
    expect(state.bids).toEqual({ b1: { red: 3 } });
  });

  it("opens extra lots past the maximum, drawing what is left out (RULE-131, RULE-005)", () => {
    let state = playing();
    const addLot = (payload: { buildingType?: string; resource?: string }) =>
      byTeacher({ type: "addLot", payload });
    while (state.lots.length <= scenario.auction.lots.max) {
      const { state: next, events } = run(state, addLot({}));
      const [added] = eventsOf(events, "auction.lot_added");
      expect(added!.payload.lot).toBe(`b${state.nextBuilding}`);
      expect(added!.payload.rng).not.toBe(state.rng);
      expect(next.rng).toBe(added!.payload.rng);
      state = next;
    }
    const fixed = run(state, addLot({ buildingType: "farm" })).state.lots.at(
      -1,
    )!;
    expect(fixed.buildingType).toBe("farm");
    expect(scenario.resources.map((r) => r.id)).toContain(fixed.resource);
    const both = run(
      state,
      addLot({ buildingType: "farm", resource: "clay" }),
    ).state;
    expect(both.rng).toBe(state.rng);
  });

  it("withdraws a lot and its bids (RULE-131)", () => {
    const state = all(
      auctionOf(lot("b1", "clay"), lot("b2", "clay")),
      bid("red", "b1", 2),
      byTeacher({ type: "removeLot", payload: { lot: "b1" } }),
    );
    expect(state.lots.map((l) => l.id)).toEqual(["b2"]);
    expect(state.bids).toEqual({});
    expect(
      errorCode(
        state,
        byTeacher({ type: "removeLot", payload: { lot: "b1" } }),
      ),
    ).toBe("UNKNOWN_LOT");
  });

  it("grants a stopped building on a tile RULE-060 allows (RULE-133)", () => {
    const city = cityNear("woods");
    const grant = (cell: Cell) =>
      byTeacher({
        type: "grantBuilding",
        payload: { city, buildingType: "lumber-camp", cell },
      });
    const near = cellOf(city, "woods");
    const state = run(inPhase("build"), grant(near)).state;
    expect(state.buildings).toEqual([
      {
        id: `b${state.nextBuilding - 1}`,
        type: "lumber-camp",
        city,
        cell: near,
        running: false,
      },
    ]);
    expect(errorCode(state, grant(near))).toBe("CELL_OCCUPIED");
    expect(errorCode(state, grant(cellOf(city, null)))).toBe("NEEDS_FEATURE");
    const other = scenario.cities.find((c) => c.id !== city)!.plot;
    expect(errorCode(state, grant({ x: other.x, y: other.y }))).toBe(
      "INVALID_CELL",
    );
  });

  it("destroys every building but keeps the open lots (RULE-136)", () => {
    const state = withBuilding(
      auctionOf(lot("b1", "clay")),
      "red",
      "farm",
      null,
    );
    const next = run(
      state,
      byTeacher({ type: "reset", payload: { what: "buildings" } }),
    ).state;
    expect(next.buildings).toEqual([]);
    expect(next.lots).toEqual(state.lots);
  });

  it("does not lower pollution in a round that changed it (RULE-083)", () => {
    const mineCity = cityNear("clay-deposit");
    const state = withBuilding(
      set(inPhase("build"), mineCity, {}, { pollution: 3 }),
      mineCity,
      "clay-mine",
      cellOf(mineCity, "clay-deposit"),
    );
    const change = eventsOf(
      resolveRound(scenario, state),
      "round.city_stats",
    ).find((e) => e.payload.team === mineCity)!.payload;
    // +2 pollution, −1 for the deposit bonus, and no decay.
    expect(change.after.pollution).toBe(4);
  });

  it("lets water take in city pollution before it regrows (RULE-085, RULE-088)", () => {
    const city = adjacentCities(scenario, "lake")[0]!;
    const next = advance(
      set(inPhase("build"), city, {}, { pollution: 30 }),
    ).state;
    // 30 − 1 decay = 29; floor(29 / 6) = 4 into the lake; floor(4 × 0.7) = 2.
    expect(next.features.lake!.stocks.pollution).toBe(2);
    // The fish factor comes from the lake before it took any in.
    expect(
      next.report!.features.find((f) => f.feature === "lake")!.factors,
    ).toMatchObject({ fish: 1.2 });
  });

  it("runs buildings in the order they were acquired on a shared stock (RULE-070)", () => {
    const map = mapOf(scenario);
    const woods = scenario.features.find((f) => f.kind === "woods")!.id;
    const [city, cells] = scenario.cities
      .map((c) => {
        const touching = map.tiles.filter(
          (t) =>
            t.plotOf === c.id &&
            neighbours(map, t.x, t.y).some((n) => n.featureId === woods),
        );
        return [c.id, touching] as const;
      })
      .find(([, touching]) => touching.length >= 2)!;
    let state = inPhase("build");
    state = {
      ...state,
      features: {
        ...state.features,
        [woods]: { stocks: { lumber: 4, animals: 0 } },
      },
    };
    state = withBuilding(state, city, "lumber-camp", cells[1]!, true, "b60");
    state = withBuilding(state, city, "lumber-camp", cells[0]!, true, "b61");
    const runs = ran(state);
    expect(runs.map((r) => [r.building, r.skipReason])).toEqual([
      ["b60", undefined],
      ["b61", "feature_depleted"],
    ]);
    expect(runs[0]!.natureAfter.lumber).toBe(1);
  });

  it("adds what a building affects to the feature beside it (RULE-070)", () => {
    const city = adjacentCities(scenario, "lake")[0]!;
    const state = withBuilding(
      inPhase("build"),
      city,
      "farm",
      cellOf(city, "water"),
    );
    expect(ran(state)[0]).toMatchObject({
      feature: "lake",
      outputs: { food: 6 },
      natureAfter: { fish: 50, pollution: 2 },
    });
  });

  it("checks game ended, then actor, then paused, then phase (RULE-110)", () => {
    const ended = { ...playing(), phase: "ended" as const };
    expect(errorCode(ended, lifecycle("advancePhase", AT, as("red")))).toBe(
      "GAME_ENDED",
    );
    const paused = { ...playing(), paused: true };
    expect(errorCode(paused, lifecycle("advancePhase", AT, as("red")))).toBe(
      "FORBIDDEN",
    );
    expect(
      errorCode(
        paused,
        by("red", {
          type: "placeBuilding",
          payload: { building: "b1", cell: { x: 0, y: 0 } },
        }),
      ),
    ).toBe("GAME_PAUSED");
  });

  it("draws at least one new lot unless the auction is full (RULE-050)", () => {
    const { max } = scenario.auction.lots;
    const open = (n: number) =>
      Array.from({ length: n }, (_, i) => lot(`b${90 + i}`, "clay"));
    const resolve = inPhase("resolve");
    const nearlyFull = advance({ ...resolve, lots: open(max - 1) }).state;
    expect(nearlyFull.lots).toHaveLength(max);
    const full = advance({ ...resolve, lots: open(max) }).state;
    expect(full.lots).toHaveLength(max);
    expect(full.rng).toBe(resolve.rng);
  });

  it("never ends for exhaustion when nothing is harvestable (RULE-090)", () => {
    const onlyPollution = {
      ...inPhase("resolve"),
      features: { lake: { stocks: { pollution: 5 } } },
    };
    expect(resourcesExhausted(scenario, onlyPollution)).toBe(false);
  });

  it("gifts only city resources (RULE-101)", () => {
    expect(
      errorCode(
        playing(),
        by("red", {
          type: "giftResource",
          payload: { to: "green", resource: "fish", amount: 1 },
        }),
      ),
    ).toBe("UNKNOWN_RESOURCE");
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
