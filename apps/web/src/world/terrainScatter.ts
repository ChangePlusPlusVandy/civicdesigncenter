// Grass tufts, shrubs and stones scattered over empty land by seeded noise.
// Pure decoration: none of it changes a tile. Nothing grows on water, the
// skyline, clay or copper (their rocks mean something), and no extra trees
// stand in the woods, where trees count the wood left. Inside a city plot
// only grass tufts grow, and only on tiles with no building.

import { MAP_HEIGHT, MAP_WIDTH, type GameMap } from "@cs/idle";
import { fbm, seededRandom } from "./noise";
import { WATER_LEVEL, terrainOf, type TerrainData } from "./terrainField";
import { toWorld } from "./scene";

export interface ScatterSpot {
  x: number;
  y: number;
  z: number;
  scale: number;
  turn: number;
  // 0–1, picks a colour from the kind's palette.
  shade: number;
  // The tile it stands on (y * MAP_WIDTH + x), or -1 outside city plots,
  // where nothing is ever built.
  plotTile: number;
}

export type ScatterKind = "tufts" | "shrubs" | "stones";

export type Scatter = Record<ScatterKind, ScatterSpot[]>;

// The most of each kind drawn, on most devices and on weak ones.
export const SCATTER_LIMITS: Record<
  "full" | "low",
  Record<ScatterKind, number>
> = {
  full: { tufts: 520, shrubs: 90, stones: 60 },
  low: { tufts: 220, shrubs: 36, stones: 28 },
};

// Few CPU cores or a small screen: likely a school Chromebook or a tablet.
export function isLowEndDevice(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined")
    return false;
  const cores = navigator.hardwareConcurrency || 8;
  return cores <= 4 || Math.min(window.innerWidth, window.innerHeight) < 720;
}

function scatterFor(map: GameMap, terrain: TerrainData): Scatter {
  const random = seededRandom(terrain.seed ^ 0x9e3779b9);
  const candidates: Record<ScatterKind, (ScatterSpot & { rank: number })[]> = {
    tufts: [],
    shrubs: [],
    stones: [],
  };
  for (const tile of map.tiles) {
    const [cx, cz] = toWorld(tile.x, tile.y);
    const inPlot = map.cityAt(tile.x, tile.y) !== undefined;
    const plotTile = inPlot ? tile.y * MAP_WIDTH + tile.x : -1;
    const grows = tile.kind === "grass" || tile.kind === "woods";
    // Every tile draws the same count of random numbers, whatever grows, so
    // one tile's rules never shift another tile's scatter.
    for (let k = 0; k < 8; k++) {
      const roll = Array.from({ length: 7 }, random);
      const kind: ScatterKind = k < 5 ? "tufts" : k < 7 ? "shrubs" : "stones";
      if (!grows) continue;
      if (inPlot && kind !== "tufts") continue;
      if (kind === "shrubs" && tile.kind === "woods") continue;
      const reach = inPlot ? 0.34 : 0.44;
      const x = cx + (roll[0]! - 0.5) * 2 * reach;
      const z = cz + (roll[1]! - 0.5) * 2 * reach;
      const y = terrain.heightAt(x, z);
      if (y < WATER_LEVEL + 0.04) continue;
      // Shrubs and stones keep clear of fences.
      if (!inPlot && terrain.flatness(x, z) > 0) continue;
      const density = fbm(terrain.noise, x * 0.55 + 3, z * 0.55 - 1, 2);
      const keep =
        kind === "tufts"
          ? density + roll[2]! * 0.9 > 0.05
          : kind === "shrubs"
            ? density + roll[2]! * 0.5 > 0.45 ||
              (map.neighborOfKind(tile.x, tile.y, "woods") !== undefined &&
                roll[2]! > 0.55)
            : density < -0.25 || roll[2]! > 0.8;
      if (!keep) continue;
      candidates[kind].push({
        x,
        y,
        z,
        scale: 0.7 + roll[3]! * 0.6,
        turn: roll[4]! * Math.PI * 2,
        shade: roll[5]!,
        plotTile,
        rank: roll[6]!,
      });
    }
  }

  // In a random order, so a device that draws fewer spreads them evenly.
  const ranked = (kind: ScatterKind) =>
    candidates[kind]
      .sort((a, b) => a.rank - b.rank)
      .slice(0, SCATTER_LIMITS.full[kind])
      .map(({ rank: _rank, ...spot }) => spot);
  return {
    tufts: ranked("tufts"),
    shrubs: ranked("shrubs"),
    stones: ranked("stones"),
  };
}

const cache = new WeakMap<GameMap, Scatter>();

// Every spot that may hold decoration on this map, best first. The same on
// every device; weaker devices draw fewer of them.
export function scatterOf(map: GameMap): Scatter {
  let scatter = cache.get(map);
  if (!scatter) {
    scatter = scatterFor(map, terrainOf(map));
    cache.set(map, scatter);
  }
  return scatter;
}

// The spots to draw: the first `limit`, minus any on a plot tile that holds
// a building. `occupied` null means the buildings aren't known, so no plot
// tile gets any.
export function visibleSpots(
  spots: readonly ScatterSpot[],
  limit: number,
  occupied: ReadonlySet<number> | null,
): ScatterSpot[] {
  return spots
    .slice(0, limit)
    .filter(
      (spot) =>
        spot.plotTile < 0 ||
        (occupied !== null && !occupied.has(spot.plotTile)),
    );
}

// Plot tiles holding a building, as y * MAP_WIDTH + x.
export function occupiedTiles(
  buildings: Iterable<{ x: number; y: number }>,
): Set<number> {
  const tiles = new Set<number>();
  for (const { x, y } of buildings) {
    if (x >= 0 && y >= 0 && x < MAP_WIDTH && y < MAP_HEIGHT)
      tiles.add(y * MAP_WIDTH + x);
  }
  return tiles;
}
