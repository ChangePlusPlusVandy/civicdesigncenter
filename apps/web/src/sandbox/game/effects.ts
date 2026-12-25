import {
  BUILDINGS,
  outputModifiers,
  pollutionModifiers,
  takeModifiers,
  type Building,
  type Modifier,
  type Projection,
} from "@cs/idle";

function line({ source, amount }: Modifier, what: string): string {
  const percent = Math.round(Math.abs(amount) * 100);
  return `${source} ${amount < 0 ? "−" : "+"}${percent}% ${what}`;
}

// What changes this building's numbers, by name: "Library +10% goods". Says
// nothing about pollution for a building that makes none.
export function buildingEffects(
  game: Pick<Projection, "mapId" | "projects" | "research">,
  building: Pick<Building, "kind" | "x" | "y">,
): string[] {
  const state = {
    mapId: game.mapId,
    projects: game.projects,
    research: Object.fromEntries(
      game.research.map(({ cityId, done, current }) => [
        cityId,
        { done, current },
      ]),
    ),
  };
  return [
    ...outputModifiers(state, building).map((m) => line(m, "goods")),
    ...(BUILDINGS[building.kind].pollution
      ? pollutionModifiers(state, building).map((m) => line(m, "pollution"))
      : []),
    ...takeModifiers(state, building).map((m) => line(m, "taken from nature")),
  ];
}
