// Civic projects as every audience sees them. A project is a public build,
// like a building, so everyone sees its progress and who paid into it.

import type { Bundle } from "./content.ts";
import { mapOf } from "./economy.ts";
import type { CityId } from "./map.ts";
import {
  PROJECT_IDS,
  PROJECTS,
  findProject,
  projectCost,
  projectProgress,
  projectSite,
  type ProjectId,
} from "./projects.ts";
import type { IdleState } from "./types.ts";

export interface ProjectView {
  id: ProjectId;
  // The city for a town project; null for a shared one.
  owner: CityId | null;
  cost: Bundle;
  paid: Bundle;
  // 0 to 1, by value.
  progress: number;
  done: boolean;
  completedTick: number | null;
  // Each city's part of what has been paid, 0 to 1, biggest first.
  shares: { cityId: CityId; share: number }[];
  // The construction site on the map.
  site: { x: number; y: number };
}

// One view per shared project, and one per town project per city, even
// before anyone pays, so the map and panels can show the empty sites.
export function projectViews(state: IdleState): ProjectView[] {
  const map = mapOf(state);
  const views: ProjectView[] = [];
  for (const id of PROJECT_IDS) {
    const owners: (CityId | null)[] =
      PROJECTS[id].scope === "shared" ? [null] : state.cityIds;
    for (const owner of owners) {
      const record = findProject(state, id, owner);
      const total = Object.values(record?.shares ?? {}).reduce(
        (sum, value) => sum + (value ?? 0),
        0,
      );
      views.push({
        id,
        owner,
        cost: projectCost(state, id),
        paid: record?.paid ?? {},
        progress: projectProgress(state, id, owner),
        done: (record?.completedTick ?? null) !== null,
        completedTick: record?.completedTick ?? null,
        shares: (Object.entries(record?.shares ?? {}) as [CityId, number][])
          .map(([cityId, value]) => ({
            cityId,
            share: total ? Math.round((value / total) * 100) / 100 : 0,
          }))
          .sort((a, b) => b.share - a.share),
        site: projectSite(map, id, owner),
      });
    }
  }
  return views;
}
