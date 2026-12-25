import { describe, expect, it } from "vitest";
import { createGame, project } from "@cs/idle";
import { buildingEffects } from "./effects";

// The projector's view of a game where green's Library is finished.
function view() {
  const state = createGame(2);
  return project(
    {
      ...state,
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
    expect(at("farm", 1, 1)).toEqual([]);
  });
});
