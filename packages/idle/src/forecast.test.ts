// The "where does it come from?" breakdown (forecastDay) must add up to what
// the next tick really does, in every kind of state: growing, hungry, full
// storage, used-up commons, passed rules and running events.

import { describe, expect, it } from "vitest";
import { BUILDABLE, GOODS, STORAGE_CAP, type Good } from "./content.ts";
import { mapOf, placementProblem } from "./economy.ts";
import { MAP_IDS, type CityId, type MapId } from "./map.ts";
import { project } from "./projection.ts";
import { createGame, reduce } from "./rules.ts";
import { forecastDay } from "./tick.ts";
import type { Actor, CityState, IdleState, Intent } from "./types.ts";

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

    // And the sources add up to it.
    const made = (good: Good) =>
      ledger.buildings.reduce((sum, group) => sum + (group.made[good] ?? 0), 0);
    expect(made("food") - ledger.food.eaten).toBeCloseTo(ledger.net.food, 3);
    for (const good of ["wood", "clay", "copper"] as const) {
      expect(made(good)).toBeCloseTo(ledger.net[good], 3);
    }
    expect(ledger.taxes.coins).toBeCloseTo(ledger.net.coins, 2);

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
    expect(ledger.happiness.before).toBe(before.happiness);
    expect(ledger.happiness.after).toBe(after.happiness);
    expect(ledger.people.before).toBe(before.population);
    expect(ledger.people.after).toBe(after.population);
    expect(ledger.people.growthAfter).toBe(after.growth);

    // The HUD's per-day numbers are the forecast's.
    const view = project(state, { kind: "teacher" }, 1, []).allCities?.find(
      (c) => c.id === id,
    );
    for (const key of ["coins", ...GOODS] as const) {
      expect(view?.income[key]).toBe(Math.round(ledger.net[key] * 100) / 100);
    }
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
});
