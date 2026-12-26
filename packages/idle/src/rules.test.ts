import { describe, expect, it } from "vitest";
import { catalogProblem } from "./catalog.ts";
import { BUILDINGS, GOALS, MARKET, START, TRADE } from "./content.ts";
import { mapOf, marketPrice, marketQuote, upgradeCost } from "./economy.ts";
import { NEWS } from "./news.ts";
import { project } from "./projection.ts";
import { createGame, reduce } from "./rules.ts";
import type { Actor, CityState, IdleState, Intent } from "./types.ts";

const teacher: Actor = { kind: "teacher" };
const system: Actor = { kind: "system" };
const green: Actor = { kind: "player", cityId: "green" };
const blue: Actor = { kind: "player", cityId: "blue" };

// Applies an intent that must succeed. Every event it emits must match the
// catalog (EVT-010).
function apply(state: IdleState, actor: Actor, intent: Intent): IdleState {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  for (const event of result.events)
    expect(catalogProblem(event, "accepted")).toBeNull();
  return result.state;
}

function errorOf(state: IdleState, actor: Actor, intent: Intent) {
  const result = reduce(state, actor, intent);
  return result.ok ? null : result.error.code;
}

function running(): IdleState {
  return apply(createGame(5), teacher, { type: "start" });
}

function city(state: IdleState, id: "green" | "blue" = "green"): CityState {
  return state.cities[id] as CityState;
}

// Plenty of everything. Copper defaults to 0 so market buys fit in storage.
function rich(
  state: IdleState,
  id: "green" | "blue" = "green",
  copper = 0,
): IdleState {
  return {
    ...state,
    cities: {
      ...state.cities,
      [id]: {
        ...city(state, id),
        coins: 1000,
        goods: { food: 100, wood: 100, clay: 100, copper },
      },
    },
  };
}

describe("createGame", () => {
  it("gives every city a Town Hall and the starting kit", () => {
    const state = createGame(3);
    expect(state.cityIds).toEqual(["red", "green", "pink"]);
    expect(city(state).buildings.map((b) => b.kind)).toEqual(["hall"]);
    expect(city(state).coins).toBe(START.coins);
    expect(state.phase).toBe("lobby");
  });
});

describe("building", () => {
  it("builds on your own land and pays for it", () => {
    const state = apply(running(), green, {
      type: "build",
      payload: { kind: "farm", x: 9, y: 2 },
    });
    expect(city(state).buildings).toHaveLength(2);
    expect(city(state).coins).toBe(
      START.coins - (BUILDINGS.farm.cost.coins ?? 0),
    );
    expect(city(state).goals).toContain("first-farm");
  });

  it("explains why a tile is not allowed", () => {
    const state = running();
    expect(
      errorOf(state, green, {
        type: "build",
        payload: { kind: "farm", x: 2, y: 2 },
      }),
    ).toBe("NOT_YOUR_LAND");
    expect(
      errorOf(state, green, {
        type: "build",
        payload: { kind: "farm", x: 10, y: 1 },
      }),
    ).toBe("OCCUPIED");
    expect(
      errorOf(state, green, {
        type: "build",
        payload: { kind: "lumber-camp", x: 9, y: 2 },
      }),
    ).toBe("NEEDS_NEIGHBOR");
    const broke = {
      ...state,
      cities: { ...state.cities, green: { ...city(state), coins: 0 } },
    };
    expect(
      errorOf(broke, green, {
        type: "build",
        payload: { kind: "farm", x: 9, y: 2 },
      }),
    ).toBe("CANT_AFFORD");
  });

  it("only lets players act while the game runs", () => {
    const lobby = createGame(5);
    expect(
      errorOf(lobby, green, {
        type: "build",
        payload: { kind: "farm", x: 9, y: 2 },
      }),
    ).toBe("WRONG_PHASE");
    const paused = apply(running(), teacher, { type: "pause" });
    expect(
      errorOf(paused, green, {
        type: "build",
        payload: { kind: "farm", x: 9, y: 2 },
      }),
    ).toBe("WRONG_PHASE");
  });

  it("upgrades up to level 3 with copper", () => {
    let state = rich(
      apply(running(), green, {
        type: "build",
        payload: { kind: "farm", x: 9, y: 2 },
      }),
      "green",
      50,
    );
    const id = city(state).buildings[1]?.id ?? "";
    const before = city(state).goods.copper;
    state = apply(state, green, {
      type: "upgrade",
      payload: { buildingId: id },
    });
    expect(city(state).goods.copper).toBe(
      before - (upgradeCost("farm", 2).copper ?? 0),
    );
    state = apply(state, green, {
      type: "upgrade",
      payload: { buildingId: id },
    });
    expect(city(state).goals).toContain("level-three");
    expect(
      errorOf(state, green, { type: "upgrade", payload: { buildingId: id } }),
    ).toBe("MAX_LEVEL");
  });

  it("toggles and demolishes only your own workplaces", () => {
    let state = apply(running(), green, {
      type: "build",
      payload: { kind: "farm", x: 9, y: 2 },
    });
    const id = city(state).buildings[1]?.id ?? "";
    state = apply(state, green, {
      type: "toggle",
      payload: { buildingId: id },
    });
    expect(city(state).buildings[1]?.running).toBe(false);
    expect(
      errorOf(state, blue, { type: "toggle", payload: { buildingId: id } }),
    ).toBe("NOT_FOUND");
    expect(
      errorOf(state, green, {
        type: "toggle",
        payload: { buildingId: "green-hall" },
      }),
    ).toBe("NOT_ALLOWED");
    expect(
      errorOf(state, green, {
        type: "demolish",
        payload: { buildingId: "green-hall" },
      }),
    ).toBe("NOT_ALLOWED");
    state = apply(state, green, {
      type: "demolish",
      payload: { buildingId: id },
    });
    expect(city(state).buildings).toHaveLength(1);
  });
});

describe("ticks", () => {
  it("runs workplaces, feeds people and collects taxes", () => {
    let state = apply(running(), green, {
      type: "build",
      payload: { kind: "fishing-dock", x: 9, y: 0 },
    });
    const fishBefore = state.commons.river.stocks.fish ?? 0;
    state = apply(state, system, { type: "tick" });
    const dock = city(state).buildings.find((b) => b.kind === "fishing-dock");
    expect(dock?.status).toBe("ok");
    expect(dock?.lastOutput.food).toBe(1.5);
    expect(state.commons.river.stocks.fish).toBeLessThan(fishBefore + 2);
    expect(city(state).coins).toBeGreaterThan(START.coins - 25);
    expect(state.tick).toBe(1);
  });

  it("leaves buildings idle when there are not enough workers", () => {
    let state = rich(running());
    // All on the home land around the hall (10, 1).
    for (const [x, y] of [
      [9, 2],
      [9, 1],
      [11, 1],
      [11, 2],
      [10, 0],
    ] as const) {
      state = apply(state, green, {
        type: "build",
        payload: { kind: "farm", x, y },
      });
    }
    state = apply(state, system, { type: "tick" });
    const statuses = city(state)
      .buildings.filter((b) => b.kind === "farm")
      .map((b) => b.status);
    expect(statuses.filter((s) => s === "ok")).toHaveLength(START.population);
    expect(statuses).toContain("no-workers");
  });

  it("rejects ticks outside the running phase and from players", () => {
    expect(errorOf(createGame(5), system, { type: "tick" })).toBe(
      "WRONG_PHASE",
    );
    expect(errorOf(running(), green, { type: "tick" })).toBe("NOT_ALLOWED");
  });
});

describe("market", () => {
  it("prices rise as the market runs low", () => {
    let state = rich(running());
    const before = marketPrice(state, "copper").buy;
    for (let i = 0; i < 3; i++) {
      state = apply(state, green, {
        type: "marketBuy",
        payload: { good: "copper", amount: MARKET.maxPerOrder },
      });
    }
    expect(marketPrice(state, "copper").buy).toBeGreaterThan(before);
    expect(state.market.copper).toBe(MARKET.target - 3 * MARKET.maxPerOrder);
  });

  it("sells for coins and rejects bad orders", () => {
    const state = running();
    const sold = apply(state, green, {
      type: "marketSell",
      payload: { good: "wood", amount: 5 },
    });
    expect(city(sold).coins).toBe(
      START.coins + 5 * marketPrice(state, "wood", 5).sell,
    );
    expect(
      errorOf(state, green, {
        type: "marketSell",
        payload: { good: "copper", amount: 1 },
      }),
    ).toBe("CANT_AFFORD");
    expect(
      errorOf(state, green, {
        type: "marketBuy",
        payload: { good: "wood", amount: 0 },
      }),
    ).toBe("BAD_REQUEST");
    expect(
      errorOf(state, green, {
        type: "marketBuy",
        payload: { good: "copper", amount: 20 },
      }),
    ).toBe("CANT_AFFORD");
  });

  it("never pays out more than it took for buying and selling straight back", () => {
    // Buying moves the price up; selling back at that higher price used to
    // print coins once a good ran low, or almost any time under Free Trade.
    for (const policies of [[], ["free-trade"]] as IdleState["policies"][]) {
      for (const good of ["food", "clay", "copper"] as const) {
        for (let stock = 20; stock <= 100; stock += 1) {
          for (const amount of [1, 5, 10, MARKET.maxPerOrder]) {
            if (amount > stock) continue;
            const start = {
              ...rich(running()),
              policies,
              market: { ...running().market, [good]: stock },
            };
            const bought = apply(start, green, {
              type: "marketBuy",
              payload: { good, amount },
            });
            const back = apply(bought, green, {
              type: "marketSell",
              payload: { good, amount },
            });
            expect(back.market[good]).toBe(stock);
            expect(city(back).coins).toBeLessThanOrEqual(city(start).coins);

            const sold = apply(start, green, {
              type: "marketSell",
              payload: { good: "wood", amount },
            });
            const rebought = apply(sold, green, {
              type: "marketBuy",
              payload: { good: "wood", amount },
            });
            expect(city(rebought).coins).toBeLessThanOrEqual(city(start).coins);
          }
        }
      }
    }
  });

  it("charges what marketPrice quotes for the order's size", () => {
    const state = {
      ...rich(running()),
      market: { ...running().market, copper: 40 },
    };
    const quote = marketPrice(state, "copper", 10);
    const bought = apply(state, green, {
      type: "marketBuy",
      payload: { good: "copper", amount: 10 },
    });
    expect(city(bought).coins).toBe(1000 - 10 * quote.buy);
    // A bigger order moves the price further.
    expect(quote.buy).toBeGreaterThan(marketPrice(state, "copper", 1).buy);

    // Restocking leaves fractions; the browser sees the stock rounded down
    // and must still quote exactly what the server charges.
    const restocked = { ...state, market: { ...state.market, copper: 40.7 } };
    const view = project(restocked, { kind: "projector" }, 1, []);
    expect(marketQuote(view.market.copper.stock, "copper", 10, false)).toEqual(
      marketPrice(restocked, "copper", 10),
    );
  });
});

describe("trades", () => {
  it("swaps goods when the other city accepts", () => {
    let state = apply(running(), green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { wood: 5 }, get: { coins: 10 } },
    });
    const offerId = state.offers[0]?.id ?? "";
    expect(
      errorOf(state, green, { type: "acceptTrade", payload: { offerId } }),
    ).toBe("NOT_FOUND");
    state = apply(state, blue, { type: "acceptTrade", payload: { offerId } });
    expect(city(state).goods.wood).toBe(START.goods.wood - 5);
    // Both cities finish their first trade, which pays the Deal Maker
    // reward.
    const reward = GOALS["first-trade"].reward.coins ?? 0;
    expect(city(state, "blue").coins).toBe(START.coins - 10 + reward);
    expect(city(state).goals).toContain("first-trade");
    expect(state.offers[0]?.status).toBe("accepted");
  });

  it("refuses a swap that would overfill either city's storage", () => {
    const withWood = (
      state: IdleState,
      id: "green" | "blue",
      wood: number,
    ) => ({
      ...state,
      cities: {
        ...state.cities,
        [id]: { ...city(state, id), goods: { ...city(state, id).goods, wood } },
      },
    });
    // Green gives 50 wood to blue, which already holds 140.
    let state = apply(withWood(running(), "green", 100), green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { wood: 50 }, get: { coins: 1 } },
    });
    let offerId = state.offers[0]?.id ?? "";
    const full = withWood(state, "blue", 140);
    const refused = reduce(full, blue, {
      type: "acceptTrade",
      payload: { offerId },
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error.code).toBe("STORAGE_FULL");
      expect(refused.error.message).toContain("wood");
    }
    // Room for it: everything arrives.
    const accepted = apply(withWood(state, "blue", 100), blue, {
      type: "acceptTrade",
      payload: { offerId },
    });
    expect(city(accepted, "blue").goods.wood).toBe(150);
    expect(city(accepted).goods.wood).toBe(50);

    // The other way: blue pays 50 wood into green's nearly full storage.
    state = apply(withWood(running(), "green", 140), green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { coins: 1 }, get: { wood: 50 } },
    });
    offerId = state.offers[0]?.id ?? "";
    const giverFull = reduce(withWood(state, "blue", 100), blue, {
      type: "acceptTrade",
      payload: { offerId },
    });
    expect(giverFull.ok).toBe(false);
    if (!giverFull.ok) {
      expect(giverFull.error.code).toBe("STORAGE_FULL");
      // Blue can't see green's goods, so the refusal mustn't hint at them
      // (REQ-108): no good, no city name.
      expect(giverFull.error.message).not.toMatch(/wood|storage|green/i);
      const greenName = mapOf(state).cityInfo("green").name;
      expect(giverFull.error.message).not.toContain(greenName);
    }
    // Giving wood back in the same swap makes room.
    state = apply(withWood(running(), "green", 140), green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { wood: 40 }, get: { wood: 50 } },
    });
    offerId = state.offers[0]?.id ?? "";
    const swapped = apply(withWood(state, "blue", 100), blue, {
      type: "acceptTrade",
      payload: { offerId },
    });
    expect(city(swapped).goods.wood).toBe(150);
    expect(city(swapped, "blue").goods.wood).toBe(90);
  });

  it("can be declined or cancelled, and checks what you have", () => {
    const base = apply(running(), green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { food: 1 }, get: { clay: 1 } },
    });
    const offerId = base.offers[0]?.id ?? "";
    expect(
      apply(base, blue, { type: "declineTrade", payload: { offerId } })
        .offers[0]?.status,
    ).toBe("declined");
    expect(
      apply(base, green, { type: "cancelTrade", payload: { offerId } })
        .offers[0]?.status,
    ).toBe("cancelled");
    expect(
      errorOf(running(), green, {
        type: "proposeTrade",
        payload: { to: "blue", give: { coins: 9999 }, get: {} },
      }),
    ).toBe("CANT_AFFORD");
    expect(
      errorOf(running(), green, {
        type: "proposeTrade",
        payload: { to: "green", give: { food: 1 }, get: {} },
      }),
    ).toBe("BAD_REQUEST");
  });
});

describe("town meeting", () => {
  it("passes policies with more yes than no votes and ends the season", () => {
    let state = apply(running(), teacher, {
      type: "startMeeting",
      payload: { policyIds: ["park-fund", "free-trade"] },
    });
    expect(
      errorOf(state, green, {
        type: "build",
        payload: { kind: "farm", x: 9, y: 2 },
      }),
    ).toBe("WRONG_PHASE");
    state = apply(state, green, {
      type: "vote",
      payload: { policyId: "park-fund", yes: true },
    });
    state = apply(state, blue, {
      type: "vote",
      payload: { policyId: "park-fund", yes: true },
    });
    state = apply(state, blue, {
      type: "vote",
      payload: { policyId: "free-trade", yes: false },
    });
    state = apply(state, teacher, { type: "closeMeeting" });

    expect(state.policies).toEqual(["park-fund"]);
    expect(state.season).toBe(2);
    expect(state.phase).toBe("paused");
    expect(city(state).coins).toBe(START.coins - 20);
    expect(city(state).lastReport?.season).toBe(1);
    expect(
      errorOf(state, teacher, {
        type: "startMeeting",
        payload: { policyIds: ["park-fund"] },
      }),
    ).toBe("BAD_REQUEST");
  });

  it("closes an open meeting when the teacher ends the game", () => {
    const meeting = apply(running(), teacher, {
      type: "startMeeting",
      payload: { policyIds: ["park-fund"] },
    });
    const ended = apply(meeting, teacher, { type: "end" });
    expect(ended.phase).toBe("ended");
    // Otherwise the teacher's console keeps a "Close voting" button that can
    // never work, and the projector shows voting forever.
    expect(ended.meeting).toBeNull();
    expect(project(ended, { kind: "projector" }, 1, []).meeting).toBeNull();
    expect(ended.policies).toEqual([]);
  });
});

describe("projection", () => {
  it("keeps other cities' coins and goods private", () => {
    const state = running();
    const view = project(
      state,
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      7,
      [{ playerId: "p1", name: "Ana", cityId: "green" }],
    );
    expect(view.version).toBe(7);
    expect(view.myCity?.coins).toBe(START.coins);
    expect(view.allCities).toBeNull();
    expect(JSON.stringify(view.cities)).not.toContain('"coins"');
    expect(view.cities.find((c) => c.id === "green")?.players).toEqual(["Ana"]);

    const teacherView = project(state, { kind: "teacher" }, 7, []);
    expect(teacherView.allCities).toHaveLength(5);
  });

  it("counts each city's students for every audience, without names", () => {
    const state = running();
    const roster = [
      { playerId: "p1", name: "Ana", cityId: "green" as const },
      { playerId: "p2", name: "Ben", cityId: "green" as const },
      { playerId: "p3", name: "Cy", cityId: "blue" as const },
    ];
    const counts = (view: ReturnType<typeof project>) =>
      Object.fromEntries(view.cities.map((c) => [c.id, c.playerCount]));
    const expected = { green: 2, blue: 1, red: 0 };

    const projector = project(state, { kind: "projector" }, 1, roster);
    expect(counts(projector)).toMatchObject(expected);
    expect(JSON.stringify(projector)).not.toMatch(/Ana|Ben|Cy/);
    expect(
      counts(
        project(
          state,
          { kind: "player", cityId: "red", playerId: "p9", name: "Dee" },
          1,
          roster,
        ),
      ),
    ).toMatchObject(expected);
    const teacher = project(state, { kind: "teacher" }, 1, roster);
    expect(counts(teacher)).toMatchObject(expected);
    expect(teacher.allCities?.find((c) => c.id === "green")?.playerCount).toBe(
      2,
    );
  });

  it("shows students' names only to teammates and the teacher", () => {
    const state = running();
    const roster = [
      { playerId: "p1", name: "Ana", cityId: "green" as const },
      { playerId: "p2", name: "Ben", cityId: "blue" as const },
    ];
    const names = (view: ReturnType<typeof project>) =>
      Object.fromEntries(view.cities.map((c) => [c.id, c.players]));

    const ana = project(
      state,
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      roster,
    );
    expect(names(ana)).toMatchObject({ green: ["Ana"], blue: [] });
    expect(ana.myCity?.players).toEqual(["Ana"]);
    expect(JSON.stringify(ana)).not.toContain("Ben");

    const projector = project(state, { kind: "projector" }, 1, roster);
    expect(projector.cities.every((c) => c.players.length === 0)).toBe(true);
    expect(JSON.stringify(projector)).not.toMatch(/Ana|Ben/);

    const teacherView = project(state, { kind: "teacher" }, 1, roster);
    expect(names(teacherView)).toMatchObject({
      green: ["Ana"],
      blue: ["Ben"],
    });
  });
});

describe("starting out", () => {
  it("the town garden keeps an idle new city from starving", () => {
    let state = running();
    for (let i = 0; i < 200; i++)
      state = apply(state, system, { type: "tick" });
    expect(city(state).population).toBeGreaterThanOrEqual(START.population);
    expect(city(state).buildings[0]?.lastOutput.food).toBe(0.5);
  });

  it("records city and region trends every few days", () => {
    let state = running();
    for (let i = 0; i < 12; i++) state = apply(state, system, { type: "tick" });
    expect(city(state).history.map((point) => point.tick)).toEqual([5, 10]);
    expect(state.regionHistory).toHaveLength(2);
    expect(state.regionHistory[0]?.health).toBeGreaterThan(50);
  });
});

describe("reflections", () => {
  const ana: Actor = {
    kind: "player",
    cityId: "green",
    participantId: "p-ana",
  };

  it("saves a student's answer without changing the game", () => {
    const paused = apply(running(), teacher, { type: "pause" });
    const state = apply(paused, ana, {
      type: "reflect",
      payload: { season: 1, text: "  We used too many docks.  " },
    });
    expect(state.reflections).toEqual([
      expect.objectContaining({
        season: 1,
        cityId: "green",
        participantId: "p-ana",
        text: "We used too many docks.",
      }),
    ]);
    expect(state.cities).toEqual(paused.cities);
  });

  it("rejects empty, too long, future and lobby reflections", () => {
    const state = running();
    const say = (text: string, season = 1) => ({
      type: "reflect" as const,
      payload: { season, text },
    });
    expect(errorOf(state, ana, say("   "))).toBe("BAD_REQUEST");
    expect(errorOf(state, ana, say("x".repeat(401)))).toBe("BAD_REQUEST");
    expect(errorOf(state, ana, say("hi", 2))).toBe("BAD_REQUEST");
    expect(errorOf(createGame(5), ana, say("hi"))).toBe("WRONG_PHASE");
  });

  // Postgres jsonb refuses NUL and lone surrogates, so one such answer would
  // stop the game from ever saving again.
  it("rejects control, format and broken characters but keeps line breaks", () => {
    const state = running();
    const say = (text: string) => ({
      type: "reflect" as const,
      payload: { season: 1, text },
    });
    for (const text of [
      "hi\u0000",
      "a\u0007b",
      "a\u202Eb",
      "a\u200Bb",
      "\uD800",
    ]) {
      expect(errorOf(state, ana, say(text))).toBe("BAD_REQUEST");
    }
    const kept = apply(state, ana, say("One.\n\tTwo."));
    expect(kept.reflections[0]?.text).toBe("One.\n\tTwo.");
    // Emoji joined with a zero-width joiner stay.
    const emoji = "Our team 👨\u200D👩\u200D👧 🏳️\u200D🌈";
    expect(apply(state, ana, say(emoji)).reflections[0]?.text).toBe(emoji);
  });

  it("shows answers to the team and teacher, not other cities or the projector", () => {
    const state = apply(running(), ana, {
      type: "reflect",
      payload: { season: 1, text: "Share the river" },
    });
    const players = [
      { playerId: "p-ana", name: "Ana", cityId: "green" as const },
      { playerId: "p-bo", name: "Bo", cityId: "blue" as const },
    ];
    const view = (audience: Parameters<typeof project>[1]) =>
      project(state, audience, 1, players);

    expect(view({ kind: "teacher" }).reflections[0]?.author).toBe("Ana");
    expect(
      view({ kind: "player", cityId: "green", playerId: "p-ana", name: "Ana" })
        .reflections,
    ).toHaveLength(1);
    expect(
      view({ kind: "player", cityId: "blue", playerId: "p-bo", name: "Bo" })
        .reflections,
    ).toHaveLength(0);
    expect(view({ kind: "projector" }).reflections).toHaveLength(0);
    expect(
      view({
        kind: "player",
        cityId: "green",
        playerId: "p-ana",
        name: "Ana",
      }).team?.map((p) => p.name),
    ).toEqual(["Ana"]);
  });
});

// The server validates messages first (ARCH-081); the engine still refuses
// malformed input instead of throwing, in case anything gets past that.
describe("malformed intents", () => {
  const raw = (intent: unknown) => intent as Intent;

  it("rejects a player action with no payload", () => {
    const state = running();
    for (const type of ["upgrade", "demolish", "toggle", "vote", "reflect"]) {
      expect(errorOf(state, green, raw({ type }))).toBe("BAD_REQUEST");
    }
  });

  it("doesn't treat inherited names as actions or cities", () => {
    const state = rich(running());
    for (const type of ["toString", "__proto__", "constructor"]) {
      expect(errorOf(state, green, raw({ type, payload: {} }))).toBe(
        "NOT_ALLOWED",
      );
    }
    expect(
      errorOf(
        state,
        green,
        raw({
          type: "proposeTrade",
          payload: { to: "__proto__", give: { wood: 1 }, get: {} },
        }),
      ),
    ).toBe("BAD_REQUEST");
    expect(state.offers).toEqual([]);
  });

  it("rejects inherited names in teacher actions", () => {
    const state = running();
    expect(
      errorOf(
        state,
        teacher,
        raw({ type: "startMeeting", payload: { policyIds: ["toString"] } }),
      ),
    ).toBe("BAD_REQUEST");
    expect(
      errorOf(
        state,
        teacher,
        raw({ type: "startMeeting", payload: { policyIds: 3 } }),
      ),
    ).toBe("BAD_REQUEST");
    expect(
      errorOf(
        state,
        teacher,
        raw({ type: "triggerEvent", payload: { kind: "constructor" } }),
      ),
    ).toBe("BAD_REQUEST");
  });
});

describe("trade offers", () => {
  it("expire after a while and say so in the log", () => {
    let state = apply(rich(running()), green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { wood: 1 }, get: { coins: 1 } },
    });
    const offerId = state.offers[0]?.id;
    const expired: string[] = [];
    for (let t = 0; t < TRADE.expiresAfterTicks; t++) {
      const result = reduce(state, system, { type: "tick" });
      if (!result.ok) throw new Error(result.error.message);
      for (const event of result.events) {
        expect(catalogProblem(event, "accepted")).toBeNull();
        if (event.type === "trade.expired") expired.push(String(event.city));
      }
      state = result.state;
    }
    expect(state.offers[0]).toMatchObject({ id: offerId, status: "expired" });
    expect(expired).toEqual(["green"]);
  });
});

describe("trade offers over a long game", () => {
  // Plays `rounds` offers between green and blue, closing each one in turn
  // by declining, cancelling, accepting or letting it expire.
  function longGame(rounds: number): IdleState {
    let state = rich(rich(running()), "blue");
    for (let i = 0; i < rounds; i++) {
      state = apply(state, green, {
        type: "proposeTrade",
        payload: { to: "blue", give: { food: 1 }, get: { coins: 1 } },
      });
      const offerId = state.offers.at(-1)?.id ?? "";
      const close = i % 4;
      if (close === 0)
        state = apply(state, blue, {
          type: "declineTrade",
          payload: { offerId },
        });
      else if (close === 1)
        state = apply(state, green, {
          type: "cancelTrade",
          payload: { offerId },
        });
      else if (close === 2) {
        state = apply(state, blue, {
          type: "acceptTrade",
          payload: { offerId },
        });
        // Keep both cities stocked so every round can trade.
        state = rich(rich(state), "blue");
      } else {
        for (let t = 0; t < TRADE.expiresAfterTicks; t++)
          state = apply(state, system, { type: "tick" });
        state = rich(rich(state), "blue");
      }
    }
    return state;
  }

  it("keeps only recent closed offers, so the state stops growing", () => {
    const short = longGame(40);
    const long = longGame(400);
    // The news feed has its own cap (NEWS.keep), checked below.
    const size = (state: IdleState) =>
      JSON.stringify({ ...state, news: [] }).length;
    const teacherView = (state: IdleState) =>
      JSON.stringify({
        ...project(state, { kind: "teacher" }, 1, []),
        news: [],
      }).length;
    expect(long.news?.length ?? 0).toBeLessThanOrEqual(NEWS.keep);
    // Ten times the trades costs no more offers, and the state (the saved
    // snapshot) and projection grow only by longer numbers. Without pruning
    // they were 2.6 and 2.4 times bigger (68 KB against 26 KB).
    expect(long.offers.length).toBe(short.offers.length);
    expect(size(long)).toBeLessThan(size(short) * 1.05);
    expect(teacherView(long)).toBeLessThan(teacherView(short) * 1.05);
    expect(long.offers.length).toBeLessThanOrEqual(TRADE.keepClosedPerCity * 2);
    // The newest closed offers stay, for each city's Trade tab.
    const closed = long.offers.filter((o) => o.status !== "open");
    expect(closed.map((o) => o.status)).toEqual([
      "declined",
      "cancelled",
      "accepted",
      "expired",
    ]);
  });

  it("keeps a just-closed offer so the proposing city sees the answer", () => {
    let state = longGame(20);
    state = apply(state, green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { food: 1 }, get: { coins: 1 } },
    });
    const offerId = state.offers.at(-1)?.id ?? "";
    // Newer offers close before this one does.
    for (let i = 0; i < 6; i++) {
      state = apply(state, green, {
        type: "proposeTrade",
        payload: { to: "blue", give: { food: 1 }, get: {} },
      });
      const newer = state.offers.at(-1)?.id ?? "";
      state = apply(state, blue, {
        type: "declineTrade",
        payload: { offerId: newer },
      });
    }
    state = apply(state, blue, { type: "acceptTrade", payload: { offerId } });
    expect(state.offers.at(-1)).toMatchObject({
      id: offerId,
      status: "accepted",
    });
  });

  it("keeps open offers however old the closed ones are", () => {
    let state = longGame(20);
    state = apply(state, green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { food: 1 }, get: { coins: 1 } },
    });
    const open = state.offers.at(-1)?.id ?? "";
    // Other cities trading among themselves don't push it out.
    state = rich(rich(state, "blue"), "green");
    for (let i = 0; i < 10; i++) {
      state = apply(state, blue, {
        type: "proposeTrade",
        payload: { to: "green", give: { food: 1 }, get: {} },
      });
      const offerId = state.offers.at(-1)?.id ?? "";
      state = apply(state, green, {
        type: "declineTrade",
        payload: { offerId },
      });
    }
    expect(state.offers.find((o) => o.id === open)?.status).toBe("open");
  });

  it("doesn't tell the accepting city that the other one can't pay (REQ-108)", () => {
    let state = apply(rich(running()), green, {
      type: "proposeTrade",
      payload: { to: "blue", give: { wood: 50 }, get: {} },
    });
    const offerId = state.offers[0]?.id ?? "";
    // Green spends its wood after offering it.
    state = {
      ...state,
      cities: {
        ...state.cities,
        green: { ...city(state), goods: { ...city(state).goods, wood: 0 } },
      },
    };
    const refused = reduce(state, blue, {
      type: "acceptTrade",
      payload: { offerId },
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      const greenName = mapOf(state).cityInfo("green").name;
      expect(refused.error.message).not.toContain(greenName);
      expect(refused.error.message).not.toMatch(/pay|afford|wood|green/i);
    }
  });
});

describe("locking the game (REQ-109)", () => {
  it("lets the teacher lock and unlock, and logs before and after", () => {
    const game = createGame(2);
    expect(game.locked).toBe(false);
    const result = reduce(game, teacher, {
      type: "lockRoom",
      payload: { locked: true },
    });
    if (!result.ok) throw new Error(result.error.message);
    expect(result.state.locked).toBe(true);
    expect(result.events).toEqual([
      {
        type: "teacher.room_locked",
        payload: { before: false, after: true },
      },
    ]);
    expect(catalogProblem(result.events[0]!, "accepted")).toBeNull();
    const unlocked = apply(result.state, teacher, {
      type: "lockRoom",
      payload: { locked: false },
    });
    expect(unlocked.locked).toBe(false);
  });

  it("counts a game saved before the lock existed as unlocked", () => {
    const { locked: _locked, ...old } = running();
    const result = reduce(old, teacher, {
      type: "lockRoom",
      payload: { locked: true },
    });
    expect(result.ok && result.events[0]?.payload).toEqual({
      before: false,
      after: true,
    });
    expect(project(old, { kind: "teacher" }, 1, []).locked).toBe(false);
  });

  it("is the teacher's alone, needs a yes or no, and ends with the game", () => {
    const game = running();
    const lock: Intent = { type: "lockRoom", payload: { locked: true } };
    expect(errorOf(game, green, lock)).toBe("NOT_ALLOWED");
    expect(
      errorOf(game, teacher, {
        type: "lockRoom",
        payload: { locked: "yes" },
      } as unknown as Intent),
    ).toBe("BAD_REQUEST");
    const ended = apply(game, teacher, { type: "end" });
    expect(errorOf(ended, teacher, lock)).toBe("WRONG_PHASE");
  });

  it("shows whether the game is locked in every projection", () => {
    const locked = apply(running(), teacher, {
      type: "lockRoom",
      payload: { locked: true },
    });
    for (const audience of [
      { kind: "teacher" as const },
      { kind: "projector" as const },
      {
        kind: "player" as const,
        cityId: "green" as const,
        playerId: "p",
        name: "Ana",
      },
    ]) {
      expect(project(locked, audience, 1, []).locked).toBe(true);
    }
  });
});
