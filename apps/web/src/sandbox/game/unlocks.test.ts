import { describe, expect, it } from "vitest";
import {
  MOMENT_FIRST,
  createGame,
  mapOf,
  momentFor,
  placementProblem,
  project,
  reduce,
  type Actor,
  type BuildableKind,
  type CityState,
  type IdleState,
  type Intent,
  type Projection,
} from "@cs/idle";
import { nextUnlock, unlockCards, type UnlockId } from "./unlocks";

const green: Actor = { kind: "player", cityId: "green" };

function apply(state: IdleState, actor: Actor, intent: Intent): IdleState {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  return result.state;
}

function started(): IdleState {
  return apply(createGame(3), { kind: "teacher" }, { type: "start" });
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

function rich(state: IdleState): IdleState {
  return withCity(state, {
    coins: 2000,
    goods: { food: 100, wood: 140, clay: 140, copper: 20 },
    land: 2,
  });
}

// Builds at the first spot that `pick` likes among those the rules allow.
function build(
  state: IdleState,
  kind: BuildableKind,
  pick: (tile: { x: number; y: number }) => boolean = () => true,
): IdleState {
  const map = mapOf(state);
  const city = state.cities.green as CityState;
  const tile = map
    .plotTiles(map.cityInfo("green"))
    .find(
      (t) => placementProblem(map, city, kind, t.x, t.y) === null && pick(t),
    );
  if (!tile) throw new Error(`nowhere to build a ${kind}`);
  return apply(state, green, {
    type: "build",
    payload: { kind, x: tile.x, y: tile.y },
  });
}

function view(state: IdleState): Projection {
  return project(
    state,
    { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
    1,
    [],
  );
}

function ids(state: IdleState): UnlockId[] {
  const game = view(state);
  if (!game.myCity) throw new Error("no city");
  return unlockCards(game, game.myCity).map((card) => card.id);
}

// A tick when green has no moment showing, and one when it has.
function quietTick(state: IdleState): IdleState {
  let tick = 1;
  while (momentFor({ ...state, tick }, state.cities.green as CityState)) tick++;
  return { ...state, tick };
}

describe("unlock cards", () => {
  it("has nothing to introduce on a new city", () => {
    expect(ids(quietTick(started()))).toEqual([]);
  });

  it("opens research at 8 people and civic projects at 10", () => {
    const base = quietTick(started());
    expect(ids(withCity(base, { population: 7 }))).not.toContain("research");
    expect(ids(withCity(base, { population: 8 }))).toContain("research");
    expect(ids(withCity(base, { population: 8 }))).not.toContain("projects");
    const ten = ids(withCity(base, { population: 10 }));
    expect(ten).toContain("projects");
    // Research comes before projects when both are waiting.
    expect(ten.indexOf("research")).toBeLessThan(ten.indexOf("projects"));
  });

  it("introduces land once the first outer field opens", () => {
    const base = quietTick(started());
    expect(ids(withCity(base, { land: 0 }))).not.toContain("land");
    expect(ids(withCity(base, { land: 1 }))).toContain("land");
  });

  it("introduces a moment while one is showing, first of all", () => {
    let state = withCity(started(), { population: 10, land: 1 });
    let tick = MOMENT_FIRST;
    while (!momentFor({ ...state, tick }, state.cities.green as CityState))
      tick++;
    state = { ...state, tick };
    const game = view(state);
    const cards = unlockCards(game, game.myCity!);
    expect(cards[0]?.id).toBe("moment");
    expect(cards[0]?.action).toMatchObject({ kind: "moment" });
  });

  it("explains where you build from the first neighbor effect", () => {
    let state = rich(quietTick(started()));
    state = build(state, "farm");
    expect(ids(state)).not.toContain("zoning");
    const first = (state.cities.green as CityState).buildings.at(-1)!;
    state = build(
      state,
      "farm",
      (t) => Math.abs(t.x - first.x) + Math.abs(t.y - first.y) === 1,
    );
    const game = view(state);
    const card = unlockCards(game, game.myCity!).find((c) => c.id === "zoning");
    expect(card?.what).toMatch(/farm next door/);
    expect(card?.action.kind).toBe("tile");
  });

  it("explains a house with no park in reach", () => {
    const state = build(rich(quietTick(started())), "house");
    const game = view(state);
    const card = unlockCards(game, game.myCity!).find((c) => c.id === "zoning");
    expect(card?.what).toMatch(/no park within 2 steps/);
  });

  it("suggests the policy that fits the city's buildings", () => {
    const docks = build(rich(quietTick(started())), "fishing-dock");
    let game = view(docks);
    let card = unlockCards(game, game.myCity!).find((c) => c.id === "policies");
    expect(card?.tryThis).toMatch(/Fishing limits/);
    expect(card?.action).toMatchObject({ kind: "tab", tab: "city" });

    // Under River Protection, Fishing limits would do nothing: suggest
    // something else.
    game = view({ ...docks, policies: ["river-protection"] });
    card = unlockCards(game, game.myCity!).find((c) => c.id === "policies");
    expect(card?.tryThis).not.toMatch(/Fishing limits/);

    const mine = build(rich(quietTick(started())), "clay-pit");
    game = view(mine);
    card = unlockCards(game, game.myCity!).find((c) => c.id === "policies");
    expect(card?.tryThis).toMatch(/Renewable subsidy/);
  });

  it("explains diminishing returns and opens that good's breakdown", () => {
    let state = rich(quietTick(started()));
    for (let i = 0; i < 3; i++) state = build(state, "farm");
    expect(ids(state)).not.toContain("breakdown");
    state = build(state, "farm");
    const game = view(state);
    const card = unlockCards(game, game.myCity!).find(
      (c) => c.id === "breakdown",
    );
    expect(card?.what).toMatch(/many farms/);
    expect(card?.action).toMatchObject({ kind: "stat", stat: "food" });
  });

  it("shows one card at a time, skips seen ones and waits for play", () => {
    const state = withCity(quietTick(started()), { population: 10, land: 1 });
    const game = view(state);
    const city = game.myCity!;
    expect(nextUnlock(game, city, new Set())?.id).toBe("land");
    expect(nextUnlock(game, city, new Set(["land"]))?.id).toBe("research");
    expect(
      nextUnlock(game, city, new Set(["land", "research", "projects"])),
    ).toBeNull();
    expect(nextUnlock({ ...game, phase: "paused" }, city, new Set())).toBe(
      null,
    );
  });

  it("keeps the card on screen when a moment arrives", () => {
    let state = withCity(started(), { population: 8 });
    let tick = MOMENT_FIRST;
    while (!momentFor({ ...state, tick }, state.cities.green as CityState))
      tick++;
    state = { ...state, tick };
    const game = view(state);
    const city = game.myCity!;
    expect(nextUnlock(game, city, new Set())?.id).toBe("moment");
    expect(nextUnlock(game, city, new Set(), "research")?.id).toBe("research");
    // Once it no longer applies, the next one shows.
    expect(nextUnlock(game, city, new Set(["research"]), "research")?.id).toBe(
      "moment",
    );
  });
});
