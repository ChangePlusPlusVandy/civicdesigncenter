import type { Scenario } from "@cs/shared";
import { applyEvent } from "./apply.ts";
import { createInitialState } from "./state.ts";
import type { GameEvent, GameState } from "./types.ts";

// Rebuilds a game from its seed and its event log (RULE-004). The tests hold
// it to the live state; the server does not use it, and rehydrates from the
// latest snapshot instead (ARCH-053).
export function replay(
  scenario: Scenario,
  seed: number,
  events: readonly GameEvent[],
): GameState {
  return events.reduce(applyEvent, createInitialState(scenario, seed));
}
