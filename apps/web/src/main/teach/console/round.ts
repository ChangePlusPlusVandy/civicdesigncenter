// Facts the console works out from the full game state. Pure, so they are
// tested against the engine.

import {
  reduce,
  type Amounts,
  type GameState,
  type LotResult,
  type Phase,
  type ResolveReport,
} from "@cs/engine";
import type { RoomInfo, RoomPlayer, Scenario } from "@cs/shared";

export const isRunning = (phase: Phase) =>
  phase === "auction" || phase === "build" || phase === "resolve";

// What each lot would do if bids closed now. The engine decides, so a bid the
// city could no longer pay after an earlier win counts as it will (RULE-054).
export function bidOutcome(scenario: Scenario, state: GameState): LotResult[] {
  if (state.phase !== "auction") return [];
  const result = reduce(
    scenario,
    { ...state, paused: false },
    {
      type: "advancePhase",
      payload: {},
      actor: { kind: "teacher", teacherId: "" },
      at: 0,
    },
  );
  return result.ok ? result.state.lotResults : [];
}

// How much each resource and stat of a city moved in the last resolution. A
// CityChange covers only the city-stats step, so what the buildings used and
// made before it, and pollution from the water after it, are added.
export function roundChange(report: ResolveReport, city: string): Amounts {
  const change: Amounts = {};
  const add = (key: string, n: number) => {
    change[key] = (change[key] ?? 0) + n;
  };
  for (const run of report.runs) {
    if (run.city !== city) continue;
    for (const [key, n] of Object.entries(run.inputs)) add(key, -n);
    for (const [key, n] of Object.entries(run.outputs)) add(key, n);
  }
  const stats = report.cities.find((c) => c.city === city);
  if (stats) {
    const { before, after } = stats;
    for (const [key, n] of Object.entries(after.resources)) {
      add(key, n - (before.resources[key] ?? 0));
    }
    for (const key of ["population", "happiness", "pollution"] as const) {
      add(key, after[key] - before[key]);
    }
  }
  for (const feature of report.features) {
    add("pollution", feature.spill[city] ?? 0);
  }
  return change;
}

export type Readiness = { ready: number; total: number; waiting: string[] };

// Only cities with players count: nobody can press "ready" for an empty one.
export function readiness(state: GameState, room: RoomInfo): Readiness {
  const played = Object.entries(state.cities).filter(
    ([id]) => (room.counts[id] ?? 0) > 0,
  );
  const waiting = played.filter(([, c]) => !c.ready).map(([id]) => id);
  return {
    ready: played.length - waiting.length,
    total: played.length,
    waiting,
  };
}

export function playersOf(room: RoomInfo, city: string | null): RoomPlayer[] {
  return room.players
    .filter((p) => p.city === city)
    .sort((a, b) => a.username.localeCompare(b.username));
}

// Puts everyone without a team in the smallest one, in turn.
export function spreadOut(
  room: RoomInfo,
  cities: string[],
): { participant: string; city: string }[] {
  const size = new Map(cities.map((id) => [id, playersOf(room, id).length]));
  return playersOf(room, null).map((p) => {
    const city = cities.reduce((a, b) => (size.get(b)! < size.get(a)! ? b : a));
    size.set(city, size.get(city)! + 1);
    return { participant: p.participantId, city };
  });
}
