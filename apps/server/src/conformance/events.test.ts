// Conformance: what the main game writes to the event log
// (docs/agents/EVENTS.md §2 – §5, ARCHITECTURE §4 and §7), from one scripted game.

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GameDetails, JoinGameResponse, Scenario } from "@cs/shared";
import { players, snapshots, teams } from "../db/drizzle-schema.ts";
import { plainScenario, startServer, type Harness } from "./harness.ts";

let h: Harness;
let game: GameDetails;
let scenario: Scenario;
let ana: JoinGameResponse;
let bo: JoinGameResponse;
let rows: Awaited<ReturnType<Harness["logOf"]>>;
let cityOf: Map<number, string>; // teams.team_id -> city_key
let started = 0; // epoch ms around the script
let finished = 0;
let buildingId = "";

beforeAll(async () => {
  h = await startServer();
  scenario = plainScenario();
  scenario.auction.lots = { min: 2, max: 2 };
  game = await h.newGame(scenario);
  const teacher = await h.teacherOf(game);
  ana = await h.join(game, "Ana Lovelace"); // red
  bo = await h.join(game, "Bo Diddley"); // green
  const red = await h.seat(ana);
  const green = await h.seat(bo);
  const { plot } = scenario.cities[0]!;

  started = Date.now();
  await teacher.ok("startGame");
  await red.until((m) => m.state.phase === "auction");
  const [lot] = red.latest!.state.lots;
  await red.ok("placeBid", { lot: lot!.id, amount: 3 });
  await red.ok("placeBid", { lot: lot!.id, amount: 5 });
  // More than red holds: rejected.
  expect(
    await red.send("placeBid", { lot: lot!.id, amount: 999 }),
  ).toMatchObject({ ok: false });
  await red.ok("setReady", { ready: true });
  await red.ok("giftResource", { to: "green", resource: "clay", amount: 2 });
  expect(
    await red.send("giftResource", {
      to: "green",
      resource: "clay",
      amount: 999,
    }),
  ).toMatchObject({ ok: false });
  await teacher.ok("pauseGame");
  await teacher.ok("resumeGame");
  await teacher.ok("advancePhase"); // build: red wins the lot
  buildingId = lot!.id;
  await red.ok("placeBuilding", {
    building: buildingId,
    cell: { x: plot.x, y: plot.y },
  });
  await red.ok("toggleBuilding", { building: buildingId }); // on
  // Not green's building: rejected.
  expect(await green.send("toggleBuilding", { building: buildingId })).toEqual({
    ok: false,
    code: "NOT_YOUR_BUILDING",
  });
  // No lumber left for its upkeep, so it is skipped at resolution (EVT-006).
  await teacher.ok("adjustCity", { city: "red", key: "lumber", value: 0 });
  await teacher.ok("advancePhase"); // resolve
  await teacher.ok("renamePlayer", {
    participant: bo.participantId,
    name: "Bob Typed",
  });
  await teacher.ok("lockRoom", { locked: true });
  await teacher.ok("endGame");
  finished = Date.now();

  rows = await h.logOf(game.gameId);
  const teamRows = await h.db
    .select()
    .from(teams)
    .where(eq(teams.game_id, game.gameId));
  cityOf = new Map(teamRows.map((t) => [t.team_id, t.city_key]));
});
afterAll(() => h.close());

const of = (type: string) => rows.filter((r) => r.type === type);
const payloadOf = (row: { payload: unknown }) =>
  row.payload as Record<string, unknown>;

describe("event log (EVENTS.md)", () => {
  it("EVT-004: every change records before and after, or a delta", () => {
    const [b1, b2] = of("auction.bid_changed");
    expect(payloadOf(b1!)).toMatchObject({ before: 0, after: 3, delta: 3 });
    expect(payloadOf(b2!)).toMatchObject({ before: 3, after: 5, delta: 2 });
    expect(payloadOf(of("auction.ready_set")[0]!)).toMatchObject({
      ready: true,
      before: false,
    });
    const gift = of("trade.gift_sent").find((r) => r.outcome === "applied")!;
    expect(payloadOf(gift)).toMatchObject({
      fromBefore: 50,
      toBefore: 50,
      amount: 2,
    });
    expect(payloadOf(of("building.toggled")[0]!)).toMatchObject({
      before: false,
      after: true,
    });
    expect(payloadOf(of("teacher.city_adjusted")[0]!)).toMatchObject({
      key: "lumber",
      after: 0,
      before: expect.any(Number),
    });
    expect(payloadOf(of("teacher.room_locked")[0]!)).toEqual({
      before: false,
      after: true,
    });
    const won = payloadOf(of("auction.lot_won")[0]!);
    expect(won.resourcesBefore).not.toEqual(won.resourcesAfter);
    for (const row of of("round.city_stats")) {
      expect(payloadOf(row)).toHaveProperty("before");
      expect(payloadOf(row)).toHaveProperty("after");
    }
    for (const row of of("round.feature_regrown")) {
      expect(payloadOf(row)).toHaveProperty("before");
      expect(payloadOf(row)).toHaveProperty("after");
    }
  });

  it("EVT-006, EVT-022: a skipped building logs its inputs and why, with nothing used and nature unchanged", () => {
    const [ran] = of("production.building_ran");
    expect(ran).toMatchObject({ actor_type: "system", outcome: "applied" });
    const p = payloadOf(ran!);
    expect(p).toMatchObject({
      team: "red",
      building: buildingId,
      buildingType: scenario.buildings[0]!.id,
      skipReason: "upkeep",
      inputs: {},
      outputs: {},
    });
    expect(p.natureAfter).toEqual(p.natureBefore);
    // The city's resolution carries its inputs too.
    const stats = of("round.city_stats").find(
      (r) => payloadOf(r).team === "red",
    )!;
    expect(payloadOf(stats)).toMatchObject({
      before: expect.objectContaining({
        resources: expect.objectContaining({ lumber: 0 }),
      }),
      stopped: expect.any(Array),
    });
  });

  it("EVT-011, ARCH-017: payloads name teams by city id, the envelope by teams.team_id", () => {
    const teamFields = ["team", "fromTeam", "toTeam"] as const;
    let checked = 0;
    for (const row of rows) {
      const p = payloadOf(row);
      for (const field of teamFields) {
        if (typeof p[field] === "string") {
          expect(scenario.cities.map((c) => c.id)).toContain(p[field]);
        }
      }
      if (typeof p.team === "string" && row.team_id !== null) {
        expect(cityOf.get(row.team_id), row.type).toBe(p.team);
        checked++;
      }
      if (typeof p.fromTeam === "string") {
        expect(cityOf.get(row.team_id!)).toBe(p.fromTeam);
        checked++;
      }
      for (const t of (p.tiedTeams as unknown[] | undefined) ?? []) {
        expect(typeof t).toBe("string");
      }
    }
    expect(checked).toBeGreaterThan(5);
    expect(rows.every((r) => r.team_id === null || cityOf.has(r.team_id))).toBe(
      true,
    );
  });

  it("EVT-012: lifecycle payloads carry the action time in epoch milliseconds", () => {
    for (const type of [
      "game.started",
      "game.paused",
      "game.resumed",
      "game.ended",
      "phase.advanced",
    ]) {
      const found = of(type);
      expect(found.length, type).toBeGreaterThan(0);
      for (const row of found) {
        const { at } = payloadOf(row) as { at: number };
        expect(Number.isInteger(at), type).toBe(true);
        expect(at).toBeGreaterThanOrEqual(started);
        expect(at).toBeLessThanOrEqual(finished);
      }
    }
  });

  it("EVT-020: a bid's delta is after − before; a rejected bid keeps before = after and holds the request", () => {
    const bids = of("auction.bid_changed");
    expect(bids).toHaveLength(3);
    for (const row of bids) {
      const p = payloadOf(row) as Record<string, number>;
      expect(p.delta).toBe(p.after! - p.before!);
    }
    expect(payloadOf(bids[0]!)).toMatchObject({ requested: 3 });
    const rejected = bids.find((r) => r.outcome === "rejected")!;
    expect(rejected.error_code).toEqual(expect.any(String));
    expect(payloadOf(rejected)).toMatchObject({
      before: 5,
      after: 5,
      delta: 0,
      requested: 999,
    });
  });

  it("EVT-024: building.toggled.applied agrees with outcome, and after is the state after the action", () => {
    const toggles = of("building.toggled");
    expect(toggles.map((r) => r.outcome).sort()).toEqual([
      "applied",
      "rejected",
    ]);
    for (const row of toggles) {
      const p = payloadOf(row);
      expect(p.applied).toBe(row.outcome === "applied");
      expect(p.after).toBe(row.outcome === "applied" ? !p.before : p.before);
    }
  });

  it("EVT-026: no typed names and no token hashes in the log", async () => {
    const renamed = of("teacher.player_renamed");
    expect(renamed.map(payloadOf)).toEqual([{ participant: bo.participantId }]);
    const hashes = await h.db
      .select({ token: players.token_hash, pin: players.pin_hash })
      .from(players)
      .where(eq(players.game_id, game.gameId));
    const text = JSON.stringify(rows);
    for (const name of ["Ana Lovelace", "Bo Diddley", "Bob Typed"]) {
      expect(text).not.toContain(name);
    }
    for (const { token, pin } of hashes) {
      expect(text).not.toContain(token);
      if (pin) expect(text).not.toContain(pin);
    }
    for (const secret of [ana.token, bo.token, ana.pin, bo.pin]) {
      expect(text).not.toContain(`"${secret}"`);
    }
  });
});

describe("persistence (ARCH-034, ARCH-052)", () => {
  it("ARCH-034: participantId is a random UUID and the only player identifier in the log", () => {
    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    expect(ana.participantId).toMatch(uuid);
    expect(bo.participantId).toMatch(uuid);
    expect(ana.participantId).not.toBe(bo.participantId);
    const byPlayers = rows.filter((r) => r.actor_type === "player");
    expect(byPlayers.length).toBeGreaterThan(0);
    for (const row of byPlayers) {
      expect([ana.participantId, bo.participantId]).toContain(
        row.participant_id,
      );
    }
    expect(JSON.stringify(rows)).not.toMatch(/username|Ana|Bo\b/);
  });

  it("ARCH-052: one snapshots row per game, plus a round.snapshot per round", async () => {
    const snaps = await h.db
      .select()
      .from(snapshots)
      .where(eq(snapshots.game_id, game.gameId));
    expect(snaps).toHaveLength(1);
    expect(snaps[0]!.version).toBe(rows.at(-1)!.version);
    const rounds = of("round.snapshot");
    expect(rounds).toHaveLength(1); // one round resolved
    expect(rounds[0]).toMatchObject({ round: 1, actor_type: "system" });
    expect(Object.keys(payloadOf(rounds[0]!)).sort()).toEqual([
      "features",
      "ownedFactories",
      "publicFactories",
      "teams",
    ]);
  });
});
