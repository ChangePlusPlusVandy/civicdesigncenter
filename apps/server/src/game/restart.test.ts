// The research exports survive a server restart (ARCH-053, EVT-031,
// EVT-032): a second server on the same database, with nothing in memory,
// serves the same files and carries a running game on from its snapshot.

import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
import { teacherCookieAuth } from "./access.ts";
import { ActiveGames } from "./active-games.ts";
import { gameRouter } from "./http.ts";
import { actionPipeline } from "./pipeline.ts";
import { projectorKeyAuth } from "./projector.ts";
import { getScenario } from "./scenarios.ts";

const SECRET = "test-session-secret-that-is-long-enough";
const INVITE = "test-invite";
const WEB = "https://web.example.org";
const TEACHER_NAME = "Ms. Restart";
const NAMES = ["Ana Red", "Bo Green", "Cy Blue", "Di Pink", "Ed Gold"];
// Client action ids a spreadsheet would run as formulas (csv.ts).
const FORMULAS = ["=SUM(1;2)", "@cmd", "+1+1", "-2-2"];

// One running server, as index.ts boots it: the app, Socket.IO, and the
// active games rehydrated from the database before it listens.
type Instance = {
  url: string;
  games: ActiveGames;
  rehydrated: number;
  sockets: Socket[];
  close(): Promise<void>;
};

let db: TestDb;
let server: Instance;
let cookie: string;
let stranger: string;
let nextIp = 1;

async function boot(): Promise<Instance> {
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
  const sockets: Socket[] = [];
  return {
    url: `http://localhost:${(http.address() as AddressInfo).port}`,
    games,
    rehydrated,
    sockets,
    async close() {
      for (const socket of sockets) socket.disconnect();
      await new Promise<void>((resolve) =>
        realtime!.nsp.server.close(() => resolve()),
      );
    },
  };
}

// Stops the server and starts a new one on the same database.
async function restart() {
  await server.close();
  server = await boot();
}

beforeAll(async () => {
  db = await createTestDb();
  server = await boot();
  cookie = await signUp("owner@example.org");
  stranger = await signUp("stranger@example.org");
});

afterAll(async () => {
  await server.close();
  await db.$client.close();
});

const post = (
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  fetch(server.url + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

const get = (path: string, as?: string) =>
  fetch(server.url + path, { headers: as ? { cookie: as } : {} });

async function signUp(email: string): Promise<string> {
  const res = await post(
    "/api/auth/sign-up/email",
    {
      name: TEACHER_NAME,
      email,
      password: "correct horse battery",
      inviteCode: INVITE,
    },
    { origin: WEB },
  );
  expect(res.status).toBe(200);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

// One resource and one plain building, so a round is predictable.
function plainScenario(): Scenario {
  const scenario = structuredClone(getScenario("lc2-default")!);
  const plain = scenario.buildings.find((b) => !b.adjacency?.required);
  const building = { ...(plain ?? scenario.buildings[0]!), workers: 1 };
  delete building.adjacency;
  scenario.buildings = [building];
  scenario.start.resources = { lumber: 77, clay: 77, copper: 77, food: 77 };
  return scenario;
}

async function newGame(scenario: Scenario): Promise<GameDetails> {
  const res = await post("/api/games", { scenario }, { cookie });
  expect(res.status).toBe(201);
  return (await res.json()) as GameDetails;
}

async function join(game: GameDetails, username: string) {
  const res = await post(
    `/api/games/${game.roomCode}/join`,
    { username },
    { "x-forwarded-for": `203.0.113.${nextIp++}` },
  );
  expect(res.status).toBe(201);
  return (await res.json()) as JoinGameResponse;
}

class Client<P> {
  readonly socket: Socket;
  latest: StateMessage<P> | undefined;
  private ids = 0;

  constructor(auth: object, extraHeaders: Record<string, string> = {}) {
    this.socket = connect(server.url, {
      auth,
      extraHeaders,
      transports: ["websocket"],
      reconnection: false,
    });
    server.sockets.push(this.socket);
    this.socket.on(GAME_SOCKET_EVENTS.state, (m: StateMessage<P>) => {
      this.latest = m;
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

  async ok(type: string, payload: object = {}, id?: string) {
    const reply = await this.send(type, payload, id);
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

const teacherOf = (game: GameDetails) =>
  new Client<TeacherProjection>(
    { teacherGameId: game.gameId },
    { cookie, origin: WEB },
  ).ready();
const seat = (player: JoinGameResponse) =>
  new Client<TeamProjection>({ token: player.token }).ready();

async function download(gameId: number, file: string, as = cookie) {
  const res = await get(`/api/games/${gameId}/export/${file}`, as);
  return { status: res.status, body: await res.text() };
}

const linesOf = (csv: string) => csv.trimEnd().split("\r\n");
// game_id and seq are the first two columns and never quoted.
const seqsOf = (csv: string) =>
  linesOf(csv)
    .slice(1)
    .map((line) => Number(line.split(",")[1]));

const logOf = (gameId: number) =>
  db
    .select()
    .from(events)
    .where(eq(events.game_id, gameId))
    .orderBy(asc(events.seq));

// Both files: who may download them, what they hold, and what they must not.
async function checkExports(game: GameDetails, scenario: Scenario) {
  const eventsCsv = await download(game.gameId, "events.csv");
  const snapshotsCsv = await download(game.gameId, "snapshots.csv");
  expect(eventsCsv.status).toBe(200);
  expect(snapshotsCsv.status).toBe(200);

  // EVT-031: one row per event, gapless seq from 1.
  const rows = await logOf(game.gameId);
  const seqs = seqsOf(eventsCsv.body);
  expect(seqs).toEqual(rows.map((_, i) => i + 1));

  // EVT-032: the round 1 snapshot, one row per city.
  const round1 = linesOf(snapshotsCsv.body)
    .slice(1)
    .filter((line) => line.split(",")[1] === "1");
  expect(round1.map((line) => line.split(",")[3]).sort()).toEqual(
    scenario.cities.map((c) => c.id).sort(),
  );

  // EVT-008: no player or teacher names, no emails.
  for (const { body } of [eventsCsv, snapshotsCsv]) {
    for (const name of [...NAMES, TEACHER_NAME, "@example.org"]) {
      expect(body).not.toContain(name);
    }
  }

  // ARCH-041: a stranger learns nothing; no session is refused.
  for (const file of ["events.csv", "snapshots.csv"]) {
    const other = await get(
      `/api/games/${game.gameId}/export/${file}`,
      stranger,
    );
    expect(other.status).toBe(404);
    expect(await other.json()).toMatchObject({ error: "NO_GAME" });
    expect((await get(`/api/games/${game.gameId}/export/${file}`)).status).toBe(
      401,
    );
  }
  return { events: eventsCsv.body, snapshots: snapshotsCsv.body };
}

describe("exports across a restart (ARCH-053, EVT-031, EVT-032)", () => {
  it("serves the same files for an ended game", async () => {
    const scenario = plainScenario();
    const game = await newGame(scenario);
    const teacher = await teacherOf(game);
    const players = [];
    for (const name of NAMES) players.push(await join(game, name));
    const red = await seat(players[0]!);

    await teacher.ok("startGame", {}, FORMULAS[0]);
    await red.until((m) => m.state.phase === "auction");
    const lot = red.latest!.state.lots[0]!.id;
    await red.ok("placeBid", { lot, amount: 53 }, FORMULAS[1]);
    await red.ok("setReady", { ready: true }, FORMULAS[2]);
    await teacher.ok("advancePhase");
    await red.until((m) => m.state.phase === "build");
    const { plot } = scenario.cities[0]!;
    const cell = { x: plot.x, y: plot.y };
    await red.ok("placeBuilding", { building: lot, cell }, FORMULAS[3]);
    await teacher.ok("advancePhase");
    await teacher.ok("advancePhase");
    await red.until((m) => m.state.round === 2);
    await teacher.ok("endGame");

    const before = await checkExports(game, scenario);
    // csv.ts: a cell that starts like a formula gets a leading apostrophe.
    for (const id of FORMULAS) {
      expect(before.events).toContain(`,'${id},`);
      expect(before.events).not.toContain(`,${id},`);
    }

    await restart();
    // An ended game is not rehydrated (ARCH-053); the files come from the log.
    expect(server.games.has(game.gameId)).toBe(false);
    const after = await checkExports(game, scenario);
    expect(after.events).toBe(before.events);
    expect(after.snapshots).toBe(before.snapshots);
  });

  it("carries a running game on from its snapshot and logs each action once", async () => {
    const scenario = plainScenario();
    const game = await newGame(scenario);
    const teacher = await teacherOf(game);
    const ana = await join(game, NAMES[0]!);
    for (const name of NAMES.slice(1)) await join(game, name);
    const red = await seat(ana);
    await teacher.ok("startGame");
    await red.until((m) => m.state.phase === "auction");
    const lot = red.latest!.state.lots[0]!.id;
    const bid = await red.ok("placeBid", { lot, amount: 40 }, "bid-1");
    // No round has ended yet, so no snapshot rows.
    const snapshotsBefore = await download(game.gameId, "snapshots.csv");
    expect(linesOf(snapshotsBefore.body)).toHaveLength(1);
    const eventsBefore = (await download(game.gameId, "events.csv")).body;

    await restart();
    expect(server.rehydrated).toBeGreaterThanOrEqual(1);
    expect(server.games.has(game.gameId)).toBe(true);
    expect((await server.games.get(game.gameId))!.version).toBe(bid.version);
    expect((await download(game.gameId, "events.csv")).body).toBe(eventsBefore);

    // The same seat and teacher reconnect and see the version they left.
    const red2 = await seat(ana);
    const teacher2 = await teacherOf(game);
    expect(red2.latest!.version).toBe(bid.version);
    expect(teacher2.latest!.version).toBe(bid.version);
    expect(red2.latest!.state.bids).toEqual({ [lot]: 40 });

    // A retry from before the restart is answered from the log (ARCH-012).
    expect(await red2.send("placeBid", { lot, amount: 40 }, "bid-1")).toEqual(
      bid,
    );
    const ready = await red2.ok("setReady", { ready: true }, "ready-1");
    expect(ready.version).toBe(bid.version + 1);
    expect(await red2.send("setReady", { ready: true }, "ready-1")).toEqual(
      ready,
    );

    await teacher2.ok("advancePhase");
    await teacher2.ok("advancePhase");
    await teacher2.ok("advancePhase");
    await red2.until((m) => m.state.round === 2);
    await teacher2.ok("endGame");

    const after = await checkExports(game, scenario);
    // The rows from before the restart are unchanged and come first.
    expect(after.events.startsWith(eventsBefore)).toBe(true);
    const rows = await logOf(game.gameId);
    const of = (id: string) => rows.filter((r) => r.client_action_id === id);
    expect(of("bid-1")).toHaveLength(1);
    expect(of("ready-1")).toHaveLength(1);
    expect(of("ready-1")[0]).toMatchObject({
      type: "auction.ready_set",
      outcome: "applied",
      version: bid.version + 1,
    });
    expect(after.events.match(/,bid-1,/g)).toHaveLength(1);
    expect(after.events.match(/,ready-1,/g)).toHaveLength(1);
  });
});
