// Named changes to what a building makes, so the game can show why ("Library
// +10%") instead of a hidden formula. Each system adds its own list here.

import { getMap } from "./map.ts";
import {
  projectHappiness,
  projectOutputModifiers,
  type Modifier,
  type ProjectsDone,
} from "./projects.ts";
import { researchHappiness, researchModifiers } from "./research.ts";
import type { Building, CityState, IdleState } from "./types.ts";

export type { Modifier } from "./projects.ts";

// What the modifiers read. The browser can build it from a projection, to name
// them with the same code.
export type ModifierState = Pick<IdleState, "mapId" | "research"> &
  ProjectsDone;

// Every named boost or cut to a building's output, as shares (0.1 = +10%).
export function outputModifiers(
  state: ModifierState,
  building: Pick<Building, "kind" | "x" | "y">,
): Modifier[] {
  const cityId = getMap(state.mapId).cityAt(building.x, building.y)?.id;
  return [
    ...projectOutputModifiers(state, cityId, building.kind),
    ...researchModifiers(state, cityId, building.kind, "output"),
  ];
}

// Named changes to a building's pollution, as shares (-0.3 = 30% less).
export function pollutionModifiers(
  state: ModifierState,
  building: Pick<Building, "kind" | "x" | "y">,
): Modifier[] {
  const cityId = getMap(state.mapId).cityAt(building.x, building.y)?.id;
  return researchModifiers(state, cityId, building.kind, "pollution");
}

// Named changes to how much a building takes from the river or woods.
export function takeModifiers(
  state: ModifierState,
  building: Pick<Building, "kind" | "x" | "y">,
): Modifier[] {
  const cityId = getMap(state.mapId).cityAt(building.x, building.y)?.id;
  return researchModifiers(state, cityId, building.kind, "takes");
}

// Happiness reasons from finished projects and research.
export function extraHappiness(
  state: IdleState,
  city: Pick<CityState, "id">,
): { label: string; value: number }[] {
  return [
    ...projectHappiness(state, city),
    ...researchHappiness(state, city.id),
  ];
}

// The total of a list of modifiers.
export function sumModifiers(modifiers: readonly Modifier[]): number {
  return modifiers.reduce((sum, modifier) => sum + modifier.amount, 0);
}
