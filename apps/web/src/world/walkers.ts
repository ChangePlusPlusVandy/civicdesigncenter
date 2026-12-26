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
export function pointAt(path: WalkPath, distance: number): [number, number] {
  const { minX, minZ, width, depth, perimeter } = path;
  const d = ((distance % perimeter) + perimeter) % perimeter;
  if (d < width) return [minX + d, minZ];
  if (d < width + depth) return [minX + width, minZ + d - width];
  if (d < 2 * width + depth)
    return [minX + width - (d - width - depth), minZ + depth];
  return [minX, minZ + depth - (d - 2 * width - depth)];
}
