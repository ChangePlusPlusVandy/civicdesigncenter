// The economy curve (docs/IDLE-PROTOTYPE.md §Growing a city): rising
// cost, diminishing returns, milestone rewards and "Upgrade all".

import { describe, expect, it } from "vitest";
import { catalogProblem, clientIntentSchema } from "./catalog.ts";
import {
  BUILDINGS,
  COST_GROWTH,
  GOALS,
  SOFT_CAP,
  STORAGE_CAP,
} from "./content.ts";
import {
  buildCost,
  buildingRates,
  softCapEffect,
  softCapFactor,
  upgradeAllPlan,
  upgradeCost,
} from "./economy.ts";
import { checkGoals } from "./goals.ts";
import { LAND_FIELDS } from "./land.ts";
import { createGame, reduce } from "./rules.ts";
import type {
  Actor,
  Building,
  CityState,
  GameEvent,
  IdleState,
  Intent,
} from "./types.ts";

const teacher: Actor = { kind: "teacher" };
const green: Actor = { kind: "player", cityId: "green" };

function step(
  state: IdleState,
  actor: Actor,
  intent: Intent,
): { state: IdleState; events: GameEvent[] } {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  for (const event of result.events)
    expect(catalogProblem(event, "accepted")).toBeNull();
  return { state: result.state, events: result.events };
}

function errorOf(state: IdleState, intent: Intent) {
  const result = reduce(state, green, intent);
  return result.ok ? null : result.error.code;
}

function city(state: IdleState): CityState {
  return state.cities.green as CityState;
}

function withGreen(state: IdleState, change: Partial<CityState>): IdleState {
  return {
    ...state,
    cities: { ...state.cities, green: { ...city(state), ...change } },
  };
}

// With all of Green's land open (land.ts), so tests can build anywhere on
// its plot.
function running(): IdleState {
  const state = step(createGame(5), teacher, { type: "start" }).state;
  return withGreen(state, { land: LAND_FIELDS.length });
}

// Green City's plot is x 9–12, y 0–3 with the hall at (10, 1). These cells
// are a checkerboard, so no two farms touch (no adjacency effects), and
// none is next to the river (no terrain bonus).
const DRY = [
  [10, 0],
  [12, 0],
  [11, 1],
  [10, 2],
  [12, 2],
  [9, 3],
  [11, 3],
] as const;

function farm(i: number, level = 1, running = true): Building {
  const [x, y] = DRY[i] as readonly [number, number];
  return {
    id: `f${i}`,
    kind: "farm",
    x,
    y,
    level,
    running,
    status: running ? "ok" : "stopped",
    lastOutput: {},
  };
}

function withFarms(state: IdleState, farms: Building[]): IdleState {
  return withGreen(state, {
    buildings: [...city(state).buildings, ...farms],
  });
}

describe("rising cost", () => {
  it("prices each extra building of a kind ×1.15, rounded up", () => {
    expect(COST_GROWTH).toBe(1.15);
    const state = running();
    expect(buildCost(city(state), "farm")).toEqual(BUILDINGS.farm.cost);
    const two = withFarms(state, [farm(0)]);
    // 20 × 1.15 = 23 coins, 5 × 1.15 = 5.75 → 6 wood.
    expect(buildCost(city(two), "farm")).toEqual({ coins: 23, wood: 6 });
    const three = withFarms(state, [farm(0), farm(1)]);
    // × 1.3225: 26.45 → 27 coins, 6.6125 → 7 wood.
    expect(buildCost(city(three), "farm")).toEqual({ coins: 27, wood: 7 });
    // Other kinds keep their list price.
    expect(buildCost(city(three), "park")).toEqual(BUILDINGS.park.cost);
  });

  it("charges the rising price, logs it, and refuses what the city can't pay", () => {
    let state = withGreen(running(), {
      coins: 43,
      goods: { food: 20, wood: 20, clay: 10, copper: 0 },
    });
    const first = step(state, green, {
      type: "build",
      payload: { kind: "farm", x: 11, y: 0 },
    });
    expect(first.events[0]?.payload.cost).toEqual({ coins: 20, wood: 5 });
    state = first.state;
    expect(city(state).coins).toBe(23);
    const second = step(state, green, {
      type: "build",
      payload: { kind: "farm", x: 12, y: 0 },
    });
    expect(second.events[0]?.payload.cost).toEqual({ coins: 23, wood: 6 });
    // The third farm costs 27 coins; the city has none left.
    expect(
      errorOf(second.state, {
        type: "build",
        payload: { kind: "farm", x: 11, y: 1 },
      }),
    ).toBe("CANT_AFFORD");
  });

  it("drops back when a building is removed", () => {
    const state = withFarms(running(), [farm(0), farm(1)]);
    const after = step(state, green, {
      type: "demolish",
      payload: { buildingId: "f1" },
    }).state;
    expect(buildCost(city(after), "farm")).toEqual({ coins: 23, wood: 6 });
  });
});

describe("diminishing returns", () => {
  it("makes the 4th–6th working copy 85% and the 7th and later 70%", () => {
    expect(SOFT_CAP).toEqual([
      { from: 4, factor: 0.85 },
      { from: 7, factor: 0.7 },
    ]);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(softCapFactor)).toEqual([
      1, 1, 1, 0.85, 0.85, 0.85, 0.7, 0.7,
    ]);
    const state = withFarms(
      running(),
      Array.from({ length: 7 }, (_, i) => farm(i)),
    );
    const food = city(state)
      .buildings.filter((b) => b.kind === "farm")
      .map((b) => buildingRates(state, b).output.food);
    expect(food).toEqual([1, 1, 1, 0.85, 0.85, 0.85, 0.7]);
  });

  it("explains itself on the building", () => {
    const state = withFarms(
      running(),
      Array.from({ length: 4 }, (_, i) => farm(i)),
    );
    const fourth = city(state).buildings.find((b) => b.id === "f3");
    expect(fourth && softCapEffect(city(state), fourth)).toEqual({
      source: "Less output: you have many farms (this is your 4th)",
      percent: -15,
      shared: "Less output: you have many farms",
    });
    expect(fourth && buildingRates(state, fourth).effects).toEqual([
      {
        source: "Less output: you have many farms (this is your 4th)",
        percent: -15,
        shared: "Less output: you have many farms",
      },
    ]);
    const first = city(state).buildings.find((b) => b.id === "f0");
    expect(first && softCapEffect(city(state), first)).toBeNull();
  });

  it("counts only buildings that are switched on, in build order", () => {
    // The 2nd farm is stopped, so the 4th farm is only the 3rd working one.
    const state = withFarms(running(), [
      farm(0),
      farm(1, 1, false),
      farm(2),
      farm(3),
    ]);
    const fourth = city(state).buildings.find((b) => b.id === "f3");
    expect(fourth && buildingRates(state, fourth).output.food).toBe(1);
  });

  it("applies on top of the level multiplier and during a tick", () => {
    let state = withGreen(
      withFarms(
        running(),
        Array.from({ length: 4 }, (_, i) => farm(i, 2)),
      ),
      { population: 10 },
    );
    state = step(state, { kind: "system" }, { type: "tick" }).state;
    const made = city(state)
      .buildings.filter((b) => b.kind === "farm")
      .map((b) => b.lastOutput.food);
    expect(made).toEqual([2, 2, 2, 1.7]);
  });

  it("leaves homes, parks and the hall alone", () => {
    const houses: Building[] = DRY.slice(0, 5).map(([x, y], i) => ({
      id: `h${i}`,
      kind: "house",
      x,
      y,
      level: 1,
      running: true,
      status: "ok",
      lastOutput: {},
    }));
    const state = withGreen(running(), {
      buildings: [...city(running()).buildings, ...houses],
    });
    for (const building of city(state).buildings)
      expect(softCapEffect(city(state), building)).toBeNull();
  });
});

describe("milestone rewards", () => {
  it("states a reward for every goal", () => {
    for (const goal of Object.values(GOALS)) {
      const total = Object.values(goal.reward).reduce(
        (sum, n) => sum + (n ?? 0),
        0,
      );
      expect(total).toBeGreaterThan(0);
    }
  });

  it("pays the reward once, with the goal, and logs it", () => {
    const state = running();
    const built = step(state, green, {
      type: "build",
      payload: { kind: "farm", x: 11, y: 0 },
    });
    const goal = built.events.find((e) => e.type === "goal.achieved");
    expect(goal?.payload).toEqual({
      goal: "first-farm",
      reward: GOALS["first-farm"].reward,
    });
    expect(city(built.state).goods.food).toBe(
      city(state).goods.food + (GOALS["first-farm"].reward.food ?? 0),
    );
    // A second farm reaches nothing new and pays nothing.
    const again = step(built.state, green, {
      type: "build",
      payload: { kind: "farm", x: 12, y: 0 },
    });
    expect(again.events.some((e) => e.type === "goal.achieved")).toBe(false);
    expect(city(again.state).goods.food).toBe(city(built.state).goods.food);
  });

  it("never fills storage past the cap, and logs only what fit", () => {
    const state = withGreen(running(), {
      goods: { food: STORAGE_CAP - 2.5, wood: 20, clay: 10, copper: 0 },
      buildings: [...city(running()).buildings, farm(0)],
    });
    const checked = checkGoals(city(state));
    expect(checked.city.goods.food).toBe(STORAGE_CAP);
    expect(checked.events[0]?.payload).toEqual({
      goal: "first-farm",
      reward: { food: 2.5 },
    });
    for (const event of checked.events)
      expect(catalogProblem(event, "accepted")).toBeNull();
  });

  // EVENTS §7.3: `reward` is the bundle paid, not the goal's full reward.
  it("logs only the part of the reward that fit in storage", () => {
    const state = withGreen(running(), {
      goods: { food: 148, wood: 20, clay: 10, copper: 0 },
      buildings: [...city(running()).buildings, farm(0)],
    });
    const checked = checkGoals(city(state));
    const goal = checked.events.find((e) => e.type === "goal.achieved");
    expect(goal?.payload).toEqual({ goal: "first-farm", reward: { food: 2 } });
    expect(catalogProblem(goal!, "accepted")).toBeNull();
  });

  it("logs part of a unit when storage held a part", () => {
    const state = withGreen(running(), {
      goods: { food: 147.5, wood: 20, clay: 10, copper: 0 },
      buildings: [...city(running()).buildings, farm(0)],
    });
    const goal = checkGoals(city(state)).events[0]!;
    expect(goal.payload).toEqual({ goal: "first-farm", reward: { food: 2.5 } });
    expect(catalogProblem(goal, "accepted")).toBeNull();
  });

  it("still reaches the goal when storage is full, paying nothing", () => {
    const state = withGreen(running(), {
      goods: { food: STORAGE_CAP, wood: 20, clay: 10, copper: 0 },
      buildings: [...city(running()).buildings, farm(0)],
    });
    const checked = checkGoals(city(state));
    expect(checked.city.goals).toContain("first-farm");
    expect(checked.events[0]?.payload).toEqual({
      goal: "first-farm",
      reward: {},
    });
  });
});

// The intent a student sends: every farm at the level they see now.
function upgradeAll(state: IdleState): Intent {
  return {
    type: "upgradeAll",
    payload: {
      kind: "farm",
      expected: city(state)
        .buildings.filter((b) => b.kind === "farm")
        .map((b) => ({ buildingId: b.id, level: b.level })),
    },
  };
}

describe("upgrade all", () => {
  it("previews the lowest levels first and only what the city can pay", () => {
    const farms = [farm(0, 2), farm(1), farm(2), farm(3, 3)];
    const level2 = upgradeCost("farm", 2);
    // Enough for exactly two level-2 upgrades.
    const state = withGreen(withFarms(running(), farms), {
      coins: (level2.coins ?? 0) * 2,
      goods: {
        food: 0,
        wood: (level2.wood ?? 0) * 2,
        clay: 0,
        copper: (level2.copper ?? 0) * 2,
      },
    });
    const plan = upgradeAllPlan(city(state), "farm");
    expect(plan.buildings.map((b) => b.id)).toEqual(["f1", "f2"]);
    expect(plan.cost).toEqual({
      coins: (level2.coins ?? 0) * 2,
      wood: (level2.wood ?? 0) * 2,
      copper: (level2.copper ?? 0) * 2,
    });
  });

  it("upgrades them in one action and logs one event with the count", () => {
    const state = withGreen(withFarms(running(), [farm(0), farm(1), farm(2)]), {
      coins: 1000,
      goods: { food: 20, wood: 100, clay: 100, copper: 100 },
    });
    const intent = upgradeAll(state);
    expect(clientIntentSchema.safeParse(intent).success).toBe(true);
    const { state: after, events } = step(state, green, intent);
    expect(
      city(after)
        .buildings.filter((b) => b.kind === "farm")
        .map((b) => b.level),
    ).toEqual([2, 2, 2]);
    const logged = events.filter((e) => e.type === "building.upgraded_all");
    expect(logged).toHaveLength(1);
    expect(logged[0]?.payload).toMatchObject({ kind: "farm", count: 3 });
    const cost = upgradeCost("farm", 2);
    expect(city(after).coins).toBe(1000 - (cost.coins ?? 0) * 3);
    expect(city(after).goods.copper).toBe(100 - (cost.copper ?? 0) * 3);
  });

  it("pays once when two teammates press it together", () => {
    const state = withGreen(withFarms(running(), [farm(0), farm(1), farm(2)]), {
      coins: 1000,
      goods: { food: 20, wood: 100, clay: 100, copper: 100 },
    });
    // Both screens show three level 1 farms.
    const both = upgradeAll(state);
    const first = step(state, green, both).state;
    expect(errorOf(first, both)).toBe("ALREADY_DONE");
    // A teammate raised only one of them: the other two still go up.
    const one = step(state, green, {
      type: "upgrade",
      payload: { buildingId: "f0" },
    }).state;
    const rest = step(one, green, both);
    expect(rest.events[0]?.payload).toMatchObject({ count: 2 });
    expect(
      city(rest.state)
        .buildings.filter((b) => b.kind === "farm")
        .map((b) => b.level),
    ).toEqual([2, 2, 2]);
  });

  it("says why nothing can be upgraded", () => {
    const base = running();
    const all = upgradeAll(withFarms(base, [farm(0)]));
    expect(errorOf(base, all)).toBe("NOT_FOUND");
    expect(errorOf(withFarms(base, [farm(0, 3)]), all)).toBe("MAX_LEVEL");
    expect(errorOf(withFarms(base, [farm(0)]), all)).toBe("CANT_AFFORD");
    expect(
      errorOf(base, {
        type: "upgradeAll",
        payload: { kind: "hall" as never, expected: [] },
      }),
    ).toBe("BAD_REQUEST");
    const paused = step(withFarms(base, [farm(0)]), teacher, {
      type: "pause",
    }).state;
    expect(errorOf(paused, all)).toBe("WRONG_PHASE");
  });
});
