import { describe, expect, it } from "vitest";
import { MAPS, MAP_HEIGHT, MAP_WIDTH } from "@cs/idle";
import { toWorld } from "./scene";
import { WATER_LEVEL, terrainOf, terrainWithSeed } from "./terrainField";
import {
  SCATTER_LIMITS,
  occupiedTiles,
  scatterOf,
  visibleSpots,
} from "./terrainScatter";

describe.each(Object.values(MAPS))("terrain on $name", (map) => {
  const terrain = terrainOf(map);

  it("is the same every time for a map", () => {
    const again = terrainWithSeed(map, terrain.seed);
    expect(again.positions).toEqual(terrain.positions);
    expect(again.colors).toEqual(terrain.colors);
    expect(again.water).toEqual(terrain.water);
  });

  it("changes with the seed", () => {
    expect(terrainWithSeed(map, terrain.seed + 1).positions).not.toEqual(
      terrain.positions,
    );
  });

  it("keeps every city plot flat at the tile tops", () => {
    for (const city of map.cities) {
      const { plot } = city;
      for (let x = plot.x - 0.5; x <= plot.x + plot.width - 0.5; x += 0.25) {
        for (let y = plot.y - 0.5; y <= plot.y + plot.height - 0.5; y += 0.25) {
          const [wx, wz] = toWorld(x, y);
          expect(terrain.heightAt(wx, wz), `${city.name} ${x},${y}`).toBe(0);
        }
      }
    }
  });

  it("puts every water tile under water and every land tile above it", () => {
    for (const tile of map.tiles) {
      const [x, z] = toWorld(tile.x, tile.y);
      const height = terrain.heightAt(x, z);
      if (tile.kind === "water") expect(height).toBeLessThan(WATER_LEVEL);
      else expect(height).toBeGreaterThan(WATER_LEVEL + 0.03);
    }
  });

  it("covers the whole map with land triangles and closes the sides", () => {
    // Two triangles per quad, 4×4 quads per tile, plus the island's sides.
    const quads = MAP_WIDTH * MAP_HEIGHT * 16;
    const sides = 2 * (MAP_WIDTH + MAP_HEIGHT) * 4;
    expect(terrain.positions.length).toBe((quads + sides) * 2 * 9);
    expect(terrain.colors.length).toBe(terrain.positions.length);
    expect(terrain.water.length).toBeGreaterThan(0);
  });

  it("scatters decoration only on empty land, within the caps", () => {
    const scatter = scatterOf(map);
    for (const [kind, spots] of Object.entries(scatter)) {
      expect(spots.length).toBeGreaterThan(0);
      expect(spots.length).toBeLessThanOrEqual(
        SCATTER_LIMITS.full[kind as keyof typeof scatter],
      );
      for (const spot of spots) {
        const tile = map.tileAt(
          Math.round(spot.x + (MAP_WIDTH - 1) / 2),
          Math.round(spot.z + (MAP_HEIGHT - 1) / 2),
        );
        expect(tile?.kind === "grass" || tile?.kind === "woods").toBe(true);
        expect(spot.y).toBeGreaterThan(WATER_LEVEL);
        const inPlot = tile ? map.cityAt(tile.x, tile.y) : undefined;
        if (kind !== "tufts") expect(inPlot).toBeUndefined();
        if (tile?.kind === "woods") expect(kind).not.toBe("shrubs");
      }
    }
  });

  it("clears decoration from tiles with a building", () => {
    const { tufts } = scatterOf(map);
    const inPlot = tufts.filter((spot) => spot.plotTile >= 0);
    expect(inPlot.length).toBeGreaterThan(0);
    const built = inPlot.slice(0, 5).map((spot) => ({
      x: spot.plotTile % MAP_WIDTH,
      y: Math.floor(spot.plotTile / MAP_WIDTH),
    }));
    const occupied = occupiedTiles(built);
    const shown = visibleSpots(tufts, tufts.length, occupied);
    expect(shown.some((spot) => occupied.has(spot.plotTile))).toBe(false);
    expect(shown.length).toBeLessThan(tufts.length);
    // Buildings unknown: nothing grows in plots.
    expect(
      visibleSpots(tufts, tufts.length, null).every((s) => s.plotTile < 0),
    ).toBe(true);
    // A weaker device draws a subset of the same spots.
    const low = visibleSpots(tufts, SCATTER_LIMITS.low.tufts, occupied);
    expect(low.every((spot) => shown.includes(spot))).toBe(true);
  });
});
