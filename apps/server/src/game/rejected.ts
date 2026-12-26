import type { Actor } from "@cs/engine";
import type { ActionIntent } from "@cs/shared";
import type { LoadedGame } from "./active-games.ts";
import type { CatalogEvent } from "./event-log.ts";

// The event a rejected engine intent is logged as (EVT-003), with the values
// in effect when it was attempted: nothing changes, so `before` equals
// `after` (EVT-021, EVT-023). Where the attempt names something that does
// not exist, "" stands for the missing id and 0 for the missing amount. A
// teacher trying one of the actions a player takes for their own city has
// no city, so its `team` is "" too: the refusal is still logged (ARCH-014).
export function rejectedAttempt(
  intent: ActionIntent,
  actor: Actor,
  { scenario, state }: LoadedGame,
  at: number,
): CatalogEvent {
  switch (intent.type) {
    case "startGame":
      return {
        type: "game.started",
        payload: { scenario: scenario.id, seed: state.seed, at },
      };
    case "advancePhase": {
      const { phase, round } = state;
      return {
        type: "phase.advanced",
        payload: { from: phase, to: phase, round, at },
      };
    }
    case "pauseGame":
      return { type: "game.paused", payload: { at } };
    case "resumeGame":
      return { type: "game.resumed", payload: { at } };
    case "endGame":
      return { type: "game.ended", payload: { reason: "teacher", at } };
    case "addLot": {
      const { buildingType = "", resource = "" } = intent.payload;
      return {
        type: "auction.lot_added",
        payload: { lot: "", buildingType, resource, rng: state.rng },
      };
    }
    case "removeLot":
      return { type: "teacher.lot_removed", payload: intent.payload };
    case "grantBuilding": {
      const { city, buildingType, cell = null } = intent.payload;
      return {
        type: "teacher.building_granted",
        payload: { team: city, building: "", buildingType, cell },
      };
    }
    case "adjustCity": {
      const { city, key } = intent.payload;
      const target = own(state.cities, city);
      const value = own({ ...target?.resources, ...target?.stats }, key) ?? 0;
      return {
        type: "teacher.city_adjusted",
        payload: { team: city, key, before: value, after: value },
      };
    }
    case "adjustFeature": {
      const { feature, stock } = intent.payload;
      const value = own(own(state.features, feature)?.stocks ?? {}, stock) ?? 0;
      return {
        type: "teacher.feature_adjusted",
        payload: { feature, stock, before: value, after: value },
      };
    }
    case "reset":
      switch (intent.payload.what) {
        case "cities": {
          const { resources, stats } = scenario.start;
          return {
            type: "teacher.cities_reset",
            payload: { start: { resources, stats } },
          };
        }
        case "features":
          return {
            type: "teacher.features_reset",
            payload: {
              features: Object.fromEntries(
                scenario.features.map((f) => [f.id, f.stocks]),
              ),
            },
          };
        case "buildings":
          return { type: "teacher.buildings_cleared", payload: { count: 0 } };
      }
    case "showDebrief":
      return {
        type: "teacher.debrief_shown",
        payload: { before: state.debrief, after: state.debrief },
      };
    // The teacher may also send these two; `team` is then the owner's.
    case "removeBuilding":
    case "toggleBuilding": {
      const { building } = intent.payload;
      const found = state.buildings.find((b) => b.id === building);
      const team = actor.kind === "player" ? actor.cityId : (found?.city ?? "");
      if (intent.type === "removeBuilding") {
        return {
          type: "building.removed",
          payload: { team, building, cell: found?.cell ?? null },
        };
      }
      const running = found?.running ?? false;
      return {
        type: "building.toggled",
        payload: {
          team,
          building,
          before: running,
          after: running,
          applied: false,
        },
      };
    }
    default:
      return rejectedCityAction(
        intent,
        actor.kind === "player" ? actor.cityId : "",
        state,
      );
  }
}

type CityIntent = Extract<
  ActionIntent,
  {
    type:
      "giftResource" | "placeBid" | "clearBid" | "setReady" | "placeBuilding";
  }
>;

function rejectedCityAction(
  intent: CityIntent,
  team: string,
  state: LoadedGame["state"],
): CatalogEvent {
  switch (intent.type) {
    case "giftResource": {
      const { to, resource, amount } = intent.payload;
      const held = (city: string) =>
        own(own(state.cities, city)?.resources ?? {}, resource) ?? 0;
      return {
        type: "trade.gift_sent",
        payload: {
          fromTeam: team,
          toTeam: to,
          resource,
          amount,
          fromBefore: held(team),
          toBefore: held(to),
        },
      };
    }
    case "placeBid":
    case "clearBid": {
      const { lot } = intent.payload;
      const bid = own(own(state.bids, lot) ?? {}, team) ?? 0;
      return {
        type: "auction.bid_changed",
        payload: {
          team,
          lot,
          resource: state.lots.find((l) => l.id === lot)?.resource ?? "",
          before: bid,
          after: bid,
          delta: 0,
          requested: intent.type === "placeBid" ? intent.payload.amount : 0,
        },
      };
    }
    case "setReady": {
      const ready = own(state.cities, team)?.ready ?? false;
      return {
        type: "auction.ready_set",
        payload: { team, ready, before: ready },
      };
    }
    case "placeBuilding":
      return {
        type: "building.placed",
        payload: { team, ...intent.payload, adjacency: [], features: [] },
      };
  }
}

// hasOwn: ids such as "constructor" are inherited keys.
function own<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}
