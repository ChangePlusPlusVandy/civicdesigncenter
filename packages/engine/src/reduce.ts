import type { Scenario } from "@cs/shared";
import { applyEvent } from "./apply.ts";
import {
  addLot,
  clearBid,
  openAuction,
  placeBid,
  removeLot,
  resolveBids,
} from "./auction.ts";
import {
  grantBuilding,
  placeBuilding,
  removeBuilding,
  toggleBuilding,
} from "./build.ts";
import { resourcesExhausted } from "./end.ts";
import { authorize } from "./permissions.ts";
import { overstaffed, resolveRound } from "./resolve.ts";
import { fail, ok, own } from "./result.ts";
import { adjustCity, adjustFeature, reset } from "./teacher.ts";
import type {
  Action,
  Decision,
  GameEvent,
  GameState,
  Phase,
  ReduceResult,
} from "./types.ts";

// Applies one action. Returns the next state and the events it produced, or a
// RuleError and no change. Never mutates `state`.
//
// An action is checked against who sent it and the phase (permissions.ts),
// turned into events (decide), and the new state is those events folded in with
// applyEvent. Replaying the events from the seed therefore gives the same state.
export function reduce(
  scenario: Scenario,
  state: GameState,
  action: Action,
): ReduceResult {
  if (state.scenarioId !== scenario.id) {
    return fail(
      "WRONG_SCENARIO",
      `state is for "${state.scenarioId}", scenario is "${scenario.id}"`,
    );
  }
  const denied = authorize(state, action);
  if (denied) return { ok: false, error: denied };

  const decision = decide(scenario, state, action);
  if (!decision.ok) return decision;
  return {
    ok: true,
    state: decision.events.reduce(applyEvent, state),
    events: decision.events,
  };
}

function decide(
  scenario: Scenario,
  state: GameState,
  action: Action,
): Decision {
  switch (action.type) {
    case "startGame":
      return startGame(scenario, state, action);
    case "advancePhase":
      return advancePhase(scenario, state, action);
    case "pauseGame":
      return ok({ type: "game.paused", payload: { at: action.at } });
    case "resumeGame":
      return ok({ type: "game.resumed", payload: { at: action.at } });
    case "endGame":
      return ok({
        type: "game.ended",
        payload: { reason: "teacher", at: action.at },
      });
    case "giftResource":
      return giftResource(scenario, state, action);
    case "addLot":
      return addLot(scenario, state, action.payload);
    case "removeLot":
      return removeLot(state, action.payload.lot);
    case "grantBuilding": {
      const { city, buildingType, cell } = action.payload;
      return grantBuilding(scenario, state, city, buildingType, cell);
    }
    case "adjustCity": {
      const { city, key, value } = action.payload;
      return withStops(
        scenario,
        state,
        [city],
        adjustCity(state, city, key, value),
      );
    }
    case "adjustFeature": {
      const { feature, stock, value } = action.payload;
      return adjustFeature(state, feature, stock, value);
    }
    case "reset":
      // Resetting cities can lower their populations too (RULE-134).
      return withStops(
        scenario,
        state,
        Object.keys(state.cities),
        reset(scenario, state, action.payload.what),
      );
    case "showDebrief":
      return ok({
        type: "teacher.debrief_shown",
        payload: { before: state.debrief, after: action.payload.shown },
      });
    case "removeBuilding":
      return removeBuilding(state, action.actor, action.payload.building);
    case "toggleBuilding":
      return toggleBuilding(
        scenario,
        state,
        action.actor,
        action.payload.building,
      );
    case "placeBid":
    case "clearBid":
    case "setReady":
    case "placeBuilding":
      return cityAction(scenario, state, action);
    default:
      return unknownAction(action);
  }
}

// Actions a player takes for their own city.
function cityAction(
  scenario: Scenario,
  state: GameState,
  action: Extract<
    Action,
    { type: "placeBid" | "clearBid" | "setReady" | "placeBuilding" }
  >,
): Decision {
  if (action.actor.kind !== "player") {
    return fail("FORBIDDEN", `${action.type} is for players`);
  }
  const { cityId } = action.actor;
  const city = own(state.cities, cityId);
  if (!city) return fail("UNKNOWN_CITY", `unknown city "${cityId}"`);
  switch (action.type) {
    case "placeBid": {
      const { lot, amount } = action.payload;
      return placeBid(scenario, state, cityId, lot, amount);
    }
    case "clearBid":
      return clearBid(state, cityId, action.payload.lot);
    case "setReady":
      return ok({
        type: "auction.ready_set",
        payload: {
          team: cityId,
          ready: action.payload.ready,
          before: city.ready,
        },
      });
    case "placeBuilding": {
      const { building, cell } = action.payload;
      return placeBuilding(scenario, state, cityId, building, cell);
    }
  }
}

// RULE-063 also holds after the teacher lowers a population: the newest
// running buildings of each city stop.
function withStops(
  scenario: Scenario,
  state: GameState,
  cities: string[],
  decision: Decision,
): Decision {
  if (!decision.ok) return decision;
  const next = decision.events.reduce(applyEvent, state);
  const stops = cities.flatMap((city) =>
    overstaffed(scenario, next, city, next.cities[city]!.stats.population).map(
      (building) => ({
        type: "building.toggled" as const,
        payload: {
          team: city,
          building,
          before: true,
          after: false,
          applied: true,
        },
      }),
    ),
  );
  return ok(...decision.events, ...stops);
}

// Reached only when an action type has no case above, and it stops compiling if
// one is added without a case. (authorize already rejects unknown types.)
function unknownAction(action: never): Decision {
  const type = (action as { type?: unknown }).type;
  return fail("UNKNOWN_ACTION", `unknown action type "${String(type)}"`);
}

function startGame(
  scenario: Scenario,
  state: GameState,
  action: Extract<Action, { type: "startGame" }>,
): Decision {
  return ok(
    {
      type: "game.started",
      payload: { scenario: state.scenarioId, seed: state.seed, at: action.at },
    },
    advanced(state, "auction", state.round, action.at),
    ...openAuction(scenario, state),
  );
}

// The round runs auction, build, resolve, then the next round's auction.
// Leaving the auction resolves the bids (RULE-054), leaving build resolves the
// round (RULE-011), and leaving resolve ends it.
const NEXT_PHASE: Partial<Record<Phase, Phase>> = {
  auction: "build",
  build: "resolve",
};

function advancePhase(
  scenario: Scenario,
  state: GameState,
  action: Extract<Action, { type: "advancePhase" }>,
): Decision {
  const { from } = action.payload;
  if (from !== undefined && from !== state.phase) {
    return fail("WRONG_PHASE", `the game has already left ${from}`);
  }
  const next = NEXT_PHASE[state.phase];
  if (next !== undefined) {
    const results =
      state.phase === "auction"
        ? resolveBids(scenario, state)
        : resolveRound(scenario, state);
    return ok(...results, advanced(state, next, state.round, action.at));
  }

  // Leaving resolve: the round is over.
  const roundEnded: GameEvent = {
    type: "round.ended",
    payload: { round: state.round },
  };
  if (resourcesExhausted(scenario, state)) {
    return ok(roundEnded, {
      type: "game.ended",
      payload: { reason: "resources_exhausted", at: action.at },
    });
  }
  return ok(
    roundEnded,
    advanced(state, "auction", state.round + 1, action.at),
    ...openAuction(scenario, state),
  );
}

function advanced(
  state: GameState,
  to: Phase,
  round: number,
  at: number,
): GameEvent {
  return {
    type: "phase.advanced",
    payload: { from: state.phase, to, round, at },
  };
}

// One-way gift from the player's city to another city, as in LC2: the receiver
// accepts nothing and there is no fee. Allowed in any running phase (auction,
// build, resolve), but not in the lobby, while paused or after the end.
function giftResource(
  scenario: Scenario,
  state: GameState,
  action: Extract<Action, { type: "giftResource" }>,
): Decision {
  const { actor } = action;
  if (actor.kind !== "player") {
    return fail("FORBIDDEN", "only players can gift resources");
  }

  const { to, resource, amount } = action.payload;
  const from = actor.cityId;
  // hasOwn, not a lookup: "constructor" and "toString" are inherited keys.
  if (!Object.hasOwn(state.cities, from)) {
    return fail("UNKNOWN_CITY", `unknown city "${from}"`);
  }
  if (!Object.hasOwn(state.cities, to)) {
    return fail("UNKNOWN_CITY", `unknown city "${to}"`);
  }
  const giver = state.cities[from]!;
  const receiver = state.cities[to]!;
  if (from === to) {
    return fail("INVALID_TARGET", "a city cannot gift to itself");
  }
  if (!scenario.resources.some((r) => r.id === resource)) {
    return fail("UNKNOWN_RESOURCE", `unknown resource "${resource}"`);
  }
  if (!Number.isInteger(amount) || amount < 1) {
    return fail("INVALID_AMOUNT", "amount must be a positive whole number");
  }
  const held = own(giver.resources, resource) ?? 0;
  if (held < amount) {
    return fail(
      "NOT_ENOUGH_RESOURCES",
      `${from} has ${held} ${resource}, needs ${amount}`,
    );
  }

  return ok({
    type: "trade.gift_sent",
    payload: {
      fromTeam: from,
      toTeam: to,
      resource,
      amount,
      fromBefore: held,
      toBefore: own(receiver.resources, resource) ?? 0,
    },
  });
}
