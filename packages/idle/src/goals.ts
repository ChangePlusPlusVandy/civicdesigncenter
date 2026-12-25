import { GOALS, GOODS, type Good, type GoalId } from "./content.ts";
import { applyBundle, round3 } from "./economy.ts";
import type { CityState, GameEvent } from "./types.ts";

function reached(city: CityState): Record<GoalId, boolean> {
  return {
    "first-farm": city.buildings.some((b) => b.kind === "farm"),
    "ten-people": city.population >= 10,
    "twenty-people": city.population >= 20,
    "first-park": city.buildings.some((b) => b.kind === "park"),
    "level-three": city.buildings.some((b) => b.level >= 3),
    "first-trade": city.tradesCompleted > 0,
    "happy-city": city.happiness >= 80,
    // Six buildings besides the Town Hall.
    "clean-city": city.buildings.length >= 7 && city.pollution < 5,
  };
}

// Marks newly reached goals and pays each one's reward (milestone rewards).
// Returns the city and one event per new goal.
export function checkGoals(city: CityState): {
  city: CityState;
  events: GameEvent[];
} {
  const done = reached(city);
  const fresh = (Object.keys(GOALS) as GoalId[]).filter(
    (goal) => done[goal] && !city.goals.includes(goal),
  );
  if (!fresh.length) return { city, events: [] };
  let rewarded: CityState = { ...city, goals: [...city.goals, ...fresh] };
  const events: GameEvent[] = [];
  for (const goal of fresh) {
    const next = applyBundle(rewarded, GOALS[goal].reward, 1);
    // What fit in storage, not what the goal promises.
    const reward: Partial<Record<Good | "coins", number>> = {};
    const coins = round3(next.coins - rewarded.coins);
    if (coins > 0) reward.coins = coins;
    for (const good of GOODS) {
      const added = round3(next.goods[good] - rewarded.goods[good]);
      if (added > 0) reward[good] = added;
    }
    rewarded = next;
    events.push({
      type: "goal.achieved",
      city: city.id,
      payload: { goal, reward },
    });
  }
  return { city: rewarded, events };
}
