// The "where does it come from?" breakdown (forecastDay) must add up to what
// the next tick really does, in every kind of state: growing, hungry, full
// storage, used-up commons, passed rules and running events, and with every
// other system on at once (diminishing returns, adjacency and coverage, city
// policies, research, civic projects, goal rewards and locked land).

import { describe, expect, it } from "vitest";
import { BUILDABLE, GOODS, STORAGE_CAP, type Good } from "./content.ts";
import { mapOf, placementProblem } from "./economy.ts";
import { LAND_FIELDS, landProblem } from "./land.ts";
import { MAP_IDS, type CityId, type MapId } from "./map.ts";
import { project } from "./projection.ts";
import { createGame, reduce } from "./rules.ts";
import { forecastDay, type DayLedger } from "./tick.ts";
import type {
  Actor,
  Building,
  CityState,
  IdleState,
  Intent,
  ProjectState,
} from "./types.ts";

const teacher: Actor = { kind: "teacher" };
const system: Actor = { kind: "system" };

function apply(state: IdleState, actor: Actor, intent: Intent): IdleState {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  return result.state;
}

function tick(state: IdleState): IdleState {
  return apply(state, system, { type: "tick" });
}

// Builds the first affordable building, cycling through the build menu, so
// cities end up with a mix of everything.
function buildSomething(state: IdleState, id: CityId, turn: number) {
  const city = state.cities[id] as CityState;
  const map = mapOf(state);
  for (let i = 0; i < BUILDABLE.length; i++) {
    const kind = BUILDABLE[(turn + i) % BUILDABLE.length];
    if (!kind) continue;
    const tile = map
      .plotTiles(map.cityInfo(id))
      .find(({ x, y }) => placementProblem(map, city, kind, x, y) === null);
    if (tile) {
      return apply(
        state,
        { kind: "player", cityId: id },
        {
          type: "build",
          payload: { kind, x: tile.x, y: tile.y },
        },
      );
    }
  }
  return state;
}

// Checks every city's forecast against the tick that follows it.
function expectForecastMatchesTick(state: IdleState) {
  const ledgers = forecastDay(state);
  const next = tick(state);
  for (const id of state.cityIds) {
    const before = state.cities[id] as CityState;
    const after = next.cities[id] as CityState;
    const ledger = ledgers[id];
    if (!ledger) throw new Error(`no ledger for ${id}`);

    // The net change is exactly the tick's.
    expect(ledger.net.coins).toBe(
      Math.round((after.coins - before.coins) * 1000) / 1000,
    );
    for (const good of GOODS) {
      expect(ledger.net[good]).toBe(
        Math.round((after.goods[good] - before.goods[good]) * 1000) / 1000,
      );
    }

    // And the sources add up to it: buildings, food eaten, taxes, what the
    // city's policies cost, and goal rewards.
    const made = (good: Good) =>
      ledger.buildings.reduce((sum, group) => sum + (group.made[good] ?? 0), 0);
    const paid = ledger.rewards.paid;
    expect(made("food") + (paid.food ?? 0) - ledger.food.eaten).toBeCloseTo(
      ledger.net.food,
      3,
    );
    for (const good of ["wood", "clay", "copper"] as const) {
      expect(made(good) + (paid[good] ?? 0)).toBeCloseTo(ledger.net[good], 3);
    }
    const upkeep = ledger.taxes.upkeep.reduce((sum, p) => sum + p.amount, 0);
    expect(ledger.taxes.coins + upkeep + (paid.coins ?? 0)).toBeCloseTo(
      ledger.net.coins,
      2,
    );
    expect(after.goals.length - before.goals.length).toBe(
      ledger.rewards.goals.length,
    );

    // Every building is counted once, in a group that matches its status.
    expect(ledger.buildings.reduce((sum, g) => sum + g.count, 0)).toBe(
      before.buildings.length,
    );
    for (const group of ledger.buildings) {
      expect(
        after.buildings.filter(
          (b) => b.kind === group.kind && b.status === group.status,
        ).length,
      ).toBeGreaterThanOrEqual(group.count);
    }

    // Pollution, happiness and people end where the tick puts them.
    const p = ledger.pollution;
    expect(p.before).toBe(before.pollution);
    expect(p.after).toBe(after.pollution);
    expect(p.before + p.buildings - p.fades - p.parks).toBeCloseTo(p.after, 2);
    expect(p.fades).toBeCloseTo(p.before * p.fadeRate, 2);
    expect(ledger.happiness.before).toBe(before.happiness);
    expect(ledger.happiness.after).toBe(after.happiness);
    expect(ledger.people.before).toBe(before.population);
    expect(ledger.people.after).toBe(after.population);
    expect(ledger.people.growthAfter).toBe(after.growth);

    // The HUD's per-day numbers are the forecast's, and food also counts what
    // people go without.
    const view = project(state, { kind: "teacher" }, 1, []).allCities?.find(
      (c) => c.id === id,
    );
    for (const key of ["coins", ...GOODS] as const) {
      const missing =
        key === "food" ? ledger.food.wanted - ledger.food.eaten : 0;
      expect(view?.income[key]).toBe(
        Math.round((ledger.net[key] - missing) * 100) / 100,
      );
    }
    expect(view?.happinessFactors).toEqual(ledger.happiness.factors);
    expect(view?.forecast).toEqual(ledger);
  }
}

function withCity(
  state: IdleState,
  id: CityId,
  change: Partial<CityState>,
): IdleState {
  return {
    ...state,
    cities: {
      ...state.cities,
      [id]: { ...(state.cities[id] as CityState), ...change },
    },
  };
}

describe("forecastDay", () => {
  it.each(MAP_IDS as MapId[])(
    "matches the real tick through a whole game on %s",
    (mapId) => {
      let state = apply(createGame(5, mapId), teacher, { type: "start" });
      for (let turn = 0; turn < 240; turn++) {
        if (turn % 6 === 0) {
          for (const id of state.cityIds)
            state = buildSomething(state, id, turn);
        }
        if (turn % 20 === 0) expectForecastMatchesTick(state);
        state = tick(state);
      }
      expectForecastMatchesTick(state);
    },
  );

  it("matches when people are hungry, storage is full or nobody is happy", () => {
    let state = apply(createGame(3), teacher, { type: "start" });
    for (let turn = 0; turn < 12; turn++) {
      for (const id of state.cityIds) state = buildSomething(state, id, turn);
    }
    const [a, b, c] = state.cityIds as [CityId, CityId, CityId];
    // Only the town garden, and too many mouths for it.
    state = withCity(state, a, {
      goods: { food: 0.05, wood: 0, clay: 0, copper: 0 },
      population: 10,
      buildings: (state.cities[a] as CityState).buildings.filter(
        (building) => building.kind === "hall",
      ),
    });
    state = withCity(state, b, {
      goods: {
        food: STORAGE_CAP,
        wood: STORAGE_CAP,
        clay: STORAGE_CAP - 0.1,
        copper: STORAGE_CAP,
      },
    });
    state = withCity(state, c, { happiness: 5, growth: -0.98 });
    expectForecastMatchesTick(state);
    const ledgers = forecastDay(state);
    expect(ledgers[a]?.people.trend).toBe("hungry");
    expect(ledgers[b]?.storageFull).toContain("food");
    expect(ledgers[c]?.people.after).toBe(
      Math.max((state.cities[c]?.population ?? 1) - 1, 1),
    );
  });

  it("matches under every rule and event, and says which changed rates", () => {
    let state = apply(createGame(5), teacher, { type: "start" });
    for (let turn = 0; turn < 30; turn++) {
      for (const id of state.cityIds) state = buildSomething(state, id, turn);
      state = tick(state);
    }
    state = {
      ...state,
      policies: ["river-protection", "clean-air", "forest-reserve"],
      events: [
        { kind: "drought", untilTick: state.tick + 10 },
        { kind: "festival", untilTick: state.tick + 10 },
      ],
    };
    expectForecastMatchesTick(state);

    const groups = Object.values(forecastDay(state)).flatMap(
      (ledger) => ledger?.buildings ?? [],
    );
    const expected = {
      farm: "drought",
      "fishing-dock": "river-protection",
      "clay-pit": "clean-air",
      "copper-mine": "clean-air",
      "lumber-camp": "forest-reserve",
      "hunting-lodge": "forest-reserve",
    } as const;
    for (const group of groups.filter((g) => g.status === "ok")) {
      const modifier = expected[group.kind as keyof typeof expected];
      if (modifier) expect(group.modifiers).toEqual([modifier]);
      else expect(group.modifiers).toEqual([]);
    }
    const factors = Object.values(forecastDay(state)).map((ledger) =>
      ledger?.happiness.factors.map((f) => f.label),
    );
    for (const labels of factors) expect(labels).toContain("Festival");
  });

  it("matches when a used-up river stops the docks", () => {
    let state = apply(createGame(5), teacher, { type: "start" });
    for (let turn = 0; turn < 20; turn++) {
      for (const id of state.cityIds) state = buildSomething(state, id, 1);
      state = tick(state);
    }
    state = {
      ...state,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, stocks: { fish: 1.2 } },
      },
    };
    expectForecastMatchesTick(state);
    const empty = Object.values(forecastDay(state)).flatMap((ledger) =>
      (ledger?.buildings ?? []).filter((g) => g.status === "commons-empty"),
    );
    expect(empty.length).toBeGreaterThan(0);
  });

  it("matches with every system on, and names every change", () => {
    let state = apply(createGame(5), teacher, { type: "start" });
    for (let turn = 0; turn < 40; turn++) {
      for (const id of state.cityIds) state = buildSomething(state, id, turn);
      state = tick(state);
    }
    const [a, b, c, d] = state.cityIds as [CityId, CityId, CityId, CityId];

    // City a: five more farms side by side (diminishing returns from the
    // 4th, and farms next door share tools), its Library and Monument
    // finished, green and civic research learned, quiet nights and low
    // taxes on.
    state = withCity(state, a, { land: LAND_FIELDS.length });
    const farms = [];
    for (let i = 0; i < 5; i++) {
      const spot = freeTile(state, a, farms);
      farms.push({
        id: `extra-farm-${i}`,
        kind: "farm" as const,
        ...spot,
        level: 1,
        running: true,
        status: "ok" as const,
        lastOutput: {},
      });
    }
    state = withCity(state, a, {
      buildings: [...(state.cities[a] as CityState).buildings, ...farms],
      population: 40,
      cityPolicies: ["quiet-nights", "low-taxes"],
    });
    // City b: industry research, the renewable subsidy, fishing limits and
    // high taxes, with coins to pay, and its farm goal not yet paid.
    const cityB = state.cities[b] as CityState;
    const hasFarm = cityB.buildings.some(
      (building) => building.kind === "farm",
    );
    state = withCity(state, b, {
      coins: 500,
      cityPolicies: ["renewable-subsidy", "fishing-limits", "high-taxes"],
      goals: cityB.goals.filter((goal) => goal !== "first-farm"),
      buildings: hasFarm
        ? cityB.buildings
        : [
            ...cityB.buildings,
            { ...(farms[0] as Building), id: "b-farm", ...freeTile(state, b) },
          ],
    });
    // City c keeps only its home land open.
    state = withCity(state, c, { land: 0 });
    const done = (id: ProjectState["id"], owner: CityId | null) => ({
      id,
      owner,
      paid: {},
      shares: {},
      completedTick: 1,
    });
    state = {
      ...state,
      projects: [
        done("library", a),
        done("monument", a),
        done("transit-line", null),
        done("water-treatment", null),
      ],
      research: {
        [a]: {
          done: [
            "clean-kilns",
            "careful-harvest",
            "public-health",
            "night-school",
          ],
          current: null,
        },
        [b]: { done: ["steam-engines", "big-nets"], current: null },
        [d]: {
          done: ["steam-engines"],
          current: { id: "big-nets", doneTick: state.tick + 1 },
        },
      },
    };
    expectForecastMatchesTick(state);

    const ledgers = forecastDay(state);
    const ledgerA = ledgers[a] as DayLedger;
    const ledgerB = ledgers[b] as DayLedger;
    const sources = (
      ledger: DayLedger,
      what: "effects" | "pollutionEffects" | "takeEffects",
    ) => ledger.buildings.flatMap((group) => group[what].map((e) => e.source));
    const outputA = sources(ledgerA, "effects");
    expect(outputA).toContain("Library");
    expect(outputA).toContain("Night School");
    expect(outputA.some((s) => s.startsWith("Less output"))).toBe(true);
    expect(outputA.some((s) => s.startsWith("Farm next door"))).toBe(true);
    const farmGroup = ledgerA.buildings.find(
      (group) => group.kind === "farm" && group.status === "ok",
    );
    // Only the 4th farm on is cut, so the line says how many it touched.
    const cut = farmGroup?.effects.filter((e) => e.source.startsWith("Less"));
    expect(cut?.reduce((sum, e) => sum + e.count, 0)).toBeLessThan(
      farmGroup?.count ?? 0,
    );
    expect(ledgerA.happiness.factors.map((f) => f.label)).toEqual(
      expect.arrayContaining([
        "Town Monument",
        "Public Health",
        "Quiet nights",
        "Low taxes",
      ]),
    );
    expect(ledgerA.taxes.rate).toBe(0.6);
    expect(ledgerB.taxes.rate).toBe(1.4);
    expect(ledgerA.pollution.fadeRate).toBe(0.08);
    expect(ledgerA.pollution.runoffReaches).toBe(0);
    expect(ledgerB.rewards.goals).toEqual(["first-farm"]);
    expect(ledgerB.rewards.paid.food).toBeGreaterThan(0);
    const working = (ledger: DayLedger, kinds: string[]) =>
      ledger.buildings.some(
        (group) => kinds.includes(group.kind) && group.status === "ok",
      );
    if (working(ledgerB, ["clay-pit", "copper-mine"])) {
      expect(sources(ledgerB, "effects")).toContain("Steam Engines");
      expect(ledgerB.taxes.upkeep.map((p) => p.source)).toEqual([
        "Renewable subsidy",
      ]);
      expect(sources(ledgerB, "pollutionEffects")).toContain(
        "Renewable subsidy",
      );
    }
    if (working(ledgerB, ["fishing-dock"]))
      expect(sources(ledgerB, "takeEffects")).toContain("Fishing limits");
    // Research that finishes during this tick changes nothing before it.
    expect(sources(ledgers[d] as DayLedger, "effects")).not.toContain(
      "Big Nets and Saws",
    );
  });
});

// A free cell on a city's open land, skipping `taken` too.
function freeTile(
  state: IdleState,
  id: CityId,
  taken: { x: number; y: number }[] = [],
): { x: number; y: number } {
  const map = mapOf(state);
  const city = state.cities[id] as CityState;
  const used = [...city.buildings, ...taken];
  const tile = map
    .plotTiles(map.cityInfo(id))
    .find(
      ({ x, y }) =>
        !landProblem(map, city, x, y) &&
        !used.some((building) => building.x === x && building.y === y),
    );
  if (!tile) throw new Error(`no free tile in ${id}`);
  return { x: tile.x, y: tile.y };
}
