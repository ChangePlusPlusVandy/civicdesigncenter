import { describe, expect, it } from "vitest";
import { PUFF_COUNT, PUFF_SECONDS, puffPart, secondsSince } from "./dust";

describe("puffPart", () => {
  it("starts near the building and spreads out as it rises", () => {
    const start = puffPart(0, 0)!;
    const later = puffPart(PUFF_SECONDS * 0.6, 0)!;
    expect(Math.hypot(start.x, start.z)).toBeCloseTo(0.15);
    expect(Math.hypot(later.x, later.z)).toBeGreaterThan(0.4);
    expect(later.y).toBeGreaterThan(start.y);
  });

  it("fades out and is gone at the end", () => {
    expect(puffPart(PUFF_SECONDS * 0.9, 3)!.opacity).toBeLessThan(0.1);
    expect(puffPart(PUFF_SECONDS, 3)).toBeNull();
    expect(puffPart(-0.1, 3)).toBeNull();
  });

  it("spreads the clouds evenly around the building", () => {
    const angles = Array.from({ length: PUFF_COUNT }, (_, i) => {
      const part = puffPart(0.2, i)!;
      return Math.atan2(part.z, part.x);
    });
    expect(new Set(angles.map((a) => a.toFixed(3))).size).toBe(PUFF_COUNT);
  });
});

describe("secondsSince", () => {
  it("starts again when the scene clock restarts, so no animation hangs", () => {
    const start = { current: null as number | null };
    expect(secondsSince(start, 40)).toBe(0);
    expect(secondsSince(start, 40.5)).toBe(0.5);
    expect(secondsSince(start, 0.25)).toBe(0);
    expect(secondsSince(start, 1.25)).toBe(1);
  });
});
