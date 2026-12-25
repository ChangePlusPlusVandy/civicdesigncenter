// The research exports survive a server restart (ARCH-053, EVT-036,
// EVT-037): a second server on the same database, with nothing in memory,
// serves the same files and carries a running game on from its snapshot.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GameDetails, Scenario } from "@cs/shared";
import { boot, plainScenario, type Instance } from "../conformance/harness.ts";
import { createTestDb, type TestDb } from "../db/helpers.ts";

const TEACHER_NAME = "Ms. Restart";
const NAMES = ["Ana Red", "Bo Green", "Cy Blue", "Di Pink", "Ed Gold"];
// Client action ids a spreadsheet would run as formulas (csv.ts).
const FORMULAS = ["=SUM(1;2)", "@cmd", "+1+1", "-2-2"];

let db: TestDb;
let server: Instance;
let cookie: string;
let stranger: string;

// Stops the server and starts a new one on the same database.
async function restart() {
  await server.close();
  server = await boot(db);
}

beforeAll(async () => {
  db = await createTestDb();
  server = await boot(db);
  cookie = await server.signUp("owner@example.org", TEACHER_NAME);
  stranger = await server.signUp("stranger@example.org");
});

afterAll(async () => {
  await server.close();
  await db.$client.close();
});

async function download(gameId: number, file: string, as = cookie) {
  const res = await server.get(`/api/games/${gameId}/export/${file}`, as);
  return { status: res.status, body: await res.text() };
}

const linesOf = (csv: string) => csv.trimEnd().split("\r\n");
// game_id and seq are the first two columns and never quoted.
const seqsOf = (csv: string) =>
  linesOf(csv)
    .slice(1)
    .map((line) => Number(line.split(",")[1]));

// Both files: who may download them, what they hold, and what they must not.
async function checkExports(game: GameDetails, scenario: Scenario) {
  const eventsCsv = await download(game.gameId, "events.csv");
  const snapshotsCsv = await download(game.gameId, "snapshots.csv");
  expect(eventsCsv.status).toBe(200);
  expect(snapshotsCsv.status).toBe(200);

  // EVT-036: one row per event, gapless seq from 1.
  const rows = await server.logOf(game.gameId);
  const seqs = seqsOf(eventsCsv.body);
  expect(seqs).toEqual(rows.map((_, i) => i + 1));

  // EVT-037: the round 1 snapshot, one row per city.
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
    const other = await server.get(
      `/api/games/${game.gameId}/export/${file}`,
      stranger,
    );
    expect(other.status).toBe(404);
    expect(await other.json()).toMatchObject({ error: "NO_GAME" });
    expect(
      (await server.get(`/api/games/${game.gameId}/export/${file}`)).status,
    ).toBe(401);
  }
  return { events: eventsCsv.body, snapshots: snapshotsCsv.body };
}

describe("exports across a restart (ARCH-053, EVT-036, EVT-037)", () => {
  it("serves the same files for an ended game", async () => {
    const scenario = plainScenario();
    const game = await server.createGame(cookie, scenario);
    const teacher = await server.teacher(game, cookie);
    const players = [];
    for (const name of NAMES) players.push(await server.join(game, name));
    const red = await server.seat(players[0]!);

    await teacher.ok("startGame", {}, FORMULAS[0]);
    await red.until((m) => m.state.phase === "auction");
    const lot = red.latest!.state.lots[0]!.id;
    await red.ok("placeBid", { lot, amount: 43 }, FORMULAS[1]);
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
    const game = await server.createGame(cookie, scenario);
    const teacher = await server.teacher(game, cookie);
    const ana = await server.join(game, NAMES[0]!);
    for (const name of NAMES.slice(1)) await server.join(game, name);
    const red = await server.seat(ana);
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
    const red2 = await server.seat(ana);
    const teacher2 = await server.teacher(game, cookie);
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
    const rows = await server.logOf(game.gameId);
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
