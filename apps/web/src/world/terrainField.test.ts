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

  it("paints each plot tile one even shade, unlike its neighbours'", () => {
    // Brightness of every triangle on tile (x, y), by its middle.
    const shades = new Map<string, number[]>();
    const { positions: p, colors } = terrain;
    for (let i = 0; i < p.length; i += 9) {
      const x = (p[i]! + p[i + 3]! + p[i + 6]!) / 3 + (MAP_WIDTH - 1) / 2;
      const y = (p[i + 2]! + p[i + 5]! + p[i + 8]!) / 3 + (MAP_HEIGHT - 1) / 2;
      const key = `${Math.round(x)},${Math.round(y)}`;
      shades.set(key, [...(shades.get(key) ?? []), colors[i + 1]!]);
    }
    for (const { plot } of map.cities) {
      for (let x = plot.x + 1; x < plot.x + plot.width - 1; x++) {
        for (let y = plot.y + 1; y < plot.y + plot.height - 1; y++) {
          const mine = shades.get(`${x},${y}`)!;
          const next = shades.get(`${x + 1},${y}`)!;
          expect(Math.max(...mine) / Math.min(...mine)).toBeCloseTo(1, 3);
          const ratio = mine[0]! / next[0]!;
          expect(Math.max(ratio, 1 / ratio)).toBeGreaterThan(1.08);
        }
      }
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

  it("clears decoration from a project's site outside the plots", () => {
    const { shrubs } = scatterOf(map);
    const site = {
      x: shrubs[0]!.tile % MAP_WIDTH,
      y: Math.floor(shrubs[0]!.tile / MAP_WIDTH),
    };
    const shown = visibleSpots(shrubs, shrubs.length, occupiedTiles([site]));
    expect(shown).toEqual(shrubs.filter((s) => s.tile !== shrubs[0]!.tile));
  });

  it("clears decoration from tiles with a building", () => {
    const { tufts } = scatterOf(map);
    const inPlot = tufts.filter((spot) => spot.inPlot);
    expect(inPlot.length).toBeGreaterThan(0);
    const built = inPlot.slice(0, 5).map((spot) => ({
      x: spot.tile % MAP_WIDTH,
      y: Math.floor(spot.tile / MAP_WIDTH),
    }));
    const occupied = occupiedTiles(built);
    const shown = visibleSpots(tufts, tufts.length, occupied);
    expect(shown.some((spot) => occupied.has(spot.tile))).toBe(false);
    expect(shown.length).toBeLessThan(tufts.length);
    // Buildings unknown: nothing grows in plots.
    expect(
      visibleSpots(tufts, tufts.length, null).every((s) => !s.inPlot),
    ).toBe(true);
    // A weaker device draws a subset of the same spots.
    const low = visibleSpots(tufts, SCATTER_LIMITS.low.tufts, occupied);
    expect(low.every((spot) => shown.includes(spot))).toBe(true);
  });
});
