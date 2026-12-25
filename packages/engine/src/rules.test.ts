import { describe, expect, it } from "vitest";
import { ScenarioSchema } from "@cs/shared";
import nashville from "../../../scenarios/nashville-v1.json";
import { applyEvent } from "./apply.ts";
import { mapOf } from "./build.ts";
import { reduce } from "./reduce.ts";
import { replay } from "./replay.ts";
import { nextInt } from "./rng.ts";
import { createInitialState } from "./state.ts";
import {
  SEED,
  advance,
  all,
  auctionOf,
  bid,
  by,
  byTeacher,
  cellOf,
  cityNear,
  errorCode,
  inPhase,
  lifecycle,
  lobby,
  lot,
  playing,
  run,
  scenario,
  set,
  withBuilding,
  type Intent,
} from "./test-helpers.ts";
import type { Action, Cell, GameEvent, GameState } from "./types.ts";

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
});

// Whole games of random but legal-looking play.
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
