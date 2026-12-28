import { describe, expect, it } from "vitest";
import { createNoise2D, fbm, seedFrom, seededRandom } from "./noise";

describe("seededRandom", () => {
  it("gives the same numbers for the same seed", () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const first = Array.from({ length: 20 }, () => a());
    expect(Array.from({ length: 20 }, () => b())).toEqual(first);
    expect(first.every((n) => n >= 0 && n < 1)).toBe(true);
  });

  it("gives different numbers for different seeds", () => {
    expect(seededRandom(1)()).not.toBe(seededRandom(2)());
  });
});

describe("seedFrom", () => {
  it("turns the same text into the same seed", () => {
    expect(seedFrom("nashville")).toBe(seedFrom("nashville"));
    expect(seedFrom("nashville")).not.toBe(seedFrom("classic"));
  });
});

describe("createNoise2D", () => {
  const points = Array.from({ length: 50 }, (_, i) => [i * 0.37, i * -0.61]);

  it("is deterministic for a seed", () => {
    const a = createNoise2D(seedFrom("classic"));
    const b = createNoise2D(seedFrom("classic"));
    for (const [x, y] of points) expect(a(x!, y!)).toBe(b(x!, y!));
  });

  it("changes with the seed", () => {
    const a = createNoise2D(1);
    const b = createNoise2D(2);
    expect(points.some(([x, y]) => a(x!, y!) !== b(x!, y!))).toBe(true);
  });

  it("stays in [-1, 1] and varies smoothly", () => {
    const noise = createNoise2D(7);
    for (let i = 0; i < 400; i++) {
      const x = i * 0.13;
      const y = i * 0.07;
      const value = noise(x, y);
      expect(Math.abs(value)).toBeLessThanOrEqual(1);
      expect(Math.abs(noise(x + 0.001, y) - value)).toBeLessThan(0.02);
    }
  });
});

describe("fbm", () => {
  it("is deterministic and stays in [-1, 1]", () => {
    const noise = createNoise2D(3);
    for (let i = 0; i < 100; i++) {
      const value = fbm(noise, i * 0.21, i * 0.17);
      expect(value).toBe(fbm(noise, i * 0.21, i * 0.17));
      expect(Math.abs(value)).toBeLessThanOrEqual(1);
    }
  });
});
