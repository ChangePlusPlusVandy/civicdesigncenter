// The story of the valley (story.ts): a capped, deterministic history of the
// whole game, its moments, the debrief's questions, and who may see it.

import { describe, expect, it } from "vitest";
import { catalogProblem } from "./catalog.ts";
import { mapOf, placementProblem } from "./economy.ts";
import type { CityId } from "./map.ts";
import { withDefaults } from "./migrate.ts";
import { project } from "./projection.ts";
import { createGame, reduce } from "./rules.ts";
import { addStory, debriefPrompts, STORY, STORY_CAPS } from "./story.ts";
import type { Actor, CityState, IdleState, Intent } from "./types.ts";

const teacher: Actor = { kind: "teacher" };
const system: Actor = { kind: "system" };
const player = (cityId: CityId): Actor => ({ kind: "player", cityId });

function apply(state: IdleState, actor: Actor, intent: Intent): IdleState {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  for (const event of result.events)
    expect(catalogProblem(event, "accepted")).toBeNull();
  return result.state;
}

function ticks(state: IdleState, n: number): IdleState {
  let next = state;
  for (let i = 0; i < n; i++) next = apply(next, system, { type: "tick" });
  return next;
}

function running(cities = 5): IdleState {
  return apply(createGame(cities), teacher, { type: "start" });
}

function withCity(
  state: IdleState,
  id: CityId,
  change: Partial<CityState>,
): IdleState {
  const city = state.cities[id] as CityState;
  return {
    ...state,
    cities: { ...state.cities, [id]: { ...city, ...change } },
  };
}

const rich = {
  coins: 2000,
  goods: { food: 120, wood: 120, clay: 120, copper: 20 },
};

// Builds `count` fishing docks for every riverside city that has room.
function docks(state: IdleState, count: number): IdleState {
  let next = state;
  const map = mapOf(state);
  for (const id of map.citiesBordering("river")) {
    next = withCity(next, id, { ...rich, land: 2 });
    for (let i = 0; i < count; i++) {
      const city = next.cities[id] as CityState;
      const tile = map
        .plotTiles(map.cityInfo(id))
        .find(
          ({ x, y }) =>
            placementProblem(map, city, "fishing-dock", x, y) === null,
        );
      if (!tile) break;
      next = apply(next, player(id), {
        type: "build",
        payload: { kind: "fishing-dock", x: tile.x, y: tile.y },
      });
    }
  }
  return next;
}

describe("the story's samples", () => {
  it("starts with the valley as the game is created", () => {
    const state = createGame(3);
    expect(state.story.points).toHaveLength(1);
    const start = state.story.points[0];
    expect(start).toMatchObject({
      tick: 0,
      season: 1,
      fish: 150,
      trees: 500,
      animals: 100,
      riverPollution: 0,
    });
    expect(Object.keys(start?.cities ?? {})).toEqual(["red", "green", "pink"]);
  });

  it(`samples every ${STORY.every} days`, () => {
    const state = ticks(running(), 35);
    expect(state.story.points.map((p) => p.tick)).toEqual([0, 10, 20, 30]);
  });

  it(`keeps at most ${STORY.points} samples over a long game, from its start`, () => {
    const state = ticks(running(2), 3000);
    const { points, every } = state.story;
    expect(points.length).toBeLessThanOrEqual(STORY.points);
    expect(points.length).toBeGreaterThan(STORY.points / 2);
    expect(points[0]?.tick).toBe(0);
    expect(every).toBe(STORY.every * 4);
    // Evenly spread over the whole game.
    const gaps = new Set(
      points.slice(1).map((p, i) => p.tick - points[i]!.tick),
    );
    expect([...gaps]).toEqual([every]);
    expect(points.at(-1)?.tick).toBeGreaterThan(2900);
  });

  it("replays exactly", () => {
    const play = () => ticks(docks(running(), 2), 200);
    expect(play().story).toEqual(play().story);
  });

  it("takes a last sample when the game ends, and starts the debrief", () => {
    const ended = apply(ticks(running(), 23), teacher, { type: "end" });
    expect(ended.story.points.at(-1)?.tick).toBe(23);
    expect(ended.debrief).toEqual({ showing: true, plays: 1 });
  });
});

describe("the story's moments", () => {
  it("marks a collapse with how many buildings were taking from it", () => {
    let state = docks(running(), 3);
    const working = state.cityIds
      .flatMap((id) => state.cities[id]?.buildings ?? [])
      .filter((b) => b.kind === "fishing-dock").length;
    expect(working).toBeGreaterThan(2);
    state = {
      ...state,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, stocks: { fish: 12 } },
      },
    };
    state = ticks(state, 3);
    const collapse = state.story.moments.find((m) => m.kind === "collapse");
    expect(collapse).toMatchObject({
      kind: "collapse",
      commons: "river",
      season: 1,
      takers: working,
    });
  });

  it("marks meetings, events and finished projects", () => {
    let state = running();
    state = apply(state, teacher, {
      type: "triggerEvent",
      payload: { kind: "drought" },
    });
    state = apply(state, teacher, {
      type: "startMeeting",
      payload: { policyIds: ["river-protection", "free-trade"] },
    });
    state = apply(state, player("green"), {
      type: "vote",
      payload: { policyId: "river-protection", yes: true },
    });
    state = apply(state, player("red"), {
      type: "vote",
      payload: { policyId: "free-trade", yes: false },
    });
    state = apply(state, teacher, { type: "closeMeeting" });
    state = apply(state, teacher, { type: "resume" });
    state = withCity(state, "green", { ...rich, population: 12 });
    state = apply(state, player("green"), {
      type: "contribute",
      payload: {
        projectId: "library",
        give: { coins: 200, wood: 30, clay: 20 },
      },
    });
    expect(state.story.moments).toEqual([
      { tick: 0, season: 1, kind: "event", event: "drought" },
      {
        tick: 0,
        season: 1,
        kind: "meeting",
        passed: ["river-protection"],
        failed: ["free-trade"],
        tally: {
          "river-protection": { yes: 1, no: 0 },
          "free-trade": { yes: 0, no: 1 },
        },
      },
      {
        tick: 0,
        season: 2,
        kind: "project",
        projectId: "library",
        owner: "green",
      },
    ]);
  });

  it(`keeps at most ${STORY.moments}, dropping repeat collapses first`, () => {
    let state = running();
    state = apply(state, teacher, {
      type: "startMeeting",
      payload: { policyIds: ["clean-air"] },
    });
    state = apply(state, teacher, { type: "closeMeeting" });
    state = apply(state, teacher, { type: "resume" });
    // The river empties and comes back again and again.
    const flap = (s: IdleState, kind: "collapse" | "recovery") =>
      addStory(s, s, [
        {
          type: kind === "collapse" ? "commons.collapsed" : "commons.recovered",
          payload: { commons: "river" },
        },
      ]);
    for (let i = 0; i < STORY.moments; i++)
      state = flap(flap(state, "collapse"), "recovery");
    const { moments } = state.story;
    expect(moments).toHaveLength(STORY.moments);
    expect(moments[0]?.kind).toBe("meeting");
    expect(moments[1]?.kind).toBe("collapse");
    expect(moments.at(-1)?.kind).toBe("recovery");
    for (let i = 0; i < STORY.moments + 5; i++)
      state = apply(state, teacher, {
        type: "triggerEvent",
        payload: { kind: "flood" },
      });
    expect(state.story.moments).toHaveLength(STORY.moments);
    expect(state.story.moments.at(-1)?.kind).toBe("event");
  });
});

describe("showing the debrief", () => {
  it("only the teacher, only once the game is over", () => {
    const state = running();
    const show: Intent = { type: "showDebrief", payload: { show: true } };
    const refused = reduce(state, teacher, show);
    expect(refused.ok ? null : refused.error.code).toBe("WRONG_PHASE");
    const ended = apply(state, teacher, { type: "end" });
    const byPlayer = reduce(ended, player("green"), show);
    expect(byPlayer.ok ? null : byPlayer.error.code).toBe("NOT_ALLOWED");
    const bad = reduce(ended, teacher, {
      type: "showDebrief",
      payload: { show: "yes" },
    } as never);
    expect(bad.ok ? null : bad.error.code).toBe("BAD_REQUEST");
  });

  it("hides it, and plays it again from the start", () => {
    const ended = apply(running(), teacher, { type: "end" });
    const hidden = reduce(ended, teacher, {
      type: "showDebrief",
      payload: { show: false },
    });
    expect(hidden.ok && hidden.state.debrief).toEqual({
      showing: false,
      plays: 1,
    });
    expect(hidden.ok && hidden.events).toEqual([
      {
        type: "teacher.debrief_shown",
        payload: { before: true, after: false },
      },
    ]);
    const again = apply(
      apply(ended, teacher, { type: "showDebrief", payload: { show: false } }),
      teacher,
      { type: "showDebrief", payload: { show: true } },
    );
    expect(again.debrief).toEqual({ showing: true, plays: 2 });
  });
});

describe("saved games", () => {
  it("start their story when loaded", () => {
    const old = ticks(running(), 40) as Partial<IdleState>;
    delete old.story;
    delete old.debrief;
    const loaded = withDefaults(old as IdleState);
    expect(loaded.story.points.map((p) => p.tick)).toEqual([40]);
    expect(loaded.story.moments).toEqual([]);
    expect(loaded.debrief).toEqual({ showing: false, plays: 0 });
    // And carry on from there.
    expect(ticks(loaded, 10).story.points.map((p) => p.tick)).toEqual([40, 50]);
  });
});

describe("who sees the story", () => {
  it("nobody while the game runs; everyone the same public story once it ends", () => {
    const state = ticks(docks(running(), 1), 30);
    expect(project(state, { kind: "projector" }, 1, []).story).toBeNull();
    const ended = apply(state, teacher, { type: "end" });
    const projector = project(ended, { kind: "projector" }, 1, []).story;
    const student = project(
      ended,
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      [{ playerId: "p1", name: "Ana", cityId: "green" }],
    ).story;
    expect(projector).not.toBeNull();
    expect(student).toEqual(projector);
    expect(projector?.caps).toEqual(STORY_CAPS);
    expect(projector?.prompts.length).toBeGreaterThanOrEqual(3);
    // Public numbers only: no coins, goods or names.
    const text = JSON.stringify(projector);
    for (const secret of ['"coins"', '"goods"', '"food"', "Ana"])
      expect(text).not.toContain(secret);
  });
});

describe("questions for the class", () => {
  it("asks about a collapse, a failed vote and riding free", () => {
    let state = running(3);
    state = apply(state, teacher, {
      type: "startMeeting",
      payload: { policyIds: ["river-protection"] },
    });
    for (const id of ["red", "green"] as const)
      state = apply(state, player(id), {
        type: "vote",
        payload: { policyId: "river-protection", yes: false },
      });
    state = apply(state, player("pink"), {
      type: "vote",
      payload: { policyId: "river-protection", yes: true },
    });
    state = apply(state, teacher, { type: "closeMeeting" });
    state = apply(state, teacher, { type: "resume" });
    state = docks(state, 2);
    state = {
      ...state,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, stocks: { fish: 12 } },
      },
    };
    state = ticks(state, 2);
    // Green pays for the whole Water Treatment Plant (a 3-city game pays
    // 3/5 of its price).
    state = withCity(state, "green", {
      population: 12,
      coins: 2000,
      goods: { food: 0, wood: 150, clay: 150, copper: 0 },
    });
    state = apply(state, player("green"), {
      type: "contribute",
      payload: {
        projectId: "water-treatment",
        give: { coins: 480, wood: 24, clay: 60 },
      },
    });
    const prompts = debriefPrompts(apply(state, teacher, { type: "end" }));
    const takers = state.story.moments.find((m) => m.kind === "collapse");
    expect(takers?.kind === "collapse" && takers.takers).toBeGreaterThan(0);
    expect(prompts[0]).toMatch(
      /^The river collapsed in season 2 with \d+ fishing docks? working it\. What rule could have prevented it\?$/,
    );
    expect(prompts[1]).toBe(
      "River Protection was voted down 1–2 in season 1. Would you vote differently now? Why?",
    );
    expect(prompts[2]).toBe(
      "1 of 3 cities paid for the Water Treatment Plant, but every city got its help. Is that fair? What would you do next time?",
    );
    expect(prompts).toHaveLength(4);
  });

  it("still asks good questions when nothing much happened", () => {
    const prompts = debriefPrompts(
      apply(ticks(running(), 20), teacher, { type: "end" }),
    );
    expect(prompts).toEqual([
      "The river and the woods stayed healthy all game. What did the class do that kept them that way?",
      "The class never passed a rule at a Town Meeting. Which rule would you ask for, and why?",
      "No city paid into a class project. What would make pooling coins worth it?",
      "Region health went from 80 to 94. Which choice made the biggest difference?",
    ]);
  });

  it("names the map's own river", () => {
    let state = apply(createGame(5, "nashville"), teacher, { type: "start" });
    state = {
      ...state,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, stocks: { fish: 60 } },
      },
    };
    state = apply(ticks(state, 10), teacher, { type: "end" });
    expect(debriefPrompts(state)[0]).toMatch(
      /^Fish in the Cumberland River fell to \d+% of what it can hold in season 1\./,
    );
  });
});
