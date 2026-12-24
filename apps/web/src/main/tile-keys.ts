import type { Cell } from "@cs/engine";

const DIRECTIONS: Record<string, readonly [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

// The tile an arrow key moves to: the closest one in that direction, as gaps
// are possible when only some tiles can be chosen. Null for other keys, and
// at the edge.
export function tileInDirection<T extends Cell>(
  tiles: readonly T[],
  from: Cell,
  key: string,
): T | null {
  const direction = DIRECTIONS[key];
  if (!direction) return null;
  const [dx, dy] = direction;
  let best: T | null = null;
  let bestCost = Infinity;
  for (const tile of tiles) {
    const x = tile.x - from.x;
    const y = tile.y - from.y;
    const ahead = x * dx + y * dy;
    if (ahead <= 0) continue;
    // Straight ahead beats a shorter way that leaves the row or column.
    const cost = ahead + 100 * Math.abs(x * dy + y * dx);
    if (cost < bestCost) [best, bestCost] = [tile, cost];
  }
  return best;
}

export const isArrow = (key: string) => key in DIRECTIONS;
