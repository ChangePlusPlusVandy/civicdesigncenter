import { describe, expect, it } from "vitest";
import {
  createInitialState,
  project,
  reduce,
  type Action,
  type GameState,
} from "@cs/engine";
import { ScenarioSchema, type GameEventRow, type RoomInfo } from "@cs/shared";
import lc2 from "../../../../../../scenarios/lc2-default.json";
import { describeEvent, mergeEvents, olderThan, type LogContext } from "./log";
import { bidOutcome, readiness, roundChange, spreadOut } from "./round";

const scenario = ScenarioSchema.parse(lc2);

type Intent = Action extends infer A
  ? A extends Action
    ? Omit<A, "actor" | "at">
    : never
  : never;

function run(state: GameState, intent: Intent, city?: string): GameState {
  const result = reduce(scenario, state, {
    ...intent,
    actor: city
      ? { kind: "player", participantId: "p", cityId: city }
      : { kind: "teacher", teacherId: "t" },
    at: 1,
  } as Action);
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}
const go = (type: "startGame" | "advancePhase"): Intent => ({
  type,
  payload: {},
});
const started = () => run(createInitialState(scenario, 7), go("startGame"));

describe("bidOutcome", () => {
  it("matches what closing the bids does, also while paused", () => {
    let state = started();
    const lot = state.lots[0]!.id;
    for (const [city, amount] of [
      ["red", 3],
      ["blue", 3],
      ["pink", 2],
    ] as const) {
      state = run(state, { type: "placeBid", payload: { lot, amount } }, city);
    }
    const seen = project(scenario, state, { kind: "teacher" });
    expect(bidOutcome(scenario, { ...seen, paused: true })).toEqual(
      run(state, go("advancePhase")).lotResults,
    );
    expect(bidOutcome(scenario, seen)[0]).toMatchObject({
      result: "tie",
      tiedCities: ["blue", "red"],
    });
  });

  it("is empty outside the auction", () => {
    const build = run(started(), go("advancePhase"));
    expect(bidOutcome(scenario, build)).toEqual([]);
  });
});

describe("roundChange", () => {
  it("adds up to the difference the whole round made", () => {
    let state = run(started(), go("advancePhase"));
    const grant = (buildingType: string, x: number, y: number) => {
      state = run(state, {
        type: "grantBuilding",
        payload: { city: "red", buildingType, cell: { x, y } },
      });
      state = run(state, {
        type: "toggleBuilding",
        payload: { building: state.buildings.at(-1)!.id },
      });
    };
    grant("clay-mine", 2, 2);
    grant("lumber-camp", 1, 2);
    state = run(state, {
      type: "adjustFeature",
      payload: { feature: "lake", stock: "pollution", value: 40 },
    });
    const after = run(state, go("advancePhase"));
    for (const id of Object.keys(state.cities)) {
      const change = roundChange(after.report!, id);
      const flat = (s: GameState) => ({
        ...s.cities[id]!.resources,
        ...s.cities[id]!.stats,
      });
      const [a, b] = [flat(state), flat(after)] as Record<string, number>[];
      for (const key of Object.keys(a!)) {
        expect([id, key, change[key]]).toEqual([id, key, b![key]! - a![key]!]);
      }
    }
  });
});

const room = (teams: (string | null)[]): RoomInfo => ({
  roomCode: "ABCD",
  locked: false,
  counts: Object.fromEntries(
    [...new Set(teams)].map((t) => [
      t ?? "",
      teams.filter((x) => x === t).length,
    ]),
  ),
  players: teams.map((city, i) => ({
    participantId: `p${i}`,
    username: `Player ${i}`,
    city,
    connected: true,
  })),
});

describe("players", () => {
  it("counts readiness only for cities with players", () => {
    const state = run(
      started(),
      { type: "setReady", payload: { ready: true } },
      "red",
    );
    expect(readiness(state, room(["red", "blue", null]))).toEqual({
      ready: 1,
      total: 2,
      waiting: ["blue"],
    });
  });

  it("spreads players without a team over the smallest teams", () => {
    const plan = spreadOut(room(["red", "red", null, null, null]), [
      "red",
      "green",
    ]);
    expect(plan.map((p) => p.city)).toEqual(["green", "green", "red"]);
  });
});

describe("log", () => {
  const ctx: LogContext = {
    scenario,
    playerName: (id) => (id === "p1" ? "Maya" : null),
    typeOf: (id) => (id === "b1" ? "farm" : undefined),
    hideBids: false,
  };
  const row = (over: Partial<GameEventRow>): GameEventRow => ({
    seq: 1,
    type: "auction.bid_changed",
    outcome: "applied",
    errorCode: null,
    actorType: "player",
    participant: "p1",
    city: "red",
    round: 1,
    phase: "auction",
    at: "2026-01-01T00:00:00Z",
    payload: { team: "red", lot: "b1", resource: "clay", before: 0, after: 3 },
    ...over,
  });

  it("writes a bid as a sentence, without the amount while bids are hidden", () => {
    expect(describeEvent(row({}), ctx)).toBe(
      "Maya (Red City) bid 3 clay on Farm",
    );
    expect(describeEvent(row({}), { ...ctx, hideBids: true })).toBe(
      "Maya (Red City) changed a bid",
    );
  });

  it("describes rejected attempts and players who left", () => {
    const rejected = row({ outcome: "rejected", participant: "gone" });
    expect(describeEvent(rejected, ctx)).toBe(
      "A student in Red City tried to bid",
    );
  });

  it("survives unknown types and broken payloads", () => {
    expect(describeEvent(row({ type: "new.thing" }), ctx)).toBe("new thing");
    expect(
      describeEvent(row({ type: "round.city_stats", payload: {} }), ctx),
    ).toBe("round city stats");
  });

  it("pages back and merges without doubles", () => {
    expect(olderThan(501)).toBe(300); // Events 301 – 500.
    expect(olderThan(5)).toBe(0);
    const seqs = mergeEvents(
      [row({ seq: 3 }), row({ seq: 4 })],
      [row({ seq: 2 }), row({ seq: 3 })],
    ).map((e) => e.seq);
    expect(seqs).toEqual([2, 3, 4]);
  });
});
