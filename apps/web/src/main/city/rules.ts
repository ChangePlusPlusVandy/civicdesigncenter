import { RULES, type Phase, type TeamProjection } from "@cs/engine";
import type { ActionType, Scenario } from "@cs/shared";
import { buildingOf, errorText, PHASES } from "../look";

export type Situation = { phase: Phase; paused: boolean; connected: boolean };

const DOING: Partial<Record<ActionType, string>> = {
  placeBid: "bid",
  placeBuilding: "place and switch buildings",
  removeBuilding: "switch or remove it",
};

// Why the players can't do something right now, or null when they can. The
// server checks again; this only explains a disabled control.
export function blocked(type: ActionType, now: Situation): string | null {
  if (now.phase === "ended") return errorText("GAME_ENDED");
  if (!now.connected) return errorText("OFFLINE");
  if (now.paused) return errorText("GAME_PAUSED");
  const phases = RULES[type].player?.phases ?? [];
  if (phases.includes(now.phase)) return null;
  if (now.phase === "lobby") return "The game hasn't started yet.";
  const names = phases.map((p) => PHASES[p].name).join(" or ");
  return `You can ${DOING[type] ?? "do this"} in the ${names} phase.`;
}

// How much a resource would fall below 0 next round; 0 when there is enough.
export const shortBy = (amount: number, change: number): number =>
  Math.max(0, -(amount + change));

// RULE-063: whether enough people are free to run one more such building.
export function freeWorkers(
  scenario: Scenario,
  state: Pick<TeamProjection, "city" | "workers">,
  type: string,
): boolean {
  const needed = buildingOf(scenario, type)?.workers ?? 0;
  return state.workers + needed <= (state.city?.stats.population ?? 0);
}
