import { describe, expect, it } from "vitest";
import { forecast, project } from "./project.ts";
import { regrowthFactors, resolveRound } from "./resolve.ts";
import {
  advance,
  cellOf,
  eventsOf,
  inPhase,
  scenario,
  set,
  withBuilding,
} from "./test-helpers.ts";
import type { Amounts, GameState } from "./types.ts";

// On LC2's map, red borders the west woods and the clay deposit; green, blue
// and yellow border the lake. Expected values are worked out by hand.
const build = inPhase("build");
const feature = (id: string) => scenario.features.find((f) => f.id === id)!;
const withStocks = (state: GameState, id: string, stocks: Amounts) => ({
  ...state,
  features: { ...state.features, [id]: { stocks } },
});
const beside = (
  state: GameState,
  city: string,
  type: string,
  kind: string | null,
  id = "b50",
) => withBuilding(state, city, type, cellOf(city, kind), true, id);
const ran = (state: GameState) =>
  eventsOf(resolveRound(scenario, state), "production.building_ran").map(
    (e) => e.payload,
  );
const statsOf = (state: GameState, city: string) =>
  eventsOf(resolveRound(scenario, state), "round.city_stats").find(
    (e) => e.payload.team === city,
  )!.payload;
const regrown = (state: GameState, id: string) =>
  eventsOf(resolveRound(scenario, state), "round.feature_regrown").find(
    (e) => e.payload.feature === id,
  )!.payload;

describe("production (RULE-070)", () => {
  const mine = beside(build, "red", "clay-mine", "clay-deposit");

  it("pays upkeep, takes from the deposit and adds the bonus", () => {
    expect(ran(mine)).toEqual([
      {
        team: "red",
        building: "b50",
        buildingType: "clay-mine",
        inputs: { lumber: 2, food: 2 },
        outputs: { clay: 7, pollution: 1 },
        feature: "clay-deposit",
        natureBefore: { clay: 30 },
        natureAfter: { clay: 28 },
      },
    ]);
    const next = advance(mine).state;
    expect(next.features["clay-deposit"]!.stocks).toEqual({ clay: 28 });
    // Food: 4 − 2 upkeep − 1 eaten by 3 people.
    expect(next.cities.red!.resources).toEqual({
      lumber: 2,
      clay: 11,
      copper: 4,
      food: 1,
    });
  });

  it("gives a mine its bonus down to the last full draw", () => {
    const [last] = ran(withStocks(mine, "clay-deposit", { clay: 2 }));
    expect(last).toMatchObject({
      outputs: { clay: 7, pollution: 1 },
      natureAfter: { clay: 0 },
    });
    const [empty] = ran(withStocks(mine, "clay-deposit", { clay: 1 }));
    expect(empty).toMatchObject({
      outputs: { clay: 5, pollution: 2 },
      feature: null,
      natureBefore: {},
      natureAfter: {},
    });
  });

  it("gives a farm by the water more food, and the water its pollution", () => {
    expect(ran(beside(build, "green", "farm", "water"))[0]).toMatchObject({
      inputs: { lumber: 2, clay: 1 },
      outputs: { food: 6 },
      feature: "lake",
      natureBefore: { fish: 50, pollution: 0 },
      natureAfter: { fish: 50, pollution: 2 },
    });
    // Open land and woods give a farm nothing.
    for (const farm of [
      beside(build, "green", "farm", null),
      beside(build, "red", "farm", "woods"),
    ]) {
      expect(ran(farm)[0]).toMatchObject({
        outputs: { food: 4 },
        feature: null,
      });
    }
  });

  it("never lowers a city's pollution below 0", () => {
    const clean = structuredClone(scenario);
    clean.buildings.find((b) => b.id === "farm")!.output = { pollution: -5 };
    const farm = beside(build, "green", "farm", null);
    const outputs = (pollution: number) =>
      eventsOf(
        resolveRound(clean, set(farm, "green", {}, { pollution })),
        "production.building_ran",
      )[0]!.payload.outputs;
    expect(outputs(3)).toEqual({ pollution: -3 });
    expect(outputs(9)).toEqual({ pollution: -5 });
  });

  it("skips a building without upkeep, stock or workers, and logs why", () => {
    const camp = beside(build, "red", "lumber-camp", "woods");
    const skipped = (state: GameState) => {
      const [r] = ran(state);
      expect(r).toMatchObject({ inputs: {}, outputs: {} });
      expect(r!.natureAfter).toEqual(r!.natureBefore);
      return [r!.skipReason, r!.feature, r!.natureBefore];
    };
    expect(ran(camp)[0]!.skipReason).toBeUndefined();
    expect(skipped(set(camp, "red", { clay: 0 }))).toEqual([
      "upkeep",
      null,
      {},
    ]);
    expect(skipped(set(camp, "red", {}, { population: 0 }))).toEqual([
      "no_workers",
      null,
      {},
    ]);
    const thin = { lumber: 2, animals: 30 };
    expect(skipped(withStocks(camp, "west-woods", thin))).toEqual([
      "feature_depleted",
      "west-woods",
      thin,
    ]);
  });

  it("runs only switched-on buildings, one per person, oldest first", () => {
    let state = set(build, "red", { clay: 9 }, { population: 1 });
    state = withBuilding(state, "red", "farm", { x: 1, y: 1 }, false, "off");
    state = withBuilding(state, "red", "farm", null, true, "stored");
    state = withBuilding(state, "red", "farm", { x: 2, y: 1 }, true, "old");
    state = withBuilding(state, "red", "farm", { x: 3, y: 1 }, true, "new");
    expect(ran(state).map((r) => [r.building, r.skipReason])).toEqual([
      ["old", undefined],
      ["new", "no_workers"],
    ]);
  });
});

describe("city stats (RULE-080 – RULE-086)", () => {
  // Two people hold 3 wealth and, once they have eaten, 2 food, so
  // h = (2 / 2 + 3) / (pollution × 2). Pollution first falls by 1.
  it.each([
    // pollution, happiness → h, p → happiness, people
    [2, 2, 2, 1.5, 3, 2], //    h > 1: happier; p = 1.5 is not enough to grow
    [3, 4, 1, 2, 4, 3], //      h = 1: no change; p > 1.5: grows
    [3, 2, 1, 1, 2, 2], //      p = 1: nobody leaves
    [5, 1, 0.5, 0.5, 1, 1], //  h = 0.5: no change; p < 1: one leaves
    [6, 3, 0.4, 1, 2, 2], //    h < 0.5: unhappier
    [6, 0, 0.4, 0, 0, 1], //    happiness stops at 0
  ])(
    "pollution %d, happiness %d: h = %d, p = %d",
    (pollution, happiness, h, p, happinessAfter, people) => {
      const start = { lumber: 1, clay: 1, copper: 1, food: 3 };
      const state = set(build, "red", start, {
        population: 2,
        pollution,
        happiness,
      });
      expect(statsOf(state, "red")).toEqual({
        team: "red",
        before: { resources: start, population: 2, pollution, happiness },
        after: {
          resources: { ...start, food: 2 },
          population: people,
          pollution: pollution - 1,
          happiness: happinessAfter,
        },
        happinessFactor: h,
        populationFactor: p,
        stopped: [],
      });
    },
  );

  it("raises happiness in a city without pollution or people", () => {
    expect(statsOf(build, "red")).toMatchObject({
      happinessFactor: null,
      after: { happiness: 6 },
    });
    const empty = set(build, "red", {}, { population: 0, happiness: 0 });
    expect(statsOf(empty, "red")).toMatchObject({
      happinessFactor: null,
      populationFactor: null,
      after: { happiness: 1, population: 1 },
    });
  });

  it("empties the stock when people need more food than there is", () => {
    const state = set(build, "red", { food: 2 }, { population: 6 });
    expect(statsOf(state, "red").after.resources.food).toBe(0);
  });

  it("adds crowding pollution above 7 people (RULE-084)", () => {
    const after = (population: number, pollution: number) =>
      statsOf(set(build, "red", {}, { population, pollution }), "red").after
        .pollution;
    expect([7, 8, 10, 11].map((n) => after(n, 0))).toEqual([0, 1, 2, 2]);
    // One point fades first.
    expect(after(10, 5)).toBe(6);
  });

  it("lets pollution fade only where no building polluted (RULE-083)", () => {
    const dirty = set(build, "red", {}, { pollution: 5 });
    const after = (state: GameState) => statsOf(state, "red").after.pollution;
    expect(after(beside(dirty, "red", "clay-mine", "clay-deposit"))).toBe(6);
    expect(after(beside(dirty, "red", "lumber-camp", "woods"))).toBe(4);
    // Another city's mine does not count.
    expect(after(beside(dirty, "blue", "clay-mine", null))).toBe(4);
  });

  it("stops the newest running buildings when people leave (RULE-063)", () => {
    const none = { food: 0, clay: 0, lumber: 0, copper: 0 };
    const leaving = { population: 2, happiness: 1, pollution: 9 };
    let state = set(build, "red", none, leaving);
    state = withBuilding(state, "blue", "farm", { x: 12, y: 13 }, true, "blue");
    state = withBuilding(state, "red", "farm", { x: 1, y: 1 }, false, "off");
    state = withBuilding(state, "red", "farm", { x: 2, y: 1 }, true, "old");
    state = withBuilding(state, "red", "farm", { x: 3, y: 1 }, true, "new");
    expect(statsOf(state, "red").stopped).toEqual(["new"]);
    const next = advance(state).state;
    expect(next.cities.red!.stats.population).toBe(1);
    expect(next.buildings.map((b) => [b.id, b.running])).toEqual([
      ["blue", true],
      ["off", false],
      ["old", true],
      ["new", false],
    ]);
  });
});

describe("nature (RULE-034, RULE-085 – RULE-089)", () => {
  it("lowers regrowth for pollution and thin woods", () => {
    const at = (lumber: number, p: number) =>
      regrowthFactors(feature("west-woods"), { lumber, animals: 30 }, p);
    expect(at(100, 4)).toEqual({ lumber: 1.1, animals: 1.2 });
    expect(at(100, 9)).toEqual({ lumber: 0.9, animals: 0.9 });
    expect(at(100, 99)).toEqual({ lumber: 0.6, animals: 0.5 });
    expect(at(30, 0).animals).toBe(1.2);
    expect(at(29, 0).animals).toBe(0.5);
  });

  it("regrows with floor and no rounding error", () => {
    // 100 × 1.1 is 110.00000000000001 and 30 × 1.1 is 32.99… in floats.
    const thin = withStocks(build, "west-woods", { lumber: 30, animals: 7 });
    expect(regrown(thin, "west-woods").after).toEqual({
      lumber: 33,
      animals: 8,
    });
    expect(regrown(build, "clay-deposit").after).toEqual({ clay: 30 });
  });

  it("moves pollution between the water and the cities beside it", () => {
    let state = withStocks(build, "lake", { fish: 50, pollution: 10 });
    const start = { red: 41, green: 5, blue: 6, yellow: 7 };
    for (const [city, pollution] of Object.entries(start)) {
      state = set(state, city, {}, { pollution });
    }
    // Each city's own pollution first falls by 1. The lake takes in
    // floor((4 + 5 + 6) / 6) = 2, keeps floor(12 × 0.7) = 8 and gives back
    // floor(8 / 6) = 1. Red does not border it.
    expect(regrown(state, "lake")).toEqual({
      feature: "lake",
      before: { fish: 50, pollution: 10 },
      after: { fish: 45, pollution: 8 },
      factors: { fish: 0.9, pollution: 0.7 },
      spill: { green: 1, blue: 1, yellow: 1 },
    });
    const next = advance(state).state;
    const pollution = Object.entries(next.cities).map(([id, c]) => [
      id,
      c.stats.pollution,
    ]);
    expect(Object.fromEntries(pollution)).toEqual({
      red: 40,
      green: 5,
      pink: 0,
      blue: 6,
      yellow: 7,
    });
    // West woods: red 40 + yellow 6. East woods: green 4.
    expect(regrown(state, "west-woods").factors.lumber).toBe(0.6);
    expect(regrown(state, "east-woods").factors.lumber).toBe(1.1);
  });

  it("gives nothing back while the water holds 6 pollution or less", () => {
    const spill = (pollution: number) =>
      regrown(withStocks(build, "lake", { fish: 9, pollution }), "lake");
    expect(spill(9)).toMatchObject({ after: { pollution: 6 }, spill: {} });
    expect(spill(10)).toMatchObject({
      after: { pollution: 7 },
      spill: { green: 1, blue: 1, yellow: 1 },
    });
  });
});

it("records the buildings in the round's snapshot", () => {
  const farm = beside(build, "red", "farm", null);
  const [snapshot] = eventsOf(resolveRound(scenario, farm), "round.snapshot");
  expect(snapshot!.payload.ownedFactories).toEqual(farm.buildings);
});

describe("what a team sees of a round", () => {
  const two = beside(
    beside(build, "red", "clay-mine", "clay-deposit", "red-mine"),
    "green",
    "farm",
    "water",
    "green-farm",
  );

  it("shows only its own runs, change and spill (ARCH-082)", () => {
    const dirty = withStocks(two, "lake", { fish: 50, pollution: 30 });
    const next = advance(dirty).state;
    const view = (cityId: string) =>
      project(scenario, next, { kind: "team", cityId });
    const [red, green] = [view("red"), view("green")];
    expect(red.runs.map((r) => r.building)).toEqual(["red-mine"]);
    expect(green.runs.map((r) => r.building)).toEqual(["green-farm"]);
    expect(red.change?.city).toBe("red");
    expect(green.change?.city).toBe("green");
    expect([red.reportRound, red.spill, green.spill]).toEqual([1, 0, 3]);
    // Before the first resolution there is nothing to report.
    expect(
      project(scenario, two, { kind: "team", cityId: "red" }),
    ).toMatchObject({ reportRound: null, runs: [], change: null, spill: 0 });
  });

  const forecastOf = (state: GameState, city = "red") =>
    forecast(scenario, state, city);
  const idle = { lumber: 0, clay: 0, copper: 0, food: -1, pollution: 0 };

  it("forecasts what the running buildings will do (REQ-027)", () => {
    const expected = { lumber: -2, clay: 7, copper: 0, food: -3, pollution: 1 };
    expect(forecastOf(two)).toEqual(expected);
    // The round does exactly that.
    const { red } = advance(two).state.cities;
    const before = two.cities.red!;
    expect({ ...red!.resources, pollution: red!.stats.pollution }).toEqual(
      Object.fromEntries(
        Object.entries(expected).map(([id, n]) => [
          id,
          n + (before.resources[id] ?? before.stats.pollution),
        ]),
      ),
    );
  });

  it("forecasts nothing for buildings that will not run", () => {
    expect(forecastOf(build)).toEqual(idle);
    const cell = cellOf("red", "woods");
    const off = withBuilding(build, "red", "lumber-camp", cell, false);
    const stored = withBuilding(build, "red", "lumber-camp", null, true);
    expect(forecastOf(off)).toEqual(idle);
    expect(forecastOf(stored)).toEqual(idle);
    const camp = beside(build, "red", "lumber-camp", "woods");
    const left = (lumber: number) =>
      forecastOf(withStocks(camp, "west-woods", { lumber, animals: 0 }));
    expect(left(3)).toEqual({ ...idle, lumber: 5, clay: -1 });
    expect(left(2)).toEqual(idle);
    const mine = withStocks(two, "clay-deposit", { clay: 1 });
    expect(forecastOf(mine)).toMatchObject({ clay: 5, pollution: 2 });
  });
});
