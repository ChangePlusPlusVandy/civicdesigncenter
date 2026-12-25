// Whole-game simulations with bot cities. They check the rules never break
// (no negative stocks), replay exactly, and that the balance teaches the
// lesson: overusing the commons loses to sharing it.

import { describe, expect, it } from "vitest";
import { catalogProblem } from "./catalog.ts";
import {
  BUILDABLE,
  GOODS,
  type BuildableKind,
  type Bundle,
} from "./content.ts";
import {
  housing,
  mapOf,
  placementProblem,
  upgradeCost,
  canAfford,
} from "./economy.ts";
import { landProblem, nextField } from "./land.ts";
import { momentFor } from "./moments.ts";
import { MAP_IDS, type CityId, type MapId } from "./map.ts";
import {
  PROJECT_MIN_PEOPLE,
  projectDone,
  projectOwner,
  projectRemaining,
  type ProjectId,
} from "./projects.ts";
import { researchProblem, RESEARCH, type ResearchId } from "./research.ts";
import { createGame, reduce } from "./rules.ts";
import type { CityState, GameEvent, IdleState, Intent } from "./types.ts";

type Strategy = (state: IdleState, city: CityState) => Intent | null;

function count(city: CityState, kind: BuildableKind): number {
  return city.buildings.filter((b) => b.kind === kind).length;
}

function buildAnywhere(
  state: IdleState,
  city: CityState,
  kind: BuildableKind,
): Intent | null {
  const map = mapOf(state);
  const tile = map
    .plotTiles(map.cityInfo(city.id))
    .find(({ x, y }) => placementProblem(map, city, kind, x, y) === null);
  return tile
    ? { type: "build", payload: { kind, x: tile.x, y: tile.y } }
    : null;
}

function upgradeFirst(city: CityState, kinds: BuildableKind[]): Intent | null {
  const target = city.buildings.find(
    (b) =>
      b.level < 3 &&
      kinds.includes(b.kind as BuildableKind) &&
      canAfford(city, upgradeCost(b.kind as BuildableKind, b.level + 1)),
  );
  return target
    ? { type: "upgrade", payload: { buildingId: target.id } }
    : null;
}

// Pays spare coins and goods into civic projects: the river's plant first,
// then the city's library, the tram and the monument. Keeps 200 coins and
// 40 of each good back, to keep growing and studying.
const PROJECT_ORDER: ProjectId[] = [
  "water-treatment",
  "library",
  "transit-line",
  "monument",
];
function chipIn(state: IdleState, city: CityState): Intent | null {
  if (city.population < PROJECT_MIN_PEOPLE) return null;
  for (const id of PROJECT_ORDER) {
    const owner = projectOwner(id, city.id);
    if (projectDone(state, id, owner)) continue;
    const gift: Bundle = {};
    for (const [key, left] of Object.entries(
      projectRemaining(state, id, owner),
    )) {
      const spare =
        key === "coins"
          ? city.coins - 200
          : city.goods[key as keyof CityState["goods"]] - 40;
      const amount = Math.min(left ?? 0, Math.floor(spare));
      if (amount >= 1) gift[key as keyof Bundle] = amount;
    }
    if (Object.keys(gift).length)
      return { type: "contribute", payload: { projectId: id, give: gift } };
  }
  return null;
}

// Buys the next field of land when every open tile is taken.
function expand(state: IdleState, city: CityState): Intent | null {
  const map = mapOf(state);
  const free = map
    .plotTiles(map.cityInfo(city.id))
    .some(
      ({ x, y }) =>
        !landProblem(map, city, x, y) &&
        !city.buildings.some((b) => b.x === x && b.y === y),
    );
  const next = nextField(map, city);
  if (free || !next || city.coins < next.cost) return null;
  return { type: "buyLand", payload: { field: next.field } };
}

// The next idea on the list the city may study now, if any.
function nextIdea(
  state: IdleState,
  city: CityState,
  path: ResearchId[],
): ResearchId | undefined {
  return path.find((id) => researchProblem(state, city, id) === null);
}

// Studies the next idea on its list when it can spare the coins.
function studyNext(
  state: IdleState,
  city: CityState,
  path: ResearchId[],
  reserve: number,
): Intent | null {
  const next = nextIdea(state, city, path);
  if (!next || city.coins < RESEARCH[next].cost + reserve) return null;
  return { type: "research", payload: { researchId: next } };
}
// The two branches with the same civic ideas in the same places, so that a
// difference between them comes from the branch alone.
const GREEN_PATH: ResearchId[] = [
  "clean-kilns",
  "careful-harvest",
  "public-health",
  "solar-power",
  "night-school",
];
const INDUSTRY_PATH: ResearchId[] = [
  "steam-engines",
  "big-nets",
  "public-health",
  "factories",
  "night-school",
];
const NO_CIVIC = INDUSTRY_PATH.filter((id) => RESEARCH[id].branch !== "civic");

// Grows steadily, runs extractors only while nature is healthy, builds parks.
// `path` is the research it follows; it saves for ideas up to tier
// `saveFor` before paying into projects.
const sharing =
  (path: ResearchId[], saveFor = 2): Strategy =>
  (state, city) => {
    const fish = state.commons.river.stocks.fish ?? 0;
    const dock = city.buildings.find((b) => b.kind === "fishing-dock");
    // Rest the dock while the river recovers.
    if (dock && dock.running === fish < 100) {
      if (dock.running || fish > 130) {
        return { type: "toggle", payload: { buildingId: dock.id } };
      }
    }
    const land = expand(state, city);
    if (land) return land;
    if (city.population >= housing(city) - 1) {
      const house = buildAnywhere(state, city, "house");
      if (house) return house;
    }
    // Cities without woods (like Blue) have to buy their wood.
    if (city.goods.wood < 15 && city.coins > 60) {
      return { type: "marketBuy", payload: { good: "wood", amount: 15 } };
    }
    if (count(city, "farm") < 1 + Math.floor(city.population / 5)) {
      const farm = buildAnywhere(state, city, "farm");
      if (farm) return farm;
    }
    if (count(city, "lumber-camp") < 1) {
      const camp = buildAnywhere(state, city, "lumber-camp");
      if (camp) return camp;
    }
    if (count(city, "fishing-dock") < 1 && fish > 120) {
      const dock = buildAnywhere(state, city, "fishing-dock");
      if (dock) return dock;
    }
    if (count(city, "clay-pit") < 1) {
      const pit = buildAnywhere(state, city, "clay-pit");
      if (pit) return pit;
    }
    if (city.pollution > 3 || count(city, "park") < 1) {
      const park = buildAnywhere(state, city, "park");
      if (park) return park;
    }
    const idea = studyNext(state, city, path, 20);
    if (idea) return idea;
    // Saves up for the next idea before paying into projects.
    const next = nextIdea(state, city, path);
    const saving = next !== undefined && RESEARCH[next].tier <= saveFor;
    const gift = saving ? null : chipIn(state, city);
    if (gift) return gift;
    if (city.goods.wood > 120)
      return { type: "marketSell", payload: { good: "wood", amount: 20 } };
    return null;
  };
const sustainable = sharing(GREEN_PATH);

// Grabs everything it can and never stops a building.
const greedy: Strategy = (state, city) => {
  if (city.population >= housing(city) - 1) {
    const house = buildAnywhere(state, city, "house");
    if (house) return house;
  }
  for (const kind of [
    "fishing-dock",
    "lumber-camp",
    "hunting-lodge",
    "copper-mine",
    "clay-pit",
  ] as const) {
    const intent = buildAnywhere(state, city, kind);
    if (intent) return intent;
  }
  if (city.goods.food < 5) {
    const farm = buildAnywhere(state, city, "farm");
    if (farm) return farm;
  }
  const idea = studyNext(state, city, NO_CIVIC, 0);
  if (idea) return idea;
  if (city.coins > 80 && city.goods.copper < 8) {
    return { type: "marketBuy", payload: { good: "copper", amount: 8 } };
  }
  return upgradeFirst(city, [
    "fishing-dock",
    "lumber-camp",
    "hunting-lodge",
    "copper-mine",
  ]);
};

function play(strategy: Strategy, ticks: number, mapId: MapId = "classic") {
  let state = createGame(5, mapId);
  const start = reduce(state, { kind: "teacher" }, { type: "start" });
  if (!start.ok) throw new Error(start.error.message);
  state = start.state;
  checkCatalog(start.events);
  let riverCollapsed = false;
  const log: Intent[] = [];

  for (let t = 0; t < ticks; t++) {
    for (const id of state.cityIds) {
      const city = state.cities[id] as CityState;
      const intent = strategy(state, city);
      if (!intent) continue;
      const result = reduce(state, { kind: "player", cityId: id }, intent);
      if (result.ok) {
        state = result.state;
        log.push(intent);
        checkCatalog(result.events);
      }
    }
    const tick = reduce(state, { kind: "system" }, { type: "tick" });
    if (!tick.ok) throw new Error(tick.error.message);
    state = tick.state;
    checkCatalog(tick.events);
    riverCollapsed ||= state.commons.river.collapsed;
    assertSane(state);
  }
  return { state, riverCollapsed, log };
}

// Every event a whole game emits matches the catalog (EVT-010).
function checkCatalog(events: GameEvent[]) {
  for (const event of events)
    expect(catalogProblem(event, "accepted")).toBeNull();
}

function assertSane(state: IdleState) {
  for (const id of state.cityIds) {
    const city = state.cities[id as CityId] as CityState;
    expect(city.coins).toBeGreaterThanOrEqual(0);
    for (const good of GOODS)
      expect(city.goods[good]).toBeGreaterThanOrEqual(0);
    expect(city.population).toBeGreaterThanOrEqual(1);
    expect(city.happiness).toBeGreaterThanOrEqual(0);
    expect(city.happiness).toBeLessThanOrEqual(100);
  }
  for (const commons of Object.values(state.commons)) {
    for (const stock of Object.values(commons.stocks))
      expect(stock).toBeGreaterThanOrEqual(0);
  }
  for (const good of GOODS)
    expect(state.market[good]).toBeGreaterThanOrEqual(0);
}

// Population weighted by how happy people are: a city of happy people beats a
// big miserable one.
function score(state: IdleState): number {
  return state.cityIds.reduce((sum, id) => {
    const city = state.cities[id] as CityState;
    return sum + city.population * (city.happiness / 100);
  }, 0);
}

describe.each(MAP_IDS)("simulation on the %s map", (mapId) => {
  it("replays exactly from the same actions", () => {
    const a = play(sustainable, 120, mapId);
    const b = play(sustainable, 120, mapId);
    expect(b.state).toEqual(a.state);
    expect(b.log).toEqual(a.log);
  });

  it("has a legal spot for every building kind on the starting map", () => {
    const start = createGame(5, mapId);
    const map = mapOf(start);
    for (const kind of BUILDABLE) {
      const somewhere = start.cityIds.some((id) => {
        const city = start.cities[id] as CityState;
        const rich = {
          ...start,
          cities: {
            ...start.cities,
            [id]: {
              ...city,
              coins: 999,
              goods: { food: 99, wood: 99, clay: 99, copper: 99 },
            },
          },
        };
        return map
          .plotTiles(map.cityInfo(id))
          .some(
            ({ x, y }) =>
              placementProblem(
                map,
                rich.cities[id] as CityState,
                kind,
                x,
                y,
              ) === null,
          );
      });
      expect(somewhere, kind).toBe(true);
    }
  });

  it("grabbing everything empties the river in the first season", () => {
    // The home land has the cells beside the river, so a class can overfish
    // from the start and see it in the first season report.
    // A 5-minute season is about 150 ticks at ×1.
    expect(play(greedy, 150, mapId).riverCollapsed).toBe(true);
  });

  it("grabbing everything empties the river; sharing it wins over a full game", () => {
    const greedyGame = play(greedy, 450, mapId);
    const sharedGame = play(sustainable, 450, mapId);

    expect(greedyGame.riverCollapsed).toBe(true);
    expect(sharedGame.riverCollapsed).toBe(false);
    expect(score(sharedGame.state)).toBeGreaterThan(score(greedyGame.state));
    // Sharing isn't just fairer: those cities thrive.
    const shared = sharedGame.state.cityIds.map(
      (id) => (sharedGame.state.cities[id] as CityState).population,
    );
    expect(Math.min(...shared)).toBeGreaterThan(15);
  });
});

// Civic projects are a late-game sink: a sharing class that saves up
// finishes both shared projects and its libraries within 600 ticks (20
// minutes at ×1), after its cities have grown (docs/IDLE-PROTOTYPE.md
// §Civic projects).
describe.each(MAP_IDS)("civic projects on the %s map", (mapId) => {
  it("a sharing class builds both shared projects in a class period", () => {
    const { state } = play(sustainable, 600, mapId);
    const done = (id: ProjectId, owner: CityId | null = null) =>
      state.projects.find((p) => p.id === id && p.owner === owner)
        ?.completedTick ?? null;
    const plant = done("water-treatment");
    const tram = done("transit-line");
    expect(plant).not.toBeNull();
    expect(tram).not.toBeNull();
    // Not a first-minute purchase: cities grow first.
    expect(plant).toBeGreaterThan(200);
    const libraries = state.cityIds.filter(
      (id) => done("library", id) !== null,
    );
    expect(libraries.length).toBeGreaterThanOrEqual(2);
  });

  it("free riders build nothing, and the river still collapses", () => {
    const { state, riverCollapsed } = play(greedy, 450, mapId);
    expect(state.projects).toEqual([]);
    expect(riverCollapsed).toBe(true);
  });
});

// Research (docs/IDLE-PROTOTYPE.md §Research): the same sharing class,
// studying Green growth or Heavy industry and the same civic ideas. Industry
// makes more, so it pays for the water plant sooner; green keeps nature
// healthier.
describe.each(MAP_IDS)("research on the %s map", (mapId) => {
  const done = (state: IdleState, id: ProjectId) =>
    state.projects.find((p) => p.id === id && p.owner === null)
      ?.completedTick ?? Infinity;
  const health = (state: IdleState) => state.regionHistory.at(-1)?.health ?? 0;

  it("industry builds sooner; green keeps nature healthier", () => {
    const green = play(sharing(GREEN_PATH), 600, mapId);
    const industry = play(sharing(INDUSTRY_PATH), 600, mapId);
    expect(green.riverCollapsed).toBe(false);
    expect(industry.riverCollapsed).toBe(false);
    expect(done(industry.state, "water-treatment")).toBeLessThan(
      done(green.state, "water-treatment"),
    );
    expect(health(green.state)).toBeGreaterThan(health(industry.state) + 5);
    // Both classes learned the same civic ideas, so the branch is the only
    // difference between them.
    const civic = (state: IdleState) =>
      state.cityIds.map((id) =>
        state.research[id]?.done.filter((r) => RESEARCH[r].branch === "civic"),
      );
    expect(civic(industry.state)).toEqual(civic(green.state));
    // Every city got past tier 1 of its branch within the period.
    for (const [game, idea] of [
      [green, "careful-harvest"],
      [industry, "big-nets"],
    ] as const) {
      for (const id of game.state.cityIds)
        expect(game.state.research[id]?.done, `${id} ${idea}`).toContain(idea);
    }
  });

  it("a class that saves for research reaches tier 3 in a class period", () => {
    for (const [path, top] of [
      [GREEN_PATH, "solar-power"],
      [INDUSTRY_PATH, "factories"],
    ] as const) {
      const { state } = play(sharing(path, 3), 450, mapId);
      const learned = state.cityIds.filter((id) =>
        state.research[id]?.done.includes(top),
      );
      expect(learned.length, top).toBeGreaterThanOrEqual(2);
    }
  });
});

// Moments (docs/IDLE-PROTOTYPE.md §Moments) are a small bonus, never needed:
// a team that taps every one gains a little and grows about the same.
describe.each(MAP_IDS)("moments on the %s map", (mapId) => {
  it("tapping every moment helps a little, and skipping them costs little", () => {
    const tapper: Strategy = (state, city) => {
      const moment = momentFor(state, city);
      return moment
        ? { type: "tapMoment", payload: { startTick: moment.startTick } }
        : sustainable(state, city);
    };
    const tapped = play(tapper, 600, mapId);
    const skipped = play(sustainable, 600, mapId);
    const taps = tapped.log.filter((i) => i.type === "tapMoment").length;
    // About one moment per city every 90 ticks: 6 or 7 each in 600 ticks.
    expect(taps).toBeGreaterThanOrEqual(5 * 5);
    expect(taps).toBeLessThanOrEqual(5 * 7);
    for (const id of tapped.state.cityIds) {
      const a = (tapped.state.cities[id] as CityState).population;
      const b = (skipped.state.cities[id] as CityState).population;
      expect(Math.abs(a - b), id).toBeLessThanOrEqual(3);
    }
  });
});
