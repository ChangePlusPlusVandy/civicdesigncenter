// What the debrief shows, worked out from the projection's story (the story
// of our valley, IDLE-PROTOTYPE): the chart's lines and the moments marked
// on it, the valley then and now, who paid into the class projects, and a
// student's own city's part in it. Plain functions, so they are tested
// without a browser.

import {
  CITY_POLICIES,
  EVENTS,
  POLICIES,
  PROJECTS,
  RESEARCH,
  RESEARCH_BRANCHES,
  BUILDINGS,
  getMap,
  type BuildingKind,
  type CityId,
  type CommonsId,
  type Projection,
  type ProjectView,
  type PublicCity,
  type StoryMoment,
  type StoryView,
} from "@cs/idle";
import { finaleTitle } from "./finale";

// The chart's three lines. Colours checked together for colour-blind
// readers and against the white card (dataviz validator: every pair apart,
// each at least 3:1); every line is also named at its end, so colour is
// never the only cue.
export const STORY_SERIES = [
  { key: "fish", label: "Fish in the river", color: "#1b64be" },
  { key: "woods", label: "Woods", color: "#00a888" },
  { key: "health", label: "Region health", color: "#e76624" },
] as const;

export type SeriesKey = (typeof STORY_SERIES)[number]["key"];

export interface Series {
  key: SeriesKey;
  label: string;
  color: string;
  // 0 to 100 at each sample's tick.
  values: { tick: number; value: number }[];
}

// Each line as a share of the most it can be, 0 to 100, so all three share
// one axis: fish against what the river holds, the woods' trees and animals
// against what they hold, and region health as it is.
export function storySeries(story: StoryView): Series[] {
  const { caps } = story;
  const value: Record<SeriesKey, (p: StoryView["points"][number]) => number> = {
    fish: (p) => (p.fish / caps.fish) * 100,
    woods: (p) => ((p.trees / caps.trees + p.animals / caps.animals) / 2) * 100,
    health: (p) => p.health,
  };
  return STORY_SERIES.map((s) => ({
    ...s,
    values: story.points.map((p) => ({
      tick: p.tick,
      value: Math.round(Math.min(Math.max(value[s.key](p), 0), 100)),
    })),
  }));
}

// A moment marked on the chart.
export interface Marker {
  // 0 for the most telling; lower ranks win a place on the chart.
  rank: number;
  tick: number;
  season: number;
  label: string;
  tone: "good" | "bad" | "info";
}

// "The river", "Cumberland River", "West Woods": short enough for a marker.
function shortName(story: { mapId: string }, id: CommonsId): string {
  return getMap(story.mapId).commonsNames[id];
}

function markerFor(
  mapId: string,
  moment: StoryMoment,
): Omit<Marker, "rank"> | null {
  const at = { tick: moment.tick, season: moment.season };
  switch (moment.kind) {
    case "meeting": {
      if (!moment.passed.length)
        return { ...at, label: "Vote: no rule passed", tone: "info" };
      const names = moment.passed.map((id) => POLICIES[id].name);
      return {
        ...at,
        label:
          names.length === 1
            ? `${names[0]} passed`
            : `${names.length} rules passed`,
        tone: "good",
      };
    }
    case "project":
      // Only the class's shared builds: town projects are one city's.
      if (moment.owner !== null) return null;
      return {
        ...at,
        label: `${PROJECTS[moment.projectId].name} built`,
        tone: "good",
      };
    case "collapse":
      return {
        ...at,
        label: `${shortName({ mapId }, moment.commons)} collapsed`,
        tone: "bad",
      };
    case "recovery":
      return {
        ...at,
        label: `${shortName({ mapId }, moment.commons)} came back`,
        tone: "good",
      };
    case "event":
      return { ...at, label: EVENTS[moment.event].name, tone: "info" };
  }
}

const MARKER_ORDER: Record<StoryMoment["kind"], number> = {
  collapse: 0,
  recovery: 1,
  project: 2,
  meeting: 3,
  event: 4,
};

// The moments worth marking, at most `max`, the most telling first
// (collapses and recoveries, then shared projects, votes and events), shown
// in time order. Repeats of one label on one day count once.
export function storyMarkers(
  mapId: string,
  story: StoryView,
  max = 7,
): Marker[] {
  const seen = new Set<string>();
  // A commons that keeps emptying and refilling is marked once where it
  // first collapsed (with how often it did), and where it came back for
  // good, if it did.
  const collapses = new Map<CommonsId, number>();
  const lastCollapse = new Map<CommonsId, number>();
  const lastRecovery = new Map<CommonsId, number>();
  story.moments.forEach((m, i) => {
    if (m.kind === "collapse") {
      collapses.set(m.commons, (collapses.get(m.commons) ?? 0) + 1);
      lastCollapse.set(m.commons, i);
    }
    if (m.kind === "recovery") lastRecovery.set(m.commons, i);
  });
  const moments = story.moments.filter((m, i) => {
    if (m.kind === "collapse")
      return (
        story.moments.findIndex(
          (o) => o.kind === "collapse" && o.commons === m.commons,
        ) === i
      );
    if (m.kind === "recovery")
      return (
        lastRecovery.get(m.commons) === i &&
        i > (lastCollapse.get(m.commons) ?? -1)
      );
    return true;
  });
  const ranked = [...moments]
    .map((moment, i) => ({ moment, i }))
    .sort(
      (a, b) =>
        MARKER_ORDER[a.moment.kind] - MARKER_ORDER[b.moment.kind] || a.i - b.i,
    );
  const out: Marker[] = [];
  for (const { moment } of ranked) {
    const marker = markerFor(mapId, moment);
    if (!marker) continue;
    const times =
      moment.kind === "collapse" ? collapses.get(moment.commons) : 0;
    const label =
      times && times > 1 ? `${marker.label} (${times} times)` : marker.label;
    const key = `${marker.tick}|${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...marker, label, rank: out.length });
    if (out.length >= max) break;
  }
  return out.sort((a, b) => a.tick - b.tick);
}

// One row of "then and now".
export interface Change {
  label: string;
  before: number;
  after: number;
  // Whether going up is good (true), bad (false), or neither (null).
  upIsGood: boolean | null;
  unit?: string;
}

// The valley at the start against the end.
export function thenAndNow(story: StoryView): Change[] {
  const first = story.points[0];
  const last = story.points.at(-1);
  if (!first || !last) return [];
  const people = (p: typeof first) =>
    Object.values(p.cities).reduce((sum, c) => sum + (c?.people ?? 0), 0);
  return [
    {
      label: "Region health",
      before: first.health,
      after: last.health,
      upIsGood: true,
    },
    {
      label: "Fish in the river",
      before: first.fish,
      after: last.fish,
      upIsGood: true,
    },
    {
      label: "Trees in the woods",
      before: first.trees,
      after: last.trees,
      upIsGood: true,
    },
    {
      label: "River pollution",
      before: Math.round(first.riverPollution),
      after: Math.round(last.riverPollution),
      upIsGood: false,
    },
    {
      label: "People in the valley",
      before: people(first),
      after: people(last),
      upIsGood: null,
    },
  ];
}

// What happened to the river or a woods, for the camera's stop there.
export interface CommonsCaption {
  name: string;
  lines: string[];
}

export function commonsCaption(
  mapId: string,
  story: StoryView,
  id: CommonsId,
): CommonsCaption {
  const names = getMap(mapId).commonsNames;
  // The story counts both woods together.
  const name =
    id === "river" ? names.river : `${names.westWoods} and ${names.eastWoods}`;
  const first = story.points[0];
  const last = story.points.at(-1);
  const lines: string[] = [];
  if (first && last) {
    if (id === "river") {
      lines.push(`Fish: ${first.fish} → ${last.fish}`);
      lines.push(
        `Pollution: ${Math.round(first.riverPollution)} → ${Math.round(last.riverPollution)}`,
      );
    } else {
      lines.push(
        `Trees: ${first.trees} → ${last.trees}`,
        `Animals: ${first.animals} → ${last.animals}`,
      );
    }
  }
  const mine = story.moments.filter(
    (m) => (m.kind === "collapse" || m.kind === "recovery") && m.commons === id,
  );
  const collapses = mine.filter((m) => m.kind === "collapse");
  const firstCollapse = collapses[0];
  const lastMoment = mine.at(-1);
  for (const moment of firstCollapse ? [firstCollapse] : []) {
    if (moment.kind === "collapse")
      lines.push(
        `Collapsed in season ${moment.season}, with ${moment.takers} ${
          id === "river"
            ? moment.takers === 1
              ? "fishing dock"
              : "fishing docks"
            : moment.takers === 1
              ? "camp or lodge"
              : "camps and lodges"
        } working it`,
      );
  }
  if (collapses.length > 1)
    lines.push(`Collapsed ${collapses.length} times in all`);
  if (lastMoment?.kind === "recovery")
    lines.push(`Came back for good in season ${lastMoment.season}`);
  else if (lastMoment?.kind === "collapse")
    lines.push("Still collapsed at the end");
  return { name, lines };
}

// The woods whose story is bigger: the one that collapsed, or else the one
// that lost the most.
export function woodsToShow(story: StoryView): "westWoods" | "eastWoods" {
  const collapsed = story.moments.find(
    (m) =>
      m.kind === "collapse" &&
      (m.commons === "westWoods" || m.commons === "eastWoods"),
  );
  if (collapsed?.kind === "collapse")
    return collapsed.commons as "westWoods" | "eastWoods";
  return "westWoods";
}

// One shared project and what each city paid of it.
export interface Payment {
  id: ProjectView["id"];
  name: string;
  icon: string;
  done: boolean;
  progress: number;
  shares: { city: PublicCity; share: number }[];
  // Cities that paid nothing.
  none: PublicCity[];
}

// The class's shared projects that anyone paid into, with each city's
// share, biggest first.
export function payments(
  projects: readonly ProjectView[],
  cities: readonly PublicCity[],
): Payment[] {
  return projects
    .filter((p) => p.owner === null && p.shares.length > 0)
    .map((p) => {
      const shares = p.shares
        .map((s) => ({
          city: cities.find((c) => c.id === s.cityId),
          share: s.share,
        }))
        .filter((s): s is { city: PublicCity; share: number } =>
          Boolean(s.city && s.share > 0),
        );
      return {
        id: p.id,
        name: PROJECTS[p.id].name,
        icon: PROJECTS[p.id].icon,
        done: p.done,
        progress: p.progress,
        shares,
        none: cities.filter((c) => !shares.some((s) => s.city.id === c.id)),
      };
    });
}

// A commons' name inside a sentence: "the river", "the Cumberland River",
// "West Woods" (as the Town Crier writes them).
function inSentence(name: string): string {
  if (name.startsWith("The ")) return `the ${name.slice(4).toLowerCase()}`;
  return / River$/.test(name) ? `the ${name}` : name;
}

function plural(n: number, kind: BuildingKind): string {
  const def = BUILDINGS[kind];
  return `${n} ${n === 1 ? def.name.toLowerCase() : def.plural}`;
}

function list(items: string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

// A student's recap of their own city: what it chose, and how that fitted
// what happened to the valley. Only public facts and the city's own story.
export interface Recap {
  // The class's outcome in one line.
  valley: string;
  // How the city itself changed.
  city: string;
  // Its choices: research, policies, projects, buildings.
  choices: { label: string; text: string }[];
  // How its choices fitted the class's story, if they did.
  link: string | null;
}

export function cityRecap(game: Projection, cityId: CityId): Recap | null {
  const story = game.story;
  const city = game.cities.find((c) => c.id === cityId);
  if (!story || !city) return null;
  const first = story.points[0];
  const last = story.points.at(-1);
  const map = getMap(game.mapId);

  const valley =
    first && last
      ? `Region health went from ${first.health} to ${last.health} over ${game.season} ${
          game.season === 1 ? "season" : "seasons"
        }.`
      : "";
  const start = first?.cities[cityId];
  const cityLine = start
    ? `${city.name} grew from ${start.people} to ${city.population} people, and ended with ${city.happiness} happiness.`
    : `${city.name} ended with ${city.population} people and ${city.happiness} happiness.`;

  const choices: Recap["choices"] = [];
  const research = game.research.find((r) => r.cityId === cityId);
  const learned = [
    ...(research?.done ?? []),
    ...(research?.current ? [research.current.id] : []),
  ];
  const branches = [
    ...new Set(
      learned
        .map((id) => RESEARCH[id].branch)
        .filter((branch) => branch !== "civic"),
    ),
  ].map((branch) => RESEARCH_BRANCHES[branch].name);
  choices.push({
    label: "Research",
    text: learned.length
      ? `${branches.length ? `${list(branches)}: ` : ""}${list(learned.map((id) => RESEARCH[id].name))}`
      : "No ideas studied",
  });
  choices.push({
    label: "Policies at the end",
    text: city.policies.length
      ? list(city.policies.map((id) => CITY_POLICIES[id].name))
      : "None",
  });
  const paid = game.projects
    .map((p) => ({ p, mine: p.shares.find((s) => s.cityId === cityId) }))
    .filter(
      ({ p, mine }) =>
        (mine?.share ?? 0) > 0 && (p.owner === null || p.owner === cityId),
    )
    .map(({ p, mine }) =>
      p.owner === null
        ? `${PROJECTS[p.id].name} (${Math.round((mine?.share ?? 0) * 100)}% of it${p.done ? ", built" : ""})`
        : `${PROJECTS[p.id].name}${p.done ? " (built)" : ""}`,
    );
  choices.push({
    label: "Projects you paid into",
    text: paid.length ? list(paid) : "None",
  });
  const counts = new Map<BuildingKind, number>();
  for (const b of city.buildings)
    if (b.kind !== "hall") counts.set(b.kind, (counts.get(b.kind) ?? 0) + 1);
  choices.push({
    label: "Buildings",
    text: counts.size
      ? list([...counts].map(([kind, n]) => plural(n, kind)))
      : "Only the town hall",
  });

  // The class's story, and this city's part in it.
  let link: string | null = null;
  const collapse = story.moments.find(
    (m) => m.kind === "collapse" && (m.byCity[cityId] ?? 0) > 0,
  );
  const shared = game.projects.find(
    (p) => p.owner === null && p.done && p.shares.length,
  );
  if (collapse?.kind === "collapse") {
    const mine = collapse.byCity[cityId] ?? 0;
    const what =
      collapse.commons === "river"
        ? ["fishing dock", "fishing docks"]
        : ["camp or lodge", "camps and lodges"];
    link = `When ${inSentence(map.commonsNames[collapse.commons])} collapsed in season ${collapse.season}, ${mine} of the ${collapse.takers} ${what[1]} working it ${mine === 1 ? "was" : "were"} yours.`;
  } else if (shared) {
    const mine = shared.shares.find((s) => s.cityId === cityId)?.share ?? 0;
    link = mine
      ? `You paid ${Math.round(mine * 100)}% of the ${PROJECTS[shared.id].name}, which helps every city.`
      : `You paid nothing toward the ${PROJECTS[shared.id].name}, but it helps your city too.`;
  }
  return { valley, city: cityLine, choices, link };
}

// Chart layout -------------------------------------------------------------

// Rows for marker labels along the top of the chart, so labels never cover
// each other. Labels come most telling first; each goes in the first row
// where it overlaps no label already placed (with `gap` px around it), and
// one that fits in no row is left off the chart (-1). `x` is where a label
// starts and `width` how wide it is, in px.
export function markerRows(
  labels: readonly { x: number; width: number }[],
  rows: number,
  gap = 12,
): number[] {
  const taken: { from: number; to: number }[][] = Array.from(
    { length: rows },
    () => [],
  );
  return labels.map(({ x, width }) => {
    const from = x - gap;
    const to = x + width + gap;
    const row = taken.findIndex((spans) =>
      spans.every((s) => to <= s.from || from >= s.to),
    );
    if (row >= 0) taken[row]!.push({ from: x, to: x + width });
    return row;
  });
}

// Moves the lines' end labels apart so each is at least `gap` px from the
// next, keeping them as near their lines as it can and inside `[top,
// bottom]`. Returns the new y of each, in the given order.
export function spreadLabels(
  ys: readonly number[],
  gap: number,
  top: number,
  bottom: number,
): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const placed = order.map((o) => o.y);
  for (let k = 0; k < placed.length; k++) {
    placed[k] = Math.max(placed[k]!, k ? placed[k - 1]! + gap : top);
  }
  // Pushed off the bottom: shift back up.
  for (let k = placed.length - 1; k >= 0; k--) {
    const limit = k === placed.length - 1 ? bottom : placed[k + 1]! - gap;
    placed[k] = Math.min(placed[k]!, limit);
  }
  const out: number[] = [];
  order.forEach((o, k) => (out[o.i] = placed[k]!));
  return out;
}

// Each season's days, for the bands under the chart: a season ends when
// its Town Meeting closes (the story's meeting moments), or, for a moment
// the story no longer keeps, at the first sample of the next season.
export function seasonSpans(
  story: StoryView,
): { season: number; from: number; to: number }[] {
  const first = story.points[0];
  const last = story.points.at(-1);
  if (!first || !last) return [];
  const ends = new Map<number, number>();
  for (const p of story.points)
    if (p.season > first.season && !ends.has(p.season - 1))
      ends.set(p.season - 1, p.tick);
  for (const m of story.moments)
    if (m.kind === "meeting") ends.set(m.season, m.tick);
  const spans: { season: number; from: number; to: number }[] = [];
  let from = first.tick;
  for (let season = first.season; season <= last.season; season++) {
    const to = Math.min(ends.get(season) ?? last.tick, last.tick);
    spans.push({ season, from, to: Math.max(to, from) });
    from = Math.max(to, from);
  }
  return spans;
}

// "3 seasons together · 640 days in Nashville".
export function storySubtitle(game: Projection, story: StoryView): string {
  const days = story.points.at(-1)?.tick ?? game.tick;
  return `${finaleTitle(game.season)} · ${days} days in ${getMap(game.mapId).name}`;
}
