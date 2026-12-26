// Land unlocking and moments (docs/IDLE-PROTOTYPE.md §Land, §Moments).

import { describe, expect, it } from "vitest";
import { catalogProblem } from "./catalog.ts";
import { STORAGE_CAP } from "./content.ts";
import { placementProblem } from "./economy.ts";
import {
  LAND_FIELDS,
  fieldCount,
  fieldOf,
  fieldTiles,
  landProblem,
} from "./land.ts";
import { MAPS, type CityId } from "./map.ts";
import {
  MOMENT_EVERY,
  MOMENT_FIRST,
  MOMENT_TICKS,
  MOMENTS,
  momentFor,
} from "./moments.ts";
import { project } from "./projection.ts";
import { createGame, reduce } from "./rules.ts";
import type { Actor, Building, CityState, IdleState, Intent } from "./types.ts";

const teacher: Actor = { kind: "teacher" };
const system: Actor = { kind: "system" };
const green: Actor = { kind: "player", cityId: "green" };
const red: Actor = { kind: "player", cityId: "red" };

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

function withCity(
  state: IdleState,
  change: Partial<CityState>,
  id: CityId = "green",
): IdleState {
  return {
    ...state,
    cities: { ...state.cities, [id]: { ...city(state, id), ...change } },
  };
}

function running(): IdleState {
  return step(createGame(5), teacher, { type: "start" }).state;
}

const buy = (field: number): Intent => ({
  type: "buyLand",
  payload: { field },
});

describe("land", () => {
  it.each([
    ["classic", { red: 2, green: 1, pink: 2, blue: 1, yellow: 2 }],
    ["nashville", { red: 2, green: 1, pink: 2, blue: 2, yellow: 2 }],
  ] as const)(
    "on %s, home land has every cell beside the river and woods, and each city its outer fields",
    (mapId, fields) => {
      const map = MAPS[mapId];
      for (const info of map.cities) {
        const home = fieldTiles(map, info.id, 0);
        expect(home).toContainEqual(expect.objectContaining(info.hall));
        for (const { x, y } of map.plotTiles(info)) {
          const near =
            Math.abs(x - info.hall.x) <= 1 && Math.abs(y - info.hall.y) <= 1;
          const nature = map.neighbors(x, y).some((t) => t.commons);
          expect(home.some((t) => t.x === x && t.y === y)).toBe(near || nature);
        }
        expect(fieldTiles(map, info.id, 1).length).toBeGreaterThan(0);
        expect(fieldCount(map, info.id), info.id).toBe(fields[info.id]);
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
    // Two columns from the hall, but beside the woods: home land.
    expect(placementProblem(map, city(rich), "lumber-camp", 12, 1)).toBeNull();
    // Red's (4, 2), two columns from its hall, waits for field 1.
    expect(landProblem(map, city(rich, "red"), 4, 2)?.message).toBe(
      "This land opens when your city has 14 people. Open the nearer field first.",
    );
  });

  it("opens each field for free when the city grows into it", () => {
    let state = withCity(
      running(),
      { population: LAND_FIELDS[0].people },
      "red",
    );
    const ticked = step(state, system, { type: "tick" });
    state = ticked.state;
    expect(city(state, "red").land).toBe(1);
    expect(ticked.events).toContainEqual({
      type: "land.unlocked",
      city: "red",
      payload: { field: 1, reason: "people", cost: 0 },
    });
    state = withCity(state, { population: LAND_FIELDS[1].people }, "red");
    expect(city(step(state, system, { type: "tick" }).state, "red").land).toBe(
      2,
    );
  });

  it("can be bought early, one field at a time", () => {
    let state = withCity(running(), { coins: 200 }, "red");
    const bought = step(state, red, buy(1));
    state = bought.state;
    expect(city(state, "red").land).toBe(1);
    expect(city(state, "red").coins).toBe(160);
    expect(bought.events).toEqual([
      {
        type: "land.unlocked",
        city: "red",
        payload: { field: 1, reason: "bought", cost: 40 },
      },
    ]);
    state = step(state, red, buy(2)).state;
    expect(city(state, "red").land).toBe(2);
    expect(city(state, "red").coins).toBe(40);
    expect(errorOf(state, red, buy(2))?.message).toBe("All your land is open.");
  });

  it("never sells a different field from the one the student saw", () => {
    const state = withCity(running(), { coins: 200 }, "red");
    expect(errorOf(state, red, buy(2))?.message).toBe(
      "Open the nearer field first.",
    );
    // Two teammates tap at once: the second is refused, not sold field 2.
    const once = step(state, red, buy(1)).state;
    expect(errorOf(once, red, buy(1))).toEqual({
      code: "NOT_ALLOWED",
      message: "That land is already open.",
    });
  });

  it("neither sells nor announces a field with no cells", () => {
    // Green's second field would be all beside the woods, so it's home land.
    const state = withCity(running(), { coins: 500, land: 1, population: 20 });
    expect(errorOf(state, green, buy(2))?.message).toBe(
      "All your land is open.",
    );
    const { state: next, events } = step(state, system, { type: "tick" });
    expect(city(next).land).toBe(1);
    expect(events.filter((e) => e.type === "land.unlocked")).toEqual([]);
  });

  it("needs the coins to buy", () => {
    const state = withCity(running(), { coins: 39 });
    expect(errorOf(state, green, buy(1))?.code).toBe("CANT_AFFORD");
  });

  it("is all open in games saved before land unlocking", () => {
    const state = running();
    const { land: _gone, ...old } = city(state);
    expect(landProblem(MAPS.classic, old, 9, 3)).toBeNull();
    expect(landProblem(MAPS.classic, city(state), 9, 3)).not.toBeNull();
  });

  it("is on every city's public face, for the map", () => {
    const view = project(running(), { kind: "projector" }, 1, []);
    expect(view.cities.every((c) => c.land === 0)).toBe(true);
  });
});

const house: Building = {
  id: "b9",
  kind: "house",
  x: 0,
  y: 0,
  level: 1,
  running: true,
  status: "ok",
  lastOutput: {},
};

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

  it.each(["classic", "nashville"] as const)(
    "on %s, show on a home cell without a building, and stay put while one shows",
    (mapId) => {
      const map = MAPS[mapId];
      const base = step(createGame(5, mapId), teacher, { type: "start" }).state;
      for (const id of base.cityIds) {
        const { hall } = map.cityInfo(id);
        for (let tick = 0; tick < 1200; tick++) {
          const m = momentFor({ ...base, tick }, city(base, id));
          if (!m) continue;
          expect(fieldOf(map, id, m.x, m.y)).toBe(0);
          expect([m.x, m.y]).not.toEqual([hall.x, hall.y]);
          // Opening a field doesn't move it.
          const opened: CityState = { ...city(base, id), land: 2 };
          expect(momentFor({ ...base, tick }, opened)).toEqual(m);
          // A house on its cell does.
          const built = {
            ...city(base, id),
            buildings: [
              ...city(base, id).buildings,
              { ...house, x: m.x, y: m.y },
            ],
          };
          const moved = momentFor({ ...base, tick }, built);
          expect([moved?.x, moved?.y]).not.toEqual([m.x, m.y]);
        }
      }
    },
  );

  it("log what the city gained when its storage is nearly full", () => {
    let tick = 0;
    const kindAt = (t: number) => momentFor(at(t), city(at(t)))?.kind;
    while (kindAt(tick) !== "harvest-help") tick++;
    const state = withCity(at(tick), {
      goods: { ...city(at(tick)).goods, food: STORAGE_CAP - 1.5 },
    });
    const moment = momentFor(state, city(state));
    const result = step(state, green, {
      type: "tapMoment",
      payload: { startTick: moment?.startTick ?? 0 },
    });
    expect(result.events[0]?.payload.reward).toEqual({ food: 1.5 });
    expect(city(result.state).goods.food).toBe(STORAGE_CAP);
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
