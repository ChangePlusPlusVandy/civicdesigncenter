// Saved games from before a field existed come back with it filled in, so
// the rules never meet a missing field.

import type { IdleState } from "./types.ts";

// The state with every field newer saves have.
export function withDefaults(state: IdleState): IdleState {
  return {
    ...state,
    projects: state.projects ?? [],
    research: state.research ?? {},
    moments: state.moments ?? {},
  };
}
