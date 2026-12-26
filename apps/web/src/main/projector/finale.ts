import type { EndReason, ProjectorProjection } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { num, PHASES } from "../look";
import { NATURE_GONE } from "../phaseCue";

// What the projector's closing card says (REQ-038). Whole-class totals only:
// there is no win state (REQUIREMENTS §1), so no city is ranked or named.
// Everything comes from the projector projection, which holds only public
// data (REQ-032).

export type FinaleTotal = { label: string; value: string };

// One harvestable resource, summed over every nature feature on the map.
export type NatureLeft = {
  id: string;
  name: string;
  left: number;
  start: number;
};

// "3 rounds together": the round the game ended in. A game ended from the
// lobby has had no lots, and played no round.
export function finaleTitle({
  round,
  lots,
  lotResults,
}: Pick<ProjectorProjection, "round" | "lots" | "lotResults">): string {
  if (lots.length === 0 && lotResults.length === 0) return PHASES.ended.name;
  return round === 1 ? "1 round together" : `${round} rounds together`;
}

// Why the game ended, when it was not the teacher's choice (RULE-090).
export function finaleReason(endReason: EndReason | null): string | null {
  return endReason === "resources_exhausted" ? NATURE_GONE : null;
}

export function finaleTotals(
  state: Pick<ProjectorProjection, "cities" | "buildings" | "gifts">,
): FinaleTotal[] {
  const cities = Object.values(state.cities);
  const sum = (stat: "population" | "pollution") =>
    cities.reduce((total, city) => total + city.stats[stat], 0);
  // The projection holds placed buildings only.
  const running = state.buildings.filter((b) => b.running).length;
  return [
    {
      label: "Buildings running",
      value: `${num(running)} of ${num(state.buildings.length)}`,
    },
    { label: "Gifts given", value: num(state.gifts.length) },
    { label: "People in all cities", value: num(sum("population")) },
    { label: "Pollution in all cities", value: num(sum("pollution")) },
  ];
}

// What nature has left of each harvestable resource, against the start.
// Pollution is not a resource (RULE-090), so it is left out here.
export function natureLeft(
  scenario: Scenario,
  features: ProjectorProjection["features"],
): NatureLeft[] {
  return [...scenario.resources, ...scenario.natureResources].flatMap(
    ({ id, name }) => {
      let start = 0;
      let left = 0;
      for (const feature of scenario.features) {
        if (!(id in feature.stocks)) continue;
        start += feature.stocks[id] ?? 0;
        left += features[feature.id]?.stocks[id] ?? 0;
      }
      return start > 0 ? [{ id, name, left, start }] : [];
    },
  );
}
