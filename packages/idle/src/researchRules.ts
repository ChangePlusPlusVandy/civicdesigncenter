// The "research" intent: a city pays coins to start studying an idea
// (docs/IDLE-PROTOTYPE.md §Research).

import { applyBundle } from "./economy.ts";
import {
  RESEARCH,
  cityResearch,
  researchProblem,
  type ResearchId,
} from "./research.ts";
import type { CityState, IdleState, ReduceResult } from "./types.ts";

// Starts the study if the city may and can pay; it finishes on a later tick.
export function startResearch(
  state: IdleState,
  city: CityState,
  payload: { researchId: ResearchId },
): ReduceResult {
  const id = payload?.researchId;
  if (!Object.hasOwn(RESEARCH, id ?? "")) {
    return {
      ok: false,
      error: { code: "BAD_REQUEST", message: "Pick an idea to study." },
    };
  }
  const problem = researchProblem(state, city, id);
  if (problem)
    return { ok: false, error: { code: "NOT_ALLOWED", message: problem } };
  const { cost, ticks } = RESEARCH[id];
  if (city.coins < cost) {
    return {
      ok: false,
      error: { code: "CANT_AFFORD", message: `That costs ${cost} coins.` },
    };
  }
  const doneTick = state.tick + ticks;
  return {
    ok: true,
    state: {
      ...state,
      cities: {
        ...state.cities,
        [city.id]: applyBundle(city, { coins: cost }, -1),
      },
      research: {
        ...state.research,
        [city.id]: {
          done: cityResearch(state, city.id).done,
          current: { id, doneTick },
        },
      },
    },
    events: [
      {
        type: "research.started",
        city: city.id,
        payload: { researchId: id, cost, doneTick },
      },
    ],
  };
}
