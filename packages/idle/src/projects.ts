// Civic projects: big builds that cities pay into over time. A town project
// (Library, Town Monument) belongs to one city; a shared project (Transit
// Line, Water Treatment Plant) is one build the whole class pays into, and
// its effect reaches every city, whoever paid. See docs/IDLE-PROTOTYPE.md
// §Civic projects.
//
// This file holds the numbers, the map sites and the effects. It doesn't
// import economy.ts, so economy.ts and tick.ts can call the effects.

import {
  BUILDINGS,
  MARKET,
  type BuildingKind,
  type Bundle,
} from "./content.ts";
import type { CityId, GameMap, MapId } from "./map.ts";
import type { CityState, IdleState, ProjectState } from "./types.ts";

export type ProjectId =
  "library" | "monument" | "transit-line" | "water-treatment";

// "city": each city builds its own. "shared": one for the whole class.
export type ProjectScope = "city" | "shared";

export interface ProjectDef {
  name: string;
  icon: string;
  scope: ProjectScope;
  blurb: string;
  // What it does once finished, in plain words.
  effect: string;
  // For a shared project, the price for a class of 5 cities (sharedCost).
  cost: Bundle;
}

// The projects, in display order: the city's own first.
export const PROJECTS: Record<ProjectId, ProjectDef> = {
  library: {
    name: "Library",
    icon: "📚",
    scope: "city",
    blurb: "A place to learn new skills.",
    effect: "Every workplace in your city makes 10% more.",
    cost: { coins: 200, wood: 30, clay: 20 },
  },
  monument: {
    name: "Town Monument",
    icon: "🗽",
    scope: "city",
    blurb: "A grand statue in your town square. It costs a lot.",
    effect: "+6 happiness in your city.",
    cost: { coins: 500, clay: 60, copper: 10 },
  },
  "transit-line": {
    name: "Transit Line",
    icon: "🚋",
    scope: "shared",
    blurb: "A tram that links every city, so fewer people drive.",
    effect: "Every city's pollution clears faster: 8% a day instead of 5%.",
    cost: { coins: 900, wood: 80, clay: 60 },
  },
  "water-treatment": {
    name: "Water Treatment Plant",
    icon: "💧",
    scope: "shared",
    blurb: "Cleans the water before it goes back into the river.",
    effect:
      "The river cleans itself twice as fast, and farm runoff no longer reaches it.",
    cost: { coins: 800, wood: 40, clay: 100 },
  },
};

export const PROJECT_IDS = Object.keys(PROJECTS) as ProjectId[];

// A city may pay into projects once it has this many people.
export const PROJECT_MIN_PEOPLE = 10;
// Shared prices are set for this many cities and scale with the class.
export const PROJECT_CLASS_SIZE = 5;
// The Library's boost to every workplace's output in its city.
export const LIBRARY_OUTPUT = 0.1;
// The Town Monument's happiness.
export const MONUMENT_HAPPINESS = 6;
// Share of a city's pollution that clears each tick with the Transit Line
// (POLLUTION_DECAY without it).
export const TRANSIT_POLLUTION_DECAY = 0.08;
// The Water Treatment Plant multiplies how fast the river cleans itself.
export const TREATMENT_RIVER_DECAY = 2;

// Where each shared project is built on each map: open land beside the
// river or between the cities, outside every city's fence.
export const SHARED_SITES: Record<
  MapId,
  Record<"transit-line" | "water-treatment", { x: number; y: number }>
> = {
  classic: {
    "water-treatment": { x: 7, y: 8 },
    "transit-line": { x: 9, y: 10 },
  },
  nashville: {
    "water-treatment": { x: 10, y: 10 },
    "transit-line": { x: 6, y: 10 },
  },
};

// A named part of a number, so the game can explain it ("Library +10%").
export interface Modifier {
  source: string;
  amount: number;
}

// What a project costs in this game: town projects always cost the same;
// shared ones scale with the number of cities (2 cities pay 2/5).
export function projectCost(
  state: Pick<IdleState, "cityIds">,
  id: ProjectId,
): Bundle {
  const def = PROJECTS[id];
  if (def.scope === "city") return def.cost;
  const scale =
    Math.min(state.cityIds.length, PROJECT_CLASS_SIZE) / PROJECT_CLASS_SIZE;
  const cost: Bundle = {};
  for (const [key, amount] of Object.entries(def.cost)) {
    cost[key as keyof Bundle] = Math.ceil((amount ?? 0) * scale);
  }
  return cost;
}

// Coins plus goods at the market's base prices: how big a payment or a cost
// is, for progress bars and each city's share.
export function bundleValue(bundle: Bundle): number {
  let value = 0;
  for (const [key, amount] of Object.entries(bundle)) {
    value +=
      (amount ?? 0) *
      (key === "coins" ? 1 : MARKET.base[key as keyof typeof MARKET.base]);
  }
  return value;
}

// The owner a project's record is kept under: the city for a town project,
// null for a shared one.
export function projectOwner(id: ProjectId, cityId: CityId): CityId | null {
  return PROJECTS[id].scope === "city" ? cityId : null;
}

// The project's record, or undefined while nobody has paid into it. Older
// saves have no projects at all.
export function findProject<P extends Pick<ProjectState, "id" | "owner">>(
  state: { projects: readonly P[] },
  id: ProjectId,
  owner: CityId | null,
): P | undefined {
  return (state.projects ?? []).find(
    (project) => project.id === id && project.owner === owner,
  );
}

// What the effects need to know about projects. Projections have it too, so
// the browser can explain a number with the same code.
export interface ProjectsDone {
  projects: readonly Pick<ProjectState, "id" | "owner" | "completedTick">[];
}

// True once the project is finished. For a town project, pass its city.
export function projectDone(
  state: ProjectsDone,
  id: ProjectId,
  owner: CityId | null = null,
): boolean {
  return (findProject(state, id, owner)?.completedTick ?? null) !== null;
}

// How much is still to pay, key by key.
export function projectRemaining(
  state: Pick<IdleState, "projects" | "cityIds">,
  id: ProjectId,
  owner: CityId | null,
): Bundle {
  const paid = findProject(state, id, owner)?.paid ?? {};
  const remaining: Bundle = {};
  for (const [key, amount] of Object.entries(projectCost(state, id))) {
    const left = (amount ?? 0) - (paid[key as keyof Bundle] ?? 0);
    if (left > 0) remaining[key as keyof Bundle] = left;
  }
  return remaining;
}

// From 0 to 1: the share of the project's value paid so far.
export function projectProgress(
  state: Pick<IdleState, "projects" | "cityIds">,
  id: ProjectId,
  owner: CityId | null,
): number {
  const total = bundleValue(projectCost(state, id));
  const left = bundleValue(projectRemaining(state, id, owner));
  return total ? Math.round(((total - left) / total) * 100) / 100 : 1;
}

// Where the construction site is. Shared projects use SHARED_SITES. Each
// city's town projects go on the nearest open land just outside its fence;
// cities claim tiles in slot order, so sites never overlap and are the same
// on every device.
export function projectSite(
  map: GameMap,
  id: ProjectId,
  owner: CityId | null,
): { x: number; y: number } {
  if (PROJECTS[id].scope === "shared")
    return SHARED_SITES[map.id][id as "transit-line" | "water-treatment"];
  const sites = townSites(map);
  return sites.get(`${owner}:${id}`) ?? { x: 0, y: 0 };
}

const TOWN_PROJECTS = PROJECT_IDS.filter((id) => PROJECTS[id].scope === "city");
const siteCache = new Map<MapId, Map<string, { x: number; y: number }>>();

function townSites(map: GameMap): Map<string, { x: number; y: number }> {
  const cached = siteCache.get(map.id);
  if (cached) return cached;
  const taken = new Set(
    Object.values(SHARED_SITES[map.id]).map(({ x, y }) => `${x},${y}`),
  );
  const onLandmark = (x: number, y: number) =>
    map.landmarks.some(
      (l) => x >= l.x && x < l.x + l.width && y >= l.y && y < l.y + l.height,
    );
  const open = map.tiles.filter(
    (tile) =>
      tile.kind === "grass" &&
      !map.cityAt(tile.x, tile.y) &&
      !onLandmark(tile.x, tile.y),
  );
  const sites = new Map<string, { x: number; y: number }>();
  for (const projectId of TOWN_PROJECTS) {
    for (const city of map.cities) {
      const { plot, hall } = city;
      // Distance from the fence first, then from the hall, then grid order.
      const fence = (x: number, y: number) =>
        Math.max(
          plot.x - x,
          x - (plot.x + plot.width - 1),
          plot.y - y,
          y - (plot.y + plot.height - 1),
          0,
        );
      const best = open
        .filter((tile) => !taken.has(`${tile.x},${tile.y}`))
        .sort(
          (a, b) =>
            fence(a.x, a.y) - fence(b.x, b.y) ||
            Math.hypot(a.x - hall.x, a.y - hall.y) -
              Math.hypot(b.x - hall.x, b.y - hall.y) ||
            a.y - b.y ||
            a.x - b.x,
        )[0];
      if (!best) continue;
      taken.add(`${best.x},${best.y}`);
      sites.set(`${city.id}:${projectId}`, { x: best.x, y: best.y });
    }
  }
  siteCache.set(map.id, sites);
  return sites;
}

// Output boosts from finished projects for a workplace in this city.
export function projectOutputModifiers(
  state: ProjectsDone,
  cityId: CityId | undefined,
  kind: BuildingKind,
): Modifier[] {
  if (!cityId || !BUILDINGS[kind].workers) return [];
  return projectDone(state, "library", cityId)
    ? [{ source: PROJECTS.library.name, amount: LIBRARY_OUTPUT }]
    : [];
}

// Happiness reasons from finished projects, for the city's list.
export function projectHappiness(
  state: Pick<IdleState, "projects">,
  city: Pick<CityState, "id">,
): { label: string; value: number }[] {
  return projectDone(state, "monument", city.id)
    ? [{ label: PROJECTS.monument.name, value: MONUMENT_HAPPINESS }]
    : [];
}

// Share of a city's pollution that clears each tick.
export function pollutionDecay(
  state: Pick<IdleState, "projects">,
  base: number,
): number {
  return projectDone(state, "transit-line") ? TRANSIT_POLLUTION_DECAY : base;
}

// How much faster the river cleans itself, and whether farm runoff still
// reaches it.
export function riverCare(state: Pick<IdleState, "projects">): {
  decay: number;
  runoff: number;
} {
  return projectDone(state, "water-treatment")
    ? { decay: TREATMENT_RIVER_DECAY, runoff: 0 }
    : { decay: 1, runoff: 1 };
}
