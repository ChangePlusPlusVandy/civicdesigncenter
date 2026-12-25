// City policies: levers each city's mayor team can pull for their own town,
// beside the Town Meeting's class-wide rules. Every effect is a named
// contribution ({ source, amount }) so students see exactly what each
// policy adds or takes away. All numbers are in CITY_POLICY_NUMBERS.
//
// Town Meeting rules come first. Where a passed class rule changes the same
// thing on the same buildings as a city policy, the class rule applies and
// that part of the city policy does nothing (the panel says "covered by").
// A city policy never stacks with, weakens or undoes a class rule.

import type { BuildingKind, PolicyId } from "./content.ts";
import { mapOf } from "./economy.ts";
import type {
  Building,
  CityState,
  GameEvent,
  IdleState,
  ReduceResult,
} from "./types.ts";

export type CityPolicyId =
  | "renewable-subsidy"
  | "quiet-nights"
  | "fishing-limits"
  | "low-taxes"
  | "high-taxes";

export const CITY_POLICY_IDS: readonly CityPolicyId[] = [
  "renewable-subsidy",
  "quiet-nights",
  "fishing-limits",
  "low-taxes",
  "high-taxes",
];

// Every number the city policies use.
export const CITY_POLICY_NUMBERS = {
  // Renewable subsidy: coins a day for each clay pit and copper mine that's
  // switched on, and what's left of their pollution.
  subsidyCost: 0.25,
  subsidyPollution: 0.6,
  // Quiet nights: happiness, and what's left of clay pit and copper mine
  // output.
  quietHappiness: 5,
  quietOutput: 0.6,
  // Fishing limits: what's left of each fishing dock's catch, and of what
  // it takes from the river.
  fishingCatch: 0.5,
  // Taxes: share of the usual taxes collected, and happiness.
  lowTaxRate: 0.6,
  lowTaxHappiness: 6,
  highTaxRate: 1.4,
  highTaxHappiness: -8,
} as const;

const N = CITY_POLICY_NUMBERS;

// One named part of an effect: "+6 from Quiet nights", "-30% from Low taxes".
export interface PolicyContribution {
  source: string;
  amount: number;
}

// A city policy as students see it. `overlaps` names the Town Meeting rule
// that takes precedence over part of it, and which part.
export interface CityPolicyDef {
  name: string;
  icon: string;
  summary: string;
  effects: string[];
  // Can't be on at the same time; turning this on turns these off.
  excludes?: CityPolicyId[];
  overlaps?: { rule: PolicyId; part: string };
}

const MINES: readonly BuildingKind[] = ["clay-pit", "copper-mine"];

export const CITY_POLICIES: Record<CityPolicyId, CityPolicyDef> = {
  "renewable-subsidy": {
    name: "Renewable subsidy",
    icon: "☀️",
    summary: "Pay for cleaner machines: less pollution, for coins every day.",
    effects: [
      `Clay pits and copper mines make ${pct(1 - N.subsidyPollution)}% less pollution.`,
      `Costs ${N.subsidyCost} coins a day for each clay pit and copper mine that's switched on, even one with no workers. On a day the city can't pay, it does nothing.`,
    ],
    overlaps: {
      rule: "clean-air",
      part: "the whole policy, and it costs nothing while covered",
    },
  },
  "quiet-nights": {
    name: "Quiet nights",
    icon: "🌙",
    summary: "Machines stop at night: happier homes, less from mines and pits.",
    effects: [
      `+${N.quietHappiness} happiness.`,
      `Clay pits and copper mines make ${pct(1 - N.quietOutput)}% less.`,
    ],
    overlaps: {
      rule: "clean-air",
      part: "the output cut for clay pits and copper mines",
    },
  },
  "fishing-limits": {
    name: "Fishing limits",
    icon: "🎣",
    summary:
      "Your docks catch less, so the river your neighbors share recovers faster.",
    effects: [
      `Your fishing docks catch ${pct(1 - N.fishingCatch)}% less food and take ${pct(1 - N.fishingCatch)}% fewer fish from the river.`,
    ],
    overlaps: { rule: "river-protection", part: "the whole policy" },
  },
  "low-taxes": {
    name: "Low taxes",
    icon: "🪶",
    summary: "Fewer coins, happier people.",
    effects: [
      `Taxes bring in ${pct(1 - N.lowTaxRate)}% fewer coins.`,
      `+${N.lowTaxHappiness} happiness.`,
    ],
    excludes: ["high-taxes"],
  },
  "high-taxes": {
    name: "High taxes",
    icon: "💰",
    summary: "More coins, grumpier people.",
    effects: [
      `Taxes bring in ${pct(N.highTaxRate - 1)}% more coins.`,
      `${N.highTaxHappiness} happiness.`,
    ],
    excludes: ["low-taxes"],
  },
};

function pct(share: number): number {
  return Math.round(share * 100);
}

// The policies a city has on. Missing in games saved before city policies.
export function policiesOf(city: Pick<CityState, "cityPolicies">) {
  return city.cityPolicies ?? [];
}

function has(city: CityState | undefined, id: CityPolicyId): boolean {
  return city ? policiesOf(city).includes(id) : false;
}

// Whether a passed Town Meeting rule covers part of this city policy right
// now, and which rule.
export function coveredBy(
  state: Pick<IdleState, "policies">,
  id: CityPolicyId,
): PolicyId | null {
  const rule = CITY_POLICIES[id].overlaps?.rule;
  return rule && state.policies.includes(rule) ? rule : null;
}

// What the renewable subsidy costs on a day it works: 0.25 coins for each
// clay pit and copper mine that's switched on, whether or not it has workers.
export function subsidyBill(city: Pick<CityState, "buildings">): number {
  const machines = city.buildings.filter(
    (b) => b.running && MINES.includes(b.kind),
  ).length;
  return machines * N.subsidyCost;
}

// Whether the subsidy works today: it's on, the Clean Air Act doesn't
// cover it, and the city can pay the bill.
function subsidyWorks(
  state: Pick<IdleState, "policies">,
  city: CityState,
): boolean {
  return (
    has(city, "renewable-subsidy") &&
    !state.policies.includes("clean-air") &&
    city.coins >= subsidyBill(city)
  );
}

// What the subsidy costs the city today: nothing on a day it doesn't work.
export function subsidyCost(
  state: Pick<IdleState, "policies">,
  city: CityState,
): number {
  return subsidyWorks(state, city) ? subsidyBill(city) : 0;
}

// One named part of a policy's effect on a building, and which of its rates
// it changes, so the "where does it come from?" breakdown can name it.
export interface BuildingPolicyPart extends PolicyContribution {
  stats: ("output" | "take" | "pollution")[];
}

// How a building's city policies change it, as multipliers on top of its
// level, bonus and the class rules, with each part named. Town Meeting
// rules take precedence: an effect a passed rule already has on the same
// buildings is skipped.
export function buildingPolicyFactors(
  state: IdleState,
  building: Building,
): {
  output: number;
  take: number;
  pollution: number;
  applied: BuildingPolicyPart[];
} {
  const factors = {
    output: 1,
    take: 1,
    pollution: 1,
    applied: [] as BuildingPolicyPart[],
  };
  const owner = mapOf(state).cityAt(building.x, building.y)?.id;
  const city = owner ? state.cities[owner] : undefined;
  if (!city || !policiesOf(city).length) return factors;
  const passed = (rule: PolicyId) => state.policies.includes(rule);
  const mine = MINES.includes(building.kind);

  if (
    building.kind === "fishing-dock" &&
    has(city, "fishing-limits") &&
    !passed("river-protection")
  ) {
    factors.output *= N.fishingCatch;
    factors.take *= N.fishingCatch;
    factors.applied.push({
      source: CITY_POLICIES["fishing-limits"].name,
      amount: -pct(1 - N.fishingCatch),
      stats: ["output", "take"],
    });
  }
  if (mine && has(city, "quiet-nights") && !passed("clean-air")) {
    factors.output *= N.quietOutput;
    factors.applied.push({
      source: CITY_POLICIES["quiet-nights"].name,
      amount: -pct(1 - N.quietOutput),
      stats: ["output"],
    });
  }
  if (mine && subsidyWorks(state, city)) {
    factors.pollution *= N.subsidyPollution;
    factors.applied.push({
      source: CITY_POLICIES["renewable-subsidy"].name,
      amount: -pct(1 - N.subsidyPollution),
      stats: ["pollution"],
    });
  }
  return factors;
}

// Happiness from a city's policies, as named reasons.
export function policyHappiness(city: CityState): PolicyContribution[] {
  const parts: PolicyContribution[] = [];
  if (has(city, "quiet-nights"))
    parts.push({
      source: CITY_POLICIES["quiet-nights"].name,
      amount: N.quietHappiness,
    });
  if (has(city, "low-taxes"))
    parts.push({
      source: CITY_POLICIES["low-taxes"].name,
      amount: N.lowTaxHappiness,
    });
  if (has(city, "high-taxes"))
    parts.push({
      source: CITY_POLICIES["high-taxes"].name,
      amount: N.highTaxHappiness,
    });
  return parts;
}

// What share of the usual taxes the city collects (1 = all of it).
export function taxRate(city: CityState): number {
  if (has(city, "low-taxes")) return N.lowTaxRate;
  if (has(city, "high-taxes")) return N.highTaxRate;
  return 1;
}

// Coins the city's policies cost today, by policy.
export function policyUpkeep(
  state: Pick<IdleState, "policies">,
  city: CityState,
): PolicyContribution[] {
  const cost = subsidyCost(state, city);
  return cost
    ? [{ source: CITY_POLICIES["renewable-subsidy"].name, amount: -cost }]
    : [];
}

// A city turns one of its policies on or off. Turning on a policy turns off
// any it excludes (low and high taxes), each change logged as its own
// `city.policy_changed` event.
export function setCityPolicy(
  state: IdleState,
  city: CityState,
  payload: { policyId: CityPolicyId; on: boolean },
): ReduceResult {
  const { policyId, on } = payload ?? {};
  if (!Object.hasOwn(CITY_POLICIES, policyId) || typeof on !== "boolean") {
    return {
      ok: false,
      error: { code: "BAD_REQUEST", message: "Pick a policy to change." },
    };
  }
  const current = policiesOf(city);
  if (current.includes(policyId) === on) {
    return {
      ok: false,
      error: {
        code: "ALREADY_DONE",
        message: `${CITY_POLICIES[policyId].name} is already ${on ? "on" : "off"}.`,
      },
    };
  }
  const events: GameEvent[] = [];
  const change = (id: CityPolicyId, after: boolean) =>
    events.push({
      type: "city.policy_changed",
      city: city.id,
      payload: { policyId: id, before: !after, after },
    });

  let next: CityPolicyId[];
  if (on) {
    const excluded = (CITY_POLICIES[policyId].excludes ?? []).filter((id) =>
      current.includes(id),
    );
    for (const id of excluded) change(id, false);
    change(policyId, true);
    // Kept in CITY_POLICY_IDS order, so the same set always looks the same.
    next = CITY_POLICY_IDS.filter(
      (id) =>
        id === policyId || (current.includes(id) && !excluded.includes(id)),
    );
  } else {
    change(policyId, false);
    next = current.filter((id) => id !== policyId);
  }
  return {
    ok: true,
    state: {
      ...state,
      cities: { ...state.cities, [city.id]: { ...city, cityPolicies: next } },
    },
    events,
  };
}
