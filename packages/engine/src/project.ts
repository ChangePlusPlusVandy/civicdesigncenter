import type { Audience, Scenario, StatId } from "@cs/shared";
import { buildingDef, mapOf, usableFeatures, workersUsed } from "./build.ts";
import { visibleTiles } from "./map.ts";
import {
  cityHistory,
  publicHistory,
  type CityRound,
  type PublicRound,
} from "./history.ts";
import { foodNeed, production } from "./resolve.ts";
import { wealthOf } from "./wealth.ts";
import { own } from "./result.ts";
import type {
  Amounts,
  BuildingRun,
  BuildingState,
  CityChange,
  CityState,
  EndReason,
  FeatureState,
  GameState,
  Gift,
  Lot,
  LotResult,
  Phase,
} from "./types.ts";

// project(scenario, state, audience) is the only producer of client-bound
// state (ARCH-023). Every projection except the teacher's is built field by
// field from an allow-list, so sealed bids (ARCH-024) and anything added later
// stay out of the other audiences' projections until a projection names them.
// A projection is a new top-level object whose leaves may be `state`'s own
// objects: the engine never mutates a state (reduce.ts) and nothing mutates a
// projection, so copying them would only cost time on every broadcast. What a
// client receives is the projection serialized as JSON, unchanged by this.

export type TeacherProjection = { audience: "teacher" } & GameState;

// What every audience may know about the game's progress.
type Progress = {
  scenarioId: string;
  round: number;
  phase: Phase;
  paused: boolean;
  endReason: EndReason | null;
  phaseStartedAt: number | null;
  // RULE-052: the count is public.
  ready: { count: number; total: number };
  lots: Lot[];
  // Public once the auction has resolved (RULE-053).
  lotResults: LotResult[];
};

export type ProjectorProjection = Progress & {
  audience: "projector";
  // Every city's public stats and wealth (RULE-042), not its resources.
  cities: Record<
    string,
    { stats: Record<StatId, number>; wealth: number; ready: boolean }
  >;
  features: Record<string, FeatureState>;
  // Placed buildings only.
  buildings: BuildingState[];
  // Who gave to whom, without the amounts.
  gifts: Pick<Gift, "round" | "from" | "to">[];
  // Once the game has ended: every round's public record and whether the
  // teacher shows it (REQ-071). Null before then.
  debrief: { shown: boolean; rounds: PublicRound[] } | null;
};

export type TeamProjection = Progress & {
  audience: "team";
  // Null while the seat has no team (lobby).
  cityId: string | null;
  city: CityState | null;
  wealth: number;
  // People at work, out of `city.stats.population` (RULE-063).
  workers: number;
  // LC2's "expected change": what the running buildings would add to each
  // resource and to pollution if the round resolved now, less the food people
  // eat. Sharing nature with other cities can still change the outcome.
  forecast: Amounts;
  // The city's own sealed bids, lot id -> amount (ARCH-024).
  bids: Record<string, number>;
  // The city's own buildings only, as in LC2 (RULE-032).
  buildings: BuildingState[];
  // Features with at least one tile in the view (ARCH-029).
  features: Record<string, FeatureState>;
  // The city's part of the last resolution.
  reportRound: number | null;
  runs: BuildingRun[];
  change: CityChange | null;
  // Pollution that came back from nature after `change` (RULE-085).
  spill: number;
  // Gifts the city sent or received.
  gifts: Gift[];
  // Once the game has ended: the city's part of every round (REQ-073). Null
  // before then.
  recap: CityRound[] | null;
};

export type Projection =
  TeacherProjection | ProjectorProjection | TeamProjection;

type ProjectionFor<A extends Audience> = Extract<
  Projection,
  { audience: A["kind"] }
>;

export function project<A extends Audience>(
  scenario: Scenario,
  state: GameState,
  audience: A,
): ProjectionFor<A>;
export function project(
  scenario: Scenario,
  state: GameState,
  audience: Audience,
): Projection {
  switch (audience.kind) {
    case "teacher":
      // Full state, including every sealed bid (ARCH-024).
      return { audience: "teacher", ...state };
    case "projector":
      return {
        audience: "projector",
        ...progress(state),
        cities: Object.fromEntries(
          Object.entries(state.cities).map(([id, c]) => [
            id,
            { stats: c.stats, wealth: wealthOf(c.resources), ready: c.ready },
          ]),
        ),
        features: state.features,
        buildings: state.buildings.filter((b) => b.cell),
        gifts: state.gifts.map(({ round, from, to }) => ({ round, from, to })),
        debrief:
          state.phase === "ended"
            ? { shown: state.debrief, rounds: publicHistory(state) }
            : null,
      };
    case "team":
      return {
        audience: "team",
        ...progress(state),
        ...cityView(scenario, state, audience.cityId),
      };
  }
}

function progress(state: GameState): Progress {
  const cities = Object.values(state.cities);
  return {
    scenarioId: state.scenarioId,
    round: state.round,
    phase: state.phase,
    paused: state.paused,
    endReason: state.endReason,
    phaseStartedAt: state.phaseStartedAt,
    ready: {
      count: cities.filter((c) => c.ready).length,
      total: cities.length,
    },
    lots: state.lots,
    lotResults: state.lotResults,
  };
}

function cityView(
  scenario: Scenario,
  state: GameState,
  cityId: string | null,
): Omit<TeamProjection, "audience" | keyof Progress> {
  const city = cityId === null ? undefined : own(state.cities, cityId);
  if (cityId === null || !city) {
    return {
      cityId,
      city: null,
      wealth: 0,
      workers: 0,
      forecast: {},
      bids: {},
      buildings: [],
      features: {},
      reportRound: null,
      runs: [],
      change: null,
      spill: 0,
      gifts: [],
      recap: null,
    };
  }
  const map = mapOf(scenario);
  const inView = new Set(visibleTiles(map, cityId).map((t) => t.featureId));
  return {
    cityId,
    city,
    wealth: wealthOf(city.resources),
    workers: workersUsed(scenario, state, cityId),
    forecast: forecast(scenario, state, cityId),
    bids: Object.fromEntries(
      Object.entries(state.bids).flatMap(([lot, bids]) => {
        const amount = own(bids, cityId);
        return amount === undefined ? [] : [[lot, amount]];
      }),
    ),
    buildings: state.buildings.filter((b) => b.city === cityId),
    features: Object.fromEntries(
      Object.entries(state.features).filter(([id]) => inView.has(id)),
    ),
    reportRound: state.report?.round ?? null,
    runs: state.report?.runs.filter((r) => r.city === cityId) ?? [],
    change: state.report?.cities.find((c) => c.city === cityId) ?? null,
    spill:
      state.report?.features.reduce(
        (sum, f) => sum + (own(f.spill, cityId) ?? 0),
        0,
      ) ?? 0,
    gifts: state.gifts.filter((g) => g.from === cityId || g.to === cityId),
    recap: state.phase === "ended" ? cityHistory(state, cityId, inView) : null,
  };
}

export function forecast(
  scenario: Scenario,
  state: GameState,
  cityId: string,
): Amounts {
  const city = state.cities[cityId]!;
  const change: Amounts = { pollution: 0 };
  for (const id of Object.keys(city.resources)) change[id] = 0;
  for (const b of state.buildings) {
    if (b.city !== cityId || !b.running || !b.cell) continue;
    const def = buildingDef(scenario, b.type)!;
    const draws = Object.entries(def.adjacency?.draws ?? {});
    const fed = usableFeatures(scenario, def, b.cell).some((id) =>
      draws.every(([k, n]) => (own(state.features[id]!.stocks, k) ?? 0) >= n),
    );
    if (def.adjacency?.required && !fed) continue;
    const { inputs, outputs } = production(def, fed);
    for (const [k, n] of Object.entries(inputs)) change[k]! -= n;
    for (const [k, n] of Object.entries(outputs)) {
      change[k] = (own(change, k) ?? 0) + n;
    }
  }
  if (change.food !== undefined) {
    change.food -= foodNeed(scenario, city.stats.population);
  }
  return change;
}
