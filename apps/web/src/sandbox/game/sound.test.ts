import { describe, expect, it } from "vitest";
import { soundLength } from "./sound";

describe("the projector's stings", () => {
  it("are short enough that a moment never drags", () => {
    for (const sting of ["season", "meeting", "finale"] as const) {
      expect(soundLength(sting)).toBeGreaterThan(0.3);
      expect(soundLength(sting)).toBeLessThanOrEqual(2.2);
    }
  });

  it("keeps the small sounds smaller than the stings", () => {
    expect(soundLength("build")).toBeLessThan(soundLength("season"));
    expect(soundLength("coin")).toBeLessThan(soundLength("finale"));
  });
});
