// How a civic project's construction site looks as payments come in:
// an empty plot with a sign, then a foundation, then scaffolding and a crane
// with the building rising inside, then the finished landmark.

import type { ProjectView } from "@cs/idle";

export type ConstructionStage = "planned" | "foundation" | "scaffold" | "done";

// Whether anything stands on a project's site. Town plots stay empty until
// their city starts paying; shared ones show a sign from the start so the
// class knows something is planned.
export function siteShows(
  project: Pick<ProjectView, "progress" | "done" | "owner">,
): boolean {
  return (
    !project.owner ||
    constructionStage(project.progress, project.done) !== "planned"
  );
}

// Below this share of the price, the site is still a foundation.
export const FOUNDATION_UNTIL = 1 / 3;

export function constructionStage(
  progress: number,
  done: boolean,
): ConstructionStage {
  if (done) return "done";
  if (progress <= 0) return "planned";
  return progress < FOUNDATION_UNTIL ? "foundation" : "scaffold";
}

// How much of the building stands inside the scaffolding: from a quarter at
// the start of the scaffold stage to nearly all of it just before the end.
export function risenShare(progress: number): number {
  const t = (progress - FOUNDATION_UNTIL) / (1 - FOUNDATION_UNTIL);
  return 0.25 + Math.min(Math.max(t, 0), 1) * 0.65;
}
