import {
  outputModifiers,
  type Building,
  type Modifier,
  type Projection,
} from "@cs/idle";

function line({ source, amount }: Modifier, what: string): string {
  const percent = Math.round(Math.abs(amount) * 100);
  return `${source} ${amount < 0 ? "−" : "+"}${percent}% ${what}`;
}

// What changes this building's numbers, by name: "Library +10% goods".
export function buildingEffects(
  game: Pick<Projection, "mapId" | "projects">,
  building: Pick<Building, "kind" | "x" | "y">,
): string[] {
  return outputModifiers(game, building).map((m) => line(m, "goods"));
}
