// The Town Crier: a local news feed written from what just happened in the
// game. Pure and deterministic: the same states and events always give the
// same stories, and the wording is picked by a hash of the day and the
// story, never by chance.
//
// Every story says why it happened, and uses only what every audience may
// see (REQ-108): city names, buildings, people, happiness, pollution, the
// river and woods, events and meeting results. Never coins, goods, trade
// offers or anyone's name. Residents quoted are roles ("a Germantown
// fisher"), never people.

import {
  BUILDINGS,
  COLLAPSED,
  COMMONS,
  EVENTS,
  GOALS,
  GROWTH_MIN_HAPPINESS,
  POLICIES,
  RECOVERED,
  RIVER_DRIFT,
  type BuildingKind,
  type EventKind,
  type GoalId,
  type PolicyId,
} from "./content.ts";
import {
  buildingRates,
  commonsHealth,
  happinessFactors,
  mapOf,
  regionHealth,
  regrowth,
  round3,
} from "./economy.ts";
import type { CityId, CommonsId, GameMap } from "./map.ts";
import { CITY_POLICIES, coveredBy, type CityPolicyId } from "./policies.ts";
import { PROJECTS, riverCare, type ProjectId } from "./projects.ts";
import { RESEARCH, RESEARCH_BRANCHES, type ResearchId } from "./research.ts";
import type {
  Building,
  CityState,
  GameEvent,
  IdleState,
  MeetingResult,
} from "./types.ts";

// What a story is about, for its icon.
export type NewsTopic =
  | "game"
  | "meeting"
  | "event"
  | "nature"
  | "river"
  | "pollution"
  | "mood"
  | "goal"
  | "build"
  | "rest"
  | "trade"
  | "project"
  | "research"
  | "policy";

// One story in the feed.
export interface NewsItem {
  // Unique in a game: the day and the story's key.
  id: string;
  tick: number;
  season: number;
  topic: NewsTopic;
  tone: "good" | "bad" | "info";
  // Stories with the same key wait NEWS.cooldown days between them.
  key: string;
  city?: CityId;
  commons?: CommonsId;
  headline: string;
  // The cause, in one or two plain sentences.
  why: string;
  // What a resident says, attributed to a role, never a name.
  quote?: string;
}

// How the feed is limited, so a busy class doesn't flood it.
export const NEWS = {
  // Stories the game keeps; older ones drop off.
  keep: 30,
  // Stories each screen gets: the most any of them shows.
  send: 6,
  // Most stories one action or tick can add; the most important go first.
  perUpdate: 3,
  // Days before a story with the same key can run again.
  cooldown: 90,
  // A city's pollution crossing these upward makes the news...
  cityPollution: [10, 20],
  // ...and so does falling back under this.
  cityClean: 5,
  // The same for the river's pollution.
  riverPollution: [10, 20],
  riverClean: 5,
  // A stock (fish, trees, animals) falling under these shares of its cap.
  stockShares: [0.5, 0.25],
  // Region health falling under these.
  regionHealth: [50, 25],
  // A city's happiness falling under this (people stop moving in).
  unhappy: GROWTH_MIN_HAPPINESS,
  // A city's trade count reaching these (the first is a goal).
  tradeMilestones: [3, 5, 10],
} as const;

interface Draft {
  priority: number;
  key: string;
  topic: NewsTopic;
  tone: NewsItem["tone"];
  city?: CityId;
  commons?: CommonsId;
  headline: string;
  why: string;
  quote?: string;
}

// The stories one change to the game makes: what `events` say happened
// between `before` and `after`, and any line the numbers crossed. At most
// NEWS.perUpdate, skipping keys that ran in the last NEWS.cooldown days.
export function writeNews(
  before: IdleState,
  after: IdleState,
  events: GameEvent[],
): NewsItem[] {
  const ctx = context(before, after);
  const drafts: Draft[] = [];
  for (const event of events) drafts.push(...fromEvent(ctx, event));
  drafts.push(
    ...commonsStories(ctx, events),
    ...riverStories(ctx, events),
    ...regionStories(ctx),
    ...cityStories(ctx),
  );

  // Keys still waiting. The feed covers games saved before newsKeys.
  const recent = new Set<string>();
  for (const item of before.news ?? [])
    if (after.tick - item.tick < NEWS.cooldown) recent.add(item.key);
  for (const [key, tick] of Object.entries(before.newsKeys ?? {}))
    if (after.tick - tick < NEWS.cooldown) recent.add(key);
  const chosen: NewsItem[] = [];
  // Stable sort: equal priorities keep the order they were written in.
  for (const draft of [...drafts].sort((a, b) => b.priority - a.priority)) {
    if (chosen.length >= NEWS.perUpdate) break;
    if (recent.has(draft.key)) continue;
    recent.add(draft.key);
    const { priority: _priority, ...item } = draft;
    chosen.push({
      ...item,
      id: `${after.tick}-${draft.key}`,
      tick: after.tick,
      season: after.season,
    });
  }
  return chosen;
}

// The state with this change's stories added to its feed. A city policy
// switched again while its story is recent changes that story in place: the
// feed keeps saying what is true now, and switching back and forth can't push
// other news out.
export function addNews(
  before: IdleState,
  after: IdleState,
  events: GameEvent[],
): IdleState {
  const fresh = writeNews(before, after, events);
  const ctx = context(before, after);
  const switched = new Map(
    events
      .filter((event) => event.type === "city.policy_changed")
      .flatMap((event) => fromEvent(ctx, event))
      .map((draft) => [draft.key, draft]),
  );
  if (!fresh.length && !switched.size) return after;
  const newsKeys: Record<string, number> = {};
  for (const [key, tick] of Object.entries(after.newsKeys ?? {}))
    if (after.tick - tick < NEWS.cooldown) newsKeys[key] = tick;
  const news = (after.news ?? []).map((item) => {
    const draft = switched.get(item.key);
    if (!draft || after.tick - item.tick >= NEWS.cooldown) return item;
    newsKeys[item.key] = after.tick;
    return {
      ...item,
      tick: after.tick,
      season: after.season,
      headline: draft.headline,
      why: draft.why,
    };
  });
  for (const item of fresh) newsKeys[item.key] = item.tick;
  return { ...after, news: [...news, ...fresh].slice(-NEWS.keep), newsKeys };
}

// ---------------------------------------------------------------------------
// Shared lookups

interface Context {
  before: IdleState;
  after: IdleState;
  map: GameMap;
  city: (id: CityId) => string;
  // A seeded choice: the same day and key always pick the same entry.
  pick: <T>(key: string, options: readonly T[]) => T;
}

function context(before: IdleState, after: IdleState): Context {
  const map = mapOf(after);
  return {
    before,
    after,
    map,
    city: (id) => map.cities.find((c) => c.id === id)?.name ?? id,
    pick: (key, options) =>
      options[hash(`${after.tick}|${key}`) % options.length] as never,
  };
}

// FNV-1a: a small, stable string hash.
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// "1 farm", "3 farms".
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

// "A and B", "A, B and C".
function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

// "a farmer", "an East Nashville parent".
function a(text: string): string {
  return `${/^[AEIOUaeiou]/.test(text) ? "an" : "a"} ${text}`;
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// A short, friendly number: whole numbers when large, one decimal when small.
function num(value: number): string {
  const rounded =
    Math.abs(value) >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return String(rounded);
}

const NOUNS: Partial<Record<BuildingKind, [string, string]>> = {
  house: ["block of houses", "blocks of houses"],
  park: ["park", "parks"],
  farm: ["farm", "farms"],
  "fishing-dock": ["fishing dock", "fishing docks"],
  "lumber-camp": ["lumber camp", "lumber camps"],
  "hunting-lodge": ["hunting lodge", "hunting lodges"],
  "clay-pit": ["clay pit", "clay pits"],
  "copper-mine": ["copper mine", "copper mines"],
};

function noun(kind: BuildingKind, n = 1): string {
  const [one, many] = NOUNS[kind] ?? [
    BUILDINGS[kind].name.toLowerCase(),
    BUILDINGS[kind].name.toLowerCase(),
  ];
  return n === 1 ? one : many;
}

// How a commons is named mid-sentence: "the Cumberland River", "the river"
// (for a map that calls it "The River"), "Shelby Bottoms".
function place(map: GameMap, id: CommonsId): string {
  const name = map.commonsNames[id];
  if (name.startsWith("The ")) return `the ${name.slice(4).toLowerCase()}`;
  return / River$/.test(name) ? `the ${name}` : name;
}

const STOCK_WORDS: Record<string, [string, string]> = {
  fish: ["fish", "fish"],
  wood: ["tree", "trees"],
  animals: ["animal", "animals"],
};

function stockWord(stock: string, n = 2): string {
  const [one, many] = STOCK_WORDS[stock] ?? [stock, stock];
  return n === 1 ? one : many;
}

// "about 1 tree", "about 2.5 fish".
function about(n: number, stock: string): string {
  return `about ${num(n)} ${stockWord(stock, Number(num(n)))}`;
}

// "on the river", "in Shelby Bottoms".
function at(map: GameMap, id: CommonsId): string {
  return `${id === "river" ? "on" : "in"} ${place(map, id)}`;
}

// The building kind that takes this stock, such as fishing docks for fish.
function takerKind(stock: string): BuildingKind | undefined {
  return (Object.keys(BUILDINGS) as BuildingKind[]).find(
    (kind) => BUILDINGS[kind].takes?.stock === stock,
  );
}

function cityStates(state: IdleState): CityState[] {
  return state.cityIds
    .map((id) => state.cities[id])
    .filter((city): city is CityState => city !== undefined);
}

// True when a building worked on the last tick, or was just built or started.
// One that is switched on but has no workers, or nothing left to take, makes
// and pollutes nothing.
function working(building: Building): boolean {
  return building.running && building.status === "ok";
}

// Working buildings drawing on one stock of one commons, and how much they
// take per day between them.
function takers(
  state: IdleState,
  commons: CommonsId,
  stock: string,
): { count: number; perDay: number; byCity: Map<CityId, number> } {
  let n = 0;
  let perDay = 0;
  const byCity = new Map<CityId, number>();
  for (const city of cityStates(state)) {
    for (const building of city.buildings) {
      if (!working(building) || BUILDINGS[building.kind].takes?.stock !== stock)
        continue;
      const takes = buildingRates(state, building).takes;
      if (takes?.commons !== commons) continue;
      n += 1;
      perDay += takes.amount;
      byCity.set(city.id, (byCity.get(city.id) ?? 0) + 1);
    }
  }
  return { count: n, perDay: round3(perDay), byCity };
}

// The most a stock can regrow in a day under today's rules: when it is half
// full and nothing is polluted.
function bestRegrowth(
  state: IdleState,
  commons: CommonsId,
  stock: string,
): number {
  const cap = COMMONS[commons].stocks[stock]?.cap ?? 0;
  return round3(regrowth(state, commons, stock, cap / 2, 1));
}

function share(state: IdleState, commons: CommonsId, stock: string): number {
  const cap = COMMONS[commons].stocks[stock]?.cap ?? 1;
  return (state.commons[commons].stocks[stock] ?? 0) / cap;
}

// The city with the most of something, ties to the first in game order.
function top(byCity: Map<CityId, number>): CityId | undefined {
  let best: CityId | undefined;
  let most = 0;
  for (const [id, n] of byCity) {
    if (n > most) {
      best = id;
      most = n;
    }
  }
  return best;
}

const COMMONS_IDS: CommonsId[] = ["river", "westWoods", "eastWoods"];

// ---------------------------------------------------------------------------
// Stories from logged events

function fromEvent(ctx: Context, event: GameEvent): Draft[] {
  const { after, map } = ctx;
  const p = event.payload;
  switch (event.type) {
    case "game.started":
      return [gameStarted(ctx)];
    case "meeting.closed":
      return meetingStories(ctx, p as unknown as MeetingResult);
    case "event.triggered":
      return [eventStory(ctx, p.kind as EventKind)];
    case "commons.collapsed": {
      const id = p.commons as CommonsId;
      const stocks = Object.keys(COMMONS[id].stocks);
      const empty =
        stocks.find((s) => share(after, id, s) < COLLAPSED) ??
        stocks[0] ??
        "fish";
      const kind = takerKind(empty);
      // From the day before: some may have found nothing left on this one.
      const using = takers(ctx.before, id, empty).count;
      const towns = map
        .citiesBordering(id)
        .filter((c) => after.cities[c])
        .map(ctx.city);
      return [
        {
          priority: 85,
          key: `collapsed:${id}`,
          topic: "nature",
          tone: "bad",
          commons: id,
          headline: ctx.pick(`collapsed:${id}`, [
            `${capital(place(map, id))} is used up`,
            `No ${stockWord(empty)} left to take ${at(map, id)}`,
            empty === "fish"
              ? `${capital(place(map, id))} is fished out`
              : `${capital(place(map, id))} has been stripped bare`,
          ]),
          why:
            `${kind && using ? `${count(using, noun(kind), noun(kind, 2))} took` : "Towns took"} ` +
            `${stockWord(empty)} faster than they could grow back. Nothing can ` +
            `be taken until it regrows to ${Math.round(RECOVERED * 100)}%, and ` +
            `${list(towns)} ${towns.length === 1 ? "loses" : "each lose"} 10 happiness until then.`,
          quote: ctx.pick(`collapsed-quote:${id}`, [
            `"We should have slowed down sooner," says ${a(towns[0] ?? "local")} resident.`,
            `"It will take a long time to come back," says a park ranger.`,
          ]),
        },
      ];
    }
    case "commons.recovered": {
      const id = p.commons as CommonsId;
      const stock = Object.keys(COMMONS[id].stocks)[0] ?? "fish";
      const kind = takerKind(stock);
      return [
        {
          priority: 80,
          key: `recovered:${id}`,
          topic: "nature",
          tone: "good",
          commons: id,
          headline: ctx.pick(`recovered:${id}`, [
            `${capital(place(map, id))} has grown back`,
            `Life returns to ${place(map, id)}`,
          ]),
          why: `It regrew past ${Math.round(RECOVERED * 100)}% of what it can hold, so ${kind ? noun(kind, 2) : "buildings"} there can work again.`,
        },
      ];
    }
    case "goal.achieved":
      return event.city ? [goalStory(ctx, event.city, p.goal as GoalId)] : [];
    case "building.built":
      return event.city
        ? buildStory(ctx, event.city, p.building as Building)
        : [];
    case "building.toggled":
      return event.city && p.after === false
        ? restStory(ctx, event.city, p.buildingId as string)
        : [];
    // Civic projects, research and city policies are public: every
    // audience's projection shows them.
    case "project.completed":
      return [
        projectStory(ctx, p.projectId as ProjectId, p.owner as CityId | null),
      ];
    case "research.started":
      return event.city
        ? [researchStory(ctx, event.city, p.researchId as ResearchId)]
        : [];
    case "city.policy_changed":
      return event.city
        ? [
            policyStory(
              ctx,
              event.city,
              p.policyId as CityPolicyId,
              p.after === true,
            ),
          ]
        : [];
    default:
      return [];
  }
}

// An effect written for the city's own students, said about that city.
function inCity(ctx: Context, cityId: CityId, effect: string): string {
  return effect.replace("your city", ctx.city(cityId));
}

function projectStory(
  ctx: Context,
  id: ProjectId,
  owner: CityId | null,
): Draft {
  const def = PROJECTS[id];
  const key = `project:${id}:${owner ?? "all"}`;
  return {
    priority: 75,
    key,
    topic: "project",
    tone: "good",
    city: owner ?? undefined,
    headline: owner
      ? ctx.pick(key, [
          `${ctx.city(owner)} opens its ${def.name}`,
          `Ribbon cut on the ${ctx.city(owner)} ${def.name}`,
        ])
      : ctx.pick(key, [
          `The towns finish the ${def.name} together`,
          `The shared ${def.name} is open`,
        ]),
    why: owner
      ? `The town paid the last of its price. ${inCity(ctx, owner, def.effect)}`
      : `The towns paid the last of its price together. ${def.effect}`,
  };
}

function researchStory(ctx: Context, cityId: CityId, id: ResearchId): Draft {
  const def = RESEARCH[id];
  const key = `research:${cityId}:${id}`;
  return {
    priority: 40,
    key,
    topic: "research",
    tone: "info",
    city: cityId,
    headline: ctx.pick(key, [
      `${ctx.city(cityId)} starts studying ${def.name}`,
      `${ctx.city(cityId)} bets on ${def.name}`,
    ]),
    why: `It's on the ${RESEARCH_BRANCHES[def.branch].name} path. What it brings once learned: ${inCity(ctx, cityId, def.effect)}`,
  };
}

// What each city policy does, said about another town, and what is left of it
// while a Town Meeting rule already does the same (coveredBy).
const POLICY_NEWS: Record<
  CityPolicyId,
  { why: string; covered?: (rule: string) => string }
> = {
  "renewable-subsidy": {
    why: "While the town pays for cleaner machines, its clay pits and copper mines pollute less.",
    covered: (rule) =>
      `${rule} already cleans up mines and pits in every town, so this changes nothing for now.`,
  },
  "quiet-nights": {
    why: "Machines stop at night: people are happier, but its clay pits and copper mines make less.",
    covered: (rule) =>
      `Machines stop at night, so people are happier. ${rule} already slows mines and pits in every town.`,
  },
  "fishing-limits": {
    why: "Its docks catch less, so the river the towns share recovers faster.",
    covered: (rule) =>
      `${rule} already limits docks in every town, so this changes nothing for now.`,
  },
  "low-taxes": { why: "The town collects less, and people are happier." },
  "high-taxes": { why: "The town collects more, and people are grumpier." },
};

function policyStory(
  ctx: Context,
  cityId: CityId,
  id: CityPolicyId,
  on: boolean,
): Draft {
  const def = CITY_POLICIES[id];
  const { why, covered } = POLICY_NEWS[id];
  const rule = coveredBy(ctx.after, id);
  const key = `policy:${cityId}:${id}`;
  return {
    priority: 35,
    key,
    topic: "policy",
    tone: "info",
    city: cityId,
    headline: on
      ? `${ctx.city(cityId)} turns on ${def.name}`
      : `${ctx.city(cityId)} drops ${def.name}`,
    why: !on
      ? `${def.name} no longer applies there.`
      : rule && covered
        ? covered(POLICIES[rule].name)
        : why,
  };
}

function gameStarted(ctx: Context): Draft {
  const { map, after } = ctx;
  return {
    priority: 95,
    key: "game-started",
    topic: "game",
    tone: "info",
    headline: ctx.pick("game-started", [
      `${after.cityIds.length} towns open for business`,
      `A new year begins for ${after.cityIds.length} towns`,
    ]),
    why: `They share ${place(map, "river")}, ${place(map, "westWoods")} and ${place(map, "eastWoods")}. Fish and trees taken by one town are gone for the others until they grow back.`,
  };
}

function meetingStories(ctx: Context, result: MeetingResult): Draft[] {
  const drafts: Draft[] = result.passed.map((id: PolicyId) => {
    const tally = result.tally[id] ?? { yes: 0, no: 0 };
    return {
      priority: 100,
      key: `passed:${result.season}:${id}`,
      topic: "meeting" as const,
      tone: "info" as const,
      headline: ctx.pick(`passed:${id}`, [
        `Town Meeting passes ${POLICIES[id].name}, ${tally.yes} to ${tally.no}`,
        `${POLICIES[id].name} is now the law, ${count(tally.yes, "vote", "votes")} to ${tally.no}`,
      ]),
      why: POLICIES[id].summary,
    };
  });
  if (result.failed.length) {
    const names = result.failed.map((id) => POLICIES[id].name);
    drafts.push({
      priority: 99,
      key: `failed:${result.season}`,
      topic: "meeting",
      tone: "info",
      headline: `Town Meeting turns down ${list(names)}`,
      why:
        result.failed.length === 1
          ? "It didn't get more yes votes than no votes (a tie doesn't pass), so that rule doesn't change."
          : "None of them got more yes votes than no votes (a tie doesn't pass), so those rules don't change.",
    });
  }
  return drafts;
}

function eventStory(ctx: Context, kind: EventKind): Draft {
  const { map } = ctx;
  const info = EVENTS[kind];
  const river = place(map, "river");
  const stories: Partial<Record<EventKind, Omit<Draft, "priority" | "key">>> = {
    drought: {
      topic: "event",
      tone: "bad",
      headline: ctx.pick("drought", [
        "Dry spell hits the region's farms",
        "No rain in sight: drought arrives",
      ]),
      why: `Farms grow half as much food for the next ${info.ticks} days.`,
      quote: `"The corn is coming up short this year," says a farmer.`,
    },
    festival: {
      topic: "event",
      tone: "good",
      headline: ctx.pick("festival", [
        "Festival week starts across the region",
        "Music in the streets: the festival is on",
      ]),
      why: `Every town is 15 happier for the next ${info.ticks} days.`,
    },
    flood: {
      topic: "event",
      tone: "bad",
      headline: `Flood sweeps down ${river}`,
      why: `The water washed ${river} clean, but riverside towns lost up to 10 food each.`,
      quote: `"At least the water looks clear now," says a fisher.`,
    },
  };
  const story = stories[kind] ?? {
    topic: "event" as const,
    tone: "info" as const,
    headline: info.name,
    why: info.summary,
  };
  // Teachers set events off rarely, so each one gets its own story.
  return { priority: 90, key: `event:${kind}:${ctx.after.tick}`, ...story };
}

function goalStory(ctx: Context, cityId: CityId, goal: GoalId): Draft {
  const { after } = ctx;
  const name = ctx.city(cityId);
  const city = after.cities[cityId];
  const base = {
    priority: 70,
    key: `goal:${cityId}:${goal}`,
    topic: "goal" as const,
    tone: "good" as const,
    city: cityId,
  };
  switch (goal) {
    case "first-farm":
      return {
        ...base,
        headline: ctx.pick(base.key, [
          `${name} plants its first farm`,
          `First harvest coming in ${name}`,
        ]),
        why: "Farms grow food, and fed people let a town grow.",
      };
    case "ten-people":
    case "twenty-people": {
      const people = goal === "ten-people" ? 10 : 20;
      return {
        ...base,
        headline: ctx.pick(base.key, [
          `${name} grows to ${people} people`,
          `${people} people now call ${name} home`,
        ]),
        why: "New families move in when there are free homes, enough food and happy neighbors.",
      };
    }
    case "first-park":
      return {
        ...base,
        headline: ctx.pick(base.key, [
          `${name} cheers its new park`,
          `${name} opens its first park`,
        ]),
        why: "Parks make people happier and clean up a little pollution.",
        quote: ctx.pick(`${base.key}:quote`, [
          `"Finally, somewhere to play," says ${a(name)} kid.`,
          `"I eat lunch there every day now," says ${a(name)} shopkeeper.`,
        ]),
      };
    case "level-three": {
      const building = city?.buildings.find((b) => b.level >= 3);
      return {
        ...base,
        headline: building
          ? `${name} upgrades ${a(noun(building.kind))} to level 3`
          : `${name} reaches level 3`,
        why: "Upgrades take copper, and a level 3 building makes three times as much.",
      };
    }
    case "first-trade":
      return {
        ...base,
        headline: ctx.pick(base.key, [
          `${name} makes its first trade`,
          `${name} shakes hands on its first deal`,
        ]),
        why: "Trading lets a town swap what it has extra for what its land can't make.",
      };
    case "happy-city": {
      const reasons = city
        ? happinessFactors(after, city)
            .filter((f) => f.value > 0 && PUBLIC_REASONS[f.label])
            .map((f) => PUBLIC_REASONS[f.label] as string)
        : [];
      return {
        ...base,
        headline: ctx.pick(base.key, [
          `${name} is one of the happiest towns around`,
          `Smiles all around in ${name}`,
        ]),
        why: reasons.length
          ? `Happiness reached 80. Residents point to ${list(reasons)}.`
          : "Happiness reached 80.",
      };
    }
    case "clean-city":
      return {
        ...base,
        headline: `${name} grows without the smoke`,
        why: `It has ${count((city?.buildings.length ?? 1) - 1, "building", "buildings")} besides the town hall and still keeps pollution under 5.`,
      };
    default: {
      // A goal added later still gets a plain story.
      const id: string = goal;
      const info: { name: string; hint: string } | undefined =
        GOALS[id as GoalId];
      return {
        ...base,
        headline: `${name} reaches a goal: ${info?.name ?? id}`,
        why: info?.hint ?? "",
      };
    }
  }
}

// Positive happiness reasons any audience may hear about. "Plenty of food"
// is left out: it would tell other cities what a city holds.
const PUBLIC_REASONS: Record<string, string> = {
  Parks: "its parks",
  Festival: "the festival",
  "Shared Park Fund": "the Shared Park Fund",
};

function buildStory(ctx: Context, cityId: CityId, building: Building): Draft[] {
  const { after, map } = ctx;
  const name = ctx.city(cityId);
  const stock = BUILDINGS[building.kind].takes?.stock;
  if (stock) {
    const commons = buildingRates(after, building).takes?.commons;
    if (!commons) return [];
    const use = takers(after, commons, stock);
    const best = bestRegrowth(after, commons, stock);
    const over = use.perDay > best;
    return [
      {
        priority: 40,
        key: `build:${commons}:${building.kind}`,
        topic: "build",
        tone: over ? "bad" : "info",
        city: cityId,
        commons,
        headline: `${name} opens ${a(noun(building.kind))} ${at(map, commons)}`,
        why:
          `That makes ${count(use.count, noun(building.kind), noun(building.kind, 2))} taking ` +
          `${about(use.perDay, stock)} a day. ${capital(place(map, commons))} can regrow ` +
          `${about(best, stock)} a day at best${over ? ", so it will shrink." : "."}`,
      },
    ];
  }
  if (building.kind === "copper-mine") {
    return [
      {
        priority: 40,
        key: `build:${cityId}:copper-mine`,
        topic: "build",
        tone: "info",
        city: cityId,
        headline: ctx.pick(`mine:${cityId}`, [
          `${name} digs a copper mine`,
          `New copper mine opens in ${name}`,
        ]),
        why: "Copper pays for upgrades, but mines make more pollution than anything else.",
        quote: `"Good jobs, but I hope they keep the dust down," says ${a(name)} parent.`,
      },
    ];
  }
  return [];
}

function restStory(ctx: Context, cityId: CityId, buildingId: string): Draft[] {
  const { after, map } = ctx;
  const building = after.cities[cityId]?.buildings.find(
    (b) => b.id === buildingId,
  );
  const stock = building && BUILDINGS[building.kind].takes?.stock;
  if (!building || !stock) return [];
  const commons = buildingRates(after, building).takes?.commons;
  if (!commons) return [];
  const pct = Math.floor(share(after, commons, stock) * 100);
  const name = ctx.city(cityId);
  return [
    {
      priority: 45,
      key: `rest:${cityId}`,
      topic: "rest",
      tone: "good",
      city: cityId,
      commons,
      headline: ctx.pick(`rest:${cityId}`, [
        `${name} rests ${a(noun(building.kind))} to let ${place(map, commons)} recover`,
        `${name} gives ${place(map, commons)} a break`,
      ]),
      why: `${capital(place(map, commons))} has ${pct}% of the ${stockWord(stock)} it can hold. Taking less now lets it grow back faster.`,
    },
  ];
}

// ---------------------------------------------------------------------------
// Stories from numbers crossing a line

function commonsStories(ctx: Context, events: GameEvent[]): Draft[] {
  const { before, after, map } = ctx;
  const drafts: Draft[] = [];
  for (const id of COMMONS_IDS) {
    // A collapse or recovery tells its own story.
    if (
      events.some(
        (e) =>
          (e.type === "commons.collapsed" || e.type === "commons.recovered") &&
          e.payload.commons === id,
      )
    )
      continue;
    for (const stock of Object.keys(COMMONS[id].stocks)) {
      const was = share(before, id, stock);
      const now = share(after, id, stock);
      const crossed = NEWS.stockShares
        .filter((t) => was >= t && now < t)
        .at(-1);
      const back = was < 0.5 && now >= 0.5 && !after.commons[id].collapsed;
      if (crossed === undefined && !back) continue;

      const kind = takerKind(stock);
      const use = takers(after, id, stock);
      const best = bestRegrowth(after, id, stock);
      const where = place(map, id);
      const word = stockWord(stock);

      if (crossed !== undefined && kind && use.count > 0) {
        const pct = Math.floor(now * 100);
        const busiest = top(use.byCity);
        const town = busiest ? ctx.city(busiest) : undefined;
        const key = `low:${id}:${stock}:${crossed}`;
        drafts.push({
          priority: 65,
          key,
          topic: "nature",
          tone: "bad",
          commons: id,
          headline: ctx.pick(key, [
            `${capital(word)} are getting scarce in ${where}`,
            `${capital(where)} is down to ${pct}% of its ${word}`,
            ...(town && stock === "fish"
              ? [`${town} fishers say the catch keeps getting smaller`]
              : []),
          ]),
          why:
            `${count(use.count, noun(kind), noun(kind, 2))} ${use.count === 1 ? "takes" : "take"} ${about(use.perDay, stock)} a day. ` +
            (use.perDay > best
              ? `That's more than ${where} can regrow, even at its best (${about(best, stock)} a day).`
              : id === "river" &&
                  after.commons.river.pollution >= NEWS.riverPollution[0]
                ? "Dirty water makes fish grow back more slowly, so even that is too many right now."
                : `${capital(where)} regrows less when it is low, so even that is too many right now.`),
          quote: QUOTES_LOW[stock]
            ? ctx
                .pick(`${key}:quote`, QUOTES_LOW[stock])
                .replace("{a town}", a(town ?? "local"))
            : undefined,
        });
        continue;
      }

      if (back && kind) {
        const key = `back:${id}:${stock}`;
        drafts.push({
          priority: 64,
          key,
          topic: "nature",
          tone: "good",
          commons: id,
          headline: ctx.pick(key, [
            `${capital(word)} are coming back to ${where}`,
            `${capital(where)} is half full of ${word} again`,
          ]),
          why: `With ${use.count ? count(use.count, noun(kind), noun(kind, 2)) : `no ${noun(kind, 2)}`} at work, the ${word} are growing back faster than they are taken.`,
        });
      }
    }
  }
  return drafts;
}

const QUOTES_LOW: Record<string, string[]> = {
  fish: [
    `"We row out farther every morning," says {a town} fisher.`,
    `"The nets come up lighter every day," says {a town} fisher.`,
  ],
  wood: [
    `"You can see right through the woods now," says a hiker.`,
    `"We walk farther for every load," says {a town} woodcutter.`,
  ],
  animals: [
    `"We hardly see deer tracks anymore," says {a town} hunter.`,
    `"The woods are so quiet now," says a hiker.`,
  ],
};

function riverStories(ctx: Context, events: GameEvent[]): Draft[] {
  const { before, after, map } = ctx;
  // The flood story covers a river washed clean.
  if (events.some((e) => e.type === "event.triggered")) return [];
  const was = before.commons.river.pollution;
  const now = after.commons.river.pollution;
  const river = place(map, "river");
  const banks = map.citiesBordering("river").filter((id) => after.cities[id]);

  const crossed = NEWS.riverPollution.filter((t) => was < t && now >= t).at(-1);
  if (crossed !== undefined) {
    // Where the dirt comes from: smoke drifting in from each riverside
    // town, or runoff from farms on the bank.
    const drift = new Map<CityId, number>();
    const care = riverCare(after);
    let runoff = 0;
    let farms = 0;
    for (const id of banks) {
      const city = after.cities[id] as CityState;
      drift.set(id, city.pollution * RIVER_DRIFT);
      for (const building of city.buildings) {
        const rates = working(building)
          ? buildingRates(after, building)
          : undefined;
        if (rates?.riverPollution && care.runoff) {
          runoff += rates.riverPollution;
          farms += 1;
        }
      }
    }
    const smokiest = [...drift.entries()].sort((a, b) => b[1] - a[1])[0];
    const smoke = [...drift.values()].reduce((s, v) => s + v, 0);
    const cause =
      runoff > smoke && farms
        ? `Runoff from ${count(farms, "farm", "farms")} on the riverbank washes into the water.`
        : smokiest
          ? `Smoke from riverside towns drifts into the water, most of all from ${ctx.city(smokiest[0])} (pollution ${Math.round((after.cities[smokiest[0]] as CityState).pollution)}).`
          : "Pollution is drifting into the water.";
    const fishers = banks.find((id) =>
      (after.cities[id] as CityState).buildings.some(
        (b) => b.kind === "fishing-dock",
      ),
    );
    const town = ctx.city(fishers ?? banks[0] ?? after.cityIds[0] ?? "red");
    const key = `river-dirty:${crossed}`;
    return [
      {
        priority: 60,
        key,
        topic: "river",
        tone: "bad",
        commons: "river",
        headline: ctx.pick(key, [
          `${town} fishers say ${river} smells worse this week`,
          `${capital(river)} is getting dirtier`,
          `Murky water in ${river}`,
        ]),
        why: `${cause} Dirty water makes fish grow back more slowly.`,
        quote: ctx.pick(`${key}:quote`, [
          `"I won't let my dog swim in it anymore," says ${a(town)} resident.`,
          `"The water used to be clear down to the rocks," says ${a(town)} fisher.`,
        ]),
      },
    ];
  }

  if (was >= NEWS.riverClean && now < NEWS.riverClean) {
    return [
      {
        priority: 59,
        key: "river-clean",
        topic: "river",
        tone: "good",
        commons: "river",
        headline: ctx.pick("river-clean", [
          `${capital(river)} is running clearer`,
          `Good news for fish: ${river} is cleaner`,
        ]),
        why: after.policies.includes("river-protection")
          ? `Its pollution fell under ${NEWS.riverClean}. River Protection makes it clean itself twice as fast.`
          : `Its pollution fell under ${NEWS.riverClean}: less is drifting in than the river washes away each day.`,
      },
    ];
  }
  return [];
}

function regionStories(ctx: Context): Draft[] {
  const { before, after, map } = ctx;
  const was = regionHealth(before);
  const now = regionHealth(after);
  const crossed = NEWS.regionHealth.filter((t) => was >= t && now < t).at(-1);
  const weakest =
    crossed === undefined
      ? undefined
      : COMMONS_IDS.map((id) => ({
          id,
          health: commonsHealth(after, id),
        })).sort((a, b) => a.health - b.health)[0];
  if (crossed !== undefined && weakest) {
    const crisis = crossed <= 25;
    return [
      {
        priority: 75,
        key: `region-low:${crossed}`,
        topic: "nature",
        tone: "bad",
        commons: weakest.id,
        headline: crisis
          ? "Nature in the region is in crisis"
          : `Region health falls to ${now}%`,
        why:
          `The weakest place is ${place(map, weakest.id)}, at ${weakest.health}%.` +
          (crisis ? " Every town loses 10 happiness until it recovers." : ""),
      },
    ];
  }
  if (was < 50 && now >= 50) {
    return [
      {
        priority: 74,
        key: "region-back",
        topic: "nature",
        tone: "good",
        headline: `Region health is back to ${now}%`,
        why: "The river and woods are regrowing faster than towns are using them.",
      },
    ];
  }
  return [];
}

// Pollution, happiness and trade milestones for each city.
function cityStories(ctx: Context): Draft[] {
  const { before, after } = ctx;
  const drafts: Draft[] = [];
  for (const city of cityStates(after)) {
    const old = before.cities[city.id];
    if (!old) continue;
    const name = ctx.city(city.id);

    const up = NEWS.cityPollution
      .filter((t) => old.pollution < t && city.pollution >= t)
      .at(-1);
    if (up !== undefined) drafts.push(smokeStory(ctx, city, up));
    else if (old.pollution >= NEWS.cityClean && city.pollution < NEWS.cityClean)
      drafts.push(clearStory(ctx, city));

    if (old.happiness >= NEWS.unhappy && city.happiness < NEWS.unhappy) {
      const story = moodStory(ctx, city);
      if (story) drafts.push(story);
    }

    const milestone = NEWS.tradeMilestones.find(
      (n) => old.tradesCompleted < n && city.tradesCompleted >= n,
    );
    if (milestone) {
      drafts.push({
        priority: 30,
        key: `trade:${city.id}:${milestone}`,
        topic: "trade",
        tone: "good",
        city: city.id,
        headline: `${name} closes its ${ordinal(milestone)} trade`,
        why: "Towns that trade can get what their own land can't make.",
      });
    }
  }
  return drafts;
}

function smokeStory(ctx: Context, city: CityState, level: number): Draft {
  const { after } = ctx;
  const name = ctx.city(city.id);
  // Which kind of building makes most of the smoke.
  const byKind = new Map<BuildingKind, { n: number; amount: number }>();
  for (const building of city.buildings) {
    if (!working(building)) continue;
    const amount = buildingRates(after, building).pollution;
    if (amount <= 0) continue;
    const entry = byKind.get(building.kind) ?? { n: 0, amount: 0 };
    byKind.set(building.kind, {
      n: entry.n + 1,
      amount: entry.amount + amount,
    });
  }
  const worst = [...byKind.entries()].sort(
    (a, b) => b[1].amount - a[1].amount,
  )[0];
  const parks = city.buildings.filter((b) => b.kind === "park").length;
  const source = worst
    ? `Most of it comes from its ${count(worst[1].n, noun(worst[0]), noun(worst[0], 2))}.`
    : "It built up from buildings that have since stopped.";
  const key = `smoke:${city.id}:${level}`;
  return {
    priority: 55,
    key,
    topic: "pollution",
    tone: "bad",
    city: city.id,
    headline: ctx.pick(key, [
      `Smoky skies over ${name}`,
      `${name} neighbors worry about the smoke`,
      `Pollution in ${name} passes ${level}`,
    ]),
    why: `${source} ${parks ? `Its ${count(parks, "park", "parks")} can't clean it all.` : "It has no parks to help clean the air."} Pollution makes people less happy.`,
    quote:
      worst?.[0] === "copper-mine" || worst?.[0] === "clay-pit"
        ? `"I can taste the dust on the way to school," says ${a(name)} kid.`
        : `"I keep the windows shut now," says ${a(name)} grandparent.`,
  };
}

function clearStory(ctx: Context, city: CityState): Draft {
  const name = ctx.city(city.id);
  const parks = city.buildings.filter((b) => b.kind === "park").length;
  const key = `clear:${city.id}`;
  return {
    priority: 54,
    key,
    topic: "pollution",
    tone: "good",
    city: city.id,
    headline: ctx.pick(key, [
      `The air is clearing in ${name}`,
      `Blue skies return to ${name}`,
    ]),
    why: `Its pollution fell under ${NEWS.cityClean}: its buildings now make less than fades away each day${parks ? `, and its ${count(parks, "park", "parks")} help` : ""}.`,
  };
}

// Why a city is unhappy, in words any audience may hear. "Not enough food"
// isn't here, because it would tell other cities what a city holds: a city
// unhappy mostly from hunger gets no story rather than a wrong one.
function moodStory(ctx: Context, city: CityState): Draft | null {
  const { after, map } = ctx;
  const name = ctx.city(city.id);
  const worst = happinessFactors(after, city)
    .filter((f) => f.value < 0)
    .sort((a, b) => a.value - b.value)[0];
  if (!worst) return null;
  const usedUp = COMMONS_IDS.find(
    (id) => worst.label === `${map.commonsNames[id]} is used up`,
  );
  let cause: string;
  let quote: string;
  if (worst.label === "Pollution") {
    cause = `pollution (${Math.round(city.pollution)})`;
    quote = `"My kids keep coughing," says ${a(name)} parent.`;
  } else if (worst.label === "Crowded homes") {
    cause = "every home is full";
    quote = `"Six of us share two rooms," says ${a(name)} parent.`;
  } else if (worst.label === "People need jobs") {
    cause = "people need jobs";
    quote = `"I want to work, but nobody is hiring," says ${a(name)} resident.`;
  } else if (usedUp) {
    cause = `${place(map, usedUp)} is used up`;
    quote = `"That was the best part of living here," says ${a(name)} resident.`;
  } else if (worst.label === "Nature in crisis") {
    cause = "nature in the region is in crisis";
    quote = `"Everything feels gray lately," says ${a(name)} resident.`;
  } else {
    return null;
  }
  const key = `unhappy:${city.id}`;
  return {
    priority: 50,
    key,
    topic: "mood",
    tone: "bad",
    city: city.id,
    headline: ctx.pick(key, [
      `Fewer families moving to ${name}`,
      `${name} residents are feeling down`,
    ]),
    why: `Happiness fell under ${NEWS.unhappy}, so nobody new moves in. The biggest complaint: ${cause}.`,
    quote,
  };
}
