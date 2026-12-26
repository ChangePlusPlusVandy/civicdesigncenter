// The engine's side of docs/agents/EVENTS.md: what its events carry. Each test name
// starts with the EVT id it checks. The server's log of these events is
// covered in apps/server/src/conformance/events.test.ts.

import { describe, expect, it } from "vitest";
import { applyEvent } from "./apply.ts";
import { reduce } from "./reduce.ts";
import { replay } from "./replay.ts";
import { createInitialState } from "./state.ts";
import {
  AT,
  SEED,
  by,
  byTeacher,
  cellOf,
  gift,
  lifecycle,
  lobby,
  playing,
  run,
  scenario,
} from "./test-helpers.ts";
import type { Action, GameEvent, GameState } from "./types.ts";

// Three rounds with a running farm, gifts and a teacher adjustment.
function threeRounds(): { states: GameState[]; events: GameEvent[] } {
  const states = [lobby()];
  const events: GameEvent[] = [];
  const step = (make: (s: GameState) => Action) => {
    const result = run(states.at(-1)!, make(states.at(-1)!));
    states.push(result.state);
    events.push(...result.events);
  };
  const advance = () => step(() => lifecycle("advancePhase"));
  step(() => lifecycle("startGame"));
  for (let round = 1; round <= 3; round++) {
    step(() => gift("green", "copper", 1));
    advance(); // build
    if (round === 1) {
      step(() =>
        byTeacher({
          type: "grantBuilding",
          payload: {
            city: "red",
            buildingType: "farm",
            cell: cellOf("red", null),
          },
        }),
      );
      step((s) =>
        by("red", {
          type: "toggleBuilding",
          payload: { building: s.buildings[0]!.id },
        }),
      );
    }
    advance(); // resolve
    step(() =>
      byTeacher({
        type: "adjustCity",
        payload: { city: "blue", key: "pollution", value: round * 4 },
      }),
    );
    advance(); // next round's auction
  }
  return { states, events };
}

describe("event payloads (EVENTS.md)", () => {
  it("EVT-007: every round ends with one full round.snapshot of the state", () => {
    const { states, events } = threeRounds();
    const snapshots = events.filter((e) => e.type === "round.snapshot");
    expect(snapshots).toHaveLength(3);

    // Each resolution's snapshot is the state it left: every city, feature,
    // building and lot.
    let seen = 0;
    for (let i = 1; i < states.length; i++) {
      if (states[i - 1]!.phase !== "build" || states[i]!.phase !== "resolve") {
        continue;
      }
      const state = states[i]!;
      const snapshot = snapshots[seen++]!;
      expect(snapshot.payload).toEqual({
        teams: Object.entries(state.cities).map(([team, c]) => ({
          team,
          resources: c.resources,
          ...c.stats,
        })),
        features: Object.entries(state.features).map(([feature, f]) => ({
          feature,
          stocks: f.stocks,
        })),
        ownedFactories: state.buildings,
        publicFactories: state.lots,
      });
    }
    expect(seen).toBe(3);
    expect(snapshots[0]!.payload.teams).toHaveLength(scenario.cities.length);
    expect(snapshots[0]!.payload.features).toHaveLength(
      scenario.features.length,
    );
    expect(snapshots[0]!.payload.ownedFactories).toHaveLength(1);
  });

  it("EVT-021: an applied gift leaves fromBefore − amount and toBefore + amount, with no trade id", () => {
    let state = playing();
    for (const [to, resource, amount] of [
      ["green", "clay", 3],
      ["green", "clay", 1],
      ["blue", "food", 4],
    ] as const) {
      const before = state;
      const result = run(state, gift(to, resource, amount));
      const [event] = result.events;
      expect(event!.type).toBe("trade.gift_sent");
      const p = (event as Extract<GameEvent, { type: "trade.gift_sent" }>)
        .payload;
      expect(p.fromBefore).toBe(before.cities.red!.resources[resource]);
      expect(p.toBefore).toBe(before.cities[to]!.resources[resource]);
      state = result.state;
      expect(state.cities.red!.resources[resource]).toBe(
        p.fromBefore - p.amount,
      );
      expect(state.cities[to]!.resources[resource]).toBe(p.toBefore + p.amount);
      expect(Object.keys(p).some((k) => /id$/i.test(k))).toBe(false);
    }
    // A rejected gift changes nothing; the server logs it with the same
    // values before and after (apps/server conformance).
    const refused = reduce(scenario, state, gift("green", "clay", 99));
    expect(refused).toMatchObject({ ok: false });
  });

  it("EVT-035: the applied events alone rebuild the state; game.started names the scenario and seed", () => {
    const { states, events } = threeRounds();
    // The log is stored as JSON, without the teams table or anything else.
    const stored = JSON.parse(JSON.stringify(events)) as GameEvent[];
    const started = stored.find((e) => e.type === "game.started")!;
    expect(started.payload).toEqual({
      scenario: scenario.id,
      seed: SEED,
      at: AT,
    });
    const { seed } = started.payload as { seed: number };
    expect(replay(scenario, seed, stored)).toEqual(states.at(-1));

    // A log for another seed is refused, not silently replayed (apply.ts).
    expect(() => replay(scenario, seed + 1, stored)).toThrow(/seed/);

    // Moderation events change server rows only: the engine has no case for
    // them, so they cannot be replayed into the state.
    const initial = createInitialState(scenario, seed);
    for (const type of [
      "teacher.team_assigned",
      "teacher.player_kicked",
      "teacher.player_renamed",
      "teacher.seat_reset",
      "teacher.room_locked",
    ]) {
      const moderation = { type, payload: {} } as unknown as GameEvent;
      expect(() => applyEvent(initial, moderation), type).toThrow(
        /unknown event/,
      );
    }
  });
});
