// Property tests: long games of random actions, players and teacher mixed,
// legal or not. After every action the engine's invariants must hold, and the
// whole log, stored as JSON, must replay to the live state (RULE-004).

import { describe, expect, it } from "vitest";
import { ScenarioSchema, type Scenario } from "@cs/shared";
import lc2 from "../../../scenarios/lc2-default.json";
import nashville from "../../../scenarios/nashville-v1.json";
import { buildingDef, mapOf } from "./build.ts";
import { reduce } from "./reduce.ts";
import { replay } from "./replay.ts";
import { nextInt } from "./rng.ts";
import { createInitialState } from "./state.ts";
import type { Action, Actor, GameEvent, GameState } from "./types.ts";

// LC2 with buildings that take away resources and stats, which the
// customizer allows ("Below 0 takes away").
const takers = structuredClone(lc2);
for (const b of takers.buildings) {
  if (b.id === "hunting-camp") {
    Object.assign(b.output, { copper: -3, happiness: -2 });
  }
  if (b.id === "farm")
    Object.assign(b.adjacency!.bonusOutput, { pollution: -5 });
}

const SCENARIOS: [string, Scenario][] = [
  ["lc2-default", ScenarioSchema.parse(lc2)],
  ["nashville-v1", ScenarioSchema.parse(nashville)],
  ["lc2 with takers", ScenarioSchema.parse(takers)],
];

const teacher: Actor = { kind: "teacher", teacherId: "t1" };

function simulate(scenario: Scenario, seed: number, steps: number) {
  let state = createInitialState(scenario, seed);
  const log: GameEvent[] = [];
  let rng = seed ^ 0x5eed;
  const rand = (n: number) => {
    const [v, next] = nextInt(rng, n);
    rng = next;
    return v;
  };
  const pickOf = <T>(items: readonly T[]): T | undefined =>
    items.length ? items[rand(items.length)] : undefined;
  const map = mapOf(scenario);
  const cities = scenario.cities.map((c) => c.id);
  const resources = scenario.resources.map((r) => r.id);
  let at = 1_700_000_000_000;

  function randomAction(): Action {
    at += 1000;
    const city = pickOf(cities)!;
    const player: Actor = { kind: "player", participantId: "p", cityId: city };
    const own = () => pickOf(state.buildings.filter((b) => b.city === city));
    // Mostly switches buildings on, so cities run close to full staff.
    const idle = () =>
      pickOf(
        state.buildings.filter((b) => b.city === city && b.cell && !b.running),
      ) ?? own();
    const anyBuilding = () => pickOf(state.buildings)?.id ?? "b1";
    const lot = () => pickOf(state.lots)?.id ?? "b1";
    const cell = () => {
      const tile = pickOf(map.tiles.filter((t) => t.plotOf === city))!;
      return { x: tile.x, y: tile.y };
    };
    const by =
      (actor: Actor, intent: () => Omit<Action, "actor" | "at">) => () =>
        ({ ...intent(), actor, at }) as Action;
    const keys = [...resources, "population", "population", "happiness"];

    // [weight, action]
    const choices: [number, () => Action][] = [
      [10, by(teacher, () => ({ type: "advancePhase", payload: {} }))],
      [
        15,
        by(player, () => ({
          type: "placeBid",
          payload: { lot: lot(), amount: rand(6) },
        })),
      ],
      [2, by(player, () => ({ type: "clearBid", payload: { lot: lot() } }))],
      [
        3,
        by(player, () => ({ type: "setReady", payload: { ready: !!rand(2) } })),
      ],
      [
        8,
        by(player, () => ({
          type: "placeBuilding",
          payload: { building: own()?.id ?? "b1", cell: cell() },
        })),
      ],
      [
        17,
        by(player, () => ({
          type: "toggleBuilding",
          payload: { building: idle()?.id ?? "b1" },
        })),
      ],
      [
        1,
        by(player, () => ({
          type: "removeBuilding",
          payload: { building: own()?.id ?? "b1" },
        })),
      ],
      [
        6,
        by(player, () => ({
          type: "giftResource",
          payload: {
            to: pickOf(cities)!,
            resource: pickOf(resources)!,
            amount: rand(5),
          },
        })),
      ],
      [
        6,
        by(teacher, () => ({
          type: "adjustCity",
          payload: { city, key: pickOf(keys)!, value: rand(10) },
        })),
      ],
      [
        3,
        by(teacher, () => {
          const feature = pickOf(scenario.features)!;
          const stock = pickOf(Object.keys(feature.stocks)) ?? "fish";
          return {
            type: "adjustFeature",
            payload: { feature: feature.id, stock, value: rand(40) },
          };
        }),
      ],
      [3, by(teacher, () => ({ type: "addLot", payload: {} }))],
      [1, by(teacher, () => ({ type: "removeLot", payload: { lot: lot() } }))],
      [
        10,
        by(teacher, () => ({
          type: "grantBuilding",
          payload: {
            city,
            buildingType: pickOf(scenario.buildings)!.id,
            ...(rand(4) ? { cell: cell() } : {}),
          },
        })),
      ],
      [
        6,
        by(teacher, () => ({
          type: "toggleBuilding",
          payload: { building: anyBuilding() },
        })),
      ],
      [
        1,
        by(teacher, () => ({
          type: "removeBuilding",
          payload: { building: anyBuilding() },
        })),
      ],
      [
        2,
        by(teacher, () => ({
          type: "reset",
          payload: {
            what: pickOf([
              "cities",
              "cities",
              "features",
              "buildings",
            ] as const)!,
          },
        })),
      ],
      [
        3,
        by(teacher, () => ({
          type: state.paused ? "resumeGame" : "pauseGame",
          payload: {},
        })),
      ],
      [3, by(teacher, () => ({ type: "startGame", payload: {} }))],
    ];
    let roll = rand(choices.reduce((sum, [w]) => sum + w, 0));
    for (const [weight, action] of choices) {
      if (roll < weight) return action();
      roll -= weight;
    }
    throw new Error("unreachable");
  }

  for (let i = 0; i < steps && state.phase !== "ended"; i++) {
    const before = JSON.stringify(state);
    const result = reduce(scenario, state, randomAction());
    if (!result.ok) {
      // RULE-006: a rejection changes nothing.
      expect(JSON.stringify(state)).toBe(before);
      continue;
    }
    state = result.state;
    log.push(...result.events);
    check(scenario, state, i);
  }
  // Every started run ends the game, so RULE-052's ready flags and the
  // replay of game.ended are checked too.
  if (state.phase !== "ended" && state.phase !== "lobby") {
    const ended = reduce(scenario, state, {
      type: "endGame",
      payload: {},
      actor: teacher,
      at,
    } as Action);
    expect(ended.ok).toBe(true);
    if (ended.ok) {
      state = ended.state;
      log.push(...ended.events);
      check(scenario, state, steps);
    }
  }
  return { state, log };
}

function check(scenario: Scenario, state: GameState, step: number) {
  const at = `step ${step}`;
  // RULE-040, RULE-041, RULE-081, RULE-034: whole, non-negative amounts.
  for (const [id, c] of Object.entries(state.cities)) {
    for (const [k, n] of Object.entries({ ...c.resources, ...c.stats })) {
      expect(Number.isInteger(n) && n >= 0, `${at}: ${id}.${k} = ${n}`).toBe(
        true,
      );
    }
  }
  for (const [id, f] of Object.entries(state.features)) {
    for (const [k, n] of Object.entries(f.stocks)) {
      expect(Number.isInteger(n) && n >= 0, `${at}: ${id}.${k} = ${n}`).toBe(
        true,
      );
    }
  }

  // RULE-063: running buildings never need more people than the city has.
  for (const id of Object.keys(state.cities)) {
    const workers = state.buildings
      .filter((b) => b.city === id && b.running)
      .reduce((sum, b) => sum + buildingDef(scenario, b.type)!.workers, 0);
    expect(workers, `${at}: ${id} workers`).toBeLessThanOrEqual(
      state.cities[id]!.stats.population,
    );
  }

  // RULE-060, RULE-031: running buildings stand on their own plot, one per tile.
  const map = mapOf(scenario);
  const cells = new Set<string>();
  for (const b of state.buildings) {
    if (b.running)
      expect(b.cell, `${at}: ${b.id} runs in storage`).not.toBe(null);
    if (!b.cell) continue;
    const key = `${b.cell.x},${b.cell.y}`;
    expect(cells.has(key), `${at}: two buildings on ${key}`).toBe(false);
    cells.add(key);
    const tile = map.tiles[b.cell.y * map.width + b.cell.x]!;
    expect(tile.plotOf, `${at}: ${b.id} off its plot`).toBe(b.city);
    expect(tile.featureId, `${at}: ${b.id} on a feature`).toBe(null);
  }

  // Lot and building ids never collide, and all come from the counter.
  const ids = [...state.lots, ...state.buildings].map((x) => x.id);
  expect(new Set(ids).size, `${at}: duplicate ids`).toBe(ids.length);
  for (const id of ids) {
    expect(Number(id.slice(1)), `${at}: ${id}`).toBeLessThan(
      state.nextBuilding,
    );
  }

  // RULE-051, RULE-053: bids only on open lots, in range, only in an auction.
  for (const [lot, bids] of Object.entries(state.bids)) {
    if (Object.keys(bids).length === 0) continue;
    // A game ended mid-auction keeps its sealed bids; the lots never
    // resolve (RULE-053, RULE-091).
    expect(["auction", "ended"], `${at}: bids outside the auction`).toContain(
      state.phase,
    );
    expect(
      state.lots.some((l) => l.id === lot),
      `${at}: bid on ${lot}`,
    ).toBe(true);
    for (const n of Object.values(bids)) {
      expect(n).toBeGreaterThanOrEqual(scenario.auction.minBid);
    }
  }

  // RULE-052: ready only in auction and build.
  if (state.phase !== "auction" && state.phase !== "build") {
    for (const [id, c] of Object.entries(state.cities)) {
      expect(c.ready, `${at}: ${id} ready in ${state.phase}`).toBe(false);
    }
  }
}

// About 5 s each on a laptop; a busy CI runner can take several times that.
describe.each(SCENARIOS)(
  "random play on %s",
  { timeout: 120_000 },
  (_name, scenario) => {
    it("keeps the invariants and replays from the stored log (RULE-004)", () => {
      for (let seed = 1; seed <= 15; seed++) {
        const { state, log } = simulate(scenario, seed, 600);
        const stored = JSON.parse(JSON.stringify(log)) as GameEvent[];
        // toEqual tells 0 from -0, which JSON cannot carry.
        expect(replay(scenario, seed, stored), `seed ${seed}`).toEqual(state);
      }
    });

    it("is deterministic (RULE-002)", () => {
      expect(simulate(scenario, 7, 300)).toEqual(simulate(scenario, 7, 300));
    });
  },
);
