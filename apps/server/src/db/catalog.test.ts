// Event catalog tests: npm test
// No database except for the seed check, which uses an in-memory PGlite like db.test.ts.

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  actorTypes,
  eventActors,
  eventPayloads,
  eventTypes,
  outcomes,
  phases,
} from "@cs/shared/catalog";
import { parseEvent } from "./log";
import {
  actorTypeEnum,
  events,
  outcomeEnum,
  phaseEnum,
} from "./drizzle-schema";
import { createTestDb, type TestDb } from "./helpers";
import { seed } from "./seed";

const participant = "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

// A valid player event; pass overrides for the field under test
const event = (overrides: Record<string, unknown> = {}) => ({
  type: "auction.bid_changed",
  server_timestamp: new Date(),
  game_id: 1,
  round: 1,
  phase: "auction",
  team_id: 1,
  participant_id: participant,
  teacher_id: null,
  actor_type: "player",
  outcome: "applied",
  error_code: null,
  client_action_id: "a1",
  payload: {
    team: "red",
    lot: "lot-1",
    resource: "cash",
    before: 100,
    after: 150,
    delta: 50,
    requested: 150,
  },
  ...overrides,
});

const system = {
  actor_type: "system",
  participant_id: null,
  client_action_id: null,
};

describe("catalog", () => {
  test("covers every type in the spec", () => {
    for (const type of [
      "auction.bid_changed",
      "auction.ready_set",
      "auction.lot_added",
      "auction.lot_won",
      "auction.lot_unsold",
      "building.placed",
      "building.removed",
      "building.toggled",
      "trade.gift_sent",
      "production.building_ran",
      "round.city_stats",
      "round.snapshot",
      "phase.advanced",
      "round.ended",
      "game.started",
      "game.paused",
      "game.resumed",
      "game.ended",
    ]) {
      expect(type in eventPayloads, `missing ${type}`).toBeTruthy();
    }
    expect(eventTypes.some((t) => t.startsWith("teacher."))).toBeTruthy();
  });

  test("notification reads are not logged (EVT-002)", () => {
    expect("trade.notification_read" in eventPayloads).toBe(false);
  });

  // EVENTS.md section 4; SPEC-GUIDELINES section 9 step 2
  test("the database enums use the catalog's values", () => {
    expect(phaseEnum.enumValues).toEqual([...phases]);
    expect(actorTypeEnum.enumValues).toEqual([...actorTypes]);
    expect(outcomeEnum.enumValues).toEqual([...outcomes]);
  });

  test("enumerations match docs/agents/EVENTS.md section 4", () => {
    expect([...phases]).toEqual([
      "lobby",
      "auction",
      "build",
      "resolve",
      "ended",
    ]);
    expect([...actorTypes]).toEqual(["player", "teacher", "system"]);
    expect([...outcomes]).toEqual(["applied", "rejected"]);
  });

  test("every event type has an actor list", () => {
    expect(Object.keys(eventActors).sort()).toEqual([...eventTypes].sort());
  });

  test("a valid event parses", () => {
    expect(parseEvent(event()).type).toBe("auction.bid_changed");
  });

  test("unknown types are rejected", () => {
    expect(() => parseEvent(event({ type: "bid_placed" }))).toThrow();
  });

  test("payload is checked against its type", () => {
    expect(() => parseEvent(event({ payload: { lot: "lot-1" } }))).toThrow();
  });

  test("bid delta must equal after - before", () => {
    expect(() =>
      parseEvent(
        event({
          payload: {
            team: "red",
            lot: "lot-1",
            resource: "cash",
            before: 100,
            after: 150,
            delta: -50,
            requested: 150,
          },
        }),
      ),
    ).toThrow(/delta must equal/);
  });
});

describe("payloads match docs/agents/EVENTS.md", () => {
  const parse = (type: keyof typeof eventPayloads, payload: unknown) =>
    eventPayloads[type].parse(payload);

  test("game.started takes a scenario id string, a uint32 seed and at", () => {
    const valid = { scenario: "lc2-default", seed: 42, at: 1000 };
    expect(parse("game.started", valid)).toEqual(valid);
    expect(() => parse("game.started", { ...valid, scenario: 1 })).toThrow();
    expect(() => parse("game.started", { ...valid, seed: -1 })).toThrow();
    expect(() =>
      parse("game.started", { scenario: "lc2-default", seed: 42 }),
    ).toThrow();
  });

  test("game.ended only accepts the spec's reasons", () => {
    expect(parse("game.ended", { reason: "teacher", at: 1 })).toBeTruthy();
    expect(
      parse("game.ended", { reason: "resources_exhausted", at: 1 }),
    ).toBeTruthy();
    expect(() => parse("game.ended", { reason: "other", at: 1 })).toThrow();
  });

  test("game.paused and game.resumed need at", () => {
    expect(parse("game.paused", { at: 1 })).toEqual({ at: 1 });
    expect(parse("game.resumed", { at: 1 })).toEqual({ at: 1 });
    expect(() => parse("game.paused", {})).toThrow();
    expect(() => parse("game.resumed", {})).toThrow();
  });

  test("phase.advanced needs real phases, round and at", () => {
    const valid = { from: "lobby", to: "auction", round: 1, at: 1 };
    expect(parse("phase.advanced", valid)).toEqual(valid);
    expect(() => parse("phase.advanced", { ...valid, from: null })).toThrow();
    expect(() => parse("phase.advanced", { ...valid, round: 0 })).toThrow();
    expect(() =>
      parse("phase.advanced", { from: "lobby", to: "auction" }),
    ).toThrow();
  });

  test("trade.gift_sent uses city ids and drops the trade id", () => {
    const valid = {
      fromTeam: "red",
      toTeam: "blue",
      resource: "cash",
      amount: 5,
      fromBefore: 10,
      toBefore: 0,
    };
    expect(parse("trade.gift_sent", { ...valid, trade: "t1" })).toEqual(valid);
    expect(() => parse("trade.gift_sent", { ...valid, fromTeam: 1 })).toThrow();
  });

  test("auction.lot_won and lot_unsold name teams by city id", () => {
    const won = {
      lot: "lot-1",
      team: "red",
      buildingType: "farm",
      resource: "cash",
      amount: 5,
      resourcesBefore: { cash: 10 },
      resourcesAfter: { cash: 5 },
    };
    expect(parse("auction.lot_won", won)).toEqual(won);
    expect(() => parse("auction.lot_won", { ...won, team: 1 })).toThrow();
    const unsold = {
      lot: "lot-1",
      buildingType: "farm",
      resource: "cash",
      cost: 1,
      tiedTeams: ["red", "blue"],
      reason: "tie",
    };
    expect(parse("auction.lot_unsold", unsold)).toEqual(unsold);
    expect(() =>
      parse("auction.lot_unsold", { ...unsold, tiedTeams: [1, 2] }),
    ).toThrow();
  });

  test("auction.lot_added carries the RNG state", () => {
    const lot = { lot: "lot-1", buildingType: "farm", resource: "cash" };
    expect(parse("auction.lot_added", { ...lot, rng: 7 })).toBeTruthy();
    expect(() => parse("auction.lot_added", lot)).toThrow();
  });

  test("round.city_stats needs a team and pollution", () => {
    const stats = {
      resources: { cash: 1 },
      population: 1,
      happiness: 1,
      pollution: 0,
    };
    const valid = {
      team: "red",
      before: stats,
      after: stats,
      happinessFactor: 1,
      populationFactor: 1,
      stopped: [],
    };
    expect(parse("round.city_stats", valid)).toEqual(valid);
    expect(() =>
      parse("round.city_stats", { ...valid, team: undefined }),
    ).toThrow();
    const { pollution: _pollution, ...noPollution } = stats;
    expect(() =>
      parse("round.city_stats", { ...valid, after: noPollution }),
    ).toThrow();
  });
});

describe("envelope: round and phase", () => {
  test("round must be at least 1", () => {
    expect(() => parseEvent(event({ round: 0 }))).toThrow();
  });

  test("phase is required", () => {
    expect(() => parseEvent(event({ phase: null }))).toThrow();
  });
});

describe("envelope: who", () => {
  test("participant events need participant_id", () => {
    expect(() => parseEvent(event({ participant_id: null }))).toThrow();
  });

  // EVT-005
  test("player events need team_id", () => {
    expect(() => parseEvent(event({ team_id: null }))).toThrow(/team_id/);
  });

  // EVT-028: EVENTS.md section 5, Actor column
  test("an applied event must come from an actor its type allows", () => {
    const teacher = {
      actor_type: "teacher",
      participant_id: null,
      teacher_id: "user_abc",
      team_id: null,
    };
    // round.ended is system even though a teacher's advancePhase produced it
    const roundEnded = { type: "round.ended", payload: { round: 1 } };
    expect(() => parseEvent(event({ ...roundEnded, ...teacher }))).toThrow(
      /actor_type/,
    );
    // game.ended: teacher for reason teacher, system for resources_exhausted (RULE-090, RULE-091)
    const ended = { type: "game.ended", team_id: null };
    expect(
      parseEvent(
        event({ ...ended, ...teacher, payload: { reason: "teacher", at: 1 } }),
      ),
    ).toBeTruthy();
    expect(
      parseEvent(
        event({
          ...ended,
          ...system,
          payload: { reason: "resources_exhausted", at: 1 },
        }),
      ),
    ).toBeTruthy();
    // EVT-029: the reason fixes the actor
    expect(() =>
      parseEvent(
        event({
          ...ended,
          ...teacher,
          payload: { reason: "resources_exhausted", at: 1 },
        }),
      ),
    ).toThrow(/needs actor_type system/);
    expect(() =>
      parseEvent(
        event({ ...ended, ...system, payload: { reason: "teacher", at: 1 } }),
      ),
    ).toThrow(/needs actor_type teacher/);
  });

  test("a rejected attempt from a forbidden actor is still loggable (EVT-003)", () => {
    const gift = {
      type: "trade.gift_sent",
      actor_type: "teacher",
      participant_id: null,
      teacher_id: "user_abc",
      team_id: null,
      outcome: "rejected",
      error_code: "FORBIDDEN",
      payload: {
        fromTeam: "red",
        toTeam: "blue",
        resource: "lumber",
        amount: 1,
        fromBefore: 4,
        toBefore: 4,
      },
    };
    expect(parseEvent(event(gift)).outcome).toBe("rejected");
    expect(() =>
      parseEvent(event({ ...gift, outcome: "applied", error_code: null })),
    ).toThrow();
  });

  test("system events have no participant_id and no teacher_id", () => {
    const roundEnded = {
      type: "round.ended",
      team_id: null,
      payload: { round: 1 },
    };
    expect(parseEvent(event({ ...roundEnded, ...system }))).toBeTruthy();
    expect(() =>
      parseEvent(
        event({ ...roundEnded, ...system, participant_id: participant }),
      ),
    ).toThrow();
    expect(() =>
      parseEvent(event({ ...roundEnded, ...system, teacher_id: "user_abc" })),
    ).toThrow("system events have no teacher_id");
  });

  test("teacher events need teacher_id, not participant_id", () => {
    const lock = {
      type: "teacher.room_locked",
      team_id: null,
      payload: { before: false, after: true },
    };
    expect(
      parseEvent(
        event({
          ...lock,
          actor_type: "teacher",
          participant_id: null,
          teacher_id: "user_abc",
        }),
      ),
    ).toBeTruthy();
    expect(() =>
      parseEvent(
        event({ ...lock, actor_type: "teacher", participant_id: null }),
      ),
    ).toThrow();
  });
});

describe("envelope: rejected attempts", () => {
  const rejected = { outcome: "rejected", error_code: "NOT_ENOUGH_RESOURCES" };

  test("rejected needs an error_code, applied must not have one", () => {
    expect(() => parseEvent(event({ outcome: "rejected" }))).toThrow();
    expect(() => parseEvent(event({ error_code: "X" }))).toThrow();
  });

  test("rejected bid keeps before === after and records the attempt in requested", () => {
    const payload = {
      team: "red",
      lot: "lot-1",
      resource: "cash",
      before: 100,
      after: 100,
      delta: 0,
      requested: 9999,
    };
    expect(parseEvent(event({ ...rejected, payload })).outcome).toBe(
      "rejected",
    );
  });

  test("rejected event that changed state is refused", () => {
    expect(() => parseEvent(event({ ...rejected }))).toThrow(/changed state/);
  });

  test("rejected ready_set cannot change ready", () => {
    const base = { type: "auction.ready_set", ...rejected };
    expect(
      parseEvent(
        event({ ...base, payload: { team: "red", ready: true, before: true } }),
      ),
    ).toBeTruthy();
    expect(() =>
      parseEvent(
        event({
          ...base,
          payload: { team: "red", ready: true, before: false },
        }),
      ),
    ).toThrow(/changed state/);
  });

  test("toggle applied must agree with outcome", () => {
    const toggle = (applied: boolean, after: boolean) => ({
      type: "building.toggled",
      payload: { team: "red", building: "b1", before: false, after, applied },
    });
    expect(parseEvent(event(toggle(true, true)))).toBeTruthy();
    expect(
      parseEvent(event({ ...toggle(false, false), ...rejected })),
    ).toBeTruthy();
    expect(() =>
      parseEvent(event({ ...toggle(true, false), ...rejected })),
    ).toThrow(/disagrees/);
  });
});

describe("system events with reasons", () => {
  const ran = (payload: Record<string, unknown>) =>
    event({
      ...system,
      type: "production.building_ran",
      phase: "resolve",
      payload: {
        team: "red",
        building: "b1",
        buildingType: "mine",
        inputs: {},
        outputs: {},
        feature: "hills",
        natureBefore: { coal: 10 },
        natureAfter: { coal: 10 },
        ...payload,
      },
    });

  test("a building that ran logs inputs and outputs", () => {
    expect(
      parseEvent(
        ran({
          inputs: { coal: 2 },
          outputs: { power: 5 },
          natureAfter: { coal: 8 },
        }),
      ),
    ).toBeTruthy();
  });

  test("a skipped building logs why and has no inputs, outputs or nature change", () => {
    expect(parseEvent(ran({ skipReason: "no_workers" }))).toBeTruthy();
    expect(() =>
      parseEvent(ran({ skipReason: "no_workers", outputs: { power: 5 } })),
    ).toThrow(/a skipped building/);
  });

  test("lot_unsold needs a reason", () => {
    const unsold = (payload: Record<string, unknown>) =>
      event({
        ...system,
        type: "auction.lot_unsold",
        team_id: null,
        payload: {
          lot: "lot-1",
          buildingType: "farm",
          resource: "cash",
          cost: 0,
          ...payload,
        },
      });
    expect(
      parseEvent(unsold({ tiedTeams: [], reason: "no_bids" })),
    ).toBeTruthy();
    expect(() => parseEvent(unsold({ tiedTeams: [] }))).toThrow();
  });
});

describe("seed", () => {
  // Made in beforeAll like db.test.ts: opening the database is setup, not
  // what the test checks, so it doesn't count against the test's time limit.
  let db: TestDb;
  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => {
    await db?.$client.close();
  });

  test("every seeded event row passes parseEvent", async () => {
    await seed(db);
    const rows = await db.select().from(events);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      // seq, version and schema_version are row columns, not part of the envelope parseEvent checks
      expect(parseEvent(row).type).toBe(row.type);
    }
  });
});
