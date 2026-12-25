// Named changes to what a building makes, so the game can show why ("Library
// +10%") instead of a hidden formula. Each system adds its own list here.

import { getMap } from "./map.ts";
import { projectOutputModifiers, type Modifier } from "./projects.ts";
import type { Building, IdleState } from "./types.ts";

export type { Modifier } from "./projects.ts";

// Every named boost or cut to a building's output, as shares (0.1 = +10%).
export function outputModifiers(
  state: IdleState,
  building: Pick<Building, "kind" | "x" | "y">,
): Modifier[] {
  const cityId = getMap(state.mapId).cityAt(building.x, building.y)?.id;
  return [...projectOutputModifiers(state, cityId, building.kind)];
}

// The total of a list of modifiers.
export function sumModifiers(modifiers: readonly Modifier[]): number {
  return modifiers.reduce((sum, modifier) => sum + modifier.amount, 0);
}
