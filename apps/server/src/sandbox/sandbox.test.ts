// End-to-end over real sockets: a teacher and five students on one server,
// checking that everyone stays in sync and private data stays private.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { io, type Socket } from "socket.io-client";
import {
  CLIENT_EVENTS,
  SANDBOX_NAMESPACE,
  SERVER_EVENTS,
  type Ack,
  type AdminMessage,
  type ClientIntent,
  type CreateGameResponse,
  type JoinResponse,
  type LoggedEvent,
  type Projection,
  type SocketAuth,
} from "@cs/idle";
import { createApp } from "../app.ts";
import { Sandbox, type SandboxOptions } from "./index.ts";
import { MemoryStore } from "./store.ts";

interface Harness {
  sandbox: Sandbox;
  server: Server;
  baseUrl: string;
}

const open: { harness?: Harness; clients: Client[] } = { clients: [] };

afterEach(async () => {
  for (const client of open.clients) client.socket.disconnect();
  open.clients = [];
  await open.harness?.sandbox.close();
  await new Promise<void>(
    (resolve) => open.harness?.server.close(() => resolve()) ?? resolve(),
  );
  open.harness = undefined;
});

async function start(
  tickMs = 0,
  options: Omit<SandboxOptions, "tickMs"> = {},
): Promise<Harness> {
  const sandbox = new Sandbox({ ...options, tickMs });
  const server = createServer(createApp({ sandbox }));
  sandbox.attach(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const harness = {
    sandbox,
    server,
    baseUrl: `http://localhost:${(server.address() as AddressInfo).port}`,
  };
  open.harness = harness;
  return harness;
}

async function post<T>(
  harness: Harness,
  path: string,
  body: unknown,
): Promise<{ status: number; body: T }> {
  const res = await fetch(`${harness.baseUrl}/api/sandbox${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as T };
}

class Client {
  latest: Projection | null = null;
  events: LoggedEvent[] = [];
  private actions = 0;

  constructor(readonly socket: Socket) {
    socket.on(SERVER_EVENTS.state, (projection: Projection) => {
      // Clients ignore anything older than what they already have.
      if (!this.latest || projection.version >= this.latest.version)
        this.latest = projection;
    });
    socket.on(SERVER_EVENTS.events, (rows: LoggedEvent[]) =>
      this.events.push(...rows),
    );
  }

  get state(): Projection {
    if (!this.latest) throw new Error("no state yet");
    return this.latest;
  }

  act(
    intent: ClientIntent,
    clientActionId = `a${++this.actions}`,
  ): Promise<Ack> {
    return this.socket
      .timeout(2000)
      .emitWithAck(CLIENT_EVENTS.action, { clientActionId, intent });
  }

  admin(message: AdminMessage): Promise<Ack> {
    return this.socket.timeout(2000).emitWithAck(CLIENT_EVENTS.admin, message);
  }

  async waitFor(
    check: (state: Projection) => boolean,
    timeout = 2000,
  ): Promise<Projection> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (this.latest && check(this.latest)) return this.latest;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(
      `timed out; last state v${this.latest?.version} phase ${this.latest?.phase}`,
    );
  }
}

async function connect(harness: Harness, auth: SocketAuth): Promise<Client> {
  const socket = io(`${harness.baseUrl}${SANDBOX_NAMESPACE}`, {
    auth,
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
  });
  const client = new Client(socket);
  open.clients.push(client);
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", reject);
  });
  await client.waitFor(() => true);
  return client;
}

async function classroom(
  harness: Harness,
  names = ["Ana", "Ben", "Cy", "Dee", "Eli"],
) {
  const created = await post<CreateGameResponse>(harness, "/games", {
    cityCount: 5,
  });
  const { code, teacherToken } = created.body;
  const teacher = await connect(harness, { code, token: teacherToken });
  const joined: JoinResponse[] = [];
  for (const name of names) {
    joined.push(
      (await post<JoinResponse>(harness, `/games/${code}/join`, { name })).body,
    );
  }
  const students = await Promise.all(
    joined.map((j) => connect(harness, { code, token: j.token })),
  );
  return { code, teacherToken, teacher, students, joined };
}

describe("sandbox over sockets", () => {
  it("spreads a class across cities and gives everyone the same game", async () => {
    const h = await start();
    const { teacher, students, joined } = await classroom(h);

    expect(new Set(joined.map((j) => j.cityId)).size).toBe(5);
    expect(teacher.state.audience).toBe("teacher");
    expect(teacher.state.allCities).toHaveLength(5);
    for (const [i, student] of students.entries()) {
      expect(student.state.me?.cityId).toBe(joined[i]?.cityId);
      expect(student.state.myCity?.id).toBe(joined[i]?.cityId);
      expect(student.state.phase).toBe("lobby");
    }

    expect(await teacher.act({ type: "start" })).toMatchObject({ ok: true });
    await Promise.all(
      students.map((s) => s.waitFor((p) => p.phase === "running")),
    );
  });

  it("shows one student's building to everyone, but keeps coins private", async () => {
    const h = await start();
    const { teacher, students, joined } = await classroom(h);
    await teacher.act({ type: "start" });
    const ana = students[0] as Client;
    const ben = students[1] as Client;
    const anaCity = joined[0]?.cityId;
    await ana.waitFor((p) => p.phase === "running");

    const farmTile = {
      red: [3, 3],
      green: [9, 2],
      pink: [12, 8],
      blue: [13, 12],
      yellow: [2, 13],
    }[anaCity ?? "red"] ?? [0, 0];
    const ack = await ana.act({
      type: "build",
      payload: { kind: "farm", x: farmTile[0] ?? 0, y: farmTile[1] ?? 0 },
    });
    expect(ack).toMatchObject({ ok: true });

    const seen = await ben.waitFor(
      (p) =>
        p.cities
          .find((c) => c.id === anaCity)
          ?.buildings.some((b) => b.kind === "farm") ?? false,
    );
    expect(seen.version).toBe((ack as { version: number }).version);
    expect(JSON.stringify(seen.cities)).not.toContain('"coins"');
    expect(seen.myCity?.id).toBe(joined[1]?.cityId);
    await teacher.waitFor(
      (p) => p.allCities?.find((c) => c.id === anaCity)?.coins === 40,
    );
  });

  it("runs a trade and a market order between two students", async () => {
    const h = await start();
    const { teacher, students, joined } = await classroom(h);
    await teacher.act({ type: "start" });
    const [ana, ben] = students as [Client, Client];
    await ben.waitFor((p) => p.phase === "running");

    const proposed = await ana.act({
      type: "proposeTrade",
      payload: {
        to: joined[1]?.cityId ?? "green",
        give: { wood: 5 },
        get: { coins: 8 },
      },
    });
    expect(proposed).toMatchObject({ ok: true });
    const offer = (
      await ben.waitFor((p) => p.offers.some((o) => o.status === "open"))
    ).offers[0];
    expect(
      await ben.act({
        type: "acceptTrade",
        payload: { offerId: offer?.id ?? "" },
      }),
    ).toMatchObject({ ok: true });
    await ana.waitFor(
      (p) => p.myCity?.goods.wood === 15 && p.myCity.tradesCompleted === 1,
    );

    const before = ana.state.market.copper.buy;
    for (let i = 0; i < 3; i++) {
      await ben.act({
        type: "marketBuy",
        payload: { good: "copper", amount: 1 },
      });
    }
    await ana.waitFor((p) => p.market.copper.stock === 97);
    expect(ana.state.market.copper.buy).toBeGreaterThanOrEqual(before);
  });

  it("keeps the proposing city's holdings and names away from the other team", async () => {
    const h = await start();
    const { code, teacherToken, teacher, students, joined } = await classroom(
      h,
      ["Ana", "Ben"],
    );
    await teacher.act({ type: "start" });
    const [ana, ben] = students as [Client, Client];
    await ben.waitFor((p) => p.phase === "running");
    const anaCoins = ana.state.myCity?.coins;

    await ana.act({
      type: "proposeTrade",
      payload: {
        to: joined[1]?.cityId ?? "green",
        give: { wood: 5 },
        get: { coins: 8 },
      },
    });
    const offer = (
      await ben.waitFor((p) => p.offers.some((o) => o.status === "open"))
    ).offers[0];
    await ben.act({
      type: "acceptTrade",
      payload: { offerId: offer?.id ?? "" },
    });

    // The teacher gets the full row: both cities' holdings before the swap.
    await teacher.waitFor(() =>
      teacher.events.some((e) => e.type === "trade.accepted"),
    );
    const full = teacher.events.find((e) => e.type === "trade.accepted");
    expect(full?.payload).toMatchObject({
      fromBefore: { coins: anaCoins },
      toBefore: expect.any(Object),
    });
    // Ana's city reached "first-trade" by Ben's action; the teacher sees who.
    expect(
      teacher.events.find(
        (e) => e.type === "goal.achieved" && e.city === joined[0]?.cityId,
      )?.actorName,
    ).toBe("Ben");

    // Ben's team gets the trade without Ana's coins and goods.
    await ben.waitFor(() =>
      ben.events.some((e) => e.type === "trade.accepted"),
    );
    const live = ben.events.find((e) => e.type === "trade.accepted");
    expect(live?.payload).toHaveProperty("offer");
    expect(live?.payload).not.toHaveProperty("fromBefore");
    expect(live?.payload).not.toHaveProperty("toBefore");
    expect(live?.actorName).toBe("Ben");

    // Ana's team sees its goal, but not the name of the student who caused it.
    await ana.waitFor(() => ana.events.some((e) => e.type === "goal.achieved"));
    const goal = ana.events.find((e) => e.type === "goal.achieved");
    expect(goal?.city).toBe(joined[0]?.cityId);
    expect(goal?.actorName).toBeUndefined();
    expect(JSON.stringify(ana.events)).not.toContain("Ben");

    // The same holds for the recent events sent on connecting.
    const benAgain = await connect(h, { code, token: joined[1]?.token ?? "" });
    await benAgain.waitFor(() =>
      benAgain.events.some((e) => e.type === "trade.accepted"),
    );
    expect(
      benAgain.events.find((e) => e.type === "trade.accepted")?.payload,
    ).not.toHaveProperty("fromBefore");
    const anaAgain = await connect(h, { code, token: joined[0]?.token ?? "" });
    await anaAgain.waitFor(() =>
      anaAgain.events.some((e) => e.type === "goal.achieved"),
    );
    expect(JSON.stringify(anaAgain.events)).not.toContain("Ben");
    const teacherAgain = await connect(h, { code, token: teacherToken });
    await teacherAgain.waitFor(() =>
      teacherAgain.events.some((e) => e.type === "trade.accepted"),
    );
    expect(
      teacherAgain.events.find((e) => e.type === "trade.accepted")?.payload,
    ).toHaveProperty("fromBefore");
  });

  it("holds a Town Meeting and everyone sees the result", async () => {
    const h = await start();
    const { teacher, students } = await classroom(h);
    await teacher.act({ type: "start" });
    await teacher.act({
      type: "startMeeting",
      payload: { policyIds: ["river-protection"] },
    });
    await Promise.all(
      students.map((s) => s.waitFor((p) => p.phase === "meeting")),
    );

    for (const [i, student] of students.entries()) {
      const ack = await student.act({
        type: "vote",
        payload: { policyId: "river-protection", yes: i < 3 },
      });
      expect(ack).toMatchObject({ ok: true });
    }
    await teacher.waitFor((p) => p.meeting?.votedCities.length === 5);
    expect((students[0] as Client).state.meeting?.votes).toBeUndefined();

    await teacher.act({ type: "closeMeeting" });
    await Promise.all(
      students.map((s) =>
        s.waitFor(
          (p) => p.policies.includes("river-protection") && p.season === 2,
        ),
      ),
    );
    expect(
      (students[4] as Client).state.meetingResults[0]?.tally[
        "river-protection"
      ],
    ).toEqual({ yes: 3, no: 2 });
  });

  it("rejects bad actions with a reason and logs them for research", async () => {
    const h = await start();
    const { code, teacherToken, teacher, students } = await classroom(h);
    const ana = students[0] as Client;

    expect(
      await ana.act({ type: "build", payload: { kind: "farm", x: 0, y: 0 } }),
    ).toMatchObject({
      ok: false,
      code: "WRONG_PHASE",
    });
    expect(await ana.act({ type: "start" })).toMatchObject({
      ok: false,
      code: "NOT_ALLOWED",
    });
    await teacher.act({ type: "start" });
    expect(
      await ana.act({ type: "build", payload: { kind: "farm", x: 0, y: 0 } }),
    ).toMatchObject({
      ok: false,
      code: "NOT_YOUR_LAND",
    });

    const projector = await connect(h, { code, role: "projector" });
    expect(projector.state.myCity).toBeNull();
    expect(projector.state.offers).toEqual([]);
    expect(await projector.act({ type: "start" })).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });

    await expect(connect(h, { code, token: "nope" })).rejects.toThrow(
      "BAD_TOKEN",
    );
    await expect(connect(h, { code: "ZZZZZ", token: "nope" })).rejects.toThrow(
      "NO_GAME",
    );

    const log = await fetch(`${h.baseUrl}/api/sandbox/games/${code}/log`, {
      headers: { authorization: `Bearer ${teacherToken}` },
    });
    const rows = (await log.json()) as LoggedEvent[];
    expect(
      rows.filter((r) => r.outcome === "rejected").map((r) => r.errorCode),
    ).toEqual(
      expect.arrayContaining(["WRONG_PHASE", "NOT_ALLOWED", "NOT_YOUR_LAND"]),
    );
    expect(rows.every((r) => !("name" in r.payload))).toBe(true);
    expect(
      (await fetch(`${h.baseUrl}/api/sandbox/games/${code}/log`)).status,
    ).toBe(404);
  });

  it("validates joins", async () => {
    const h = await start();
    const { code } = (await post<CreateGameResponse>(h, "/games", {})).body;
    expect((await post(h, `/games/${code}/join`, { name: "Ana" })).status).toBe(
      201,
    );
    expect((await post(h, `/games/${code}/join`, { name: "ana" })).status).toBe(
      409,
    );
    expect((await post(h, `/games/${code}/join`, { name: "x" })).status).toBe(
      400,
    );
    expect((await post(h, `/games/NOPE1/join`, { name: "Ben" })).status).toBe(
      404,
    );
    expect((await post(h, "/games", { cityCount: 9 })).status).toBe(400);
    expect(
      (await fetch(`${h.baseUrl}/api/sandbox/games/${code.toLowerCase()}`))
        .status,
    ).toBe(200);
  });

  it("treats a retried action as a duplicate instead of doing it twice", async () => {
    const h = await start();
    const { teacher, students } = await classroom(h, ["Ana", "Ben"]);
    await teacher.act({ type: "start" });
    const ana = students[0] as Client;
    await ana.waitFor((p) => p.phase === "running");
    const intent: ClientIntent = {
      type: "marketSell",
      payload: { good: "wood", amount: 1 },
    };

    const first = await ana.act(intent, "same-id");
    const retry = await ana.act(intent, "same-id");
    expect(first).toMatchObject({ ok: true });
    expect(retry).toMatchObject({
      ok: true,
      duplicate: true,
      version: (first as { version: number }).version,
    });
    await ana.waitFor((p) => p.myCity?.goods.wood === 19);
  });

  it("runs an action once when the ack was lost and the client retries", async () => {
    const h = await start();
    const { code, teacherToken, teacher, students, joined } = await classroom(
      h,
      ["Ana", "Ben"],
    );
    await teacher.act({ type: "start" });
    const ana = students[0] as Client;
    await ana.waitFor((p) => p.phase === "running");
    const [x, y] = { red: [3, 3], green: [9, 2] }[
      joined[0]?.cityId as "red" | "green"
    ] ?? [0, 0];
    const intent: ClientIntent = {
      type: "build",
      payload: { kind: "farm", x: x ?? 0, y: y ?? 0 },
    };

    // The first attempt arrives, but its ack never reaches the student…
    ana.socket.emit(CLIENT_EVENTS.action, { clientActionId: "lost", intent });
    await ana.waitFor((p) => (p.myCity?.buildings.length ?? 0) > 1);
    // …so they press "Try again", which sends the same id.
    expect(await ana.act(intent, "lost")).toMatchObject({
      ok: true,
      duplicate: true,
    });

    const log = (await (
      await fetch(`${h.baseUrl}/api/sandbox/games/${code}/log`, {
        headers: { authorization: `Bearer ${teacherToken}` },
      })
    ).json()) as LoggedEvent[];
    expect(log.filter((row) => row.type === "building.built")).toHaveLength(1);
  });

  it("rejects malformed messages without crashing or storing them", async () => {
    const h = await start();
    const { code, teacherToken, teacher, students, joined } = await classroom(
      h,
      ["Ana", "Ben"],
    );
    await teacher.act({ type: "start" });
    const ana = students[0] as Client;
    const ben = students[1] as Client;
    await ana.waitFor((p) => p.phase === "running");
    const raw = (client: Client, event: string, message: unknown) =>
      client.socket.timeout(2000).emitWithAck(event, message) as Promise<Ack>;
    const bad = { ok: false, code: "BAD_REQUEST" };

    // Each of these used to throw inside the handler and end the process.
    for (const intent of [
      { type: "upgrade" },
      { type: "toString" },
      { type: "__proto__", payload: {} },
      { type: "proposeTrade", payload: { to: "__proto__", give: {}, get: {} } },
      { type: "marketBuy", payload: { good: "food", amount: 1, junk: "x" } },
    ]) {
      expect(
        await raw(ana, CLIENT_EVENTS.action, { clientActionId: "x", intent }),
      ).toMatchObject(bad);
    }
    expect(await raw(ana, CLIENT_EVENTS.action, null)).toMatchObject(bad);

    // A typo'd admin change doesn't remove anyone.
    const benId = joined[1]?.playerId;
    expect(
      await raw(teacher, CLIENT_EVENTS.admin, {
        type: "renamePlayer",
        playerId: benId,
      }),
    ).toMatchObject(bad);
    expect(teacher.state.roster?.some((p) => p.playerId === benId)).toBe(true);

    // Anything over the size limit closes that one connection.
    const closed = new Promise((resolve) =>
      ana.socket.once("disconnect", resolve),
    );
    ana.socket.emit(CLIENT_EVENTS.action, {
      clientActionId: "big",
      intent: { type: "x", junk: "j".repeat(64 * 1024) },
    });
    await closed;

    // The server is still up for everyone else.
    expect(
      await ben.act({
        type: "marketSell",
        payload: { good: "wood", amount: 1 },
      }),
    ).toMatchObject({ ok: true });

    const rows = (await (
      await fetch(`${h.baseUrl}/api/sandbox/games/${code}/log`, {
        headers: { authorization: `Bearer ${teacherToken}` },
      })
    ).json()) as LoggedEvent[];
    const invalid = rows.filter((row) => row.type === "action.invalid");
    // Five bad intents, the null message and the teacher's typo'd change
    // (EVT-032).
    expect(invalid).toHaveLength(7);
    expect(invalid.every((row) => row.errorCode === "BAD_REQUEST")).toBe(true);
    expect(invalid.filter((row) => row.actor === "teacher")).toHaveLength(1);
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain("junk");
    expect(dump).not.toContain("__proto__");
  });

  it("picks up where it left off after a reconnect", async () => {
    const h = await start();
    const { code, teacher, students, joined } = await classroom(h, [
      "Ana",
      "Ben",
    ]);
    await teacher.act({ type: "start" });
    const ana = students[0] as Client;
    await ana.waitFor((p) => p.phase === "running");
    await ana.act({ type: "marketSell", payload: { good: "wood", amount: 2 } });
    ana.socket.disconnect();

    await teacher.act({ type: "pause" });
    const again = await connect(h, { code, token: joined[0]?.token ?? "" });
    expect(again.state.phase).toBe("paused");
    expect(again.state.myCity?.goods.wood).toBe(18);
    expect(again.state.me?.name).toBe("Ana");
  });

  it("lets the teacher move and remove students", async () => {
    const h = await start();
    const { teacher, students, joined } = await classroom(h, ["Ana", "Ben"]);
    const ana = students[0] as Client;
    const target = joined[1]?.cityId ?? "green";

    expect(
      await teacher.admin({
        type: "movePlayer",
        playerId: joined[0]?.playerId ?? "",
        cityId: target,
      }),
    ).toMatchObject({ ok: true });
    await ana.waitFor((p) => p.myCity?.id === target);
    expect(
      await ana.admin({
        type: "removePlayer",
        playerId: joined[1]?.playerId ?? "",
      }),
    ).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });

    const ben = students[1] as Client;
    const gone = new Promise((resolve) =>
      ben.socket.once("disconnect", resolve),
    );
    await teacher.admin({
      type: "removePlayer",
      playerId: joined[1]?.playerId ?? "",
    });
    await gone;
    await teacher.waitFor((p) =>
      p.cities.every((c) => !c.players.includes("Ben")),
    );
  });

  it("lets the teacher rename students and lock the game (REQ-109)", async () => {
    const h = await start();
    const { code, teacher, students, joined } = await classroom(h, [
      "Ana",
      "Ben",
    ]);
    const ana = students[0] as Client;
    const anaId = joined[0]?.playerId ?? "";

    expect(
      await teacher.admin({
        type: "renamePlayer",
        playerId: anaId,
        name: "Bo",
      }),
    ).toMatchObject({ ok: true });
    await ana.waitFor((p) => p.me?.name === "Bo");
    await teacher.waitFor((p) => p.roster?.[0]?.name === "Bo");
    expect(
      await teacher.admin({
        type: "renamePlayer",
        playerId: anaId,
        name: "Fuck",
      }),
    ).toMatchObject({ ok: false, code: "BAD_NAME" });
    expect(
      await ana.admin({ type: "renamePlayer", playerId: anaId, name: "Cy" }),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });
    // A name the server can't store is refused as malformed (ARCH-081).
    expect(
      await teacher.admin({
        type: "renamePlayer",
        playerId: anaId,
        name: "x".repeat(100),
      }),
    ).toMatchObject({ ok: false, code: "BAD_REQUEST" });

    expect(
      await teacher.act({ type: "lockRoom", payload: { locked: true } }),
    ).toMatchObject({ ok: true });
    await ana.waitFor((p) => p.locked);
    const refused = await post<{ error: string }>(h, `/games/${code}/join`, {
      name: "Dee",
    });
    expect(refused.status).toBe(403);
    expect(refused.body.error).toBe("ROOM_LOCKED");
    // A student already in the game reconnects with their token.
    ana.socket.disconnect();
    const back = await connect(h, { code, token: joined[0]?.token ?? "" });
    expect(back.state.me?.name).toBe("Bo");

    await teacher.act({ type: "lockRoom", payload: { locked: false } });
    const dee = await post<JoinResponse>(h, `/games/${code}/join`, {
      name: "Dee",
    });
    expect(dee.status).toBe(201);
  });

  it("refuses a profane name over HTTP and logs it without the name", async () => {
    const h = await start();
    const created = await post<CreateGameResponse>(h, "/games", {});
    const { code } = created.body;
    const res = await post<{ error: string; message: string }>(
      h,
      `/games/${code}/join`,
      { name: "Sh1t" },
    );
    expect(res).toEqual({
      status: 400,
      body: { error: "BAD_NAME", message: "Please pick another name." },
    });
    const room = h.sandbox.get(code);
    expect(room?.log.at(-1)).toMatchObject({
      type: "player.joined",
      outcome: "rejected",
      errorCode: "BAD_NAME",
      payload: {},
    });
    expect(JSON.stringify(room?.log)).not.toMatch(/sh1t/i);
  });

  it("shows teammates who did what, keeps names out of the log", async () => {
    const h = await start();
    // Two cities, four students: Ana and Cy share one city, Ben and Dee the other.
    const created = await post<CreateGameResponse>(h, "/games", {
      cityCount: 2,
    });
    const { code, teacherToken } = created.body;
    const teacher = await connect(h, { code, token: teacherToken });
    const joined: JoinResponse[] = [];
    for (const name of ["Ana", "Ben", "Cy", "Dee"]) {
      joined.push(
        (await post<JoinResponse>(h, `/games/${code}/join`, { name })).body,
      );
    }
    const [ana, ben, cy] = (await Promise.all(
      joined.slice(0, 3).map((j) => connect(h, { code, token: j.token })),
    )) as [Client, Client, Client];
    expect(joined[0]?.cityId).toBe(joined[2]?.cityId);
    await teacher.act({ type: "start" });
    await ana.waitFor((p) => p.phase === "running");

    await ana.act({ type: "marketSell", payload: { good: "wood", amount: 1 } });
    await ana.act({
      type: "reflect",
      payload: { season: 1, text: "Keep the river clean" },
    });

    await cy.waitFor(() =>
      cy.events.some((e) => e.type === "market.sold" && e.actorName === "Ana"),
    );
    const team = await cy.waitFor(
      // The sale and the answer can arrive in two updates.
      (p) =>
        p.team?.find((m) => m.name === "Ana")?.contribution?.market === 1 &&
        p.reflections.length > 0,
    );
    expect(team.team?.map((m) => m.name).sort()).toEqual(["Ana", "Cy"]);
    expect(team.reflections[0]).toMatchObject({
      text: "Keep the river clean",
      author: "Ana",
    });

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ben.events.some((e) => e.type === "market.sold")).toBe(false);
    expect(ben.state.reflections).toEqual([]);

    const roster = await teacher.waitFor(
      (p) =>
        p.roster?.find((r) => r.name === "Ana")?.contribution?.reflections ===
        1,
    );
    expect(roster.reflections.map((r) => r.author)).toEqual(["Ana"]);

    const log = (await (
      await fetch(`${h.baseUrl}/api/sandbox/games/${code}/log`, {
        headers: { authorization: `Bearer ${teacherToken}` },
      })
    ).json()) as LoggedEvent[];
    expect(JSON.stringify(log)).not.toContain("Ana");
  });

  it("ticks on its own while running, and stops when paused", async () => {
    const h = await start(20);
    const { teacher, students } = await classroom(h, ["Ana"]);
    const ana = students[0] as Client;
    await teacher.act({ type: "start" });
    await ana.waitFor((p) => p.tick >= 3);

    await teacher.act({ type: "pause" });
    const paused = (await ana.waitFor((p) => p.phase === "paused")).tick;
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(ana.state.tick).toBe(paused);

    await teacher.act({ type: "setSpeed", payload: { speed: 4 } });
    await teacher.act({ type: "resume" });
    await ana.waitFor((p) => p.tick >= paused + 8, 1500);
  });
});

describe("sandbox limits", () => {
  it("limits new games per address per minute (ARCH-097)", async () => {
    let now = 0;
    const h = await start(0, {
      limits: { createsPerMinute: 2 },
      now: () => now,
    });
    for (let i = 0; i < 2; i++) {
      expect((await post(h, "/games", { cityCount: 2 })).status).toBe(201);
    }
    expect(await post(h, "/games", { cityCount: 2 })).toEqual({
      status: 429,
      body: {
        error: "TOO_MANY_TRIES",
        message: "Too many tries. Wait a minute, then try again.",
      },
    });
    now += 60_000;
    expect((await post(h, "/games", { cityCount: 2 })).status).toBe(201);
  });

  it("limits join requests per address per minute (ARCH-097)", async () => {
    const h = await start(0, { limits: { joinsPerMinute: 3 } });
    const { body } = await post<CreateGameResponse>(h, "/games", {
      cityCount: 2,
    });
    for (const name of ["Ana", "Ben"]) {
      const joined = await post(h, `/games/${body.code}/join`, { name });
      expect(joined.status).toBe(201);
    }
    // Guessing codes counts too.
    expect((await post(h, "/games/ZZZZZ/join", { name: "Cy" })).status).toBe(
      404,
    );
    const limited = await post<{ error: string }>(
      h,
      `/games/${body.code}/join`,
      { name: "Dee" },
    );
    expect(limited.status).toBe(429);
    expect(limited.body.error).toBe("TOO_MANY_TRIES");
  });

  it("caps the games held at once (ARCH-098)", async () => {
    const h = await start(0, { limits: { maxRooms: 2 } });
    for (let i = 0; i < 2; i++) {
      expect((await post(h, "/games", { cityCount: 2 })).status).toBe(201);
    }
    const refused = await post<{ error: string; message: string }>(
      h,
      "/games",
      { cityCount: 2 },
    );
    expect(refused.status).toBe(503);
    expect(refused.body.error).toBe("SERVER_FULL");
    expect(h.sandbox.rooms.size).toBe(2);
  });

  it("caps the games one address holds at once (ARCH-098)", async () => {
    const h = await start(0, { limits: { maxRoomsPerClient: 2 } });
    const codes: string[] = [];
    for (let i = 0; i < 2; i++) {
      const made = await post<CreateGameResponse>(h, "/games", {
        cityCount: 2,
      });
      expect(made.status).toBe(201);
      codes.push(made.body.code);
    }
    // Under the per-minute limit, but holding its share of the server.
    const refused = await post<{ error: string; message: string }>(
      h,
      "/games",
      { cityCount: 2 },
    );
    expect(refused.status).toBe(429);
    // Its own message: waiting a minute does not free a slot.
    expect(refused.body).toEqual({
      error: "TOO_MANY_TRIES",
      message:
        "This network already has 2 games on the server, ended ones included. Reuse one, or try again later.",
    });
    expect(h.sandbox.rooms.size).toBe(2);

    // A game swept out after 12 idle hours frees a slot.
    const old = h.sandbox.rooms.get(codes[0] ?? "");
    if (!old) throw new Error("no room");
    old.lastActivity = Date.now() - 13 * 60 * 60 * 1000;
    expect((await post(h, "/games", { cityCount: 2 })).status).toBe(201);
    expect(h.sandbox.rooms.has(codes[0] ?? "")).toBe(false);
  });

  it("caps the students in one game (ARCH-099)", async () => {
    const h = await start(0, { limits: { maxPlayersPerRoom: 2 } });
    const { body } = await post<CreateGameResponse>(h, "/games", {
      cityCount: 2,
    });
    for (const name of ["Ana", "Ben"]) {
      const joined = await post(h, `/games/${body.code}/join`, { name });
      expect(joined.status).toBe(201);
    }
    const full = await post<{ error: string }>(h, `/games/${body.code}/join`, {
      name: "Cy",
    });
    expect(full.status).toBe(409);
    expect(full.body.error).toBe("GAME_FULL");
  });

  it("allows a real class by default", async () => {
    const h = await start();
    expect(h.sandbox.limits).toEqual({
      createsPerMinute: 10,
      joinsPerMinute: 120,
      maxRooms: 200,
      maxRoomsPerClient: 20,
      maxPlayersPerRoom: 60,
    });
    const { teacher, joined } = await classroom(
      h,
      Array.from({ length: 35 }, (_, i) => `Student ${i + 1}`),
    );
    expect(joined.every((j) => j.token)).toBe(true);
    // The joins broadcast one after another; wait for the last.
    await teacher.waitFor((p) => p.roster?.length === 35);
  });
});

describe("sweeping idle games (ARCH-098)", () => {
  const thirteenHoursAgo = () => Date.now() - 13 * 60 * 60 * 1000;

  it("keeps a game someone is connected to, and keeps saving it", async () => {
    const store = new MemoryStore();
    const h = await start(0, { store });
    const { code, teacher } = await classroom(h, ["Ana"]);
    const room = h.sandbox.rooms.get(code);
    if (!room) throw new Error("no room");
    room.lastActivity = thirteenHoursAgo();

    // A new game sweeps; the open teacher tab means this one isn't idle.
    expect((await post(h, "/games", { cityCount: 2 })).status).toBe(201);
    expect(h.sandbox.rooms.has(code)).toBe(true);

    expect(await teacher.act({ type: "start" })).toMatchObject({ ok: true });
    await h.sandbox.save();
    const saved = (await store.loadGames(0)).find((g) => g.code === code);
    expect(saved?.state.phase).toBe("running");
    expect((await store.loadEvents(code)).map((row) => row.type)).toContain(
      "game.started",
    );
  });

  it("saves a swept game's last changes before dropping it", async () => {
    const store = new MemoryStore();
    const h = await start(0, { store });
    const made = await post<CreateGameResponse>(h, "/games", { cityCount: 2 });
    const room = h.sandbox.rooms.get(made.body.code);
    if (!room) throw new Error("no room");
    await h.sandbox.save();
    // A change nobody has saved yet, in a game nobody is connected to.
    room.join("Ana");
    room.lastActivity = thirteenHoursAgo();

    expect((await post(h, "/games", { cityCount: 2 })).status).toBe(201);
    expect(h.sandbox.rooms.has(made.body.code)).toBe(false);
    await h.sandbox.save();
    expect(
      (await store.loadEvents(made.body.code)).map((row) => row.type),
    ).toContain("player.joined");
  });

  it("retries a swept game's save that failed", async () => {
    class FailsOnce extends MemoryStore {
      failNext = false;
      override async saveGame(game: Parameters<MemoryStore["saveGame"]>[0]) {
        if (this.failNext) {
          this.failNext = false;
          throw new Error("database away");
        }
        return super.saveGame(game);
      }
    }
    const store = new FailsOnce();
    const h = await start(0, { store });
    const made = await post<CreateGameResponse>(h, "/games", { cityCount: 2 });
    const room = h.sandbox.rooms.get(made.body.code);
    if (!room) throw new Error("no room");
    await h.sandbox.save();
    room.join("Ana");
    room.lastActivity = thirteenHoursAgo();
    store.failNext = true;

    // The sweep's save fails; the game is gone from memory but not lost.
    expect((await post(h, "/games", { cityCount: 2 })).status).toBe(201);
    expect(h.sandbox.rooms.has(made.body.code)).toBe(false);
    await h.sandbox.save();
    expect(
      (await store.loadEvents(made.body.code)).map((row) => row.type),
    ).toContain("player.joined");
  });
});
