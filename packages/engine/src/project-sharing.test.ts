import type { Audience } from "@cs/shared";
import { describe, expect, it } from "vitest";
import { mapOf } from "./build.ts";
import { project } from "./project.ts";
import { reduce } from "./reduce.ts";
import { nextInt } from "./rng.ts";
import { createInitialState } from "./state.ts";
import { AT, lifecycle, scenario } from "./test-helpers.ts";
import type { Action, GameState } from "./types.ts";

// project() no longer deep-copies its result: a projection may share objects
// with `state`. These tests show that this changes nothing a client receives
// (ARCH-021, ARCH-023), that sealed bids stay with their owner (ARCH-024), and
// that neither project() nor serializing a projection writes to either.

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

const cities = scenario.cities.map((c) => c.id);

const by = (city: string, intent: object) =>
  ({
    ...intent,
    actor: { kind: "player", participantId: `p-${city}`, cityId: city },
    at: AT,
  }) as Action;

// Every state of a game of random play, frozen as the engine leaves it.
function statesOf(seed: number, rounds: number): GameState[] {
  let state: GameState = createInitialState(scenario, seed);
  const states = [deepFreeze(state)];
  let rng = seed + 1;
  const rand = (n: number) => {
    const [v, next] = nextInt(rng, n);
    rng = next;
    return v;
  };
  const attempt = (action: Action) => {
    const result = reduce(scenario, state, action);
    if (!result.ok) return;
    state = result.state;
    states.push(deepFreeze(state));
  };
  attempt(lifecycle("startGame"));
  while (state.round <= rounds && state.phase !== "ended") {
    for (const city of cities) {
      for (const l of state.lots) {
        if (rand(4) > 0) {
          attempt(
            by(city, {
              type: "placeBid",
              payload: { lot: l.id, amount: rand(6) },
            }),
          );
        }
      }
      attempt(
        by(city, {
          type: "giftResource",
          payload: {
            to: cities[rand(cities.length)],
            resource: ["lumber", "clay", "food"][rand(3)],
            amount: 1 + rand(2),
          },
        }),
      );
    }
    attempt(lifecycle("advancePhase"));
    for (const b of state.buildings) {
      const plot = mapOf(scenario).tiles.filter((t) => t.plotOf === b.city);
      const { x, y } = plot[rand(plot.length)]!;
      attempt(
        by(b.city, {
          type: "placeBuilding",
          payload: { building: b.id, cell: { x, y } },
        }),
      );
      if (rand(3) > 0) {
        attempt(
          by(b.city, {
            type: "toggleBuilding",
            payload: { building: b.id },
          }),
        );
      }
    }
    attempt(lifecycle("advancePhase"));
    attempt(lifecycle("advancePhase"));
  }
  return states;
}

const audiences: Audience[] = [
  { kind: "teacher" },
  { kind: "projector" },
  { kind: "team", cityId: null },
  { kind: "player", cityId: null, participantId: "p0" },
  ...cities.flatMap((cityId): Audience[] => [
    { kind: "team", cityId },
    { kind: "player", cityId, participantId: `p-${cityId}` },
  ]),
];

const seeds = Array.from({ length: 16 }, (_, i) => i + 1);
const states = seeds.flatMap((seed) => statesOf(seed, 6));

describe("project without a deep copy", () => {
  it("plays games that reach sealed bids, gifts and resolved rounds", () => {
    expect(states.length).toBeGreaterThan(500);
    expect(states.some((s) => Object.keys(s.bids).length > 0)).toBe(true);
    expect(states.some((s) => s.gifts.length > 0)).toBe(true);
    expect(states.some((s) => s.report !== null)).toBe(true);
  });

  it("equals the old deep-copied projection for every audience", () => {
    // The old project() returned a JSON round trip of the object it now
    // returns, so the round trip is the old result. toStrictEqual also
    // catches an undefined field or a non-JSON value the copy would drop.
    for (const state of states) {
      for (const audience of audiences) {
        const p = project(scenario, state, audience);
        const old = JSON.parse(JSON.stringify(p)) as unknown;
        expect(p).toStrictEqual(old);
        expect(JSON.stringify(p)).toBe(JSON.stringify(old));
      }
    }
  });

  it("never writes to the state or the projection", () => {
    // Every state is frozen, and ES modules run in strict mode, so a write
    // from project() or from serializing a frozen projection would throw.
    const state = states.at(-1)!;
    for (const audience of audiences) {
      const p = deepFreeze(project(scenario, state, audience));
      expect(() => JSON.stringify(p)).not.toThrow();
      expect(project(scenario, state, audience)).toStrictEqual(p);
    }
  });

  it("keeps each sealed bid in its owner's and the teacher's projections (ARCH-024)", () => {
    for (const state of states) {
      const teacher = project(scenario, state, { kind: "teacher" });
      expect(teacher.bids).toStrictEqual(state.bids);
      const projector = project(scenario, state, { kind: "projector" });
      expect(projector).not.toHaveProperty("bids");
      for (const audience of audiences) {
        if (audience.kind !== "team" && audience.kind !== "player") continue;
        const p = project(scenario, state, audience);
        const own = Object.fromEntries(
          Object.entries(state.bids).flatMap(([lot, bids]) =>
            audience.cityId !== null && audience.cityId in bids
              ? [[lot, bids[audience.cityId]]]
              : [],
          ),
        );
        expect(p.bids).toStrictEqual(own);
        expect(p).not.toHaveProperty("rng");
        expect(p).not.toHaveProperty("seed");
      }
    }
  });
});
