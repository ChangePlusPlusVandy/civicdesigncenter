// Checks the concrete claims in docs/IDLE-PROTOTYPE.md and docs/EVENTS.md §7
// that no other test pins down. Each test quotes the section it checks.

import { describe, expect, it } from "vitest";
import { catalogProblem, EVENT_SCHEMAS } from "./catalog.ts";
import {
  BUILDINGS,
  COMMONS,
  POLICIES,
  SPEEDS,
  START,
  STORAGE_CAP,
  TICK_MS,
  TRADE,
} from "./content.ts";
import { happinessFactors, mapOf } from "./economy.ts";
import { MAP_HEIGHT, MAP_WIDTH, MAPS } from "./map.ts";
import { project } from "./projection.ts";
import { createGame, reduce } from "./rules.ts";
import type {
  Actor,
  CityState,
  GameEvent,
  IdleState,
  Intent,
} from "./types.ts";

const teacher: Actor = { kind: "teacher" };
const system: Actor = { kind: "system" };
const green: Actor = { kind: "player", cityId: "green" };
const blue: Actor = { kind: "player", cityId: "blue" };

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

function apply(state: IdleState, actor: Actor, intent: Intent): IdleState {
  return step(state, actor, intent).state;
}

function running(mapId?: "classic" | "nashville"): IdleState {
  return apply(createGame(5, mapId), teacher, { type: "start" });
}

function tick(state: IdleState, times = 1): IdleState {
  let next = state;
  for (let i = 0; i < times; i++) next = apply(next, system, { type: "tick" });
  return next;
}

function city(state: IdleState, id: "green" | "blue" = "green"): CityState {
  return state.cities[id] as CityState;
}

function withCity(
  state: IdleState,
  id: "green" | "blue",
  change: Partial<CityState>,
): IdleState {
  return {
    ...state,
    cities: { ...state.cities, [id]: { ...city(state, id), ...change } },
  };
}

describe("IDLE-PROTOTYPE §Why", () => {
  it("stores up to 150 of each good and refuses a market buy that would overfill", () => {
    expect(STORAGE_CAP).toBe(150);
    const state = withCity(running(), "green", {
      coins: 1000,
      goods: { food: 145, wood: 0, clay: 0, copper: 0 },
    });
    const result = reduce(state, green, {
      type: "marketBuy",
      payload: { good: "food", amount: 10 },
    });
    expect(result.ok).toBe(false);
    // A buy that fits is still allowed.
    const fits = apply(state, green, {
      type: "marketBuy",
      payload: { good: "food", amount: 5 },
    });
    expect(city(fits).goods.food).toBe(150);
  });

  it("produces every tick, 2 s at ×1", () => {
    expect(TICK_MS).toBe(2000);
    expect([...SPEEDS]).toEqual([1, 2, 4]);
  });

  it("votes on River Protection, Clean Air Act, Forest Reserve, Shared Park Fund, Free Trade and Industry Limits", () => {
    expect(Object.values(POLICIES).map((policy) => policy.name)).toEqual([
      "River Protection",
      "Clean Air Act",
      "Forest Reserve",
      "Shared Park Fund",
      "Free Trade",
      "Industry Limits",
    ]);
  });

  it("expires an open offer after 90 ticks", () => {
    expect(TRADE.expiresAfterTicks).toBe(90);
    const state = apply(running(), green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { food: 1 }, get: { coins: 1 } },
    });
    const offerId = state.offers[0]?.id;
    const before = tick(state, 89);
    expect(before.offers.find((o) => o.id === offerId)?.status).toBe("open");
    const after = step(tick(state, 89), system, { type: "tick" });
    expect(after.state.offers.find((o) => o.id === offerId)?.status).not.toBe(
      "open",
    );
    expect(after.events).toContainEqual(
      expect.objectContaining({ type: "trade.expired" }),
    );
  });

  it("lasts the same real time at any speed: 360 ticks at ×4", () => {
    const fast = { ...running(), speed: 4 as const };
    const state = apply(fast, green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { food: 1 }, get: { coins: 1 } },
    });
    const offerId = state.offers[0]?.id;
    const before = tick(state, 359);
    expect(before.offers.find((o) => o.id === offerId)?.status).toBe("open");
    const after = tick(state, 360);
    expect(after.offers.find((o) => o.id === offerId)?.status).toBe("expired");
  });

  it("keeps each city's 4 most recently closed offers", () => {
    expect(TRADE.keepClosedPerCity).toBe(4);
    let state = running();
    for (let i = 0; i < 7; i++) {
      state = apply(state, green, {
        type: "proposeTrade",
        payload: { to: "blue", give: { food: 1 }, get: { coins: 1 } },
      });
      const id = state.offers.find((o) => o.status === "open")?.id ?? "";
      state = apply(state, blue, {
        type: "declineTrade",
        payload: { offerId: id },
      });
    }
    const closed = state.offers.filter(
      (o) => o.status !== "open" && (o.from === "green" || o.to === "green"),
    );
    expect(closed.length).toBe(4);
  });

  it("ranks Biggest, Happiest, Greenest and Best Trader, plus Region Health", () => {
    const view = project(running(), { kind: "projector" }, 1, []);
    expect(view.leaderboards.map((board) => board.id)).toEqual([
      "biggest",
      "happiest",
      "greenest",
      "trader",
    ]);
    expect(view.regionHealth).toBeGreaterThan(0);
  });
});

describe("IDLE-PROTOTYPE §Maps", () => {
  it.each(Object.keys(MAPS))(
    "%s is a 16×16 grid with five city slots, one river and two woods",
    (id) => {
      const map = MAPS[id as keyof typeof MAPS];
      expect(MAP_WIDTH).toBe(16);
      expect(MAP_HEIGHT).toBe(16);
      expect(map.tiles.length).toBe(16 * 16);
      expect(map.cities.length).toBe(5);
      expect(Object.keys(map.commonsNames).sort()).toEqual([
        "eastWoods",
        "river",
        "westWoods",
      ]);
    },
  );

  it("Nashville: Germantown and The Gulch have no woods", () => {
    const map = MAPS.nashville;
    const wooded = new Set([
      ...map.citiesBordering("westWoods"),
      ...map.citiesBordering("eastWoods"),
    ]);
    const unwooded = map.cities
      .filter((info) => !wooded.has(info.id))
      .map((info) => info.name)
      .sort();
    expect(unwooded).toEqual(["Germantown", "The Gulch"]);
  });
});

describe("IDLE-PROTOTYPE §Each student's experience: town garden", () => {
  it("grows 0.5 food and 0.2 wood a day at the town hall", () => {
    expect(BUILDINGS.hall.output).toEqual({ food: 0.5, wood: 0.2 });
  });

  it("feeds a new city's first people, but it needs farms to grow", () => {
    const state = tick(running(), 300);
    expect(city(state).population).toBeGreaterThanOrEqual(START.population);
    expect(city(state).population).toBe(START.population);
  });
});

describe("IDLE-PROTOTYPE §The commons", () => {
  // Fish regrowth in one tick from a given stock, with nobody fishing.
  function regrowth(fish: number, pollution = 0): number {
    const state = running();
    const before: IdleState = {
      ...state,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, stocks: { fish }, pollution },
      },
    };
    return (tick(before).commons.river.stocks.fish ?? 0) - fish;
  }

  it("regrows logistically, fastest at half full", () => {
    const cap = COMMONS.river.stocks.fish?.cap ?? 0;
    const half = regrowth(cap / 2);
    expect(half).toBeGreaterThan(regrowth(cap / 4));
    expect(half).toBeGreaterThan(regrowth((cap * 3) / 4));
    expect(regrowth(cap)).toBeLessThanOrEqual(0);
  });

  it("regrows more slowly when polluted", () => {
    const cap = COMMONS.river.stocks.fish?.cap ?? 0;
    expect(regrowth(cap / 2, 50)).toBeLessThan(regrowth(cap / 2, 0));
  });

  it("collapses when run nearly empty: its buildings stop and bordering cities lose happiness", () => {
    const state = running();
    const empty: IdleState = {
      ...state,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, stocks: { fish: 1 } },
      },
    };
    const { state: after, events } = step(empty, system, { type: "tick" });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "commons.collapsed",
        payload: { commons: "river" },
      }),
    );
    expect(after.commons.river.collapsed).toBe(true);
    const bordering = mapOf(after).citiesBordering("river");
    expect(bordering.length).toBeGreaterThan(0);
    for (const id of bordering) {
      const factors = happinessFactors(after, after.cities[id] as CityState);
      expect(factors.some((factor) => factor.value < 0)).toBe(true);
    }
  });
});

describe("IDLE-PROTOTYPE §Architecture: projections", () => {
  it("projector: public information only", () => {
    const view = project(running(), { kind: "projector" }, 1, [
      { playerId: "p1", name: "Ana", cityId: "green" },
    ]);
    expect(view.myCity).toBeNull();
    expect(view.allCities).toBeNull();
    expect(view.roster).toBeNull();
    expect(view.team).toBeNull();
    for (const c of view.cities) {
      expect(c).not.toHaveProperty("coins");
      expect(c).not.toHaveProperty("goods");
      expect(c.players).toEqual([]);
    }
    expect(JSON.stringify(view)).not.toContain("Ana");
  });

  it("teacher: everything, plus the roster", () => {
    const roster = [{ playerId: "p1", name: "Ana", cityId: "green" as const }];
    const view = project(running(), { kind: "teacher" }, 1, roster);
    expect(view.allCities?.length).toBe(5);
    expect(view.allCities?.[0]).toHaveProperty("coins");
    expect(view.roster).toEqual(roster);
  });

  it("player: their own city in full, other cities' public faces only", () => {
    const view = project(
      running(),
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      [],
    );
    expect(view.myCity?.id).toBe("green");
    expect(view.myCity).toHaveProperty("coins");
    expect(view.allCities).toBeNull();
    expect(view.roster).toBeNull();
    for (const c of view.cities) expect(c).not.toHaveProperty("coins");
  });
});

describe("EVENTS §7.2", () => {
  it("EVT-034: production, consumption and population changes are not logged per tick; trends are kept in history", () => {
    let state = apply(running(), green, {
      type: "build",
      payload: { kind: "farm", x: 9, y: 2 },
    });
    const types = new Set<string>();
    let count = 0;
    for (let i = 0; i < 50; i++) {
      const result = step(state, system, { type: "tick" });
      state = result.state;
      count += result.events.length;
      for (const event of result.events) types.add(event.type);
    }
    expect(count).toBeLessThan(50);
    for (const type of types)
      expect([
        "commons.collapsed",
        "commons.recovered",
        "goal.achieved",
        "trade.expired",
      ]).toContain(type);
    expect(Object.keys(EVENT_SCHEMAS)).not.toContain("tick");
    expect(city(state).history.length).toBeGreaterThan(0);
  });
});
