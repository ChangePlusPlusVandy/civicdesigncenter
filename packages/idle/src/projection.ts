// What each audience may see. Players see their own city in full and other
// cities' public faces; coins and goods stay private so trades need talking.

import { GOODS, POLICIES, type Good, type PolicyId } from "./content.ts";
import {
  commonsHealth,
  happinessFactors,
  housing,
  jobs,
  mapOf,
  marketPrice,
  regionHealth,
  type Factor,
} from "./economy.ts";
import type { CityId, CommonsId, GameMap, MapId } from "./map.ts";
import { forecastDay, type DayLedger } from "./tick.ts";
import type { NewsItem } from "./news.ts";
import { policiesOf, type CityPolicyId } from "./policies.ts";
import { projectViews, type ProjectView } from "./projectView.ts";
import { fieldsOpen } from "./land.ts";
import { momentFor, type Moment } from "./moments.ts";
import { researchViews, type ResearchView } from "./researchView.ts";
import { debriefPrompts, STORY_CAPS, type Story } from "./story.ts";
import type {
  ActiveEvent,
  Building,
  CityState,
  Debrief,
  HistoryPoint,
  IdleState,
  MeetingResult,
  Phase,
  SeasonReport,
  TradeOffer,
} from "./types.ts";

// Who a projection is for. Decides what it may include (REQ-108).
export type Audience =
  | { kind: "player"; cityId: CityId; playerId: string; name: string }
  | { kind: "teacher" }
  | { kind: "projector" };

// The whole game's story for the debrief (story.ts), with questions for the
// class and what each stock can hold at most, for shares. Public: the
// commons, cities' people, happiness and pollution, votes, projects and
// events.
export interface StoryView extends Story {
  prompts: string[];
  caps: typeof STORY_CAPS;
}

// What everyone may see about a city: no coins or goods.
export interface PublicCity {
  id: CityId;
  name: string;
  color: string;
  population: number;
  happiness: number;
  pollution: number;
  buildings: Building[];
  tradesCompleted: number;
  goalCount: number;
  // The city's own policies: public, so the whole class sees each town's
  // choices.
  policies: CityPolicyId[];
  // Outer fields of land open (0 to 2), so the map can grey out the rest.
  land: number;
  // Students' names: only for the viewer's own city, or every city for the
  // teacher. Empty otherwise, so names reach only teammates and the teacher.
  players: string[];
}

// A city as its own students and the teacher see it.
export interface PrivateCity extends PublicCity {
  coins: number;
  goods: Record<Good, number>;
  growth: number;
  housing: number;
  jobs: number;
  // How coins and each good will change on the next tick: production,
  // food eaten and taxes. The same as `forecast.net`, to 2 decimals.
  income: Record<Good | "coins", number>;
  // Where the next tick's coins, goods, pollution, happiness and people come
  // from and go, by source, from the same code as the tick.
  forecast: DayLedger;
  happinessFactors: Factor[];
  goals: CityState["goals"];
  lastReport: SeasonReport | null;
  history: HistoryPoint[];
}

// The river or a woods as everyone sees it, with its health from 0 to 100.
export interface CommonsView {
  id: CommonsId;
  name: string;
  stocks: Record<string, number>;
  pollution: number;
  collapsed: boolean;
  health: number;
}

// The Town Meeting in progress: which cities have voted, plus this city's own
// votes.
export interface MeetingView {
  policyIds: PolicyId[];
  votedCities: CityId[];
  myVotes?: Partial<Record<PolicyId, boolean>>;
  // Teacher only, live.
  votes?: Partial<Record<CityId, Partial<Record<PolicyId, boolean>>>>;
}

// One of the projector's ways to win, ranked best first.
export interface Leaderboard {
  id: "biggest" | "happiest" | "greenest" | "trader";
  title: string;
  ranking: { cityId: CityId; value: number }[];
}

// How much each student has done, so teams and teachers can see who's
// taking part. Counted by the server from accepted actions.
export interface Contribution {
  builds: number;
  upgrades: number;
  trades: number;
  market: number;
  votes: number;
  reflections: number;
}

// A student in the game, for the teacher's roster.
export interface RosterEntry {
  playerId: string;
  name: string;
  cityId: CityId;
  contribution?: Contribution;
}

// A reflection as its audience may see it: the author's name only for the
// teacher and teammates.
export interface ReflectionView {
  id: string;
  season: number;
  cityId: CityId;
  text: string;
  // Teacher and teammates see who wrote it.
  author: string | null;
}

// Everything one audience may see, sent in full after every change (ARCH-021).
// Clients keep the one with the highest version.
export interface Projection {
  mapId: MapId;
  version: number;
  audience: Audience["kind"];
  me: { playerId: string; name: string; cityId: CityId } | null;
  tick: number;
  season: number;
  phase: Phase;
  speed: number;
  // True while nobody new may join (REQ-109).
  locked: boolean;
  cities: PublicCity[];
  myCity: PrivateCity | null;
  // Teacher only.
  allCities: PrivateCity[] | null;
  roster: RosterEntry[] | null;
  // Player only: the students sharing this city.
  team: RosterEntry[] | null;
  regionHistory: IdleState["regionHistory"];
  reflections: ReflectionView[];
  commons: CommonsView[];
  regionHealth: number;
  market: Record<Good, { stock: number; buy: number; sell: number }>;
  offers: TradeOffer[];
  meeting: MeetingView | null;
  meetingResults: MeetingResult[];
  policies: PolicyId[];
  availablePolicies: PolicyId[];
  events: ActiveEvent[];
  leaderboards: Leaderboard[];
  // The Town Crier, oldest first. The same for every audience: stories use
  // only public facts and no names (news.ts).
  news: NewsItem[];
  // Civic projects. Everyone sees every project: they are public builds.
  projects: ProjectView[];
  // Every city's research. Public: choices are for everyone to see.
  research: ResearchView[];
  // Player only: a moment to tap on their own city's map, if one is showing.
  myMoment: Moment | null;
  // Once the game has ended: the story of the valley, the same for every
  // audience. Null before, so the running game's updates stay small.
  story: StoryView | null;
  // Whether the projector shows the debrief, and how often it was started.
  debrief: Debrief;
}

function publicCity(
  map: GameMap,
  city: CityState,
  players: string[],
): PublicCity {
  const info = map.cities.find((c) => c.id === city.id);
  return {
    id: city.id,
    name: info?.name ?? city.id,
    color: info?.color ?? "#888888",
    population: city.population,
    happiness: Math.round(city.happiness),
    pollution: Math.round(city.pollution * 10) / 10,
    buildings: city.buildings,
    tradesCompleted: city.tradesCompleted,
    goalCount: city.goals.length,
    policies: [...policiesOf(city)],
    land: fieldsOpen(city),
    players,
  };
}

// The next tick's ledgers, worked out once per state however many
// projections are made from it. States are never changed in place.
const forecasts = new WeakMap<IdleState, ReturnType<typeof forecastDay>>();

function forecastFor(state: IdleState, id: CityId): DayLedger | undefined {
  let ledgers = forecasts.get(state);
  if (!ledgers) {
    ledgers = forecastDay(state);
    forecasts.set(state, ledgers);
  }
  return ledgers[id];
}

function privateCity(
  state: IdleState,
  city: CityState,
  players: string[],
): PrivateCity {
  const forecast =
    forecastFor(state, city.id) ??
    (forecastDay({ ...state, cityIds: [city.id] })[city.id] as DayLedger);
  const income = { ...forecast.net };
  for (const key of Object.keys(income) as (Good | "coins")[]) {
    income[key] = Math.round(income[key] * 100) / 100;
  }

  return {
    ...publicCity(mapOf(state), city, players),
    coins: city.coins,
    goods: city.goods,
    growth: city.growth,
    housing: housing(city),
    jobs: jobs(city),
    income,
    forecast,
    happinessFactors: happinessFactors(state, city),
    goals: city.goals,
    lastReport: city.lastReport,
    history: city.history,
  };
}

function leaderboards(cities: PublicCity[]): Leaderboard[] {
  const rank = (
    id: Leaderboard["id"],
    title: string,
    value: (city: PublicCity) => number,
  ): Leaderboard => ({
    id,
    title,
    ranking: cities
      .map((city) => ({ cityId: city.id, value: value(city) }))
      .sort((a, b) => b.value - a.value),
  });
  return [
    rank("biggest", "Biggest", (c) => c.population),
    rank("happiest", "Happiest", (c) => c.happiness),
    rank("greenest", "Greenest", (c) =>
      Math.max(Math.round(100 - c.pollution * 2), 0),
    ),
    rank("trader", "Best Trader", (c) => c.tradesCompleted),
  ];
}

// Builds the projection of the state for one audience at the given version.
// Players and the projector never get other cities' coins or goods, or offers
// between other cities (REQ-108).
export function project(
  state: IdleState,
  audience: Audience,
  version: number,
  players: RosterEntry[],
): Projection {
  const map = mapOf(state);
  const playersByCity: Partial<Record<CityId, string[]>> = {};
  for (const player of players) {
    (playersByCity[player.cityId] ??= []).push(player.name);
  }
  const cityStates = state.cityIds
    .map((id) => state.cities[id])
    .filter((city): city is CityState => city !== undefined);
  // Names on public cities reach only teammates and the teacher (REQ-108).
  const namesFor = (id: CityId): string[] =>
    audience.kind === "teacher" ||
    (audience.kind === "player" && audience.cityId === id)
      ? (playersByCity[id] ?? [])
      : [];
  const cities = cityStates.map((city) =>
    publicCity(map, city, namesFor(city.id)),
  );

  const mine =
    audience.kind === "player" ? state.cities[audience.cityId] : undefined;
  const market = Object.fromEntries(
    GOODS.map((good) => [
      good,
      { stock: Math.floor(state.market[good]), ...marketPrice(state, good) },
    ]),
  ) as Projection["market"];

  let meeting: MeetingView | null = null;
  if (state.meeting) {
    meeting = {
      policyIds: state.meeting.policyIds,
      votedCities: (Object.keys(state.meeting.votes) as CityId[]).filter(
        (id) => Object.keys(state.meeting?.votes[id] ?? {}).length > 0,
      ),
    };
    if (audience.kind === "player")
      meeting.myVotes = state.meeting.votes[audience.cityId] ?? {};
    if (audience.kind === "teacher") meeting.votes = state.meeting.votes;
  }

  return {
    mapId: state.mapId,
    version,
    audience: audience.kind,
    me:
      audience.kind === "player"
        ? {
            playerId: audience.playerId,
            name: audience.name,
            cityId: audience.cityId,
          }
        : null,
    tick: state.tick,
    season: state.season,
    phase: state.phase,
    speed: state.speed,
    locked: state.locked === true,
    cities,
    myCity: mine
      ? privateCity(state, mine, playersByCity[mine.id] ?? [])
      : null,
    allCities:
      audience.kind === "teacher"
        ? cityStates.map((city) =>
            privateCity(state, city, playersByCity[city.id] ?? []),
          )
        : null,
    roster: audience.kind === "teacher" ? players : null,
    team:
      audience.kind === "player"
        ? players.filter((p) => p.cityId === audience.cityId)
        : null,
    regionHistory: state.regionHistory,
    reflections:
      audience.kind === "projector"
        ? []
        : state.reflections
            .filter(
              (r) =>
                audience.kind === "teacher" || r.cityId === audience.cityId,
            )
            .map((r) => ({
              id: r.id,
              season: r.season,
              cityId: r.cityId,
              text: r.text,
              author:
                players.find((p) => p.playerId === r.participantId)?.name ??
                null,
            })),
    commons: (Object.keys(state.commons) as CommonsId[]).map((id) => ({
      id,
      name: map.commonsNames[id],
      stocks: Object.fromEntries(
        Object.entries(state.commons[id].stocks).map(([k, v]) => [
          k,
          Math.floor(v),
        ]),
      ),
      pollution: Math.round(state.commons[id].pollution * 10) / 10,
      collapsed: state.commons[id].collapsed,
      health: commonsHealth(state, id),
    })),
    regionHealth: regionHealth(state),
    market,
    offers:
      audience.kind === "teacher"
        ? state.offers
        : audience.kind === "player"
          ? state.offers.filter(
              (o) => o.from === audience.cityId || o.to === audience.cityId,
            )
          : [],
    meeting,
    meetingResults: state.meetingResults,
    policies: state.policies,
    availablePolicies: (Object.keys(POLICIES) as PolicyId[]).filter(
      (id) => !state.policies.includes(id),
    ),
    events: state.events,
    leaderboards: leaderboards(cities),
    news: state.news ?? [],
    projects: projectViews(state),
    research: researchViews(state),
    myMoment: mine ? momentFor(state, mine) : null,
    story: state.phase === "ended" ? storyView(state) : null,
    debrief: state.debrief,
  };
}

// Worked out once per ended state however many projections are made.
const stories = new WeakMap<IdleState, StoryView>();

function storyView(state: IdleState): StoryView {
  let view = stories.get(state);
  if (!view) {
    view = { ...state.story, prompts: debriefPrompts(state), caps: STORY_CAPS };
    stories.set(state, view);
  }
  return view;
}
