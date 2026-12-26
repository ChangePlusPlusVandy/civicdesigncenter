// The story of the valley: a compact history of the whole game, kept so the
// class can look back at the end (IDLE-PROTOTYPE "The story of our valley").
// The trend charts (`history`, `regionHistory`) keep only the last few
// minutes; this keeps the whole game, thinned as it grows, plus the moments
// that mattered. Pure and deterministic, like the rest of the rules.
//
// Everything here is public (REQ-108): the river and woods, each city's
// people, happiness and pollution, meeting results, finished projects and
// events. Never coins, goods or names.

import {
  BUILDINGS,
  COMMONS,
  EVENTS,
  POLICIES,
  type EventKind,
  type PolicyId,
} from "./content.ts";
import { buildingRates, mapOf, regionHealth } from "./economy.ts";
import type { CityId, CommonsId } from "./map.ts";
import { PROJECTS, type ProjectId } from "./projects.ts";
import type { GameEvent, IdleState, MeetingResult } from "./types.ts";

// How the story is kept small: a sample every `every` days to start with;
// past `points` samples every other one is dropped and the gap doubles, so
// a game of any length keeps at most `points` samples, spread over all of
// it. At most `moments` moments, the newest kept.
export const STORY = {
  every: 10,
  points: 120,
  moments: 40,
} as const;

// One city's public numbers at a sample.
export interface StoryCity {
  people: number;
  happiness: number;
  pollution: number;
}

// The valley at one moment.
export interface StoryPoint {
  tick: number;
  season: number;
  // Region health, 0 to 100.
  health: number;
  // Fish in the river and its pollution.
  fish: number;
  riverPollution: number;
  // Trees and animals in both woods together.
  trees: number;
  animals: number;
  cities: Partial<Record<CityId, StoryCity>>;
}

// Something that changed the valley's story.
export type StoryMoment = { tick: number; season: number } & (
  | {
      kind: "meeting";
      passed: PolicyId[];
      failed: PolicyId[];
      tally: MeetingResult["tally"];
    }
  | { kind: "project"; projectId: ProjectId; owner: CityId | null }
  | {
      kind: "collapse" | "recovery";
      commons: CommonsId;
      // Running buildings taking from it just before, in all and by city.
      takers: number;
      byCity: Partial<Record<CityId, number>>;
    }
  | { kind: "event"; event: EventKind }
);

// The moments of one kind.
export type MomentOf<K extends StoryMoment["kind"]> = StoryMoment & { kind: K };

export interface Story {
  // Days between samples now.
  every: number;
  points: StoryPoint[];
  moments: StoryMoment[];
}

// The most each kind of stock can hold across the map, for shares.
export const STORY_CAPS = {
  fish: COMMONS.river.stocks.fish?.cap ?? 1,
  trees:
    (COMMONS.westWoods.stocks.wood?.cap ?? 0) +
    (COMMONS.eastWoods.stocks.wood?.cap ?? 0),
  animals:
    (COMMONS.westWoods.stocks.animals?.cap ?? 0) +
    (COMMONS.eastWoods.stocks.animals?.cap ?? 0),
};

const round1 = (n: number) => Math.round(n * 10) / 10;

// The valley as it is now.
export function storyPoint(state: IdleState): StoryPoint {
  const { river, westWoods, eastWoods } = state.commons;
  const cities: StoryPoint["cities"] = {};
  for (const id of state.cityIds) {
    const city = state.cities[id];
    if (!city) continue;
    cities[id] = {
      people: city.population,
      happiness: Math.round(city.happiness),
      pollution: round1(city.pollution),
    };
  }
  return {
    tick: state.tick,
    season: state.season,
    health: regionHealth(state),
    fish: Math.floor(river.stocks.fish ?? 0),
    riverPollution: round1(river.pollution),
    trees: Math.floor(
      (westWoods.stocks.wood ?? 0) + (eastWoods.stocks.wood ?? 0),
    ),
    animals: Math.floor(
      (westWoods.stocks.animals ?? 0) + (eastWoods.stocks.animals ?? 0),
    ),
    cities,
  };
}

// A story that starts now: a new game, or a game saved before the story
// existed (migrate.ts).
export function startStory(state: IdleState): Story {
  return { every: STORY.every, points: [storyPoint(state)], moments: [] };
}

// Adds a point, replacing one already taken on the same day, and thins the
// samples once there are too many.
function withPoint(story: Story, point: StoryPoint): Story {
  const points =
    story.points.at(-1)?.tick === point.tick
      ? [...story.points.slice(0, -1), point]
      : [...story.points, point];
  if (points.length <= STORY.points) return { ...story, points };
  const every = story.every * 2;
  return {
    ...story,
    every,
    // The first (the start) and newest samples always stay, whatever
    // their day.
    points: points.filter(
      (p, i) => i === 0 || i === points.length - 1 || p.tick % every === 0,
    ),
  };
}

// Running buildings drawing on a commons, in all and by city.
function takers(
  state: IdleState,
  commons: CommonsId,
): { takers: number; byCity: Partial<Record<CityId, number>> } {
  let count = 0;
  const byCity: Partial<Record<CityId, number>> = {};
  for (const id of state.cityIds) {
    const city = state.cities[id];
    if (!city) continue;
    let mine = 0;
    for (const building of city.buildings) {
      if (!building.running || !BUILDINGS[building.kind].takes) continue;
      if (buildingRates(state, building).takes?.commons === commons) mine += 1;
    }
    count += mine;
    if (mine) byCity[id] = mine;
  }
  return { takers: count, byCity };
}

// The moments one change's events add.
function momentsFrom(
  before: IdleState,
  after: IdleState,
  events: GameEvent[],
): StoryMoment[] {
  const at = { tick: after.tick, season: before.season };
  const moments: StoryMoment[] = [];
  for (const event of events) {
    const p = event.payload;
    switch (event.type) {
      case "meeting.closed":
        moments.push({
          ...at,
          kind: "meeting",
          passed: p.passed as PolicyId[],
          failed: p.failed as PolicyId[],
          tally: p.tally as MeetingResult["tally"],
        });
        break;
      case "project.completed":
        moments.push({
          ...at,
          kind: "project",
          projectId: p.projectId as ProjectId,
          owner: (p.owner as CityId | null) ?? null,
        });
        break;
      case "commons.collapsed":
      case "commons.recovered": {
        const commons = p.commons as CommonsId;
        moments.push({
          ...at,
          kind: event.type === "commons.collapsed" ? "collapse" : "recovery",
          commons,
          ...takers(before, commons),
        });
        break;
      }
      case "event.triggered":
        moments.push({ ...at, kind: "event", event: p.kind as EventKind });
        break;
    }
  }
  return moments;
}

// At most STORY.moments. A commons near empty can collapse and recover
// again and again; those repeats go first (each commons' first collapse
// stays), so they never push out the votes and projects. Then the oldest.
function capMoments(moments: StoryMoment[]): StoryMoment[] {
  const out = [...moments];
  while (out.length > STORY.moments) {
    const first = new Set<CommonsId>();
    let drop = 0;
    for (let i = 0; i < out.length; i++) {
      const m = out[i];
      if (m?.kind !== "collapse" && m?.kind !== "recovery") continue;
      if (m.kind === "collapse" && !first.has(m.commons)) {
        first.add(m.commons);
        continue;
      }
      drop = i;
      break;
    }
    out.splice(drop, 1);
  }
  return out;
}

// The state with this change written into its story: a sample on every
// `every`th day, the moments its events mark, and a last sample when the
// game ends.
export function addStory(
  before: IdleState,
  after: IdleState,
  events: GameEvent[],
): IdleState {
  let story = after.story;
  const ticked = after.tick !== before.tick;
  const ended = events.some((event) => event.type === "game.ended");
  if ((ticked && after.tick % story.every === 0) || ended)
    story = withPoint(story, storyPoint(after));
  const moments = momentsFrom(before, after, events);
  if (moments.length)
    story = { ...story, moments: capMoments([...story.moments, ...moments]) };
  return story === after.story ? after : { ...after, story };
}

// ---------------------------------------------------------------------------
// Questions for the class, from what really happened

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function list(items: string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

const pct = (share: number) => `${Math.round(share * 100)}%`;

// The rules that matter most to the commons first, for picking which vote
// to ask about.
const RULE_ORDER: PolicyId[] = [
  "river-protection",
  "forest-reserve",
  "clean-air",
  "industry-limits",
  "park-fund",
  "free-trade",
];

// 3 or 4 questions for the class to talk about, each built from what this
// game did: the commons, the votes, the shared projects, the events and the
// region's health. The same game always gives the same questions.
export function debriefPrompts(state: IdleState): string[] {
  const map = mapOf(state);
  // "the river", "the Cumberland River", "West Woods"; capitalised to
  // start a sentence.
  const place = (id: CommonsId) => {
    const name = map.commonsNames[id];
    if (name.startsWith("The ")) return `the ${name.slice(4).toLowerCase()}`;
    return / River$/.test(name) ? `the ${name}` : name;
  };
  const Place = (id: CommonsId) =>
    place(id).charAt(0).toUpperCase() + place(id).slice(1);
  const cityName = (id: CityId) =>
    map.cities.find((c) => c.id === id)?.name ?? id;
  const { points, moments } = state.story;
  const first = points[0];
  const last = points.at(-1);
  const out: string[] = [];

  // 1. The commons: the first collapse, or how low the fish fell.
  const collapses = moments.filter(
    (m): m is MomentOf<"collapse"> => m.kind === "collapse",
  );
  const collapse = collapses.find((m) => m.commons === "river") ?? collapses[0];
  if (collapse) {
    const users =
      collapse.commons === "river"
        ? count(collapse.takers, "fishing dock", "fishing docks")
        : count(collapse.takers, "camp or lodge", "camps and lodges");
    out.push(
      collapse.takers > 0
        ? `${Place(collapse.commons)} collapsed in season ${collapse.season} with ${users} working it. What rule could have prevented it?`
        : `${Place(collapse.commons)} collapsed in season ${collapse.season}. What could the class have done before it did?`,
    );
  } else {
    const low = points.reduce<StoryPoint | undefined>(
      (min, p) => (!min || p.fish < min.fish ? p : min),
      undefined,
    );
    const share = low ? low.fish / STORY_CAPS.fish : 1;
    if (low && share < 0.5) {
      out.push(
        `Fish in ${place("river")} fell to ${pct(share)} of what it can hold in season ${low.season}. Who decided how much to catch, and who should?`,
      );
    } else {
      out.push(
        `${Place("river")} and the woods stayed healthy all game. What did the class do that kept them that way?`,
      );
    }
  }

  // 2. The votes.
  const meetings = moments.filter(
    (m): m is MomentOf<"meeting"> => m.kind === "meeting",
  );
  const failed = RULE_ORDER.flatMap((rule) =>
    meetings
      .filter((m) => m.failed.includes(rule) && !state.policies.includes(rule))
      .map((m) => ({ m, rule })),
  )[0];
  const passed = meetings.find((m) => m.passed.length);
  if (failed) {
    const tally = failed.m.tally[failed.rule];
    const score = tally ? ` ${tally.yes}–${tally.no}` : "";
    out.push(
      `${POLICIES[failed.rule].name} was voted down${score} in season ${failed.m.season}. Would you vote differently now? Why?`,
    );
  } else if (passed) {
    const names = passed.passed.map((id) => POLICIES[id].name);
    out.push(
      `The class passed ${list(names)} in season ${passed.season}. What changed after ${names.length === 1 ? "it" : "they"} passed?`,
    );
  } else {
    out.push(
      "The class never passed a rule at a Town Meeting. Which rule would you ask for, and why?",
    );
  }

  // 3. Shared projects: who paid in.
  const shared = state.projects.filter(
    (p) => PROJECTS[p.id].scope === "shared",
  );
  const done = shared.find((p) => p.completedTick !== null);
  const project = done ?? shared[0];
  if (project) {
    const name = PROJECTS[project.id].name;
    const entries = Object.entries(project.shares) as [CityId, number][];
    const total = entries.reduce((sum, [, v]) => sum + v, 0);
    const payers = entries.filter(([, v]) => v > 0);
    const top = [...payers].sort((a, b) => b[1] - a[1])[0];
    if (!done) {
      out.push(
        `The class started the ${name} but never finished it. What would have made it worth finishing together?`,
      );
    } else if (payers.length < state.cityIds.length) {
      out.push(
        `${payers.length} of ${state.cityIds.length} cities paid for the ${name}, but every city got its help. Is that fair? What would you do next time?`,
      );
    } else if (top && total > 0 && top[1] / total >= 0.4) {
      out.push(
        `${cityName(top[0])} paid ${pct(top[1] / total)} of the ${name}. Should everyone pay the same, or pay by how much they use?`,
      );
    } else {
      out.push(
        `Every city chipped in for the ${name}. What made sharing the cost work?`,
      );
    }
  } else {
    out.push(
      "No city paid into a class project. What would make pooling coins worth it?",
    );
  }

  // 4. A recovery, an event, or the region's health, whichever happened.
  // A commons that came back for good: its last recovery, after its last
  // collapse.
  const recovery = moments.findLast(
    (m, i): m is MomentOf<"recovery"> =>
      m.kind === "recovery" &&
      !moments
        .slice(i + 1)
        .some((o) => o.kind === "collapse" && o.commons === m.commons),
  );
  const event = moments.find(
    (m): m is MomentOf<"event"> => m.kind === "event" && m.event !== "festival",
  );
  if (recovery) {
    out.push(
      `${Place(recovery.commons)} came back for good in season ${recovery.season}. What did cities do differently?`,
    );
  } else if (event?.event === "drought") {
    out.push(
      `A ${EVENTS.drought.name.toLowerCase()} hit in season ${event.season}. Which cities were ready for it, and why?`,
    );
  } else if (event?.event === "flood") {
    out.push(
      `A flood hit the riverside cities in season ${event.season}. When one part of the valley is hit, who should help?`,
    );
  } else if (first && last && last.health !== first.health) {
    out.push(
      `Region health went from ${first.health} to ${last.health}. Which choice made the biggest difference?`,
    );
  }
  return out;
}
