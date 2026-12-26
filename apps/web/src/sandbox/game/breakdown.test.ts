import { describe, expect, it } from "vitest";
import {
  GOODS,
  createGame,
  mapOf,
  placementProblem,
  project,
  reduce,
  type Actor,
  type BuildableKind,
  type CityState,
  type IdleState,
  type Intent,
  type PrivateCity,
} from "@cs/idle";
import { breakdownFor, signed, type StatId } from "./breakdown";

const green: Actor = { kind: "player", cityId: "green" };

function apply(state: IdleState, actor: Actor, intent: Intent): IdleState {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  return result.state;
}

function build(state: IdleState, kind: BuildableKind): IdleState {
  const map = mapOf(state);
  const city = state.cities.green as CityState;
  const tile = map
    .plotTiles(map.cityInfo("green"))
    .find(({ x, y }) => placementProblem(map, city, kind, x, y) === null);
  if (!tile) throw new Error(`nowhere to build a ${kind}`);
  return apply(state, green, {
    type: "build",
    payload: { kind, x: tile.x, y: tile.y },
  });
}

function rich(state: IdleState): IdleState {
  return {
    ...state,
    cities: {
      ...state.cities,
      green: {
        ...(state.cities.green as CityState),
        coins: 1000,
        goods: { food: 60, wood: 100, clay: 100, copper: 0 },
        // Every field of land open, so the test can build anywhere.
        land: 2,
      },
    },
  };
}

function view(state: IdleState): PrivateCity {
  const city = project(
    state,
    { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
    1,
    [],
  ).myCity;
  if (!city) throw new Error("no city");
  return city;
}

// A green city with farms, a clay pit, a mine, a park and more workplaces
// than people, a few days in.
function busyCity(): IdleState {
  let state = rich(
    apply(createGame(3), { kind: "teacher" }, { type: "start" }),
  );
  for (const kind of [
    "farm",
    "farm",
    "clay-pit",
    "copper-mine",
    "park",
    "lumber-camp",
    "farm",
  ] as const) {
    state = build(state, kind);
  }
  for (let i = 0; i < 5; i++)
    state = apply(state, { kind: "system" }, { type: "tick" });
  return state;
}

const sum = (values: (number | undefined)[]) =>
  values.reduce<number>((total, value) => total + (value ?? 0), 0);

describe("breakdownFor", () => {
  it("adds up to the same per-day change the strip shows", () => {
    const city = view(busyCity());
    const stats: Exclude<StatId, "people" | "happiness">[] = [
      "coins",
      ...GOODS,
      "pollution",
    ];
    for (const stat of stats) {
      const breakdown = breakdownFor(stat, city, "running");
      const total = sum([
        ...breakdown.adds.map((line) => line.amount),
        ...breakdown.takes.map((line) => line.amount),
      ]);
      expect(breakdown.net).toBeDefined();
      expect(total).toBeCloseTo(breakdown.net ?? NaN, 2);
      if (stat !== "pollution") {
        expect(Math.round((breakdown.net ?? 0) * 100) / 100).toBe(
          city.income[stat],
        );
      }
    }
  });

  it("groups food by building, counts people eating and names idle buildings", () => {
    const city = view(busyCity());
    const food = breakdownFor("food", city, "running");
    expect(food.adds.map((line) => line.text)).toContain("Town Hall garden");
    expect(
      breakdownFor("wood", city, "running").adds.map((line) => line.text),
    ).toContain("Town Hall woodlot");
    expect(food.adds.some((line) => /^\d Farms?$/.test(line.text))).toBe(true);
    expect(food.takes[0]?.text).toBe(`Eaten by ${city.population} people`);
    expect(food.takes[0]?.amount).toBeCloseTo(-city.population * 0.1, 3);
    // Four people can't run six workplaces.
    const idle = [
      ...food.idle,
      ...breakdownFor("wood", city, "running").idle,
      ...breakdownFor("copper", city, "running").idle,
    ];
    expect(idle.length).toBeGreaterThan(0);
    expect(idle[0]?.notes).toEqual(["Not enough people to work there."]);
  });

  it("explains pollution: who makes it, what clears it, and runoff", () => {
    const city = view(busyCity());
    const pollution = breakdownFor("pollution", city, "running");
    expect(pollution.adds.length).toBeGreaterThan(0);
    expect(pollution.takes.map((line) => line.text)).toEqual(
      expect.arrayContaining(["Clears by itself", "Cleaned by 1 Park"]),
    );
  });

  it("lists every happiness reason and where it's heading", () => {
    const city = view(busyCity());
    const happy = breakdownFor("happiness", city, "running");
    const reasons = [...happy.adds, ...happy.takes];
    expect(reasons.length).toBe(city.forecast.happiness.factors.length);
    expect(reasons.map((line) => line.text)).toContain("Starting point");
    expect(happy.summary).toMatch(/^Happiness is \d+/);
  });

  it("says which rule or event changed a building", () => {
    const state = busyCity();
    const city = view({
      ...state,
      events: [{ kind: "drought", untilTick: state.tick + 10 }],
      policies: ["clean-air"],
    });
    const farms = breakdownFor("food", city, "running").adds.filter((line) =>
      /Farm/.test(line.text),
    );
    expect(farms.flatMap((line) => line.notes)).toContain(
      "Drought: Farms grow half as much food for a while.",
    );
    const clay = breakdownFor("clay", city, "running").adds[0];
    expect(clay?.notes.join(" ")).toContain("Clean Air Act:");
  });

  it("explains people growing, full homes and a paused game", () => {
    const city = view(busyCity());
    const people = breakdownFor("people", city, "paused");
    expect(people.notes[0]).toMatch(/paused/);
    expect(people.adds[0]?.text).toBe(`Homes for ${city.housing}`);
    const full = view({
      ...busyCity(),
      cities: {
        ...busyCity().cities,
        green: {
          ...(busyCity().cities.green as CityState),
          population: 6,
          happiness: 70,
        },
      },
    });
    expect(breakdownFor("people", full, "running").summary).toMatch(
      /home is full/,
    );
  });

  it("names every system's change and still adds up", () => {
    const state = busyCity();
    const green = state.cities.green as CityState;
    const done = (id: "library" | "transit-line" | "water-treatment") => ({
      id,
      owner: id === "library" ? ("green" as const) : null,
      paid: {},
      shares: {},
      completedTick: 1,
    });
    const city = view({
      ...state,
      cities: {
        ...state.cities,
        green: {
          ...green,
          population: 12,
          cityPolicies: ["renewable-subsidy", "high-taxes"],
          // Its first goal isn't paid yet, so today's tick pays it.
          goals: green.goals.filter((goal) => goal !== "first-farm"),
        },
      },
      projects: [
        done("library"),
        done("transit-line"),
        done("water-treatment"),
      ],
      research: {
        green: { done: ["steam-engines", "public-health"], current: null },
      },
    });
    const notes = (stat: StatId) =>
      breakdownFor(stat, city, "running").adds.flatMap((line) => line.notes);
    expect(notes("food").join(" ")).toContain("Library: +10%");
    expect(notes("clay").join(" ")).toContain("Steam Engines: +25%");
    expect(notes("pollution").join(" ")).toContain("Renewable subsidy: −40%");
    const coins = breakdownFor("coins", city, "running");
    expect(coins.adds[0]?.notes.join(" ")).toContain(
      "High taxes: taxes bring in +40%",
    );
    expect(coins.takes.map((line) => line.text)).toEqual(["Renewable subsidy"]);
    const food = breakdownFor("food", city, "running");
    expect(food.adds.map((line) => line.text)).toContain(
      "Goal reward: First Harvest",
    );
    const pollution = breakdownFor("pollution", city, "running");
    expect(pollution.takes[0]?.notes.join(" ")).toContain("Transit Line");
    expect(
      breakdownFor("happiness", city, "running").adds.map((l) => l.text),
    ).toContain("Public Health");
    for (const stat of ["coins", ...GOODS, "pollution"] as const) {
      const breakdown = breakdownFor(stat, city, "running");
      const total = sum([
        ...breakdown.adds.map((line) => line.amount),
        ...breakdown.takes.map((line) => line.amount),
      ]);
      expect(total, stat).toBeCloseTo(breakdown.net ?? NaN, 2);
    }
  });

  it("formats signed amounts with a real minus sign", () => {
    expect(signed(1.5)).toBe("+1.5");
    expect(signed(-0.4)).toBe("−0.4");
    expect(signed(0.001)).toBe("0");
  });
});
