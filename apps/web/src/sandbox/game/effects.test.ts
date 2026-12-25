import { describe, expect, it } from "vitest";
import { createGame, project, type BuildingKind } from "@cs/idle";
import { buildingEffects } from "./effects";

// The projector's view of a game where green's Library is finished and red
// has learned Solar Power and Big Nets.
function view() {
  const state = createGame(2);
  return project(
    {
      ...state,
      research: {
        red: { done: ["solar-power", "big-nets"], current: null },
      },
      projects: [
        {
          id: "library",
          owner: "green",
          paid: {},
          shares: {},
          completedTick: 5,
        },
      ],
    },
    { kind: "projector" },
    1,
    [],
  );
}

describe("building effects", () => {
  it("names the Library on its own city's workplaces only", () => {
    // Green's hall is at (10, 1) and Red's at (2, 2).
    const at = (kind: "farm" | "park", x: number, y: number) =>
      buildingEffects(view(), { kind, x, y });
    expect(at("farm", 9, 1)).toEqual(["Library +10% goods"]);
    expect(at("park", 9, 1)).toEqual([]);
  });

  it("names research, and pollution only where a building makes some", () => {
    const red = (kind: BuildingKind) =>
      buildingEffects(view(), { kind, x: 1, y: 1 });
    expect(red("farm")).toEqual(["Solar Power −10% goods"]);
    expect(red("clay-pit")).toEqual([
      "Solar Power −10% goods",
      "Solar Power −40% pollution",
    ]);
    expect(red("lumber-camp")).toEqual([
      "Solar Power −10% goods",
      "Big Nets and Saws +30% goods",
      "Big Nets and Saws +30% taken from nature",
    ]);
  });
});
