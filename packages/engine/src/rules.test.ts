import { describe, expect, it } from "vitest";
import { ScenarioSchema, type Scenario } from "@cs/shared";
import { applyEvent } from "./apply.ts";
import { resourcesExhausted } from "./end.ts";
import { mapOf } from "./build.ts";
import { reduce } from "./reduce.ts";
import { replay } from "./replay.ts";
import { adjacentCities } from "./resolve.ts";
import { createInitialState } from "./state.ts";
import {
  advance,
  all,
  AT,
  auctionOf,
  bid,
  by,
  byTeacher,
  cellOf,
  cityNear,
  errorCode,
  eventsOf,
  inPhase,
  lifecycle,
  lobby,
  lot,
  playing,
  red,
  run,
  scenario,
  SEED,
  set,
  withBuilding,
  type Intent,
} from "./test-helpers.ts";
import type { Action, Cell, GameEvent } from "./types.ts";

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

  it("draws every number of lots in the scenario's range, and no other", () => {
    const counts = new Set<number>();
    for (let seed = 0; seed < 50; seed++) {
      const start = { ...lobby(), seed, rng: seed };
      counts.add(run(start, lifecycle("startGame")).state.lots.length);
    }
    expect([...counts].sort()).toEqual([min, 4, 5, max]);
  });

  it("keeps unsold lots, adds at least one, and stops at the maximum", () => {
    const next = (open: number) => {
      const lots = Array.from({ length: open }, (_, i) => lot(`x${i}`, "clay"));
      const { state } = advance({ ...inPhase("resolve"), lots });
      expect(state.lots.slice(0, open)).toEqual(lots);
      expect(new Set(state.lots.map((l) => l.id)).size).toBe(state.lots.length);
      return state.lots.length;
    };
    expect(next(max - 1)).toBe(max);
    expect(next(max)).toBe(max);
    expect(next(max + 1)).toBe(max + 1);
  });
});

describe("bidding (RULE-051)", () => {
  const state = auctionOf(lot("b1", "clay"));

  it("takes a bid between the minimum and the stock, and clears it", () => {
    const after = all(state, bid("red", "b1", 1), bid("red", "b1", 4));
    expect(after.bids).toEqual({ b1: { red: 4 } });
    // EVT-020: the change, not the total.
    expect(run(after, bid("red", "b1", 3)).events).toEqual([
      {
        type: "auction.bid_changed",
        payload: {
          team: "red",
          lot: "b1",
          resource: "clay",
          before: 4,
          after: 3,
          delta: -1,
          requested: 3,
        },
      },
    ]);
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
    const clear = by("red", { type: "clearBid", payload: { lot: "b9" } });
    expect(errorCode(state, clear)).toBe("UNKNOWN_LOT");
  });
});

describe("resolving bids (RULE-054, RULE-055)", () => {
  it("sells to the highest bid and puts the building in storage", () => {
    // Green pays all it has; the lot nobody wants stays.
    const { state, events } = advance(
      all(
        auctionOf(lot("b1", "clay"), lot("b2", "food")),
        bid("red", "b1", 2),
        bid("green", "b1", 4),
      ),
    );
    expect(events[0]).toEqual({
      type: "auction.lot_won",
      payload: {
        lot: "b1",
        team: "green",
        buildingType: "farm",
        resource: "clay",
        amount: 4,
        resourcesBefore: { lumber: 4, clay: 4, copper: 4, food: 4 },
        resourcesAfter: { lumber: 4, clay: 0, copper: 4, food: 4 },
      },
    });
    expect(state.cities.green!.resources.clay).toBe(0);
    expect(state.cities.red!.resources.clay).toBe(4);
    expect(state.buildings).toEqual([
      { id: "b1", type: "farm", city: "green", cell: null, running: false },
    ]);
    expect(state.lots).toEqual([lot("b2", "food")]);
    expect(state.lotResults).toMatchObject([
      { id: "b1", result: "won", city: "green", amount: 4 },
      { id: "b2", result: "no_bids" },
    ]);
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
    const { state, events } = run(stored, place("b50", near));
    expect(events).toEqual([
      {
        type: "building.placed",
        payload: {
          team: woodsCity,
          building: "b50",
          cell: near,
          adjacency: [],
          features: ["west-woods"],
        },
      },
    ]);
    expect(state.buildings[0]).toMatchObject({ cell: near, running: false });
    expect(errorCode(state, place("b50", near))).toBe("ALREADY_PLACED");
  });

  it("logs the buildings next door", () => {
    const next = { x: near.x + 1, y: near.y };
    const state = withBuilding(stored, woodsCity, "farm", next, false, "b51");
    expect(run(state, place("b50", near)).events[0]).toMatchObject({
      payload: { adjacency: [{ building: "b51", cell: next }] },
    });
  });

  it("refuses other plots, taken tiles, a missing feature and other cities", () => {
    const other = scenario.cities.find((c) => c.id !== woodsCity)!.id;
    const { x, y } = scenario.cities.find((c) => c.id === other)!.plot;
    expect(errorCode(stored, place("b50", { x, y }))).toBe("INVALID_CELL");
    const taken = withBuilding(stored, woodsCity, "farm", near, false, "b51");
    expect(errorCode(taken, place("b50", near))).toBe("CELL_OCCUPIED");
    const above = { x: near.x, y: near.y - 1 };
    const column = withBuilding(stored, woodsCity, "farm", above, false, "b51");
    expect(errorCode(column, place("b50", near))).toBeUndefined();
    expect(errorCode(stored, place("b50", cellOf(woodsCity, null)))).toBe(
      "NEEDS_FEATURE",
    );
    expect(errorCode(stored, place("b50", near, other))).toBe(
      "NOT_YOUR_BUILDING",
    );
    expect(errorCode(stored, place("b99", near))).toBe("UNKNOWN_BUILDING");
  });

  it("runs as many buildings as there are people, and no more", () => {
    expect(errorCode(stored, toggle("b50"))).toBe("NOT_PLACED");
    const plot = mapOf(scenario).tiles.filter((t) => t.plotOf === woodsCity);
    const other = scenario.cities.find((c) => c.id !== woodsCity)!;
    let state = set(inPhase("build"), woodsCity, {}, { population: 2 });
    // Neither a stopped building nor another city's takes a worker.
    state = withBuilding(state, other.id, "farm", other.plot, true, "b60");
    for (const [i, id] of ["b50", "b51", "b52"].entries()) {
      state = withBuilding(state, woodsCity, "farm", plot[i]!, false, id);
    }
    const on = run(state, toggle("b50"));
    expect(on.events).toEqual([
      {
        type: "building.toggled",
        payload: {
          team: woodsCity,
          building: "b50",
          before: false,
          after: true,
          applied: true,
        },
      },
    ]);
    const full = all(on.state, toggle("b51"));
    expect(errorCode(full, toggle("b52"))).toBe("NOT_ENOUGH_WORKERS");
    // Stopping one always works and frees its worker.
    expect(errorCode(all(full, toggle("b50")), toggle("b52"))).toBeUndefined();
  });

  it("removes one building for good, and only the city's own", () => {
    const remove = (building: string) =>
      by(woodsCity, { type: "removeBuilding", payload: { building } });
    const other = scenario.cities.find((c) => c.id !== woodsCity)!.id;
    const both = withBuilding(stored, other, "farm", null, false, "b51");
    expect(all(both, remove("b50")).buildings.map((b) => b.id)).toEqual([
      "b51",
    ]);
    expect(errorCode(both, remove("b51"))).toBe("NOT_YOUR_BUILDING");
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
    expect(run(state, reset("buildings")).events).toEqual([
      { type: "teacher.buildings_cleared", payload: { count: 1 } },
    ]);
    const clean = all(
      state,
      reset("cities"),
      reset("features"),
      reset("buildings"),
    );
    expect(clean.cities).toEqual(playing().cities);
    expect(clean.features.lake!.stocks.fish).toBe(50);
    expect(clean.buildings).toEqual([]);
  });

  it("withdraws a lot with its bids (RULE-131)", () => {
    const remove = byTeacher({ type: "removeLot", payload: { lot: "b1" } });
    const state = all(
      auctionOf(lot("b1", "clay"), lot("b2", "clay")),
      bid("red", "b1", 2),
      bid("red", "b2", 1),
      remove,
    );
    expect(state.lots).toEqual([lot("b2", "clay")]);
    expect(state.bids).toEqual({ b2: { red: 1 } });
    expect(errorCode(state, remove)).toBe("UNKNOWN_LOT");
  });

  it("grants buildings on a free tile or in storage (RULE-133)", () => {
    const cell = cellOf("red", null);
    const grant = (buildingType: string, at?: Cell) =>
      byTeacher({
        type: "grantBuilding",
        payload: { city: "red", buildingType, cell: at },
      });
    const start = { ...playing(), nextBuilding: 7 };
    const state = all(start, grant("farm", cell), grant("farm"));
    const farm = { type: "farm", city: "red", running: false };
    expect(state.buildings).toEqual([
      { id: "b7", ...farm, cell },
      { id: "b8", ...farm, cell: null },
    ]);
    expect(errorCode(state, grant("farm", cell))).toBe("CELL_OCCUPIED");
    expect(errorCode(start, grant("fishing-camp", cell))).toBe("NEEDS_FEATURE");
    expect(errorCode(start, grant("zoo"))).toBe("UNKNOWN_BUILDING");
  });

  it("switches and removes any city's building, even while paused", () => {
    const farm = withBuilding(playing(), "red", "farm", { x: 1, y: 1 });
    const state = all(
      farm,
      lifecycle("pauseGame"),
      byTeacher({ type: "toggleBuilding", payload: { building: "b50" } }),
    );
    expect(state.buildings[0]!.running).toBe(false);
    const remove = byTeacher({
      type: "removeBuilding",
      payload: { building: "b50" },
    });
    expect(all(state, remove).buildings).toEqual([]);
  });

  it("stops the newest buildings when people are taken away (RULE-132)", () => {
    let state = withBuilding(playing(), "red", "farm", { x: 1, y: 1 });
    state = withBuilding(state, "red", "farm", { x: 2, y: 1 }, true, "b51");
    const { events } = run(
      state,
      byTeacher({
        type: "adjustCity",
        payload: { city: "red", key: "population", value: 1 },
      }),
    );
    expect(events).toEqual([
      {
        type: "teacher.city_adjusted",
        payload: { team: "red", key: "population", before: 3, after: 1 },
      },
      {
        type: "building.toggled",
        payload: {
          team: "red",
          building: "b51",
          before: true,
          after: false,
          applied: true,
        },
      },
    ]);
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
    expect(code({ type: "addLot", payload: { resource: "gold" } })).toBe(
      "UNKNOWN_RESOURCE",
    );
    const adjust = (feature: string, stock: string) =>
      code({ type: "adjustFeature", payload: { feature, stock, value: 1 } });
    expect(adjust("sea", "fish")).toBe("UNKNOWN_FEATURE");
    expect(adjust("lake", "lumber")).toBe("UNKNOWN_RESOURCE");
    expect(
      code({
        type: "adjustCity",
        payload: { city: "purple", key: "clay", value: 1 },
      }),
    ).toBe("UNKNOWN_CITY");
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
});

describe("negative outputs (RULE-070)", () => {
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
});

it("checks game ended, then actor, then paused, then phase (RULE-110)", () => {
  const ended = { ...playing(), phase: "ended" as const };
  expect(errorCode(ended, lifecycle("advancePhase", AT, red))).toBe(
    "GAME_ENDED",
  );
  const paused = { ...playing(), paused: true };
  expect(errorCode(paused, lifecycle("advancePhase", AT, red))).toBe(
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

it("never ends for exhaustion when nothing is harvestable (RULE-090)", () => {
  const onlyPollution = {
    ...inPhase("resolve"),
    features: { lake: { stocks: { pollution: 5 } } },
  };
  expect(resourcesExhausted(scenario, onlyPollution)).toBe(false);
});
