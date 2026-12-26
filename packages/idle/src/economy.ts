// Pure calculations shared by the rules, the projections and the UI.

import {
  BUILDINGS,
  COMMONS,
  COST_GROWTH,
  GOODS,
  JOBLESS_LIMIT,
  JOBLESS_PENALTY,
  LEVEL_HAPPINESS,
  LEVEL_HOUSING,
  LEVEL_OUTPUT,
  LEVEL_POLLUTION,
  MARKET,
  MAX_LEVEL,
  SOFT_CAP,
  STORAGE_CAP,
  TRADE,
  UPGRADE_COPPER,
  UPGRADE_COST_FACTOR,
  type BuildableKind,
  type BuildingKind,
  type Bundle,
  type Good,
} from "./content.ts";
import { landProblem } from "./land.ts";
import { getMap, type CommonsId, type GameMap } from "./map.ts";
import { buildingPolicyFactors, policyHappiness } from "./policies.ts";
import { buildingAdjacency, zoningHappiness } from "./zoning.ts";
import {
  extraHappiness,
  outputModifiers,
  pollutionModifiers,
  sumModifiers,
  takeModifiers,
} from "./modifiers.ts";
import type {
  Building,
  CityState,
  IdleState,
  RuleError,
  TradeOffer,
} from "./types.ts";

// Rounds to 3 decimals so fractional production adds up the same everywhere.
export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function level(table: number[], lvl: number): number {
  return table[Math.min(Math.max(lvl, 1), MAX_LEVEL) - 1] ?? 1;
}

// What it costs to bring a building to the given level, copper included.
export function upgradeCost(kind: BuildableKind, toLevel: number): Bundle {
  const factor = UPGRADE_COST_FACTOR[toLevel - 1] ?? 0;
  const cost: Bundle = {};
  for (const [key, amount] of Object.entries(BUILDINGS[kind].cost)) {
    cost[key as keyof Bundle] = Math.ceil((amount ?? 0) * factor);
  }
  cost.copper = (cost.copper ?? 0) + (UPGRADE_COPPER[toLevel - 1] ?? 0);
  return cost;
}

// How many buildings of this kind the city has now.
export function copiesOf(
  city: Pick<CityState, "buildings">,
  kind: BuildingKind,
): number {
  return city.buildings.filter((building) => building.kind === kind).length;
}

// What the city's next building of this kind costs: the list price times
// COST_GROWTH for every one of that kind it already has, each amount rounded
// up (rising cost).
export function buildCost(
  city: Pick<CityState, "buildings">,
  kind: BuildableKind,
): Bundle {
  const scale = COST_GROWTH ** copiesOf(city, kind);
  const cost: Bundle = {};
  for (const [key, amount] of Object.entries(BUILDINGS[kind].cost)) {
    // round3 first so 10 × 1.15 isn't rounded up past 11.5 by float error.
    if (amount) cost[key as keyof Bundle] = Math.ceil(round3(amount * scale));
  }
  return cost;
}

// One named reason a building makes more or less than usual, in percent, so
// the game can show it ("Less output: you have many farms", −15%).
export interface OutputEffect {
  source: string;
  percent: number;
}

// The share of its usual goods the city's nth working building of one kind
// makes (diminishing returns): 1 up to the first SOFT_CAP step.
export function softCapFactor(copyNumber: number): number {
  let factor = 1;
  for (const step of SOFT_CAP)
    if (copyNumber >= step.from) factor = step.factor;
  return factor;
}

// Which working building of its kind this is in the city, counting in build
// order and only buildings that are switched on (1 = the first). A stopped
// building counts as if it were switched on, for its own preview.
export function workingCopyNumber(
  city: Pick<CityState, "buildings">,
  building: Pick<Building, "id" | "kind">,
): number {
  let number = 1;
  for (const other of city.buildings) {
    if (other.id === building.id) break;
    if (other.kind === building.kind && other.running) number += 1;
  }
  return number;
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

// The diminishing-returns effect on a building that makes goods, or null when
// it makes its full share.
export function softCapEffect(
  city: Pick<CityState, "buildings">,
  building: Pick<Building, "id" | "kind">,
): OutputEffect | null {
  const def = BUILDINGS[building.kind];
  if (!def.workers || !def.output) return null;
  const number = workingCopyNumber(city, building);
  const factor = softCapFactor(number);
  if (factor >= 1) return null;
  return {
    source: `Less output: you have many ${def.plural} (this is your ${ordinal(number)})`,
    percent: Math.round((factor - 1) * 100),
  };
}

// The buildings "Upgrade all" would raise one level, and what it costs in
// total. Lowest level first, then build order; each is included only if the
// city can still pay for it after the ones before it.
export function upgradeAllPlan(
  city: Pick<CityState, "coins" | "goods" | "buildings">,
  kind: BuildableKind,
): { buildings: Building[]; cost: Bundle } {
  const candidates = city.buildings
    .map((building, index) => ({ building, index }))
    .filter(
      ({ building }) => building.kind === kind && building.level < MAX_LEVEL,
    )
    .sort((a, b) => a.building.level - b.building.level || a.index - b.index);
  let left: Pick<CityState, "coins" | "goods"> = {
    coins: city.coins,
    goods: { ...city.goods },
  };
  const chosen: Building[] = [];
  const total: Bundle = {};
  for (const { building } of candidates) {
    const cost = upgradeCost(kind, building.level + 1);
    if (!canAfford(left, cost)) continue;
    chosen.push(building);
    const goods = { ...left.goods };
    let coins = left.coins;
    for (const [key, amount] of Object.entries(cost)) {
      if (!amount) continue;
      total[key as keyof Bundle] = (total[key as keyof Bundle] ?? 0) + amount;
      if (key === "coins") coins = round3(coins - amount);
      else goods[key as Good] = round3(goods[key as Good] - amount);
    }
    left = { coins, goods };
  }
  return { buildings: chosen, cost: total };
}

// True if the city has at least everything in the cost.
export function canAfford(
  city: Pick<CityState, "coins" | "goods">,
  cost: Bundle,
): boolean {
  return Object.entries(cost).every(([key, amount]) =>
    key === "coins"
      ? city.coins >= (amount ?? 0)
      : city.goods[key as Good] >= (amount ?? 0),
  );
}

// The coins and goods the city is short of, joined for a message, such as "wood
// and clay".
export function missing(
  city: Pick<CityState, "coins" | "goods">,
  cost: Bundle,
): string {
  return Object.entries(cost)
    .filter(([key, amount]) =>
      key === "coins"
        ? city.coins < (amount ?? 0)
        : city.goods[key as Good] < (amount ?? 0),
    )
    .map(([key]) => key)
    .join(" and ");
}

// Returns a new city with `bundle` added (sign = 1) or removed (sign = -1).
// Goods never go over the storage cap.
export function applyBundle(
  city: CityState,
  bundle: Bundle,
  sign: 1 | -1,
): CityState {
  const goods = { ...city.goods };
  let coins = city.coins;
  for (const [key, amount] of Object.entries(bundle)) {
    if (!amount) continue;
    if (key === "coins") {
      coins = round3(coins + sign * amount);
    } else {
      const good = key as Good;
      goods[good] = round3(Math.min(goods[good] + sign * amount, STORAGE_CAP));
    }
  }
  return { ...city, coins, goods };
}

// Adds a reward to the city and returns what was really added: goods stop
// at the storage cap, so part or all of a reward may not fit. Amounts that
// added nothing are left out of `paid`.
export function payBundle(
  city: CityState,
  bundle: Bundle,
): { city: CityState; paid: Bundle } {
  const after = applyBundle(city, bundle, 1);
  const paid: Bundle = {};
  for (const [key, amount] of Object.entries(bundle)) {
    if (!amount) continue;
    const added =
      key === "coins"
        ? round3(after.coins - city.coins)
        : round3(after.goods[key as Good] - city.goods[key as Good]);
    if (added > 0) paid[key as keyof Bundle] = added;
  }
  return { city: after, paid };
}

// True if the value is a set of non-negative whole amounts of coins and goods.
export function isBundle(value: unknown): value is Bundle {
  if (typeof value !== "object" || value === null) return false;
  return Object.entries(value).every(
    ([key, amount]) =>
      (key === "coins" || (GOODS as string[]).includes(key)) &&
      Number.isInteger(amount) &&
      (amount as number) >= 0,
  );
}

// True if a bundle asks for nothing.
export function bundleIsEmpty(bundle: Bundle): boolean {
  return Object.values(bundle).every((amount) => !amount);
}

// The map a game is played on.
export function mapOf(state: Pick<IdleState, "mapId">): GameMap {
  return getMap(state.mapId);
}

// Whether a building of this kind would get its terrain bonus at (x, y).
export function hasBonusAt(
  map: GameMap,
  kind: BuildingKind,
  x: number,
  y: number,
): boolean {
  const near = BUILDINGS[kind].bonus?.near;
  return near ? map.neighborOfKind(x, y, near) !== undefined : false;
}

// What a building makes and pollutes per tick at its level, before workers and
// the commons are checked.
export interface Rates {
  output: Partial<Record<Good, number>>;
  pollution: number;
  riverPollution: number;
  takes?: { commons: CommonsId; stock: string; amount: number };
  bonusActive: boolean;
  // The passed rules and running events that changed these rates, so the
  // game can say why ("Drought: farms grow half as much").
  modifiers: RateModifier[];
  // Every named change to its goods (diminishing returns, a farm next door,
  // the city's policies, a finished Library, research), to its pollution
  // (industry next door, the renewable subsidy, research) and to what it
  // takes from the river or woods (fishing limits, research), in percent,
  // so the game can say why. Passed rules and events are in `modifiers`.
  effects: OutputEffect[];
  pollutionEffects: OutputEffect[];
  takeEffects: OutputEffect[];
}

// A passed rule or a running event that changes what a building makes.
export type RateModifier =
  "river-protection" | "clean-air" | "forest-reserve" | "drought";

// What a running building makes per tick, after its level, bonus, the
// passed policies and any active event.
export function buildingRates(state: IdleState, building: Building): Rates {
  const def = BUILDINGS[building.kind];
  const outputScale = level(LEVEL_OUTPUT, building.level);
  const pollutionScale = level(LEVEL_POLLUTION, building.level);
  const map = mapOf(state);
  const bonusActive = hasBonusAt(map, building.kind, building.x, building.y);
  const ownerId = map.cityAt(building.x, building.y)?.id;
  const owner = ownerId ? state.cities[ownerId] : undefined;
  // Rising-cost curve and adjacency effects, which multiply the rates.
  const effects: OutputEffect[] = [];
  const pollutionEffects: OutputEffect[] = [];
  const softCap = owner ? softCapEffect(owner, building) : null;
  if (softCap) effects.push(softCap);
  // Adjacency (zoning.ts): neighbors that change goods or pollution.
  for (const effect of owner ? buildingAdjacency(owner, building) : []) {
    const named = { source: effect.source, percent: effect.amount };
    if (effect.stat === "output") effects.push(named);
    if (effect.stat === "pollution") pollutionEffects.push(named);
  }

  let outputFactor = outputScale;
  let pollutionFactor = pollutionScale;
  let takeFactor = outputScale;
  const has = (policy: string) => state.policies.includes(policy as never);
  const modifiers: RateModifier[] = [];

  if (building.kind === "fishing-dock" && has("river-protection")) {
    outputFactor *= 0.5;
    takeFactor *= 0.5;
    modifiers.push("river-protection");
  }
  if (
    (building.kind === "clay-pit" || building.kind === "copper-mine") &&
    has("clean-air")
  ) {
    outputFactor *= 0.75;
    pollutionFactor *= 0.5;
    modifiers.push("clean-air");
  }
  if (
    (building.kind === "lumber-camp" || building.kind === "hunting-lodge") &&
    has("forest-reserve")
  ) {
    outputFactor *= 0.5;
    takeFactor *= 0.5;
    modifiers.push("forest-reserve");
  }
  if (
    building.kind === "farm" &&
    state.events.some((event) => event.kind === "drought")
  ) {
    outputFactor *= 0.5;
    modifiers.push("drought");
  }
  // The city's own policies, after the class rules (policies.ts).
  const own = buildingPolicyFactors(state, building);
  outputFactor *= own.output;
  takeFactor *= own.take;
  pollutionFactor *= own.pollution;

  for (const effect of effects) outputFactor *= 1 + effect.percent / 100;
  for (const effect of pollutionEffects)
    pollutionFactor *= 1 + effect.percent / 100;
  // Named boosts and cuts from civic projects and research (modifiers.ts).
  const projectOutput = outputModifiers(state, building);
  const projectPollution = pollutionModifiers(state, building);
  const projectTake = takeModifiers(state, building);
  outputFactor *= Math.max(1 + sumModifiers(projectOutput), 0);
  pollutionFactor *= Math.max(1 + sumModifiers(projectPollution), 0);
  takeFactor *= Math.max(1 + sumModifiers(projectTake), 0);

  // Name every other change too, for the breakdown (the math is above).
  const takeEffects: OutputEffect[] = [];
  for (const part of own.applied) {
    const named = { source: part.source, percent: part.amount };
    if (part.stats.includes("output")) effects.push(named);
    if (part.stats.includes("pollution")) pollutionEffects.push(named);
    if (part.stats.includes("take")) takeEffects.push(named);
  }
  const percent = (modifier: { source: string; amount: number }) => ({
    source: modifier.source,
    percent: Math.round(modifier.amount * 100),
  });
  effects.push(...projectOutput.map(percent));
  pollutionEffects.push(...projectPollution.map(percent));
  takeEffects.push(...projectTake.map(percent));

  const output: Partial<Record<Good, number>> = {};
  for (const good of GOODS) {
    const base =
      (def.output?.[good] ?? 0) +
      (bonusActive ? (def.bonus?.output[good] ?? 0) : 0);
    if (base) output[good] = round3(base * outputFactor);
  }

  const pollution = round3(
    Math.max(
      ((def.pollution ?? 0) + (bonusActive ? (def.bonus?.pollution ?? 0) : 0)) *
        pollutionFactor,
      0,
    ),
  );
  const riverPollution = bonusActive
    ? round3((def.bonus?.riverPollution ?? 0) * pollutionScale)
    : 0;

  let takes: Rates["takes"];
  if (def.takes) {
    const commons = map
      .neighbors(building.x, building.y)
      .find(
        (tile) =>
          tile.commons &&
          COMMONS[tile.commons].stocks[def.takes?.stock ?? ""] !== undefined,
      )?.commons;
    if (commons) {
      takes = {
        commons,
        stock: def.takes.stock,
        amount: round3(def.takes.amount * takeFactor),
      };
    }
  }

  return {
    output,
    pollution,
    riverPollution,
    takes,
    bonusActive,
    modifiers,
    effects,
    pollutionEffects,
    // Only for buildings that take from nature.
    takeEffects: takes ? takeEffects : [],
  };
}

// How many people the city's homes hold.
export function housing(city: CityState): number {
  return city.buildings.reduce(
    (sum, building) =>
      sum +
      Math.round(
        (BUILDINGS[building.kind].housing ?? 0) *
          level(LEVEL_HOUSING, building.level),
      ),
    0,
  );
}

// How many workers the city's buildings need.
export function jobs(city: CityState): number {
  return city.buildings.reduce(
    (sum, building) => sum + BUILDINGS[building.kind].workers,
    0,
  );
}

// Happiness from the city's parks, by level.
export function parkHappiness(city: CityState): number {
  return city.buildings.reduce(
    (sum, building) =>
      sum +
      (BUILDINGS[building.kind].happiness ?? 0) *
        level(LEVEL_HAPPINESS, building.level),
    0,
  );
}

// How much pollution the city's parks clean each tick.
export function parkCleaning(city: CityState): number {
  return city.buildings.reduce(
    (sum, building) =>
      sum +
      (BUILDINGS[building.kind].cleans ?? 0) *
        level(LEVEL_HAPPINESS, building.level),
    0,
  );
}

// One named reason in a city's happiness, such as "Pollution" or "Parks".
export interface Factor {
  label: string;
  value: number;
}

// Happiness is a visible list of reasons, never a hidden formula.
export function happinessFactors(state: IdleState, city: CityState): Factor[] {
  const map = mapOf(state);
  const factors: Factor[] = [{ label: "Base", value: 50 }];

  if (city.goods.food < 1) {
    factors.push({ label: "Not enough food", value: -25 });
  } else if (city.goods.food >= city.population) {
    factors.push({ label: "Plenty of food", value: 10 });
  }

  const parks = Math.min(Math.round(parkHappiness(city)), 30);
  if (parks) factors.push({ label: "Parks", value: parks });

  const pollution = Math.min(Math.round(city.pollution), 40);
  if (pollution) factors.push({ label: "Pollution", value: -pollution });

  if (city.population >= housing(city)) {
    factors.push({ label: "Crowded homes", value: -10 });
  }
  const jobless = city.population - jobs(city);
  if (jobless >= JOBLESS_LIMIT) {
    factors.push({
      label: "People need jobs",
      value: -joblessPenalty(jobless),
    });
  }
  // Adjacency and coverage of homes (zoning.ts).
  factors.push(...zoningHappiness(city));
  if (state.events.some((event) => event.kind === "festival")) {
    factors.push({ label: "Festival", value: 15 });
  }
  if (state.policies.includes("park-fund")) {
    factors.push({ label: "Shared Park Fund", value: 10 });
  }
  for (const part of policyHappiness(city))
    factors.push({ label: part.source, value: part.amount });
  factors.push(...extraHappiness(state, city));

  for (const commons of ["river", "westWoods", "eastWoods"] as const) {
    if (
      state.commons[commons].collapsed &&
      map.citiesBordering(commons).includes(city.id)
    ) {
      factors.push({
        label: `${map.commonsNames[commons]} is used up`,
        value: -10,
      });
    }
  }
  if (regionHealth(state) < 25) {
    factors.push({ label: "Nature in crisis", value: -10 });
  }

  return factors;
}

// The happiness a city is moving toward: the sum of its factors, from 0 to 100.
export function targetHappiness(state: IdleState, city: CityState): number {
  return happinessTarget(happinessFactors(state, city));
}

// The happiness "People need jobs" costs with this many people out of work
// (at least JOBLESS_LIMIT): more people out of work cost more.
export function joblessPenalty(jobless: number): number {
  const { base, perExtra, cap } = JOBLESS_PENALTY;
  return Math.min(base + (jobless - JOBLESS_LIMIT) * perExtra, cap);
}

// The sum of a list of happiness reasons, from 0 to 100.
export function happinessTarget(factors: Factor[]): number {
  const total = factors.reduce((sum, factor) => sum + factor.value, 0);
  return Math.min(Math.max(total, 0), 100);
}

// Per-unit buy and sell prices for an order of `amount` when the market holds
// `stock`. Scarce goods cost more; the fee between buy and sell goes away
// under Free Trade. A buy is priced at the stock it leaves behind and a sale
// at the stock it makes, so buying and then selling straight back (or the
// other way round) never earns coins. Whole units of stock only, so the
// browser, which sees the stock rounded down, quotes what the server charges.
export function marketQuote(
  stock: number,
  good: Good,
  amount: number,
  freeTrade: boolean,
): { buy: number; sell: number } {
  const whole = Math.floor(stock);
  const unitPrice = (level: number) =>
    MARKET.base[good] *
    Math.min(Math.max(Math.sqrt(MARKET.target / Math.max(level, 1)), 0.4), 3);
  const fee = freeTrade ? 0 : MARKET.fee;
  // Rounded to the price step: buys up and sales down, never under 1 coin.
  const step = MARKET.priceStep;
  const steps = (price: number) => round3(price / step);
  return {
    buy: Math.max(
      Math.ceil(steps(unitPrice(whole - amount) * (1 + fee))) * step,
      1,
    ),
    sell: Math.max(
      Math.floor(steps(unitPrice(whole + amount) * (1 - fee))) * step,
      1,
    ),
  };
}

// Today's per-unit buy and sell prices for an order of `amount` (one unit by
// default) of a good.
// Why the city's trade offer would be refused for what it holds and how
// many offers it already has open, or null. The reducer and the Trade tab
// run the same check.
export function offerProblem(
  city: Pick<CityState, "coins" | "goods">,
  give: Bundle,
  get: Bundle,
  openOffers: number,
): RuleError | null {
  if (bundleIsEmpty(give) && bundleIsEmpty(get))
    return {
      code: "BAD_REQUEST",
      message: "Say what you'll give and what you want.",
    };
  if (!canAfford(city, give))
    return {
      code: "CANT_AFFORD",
      message: `You don't have that much ${missing(city, give)}.`,
    };
  if (openOffers >= TRADE.maxOpenPerCity)
    return {
      code: "TOO_MANY_OFFERS",
      message: "Cancel an offer before making a new one.",
    };
  return null;
}

// Why the city can't take an offer made to it, from its own side only (what
// the other city holds stays private, REQ-108), or null. The reducer and the
// Trade tab run the same check.
export function takeProblem(
  city: Pick<CityState, "coins" | "goods">,
  offer: Pick<TradeOffer, "give" | "get">,
): RuleError | null {
  if (!canAfford(city, offer.get))
    return {
      code: "CANT_AFFORD",
      message: `You need more ${missing(city, offer.get)}.`,
    };
  const full = overfilled(city, offer.get, offer.give);
  if (full)
    return {
      code: "STORAGE_FULL",
      message: `Your storage can't hold that much ${full}. Use or sell some first.`,
    };
  return null;
}

// The first good that would end up over the storage cap after the city pays
// `out` and receives `incoming`, or undefined if everything fits. Storage
// would clamp the extra away, so a swap that overfills either city is
// refused instead of destroying goods.
export function overfilled(
  city: Pick<CityState, "goods">,
  out: Bundle,
  incoming: Bundle,
): Good | undefined {
  return GOODS.find((good) => {
    const after = city.goods[good] - (out[good] ?? 0) + (incoming[good] ?? 0);
    return after > STORAGE_CAP && after > city.goods[good];
  });
}

// Why a market order would be refused for what the city holds and what the
// market has, or null. The reducer and the Market tab run the same check, so
// the tab never offers an order the game would refuse.
export function marketProblem(
  city: { coins: number; goods: Record<Good, number> },
  stock: number,
  good: Good,
  amount: number,
  side: "buy" | "sell",
  freeTrade: boolean,
): RuleError | null {
  if (side === "sell") {
    return city.goods[good] < amount
      ? {
          code: "CANT_AFFORD",
          message: `You only have ${Math.floor(city.goods[good])} ${good}.`,
        }
      : null;
  }
  if (stock < amount)
    return {
      code: "SOLD_OUT",
      message: `The market only has ${Math.floor(stock)} ${good}.`,
    };
  const total = marketQuote(stock, good, amount, freeTrade).buy * amount;
  if (city.coins < total)
    return { code: "CANT_AFFORD", message: `That costs ${total} coins.` };
  if (city.goods[good] + amount > STORAGE_CAP)
    return { code: "STORAGE_FULL", message: "Your storage is full." };
  return null;
}

export function marketPrice(
  state: IdleState,
  good: Good,
  amount = 1,
): { buy: number; sell: number } {
  return marketQuote(
    state.market[good],
    good,
    amount,
    state.policies.includes("free-trade"),
  );
}

// How healthy the river or a woods is, from 0 to 100: how full its stocks are,
// and for the river how clean it is.
export function commonsHealth(state: IdleState, id: CommonsId): number {
  const stocks = COMMONS[id].stocks;
  const shares = Object.entries(stocks).map(
    ([stock, def]) => (state.commons[id].stocks[stock] ?? 0) / def.cap,
  );
  const fullness =
    shares.reduce((sum, share) => sum + share, 0) / shares.length;
  const clean =
    id === "river" ? 1 - Math.min(state.commons.river.pollution / 40, 1) : 1;
  return Math.round(fullness * clean * 100);
}

// The average health of the river and both woods, shown on the projector.
export function regionHealth(state: IdleState): number {
  const ids: CommonsId[] = ["river", "westWoods", "eastWoods"];
  return Math.round(
    ids.reduce((sum, id) => sum + commonsHealth(state, id), 0) / ids.length,
  );
}

// Only needs the building city's own data, so the browser can run the same
// check the server does before a student taps a tile.
export type BuildingCity = Pick<
  CityState,
  "id" | "coins" | "goods" | "buildings"
> & { land?: number };

// Why a building can't go on this cell (off the map, not the city's land,
// taken, needs water or woods next to it, or too expensive), or null if it can.
export function placementProblem(
  map: GameMap,
  city: BuildingCity,
  kind: BuildableKind,
  x: number,
  y: number,
): RuleError | null {
  const def = BUILDINGS[kind];
  if (!map.tileAt(x, y))
    return { code: "BAD_REQUEST", message: "That's off the map." };

  const owner = map.cityAt(x, y);
  if (!owner) {
    return {
      code: "NOT_YOUR_LAND",
      message: "You can only build inside your city's fence.",
    };
  }
  if (owner.id !== city.id) {
    return {
      code: "NOT_YOUR_LAND",
      message: `That land belongs to ${owner.name}.`,
    };
  }
  // Outer fields open as the city grows (land.ts).
  const locked = landProblem(map, city, x, y);
  if (locked) return locked;
  if (city.buildings.some((building) => building.x === x && building.y === y)) {
    return { code: "OCCUPIED", message: "Something is already built there." };
  }
  if (def.needs && !map.neighborOfKind(x, y, def.needs)) {
    const place = def.needs === "water" ? "the river" : "woods";
    return {
      code: "NEEDS_NEIGHBOR",
      message: `A ${def.name} has to be right next to ${place}.`,
    };
  }
  const cost = buildCost(city, kind);
  if (!canAfford(city, cost)) {
    return {
      code: "CANT_AFFORD",
      message: `You need more ${missing(city, cost)}.`,
    };
  }
  return null;
}

// Closes an open offer: it moves to the end, so closed offers sit in the
// order they closed, and only each city's newest closed offers are kept.
// The log holds every offer, so state stays the same size however long a
// class trades.
export function closeOffer(
  offers: TradeOffer[],
  id: string,
  status: Exclude<TradeOffer["status"], "open">,
): TradeOffer[] {
  const offer = offers.find((o) => o.id === id);
  if (!offer) return offers;
  const next = [...offers.filter((o) => o.id !== id), { ...offer, status }];
  // Newest first: a closed offer stays while it is one of the newest
  // closed offers of either city in it.
  const seen = new Map<string, number>();
  const keep = new Set<TradeOffer>();
  for (const o of [...next].reverse()) {
    if (o.status === "open") {
      keep.add(o);
      continue;
    }
    const from = seen.get(o.from) ?? 0;
    const to = seen.get(o.to) ?? 0;
    if (from < TRADE.keepClosedPerCity || to < TRADE.keepClosedPerCity)
      keep.add(o);
    seen.set(o.from, from + 1);
    seen.set(o.to, to + 1);
  }
  return next.filter((o) => keep.has(o));
}
