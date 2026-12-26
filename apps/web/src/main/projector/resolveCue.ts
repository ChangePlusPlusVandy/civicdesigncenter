import type { Phase, ProjectorProjection } from "@cs/engine";
import { num } from "../look";

// What the round's resolution changed in each city, for the projector's
// change chips (REQ-038). Only the public numbers the projector already shows
// (REQ-031, REQ-032): the projection holds nothing else.

type Cities = ProjectorProjection["cities"];

// In the order of the Cities table's columns.
export const CITY_NUMBERS = [
  "population",
  "happiness",
  "pollution",
  "wealth",
] as const;
export type CityNumber = (typeof CITY_NUMBERS)[number];

export type Change = { id: CityNumber; by: number };

const valueOf = (city: Cities[string], id: CityNumber) =>
  id === "wealth" ? city.wealth : city.stats[id];

// Each city's numbers that changed from `before` to `after`, in table order.
// A city that changed nothing has an empty list; one missing from `before`
// has no entry.
export function cityChanges(
  before: Cities,
  after: Cities,
): Record<string, Change[]> {
  const changes: Record<string, Change[]> = {};
  for (const [id, city] of Object.entries(after)) {
    const was = before[id];
    if (!was) continue;
    changes[id] = CITY_NUMBERS.map((n) => ({
      id: n,
      by: valueOf(city, n) - valueOf(was, n),
    })).filter((c) => c.by !== 0);
  }
  return changes;
}

// The last projection seen, and the chips to show, if any.
export type ResolveCue = {
  phase: Phase;
  round: number;
  cities: Cities;
  changes: Record<string, Change[]> | null;
};

type Seen = Pick<ProjectorProjection, "phase" | "round" | "cities">;

// The first projection has nothing to compare with, so opening the page
// mid-resolve shows no chips.
export function firstCue({ phase, round, cities }: Seen): ResolveCue {
  return { phase, round, cities, changes: null };
}

// Entering resolve compares with the projection just before it, where the
// round had not yet resolved (RULE-011). The chips then stay, whatever else
// changes, until the phase moves on. A page that was offline and missed the
// build phase of this round has nothing fair to compare with, so it shows
// none. Returns `cue` itself when nothing new was seen.
export function nextCue(
  cue: ResolveCue,
  { phase, round, cities }: Seen,
): ResolveCue {
  if (phase === cue.phase && round === cue.round && cities === cue.cities) {
    return cue;
  }
  const changes =
    phase !== "resolve" || round !== cue.round
      ? null
      : cue.phase === "resolve"
        ? cue.changes
        : cue.phase === "build"
          ? cityChanges(cue.cities, cities)
          : null;
  return { phase, round, cities, changes };
}

// "+3" or "−2,400", with a true minus sign.
export const signed = (n: number) =>
  n > 0 ? `+${num(n)}` : `\u2212${num(-n)}`;
