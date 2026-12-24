// Plays the main game with a full class against a running server and measures
// it (#30, REQ-103, REQ-104). Makes its own teacher account and game.
//
//   npm run load-test -- --players 30 --rounds 3
//   npm run load-test -- --url https://staging.example.org --invite <code>
//
// Options: --url (http://localhost:3000), --invite (the server's
// TEACHER_INVITE_CODE; any value in development), --players (30), --rounds
// (3), --seconds (8, per auction and per build phase).
// Exits with 1 after a timeout, a lost connection, a slow p95 or a client
// that is not up to date at the end.

import { parseArgs } from "node:util";
import { io, type Socket } from "socket.io-client";
import type { TeacherProjection, TeamProjection } from "@cs/engine";
import {
  GAME_SOCKET_EVENTS,
  type ActionReply,
  type GameDetails,
  type JoinGameResponse,
  type Scenario,
  type ScenariosResponse,
  type StateMessage,
} from "@cs/shared";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:3000" },
    invite: { type: "string", default: "load-test" },
    players: { type: "string", default: "30" },
    rounds: { type: "string", default: "3" },
    seconds: { type: "string", default: "8" },
  },
});
const url = values.url.replace(/\/$/, "");
const playerCount = Number(values.players);
const rounds = Number(values.rounds);
const phaseMs = Number(values.seconds) * 1000;
const TARGET_MS = 500; // REQ-104

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const pick = <T>(list: readonly T[]): T | undefined =>
  list[Math.floor(Math.random() * list.length)];

// When each version was acked, and how long it took to reach every client.
const sentAt = new Map<number, number>();
const acks: number[] = [];
const arrivals: number[] = [];
const outcomes = new Map<string, number>();
const problems: string[] = [];

class Client<P> {
  readonly socket: Socket;
  latest: StateMessage<P> | undefined;
  readonly seen = new Map<number, number>(); // version -> time
  private ids = 0;

  constructor(
    readonly name: string,
    auth: object,
    headers: Record<string, string> = {},
  ) {
    this.socket = io(url, {
      auth,
      extraHeaders: headers,
      transports: ["websocket"],
    });
    this.socket.on(GAME_SOCKET_EVENTS.state, (m: StateMessage<P>) => {
      this.latest = m;
      if (!this.seen.has(m.version)) this.seen.set(m.version, Date.now());
    });
    this.socket.on("disconnect", (reason) => {
      if (reason !== "io client disconnect") {
        problems.push(`${name} disconnected: ${reason}`);
      }
    });
  }

  ready() {
    return new Promise<this>((resolve, reject) => {
      this.socket.once(GAME_SOCKET_EVENTS.state, () => resolve(this));
      this.socket.once("connect_error", (e) =>
        reject(new Error(`${this.name}: ${e.message}`)),
      );
    });
  }

  async send(type: string, payload: object = {}): Promise<ActionReply | null> {
    const start = Date.now();
    const reply = (await this.socket
      .timeout(5000)
      .emitWithAck(GAME_SOCKET_EVENTS.action, {
        clientActionId: `${this.ids++}-${type}`,
        type,
        payload,
      })
      .catch(() => null)) as ActionReply | null;
    acks.push(Date.now() - start);
    const outcome = !reply ? "TIMEOUT" : reply.ok ? "ok" : reply.code;
    outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
    if (reply?.ok) sentAt.set(reply.version, start);
    return reply;
  }
}

async function request<T>(
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ data: T; cookie: string }> {
  const res = await fetch(url + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      origin: new URL(url).origin,
      ...(body !== undefined && { "content-type": "application/json" }),
      ...headers,
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return {
    data: (await res.json()) as T,
    cookie: res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; "),
  };
}

// One thing a student might do now.
function decide(
  scenario: Scenario,
  { state }: StateMessage<TeamProjection>,
): [string, object] | null {
  const city = scenario.cities.find((c) => c.id === state.cityId);
  if (!city || !state.city) return null;
  const roll = Math.random();
  if (roll < 0.1) {
    const to = pick(scenario.cities.filter((c) => c.id !== city.id));
    const resource = pick(scenario.resources);
    if (to && resource) {
      return ["giftResource", { to: to.id, resource: resource.id, amount: 1 }];
    }
  }
  if (roll < 0.2) return ["setReady", { ready: !state.city.ready }];
  if (state.phase === "auction") {
    const lot = pick(state.lots);
    const held = lot ? (state.city.resources[lot.resource] ?? 0) : 0;
    if (!lot || held < scenario.auction.minBid) return null;
    return [
      "placeBid",
      { lot: lot.id, amount: 1 + Math.floor(Math.random() * held) },
    ];
  }
  const own = state.buildings.filter((b) => b.city === city.id);
  const stored = own.find((b) => !b.cell);
  if (stored) {
    // A random tile: some are taken or lack a neighbour, as with students.
    const { x, y, width, height } = city.plot;
    const cell = {
      x: x + Math.floor(Math.random() * width),
      y: y + Math.floor(Math.random() * height),
    };
    return ["placeBuilding", { building: stored.id, cell }];
  }
  const placed = pick(own);
  return placed ? ["toggleBuilding", { building: placed.id }] : null;
}

const percentile = (list: number[], p: number) =>
  [...list].sort((a, b) => a - b)[
    Math.min(list.length - 1, Math.floor(list.length * p))
  ] ?? 0;

async function main() {
  const id = Date.now().toString(36);
  const { cookie } = await request("/api/auth/sign-up/email", {
    name: "Load test",
    email: `load-test-${id}@example.com`,
    password: `load-${crypto.randomUUID()}`,
    inviteCode: values.invite,
  });
  const auth = { cookie, origin: new URL(url).origin };
  const { data: list } = await request<ScenariosResponse>(
    "/api/scenarios",
    undefined,
    auth,
  );
  const { data: game } = await request<GameDetails>(
    "/api/games",
    { scenario: list.scenarios[0] },
    auth,
  );
  const teacher = await new Client<TeacherProjection>(
    "teacher",
    { teacherGameId: game.gameId },
    auth,
  ).ready();
  const projector = await new Client<unknown>("projector", {
    roomCode: game.roomCode,
    projectorKey: game.projectorKey,
  }).ready();

  // The whole class at once, as at the start of a lesson.
  const joining = Date.now();
  const players = await Promise.all(
    Array.from({ length: playerCount }, async (_, i) => {
      const { data } = await request<JoinGameResponse>(
        `/api/games/${game.roomCode}/join`,
        { username: `Bot ${String(i + 1).padStart(2, "0")}` },
      );
      return new Client<TeamProjection>(data.username, {
        token: data.token,
      }).ready();
    }),
  );
  console.log(
    `${playerCount} players joined ${game.roomCode} in ${Date.now() - joining} ms`,
  );

  let playing = true;
  const loops = players.map(async (player) => {
    while (playing) {
      await sleep(800 + Math.random() * 1700);
      const now = player.latest;
      const running =
        now?.state.phase === "auction" || now?.state.phase === "build";
      const next = running ? decide(game.scenario, now) : null;
      if (playing && next) await player.send(...next);
    }
  });
  await teacher.send("startGame");
  for (let round = 1; round <= rounds; round++) {
    await sleep(phaseMs);
    await teacher.send("advancePhase", { from: "auction" });
    await sleep(phaseMs);
    await teacher.send("advancePhase", { from: "build" });
    await sleep(1000);
    if (round < rounds) await teacher.send("advancePhase", { from: "resolve" });
  }
  playing = false;
  await Promise.all(loops);
  await sleep(1000);

  // REQ-104: from sending the action to the new state on every client.
  const everyone = [teacher, projector, ...players];
  const final = Math.max(...sentAt.keys());
  for (const client of everyone) {
    if (client.latest?.version !== final) {
      problems.push(
        `${client.name} ended on version ${client.latest?.version}, not ${final}`,
      );
    }
    for (const [version, start] of sentAt) {
      const at = client.seen.get(version);
      if (at === undefined) problems.push(`${client.name} missed ${version}`);
      else arrivals.push(at - start);
    }
  }
  await teacher.send("endGame");
  for (const client of everyone) client.socket.disconnect();

  const line = (name: string, list: number[]) =>
    `${name}: p50 ${percentile(list, 0.5)} ms, p95 ${percentile(list, 0.95)} ms, max ${percentile(list, 1)} ms`;
  console.log(
    `actions: ${[...outcomes].map(([k, n]) => `${k} ${n}`).join(", ")}`,
  );
  console.log(line("send to ack", acks));
  console.log(line("send to state on every client", arrivals));
  if (percentile(arrivals, 0.95) > TARGET_MS) {
    problems.push(`p95 is over ${TARGET_MS} ms (REQ-104)`);
  }
  if (outcomes.has("TIMEOUT") || outcomes.has("INTERNAL")) {
    problems.push("some actions got no answer");
  }
  for (const problem of problems) console.error(`PROBLEM ${problem}`);
  process.exit(problems.length > 0 ? 1 : 0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
