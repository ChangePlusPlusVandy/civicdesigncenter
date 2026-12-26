// The Town Crier (news.ts): stories match the state they describe, name the
// real cause, are the same every replay, stay within the feed's limits, and
// never carry names or private holdings.

import { describe, expect, it } from "vitest";
import { COMMONS, type BuildableKind } from "./content.ts";
import { buildingRates, mapOf, placementProblem, regrowth } from "./economy.ts";
import { LAND_FIELDS } from "./land.ts";
import { CITY_POLICY_IDS } from "./policies.ts";
import { PROJECTS } from "./projects.ts";
import { RESEARCH_IDS } from "./research.ts";
import type { CityId } from "./map.ts";
import { NEWS, addNews, writeNews, type NewsItem } from "./news.ts";
import { project, type RosterEntry } from "./projection.ts";
import { createGame, reduce } from "./rules.ts";
import type {
  Actor,
  CityState,
  GameEvent,
  IdleState,
  Intent,
} from "./types.ts";

const teacher: Actor = { kind: "teacher" };
const system: Actor = { kind: "system" };
const player = (cityId: CityId): Actor => ({ kind: "player", cityId });

function step(
  state: IdleState,
  actor: Actor,
  intent: Intent,
): { state: IdleState; events: GameEvent[]; fresh: NewsItem[] } {
  const result = reduce(state, actor, intent);
  if (!result.ok) throw new Error(`${intent.type}: ${result.error.message}`);
  const before = state.news?.length ?? 0;
  const after = result.state.news ?? [];
  // The feed is capped, so count what's new by id.
  const old = new Set((state.news ?? []).map((n) => n.id));
  const fresh = after.filter((n) => !old.has(n.id));
  expect(fresh.length).toBeLessThanOrEqual(NEWS.perUpdate);
  expect(after.length).toBeLessThanOrEqual(Math.max(before, NEWS.keep));
  return { state: result.state, events: result.events, fresh };
}

function running(mapId: "classic" | "nashville" = "nashville"): IdleState {
  return step(createGame(5, mapId), teacher, { type: "start" }).state;
}

function city(state: IdleState, id: CityId): CityState {
  return state.cities[id] as CityState;
}

function withCity(state: IdleState, next: CityState): IdleState {
  return { ...state, cities: { ...state.cities, [next.id]: next } };
}

// Plenty of everything, so a test can build what it needs.
function rich(state: IdleState, id: CityId): IdleState {
  return withCity(state, {
    ...city(state, id),
    coins: 999,
    goods: { food: 100, wood: 100, clay: 100, copper: 100 },
    population: 20,
    // Every field of land open (land.ts).
    land: LAND_FIELDS.length,
  });
}

function build(state: IdleState, id: CityId, kind: BuildableKind): IdleState {
  const map = mapOf(state);
  const tile = map
    .plotTiles(map.cityInfo(id))
    .find(
      ({ x, y }) => placementProblem(map, city(state, id), kind, x, y) === null,
    );
  if (!tile) throw new Error(`No spot for ${kind} in ${id}`);
  return step(state, player(id), {
    type: "build",
    payload: { kind, x: tile.x, y: tile.y },
  }).state;
}

function tick(state: IdleState) {
  return step(state, system, { type: "tick" });
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const text = (item: NewsItem) =>
  [item.headline, item.why, item.quote ?? ""].join(" ");

describe("the Town Crier", () => {
  it("opens the game by naming the nature every town shares", () => {
    const state = running("nashville");
    expect(state.news).toHaveLength(1);
    const [welcome] = state.news ?? [];
    expect(welcome?.topic).toBe("game");
    expect(welcome?.why).toContain("the Cumberland River");
    expect(welcome?.why).toContain("Percy Warner Woods");
  });

  it("reports fish running low with the real number of docks and catch", () => {
    let state = running("nashville");
    const banks = mapOf(state).citiesBordering("river");
    for (const id of banks) {
      state = rich(state, id);
      state = build(state, id, "fishing-dock");
      const dock = city(state, id).buildings.at(-1)?.id ?? "";
      for (let i = 0; i < 2; i++)
        state = step(state, player(id), {
          type: "upgrade",
          payload: { buildingId: dock },
        }).state;
    }
    // Exactly half full, so this tick's catch takes it under.
    const cap = COMMONS.river.stocks.fish?.cap ?? 200;
    state = {
      ...state,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, stocks: { fish: cap * 0.5 } },
      },
    };
    const { state: after, fresh } = tick(state);
    const story = fresh.find((n) => n.key.startsWith("low:river:fish"));
    expect(story).toBeDefined();

    const docks = banks.flatMap((id) =>
      city(after, id).buildings.filter((b) => b.kind === "fishing-dock"),
    );
    const perDay = docks.reduce(
      (sum, b) => sum + (buildingRates(after, b).takes?.amount ?? 0),
      0,
    );
    expect(story?.why).toContain(
      `${docks.length} fishing docks take about ${Math.round(perDay)} fish a day`,
    );
    const share = (after.commons.river.stocks.fish ?? 0) / cap;
    expect(share).toBeLessThan(0.5);
    if (story?.headline.includes("%"))
      expect(story.headline).toContain(`${Math.floor(share * 100)}%`);
  });

  it("blames a city's smoke on the buildings that make it", () => {
    let state = rich(running("classic"), "green");
    for (let i = 0; i < 3; i++) state = build(state, "green", "copper-mine");
    state = withCity(state, { ...city(state, "green"), pollution: 9.9 });
    const { state: after, fresh } = tick(state);
    expect(city(after, "green").pollution).toBeGreaterThanOrEqual(10);
    const story = fresh.find((n) => n.key === "smoke:green:10");
    expect(story?.why).toContain("3 copper mines");
    expect(story?.why).toContain("no parks");
    expect(story?.city).toBe("green");
  });

  it("counts only buildings that have workers", () => {
    let state = rich(running("classic"), "green");
    for (let i = 0; i < 5; i++) state = build(state, "green", "copper-mine");
    // Three people can run three of the five mines.
    state = withCity(state, {
      ...city(state, "green"),
      population: 3,
      pollution: 9.9,
    });
    const mines = tick(state);
    expect(
      city(mines.state, "green").buildings.filter(
        (b) => b.status === "no-workers",
      ),
    ).toHaveLength(2);
    expect(mines.fresh.find((n) => n.key === "smoke:green:10")?.why).toContain(
      "its 3 copper mines",
    );

    // Dirty water stops the fish growing, and one dock of four is working.
    state = running("nashville");
    const banks = mapOf(state).citiesBordering("river");
    for (const id of banks) {
      state = build(rich(state, id), id, "fishing-dock");
      state = withCity(state, {
        ...city(state, id),
        population: id === banks[0] ? 1 : 0,
      });
    }
    state = {
      ...state,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, pollution: 39, stocks: { fish: 100 } },
      },
    };
    const fish = tick(state).fresh.find((n) => n.key.startsWith("low:river"));
    expect(fish?.why).toBe(
      "1 fishing dock takes about 1 fish a day. Dirty water makes fish grow " +
        "back more slowly, so even that is too many right now.",
    );
  });

  it("knows Forest Reserve makes the woods grow back twice as fast", () => {
    const why = (policies: IdleState["policies"]) => {
      let state: IdleState = { ...running("nashville"), policies };
      const id = mapOf(state).citiesBordering("westWoods")[0] as CityId;
      state = build(rich(state, id), id, "lumber-camp");
      return state.news?.find((n) => n.key.startsWith("build:"))?.why;
    };
    expect(why([])).toContain("regrow about 3.6 trees a day at best");
    expect(why(["forest-reserve"])).toContain(
      "regrow about 6.6 trees a day at best",
    );
    // The number is what a tick really adds at that point.
    let state: IdleState = {
      ...running("nashville"),
      policies: ["forest-reserve"],
    };
    state = {
      ...state,
      commons: {
        ...state.commons,
        westWoods: {
          ...state.commons.westWoods,
          stocks: { ...state.commons.westWoods.stocks, wood: 150 },
        },
      },
    };
    expect(tick(state).state.commons.westWoods.stocks.wood).toBeCloseTo(
      150 + regrowth(state, "westWoods", "wood", 150, 1),
    );
  });

  it("names pollution when it is the biggest reason a city turned unhappy", () => {
    let state = running("classic");
    state = withCity(state, {
      ...city(state, "green"),
      happiness: 40.5,
      pollution: 30,
    });
    const { state: after, fresh } = tick(state);
    expect(city(after, "green").happiness).toBeLessThan(NEWS.unhappy);
    const story = fresh.find((n) => n.key === "unhappy:green");
    expect(story?.why).toMatch(/biggest complaint: pollution \(\d+\)/);
  });

  it("stays quiet rather than reveal that a city is going hungry", () => {
    let state = running("classic");
    state = withCity(state, {
      ...city(state, "green"),
      happiness: 40.5,
      goods: { ...city(state, "green").goods, food: 0 },
    });
    const { state: after, fresh } = tick(state);
    expect(city(after, "green").happiness).toBeLessThan(NEWS.unhappy);
    expect(fresh.some((n) => n.key === "unhappy:green")).toBe(false);
  });

  it("reports a meeting with its real tally and what the rule does", () => {
    let state = step(running(), teacher, {
      type: "startMeeting",
      payload: { policyIds: ["river-protection"] },
    }).state;
    const votes: [CityId, boolean][] = [
      ["red", true],
      ["green", true],
      ["blue", true],
      ["pink", false],
      ["yellow", false],
    ];
    for (const [id, yes] of votes)
      state = step(state, player(id), {
        type: "vote",
        payload: { policyId: "river-protection", yes },
      }).state;
    const { fresh } = step(state, teacher, { type: "closeMeeting" });
    const story = fresh.find((n) => n.topic === "meeting");
    expect(story?.headline).toContain("River Protection");
    expect(story?.headline).toContain("3");
    expect(story?.headline).toContain("2");
    expect(story?.why).toContain("Fishing docks catch half as much");
  });

  it("writes a single vote as one vote", () => {
    const headlines = new Set<string>();
    for (let t = 0; t < 20; t++) {
      let state = step({ ...running(), tick: t }, teacher, {
        type: "startMeeting",
        payload: { policyIds: ["river-protection"] },
      }).state;
      state = step(state, player("red"), {
        type: "vote",
        payload: { policyId: "river-protection", yes: true },
      }).state;
      const { fresh } = step(state, teacher, { type: "closeMeeting" });
      headlines.add(fresh.find((n) => n.topic === "meeting")?.headline ?? "");
    }
    expect([...headlines].sort()).toEqual([
      "River Protection is now the law, 1 vote to 0",
      "Town Meeting passes River Protection, 1 to 0",
    ]);
  });

  it("cheers a city's first park", () => {
    const state = rich(running("nashville"), "pink");
    const map = mapOf(state);
    const tile = map
      .plotTiles(map.cityInfo("pink"))
      .find(
        ({ x, y }) =>
          placementProblem(map, city(state, "pink"), "park", x, y) === null,
      );
    const { fresh } = step(state, player("pink"), {
      type: "build",
      payload: { kind: "park", x: tile?.x ?? 0, y: tile?.y ?? 0 },
    });
    const story = fresh.find((n) => n.key === "goal:pink:first-park");
    expect(story?.headline).toContain(map.cityInfo("pink").name);
    expect(story?.headline.toLowerCase()).toContain("park");
  });

  it("writes the same stories from the same change, and varies the wording", () => {
    const before = running("classic");
    const headlines = new Set<string>();
    for (let t = 1; t <= 40; t++) {
      const from = { ...before, tick: t - 1, news: [] };
      const to = {
        ...from,
        tick: t,
        commons: {
          ...from.commons,
          river: { ...from.commons.river, pollution: 12 },
        },
      };
      const a = writeNews(from, to, []);
      const b = writeNews(copy(from), copy(to), []);
      expect(b).toEqual(a);
      for (const item of a) headlines.add(item.headline);
    }
    expect(headlines.size).toBeGreaterThanOrEqual(2);
  });

  it("waits out the cooldown before running the same story again", () => {
    const from = { ...running("classic"), tick: 10 };
    const to = {
      ...from,
      tick: 11,
      commons: {
        ...from.commons,
        river: { ...from.commons.river, pollution: 12 },
      },
    };
    const first = writeNews(from, to, []);
    expect(first.map((n) => n.key)).toContain("river-dirty:10");
    const later = { ...from, news: first, tick: 11 + NEWS.cooldown - 2 };
    const again = { ...to, news: first, tick: 11 + NEWS.cooldown - 1 };
    expect(writeNews(later, again, []).map((n) => n.key)).not.toContain(
      "river-dirty:10",
    );
    const much = { ...again, tick: 11 + NEWS.cooldown };
    expect(
      writeNews({ ...later, tick: much.tick - 1 }, much, []).map((n) => n.key),
    ).toContain("river-dirty:10");
  });

  // The feed keeps the newest 30, so the wait can't rely on it alone.
  it("waits out the cooldown even after the story drops off the feed", () => {
    const from = { ...running("classic"), tick: 10 };
    const dirty = (state: IdleState, tick: number, pollution: number) => ({
      ...state,
      tick,
      commons: {
        ...state.commons,
        river: { ...state.commons.river, pollution },
      },
    });
    let state = addNews(from, dirty(from, 11, 12), []);
    expect(state.news?.map((n) => n.key)).toContain("river-dirty:10");
    // 31 other stories within the wait push it off the feed.
    for (let i = 0; i < NEWS.keep + 1; i++) {
      const other: NewsItem = {
        id: `x${i}`,
        key: `other:${i}`,
        topic: "river",
        tone: "info",
        headline: "Something else",
        why: "Another story.",
        tick: 12 + i,
        season: state.season,
      };
      state = {
        ...state,
        tick: 12 + i,
        news: [...(state.news ?? []), other].slice(-NEWS.keep),
      };
    }
    expect(state.news?.map((n) => n.key)).not.toContain("river-dirty:10");
    // The river clears and dirties again inside the wait: no repeat.
    const clean = dirty(state, 60, 4);
    const again = dirty(clean, 61, 12);
    expect(writeNews(clean, again, []).map((n) => n.key)).not.toContain(
      "river-dirty:10",
    );
    // After the wait it may run again, and old keys are pruned.
    const late = dirty(clean, 11 + NEWS.cooldown, 12);
    const rerun = addNews({ ...clean, tick: late.tick - 1 }, late, []);
    expect(rerun.news?.map((n) => n.key)).toContain("river-dirty:10");
    for (const tick of Object.values(rerun.newsKeys ?? {}))
      expect(late.tick - tick).toBeLessThan(NEWS.cooldown);
    expect(rerun.newsKeys?.["river-dirty:10"]).toBe(late.tick);
  });
});

describe("the Town Crier over a whole game", () => {
  // A greedy class: docks and camps everywhere, so the commons crash and
  // the feed has plenty to say.
  function greedyGame(mapId: "classic" | "nashville") {
    let state = running(mapId);
    const all: NewsItem[] = [...(state.news ?? [])];
    const collapsed = new Set<string>();
    for (let t = 0; t < 300; t++) {
      for (const id of state.cityIds) {
        const map = mapOf(state);
        const c = city(state, id);
        const kind = (
          [
            "house",
            "fishing-dock",
            "lumber-camp",
            "copper-mine",
            "farm",
            "park",
          ] as const
        ).find((k) =>
          map
            .plotTiles(map.cityInfo(id))
            .some(({ x, y }) => placementProblem(map, c, k, x, y) === null),
        );
        if (!kind) continue;
        const tile = map
          .plotTiles(map.cityInfo(id))
          .find(({ x, y }) => placementProblem(map, c, kind, x, y) === null);
        if (!tile) continue;
        const result = step(state, player(id), {
          type: "build",
          payload: { kind, x: tile.x, y: tile.y },
        });
        state = result.state;
        all.push(...result.fresh);
      }
      const result = tick(state);
      state = result.state;
      all.push(...result.fresh);
      for (const event of result.events)
        if (event.type === "commons.collapsed")
          collapsed.add(String(event.payload.commons));
    }
    return { state, all, collapsed };
  }

  it.each(["classic", "nashville"] as const)(
    "keeps every story true to its game and within limits on %s",
    (mapId) => {
      const { state, all, collapsed } = greedyGame(mapId);
      const map = mapOf(state);
      expect(all.length).toBeGreaterThan(5);
      expect((state.news ?? []).length).toBeLessThanOrEqual(NEWS.keep);
      // Ids are unique, so the browser can key on them.
      expect(new Set(all.map((n) => n.id)).size).toBe(all.length);

      const lastRun = new Map<string, number>();
      for (const item of all) {
        // Never a placeholder, a broken number or a missing name.
        expect(text(item)).not.toMatch(/undefined|NaN|\[object|\{town\}/);
        expect(item.headline.length).toBeLessThanOrEqual(80);
        expect(item.why.length).toBeGreaterThan(10);
        if (item.city) {
          expect(state.cityIds).toContain(item.city);
          expect(text(item)).toContain(map.cityInfo(item.city).name);
        }
        // Stories never talk about money: coins stay private.
        expect(text(item).toLowerCase()).not.toContain("coin");
        const previous = lastRun.get(item.key);
        if (previous !== undefined)
          expect(item.tick - previous).toBeGreaterThanOrEqual(NEWS.cooldown);
        lastRun.set(item.key, item.tick);
      }
      // A greedy class empties the commons, and the feed says so each time.
      if (mapId === "classic") expect(collapsed.size).toBeGreaterThan(0);
      for (const id of collapsed)
        expect(all.some((n) => n.key === `collapsed:${id}`)).toBe(true);
    },
  );

  it("reports a finished project, a research choice and a policy change", () => {
    let state = rich(running("classic"), "green");
    const built = step(state, player("green"), {
      type: "contribute",
      payload: {
        projectId: "library",
        give: { coins: 200, wood: 30, clay: 20 },
      },
    });
    const opened = built.fresh.find((n) => n.topic === "project");
    expect(opened?.headline).toMatch(/Green City.*Library|Library.*Green City/);
    expect(opened?.why).toContain(
      "Every workplace in Green City makes 10% more",
    );
    state = built.state;

    const studied = step(state, player("green"), {
      type: "research",
      payload: { researchId: "public-health" },
    });
    expect(
      studied.fresh.find((n) => n.topic === "research")?.headline,
    ).toContain("Public Health");
    state = studied.state;

    const policy = step(state, player("green"), {
      type: "setCityPolicy",
      payload: { policyId: "fishing-limits", on: true },
    });
    const story = policy.fresh.find((n) => n.topic === "policy");
    expect(story?.headline).toBe("Green City turns on Fishing limits");
    // Public facts only: never coins or goods.
    for (const item of [opened, story])
      expect(text(item as NewsItem)).not.toMatch(/coin|wood|clay/i);
  });

  it("keeps a policy's story true when it is switched back and forth", () => {
    let state = running("classic");
    const set = (on: boolean) => {
      state = step(state, player("green"), {
        type: "setCityPolicy",
        payload: { policyId: "fishing-limits", on },
      }).state;
      return state.news?.filter((n) => n.topic === "policy") ?? [];
    };
    const [first] = set(true);
    state = { ...state, tick: state.tick + 5 };
    expect(set(false)).toEqual([
      {
        ...first,
        tick: state.tick,
        headline: "Green City drops Fishing limits",
        why: "Fishing limits no longer applies there.",
      },
    ]);
    for (let i = 0; i < 9; i++) set(i % 2 === 0);
    expect(set(false).map((n) => n.headline)).toEqual([
      "Green City drops Fishing limits",
    ]);
    // Once it is old, switching again is news again.
    state = { ...state, tick: state.tick + NEWS.cooldown };
    expect(set(true).map((n) => n.headline)).toEqual([
      "Green City drops Fishing limits",
      "Green City turns on Fishing limits",
    ]);
  });

  it("speaks of a city, never to it, about projects, research and policies", () => {
    const base = running("classic");
    const say = (event: GameEvent, state = base) =>
      writeNews(state, state, [event])[0]?.why ?? "";
    const events: GameEvent[] = [
      ...Object.entries(PROJECTS).map(([projectId, def]) => ({
        type: "project.completed" as const,
        payload: { projectId, owner: def.scope === "city" ? "green" : null },
      })),
      ...RESEARCH_IDS.map((researchId) => ({
        type: "research.started" as const,
        city: "green" as const,
        payload: { researchId },
      })),
      ...CITY_POLICY_IDS.map((policyId) => ({
        type: "city.policy_changed" as const,
        city: "green" as const,
        payload: { policyId, before: false, after: true },
      })),
    ];
    for (const event of events) {
      expect(say(event)).not.toBe("");
      expect(say(event)).not.toMatch(/\byours?\b|\byou\b/i);
    }
    // A class rule that already does the same thing leaves it nothing to do.
    expect(
      say(
        {
          type: "city.policy_changed",
          city: "green",
          payload: { policyId: "fishing-limits", before: false, after: true },
        },
        { ...base, policies: ["river-protection"] },
      ),
    ).toBe(
      "River Protection already limits docks in every town, so this changes nothing for now.",
    );
  });

  it("doesn't blame farm runoff the Water Treatment Plant stops", () => {
    let state = running("classic");
    const bank = mapOf(state).citiesBordering("river")[0] as CityId;
    state = rich(state, bank);
    const map = mapOf(state);
    const spot = map.plotTiles(map.cityInfo(bank)).find(
      ({ x, y }) =>
        !placementProblem(map, city(state, bank), "farm", x, y) &&
        buildingRates(state, {
          id: "f",
          kind: "farm",
          level: 1,
          x,
          y,
          running: true,
          status: "ok",
          lastOutput: {},
        }).riverPollution > 0,
    );
    if (!spot) throw new Error("no riverside spot");
    state = step(state, player(bank), {
      type: "build",
      payload: { kind: "farm", x: spot.x, y: spot.y },
    }).state;
    const why = (projects: IdleState["projects"]) => {
      const at = (pollution: number): IdleState => ({
        ...state,
        projects,
        commons: {
          ...state.commons,
          river: { ...state.commons.river, pollution },
        },
      });
      return writeNews(at(9), at(11), [])[0]?.why;
    };
    expect(why([])).toContain("Runoff from 1 farm");
    expect(
      why([
        {
          id: "water-treatment",
          owner: null,
          paid: {},
          shares: {},
          completedTick: 1,
        },
      ]),
    ).toContain("Smoke from riverside towns");
  });

  it("replays to exactly the same feed", () => {
    expect(greedyGame("classic").all).toEqual(greedyGame("classic").all);
  });

  it("shows every audience the same feed, with no student names", () => {
    const { state } = greedyGame("nashville");
    const roster: RosterEntry[] = state.cityIds.map((cityId, i) => ({
      playerId: `p${i}`,
      name: `Student Zed${i}`,
      cityId,
    }));
    const views = [
      project(state, { kind: "projector" }, 1, roster),
      project(state, { kind: "teacher" }, 1, roster),
      project(
        state,
        { kind: "player", cityId: "red", playerId: "p0", name: "Student Zed0" },
        1,
        roster,
      ),
    ];
    for (const view of views)
      expect(view.news).toEqual(state.news?.slice(-NEWS.send));
    const all = JSON.stringify(state.news);
    expect(all).not.toContain("Zed");
    expect(all).not.toMatch(/\bp\d\b/);
  });
});
