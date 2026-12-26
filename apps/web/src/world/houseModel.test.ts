import { describe, expect, it } from "vitest";
import { houseParts, type Look } from "./houseModel";

const look: Look = {
  variant: 0,
  gloom: 0,
  soot: 0,
  fill: 1,
  litShare: 1,
  crowded: false,
  boarded: false,
  thriving: false,
};
const home = (level: number, over: Partial<Look> = {}) =>
  houseParts({
    id: "b1",
    color: "#d9574a",
    level,
    seed: 3,
    look: { ...look, ...over },
  });
const windows = (level: number, over: Partial<Look> = {}) =>
  home(level, over)
    .filter((part) => part.finish === "glass")
    .map((part) => part.lit);

describe("houseParts", () => {
  it("lights every window of a full, happy home, upstairs too", () => {
    expect(windows(1)).toEqual([true, true]);
    // Three cottages, two of them with an upstairs window.
    expect(windows(2)).toEqual([true, true, true, true, true]);
    expect(windows(3)).toEqual([true, true, true]);
  });

  it("lights only the cottages someone lives in", () => {
    expect(windows(2, { fill: 0.3 })).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(windows(2, { litShare: 0 })).not.toContain(true);
  });

  it("boards up some dark windows of a very unhappy home", () => {
    const boards = home(2, { litShare: 0, boarded: true }).filter(
      (part) => part.color === "#8a7358",
    );
    expect(boards.length).toBeGreaterThan(0);
  });
});
