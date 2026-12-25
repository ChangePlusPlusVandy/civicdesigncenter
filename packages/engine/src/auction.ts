// The auction (GAME-RULES §7).

import type { Scenario } from "@cs/shared";
import { fail, ok, own } from "./result.ts";
import { nextInt, pick, type RngState } from "./rng.ts";
import type { Decision, GameEvent, GameState, Lot } from "./types.ts";

export function buildingId(n: number): string {
  return `b${n}`;
}

// RULE-050: tops the open lots up to a number drawn from `auction.lots`. A lot
// left over from the last auction counts, and at least one new lot is drawn
// unless the auction is already full.
export function openAuction(scenario: Scenario, state: GameState): GameEvent[] {
  const { min, max } = scenario.auction.lots;
  const open = state.lots.length;
  if (open >= max) return [];
  let [extra, rng] = nextInt(state.rng, max - min + 1);
  const count = Math.max(1, min + extra - open);
  const events: GameEvent[] = [];
  for (let i = 0; i < count; i++) {
    const lot = drawLot(scenario, state.nextBuilding + i, rng);
    rng = lot.payload.rng;
    events.push(lot);
  }
  return events;
}

function drawLot(
  scenario: Scenario,
  n: number,
  start: RngState,
  fixed: { buildingType?: string; resource?: string } = {},
) {
  let rng = start;
  let { buildingType, resource } = fixed;
  if (buildingType === undefined) {
    [buildingType, rng] = pick(
      rng,
      scenario.buildings.map((b) => b.id),
    );
  }
  if (resource === undefined) {
    [resource, rng] = pick(
      rng,
      scenario.resources.map((r) => r.id),
    );
  }
  return {
    type: "auction.lot_added" as const,
    payload: { lot: buildingId(n), buildingType, resource, rng },
  };
}

export function addLot(
  scenario: Scenario,
  state: GameState,
  want: { buildingType?: string; resource?: string },
): Decision {
  const { buildingType, resource } = want;
  if (
    buildingType !== undefined &&
    !scenario.buildings.some((b) => b.id === buildingType)
  ) {
    return fail("UNKNOWN_BUILDING", `unknown building type "${buildingType}"`);
  }
  if (
    resource !== undefined &&
    !scenario.resources.some((r) => r.id === resource)
  ) {
    return fail("UNKNOWN_RESOURCE", `unknown resource "${resource}"`);
  }
  return ok(drawLot(scenario, state.nextBuilding, state.rng, want));
}

export function removeLot(state: GameState, lot: string): Decision {
  return findLot(state, lot)
    ? ok({ type: "teacher.lot_removed", payload: { lot } })
    : fail("UNKNOWN_LOT", `no open lot "${lot}"`);
}

export function findLot(state: GameState, id: string): Lot | undefined {
  return state.lots.find((l) => l.id === id);
}

export function bidOf(state: GameState, lot: string, city: string): number {
  return own(own(state.bids, lot) ?? {}, city) ?? 0;
}

// RULE-051: one sealed bid per lot, from `minBid` to the city's stock.
export function placeBid(
  scenario: Scenario,
  state: GameState,
  city: string,
  lotId: string,
  amount: number,
): Decision {
  const lot = findLot(state, lotId);
  if (!lot) return fail("UNKNOWN_LOT", `no open lot "${lotId}"`);
  const { minBid } = scenario.auction;
  if (!Number.isInteger(amount) || amount < minBid) {
    return fail("INVALID_AMOUNT", `a bid must be at least ${minBid}`);
  }
  const held = own(state.cities[city]!.resources, lot.resource) ?? 0;
  if (held < amount) {
    return fail(
      "NOT_ENOUGH_RESOURCES",
      `${city} has ${held} ${lot.resource}, needs ${amount}`,
    );
  }
  return ok(bidChanged(state, city, lot, amount, amount));
}

// Withdraws a bid. Clearing a bid that is not there is harmless.
export function clearBid(
  state: GameState,
  city: string,
  lotId: string,
): Decision {
  const lot = findLot(state, lotId);
  if (!lot) return fail("UNKNOWN_LOT", `no open lot "${lotId}"`);
  return ok(bidChanged(state, city, lot, 0, 0));
}

export function bidChanged(
  state: GameState,
  city: string,
  lot: Lot,
  after: number,
  requested: number,
): GameEvent {
  const before = bidOf(state, lot.id, city);
  return {
    type: "auction.bid_changed",
    payload: {
      team: city,
      lot: lot.id,
      resource: lot.resource,
      before,
      after,
      delta: after - before,
      requested,
    },
  };
}

// RULE-054, RULE-055: lots resolve in the order they were drawn. Stock is
// tracked across lots, so an earlier win lowers what a city can pay later.
export function resolveBids(scenario: Scenario, state: GameState): GameEvent[] {
  const stock = Object.fromEntries(
    Object.entries(state.cities).map(([id, c]) => [id, { ...c.resources }]),
  );
  return state.lots.map((lot): GameEvent => {
    const { resource, buildingType } = lot;
    const affordable = Object.entries(own(state.bids, lot.id) ?? {}).filter(
      ([city, amount]) =>
        amount <= (own(own(stock, city) ?? {}, resource) ?? 0),
    );
    const amount = Math.max(0, ...affordable.map(([, a]) => a));
    const top = affordable
      .filter(([, a]) => a === amount)
      .map(([city]) => city)
      .sort();

    if (top.length === 1) {
      const held = stock[top[0]!]!;
      const resourcesBefore = { ...held };
      held[resource] = (own(held, resource) ?? 0) - amount;
      return {
        type: "auction.lot_won",
        payload: {
          lot: lot.id,
          team: top[0]!,
          buildingType,
          resource,
          amount,
          resourcesBefore,
          resourcesAfter: { ...held },
        },
      };
    }
    // Never more than the bid, which every tied city can afford.
    const cost = top.length ? Math.min(scenario.auction.tieCost, amount) : 0;
    for (const city of top) stock[city]![resource]! -= cost;
    return {
      type: "auction.lot_unsold",
      payload: {
        lot: lot.id,
        buildingType,
        resource,
        tiedTeams: top,
        cost,
        reason: top.length ? "tie" : "no_bids",
      },
    };
  });
}
