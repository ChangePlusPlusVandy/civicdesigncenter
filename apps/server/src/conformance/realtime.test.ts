// Conformance: the action pipeline and real-time synchronization of the main
// game (docs/agents/ARCHITECTURE.md §4 – §6), over real sockets.

import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { project, type GameState } from "@cs/engine";
import { GAME_SOCKET_EVENTS, type Audience } from "@cs/shared";
import { players, snapshots, teams } from "../db/drizzle-schema.ts";
import { getScenario } from "../game/scenarios.ts";
import { Client, plainScenario, startServer, type Harness } from "./harness.ts";

let h: Harness;
beforeAll(async () => {
  h = await startServer();
});
afterAll(() => h.close());

describe("action messages (ARCH-018)", () => {
  it("ARCH-018: clientActionId is 1–64 characters, and no other keys than clientActionId, type and payload", async () => {
    const game = await h.newGame();
    const teacher = await h.teacherOf(game);
    const intent = { type: "lockRoom", payload: { locked: true } };
    for (const message of [
      intent, // no clientActionId
      { ...intent, clientActionId: "" },
      { ...intent, clientActionId: "x".repeat(65) },
      { ...intent, clientActionId: 7 },
      { ...intent, clientActionId: "extra", extra: 1 },
    ]) {
      expect(await teacher.raw(message), JSON.stringify(message)).toEqual({
        ok: false,
        code: "INVALID",
      });
    }
    expect(
      await teacher.raw({ ...intent, clientActionId: "x".repeat(64) }),
    ).toEqual({ ok: true, version: 1 });
    expect(
      await teacher.raw({
        type: "lockRoom",
        payload: { locked: false },
        clientActionId: "a",
      }),
    ).toEqual({ ok: true, version: 2 });
  });
});

describe("connecting (ARCH-025)", () => {
  it("ARCH-025: the default namespace sends scenario, then state with version, state and room", async () => {
    const scenario = plainScenario();
    const game = await h.newGame(scenario);
    const player = await h.join(game, "Ana");
    const clients = await Promise.all([
      h.teacherOf(game),
      h.seat(player),
      h.projector(game),
    ]);
    for (const c of clients) {
      expect((c.socket.io as unknown as { nsps: object }).nsps).toHaveProperty(
        "/",
      );
      expect(c.log.slice(0, 2)).toEqual(["scenario", "state"]);
      expect(c.scenario).toEqual(scenario);
      expect(Object.keys(c.latest!).sort()).toEqual([
        "room",
        "state",
        "version",
      ]);
      expect(c.latest!.version).toBe(0);
      expect(c.latest!.room).toMatchObject({ roomCode: game.roomCode });
    }
    // The client sends `action` (§4).
    expect(GAME_SOCKET_EVENTS.action).toBe("action");
    expect(await clients[0].send("lockRoom", { locked: true })).toEqual({
      ok: true,
      version: 1,
    });
  });
});

describe("audiences (ARCH-027 – ARCH-029)", () => {
  it("ARCH-027: every player role gets the team projection through its team room; a teamless player through its player room", async () => {
    const game = await h.newGame();
    const ana = await h.join(game, "Ana"); // red
    const bo = await h.join(game, "Bo");
    // `players.role` is free text (ARCH-031); a role outside the can() table
    // still sees its team.
    await h.db
      .update(players)
      .set({ role: "observer" })
      .where(eq(players.participant_id, bo.participantId));
    const teacher = await h.teacherOf(game);
    await teacher.ok("assignTeam", {
      participant: bo.participantId,
      city: "red",
    });
    const zed = await h.join(game, "Zed");
    await teacher.ok("assignTeam", {
      participant: zed.participantId,
      city: null,
    });
    const [a, b, z] = await Promise.all([h.seat(ana), h.seat(bo), h.seat(zed)]);

    const [red] = await h.db
      .select({ teamId: teams.team_id })
      .from(teams)
      .where(and(eq(teams.game_id, game.gameId), eq(teams.city_key, "red")));
    const rooms = h.realtime().nsp.adapter.rooms;
    const teamRoom = `game:${game.gameId}:team:${red!.teamId}`;
    for (const c of [a, b]) {
      expect(c.latest!.state).toMatchObject({
        audience: "team",
        cityId: "red",
      });
      expect(rooms.get(teamRoom)?.has(c.socket.id!)).toBe(true);
    }
    expect(z.latest!.state).toMatchObject({
      audience: "team",
      cityId: null,
      city: null,
    });
    expect(
      rooms
        .get(`game:${game.gameId}:player:${zed.participantId}`)
        ?.has(z.socket.id!),
    ).toBe(true);
    for (const [name, members] of rooms) {
      if (name.includes(":team:"))
        expect(members.has(z.socket.id!)).toBe(false);
    }
  });

  it("ARCH-028: only the teacher projection holds seed and rng, and the others are allow-lists", async () => {
    const game = await h.newGame();
    const player = await h.join(game, "Ana");
    const [teacher, seat, board] = await Promise.all([
      h.teacherOf(game),
      h.seat(player),
      h.projector(game),
    ]);
    await teacher.ok("startGame");
    await seat.until((m) => m.version === 1);
    await board.until((m) => m.version === 1);
    expect(teacher.latest!.state).toHaveProperty("seed");
    expect(teacher.latest!.state).toHaveProperty("rng");
    for (const c of [seat, board]) {
      expect(c.latest!.state).not.toHaveProperty("seed");
      expect(c.latest!.state).not.toHaveProperty("rng");
    }
    // A field added to the state reaches only the teacher.
    const [row] = await h.db
      .select({ state: snapshots.state })
      .from(snapshots)
      .where(eq(snapshots.game_id, game.gameId));
    const state = { ...(row!.state as GameState), secretField: 42 };
    const scenario = getScenario("lc2-default")!;
    expect(project(scenario, state, { kind: "teacher" })).toHaveProperty(
      "secretField",
    );
    const others: Audience[] = [
      { kind: "projector" },
      { kind: "team", cityId: "red" },
    ];
    for (const audience of others) {
      expect(JSON.stringify(project(scenario, state, audience))).not.toContain(
        "secretField",
      );
    }
  });

  it("ARCH-029: a team gets the stocks of the features in its view; projector and teacher get every feature", async () => {
    const scenario = getScenario("lc2-default")!;
    const game = await h.newGame(scenario);
    const player = await h.join(game, "Ana"); // red
    const [teacher, seat, board] = await Promise.all([
      h.teacherOf(game),
      h.seat(player),
      h.projector(game),
    ]);
    const all = scenario.features.map((f) => f.id).sort();
    expect(Object.keys(teacher.latest!.state.features).sort()).toEqual(all);
    expect(Object.keys(board.latest!.state.features as object).sort()).toEqual(
      all,
    );
    const { x, y, width, height } = scenario.cities.find(
      (c) => c.id === "red",
    )!.view;
    const seen = new Set<string>();
    scenario.map.tiles.forEach((row, ty) =>
      [...row].forEach((ch, tx) => {
        const id = scenario.map.legend[ch];
        const inside = tx >= x && tx < x + width && ty >= y && ty < y + height;
        if (id && inside) seen.add(id);
      }),
    );
    const inView = [...seen].sort();
    expect(inView.length).toBeGreaterThan(0);
    expect(inView.length).toBeLessThan(all.length);
    const own = seat.latest!.state.features;
    expect(Object.keys(own).sort()).toEqual(inView);
    for (const id of inView) {
      expect(own[id]!.stocks).toEqual(
        teacher.latest!.state.features[id]!.stocks,
      );
    }
  });
});

describe("moderation through the pipeline (ARCH-043)", () => {
  it("ARCH-043: raises the version and logs teacher.*, leaves the engine state alone, works in every phase but ended, and shows the PIN only to the teacher", async () => {
    const game = await h.newGame(plainScenario());
    const ana = await h.join(game, "Ana");
    const teacher = await h.teacherOf(game);
    const [seat, board] = await Promise.all([h.seat(ana), h.projector(game)]);
    const participant = ana.participantId;
    const stateOf = async () => {
      const [row] = await h.db
        .select()
        .from(snapshots)
        .where(eq(snapshots.game_id, game.gameId));
      return row!;
    };

    const moderate = async () => {
      const before = await stateOf();
      for (const [type, payload] of [
        ["lockRoom", { locked: true }],
        ["lockRoom", { locked: false }],
        ["assignTeam", { participant, city: "green" }],
        ["assignTeam", { participant, city: "red" }],
        ["renamePlayer", { participant, name: `Ana${before.version}` }],
      ] as const) {
        const v = (await stateOf()).version;
        expect(await teacher.send(type, payload)).toEqual({
          ok: true,
          version: v + 1,
        });
        const last = (await h.logOf(game.gameId)).at(-1)!;
        expect(last).toMatchObject({
          type: expect.stringMatching(/^teacher\./),
          outcome: "applied",
          version: v + 1,
        });
      }
      const after = await stateOf();
      expect(after.version).toBe(before.version + 5);
      expect(after.state).toEqual(before.state);
    };

    await moderate(); // lobby
    await teacher.ok("startGame");
    await moderate(); // auction
    await teacher.ok("advancePhase");
    expect((await stateOf()).state).toMatchObject({ phase: "build" });
    await moderate();
    await teacher.ok("advancePhase");
    expect((await stateOf()).state).toMatchObject({ phase: "resolve" });
    await moderate();
    await teacher.ok("pauseGame");
    await moderate(); // paused

    const reply = await teacher.send("resetSeat", { participant });
    expect(reply).toMatchObject({ ok: true, pin: expect.stringMatching(/\d/) });
    const { pin } = reply as unknown as { pin: string };
    await board.until(
      (m) => m.version === (reply as { version: number }).version,
    );
    await teacher.until(
      (m) => m.version === (reply as { version: number }).version,
    );
    for (const c of [board, teacher]) {
      expect(c.everything).not.toContain(`"${pin}"`);
    }
    expect(seat.everything).not.toContain(`"${pin}"`);
    expect(JSON.stringify(await h.logOf(game.gameId))).not.toContain(
      `"${pin}"`,
    );

    await teacher.ok("endGame");
    expect(await teacher.send("lockRoom", { locked: true })).toEqual({
      ok: false,
      code: "GAME_ENDED",
    });
  });
});

describe("phases on the server (ARCH-084)", () => {
  it("ARCH-084: the engine on the server refuses actions out of phase, whatever the UI shows", async () => {
    const scenario = plainScenario();
    const game = await h.newGame(scenario);
    const ana = await h.join(game, "Ana");
    const teacher = await h.teacherOf(game);
    const seat = await h.seat(ana);
    const { plot } = scenario.cities[0]!;
    const cell = { x: plot.x, y: plot.y };

    // Lobby: no bids, no building, no ready.
    for (const [type, payload] of [
      ["placeBid", { lot: "nope", amount: 1 }],
      ["setReady", { ready: true }],
    ] as const) {
      expect(await seat.send(type, payload)).toEqual({
        ok: false,
        code: "WRONG_PHASE",
      });
    }
    await teacher.ok("startGame");
    await seat.until((m) => m.state.phase === "auction");
    const lot = seat.latest!.state.lots[0]!.id;
    await seat.ok("placeBid", { lot, amount: 1 });
    // Auction: no placing.
    expect(
      await seat.send("placeBuilding", { building: lot, cell }),
    ).toMatchObject({ ok: false, code: "WRONG_PHASE" });
    await teacher.ok("advancePhase");
    // Build: no bids.
    expect(await seat.send("placeBid", { lot, amount: 2 })).toMatchObject({
      ok: false,
      code: "WRONG_PHASE",
    });
    const rejected = (await h.logOf(game.gameId)).filter(
      (r) => r.outcome === "rejected",
    );
    expect(rejected.map((r) => r.error_code)).toEqual([
      "WRONG_PHASE",
      "WRONG_PHASE",
      "WRONG_PHASE",
      "WRONG_PHASE",
    ]);
  });
});

describe("player tokens (ARCH-032)", () => {
  it("ARCH-032: the token counts only in the Socket.IO auth payload, not in an Authorization header", async () => {
    const game = await h.newGame();
    const { token } = await h.join(game, "Ana");
    const headers = { authorization: `Bearer ${token}` };

    const res = await fetch(`${h.url}/api/games`, { headers });
    expect(res.status).toBe(401);

    const byHeader = new Client(h.url, {}, headers);
    await expect(byHeader.ready()).rejects.toThrow();
    byHeader.socket.disconnect();

    const byAuth = new Client(h.url, { token }, {});
    await byAuth.ready();
    expect(byAuth.latest!.state).toMatchObject({ audience: "team" });
    byAuth.socket.disconnect();
  });
});

describe("teams (RULE-021)", () => {
  it("RULE-021: a joining player goes to a team with the fewest players; the teacher moves players between and off teams until the game ends", async () => {
    const game = await h.newGame(getScenario("lc2-default")!);
    const cities = game.scenario.cities.map((c) => c.id);
    const teacher = await h.teacherOf(game);
    const roster = async () => {
      const rows = await h.db
        .select({ participant: players.participant_id, city: teams.city_key })
        .from(players)
        .leftJoin(teams, eq(teams.team_id, players.team_id))
        .where(eq(players.game_id, game.gameId));
      return new Map(rows.map((r) => [r.participant, r.city]));
    };
    const sizes = async () => {
      const count = new Map(cities.map((c) => [c, 0]));
      for (const city of (await roster()).values()) {
        if (city !== null) count.set(city, count.get(city)! + 1);
      }
      return count;
    };
    // Joins one player and checks the team they got had the fewest players.
    const join = async (name: string) => {
      const before = await sizes();
      const fewest = Math.min(...before.values());
      const { participantId } = await h.join(game, name);
      const city = (await roster()).get(participantId)!;
      expect(city, name).not.toBeNull();
      expect(before.get(city), `${name} joined ${city}`).toBe(fewest);
      return { participantId, city };
    };

    // One per city, then a sixth shares a city.
    const first = [];
    for (const name of ["Ann", "Ben", "Cat", "Dev", "Eve"]) {
      first.push(await join(name));
    }
    expect(first.map((p) => p.city).sort()).toEqual([...cities].sort());
    await join("Fay");

    // Moving the only player out of a city makes it the smallest.
    const [ann, ben] = first;
    await teacher.ok("assignTeam", {
      participant: ben!.participantId,
      city: ann!.city,
    });
    expect((await join("Gus")).city).toBe(ben!.city);

    // Off every team: not counted anywhere, so their old city fills next.
    await teacher.ok("startGame");
    const cat = first[2]!;
    await teacher.ok("assignTeam", {
      participant: cat.participantId,
      city: null,
    });
    expect((await roster()).get(cat.participantId)).toBeNull();
    expect((await join("Hal")).city).toBe(cat.city);

    // Still allowed mid-game, refused once it has ended.
    await teacher.ok("advancePhase");
    await teacher.ok("assignTeam", {
      participant: cat.participantId,
      city: ann!.city,
    });
    expect((await roster()).get(cat.participantId)).toBe(ann!.city);
    await teacher.ok("endGame");
    expect(
      await teacher.send("assignTeam", {
        participant: cat.participantId,
        city: null,
      }),
    ).toEqual({ ok: false, code: "GAME_ENDED" });
  });
});
