import { describe, expect, it } from "vitest";
import {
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
} from "@cs/idle";
import { advise, type Tip } from "./advisor";

// Green borders The River and East Woods on the classic map.
const green: Actor = { kind: "player", cityId: "green" };

function apply(state: IdleState, actor: Actor, intent: Intent): IdleState {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  return result.state;
}

function withCity(state: IdleState, over: Partial<CityState>): IdleState {
  return {
    ...state,
    cities: {
      ...state.cities,
      green: { ...(state.cities.green as CityState), ...over },
    },
  };
}

function richCity(): IdleState {
  return withCity(
    apply(createGame(3), { kind: "teacher" }, { type: "start" }),
    {
      coins: 2000,
      goods: { food: 100, wood: 140, clay: 140, copper: 20 },
      land: 2,
    },
  );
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

function withRiver(state: IdleState, fish: number, pollution = 0): IdleState {
  return {
    ...state,
    commons: {
      ...state.commons,
      river: { ...state.commons.river, stocks: { fish }, pollution },
    },
  };
}

function tips(state: IdleState): Tip[] {
  const game = project(
    state,
    { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
    1,
    [],
  );
  if (!game.myCity) throw new Error("no city");
  return advise(game, game.myCity);
}

const tip = (state: IdleState, id: string) =>
  tips(state).find((t) => t.id === id);

describe("advisor and the river", () => {
  const docks = () => build(richCity(), "fishing-dock");

  it("says nothing while the river is healthy", () => {
    expect(tip(withRiver(docks(), 150), "river-low")).toBeUndefined();
  });

  it("says nothing to a city without docks", () => {
    expect(tip(withRiver(richCity(), 40), "river-low")).toBeUndefined();
  });

  it("suggests Fishing limits when the fish run low", () => {
    const t = tip(withRiver(docks(), 40), "river-low");
    expect(t?.tone).toBe("warn");
    expect(t?.text).toMatch(/running low on fish/);
    expect(t?.text).toMatch(/Fishing limits/);
    expect(t?.text).not.toMatch(/Water Treatment/);
    expect(t?.action).toMatchObject({ tab: "city" });
  });

  it("adds the Water Treatment Plant when the water is dirty too", () => {
    const state = withCity(withRiver(docks(), 40, 20), { population: 10 });
    const t = tip(state, "river-low");
    expect(t?.text).toMatch(/Fishing limits, or pay into the Water Treatment/);
  });

  it("skips Fishing limits when the city has it on or a rule covers it", () => {
    const on = apply(withRiver(docks(), 40), green, {
      type: "setCityPolicy",
      payload: { policyId: "fishing-limits", on: true },
    });
    expect(tip(on, "river-low")?.text).toMatch(/Stop a fishing dock/);

    const covered = {
      ...withRiver(docks(), 40),
      policies: ["river-protection" as const],
    };
    expect(tip(covered, "river-low")?.text).not.toMatch(/Fishing limits/);

    const dirty = withCity(
      {
        ...withRiver(docks(), 40, 20),
        policies: ["river-protection" as const],
      },
      { population: 10 },
    );
    const t = tip(dirty, "river-low");
    expect(t?.text).toMatch(/Pay into the Water Treatment Plant/);
    expect(t?.action).toMatchObject({ tab: "civic" });
  });

  it("only mentions the plant while it is still to build", () => {
    let state = withCity(withRiver(richCity(), 150, 20), { population: 10 });
    expect(tip(state, "river-dirty")?.text).toMatch(/Water Treatment Plant/);
    state = {
      ...state,
      // Paid in full on day 5.
      projects: [
        {
          id: "water-treatment",
          owner: null,
          paid: {},
          shares: {},
          completedTick: 5,
        },
      ],
    };
    expect(tip(state, "river-dirty")).toBeUndefined();
  });
});

describe("advisor and the woods", () => {
  it("suggests resting camps, or Careful Harvest once it can be studied", () => {
    let state = build(richCity(), "lumber-camp");
    state = {
      ...state,
      commons: {
        ...state.commons,
        eastWoods: {
          ...state.commons.eastWoods,
          stocks: { wood: 50, animals: 50 },
        },
      },
    };
    let t = tip(state, "low-eastWoods");
    expect(t?.text).toMatch(/East Woods is running low/);
    expect(t?.action).toMatchObject({ tab: "build" });

    state = withCity(
      {
        ...state,
        research: { green: { done: ["clean-kilns"], current: null } },
      },
      { population: 8 },
    );
    t = tip(state, "low-eastWoods");
    expect(t?.text).toMatch(/Careful Harvest/);
    expect(t?.action).toMatchObject({ tab: "civic" });
    expect(tip(state, "low-westWoods")).toBeUndefined();
  });
});

describe("advisor and the new systems", () => {
  it("points pollution from pits and mines at the Renewable subsidy", () => {
    const state = withCity(build(richCity(), "clay-pit"), { pollution: 12 });
    const t = tip(state, "pollution");
    expect(t?.text).toMatch(/Renewable subsidy/);
    expect(t?.action).toMatchObject({ tab: "city" });
    // Without pits or mines, a park is still the answer.
    const plain = withCity(richCity(), { pollution: 12 });
    expect(tip(plain, "pollution")?.action).toMatchObject({ build: "park" });
  });

  it("names high taxes when people are unhappy", () => {
    const state = apply(withCity(richCity(), { happiness: 20 }), green, {
      type: "setCityPolicy",
      payload: { policyId: "high-taxes", on: true },
    });
    expect(tip(state, "unhappy")?.text).toMatch(/High taxes take 8/);
    expect(
      tip(withCity(richCity(), { happiness: 20 }), "unhappy")?.text,
    ).not.toMatch(/taxes/);
  });

  it("opens research at 8 people, until the city is studying", () => {
    expect(
      tip(withCity(richCity(), { population: 7 }), "research"),
    ).toBeUndefined();
    const state = withCity(richCity(), { population: 8 });
    expect(tip(state, "research")?.action).toMatchObject({ tab: "civic" });
    const studying = apply(state, green, {
      type: "research",
      payload: { researchId: "public-health" },
    });
    expect(tip(studying, "research")).toBeUndefined();
  });

  it("asks for a park near homes a park doesn't reach", () => {
    let state = build(build(richCity(), "park"), "house");
    const city = state.cities.green as CityState;
    const park = city.buildings.find((b) => b.kind === "park")!;
    // Move the house out of the park's reach.
    const map = mapOf(state);
    const far = map
      .plotTiles(map.cityInfo("green"))
      .find(
        (t) =>
          Math.abs(t.x - park.x) + Math.abs(t.y - park.y) > 2 &&
          placementProblem(map, city, "house", t.x, t.y) === null,
      );
    if (!far) throw new Error("no far spot");
    state = apply(state, green, {
      type: "build",
      payload: { kind: "house", x: far.x, y: far.y },
    });
    expect(tip(state, "uncovered-homes")?.text).toMatch(
      /no park within 2 steps/,
    );
  });
});

describe("advisor buttons", () => {
  it("name the building in plain English", () => {
    // Every home is full and houses are affordable.
    const state = withCity(richCity(), { population: 6 });
    const view = project(
      state,
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      [],
    );
    if (!view.myCity) throw new Error("no city");
    const labels = advise(view, view.myCity).map((tip) => tip.action?.label);
    expect(labels).toContain("Build Houses");
    expect(
      labels.filter((label) => label?.startsWith("Build a Houses")),
    ).toEqual([]);
  });
});
