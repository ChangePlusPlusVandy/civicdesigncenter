// Placing, removing and running buildings (GAME-RULES §8).

import type { BuildingDef, Scenario } from "@cs/shared";
import { buildingId } from "./auction.ts";
import {
  adjacentFeatureIds,
  buildMap,
  isOnPlot,
  neighbours,
  type GameMap,
} from "./map.ts";
import { fail, ok } from "./result.ts";
import type {
  Actor,
  BuildingState,
  Cell,
  Decision,
  GameState,
  RuleError,
} from "./types.ts";

// Scenarios never change while a game runs, so their maps are built once.
const maps = new WeakMap<Scenario, GameMap>();
export function mapOf(scenario: Scenario): GameMap {
  let map = maps.get(scenario);
  if (!map) maps.set(scenario, (map = buildMap(scenario)));
  return map;
}

export function buildingDef(
  scenario: Scenario,
  type: string,
): BuildingDef | undefined {
  return scenario.buildings.find((b) => b.id === type);
}

// The adjacent features this building type can use, in neighbour order.
export function usableFeatures(
  scenario: Scenario,
  def: BuildingDef,
  cell: Cell,
): string[] {
  const kind = def.adjacency?.featureKind;
  return adjacentFeatureIds(mapOf(scenario), cell.x, cell.y).filter(
    (id) => scenario.features.find((f) => f.id === id)?.kind === kind,
  );
}

function at(state: GameState, x: number, y: number): BuildingState | undefined {
  return state.buildings.find((b) => b.cell?.x === x && b.cell.y === y);
}

// RULE-060: why `def` can't stand on `cell`, or null when it can.
export function placementError(
  scenario: Scenario,
  state: GameState,
  city: string,
  def: BuildingDef,
  cell: Cell,
): { ok: false; error: RuleError } | null {
  if (!isOnPlot(mapOf(scenario), city, cell.x, cell.y)) {
    return fail("INVALID_CELL", `(${cell.x}, ${cell.y}) is not on the plot`);
  }
  if (at(state, cell.x, cell.y)) {
    return fail("CELL_OCCUPIED", `(${cell.x}, ${cell.y}) has a building`);
  }
  if (
    def.adjacency?.required &&
    usableFeatures(scenario, def, cell).length === 0
  ) {
    return fail(
      "NEEDS_FEATURE",
      `${def.id} must be next to ${def.adjacency.featureKind}`,
    );
  }
  return null;
}

export function placeBuilding(
  scenario: Scenario,
  state: GameState,
  city: string,
  id: string,
  { x, y }: Cell,
): Decision {
  const found = findOwn(state, { city }, id);
  if (!found.ok) return found;
  const { building } = found;
  if (building.cell) return fail("ALREADY_PLACED", `${id} is already placed`);
  const def = buildingDef(scenario, building.type)!;
  const cell = { x, y };
  const error = placementError(scenario, state, city, def, cell);
  if (error) return error;
  const map = mapOf(scenario);
  return ok({
    type: "building.placed",
    payload: {
      team: city,
      building: id,
      cell,
      adjacency: neighbours(map, x, y).flatMap((n) => {
        const b = at(state, n.x, n.y);
        return b ? [{ building: b.id, cell: { x: n.x, y: n.y } }] : [];
      }),
      features: adjacentFeatureIds(map, x, y),
    },
  });
}

// RULE-061: gone for good, as in LC2.
export function removeBuilding(
  state: GameState,
  actor: Actor,
  id: string,
): Decision {
  const found = findOwn(state, scope(actor), id);
  if (!found.ok) return found;
  const { building } = found;
  return ok({
    type: "building.removed",
    payload: { team: building.city, building: id, cell: building.cell },
  });
}

// RULE-062, RULE-063.
export function toggleBuilding(
  scenario: Scenario,
  state: GameState,
  actor: Actor,
  id: string,
): Decision {
  const found = findOwn(state, scope(actor), id);
  if (!found.ok) return found;
  const { building } = found;
  if (!building.cell) return fail("NOT_PLACED", `${id} is in storage`);
  if (!building.running) {
    const need =
      workersUsed(scenario, state, building.city) +
      buildingDef(scenario, building.type)!.workers;
    const people = state.cities[building.city]!.stats.population;
    if (need > people) {
      return fail(
        "NOT_ENOUGH_WORKERS",
        `needs ${need} workers, ${building.city} has ${people} people`,
      );
    }
  }
  return ok({
    type: "building.toggled",
    payload: {
      team: building.city,
      building: id,
      before: building.running,
      after: !building.running,
      applied: true,
    },
  });
}

export function workersUsed(
  scenario: Scenario,
  state: GameState,
  city: string,
): number {
  return state.buildings
    .filter((b) => b.city === city && b.running)
    .reduce((sum, b) => sum + buildingDef(scenario, b.type)!.workers, 0);
}

// RULE-133: the teacher hands a city a building, placed or in storage.
export function grantBuilding(
  scenario: Scenario,
  state: GameState,
  city: string,
  buildingType: string,
  cell: Cell | undefined,
): Decision {
  if (!Object.hasOwn(state.cities, city)) {
    return fail("UNKNOWN_CITY", `unknown city "${city}"`);
  }
  const def = buildingDef(scenario, buildingType);
  if (!def) {
    return fail("UNKNOWN_BUILDING", `unknown building type "${buildingType}"`);
  }
  if (cell) {
    const error = placementError(scenario, state, city, def, cell);
    if (error) return error;
  }
  return ok({
    type: "teacher.building_granted",
    payload: {
      team: city,
      building: buildingId(state.nextBuilding),
      buildingType,
      cell: cell ? { x: cell.x, y: cell.y } : null,
    },
  });
}

// A player reaches only their own city's buildings; the teacher reaches all.
type Scope = { city?: string };
const scope = (actor: Actor): Scope =>
  actor.kind === "player" ? { city: actor.cityId } : {};

function findOwn(
  state: GameState,
  { city }: Scope,
  id: string,
): { ok: true; building: BuildingState } | { ok: false; error: RuleError } {
  const building = state.buildings.find((b) => b.id === id);
  if (!building) return fail("UNKNOWN_BUILDING", `no building "${id}"`);
  if (city !== undefined && building.city !== city) {
    return fail("NOT_YOUR_BUILDING", `${id} belongs to another city`);
  }
  return { ok: true, building };
}
