import { describe, expect, it } from "vitest";
import { toWorld } from "./scene";
import { pointAt, walkPath } from "./walkers";

const plot = { x: 2, y: 3, width: 4, height: 4 };

describe("walkPath", () => {
  it("sends one walker per two people, from 1 to 10", () => {
    expect(walkPath(plot, 0, "#f00").count).toBe(1);
    expect(walkPath(plot, 4, "#f00").count).toBe(2);
    expect(walkPath(plot, 9, "#f00").count).toBe(5);
    expect(walkPath(plot, 60, "#f00").count).toBe(10);
  });

  it("runs just inside the city's fence", () => {
    const path = walkPath(plot, 4, "#f00");
    const [x0, z0] = toWorld(plot.x, plot.y);
    expect(path.minX).toBeCloseTo(x0 - 0.5 + 0.12);
    expect(path.minZ).toBeCloseTo(z0 - 0.5 + 0.12);
    expect(path.perimeter).toBeCloseTo(2 * (3.76 + 3.76));
  });
});

describe("pointAt", () => {
  const path = walkPath(plot, 4, "#f00");
  const { minX, minZ, width, depth, perimeter } = path;

  it("goes round the corners clockwise", () => {
    expect(pointAt(path, 0)).toEqual([minX, minZ]);
    expect(pointAt(path, width)[0]).toBeCloseTo(minX + width);
    expect(pointAt(path, width + depth)[1]).toBeCloseTo(minZ + depth);
    expect(pointAt(path, 2 * width + depth)[0]).toBeCloseTo(minX);
  });

  it("wraps past the end and backwards", () => {
    const [x, z] = pointAt(path, 1);
    expect(pointAt(path, 1 + perimeter)[0]).toBeCloseTo(x);
    expect(pointAt(path, 1 - perimeter)[1]).toBeCloseTo(z);
    expect(pointAt(path, -0.5)[0]).toBeCloseTo(minX);
  });
});
