import { describe, expect, it } from "vitest";
import {
  BUILDABLE,
  BUILDINGS,
  CITY_POLICY_IDS,
  GOALS,
  GOODS,
  LEVEL_OUTPUT,
  LEVEL_POLLUTION,
  PROJECTS,
  PROJECT_IDS,
  RESEARCH,
  RESEARCH_IDS,
  STORAGE_CAP,
  buildingRates,
  createGame,
  mapOf,
  placementProblem,
  project,
  reduce,
  type Actor,
  type BuildableKind,
  type Building,
  type CityState,
  type IdleState,
  type Intent,
  type PolicyId,
  type PrivateCity,
  type ProjectState,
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

// Many different cities: every building kind, level and class rule, every
// legal mix of city policies, paused and unstaffed buildings, empty and full
// stores, finished civic projects, learned research, and goals about to be
// reached. Picks are pseudo-random but the same
// on every run.
function manyStates(count: number): IdleState[] {
  let seed = 7;
  const pick = <T>(options: readonly T[]): T => {
    seed = (seed * 48271) % 2147483647;
    return options[seed % options.length] as T;
  };
  const started = apply(createGame(3), { kind: "teacher" }, { type: "start" });
  const map = mapOf(started);
  const plot = map.plotTiles(map.cityInfo("green"));
  const rules: PolicyId[] = [
    "river-protection",
    "clean-air",
    "forest-reserve",
    "park-fund",
  ];
  return Array.from({ length: count }, (_, i) => {
    const green = started.cities.green as CityState;
    const buildings: Building[] = [...green.buildings];
    for (const { x, y } of plot) {
      if (buildings.some((b) => b.x === x && b.y === y) || pick([0, 0, 1]))
        continue;
      const kind = pick(
        // Every third city leans on one kind, for diminishing returns.
        i % 3 ? BUILDABLE : [BUILDABLE[i % BUILDABLE.length] ?? "farm", "farm"],
      ) as BuildableKind;
      const needs = BUILDINGS[kind].needs;
      if (needs && !map.neighborOfKind(x, y, needs)) continue;
      const running = pick([true, true, true, false]);
      buildings.push({
        id: `m${buildings.length}`,
        kind,
        x,
        y,
        level: pick([1, 1, 2, 3]),
        running,
        status: running ? "ok" : "stopped",
        lastOutput: {},
      });
    }
    const store = () => pick([0, 0.3, 20, 80.5, STORAGE_CAP - 4, STORAGE_CAP]);
    return {
      ...started,
      tick: i,
      policies: rules.filter(() => pick([false, false, true])),
      projects: PROJECT_IDS.filter(() => pick([false, false, true])).map(
        (id): ProjectState => ({
          id,
          owner: PROJECTS[id].scope === "city" ? "green" : null,
          paid: {},
          shares: {},
          completedTick: 1,
        }),
      ),
      research: {
        green: {
          done: RESEARCH_IDS.filter(() => pick([false, true])),
          current: null,
        },
      },
      events: pick([[], [{ kind: "drought" as const, untilTick: i + 9 }]]),
      cities: {
        ...started.cities,
        green: {
          ...green,
          coins: pick([0, 0.4, 12, 500]),
          goods: {
            food: store(),
            wood: store(),
            clay: store(),
            copper: store(),
          },
          population: pick([1, 9, 10, 19, 24, 40]),
          growth: pick([-0.97, 0, 0.5, 0.97]),
          happiness: pick([5, 45, 70, 95]),
          pollution: pick([0, 3, 14]),
          buildings,
          goals: pick([[], ["first-farm", "ten-people"]] as const).slice(),
          // Each set of policies in turn, never both tax policies.
          cityPolicies: CITY_POLICY_IDS.filter(
            (id, bit) =>
              (i >> bit) & 1 && !(id === "high-taxes" && (i >> 3) & 1),
          ),
        },
      },
    };
  });
}

describe("breakdown lines in many different cities", () => {
  const states = manyStates(320);

  it("add up to what the next tick really does", () => {
    const seen = new Set<string>();
    for (const state of states) {
      const before = state.cities.green as CityState;
      const after = apply(state, { kind: "system" }, { type: "tick" }).cities
        .green as CityState;
      const city = view(state);
      const real: Record<Exclude<StatId, "people" | "happiness">, number> = {
        coins: after.coins - before.coins,
        food: after.goods.food - before.goods.food,
        wood: after.goods.wood - before.goods.wood,
        clay: after.goods.clay - before.goods.clay,
        copper: after.goods.copper - before.goods.copper,
        pollution: after.pollution - before.pollution,
      };
      for (const stat of Object.keys(real) as (keyof typeof real)[]) {
        const { adds, takes, net } = breakdownFor(stat, city, "running");
        const lines = sum([...adds, ...takes].map((line) => line.amount));
        // Each amount is rounded to 3 decimals, so allow for a few of them.
        expect(Math.abs(lines - real[stat])).toBeLessThan(0.003);
        expect(net).toBeCloseTo(real[stat], 6);
        for (const line of adds) if (line.icon === "🏆") seen.add(line.text);
      }
      const happy = breakdownFor("happiness", city, "running");
      expect(happy.net).toBeCloseTo(after.happiness - before.happiness, 6);
      for (const id of before.cityPolicies ?? []) seen.add(id);
      for (const b of after.buildings) seen.add(`${b.kind} ${b.status}`);
    }
    // The cities really do cover every policy, kind and kind of reward.
    for (const id of CITY_POLICY_IDS) expect(seen).toContain(id);
    for (const kind of BUILDABLE) expect(seen).toContain(`${kind} ok`);
    for (const goal of ["first-farm", "ten-people", "first-park"] as const)
      expect(seen).toContain(`Goal reward: ${GOALS[goal].name}`);
  });

  it("name every cause of a building's numbers", () => {
    const rule = {
      "river-protection": { goods: 0.5, pollution: 1 },
      "clean-air": { goods: 0.75, pollution: 0.5 },
      "forest-reserve": { goods: 0.5, pollution: 1 },
      drought: { goods: 0.5, pollution: 1 },
    };
    // Projects and research add up; everything else multiplies.
    const adding = new Set(
      [...Object.values(PROJECTS), ...Object.values(RESEARCH)].map(
        (def) => def.name,
      ),
    );
    const times = (effects: { source: string; percent: number }[]) => {
      let product = 1;
      let sum = 1;
      for (const { source, percent } of effects) {
        if (adding.has(source)) sum += percent / 100;
        else product *= 1 + percent / 100;
      }
      return product * Math.max(sum, 0);
    };
    for (const state of states) {
      for (const b of (state.cities.green as CityState).buildings) {
        const rates = buildingRates(state, b);
        const def = BUILDINGS[b.kind];
        const bonus = rates.bonusActive ? def.bonus : undefined;
        const goods =
          (LEVEL_OUTPUT[b.level - 1] ?? 1) *
          rates.modifiers.reduce((p, m) => p * rule[m].goods, 1) *
          times(rates.effects);
        for (const good of GOODS)
          expect(rates.output[good] ?? 0).toBeCloseTo(
            ((def.output?.[good] ?? 0) + (bonus?.output[good] ?? 0)) * goods,
            2,
          );
        const pollution =
          (LEVEL_POLLUTION[b.level - 1] ?? 1) *
          rates.modifiers.reduce((p, m) => p * rule[m].pollution, 1) *
          times(rates.pollutionEffects);
        expect(rates.pollution).toBeCloseTo(
          Math.max((def.pollution ?? 0) + (bonus?.pollution ?? 0), 0) *
            pollution,
          2,
        );
      }
    }
  });
});

describe("breakdown wording", () => {
  // Green City with these buildings and changes, one tick from now.
  const green = (
    cells: [BuildableKind, number, number][],
    change: Partial<CityState>,
  ) => {
    const state = apply(createGame(3), { kind: "teacher" }, { type: "start" });
    const city = state.cities.green as CityState;
    const buildings = cells.map(([kind, x, y], i): Building => ({
      id: `w${i}`,
      kind,
      x,
      y,
      level: 1,
      running: true,
      status: "ok",
      lastOutput: {},
    }));
    return view({
      ...state,
      cities: {
        ...state.cities,
        green: {
          ...city,
          ...change,
          buildings: [...city.buildings, ...buildings],
        },
      },
    });
  };
  it("puts farms cut by the same amount on one line", () => {
    const farms = green(
      [
        ["farm", 11, 0],
        ["farm", 12, 0],
        ["farm", 11, 2],
        ["farm", 12, 3],
        ["farm", 10, 3],
      ],
      { population: 20 },
    );
    expect(
      breakdownFor("food", farms, "running").adds.find((line) =>
        /5 Farms/.test(line.text),
      )?.notes,
    ).toContain("Less output: you have many farms: −15% (2 of 5)");
  });

  it("shows a goal reward as a one-time line", () => {
    const city = green([["house", 12, 0]], { population: 9, growth: 0.97 });
    const wood = breakdownFor("wood", city, "running");
    expect(wood.adds.map((line) => [line.text, line.amount])).toEqual([
      ["Goal reward: Growing Town", 15],
    ]);
    expect(wood.netLabel).toBe("Next day");
    expect(wood.summary).toBe(
      "Wood changes by +15 the next day, with a one-time goal reward.",
    );
    // The same city: someone arrives on the next day, not in 20.
    expect(breakdownFor("people", city, "running").notes).toContain(
      "Next new person in about 1 day.",
    );
  });

  it("says people go without food when the store is empty", () => {
    const city = green([], {
      population: 10,
      goods: { food: 0, wood: 0, clay: 0, copper: 0 },
    });
    expect(breakdownFor("food", city, "running").summary).toBe(
      "There isn't enough food: people go without 0.5 a day.",
    );
    expect(city.income.food).toBe(-0.5);
  });
});
