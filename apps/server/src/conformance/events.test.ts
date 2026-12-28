// Conformance: what the main game writes to the event log
// (docs/agents/EVENTS.md §2 – §5, ARCHITECTURE §4 and §7), from one scripted game.

import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { replay, type GameEvent } from "@cs/engine";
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

  it("EVT-021: an applied gift moves exactly amount; a rejected one logs the stocks in effect and changes nothing", () => {
    const gifts = of("trade.gift_sent");
    expect(gifts.map((r) => r.outcome)).toEqual(["applied", "rejected"]);
    const [applied, rejected] = gifts.map(payloadOf);
    expect(applied).toEqual({
      fromTeam: "red",
      toTeam: "green",
      resource: "clay",
      amount: 2,
      fromBefore: 50,
      toBefore: 50,
    });
    // The next attempt sees fromBefore − amount and toBefore + amount.
    expect(rejected).toEqual({
      fromTeam: "red",
      toTeam: "green",
      resource: "clay",
      amount: 999,
      fromBefore: 48,
      toBefore: 52,
    });
    // After the rejected one, both cities still hold 48 and 52.
    const won = payloadOf(of("auction.lot_won")[0]!);
    expect(won).toMatchObject({ team: "red" });
    expect(won.resourcesBefore).toMatchObject({ clay: 48 });
    const green = of("round.city_stats")
      .map(payloadOf)
      .find((p) => p.team === "green")!;
    expect(green.before).toMatchObject({ resources: { clay: 52 } });
  });

  it("EVT-023: every rejected event in the log has before equal to after", () => {
    const rejected = rows.filter((r) => r.outcome === "rejected");
    expect(rejected.map((r) => r.type).sort()).toEqual([
      "auction.bid_changed",
      "building.toggled",
      "trade.gift_sent",
    ]);
    for (const row of rejected) {
      const p = payloadOf(row);
      if ("before" in p && "after" in p) {
        expect(p.after, row.type).toEqual(p.before);
      }
    }
  });

  it("EVT-035: the applied events, without moderation, replay to the stored state", async () => {
    const applied = rows.filter((r) => r.outcome === "applied");
    const moderation =
      /^teacher\.(team_assigned|player_|seat_reset|room_locked)/;
    // The script renamed a player and locked the room: both are logged …
    expect(
      applied.filter((r) => moderation.test(r.type)).map((r) => r.type),
    ).toEqual(["teacher.player_renamed", "teacher.room_locked"]);
    // … and left out of the replay, which needs only the scenario, the seed
    // game.started logged, and the payloads; not the teams table.
    const log = applied
      .filter((r) => !moderation.test(r.type))
      .map((r) => ({ type: r.type, payload: r.payload }) as GameEvent);
    const { seed } = payloadOf(of("game.started")[0]!) as { seed: number };
    const [snapshot] = await h.db
      .select()
      .from(snapshots)
      .where(eq(snapshots.game_id, game.gameId));
    expect(snapshot!.state).toMatchObject({ phase: "ended", round: 1 });
    expect(replay(game.scenario, seed, log)).toEqual(snapshot!.state);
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

describe("rejected attempts (EVT-023)", () => {
  it("EVT-023: a rejection leaves state and version alone, logs before = after, and a rejected ready_set has ready = before", async () => {
    const game = await h.newGame(plainScenario());
    const teacher = await h.teacherOf(game);
    const red = await h.seat(await h.join(game, "Cy"));
    const stored = async () => {
      const [row] = await h.db
        .select()
        .from(snapshots)
        .where(eq(snapshots.game_id, game.gameId));
      return { state: row!.state, version: row!.version };
    };
    const refused = async (
      client: typeof red | typeof teacher,
      type: string,
      payload: object,
      code: string,
    ) => {
      const before = await stored();
      expect(await client.send(type, payload), type).toEqual({
        ok: false,
        code,
      });
      expect(await stored(), type).toEqual(before);
      const last = (await h.logOf(game.gameId)).at(-1)!;
      expect(last).toMatchObject({
        type: expect.any(String),
        outcome: "rejected",
      });
      return payloadOf(last);
    };

    // Not ready in the lobby: ready stays as it was.
    expect(
      await refused(red, "setReady", { ready: true }, "WRONG_PHASE"),
    ).toEqual({ team: "red", ready: false, before: false });
    await teacher.ok("startGame");
    await red.ok("setReady", { ready: true });
    await teacher.ok("pauseGame");
    // While paused, un-readying is refused and the log keeps ready = true.
    expect(
      await refused(red, "setReady", { ready: false }, "GAME_PAUSED"),
    ).toEqual({ team: "red", ready: true, before: true });
    expect(
      await refused(
        teacher,
        "adjustCity",
        { city: "red", key: "gold", value: 3 },
        "UNKNOWN_RESOURCE",
      ),
    ).toEqual({ team: "red", key: "gold", before: 0, after: 0 });
    await teacher.ok("resumeGame");
    await teacher.ok("endGame");
    // After the end, the values in effect are logged on both sides.
    expect(
      await refused(
        teacher,
        "adjustCity",
        { city: "red", key: "lumber", value: 7 },
        "GAME_ENDED",
      ),
    ).toEqual({ team: "red", key: "lumber", before: 50, after: 50 });
    const fish = (await stored()).state as {
      features: Record<string, { stocks: Record<string, number> }>;
    };
    const stock = fish.features.lake!.stocks.fish!;
    expect(
      await refused(
        teacher,
        "adjustFeature",
        { feature: "lake", stock: "fish", value: stock + 1 },
        "GAME_ENDED",
      ),
    ).toEqual({ feature: "lake", stock: "fish", before: stock, after: stock });
  });
});
