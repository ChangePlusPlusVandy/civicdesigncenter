import { ScenarioSchema } from "@cs/shared";
import { describe, expect, it } from "vitest";
import lc2 from "../../../scenarios/lc2-default.json";
import { project } from "./project.ts";
import { createInitialState } from "./state.ts";
import type { GameState } from "./types.ts";

const scenario = ScenarioSchema.parse(lc2);
const state = createInitialState(scenario, 42);
state.cities.red!.resources.lumber = 9;

const withSecret: GameState = {
  ...state,
  lots: [{ id: "b1", buildingType: "farm", resource: "clay" }],
  bids: { b1: { red: 3, green: 2 } },
  gifts: [
    { round: 1, from: "green", to: "blue", resource: "clay", amount: 2 },
    { round: 1, from: "pink", to: "red", resource: "clay", amount: 1 },
  ],
  nextBuilding: 5,
  buildings: [
    { id: "b2", type: "farm", city: "red", cell: null, running: false },
    { id: "b3", type: "farm", city: "green", cell: null, running: false },
  ],
};
// Red is ready and works one farm; nothing else is placed.
const cell = { x: 1, y: 1 };
const farm = { id: "b4", type: "farm", city: "red", cell, running: true };
const working: GameState = {
  ...withSecret,
  cities: { ...state.cities, red: { ...state.cities.red!, ready: true } },
  buildings: [...withSecret.buildings, farm],
};

describe("project (ARCH-023)", () => {
  it("gives the teacher the full state", () => {
    const p = project(scenario, withSecret, { kind: "teacher" });
    expect(p.audience).toBe("teacher");
    expect(p).toMatchObject({ ...withSecret });
  });

  it("gives the projector every city's stats and no resources, seed or rng", () => {
    const p = project(scenario, withSecret, { kind: "projector" });
    for (const secret of ["bids", "seed", "rng", "report", "nextBuilding"]) {
      expect(p).not.toHaveProperty(secret);
    }
    // Stored buildings are a team's own business.
    expect(p.buildings).toEqual([]);
    const { buildings } = project(scenario, working, { kind: "projector" });
    expect(buildings).toEqual([farm]);
    expect(p.gifts[0]).toEqual({ round: 1, from: "green", to: "blue" });
    expect(Object.keys(p.cities).sort()).toEqual(
      Object.keys(state.cities).sort(),
    );
    for (const city of Object.values(p.cities)) {
      expect(Object.keys(city).sort()).toEqual(["ready", "stats", "wealth"]);
    }
  });

  it("gives a team only its own city (ARCH-082)", () => {
    const p = project(scenario, withSecret, { kind: "team", cityId: "red" });
    expect(p.cityId).toBe("red");
    expect(p.city?.resources.lumber).toBe(9);
    expect(p.bids).toEqual({ b1: 3 });
    expect(p.buildings.map((b) => b.id)).toEqual(["b2"]);
    // Gifts it got or gave, no others.
    expect(p.gifts).toEqual([withSecret.gifts[1]]);
    const giver = project(scenario, withSecret, {
      kind: "team",
      cityId: "pink",
    });
    expect(giver.gifts).toEqual([withSecret.gifts[1]]);
    expect(JSON.stringify(p)).not.toContain("green");
    expect(p).not.toHaveProperty("rng");
    expect(p).not.toHaveProperty("seed");
    // RULE-032: a neighbour's building stays hidden, even inside the view.
    const { x, y } = scenario.cities.find((c) => c.id === "red")!.view;
    const near = project(
      scenario,
      {
        ...withSecret,
        buildings: [
          {
            id: "b3",
            type: "farm",
            city: "green",
            cell: { x, y },
            running: true,
          },
        ],
      },
      { kind: "team", cityId: "red" },
    );
    expect(near.buildings).toEqual([]);
    // RULE-032: only features in the city's view.
    const seen = Object.keys(p.features);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.length).toBeLessThan(Object.keys(state.features).length);
  });

  it("tells everyone the game's progress and how many are ready", () => {
    const progress = {
      scenarioId: "lc2-default",
      round: 1,
      phase: "lobby",
      paused: false,
      endReason: null,
      phaseStartedAt: null,
      ready: { count: 1, total: 5 },
      lots: withSecret.lots,
      lotResults: [],
    };
    for (const audience of [
      { kind: "projector" },
      { kind: "team", cityId: "blue" },
    ] as const) {
      expect(project(scenario, working, audience)).toMatchObject(progress);
    }
  });

  it("counts a team's own people at work and its wealth", () => {
    const team = (cityId: string) =>
      project(scenario, working, { kind: "team", cityId });
    // 9 lumber + 4 clay + 4 copper; food is not wealth (RULE-042).
    expect(team("red")).toMatchObject({ workers: 1, wealth: 17 });
    expect(team("green")).toMatchObject({ workers: 0, wealth: 12 });
  });

  it("gives a seat without a team an empty view", () => {
    for (const cityId of [null, "nope"]) {
      expect(
        project(scenario, withSecret, { kind: "team", cityId }),
      ).toMatchObject({
        cityId,
        city: null,
        wealth: 0,
        workers: 0,
        forecast: {},
        bids: {},
        buildings: [],
        features: {},
        runs: [],
        change: null,
        spill: 0,
        gifts: [],
      });
    }
  });

  it("returns a new object that may share the state's leaves", () => {
    // Projections are read-only: they reuse the state's objects instead of
    // copying them (project-sharing.test.ts shows the output is unchanged).
    const p = project(scenario, state, { kind: "team", cityId: "red" });
    expect(p).not.toBe(state);
    expect(p.city).toBe(state.cities.red);
    const t = project(scenario, state, { kind: "teacher" });
    expect(t).not.toBe(state);
    expect(t.cities).toBe(state.cities);
  });
});
