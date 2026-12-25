import type { CityId } from "@cs/idle";

// The city a new trade offer goes to: the one picked, while it is still
// another city, otherwise the first other city. A teacher can move a student
// to the city they had picked, and an offer to yourself is refused.
export function tradeTarget(
  others: readonly { id: CityId }[],
  picked: CityId | "",
): CityId | "" {
  return others.some((city) => city.id === picked)
    ? picked
    : (others[0]?.id ?? "");
}
