// The built-in scenarios (REQ-050), and the one each game is played with.
// Bundled into the server build, so the runtime image needs no scenario
// files.

import {
  ScenarioSchema,
  StoredScenarioSchema,
  type Scenario,
} from "@cs/shared";
import lc2Default from "../../../../scenarios/lc2-default.json";
import nashvilleV1 from "../../../../scenarios/nashville-v1.json";

export const builtInScenarios: Scenario[] = [lc2Default, nashvilleV1].map(
  (json) => ScenarioSchema.parse(json),
);

export const DEFAULT_SCENARIO_ID = "lc2-default";

export function getScenario(id: string): Scenario | undefined {
  return builtInScenarios.find((s) => s.id === id);
}

// A `games` row's scenario: its own copy, or the built-in one for rows
// written before games kept a copy.
export function scenarioOf(row: {
  scenarioId: string;
  scenario: unknown;
}): Scenario {
  // Stored copies skip the RULE-122 limits: a game created before them must
  // still load.
  if (row.scenario !== null) return StoredScenarioSchema.parse(row.scenario);
  const builtIn = getScenario(row.scenarioId);
  if (!builtIn) throw new Error("UNKNOWN_SCENARIO");
  return builtIn;
}
