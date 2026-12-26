import type { Amounts } from "./types.ts";

// RULE-042: a city's resources except food.
export function wealthOf(resources: Amounts): number {
  return Object.entries(resources).reduce(
    (sum, [id, n]) => (id === "food" ? sum : sum + n),
    0,
  );
}
