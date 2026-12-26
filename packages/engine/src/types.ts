import type { ActionIntent, StatId } from "@cs/shared";
import type { RngState } from "./rng.ts";

// Who sent an action. The server derives it from the auth token; clients never
// send it. `cityId` is the scenario city the player's team plays.
export type Actor =
  | { kind: "player"; participantId: string; cityId: string }
  | { kind: "teacher"; teacherId: string };

// An intent the server has validated, plus who sent it and when (ms since the
// epoch, from the server clock). The engine reads time only from here.
export type Action = ActionIntent & { actor: Actor; at: number };

export type Amounts = Record<string, number>;
export type Cell = { x: number; y: number };

export type CityState = {
  resources: Amounts;
  stats: Record<StatId, number>;
  // RULE-052. Cleared whenever the phase changes.
  ready: boolean;
};

export type FeatureState = {
  stocks: Amounts;
};

// A building a city owns. In storage while `cell` is null.
export type BuildingState = {
  id: string;
  type: string;
  city: string;
  cell: Cell | null;
  running: boolean;
};

// A building up for auction, priced in one resource (RULE-050).
export type Lot = { id: string; buildingType: string; resource: string };

export type LotResult = Lot &
  (
    | { result: "won"; city: string; amount: number }
    | { result: "tie"; tiedCities: string[]; cost: number }
    | { result: "no_bids" }
  );

export type SkipReason = "no_workers" | "upkeep" | "feature_depleted";

// What one running building did in the last resolution (RULE-070).
export type BuildingRun = {
  city: string;
  building: string;
  buildingType: string;
  inputs: Amounts;
  outputs: Amounts;
  // The feature it drew from or changed, with the stocks around the run.
  feature: string | null;
  natureBefore: Amounts;
  natureAfter: Amounts;
  skipReason?: SkipReason;
};

export type CitySummary = {
  resources: Amounts;
  population: number;
  happiness: number;
  pollution: number;
};

// RULE-086. A factor is null when its denominator is 0.
export type CityChange = {
  city: string;
  before: CitySummary;
  after: CitySummary;
  happinessFactor: number | null;
  populationFactor: number | null;
  // Buildings stopped because the population fell (RULE-063).
  stopped: string[];
};

export type FeatureChange = {
  feature: string;
  before: Amounts;
  after: Amounts;
  factors: Record<string, number>;
  // Pollution passed on to adjacent cities (RULE-085).
  spill: Record<string, number>;
};

export type ResolveReport = {
  round: number;
  runs: BuildingRun[];
  cities: CityChange[];
  features: FeatureChange[];
};

export type Gift = {
  round: number;
  from: string;
  to: string;
  resource: string;
  amount: number;
};

// What the running buildings of one type in one city did to one feature in a
// round: how many ran beside it and how its stocks changed (negative: taken).
export type NatureUse = {
  city: string;
  buildingType: string;
  feature: string;
  count: number;
  change: Amounts;
};

// One resolved round as it ended, after regrowth (RULE-079).
export type RoundRecord = {
  round: number;
  // Every feature's stocks.
  features: Record<string, Amounts>;
  cities: Record<
    string,
    {
      resources: Amounts;
      stats: Record<StatId, number>;
      wealth: number;
      // Buildings on the city's plot.
      placed: number;
      // Running buildings that ran, and that were skipped (RULE-070).
      ran: number;
      skipped: number;
      // Building types the city won in the round's auction.
      won: string[];
    }
  >;
  uses: NatureUse[];
};

export type Phase = "lobby" | "auction" | "build" | "resolve" | "ended";

// Why a game ended: the teacher ended it, or nothing is left to harvest.
export type EndReason = "teacher" | "resources_exhausted";

// Everything that changes during a game. Static data (building types, the
// map) stays in the Scenario. Plain JSON only: it is stored as a snapshot.
export type GameState = {
  scenarioId: string;
  round: number;
  phase: Phase;
  // A paused game keeps its phase; only the teacher can resume or end it.
  paused: boolean;
  endReason: EndReason | null;
  // When the current phase began (ms since the epoch, from an action's `at`).
  // Null in the lobby.
  phaseStartedAt: number | null;
  seed: number;
  rng: RngState;
  cities: Record<string, CityState>;
  features: Record<string, FeatureState>;
  // Every owned building, in the order it was acquired; they run in this order.
  buildings: BuildingState[];
  // Numbers the next lot or granted building.
  nextBuilding: number;
  lots: Lot[];
  // Lot id -> city id -> amount. SEALED (RULE-053): only the bidding city and
  // the teacher may see an entry.
  bids: Record<string, Record<string, number>>;
  // The last auction's results, until the next auction opens.
  lotResults: LotResult[];
  // The last resolution, until the next build phase opens.
  report: ResolveReport | null;
  gifts: Gift[];
  // Every resolved round, oldest first (RULE-079).
  history: RoundRecord[];
  // Whether the projector shows the class debrief in place of the closing
  // card (RULE-137).
  debrief: boolean;
};

export type CityStart = Pick<CityState, "resources" | "stats">;

// Event types and payload keys follow docs/EVENTS.md. Where the catalog says
// "team", the value here is a scenario city id; the server maps it to a team
// row through `teams.city_key`.
//
// The log is the source of truth: applyEvent(state, event) is the only thing
// that changes a GameState, so a game can be rebuilt from its seed and events.
// An event that consumes randomness must carry the RNG state after it.
type EventPayloads = {
  "game.started": { scenario: string; seed: number; at: number };
  "phase.advanced": { from: Phase; to: Phase; round: number; at: number };
  "round.ended": { round: number };
  "game.paused": { at: number };
  "game.resumed": { at: number };
  "game.ended": { reason: EndReason; at: number };
  "trade.gift_sent": {
    fromTeam: string;
    toTeam: string;
    resource: string;
    amount: number;
    // What each side held of `resource` before the gift.
    fromBefore: number;
    toBefore: number;
  };
  "auction.lot_added": {
    lot: string;
    buildingType: string;
    resource: string;
    rng: RngState;
  };
  // 0 stands for "no bid".
  "auction.bid_changed": {
    team: string;
    lot: string;
    resource: string;
    before: number;
    after: number;
    delta: number;
    requested: number;
  };
  "auction.ready_set": { team: string; ready: boolean; before: boolean };
  "auction.lot_won": {
    lot: string;
    team: string;
    buildingType: string;
    resource: string;
    amount: number;
    resourcesBefore: Amounts;
    resourcesAfter: Amounts;
  };
  "auction.lot_unsold": {
    lot: string;
    buildingType: string;
    resource: string;
    tiedTeams: string[];
    cost: number;
    reason: "tie" | "no_bids";
  };
  "building.placed": {
    team: string;
    building: string;
    cell: Cell;
    adjacency: { building: string; cell: Cell }[];
    features: string[];
  };
  "building.removed": { team: string; building: string; cell: Cell | null };
  "building.toggled": {
    team: string;
    building: string;
    before: boolean;
    after: boolean;
    applied: boolean;
  };
  "production.building_ran": {
    team: string;
    building: string;
    buildingType: string;
    inputs: Amounts;
    outputs: Amounts;
    feature: string | null;
    natureBefore: Amounts;
    natureAfter: Amounts;
    skipReason?: SkipReason;
  };
  "round.city_stats": {
    team: string;
    before: CitySummary;
    after: CitySummary;
    happinessFactor: number | null;
    populationFactor: number | null;
    stopped: string[];
  };
  "round.feature_regrown": FeatureChange;
  "round.snapshot": {
    teams: Record<string, unknown>[];
    features: Record<string, unknown>[];
    ownedFactories: Record<string, unknown>[];
    publicFactories: Record<string, unknown>[];
  };
  "teacher.lot_removed": { lot: string };
  "teacher.building_granted": {
    team: string;
    building: string;
    buildingType: string;
    cell: Cell | null;
  };
  "teacher.city_adjusted": {
    team: string;
    key: string;
    before: number;
    after: number;
  };
  "teacher.feature_adjusted": {
    feature: string;
    stock: string;
    before: number;
    after: number;
  };
  "teacher.cities_reset": { start: CityStart };
  "teacher.features_reset": { features: Record<string, Amounts> };
  "teacher.buildings_cleared": { count: number };
  "teacher.debrief_shown": { before: boolean; after: boolean };
};

export type GameEvent = {
  [T in keyof EventPayloads]: { type: T; payload: EventPayloads[T] };
}[keyof EventPayloads];

export type RuleErrorCode =
  | "UNKNOWN_ACTION"
  | "WRONG_SCENARIO"
  | "WRONG_PHASE"
  | "GAME_PAUSED"
  | "NOT_PAUSED"
  | "GAME_ENDED"
  | "FORBIDDEN"
  | "INVALID_TARGET"
  | "UNKNOWN_CITY"
  | "UNKNOWN_RESOURCE"
  | "UNKNOWN_LOT"
  | "UNKNOWN_BUILDING"
  | "UNKNOWN_FEATURE"
  | "INVALID_AMOUNT"
  | "NOT_ENOUGH_RESOURCES"
  | "NOT_YOUR_BUILDING"
  | "ALREADY_PLACED"
  | "NOT_PLACED"
  | "INVALID_CELL"
  | "CELL_OCCUPIED"
  | "NEEDS_FEATURE"
  | "NOT_ENOUGH_WORKERS";

export type RuleError = { code: RuleErrorCode; message: string };

// What an action decides: events to apply, or a rejection.
export type Decision =
  { ok: true; events: GameEvent[] } | { ok: false; error: RuleError };

export type ReduceResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: RuleError };
