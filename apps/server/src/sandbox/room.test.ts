// GameRoom on its own, without sockets: what gets logged when an action
// can't be completed.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CITY_IDS,
  momentFor,
  type CityId,
  type CityState,
  type ClientIntent,
} from "@cs/idle";
import { GameRoom, type Identity } from "./room.ts";

const teacher: Identity = { kind: "teacher" };

function startedRoom() {
  const room = new GameRoom("ABCDE", { tickMs: 0, cityCount: 2 });
  const joined = room.join("Ana");
  if ("error" in joined) throw new Error(joined.message);
  const ana: Identity = { kind: "player", player: joined.player };
  expect(room.act(teacher, "t1", { type: "start" }).ok).toBe(true);
  return { room, ana, cityId: joined.player.cityId };
}

// Swaps the student's city for a broken copy, as a bug elsewhere might.
function breakCity(
  room: GameRoom,
  cityId: string,
  change: (city: CityState) => CityState,
) {
  const city = room.state.cities[cityId as keyof typeof room.state.cities];
  if (!city) throw new Error("no city");
  room.state = {
    ...room.state,
    cities: { ...room.state.cities, [cityId]: change(city) },
  };
}

afterEach(() => vi.restoreAllMocks());

describe("GameRoom activity counts", () => {
  it("count policy changes in a game saved before they were counted", () => {
    const { room, ana } = startedRoom();
    if (ana.kind !== "player") throw new Error("not a player");
    const game = room.snapshot();
    game.contributions = { [ana.player.id]: { builds: 2 } as never };
    const restored = new GameRoom("ABCDE", {
      tickMs: 0,
      restore: { game, log: [] },
    });
    expect(restored.act(teacher, "t2", { type: "resume" }).ok).toBe(true);
    const set = restored.act(ana, "p1", {
      type: "setCityPolicy",
      payload: { policyId: "low-taxes", on: true },
    });
    expect(set.ok).toBe(true);
    expect(restored.roster()[0]?.contribution).toMatchObject({
      builds: 2,
      policies: 1,
    });
  });
});

describe("GameRoom failures (ARCH-093, EVT-003, EVT-030)", () => {
  it("logs an action the engine threw on as rejected with INTERNAL", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { room, ana, cityId } = startedRoom();
    breakCity(room, cityId, (city) => ({
      ...city,
      buildings: null as unknown as CityState["buildings"],
    }));
    const intent: ClientIntent = {
      type: "demolish",
      payload: { buildingId: "b1" },
    };
    const version = room.version;

    expect(room.act(ana, "a1", intent)).toMatchObject({
      ok: false,
      code: "INTERNAL",
    });
    expect(room.version).toBe(version);
    expect(room.log.at(-1)).toMatchObject({
      type: "demolish",
      actor: "player",
      city: cityId,
      outcome: "rejected",
      errorCode: "INTERNAL",
      payload: { intent },
    });
  });

  it("logs an action whose events fail the catalog as rejected with INTERNAL", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { room, ana, cityId } = startedRoom();
    // Level 0 is outside the catalog, so building.demolished won't match it.
    breakCity(room, cityId, (city) => ({
      ...city,
      buildings: [
        ...city.buildings,
        {
          id: "b99",
          kind: "farm",
          x: 0,
          y: 0,
          level: 0,
          running: true,
          status: "ok",
          lastOutput: {},
        },
      ],
    }));
    const before = room.state;
    const intent: ClientIntent = {
      type: "demolish",
      payload: { buildingId: "b99" },
    };

    expect(room.act(ana, "a1", intent)).toMatchObject({
      ok: false,
      code: "INTERNAL",
    });
    expect(room.state).toBe(before);
    expect(room.log.at(-1)).toMatchObject({
      type: "demolish",
      outcome: "rejected",
      errorCode: "INTERNAL",
      payload: { intent },
    });
    expect(room.log.some((row) => row.type === "building.demolished")).toBe(
      false,
    );
  });
});

describe("GameRoom saved data", () => {
  it("forgets a removed student's activity counts", () => {
    const { room, ana } = startedRoom();
    if (ana.kind !== "player") throw new Error("not a player");
    const reflect: ClientIntent = {
      type: "reflect",
      payload: { season: 1, text: "We shared the river." },
    };
    expect(room.act(ana, "r1", reflect).ok).toBe(true);
    expect(room.snapshot().contributions[ana.player.id]?.reflections).toBe(1);
    expect(
      room.admin({ type: "removePlayer", playerId: ana.player.id }).ok,
    ).toBe(true);
    // Nobody can see them once the student is gone, so the save drops them.
    expect(room.snapshot().contributions).toEqual({});
  });
});

describe("GameRoom names (REQ-011)", () => {
  it("treats look-alike Unicode forms of a name as the same name", () => {
    const room = new GameRoom("ABCDE", { tickMs: 0, cityCount: 2 });
    expect("error" in room.join("Ana")).toBe(false);
    // Math bold, full-width and a different case all fold to "ana".
    for (const name of [
      "\u{1D400}\u{1D427}\u{1D41A}",
      "\uFF21\uFF4E\uFF41",
      "ANA",
    ]) {
      expect(room.join(name)).toMatchObject({ error: "NAME_TAKEN" });
    }
    const bo = room.join("\uFF22\uFF4F");
    if ("error" in bo) throw new Error(bo.message);
    expect(bo.player.name).toBe("Bo");
  });

  it("refuses control and format characters", () => {
    const room = new GameRoom("ABCDE", { tickMs: 0, cityCount: 2 });
    for (const name of ["An\u0000a", "An\u200Ba", "Ana\u202E"]) {
      expect(room.join(name)).toMatchObject({ error: "BAD_NAME" });
    }
  });
});

describe("GameRoom name filter (REQ-011, REQ-109)", () => {
  it("refuses names the main game's filter refuses, with a neutral message", () => {
    const room = new GameRoom("ABCDE", { tickMs: 0, cityCount: 2 });
    for (const name of ["Fuck", "sh1t head", "Big Ass", "B1TCH"]) {
      expect(room.join(name)).toEqual({
        error: "BAD_NAME",
        message: "Please pick another name.",
      });
    }
    // Whole-word entries don't catch ordinary names.
    for (const name of ["Cassidy", "Harshit", "Pornthip"]) {
      expect("error" in room.join(name)).toBe(false);
    }
  });

  it("logs every refused join without what the student typed (EVT-040)", () => {
    const room = new GameRoom("ABCDE", { tickMs: 0, cityCount: 2 });
    room.join("Ana");
    room.join("Fuck");
    room.join("ANA");
    room.join("!");
    const refused = room.log.filter((row) => row.outcome === "rejected");
    expect(refused.map((row) => row.errorCode)).toEqual([
      "BAD_NAME",
      "NAME_TAKEN",
      "BAD_NAME",
    ]);
    for (const row of refused) {
      expect(row).toMatchObject({
        type: "player.joined",
        actor: "system",
        payload: {},
      });
      expect(row.participantId).toBeUndefined();
      expect(row.city).toBeUndefined();
    }
    expect(JSON.stringify(room.log)).not.toMatch(/fuck|ana/i);
  });
});

describe("GameRoom refused joins (EVT-040)", () => {
  afterEach(() => vi.useRealTimers());

  it("logs at most 10 a minute, and keeps them off the teacher's list", () => {
    vi.useFakeTimers();
    const { room } = startedRoom();
    const before = room.visibleLog(teacher);
    const refused = () =>
      room.log.filter((row) => row.outcome === "rejected").length;
    for (let i = 0; i < 100; i++)
      expect(room.join("!")).toMatchObject({ error: "BAD_NAME" });
    expect(refused()).toBe(10);
    vi.advanceTimersByTime(60_000);
    for (let i = 0; i < 50; i++) room.join("!");
    expect(refused()).toBe(20);
    expect(room.visibleLog(teacher, before.length)).toEqual(before);
  });
});

describe("GameRoom lock (REQ-109)", () => {
  it("says a locked game is locked, even for a name that is taken", () => {
    const { room } = startedRoom();
    room.act(teacher, "l1", { type: "lockRoom", payload: { locked: true } });
    expect(room.join("Ana")).toMatchObject({ error: "ROOM_LOCKED" });
  });

  it("refuses new students while locked and lets current ones play", () => {
    const { room, ana } = startedRoom();
    const lock = (locked: boolean) =>
      room.act(teacher, `lock-${locked}`, {
        type: "lockRoom",
        payload: { locked },
      });
    expect(lock(true).ok).toBe(true);
    expect(room.projectionFor(teacher).locked).toBe(true);
    expect(room.join("Ben")).toEqual({
      error: "ROOM_LOCKED",
      message: "Your teacher has locked this game. Ask them to let you in.",
    });
    expect(room.log.at(-1)).toMatchObject({
      type: "player.joined",
      outcome: "rejected",
      errorCode: "ROOM_LOCKED",
    });
    // A taken or bad name gets the same answer, so a locked game can't be
    // used to test which names are in the class (ARCH-100).
    for (const name of ["Ana", "ana", "x"]) {
      expect(room.join(name)).toMatchObject({ error: "ROOM_LOCKED" });
      expect(room.log.at(-1)).toMatchObject({ errorCode: "ROOM_LOCKED" });
    }
    // Ana can still play; reconnecting is checked over sockets.
    expect(
      room.act(ana, "a1", {
        type: "marketSell",
        payload: { good: "wood", amount: 1 },
      }).ok,
    ).toBe(true);
    expect(lock(false).ok).toBe(true);
    expect("error" in room.join("Ben")).toBe(false);
  });

  it("keeps the lock across a restart", () => {
    const { room } = startedRoom();
    room.act(teacher, "l1", { type: "lockRoom", payload: { locked: true } });
    const restored = new GameRoom("ABCDE", {
      tickMs: 0,
      restore: { game: room.snapshot(), log: [...room.log] },
    });
    expect(restored.join("Ben")).toMatchObject({ error: "ROOM_LOCKED" });
  });

  it("refuses a lock from a student, and logs it", () => {
    const { room, ana } = startedRoom();
    const ack = room.act(ana, "l1", {
      type: "lockRoom",
      payload: { locked: true },
    });
    expect(ack).toMatchObject({ ok: false, code: "NOT_ALLOWED" });
    expect(room.log.at(-1)).toMatchObject({
      type: "lockRoom",
      outcome: "rejected",
      errorCode: "NOT_ALLOWED",
    });
  });
});

describe("GameRoom rename (REQ-109)", () => {
  it("renames a student and logs only their id", () => {
    const { room, ana } = startedRoom();
    if (ana.kind !== "player") throw new Error("not a player");
    const ack = room.admin({
      type: "renamePlayer",
      playerId: ana.player.id,
      name: " \uFF22\uFF4F ",
    });
    expect(ack.ok).toBe(true);
    expect(room.playerById(ana.player.id)?.name).toBe("Bo");
    expect(room.roster()[0]?.name).toBe("Bo");
    expect(room.log.at(-1)).toMatchObject({
      type: "teacher.player_renamed",
      actor: "teacher",
      outcome: "accepted",
      city: ana.player.cityId,
      payload: { playerId: ana.player.id },
    });
    expect(JSON.stringify(room.log)).not.toMatch(/"Bo"|Ana/);
    // A name the joining rules would refuse is taken by nobody now.
    expect("error" in room.join("Ana")).toBe(false);
  });

  it("lets a student keep their name in another case", () => {
    const { room, ana } = startedRoom();
    if (ana.kind !== "player") throw new Error("not a player");
    expect(
      room.admin({ type: "renamePlayer", playerId: ana.player.id, name: "ANA" })
        .ok,
    ).toBe(true);
    expect(room.playerById(ana.player.id)?.name).toBe("ANA");
  });

  it("applies the join rules and logs refusals without the name (EVT-039)", () => {
    const { room, ana } = startedRoom();
    if (ana.kind !== "player") throw new Error("not a player");
    room.join("Ben");
    const rename = (name: string, playerId = ana.player.id) =>
      room.admin({ type: "renamePlayer", playerId, name });
    expect(rename("Fuck")).toEqual({
      ok: false,
      code: "BAD_NAME",
      message: "Please pick another name.",
    });
    expect(rename("x")).toMatchObject({ ok: false, code: "BAD_NAME" });
    expect(rename("An\u200Ba")).toMatchObject({ ok: false, code: "BAD_NAME" });
    expect(rename("ben")).toMatchObject({ ok: false, code: "NAME_TAKEN" });
    expect(rename("Cy", "nobody")).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    });
    expect(room.playerById(ana.player.id)?.name).toBe("Ana");
    const refused = room.log.filter((row) => row.outcome === "rejected");
    expect(refused.map((row) => row.errorCode)).toEqual([
      "BAD_NAME",
      "BAD_NAME",
      "BAD_NAME",
      "NAME_TAKEN",
      "NOT_FOUND",
    ]);
    for (const row of refused) {
      expect(row.type).toBe("renamePlayer");
      expect(row.actor).toBe("teacher");
      expect(row.payload).toEqual({
        change: {
          type: "renamePlayer",
          playerId: row.errorCode === "NOT_FOUND" ? "nobody" : ana.player.id,
        },
      });
    }
  });

  it("logs a refused move or removal too (EVT-039)", () => {
    const { room, ana } = startedRoom();
    if (ana.kind !== "player") throw new Error("not a player");
    // A city that exists but isn't in this two-city game.
    const absent = CITY_IDS.find((id) => !room.state.cityIds.includes(id));
    if (!absent) throw new Error("every city is in the game");
    expect(
      room.admin({
        type: "movePlayer",
        playerId: ana.player.id,
        cityId: absent,
      }),
    ).toMatchObject({ ok: false, code: "BAD_REQUEST" });
    expect(
      room.admin({ type: "removePlayer", playerId: "nobody" }),
    ).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(
      room.log
        .filter((row) => row.outcome === "rejected")
        .map((row) => [row.type, row.errorCode, row.payload]),
    ).toEqual([
      [
        "movePlayer",
        "BAD_REQUEST",
        {
          change: {
            type: "movePlayer",
            playerId: ana.player.id,
            cityId: absent,
          },
        },
      ],
      [
        "removePlayer",
        "NOT_FOUND",
        { change: { type: "removePlayer", playerId: "nobody" } },
      ],
    ]);
  });
});

describe("GameRoom civic projects (IDLE-PROTOTYPE §Civic projects)", () => {
  it("logs a payment and a refused one", () => {
    const { room, ana, cityId } = startedRoom();
    const intent: ClientIntent = {
      type: "contribute",
      payload: { projectId: "library", give: { coins: 10 } },
    };
    // A new city has 4 people: projects open at 10.
    expect(room.act(ana, "c1", intent)).toMatchObject({ ok: false });
    expect(room.log.at(-1)).toMatchObject({
      type: "contribute",
      outcome: "rejected",
      errorCode: "NOT_ALLOWED",
    });
    breakCity(room, cityId, (city) => ({ ...city, population: 10 }));
    expect(room.act(ana, "c2", intent).ok).toBe(true);
    expect(room.log.at(-1)).toMatchObject({
      type: "project.contributed",
      city: cityId,
      outcome: "accepted",
      payload: { projectId: "library", owner: cityId, given: { coins: 10 } },
    });
  });

  it("brings back a save from before projects with none paid", () => {
    const { room } = startedRoom();
    const saved = room.snapshot();
    const { projects: _gone, ...old } = saved.state;
    const restored = new GameRoom("ABCDE", {
      tickMs: 0,
      restore: {
        game: { ...saved, state: old as typeof saved.state },
        log: [],
      },
    });
    expect(restored.state.projects).toEqual([]);
    restored.stop();
  });

  it("brings back a save from before research, and counts a study", () => {
    const { room, ana, cityId } = startedRoom();
    breakCity(room, cityId, (city) => ({
      ...city,
      population: 10,
      coins: 100,
    }));
    const saved = room.snapshot();
    const { research: _none, ...oldState } = saved.state;
    const restored = new GameRoom("ABCDE", {
      tickMs: 0,
      restore: {
        game: { ...saved, state: oldState as typeof saved.state },
        log: [],
      },
    });
    expect(restored.state.research).toEqual({});
    expect(restored.act(teacher, "t2", { type: "resume" }).ok).toBe(true);
    expect(
      restored.act(ana, "r1", {
        type: "research",
        payload: { researchId: "clean-kilns" },
      }).ok,
    ).toBe(true);
    expect(restored.roster()[0]?.contribution?.civic).toBe(1);
    expect(restored.state.cities[cityId as "red"]?.coins).toBe(40);
    restored.stop();
  });

  it("counts a payment for a student whose save has no civic count", () => {
    const { room, ana, cityId } = startedRoom();
    if (ana.kind !== "player") throw new Error("not a player");
    breakCity(room, cityId, (city) => ({ ...city, population: 10 }));
    const saved = room.snapshot();
    const old = { builds: 2, upgrades: 0, trades: 0, market: 0, votes: 0 };
    const restored = new GameRoom("ABCDE", {
      tickMs: 0,
      restore: {
        game: {
          ...saved,
          contributions: {
            [ana.player.id]: {
              ...old,
              reflections: 1,
            } as (typeof saved.contributions)[string],
          },
        },
        log: [],
      },
    });
    expect(restored.act(teacher, "t2", { type: "resume" }).ok).toBe(true);
    expect(
      restored.act(ana, "c1", {
        type: "contribute",
        payload: { projectId: "library", give: { coins: 1 } },
      }).ok,
    ).toBe(true);
    expect(restored.roster()[0]?.contribution).toEqual({
      ...old,
      reflections: 1,
      policies: 0,
      civic: 1,
    });
    restored.stop();
  });

  it("tells other cities and the projector a shared project is done, not who paid (EVT-033)", () => {
    const { room, ana, cityId } = startedRoom();
    const joined = room.join("Ben");
    if ("error" in joined || ana.kind !== "player") throw new Error("no join");
    const ben: Identity = { kind: "player", player: joined.player };
    expect(joined.player.cityId).not.toBe(cityId);
    breakCity(room, cityId, (city) => ({
      ...city,
      population: 10,
      coins: 900,
      goods: { food: 150, wood: 150, clay: 150, copper: 150 },
    }));
    room.act(ana, "c1", {
      type: "contribute",
      payload: {
        projectId: "water-treatment",
        give: { coins: 900, wood: 100, clay: 100 },
      },
    });
    const seen = (viewer: Identity) =>
      room.visibleLog(viewer).find((row) => row.type === "project.completed");
    for (const viewer of [ben, { kind: "projector" }] as Identity[]) {
      expect(seen(viewer)?.payload).toEqual({
        projectId: "water-treatment",
        owner: null,
      });
      expect(seen(viewer)).not.toHaveProperty("participantId");
    }
    expect(seen(teacher)?.participantId).toBe(ana.player.id);
  });
});

describe("GameRoom research (IDLE-PROTOTYPE §Research)", () => {
  it("logs the start and, on a later tick, the idea learned", () => {
    const { room, ana, cityId } = startedRoom();
    breakCity(room, cityId, (city) => ({ ...city, population: 8, coins: 100 }));
    expect(
      room.act(ana, "r1", {
        type: "research",
        payload: { researchId: "public-health" },
      }).ok,
    ).toBe(true);
    expect(room.log.at(-1)).toMatchObject({
      type: "research.started",
      city: cityId,
      payload: { researchId: "public-health", cost: 80 },
    });
    for (let i = 0; i < 30; i++) room.tick();
    expect(room.log.at(-1)).toMatchObject({
      type: "research.completed",
      actor: "system",
      city: cityId,
      payload: { researchId: "public-health" },
    });
  });
});

describe("GameRoom land and moments (IDLE-PROTOTYPE §Land, §Moments)", () => {
  it("logs a bought field and a late tap", () => {
    const { room, ana, cityId } = startedRoom();
    expect(
      room.act(ana, "l1", { type: "buyLand", payload: { field: 1 } }).ok,
    ).toBe(true);
    expect(room.log.at(-1)).toMatchObject({
      type: "land.unlocked",
      city: cityId,
      payload: { field: 1, reason: "bought", cost: 40 },
    });
    expect(
      room.act(ana, "m1", { type: "tapMoment", payload: { startTick: 5 } }),
    ).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(room.log.at(-1)).toMatchObject({
      type: "tapMoment",
      outcome: "rejected",
      errorCode: "NOT_FOUND",
    });
  });

  it("brings back a save from before land and moments with all land open", () => {
    const { room, ana, cityId } = startedRoom();
    const saved = room.snapshot();
    const { moments: _none, ...old } = saved.state;
    const cities = Object.fromEntries(
      Object.entries(old.cities).map(([id, city]) => {
        const { land: _gone, ...before } = city;
        return [id, before];
      }),
    );
    const restored = new GameRoom("ABCDE", {
      tickMs: 0,
      restore: {
        game: { ...saved, state: { ...old, cities } as typeof saved.state },
        log: [],
      },
    });
    expect(restored.act(teacher, "t2", { type: "resume" }).ok).toBe(true);
    expect(
      restored.act(ana, "l1", { type: "buyLand", payload: { field: 1 } }),
    ).toMatchObject({ ok: false, message: "All your land is open." });
    // The first moment for this city, and a tap on it.
    const city = () => {
      const found = restored.state.cities[cityId as CityId];
      if (!found) throw new Error("no city");
      return found;
    };
    let moment = momentFor(restored.state, city());
    for (let tick = 0; !moment && tick < 200; tick++) {
      restored.state = { ...restored.state, tick };
      moment = momentFor(restored.state, city());
    }
    expect(
      restored.act(ana, "m1", {
        type: "tapMoment",
        payload: { startTick: moment?.startTick ?? -1 },
      }).ok,
    ).toBe(true);
    expect(restored.roster()[0]?.contribution?.civic).toBe(1);
    restored.stop();
  });
});
