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
  type EventKind,
  type Good,
  type PolicyId,
} from "./content.ts";
import {
  housing,
  mapOf,
  marketProblem,
  offerProblem,
  regionHealth,
  placementProblem,
  takeProblem,
  upgradeAllPlan,
  upgradeCost,
  canAfford,
} from "./economy.ts";
import { landProblem, nextField } from "./land.ts";
import { momentFor } from "./moments.ts";
import { MAP_IDS, type CityId, type MapId } from "./map.ts";
import { CITY_POLICY_IDS, type CityPolicyId } from "./policies.ts";
import {
  PROJECT_MIN_PEOPLE,
  projectDone,
  projectOwner,
  projectRemaining,
  type ProjectId,
} from "./projects.ts";
import {
  RESEARCH_IDS,
  researchProblem,
  RESEARCH,
  type ResearchId,
} from "./research.ts";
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
  const next = nextField(city);
  if (free || !next || city.coins < next.cost) return null;
  return { type: "buyLand", payload: {} };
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
const GREEN_PATH: ResearchId[] = [
  "clean-kilns",
  "careful-harvest",
  "public-health",
  "solar-power",
  "night-school",
];
const INDUSTRY_PATH: ResearchId[] = ["steam-engines", "big-nets", "factories"];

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
    // Upgrades homes and farms with the copper it holds (goal rewards); it
    // never mines or buys copper.
    const upgrade = upgradeFirst(city, ["house", "farm"]);
    if (upgrade) return upgrade;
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

// Grabs everything it can and never stops a building. When its open land
// has no spot left for another dock, camp, lodge, mine or pit, it buys the
// next field (land.ts) to grab more.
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
  // Nowhere left to grab on its open land: buy more.
  const field = nextField(city);
  if (field && city.coins >= field.cost)
    return { type: "buyLand", payload: {} };
  if (city.goods.food < 5) {
    const farm = buildAnywhere(state, city, "farm");
    if (farm) return farm;
  }
  const idea = studyNext(state, city, INDUSTRY_PATH, 0);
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

// A real class, modelled on the 10-student class playtest: two students per
// city, each with a habit, acting now and then and choosing at random among
// what their habit does (seeded, so every game replays exactly). Nobody
// plans: a student builds what they fancy where it fits, taps the market,
// offers odd trades and answers some offers. This is the class the
// fairness and project targets are about; the sharing bots above are a
// class that plays well.
type Student = "greedy" | "builder" | "policy" | "projects" | "trader";
// The playtest's pairs, city by city in slot order.
const CLASS_PAIRS: readonly (readonly [Student, Student])[] = [
  ["greedy", "builder"],
  ["builder", "policy"],
  ["policy", "projects"],
  ["projects", "trader"],
  ["trader", "greedy"],
];
// Seeded random numbers (mulberry32).
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// The playtest's Market tab amounts and the Civic tab's "Give" steps.
const MARKET_AMOUNTS = [1, 5, 10];
const GIFT_STEP = { coins: 50, goods: 10 };
const TRADE_KEYS = ["coins", ...GOODS] as const;

// `rotate` moves every pair one city on, so each map position gets each
// pair of habits once in five games. `pace` is each student's chance of
// acting in a tick: 0.2 is the playtest at ×4 (a student acts every 2 to 4
// seconds and a tick is half a second).
function classroom(seed: number, rotate = 0, pace = 0.2): Strategy {
  const random = seeded(seed);
  const pick = <T>(items: readonly T[]): T =>
    items[Math.floor(random() * items.length)] as T;
  const buildRandom = (
    state: IdleState,
    city: CityState,
    kind: BuildableKind,
  ): Intent | null => {
    const map = mapOf(state);
    const spots = map
      .plotTiles(map.cityInfo(city.id))
      .filter(({ x, y }) => placementProblem(map, city, kind, x, y) === null);
    if (!spots.length) return null;
    const { x, y } = pick(spots);
    return { type: "build", payload: { kind, x, y } };
  };
  const tryBuild = (
    state: IdleState,
    city: CityState,
    kinds: readonly BuildableKind[],
  ) => buildRandom(state, city, pick(kinds));
  const market = (state: IdleState, city: CityState): Intent | null => {
    const amount = pick(MARKET_AMOUNTS);
    const good = pick(GOODS);
    const side = random() < 0.5 ? "sell" : "buy";
    const freeTrade = state.policies.includes("free-trade");
    if (marketProblem(city, state.market[good], good, amount, side, freeTrade))
      return null;
    return side === "sell"
      ? { type: "marketSell", payload: { good, amount } }
      : { type: "marketBuy", payload: { good, amount } };
  };
  const offer = (state: IdleState, city: CityState): Intent | null => {
    const to = pick(state.cityIds.filter((id) => id !== city.id));
    const give = pick(TRADE_KEYS);
    let want = pick(TRADE_KEYS);
    if (want === give)
      want = TRADE_KEYS[
        (TRADE_KEYS.indexOf(give) + 1) % TRADE_KEYS.length
      ] as Good;
    const giveBundle: Bundle = { [give]: 2 + Math.floor(random() * 8) };
    const getBundle: Bundle = { [want]: 1 + Math.floor(random() * 6) };
    const open = state.offers.filter(
      (o) => o.status === "open" && o.from === city.id,
    ).length;
    if (offerProblem(city, giveBundle, getBundle, open)) return null;
    return {
      type: "proposeTrade",
      payload: { to, give: giveBundle, get: getBundle },
    };
  };
  const upgradeSome = (city: CityState): Intent | null => {
    const below = city.buildings.filter(
      (b) => b.kind !== "hall" && b.level < 3,
    );
    if (!below.length) return null;
    const target = pick(below);
    const kind = target.kind as BuildableKind;
    if (random() < 0.5) {
      const plan = upgradeAllPlan(city, kind);
      if (
        below.filter((b) => b.kind === kind).length >= 2 &&
        plan.buildings.length
      )
        return { type: "upgradeAll", payload: { kind } };
    }
    return canAfford(city, upgradeCost(kind, target.level + 1))
      ? { type: "upgrade", payload: { buildingId: target.id } }
      : null;
  };
  const policy = (city: CityState): Intent => {
    const policyId = pick(CITY_POLICY_IDS);
    const on = !(city.cityPolicies ?? []).includes(policyId);
    return { type: "setCityPolicy", payload: { policyId, on } };
  };
  const study = (state: IdleState, city: CityState): Intent | null => {
    const id = RESEARCH_IDS.find(
      (idea) => researchProblem(state, city, idea) === null,
    );
    return id ? { type: "research", payload: { researchId: id } } : null;
  };
  const give = (state: IdleState, city: CityState): Intent | null => {
    if (city.population < PROJECT_MIN_PEOPLE) return null;
    const choices: Intent[] = [];
    for (const id of PROJECT_ORDER) {
      const owner = projectOwner(id, city.id);
      if (projectDone(state, id, owner)) continue;
      for (const [key, left] of Object.entries(
        projectRemaining(state, id, owner),
      )) {
        const have = key === "coins" ? city.coins : city.goods[key as Good];
        const step = key === "coins" ? GIFT_STEP.coins : GIFT_STEP.goods;
        const amount = Math.max(Math.min(step, left ?? 0, Math.floor(have)), 0);
        if (amount)
          choices.push({
            type: "contribute",
            payload: { projectId: id, give: { [key]: amount } },
          });
      }
    }
    return choices.length ? pick(choices) : null;
  };
  const act = (
    student: Student,
    state: IdleState,
    city: CityState,
  ): Intent | null => {
    const incoming = state.offers.find(
      (o) => o.status === "open" && o.to === city.id,
    );
    if (incoming) {
      const accept =
        random() < (student === "trader" ? 0.8 : 0.4) &&
        !takeProblem(city, incoming);
      return {
        type: accept ? "acceptTrade" : "declineTrade",
        payload: { offerId: incoming.id },
      };
    }
    const r = random();
    switch (student) {
      case "greedy": {
        const kinds: BuildableKind[] = [
          "fishing-dock",
          "lumber-camp",
          "hunting-lodge",
          "clay-pit",
          "copper-mine",
          "farm",
          "house",
        ];
        for (let i = kinds.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i + 1));
          [kinds[i], kinds[j]] = [
            kinds[j] as BuildableKind,
            kinds[i] as BuildableKind,
          ];
        }
        for (const kind of kinds.slice(0, 3)) {
          const built = buildRandom(state, city, kind);
          if (built) return built;
        }
        if (r < 0.3) return { type: "buyLand", payload: {} };
        return r < 0.5 ? market(state, city) : null;
      }
      case "builder": {
        if (r < 0.2) return upgradeSome(city);
        const built = tryBuild(state, city, [
          "farm",
          "house",
          "house",
          "park",
          "lumber-camp",
          "clay-pit",
        ]);
        if (built) return built;
        return r >= 0.9 ? { type: "buyLand", payload: {} } : null;
      }
      case "policy":
        if (r < 0.3) return policy(city);
        if (r < 0.6) {
          const idea = study(state, city);
          if (idea) return idea;
        }
        return tryBuild(state, city, [
          "farm",
          "house",
          "park",
          "fishing-dock",
          "clay-pit",
        ]);
      case "projects":
        if (r < 0.4) {
          const gift = give(state, city);
          if (gift) return gift;
        }
        return tryBuild(state, city, [
          "farm",
          "house",
          "lumber-camp",
          "clay-pit",
          "park",
        ]);
      case "trader":
        if (r < 0.4) return market(state, city);
        if (r < 0.7) return offer(state, city);
        return tryBuild(state, city, ["farm", "house", "fishing-dock"]);
    }
  };
  return (state, city) => {
    const slot = state.cityIds.indexOf(city.id);
    const pair = CLASS_PAIRS[(slot + rotate) % CLASS_PAIRS.length];
    for (const student of pair ?? []) {
      if (random() >= pace) continue;
      const intent = act(student, state, city);
      if (intent) return intent;
    }
    return null;
  };
}

// The playtest's teacher: River Protection, Forest Reserve and the Clean
// Air Act on the ballot at day 160, a drought at 300, a flood at 420, and
// the Shared Park Fund, Free Trade and Industry Limits at 480. A city votes
// yes three times in four, or one in three when a greedy student votes last.
function classTimeline(seed: number, rotate = 0): Timeline {
  const random = seeded(seed ^ 0x5eed);
  return {
    meetings: [
      { at: 160, rules: ["river-protection", "forest-reserve", "clean-air"] },
      { at: 480, rules: ["park-fund", "free-trade", "industry-limits"] },
    ],
    events: [
      { at: 300, kind: "drought" },
      { at: 420, kind: "flood" },
    ],
    vote: (state, city) => {
      const slot = state.cityIds.indexOf(city.id);
      const last = CLASS_PAIRS[(slot + rotate) % CLASS_PAIRS.length]?.[1];
      return random() < (last === "greedy" ? 1 / 3 : 3 / 4);
    },
  };
}

// A city's headline numbers at a moment in a game, for the balance report.
interface Checkpoint {
  tick: number;
  people: { mean: number; min: number };
  happiness: number;
  coins: number;
  regionHealth: number;
  buildings: number;
}

function checkpoint(state: IdleState): Checkpoint {
  const cities = state.cityIds.map((id) => state.cities[id] as CityState);
  const mean = (f: (c: CityState) => number) =>
    Math.round((cities.reduce((s, c) => s + f(c), 0) / cities.length) * 10) /
    10;
  return {
    tick: state.tick,
    people: {
      mean: mean((c) => c.population),
      min: Math.min(...cities.map((c) => c.population)),
    },
    happiness: mean((c) => c.happiness),
    coins: mean((c) => c.coins),
    regionHealth: regionHealth(state),
    buildings: mean((c) => c.buildings.length),
  };
}

// What the teacher does during a game: Town Meetings (each city votes on
// every rule on the ballot) and events, at set ticks.
interface Timeline {
  meetings: { at: number; rules: PolicyId[] }[];
  events: { at: number; kind: EventKind }[];
  vote: (state: IdleState, city: CityState, rule: PolicyId) => boolean;
}

function teach(state: IdleState, timeline: Timeline | undefined) {
  if (!timeline) return state;
  const apply = (actor: Parameters<typeof reduce>[1], intent: Intent) => {
    const result = reduce(state, actor, intent);
    if (!result.ok) throw new Error(result.error.message);
    checkCatalog(result.events);
    state = result.state;
  };
  for (const event of timeline.events)
    if (event.at === state.tick)
      apply(
        { kind: "teacher" },
        { type: "triggerEvent", payload: { kind: event.kind } },
      );
  for (const meeting of timeline.meetings) {
    if (meeting.at !== state.tick) continue;
    apply(
      { kind: "teacher" },
      { type: "startMeeting", payload: { policyIds: meeting.rules } },
    );
    for (const id of state.cityIds)
      for (const rule of meeting.rules)
        apply(
          { kind: "player", cityId: id },
          {
            type: "vote",
            payload: {
              policyId: rule,
              yes: timeline.vote(state, state.cities[id] as CityState, rule),
            },
          },
        );
    apply({ kind: "teacher" }, { type: "closeMeeting" });
    apply({ kind: "teacher" }, { type: "resume" });
  }
  return state;
}

function play(
  strategy: Strategy,
  ticks: number,
  mapId: MapId = "classic",
  policies: CityPolicyId[] = [],
  checkpoints: number[] = [],
  timeline?: Timeline,
) {
  let state = createGame(5, mapId);
  const start = reduce(state, { kind: "teacher" }, { type: "start" });
  if (!start.ok) throw new Error(start.error.message);
  state = start.state;
  checkCatalog(start.events);
  // Every city turns on the same policies at the start.
  for (const id of state.cityIds) {
    for (const policyId of policies) {
      const set = reduce(
        state,
        { kind: "player", cityId: id },
        { type: "setCityPolicy", payload: { policyId, on: true } },
      );
      if (!set.ok) throw new Error(set.error.message);
      state = set.state;
      checkCatalog(set.events);
    }
  }
  let riverCollapsed = false;
  let riverCollapsedAt: number | null = null;
  const log: Intent[] = [];
  const report: Checkpoint[] = [];

  // Upgrades and trades each city made, the coins its days brought in
  // (taxes less policy costs, plus goal rewards), and the river's lowest
  // point.
  const upgrades: Partial<Record<CityId, number>> = {};
  const income: Partial<Record<CityId, number>> = {};
  const trades = { proposed: 0, accepted: 0, expired: 0 };
  let lowestFish = Infinity;
  for (let t = 0; t < ticks; t++) {
    state = teach(state, timeline);
    for (const id of state.cityIds) {
      const city = state.cities[id] as CityState;
      const intent = strategy(state, city);
      if (!intent) continue;
      const result = reduce(state, { kind: "player", cityId: id }, intent);
      if (result.ok) {
        state = result.state;
        log.push(intent);
        checkCatalog(result.events);
        for (const event of result.events) {
          if (event.type === "building.upgraded")
            upgrades[id] = (upgrades[id] ?? 0) + 1;
          if (event.type === "building.upgraded_all")
            upgrades[id] =
              (upgrades[id] ?? 0) +
              ((event.payload as { count?: number }).count ?? 1);
          if (event.type === "trade.proposed") trades.proposed += 1;
          if (event.type === "trade.accepted") trades.accepted += 1;
        }
      }
    }
    const tick = reduce(state, { kind: "system" }, { type: "tick" });
    if (!tick.ok) throw new Error(tick.error.message);
    for (const id of state.cityIds)
      income[id] =
        (income[id] ?? 0) +
        (tick.state.cities[id] as CityState).coins -
        (state.cities[id] as CityState).coins;
    state = tick.state;
    checkCatalog(tick.events);
    trades.expired += tick.events.filter(
      (e) => e.type === "trade.expired",
    ).length;
    lowestFish = Math.min(lowestFish, state.commons.river.stocks.fish ?? 0);
    riverCollapsed ||= state.commons.river.collapsed;
    if (riverCollapsed && riverCollapsedAt === null)
      riverCollapsedAt = state.tick;
    if (checkpoints.includes(state.tick)) report.push(checkpoint(state));
    assertSane(state);
  }
  return {
    state,
    riverCollapsed,
    riverCollapsedAt,
    log,
    report,
    upgrades,
    income,
    trades,
    lowestFish,
  };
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

export const __play = play;
export const __strategies = {
  greedy: () => greedy,
  sustainable: () => sustainable,
  classroom,
  classTimeline,
  score: (s: IdleState) => score(s),
};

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

// City policies (policies.ts), each turned on in every city. Measured at
// tick 300, before the sharing bots start paying their spare coins into
// civic projects (which would hide what a policy does to coins), and the
// greedy river over a whole class period. Numbers in docs/IDLE-PROTOTYPE.md
// "City policies".
describe.each(MAP_IDS)("city policies on the %s map", (mapId) => {
  const average = (state: IdleState, value: (city: CityState) => number) =>
    state.cityIds.reduce(
      (sum, id) => sum + value(state.cities[id] as CityState),
      0,
    ) / state.cityIds.length;

  it("fishing limits keep a greedy class's river going far longer", () => {
    const plain = play(greedy, 900, mapId);
    const limited = play(greedy, 900, mapId, ["fishing-limits"]);
    expect(plain.riverCollapsedAt).not.toBeNull();
    expect(limited.riverCollapsedAt ?? 900).toBeGreaterThan(
      (plain.riverCollapsedAt ?? 0) * 1.8,
    );
  }, 60_000);

  it("a renewable subsidy cleans the air and river for coins", () => {
    const plain = play(sustainable, 300, mapId);
    const subsidy = play(sustainable, 300, mapId, ["renewable-subsidy"]);
    const pollution = (s: IdleState) => average(s, (c) => c.pollution);
    expect(pollution(subsidy.state)).toBeLessThan(pollution(plain.state));
    expect(subsidy.state.commons.river.pollution).toBeLessThan(
      plain.state.commons.river.pollution,
    );
    expect(average(subsidy.state, (c) => c.coins)).toBeLessThan(
      average(plain.state, (c) => c.coins),
    );
    // Cleaner, not crippled.
    expect(score(subsidy.state)).toBeGreaterThan(score(plain.state) * 0.8);
  });

  it("high taxes bring more coins and less happiness than low taxes", () => {
    const low = play(sustainable, 300, mapId, ["low-taxes"]);
    const high = play(sustainable, 300, mapId, ["high-taxes"]);
    // Coins brought in, not coins in hand: what a city has spent by tick
    // 300 (research, wood from the market) varies with when it could pay.
    const earned = (game: typeof low) =>
      Object.values(game.income).reduce((sum, coins) => sum + (coins ?? 0), 0);
    expect(earned(high)).toBeGreaterThan(earned(low) * 1.5);
    expect(average(high.state, (c) => c.happiness)).toBeLessThan(
      average(low.state, (c) => c.happiness) - 5,
    );
  });

  it("quiet nights make a calmer, happier city", () => {
    const plain = play(sustainable, 300, mapId);
    const quiet = play(sustainable, 300, mapId, ["quiet-nights"]);
    expect(average(quiet.state, (c) => c.happiness)).toBeGreaterThan(
      average(plain.state, (c) => c.happiness),
    );
  });
});

// One class period: 150 ticks is a 5-minute season at ×1, so 900 ticks is
// 30 minutes at ×1 (or an hour at ×2). The numbers are annotated on the
// test so a balance change can quote them before and after.
describe.each(MAP_IDS)("a class period on the %s map", (mapId) => {
  it("grows every sharing city and still punishes grabbing", async ({
    annotate,
  }) => {
    const marks = [150, 300, 450, 900];
    const shared = play(sustainable, 900, mapId, [], marks);
    const greedyGame = play(greedy, 900, mapId, [], marks);
    await annotate(
      JSON.stringify({
        sharing: shared.report,
        greedy: greedyGame.report,
        greedyRiverCollapsedAt: greedyGame.riverCollapsedAt,
      }),
    );
    const at = (game: typeof shared, tick: number) =>
      game.report.find((c) => c.tick === tick) as Checkpoint;
    // Every sharing city has grown by the end of the first season and keeps
    // growing through the period.
    expect(at(shared, 150).people.min).toBeGreaterThanOrEqual(8);
    expect(at(shared, 450).people.min).toBeGreaterThan(15);
    expect(at(shared, 900).people.min).toBeGreaterThanOrEqual(
      at(shared, 450).people.min,
    );
    // Grabbing empties the river inside the second season (the first
    // before land unlocking kept greedy cities on their home land, away
    // from most of the river), and the greedy class ends the period smaller
    // and sadder.
    expect(greedyGame.riverCollapsedAt).not.toBeNull();
    expect(greedyGame.riverCollapsedAt ?? Infinity).toBeLessThan(300);
    expect(at(greedyGame, 900).people.mean).toBeLessThan(
      at(shared, 900).people.mean / 2,
    );
    expect(at(greedyGame, 900).regionHealth).toBeLessThan(
      at(shared, 900).regionHealth,
    );
    // Two 900-tick games; slow shared CI machines need more than the default.
  }, 60_000);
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
// studying Green growth or Heavy industry. Industry makes more, so it pays
// for the water plant sooner; green keeps nature healthier.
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
    // 600 ticks: 20 minutes at ×1.
    for (const [path, top] of [
      [GREEN_PATH, "solar-power"],
      [INDUSTRY_PATH, "factories"],
    ] as const) {
      const { state } = play(sharing(path, 3), 600, mapId);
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

// Balance targets (docs/IDLE-PROTOTYPE.md §Balance targets), set after the
// 10-student playtest: every city can grow wherever it sits on the map,
// shared projects get built, copper reaches every city, and grabbing still
// loses (the greedy checks are in "a class period" above).
describe.each(MAP_IDS)("balance targets on the %s map", (mapId) => {
  it("a sharing class grows every city, upgrades and builds together", () => {
    const { state, upgrades } = play(sustainable, 900, mapId);
    const people = state.cityIds.map(
      (id) => (state.cities[id] as CityState).population,
    );
    // Fair wherever a city sits: none under 12, and the biggest at most
    // 2.5 times the smallest.
    expect(Math.min(...people)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...people)).toBeLessThanOrEqual(2.5 * Math.min(...people));
    // A shared project is built within the class period.
    expect(
      state.projects.some((p) => p.owner === null && p.completedTick !== null),
    ).toBe(true);
    // Copper reaches every city without a mine or the market (goal
    // rewards), enough for a few upgrades each.
    for (const id of state.cityIds)
      expect(upgrades[id] ?? 0, id).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it("a real class is fair to every spot on the map and builds a shared project", async ({
    annotate,
  }) => {
    // Ten games: each pair of habits plays each spot on the map twice.
    const games = 10;
    const people: Partial<Record<CityId, number[]>> = {};
    let built = 0;
    let upgrades = 0;
    for (let k = 0; k < games; k++) {
      const rotate = k % CLASS_PAIRS.length;
      const game = play(
        classroom(7 + k, rotate),
        900,
        mapId,
        [],
        [],
        classTimeline(7 + k, rotate),
      );
      const { state } = game;
      for (const id of state.cityIds)
        (people[id] ??= []).push((state.cities[id] as CityState).population);
      if (
        state.projects.some((p) => p.owner === null && p.completedTick !== null)
      )
        built += 1;
      for (const count of Object.values(game.upgrades)) upgrades += count ?? 0;
    }
    const mean = Object.fromEntries(
      Object.entries(people).map(([id, list]) => [
        id,
        Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10,
      ]),
    );
    await annotate(
      JSON.stringify({ people: mean, sharedBuilt: built, games, upgrades }),
    );
    const means = Object.values(mean);
    // Every spot on the map averages 12 people by tick 900, and the best
    // spot averages at most 2.5 times the worst.
    expect(Math.min(...means)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...means)).toBeLessThanOrEqual(2.5 * Math.min(...means));
    // A shared project gets built in at least half the classes.
    expect(built).toBeGreaterThanOrEqual(games / 2);
  }, 120_000);
});
