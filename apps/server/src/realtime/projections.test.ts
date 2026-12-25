import { createInitialState, project } from "@cs/engine";
import { ScenarioSchema } from "@cs/shared";
import { describe, expect, it } from "vitest";
import lc2 from "../../../../scenarios/lc2-default.json";
import { projectionOf } from "./projections.ts";

const scenario = ScenarioSchema.parse(lc2);

describe("projectionOf", () => {
  it("projects each audience once per state (ARCH-021)", () => {
    const state = Object.freeze(createInitialState(scenario, 1));
    const red = { kind: "team", cityId: "red" } as const;
    const first = projectionOf(scenario, state, red);
    expect(first).toStrictEqual(project(scenario, state, red));
    // A reconnect or presence refresh at the same version reuses it.
    expect(projectionOf(scenario, state, { ...red })).toBe(first);
    // Another audience, state or scenario is projected afresh.
    const green = projectionOf(scenario, state, {
      kind: "team",
      cityId: "green",
    });
    expect(green).not.toBe(first);
    expect(green).toStrictEqual(
      project(scenario, state, { kind: "team", cityId: "green" }),
    );
    const next = { ...state, round: state.round + 1 };
    expect(projectionOf(scenario, next, red)).not.toBe(first);
    expect(projectionOf({ ...scenario }, state, red)).not.toBe(first);
  });

  it("keeps audiences that see different data apart (ARCH-024)", () => {
    const state = createInitialState(scenario, 2);
    const kinds = [
      projectionOf(scenario, state, { kind: "teacher" }),
      projectionOf(scenario, state, { kind: "projector" }),
      projectionOf(scenario, state, { kind: "team", cityId: null }),
      projectionOf(scenario, state, { kind: "team", cityId: "red" }),
      projectionOf(scenario, state, {
        kind: "player",
        cityId: "red",
        participantId: "p1",
      }),
    ];
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(kinds.map((p) => p.audience)).toEqual([
      "teacher",
      "projector",
      "team",
      "team",
      "player",
    ]);
  });
});
