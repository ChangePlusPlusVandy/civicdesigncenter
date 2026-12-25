// The "contribute" intent: a city pays coins and goods into a civic project
// (docs/IDLE-PROTOTYPE.md §Civic projects).

import { GOODS, type Bundle } from "./content.ts";
import { applyBundle, canAfford, isBundle, missing } from "./economy.ts";
import {
  PROJECT_MIN_PEOPLE,
  PROJECTS,
  bundleValue,
  findProject,
  projectOwner,
  projectRemaining,
  type ProjectId,
} from "./projects.ts";
import type {
  CityState,
  GameEvent,
  IdleState,
  ProjectState,
  ReduceResult,
} from "./types.ts";

const KEYS = ["coins", ...GOODS] as const;

// Pays what the city offers into the project, never more than is still
// needed: anything over is left with the city. Finishes the project when
// the last of it is paid.
export function contribute(
  state: IdleState,
  city: CityState,
  payload: { projectId: ProjectId; give: Bundle },
): ReduceResult {
  const { projectId, give } = payload ?? {};
  if (!Object.hasOwn(PROJECTS, projectId ?? "") || !isBundle(give)) {
    return fail("BAD_REQUEST", "Pick a project and what to give.");
  }
  if (city.population < PROJECT_MIN_PEOPLE) {
    return fail(
      "NOT_ALLOWED",
      `Civic projects open when your city has ${PROJECT_MIN_PEOPLE} people.`,
    );
  }
  const owner = projectOwner(projectId, city.id);
  const existing = findProject(state, projectId, owner);
  if (existing && existing.completedTick !== null) {
    return fail("NOT_ALLOWED", `The ${PROJECTS[projectId].name} is finished.`);
  }

  const remaining = projectRemaining(state, projectId, owner);
  const given: Bundle = {};
  for (const key of KEYS) {
    const amount = Math.min(give[key] ?? 0, remaining[key] ?? 0);
    if (amount > 0) given[key] = amount;
  }
  if (!Object.keys(given).length) {
    return fail(
      "BAD_REQUEST",
      `The ${PROJECTS[projectId].name} doesn't need any more of that.`,
    );
  }
  if (!canAfford(city, given)) {
    return fail("CANT_AFFORD", `You need more ${missing(city, given)}.`);
  }

  const paid: Bundle = { ...existing?.paid };
  for (const [key, amount] of Object.entries(given)) {
    paid[key as keyof Bundle] =
      (paid[key as keyof Bundle] ?? 0) + (amount ?? 0);
  }
  const done = KEYS.every((key) => (remaining[key] ?? 0) <= (given[key] ?? 0));
  const project: ProjectState = {
    id: projectId,
    owner,
    paid,
    shares: {
      ...existing?.shares,
      [city.id]: (existing?.shares[city.id] ?? 0) + bundleValue(given),
    },
    completedTick: done ? state.tick : null,
  };
  const projects = existing
    ? state.projects.map((p) => (p === existing ? project : p))
    : [...(state.projects ?? []), project];
  const events: GameEvent[] = [
    {
      type: "project.contributed",
      city: city.id,
      payload: { projectId, owner, given },
    },
  ];
  if (done) {
    events.push({
      type: "project.completed",
      city: owner ?? undefined,
      payload: { projectId, owner },
    });
  }
  return {
    ok: true,
    state: {
      ...state,
      projects,
      cities: { ...state.cities, [city.id]: applyBundle(city, given, -1) },
    },
    events,
  };
}

function fail(
  code: "BAD_REQUEST" | "NOT_ALLOWED" | "CANT_AFFORD",
  message: string,
): ReduceResult {
  return { ok: false, error: { code, message } };
}
