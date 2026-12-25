// The pipeline's guarantees: the per-game lock, the conditional snapshot
// update, de-duplication, can(), rejected-attempt logging and rehydration
// (ARCHITECTURE §4, §7). Calls the action handler directly on an in-memory
// database; pipeline.test.ts covers the same pipeline over real sockets.

import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { GameState } from "@cs/engine";
import type { ActionReply } from "@cs/shared";
import {
  events,
  game_roles,
  games,
  players,
  snapshots,
  teams,
} from "../db/drizzle-schema.ts";
import { createTestDb, type TestDb } from "../db/helpers.ts";
import { hashToken } from "../db/tokens.ts";
import type { Db, SocketSession } from "../realtime/index.ts";
import { ActiveGames } from "./active-games.ts";
import { createTestGame, type TestGame } from "./test-game.ts";
import { actionPipeline } from "./pipeline.ts";

type PlayerSession = Extract<SocketSession, { kind: "player" }>;

const NOW = 1_800_000_000_000;

let db: TestDb;
const getDb = (): Db => db;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.$client.close();
});

// A fresh demo game (lumber 4 in every city) with its own pipeline.
async function setup() {
  const demo = await createTestGame(db, "secret");
  const [row] = await db
    .select({ id: games.game_id })
    .from(games)
    .where(eq(games.room_code, demo.roomCode));
  const gameId = row!.id;
  const activeGames = new ActiveGames(getDb);
  const broadcasts: number[] = [];
  const handler = actionPipeline({
    getDb,
    games: activeGames,
    broadcast: (_id, _state, version) => broadcasts.push(version),
    now: () => NOW,
  });
  const send = (session: SocketSession, raw: unknown) =>
    new Promise<ActionReply>((resolve) =>
      handler(session, raw, (reply) => resolve(reply as ActionReply)),
    );
  return { demo, gameId, activeGames, broadcasts, send };
}

async function sessionOf(
  demo: TestGame,
  cityId: string,
): Promise<PlayerSession> {
  const seat = demo.seats.find((s) => s.cityId === cityId)!;
  const tokenHash = hashToken(seat.token);
  const [row] = await db
    .select({
      gameId: players.game_id,
      participantId: players.participant_id,
      teamId: players.team_id,
      role: players.role,
      cityId: teams.city_key,
    })
    .from(players)
    .innerJoin(teams, eq(teams.team_id, players.team_id))
    .where(eq(players.token_hash, tokenHash));
  return { kind: "player", ...row!, tokenHash };
}

const gift = (clientActionId: string, amount = 1, to = "green") => ({
  clientActionId,
  type: "giftResource",
  payload: { to, resource: "lumber", amount },
});

// createTestGame logs the start of the game first, without a client action
// id. These tests are about the actions after that, so eventsOf drops those
// rows and counts seq from the first action.
const eventsOf = async (gameId: number) => {
  const rows = await db
    .select()
    .from(events)
    .where(eq(events.game_id, gameId))
    .orderBy(asc(events.seq));
  const actions = rows.filter((row) => row.client_action_id !== null);
  const started = rows.length - actions.length;
  return actions.map((row) => ({ ...row, seq: row.seq - started }));
};

async function snapshotOf(gameId: number) {
  const [row] = await db
    .select()
    .from(snapshots)
    .where(eq(snapshots.game_id, gameId));
  return { version: row!.version, state: row!.state as GameState };
}

describe("per-game mutex (ARCH-011)", () => {
  it("serializes concurrent actions: no lost update, versions increase", async () => {
    const { demo, gameId, broadcasts, send } = await setup();
    const red = await sessionOf(demo, "red");
    const blue = await sessionOf(demo, "blue");

    const replies = await Promise.all([
      send(red, gift("c-1")),
      send(blue, gift("c-2")),
      send(red, gift("c-3")),
      send(blue, gift("c-4")),
    ]);

    // Each action saw the previous one's state, so all four applied.
    expect(replies).toEqual(
      [1, 2, 3, 4].map((v) => ({ ok: true, version: v })),
    );
    expect(broadcasts).toEqual([1, 2, 3, 4]);
    const snap = await snapshotOf(gameId);
    expect(snap.version).toBe(4);
    expect(snap.state.cities.red?.resources.lumber).toBe(2);
    expect(snap.state.cities.blue?.resources.lumber).toBe(2);
    expect(snap.state.cities.green?.resources.lumber).toBe(8);
    const rows = await eventsOf(gameId);
    expect(rows.map((r) => [r.seq, r.version])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
    ]);
  });
});

describe("games.phase and games.paused (ARCH-055)", () => {
  it("copies the snapshot's phase and paused flag with an accepted action", async () => {
    const { demo, gameId, send } = await setup();
    await db
      .update(games)
      .set({ phase: "lobby", paused: true })
      .where(eq(games.game_id, gameId));
    const red = await sessionOf(demo, "red");

    expect(await send(red, gift("p-1"))).toEqual({ ok: true, version: 1 });

    const [row] = await db
      .select({ phase: games.phase, paused: games.paused })
      .from(games)
      .where(eq(games.game_id, gameId));
    expect(row).toEqual({ phase: "auction", paused: false });
  });
});

describe("conditional snapshot update (ARCH-013)", () => {
  it("retries on the reloaded state when the version moved", async () => {
    const { demo, gameId, activeGames, send } = await setup();
    const red = await sessionOf(demo, "red");
    expect(await send(red, gift("v-1"))).toEqual({ ok: true, version: 1 });

    // Another writer moves the snapshot to version 2 behind the in-memory
    // copy, which still holds version 1.
    const written = await snapshotOf(gameId);
    written.state.cities.red!.resources.lumber = 10;
    await db
      .update(snapshots)
      .set({ version: 2, state: written.state })
      .where(eq(snapshots.game_id, gameId));
    expect((await activeGames.get(gameId))?.version).toBe(1);

    // The first try conflicts and writes nothing; the retry applies on the
    // reloaded version-2 state.
    expect(await send(red, gift("v-2"))).toEqual({ ok: true, version: 3 });
    const snap = await snapshotOf(gameId);
    expect(snap.version).toBe(3);
    expect(snap.state.cities.red?.resources.lumber).toBe(9);
    const rows = await eventsOf(gameId);
    expect(rows.map((r) => [r.seq, r.version, r.client_action_id])).toEqual([
      [1, 1, "v-1"],
      [2, 3, "v-2"],
    ]);
    expect(rows[1]!.payload).toMatchObject({ fromBefore: 10 });
  });

  it("checks the version for a rejected attempt too", async () => {
    const { demo, gameId, activeGames, send } = await setup();
    const red = await sessionOf(demo, "red");
    await activeGames.get(gameId);
    await db
      .update(snapshots)
      .set({ version: 5 })
      .where(eq(snapshots.game_id, gameId));

    expect(await send(red, gift("v-3", 99))).toEqual({
      ok: false,
      code: "NOT_ENOUGH_RESOURCES",
    });
    const rows = await eventsOf(gameId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ version: 5, outcome: "rejected" });
  });

  it("acks INTERNAL when the version keeps moving", async () => {
    const { demo, gameId, send } = await setup();
    const red = await sessionOf(demo, "red");
    // Every load sees a version the update then misses.
    const stale = new ActiveGames(getDb);
    const real = stale.get.bind(stale);
    stale.get = async (id) => {
      const game = await real(id);
      return game && { ...game, version: game.version - 1 };
    };
    const handler = actionPipeline({
      getDb,
      games: stale,
      broadcast: () => {},
    });
    const reply = await new Promise((resolve) =>
      handler(red, gift("v-4"), resolve),
    );
    expect(reply).toEqual({ ok: false, code: "INTERNAL" });
    expect(await eventsOf(gameId)).toHaveLength(0);
    expect((await snapshotOf(gameId)).version).toBe(0);
    // The pipeline from setup() is unaffected.
    expect(await send(red, gift("v-5"))).toEqual({ ok: true, version: 1 });
  });
});

describe("clientActionId de-duplication (ARCH-012)", () => {
  it("returns the original ack and writes no second event", async () => {
    const { demo, gameId, send } = await setup();
    const red = await sessionOf(demo, "red");
    const first = await send(red, gift("d-1"));
    expect(first).toEqual({ ok: true, version: 1 });
    // A retry, concurrent with another action, after a later action.
    const [retry, other] = await Promise.all([
      send(red, gift("d-1")),
      send(red, gift("d-2")),
    ]);
    expect(retry).toEqual(first);
    expect(other).toEqual({ ok: true, version: 2 });
    expect(await send(red, gift("d-1"))).toEqual(first);

    const rows = await eventsOf(gameId);
    expect(rows.map((r) => r.client_action_id)).toEqual(["d-1", "d-2"]);
    expect((await snapshotOf(gameId)).version).toBe(2);
  });

  it("returns the original rejection for a retried rejected action", async () => {
    const { demo, gameId, send } = await setup();
    const red = await sessionOf(demo, "red");
    const first = await send(red, gift("d-3", 99));
    expect(first).toEqual({ ok: false, code: "NOT_ENOUGH_RESOURCES" });
    expect(await send(red, gift("d-3", 99))).toEqual(first);
    expect(await eventsOf(gameId)).toHaveLength(1);
  });

  it("returns the original result when the retry's payload differs", async () => {
    const { demo, gameId, send } = await setup();
    const red = await sessionOf(demo, "red");
    expect(await send(red, gift("d-5", 1))).toEqual({ ok: true, version: 1 });
    // Same id, another amount and recipient: still the first action.
    expect(await send(red, gift("d-5", 3, "blue"))).toEqual({
      ok: true,
      version: 1,
    });
    const rows = await eventsOf(gameId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toMatchObject({ toTeam: "green", amount: 1 });
    const snap = await snapshotOf(gameId);
    expect(snap.version).toBe(1);
    expect(snap.state.cities.red?.resources.lumber).toBe(3);
  });

  it("is per participant: another player may reuse the id", async () => {
    const { demo, send } = await setup();
    const red = await sessionOf(demo, "red");
    const blue = await sessionOf(demo, "blue");
    expect(await send(red, gift("d-4"))).toEqual({ ok: true, version: 1 });
    expect(await send(blue, gift("d-4"))).toEqual({ ok: true, version: 2 });
  });
});

describe("can() (ARCH-015) and rejected attempts (ARCH-014, EVT-003)", () => {
  it("refuses a role can() does not allow and logs it", async () => {
    const { demo, gameId, send } = await setup();
    const red = { ...(await sessionOf(demo, "red")), role: "observer" };
    expect(await send(red, gift("f-1"))).toEqual({
      ok: false,
      code: "FORBIDDEN",
    });
    const rows = await eventsOf(gameId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      seq: 1,
      version: 0,
      type: "trade.gift_sent",
      outcome: "rejected",
      error_code: "FORBIDDEN",
      actor_type: "player",
      participant_id: red.participantId,
      team_id: red.teamId,
      client_action_id: "f-1",
      payload: { fromTeam: "red", toTeam: "green", fromBefore: 4 },
    });
    expect((await snapshotOf(gameId)).version).toBe(0);
  });

  it("refuses an action that waited while its player was kicked", async () => {
    const { demo, gameId, send } = await setup();
    const red = await sessionOf(demo, "red");
    const first = send(await sessionOf(demo, "blue"), gift("k-1"));
    const waiting = send(red, gift("k-2"));
    red.revoked = true; // what disconnectPlayer does to a live socket
    expect(await first).toEqual({ ok: true, version: 1 });
    expect(await waiting).toEqual({ ok: false, code: "FORBIDDEN" });
    expect((await snapshotOf(gameId)).version).toBe(1);
  });

  it("refuses a teacher who does not own the game (ARCH-041)", async () => {
    const { gameId, send } = await setup();
    const stranger = { kind: "teacher", gameId, teacherId: "other" } as const;
    for (const [type, payload] of [
      ["endGame", {}],
      ["lockRoom", { locked: true }],
    ] as const) {
      const action = { clientActionId: `s-${type}`, type, payload };
      expect(await send(stranger, action)).toEqual({
        ok: false,
        code: "FORBIDDEN",
      });
    }
    expect((await snapshotOf(gameId)).version).toBe(0);
  });

  it("logs a rule rejection in its own transaction", async () => {
    const { demo, gameId, broadcasts, send } = await setup();
    const red = await sessionOf(demo, "red");
    expect(await send(red, gift("r-1", 1, "nowhere"))).toEqual({
      ok: false,
      code: expect.any(String),
    });
    const [row] = await eventsOf(gameId);
    expect(row).toMatchObject({
      outcome: "rejected",
      error_code: expect.any(String),
      payload: { toTeam: "nowhere", toBefore: 0 },
    });
    expect(broadcasts).toEqual([]);
    expect((await snapshotOf(gameId)).version).toBe(0);
  });

  it("does not log refusals that have no event to record (ARCH-019)", async () => {
    const { demo, gameId, send } = await setup();
    const red = await sessionOf(demo, "red");
    expect(await send(red, { type: "giftResource" })).toEqual({
      ok: false,
      code: "INVALID",
    });
    const teamless = { ...red, teamId: null, cityId: null };
    expect(await send(teamless, gift("n-1"))).toEqual({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await send({ kind: "projector", gameId }, gift("n-2"))).toEqual({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(await eventsOf(gameId)).toHaveLength(0);
  });

  // EVT-003 copies the ids an attempt names into the rejected event, so an
  // id with no length limit would let a player write rows of any size.
  it("refuses an intent with an overlong id as invalid and logs nothing", async () => {
    const { demo, gameId, send } = await setup();
    const red = await sessionOf(demo, "red");
    const lot = "b".repeat(900_000);
    expect(
      await send(red, {
        clientActionId: "long-1",
        type: "placeBid",
        payload: { lot, amount: 1 },
      }),
    ).toEqual({ ok: false, code: "INVALID" });
    expect(await eventsOf(gameId)).toHaveLength(0);
  });

  it("refuses and logs every teacher intent from a player", async () => {
    const { demo, gameId, send } = await setup();
    const red = await sessionOf(demo, "red");
    const participant = red.participantId;
    const attempts: [type: string, payload: object, logged: string][] = [
      ["startGame", {}, "game.started"],
      ["advancePhase", {}, "phase.advanced"],
      ["pauseGame", {}, "game.paused"],
      ["resumeGame", {}, "game.resumed"],
      ["endGame", {}, "game.ended"],
      ["addLot", {}, "auction.lot_added"],
      ["removeLot", { lot: "b1" }, "teacher.lot_removed"],
      [
        "grantBuilding",
        { city: "red", buildingType: "farm" },
        "teacher.building_granted",
      ],
      [
        "adjustCity",
        { city: "red", key: "food", value: 99 },
        "teacher.city_adjusted",
      ],
      [
        "adjustFeature",
        { feature: "nowhere", stock: "fish", value: 9 },
        "teacher.feature_adjusted",
      ],
      ["reset", { what: "cities" }, "teacher.cities_reset"],
      ["reset", { what: "features" }, "teacher.features_reset"],
      ["reset", { what: "buildings" }, "teacher.buildings_cleared"],
      ["assignTeam", { participant, city: "blue" }, "teacher.team_assigned"],
      ["renamePlayer", { participant, name: "Zed" }, "teacher.player_renamed"],
      ["kickPlayer", { participant }, "teacher.player_kicked"],
      ["resetSeat", { participant }, "teacher.seat_reset"],
      ["lockRoom", { locked: true }, "teacher.room_locked"],
    ];
    for (const [i, [type, payload]] of attempts.entries()) {
      expect(
        await send(red, { clientActionId: `t-${i}`, type, payload }),
        type,
      ).toEqual({ ok: false, code: "FORBIDDEN" });
    }
    const rows = await eventsOf(gameId);
    expect(rows.map((r) => r.type)).toEqual(attempts.map(([, , t]) => t));
    for (const row of rows) {
      expect(row).toMatchObject({
        outcome: "rejected",
        error_code: "FORBIDDEN",
        actor_type: "player",
        participant_id: participant,
        teacher_id: null,
        team_id: red.teamId,
      });
    }
    expect((await snapshotOf(gameId)).version).toBe(0);
    const [game] = await db
      .select({ locked: games.locked })
      .from(games)
      .where(eq(games.game_id, gameId));
    expect(game?.locked).toBe(false);
  });

  it("refuses and logs every player intent from the game's teacher", async () => {
    const { gameId, send } = await setup();
    await db
      .insert(game_roles)
      .values({ game_id: gameId, user_id: "owner-1", role: "owner" });
    const teacher: SocketSession = {
      kind: "teacher",
      gameId,
      teacherId: "owner-1",
    };
    const attempts: [type: string, payload: object, logged: string][] = [
      [
        "giftResource",
        { to: "green", resource: "food", amount: 1 },
        "trade.gift_sent",
      ],
      ["placeBid", { lot: "b1", amount: 2 }, "auction.bid_changed"],
      ["clearBid", { lot: "b1" }, "auction.bid_changed"],
      ["setReady", { ready: true }, "auction.ready_set"],
      [
        "placeBuilding",
        { building: "b1", cell: { x: 0, y: 0 } },
        "building.placed",
      ],
    ];
    for (const [i, [type, payload]] of attempts.entries()) {
      expect(
        await send(teacher, { clientActionId: `p-${i}`, type, payload }),
        type,
      ).toEqual({ ok: false, code: "FORBIDDEN" });
    }
    const rows = await eventsOf(gameId);
    expect(rows.map((r) => r.type)).toEqual(attempts.map(([, , t]) => t));
    for (const row of rows) {
      expect(row).toMatchObject({
        outcome: "rejected",
        error_code: "FORBIDDEN",
        actor_type: "teacher",
        participant_id: null,
        teacher_id: "owner-1",
      });
    }
    expect((await snapshotOf(gameId)).version).toBe(0);
  });

  it("logs rejected player intents that name nothing real", async () => {
    const { demo, gameId, send } = await setup();
    const red = await sessionOf(demo, "red");
    const attempts: [type: string, payload: object, logged: string][] = [
      ["placeBid", { lot: "b998", amount: 3 }, "auction.bid_changed"],
      ["clearBid", { lot: "b999" }, "auction.bid_changed"],
      [
        "placeBuilding",
        { building: "b999", cell: { x: 0, y: 0 } },
        "building.placed",
      ],
      ["removeBuilding", { building: "b999" }, "building.removed"],
      ["toggleBuilding", { building: "b999" }, "building.toggled"],
    ];
    for (const [i, [type, payload]] of attempts.entries()) {
      expect(
        await send(red, { clientActionId: `u-${i}`, type, payload }),
      ).toMatchObject({ ok: false });
    }
    const rows = await eventsOf(gameId);
    expect(rows.map((r) => [r.type, r.outcome])).toEqual(
      attempts.map(([, , t]) => [t, "rejected"]),
    );
    expect(rows[0]!.payload).toMatchObject({ before: 0, requested: 3 });
  });
});

describe("after the commit (ARCH-019, ARCH-021)", () => {
  it("still broadcasts a moderation when the roster update fails", async () => {
    const { gameId } = await setup();
    await db
      .insert(game_roles)
      .values({ game_id: gameId, user_id: "owner-2", role: "owner" });
    const broadcasts: number[] = [];
    const handler = actionPipeline({
      getDb,
      broadcast: (_id, _state, version) => broadcasts.push(version),
      live: () => ({
        rosterChanged: () => Promise.reject(new Error("db down")),
        movePlayer: () => {},
        disconnectPlayer: () => 0,
      }),
    });
    const teacher: SocketSession = {
      kind: "teacher",
      gameId,
      teacherId: "owner-2",
    };
    const reply = await new Promise((resolve) =>
      handler(
        teacher,
        { clientActionId: "l-1", type: "lockRoom", payload: { locked: true } },
        resolve,
      ),
    );
    expect(reply).toEqual({ ok: true, version: 1 });
    expect(broadcasts).toEqual([1]);
  });
});

describe("rehydration (ARCH-053)", () => {
  let demo: TestGame;
  let gameId: number;
  let endedId: number;
  beforeEach(async () => {
    ({ demo, gameId } = await setup());
    const ended = await setup();
    endedId = ended.gameId;
    await db
      .update(games)
      .set({ phase: "ended" })
      .where(eq(games.game_id, endedId));
  });

  it("loads every game that has not ended on boot", async () => {
    const activeGames = new ActiveGames(getDb);
    expect(await activeGames.rehydrate()).toBeGreaterThan(0);
    expect(activeGames.has(gameId)).toBe(true);
    expect(activeGames.has(endedId)).toBe(false);
    const loaded = await activeGames.get(gameId);
    expect(loaded).toMatchObject({
      gameId,
      scenarioId: "lc2-default",
      phase: "auction",
      version: 0,
    });
  });

  it("serves actions and snapshots from memory after boot", async () => {
    const activeGames = new ActiveGames(getDb);
    await activeGames.rehydrate();
    const handler = actionPipeline({
      getDb,
      games: activeGames,
      broadcast: () => {},
    });
    const red = await sessionOf(demo, "red");
    const reply = await new Promise((resolve) =>
      handler(red, gift("h-1"), resolve),
    );
    expect(reply).toEqual({ ok: true, version: 1 });

    const loader = activeGames.snapshotLoader();
    const snap = await loader(gameId);
    expect(snap?.version).toBe(1);
    expect(snap?.state.cities.red?.resources.lumber).toBe(3);
    expect(await loader(-1)).toBeNull();
  });
});
