// Land unlocking and moments (docs/IDLE-PROTOTYPE.md §Land, §Moments).

import { describe, expect, it } from "vitest";
import { catalogProblem } from "./catalog.ts";
import { STORAGE_CAP } from "./content.ts";
import { placementProblem } from "./economy.ts";
import { LAND_FIELDS, fieldOf, fieldTiles, landProblem } from "./land.ts";
import { MAP_IDS, MAPS, type CityId } from "./map.ts";
import {
  MOMENT_EVERY,
  MOMENT_FIRST,
  MOMENT_TICKS,
  MOMENTS,
  momentFor,
} from "./moments.ts";
import { project } from "./projection.ts";
import { createGame, reduce } from "./rules.ts";
import type { Actor, CityState, IdleState, Intent } from "./types.ts";

const teacher: Actor = { kind: "teacher" };
const system: Actor = { kind: "system" };
const green: Actor = { kind: "player", cityId: "green" };

function step(state: IdleState, actor: Actor, intent: Intent) {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  for (const event of result.events)
    expect(catalogProblem(event, "accepted")).toBeNull();
  return result;
}

function errorOf(state: IdleState, actor: Actor, intent: Intent) {
  const result = reduce(state, actor, intent);
  return result.ok ? null : result.error;
}

function city(state: IdleState, id: CityId = "green"): CityState {
  return state.cities[id] as CityState;
}

function withCity(state: IdleState, change: Partial<CityState>): IdleState {
  return {
    ...state,
    cities: { ...state.cities, green: { ...city(state), ...change } },
  };
}

function running(): IdleState {
  return step(createGame(5), teacher, { type: "start" }).state;
}

describe("land", () => {
  it.each(MAP_IDS)(
    "on %s, every city has 8 home tiles and two outer fields",
    (mapId) => {
      const map = MAPS[mapId];
      for (const info of map.cities) {
        const home = fieldTiles(map, info.id, 0);
        // The hall plus the 8 cells around it.
        expect(home).toHaveLength(9);
        expect(fieldTiles(map, info.id, 1).length).toBeGreaterThan(0);
        expect(fieldTiles(map, info.id, 2).length).toBeGreaterThan(0);
        expect(fieldOf(map, info.id, info.hall.x, info.hall.y)).toBe(0);
      }
    },
  );

  it("a new city builds only on its home land", () => {
    const state = running();
    const map = MAPS.classic;
    // Green's hall is at (10, 1); (9, 3) is two rows away, in field 1.
    expect(fieldOf(map, "green", 9, 3)).toBe(1);
    const rich = withCity(state, { coins: 500 });
    expect(placementProblem(map, city(rich), "farm", 9, 3)?.code).toBe(
      "LAND_LOCKED",
    );
    expect(
      errorOf(rich, green, {
        type: "build",
        payload: { kind: "farm", x: 9, y: 3 },
      })?.message,
    ).toBe(
      "This land opens when your city has 8 people, or buy it now for 40 coins.",
    );
    expect(placementProblem(map, city(rich), "farm", 9, 2)).toBeNull();
    // Field 2 (beside the hall's column) waits for field 1.
    expect(landProblem(map, city(rich), 12, 1)?.message).toBe(
      "This land opens when your city has 14 people. Open the nearer field first.",
    );
  });

  it("opens each field for free when the city grows into it", () => {
    let state = withCity(running(), { population: LAND_FIELDS[0].people });
    const ticked = step(state, system, { type: "tick" });
    state = ticked.state;
    expect(city(state).land).toBe(1);
    expect(ticked.events).toContainEqual({
      type: "land.unlocked",
      city: "green",
      payload: { field: 1, reason: "people", cost: 0 },
    });
    state = withCity(state, { population: LAND_FIELDS[1].people });
    expect(city(step(state, system, { type: "tick" }).state).land).toBe(2);
  });

  it("can be bought early, one field at a time", () => {
    let state = withCity(running(), { coins: 200 });
    const bought = step(state, green, { type: "buyLand", payload: {} });
    state = bought.state;
    expect(city(state).land).toBe(1);
    expect(city(state).coins).toBe(160);
    expect(bought.events).toEqual([
      {
        type: "land.unlocked",
        city: "green",
        payload: { field: 1, reason: "bought", cost: 40 },
      },
    ]);
    state = step(state, green, { type: "buyLand", payload: {} }).state;
    expect(city(state).land).toBe(2);
    expect(city(state).coins).toBe(40);
    expect(errorOf(state, green, { type: "buyLand", payload: {} })?.code).toBe(
      "NOT_ALLOWED",
    );
  });

  it("needs the coins to buy", () => {
    const state = withCity(running(), { coins: 39 });
    expect(errorOf(state, green, { type: "buyLand", payload: {} })?.code).toBe(
      "CANT_AFFORD",
    );
  });

  it("is all open in games saved before land unlocking", () => {
    const state = running();
    const { land: _gone, ...old } = city(state);
    expect(landProblem(MAPS.classic, old, 12, 1)).toBeNull();
  });

  it("is on every city's public face, for the map", () => {
    const view = project(running(), { kind: "projector" }, 1, []);
    expect(view.cities.every((c) => c.land === 0)).toBe(true);
  });
});

describe("moments", () => {
  // Ticks a running game to `tick` without anyone acting.
  function at(tick: number): IdleState {
    return { ...running(), tick };
  }

  it("come on a schedule from the tick, spread across cities", () => {
    const first = (id: CityId) => {
      for (let t = 0; t < 300; t++) {
        const m = momentFor(at(t), city(at(t), id));
        if (m) return m.startTick;
      }
      return null;
    };
    const starts = (["red", "green", "pink", "blue", "yellow"] as const).map(
      first,
    );
    expect(Math.min(...(starts as number[]))).toBeGreaterThanOrEqual(
      MOMENT_FIRST,
    );
    expect(new Set(starts).size).toBe(5);
  });

  it("stay for a short window, then wait for the next one", () => {
    const green0 = (t: number) => momentFor(at(t), city(at(t)));
    let start = 0;
    while (!green0(start)) start++;
    expect(green0(start + MOMENT_TICKS - 1)?.startTick).toBe(start);
    expect(green0(start + MOMENT_TICKS)).toBeNull();
    expect(green0(start + MOMENT_EVERY)?.startTick).toBe(start + MOMENT_EVERY);
    // Kinds take turns.
    expect(green0(start)?.kind).not.toBe(green0(start + MOMENT_EVERY)?.kind);
  });

  it("show on the city's open land", () => {
    for (let t = 0; t < 600; t++) {
      const state = at(t);
      const m = momentFor(state, city(state));
      if (m) expect(fieldOf(MAPS.classic, "green", m.x, m.y)).toBe(0);
    }
  });

  it("give their bonus once, to the team that taps in time", () => {
    let start = 0;
    while (!momentFor(at(start), city(at(start)))) start++;
    const state = at(start);
    const moment = momentFor(state, city(state));
    if (!moment) throw new Error("no moment");
    const tap: Intent = {
      type: "tapMoment",
      payload: { startTick: moment.startTick },
    };
    const result = step(state, green, tap);
    const reward = MOMENTS[moment.kind].reward;
    expect(result.events).toEqual([
      {
        type: "moment.claimed",
        city: "green",
        payload: { kind: moment.kind, startTick: moment.startTick, reward },
      },
    ]);
    if (reward.coins)
      expect(city(result.state).coins).toBe(city(state).coins + reward.coins);
    if (reward.food)
      expect(city(result.state).goods.food).toBe(
        city(state).goods.food + reward.food,
      );
    // Once only.
    expect(errorOf(result.state, green, tap)?.code).toBe("NOT_FOUND");
    expect(momentFor(result.state, city(result.state))).toBeNull();
    // Too late.
    const late = { ...state, tick: start + MOMENT_TICKS };
    expect(errorOf(late, green, tap)?.code).toBe("NOT_FOUND");
    // A made-up moment.
    expect(
      errorOf(state, green, {
        type: "tapMoment",
        payload: { startTick: start + 1 },
      })?.code,
    ).toBe("NOT_FOUND");
  });

  // Harvest help pays food, which stops at the storage cap.
  function harvestHelp(): { state: IdleState; tap: Intent } {
    let start = 0;
    while (momentFor(at(start), city(at(start)))?.kind !== "harvest-help")
      start++;
    const state = at(start);
    return {
      state,
      tap: { type: "tapMoment", payload: { startTick: start } },
    };
  }

  it("log only the part of the bonus that fit in storage", () => {
    const { state, tap } = harvestHelp();
    const full = withCity(state, {
      goods: { ...city(state).goods, food: STORAGE_CAP - 2 },
    });
    const result = step(full, green, tap);
    expect(result.events[0]?.payload).toMatchObject({ reward: { food: 2 } });
    expect(city(result.state).goods.food).toBe(STORAGE_CAP);
  });

  it("refuse a tap that would add nothing, and stay to tap later", () => {
    const { state, tap } = harvestHelp();
    const full = withCity(state, {
      goods: { ...city(state).goods, food: STORAGE_CAP },
    });
    expect(errorOf(full, green, tap)?.code).toBe("STORAGE_FULL");
    expect(momentFor(full, city(full))).not.toBeNull();
    // Once there is room, the same moment pays.
    const room = withCity(full, {
      goods: { ...city(full).goods, food: STORAGE_CAP - 10 },
    });
    const result = step(room, green, tap);
    expect(result.events[0]?.payload).toMatchObject({
      reward: MOMENTS["harvest-help"].reward,
    });
  });

  it("reach only the player's own projection, never the projector", () => {
    let start = 0;
    while (!momentFor(at(start), city(at(start)))) start++;
    const state = at(start);
    const player = project(
      state,
      { kind: "player", cityId: "green", playerId: "p", name: "Ana" },
      1,
      [],
    );
    expect(player.myMoment?.startTick).toBe(start);
    expect(project(state, { kind: "projector" }, 1, []).myMoment).toBeNull();
    expect(project(state, { kind: "teacher" }, 1, []).myMoment).toBeNull();
  });
});
