import { describe, expect, it } from "vitest";
import {
  createGame,
  mapOf,
  placementProblem,
  project,
  reduce,
  type Actor,
  type CityId,
  type CityState,
  type IdleState,
  type Intent,
  type Projection,
  type StoryView,
} from "@cs/idle";
import {
  cityRecap,
  commonsCaption,
  markerRows,
  payments,
  seasonSpans,
  spreadLabels,
  storyMarkers,
  storySeries,
  storySubtitle,
  thenAndNow,
  woodsToShow,
} from "./story";

const teacher: Actor = { kind: "teacher" };
const system: Actor = { kind: "system" };
const player = (cityId: CityId): Actor => ({ kind: "player", cityId });

function apply(state: IdleState, actor: Actor, intent: Intent): IdleState {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  return result.state;
}

function ticks(state: IdleState, n: number): IdleState {
  let next = state;
  for (let i = 0; i < n; i++) next = apply(next, system, { type: "tick" });
  return next;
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

// A short game with a vote, docks that empty the river, a library and a
// shared project paid by one city, then the end.
function playedGame(): IdleState {
  let state = apply(createGame(3), teacher, { type: "start" });
  state = ticks(state, 20);
  state = apply(state, teacher, {
    type: "startMeeting",
    payload: { policyIds: ["forest-reserve"] },
  });
  state = apply(state, player("red"), {
    type: "vote",
    payload: { policyId: "forest-reserve", yes: true },
  });
  state = apply(state, teacher, { type: "closeMeeting" });
  state = apply(state, teacher, { type: "resume" });
  const map = mapOf(state);
  for (const id of map.citiesBordering("river")) {
    if (!state.cities[id]) continue;
    state = withCity(state, id, {
      coins: 2000,
      goods: { food: 100, wood: 140, clay: 140, copper: 0 },
      land: 2,
      population: 12,
    });
    for (let i = 0; i < 3; i++) {
      const city = state.cities[id] as CityState;
      const tile = map
        .plotTiles(map.cityInfo(id))
        .find(
          ({ x, y }) =>
            placementProblem(map, city, "fishing-dock", x, y) === null,
        );
      if (tile)
        state = apply(state, player(id), {
          type: "build",
          payload: { kind: "fishing-dock", x: tile.x, y: tile.y },
        });
    }
  }
  state = {
    ...state,
    commons: {
      ...state.commons,
      river: { ...state.commons.river, stocks: { fish: 12 } },
    },
  };
  state = ticks(state, 12);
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
  return apply(state, teacher, { type: "end" });
}

const ended = playedGame();
const game: Projection = project(ended, { kind: "projector" }, 1, []);
const story = game.story as StoryView;

describe("the chart", () => {
  it("draws three lines as shares of 0 to 100", () => {
    const series = storySeries(story);
    expect(series.map((s) => s.key)).toEqual(["fish", "woods", "health"]);
    for (const s of series) {
      expect(s.values).toHaveLength(story.points.length);
      for (const v of s.values) {
        expect(v.value).toBeGreaterThanOrEqual(0);
        expect(v.value).toBeLessThanOrEqual(100);
      }
    }
    // 150 of 200 fish at the start.
    expect(series[0]?.values[0]?.value).toBe(75);
  });

  it("marks the moments that mattered, in time order", () => {
    const labels = storyMarkers(game.mapId, story).map((m) => m.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        "Forest Reserve passed",
        "The River collapsed",
        "Water Treatment Plant built",
      ]),
    );
    const ticksOf = storyMarkers(game.mapId, story).map((m) => m.tick);
    expect(ticksOf).toEqual([...ticksOf].sort((a, b) => a - b));
    expect(storyMarkers(game.mapId, story).map((m) => m.rank)).toContain(0);
    expect(storyMarkers(game.mapId, story, 1).map((m) => m.label)).toEqual([
      "The River collapsed",
    ]);
  });

  it("bands the seasons at each Town Meeting", () => {
    expect(seasonSpans(story)).toEqual([
      { season: 1, from: 0, to: 20 },
      { season: 2, from: 20, to: story.points.at(-1)?.tick },
    ]);
  });

  it("puts marker labels in rows so none overlap, dropping what can't fit", () => {
    expect(
      markerRows(
        [
          { x: 0, width: 100 },
          { x: 50, width: 100 },
          { x: 200, width: 50 },
          { x: 60, width: 10 },
          { x: 120, width: 40 },
        ],
        2,
      ),
    ).toEqual([0, 1, 0, -1, 0]);
  });

  it("spreads end labels apart, inside the chart", () => {
    expect(spreadLabels([50, 52, 200], 20, 0, 300)).toEqual([50, 70, 200]);
    expect(spreadLabels([295, 298], 20, 0, 300)).toEqual([280, 300]);
  });
});

describe("the summary", () => {
  it("compares the start with the end", () => {
    const rows = thenAndNow(story);
    expect(rows.map((r) => r.label)).toEqual([
      "Region health",
      "Fish in the river",
      "Trees in the woods",
      "River pollution",
      "People in the valley",
    ]);
    expect(rows[1]).toMatchObject({ before: 150, upIsGood: true });
    expect(rows[1]?.after).toBeLessThan(30);
  });

  it("tells what happened to the river", () => {
    const caption = commonsCaption(game.mapId, story, "river");
    expect(caption.name).toBe("The River");
    expect(caption.lines[0]).toMatch(/^Fish: 150 → \d+$/);
    expect(
      caption.lines.some((l) =>
        /^Collapsed in season 2, with \d+ fishing docks? working it$/.test(l),
      ),
    ).toBe(true);
    expect(woodsToShow(story)).toBe("westWoods");
  });

  it("shows who paid into each shared project, and who didn't", () => {
    const [plant] = payments(game.projects, game.cities);
    expect(plant?.name).toBe("Water Treatment Plant");
    expect(plant?.done).toBe(true);
    expect(plant?.shares.map((s) => [s.city.id, s.share])).toEqual([
      ["green", 1],
    ]);
    expect(plant?.none.map((c) => c.id)).toEqual(["red", "pink"]);
  });

  it("says how long the class played, and where", () => {
    expect(storySubtitle(game, story)).toBe(
      `2 seasons together · ${story.points.at(-1)?.tick} days in The Valley`,
    );
  });
});

describe("a student's recap", () => {
  it("ties the city's choices to the class's story", () => {
    const docksOwner = story.moments.find((m) => m.kind === "collapse");
    const owner =
      docksOwner?.kind === "collapse"
        ? (Object.keys(docksOwner.byCity)[0] as CityId)
        : "red";
    const view = project(
      ended,
      { kind: "player", cityId: owner, playerId: "p1", name: "Ana" },
      1,
      [{ playerId: "p1", name: "Ana", cityId: owner }],
    );
    const recap = cityRecap(view, owner);
    expect(recap?.link).toMatch(
      /^When the river collapsed in season 2, (\d+) of the \1 fishing docks working it were yours\.$/,
    );
    expect(recap?.choices.map((c) => c.label)).toEqual([
      "Research",
      "Policies at the end",
      "Projects you paid into",
      "Buildings",
    ]);
    expect(recap?.choices[3]?.text).toMatch(/\d+ fishing docks/);
  });

  it("names the share a city paid into a shared project", () => {
    const view = project(
      ended,
      { kind: "player", cityId: "green", playerId: "p1", name: "Ana" },
      1,
      [],
    );
    const recap = cityRecap(view, "green");
    expect(recap?.choices[2]?.text).toBe(
      "Water Treatment Plant (100% of it, built)",
    );
    expect(recap?.valley).toMatch(
      /^Region health went from \d+ to \d+ over 2 seasons\.$/,
    );
  });

  it("has nothing before the game ends", () => {
    const running = project(
      apply(createGame(3), teacher, { type: "start" }),
      { kind: "projector" },
      1,
      [],
    );
    expect(cityRecap(running, "red")).toBeNull();
  });
});
