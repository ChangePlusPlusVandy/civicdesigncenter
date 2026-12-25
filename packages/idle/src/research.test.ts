// Research (docs/IDLE-PROTOTYPE.md §Research).

import { describe, expect, it } from "vitest";
import { catalogProblem } from "./catalog.ts";
import { buildingRates, happinessFactors, mapOf } from "./economy.ts";
import type { BuildableKind, Good } from "./content.ts";
import type { CityId } from "./map.ts";
import { withDefaults } from "./migrate.ts";
import { project } from "./projection.ts";
import {
  PUBLIC_HEALTH_HAPPINESS,
  RESEARCH,
  RESEARCH_MIN_PEOPLE,
  closesBranch,
  type ResearchId,
} from "./research.ts";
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

const study = (researchId: ResearchId): Intent => ({
  type: "research",
  payload: { researchId },
});

function ticks(
  state: IdleState,
  count: number,
): {
  state: IdleState;
  events: GameEvent[];
} {
  let next = state;
  const events: GameEvent[] = [];
  for (let i = 0; i < count; i++) {
    const result = step(next, system, { type: "tick" });
    next = result.state;
    events.push(...result.events);
  }
  return { state: next, events };
}

// A running game where green has 10 people and plenty of coins.
function ready(): IdleState {
  const state = step(createGame(5), teacher, { type: "start" }).state;
  return {
    ...state,
    cities: {
      ...state.cities,
      green: {
        ...city(state),
        population: 10,
        coins: 3000,
        goods: { food: 150, wood: 100, clay: 100, copper: 50 },
      },
    },
  };
}

// Learns ideas one after another, ticking until each is done.
function learn(state: IdleState, ...ids: ResearchId[]): IdleState {
  let next = state;
  for (const id of ids) {
    next = step(next, green, study(id)).state;
    next = ticks(next, RESEARCH[id].ticks).state;
  }
  return next;
}

function place(state: IdleState, kind: Building["kind"]) {
  const map = mapOf(state);
  const tile = map
    .plotTiles(map.cityInfo("green"))
    .find(
      (t) =>
        t.kind === "grass" &&
        !city(state).buildings.some((b) => b.x === t.x && b.y === t.y) &&
        (kind !== "fishing-dock" || map.neighborOfKind(t.x, t.y, "water")) &&
        (kind !== "lumber-camp" || map.neighborOfKind(t.x, t.y, "woods")),
    );
  if (!tile) throw new Error(`no tile for ${kind}`);
  const next = step(state, green, {
    type: "build",
    payload: { kind: kind as never, x: tile.x, y: tile.y },
  }).state;
  return { state: next, building: city(next).buildings.at(-1) as Building };
}

describe("studying", () => {
  it("pays the coins up front and finishes after its ticks", () => {
    const before = ready();
    const started = step(before, green, study("clean-kilns"));
    expect(city(started.state).coins).toBe(city(before).coins - 60);
    expect(started.events).toEqual([
      {
        type: "research.started",
        city: "green",
        payload: { researchId: "clean-kilns", cost: 60, doneTick: 30 },
      },
    ]);
    const almost = ticks(started.state, 29);
    expect(almost.state.research.green?.done).toEqual([]);
    const done = ticks(almost.state, 1);
    expect(done.state.research.green).toEqual({
      done: ["clean-kilns"],
      current: null,
    });
    expect(done.events).toContainEqual({
      type: "research.completed",
      city: "green",
      payload: { researchId: "clean-kilns" },
    });
  });

  it("studies one idea at a time, each once, in tier order", () => {
    const busy = step(ready(), green, study("clean-kilns")).state;
    expect(errorOf(busy, green, study("public-health"))?.code).toBe(
      "NOT_ALLOWED",
    );
    expect(errorOf(ready(), green, study("careful-harvest"))?.message).toBe(
      "Finish Clean Kilns first.",
    );
    const learned = learn(ready(), "clean-kilns");
    expect(errorOf(learned, green, study("clean-kilns"))?.code).toBe(
      "NOT_ALLOWED",
    );
  });

  it("opens at 8 people and needs the coins", () => {
    const state = ready();
    const small = {
      ...state,
      cities: {
        ...state.cities,
        green: { ...city(state), population: RESEARCH_MIN_PEOPLE - 1 },
      },
    };
    expect(errorOf(small, green, study("clean-kilns"))?.code).toBe(
      "NOT_ALLOWED",
    );
    const poor = {
      ...state,
      cities: { ...state.cities, green: { ...city(state), coins: 10 } },
    };
    expect(errorOf(poor, green, study("clean-kilns"))?.code).toBe(
      "CANT_AFFORD",
    );
    expect(
      errorOf(state, green, study("cold-fusion" as ResearchId))?.code,
    ).toBe("BAD_REQUEST");
  });

  it("commits a city to one rival branch at tier 2", () => {
    // Tier 1 of both is fine.
    let state = learn(ready(), "clean-kilns", "steam-engines");
    state = step(state, green, study("careful-harvest")).state;
    // Studying a tier-2 idea already counts as the choice.
    state = ticks(state, RESEARCH["careful-harvest"].ticks).state;
    expect(errorOf(state, green, study("big-nets"))?.message).toBe(
      "Your city chose Green growth.",
    );
    // Civic stays open either way.
    expect(errorOf(state, green, study("public-health"))).toBeNull();
    expect(
      project(state, { kind: "projector" }, 1, []).research.find(
        (r) => r.cityId === "green",
      )?.branch,
    ).toBe("green");
  });

  it("says which branch an idea would close, until one is chosen", () => {
    const none = { done: [], current: null };
    expect(closesBranch(none, "careful-harvest")).toBe("industry");
    expect(closesBranch(none, "big-nets")).toBe("green");
    expect(closesBranch(none, "clean-kilns")).toBeNull();
    expect(closesBranch(none, "night-school")).toBeNull();
    expect(
      closesBranch(
        { done: ["clean-kilns", "careful-harvest"], current: null },
        "solar-power",
      ),
    ).toBeNull();
  });

  it("Industry Limits stops Heavy industry past tier 1", () => {
    const state = {
      ...learn(ready(), "steam-engines"),
      policies: ["industry-limits" as const],
    };
    expect(errorOf(state, green, study("big-nets"))?.message).toBe(
      "The Industry Limits rule stops this.",
    );
    expect(errorOf(state, green, study("clean-kilns"))).toBeNull();
  });

  it("only while the game runs", () => {
    const paused = step(ready(), teacher, { type: "pause" }).state;
    expect(errorOf(paused, green, study("clean-kilns"))?.code).toBe(
      "WRONG_PHASE",
    );
  });
});

describe("what research does", () => {
  it("Clean Kilns: 30% less pollution, 10% less clay", () => {
    const { state, building } = place(ready(), "clay-pit");
    const before = buildingRates(state, building);
    const after = buildingRates(learn(state, "clean-kilns"), building);
    expect(after.pollution).toBeCloseTo(before.pollution * 0.7, 2);
    expect(after.output.clay).toBeCloseTo((before.output.clay ?? 0) * 0.9, 2);
  });

  it("Steam Engines: 25% more clay, 25% more pollution", () => {
    const { state, building } = place(ready(), "clay-pit");
    const before = buildingRates(state, building);
    const after = buildingRates(learn(state, "steam-engines"), building);
    expect(after.pollution).toBeCloseTo(before.pollution * 1.25, 2);
    expect(after.output.clay).toBeCloseTo((before.output.clay ?? 0) * 1.25, 2);
  });

  it("Careful Harvest takes less from nature; Big Nets take more", () => {
    const { state, building } = place(ready(), "fishing-dock");
    const before = buildingRates(state, building);
    const careful = buildingRates(
      learn(state, "clean-kilns", "careful-harvest"),
      building,
    );
    expect(careful.takes?.amount).toBeCloseTo(
      (before.takes?.amount ?? 0) * 0.6,
    );
    expect(careful.output.food).toBeCloseTo((before.output.food ?? 0) * 0.8);
    const nets = buildingRates(
      learn(state, "steam-engines", "big-nets"),
      building,
    );
    expect(nets.takes?.amount).toBeCloseTo((before.takes?.amount ?? 0) * 1.3);
    expect(nets.output.food).toBeCloseTo((before.output.food ?? 0) * 1.3);
  });

  it("Solar Power and Factories change every workplace", () => {
    const { state, building } = place(ready(), "copper-mine");
    const before = buildingRates(state, building);
    const solar = buildingRates(
      learn(state, "clean-kilns", "careful-harvest", "solar-power"),
      building,
    );
    // Clean Kilns and Solar Power add up: 70% less pollution, 20% less copper.
    expect(solar.pollution).toBeCloseTo(before.pollution * 0.3, 2);
    expect(solar.output.copper).toBeCloseTo(
      (before.output.copper ?? 0) * 0.8,
      2,
    );
    const industry = buildingRates(
      learn(state, "steam-engines", "big-nets", "factories"),
      building,
    );
    expect(industry.pollution).toBeCloseTo(before.pollution * 1.75, 2);
    expect(industry.output.copper).toBeCloseTo(
      (before.output.copper ?? 0) * 1.45,
      2,
    );
  });

  // Every workplace, on open land with what it needs next door.
  const WORKPLACES: [BuildableKind, number, number][] = [
    ["farm", 9, 1],
    ["fishing-dock", 9, 1],
    ["lumber-camp", 12, 1],
    ["hunting-lodge", 12, 1],
    ["clay-pit", 11, 1],
    ["copper-mine", 11, 1],
  ];
  it.each([
    ["solar-power", 0.9, 0.6],
    ["factories", 1.2, 1.5],
  ] as const)(
    "%s changes goods everywhere, but pollution only at pits and mines, as its text says",
    (id, goods, pollution) => {
      const state = ready();
      const learned = {
        ...state,
        research: { green: { done: [id], current: null } },
      };
      const cleaner: string[] = [];
      for (const [kind, x, y] of WORKPLACES) {
        const building: Building = {
          id: "b1",
          kind,
          x,
          y,
          level: 1,
          running: true,
          status: "ok",
          lastOutput: {},
        };
        const before = buildingRates(state, building);
        const after = buildingRates(learned, building);
        for (const [good, amount] of Object.entries(before.output))
          expect(after.output[good as Good], kind).toBeCloseTo(
            amount * goods,
            2,
          );
        expect(after.pollution, kind).toBeCloseTo(
          before.pollution * pollution,
          2,
        );
        expect(after.riverPollution, kind).toBe(before.riverPollution);
        if (before.pollution !== after.pollution) cleaner.push(kind);
      }
      expect(cleaner).toEqual(["clay-pit", "copper-mine"]);
      expect(RESEARCH[id].effect).toMatch(
        /[Cc]lay pits and copper mines make \d+% (less|more) pollution/,
      );
    },
  );

  it("Public Health: +4 happiness, listed by name", () => {
    const state = learn(ready(), "public-health");
    expect(happinessFactors(state, city(state))).toContainEqual({
      label: "Public Health",
      value: PUBLIC_HEALTH_HAPPINESS,
    });
  });

  it("Night School: every workplace makes 5% more", () => {
    const { state, building } = place(ready(), "farm");
    const before = buildingRates(state, building).output.food ?? 0;
    const after = buildingRates(
      learn(state, "public-health", "night-school"),
      building,
    ).output.food;
    expect(after).toBeCloseTo(before * 1.05);
  });

  it("only changes the city that learned it", () => {
    const state = learn(ready(), "steam-engines");
    expect(state.research.blue).toBeUndefined();
  });
});

describe("saves", () => {
  it("an older save without research gets none", () => {
    const { research: _gone, ...old } = createGame(3);
    expect(withDefaults(old as IdleState).research).toEqual({});
  });
});
