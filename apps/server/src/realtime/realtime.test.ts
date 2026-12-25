// Integration test over real sockets and an in-memory database: auth,
// rooms, and per-audience projections (ARCHITECTURE §5, §6).

import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Server } from "socket.io";
import { io as connect, type Socket } from "socket.io-client";
import { createInitialState, type GameState } from "@cs/engine";
import {
  GAME_SOCKET_EVENTS,
  ScenarioSchema,
  type StateMessage,
} from "@cs/shared";
import lc2 from "../../../../scenarios/lc2-default.json";
import { players, snapshots } from "../db/drizzle-schema.ts";
import {
  createTestDb,
  makeGame,
  makePlayer,
  makeTeam,
  type TestDb,
} from "../db/helpers.ts";
import { hashToken } from "../db/tokens.ts";
import {
  anyOf,
  playerTokenAuth,
  Realtime,
  rosterLoader,
  snapshotLoader,
  type Authenticator,
  type Db,
} from "./index.ts";

const scenario = ScenarioSchema.parse(lc2);

// A test-only authenticator keyed by a fixed secret; main.test.ts covers the
// real teacher and projector sign-in.
const testStaff: Authenticator = async ({ auth }) => {
  if (auth.boom === true) throw new Error("db down");
  if (auth.secret !== "staff-secret" || typeof auth.gameId !== "number") {
    return null;
  }
  return auth.as === "teacher"
    ? { kind: "teacher", gameId: auth.gameId, teacherId: "t1" }
    : { kind: "projector", gameId: auth.gameId };
};

type Msg = StateMessage<Record<string, unknown>>;

let db: TestDb;
let http: HttpServer;
let realtime: Realtime;
let url: string;
const sockets: Socket[] = [];
const ids = { game: 0, green: 0, redPlayer: "" };
let state: GameState;
// Runs once, between a player's sign-in and the moment their socket joins.
let afterSignIn: (() => Promise<unknown>) | null = null;

beforeAll(async () => {
  db = await createTestDb();
  const game = await makeGame(db);
  const other = await makeGame(db);
  const red = await makeTeam(db, game.game_id, { city_key: "red" });
  const green = await makeTeam(db, game.game_id, { city_key: "green" });
  const otherRed = await makeTeam(db, other.game_id, { city_key: "red" });
  const p = (game_id: number, team_id: number | null, token: string) =>
    makePlayer(db, game_id, { team_id, token_hash: hashToken(token) });
  ids.game = game.game_id;
  ids.redPlayer = (await p(game.game_id, red.team_id, "red-1")).participant_id;
  await p(game.game_id, red.team_id, "red-2");
  await p(game.game_id, green.team_id, "green-1");
  await p(game.game_id, null, "lobby-1");
  ids.green = green.team_id;
  await p(game.game_id, red.team_id, "late-move");
  await p(game.game_id, red.team_id, "late-kick");
  await p(other.game_id, otherRed.team_id, "other-red");
  await makePlayer(db, game.game_id, {
    token_hash: hashToken("kicked"),
    kicked_at: new Date(),
  });

  state = createInitialState(scenario, 7);
  for (const game_id of [game.game_id, other.game_id]) {
    await db.insert(snapshots).values({ game_id, version: 3, state });
  }

  http = createServer();
  const getDb = (): Db => db;
  const signIn = anyOf(playerTokenAuth(getDb), testStaff);
  realtime = new Realtime(new Server(http), {
    authenticate: async (handshake) => {
      const session = await signIn(handshake);
      const change = afterSignIn;
      afterSignIn = null;
      await change?.();
      return session;
    },
    loadSnapshot: snapshotLoader(getDb),
    loadRoster: rosterLoader(getDb),
    // Echoes the session, standing in for the action pipeline.
    onAction: (session, raw, ack) => ack({ session, raw }),
  });
  await new Promise<void>((resolve) => http.listen(0, resolve));
  url = `http://localhost:${(http.address() as AddressInfo).port}`;
});

afterAll(async () => {
  for (const socket of sockets) socket.disconnect();
  await new Promise<void>((resolve) =>
    realtime.nsp.server.close(() => resolve()),
  );
  await db.$client.close();
});

// Connects and resolves with the first state message, or rejects with the
// connect_error message.
function join(auth: Record<string, unknown>) {
  const socket = connect(url, {
    auth,
    transports: ["websocket"],
    reconnection: false,
  });
  sockets.push(socket);
  const received: Msg[] = [];
  socket.on(GAME_SOCKET_EVENTS.state, (m: Msg) => received.push(m));
  const first = new Promise<Msg>((resolve, reject) => {
    socket.once(GAME_SOCKET_EVENTS.state, resolve);
    socket.once("connect_error", (e) => reject(new Error(e.message)));
  });
  return { socket, received, first };
}

// A joining player makes the server resend the current version (ARCH-037), so
// wait for the version, not for the next message.
const stateAt = (socket: Socket, version: number) =>
  new Promise<Msg>((resolve) => {
    const check = (m: Msg) => {
      if (m.version < version) return;
      socket.off(GAME_SOCKET_EVENTS.state, check);
      resolve(m);
    };
    socket.on(GAME_SOCKET_EVENTS.state, check);
  });

// Resolves once everything the server sent this socket before now has
// arrived: one connection delivers in order, so the ack comes after any
// earlier state message. Used to show that a message was not sent, without
// guessing how long to wait for it.
const drained = (socket: Socket) =>
  socket.emitWithAck(GAME_SOCKET_EVENTS.action, { type: "ping" });

// A fixed wait, for tests that check something did NOT happen and have no
// message to wait for. Prefer the round trip above where one exists.
const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

describe("auth middleware (ARCH-080)", () => {
  it.each([
    ["no token", {}],
    ["an unknown token", { token: "nope" }],
    ["a kicked player's token", { token: "kicked" }],
    ["a non-string token", { token: 42 }],
  ])("rejects %s with UNAUTHORIZED", async (_name, auth) => {
    await expect(join(auth).first).rejects.toThrow("UNAUTHORIZED");
  });

  it("rejects with INTERNAL when sign-in fails (ARCH-026)", async () => {
    await expect(join({ boom: true }).first).rejects.toThrow("INTERNAL");
  });
});

describe("projections on connect (ARCH-021, ARCH-024)", () => {
  it("sends a team seat its own city only, with the version", async () => {
    const { first } = join({ token: "red-1" });
    const msg = await first;
    expect(msg.version).toBe(3);
    expect(msg.state).toMatchObject({ audience: "team", cityId: "red" });
    expect(msg.state).not.toHaveProperty("cities");
    expect(msg.state).not.toHaveProperty("rng");
  });

  it("sends a seat without a team a city-less view", async () => {
    const msg = await join({ token: "lobby-1" }).first;
    expect(msg.state).toMatchObject({ audience: "team", city: null });
  });

  it("sends the projector stats only and the teacher everything", async () => {
    const projector = await join({
      secret: "staff-secret",
      as: "projector",
      gameId: ids.game,
    }).first;
    expect(projector.state.audience).toBe("projector");
    expect(JSON.stringify(projector.state)).not.toContain("resources");

    const teacher = await join({
      secret: "staff-secret",
      as: "teacher",
      gameId: ids.game,
    }).first;
    expect(teacher.state).toMatchObject({ audience: "teacher", ...state });
  });
});

describe("broadcast (ARCH-020, ARCH-021)", () => {
  it("sends every audience of the game its projection, and no other game", async () => {
    const red1 = join({ token: "red-1" });
    const red2 = join({ token: "red-2" });
    const green = join({ token: "green-1" });
    const teacher = join({
      secret: "staff-secret",
      as: "teacher",
      gameId: ids.game,
    });
    const otherGame = join({ token: "other-red" });
    await Promise.all(
      [red1, red2, green, teacher, otherGame].map((c) => c.first),
    );

    const next = structuredClone(state);
    next.cities.red!.resources.lumber = 99;
    next.cities.green!.resources.lumber = 55;
    const pending = [red1, red2, green, teacher].map((c) =>
      stateAt(c.socket, 4),
    );
    realtime.broadcast(ids.game, next, 4);
    const [r1, r2, g, t] = await Promise.all(pending);

    for (const m of [r1, r2, g, t]) expect(m!.version).toBe(4);
    expect(r1!.state).toMatchObject({ city: { resources: { lumber: 99 } } });
    expect(r2!.state).toEqual(r1!.state);
    expect(g!.state).toMatchObject({
      cityId: "green",
      city: { resources: { lumber: 55 } },
    });
    expect(JSON.stringify(g!.state)).not.toContain("99");
    expect(t!.state).toMatchObject({ audience: "teacher" });

    await drained(otherGame.socket);
    expect(otherGame.received).toHaveLength(1); // only its connect message
  });

  it("sends a reconnecting socket the newest version", async () => {
    const msg = await join({ token: "red-1" }).first;
    expect(msg.version).toBe(4); // the broadcast above, not the snapshot row
  });
});

describe("action hook", () => {
  it("hands the pipeline the server-side session, with role (ARCH-031)", async () => {
    const { socket, first } = join({ token: "red-2" });
    await first;
    const reply = (await socket.emitWithAck(GAME_SOCKET_EVENTS.action, {
      type: "giftResource",
    })) as { session: Record<string, unknown>; raw: unknown };
    expect(reply.raw).toEqual({ type: "giftResource" });
    expect(reply.session).toMatchObject({
      kind: "player",
      gameId: ids.game,
      cityId: "red",
      role: "seat",
    });
  });
});

describe("closing a player's sockets (ARCH-038)", () => {
  it("tells each socket why before it closes it", async () => {
    const old = join({ token: "red-1" });
    await old.first;
    const events: unknown[] = [];
    old.socket.once(GAME_SOCKET_EVENTS.closed, (message: unknown) =>
      events.push(message),
    );
    const closed = new Promise<void>((resolve) =>
      old.socket.once("disconnect", (reason) => {
        events.push(reason);
        resolve();
      }),
    );

    expect(realtime.disconnectPlayer(ids.game, ids.redPlayer)).toBeGreaterThan(
      0,
    );

    await closed;
    // A re-join is the default reason (ARCH-035).
    expect(events).toEqual([{ reason: "REPLACED" }, "io server disconnect"]);
  });
});

describe("a change while a player signs in", () => {
  const update = (token: string, set: Partial<typeof players.$inferInsert>) =>
    db
      .update(players)
      .set(set)
      .where(eq(players.token_hash, hashToken(token)));

  it("shows a moved player only the new team", async () => {
    afterSignIn = () => update("late-move", { team_id: ids.green });
    const { received, first } = join({ token: "late-move" });
    await first;
    await settle();
    expect(new Set(received.map((m) => m.state.cityId))).toEqual(
      new Set(["green"]),
    );
  });

  it("shows a kicked player nothing", async () => {
    afterSignIn = () => update("late-kick", { kicked_at: new Date() });
    const { socket, received } = join({ token: "late-kick" });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("the kicked player was not disconnected")),
        2000,
      );
      socket.once("disconnect", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    expect(received).toEqual([]);
  });
});

describe("re-join (ARCH-035)", () => {
  it("disconnects sockets opened with the previous token", async () => {
    const old = join({ token: "red-1" });
    await old.first;
    const closed = new Promise((resolve) =>
      old.socket.once("disconnect", resolve),
    );

    // What the re-join endpoint does: overwrite the hash (ARCH-033),
    // then close the old sockets.
    await db
      .update(players)
      .set({ token_hash: hashToken("red-1-new") })
      .where(eq(players.participant_id, ids.redPlayer));
    const fresh = join({ token: "red-1-new" });
    await fresh.first;
    realtime.disconnectPlayer(ids.game, ids.redPlayer, hashToken("red-1-new"));

    await closed;
    expect(fresh.socket.connected).toBe(true);
    await expect(join({ token: "red-1" }).first).rejects.toThrow(
      "UNAUTHORIZED",
    );
  });
});

describe("connection lifecycle", () => {
  // A second gateway, on its own server, whose sign-in the test controls.
  async function gateway(options: {
    authenticate: Authenticator;
    onAction?: ConstructorParameters<typeof Realtime>[1]["onAction"];
  }) {
    const server = createServer();
    const getDb = (): Db => db;
    const gate = new Realtime(new Server(server), {
      loadSnapshot: snapshotLoader(getDb),
      loadRoster: rosterLoader(getDb),
      ...options,
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = `http://localhost:${(server.address() as AddressInfo).port}`;
    const open = (auth: Record<string, unknown>) => {
      const socket = connect(address, {
        auth,
        transports: ["websocket"],
        reconnection: false,
      });
      sockets.push(socket);
      return socket;
    };
    const close = () =>
      new Promise<void>((resolve) => gate.nsp.server.close(() => resolve()));
    return { gate, open, close };
  }

  it("runs no action before the second look at a player's credentials (ARCH-026)", async () => {
    // Signed in, then kicked before the socket joined its rooms: the second
    // look (held back until `release`) finds the token withdrawn.
    let release = () => {};
    const looked = new Promise<void>((resolve) => (release = resolve));
    let calls = 0;
    const authenticate: Authenticator = async () => {
      if (calls++ === 0) {
        return {
          kind: "player",
          gameId: ids.game,
          participantId: ids.redPlayer,
          teamId: null,
          cityId: null,
          role: "seat",
          tokenHash: "h",
        };
      }
      await looked;
      return null;
    };
    const seen: { revoked: boolean }[] = [];
    const { open, close } = await gateway({
      authenticate,
      onAction: (session, _raw, ack) => {
        seen.push({ revoked: session.kind === "player" && !!session.revoked });
        ack({ ok: false, code: "FORBIDDEN" });
      },
    });
    const socket = open({});
    const closed = new Promise((resolve) => socket.once("disconnect", resolve));
    await new Promise<void>((resolve) => socket.once("connect", resolve));
    socket.emit(GAME_SOCKET_EVENTS.action, { type: "setReady" }, () => {});
    await settle();
    expect(seen).toEqual([]);

    release();
    await closed;
    await expect.poll(() => seen.length).toBe(1);
    expect(seen).toEqual([{ revoked: true }]);
    await close();
  });

  it("does not put a socket that closed during the second look back in its rooms (ARCH-037)", async () => {
    // Moved to another team between sign-in and the join; the socket closes
    // while the second look (held back until `release`) is pending. The move
    // must not leave the closed socket counted as connected. Socket.IO makes
    // join a no-op on a closed socket; this pins that.
    let release = () => {};
    const looked = new Promise<void>((resolve) => (release = resolve));
    let calls = 0;
    const player = (teamId: number) => ({
      kind: "player" as const,
      gameId: ids.game,
      participantId: ids.redPlayer,
      teamId,
      cityId: "red",
      role: "seat" as const,
      tokenHash: "h",
    });
    const authenticate: Authenticator = async () => {
      if (calls++ === 0) return player(1);
      await looked;
      return player(2);
    };
    const { gate, open, close } = await gateway({ authenticate });
    const socket = open({});
    await new Promise<void>((resolve) => socket.once("connect", resolve));
    await expect.poll(() => calls).toBe(2);
    const roomsOfGame = gate.nsp.adapter.rooms;
    socket.disconnect();
    await expect.poll(() => roomsOfGame.has(`game:${ids.game}`)).toBe(false);

    release();
    await settle();
    expect(
      [...roomsOfGame.keys()].filter((r) => r.startsWith("game:")),
    ).toEqual([]);
    await close();
  });

  it("keeps nothing of a game once its last socket leaves", async () => {
    const game = await makeGame(db);
    await db
      .insert(snapshots)
      .values({ game_id: game.game_id, version: 0, state });
    for (const token of ["solo-1", "solo-2"]) {
      await makePlayer(db, game.game_id, { token_hash: hashToken(token) });
    }
    const a = join({ token: "solo-1" });
    const b = join({ token: "solo-2" });
    await Promise.all([a.first, b.first]);

    // The first leaves a presence refresh pending; the second empties the game
    // before it runs.
    a.socket.disconnect();
    b.socket.disconnect();
    await expect
      .poll(() => realtime.nsp.adapter.rooms.has(`game:${game.game_id}`))
      .toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(realtime["views"].has(game.game_id)).toBe(false);
    expect(realtime["presence"].has(game.game_id)).toBe(false);
  });
});
