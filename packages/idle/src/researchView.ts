// Each city's research as everyone sees it. Choices are public, so cities
// can see who went green and who went industrial.

import type { CityId } from "./map.ts";
import { cityResearch, committedBranch, type ResearchId } from "./research.ts";
import type { IdleState } from "./types.ts";

export interface ResearchView {
  cityId: CityId;
  done: ResearchId[];
  current: { id: ResearchId; doneTick: number } | null;
  // The rival branch the city committed to at tier 2, or null.
  branch: "green" | "industry" | null;
}

export function researchViews(state: IdleState): ResearchView[] {
  return state.cityIds.map((cityId) => {
    const research = cityResearch(state, cityId);
    return {
      cityId,
      done: research.done,
      current: research.current,
      branch: committedBranch(research),
    };
  });
}
