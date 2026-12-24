// The team's round report (RULE-070, RULE-086).

import { wealthOf, type BuildingRun, type CityChange } from "@cs/engine";

export type Row = { id: string; before: number; after: number };

// Every resource and stat at the start and the end of the round.
// `change.before` is taken after the buildings ran, so what they made and used
// is taken off again to get what the city started the round with.
// `spill` is pollution nature gave back once the city's own part was done.
export function roundRows(
  runs: BuildingRun[],
  change: CityChange,
  spill = 0,
): Row[] {
  const { before } = change;
  const after = { ...change.after, pollution: change.after.pollution + spill };
  const start: Record<string, number> = {
    ...before.resources,
    population: before.population,
    happiness: before.happiness,
    pollution: before.pollution,
  };
  for (const run of runs) {
    for (const [id, n] of Object.entries(run.inputs)) {
      start[id] = (start[id] ?? 0) + n;
    }
    for (const [id, n] of Object.entries(run.outputs)) {
      start[id] = (start[id] ?? 0) - n;
    }
  }
  const startResources = Object.fromEntries(
    Object.keys(after.resources).map((id) => [id, start[id] ?? 0]),
  );
  return rows({ ...start, resources: startResources } as Summary, after);
}

type Summary = CityChange["after"];

export function rows(before: Summary, after: Summary): Row[] {
  return [
    ...Object.keys(after.resources).map((id) => ({
      id,
      before: before.resources[id] ?? 0,
      after: after.resources[id]!,
    })),
    ...(["population", "happiness", "pollution"] as const).map((id) => ({
      id,
      before: before[id],
      after: after[id],
    })),
    {
      id: "wealth",
      before: wealthOf(before.resources),
      after: wealthOf(after.resources),
    },
  ];
}
