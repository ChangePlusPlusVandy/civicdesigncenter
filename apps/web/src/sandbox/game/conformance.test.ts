// Checks the student-facing claims in docs/agents/IDLE-PROTOTYPE.md §Each student's
// experience: the first-day tutorial and the advisor.

import { describe, expect, it } from "vitest";
import { createGame, project, reduce, type IdleState } from "@cs/idle";
import { advise } from "./advisor";
import { STEPS } from "./tutorial";

describe("IDLE-PROTOTYPE §Each student's experience", () => {
  it("tutorial: six steps (land, supplies, farm, houses, City tab, sharing the river)", () => {
    expect(STEPS.map((step) => step.id)).toEqual([
      "welcome",
      "resources",
      "farm",
      "house",
      "city",
      "share",
    ]);
    // The action steps finish when the city really does them.
    expect(STEPS.filter((step) => step.done).map((step) => step.id)).toEqual([
      "farm",
      "house",
      "city",
    ]);
  });

  it("advisor: problems come first, then ideas with a button that does them", () => {
    const started = reduce(
      createGame(2),
      { kind: "teacher" },
      { type: "start" },
    );
    if (!started.ok) throw new Error(started.error.message);
    const city = started.state.cities.green;
    if (!city) throw new Error("no city");
    // A hungry city with no farm.
    const state: IdleState = {
      ...started.state,
      cities: {
        ...started.state.cities,
        green: { ...city, goods: { ...city.goods, food: 0 } },
      },
    };
    const view = project(
      state,
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      [],
    );
    if (!view.myCity) throw new Error("no city view");
    const tips = advise(view, view.myCity);
    expect(tips[0]?.tone).toBe("warn");
    const firstIdea = tips.findIndex((tip) => tip.tone === "idea");
    expect(firstIdea).toBeGreaterThan(0);
    expect(tips.slice(firstIdea).every((tip) => tip.tone === "idea")).toBe(
      true,
    );
    expect(tips.find((tip) => tip.id === "first-food")?.action?.build).toBe(
      "farm",
    );
  });
});
