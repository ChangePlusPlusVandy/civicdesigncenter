import { describe, expect, it } from "vitest";
import {
  BIRDS_PER_WOODS,
  BOIDS,
  birdsFor,
  createFlock,
  lifeTier,
  mulberry32,
  stepFlock,
  type FlockBounds,
} from "./boids";

const bounds: FlockBounds = { x: 2, z: -3, radius: 2, minY: 2, maxY: 3 };

function snapshot(seed: number, seconds: number, frame: number) {
  const flock = createFlock(12, bounds, seed);
  for (let t = 0; t < seconds; t += frame) stepFlock(flock, frame);
  return flock;
}

describe("mulberry32", () => {
  it("repeats for a seed and stays in [0, 1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });
});

describe("stepFlock", () => {
  it("flies the same way for the same seed", () => {
    const a = snapshot(5, 3, 1 / 60);
    const b = snapshot(5, 3, 1 / 60);
    expect(Array.from(a.px)).toEqual(Array.from(b.px));
    expect(Array.from(a.vz)).toEqual(Array.from(b.vz));
  });

  it("keeps every bird over its woods and between the heights", () => {
    // The smallest and largest circles Birds.tsx uses, at both tiers' sizes.
    for (const radius of [1, 2.2]) {
      for (const size of [BIRDS_PER_WOODS.low, BIRDS_PER_WOODS.high]) {
        const flock = createFlock(size, { ...bounds, radius }, 9);
        let farthest = 0;
        for (let t = 0; t < 60; t += 1 / 30) {
          stepFlock(flock, 1 / 30);
          for (let i = 0; i < size; i++) {
            farthest = Math.max(
              farthest,
              Math.hypot(flock.px[i]! - bounds.x, flock.pz[i]! - bounds.z),
            );
            expect(flock.py[i]!).toBeGreaterThan(bounds.minY - 0.6);
            expect(flock.py[i]!).toBeLessThan(bounds.maxY + 0.6);
          }
        }
        expect(farthest).toBeLessThan(radius * 1.25);
      }
    }
  });

  it("keeps speeds between the limits", () => {
    const flock = snapshot(3, 10, 1 / 60);
    for (let i = 0; i < flock.size; i++) {
      const speed = Math.hypot(flock.vx[i]!, flock.vy[i]!, flock.vz[i]!);
      expect(speed).toBeGreaterThanOrEqual(BOIDS.minSpeed - 1e-4);
      expect(speed).toBeLessThanOrEqual(BOIDS.maxSpeed + 1e-4);
    }
  });

  it("moves about as far at 20 fps as at 60 fps (delta time)", () => {
    const fast = createFlock(1, bounds, 1);
    const slow = createFlock(1, bounds, 1);
    const start = [fast.px[0]!, fast.pz[0]!];
    stepFlock(fast, 1 / 60);
    stepFlock(fast, 1 / 60);
    stepFlock(fast, 1 / 60);
    stepFlock(slow, 1 / 20);
    const moved = (f: typeof fast) =>
      Math.hypot(f.px[0]! - start[0]!, f.pz[0]! - start[1]!);
    expect(moved(slow)).toBeCloseTo(moved(fast), 2);
  });

  it("keeps birds apart (separation)", () => {
    const flock = snapshot(11, 20, 1 / 30);
    let closest = Infinity;
    for (let i = 0; i < flock.size; i++) {
      for (let j = i + 1; j < flock.size; j++) {
        closest = Math.min(
          closest,
          Math.hypot(
            flock.px[i]! - flock.px[j]!,
            flock.py[i]! - flock.py[j]!,
            flock.pz[i]! - flock.pz[j]!,
          ),
        );
      }
    }
    expect(closest).toBeGreaterThan(0.02);
  });

  it("leaves birds past `active` where they are", () => {
    const flock = createFlock(6, bounds, 2);
    const before = flock.px[5];
    stepFlock(flock, 0.5, 3);
    expect(flock.px[5]).toBe(before);
    expect(flock.px[0]).not.toBe(createFlock(6, bounds, 2).px[0]);
  });

  it("ignores a zero or broken frame time", () => {
    const flock = createFlock(3, bounds, 4);
    const before = Array.from(flock.px);
    stepFlock(flock, 0);
    stepFlock(flock, Number.NaN);
    expect(Array.from(flock.px)).toEqual(before);
  });
});

describe("birdsFor", () => {
  it("follows the woods' health and leaves a collapsed woods empty", () => {
    expect(birdsFor(100, false, "high")).toBe(BIRDS_PER_WOODS.high);
    expect(birdsFor(50, false, "high")).toBe(
      Math.round(BIRDS_PER_WOODS.high / 2),
    );
    expect(birdsFor(80, true, "high")).toBe(0);
    expect(birdsFor(100, false, "low")).toBe(BIRDS_PER_WOODS.low);
    expect(birdsFor(140, false, "low")).toBe(BIRDS_PER_WOODS.low);
  });
});

describe("lifeTier", () => {
  it("gives weak or small devices the low tier", () => {
    expect(lifeTier(8, 1080)).toBe("high");
    expect(lifeTier(4, 1080)).toBe("low");
    expect(lifeTier(8, 600)).toBe("low");
  });
});
