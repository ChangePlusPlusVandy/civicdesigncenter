// A whole main-game server on an in-memory database for the conformance
// and restart tests: teacher sign-in, the game API and the Socket.IO gateway,
// wired as in src/index.ts.

import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { asc, eq } from "drizzle-orm";
import { expect } from "vitest";
import { Server } from "socket.io";
import { io as connect, type Socket } from "socket.io-client";
import type { TeacherProjection, TeamProjection } from "@cs/engine";
import {
  GAME_SOCKET_EVENTS,
  type ActionReply,
  type GameDetails,
  type JoinGameResponse,
  type Scenario,
  type StateMessage,
} from "@cs/shared";
import { createApp } from "../app.ts";
import { teacherAuth } from "../auth/teacher-auth.ts";
import { parseCorsOrigins } from "../cors.ts";
import { events } from "../db/drizzle-schema.ts";
import { createTestDb, type TestDb } from "../db/helpers.ts";
import {
  anyOf,
  playerTokenAuth,
  Realtime,
  rosterLoader,
  type Db,
} from "../realtime/index.ts";
import { teacherCookieAuth } from "../game/access.ts";
import { ActiveGames } from "../game/active-games.ts";
import { gameRouter } from "../game/http.ts";
import { actionPipeline } from "../game/pipeline.ts";
import { projectorKeyAuth } from "../game/projector.ts";
import { getScenario } from "../game/scenarios.ts";

export const SECRET = "test-session-secret-that-is-long-enough";
const INVITE = "test-invite";
export const WEB = "https://web.example.org";

export class Client<P> {
  readonly socket: Socket;
  readonly log: string[] = []; // names of the events received, in order
  scenario: Scenario | undefined;
  latest: StateMessage<P> | undefined;
  everything = ""; // all state messages, for leak checks
  private ids = 0;

  constructor(url: string, auth: object, headers: Record<string, string>) {
    this.socket = connect(url, {
      auth,
      extraHeaders: headers,
      transports: ["websocket"],
      reconnection: false,
    });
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

  raw(message: unknown) {
    return this.socket
      .timeout(5000)
      .emitWithAck(GAME_SOCKET_EVENTS.action, message) as Promise<ActionReply>;
  }

  send(type: string, payload: object = {}, id = `${this.ids++}-${type}`) {
    return this.raw({ clientActionId: id, type, payload });
  }

  async ok(type: string, payload: object = {}, id?: string) {
    const reply = await this.send(type, payload, id);
    expect(reply, type).toMatchObject({ ok: true });
    return reply as Extract<ActionReply, { ok: true }>;
  }

  // Waits for a state message that passes `check`. Plain polling, so it
  // also works in beforeAll.
  async until(check: (m: StateMessage<P>) => boolean) {
    const deadline = Date.now() + 5000;
    while (this.latest === undefined || !check(this.latest)) {
      if (Date.now() > deadline) throw new Error("no matching state");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

export type Instance = Awaited<ReturnType<typeof boot>>;
export type Harness = Awaited<ReturnType<typeof startServer>>;

// One running server on `db`, booted as index.ts does it: running games are
// rehydrated before it listens. Closing it leaves the database open, so a
// test can restart it.
export async function boot(db: TestDb) {
  const getDb = (): Db => db;
  const isAllowedOrigin = parseCorsOrigins(WEB);
  const teachers = teacherAuth({
    getDb,
    secret: SECRET,
    isProduction: false,
    isAllowedOrigin,
    inviteCode: INVITE,
  });
  const games = new ActiveGames(getDb);
  let realtime: Realtime | undefined;
  const live = () => realtime!;
  const http: HttpServer = createServer(
    createApp({
      isAllowedOrigin,
      main: {
        auth: teachers.handler,
        api: gameRouter({
          getDb,
          games,
          secret: SECRET,
          live,
          teacherOf: teachers.teacherOf,
          isAllowedOrigin,
        }),
      },
    }),
  );
  const rehydrated = await games.rehydrate();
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
    loadSnapshot: games.snapshotLoader(),
    loadRoster: rosterLoader(getDb),
    onAction: actionPipeline({
      getDb,
      games,
      secret: SECRET,
      live,
      broadcast: (id, state, version) =>
        realtime!.broadcast(id, state, version),
    }),
  });
  await new Promise<void>((resolve) => http.listen(0, resolve));
  const url = `http://localhost:${(http.address() as AddressInfo).port}`;
  const sockets: Socket[] = [];
  let nextIp = 1;

  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(url + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  const client = <P>(auth: object, headers: Record<string, string> = {}) => {
    const c = new Client<P>(url, auth, headers);
    sockets.push(c.socket);
    return c.ready();
  };

  return {
    db,
    url,
    games,
    rehydrated,
    realtime: live,
    post,
    get: (path: string, as?: string) =>
      fetch(url + path, { headers: as ? { cookie: as } : {} }),

    // Creates a teacher account and returns its session cookie.
    async signUp(email: string, name = "Ms. Test"): Promise<string> {
      const res = await post(
        "/api/auth/sign-up/email",
        { name, email, password: "correct horse battery", inviteCode: INVITE },
        { origin: WEB },
      );
      expect(res.status).toBe(200);
      return res.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
    },

    async createGame(cookie: string, scenario: Scenario): Promise<GameDetails> {
      const r = await post("/api/games", { scenario }, { cookie });
      expect(r.status).toBe(201);
      return (await r.json()) as GameDetails;
    },

    async join(game: GameDetails, username: string) {
      const r = await post(
        `/api/games/${game.roomCode}/join`,
        { username },
        { "x-forwarded-for": `203.0.113.${nextIp++}` },
      );
      expect(r.status).toBe(201);
      return (await r.json()) as JoinGameResponse;
    },

    teacher: (game: GameDetails, cookie: string) =>
      client<TeacherProjection>(
        { teacherGameId: game.gameId },
        { cookie, origin: WEB },
      ),
    seat: (player: JoinGameResponse) =>
      client<TeamProjection>({ token: player.token }),
    projector: ({ roomCode, projectorKey }: GameDetails) =>
      client<Record<string, unknown>>({ roomCode, projectorKey }),

    logOf: (gameId: number) =>
      db
        .select()
        .from(events)
        .where(eq(events.game_id, gameId))
        .orderBy(asc(events.seq)),

    async close() {
      for (const socket of sockets) socket.disconnect();
      await new Promise<void>((resolve) =>
        realtime!.nsp.server.close(() => resolve()),
      );
    },
  };
}

// A server on a database of its own, with one teacher signed in.
export async function startServer() {
  const db = await createTestDb();
  const server = await boot(db);
  const cookie = await server.signUp("owner@example.org");
  return {
    ...server,
    cookie,
    newGame: (scenario: Scenario = getScenario("lc2-default")!) =>
      server.createGame(cookie, scenario),
    teacherOf: (game: GameDetails) => server.teacher(game, cookie),
    async close() {
      await server.close();
      await db.$client.close();
    },
  };
}

// One resource-cheap building type and plenty of every resource, so rounds
// are predictable.
export function plainScenario(): Scenario {
  const scenario = structuredClone(getScenario("lc2-default")!);
  const plain = scenario.buildings.find((b) => !b.adjacency?.required)!;
  scenario.buildings = [{ ...plain, workers: 1 }];
  scenario.start.resources = { lumber: 50, clay: 50, copper: 50, food: 50 };
  return scenario;
}
