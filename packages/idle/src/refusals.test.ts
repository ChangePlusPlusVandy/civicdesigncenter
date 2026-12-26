// The Market and Trade tabs disable an order or offer with the reason the
// game would refuse it (docs/IDLE-PROTOTYPE.md §Screens, "Only what the game
// takes"), using marketProblem, offerProblem and takeProblem. Here: those
// refuse exactly what reduce refuses.

import { describe, expect, it } from "vitest";
import { GOODS, STORAGE_CAP } from "./content.ts";
import { marketProblem, offerProblem, takeProblem } from "./economy.ts";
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

describe("offerProblem and takeProblem", () => {
  it("refuse exactly the offers the game refuses, with the same message", () => {
    const base = running();
    const other = base.cityIds.find((id) => id !== "green");
    if (!other) throw new Error("no second city");
    const them: Actor = { kind: "player", cityId: other };
    let refused = 0;
    let checked = 0;
    const bundles = [
      {},
      { coins: 5 },
      { wood: 3 },
      { clay: 40 },
      { food: 10, copper: 2 },
    ];
    for (const open of [0, 4, 5])
      for (const give of bundles)
        for (const get of bundles)
          for (const held of [0, 20, STORAGE_CAP - 1]) {
            const goods = { food: held, wood: held, clay: held, copper: held };
            const offers = Array.from({ length: open }, (_, i) => ({
              id: `old${i}`,
              from: "green" as const,
              to: other,
              give: { coins: 1 },
              get: { food: 1 },
              createdTick: 0,
              status: "open" as const,
            }));
            const state: IdleState = {
              ...base,
              offers,
              cities: {
                ...base.cities,
                green: {
                  ...(base.cities.green as CityState),
                  coins: held,
                  goods,
                },
                [other]: {
                  ...(base.cities[other] as CityState),
                  coins: held,
                  goods,
                },
              },
            };
            const proposed = reduce(state, green, {
              type: "proposeTrade",
              payload: { to: other, give, get },
            });
            const problem = offerProblem(
              state.cities.green as CityState,
              give,
              get,
              open,
            );
            checked++;
            if (problem) refused++;
            expect(proposed.ok ? null : proposed.error.message).toBe(
              problem?.message ?? null,
            );
            if (!proposed.ok) continue;
            // The other city takes it: its own side's refusals match takeProblem.
            const offer = proposed.state.offers.at(-1);
            if (!offer) throw new Error("no offer");
            const taken = reduce(proposed.state, them, {
              type: "acceptTrade",
              payload: { offerId: offer.id },
            });
            const own = takeProblem(
              proposed.state.cities[other] as CityState,
              offer,
            );
            if (own)
              expect(taken.ok ? null : taken.error.message).toBe(own.message);
            else if (!taken.ok)
              // Only the other city's side can refuse it now, without
              // naming what that city holds.
              expect(taken.error.message).toMatch(/can't go through/);
          }
    expect(refused).toBeGreaterThan(50);
    expect(checked - refused).toBeGreaterThan(50);
  });
});
