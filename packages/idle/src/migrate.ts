// Saved games from before a field existed come back with it filled in, so
// the rules never meet a missing field.

import { startStory } from "./story.ts";
import type { IdleState } from "./types.ts";

// The state with every field newer saves have.
export function withDefaults(state: IdleState): IdleState {
  return {
    ...state,
    projects: state.projects ?? [],
    research: state.research ?? {},
    moments: state.moments ?? {},
    // Games saved before the story existed start it from when they load.
    story: state.story ?? startStory(state),
    debrief: state.debrief ?? { showing: false, plays: 0 },
  };
}
