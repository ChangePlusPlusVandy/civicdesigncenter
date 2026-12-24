// What the city's part of the map holds, tile by tile.

import {
  adjacentFeatureIds,
  buildingDef,
  mapOf,
  placementError,
  tileAt,
  usableFeatures,
  type BuildingState,
  type Cell,
  type GameState,
} from "@cs/engine";
import type { Scenario } from "@cs/shared";

export type Target = Cell & {
  // The nature the building could use there; empty when it touches none.
  features: string[];
};

// RULE-060: every tile this building type may be placed on.
export function targetTiles(
  scenario: Scenario,
  buildings: BuildingState[],
  city: string,
  type: string,
): Target[] {
  const def = buildingDef(scenario, type);
  if (!def) return [];
  // placementError reads only the buildings, and the projection holds every
  // building that can stand on the city's own plot.
  const state = { buildings } as GameState;
  return mapOf(scenario)
    .tiles.filter((t) => !placementError(scenario, state, city, def, t))
    .map(({ x, y }) => ({
      x,
      y,
      features: usableFeatures(scenario, def, { x, y }),
    }));
}

export type TileContent =
  | { kind: "building"; building: BuildingState; touches: string[] }
  | { kind: "feature"; feature: string }
  | { kind: "land"; city: string | null; touches: string[] };

export function contentOf(
  scenario: Scenario,
  buildings: BuildingState[],
  cell: Cell,
): TileContent {
  const map = mapOf(scenario);
  const building = buildings.find(
    (b) => b.cell?.x === cell.x && b.cell.y === cell.y,
  );
  if (building) {
    const def = buildingDef(scenario, building.type);
    return {
      kind: "building",
      building,
      touches: def ? usableFeatures(scenario, def, cell) : [],
    };
  }
  const tile = tileAt(map, cell.x, cell.y);
  if (tile?.featureId) return { kind: "feature", feature: tile.featureId };
  return {
    kind: "land",
    city: tile?.plotOf ?? null,
    touches: adjacentFeatureIds(map, cell.x, cell.y),
  };
}
