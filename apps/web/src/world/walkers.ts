// Where each city's walkers stroll: a loop just inside its fence
// (Settlements.tsx Walkers).

import { toWorld } from "./scene";

export interface WalkPath {
  count: number;
  minX: number;
  minZ: number;
  width: number;
  depth: number;
  perimeter: number;
  seedX: number;
  seedY: number;
  color: string;
}

// The walkers' path: just inside the city's fence.
export function walkPath(
  plot: { x: number; y: number; width: number; height: number },
  population: number,
  color: string,
): WalkPath {
  const count = Math.min(Math.max(Math.round(population / 2), 1), 10);
  const [x0, z0] = toWorld(plot.x, plot.y);
  const inset = 0.12;
  const width = plot.width - inset * 2;
  const depth = plot.height - inset * 2;
  return {
    count,
    minX: x0 - 0.5 + inset,
    minZ: z0 - 0.5 + inset,
    width,
    depth,
    perimeter: 2 * (width + depth),
    seedX: plot.x,
    seedY: plot.y,
    color,
  };
}

// The point `distance` along the path, clockwise from its top-left corner.
// Written into `out` when given, so a frame loop makes no garbage.
export function pointAt(
  path: WalkPath,
  distance: number,
  out: [number, number] = [0, 0],
): [number, number] {
  const { minX, minZ, width, depth, perimeter } = path;
  const d = ((distance % perimeter) + perimeter) % perimeter;
  if (d < width) {
    out[0] = minX + d;
    out[1] = minZ;
  } else if (d < width + depth) {
    out[0] = minX + width;
    out[1] = minZ + d - width;
  } else if (d < 2 * width + depth) {
    out[0] = minX + width - (d - width - depth);
    out[1] = minZ + depth;
  } else {
    out[0] = minX;
    out[1] = minZ + depth - (d - 2 * width - depth);
  }
  return out;
}
