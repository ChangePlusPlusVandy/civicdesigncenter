import { describe, expect, it } from "vitest";
import { branchLabel, researchFor, researchPath } from "./research";

describe("research helpers", () => {
  it("gives an empty record to a city that hasn't studied", () => {
    expect(researchFor([], "green")).toEqual({
      cityId: "green",
      done: [],
      current: null,
      branch: null,
    });
  });

  it("sums up a city's choices in a few words", () => {
    expect(branchLabel(researchFor([], "red"))).toBe("Nothing yet");
    expect(
      branchLabel({
        cityId: "red",
        done: ["steam-engines", "big-nets"],
        current: null,
        branch: "industry",
      }),
    ).toBe("Heavy industry · 2 ideas");
    expect(
      branchLabel({
        cityId: "red",
        done: ["clean-kilns"],
        current: { id: "careful-harvest", doneTick: 90 },
        branch: "green",
      }),
    ).toBe("Green growth · 1 idea · studying Careful Harvest");
  });
});

describe("researchPath", () => {
  it("is empty before any research", () => {
    expect(researchPath(researchFor([], "red"))).toEqual({
      branch: null,
      learned: [],
      studying: null,
    });
  });

  it("lists learned ideas in order, the branch and the current study", () => {
    expect(
      researchPath({
        cityId: "red",
        done: ["clean-kilns", "public-health"],
        current: { id: "careful-harvest", doneTick: 90 },
        branch: "green",
      }),
    ).toEqual({
      branch: "Green growth",
      learned: [
        { icon: "🧱", name: "Clean Kilns" },
        { icon: "🩺", name: "Public Health" },
      ],
      studying: { icon: "🌱", name: "Careful Harvest" },
    });
  });
});
