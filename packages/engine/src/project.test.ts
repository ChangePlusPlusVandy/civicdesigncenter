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
    expect(p.buildings).toEqual([]);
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
    expect(p.gifts).toHaveLength(1);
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

  it("gives a seat without a team no city", () => {
    const p = project(scenario, state, { kind: "team", cityId: null });
    expect(p.city).toBeNull();
    expect(
      project(scenario, state, { kind: "team", cityId: "nope" }).city,
    ).toBeNull();
  });

  it("gives the reserved player audience the team's data", () => {
    const team = project(scenario, state, { kind: "team", cityId: "red" });
    const player = project(scenario, state, {
      kind: "player",
      cityId: "red",
      participantId: "p1",
    });
    expect({ ...player, audience: "team" }).toEqual(team);
  });

  it("returns copies that share nothing with the state", () => {
    const p = project(scenario, state, { kind: "team", cityId: "red" });
    p.city!.resources.lumber = 0;
    const t = project(scenario, state, { kind: "teacher" });
    t.cities.red!.resources.lumber = 0;
    expect(state.cities.red!.resources.lumber).toBe(9);
  });
});
