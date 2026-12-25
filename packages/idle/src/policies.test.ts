// City policies (policies.ts): each lever does what its card says, Town
// Meeting rules take precedence where they overlap, every change is logged,
// and the whole class can see each city's choices.

import { describe, expect, it } from "vitest";
import { catalogProblem, clientIntentSchema } from "./catalog.ts";
import {
  TAX_PER_PERSON,
  type BuildableKind,
  type PolicyId,
} from "./content.ts";
import {
  buildingRates,
  happinessFactors,
  mapOf,
  placementProblem,
} from "./economy.ts";
import type { CityId } from "./map.ts";
import { CITY_POLICY_NUMBERS as N, type CityPolicyId } from "./policies.ts";
import { project } from "./projection.ts";
import { createGame, reduce } from "./rules.ts";
import type { Actor, Building, CityState, IdleState, Intent } from "./types.ts";

const teacher: Actor = { kind: "teacher" };
const system: Actor = { kind: "system" };
const green: Actor = { kind: "player", cityId: "green" };

function step(state: IdleState, actor: Actor, intent: Intent) {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  for (const event of result.events)
    expect(catalogProblem(event, "accepted")).toBeNull();
  return result;
}

function city(state: IdleState, id: CityId = "green"): CityState {
  return state.cities[id] as CityState;
}

function withCity(state: IdleState, next: CityState): IdleState {
  return { ...state, cities: { ...state.cities, [next.id]: next } };
}

function game(): IdleState {
  const state = step(createGame(5, "classic"), teacher, {
    type: "start",
  }).state;
  return withCity(state, {
    ...city(state),
    coins: 500,
    goods: { food: 100, wood: 100, clay: 100, copper: 100 },
    population: 20,
  });
}

function build(state: IdleState, kind: BuildableKind): IdleState {
  const map = mapOf(state);
  const tile = map
    .plotTiles(map.cityInfo("green"))
    .find(
      ({ x, y }) => placementProblem(map, city(state), kind, x, y) === null,
    );
  if (!tile) throw new Error(`No spot for ${kind}`);
  return step(state, green, {
    type: "build",
    payload: { kind, x: tile.x, y: tile.y },
  }).state;
}

function newest(state: IdleState): Building {
  return city(state).buildings.at(-1) as Building;
}

const set = (state: IdleState, policyId: CityPolicyId, on = true) =>
  step(state, green, { type: "setCityPolicy", payload: { policyId, on } });

const pass = (state: IdleState, rule: PolicyId): IdleState => ({
  ...state,
  policies: [...state.policies, rule],
});

describe("city policies", () => {
  it("turn on and off, logging each change", () => {
    const on = set(game(), "fishing-limits");
    expect(city(on.state).cityPolicies).toEqual(["fishing-limits"]);
    expect(on.events).toEqual([
      {
        type: "city.policy_changed",
        city: "green",
        payload: { policyId: "fishing-limits", before: false, after: true },
      },
    ]);
    const off = set(on.state, "fishing-limits", false);
    expect(city(off.state).cityPolicies).toEqual([]);
    expect(off.events[0]?.payload).toEqual({
      policyId: "fishing-limits",
      before: true,
      after: false,
    });
  });

  it("switch high taxes off when low taxes go on, as two logged changes", () => {
    const high = set(game(), "high-taxes").state;
    const low = set(high, "low-taxes");
    expect(city(low.state).cityPolicies).toEqual(["low-taxes"]);
    expect(low.events.map((e) => e.payload)).toEqual([
      { policyId: "high-taxes", before: true, after: false },
      { policyId: "low-taxes", before: false, after: true },
    ]);
  });

  it("refuse a change that changes nothing, or outside play", () => {
    const state = set(game(), "quiet-nights").state;
    const again = reduce(state, green, {
      type: "setCityPolicy",
      payload: { policyId: "quiet-nights", on: true },
    });
    // Two teammates pressed it together: nothing for the second to fix.
    expect(again.ok ? null : again.error.code).toBe("ALREADY_DONE");
    const paused = step(state, teacher, { type: "pause" }).state;
    const late = reduce(paused, green, {
      type: "setCityPolicy",
      payload: { policyId: "quiet-nights", on: false },
    });
    expect(late.ok ? null : late.error.code).toBe("WRONG_PHASE");
    expect(
      clientIntentSchema.safeParse({
        type: "setCityPolicy",
        payload: { policyId: "free-money", on: true },
      }).success,
    ).toBe(false);
  });

  it("are public: the projector and other cities see them", () => {
    const state = set(game(), "renewable-subsidy").state;
    const projector = project(state, { kind: "projector" }, 1, []);
    const other = project(
      state,
      { kind: "player", cityId: "red", playerId: "p", name: "N" },
      1,
      [],
    );
    for (const view of [projector, other])
      expect(view.cities.find((c) => c.id === "green")?.policies).toEqual([
        "renewable-subsidy",
      ]);
  });
});

describe("fishing limits", () => {
  it("halve a dock's catch and what it takes from the river", () => {
    const state = build(game(), "fishing-dock");
    const before = buildingRates(state, newest(state));
    const limited = set(state, "fishing-limits").state;
    const after = buildingRates(limited, newest(limited));
    expect(after.output.food).toBeCloseTo(
      (before.output.food ?? 0) * N.fishingCatch,
    );
    expect(after.takes?.amount).toBeCloseTo(
      (before.takes?.amount ?? 0) * N.fishingCatch,
    );
  });

  it("add nothing on top of River Protection, which takes precedence", () => {
    const state = pass(build(game(), "fishing-dock"), "river-protection");
    const rule = buildingRates(state, newest(state));
    const both = set(state, "fishing-limits").state;
    expect(buildingRates(both, newest(both))).toEqual(rule);
  });
});

describe("quiet nights", () => {
  it("cut mine output and add named happiness", () => {
    const state = build(game(), "copper-mine");
    const before = buildingRates(state, newest(state));
    const quiet = set(state, "quiet-nights").state;
    expect(buildingRates(quiet, newest(quiet)).output.copper).toBeCloseTo(
      (before.output.copper ?? 0) * N.quietOutput,
    );
    expect(happinessFactors(quiet, city(quiet))).toContainEqual({
      label: "Quiet nights",
      value: N.quietHappiness,
    });
  });

  it("leave mine output to the Clean Air Act when it has passed", () => {
    const state = pass(build(game(), "copper-mine"), "clean-air");
    const rule = buildingRates(state, newest(state));
    const quiet = set(state, "quiet-nights").state;
    expect(buildingRates(quiet, newest(quiet))).toEqual(rule);
    // The happiness part doesn't overlap, so it still counts.
    expect(happinessFactors(quiet, city(quiet))).toContainEqual({
      label: "Quiet nights",
      value: N.quietHappiness,
    });
  });
});

describe("renewable subsidy", () => {
  it("cuts mine pollution and charges per running mine each day", () => {
    let state = build(build(game(), "copper-mine"), "clay-pit");
    const mine = city(state).buildings.find((b) => b.kind === "copper-mine");
    const before = buildingRates(state, mine as Building).pollution;
    state = set(state, "renewable-subsidy").state;
    expect(buildingRates(state, mine as Building).pollution).toBeCloseTo(
      before * N.subsidyPollution,
      2,
    );
    const plain = step(set(state, "renewable-subsidy", false).state, system, {
      type: "tick",
    }).state;
    const paid = step(state, system, { type: "tick" }).state;
    expect(city(plain).coins - city(paid).coins).toBeCloseTo(2 * N.subsidyCost);
  });

  it("does nothing and costs nothing on a day the city can't pay", () => {
    let state = set(build(game(), "copper-mine"), "renewable-subsidy").state;
    state = withCity(state, { ...city(state), coins: 0.1 });
    const mine = newest(state);
    const off = set(state, "renewable-subsidy", false).state;
    expect(buildingRates(state, mine)).toEqual(buildingRates(off, mine));
  });

  it("is covered by the Clean Air Act, and free while it is", () => {
    let state = pass(build(game(), "copper-mine"), "clean-air");
    const rule = buildingRates(state, newest(state));
    state = set(state, "renewable-subsidy").state;
    expect(buildingRates(state, newest(state))).toEqual(rule);
    const plain = step(set(state, "renewable-subsidy", false).state, system, {
      type: "tick",
    }).state;
    const covered = step(state, system, { type: "tick" }).state;
    expect(city(covered).coins).toBeCloseTo(city(plain).coins);
  });
});

describe("taxes", () => {
  it.each([
    ["low-taxes", N.lowTaxRate, N.lowTaxHappiness, "Low taxes"],
    ["high-taxes", N.highTaxRate, N.highTaxHappiness, "High taxes"],
  ] as const)(
    "%s scale taxes and name their happiness",
    (id, rate, mood, label) => {
      const state = set(game(), id).state;
      const c = city(state);
      const next = step(state, system, { type: "tick" }).state;
      expect(city(next).coins - c.coins).toBeCloseTo(
        c.population * (c.happiness / 100) * TAX_PER_PERSON * rate,
      );
      expect(happinessFactors(state, c)).toContainEqual({ label, value: mood });
      // The student's income line shows the same.
      const view = project(
        state,
        { kind: "player", cityId: "green", playerId: "p", name: "N" },
        1,
        [],
      );
      expect(view.myCity?.income.coins).toBeCloseTo(
        c.population * (c.happiness / 100) * TAX_PER_PERSON * rate,
        1,
      );
    },
  );
});
