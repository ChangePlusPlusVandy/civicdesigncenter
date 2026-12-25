// Shared by the engine tests. Not exported from the package.

import { ScenarioSchema } from "@cs/shared";
import lc2 from "../../../scenarios/lc2-default.json";
import { mapOf } from "./build.ts";
import { neighbours } from "./map.ts";
import { reduce } from "./reduce.ts";
import { createInitialState } from "./state.ts";
import type {
  Action,
  Actor,
  Cell,
  GameEvent,
  GameState,
  Lot,
} from "./types.ts";

export const scenario = ScenarioSchema.parse(lc2);
export const SEED = 42;
export const AT = 1_700_000_000_000;

export const teacher: Actor = { kind: "teacher", teacherId: "t1" };
export const red: Actor = {
  kind: "player",
  participantId: "p1",
  cityId: "red",
};

export function gift(
  to: string,
  resource: string,
  amount: number,
  actor: Actor = red,
  at = AT,
): Action {
  return { type: "giftResource", payload: { to, resource, amount }, actor, at };
}

type LifecycleType =
  "startGame" | "advancePhase" | "pauseGame" | "resumeGame" | "endGame";

export function lifecycle(
  type: LifecycleType,
  at = AT,
  actor: Actor = teacher,
): Action {
  return { type, payload: {}, actor, at };
}

// Applies an action that must succeed, returning the new state and its events.
export function run(
  state: GameState,
  action: Action,
): { state: GameState; events: GameEvent[] } {
  const result = reduce(scenario, state, action);
  if (!result.ok) {
    throw new Error(
      `${action.type}: ${result.error.code} ${result.error.message}`,
    );
  }
  return { state: result.state, events: result.events };
}

export function errorCode(
  state: GameState,
  action: Action,
): string | undefined {
  const result = reduce(scenario, state, action);
  return result.ok ? undefined : result.error.code;
}

export function lobby(): GameState {
  return createInitialState(scenario, SEED);
}

// A game in round 1's auction phase.
export function playing(): GameState {
  return run(lobby(), lifecycle("startGame")).state;
}

// Steps a started game to the given phase of round 1 by advancing.
export function inPhase(phase: "auction" | "build" | "resolve"): GameState {
  let state = playing();
  while (state.phase !== phase) {
    state = run(state, lifecycle("advancePhase")).state;
  }
  return state;
}

const as = (cityId: string): Actor => ({
  kind: "player",
  participantId: `p-${cityId}`,
  cityId,
});
export type Intent = Action extends infer A
  ? A extends Action
    ? Omit<A, "actor" | "at">
    : never
  : never;
export const by = (city: string, intent: Intent) =>
  ({ ...intent, actor: as(city), at: AT }) as Action;
export const byTeacher = (intent: Intent) =>
  ({ ...intent, actor: teacher, at: AT }) as Action;
export const bid = (city: string, lot: string, amount: number) =>
  by(city, { type: "placeBid", payload: { lot, amount } });

export const lot = (
  id: string,
  resource: string,
  buildingType = "farm",
): Lot => ({
  id,
  buildingType,
  resource,
});
export const auctionOf = (...lots: Lot[]): GameState => ({
  ...playing(),
  lots,
  nextBuilding: 100,
});
export const all = (state: GameState, ...actions: Action[]) =>
  actions.reduce((s, a) => run(s, a).state, state);
export const advance = (state: GameState) =>
  run(state, lifecycle("advancePhase"));

// The first plot tile of a city that touches (or does not touch) a feature kind.
export function cellOf(city: string, kind: string | null): Cell {
  const map = mapOf(scenario);
  const kindOf = (id: string | null) =>
    scenario.features.find((f) => f.id === id)?.kind;
  const tile = map.tiles.find((t) => {
    if (t.plotOf !== city) return false;
    const near = neighbours(map, t.x, t.y).map((n) => kindOf(n.featureId));
    return kind === null ? near.every((k) => !k) : near.includes(kind);
  });
  if (!tile) throw new Error(`${city} has no such cell`);
  return { x: tile.x, y: tile.y };
}
export const cityNear = (kind: string) =>
  scenario.cities.find((c) => {
    try {
      return !!cellOf(c.id, kind);
    } catch {
      return false;
    }
  })!.id;

export function withBuilding(
  state: GameState,
  city: string,
  type: string,
  cell: Cell | null,
  running = true,
  id = "b50",
): GameState {
  return {
    ...state,
    buildings: [...state.buildings, { id, type, city, cell, running }],
  };
}
export function set(
  state: GameState,
  city: string,
  resources: Record<string, number>,
  stats: Partial<GameState["cities"][string]["stats"]> = {},
): GameState {
  const c = state.cities[city]!;
  return {
    ...state,
    cities: {
      ...state.cities,
      [city]: {
        ...c,
        resources: { ...c.resources, ...resources },
        stats: { ...c.stats, ...stats },
      },
    },
  };
}
export const eventsOf = <T extends GameEvent["type"]>(
  events: GameEvent[],
  type: T,
) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
