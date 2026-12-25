// Saving games: the SQL store on a real (in-memory) PGlite database, and a
// whole server restart that students and teachers come back from.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { io, type Socket } from "socket.io-client";
import {
  CLIENT_EVENTS,
  SANDBOX_NAMESPACE,
  SERVER_EVENTS,
  type Ack,
  type ClientIntent,
  type CreateGameResponse,
  type JoinResponse,
  type LoggedEvent,
  type Projection,
} from "@cs/idle";
import { createApp } from "../app.ts";
import { createTestPglite } from "../db/helpers.ts";
import { Sandbox } from "./index.ts";
import type { Identity } from "./room.ts";
import { eachEvent, MemoryStore, SqlStore, type SavedGame } from "./store.ts";
import { parseAction } from "./validate.ts";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

// A database of its own, made in a test (kept for tests written that way).
function freshDb() {
  const lite = new PGlite();
  cleanup.push(() => lite.close());
  // Closing a sandbox must not close the shared test database.
  return { lite, store: () => new SqlStore(lite) };
}

// A database of its own for each test, made in beforeEach since opening
// PGlite is setup, not what the test checks. It's a copy of the migrated test
// template; the sandbox's own tables don't clash with the main game's.
let db: { lite: PGlite; store: () => SqlStore };
async function openDb() {
  const lite = await createTestPglite();
  cleanup.push(() => lite.close());
  db = { lite, store: () => new SqlStore(lite) };
}

describe("SqlStore", () => {
  beforeEach(openDb);

  it("saves and loads games and the event log", async () => {
    const store = db.store();
    await store.init();
    await store.init(); // creating the tables twice is fine

    const game = {
      code: "ABCDE",
      version: 3,
      seq: 2,
      lastActivity: Date.now(),
      teacherTokenHash: "t",
      players: [],
      contributions: {},
      state: { phase: "running" },
    } as unknown as SavedGame;
    await store.saveGame(game);
    await store.saveGame({ ...game, version: 4 });
    expect(await store.loadGames(Date.now() - 60_000)).toEqual([
      { ...game, version: 4 },
    ]);
    expect(await store.loadGames(Date.now() + 60_000)).toEqual([]);

    const row = (seq: number) =>
      ({
        seq,
        type: "x",
        tick: 0,
        at: 0,
        actor: "system",
        outcome: "accepted",
        payload: {},
      }) as LoggedEvent;
    await store.appendEvents("ABCDE", [row(1), row(2), row(3)]);
    await store.appendEvents("ABCDE", [row(3)]); // already saved: ignored
    expect((await store.loadEvents("ABCDE")).map((r) => r.seq)).toEqual([
      1, 2, 3,
    ]);
    expect((await store.loadEvents("ABCDE", 2)).map((r) => r.seq)).toEqual([
      2, 3,
    ]);

    // Paged by seq, for long logs.
    await store.appendEvents("ABCDE", [row(5), row(4)]);
    await store.appendEvents("OTHER", [row(1)]);
    for (const paged of [store, new MemoryStore()]) {
      if (paged instanceof MemoryStore)
        await paged.appendEvents("ABCDE", [1, 2, 3, 5, 4].map(row));
      expect(
        (await paged.loadEventsAfter("ABCDE", 1, 2)).map((r) => r.seq),
      ).toEqual([2, 3]);
      expect(
        (await paged.loadEventsAfter("ABCDE", 3, 9)).map((r) => r.seq),
      ).toEqual([4, 5]);
      const seqs = async (upTo?: number) => {
        const out: number[] = [];
        for await (const r of eachEvent(paged, "ABCDE", upTo, 2))
          out.push(r.seq);
        return out;
      };
      expect(await seqs()).toEqual([1, 2, 3, 4, 5]);
      expect(await seqs(3)).toEqual([1, 2, 3]);
      expect(await seqs(4)).toEqual([1, 2, 3, 4]);
    }
  });
});

// Fails the first write, then works, recording each batch it was given.
class FlakyStore extends MemoryStore {
  batches: number[] = [];
  private failed = false;

  override async appendEvents(code: string, rows: LoggedEvent[]) {
    this.batches.push(rows.length);
    if (!this.failed) {
      this.failed = true;
      throw new Error("connection reset");
    }
    await super.appendEvents(code, rows);
  }
}

describe("saving", () => {
  it("knows which codes a saved game or log already uses", async () => {
    for (const store of [freshDb().store(), new MemoryStore()]) {
      await store.init();
      expect(await store.hasGame("ABCDE")).toBe(false);
      await store.saveGame({ code: "ABCDE", lastActivity: 0 } as SavedGame);
      await store.appendEvents("FGHJK", [{ seq: 1 } as LoggedEvent]);
      expect(await store.hasGame("ABCDE")).toBe(true);
      expect(await store.hasGame("FGHJK")).toBe(true);
      expect(await store.hasGame("abcde")).toBe(false);
      expect(await store.hasGame("ZZZZZ")).toBe(false);
    }
  });

  it("keeps log rows a failed save didn't write, and writes in batches (ARCH-095)", async () => {
    const store = new FlakyStore();
    const sandbox = new Sandbox({ store, tickMs: 0 });
    cleanup.push(() => sandbox.close());
    const room = await sandbox.create(2);
    for (let i = 0; i < 2500; i++) room.reject({ kind: "teacher" });

    const quiet = console.error;
    console.error = () => {};
    try {
      await sandbox.save();
    } finally {
      console.error = quiet;
    }
    expect(await store.loadEvents(room.code)).toEqual([]);

    room.reject({ kind: "teacher" }); // logged while the database was down
    await sandbox.save();
    const saved = await store.loadEvents(room.code);
    expect(saved).toHaveLength(2501);
    expect(saved.map((row) => row.seq)).toEqual(
      Array.from({ length: 2501 }, (_, i) => i + 1),
    );
    expect(Math.max(...store.batches)).toBeLessThanOrEqual(1000);
  });
});

// Fails one kind of write a given number of times, then works.
class FailingStore extends MemoryStore {
  constructor(
    private readonly failing: "saveGame" | "appendEvents",
    private failures: number,
  ) {
    super();
  }

  private trip(kind: "saveGame" | "appendEvents") {
    if (kind === this.failing && this.failures > 0) {
      this.failures -= 1;
      throw new Error("connection reset");
    }
  }

  override async saveGame(game: SavedGame) {
    this.trip("saveGame");
    await super.saveGame(game);
  }

  override async appendEvents(code: string, rows: LoggedEvent[]) {
    this.trip("appendEvents");
    await super.appendEvents(code, rows);
  }
}

describe("save order (EVT-001)", () => {
  for (const failing of ["saveGame", "appendEvents"] as const) {
    it(`never stores a game ahead of its log when ${failing} fails`, async () => {
      const store = new FailingStore(failing, 1);
      const sandbox = new Sandbox({ store, tickMs: 0 });
      cleanup.push(() => sandbox.close());
      const room = await sandbox.create(2);
      for (let i = 0; i < 1500; i++) room.reject({ kind: "teacher" });

      const behind = async () => {
        const [game] = await store.loadGames(0);
        const events = await store.loadEvents(room.code);
        const last = events.at(-1)?.seq ?? 0;
        // The log has no gaps, and the game is never ahead of it.
        expect(events.map((row) => row.seq)).toEqual(
          Array.from({ length: last }, (_, i) => i + 1),
        );
        expect(game?.seq ?? 0).toBeLessThanOrEqual(last);
      };

      const quiet = console.error;
      console.error = () => {};
      try {
        await sandbox.save();
      } finally {
        console.error = quiet;
      }
      await behind();
      await sandbox.save();
      await behind();
      expect((await store.loadGames(0))[0]?.seq).toBe(1500);
    });
  }

  it("carries on after the last logged row when the game save was lost", async () => {
    const store = new MemoryStore();
    const first = new Sandbox({ store, tickMs: 0 });
    const room = await first.create(2);
    room.reject({ kind: "teacher" });
    await first.save();
    // Logged, then the server stops before the game itself is saved again.
    room.reject({ kind: "teacher" });
    const unsaved = room.takeUnsaved();
    if (!unsaved) throw new Error("nothing to save");
    await store.appendEvents(room.code, unsaved.events);
    await first.close();

    const second = await Sandbox.open({ store, tickMs: 0 });
    cleanup.push(() => second.close());
    second.get(room.code)?.reject({ kind: "teacher" });
    await second.save();
    const rows = await store.loadEvents(room.code);
    expect(rows.map((row) => row.seq)).toEqual([1, 2, 3, 4]);
    expect(rows.map((row) => row.type)).toEqual([
      "action.invalid",
      "action.invalid",
      "game.restored",
      "action.invalid",
    ]);
  });
});

// Postgres jsonb refuses NUL (and lone surrogates): one such string in a game
// stopped it from ever saving again, and its log with it.
describe("text Postgres can't store", () => {
  it("is refused before it reaches the saved game or the log", async () => {
    const { store: make } = freshDb();
    const store = make();
    await store.init();
    const bad = {
      code: "ZZZZZ",
      state: { text: "hi\u0000" },
    } as unknown as SavedGame;
    await expect(store.saveGame(bad)).rejects.toThrow();

    const sandbox = new Sandbox({ store, tickMs: 0 });
    cleanup.push(() => sandbox.close());
    const room = await sandbox.create(2);
    const joined = room.join("Ana");
    if ("error" in joined) throw new Error(joined.message);
    const ana: Identity = { kind: "player", player: joined.player };
    // As the socket handler does: parse, then act or reject.
    const send = (identity: Identity, raw: unknown) => {
      const message = parseAction(raw);
      return message
        ? room.act(identity, message.clientActionId, message.intent)
        : room.reject(identity);
    };
    expect(
      send(
        { kind: "teacher" },
        { clientActionId: "t1", intent: { type: "start" } },
      ).ok,
    ).toBe(true);
    const tries = [
      { type: "reflect", payload: { season: 1, text: "hi\u0000" } },
      { type: "reflect", payload: { season: 1, text: "\uD800" } },
      { type: "upgrade", payload: { buildingId: "b\u0000" } },
    ];
    for (const [i, intent] of tries.entries()) {
      expect(send(ana, { clientActionId: `a${i}`, intent })).toMatchObject({
        ok: false,
        code: "BAD_REQUEST",
      });
    }
    // A bad retry key would be kept in the saved game's dedupe list.
    expect(
      send(ana, {
        clientActionId: "a\u0000",
        intent: { type: "reflect", payload: { season: 1, text: "fine" } },
      }),
    ).toMatchObject({ ok: false, code: "BAD_REQUEST" });

    const quiet = console.error;
    const errors: unknown[] = [];
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      await sandbox.save();
    } finally {
      console.error = quiet;
    }
    expect(errors).toEqual([]);
    const [saved] = await store.loadGames(0);
    expect(saved?.version).toBe(room.version);
    expect((await store.loadEvents(room.code)).length).toBe(room.log.length);
  });
});

async function serve(sandbox: Sandbox) {
  const server: Server = createServer(createApp({ sandbox }));
  sandbox.attach(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  cleanup.push(
    () => new Promise<void>((resolve) => server.close(() => resolve())),
  );
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

async function connect(base: string, code: string, token: string) {
  const socket: Socket = io(`${base}${SANDBOX_NAMESPACE}`, {
    auth: { code, token },
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
  });
  cleanup.push(() => void socket.disconnect());
  let latest: Projection | null = null;
  socket.on(SERVER_EVENTS.state, (state: Projection) => (latest = state));
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", reject);
  });
  const waitFor = async (check: (state: Projection) => boolean) => {
    for (let i = 0; i < 200; i++) {
      if (latest && check(latest)) return latest;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("timed out");
  };
  const act = (
    intent: ClientIntent,
    clientActionId = `a${++actions}`,
  ): Promise<Ack> =>
    socket
      .timeout(2000)
      .emitWithAck(CLIENT_EVENTS.action, { clientActionId, intent });
  return { socket, waitFor, act };
}

// Unique across connections, like the real client's random ids.
let actions = 0;

describe("restarting the server", () => {
  beforeEach(openDb);

  it("brings games back, paused, with tokens and the log intact", async () => {
    const { lite, store } = db;

    // A class plays on the first server…
    const first = await Sandbox.open({ store: store(), tickMs: 0 });
    let base = await serve(first);
    const post = async <T>(path: string, body: unknown) =>
      (await (
        await fetch(`${base}/api/sandbox${path}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        })
      ).json()) as T;
    const { code, teacherToken } = await post<CreateGameResponse>("/games", {
      cityCount: 2,
      mapId: "nashville",
    });
    const ana = await post<JoinResponse>(`/games/${code}/join`, {
      name: "Ana",
    });
    const teacher = await connect(base, code, teacherToken);
    await teacher.act({ type: "start" });
    const student = await connect(base, code, ana.token);
    await student.waitFor((p) => p.phase === "running");
    const farm: ClientIntent = {
      type: "build",
      payload: { kind: "farm", x: 6, y: 2 },
    };
    expect(await student.act(farm, "farm-1")).toMatchObject({ ok: true });
    await first.close();

    // Raw tokens never reach the database.
    const dump = JSON.stringify(
      (await lite.query("SELECT data FROM sandbox_games")).rows,
    );
    expect(dump).not.toContain(ana.token);
    expect(dump).not.toContain(teacherToken);

    // …and carries on after a restart.
    const second = await Sandbox.open({ store: store(), tickMs: 0 });
    cleanup.push(() => second.close());
    base = await serve(second);
    const back = await connect(base, code, ana.token);
    const restored = await back.waitFor(() => true);
    expect(restored.mapId).toBe("nashville");
    expect(restored.phase).toBe("paused");
    expect(restored.me?.name).toBe("Ana");
    expect(restored.myCity?.buildings.some((b) => b.kind === "farm")).toBe(
      true,
    );
    // A retry that was waiting when the server went down isn't run twice.
    expect(await back.act(farm, "farm-1")).toMatchObject({
      ok: true,
      duplicate: true,
    });

    const teacherAgain = await connect(base, code, teacherToken);
    expect(await teacherAgain.act({ type: "resume" })).toMatchObject({
      ok: true,
    });
    await back.waitFor((p) => p.phase === "running");

    const log = (await (
      await fetch(`${base}/api/sandbox/games/${code}/log`, {
        headers: { authorization: `Bearer ${teacherToken}` },
      })
    ).json()) as LoggedEvent[];
    const types = log.map((row) => row.type);
    expect(types).toEqual(
      expect.arrayContaining([
        "game.started",
        "building.built",
        "game.restored",
      ]),
    );
    expect(new Set(log.map((row) => row.seq)).size).toBe(log.length);
    expect(types.filter((type) => type === "building.built")).toHaveLength(1);

    // The class ends, and the server restarts right after.
    expect(await teacherAgain.act({ type: "end" })).toMatchObject({ ok: true });
    await back.waitFor((p) => p.phase === "ended");
    await second.close();
    const third = await Sandbox.open({ store: store(), tickMs: 0 });
    cleanup.push(() => third.close());
    base = await serve(third);

    // The teacher can still read the log and download the data.
    const auth = { authorization: `Bearer ${teacherToken}` };
    const ended = await fetch(`${base}/api/sandbox/games/${code}/log`, {
      headers: auth,
    });
    expect(ended.status).toBe(200);
    const endedLog = (await ended.json()) as LoggedEvent[];
    // Restoring an ended game writes nothing: the log ends where the game did.
    expect(endedLog.at(-1)?.type).toBe("game.ended");
    expect(endedLog.filter((row) => row.type === "game.restored")).toHaveLength(
      1,
    );
    const csv = await fetch(
      `${base}/api/sandbox/games/${code}/export/events.csv`,
      { headers: auth },
    );
    expect(csv.status).toBe(200);
    expect(await csv.text()).toContain("game.ended");

    // It stays ended: nobody joins, nothing ticks.
    const room = third.get(code);
    expect(room?.state.phase).toBe("ended");
    room?.schedule();
    room?.tick();
    expect(room?.state.phase).toBe("ended");
    const late = await fetch(`${base}/api/sandbox/games/${code}/join`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Ben" }),
    });
    expect(late.status).toBe(400);
    expect(await late.json()).toMatchObject({ error: "GAME_ENDED" });
    const watcher = await connect(base, code, teacherToken);
    expect((await watcher.waitFor(() => true)).phase).toBe("ended");
  });
});
