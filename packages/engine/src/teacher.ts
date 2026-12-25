// The teacher's live adjustments (GAME-RULES §12.1), LC2's admin panel.

import { STAT_IDS, type Scenario } from "@cs/shared";
import { fail, ok, own } from "./result.ts";
import type { CityStart, Decision, GameState } from "./types.ts";

// RULE-132: a teacher sets a value to an integer from 0 to 9999.
const MAX_ADJUST = 9999;
function outOfRange(value: number): boolean {
  return !Number.isInteger(value) || value < 0 || value > MAX_ADJUST;
}

export function isStat(key: string): key is (typeof STAT_IDS)[number] {
  return (STAT_IDS as readonly string[]).includes(key);
}

export function adjustCity(
  state: GameState,
  cityId: string,
  key: string,
  value: number,
): Decision {
  const city = own(state.cities, cityId);
  if (!city) return fail("UNKNOWN_CITY", `unknown city "${cityId}"`);
  const before = isStat(key) ? city.stats[key] : own(city.resources, key);
  if (before === undefined) {
    return fail("UNKNOWN_RESOURCE", `unknown resource or stat "${key}"`);
  }
  if (outOfRange(value)) {
    return fail(
      "INVALID_AMOUNT",
      `a value must be a whole number 0–${MAX_ADJUST}`,
    );
  }
  return ok({
    type: "teacher.city_adjusted",
    payload: { team: cityId, key, before, after: value },
  });
}

export function adjustFeature(
  state: GameState,
  featureId: string,
  stock: string,
  value: number,
): Decision {
  const feature = own(state.features, featureId);
  if (!feature) {
    return fail("UNKNOWN_FEATURE", `unknown feature "${featureId}"`);
  }
  const before = own(feature.stocks, stock);
  if (before === undefined) {
    return fail("UNKNOWN_RESOURCE", `"${featureId}" has no "${stock}"`);
  }
  if (outOfRange(value)) {
    return fail(
      "INVALID_AMOUNT",
      `a value must be a whole number 0–${MAX_ADJUST}`,
    );
  }
  return ok({
    type: "teacher.feature_adjusted",
    payload: { feature: featureId, stock, before, after: value },
  });
}

export function reset(
  scenario: Scenario,
  state: GameState,
  what: "cities" | "features" | "buildings",
): Decision {
  switch (what) {
    case "cities":
      return ok({
        type: "teacher.cities_reset",
        payload: { start: cityStart(scenario) },
      });
    case "features":
      return ok({
        type: "teacher.features_reset",
        payload: {
          features: Object.fromEntries(
            scenario.features.map((f) => [f.id, { ...f.stocks }]),
          ),
        },
      });
    case "buildings":
      return ok({
        type: "teacher.buildings_cleared",
        payload: { count: state.buildings.length },
      });
  }
}

// What every city starts with (RULE-043). Missing resources start at 0.
export function cityStart(scenario: Scenario): CityStart {
  return {
    resources: Object.fromEntries(
      scenario.resources.map((r) => [
        r.id,
        own(scenario.start.resources, r.id) ?? 0,
      ]),
    ),
    stats: { ...scenario.start.stats },
  };
}
