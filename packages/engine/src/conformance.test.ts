// One focused test per GAME-RULES requirement that no other test cites. Each
// test name starts with the RULE id it checks; it.todo marks a rule the spec
// leaves ambiguous.

import {
  ActionIntentSchema,
  ScenarioSchema,
  type ActionType,
} from "@cs/shared";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import lc2 from "../../../scenarios/lc2-default.json";
import { applyEvent } from "./apply.ts";
import { RULES } from "./permissions.ts";
import { project } from "./project.ts";
import { reduce } from "./reduce.ts";
import { replay } from "./replay.ts";
import { adjacentCities, regrowthFactors, wealthOf } from "./resolve.ts";
import { createInitialState } from "./state.ts";
import {
  AT,
  SEED,
  errorCode,
  gift,
  inPhase,
  lifecycle,
  lobby,
  playing,
  run,
  scenario,
  teacher,
} from "./test-helpers.ts";
import type {
  Action,
  Actor,
  Cell,
  GameEvent,
  GameState,
  RuleError,
  RuleErrorCode,
} from "./types.ts";

type Scenario = typeof scenario;

const as = (cityId: string, participantId = `p-${cityId}`): Actor => ({
  kind: "player",
  participantId,
  cityId,
});
const act = (
  actor: Actor,
  type: ActionType,
  payload: Record<string, unknown> = {},
  at = AT,
): Action => ({ type, payload, actor, at }) as Action;
const byTeacher = (type: ActionType, payload: Record<string, unknown> = {}) =>
  act(teacher, type, payload);
const advance = (state: GameState, at = AT) =>
  run(state, lifecycle("advancePhase", at));
const all = (state: GameState, ...actions: Action[]) =>
  actions.reduce((s, a) => run(s, a).state, state);
const ofType = <T extends GameEvent["type"]>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

// Plot tiles in lc2-default: red's (1,2) touches west-woods, (2,2) touches
// nothing; yellow's (2,12) touches west-woods.
const RED_WOODS: Cell = { x: 1, y: 2 };
const RED_OPEN: Cell = { x: 2, y: 2 };
const YELLOW_WOODS: Cell = { x: 2, y: 12 };

function variant(patch: (raw: typeof lc2) => void): Scenario {
  const raw = structuredClone(lc2);
  patch(raw);
  return ScenarioSchema.parse(raw);
}

function setCity(
  state: GameState,
  city: string,
  resources: Record<string, number>,
  stats: Partial<GameState["cities"][string]["stats"]> = {},
): GameState {
  const c = state.cities[city]!;
  return {
    ...state,
    cities: {
      ...state.cities,
      [city]: {
        ...c,
        resources: { ...c.resources, ...resources },
        stats: { ...c.stats, ...stats },
      },
    },
  };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

// Three rounds of the LC2 scenario that exercise every action type: bids, a
// tie, teacher lots (RNG), placing, toggling, gifts in every running phase,
// pause, adjustments and resets.
function fullGame(): {
  actions: Action[];
  states: GameState[];
  events: GameEvent[];
} {
  const actions: Action[] = [];
  const states: GameState[] = [lobby()];
  const events: GameEvent[] = [];
  const step = (make: (s: GameState) => Action) => {
    const action = make(states.at(-1)!);
    const result = run(states.at(-1)!, action);
    actions.push(action);
    states.push(result.state);
    events.push(...result.events);
  };
  let at = AT;
  const tick = () => (at += 1000);
  const lifecycleStep = (type: Parameters<typeof lifecycle>[0]) =>
    step(() => lifecycle(type, tick()));

  lifecycleStep("startGame");
  step((s) => act(as("red"), "placeBid", { lot: s.lots[0]!.id, amount: 1 }));
  step((s) => act(as("green"), "placeBid", { lot: s.lots[0]!.id, amount: 1 }));
  step((s) => act(as("blue"), "placeBid", { lot: s.lots[1]!.id, amount: 2 }));
  step(() => byTeacher("addLot"));
  step(() => byTeacher("addLot", { buildingType: "farm" }));
  step(() => gift("green", "clay", 1, as("red"), tick()));
  lifecycleStep("advancePhase");
  step(() =>
    byTeacher("grantBuilding", {
      city: "red",
      buildingType: "lumber-camp",
      cell: RED_WOODS,
    }),
  );
  step(() =>
    byTeacher("grantBuilding", {
      city: "red",
      buildingType: "farm",
      cell: RED_OPEN,
    }),
  );
  step(() =>
    byTeacher("grantBuilding", {
      city: "yellow",
      buildingType: "lumber-camp",
      cell: YELLOW_WOODS,
    }),
  );
  for (const [city, i] of [
    ["red", 0],
    ["red", 1],
    ["yellow", 2],
  ] as const) {
    step((s) =>
      act(as(city), "toggleBuilding", {
        building: s.buildings.filter((b) => b.cell)[i]!.id,
      }),
    );
  }
  step(() => gift("blue", "lumber", 2, as("pink"), tick()));
  lifecycleStep("advancePhase");
  step(() => gift("red", "lumber", 1, as("green"), tick()));
  lifecycleStep("advancePhase");
  lifecycleStep("pauseGame");
  step(() =>
    byTeacher("adjustCity", { city: "red", key: "pollution", value: 9 }),
  );
  step(() =>
    byTeacher("adjustFeature", { feature: "lake", stock: "fish", value: 10 }),
  );
  lifecycleStep("resumeGame");
  lifecycleStep("advancePhase");
  lifecycleStep("advancePhase");
  lifecycleStep("advancePhase");
  step(() => byTeacher("reset", { what: "features" }));
  step(() => byTeacher("reset", { what: "cities" }));
  lifecycleStep("advancePhase");
  lifecycleStep("advancePhase");
  lifecycleStep("advancePhase");
  lifecycleStep("endGame");
  return { actions, states, events };
}

const DOCUMENTED_CODES = [
  "UNKNOWN_ACTION",
  "WRONG_SCENARIO",
  "FORBIDDEN",
  "INVALID_TARGET",
  "WRONG_PHASE",
  "GAME_PAUSED",
  "NOT_PAUSED",
  "GAME_ENDED",
  "UNKNOWN_CITY",
  "UNKNOWN_RESOURCE",
  "INVALID_AMOUNT",
  "NOT_ENOUGH_RESOURCES",
  "UNKNOWN_LOT",
  "UNKNOWN_BUILDING",
  "UNKNOWN_FEATURE",
  "NOT_YOUR_BUILDING",
  "ALREADY_PLACED",
  "NOT_PLACED",
  "INVALID_CELL",
  "CELL_OCCUPIED",
  "NEEDS_FEATURE",
  "NOT_ENOUGH_WORKERS",
] as const satisfies readonly RuleErrorCode[];

describe("§2 engine contract", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("RULE-001: reduce returns { ok, state, events } or { ok: false, error }", () => {
    expectTypeOf(reduce).parameters.toEqualTypeOf<
      [Scenario, GameState, Action]
    >();
    expectTypeOf(reduce).returns.toEqualTypeOf<
      | { ok: true; state: GameState; events: GameEvent[] }
      | { ok: false; error: RuleError }
    >();

    const accepted = reduce(scenario, lobby(), lifecycle("startGame"));
    expect(Object.keys(accepted).sort()).toEqual(["events", "ok", "state"]);
    expect(accepted.ok).toBe(true);

    const rejected = reduce(scenario, lobby(), lifecycle("advancePhase"));
    expect(Object.keys(rejected).sort()).toEqual(["error", "ok"]);
    if (rejected.ok) throw new Error("expected a rejection");
    expect(Object.keys(rejected.error).sort()).toEqual(["code", "message"]);
  });

  it("RULE-002: runs a whole game without Math.random or the clock", () => {
    const clean = fullGame();
    const banned = (what: string) => () => {
      throw new Error(`the engine called ${what}`);
    };
    vi.spyOn(Math, "random").mockImplementation(banned("Math.random()"));
    vi.spyOn(performance, "now").mockImplementation(banned("performance.now"));
    const RealDate = Date;
    class NoClock extends RealDate {
      constructor(...args: unknown[]) {
        if (args.length === 0) banned("new Date()")();
        super(args[0] as number);
      }
      static override now(): number {
        return banned("Date.now()")();
      }
    }
    vi.stubGlobal("Date", NoClock);

    const again = fullGame();
    expect(again.events).toEqual(clean.events);
    expect(again.states.at(-1)).toEqual(clean.states.at(-1));
    expect(replay(scenario, SEED, again.events)).toEqual(again.states.at(-1));
    for (const audience of [
      { kind: "teacher" },
      { kind: "projector" },
      { kind: "team", cityId: "red" },
    ] as const) {
      expect(() =>
        project(scenario, again.states.at(-1)!, audience),
      ).not.toThrow();
    }
  });

  it("RULE-002: keeps the RNG as one uint32 in state, and takes time only from action.at", () => {
    const { states } = fullGame();
    for (const s of states) {
      expect(Number.isInteger(s.rng)).toBe(true);
      expect(s.rng).toBeGreaterThanOrEqual(0);
      expect(s.rng).toBeLessThan(2 ** 32);
    }
    // The same actions at other times give the same game, bar the times.
    const late = run(lobby(), lifecycle("startGame", AT + 123_456)).state;
    const early = run(lobby(), lifecycle("startGame", AT)).state;
    expect(late.phaseStartedAt).toBe(AT + 123_456);
    expect({ ...late, phaseStartedAt: 0 }).toEqual({
      ...early,
      phaseStartedAt: 0,
    });
  });

  it("RULE-003: the next state is exactly the events folded in with applyEvent, and reduce mutates nothing", () => {
    const { actions, states } = fullGame();
    actions.forEach((action, i) => {
      const before = deepFreeze(structuredClone(states[i]!));
      const result = reduce(scenario, before, action);
      if (!result.ok) throw new Error(result.error.code);
      expect(result.state).toEqual(result.events.reduce(applyEvent, before));
      expect(result.state).toEqual(states[i + 1]);
    });
  });

  it("RULE-004: replay reproduces the live state, rng included, after every action", () => {
    const { actions, states, events } = fullGame();
    const final = states.at(-1)!;
    expect(final.phase).toBe("ended");
    expect(final.round).toBe(4);
    let log: GameEvent[] = [];
    actions.forEach((action, i) => {
      const r = reduce(scenario, states[i]!, action);
      if (!r.ok) throw new Error(r.error.code);
      log = [...log, ...r.events];
      expect(replay(scenario, SEED, log)).toEqual(states[i + 1]);
    });
    const replayed = replay(scenario, SEED, events);
    expect(replayed).toEqual(final);
    expect(replayed.rng).toBe(final.rng);
    // Through JSON too, as the server stores it.
    expect(replay(scenario, SEED, JSON.parse(JSON.stringify(events)))).toEqual(
      final,
    );
  });

  it("RULE-004: refuses a log recorded with another seed or scenario", () => {
    const { events } = fullGame();
    expect(() => replay(scenario, SEED + 1, events)).toThrow();
    const other = variant((raw) => {
      raw.id = "lc2-other";
    });
    expect(() => replay(other, SEED, events)).toThrow();
  });

  it("RULE-005: every event that moves the RNG carries the RNG state after it", () => {
    const { states, events } = fullGame();
    let state = states[0]!;
    let consumers = 0;
    for (const event of events) {
      const next = applyEvent(state, event);
      const carried = (event.payload as { rng?: number }).rng;
      if (next.rng !== state.rng) {
        consumers++;
        expect(carried, event.type).toBe(next.rng);
      }
      if (carried !== undefined) expect(next.rng).toBe(carried);
      state = next;
    }
    // Opening three auctions and two teacher lots drew at least five times.
    expect(consumers).toBeGreaterThanOrEqual(5);
  });

  it("RULE-006: a rejection carries a documented code, is stable, and changes nothing", () => {
    const auction = deepFreeze(playing());
    const build = deepFreeze(inPhase("build"));
    const paused = deepFreeze(run(playing(), lifecycle("pauseGame")).state);
    const ended = deepFreeze(run(playing(), lifecycle("endGame")).state);
    const lot = auction.lots[0]!.id;
    const cases: [GameState, Action, RuleErrorCode][] = [
      [
        auction,
        { ...lifecycle("startGame"), type: "nope" } as never,
        "UNKNOWN_ACTION",
      ],
      [ended, gift("green", "clay", 1), "GAME_ENDED"],
      [auction, act(as("red"), "advancePhase"), "FORBIDDEN"],
      [paused, gift("green", "clay", 1), "GAME_PAUSED"],
      [auction, lifecycle("resumeGame"), "NOT_PAUSED"],
      [
        auction,
        act(as("red"), "placeBuilding", { building: "x", cell: RED_OPEN }),
        "WRONG_PHASE",
      ],
      [auction, gift("red", "clay", 1), "INVALID_TARGET"],
      [auction, gift("purple", "clay", 1), "UNKNOWN_CITY"],
      [auction, gift("green", "fish", 1), "UNKNOWN_RESOURCE"],
      [auction, gift("green", "clay", 0), "INVALID_AMOUNT"],
      [auction, gift("green", "clay", 99), "NOT_ENOUGH_RESOURCES"],
      [
        auction,
        act(as("red"), "placeBid", { lot: "b999", amount: 1 }),
        "UNKNOWN_LOT",
      ],
      [
        auction,
        act(as("red"), "placeBid", { lot, amount: 0 }),
        "INVALID_AMOUNT",
      ],
      [
        build,
        act(as("red"), "toggleBuilding", { building: "b999" }),
        "UNKNOWN_BUILDING",
      ],
      [
        build,
        byTeacher("adjustFeature", { feature: "moon", stock: "x", value: 1 }),
        "UNKNOWN_FEATURE",
      ],
    ];
    for (const [state, action, code] of cases) {
      const first = reduce(scenario, state, action);
      const second = reduce(scenario, state, action);
      expect(first, `${action.type} → ${code}`).toMatchObject({
        ok: false,
        error: { code },
      });
      expect(second).toEqual(first);
      expect(first).not.toHaveProperty("state");
      expect(DOCUMENTED_CODES).toContain(code);
    }
    // The code union is exactly the documented table.
    expectTypeOf<RuleErrorCode>().toEqualTypeOf<
      (typeof DOCUMENTED_CODES)[number]
    >();
    // A state from another scenario.
    const other = variant((raw) => {
      raw.id = "lc2-other";
    });
    expect(reduce(other, auction, gift("green", "clay", 1))).toMatchObject({
      ok: false,
      error: { code: "WRONG_SCENARIO" },
    });
  });

  it("RULE-007: works in scenario city ids and rejects any other city id", () => {
    const state = playing();
    expect(Object.keys(state.cities)).toEqual(scenario.cities.map((c) => c.id));
    expect(errorCode(state, gift("green", "clay", 1, as("team-7")))).toBe(
      "UNKNOWN_CITY",
    );
    expect(
      errorCode(
        state,
        act(as("team-7"), "placeBid", { lot: state.lots[0]!.id, amount: 1 }),
      ),
    ).toBe("UNKNOWN_CITY");
    const { events } = run(state, gift("green", "clay", 1));
    expect(events[0]!.payload).toMatchObject({
      fromTeam: "red",
      toTeam: "green",
    });
  });

  it("RULE-008: runs a different scenario that passes ScenarioSchema with no engine change", () => {
    const tiny = ScenarioSchema.parse({
      schemaVersion: 1,
      id: "tiny",
      name: "Tiny",
      resources: [
        { id: "stone", name: "Stone" },
        { id: "bread", name: "Bread" },
      ],
      natureResources: [{ id: "rock", name: "Rock" }],
      start: {
        round: 2,
        resources: { stone: 6, bread: 3 },
        stats: { population: 2, happiness: 3, pollution: 1 },
      },
      buildings: [
        {
          id: "quarry",
          name: "Quarry",
          workers: 1,
          upkeep: { bread: 1 },
          output: { stone: 3, pollution: 1 },
          adjacency: {
            featureKind: "cliff",
            required: true,
            draws: { rock: 2 },
            affects: {},
            bonusOutput: {},
          },
        },
        {
          id: "bakery",
          name: "Bakery",
          workers: 1,
          upkeep: { stone: 1 },
          output: { bread: 2 },
        },
      ],
      auction: { lots: { min: 1, max: 2 }, minBid: 2, tieCost: 0 },
      stats: lc2.stats,
      map: {
        width: 4,
        height: 3,
        tiles: ["....", "....", "CCCC"],
        legend: { C: "cliffs" },
      },
      features: [
        {
          id: "cliffs",
          name: "Cliffs",
          kind: "cliff",
          stocks: { rock: 40 },
          regrowth: { rock: { base: 1, min: 1, penalties: [] } },
        },
      ],
      cities: [
        {
          id: "east",
          name: "East",
          color: "#000",
          plot: { x: 2, y: 0, width: 2, height: 2 },
          view: { x: 0, y: 0, width: 4, height: 3 },
        },
        {
          id: "west",
          name: "West",
          color: "#fff",
          plot: { x: 0, y: 0, width: 2, height: 2 },
          view: { x: 0, y: 0, width: 4, height: 3 },
        },
      ],
    });
    const east = as("east");
    const go = (s: GameState, a: Action) => {
      const r = reduce(tiny, s, a);
      if (!r.ok) throw new Error(`${a.type}: ${r.error.code}`);
      return r;
    };
    const log: GameEvent[] = [];
    let s = createInitialState(tiny, SEED);
    const step = (a: Action) => {
      const r = go(s, a);
      log.push(...r.events);
      s = r.state;
    };
    step(lifecycle("startGame"));
    expect(s.round).toBe(2);
    expect(s.lots.length).toBeGreaterThanOrEqual(1);
    expect(s.lots.length).toBeLessThanOrEqual(2);
    expect(
      reduce(tiny, s, act(east, "placeBid", { lot: s.lots[0]!.id, amount: 1 })),
    ).toMatchObject({ ok: false, error: { code: "INVALID_AMOUNT" } });
    step(act(east, "placeBid", { lot: s.lots[0]!.id, amount: 2 }));
    step(lifecycle("advancePhase"));
    step(
      byTeacher("grantBuilding", {
        city: "east",
        buildingType: "quarry",
        cell: { x: 2, y: 1 },
      }),
    );
    step(act(east, "toggleBuilding", { building: s.buildings.at(-1)!.id }));
    step(gift("west", "stone", 1, east));
    for (let i = 0; i < 6; i++) step(lifecycle("advancePhase"));
    expect(s.round).toBe(4);
    expect(s.features.cliffs!.stocks.rock).toBeLessThan(40);
    expect(Object.keys(s.cities.east!.resources).sort()).toEqual([
      "bread",
      "stone",
    ]);
    expect(replay(tiny, SEED, log)).toEqual(s);
  });
});

describe("§3 lifecycle and phases", () => {
  it("RULE-010: only the teacher advances; ready players and passing time do not", () => {
    for (const phase of ["auction", "build", "resolve"] as const) {
      expect(errorCode(inPhase(phase), act(as("red"), "advancePhase"))).toBe(
        "FORBIDDEN",
      );
    }
    for (const phase of ["auction", "build"] as const) {
      let state = inPhase(phase);
      for (const city of scenario.cities) {
        const r = run(state, act(as(city.id), "setReady", { ready: true }));
        expect(r.events.map((e) => e.type)).toEqual(["auction.ready_set"]);
        state = r.state;
      }
      expect(state.phase).toBe(phase);
      // An action a day later does not move the phase either.
      const later = run(
        state,
        gift("green", "clay", 1, as("red"), AT + 86_400_000),
      );
      expect(later.state.phase).toBe(phase);
      expect(later.state.phaseStartedAt).toBe(state.phaseStartedAt);
    }
  });

  it("RULE-011: resolution runs when the teacher leaves build, and only then", () => {
    const resolution = new Set([
      "production.building_ran",
      "round.city_stats",
      "round.feature_regrown",
      "round.snapshot",
    ]);
    let state = run(
      inPhase("build"),
      byTeacher("grantBuilding", {
        city: "red",
        buildingType: "farm",
        cell: RED_OPEN,
      }),
    ).state;
    state = run(
      state,
      act(as("red"), "toggleBuilding", { building: state.buildings[0]!.id }),
    ).state;
    const fromBuild = advance(state);
    const types = fromBuild.events.map((e) => e.type);
    expect(types).toContain("production.building_ran");
    expect(ofType(fromBuild.events, "round.city_stats")).toHaveLength(
      scenario.cities.length,
    );
    expect(types.at(-1)).toBe("phase.advanced");
    expect(types.indexOf("round.snapshot")).toBeLessThan(
      types.indexOf("phase.advanced"),
    );
    expect(fromBuild.state.report?.round).toBe(1);

    const fromAuction = advance(inPhase("auction")).events;
    const fromResolve = advance(fromBuild.state).events;
    for (const e of [...fromAuction, ...fromResolve]) {
      expect(resolution.has(e.type), e.type).toBe(false);
    }
  });

  it("RULE-012: records when the current phase began from action.at", () => {
    let state = lobby();
    expect(state.phaseStartedAt).toBeNull();
    state = run(state, lifecycle("startGame", AT + 1)).state;
    expect(state.phaseStartedAt).toBe(AT + 1);
    state = run(state, lifecycle("advancePhase", AT + 2)).state;
    expect(state.phaseStartedAt).toBe(AT + 2);
    // Pausing keeps the phase, so it keeps its start.
    state = run(state, lifecycle("pauseGame", AT + 3)).state;
    state = run(state, lifecycle("resumeGame", AT + 4)).state;
    expect(state.phaseStartedAt).toBe(AT + 2);
    // Other actions leave it alone.
    state = run(state, gift("green", "clay", 1, as("red"), AT + 5)).state;
    expect(state.phaseStartedAt).toBe(AT + 2);
    state = run(state, lifecycle("advancePhase", AT + 6)).state;
    state = run(state, lifecycle("advancePhase", AT + 7)).state;
    expect([state.phase, state.round, state.phaseStartedAt]).toEqual([
      "auction",
      2,
      AT + 7,
    ]);
    state = run(state, lifecycle("endGame", AT + 8)).state;
    expect([state.phase, state.phaseStartedAt]).toEqual(["ended", AT + 8]);
  });
});

describe("§4 cities and players", () => {
  it("RULE-020: every scenario city has exactly one city state", () => {
    const state = lobby();
    expect(Object.keys(state.cities).sort()).toEqual(
      scenario.cities.map((c) => c.id).sort(),
    );
  });

  it("RULE-022: every player of a team may take every player action, with no approval", () => {
    const p1 = as("red", "p1");
    const p2 = as("red", "p2");
    let state = playing();
    const lot = state.lots[0]!.id;
    state = run(state, act(p1, "placeBid", { lot, amount: 2 })).state;
    // A teammate replaces the city's one bid, then withdraws it.
    state = run(state, act(p2, "placeBid", { lot, amount: 3 })).state;
    expect(state.bids[lot]).toEqual({ red: 3 });
    state = run(state, act(p1, "clearBid", { lot })).state;
    expect(state.bids[lot] ?? {}).toEqual({});
    state = run(state, act(p2, "setReady", { ready: true })).state;
    state = run(state, act(p1, "setReady", { ready: false })).state;
    expect(state.cities.red!.ready).toBe(false);
    state = run(state, gift("green", "clay", 1, p2)).state;
    state = advance(state).state;
    state = run(
      state,
      byTeacher("grantBuilding", { city: "red", buildingType: "farm" }),
    ).state;
    const building = state.buildings[0]!.id;
    const placed = run(
      state,
      act(p2, "placeBuilding", { building, cell: RED_OPEN }),
    );
    // Applied at once: one event and no pending approval.
    expect(placed.events.map((e) => e.type)).toEqual(["building.placed"]);
    state = run(placed.state, act(p1, "toggleBuilding", { building })).state;
    expect(state.buildings[0]!.running).toBe(true);
    state = run(state, act(p2, "toggleBuilding", { building })).state;
    state = run(state, act(p1, "removeBuilding", { building })).state;
    expect(state.buildings).toEqual([]);
  });
});

describe("§5 map", () => {
  it("RULE-033: features have a kind, finite stocks shared by all cities, and regrow once per round", () => {
    expect(
      Object.fromEntries(scenario.features.map((f) => [f.id, f.kind])),
    ).toEqual({
      "west-woods": "woods",
      "east-woods": "woods",
      lake: "water",
      "clay-deposit": "clay-deposit",
      "copper-deposit": "copper-deposit",
    });

    // Red and yellow both cut from west-woods: one stock, drawn by both.
    let state = all(
      inPhase("build"),
      byTeacher("grantBuilding", {
        city: "red",
        buildingType: "lumber-camp",
        cell: RED_WOODS,
      }),
      byTeacher("grantBuilding", {
        city: "yellow",
        buildingType: "lumber-camp",
        cell: YELLOW_WOODS,
      }),
    );
    state = all(
      state,
      act(as("red"), "toggleBuilding", { building: state.buildings[0]!.id }),
      act(as("yellow"), "toggleBuilding", { building: state.buildings[1]!.id }),
    );
    const { events, state: after } = advance(state);
    const runs = ofType(events, "production.building_ran");
    expect(runs.map((r) => [r.payload.team, r.payload.feature])).toEqual([
      ["red", "west-woods"],
      ["yellow", "west-woods"],
    ]);
    expect(runs[0]!.payload.natureBefore.lumber).toBe(100);
    expect(runs[1]!.payload.natureBefore.lumber).toBe(97);
    expect(runs[1]!.payload.natureAfter.lumber).toBe(94);

    const regrown = ofType(events, "round.feature_regrown");
    expect(regrown.map((e) => e.payload.feature)).toEqual(
      scenario.features
        .filter((f) => Object.keys(f.stocks).length > 0)
        .map((f) => f.id),
    );
    // floor(94 × 1.1) once, not twice.
    expect(after.features["west-woods"]!.stocks.lumber).toBe(103);
    expect(after.features["east-woods"]!.stocks.lumber).toBe(110);
  });

  it.todo(
    "RULE-033: rejects a feature kind other than woods, water, clay-deposit or copper-deposit — unclear whether the list is closed (ScenarioSchema accepts any id, RULE-008 makes content scenario data)",
  );
});

describe("§6 resources and stats", () => {
  it("RULE-040: cities hold the scenario's city resources as integers ≥ 0; nature resources stay in features", () => {
    expect(scenario.resources.map((r) => r.id)).toEqual([
      "lumber",
      "clay",
      "copper",
      "food",
    ]);
    expect(scenario.natureResources.map((r) => r.id)).toEqual([
      "fish",
      "animals",
    ]);
    const { states } = fullGame();
    for (const state of states) {
      for (const city of Object.values(state.cities)) {
        expect(Object.keys(city.resources)).toEqual([
          "lumber",
          "clay",
          "copper",
          "food",
        ]);
        for (const n of Object.values(city.resources)) {
          expect(Number.isInteger(n) && n >= 0).toBe(true);
        }
      }
      for (const feature of Object.values(state.features)) {
        for (const n of Object.values(feature.stocks)) {
          expect(Number.isInteger(n) && n >= 0).toBe(true);
        }
      }
    }
    // A scenario cannot start a city below 0 or with a fraction.
    for (const bad of [-1, 1.5]) {
      expect(
        ScenarioSchema.safeParse({
          ...lc2,
          start: {
            ...lc2.start,
            resources: { ...lc2.start.resources, clay: bad },
          },
        }).success,
      ).toBe(false);
    }
  });

  it("RULE-041: population and pollution are integers ≥ 0 and happiness a number ≥ 0, even for an empty city", () => {
    let state = setCity(
      inPhase("build"),
      "red",
      { food: 0 },
      {
        population: 0,
        happiness: 0,
        pollution: 0,
      },
    );
    state = setCity(
      state,
      "green",
      { food: 0, lumber: 0, clay: 0, copper: 0 },
      {
        population: 1,
        happiness: 0,
        pollution: 1,
      },
    );
    const after = advance(state).state;
    const games = [...fullGame().states, after];
    for (const s of games) {
      for (const [id, { stats }] of Object.entries(s.cities)) {
        expect(Number.isInteger(stats.population), id).toBe(true);
        expect(Number.isInteger(stats.pollution), id).toBe(true);
        expect(Number.isFinite(stats.happiness), id).toBe(true);
        expect(stats.population).toBeGreaterThanOrEqual(0);
        expect(stats.pollution).toBeGreaterThanOrEqual(0);
        expect(stats.happiness).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("RULE-042: wealth is the sum of every resource except food", () => {
    expect(wealthOf({ lumber: 3, clay: 5, copper: 7, food: 100 })).toBe(15);
    expect(wealthOf({ food: 9 })).toBe(0);
    const state = setCity(playing(), "red", {
      lumber: 3,
      clay: 5,
      copper: 7,
      food: 100,
    });
    expect(
      project(scenario, state, { kind: "team", cityId: "red" }).wealth,
    ).toBe(15);
    expect(
      project(scenario, state, { kind: "projector" }).cities.red!.wealth,
    ).toBe(15);
  });

  it("RULE-043: starting values come from scenario.start", () => {
    const state = lobby();
    for (const city of Object.values(state.cities)) {
      expect(city.resources).toEqual({
        lumber: 4,
        clay: 4,
        copper: 4,
        food: 4,
      });
      expect(city.stats).toEqual({ population: 3, happiness: 5, pollution: 0 });
    }
    const custom = variant((raw) => {
      raw.start = {
        round: 3,
        resources: { lumber: 9 } as typeof raw.start.resources,
        stats: { population: 7, happiness: 2, pollution: 4 },
      };
    });
    const s = createInitialState(custom, SEED);
    expect(s.round).toBe(3);
    // A resource left out of start begins at 0.
    expect(s.cities.blue!.resources).toEqual({
      lumber: 9,
      clay: 0,
      copper: 0,
      food: 0,
    });
    expect(s.cities.blue!.stats).toEqual({
      population: 7,
      happiness: 2,
      pollution: 4,
    });
  });
});

describe("§7 auction", () => {
  it("RULE-053: sealed bids are seen only by the bidding city and the teacher until the lot resolves", () => {
    let state = playing();
    const lot = state.lots[0]!.id;
    state = all(
      state,
      act(as("red"), "placeBid", { lot, amount: 3 }),
      act(as("green"), "placeBid", { lot, amount: 2 }),
    );
    expect(project(scenario, state, { kind: "teacher" }).bids[lot]).toEqual({
      red: 3,
      green: 2,
    });
    expect(
      project(scenario, state, { kind: "team", cityId: "red" }).bids,
    ).toEqual({ [lot]: 3 });
    expect(
      project(scenario, state, { kind: "team", cityId: "green" }).bids,
    ).toEqual({ [lot]: 2 });
    expect(
      project(scenario, state, { kind: "team", cityId: "blue" }).bids,
    ).toEqual({});
    expect(
      project(scenario, state, { kind: "team", cityId: null }).bids,
    ).toEqual({});
    const projector = project(scenario, state, { kind: "projector" });
    expect(projector).not.toHaveProperty("bids");
    expect(JSON.stringify(projector)).not.toMatch(/"amount"/);
    expect(projector.lotResults).toEqual([]);

    // Once resolved, the result is public; the losing bid never is.
    const resolved = advance(state).state;
    const result = resolved.lotResults.find((r) => r.id === lot);
    expect(result).toMatchObject({ result: "won", city: "red", amount: 3 });
    const blue = project(scenario, resolved, { kind: "team", cityId: "blue" });
    expect(blue.lotResults).toContainEqual(result);
    expect(blue.bids).toEqual({});
    expect(
      JSON.stringify(project(scenario, resolved, { kind: "projector" })),
    ).not.toMatch(/"green":2\b/);
  });
});

describe("§8 build", () => {
  const built = (cell: Cell | null) => {
    let state = run(
      inPhase("build"),
      byTeacher("grantBuilding", {
        city: "red",
        buildingType: "farm",
        ...(cell ? { cell } : {}),
      }),
    ).state;
    return { state, id: state.buildings[0]!.id };
  };

  it("RULE-061: a city removes a building it owns, placed or stored, for good", () => {
    for (const cell of [RED_OPEN, null]) {
      let { state, id } = built(cell);
      if (cell)
        state = run(
          state,
          act(as("red"), "toggleBuilding", { building: id }),
        ).state;
      const r = run(state, act(as("red"), "removeBuilding", { building: id }));
      expect(r.events).toEqual([
        {
          type: "building.removed",
          payload: { team: "red", building: id, cell },
        },
      ]);
      expect(r.state.buildings.find((b) => b.id === id)).toBeUndefined();
      // Not back in storage, and the tile is free again.
      expect(r.state.buildings).toEqual([]);
      if (cell) {
        const again = run(
          r.state,
          byTeacher("grantBuilding", {
            city: "red",
            buildingType: "farm",
            cell,
          }),
        );
        expect(again.state.buildings).toHaveLength(1);
      }
    }
    const { state, id } = built(RED_OPEN);
    expect(
      errorCode(state, act(as("green"), "removeBuilding", { building: id })),
    ).toBe("NOT_YOUR_BUILDING");
    expect(
      errorCode(state, act(as("red"), "removeBuilding", { building: "b999" })),
    ).toBe("UNKNOWN_BUILDING");
  });

  it("RULE-062: a city toggles a placed building between running and stopped", () => {
    let { state, id } = built(RED_OPEN);
    expect(state.buildings[0]!.running).toBe(false);
    const on = run(state, act(as("red"), "toggleBuilding", { building: id }));
    expect(on.events).toEqual([
      {
        type: "building.toggled",
        payload: {
          team: "red",
          building: id,
          before: false,
          after: true,
          applied: true,
        },
      },
    ]);
    expect(on.state.buildings[0]!.running).toBe(true);
    const off = run(
      on.state,
      act(as("red"), "toggleBuilding", { building: id }),
    );
    expect(off.events[0]!.payload).toMatchObject({
      before: true,
      after: false,
    });
    expect(off.state.buildings[0]!.running).toBe(false);
    state = built(null).state;
    expect(
      errorCode(
        state,
        act(as("red"), "toggleBuilding", { building: state.buildings[0]!.id }),
      ),
    ).toBe("NOT_PLACED");
    expect(
      errorCode(on.state, act(as("green"), "toggleBuilding", { building: id })),
    ).toBe("NOT_YOUR_BUILDING");
  });
});

describe("§9 resolve", () => {
  // Red with no buildings: pollution falls by 1 (RULE-083) and food by
  // floor(2 / 2) = 1 before happiness is worked out on what is left.
  const happinessAfter = (
    lumber: number,
    food: number,
    happiness = 5,
  ): number => {
    const state = setCity(
      inPhase("build"),
      "red",
      { lumber, clay: 0, copper: 0, food },
      { population: 2, happiness, pollution: 3 },
    );
    const stats = ofType(advance(state).events, "round.city_stats").find(
      (e) => e.payload.team === "red",
    )!;
    return stats.payload.after.happiness;
  };

  it("RULE-081: happiness rises above h = 1, falls below h = 0.5, and holds in between", () => {
    // h = (food / population + wealth) / (pollution × population), with
    // pollution 2 and population 2 after upkeep: the denominator is 4.
    expect(happinessAfter(4, 3)).toBe(6); // (1 + 4) / 4 = 1.25
    expect(happinessAfter(3, 3)).toBe(5); // (1 + 3) / 4 = 1, not above
    expect(happinessAfter(2, 3)).toBe(5); // (1 + 2) / 4 = 0.75
    expect(happinessAfter(1, 3)).toBe(5); // (1 + 1) / 4 = 0.5, not below
    expect(happinessAfter(1, 1)).toBe(4); // (0 + 1) / 4 = 0.25
    expect(happinessAfter(1, 1, 0)).toBe(0); // never below 0
  });

  // Red with no buildings, so its pollution only decays (RULE-083).
  const statsAfter = (
    resources: Record<string, number>,
    stats: Partial<GameState["cities"][string]["stats"]>,
  ) => {
    const state = setCity(
      inPhase("build"),
      "red",
      { lumber: 0, clay: 0, copper: 0, food: 0, ...resources },
      stats,
    );
    const { payload } = ofType(advance(state).events, "round.city_stats").find(
      (e) => e.payload.team === "red",
    )!;
    return {
      happiness: payload.after.happiness,
      population: payload.after.population,
      p: payload.populationFactor,
    };
  };

  it("RULE-082: population grows above p = 1.5, shrinks below p = 1, holds in between, and never goes below 0", () => {
    // Population 2, pollution 3 (2 after decay), 3 food (2 after upkeep) and
    // 2 lumber: h = (2 / 2 + 2) / (2 × 2) = 0.75, so happiness holds and
    // p = happiness / 2.
    const hold = (happiness: number) =>
      statsAfter(
        { lumber: 2, food: 3 },
        { population: 2, pollution: 3, happiness },
      );
    expect(hold(4)).toEqual({ happiness: 4, population: 3, p: 2 });
    expect(hold(3)).toEqual({ happiness: 3, population: 2, p: 1.5 }); // not above
    expect(hold(2)).toEqual({ happiness: 2, population: 2, p: 1 }); // not below
    expect(hold(1)).toEqual({ happiness: 1, population: 1, p: 0.5 });

    // §9.2 applies RULE-081 before RULE-082, so p uses the new happiness:
    // with 20 lumber h > 1, happiness 3 → 4, and p = 4 / 2 = 2.
    expect(
      statsAfter(
        { lumber: 20, food: 3 },
        { population: 2, pollution: 3, happiness: 3 },
      ),
    ).toEqual({ happiness: 4, population: 3, p: 2 });

    // One person, nothing to eat or own: h = 0, happiness stays at 0 and
    // p = 0, so the last person leaves and population stops at 0.
    expect(
      statsAfter({}, { population: 1, pollution: 3, happiness: 0 }),
    ).toEqual({ happiness: 0, population: 0, p: 0 });
    // An empty city: happiness rises and one person moves in (§14 table).
    expect(
      statsAfter({}, { population: 0, pollution: 0, happiness: 0 }),
    ).toEqual({ happiness: 1, population: 1, p: null });
  });

  it("RULE-086: each city emits round.city_stats with before, after and the factors", () => {
    let state = run(
      inPhase("build"),
      byTeacher("grantBuilding", {
        city: "red",
        buildingType: "farm",
        cell: RED_OPEN,
      }),
    ).state;
    state = run(
      state,
      act(as("red"), "toggleBuilding", { building: state.buildings[0]!.id }),
    ).state;
    const { events, state: after } = advance(state);
    const stats = ofType(events, "round.city_stats");
    expect(stats.map((e) => e.payload.team)).toEqual(
      scenario.cities.map((c) => c.id),
    );

    // `before` is the city after production; `after` is what the city became.
    const produced = events
      .filter((e) => e.type === "production.building_ran")
      .reduce(applyEvent, state);
    for (const { payload } of stats) {
      const before = produced.cities[payload.team]!;
      expect(payload.before).toEqual({
        resources: before.resources,
        ...before.stats,
      });
      const now = after.cities[payload.team]!;
      expect(payload.after).toEqual({ resources: now.resources, ...now.stats });
      expect(payload).toHaveProperty("happinessFactor");
      expect(payload).toHaveProperty("populationFactor");
      expect(Array.isArray(payload.stopped)).toBe(true);
    }
    // Red ran a farm: (2 lumber, 1 clay) → 4 food before stats.
    expect(stats[0]!.payload.before.resources).toEqual({
      lumber: 2,
      clay: 3,
      copper: 4,
      food: 8,
    });
    // h = (7 / 3 + 9) / (0 × 3): zero denominator, recorded as null.
    expect(stats[0]!.payload.happinessFactor).toBeNull();
    expect(stats[0]!.payload.populationFactor).toBe(6 / 3);
  });

  it("RULE-087: factors are base minus penalties, never below the minimum, and recomputed every round", () => {
    const woods = scenario.features.find((f) => f.id === "west-woods")!;
    const lake = scenario.features.find((f) => f.id === "lake")!;
    const stocks = { lumber: 100, animals: 30 };
    expect(regrowthFactors(woods, stocks, 0)).toEqual({
      lumber: 1.1,
      animals: 1.2,
    });
    expect(regrowthFactors(woods, stocks, 19)).toEqual({
      lumber: 0.7,
      animals: 0.6,
    });
    expect(regrowthFactors(woods, stocks, 59)).toEqual({
      lumber: 0.6,
      animals: 0.5,
    });
    expect(regrowthFactors(lake, { fish: 50, pollution: 100 }, 0)).toEqual({
      fish: 0,
      pollution: 0.7,
    });

    // Round 1: red at pollution 20 (19 after its decay) beside west-woods.
    let state = setCity(inPhase("build"), "red", {}, { pollution: 20 });
    let r = advance(state);
    const factorsOf = (events: GameEvent[]) =>
      ofType(events, "round.feature_regrown").find(
        (e) => e.payload.feature === "west-woods",
      )!.payload.factors;
    expect(factorsOf(r.events)).toEqual({ lumber: 0.7, animals: 0.6 });

    // Round 2: the pollution is gone, so the factors are back to base.
    state = all(
      r.state,
      lifecycle("advancePhase"),
      lifecycle("advancePhase"),
      byTeacher("adjustCity", { city: "red", key: "pollution", value: 0 }),
    );
    r = advance(state);
    expect(factorsOf(r.events)).toEqual({ lumber: 1.1, animals: 1.2 });
  });

  it("RULE-088: regrowth computes factors, takes in city pollution, applies the factors, then spills back, in that order", () => {
    const beside = adjacentCities(scenario, "lake");
    expect(beside).toEqual(["green", "blue", "yellow"]);
    // All three at pollution 9, 8 after decay (RULE-083): P = 24.
    let state = inPhase("build");
    for (const city of beside)
      state = setCity(state, city, {}, { pollution: 9 });
    state = {
      ...state,
      features: {
        ...state.features,
        lake: { stocks: { fish: 50, pollution: 10 } },
      },
    };
    const { events, state: after } = advance(state);
    const lake = ofType(events, "round.feature_regrown").find(
      (e) => e.payload.feature === "lake",
    )!.payload;

    // 1. The fish factor uses the water pollution before the intake:
    //    1.2 − 0.03 × 10 = 0.9, not 1.2 − 0.03 × 14.
    expect(lake.factors).toEqual({ fish: 0.9, pollution: 0.7 });
    expect(lake.after.fish).toBe(45);
    // 2 then 3. The water takes in floor(24 / 6) = 4 before the factor:
    //    floor((10 + 4) × 0.7) = 9, not floor(10 × 0.7) + 4 = 11.
    expect(lake.after.pollution).toBe(9);
    // 4. The spill comes from the level after: 9 > 6 gives floor(9 / 6) = 1
    //    to each city, not floor(14 / 6) = 2.
    expect(lake.spill).toEqual({ green: 1, blue: 1, yellow: 1 });
    for (const city of beside) {
      expect(after.cities[city]!.stats.pollution).toBe(9);
    }
  });
});

describe("§10 gifts", () => {
  it("RULE-100: gifts work in every running phase and are rejected in the lobby, while paused and after the end", () => {
    for (const phase of ["auction", "build", "resolve"] as const) {
      expect(
        errorCode(inPhase(phase), gift("green", "clay", 1)),
      ).toBeUndefined();
    }
    expect(errorCode(lobby(), gift("green", "clay", 1))).toBe("WRONG_PHASE");
    for (const phase of ["auction", "build", "resolve"] as const) {
      const paused = run(inPhase(phase), lifecycle("pauseGame")).state;
      expect(errorCode(paused, gift("green", "clay", 1))).toBe("GAME_PAUSED");
    }
    const ended = run(playing(), lifecycle("endGame")).state;
    expect(errorCode(ended, gift("green", "clay", 1))).toBe("GAME_ENDED");
    // Gifts are the only player action that moves resources between cities.
    const moving = ActionIntentSchema.options
      .map((o) => o.shape.type.value)
      .filter((t) => /gift|trade|offer|accept|transfer/i.test(t));
    expect(moving).toEqual(["giftResource"]);
  });

  it("RULE-101: to is another scenario city, resource a city resource, amount a whole number from 1 to the sender's stock", () => {
    const state = playing(); // red holds 4 of each resource
    const nature = scenario.features.flatMap((f) => Object.keys(f.stocks));
    expect(nature).toContain("fish");
    for (const [action, code] of [
      [gift("red", "clay", 1), "INVALID_TARGET"],
      [gift("purple", "clay", 1), "UNKNOWN_CITY"],
      [gift("constructor", "clay", 1), "UNKNOWN_CITY"],
      [gift("lake", "clay", 1), "UNKNOWN_CITY"], // a feature, not a city
      [gift("green", "gold", 1), "UNKNOWN_RESOURCE"],
      [gift("green", "fish", 1), "UNKNOWN_RESOURCE"], // a nature resource
      [gift("green", "pollution", 1), "UNKNOWN_RESOURCE"], // a stat
      [gift("green", "clay", 0), "INVALID_AMOUNT"],
      [gift("green", "clay", -1), "INVALID_AMOUNT"],
      [gift("green", "clay", 1.5), "INVALID_AMOUNT"],
      [gift("green", "clay", Number.NaN), "INVALID_AMOUNT"],
      [gift("green", "clay", 5), "NOT_ENOUGH_RESOURCES"],
    ] as const) {
      expect(errorCode(state, action), JSON.stringify(action.payload)).toBe(
        code,
      );
    }
    // The whole stock is allowed, and leaves the sender with none.
    const all4 = run(state, gift("green", "clay", 4)).state;
    expect(all4.cities.red!.resources.clay).toBe(0);
    expect(all4.cities.green!.resources.clay).toBe(8);
    // Every other city may receive, and every city resource may be sent.
    for (const to of scenario.cities
      .map((c) => c.id)
      .filter((c) => c !== "red")) {
      for (const { id } of scenario.resources) {
        expect(
          errorCode(state, gift(to, id, 1)),
          `${to} ${id}`,
        ).toBeUndefined();
      }
    }
  });

  it("RULE-103: the recipient's own projection carries the gift, and nothing records whether it was read", () => {
    const { state } = run(playing(), gift("green", "copper", 3));
    const received = {
      round: 1,
      from: "red",
      to: "green",
      resource: "copper",
      amount: 3,
    };
    // The recipient's team view has what the UI needs to tell them.
    expect(
      project(scenario, state, { kind: "team", cityId: "green" }).gifts,
    ).toEqual([received]);
    // A third city is not told.
    expect(
      project(scenario, state, { kind: "team", cityId: "pink" }).gifts,
    ).toEqual([]);
    // Read or unread is client-only: the gift has no such field, and no
    // intent marks a gift as seen.
    expect(Object.keys(state.gifts[0]!).sort()).toEqual(
      Object.keys(received).sort(),
    );
    const intents = ActionIntentSchema.options.map((o) => o.shape.type.value);
    expect(
      intents.filter((t) => /^mark|seen|dismiss|notif|unread/i.test(t)),
    ).toEqual([]);
  });

  it("RULE-102: a gift applies at once, one-way, with no offer, approval or trade id", () => {
    const before = playing();
    const { state, events } = run(before, gift("green", "copper", 3));
    expect(events).toHaveLength(1);
    expect(events[0]!.type).toBe("trade.gift_sent");
    expect(Object.keys(events[0]!.payload).sort()).toEqual([
      "amount",
      "fromBefore",
      "fromTeam",
      "resource",
      "toBefore",
      "toTeam",
    ]);
    expect(state.cities.red!.resources.copper).toBe(1);
    expect(state.cities.green!.resources.copper).toBe(7);
    expect(state.gifts).toEqual([
      { round: 1, from: "red", to: "green", resource: "copper", amount: 3 },
    ]);
  });
});

describe("§12 action permissions", () => {
  it("RULE-111: the permissions table has a rule for exactly every intent type", () => {
    expectTypeOf<keyof typeof RULES>().toEqualTypeOf<ActionType>();
    const types = ActionIntentSchema.options.map((o) => o.shape.type.value);
    expect(Object.keys(RULES).sort()).toEqual([...types].sort());
    for (const type of types) {
      expect(Object.keys(RULES[type]).length, type).toBeGreaterThan(0);
    }
  });

  it("RULE-134: resetting cities restores every city's starting resources and stats and keeps its buildings", () => {
    let state = all(
      inPhase("build"),
      byTeacher("grantBuilding", {
        city: "red",
        buildingType: "farm",
        cell: RED_OPEN,
      }),
      byTeacher("adjustCity", { city: "red", key: "lumber", value: 50 }),
      byTeacher("adjustCity", { city: "blue", key: "happiness", value: 0 }),
    );
    state = run(state, gift("green", "food", 2, as("pink"))).state;
    const buildings = state.buildings;
    const { state: reset, events } = run(
      state,
      byTeacher("reset", { what: "cities" }),
    );
    expect(events.map((e) => e.type)).toEqual(["teacher.cities_reset"]);
    for (const city of Object.values(reset.cities)) {
      expect(city.resources).toEqual({
        lumber: 4,
        clay: 4,
        copper: 4,
        food: 4,
      });
      expect(city.stats).toEqual({ population: 3, happiness: 5, pollution: 0 });
    }
    expect(reset.buildings).toEqual(buildings);
    expect(reset.features).toEqual(state.features);
  });

  it("RULE-135: resetting features restores every feature's starting stocks", () => {
    const state = all(
      inPhase("build"),
      byTeacher("adjustFeature", { feature: "lake", stock: "fish", value: 1 }),
      byTeacher("adjustFeature", {
        feature: "lake",
        stock: "pollution",
        value: 40,
      }),
      byTeacher("adjustFeature", {
        feature: "east-woods",
        stock: "lumber",
        value: 0,
      }),
      byTeacher("adjustCity", { city: "red", key: "clay", value: 9 }),
    );
    const { state: reset } = run(
      state,
      byTeacher("reset", { what: "features" }),
    );
    expect(reset.features).toEqual(
      Object.fromEntries(
        scenario.features.map((f) => [f.id, { stocks: f.stocks }]),
      ),
    );
    // Cities are untouched.
    expect(reset.cities).toEqual(state.cities);
  });
});

describe("§13 scenario rule parameters", () => {
  const start = (s: Scenario) =>
    reduce(s, createInitialState(s, SEED), lifecycle("startGame"));

  it("RULE-120: the engine reads auction.lots, minBid and tieCost from the scenario", () => {
    for (const n of [1, 6]) {
      const s = variant((raw) => {
        raw.auction.lots = { min: n, max: n };
      });
      const r = start(s);
      if (!r.ok) throw new Error(r.error.code);
      expect(r.state.lots).toHaveLength(n);
    }

    const strict = variant((raw) => {
      raw.auction.minBid = 3;
    });
    const r = start(strict);
    if (!r.ok) throw new Error(r.error.code);
    const lot = r.state.lots[0]!.id;
    expect(
      reduce(strict, r.state, act(as("red"), "placeBid", { lot, amount: 2 })),
    ).toMatchObject({ ok: false, error: { code: "INVALID_AMOUNT" } });
    expect(
      reduce(strict, r.state, act(as("red"), "placeBid", { lot, amount: 3 }))
        .ok,
    ).toBe(true);

    for (const tieCost of [0, 2]) {
      const s = variant((raw) => {
        raw.auction.tieCost = tieCost;
      });
      const opened = start(s);
      if (!opened.ok) throw new Error(opened.error.code);
      const { id, resource } = opened.state.lots[0]!;
      let state = opened.state;
      for (const city of ["red", "green"]) {
        const b = reduce(
          s,
          state,
          act(as(city), "placeBid", { lot: id, amount: 3 }),
        );
        if (!b.ok) throw new Error(b.error.code);
        state = b.state;
      }
      const resolved = reduce(s, state, lifecycle("advancePhase"));
      if (!resolved.ok) throw new Error(resolved.error.code);
      expect(resolved.state.cities.red!.resources[resource]).toBe(4 - tieCost);
      expect(resolved.state.cities.green!.resources[resource]).toBe(
        4 - tieCost,
      );
    }
  });

  it("RULE-120: the engine reads the city stats parameters from the scenario", () => {
    const afterRound = (s: Scenario) => {
      let state = createInitialState(s, SEED);
      for (const a of [
        lifecycle("startGame"),
        lifecycle("advancePhase"),
        lifecycle("advancePhase"),
      ]) {
        const r = reduce(s, state, a);
        if (!r.ok) throw new Error(r.error.code);
        state = r.state;
      }
      return state.cities.red!;
    };
    const base = (raw: typeof lc2) => {
      raw.start.stats = { population: 6, happiness: 5, pollution: 5 };
      raw.start.resources.food = 10;
    };
    const lc2Like = afterRound(variant(base));
    expect(lc2Like.resources.food).toBe(10 - 3);
    expect(lc2Like.stats.pollution).toBe(4);

    const tuned = afterRound(
      variant((raw) => {
        base(raw);
        raw.stats.peoplePerFood = 3;
        raw.stats.pollutionDecay = 2;
      }),
    );
    expect(tuned.resources.food).toBe(10 - 2);
    expect(tuned.stats.pollution).toBe(3);
  });

  it("RULE-121: a game's state shares nothing with the scenario object, so later scenario edits leave it alone", () => {
    const s = variant(() => {});
    const state = createInitialState(s, SEED);
    const snapshot = structuredClone(state);
    s.start.resources.lumber = 99;
    s.start.stats.population = 99;
    s.features[0]!.stocks.lumber = 1;
    expect(state).toEqual(snapshot);
  });
});
