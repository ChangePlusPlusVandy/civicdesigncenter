// The classroom game end to end: teacher sign-in, creating and running a
// game, joining, moderation and exports, over HTTP and real sockets on an
// in-memory database (ARCHITECTURE §4 – §8).

import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { asc, eq } from "drizzle-orm";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Server } from "socket.io";
import { io as connect, type Socket } from "socket.io-client";
import {
  replay,
  type GameEvent,
  type GameState,
  type TeacherProjection,
  type TeamProjection,
} from "@cs/engine";
import {
  GAME_SOCKET_EVENTS,
  type ActionReply,
  type GameDetails,
  type GameEventsResponse,
  type GamesResponse,
  type JoinGameResponse,
  type Scenario,
  type StateMessage,
} from "@cs/shared";
import { createApp } from "../app.ts";
import { teacherAuth, type TeacherAuthOptions } from "../auth/teacher-auth.ts";
import { parseCorsOrigins } from "../cors.ts";
import { events, games, players, snapshots } from "../db/drizzle-schema.ts";
import { createTestDb, type TestDb } from "../db/helpers.ts";
import { parseEvent } from "../db/log.ts";
import {
  anyOf,
  playerTokenAuth,
  Realtime,
  rosterLoader,
  type Db,
} from "../realtime/index.ts";
import { eventTypes } from "@cs/shared/catalog";
import { teacherCookieAuth } from "./access.ts";
import { ActiveGames } from "./active-games.ts";
import { gameRouter } from "./http.ts";
import { actionPipeline } from "./pipeline.ts";
import { projectorKeyAuth } from "./projector.ts";
import { getScenario } from "./scenarios.ts";

const SECRET = "test-session-secret-that-is-long-enough";
const INVITE = "test-invite";
const WEB = "https://web.example.org"; // on the CORS allow-list
const EVIL = "https://evil.example.com";

let db: TestDb;
let http: HttpServer;
let realtime: Realtime;
let activeGames: ActiveGames;
let url: string;
let cookie: string; // the teacher who owns the games below
let stranger: string; // another teacher
let nextIp = 1;
const sockets: Socket[] = [];

beforeAll(async () => {
  db = await createTestDb();
  const getDb = (): Db => db;
  const isAllowedOrigin = parseCorsOrigins(WEB);
  const teachers = teacherAuth({
    getDb,
    secret: SECRET,
    isProduction: false,
    isAllowedOrigin,
    inviteCode: INVITE,
  });
  activeGames = new ActiveGames(getDb);
  const live = () => realtime;
  http = createServer(
    createApp({
      isAllowedOrigin,
      main: {
        auth: teachers.handler,
        api: gameRouter({
          getDb,
          games: activeGames,
          secret: SECRET,
          live,
          teacherOf: teachers.teacherOf,
          isAllowedOrigin,
        }),
      },
    }),
  );
  realtime = new Realtime(new Server(http), {
    authenticate: anyOf(
      playerTokenAuth(getDb),
      projectorKeyAuth(getDb, SECRET),
      teacherCookieAuth({
        getDb,
        teacherOf: teachers.teacherOf,
        isAllowedOrigin,
      }),
    ),
    loadSnapshot: activeGames.snapshotLoader(),
    loadRoster: rosterLoader(getDb),
    onAction: actionPipeline({
      getDb,
      games: activeGames,
      secret: SECRET,
      live,
      broadcast: (id, state, version) => realtime.broadcast(id, state, version),
    }),
  });
  await new Promise<void>((resolve) => http.listen(0, resolve));
  url = `http://localhost:${(http.address() as AddressInfo).port}`;
  cookie = await signUp("owner@example.org");
  stranger = await signUp("stranger@example.org");
});

afterAll(async () => {
  for (const socket of sockets) socket.disconnect();
  await new Promise<void>((resolve) =>
    realtime.nsp.server.close(() => resolve()),
  );
  await db.$client.close();
});

const post = (
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  fetch(url + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const get = (path: string, as?: string) =>
  fetch(url + path, { headers: as ? { cookie: as } : {} });

const account = (email: string) => ({
  name: "Ms. Test",
  email,
  password: "correct horse battery",
});

async function signUp(email: string): Promise<string> {
  const res = await post(
    "/api/auth/sign-up/email",
    { ...account(email), inviteCode: INVITE },
    { origin: WEB },
  );
  expect(res.status).toBe(200);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

async function newGame(
  scenario: Scenario = getScenario("lc2-default")!,
): Promise<GameDetails> {
  const res = await post("/api/games", { scenario }, { cookie });
  expect(res.status).toBe(201);
  return (await res.json()) as GameDetails;
}

// Each call is a different computer unless `ip` says otherwise.
const tryJoin = (
  game: GameDetails,
  username: string,
  pin?: string,
  ip = `203.0.113.${nextIp++}`,
) =>
  post(
    `/api/games/${game.roomCode}/join`,
    { username, ...(pin !== undefined && { pin }) },
    { "x-forwarded-for": ip },
  );

async function join(game: GameDetails, username: string, pin?: string) {
  const res = await tryJoin(game, username, pin);
  expect(res.status).toBe(201);
  return (await res.json()) as JoinGameResponse;
}

const errorOf = async (res: Response) =>
  [res.status, ((await res.json()) as { error: string }).error] as const;

class Client<P> {
  readonly socket: Socket;
  readonly log: string[] = []; // names of the events received, in order
  scenario: Scenario | undefined;
  latest: StateMessage<P> | undefined;
  everything = ""; // all state messages, for leak checks
  private ids = 0;

  constructor(auth: object, extraHeaders: Record<string, string> = {}) {
    this.socket = connect(url, {
      auth,
      extraHeaders,
      transports: ["websocket"],
      reconnection: false,
    });
    sockets.push(this.socket);
    this.socket.on(GAME_SOCKET_EVENTS.scenario, (s: Scenario) => {
      this.log.push("scenario");
      this.scenario = s;
    });
    this.socket.on(GAME_SOCKET_EVENTS.state, (m: StateMessage<P>) => {
      this.log.push("state");
      this.latest = m;
      this.everything += JSON.stringify(m);
    });
  }

  async ready(): Promise<this> {
    await new Promise<void>((resolve, reject) => {
      this.socket.once(GAME_SOCKET_EVENTS.state, () => resolve());
      this.socket.once("connect_error", (e) => reject(new Error(e.message)));
    });
    return this;
  }

  send(type: string, payload: object = {}, id = `${this.ids++}-${type}`) {
    return this.socket.timeout(5000).emitWithAck(GAME_SOCKET_EVENTS.action, {
      clientActionId: id,
      type,
      payload,
    }) as Promise<ActionReply>;
  }

  async ok(type: string, payload: object = {}) {
    const reply = await this.send(type, payload);
    expect(reply, type).toMatchObject({ ok: true });
    return reply as Extract<ActionReply, { ok: true }>;
  }

  until(check: (m: StateMessage<P>) => boolean) {
    return expect
      .poll(() => this.latest !== undefined && check(this.latest), {
        timeout: 5000,
      })
      .toBe(true);
  }
}

const teacherOf = (game: GameDetails, as = cookie, origin = WEB) =>
  new Client<TeacherProjection>(
    { teacherGameId: game.gameId },
    { cookie: as, origin },
  ).ready();
const seat = (player: JoinGameResponse) =>
  new Client<TeamProjection>({ token: player.token }).ready();
const projector = ({ roomCode, projectorKey }: GameDetails) =>
  new Client<Record<string, unknown>>({ roomCode, projectorKey }).ready();

const logOf = (gameId: number) =>
  db
    .select()
    .from(events)
    .where(eq(events.game_id, gameId))
    .orderBy(asc(events.seq));

describe("teacher sign-up and sign-in (ARCH-040)", () => {
  it("needs the invite code", async () => {
    for (const inviteCode of [undefined, "", "wrong", 7]) {
      const res = await post(
        "/api/auth/sign-up/email",
        { ...account("nobody@example.org"), inviteCode },
        { origin: WEB },
      );
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: "INVALID_INVITE_CODE" });
    }
  });

  // POSTs to a server of its own with other sign-in settings.
  async function authPost(
    path: string,
    body: object,
    settings: Pick<
      TeacherAuthOptions,
      "isProduction" | "inviteCode" | "google"
    >,
  ) {
    const { handler } = teacherAuth({
      getDb: () => db,
      secret: SECRET,
      isAllowedOrigin: () => false,
      ...settings,
    });
    const main = { auth: handler, api: express.Router() };
    const server = createServer(createApp({ main }));
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    try {
      return await fetch(`http://localhost:${port}/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: `http://localhost:${port}`,
        },
        body: JSON.stringify(body),
      });
    } finally {
      server.close();
    }
  }

  it("is closed in production without an invite code, open in development", async () => {
    const body = { ...account("open@example.org"), inviteCode: "anything" };
    for (const [isProduction, status] of [
      [true, 403],
      [false, 200],
    ] as const) {
      const res = await authPost("/sign-up/email", body, { isProduction });
      expect(res.status).toBe(status);
    }
  });

  it("uses SameSite=None; Secure cookies in production", async () => {
    const res = await authPost("/sign-in/email", account("owner@example.org"), {
      isProduction: true,
      inviteCode: INVITE,
    });
    expect(res.status).toBe(200);
    const cookies = res.headers.getSetCookie().join();
    expect(cookies).toMatch(/; Secure/i);
    expect(cookies).toMatch(/; SameSite=None/i);
    expect(cookies).toMatch(/; HttpOnly/i);
  });

  it("limits sign-in to 30 a minute per address, whatever the client claims", async () => {
    const ip = "198.51.100.40";
    const signIn = (headers: Record<string, string>) =>
      post(
        "/api/auth/sign-in/email",
        { email: "owner@example.org", password: "not the password" },
        { origin: WEB, ...headers },
      );
    const tries = await Promise.all(
      Array.from({ length: 30 }, () => signIn({ "x-forwarded-for": ip })),
    );
    expect(tries.every((r) => r.status === 401)).toBe(true);
    // ARCH-066: the proxy appends the real address; what the client put
    // before it, or in the header Better Auth reads, does not count.
    for (const headers of [
      { "x-forwarded-for": ip } as Record<string, string>,
      { "x-forwarded-for": `203.0.113.250, ${ip}` },
      { "x-forwarded-for": ip, "x-citysettlers-client-ip": "203.0.113.251" },
    ]) {
      expect((await signIn(headers)).status).toBe(429);
    }
    expect((await signIn({ "x-forwarded-for": "198.51.100.41" })).status).toBe(
      401,
    );
  });

  it("asks for the invite code before a new Google account too", async () => {
    const google = { clientId: "test-id", clientSecret: "test-secret" };
    const start = (body: object, configured = true) =>
      authPost(
        "/sign-in/social",
        { provider: "google", ...body },
        {
          isProduction: false,
          inviteCode: INVITE,
          ...(configured && { google }),
        },
      );
    expect((await start({ requestSignUp: true })).status).toBe(403);
    for (const body of [{}, { requestSignUp: true, inviteCode: INVITE }]) {
      const res = await start(body);
      expect(res.status).toBe(200);
      expect(((await res.json()) as { url: string }).url).toContain(
        "accounts.google.com",
      );
    }
    expect((await start({}, false)).status).toBe(404);
  });

  it("answers /api/me for the signed-in teacher only", async () => {
    expect(await errorOf(await get("/api/me"))).toEqual([401, "UNAUTHORIZED"]);
    const res = await get("/api/me", cookie);
    expect(await res.json()).toEqual({
      id: expect.any(String),
      name: "Ms. Test",
      email: "owner@example.org",
    });
  });

  it("accepts listed origins with credentials and refuses others", async () => {
    const signIn = (origin: string) =>
      post("/api/auth/sign-in/email", account("owner@example.org"), {
        origin,
        cookie,
      });
    const ok = await signIn(WEB);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("access-control-allow-origin")).toBe(WEB);
    expect(ok.headers.get("access-control-allow-credentials")).toBe("true");
    expect((await signIn(EVIL)).status).toBe(403);
  });
});

describe("teacher sign-in takes JSON only (ARCH-044)", () => {
  // Other sites' forms can send these from a listed origin's page too, so
  // Better Auth must not see them. Each call counts under its own address.
  const authPost = (
    path: string,
    init: { body?: string; headers?: Record<string, string> },
  ) =>
    fetch(`${url}/api/auth${path}`, {
      method: "POST",
      ...init,
      headers: {
        origin: WEB,
        "x-forwarded-for": `198.51.100.${nextIp++}`,
        ...init.headers,
      },
    });
  const sessionCookie = (res: Response) =>
    res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  const signIn = async () => {
    const res = await authPost("/sign-in/email", {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(account("owner@example.org")),
    });
    expect(res.status).toBe(200);
    return sessionCookie(res);
  };
  const isSignedIn = async (as: string) =>
    (await get("/api/me", as)).status === 200;

  it("refuses a form-encoded sign-in with 415 and starts no session", async () => {
    const { email, password } = account("owner@example.org");
    for (const contentType of [
      "application/x-www-form-urlencoded",
      "multipart/form-data; boundary=x",
      "text/plain",
    ]) {
      const res = await authPost("/sign-in/email", {
        headers: { "content-type": contentType },
        body: new URLSearchParams({ email, password }).toString(),
      });
      expect(await errorOf(res)).toEqual([415, "BAD_REQUEST"]);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
  });

  it("refuses a sign-out that is not JSON, and the session survives", async () => {
    const session = await signIn();
    for (const headers of [
      {},
      { "content-type": "application/x-www-form-urlencoded" },
      { "content-type": "text/plain" },
    ] as Record<string, string>[]) {
      const res = await authPost("/sign-out", {
        headers: { cookie: session, ...headers },
      });
      expect(await errorOf(res)).toEqual([415, "BAD_REQUEST"]);
    }
    expect(await isSignedIn(session)).toBe(true);
  });

  it("still takes JSON, as the web client sends it", async () => {
    const session = await signIn();
    expect(await isSignedIn(session)).toBe(true);
    const update = (contentType: string) =>
      authPost("/update-user", {
        headers: { cookie: session, "content-type": contentType },
        body: JSON.stringify({ name: "Ms. Test" }),
      });
    expect((await update("text/plain")).status).toBe(415);
    expect((await update("application/json")).status).toBe(200);
    const res = await authPost("/sign-out", {
      headers: { cookie: session, "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(200);
    expect(await isSignedIn(session)).toBe(false);
  });

  it("leaves reads alone", async () => {
    const session = await signIn();
    const res = await fetch(`${url}/api/auth/get-session`, {
      headers: { cookie: session },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      user: { email: "owner@example.org" },
    });
  });
});

describe("creating and listing games", () => {
  it("refuses requests without a session, from other sites, or not JSON", async () => {
    const scenario = getScenario("lc2-default")!;
    const create = (headers: Record<string, string>) =>
      post("/api/games", { scenario }, headers);
    expect((await create({})).status).toBe(401);
    expect(await errorOf(await create({ cookie, origin: EVIL }))).toEqual([
      403,
      "BAD_ORIGIN",
    ]);
    expect(
      (await create({ cookie, "sec-fetch-site": "cross-site" })).status,
    ).toBe(403);
    expect(
      (await create({ cookie, "content-type": "text/plain" })).status,
    ).toBe(415);
    expect((await get("/api/scenarios")).status).toBe(401);
  });

  it("creates a customized game with its own scenario, teams and snapshot", async () => {
    const scenario = structuredClone(getScenario("lc2-default")!);
    scenario.name = "Period 3";
    scenario.start.resources.lumber = 9;
    scenario.cities[0]!.name = "A city with a very long name indeed";
    const game = await newGame(scenario);
    expect(game).toMatchObject({
      roomCode: expect.stringMatching(/^[A-HJ-NP-Z2-9]{5}$/),
      scenarioName: "Period 3",
      phase: "lobby",
      paused: false,
      players: 0,
      projectorKey: expect.any(String),
      scenario,
    });
    const board = await projector(game);
    expect(board.scenario).toEqual(scenario);
    const teacher = await teacherOf(game);
    expect(teacher.latest!.version).toBe(0);
    expect(teacher.latest!.state.cities.red!.resources.lumber).toBe(9);
    expect(teacher.latest!.room.counts).toEqual({
      red: 0,
      green: 0,
      pink: 0,
      blue: 0,
      yellow: 0,
    });
  });

  it("says where a scenario is invalid", async () => {
    const scenario = structuredClone(getScenario("lc2-default")!);
    scenario.start.round = 0;
    scenario.map.width = 1_000_000;
    const res = await post("/api/games", { scenario }, { cookie });
    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      issues: { path: string }[];
    };
    expect(body.error).toBe("INVALID_SCENARIO");
    expect(body.issues.map((i) => i.path)).toEqual(
      expect.arrayContaining(["start.round", "map.width"]),
    );
    expect((await post("/api/games", "{", { cookie })).status).toBe(400);
    const big = { scenario, pad: "x".repeat(300_000) };
    expect((await post("/api/games", big, { cookie })).status).toBe(413);
  });

  // RULE-122 applies to a scenario coming in; scenarios.test.ts shows the
  // same scenario still loads from a stored game.
  it("refuses a scenario past the RULE-122 limits", async () => {
    const scenario = structuredClone(getScenario("lc2-default")!);
    scenario.description = "x".repeat(600);
    scenario.start.resources.lumber = 5000;
    const res = await post("/api/games", { scenario }, { cookie });
    expect(await errorOf(res)).toEqual([400, "INVALID_SCENARIO"]);
  });

  it("shows a game to its owner only (ARCH-041)", async () => {
    const older = await newGame();
    const game = await newGame();
    const list = (await (
      await get("/api/games", cookie)
    ).json()) as GamesResponse;
    expect(list.games.slice(0, 2).map((g) => g.gameId)).toEqual([
      game.gameId,
      older.gameId,
    ]);
    const other = await get("/api/games", stranger);
    expect(await other.json()).toEqual({ games: [] });

    for (const path of ["", "/events", "/export/events.csv"]) {
      const route = `/api/games/${game.gameId}${path}`;
      expect((await get(route, cookie)).status).toBe(200);
      expect((await get(route)).status).toBe(401);
      expect(await errorOf(await get(route, stranger))).toEqual([
        404,
        "NO_GAME",
      ]);
    }
    for (const id of ["999999", "abc", "99999999999999", "1.5"]) {
      expect((await get(`/api/games/${id}`, cookie)).status).toBe(404);
    }
  });

  it("refuses teacher sockets of strangers and of other sites", async () => {
    const game = await newGame();
    await expect(teacherOf(game, stranger)).rejects.toThrow("UNAUTHORIZED");
    await expect(teacherOf(game, "")).rejects.toThrow("UNAUTHORIZED");
    await expect(teacherOf(game, cookie, EVIL)).rejects.toThrow("UNAUTHORIZED");
    await expect(teacherOf(game)).resolves.toBeDefined();
  });
});

describe("joining (ARCH-030 – ARCH-035)", () => {
  it("spreads a class over the cities, also when all join at once", async () => {
    const game = await newGame();
    const first = await seat(await join(game, "Ana"));
    expect(first.latest!.state.cityId).toBe("red"); // the scenario's first
    await Promise.all(
      Array.from({ length: 11 }, (_, i) => join(game, `Student ${i}`)),
    );
    const board = await projector(game);
    expect(board.latest!.room).toEqual({
      roomCode: game.roomCode,
      locked: false,
      counts: { red: 3, green: 3, pink: 2, blue: 2, yellow: 2 },
      players: [],
    });
  });

  it("stores only hashes of the token and the PIN", async () => {
    const game = await newGame();
    const ana = await join(game, "Ana");
    expect(ana.pin).toMatch(/^\d{4}$/);
    const [row] = await db
      .select()
      .from(players)
      .where(eq(players.participant_id, ana.participantId));
    const stored = JSON.stringify(row);
    expect(stored).not.toContain(ana.token);
    expect(row!.pin_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps names unique whatever their case, and clean", async () => {
    const game = await newGame();
    await join(game, "Ana B");
    for (const name of ["Ana B", "ana b", " ANA  B "]) {
      expect(await errorOf(await tryJoin(game, name))).toEqual([
        409,
        "NAME_TAKEN",
      ]);
    }
    for (const name of ["x", "sh1t", "F.u.c.k", "a\u200bb", "y".repeat(25)]) {
      expect(await errorOf(await tryJoin(game, name)), name).toEqual([
        400,
        "BAD_NAME",
      ]);
    }
    for (const name of ["Harshit", "Cassidy", "José"]) await join(game, name);
    expect((await tryJoin({ ...game, roomCode: "ZZZZZ" }, "Bo")).status).toBe(
      404,
    );
  });

  it("re-joins with the PIN as the same participant and drops the old device", async () => {
    const game = await newGame();
    const ana = await join(game, "Ana");
    const old = await seat(ana);
    const closed = new Promise((r) => old.socket.once("disconnect", r));
    const again = await join(game, "ANA", ana.pin);
    expect(again.participantId).toBe(ana.participantId);
    expect(again.username).toBe("Ana");
    expect(again.token).not.toBe(ana.token);
    await closed;
    await expect(seat(ana)).rejects.toThrow("UNAUTHORIZED");
    await seat(again);
  });

  it("limits wrong PINs per name, for every address", async () => {
    const game = await newGame();
    const ana = await join(game, "Ana");
    const wrong = ana.pin === "7302" ? "7303" : "7302";
    const tries = await Promise.all(
      Array.from({ length: 7 }, () => tryJoin(game, "Ana", wrong)),
    );
    expect(tries.map((r) => r.status).sort()).toEqual([
      403, 403, 403, 403, 403, 429, 429,
    ]);
    // Even the right PIN has to wait now.
    expect(await errorOf(await tryJoin(game, "ana", ana.pin))).toEqual([
      429,
      "TOO_MANY_TRIES",
    ]);
    expect((await tryJoin(game, "Nobody", "7302")).status).toBe(403);
  });

  it("counts wrong PINs per player, whatever the spelling (ARCH-033)", async () => {
    const game = await newGame();
    const olivia = await join(game, "Olivia");
    const wrong = olivia.pin === "7302" ? "7303" : "7302";
    // The database matches "İ" to "i", but toLowerCase doesn't: each spelling
    // must not get its own five guesses.
    const spellings = [
      "Olivia",
      "Olİvia",
      "Olivİa",
      "OLİVİA",
      "olivia",
      "OLIVIA",
    ];
    const tries = [];
    for (const name of spellings) tries.push(await tryJoin(game, name, wrong));
    expect(tries.map((r) => r.status)).toEqual([403, 403, 403, 403, 403, 429]);
    expect(await errorOf(await tryJoin(game, "OLİVİA", olivia.pin))).toEqual([
      429,
      "TOO_MANY_TRIES",
    ]);
  });

  it("counts an IPv6 /64 as one address", async () => {
    const game = await newGame();
    const guesses = await Promise.all(
      Array.from({ length: 31 }, (_, i) =>
        tryJoin(game, `Guess ${i}`, "7302", `2001:db8:1:2::${i + 1}`),
      ),
    );
    expect(guesses.filter((r) => r.status === 429)).toHaveLength(1);
  });

  it("limits wrong PINs per address, but lets a whole class join from one", async () => {
    const game = await newGame();
    const ip = "198.51.100.7";
    const joined = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        tryJoin(game, `Student ${i}`, undefined, ip),
      ),
    );
    expect(joined.every((r) => r.status === 201)).toBe(true);
    const guesses = await Promise.all(
      Array.from({ length: 31 }, (_, i) =>
        tryJoin(game, `Guess ${i}`, "7302", ip),
      ),
    );
    expect(guesses.filter((r) => r.status === 429)).toHaveLength(1);
  });

  it("locks new players out of a locked room, and everyone out of an ended game", async () => {
    const game = await newGame();
    const ana = await join(game, "Ana");
    const teacher = await teacherOf(game);
    await teacher.ok("lockRoom", { locked: true });
    expect(teacher.latest!.room.locked).toBe(true);
    expect(await errorOf(await tryJoin(game, "Bo"))).toEqual([
      403,
      "ROOM_LOCKED",
    ]);
    await join(game, "Ana", ana.pin);
    await teacher.ok("lockRoom", { locked: false });
    await teacher.ok("startGame");
    await join(game, "Bo"); // a game under way takes late arrivals
    await teacher.ok("endGame");
    for (const res of [
      await tryJoin(game, "Cy"),
      await tryJoin(game, "Ana", ana.pin),
    ]) {
      expect(await errorOf(res)).toEqual([409, "GAME_ENDED"]);
    }
  });
});

describe("presence", () => {
  it("shows who is connected to those who may see it, at the same version", async () => {
    const game = await newGame();
    const ana = await join(game, "Ana"); // red
    const bo = await join(game, "Bo"); // green
    const teacher = await teacherOf(game);
    const red = await seat(ana);
    const board = await projector(game);
    const connected =
      (id: string) =>
      (m: {
        room: { players: { participantId: string; connected: boolean }[] };
      }) =>
        m.room.players.find((p) => p.participantId === id)?.connected ?? null;

    await teacher.until((m) => connected(ana.participantId)(m) === true);
    expect(connected(bo.participantId)(teacher.latest!)).toBe(false);
    expect(teacher.latest!.version).toBe(0);
    expect(red.latest!.room.players.map((p) => p.username)).toEqual(["Ana"]);
    expect(red.latest!.room.counts.green).toBe(1);

    red.socket.disconnect();
    await teacher.until((m) => connected(ana.participantId)(m) === false);
    await join(game, "Cy");
    await teacher.until((m) => m.room.players.length === 3);
    await board.until((m) => m.room.counts.pink === 1);
    for (const name of ["Ana", "Bo", "Cy"]) {
      expect(board.everything).not.toContain(name);
    }
  });
});

describe("a full round over sockets", () => {
  it("plays, keeps bids sealed, and logs what replay needs", async () => {
    // One resource and one building type, so the auction is predictable.
    const scenario = structuredClone(getScenario("lc2-default")!);
    const plain = scenario.buildings.find((b) => !b.adjacency?.required);
    const building = { ...(plain ?? scenario.buildings[0]!), workers: 1 };
    delete building.adjacency;
    scenario.buildings = [building];
    scenario.start.resources = { lumber: 77, clay: 77, copper: 77, food: 77 };
    const game = await newGame(scenario);

    const teacher = await teacherOf(game);
    const redPlayer = await join(game, "Ana Red");
    const greenPlayer = await join(game, "Bo Green");
    for (const name of ["Cy", "Di", "Ed"]) await join(game, name);
    const red2Player = await join(game, "Fay Red"); // the second on red
    const [red, red2, green, board] = await Promise.all([
      seat(redPlayer),
      seat(red2Player),
      seat(greenPlayer),
      projector(game),
    ]);
    for (const c of [teacher, red, green, board]) {
      expect(c.log.slice(0, 2)).toEqual(["scenario", "state"]);
      expect(c.scenario).toEqual(scenario);
    }

    await teacher.ok("startGame");
    await red.until((m) => m.state.phase === "auction");
    const lot = red.latest!.state.lots[0]!.id;
    await red.ok("placeBid", { lot, amount: 53 });
    await red2.ok("setReady", { ready: true }); // both use the one team
    await red2.until((m) => m.version === 3);
    expect(red2.latest!.state.bids).toEqual({ [lot]: 53 });
    await Promise.all([
      green.until((m) => m.version === 3),
      board.until((m) => m.version === 3),
      teacher.until((m) => m.version === 3),
    ]);
    // ARCH-024
    expect(teacher.latest!.state.bids).toEqual({ [lot]: { red: 53 } });
    expect(green.latest!.state.bids).toEqual({});
    expect(green.everything).not.toMatch(/:53\b/);
    expect(board.everything).not.toMatch(/"bids"|:53\b/);
    expect(red.everything).toMatch(/:53\b/);
    expect(green.everything).not.toContain("Ana Red");

    await teacher.ok("advancePhase");
    await red.until((m) => m.state.phase === "build");
    const { plot } = scenario.cities[0]!;
    const cell = { x: plot.x, y: plot.y };
    await red2.ok("placeBuilding", { building: lot, cell });
    await red.ok("toggleBuilding", { building: lot });
    expect(await green.send("toggleBuilding", { building: lot })).toEqual({
      ok: false,
      code: "NOT_YOUR_BUILDING",
    });
    await teacher.ok("advancePhase");
    await teacher.ok("advancePhase");
    await red.until((m) => m.state.round === 2);

    const rows = await logOf(game.gameId);
    expect(rows.map((r) => r.seq)).toEqual(rows.map((_, i) => i + 1));
    for (const row of rows) expect(parseEvent(row).type).toBe(row.type);
    const types = new Set(rows.map((r) => r.type));
    for (const type of [
      "game.started",
      "auction.lot_won",
      "production.building_ran",
      "round.city_stats",
      "round.snapshot",
      "round.ended",
    ]) {
      expect(types).toContain(type);
    }
    // EVENTS §3, EVT-005, EVT-025: who and which team each row names.
    const won = rows.find((r) => r.type === "auction.lot_won")!;
    const placed = rows.find((r) => r.type === "building.placed")!;
    expect(won).toMatchObject({
      actor_type: "system",
      participant_id: null,
      teacher_id: null,
      team_id: placed.team_id,
    });
    expect(placed).toMatchObject({
      actor_type: "player",
      participant_id: red2Player.participantId,
    });
    expect(rows.find((r) => r.type === "auction.lot_added")!.actor_type).toBe(
      "system",
    );
    expect(rows.find((r) => r.type === "phase.advanced")).toMatchObject({
      actor_type: "teacher",
      teacher_id: expect.any(String),
    });

    const [snap] = await db
      .select({ state: snapshots.state })
      .from(snapshots)
      .where(eq(snapshots.game_id, game.gameId));
    const state = snap!.state as GameState;
    const applied = rows
      .filter((r) => r.outcome === "applied")
      .map((r) => ({ type: r.type, payload: r.payload }) as GameEvent);
    expect(replay(scenario, state.seed, applied)).toEqual(state);

    // The teacher's log and downloads hold no names (EVT-008).
    const listed = (await (
      await get(`/api/games/${game.gameId}/events?after=2`, cookie)
    ).json()) as GameEventsResponse;
    expect(listed.events[0]!.seq).toBe(3);
    expect(
      listed.events.find((e) => e.type === "building.placed"),
    ).toMatchObject({ city: "red", participant: red2Player.participantId });
    const csv = await get(
      `/api/games/${game.gameId}/export/events.csv`,
      cookie,
    );
    expect(csv.headers.get("content-type")).toContain("text/csv");
    const eventsCsv = await csv.text();
    expect(eventsCsv.trimEnd().split("\r\n")).toHaveLength(rows.length + 1);
    const snapshotsCsv = await (
      await get(`/api/games/${game.gameId}/export/snapshots.csv`, cookie)
    ).text();
    const lines = snapshotsCsv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(1 + scenario.cities.length); // one round
    expect(lines[0]).toContain("city,population,happiness,pollution,");
    for (const text of [eventsCsv, snapshotsCsv, JSON.stringify(listed)]) {
      expect(text).not.toMatch(/Ana Red|Bo Green|Fay Red/i);
    }

    await teacher.ok("endGame");
    const [row] = await db
      .select()
      .from(games)
      .where(eq(games.game_id, game.gameId));
    expect(row).toMatchObject({
      phase: "ended",
      started_at: expect.any(Date),
      ended_at: expect.any(Date),
    });
  });
});

describe("teacher actions", () => {
  it("replays a retried action and logs a rejected one", async () => {
    const game = await newGame();
    const teacher = await teacherOf(game);
    expect(await teacher.send("advancePhase", {}, "early")).toEqual({
      ok: false,
      code: "WRONG_PHASE",
    });
    const started = await teacher.send("startGame", {}, "go");
    expect(started).toEqual({ ok: true, version: 1 });
    expect(await teacher.send("startGame", {}, "go")).toEqual(started);
    // A player's action from the teacher is refused and still logged, with
    // no city to name (ARCH-014).
    expect(await teacher.send("setReady", { ready: true })).toEqual({
      ok: false,
      code: "FORBIDDEN",
    });
    const rows = await logOf(game.gameId);
    expect(rows.filter((r) => r.outcome === "rejected")).toEqual([
      expect.objectContaining({
        type: "phase.advanced",
        error_code: "WRONG_PHASE",
        actor_type: "teacher",
        payload: expect.objectContaining({ from: "lobby", to: "lobby" }),
      }),
      expect.objectContaining({
        type: "auction.ready_set",
        error_code: "FORBIDDEN",
        actor_type: "teacher",
        payload: { team: "", ready: false, before: false },
      }),
    ]);
    expect(rows.filter((r) => r.type === "game.started")).toHaveLength(1);
    await teacher.ok("addLot");
    expect((await logOf(game.gameId)).at(-1)).toMatchObject({
      type: "auction.lot_added",
      actor_type: "teacher",
    });
  });
});

describe("moderation (ARCH-042)", () => {
  async function classroom() {
    const game = await newGame();
    const ana = await join(game, "Ana"); // red
    const bo = await join(game, "Bo"); // green
    const teacher = await teacherOf(game);
    const a = await seat(ana);
    return { game, ana, bo, teacher, a, participant: ana.participantId };
  }
  const lastEvent = async (game: GameDetails) =>
    (await logOf(game.gameId)).at(-1)!;

  it("assignTeam moves the player's live sockets at once", async () => {
    const { game, teacher, a, participant } = await classroom();
    const b = await seat(await join(game, "Bea")); // pink
    expect(
      await teacher.ok("assignTeam", { participant, city: "pink" }),
    ).toMatchObject({ version: 1 });
    await a.until((m) => m.state.cityId === "pink");
    await b.until((m) => m.room.players.length === 2);
    expect(await lastEvent(game)).toMatchObject({
      type: "teacher.team_assigned",
      actor_type: "teacher",
      version: 1,
      payload: { participant, before: "red", after: "pink" },
    });
    // Actions now count for the new city.
    await teacher.ok("startGame");
    await a.ok("setReady", { ready: true });
    expect((await lastEvent(game)).payload).toMatchObject({ team: "pink" });

    await teacher.ok("assignTeam", { participant, city: null });
    await a.until((m) => m.state.cityId === null);
    expect(a.latest!.room.counts[""]).toBe(1);
    expect(await a.send("setReady", { ready: true })).toEqual({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(
      await teacher.send("assignTeam", { participant, city: "nowhere" }),
    ).toEqual({ ok: false, code: "UNKNOWN_CITY" });
  });

  it("renamePlayer changes the name and logs no names", async () => {
    const { game, teacher, a, participant } = await classroom();
    await teacher.ok("renamePlayer", { participant, name: "Anna" });
    await a.until((m) => m.room.players[0]?.username === "Anna");
    expect((await lastEvent(game)).payload).toEqual({ participant });
    expect(
      await teacher.send("renamePlayer", { participant, name: "BO" }),
    ).toEqual({ ok: false, code: "NAME_TAKEN" });
    expect(await lastEvent(game)).toMatchObject({
      type: "teacher.player_renamed",
      outcome: "rejected",
      error_code: "NAME_TAKEN",
    });
  });

  it("kickPlayer disconnects and keeps the player out", async () => {
    const { game, ana, teacher, a, participant } = await classroom();
    const told = new Promise((r) =>
      a.socket.once(GAME_SOCKET_EVENTS.closed, r),
    );
    const closed = new Promise((r) => a.socket.once("disconnect", r));
    await teacher.ok("kickPlayer", { participant });
    // ARCH-038: the student is told why, before the server closes the socket.
    expect(await told).toEqual({ reason: "KICKED" });
    expect(await closed).toBe("io server disconnect");
    await expect(seat(ana)).rejects.toThrow("UNAUTHORIZED");
    for (const pin of [undefined, ana.pin]) {
      expect(await errorOf(await tryJoin(game, "Ana", pin))).toEqual([
        403,
        "KICKED",
      ]);
    }
    expect(teacher.latest!.room.players.map((p) => p.username)).toEqual(["Bo"]);
    expect(teacher.latest!.room.counts.red).toBe(0);
    expect(await lastEvent(game)).toMatchObject({
      type: "teacher.player_kicked",
      payload: { participant, team: "red" },
    });
    expect(await teacher.send("kickPlayer", { participant })).toEqual({
      ok: false,
      code: "UNKNOWN_PLAYER",
    });
  });

  it("resetSeat gives the teacher a new PIN once", async () => {
    const { game, ana, teacher, a, participant } = await classroom();
    const told = new Promise((r) =>
      a.socket.once(GAME_SOCKET_EVENTS.closed, r),
    );
    const closed = new Promise((r) => a.socket.once("disconnect", r));
    const reply = await teacher.send("resetSeat", { participant }, "reset");
    expect(reply).toMatchObject({ ok: true, pin: expect.any(String) });
    const { pin } = reply as { pin: string };
    expect(await told).toEqual({ reason: "SEAT_RESET" }); // ARCH-038
    await closed;
    await expect(seat(ana)).rejects.toThrow("UNAUTHORIZED");
    expect(await teacher.send("resetSeat", { participant }, "reset")).toEqual({
      ok: true,
      version: 1,
    });
    expect((await lastEvent(game)).payload).toEqual({ participant });
    if (pin !== ana.pin) {
      expect((await tryJoin(game, "Ana", ana.pin)).status).toBe(403);
    }
    expect((await join(game, "Ana", pin)).participantId).toBe(participant);
  });

  it("lockRoom is logged, and nothing works after the end", async () => {
    const { game, teacher, participant } = await classroom();
    await teacher.ok("lockRoom", { locked: true });
    expect((await lastEvent(game)).payload).toEqual({
      before: false,
      after: true,
    });
    await teacher.ok("endGame");
    expect(await teacher.send("kickPlayer", { participant })).toEqual({
      ok: false,
      code: "GAME_ENDED",
    });
    expect(await lastEvent(game)).toMatchObject({
      type: "teacher.player_kicked",
      outcome: "rejected",
      error_code: "GAME_ENDED",
    });
  });

  it("does not reach a player of another game", async () => {
    const { teacher } = await classroom();
    const other = await join(await newGame(), "Zoe");
    expect(
      await teacher.send("kickPlayer", { participant: other.participantId }),
    ).toEqual({ ok: false, code: "UNKNOWN_PLAYER" });
  });
});

// EVT-009: one scripted game that emits every type in the catalog. A new type
// fails here until the game emits it.
describe("event log parity (EVT-001, EVT-003)", () => {
  it("emits every catalogued event with a valid payload", async () => {
    const scenario = structuredClone(getScenario("lc2-default")!);
    const plain = scenario.buildings.find((b) => !b.adjacency?.required)!;
    scenario.buildings = [plain];
    scenario.auction.lots = { min: 3, max: 3 };
    scenario.start.resources = { lumber: 50, clay: 50, copper: 50, food: 50 };
    const game = await newGame(scenario);
    const teacher = await teacherOf(game);
    const ana = await join(game, "Ana");
    const { participantId: participant } = await join(game, "Bo");
    const red = await seat(ana);
    const { plot } = scenario.cities[0]!;

    await teacher.ok("lockRoom", { locked: true });
    await teacher.ok("assignTeam", { participant, city: "pink" });
    await teacher.ok("renamePlayer", { participant, name: "Bob" });
    await teacher.ok("resetSeat", { participant });
    await teacher.ok("kickPlayer", { participant });

    await teacher.ok("startGame");
    await red.until((m) => m.state.phase === "auction");
    const [first, second] = red.latest!.state.lots; // the third stays unsold
    await red.ok("placeBid", { lot: first!.id, amount: 1 });
    await red.ok("setReady", { ready: true });
    await red.ok("giftResource", { to: "green", resource: "clay", amount: 1 });
    await teacher.ok("removeLot", { lot: second!.id });
    await teacher.ok("addLot");
    await teacher.ok("pauseGame");
    expect(
      await red.send("placeBid", { lot: first!.id, amount: 2 }),
    ).toMatchObject({ ok: false });
    await teacher.ok("resumeGame");

    await teacher.ok("advancePhase");
    const cell = { x: plot.x, y: plot.y };
    await red.ok("placeBuilding", { building: first!.id, cell });
    await red.ok("toggleBuilding", { building: first!.id });
    await teacher.ok("advancePhase"); // resolves the round
    await teacher.ok("advancePhase");

    await teacher.ok("grantBuilding", { city: "red", buildingType: plain.id });
    await teacher.ok("removeBuilding", { building: first!.id });
    await teacher.ok("adjustCity", { city: "red", key: "food", value: 9 });
    const [feature] = scenario.features;
    const stock = Object.keys(feature!.stocks)[0];
    await teacher.ok("adjustFeature", {
      feature: feature!.id,
      stock,
      value: 5,
    });
    for (const what of ["cities", "features", "buildings"]) {
      await teacher.ok("reset", { what });
    }
    await teacher.ok("endGame");
    await teacher.ok("showDebrief", { shown: true });

    const rows = await logOf(game.gameId);
    for (const row of rows) expect(parseEvent(row).type).toBe(row.type);
    const applied = rows.filter((r) => r.outcome === "applied");
    expect([...new Set(applied.map((r) => r.type))].sort()).toEqual(
      [...eventTypes].sort(),
    );
    expect(rows.filter((r) => r.outcome === "rejected")).toEqual([
      expect.objectContaining({
        type: "auction.bid_changed",
        error_code: "GAME_PAUSED",
      }),
    ]);
  });
});

describe("unloading ended games (ARCH-053)", () => {
  it("unloads a game when it ends and still serves it from the database", async () => {
    const game = await newGame();
    const ana = await join(game, "Ana");
    const teacher = await teacherOf(game);
    await teacher.ok("startGame");
    expect(activeGames.has(game.gameId)).toBe(true);
    await teacher.ok("endGame");
    await teacher.until((m) => m.state.phase === "ended");
    expect(activeGames.has(game.gameId)).toBe(false);
    expect(activeGames["locks"].has(game.gameId)).toBe(false);

    // The teacher console, the projector and a player reconnect.
    for (const client of [
      await teacherOf(game),
      await projector(game),
      await seat(ana),
    ]) {
      expect(client.latest).toMatchObject({ version: 2 });
    }
    expect(activeGames.has(game.gameId)).toBe(false);
    const csv = await (
      await get(`/api/games/${game.gameId}/export/events.csv`, cookie)
    ).text();
    expect(csv).toContain("game.ended");

    // EVT-003: an action after the unload is refused and logged as before.
    const reply = await teacher.send("advancePhase");
    expect(reply).toMatchObject({ ok: false });
    const rejected = (await logOf(game.gameId)).filter(
      (r) => r.outcome === "rejected",
    );
    expect(rejected).toEqual([
      expect.objectContaining({
        type: "phase.advanced",
        error_code: (reply as { code: string }).code,
      }),
    ]);
    expect(activeGames.has(game.gameId)).toBe(false);
    expect(activeGames["locks"].has(game.gameId)).toBe(false);

    // A restart does not load it.
    const restarted = new ActiveGames(() => db);
    await restarted.rehydrate();
    expect(restarted.has(game.gameId)).toBe(false);
  });
});
