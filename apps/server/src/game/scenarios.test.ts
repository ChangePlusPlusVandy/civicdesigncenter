import { describe, expect, it } from "vitest";
import { ScenarioSchema } from "@cs/shared";
import { getScenario, scenarioOf } from "./scenarios.ts";

// A scenario a game stored before RULE-122: allowed then, past the limits now.
function legacyScenario() {
  const scenario = structuredClone(getScenario("lc2-default")!);
  scenario.description = "x".repeat(600);
  scenario.start.resources.lumber = 5000;
  return scenario;
}

describe("scenarioOf (RULE-121, RULE-122)", () => {
  it("loads a stored scenario from before the RULE-122 limits", () => {
    const stored = legacyScenario();
    expect(ScenarioSchema.safeParse(stored).success).toBe(false);
    const loaded = scenarioOf({ scenarioId: stored.id, scenario: stored });
    expect(loaded.start.resources.lumber).toBe(5000);
    expect(loaded.description).toHaveLength(600);
  });

  it("still refuses a stored scenario that is broken", () => {
    const stored = legacyScenario();
    stored.resources.push({ id: "constructor", name: "C" });
    expect(() =>
      scenarioOf({ scenarioId: stored.id, scenario: stored }),
    ).toThrow();
  });
});
