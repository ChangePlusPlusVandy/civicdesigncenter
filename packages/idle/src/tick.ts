// One production step: every city works, eats, pays taxes and grows; then
// the river and woods react to everyone at once.

import {
  BUILDINGS,
  COLLAPSED,
  COMMONS,
  FOOD_PER_PERSON,
  GOODS,
  GROWTH_MIN_HAPPINESS,
  GROWTH_RATE,
  HAPPINESS_EASE,
  HISTORY_EVERY,
  HISTORY_LENGTH,
  MARKET,
  POLLUTION_DECAY,
  RECOVERED,
  RIVER_DECAY,
  RIVER_DRIFT,
  STARVE_RATE,
  STORAGE_CAP,
  TAX_PER_PERSON,
  TRADE,
  type Good,
} from "./content.ts";
import {
  buildingRates,
  closeOffer,
  happinessFactors,
  happinessTarget,
  housing,
  mapOf,
  parkCleaning,
  regionHealth,
  round3,
  type Factor,
  type OutputEffect,
  type RateModifier,
  type Rates,
} from "./economy.ts";
import type { CityId, CommonsId } from "./map.ts";
import type { BuildingKind, GoalId } from "./content.ts";
import { checkGoals } from "./goals.ts";
import { policyUpkeep, taxRate, type PolicyContribution } from "./policies.ts";
import { growLand } from "./land.ts";
import { pollutionDecay, riverCare } from "./projects.ts";
import { finishResearch } from "./research.ts";
import type {
  Building,
  BuildingStatus,
  CityState,
  CommonsState,
  GameEvent,
  IdleState,
  ReduceResult,
} from "./types.ts";

const COMMONS_IDS: CommonsId[] = ["river", "westWoods", "eastWoods"];

// What a group of same-kind buildings did in one tick: how many there are,
// how many are upgraded, and what they made. Buildings group by kind, by
// whether they ran (their status) and by whether they got their terrain bonus.
export interface BuildingGroupLedger {
  kind: BuildingKind;
  status: BuildingStatus;
  bonus: boolean;
  count: number;
  upgraded: number;
  // What fit in storage.
  made: Partial<Record<Good, number>>;
  // Into the city's air, and runoff into the river.
  pollution: number;
  riverPollution: number;
  // Passed rules and running events that changed their rates.
  modifiers: RateModifier[];
  // Every other named change to their goods, pollution and what they take
  // from nature (Rates.effects), with how many of the group it touched.
  effects: GroupEffect[];
  pollutionEffects: GroupEffect[];
  takeEffects: GroupEffect[];
}

// A named change to some of a group's buildings: "Library", +10%, on 3.
export interface GroupEffect extends OutputEffect {
  count: number;
}

// Where one city's coins, goods, pollution, happiness and people came from
// and went in one tick, recorded by the tick itself so it always matches
// what really happened.
export interface DayLedger {
  buildings: BuildingGroupLedger[];
  // Goods that reached the storage cap, so some of what was made didn't fit.
  storageFull: Good[];
  food: { people: number; wanted: number; eaten: number };
  // Taxes at the city's tax policy's rate (1 = usual), and what its
  // policies cost (negative amounts, by policy).
  taxes: {
    people: number;
    happiness: number;
    rate: number;
    coins: number;
    upkeep: PolicyContribution[];
  };
  // Goals reached this tick and what their rewards added (up to storage).
  rewards: { goals: GoalId[]; paid: Partial<Record<Good | "coins", number>> };
  // Pollution: what buildings added, what cleared by itself (fadeRate of it:
  // POLLUTION_DECAY, or more with the Transit Line), what parks cleaned.
  pollution: {
    before: number;
    buildings: number;
    fades: number;
    fadeRate: number;
    parks: number;
    after: number;
    // Share of the buildings' river runoff that reaches the river (0 once
    // the Water Treatment Plant is built).
    runoffReaches: number;
  };
  // Happiness moves a step toward the sum of its reasons.
  happiness: {
    before: number;
    target: number;
    after: number;
    factors: Factor[];
  };
  // hungry: not enough food, so people may leave. growing: room and happy
  // enough, so people move in. unhappy: so sad people leave. steady: none.
  people: {
    before: number;
    after: number;
    housing: number;
    growthBefore: number;
    growthAfter: number;
    trend: "hungry" | "growing" | "unhappy" | "steady";
  };
  // How coins and each good changed over the tick.
  net: Record<Good | "coins", number>;
}

// Every city works, eats, pays taxes and grows, in turn, drawing on the
// river and woods. The tick and the "where does it come from?" breakdown
// both use this, so the breakdown is always what the tick does.
// `commons` is a fresh copy that the cities' buildings draw from.
function stepCities(state: IdleState): {
  cities: IdleState["cities"];
  commons: Record<CommonsId, CommonsState>;
  riverRunoff: number;
  events: GameEvent[];
  ledgers: Partial<Record<CityId, DayLedger>>;
} {
  const events: GameEvent[] = [];
  const ledgers: Partial<Record<CityId, DayLedger>> = {};
  const commons = Object.fromEntries(
    COMMONS_IDS.map((id) => [
      id,
      { ...state.commons[id], stocks: { ...state.commons[id].stocks } },
    ]),
  ) as Record<CommonsId, CommonsState>;
  let riverRunoff = 0;

  // Rotate who goes first so no city always gets the last fish.
  const order = state.cityIds.map(
    (_, i) => state.cityIds[(i + state.tick) % state.cityIds.length] as CityId,
  );

  const cities: IdleState["cities"] = { ...state.cities };
  for (const id of order) {
    const city = cities[id];
    if (!city) continue;
    const worked = work(state, city, commons);
    riverRunoff += worked.riverRunoff;
    const lived = live(state, worked.city);
    const checked = checkGoals(lived.city);
    // Fields of land open as the city grows. Land holds no coins or goods,
    // so it has no line in the ledger.
    const grown = growLand(checked.city);
    cities[id] = grown.city;
    events.push(...checked.events, ...grown.events);
    const net = { coins: round3(grown.city.coins - city.coins) } as Record<
      Good | "coins",
      number
    >;
    const paid: DayLedger["rewards"]["paid"] = {};
    const reward = round3(checked.city.coins - lived.city.coins);
    if (reward) paid.coins = reward;
    for (const good of GOODS) {
      net[good] = round3(grown.city.goods[good] - city.goods[good]);
      const got = round3(checked.city.goods[good] - lived.city.goods[good]);
      if (got) paid[good] = got;
    }
    const rewards = {
      goals: checked.city.goals.filter(
        (goal) => !lived.city.goals.includes(goal),
      ),
      paid,
    };
    ledgers[id] = { ...worked.ledger, ...lived.ledger, rewards, net };
  }
  return { cities, commons, riverRunoff, events, ledgers };
}

// What the next tick will do to each city, from the same code as the tick:
// which buildings make what, what people eat, taxes, pollution, happiness
// and growth. For the "where does it come from?" breakdown.
export function forecastDay(
  state: IdleState,
): Partial<Record<CityId, DayLedger>> {
  return stepCities(state).ledgers;
}

// One production step for every city: buildings run and draw on the river and
// woods, people eat and pay taxes, happiness and population move, the commons
// regrow, and running events wear off. Returns the next state and the events
// for anything that changed, such as a collapse or a goal reached.
export function runTick(state: IdleState): ReduceResult {
  const map = mapOf(state);
  const stepped = stepCities(state);
  const { cities, commons, riverRunoff } = stepped;
  const events: GameEvent[] = [...stepped.events];

  // Pollution from riverside cities drifts into the river; then it slowly clears.
  const river = commons.river;
  const drift = map
    .citiesBordering("river")
    .reduce((sum, id) => sum + (cities[id]?.pollution ?? 0) * RIVER_DRIFT, 0);
  // The Water Treatment Plant speeds the cleaning and stops farm runoff.
  const care = riverCare(state);
  const riverDecay =
    RIVER_DECAY *
    (state.policies.includes("river-protection") ? 2 : 1) *
    care.decay;
  river.pollution = round3(
    Math.max(
      river.pollution * (1 - riverDecay) + drift + riverRunoff * care.runoff,
      0,
    ),
  );

  for (const id of COMMONS_IDS) {
    const current = commons[id];
    const neighbors = map
      .citiesBordering(id)
      .filter((cityId) => cities[cityId]);
    const avgPollution =
      neighbors.reduce(
        (sum, cityId) => sum + (cities[cityId]?.pollution ?? 0),
        0,
      ) / Math.max(neighbors.length, 1);
    const health =
      id === "river"
        ? Math.max(1 - current.pollution / 40, 0)
        : Math.max(1 - avgPollution / 60, 0) *
          (state.policies.includes("forest-reserve") ? 2 : 1);

    let collapsed = false;
    let recovered = true;
    for (const [stock, def] of Object.entries(COMMONS[id].stocks)) {
      const s = current.stocks[stock] ?? 0;
      // Logistic regrowth, plus a trickle so an emptied stock can come back.
      const regrown =
        s + def.regrowth * s * (1 - s / def.cap) * health + def.cap * 0.002;
      const next = round3(Math.min(Math.max(regrown, 0), def.cap));
      current.stocks[stock] = next;
      if (next < def.cap * COLLAPSED) collapsed = true;
      if (next < def.cap * RECOVERED) recovered = false;
    }
    if (!current.collapsed && collapsed) {
      current.collapsed = true;
      events.push({ type: "commons.collapsed", payload: { commons: id } });
    } else if (current.collapsed && recovered) {
      current.collapsed = false;
      events.push({ type: "commons.recovered", payload: { commons: id } });
    }
  }

  const market = { ...state.market };
  for (const good of GOODS) {
    market[good] = round3(
      market[good] + (MARKET.target - market[good]) * MARKET.restock,
    );
  }

  const tick = state.tick + 1;
  let regionHistory = state.regionHistory;
  if (tick % HISTORY_EVERY === 0) {
    for (const id of state.cityIds) {
      const city = cities[id];
      if (!city) continue;
      cities[id] = {
        ...city,
        history: [
          ...city.history,
          {
            tick,
            population: city.population,
            happiness: Math.round(city.happiness),
            pollution: Math.round(city.pollution * 10) / 10,
          },
        ].slice(-HISTORY_LENGTH),
      };
    }
    regionHistory = [
      ...regionHistory,
      { tick, health: regionHealth({ ...state, commons }) },
    ].slice(-HISTORY_LENGTH);
  }
  // An offer lasts the same real time at any speed.
  let offers = state.offers;
  const offerLife = TRADE.expiresAfterTicks * (state.speed ?? 1);
  for (const offer of state.offers) {
    if (offer.status !== "open" || tick - offer.createdTick < offerLife)
      continue;
    events.push({
      type: "trade.expired",
      city: offer.from,
      payload: { offerId: offer.id },
    });
    offers = closeOffer(offers, offer.id, "expired");
  }

  // Studies whose time is up are learned.
  const learned = finishResearch(state, tick);
  events.push(...learned.events);

  return {
    ok: true,
    state: {
      ...state,
      tick,
      cities,
      commons,
      market,
      offers,
      regionHistory,
      research: learned.research,
      events: state.events.filter((event) => event.untilTick > tick),
    },
    events,
  };
}

// Runs each workplace in build order until the city runs out of workers.
// Mutates only `commons` (a fresh copy made by stepCities).
function work(
  state: IdleState,
  city: CityState,
  commons: Record<CommonsId, CommonsState>,
): {
  city: CityState;
  riverRunoff: number;
  ledger: Pick<DayLedger, "buildings" | "storageFull" | "pollution">;
} {
  let workersLeft = city.population;
  let pollution = 0;
  let riverRunoff = 0;
  const goods = { ...city.goods };
  const groups = new Map<string, BuildingGroupLedger>();
  const storageFull = new Set<Good>();

  // Adds a building's output to the city's goods (up to storage) and
  // returns what actually fit, for the popups.
  const produce = (output: Partial<Record<Good, number>>) => {
    const made: Partial<Record<Good, number>> = {};
    for (const [good, amount] of Object.entries(output) as [Good, number][]) {
      const before = goods[good];
      goods[good] = round3(Math.min(before + amount, STORAGE_CAP));
      made[good] = round3(goods[good] - before);
      if (made[good] < round3(amount)) storageFull.add(good);
    }
    return made;
  };

  // Adds one building's day to its group in the ledger.
  const record = (
    building: Building,
    bonus: boolean,
    rates?: { pollution: number; riverPollution: number },
    named?: Pick<
      Rates,
      "modifiers" | "effects" | "pollutionEffects" | "takeEffects"
    >,
  ) => {
    const key = `${building.kind}|${building.status}|${bonus}`;
    const group: BuildingGroupLedger = groups.get(key) ?? {
      kind: building.kind,
      status: building.status,
      bonus,
      count: 0,
      upgraded: 0,
      made: {},
      pollution: 0,
      riverPollution: 0,
      modifiers: [],
      effects: [],
      pollutionEffects: [],
      takeEffects: [],
    };
    group.count += 1;
    for (const modifier of named?.modifiers ?? [])
      if (!group.modifiers.includes(modifier)) group.modifiers.push(modifier);
    tally(group.effects, named?.effects);
    tally(group.pollutionEffects, named?.pollutionEffects);
    tally(group.takeEffects, named?.takeEffects);
    if (building.level > 1) group.upgraded += 1;
    for (const [good, amount] of Object.entries(building.lastOutput) as [
      Good,
      number,
    ][]) {
      group.made[good] = round3((group.made[good] ?? 0) + amount);
    }
    group.pollution = round3(group.pollution + (rates?.pollution ?? 0));
    group.riverPollution = round3(
      group.riverPollution + (rates?.riverPollution ?? 0),
    );
    groups.set(key, group);
    return building;
  };

  const buildings = city.buildings.map((building): Building => {
    const def = BUILDINGS[building.kind];
    // Homes, parks and the hall need no workers; the hall's garden still grows.
    if (!def.workers) {
      const rates = def.output ? buildingRates(state, building) : undefined;
      const lastOutput = rates ? produce(rates.output) : {};
      return record(
        { ...building, status: "ok", lastOutput },
        rates?.bonusActive ?? false,
        undefined,
        rates,
      );
    }
    if (!building.running)
      return record({ ...building, status: "stopped", lastOutput: {} }, false);
    if (workersLeft < def.workers)
      return record(
        { ...building, status: "no-workers", lastOutput: {} },
        false,
      );

    const rates = buildingRates(state, building);
    if (rates.takes) {
      const source = commons[rates.takes.commons];
      const have = source.stocks[rates.takes.stock] ?? 0;
      if (source.collapsed || have < rates.takes.amount) {
        return record(
          { ...building, status: "commons-empty", lastOutput: {} },
          false,
        );
      }
      source.stocks[rates.takes.stock] = round3(have - rates.takes.amount);
    }

    workersLeft -= def.workers;
    pollution += rates.pollution;
    riverRunoff += rates.riverPollution;
    return record(
      { ...building, status: "ok", lastOutput: produce(rates.output) },
      rates.bonusActive,
      rates,
      rates,
    );
  });

  // The Transit Line makes pollution clear faster (projects.ts).
  const decay = pollutionDecay(state, POLLUTION_DECAY);
  const fades = city.pollution * decay;
  const parks = parkCleaning(city);
  const cleaned = Math.max(city.pollution * (1 - decay) + pollution - parks, 0);
  const after = round3(cleaned);
  return {
    city: { ...city, goods, buildings, pollution: after },
    riverRunoff,
    ledger: {
      buildings: [...groups.values()],
      storageFull: GOODS.filter((good) => storageFull.has(good)),
      pollution: {
        before: city.pollution,
        buildings: round3(pollution),
        fades: round3(fades),
        fadeRate: decay,
        // Parks can't clean more than there is.
        parks: round3(
          Math.min(parks, Math.max(city.pollution - fades + pollution, 0)),
        ),
        after,
        runoffReaches: riverCare(state).runoff,
      },
    },
  };
}

// Adds each named effect to a group's list, counting the buildings it
// touched. The same source and percent count as one line.
function tally(into: GroupEffect[], effects: readonly OutputEffect[] = []) {
  for (const effect of effects) {
    const line = into.find(
      (e) => e.source === effect.source && e.percent === effect.percent,
    );
    if (line) line.count += 1;
    else into.push({ ...effect, count: 1 });
  }
}

// People eat, pay taxes, move in or out, and their mood shifts.
function live(
  state: IdleState,
  city: CityState,
): {
  city: CityState;
  ledger: Pick<DayLedger, "food" | "taxes" | "happiness" | "people">;
} {
  const goods = { ...city.goods };
  const appetite = city.population * FOOD_PER_PERSON;
  const starving = goods.food < appetite;
  goods.food = round3(Math.max(goods.food - appetite, 0));

  // Taxes, scaled by the city's tax policy, less what its policies cost.
  const rate = taxRate(city);
  const upkeep = policyUpkeep(state, city);
  const taxes =
    city.population * (city.happiness / 100) * TAX_PER_PERSON * rate;
  const coins = round3(
    Math.max(
      city.coins + taxes + upkeep.reduce((sum, p) => sum + p.amount, 0),
      0,
    ),
  );

  let growth = city.growth;
  let trend: DayLedger["people"]["trend"] = "steady";
  const homes = housing(city);
  if (starving) {
    growth -= STARVE_RATE;
    trend = "hungry";
  } else if (
    city.population < homes &&
    city.happiness >= GROWTH_MIN_HAPPINESS
  ) {
    growth += GROWTH_RATE;
    trend = "growing";
  } else if (city.happiness < 20) {
    growth -= GROWTH_RATE;
    trend = "unhappy";
  }
  let population = city.population;
  if (growth >= 1) {
    population += 1;
    growth = 0;
  } else if (growth <= -1) {
    population = Math.max(population - 1, 1);
    growth = 0;
  }

  const fed = { ...city, goods, coins, population, growth: round3(growth) };
  const factors = happinessFactors(state, fed);
  const target = happinessTarget(factors);
  const happiness = round3(
    city.happiness + (target - city.happiness) * HAPPINESS_EASE,
  );
  return {
    city: { ...fed, happiness },
    ledger: {
      food: {
        people: city.population,
        wanted: round3(appetite),
        eaten: round3(city.goods.food - goods.food),
      },
      taxes: {
        people: city.population,
        happiness: city.happiness,
        rate,
        coins: round3(taxes),
        upkeep: upkeep.map((p) => ({ ...p, amount: round3(p.amount) })),
      },
      happiness: { before: city.happiness, target, after: happiness, factors },
      people: {
        before: city.population,
        after: population,
        housing: homes,
        growthBefore: city.growth,
        growthAfter: fed.growth,
        trend,
      },
    },
  };
}
