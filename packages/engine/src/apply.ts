import { historyOf, roundRecord } from "./history.ts";
import { isStat } from "./teacher.ts";
import { own } from "./result.ts";
import type {
  BuildingState,
  CityState,
  GameEvent,
  GameState,
  ResolveReport,
} from "./types.ts";

// The only code that changes a GameState. Events are facts the engine already
// decided, so this never validates a rule; it only fails on a log that does not
// belong to this game or names a city that does not exist (a corrupt log).
export function applyEvent(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case "game.started": {
      // The log must belong to this game: same scenario, same seed.
      const { scenario, seed } = event.payload;
      if (scenario !== state.scenarioId || seed !== state.seed) {
        throw new Error(
          `game.started is for scenario "${scenario}" seed ${seed}, state is "${state.scenarioId}" seed ${state.seed}`,
        );
      }
      return state;
    }
    case "round.ended":
      // A marker in the log: the phase change that follows carries the state.
      return state;
    case "phase.advanced":
      return {
        ...state,
        phase: event.payload.to,
        round: event.payload.round,
        phaseStartedAt: event.payload.at,
        // Ready answers "ready for this phase to end" (RULE-052).
        cities: mapValues(state.cities, (c) => ({ ...c, ready: false })),
        bids: {},
        lotResults: event.payload.to === "auction" ? [] : state.lotResults,
        report: event.payload.to === "build" ? null : state.report,
      };
    case "game.paused":
      return { ...state, paused: true };
    case "game.resumed":
      return { ...state, paused: false };
    case "game.ended":
      return {
        ...state,
        phase: "ended",
        paused: false,
        endReason: event.payload.reason,
        phaseStartedAt: event.payload.at,
        // Ending is a phase change too, so ready clears (RULE-052).
        cities: mapValues(state.cities, (c) => ({ ...c, ready: false })),
      };
    case "trade.gift_sent": {
      const { fromTeam, toTeam, resource, amount } = event.payload;
      const from = cityOf(state, fromTeam);
      const to = cityOf(state, toTeam);
      return {
        ...state,
        cities: {
          ...state.cities,
          [fromTeam]: withResource(from, resource, -amount),
          [toTeam]: withResource(to, resource, amount),
        },
        gifts: [
          ...state.gifts,
          { round: state.round, from: fromTeam, to: toTeam, resource, amount },
        ],
      };
    }
    case "auction.lot_added": {
      const { lot, buildingType, resource, rng } = event.payload;
      return {
        ...state,
        rng,
        nextBuilding: state.nextBuilding + 1,
        lots: [...state.lots, { id: lot, buildingType, resource }],
      };
    }
    case "auction.bid_changed": {
      const { lot, team, after } = event.payload;
      const { [team]: _old, ...others } = state.bids[lot] ?? {};
      return {
        ...state,
        bids: {
          ...state.bids,
          [lot]: after === 0 ? others : { ...others, [team]: after },
        },
      };
    }
    case "auction.ready_set":
      return withCity(state, event.payload.team, (c) => ({
        ...c,
        ready: event.payload.ready,
      }));
    case "auction.lot_won": {
      const { lot, team, buildingType, resource, amount } = event.payload;
      const paid = withCity(state, team, (c) =>
        withResource(c, resource, -amount),
      );
      return {
        ...paid,
        lots: state.lots.filter((l) => l.id !== lot),
        buildings: [
          ...state.buildings,
          {
            id: lot,
            type: buildingType,
            city: team,
            cell: null,
            running: false,
          },
        ],
        lotResults: [
          ...state.lotResults,
          {
            id: lot,
            buildingType,
            resource,
            result: "won",
            city: team,
            amount,
          },
        ],
      };
    }
    case "auction.lot_unsold": {
      const { lot, buildingType, resource, tiedTeams, cost, reason } =
        event.payload;
      const paid = tiedTeams.reduce(
        (s, team) => withCity(s, team, (c) => withResource(c, resource, -cost)),
        state,
      );
      const shared = { id: lot, buildingType, resource };
      return {
        ...paid,
        lotResults: [
          ...state.lotResults,
          reason === "tie"
            ? { ...shared, result: "tie", tiedCities: tiedTeams, cost }
            : { ...shared, result: "no_bids" },
        ],
      };
    }
    case "building.placed":
      return withBuilding(state, event.payload.building, {
        cell: event.payload.cell,
      });
    case "building.removed":
      return {
        ...state,
        buildings: state.buildings.filter(
          (b) => b.id !== event.payload.building,
        ),
      };
    case "building.toggled":
      return withBuilding(state, event.payload.building, {
        running: event.payload.after,
      });
    case "production.building_ran": {
      const { team, ...run } = event.payload;
      const report = reportOf(state);
      const next = withCity(state, team, (c) => {
        let city = c;
        for (const [id, n] of Object.entries(run.inputs)) {
          city = withAmount(city, id, -n);
        }
        for (const [id, n] of Object.entries(run.outputs)) {
          city = withAmount(city, id, n);
        }
        return city;
      });
      return {
        ...next,
        features:
          run.feature === null
            ? state.features
            : { ...state.features, [run.feature]: { stocks: run.natureAfter } },
        report: { ...report, runs: [...report.runs, { city: team, ...run }] },
      };
    }
    case "round.city_stats": {
      const { team, ...change } = event.payload;
      const { resources, ...stats } = change.after;
      const report = reportOf(state);
      return {
        ...withCity(state, team, (c) => ({ ...c, resources, stats })),
        buildings: stop(state.buildings, change.stopped),
        report: {
          ...report,
          cities: [...report.cities, { city: team, ...change }],
        },
      };
    }
    case "round.feature_regrown": {
      const { feature, after, spill } = event.payload;
      const report = reportOf(state);
      const next = Object.entries(spill).reduce(
        (s, [team, n]) =>
          withCity(s, team, (c) => withAmount(c, "pollution", n)),
        state,
      );
      return {
        ...next,
        features: { ...state.features, [feature]: { stocks: after } },
        report: { ...report, features: [...report.features, event.payload] },
      };
    }
    case "round.snapshot":
      // A copy of the state for research. The round's record is kept for
      // the class debrief (RULE-079).
      return { ...state, history: [...historyOf(state), roundRecord(state)] };
    case "teacher.debrief_shown":
      return { ...state, debrief: event.payload.after };
    case "teacher.lot_removed": {
      const { [event.payload.lot]: _bids, ...bids } = state.bids;
      return {
        ...state,
        bids,
        lots: state.lots.filter((l) => l.id !== event.payload.lot),
      };
    }
    case "teacher.building_granted": {
      const { team, building, buildingType, cell } = event.payload;
      return {
        ...state,
        nextBuilding: state.nextBuilding + 1,
        buildings: [
          ...state.buildings,
          {
            id: building,
            type: buildingType,
            city: team,
            cell,
            running: false,
          },
        ],
      };
    }
    case "teacher.city_adjusted": {
      const { team, key, before, after } = event.payload;
      return withCity(state, team, (c) => withAmount(c, key, after - before));
    }
    case "teacher.feature_adjusted": {
      const { feature, stock, after } = event.payload;
      return {
        ...state,
        features: {
          ...state.features,
          [feature]: {
            stocks: { ...state.features[feature]?.stocks, [stock]: after },
          },
        },
      };
    }
    case "teacher.cities_reset": {
      const { start } = event.payload;
      return {
        ...state,
        cities: mapValues(state.cities, (c) => ({
          ...c,
          resources: { ...start.resources },
          stats: { ...start.stats },
        })),
      };
    }
    case "teacher.features_reset":
      return {
        ...state,
        features: mapValues(event.payload.features, (stocks) => ({
          stocks: { ...stocks },
        })),
      };
    case "teacher.buildings_cleared":
      return { ...state, buildings: [] };
    default:
      return unknownEvent(event);
  }
}

// Stops compiling if a new event type has no case above.
function unknownEvent(event: never): never {
  throw new Error(`cannot apply unknown event ${JSON.stringify(event)}`);
}

function cityOf(state: GameState, id: string): CityState {
  if (!Object.hasOwn(state.cities, id)) {
    throw new Error(`event names unknown city "${id}"`);
  }
  return state.cities[id]!;
}

function withResource(
  city: CityState,
  resource: string,
  delta: number,
): CityState {
  return {
    ...city,
    resources: {
      ...city.resources,
      [resource]: (own(city.resources, resource) ?? 0) + delta,
    },
  };
}

function withCity(
  state: GameState,
  id: string,
  change: (city: CityState) => CityState,
): GameState {
  return {
    ...state,
    cities: { ...state.cities, [id]: change(cityOf(state, id)) },
  };
}

// Adds to a resource or a stat; the two never share an id (scenario.ts).
function withAmount(city: CityState, key: string, delta: number): CityState {
  return isStat(key)
    ? { ...city, stats: { ...city.stats, [key]: city.stats[key] + delta } }
    : withResource(city, key, delta);
}

function withBuilding(
  state: GameState,
  id: string,
  change: Partial<BuildingState>,
): GameState {
  if (!state.buildings.some((b) => b.id === id)) {
    throw new Error(`event names unknown building "${id}"`);
  }
  return {
    ...state,
    buildings: state.buildings.map((b) =>
      b.id === id ? { ...b, ...change } : b,
    ),
  };
}

function stop(buildings: BuildingState[], ids: string[]): BuildingState[] {
  return ids.length === 0
    ? buildings
    : buildings.map((b) => (ids.includes(b.id) ? { ...b, running: false } : b));
}

function reportOf(state: GameState): ResolveReport {
  return (
    state.report ?? { round: state.round, runs: [], cities: [], features: [] }
  );
}

function mapValues<T, U>(
  record: Record<string, T>,
  change: (value: T) => U,
): Record<string, U> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, change(value)]),
  );
}
