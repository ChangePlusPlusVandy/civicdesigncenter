// The resolve phase (GAME-RULES §9): production, city stats, regrowth and the
// round snapshot, in that order. Works on a private copy of the state by
// folding each event in as it is decided, so later steps see earlier ones and
// the log alone reproduces the result.

import type { BuildingDef, FeatureDef, Scenario } from "@cs/shared";
import { applyEvent } from "./apply.ts";
import { own } from "./result.ts";
import { buildingDef, mapOf, usableFeatures } from "./build.ts";
import { neighbours } from "./map.ts";
import { isStat } from "./teacher.ts";
import type {
  Amounts,
  BuildingState,
  CityState,
  CitySummary,
  GameEvent,
  GameState,
} from "./types.ts";

export function resolveRound(
  scenario: Scenario,
  start: GameState,
): GameEvent[] {
  const events: GameEvent[] = [];
  let state = start;
  const emit = (event: GameEvent) => {
    events.push(event);
    state = applyEvent(state, event);
  };

  const employed: Amounts = {};
  // Cities whose pollution production changed (RULE-083).
  const polluted = new Set<string>();
  for (const building of start.buildings) {
    if (!building.running || !building.cell) continue;
    const event = runBuilding(scenario, state, building, employed);
    if (event.payload.outputs.pollution) polluted.add(building.city);
    emit(event);
  }

  for (const id of Object.keys(start.cities)) {
    emit(cityStats(scenario, state, id, polluted.has(id)));
  }

  // RULE-088: every factor comes from the state before any feature regrows.
  const before = state;
  for (const feature of scenario.features) {
    if (Object.keys(feature.stocks).length > 0) {
      emit(regrow(scenario, before, state, feature));
    }
  }

  events.push(snapshot(state));
  return events;
}

// RULE-070.
function runBuilding(
  scenario: Scenario,
  state: GameState,
  building: BuildingState,
  employed: Amounts,
): Extract<GameEvent, { type: "production.building_ran" }> {
  const def = buildingDef(scenario, building.type)!;
  const city = state.cities[building.city]!;
  const base = {
    team: building.city,
    building: building.id,
    buildingType: building.type,
  };
  const skip = (
    skipReason: "no_workers" | "upkeep" | "feature_depleted",
    feature: string | null = null,
  ) => {
    const stocks = feature ? { ...state.features[feature]!.stocks } : {};
    return {
      type: "production.building_ran" as const,
      payload: {
        ...base,
        inputs: {},
        outputs: {},
        feature,
        natureBefore: stocks,
        natureAfter: { ...stocks },
        skipReason,
      },
    };
  };

  const workers = (own(employed, building.city) ?? 0) + def.workers;
  if (workers > city.stats.population) return skip("no_workers");
  if (!covers(city.resources, def.upkeep)) return skip("upkeep");

  const near = usableFeatures(scenario, def, building.cell!);
  const draws = def.adjacency?.draws ?? {};
  const feature =
    near.find((id) => covers(state.features[id]!.stocks, draws)) ?? null;
  if (def.adjacency?.required && feature === null) {
    return skip("feature_depleted", near[0] ?? null);
  }

  employed[building.city] = workers;
  const { inputs, outputs } = production(def, feature !== null);
  // A negative output takes at most what the city has left after upkeep, so
  // nothing goes below 0 (RULE-040, RULE-041, RULE-081). The event records
  // what was applied, so replay matches.
  for (const [id, n] of Object.entries(outputs)) {
    if (n >= 0) continue;
    const have = Math.max(0, amountOf(city, id) - (inputs[id] ?? 0));
    outputs[id] = Math.max(n, 0 - have);
  }
  const natureBefore = feature ? { ...state.features[feature]!.stocks } : {};
  const natureAfter = { ...natureBefore };
  if (feature) {
    addInto(natureAfter, draws, -1);
    addInto(natureAfter, def.adjacency!.affects, 1);
    for (const k of Object.keys(natureAfter)) {
      natureAfter[k] = Math.max(0, natureAfter[k]!);
    }
  }
  return {
    type: "production.building_ran",
    payload: { ...base, inputs, outputs, feature, natureBefore, natureAfter },
  };
}

// What a building pays and makes in a round, with or without its bonus.
export function production(
  def: BuildingDef,
  bonus: boolean,
): { inputs: Amounts; outputs: Amounts } {
  const outputs: Amounts = { ...def.output };
  if (bonus) addInto(outputs, def.adjacency?.bonusOutput ?? {}, 1);
  return { inputs: { ...def.upkeep }, outputs };
}

// RULE-080 – RULE-084, in LC2's order: pollution, food, happiness, population.
function cityStats(
  scenario: Scenario,
  state: GameState,
  id: string,
  pollutionChanged: boolean,
): GameEvent {
  const rules = scenario.stats;
  const city = state.cities[id]!;
  const before = summary(city);
  const after = summary(city);
  const people = before.population;

  if (!pollutionChanged) {
    after.pollution = Math.max(0, after.pollution - rules.pollutionDecay);
  }
  const { above, from, divisor } = rules.crowding;
  if (people > above) {
    after.pollution += Math.max(0, Math.floor((people - from) / divisor));
  }

  // Food is an ordinary scenario resource; a scenario without one has no
  // food upkeep.
  if (after.resources.food !== undefined) {
    after.resources.food = Math.max(
      0,
      after.resources.food - foodNeed(scenario, people),
    );
  }

  const wealth = wealthOf(after.resources);
  const load = after.pollution * people;
  const happinessFactor =
    load === 0 ? null : ((after.resources.food ?? 0) / people + wealth) / load;
  if (happinessFactor === null || happinessFactor > rules.happiness.riseAbove) {
    after.happiness += 1;
  } else if (happinessFactor < rules.happiness.fallBelow) {
    after.happiness = Math.max(0, after.happiness - 1);
  }

  const populationFactor = people === 0 ? null : after.happiness / people;
  if (
    populationFactor === null
      ? after.happiness > 0
      : populationFactor > rules.population.riseAbove
  ) {
    after.population += 1;
  } else if (
    populationFactor !== null &&
    populationFactor < rules.population.fallBelow
  ) {
    after.population = Math.max(0, people - 1);
  }

  return {
    type: "round.city_stats",
    payload: {
      team: id,
      before,
      after,
      happinessFactor,
      populationFactor,
      stopped: overstaffed(scenario, state, id, after.population),
    },
  };
}

// RULE-063: when people leave, the most recently acquired running buildings
// stop first, newest to oldest, until the rest fit. Buildings are kept in the
// order they were acquired. One with no workers always fits.
export function overstaffed(
  scenario: Scenario,
  state: GameState,
  city: string,
  population: number,
): string[] {
  const running = state.buildings
    .filter((b) => b.city === city && b.running)
    .map((b) => ({
      id: b.id,
      workers: buildingDef(scenario, b.type)!.workers,
    }));
  let used = running.reduce((sum, b) => sum + b.workers, 0);
  const stopped: string[] = [];
  for (const b of running.reverse()) {
    if (used <= population) break;
    if (b.workers === 0) continue;
    stopped.push(b.id);
    used -= b.workers;
  }
  return stopped;
}

export function foodNeed(scenario: Scenario, population: number): number {
  return Math.floor(population / scenario.stats.peoplePerFood);
}

// RULE-042: everything a city holds except food.
export function wealthOf(resources: Amounts): number {
  return Object.entries(resources).reduce(
    (sum, [id, n]) => (id === "food" ? sum : sum + n),
    0,
  );
}

// RULE-087 – RULE-089. `before` fixes the factors; `state` holds the stocks.
function regrow(
  scenario: Scenario,
  before: GameState,
  state: GameState,
  feature: FeatureDef,
): GameEvent {
  const { spread } = scenario.stats;
  const cities = adjacentCities(scenario, feature.id).filter((id) =>
    Object.hasOwn(before.cities, id),
  );
  const cityPollution = cities.reduce(
    (sum, id) => sum + before.cities[id]!.stats.pollution,
    0,
  );
  const old = before.features[feature.id]!.stocks;
  const factors = regrowthFactors(feature, old, cityPollution);

  const stocks = { ...state.features[feature.id]!.stocks };
  const holdsPollution = Object.hasOwn(stocks, "pollution");
  if (holdsPollution) {
    stocks.pollution! += Math.floor(cityPollution / spread.toFeatureDivisor);
  }
  for (const [id, factor] of Object.entries(factors)) {
    // The nudge keeps 30 × 1.1 from landing on 32.99….
    stocks[id] = Math.max(
      0,
      Math.floor((own(stocks, id) ?? 0) * factor + 1e-9),
    );
  }

  const spill: Record<string, number> = {};
  if (holdsPollution && stocks.pollution! > spread.toCityAbove) {
    const amount = Math.floor(stocks.pollution! / spread.toCityDivisor);
    if (amount > 0) for (const id of cities) spill[id] = amount;
  }
  return {
    type: "round.feature_regrown",
    payload: {
      feature: feature.id,
      before: { ...state.features[feature.id]!.stocks },
      after: stocks,
      factors,
      spill,
    },
  };
}

export function regrowthFactors(
  feature: FeatureDef,
  stocks: Amounts,
  cityPollution: number,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(feature.regrowth).map(([id, rule]) => {
      let factor = rule.base;
      for (const p of rule.penalties) {
        switch (p.kind) {
          case "stock":
            factor -= p.perUnit * (own(stocks, p.stock) ?? 0);
            break;
          case "city-pollution":
            if (cityPollution > p.above) {
              factor -= Math.floor(cityPollution / p.divisor) * p.step;
            }
            break;
          case "low-stock":
            if ((own(stocks, p.stock) ?? 0) < p.below) factor = rule.min;
            break;
        }
      }
      return [id, Math.round(Math.max(rule.min, factor) * 1e6) / 1e6];
    }),
  );
}

// Cities whose plot touches the feature, in scenario order.
export function adjacentCities(scenario: Scenario, feature: string): string[] {
  const map = mapOf(scenario);
  const touching = new Set<string>();
  for (const tile of map.tiles) {
    if (tile.featureId !== feature) continue;
    for (const n of neighbours(map, tile.x, tile.y)) {
      if (n.plotOf !== null) touching.add(n.plotOf);
    }
  }
  return scenario.cities.map((c) => c.id).filter((id) => touching.has(id));
}

// EVT-007.
function snapshot(state: GameState): GameEvent {
  return {
    type: "round.snapshot",
    payload: {
      teams: Object.entries(state.cities).map(([team, c]) => ({
        team,
        ...summary(c),
      })),
      features: Object.entries(state.features).map(([feature, f]) => ({
        feature,
        stocks: { ...f.stocks },
      })),
      ownedFactories: state.buildings.map((b) => ({ ...b })),
      publicFactories: state.lots.map((l) => ({ ...l })),
    },
  };
}

// A resource or a stat; the two never share an id (scenario.ts).
function amountOf(city: CityState, key: string): number {
  return isStat(key) ? city.stats[key] : (city.resources[key] ?? 0);
}

function summary(city: CityState): CitySummary {
  return { resources: { ...city.resources }, ...city.stats };
}

function covers(have: Amounts, need: Amounts): boolean {
  return Object.entries(need).every(([id, n]) => (own(have, id) ?? 0) >= n);
}

function addInto(target: Amounts, amounts: Amounts, sign: 1 | -1): void {
  for (const [id, n] of Object.entries(amounts)) {
    target[id] = (own(target, id) ?? 0) + sign * n;
  }
}
