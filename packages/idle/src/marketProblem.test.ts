// The Market tab disables an order with the reason the game would refuse it
// (docs/IDLE-PROTOTYPE.md §Screens, "Only what the game takes"), using
// marketProblem. Here: marketProblem refuses exactly what reduce refuses.

import { describe, expect, it } from "vitest";
import { GOODS, STORAGE_CAP } from "./content.ts";
import { marketProblem } from "./economy.ts";
import { createGame, reduce } from "./rules.ts";
import type { Actor, CityState, IdleState } from "./types.ts";

const green: Actor = { kind: "player", cityId: "green" };

function running(): IdleState {
  const result = reduce(createGame(2), { kind: "teacher" }, { type: "start" });
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}

describe("marketProblem", () => {
  it("refuses exactly the orders the game refuses, with the same code", () => {
    const base = running();
    let checked = 0;
    let refused = 0;
    for (const good of GOODS)
      for (const coins of [0, 25, 1000])
        for (const held of [0, 4, STORAGE_CAP - 3, STORAGE_CAP])
          for (const stock of [0, 7, 100])
            for (const amount of [1, 5, 10])
              for (const side of ["buy", "sell"] as const)
                for (const freeTrade of [false, true]) {
                  const city = {
                    ...(base.cities.green as CityState),
                    coins,
                    goods: {
                      food: 50,
                      wood: 50,
                      clay: 50,
                      copper: 50,
                      [good]: held,
                    },
                  };
                  const state: IdleState = {
                    ...base,
                    cities: { ...base.cities, green: city },
                    market: { ...base.market, [good]: stock },
                    policies: freeTrade ? ["free-trade"] : [],
                  };
                  const problem = marketProblem(
                    city,
                    stock,
                    good,
                    amount,
                    side,
                    freeTrade,
                  );
                  const result = reduce(state, green, {
                    type: side === "buy" ? "marketBuy" : "marketSell",
                    payload: { good, amount },
                  });
                  checked++;
                  if (problem) refused++;
                  expect(result.ok ? null : result.error.code).toBe(
                    problem?.code ?? null,
                  );
                  if (!result.ok)
                    expect(result.error.message).toBe(problem?.message);
                }
    expect(checked).toBeGreaterThan(1000);
    // Both kinds of answer are covered.
    expect(refused).toBeGreaterThan(100);
    expect(checked - refused).toBeGreaterThan(100);
  });
});
