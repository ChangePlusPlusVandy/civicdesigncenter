import type { Scenario } from "@cs/shared";
import { seedRng } from "./rng.ts";
import { cityStart } from "./teacher.ts";
import type { CityState, FeatureState, GameState } from "./types.ts";

// The state a game starts in: the lobby, before the teacher starts it. Every
// city gets the scenario's starting resources and stats.
export function createInitialState(
  scenario: Scenario,
  seed: number,
): GameState {
  const cities: Record<string, CityState> = {};
  for (const city of scenario.cities) {
    cities[city.id] = { ...cityStart(scenario), ready: false };
  }

  const features: Record<string, FeatureState> = {};
  for (const feature of scenario.features) {
    features[feature.id] = { stocks: { ...feature.stocks } };
  }

  const rng = seedRng(seed);
  return {
    scenarioId: scenario.id,
    round: scenario.start.round,
    phase: "lobby",
    paused: false,
    endReason: null,
    phaseStartedAt: null,
    seed: rng,
    rng,
    cities,
    features,
    buildings: [],
    nextBuilding: 1,
    lots: [],
    bids: {},
    lotResults: [],
    report: null,
    gifts: [],
    history: [],
    debrief: false,
  };
}
