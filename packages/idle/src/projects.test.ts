// Civic projects (docs/IDLE-PROTOTYPE.md §Civic projects).

import { describe, expect, it } from "vitest";
import { catalogProblem } from "./catalog.ts";
import { POLLUTION_DECAY, RIVER_DECAY, type Bundle } from "./content.ts";
import { buildingRates, happinessFactors, mapOf } from "./economy.ts";
import { MAP_IDS, MAPS, type CityId } from "./map.ts";
import { withDefaults } from "./migrate.ts";
import {
  LIBRARY_OUTPUT,
  MONUMENT_HAPPINESS,
  PROJECT_IDS,
  PROJECT_MIN_PEOPLE,
  PROJECTS,
  TRANSIT_POLLUTION_DECAY,
  projectCost,
  projectSite,
  type ProjectId,
} from "./projects.ts";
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

function step(state: IdleState, actor: Actor, intent: Intent) {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  for (const event of result.events)
    expect(catalogProblem(event, "accepted")).toBeNull();
  return result;
}

function errorOf(state: IdleState, actor: Actor, intent: Intent) {
  const result = reduce(state, actor, intent);
  return result.ok ? null : result.error.code;
}

function city(state: IdleState, id: CityId = "green"): CityState {
  return state.cities[id] as CityState;
}

// A running game where green and blue have 12 people and plenty to give.
function ready(cityCount = 5): IdleState {
  let state = step(createGame(cityCount), teacher, { type: "start" }).state;
  for (const id of ["green", "blue"] as const) {
    if (!state.cities[id]) continue;
    state = {
      ...state,
      cities: {
        ...state.cities,
        [id]: {
          ...city(state, id),
          population: 12,
          coins: 2000,
          goods: { food: 100, wood: 150, clay: 150, copper: 50 },
        },
      },
    };
  }
  return state;
}

function give(projectId: ProjectId, gift: Bundle): Intent {
  return { type: "contribute", payload: { projectId, give: gift } };
}

// Pays the whole price of a project from one city.
function finish(
  state: IdleState,
  actor: Actor & { kind: "player" },
  id: ProjectId,
): { state: IdleState; events: GameEvent[] } {
  return step(state, actor, give(id, projectCost(state, id)));
}

describe("paying into a project", () => {
  it("takes what the city gives and records its share", () => {
    const before = ready();
    const { state, events } = step(
      before,
      green,
      give("library", { coins: 50, wood: 10 }),
    );
    expect(city(state).coins).toBe(city(before).coins - 50);
    expect(city(state).goods.wood).toBe(city(before).goods.wood - 10);
    expect(state.projects).toEqual([
      {
        id: "library",
        owner: "green",
        paid: { coins: 50, wood: 10 },
        // 50 coins + 10 wood at 2 coins each.
        shares: { green: 70 },
        completedTick: null,
      },
    ]);
    expect(events).toEqual([
      {
        type: "project.contributed",
        city: "green",
        payload: {
          projectId: "library",
          owner: "green",
          given: { coins: 50, wood: 10 },
        },
      },
    ]);
  });

  it("lists projects in the order they were first paid", () => {
    let state = step(ready(), green, give("library", { coins: 1 })).state;
    state = step(state, green, give("monument", { coins: 1 })).state;
    state = step(state, green, give("library", { coins: 1 })).state;
    expect(state.projects.map((p) => [p.id, p.paid.coins])).toEqual([
      ["library", 2],
      ["monument", 1],
    ]);
  });

  it("never takes more than the project still needs", () => {
    const before = ready();
    const { state } = step(
      before,
      green,
      give("library", { coins: 5000, copper: 5 }),
    );
    // The Library needs no copper and only 200 coins.
    expect(city(state).coins).toBe(city(before).coins - 200);
    expect(city(state).goods.copper).toBe(city(before).goods.copper);
    expect(errorOf(state, green, give("library", { coins: 1 }))).toBe(
      "BAD_REQUEST",
    );
  });

  it("opens to a city at 10 people", () => {
    const state = ready();
    const small = {
      ...state,
      cities: {
        ...state.cities,
        green: { ...city(state), population: PROJECT_MIN_PEOPLE - 1 },
      },
    };
    expect(errorOf(small, green, give("library", { coins: 10 }))).toBe(
      "NOT_ALLOWED",
    );
  });

  it("refuses what the city doesn't have, and bad payloads", () => {
    const state = ready();
    const poor = {
      ...state,
      cities: { ...state.cities, green: { ...city(state), coins: 5 } },
    };
    expect(errorOf(poor, green, give("library", { coins: 10 }))).toBe(
      "CANT_AFFORD",
    );
    expect(errorOf(state, green, give("library", { coins: -1 }))).toBe(
      "BAD_REQUEST",
    );
    expect(
      errorOf(state, green, give("stadium" as ProjectId, { coins: 1 })),
    ).toBe("BAD_REQUEST");
    expect(errorOf(state, green, give("library", {}))).toBe("BAD_REQUEST");
  });

  it("only happens while the game runs", () => {
    const paused = step(ready(), teacher, { type: "pause" }).state;
    expect(errorOf(paused, green, give("library", { coins: 10 }))).toBe(
      "WRONG_PHASE",
    );
  });

  it("finishes the project when the last of it is paid", () => {
    const { state, events } = finish(ready(), green, "library");
    expect(events.map((e) => e.type)).toEqual([
      "project.contributed",
      "project.completed",
    ]);
    expect(events[1]).toMatchObject({
      city: "green",
      payload: { projectId: "library", owner: "green" },
    });
    expect(state.projects[0]?.completedTick).toBe(state.tick);
    expect(errorOf(state, green, give("library", { coins: 1 }))).toBe(
      "NOT_ALLOWED",
    );
  });

  it("keeps each city's town projects apart", () => {
    const state = finish(ready(), green, "library").state;
    // Blue's library is untouched by green's.
    expect(
      step(state, blue, give("library", { coins: 10 })).state.projects,
    ).toHaveLength(2);
  });

  it("lets every city pay into one shared project", () => {
    let state = ready();
    state = step(state, green, give("water-treatment", { coins: 300 })).state;
    state = step(state, blue, give("water-treatment", { coins: 100 })).state;
    expect(state.projects).toHaveLength(1);
    expect(state.projects[0]).toMatchObject({
      owner: null,
      paid: { coins: 400 },
      shares: { green: 300, blue: 100 },
    });
    const view = project(state, { kind: "projector" }, 1, []).projects.find(
      (p) => p.id === "water-treatment",
    );
    expect(view?.shares).toEqual([
      { cityId: "green", share: 0.75 },
      { cityId: "blue", share: 0.25 },
    ]);
  });

  it("logs a shared project's completion for the whole game", () => {
    const { events } = finish(ready(), green, "water-treatment");
    expect(events[1]).toEqual({
      type: "project.completed",
      city: undefined,
      payload: { projectId: "water-treatment", owner: null },
    });
  });

  it("prices shared projects for the size of the class", () => {
    expect(projectCost(createGame(5), "transit-line")).toEqual(
      PROJECTS["transit-line"].cost,
    );
    // 2 of 5 cities pay 2/5, rounded up.
    expect(projectCost(createGame(2), "transit-line")).toEqual({
      coins: 360,
      wood: 32,
      clay: 24,
    });
    // Town projects always cost the same.
    expect(projectCost(createGame(2), "library")).toEqual(
      PROJECTS.library.cost,
    );
  });
});

describe("what finished projects do", () => {
  it("Library: every workplace in its city makes 10% more", () => {
    let state = ready();
    state = step(state, green, {
      type: "build",
      payload: { kind: "farm", x: 9, y: 2 },
    }).state;
    const farm = city(state).buildings.at(-1);
    if (!farm) throw new Error("no farm");
    const before = buildingRates(state, farm).output.food ?? 0;
    state = finish(state, green, "library").state;
    expect(buildingRates(state, farm).output.food).toBeCloseTo(
      before * (1 + LIBRARY_OUTPUT),
    );
    // Not the hall's garden: it isn't a workplace.
    const hall = city(state).buildings[0];
    if (!hall) throw new Error("no hall");
    expect(buildingRates(state, hall).output.food).toBe(0.5);
  });

  it("Town Monument: +6 happiness, listed by name", () => {
    const state = finish(ready(), green, "monument").state;
    expect(happinessFactors(state, city(state))).toContainEqual({
      label: "Town Monument",
      value: MONUMENT_HAPPINESS,
    });
    expect(
      happinessFactors(state, city(state, "blue")).map((f) => f.label),
    ).not.toContain("Town Monument");
  });

  it("Transit Line: every city's pollution clears at 8% a day", () => {
    const start = ready();
    const smoky = (state: IdleState): IdleState => ({
      ...state,
      cities: {
        ...state.cities,
        red: { ...city(state, "red"), pollution: 10 },
      },
    });
    const without = step(smoky(start), system, { type: "tick" }).state;
    expect(city(without, "red").pollution).toBeCloseTo(
      10 * (1 - POLLUTION_DECAY),
    );
    const built = finish(start, green, "transit-line").state;
    const withLine = step(smoky(built), system, { type: "tick" }).state;
    expect(city(withLine, "red").pollution).toBeCloseTo(
      10 * (1 - TRANSIT_POLLUTION_DECAY),
    );
  });

  it("Water Treatment Plant: the river cleans twice as fast", () => {
    const dirty = (state: IdleState): IdleState => ({
      ...state,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, pollution: 20 },
      },
    });
    const start = ready();
    const without = step(dirty(start), system, { type: "tick" }).state;
    expect(without.commons.river.pollution).toBeCloseTo(20 * (1 - RIVER_DECAY));
    const built = finish(start, green, "water-treatment").state;
    const treated = step(dirty(built), system, { type: "tick" }).state;
    expect(treated.commons.river.pollution).toBeCloseTo(
      20 * (1 - RIVER_DECAY * 2),
    );
  });

  it("Water Treatment Plant: farm runoff no longer reaches the river", () => {
    // A riverside farm on green's land pollutes the river with runoff.
    let state = ready();
    const map = mapOf(state);
    const tile = map
      .plotTiles(map.cityInfo("green"))
      .find((t) => t.kind === "grass" && map.neighborOfKind(t.x, t.y, "water"));
    if (!tile) throw new Error("green has no riverside tile");
    state = step(state, green, {
      type: "build",
      payload: { kind: "farm", x: tile.x, y: tile.y },
    }).state;
    expect(
      step(state, system, { type: "tick" }).state.commons.river.pollution,
    ).toBeGreaterThan(0);
    state = finish(state, green, "water-treatment").state;
    expect(
      step(state, system, { type: "tick" }).state.commons.river.pollution,
    ).toBe(0);
  });
});

describe("project sites", () => {
  it.each(MAP_IDS)(
    "on %s, every site is open land outside the fences, one per tile",
    (mapId) => {
      const map = MAPS[mapId];
      const seen = new Set<string>();
      for (const id of PROJECT_IDS) {
        const owners =
          PROJECTS[id].scope === "shared"
            ? [null]
            : map.cities.map((c) => c.id);
        for (const owner of owners) {
          const site = projectSite(map, id, owner);
          const key = `${site.x},${site.y}`;
          expect(seen.has(key), `${id} ${owner} at ${key}`).toBe(false);
          seen.add(key);
          expect(map.tileAt(site.x, site.y)?.kind).toBe("grass");
          expect(map.cityAt(site.x, site.y)).toBeUndefined();
          if (owner) {
            // Close to its own city: at most 2 tiles from the fence.
            const { plot } = map.cityInfo(owner);
            const gap = Math.max(
              plot.x - site.x,
              site.x - (plot.x + plot.width - 1),
              plot.y - site.y,
              site.y - (plot.y + plot.height - 1),
            );
            expect(gap, `${id} ${owner}`).toBeLessThanOrEqual(2);
          }
        }
      }
    },
  );

  it("the water treatment plant sits by the river", () => {
    for (const map of Object.values(MAPS)) {
      const site = projectSite(map, "water-treatment", null);
      expect(map.neighborOfKind(site.x, site.y, "water")).toBeDefined();
    }
  });
});

describe("projection and saves", () => {
  it("shows every site, even before anyone pays", () => {
    const views = project(ready(), { kind: "projector" }, 1, []).projects;
    // 2 shared + 2 town projects × 5 cities.
    expect(views).toHaveLength(12);
    expect(views.every((v) => v.progress === 0 && !v.done)).toBe(true);
  });

  it("reports progress by value", () => {
    const state = step(ready(), green, give("library", { coins: 100 })).state;
    const library = project(state, { kind: "projector" }, 1, []).projects.find(
      (p) => p.id === "library" && p.owner === "green",
    );
    // 100 of 200 + 30×2 + 20×3 = 320.
    expect(library?.progress).toBe(0.31);
  });

  it("an older save without projects gets an empty list", () => {
    const { projects: _gone, ...old } = createGame(3);
    expect(withDefaults(old as IdleState).projects).toEqual([]);
  });
});
