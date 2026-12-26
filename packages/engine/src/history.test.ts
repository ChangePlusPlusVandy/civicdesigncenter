import { describe, expect, it } from "vitest";
import { project } from "./project.ts";
import { replay } from "./replay.ts";
import {
  advance,
  all,
  byTeacher,
  by,
  cellOf,
  errorCode,
  inPhase,
  lifecycle,
  lobby,
  run,
  scenario,
  SEED,
  set,
  withBuilding,
} from "./test-helpers.ts";
import type { Action, GameEvent, GameState } from "./types.ts";

const show = (shown: boolean): Action =>
  byTeacher({ type: "showDebrief", payload: { shown } });

// Round 1 resolved with red's lumber camp beside the west woods and green's
// fishing camp beside the lake, both running.
function afterRound(): { state: GameState; events: GameEvent[] } {
  let state = inPhase("build");
  state = withBuilding(state, "red", "lumber-camp", cellOf("red", "woods"));
  state = withBuilding(
    state,
    "green",
    "fishing-camp",
    cellOf("green", "water"),
    true,
    "b51",
  );
  state = set(state, "red", { clay: 5 });
  state = set(state, "green", { copper: 5 });
  return advance(state);
}

describe("RULE-079: the record of each round", () => {
  it("keeps what the round left in nature and in each city", () => {
    const { state } = afterRound();
    expect(state.history).toHaveLength(1);
    const [record] = state.history;
    expect(record!.round).toBe(1);
    expect(record!.features.lake).toEqual(state.features.lake!.stocks);
    expect(record!.cities.red).toMatchObject({
      stats: state.cities.red!.stats,
      resources: state.cities.red!.resources,
      placed: 1,
      ran: 1,
      skipped: 0,
    });
    expect(record!.cities.blue).toMatchObject({ placed: 0, ran: 0 });
  });

  it("records what each kind of building took from nature", () => {
    const { state } = afterRound();
    expect(state.history[0]!.uses).toEqual(
      expect.arrayContaining([
        {
          city: "red",
          buildingType: "lumber-camp",
          feature: "west-woods",
          count: 1,
          change: { lumber: -3 },
        },
        {
          city: "green",
          buildingType: "fishing-camp",
          feature: "lake",
          count: 1,
          change: { fish: -2 },
        },
      ]),
    );
  });

  it("is rebuilt by replay (RULE-004)", () => {
    let state = lobby();
    const events: GameEvent[] = [];
    const step = (action: Action) => {
      const result = run(state, action);
      state = result.state;
      events.push(...result.events);
    };
    step(lifecycle("startGame"));
    for (let i = 0; i < 6; i++) step(lifecycle("advancePhase"));
    step(lifecycle("endGame"));
    step(show(true));
    expect(state.history.map((r) => r.round)).toEqual([1, 2]);
    expect(replay(scenario, SEED, events)).toEqual(state);
  });
});

describe("RULE-137: showDebrief", () => {
  const ended = () => run(afterRound().state, lifecycle("endGame")).state;

  it("is the one action an ended game accepts", () => {
    const { state, events } = run(ended(), show(true));
    expect(state.debrief).toBe(true);
    expect(events).toEqual([
      {
        type: "teacher.debrief_shown",
        payload: { before: false, after: true },
      },
    ]);
    expect(run(state, show(false)).state.debrief).toBe(false);
  });

  it("waits for the game to end and is the teacher's", () => {
    expect(errorCode(inPhase("build"), show(true))).toBe("WRONG_PHASE");
    expect(
      errorCode(
        ended(),
        by("red", { type: "showDebrief", payload: { shown: true } }),
      ),
    ).toBe("FORBIDDEN");
  });
});

describe("REQ-070: the debrief in each projection", () => {
  it("is null for the projector and the teams until the game ends", () => {
    const { state } = afterRound();
    expect(project(scenario, state, { kind: "projector" }).debrief).toBeNull();
    expect(
      project(scenario, state, { kind: "team", cityId: "red" }).recap,
    ).toBeNull();
  });

  it("gives the projector each round without any city's own production", () => {
    const state = all(
      run(afterRound().state, lifecycle("endGame")).state,
      show(true),
    );
    const { debrief } = project(scenario, state, { kind: "projector" });
    expect(debrief?.shown).toBe(true);
    const [round] = debrief!.rounds;
    expect(round!.buildings).toBe(2);
    expect(Object.keys(round!.cities.red!)).toEqual(["stats", "wealth"]);
    for (const use of round!.uses) expect(use).not.toHaveProperty("city");
    expect(JSON.stringify(debrief)).not.toContain('"resources"');
  });

  it("gives a team only its own city and the features in its view", () => {
    const state = run(afterRound().state, lifecycle("endGame")).state;
    const view = project(scenario, state, { kind: "team", cityId: "red" });
    const [round] = view.recap!;
    expect(round!.city.ran).toBe(1);
    expect(round!.uses.map((u) => u.buildingType)).toEqual(["lumber-camp"]);
    expect(Object.keys(round!.features).sort()).toEqual(
      Object.keys(view.features).sort(),
    );
  });
});
