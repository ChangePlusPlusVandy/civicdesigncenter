// The record of each resolved round (RULE-079) and what each audience may see
// of it for the class debrief (REQ-070 – REQ-073).

import type { StatId } from "@cs/shared";
import { own } from "./result.ts";
import type { Amounts, GameState, NatureUse, RoundRecord } from "./types.ts";
import { wealthOf } from "./wealth.ts";

// RULE-079: the round as it ended, taken from the state when `round.snapshot`
// is applied. The last resolution (`report`) and the last auction's results
// (`lotResults`) are still the round's own then.
export function roundRecord(state: GameState): RoundRecord {
  const runs = state.report?.runs ?? [];
  const cities: RoundRecord["cities"] = {};
  for (const [id, city] of Object.entries(state.cities)) {
    const mine = runs.filter((r) => r.city === id);
    cities[id] = {
      resources: { ...city.resources },
      stats: { ...city.stats },
      wealth: wealthOf(city.resources),
      placed: state.buildings.filter((b) => b.city === id && b.cell).length,
      ran: mine.filter((r) => !r.skipReason).length,
      skipped: mine.filter((r) => r.skipReason).length,
      won: state.lotResults.flatMap((l) =>
        l.result === "won" && l.city === id ? [l.buildingType] : [],
      ),
    };
  }
  const uses: NatureUse[] = [];
  for (const run of runs) {
    if (!run.feature || run.skipReason) continue;
    const change = difference(run.natureBefore, run.natureAfter);
    if (Object.keys(change).length === 0) continue;
    const same = uses.find(
      (u) =>
        u.city === run.city &&
        u.buildingType === run.buildingType &&
        u.feature === run.feature,
    );
    if (same) {
      same.count += 1;
      for (const [k, n] of Object.entries(change)) {
        same.change[k] = (own(same.change, k) ?? 0) + n;
      }
    } else {
      uses.push({
        city: run.city,
        buildingType: run.buildingType,
        feature: run.feature,
        count: 1,
        change,
      });
    }
  }
  return {
    round: state.round,
    features: Object.fromEntries(
      Object.entries(state.features).map(([id, f]) => [id, { ...f.stocks }]),
    ),
    cities,
    uses,
  };
}

// after − before for every stock that changed.
function difference(before: Amounts, after: Amounts): Amounts {
  const change: Amounts = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const by = (own(after, k) ?? 0) - (own(before, k) ?? 0);
    if (by !== 0) change[k] = by;
  }
  return change;
}

// A game saved before rounds were recorded has no `history`.
export const historyOf = (state: GameState): RoundRecord[] =>
  state.history ?? [];

// What the projector may see of a round (REQ-032): nature, each city's
// public stats and wealth, and what each kind of building did to nature,
// summed over every city, so no city's own production is shown.
export type PublicRound = {
  round: number;
  features: Record<string, Amounts>;
  cities: Record<string, { stats: Record<StatId, number>; wealth: number }>;
  // Placed buildings in all cities at the end of the round.
  buildings: number;
  uses: Omit<NatureUse, "city">[];
};

export function publicHistory(state: GameState): PublicRound[] {
  return historyOf(state).map((r) => {
    const uses: PublicRound["uses"] = [];
    for (const { city: _city, ...use } of r.uses) {
      const same = uses.find(
        (u) => u.buildingType === use.buildingType && u.feature === use.feature,
      );
      if (!same) {
        uses.push({ ...use, change: { ...use.change } });
        continue;
      }
      same.count += use.count;
      for (const [k, n] of Object.entries(use.change)) {
        same.change[k] = (own(same.change, k) ?? 0) + n;
      }
    }
    return {
      round: r.round,
      features: r.features,
      cities: Object.fromEntries(
        Object.entries(r.cities).map(([id, c]) => [
          id,
          { stats: c.stats, wealth: c.wealth },
        ]),
      ),
      buildings: Object.values(r.cities).reduce((n, c) => n + c.placed, 0),
      uses,
    };
  });
}

// What a team may see of a round: its own city's part and the features in
// its view (RULE-032, ARCH-029).
export type CityRound = {
  round: number;
  features: Record<string, Amounts>;
  city: RoundRecord["cities"][string];
  uses: Omit<NatureUse, "city">[];
};

export function cityHistory(
  state: GameState,
  cityId: string,
  inView: ReadonlySet<string | null>,
): CityRound[] {
  return historyOf(state).flatMap((r) => {
    const city = own(r.cities, cityId);
    if (!city) return [];
    return [
      {
        round: r.round,
        features: Object.fromEntries(
          Object.entries(r.features).filter(([id]) => inView.has(id)),
        ),
        city,
        uses: r.uses.flatMap(({ city: c, ...use }) =>
          c === cityId ? [use] : [],
        ),
      },
    ];
  });
}
