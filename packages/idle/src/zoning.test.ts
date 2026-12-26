// Adjacency, coverage and demand (docs/IDLE-PROTOTYPE.md §Where you build).

import { describe, expect, it } from "vitest";
import {
  ADJACENCY,
  ADJACENCY_HAPPINESS_CAP,
  COVERAGE,
  JOBLESS_LIMIT,
  type BuildingKind,
} from "./content.ts";
import { buildingRates, happinessFactors } from "./economy.ts";
import { createGame, reduce } from "./rules.ts";
import type { Building, CityState, IdleState } from "./types.ts";
import {
  adjacencyEffects,
  coverageCells,
  coverageEffect,
  demand,
  effectText,
  isCovered,
  placementPreview,
  zoningHappiness,
} from "./zoning.ts";

let ids = 0;
function at(kind: BuildingKind, x: number, y: number, level = 1): Building {
  ids += 1;
  return {
    id: `z${ids}`,
    kind,
    x,
    y,
    level,
    running: true,
    status: "ok",
    lastOutput: {},
  };
}

function cityOf(buildings: Building[]) {
  return { buildings };
}

// Green City's plot is x 9–12, y 0–3 with the hall at (10, 1).
function greenWith(buildings: Building[]): IdleState {
  const started = reduce(createGame(5), { kind: "teacher" }, { type: "start" });
  if (!started.ok) throw new Error(started.error.message);
  const state = started.state;
  const green = state.cities.green as CityState;
  return {
    ...state,
    cities: {
      ...state.cities,
      green: { ...green, buildings: [...green.buildings, ...buildings] },
    },
  };
}

function factor(state: IdleState, label: string): number | undefined {
  return happinessFactors(state, state.cities.green as CityState).find(
    (f) => f.label === label,
  )?.value;
}

describe("adjacency", () => {
  it("counts only the four sides as next door", () => {
    const house = at("house", 5, 5);
    const sides = [at("park", 4, 5), at("park", 6, 5)];
    const corner = at("park", 6, 6);
    expect(adjacencyEffects([house, ...sides, corner], house)).toEqual([
      { source: "Park next door (×2)", stat: "happiness", amount: 4 },
    ]);
    expect(adjacencyEffects([house, corner], house)).toEqual([]);
  });

  it("has the four documented rules", () => {
    expect(
      ADJACENCY.map((r) => [r.kinds, r.near, r.stat, r.amount, r.max]),
    ).toEqual([
      [["house"], ["park"], "happiness", 2, 2],
      [["house"], ["clay-pit", "copper-mine"], "happiness", -3, 2],
      [["farm"], ["farm"], "output", 10, 2],
      [
        ["clay-pit", "copper-mine"],
        ["clay-pit", "copper-mine"],
        "pollution",
        -10,
        2,
      ],
    ]);
  });

  it("counts at most two neighbors per rule", () => {
    const farm = at("farm", 5, 5);
    const all = [
      farm,
      at("farm", 4, 5),
      at("farm", 6, 5),
      at("farm", 5, 4),
      at("farm", 5, 6),
    ];
    expect(adjacencyEffects(all, farm)).toEqual([
      {
        source: "Farm next door shares tools (×2)",
        stat: "output",
        amount: 20,
      },
    ]);
  });

  it("makes clustered farms grow more food", () => {
    const state = greenWith([at("farm", 11, 0), at("farm", 12, 0)]);
    const farms = (state.cities.green as CityState).buildings.filter(
      (b) => b.kind === "farm",
    );
    for (const farm of farms) {
      const rates = buildingRates(state, farm);
      expect(rates.output.food).toBe(1.1);
      expect(rates.effects).toEqual([
        { source: "Farm next door shares tools", percent: 10 },
      ]);
    }
  });

  it("makes clustered industry pollute less", () => {
    const state = greenWith([at("clay-pit", 11, 0), at("copper-mine", 12, 0)]);
    const [pit, mine] = (state.cities.green as CityState).buildings.slice(1);
    // 0.3 and 0.6 pollution, 10% less each.
    expect(pit && buildingRates(state, pit).pollution).toBe(0.27);
    expect(mine && buildingRates(state, mine).pollution).toBe(0.54);
  });

  it("makes homes by parks happier and homes by pits and mines sadder", () => {
    const parked = greenWith([
      at("house", 11, 0),
      at("park", 12, 0),
      at("park", 11, 1),
    ]);
    expect(factor(parked, "Homes next to parks")).toBe(4);
    const noisy = greenWith([at("house", 11, 0), at("clay-pit", 12, 0)]);
    expect(factor(noisy, "Homes next to pits and mines")).toBe(-3);
  });

  it("caps happiness from neighbors at 10 each way", () => {
    expect(ADJACENCY_HAPPINESS_CAP).toBe(10);
    // Six houses each next to two mines would be −36.
    const buildings: Building[] = [];
    for (let y = 0; y < 6; y++) {
      buildings.push(at("copper-mine", 0, y), at("house", 1, y));
      buildings.push(at("copper-mine", 2, y));
    }
    const [noisy] = zoningHappiness(cityOf(buildings)).filter(
      (f) => f.label === "Homes next to pits and mines",
    );
    expect(noisy?.value).toBe(-10);
  });
});

describe("coverage", () => {
  it("reaches 2 steps along rows and columns", () => {
    expect(COVERAGE.reach).toBe(2);
    expect(coverageCells(5, 5)).toHaveLength(13);
    const park = cityOf([at("park", 5, 5)]);
    expect(isCovered(park, 7, 5)).toBe(true);
    expect(isCovered(park, 6, 6)).toBe(true);
    expect(isCovered(park, 7, 6)).toBe(false);
    expect(isCovered(park, 8, 5)).toBe(false);
  });

  it("costs 2 happiness for each house with no park in reach, down to −10", () => {
    const far = at("house", 0, 0);
    expect(coverageEffect(cityOf([far]), far)).toEqual({
      source: "No park within 2 steps",
      stat: "happiness",
      amount: -2,
    });
    expect(coverageEffect(cityOf([far, at("park", 1, 1)]), far)).toBeNull();
    const many = Array.from({ length: 7 }, (_, i) => at("house", i * 3, 0));
    expect(zoningHappiness(cityOf(many))).toEqual([
      { label: "Homes with no park nearby", value: -10 },
    ]);
  });

  it("shows in the city's happiness", () => {
    const bare = greenWith([at("house", 12, 3)]);
    expect(factor(bare, "Homes with no park nearby")).toBe(-2);
    const covered = greenWith([at("house", 12, 3), at("park", 11, 2)]);
    expect(factor(covered, "Homes with no park nearby")).toBeUndefined();
  });

  it("leaves the hall and workplaces alone", () => {
    const farm = at("farm", 0, 0);
    expect(coverageEffect(cityOf([farm]), farm)).toBeNull();
  });
});

describe("placement preview", () => {
  it("names what a park would do for the homes around it", () => {
    const city = cityOf([at("house", 5, 5), at("house", 7, 5)]);
    const preview = placementPreview(city, "park", 6, 5);
    expect(preview).toEqual([
      { source: "Homes next to parks", stat: "happiness", amount: 4 },
      {
        source: "Reaches 2 homes with no park",
        stat: "happiness",
        amount: 4,
      },
    ]);
    expect(preview.map(effectText)).toEqual([
      "+4 happy from Homes next to parks",
      "+4 happy from Reaches 2 homes with no park",
    ]);
  });

  it("warns about a house next to a mine with no park", () => {
    const city = cityOf([at("copper-mine", 4, 5)]);
    expect(placementPreview(city, "house", 5, 5).map(effectText)).toEqual([
      "−3 happy from Homes next to pits and mines",
      "−2 happy from No park within 2 steps",
    ]);
  });

  it("shows a farm's gain and its neighbor's", () => {
    const city = cityOf([at("farm", 4, 5)]);
    expect(placementPreview(city, "farm", 5, 5).map(effectText)).toEqual([
      "+10% goods from Farm next door shares tools",
      "+10% goods for the building next door",
    ]);
    // Between two farms: +20% for itself, but only +10% for each of them.
    const two = cityOf([at("farm", 4, 5), at("farm", 6, 5)]);
    expect(placementPreview(two, "farm", 5, 5).map(effectText)).toEqual([
      "+20% goods from Farm next door shares tools (×2)",
      "+10% goods for each of 2 buildings next door",
    ]);
  });

  it("promises exactly the happiness the city would get, caps included", () => {
    const homes = Array.from({ length: 8 }, (_, i) =>
      at("house", i % 4, Math.floor(i / 4) * 5),
    );
    const mines = [at("copper-mine", 0, 1), at("copper-mine", 1, 1)];
    const total = (buildings: Building[]) =>
      zoningHappiness(cityOf(buildings)).reduce((sum, f) => sum + f.value, 0);
    for (const buildings of [homes, [...homes, ...mines], homes.slice(0, 5)])
      for (const kind of ["house", "park", "clay-pit"] as const)
        for (let x = 0; x < 6; x++)
          for (let y = 1; y < 5; y++) {
            if (buildings.some((b) => b.x === x && b.y === y)) continue;
            const promised = placementPreview(cityOf(buildings), kind, x, y)
              .filter((e) => e.stat === "happiness")
              .reduce((sum, e) => sum + e.amount, 0);
            expect(promised).toBe(
              total([...buildings, at(kind, x, y)]) - total(buildings),
            );
          }
    // All 8 homes are already past the cap, so a 9th changes nothing.
    expect(placementPreview(cityOf(homes), "house", 5, 2)).toEqual([]);
  });

  it("skips neighbors that already count the most they can", () => {
    const house = at("house", 5, 5);
    const city = cityOf([house, at("park", 4, 5), at("park", 6, 5)]);
    expect(placementPreview(city, "park", 5, 4)).toEqual([]);
  });
});

describe("demand", () => {
  it("says what the city needs in plain words", () => {
    expect(JOBLESS_LIMIT).toBe(4);
    expect(demand({ population: 11, housing: 11, jobs: 11 }).text).toBe(
      "Homes are full",
    );
    expect(demand({ population: 8, housing: 11, jobs: 4 }).text).toBe(
      "4 people have no job",
    );
    expect(demand({ population: 4, housing: 11, jobs: 6 }).text).toBe(
      "2 jobs have no worker",
    );
    expect(demand({ population: 5, housing: 11, jobs: 6 }).text).toBe(
      "1 job has no worker",
    );
    expect(demand({ population: 6, housing: 11, jobs: 5 }).text).toBe(
      "Homes and jobs are balanced",
    );
    expect(demand({ population: 11, housing: 11, jobs: 2 })).toEqual({
      needs: ["homes", "jobs"],
      text: "Homes are full · 9 people have no job",
    });
  });
});
