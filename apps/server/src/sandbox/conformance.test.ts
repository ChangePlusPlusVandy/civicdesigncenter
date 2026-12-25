// Checks the sandbox server against ARCHITECTURE.md §11, EVENTS.md §7 and
// the concrete claims in IDLE-PROTOTYPE.md that no other test pins down.
// Each test cites the requirement or quotes the section it checks.

import { readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { io, type Socket } from "socket.io-client";
import {
  CLIENT_EVENTS,
  SANDBOX_NAMESPACE,
  type Ack,
  MAP_HEIGHT,
  MAP_WIDTH,
  getMap,
  mapOf,
  placementProblem,
  type CityState,
  type ClientIntent,
  type CreateGameResponse,
} from "@cs/idle";
import { createApp } from "../app.ts";
import { clientKey } from "../rate-limit.ts";
import { Sandbox, SANDBOX_LIMITS } from "./index.ts";
import { GameRoom, hashToken, type Identity } from "./room.ts";

const teacher: Identity = { kind: "teacher" };
const projector: Identity = { kind: "projector" };

// A started two-city game with Ana and Ben in different cities, and Cal on
// Ana's team.
function classRoom() {
  const room = new GameRoom("ABCDE", { tickMs: 0, cityCount: 2 });
  const join = (name: string) => {
    const joined = room.join(name);
    if ("error" in joined) throw new Error(joined.message);
    return joined;
  };
  const ana = join("Ana");
  const ben = join("Ben");
  const cal = join("Cal");
  expect(ana.player.cityId).not.toBe(ben.player.cityId);
  // Cal joined the smallest team; put them with Ana.
  room.admin({
    type: "movePlayer",
    playerId: cal.player.id,
    cityId: ana.player.cityId,
  });
  expect(room.act(teacher, "t1", { type: "start" }).ok).toBe(true);
  const id = (joined: typeof ana): Identity => ({
    kind: "player",
    player: joined.player,
  });
  return {
    room,
    ana: id(ana),
    ben: id(ben),
    cal: id(cal),
    tokens: [ana.token, ben.token, cal.token],
  };
}

const farmAt = (x: number, y: number): ClientIntent => ({
  type: "build",
  payload: { kind: "farm", x, y },
});

// A farm on the first cell of the student's land where one may go.
function farm(room: GameRoom, who: Identity): ClientIntent {
  if (who.kind !== "player") throw new Error("not a player");
  const map = mapOf(room.state);
  const city = room.state.cities[who.player.cityId] as CityState;
  for (let y = 0; y < MAP_HEIGHT; y++)
    for (let x = 0; x < MAP_WIDTH; x++)
      if (!placementProblem(map, city, "farm", x, y)) return farmAt(x, y);
  throw new Error("no farm spot");
}

function trade(room: GameRoom, from: Identity, to: Identity) {
  if (from.kind !== "player" || to.kind !== "player") throw new Error();
  expect(
    room.act(from, "offer", {
      type: "proposeTrade",
      payload: {
        to: to.player.cityId,
        give: { food: 1 },
        get: { coins: 1 },
      },
    }).ok,
  ).toBe(true);
  const offerId = room.state.offers.find((o) => o.status === "open")?.id ?? "";
  expect(
    room.act(to, "accept", { type: "acceptTrade", payload: { offerId } }).ok,
  ).toBe(true);
  const row = room.log.find((r) => r.type === "trade.accepted");
  if (!row) throw new Error("no trade.accepted row");
  return row;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("ARCH-090: the sandbox follows the action pipeline rules", () => {
  it("changes state only through accepted actions, with a full versioned projection (ARCH-010, ARCH-021)", () => {
    const { room, ana } = classRoom();
    const version = room.version;
    const refused = room.act(ana, "bad", farmAt(-1, -1));
    expect(refused.ok).toBe(false);
    expect(room.version).toBe(version);

    const projection = room.projectionFor(ana);
    expect(projection.version).toBe(room.version);
    expect(projection.cities.length).toBe(2);
    expect(projection.myCity).not.toBeNull();
  });

  it("de-duplicates clientActionId per participant, even with another payload (ARCH-012)", () => {
    const { room, ana, ben } = classRoom();
    const first = room.act(ana, "same", {
      type: "marketBuy",
      payload: { good: "food", amount: 1 },
    });
    expect(first.ok).toBe(true);
    const state = room.state;
    const retry = room.act(ana, "same", {
      type: "marketBuy",
      payload: { good: "wood", amount: 2 },
    });
    expect(retry).toMatchObject({ ok: true, duplicate: true });
    expect(room.state).toBe(state);
    // Another participant may use the same id.
    expect(
      room.act(ben, "same", {
        type: "marketBuy",
        payload: { good: "food", amount: 1 },
      }),
    ).not.toHaveProperty("duplicate");
  });
});

describe("ARCH-091: sandbox tables", () => {
  it("only touches tables prefixed sandbox_, never the main game's", () => {
    const dir = new URL(".", import.meta.url);
    const sources = readdirSync(dir)
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .map((name) => readFileSync(new URL(name, dir), "utf8"));
    const tables = sources.flatMap((source) =>
      [
        ...source.matchAll(
          /\b(?:FROM|INTO|JOIN|UPDATE|TABLE(?: IF NOT EXISTS)?)\s+([a-z_]+)/g,
        ),
      ].map((match) => match[1]),
    );
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) expect(table).toMatch(/^sandbox_/);
    for (const source of sources) expect(source).not.toMatch(/from "\.\.\/db/);
  });
});

describe("ARCH-092: message size", () => {
  const open: { sandbox?: Sandbox; server?: Server; sockets: Socket[] } = {
    sockets: [],
  };

  afterEach(async () => {
    for (const socket of open.sockets) socket.disconnect();
    open.sockets = [];
    await open.sandbox?.close();
    await new Promise<void>(
      (resolve) => open.server?.close(() => resolve()) ?? resolve(),
    );
  });

  it("closes a socket that sends a message over 16 KB, and keeps serving", async () => {
    const sandbox = new Sandbox({ tickMs: 0 });
    const server = createServer(createApp({ sandbox }));
    sandbox.attach(server);
    open.sandbox = sandbox;
    open.server = server;
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const base = `http://localhost:${(server.address() as AddressInfo).port}`;
    const created = (await (
      await fetch(`${base}/api/sandbox/games`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cityCount: 2 }),
      })
    ).json()) as CreateGameResponse;

    const connect = async () => {
      const socket = io(`${base}${SANDBOX_NAMESPACE}`, {
        auth: { code: created.code, token: created.teacherToken },
        transports: ["websocket"],
        forceNew: true,
        reconnection: false,
      });
      open.sockets.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once("connect", () => resolve());
        socket.once("connect_error", reject);
      });
      return socket;
    };

    const big = await connect();
    const closed = new Promise<string>((resolve) =>
      big.once("disconnect", resolve),
    );
    big.emit(CLIENT_EVENTS.action, {
      clientActionId: "big",
      intent: {
        type: "reflect",
        payload: { season: 1, text: "x".repeat(17 * 1024) },
      },
    });
    expect(await closed).toBeTruthy();

    // A message just under the cap is still handled.
    const small = await connect();
    const ack = (await small.timeout(2000).emitWithAck(CLIENT_EVENTS.action, {
      clientActionId: "s1",
      intent: { type: "start" },
      padding: "x".repeat(15 * 1024),
    })) as Ack;
    expect(ack).toHaveProperty("ok");
  });
});

describe("ARCH-094: retries after a restart", () => {
  it("keeps recent clientActionIds in the saved game", () => {
    const { room, ana } = classRoom();
    const intent = farm(room, ana);
    const first = room.act(ana, "keep", intent);
    expect(first.ok).toBe(true);
    const restored = new GameRoom("ABCDE", {
      tickMs: 0,
      restore: { game: room.snapshot(), log: [...room.log] },
    });
    restored.stop();
    if (ana.kind !== "player") throw new Error();
    const player = restored.playerById(ana.player.id);
    if (!player) throw new Error("player not restored");
    const buildings = JSON.stringify(restored.state.cities);
    expect(
      restored.act({ kind: "player", player }, "keep", intent),
    ).toMatchObject({
      ok: true,
      duplicate: true,
      version: first.ok ? first.version : -1,
    });
    expect(JSON.stringify(restored.state.cities)).toBe(buildings);
  });
});

describe("ARCH-096: production storage", () => {
  it("exits at startup with a message when neither DATABASE_URL nor SANDBOX_PGLITE_DIR is set", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("SANDBOX_PGLITE_DIR", "");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const exit = vi.spyOn(process, "exit").mockImplementation(((
      code?: number,
    ) => {
      throw new Error(`exit ${code}`);
    }) as typeof process.exit);
    await expect(import("../index.ts")).rejects.toThrow("exit 1");
    expect(exit).toHaveBeenCalledWith(1);
    expect(error.mock.calls.flat().join(" ")).toMatch(/DATABASE_URL/);
  });
});

describe("EVENTS §7.2", () => {
  it("EVT-031: a rejected attempt is logged under the intent's type with payload { intent }", () => {
    const { room, ana } = classRoom();
    const intent = farmAt(-1, -1);
    const result = room.act(ana, "bad", intent);
    expect(result.ok).toBe(false);
    expect(room.log.at(-1)).toMatchObject({
      type: "build",
      outcome: "rejected",
      errorCode: result.ok ? undefined : result.code,
      payload: { intent },
    });
  });

  it("EVT-033: names never appear in a row, and reach only the teacher and the actor's current team", () => {
    const { room, ana, ben, cal } = classRoom();
    expect(room.act(ana, "a1", farm(room, ana)).ok).toBe(true);
    const row = room.log.find((r) => r.type === "building.built");
    if (!row) throw new Error("no row");
    expect(JSON.stringify(room.log)).not.toContain("Ana");

    expect(room.eventFor(teacher, row).actorName).toBe("Ana");
    expect(room.eventFor(cal, row).actorName).toBe("Ana");
    // Other cities and the projector never get a name with what they receive.
    for (const sent of room.visibleLog(projector))
      expect(sent.actorName).toBeUndefined();
    for (const sent of room.visibleLog(ben))
      expect([undefined, "Ben"]).toContain(sent.actorName);

    // After Ana moves, her old city's events no longer carry her name.
    if (ana.kind !== "player" || ben.kind !== "player") throw new Error();
    room.admin({
      type: "movePlayer",
      playerId: ana.player.id,
      cityId: ben.player.cityId,
    });
    expect(room.eventFor(cal, row).actorName).toBeUndefined();
    expect(room.eventFor(teacher, row).actorName).toBe("Ana");
  });

  it("EVT-038: trade.accepted keeps fromBefore/toBefore in the row, and only the teacher receives them", () => {
    const { room, ana, ben } = classRoom();
    const row = trade(room, ana, ben);
    expect(row.payload).toHaveProperty("fromBefore");
    expect(row.payload).toHaveProperty("toBefore");

    expect(room.eventFor(teacher, row).payload).toHaveProperty("fromBefore");
    for (const viewer of [ana, ben, projector]) {
      const sent = room.eventFor(viewer, row).payload;
      expect(sent).not.toHaveProperty("fromBefore");
      expect(sent).not.toHaveProperty("toBefore");
      // Also in the recent events sent on connecting.
      for (const recent of room.visibleLog(viewer)) {
        expect(recent.payload).not.toHaveProperty("fromBefore");
        expect(recent.payload).not.toHaveProperty("toBefore");
      }
    }
    expect(
      room.visibleLog(teacher).find((r) => r.type === "trade.accepted")
        ?.payload,
    ).toHaveProperty("toBefore");
  });
});

describe("IDLE-PROTOTYPE §Saving games", () => {
  it("stores tokens only as SHA-256 hashes", () => {
    const room = new GameRoom("ABCDE", { tickMs: 0, cityCount: 2 });
    const joined = room.join("Ana");
    if ("error" in joined) throw new Error(joined.message);
    const saved = JSON.stringify(room.snapshot());
    expect(saved).not.toContain(room.teacherToken ?? "missing");
    expect(saved).not.toContain(joined.token);
    expect(saved).toContain(hashToken(joined.token));
    expect(hashToken(joined.token)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("names must be 2 to 24 letters, numbers, spaces, _, ' or -", () => {
    const room = new GameRoom("ABCDE", { tickMs: 0, cityCount: 2 });
    const error = (name: string) => {
      const joined = room.join(name);
      return "error" in joined ? joined.error : null;
    };
    expect(error("A")).toBe("BAD_NAME");
    expect(error("x".repeat(25))).toBe("BAD_NAME");
    expect(error("a.b")).toBe("BAD_NAME");
    expect(error("Jo")).toBeNull();
    expect(error("y".repeat(24))).toBeNull();
    expect(error("O'Neil_Ann-Marie 2")).toBeNull();
  });

  it("an ended game comes back as it was: it doesn't tick and nobody can join it", () => {
    const room = new GameRoom("ABCDE", { tickMs: 0, cityCount: 2 });
    room.act(teacher, "t1", { type: "start" });
    room.act(teacher, "t2", { type: "end" });
    const rows = room.log.length;
    const restored = new GameRoom("ABCDE", {
      tickMs: 10,
      restore: { game: room.snapshot(), log: [...room.log] },
    });
    restored.schedule();
    expect(restored.state.phase).toBe("ended");
    expect(restored.log.length).toBe(rows);
    const joined = restored.join("Zed");
    expect("error" in joined && joined.error).toBe("GAME_ENDED");
    restored.stop();
  });
});

describe("IDLE-PROTOTYPE §Your team", () => {
  it("counts what each person has done: built, upgraded, traded, used the market, voted, reflected, changed policies, civic", () => {
    const { room, ana, ben } = classRoom();
    expect(room.act(ana, "b", farm(room, ana)).ok).toBe(true);
    room.act(ana, "m", {
      type: "marketBuy",
      payload: { good: "food", amount: 1 },
    });
    trade(room, ana, ben);
    room.act(ana, "p", {
      type: "setCityPolicy",
      payload: { policyId: "quiet-nights", on: true },
    });
    if (ana.kind !== "player") throw new Error();
    const city = room.state.cities[ana.player.cityId];
    if (!city) throw new Error("no city");
    room.state = {
      ...room.state,
      cities: { ...room.state.cities, [city.id]: { ...city, population: 10 } },
    };
    room.act(ana, "c", {
      type: "contribute",
      payload: { projectId: "library", give: { coins: 1 } },
    });
    const counts = room
      .roster()
      .find((entry) => entry.playerId === ana.player.id)?.contribution;
    expect(counts).toEqual({
      builds: 1,
      upgrades: 0,
      trades: 1,
      market: 1,
      votes: 0,
      reflections: 0,
      policies: 1,
      civic: 1,
    });
  });
});

describe("IDLE-PROTOTYPE §Limits (ARCH-097 – ARCH-099)", () => {
  it("matches the table", () => {
    expect(SANDBOX_LIMITS).toEqual({
      createsPerMinute: 10,
      joinsPerMinute: 120,
      maxRooms: 200,
      maxRoomsPerClient: 20,
      maxPlayersPerRoom: 60,
    });
  });

  it("ARCH-097: an IPv6 /64 counts as one address", () => {
    expect(clientKey("2001:db8:1:2::1")).toBe(
      clientKey("2001:db8:1:2:ffff:ffff:ffff:9"),
    );
    expect(clientKey("2001:db8:1:2::1")).not.toBe(clientKey("2001:db8:1:3::1"));
    expect(clientKey("198.51.100.7")).not.toBe(clientKey("198.51.100.8"));
  });
});

describe("IDLE-PROTOTYPE §Maps", () => {
  it("the API uses The Valley when no map is given", async () => {
    const sandbox = new Sandbox({ tickMs: 0 });
    const server = createServer(createApp({ sandbox }));
    await new Promise<void>((resolve) => server.listen(0, resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://localhost:${port}/api/sandbox/games`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cityCount: 2 }),
      });
      const { code } = (await res.json()) as CreateGameResponse;
      const { mapId } = sandbox.rooms.get(code)!.state;
      expect(getMap(mapId).name).toBe("The Valley");
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await sandbox.close();
    }
  });
});
