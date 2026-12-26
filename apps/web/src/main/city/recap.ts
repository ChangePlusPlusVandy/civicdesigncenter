import type { CityRound, Gift } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { buildingName, featureName, num, resourceName } from "../look";

// REQ-073: a team's own choices round by round, from its `recap`, and how
// the nature it could see changed for the whole class.

export type RecapRound = {
  round: number;
  won: string[];
  ran: number;
  skipped: number;
  // "4 fish from the Lake"
  took: string[];
  gave: number;
  got: number;
  stats: CityRound["city"]["stats"];
};

export function recapRounds(
  scenario: Scenario,
  recap: readonly CityRound[],
  gifts: readonly Gift[],
  cityId: string,
): RecapRound[] {
  return recap.map((r) => {
    const took = new Map<string, number>();
    for (const use of r.uses) {
      for (const [stock, change] of Object.entries(use.change)) {
        if (change >= 0) continue;
        const key = `${stock}\u0000${use.feature}`;
        took.set(key, (took.get(key) ?? 0) - change);
      }
    }
    return {
      round: r.round,
      won: r.city.won.map((type) => buildingName(scenario, type)),
      ran: r.city.ran,
      skipped: r.city.skipped,
      took: [...took].map(([key, n]) => {
        const [stock, feature] = key.split("\u0000") as [string, string];
        return `${num(n)} ${resourceName(scenario, stock).toLowerCase()} from ${featureName(scenario, feature)}`;
      }),
      gave: gifts.filter((g) => g.round === r.round && g.from === cityId)
        .length,
      got: gifts.filter((g) => g.round === r.round && g.to === cityId).length,
      stats: r.city.stats,
    };
  });
}

// Up to two lines on how the nature beside the city changed for the class,
// with what the city took: "Lake went from 50 to 12 fish. Your buildings
// took 8 from it in all." Biggest fall first.
export function classOutcome(
  scenario: Scenario,
  recap: readonly CityRound[],
): string[] {
  const last = recap.at(-1);
  if (!last) return [];
  const harvestable = new Set(
    [...scenario.resources, ...scenario.natureResources].map((r) => r.id),
  );
  const lines: { fall: number; text: string }[] = [];
  for (const feature of scenario.features) {
    const now = last.features[feature.id];
    if (!now) continue;
    for (const [stock, start] of Object.entries(feature.stocks)) {
      if (!harvestable.has(stock) || start <= 0) continue;
      const end = now[stock] ?? 0;
      if (end >= start) continue;
      const mine = recap.reduce(
        (n, r) =>
          n +
          r.uses.reduce(
            (m, u) =>
              u.feature === feature.id
                ? m - Math.min(0, u.change[stock] ?? 0)
                : m,
            0,
          ),
        0,
      );
      const name = resourceName(scenario, stock).toLowerCase();
      lines.push({
        fall: (start - end) / start,
        text: `${featureName(scenario, feature.id)} went from ${num(start)} to ${num(end)} ${name}. ${
          mine > 0
            ? `Your buildings took ${num(mine)} from it in all.`
            : "Your buildings took none."
        }`,
      });
    }
  }
  return lines
    .sort((a, b) => b.fall - a.fall)
    .slice(0, 2)
    .map((l) => l.text);
}

export const wonText = (won: string[]) =>
  won.length === 0 ? null : `Won ${won.join(", ")}`;

export const ranText = (r: RecapRound) =>
  r.ran + r.skipped === 0
    ? "No buildings running"
    : `${r.ran} ${r.ran === 1 ? "building" : "buildings"} ran${r.skipped ? `, ${r.skipped} skipped` : ""}`;

export const giftText = (r: RecapRound) =>
  r.gave + r.got === 0
    ? null
    : [
        r.gave ? `gave ${r.gave} ${r.gave === 1 ? "gift" : "gifts"}` : "",
        r.got ? `got ${r.got}` : "",
      ]
        .filter(Boolean)
        .join(", ")
        .replace(/^./, (c) => c.toUpperCase());
