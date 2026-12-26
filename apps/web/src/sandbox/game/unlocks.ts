// Unlock cards: a short card the first time each of the sandbox's systems
// reaches a student's city, saying what it is, why it matters for the city
// and the nature every city shares, and one thing to try. Worked out only
// from the projection the student already gets, so it needs no server data.
// See docs/IDLE-PROTOTYPE.md §Each student's experience.

import {
  BUILDINGS,
  CITY_POLICIES,
  GOOD_INFO,
  MOMENTS,
  PROJECTS,
  PROJECT_MIN_PEOPLE,
  RESEARCH,
  RESEARCH_MIN_PEOPLE,
  STORAGE_CAP,
  adjacencyEffects,
  coverageEffect,
  coveredBy,
  getMap,
  softCapEffect,
  type Building,
  type Good,
  type PrivateCity,
  type Projection,
} from "@cs/idle";
import type { AdvisorTab } from "./advisor";
import type { StatId } from "./breakdown";

export type UnlockId =
  | "moment"
  | "zoning"
  | "policies"
  | "breakdown"
  | "land"
  | "research"
  | "projects";

// Where a card's button takes the student.
export type UnlockAction =
  // A side-panel tab, scrolled to one of its sections.
  | { kind: "tab"; tab: AdvisorTab; section?: string }
  // The "where does it come from?" panel for one number in the city strip.
  | { kind: "stat"; stat: StatId }
  // One of the city's buildings, whose details list what changes it.
  | { kind: "tile"; x: number; y: number }
  // Tap the moment showing now.
  | { kind: "moment" };

export interface UnlockCard {
  id: UnlockId;
  icon: string;
  // The system's name, for the card's small label.
  name: string;
  title: string;
  // What it is.
  what: string;
  // Why it matters for the city and the shared river and woods.
  why: string;
  // One thing to try.
  tryThis: string;
  action: UnlockAction & { label: string };
}

// The section ids the cards scroll to (PlayPage gives them to the panels).
export const UNLOCK_SECTIONS = {
  land: "land-panel",
  research: "research-panel",
  projects: "projects-panel",
  policies: "policy-panel",
} as const;

// Cards in the order they show when several are waiting. A moment goes away
// after about 40 seconds, so it comes first.
export const UNLOCK_ORDER: readonly UnlockId[] = [
  "moment",
  "zoning",
  "policies",
  "breakdown",
  "land",
  "research",
  "projects",
];

const MINES = new Set(["clay-pit", "copper-mine"]);

function momentCard(game: Projection): UnlockCard | null {
  const moment = game.myMoment;
  if (!moment) return null;
  const def = MOMENTS[moment.kind];
  return {
    id: "moment",
    icon: def.icon,
    name: "Moments",
    title: "Something is happening in your city!",
    what: `${def.text} It shows on your map, with a button under this card, for about 40 seconds.`,
    why: "It's a small bonus just for your team. Other cities can't see it, so it's never a race, and nobody needs it to do well.",
    tryThis: "Tap it on the map, or press the button.",
    action: { kind: "moment", label: def.action },
  };
}

// The first building a neighbor or a missing park changes, and how.
function zoningCard(city: PrivateCity): UnlockCard | null {
  let found: { building: Building; what: string } | null = null;
  for (const building of city.buildings) {
    const effect = adjacencyEffects(city.buildings, building)[0];
    if (effect) {
      const what =
        effect.stat === "output"
          ? `Your ${BUILDINGS[building.kind].name} has a farm next door, so they share tools and it makes ${effect.amount}% more food.`
          : effect.stat === "pollution"
            ? `Your ${BUILDINGS[building.kind].name} sits next to more industry. They share a road, so it makes ${-effect.amount}% less pollution.`
            : effect.amount > 0
              ? `Houses next to a park make your people happier: +${effect.amount} happiness.`
              : `Houses next to a noisy clay pit or copper mine make your people unhappy: ${effect.amount} happiness.`;
      found = { building, what };
      break;
    }
    const coverage = coverageEffect(city, building);
    if (coverage && !found) {
      found = {
        building,
        what: `One of your houses has no park within 2 steps, so your people are a little less happy (${coverage.amount} happiness).`,
      };
      // Keep looking: a neighbor effect explains more.
    }
  }
  if (!found) return null;
  return {
    id: "zoning",
    icon: "🧭",
    name: "Where you build",
    title: "Where you build matters",
    what: found.what,
    why: "Buildings next door help or hurt each other. Happy homes pay more taxes, so good planning grows your city without taking more from the river and woods.",
    tryThis:
      "Keep homes near parks and away from pits and mines, and put farms side by side.",
    action: {
      kind: "tile",
      x: found.building.x,
      y: found.building.y,
      label: "Show me",
    },
  };
}

function policiesCard(game: Projection, city: PrivateCity): UnlockCard | null {
  const map = getMap(game.mapId);
  const docks = city.buildings.some((b) => b.kind === "fishing-dock");
  const mines = city.buildings.some((b) => MINES.has(b.kind));
  if (!docks && !mines && city.buildings.length < 6) return null;
  const pick =
    docks && !coveredBy(game, "fishing-limits")
      ? {
          why: `Your fishing docks take fish from ${map.commonsNames.river}, which other cities fish too. Fishing limits mean a little less food for you and more fish left for everyone.`,
          tryThis: `Turn on ${CITY_POLICIES["fishing-limits"].name} and watch ${map.commonsNames.river}'s health in the City tab.`,
        }
      : mines && !coveredBy(game, "renewable-subsidy")
        ? {
            why: "Clay pits and copper mines make smoke that makes people unhappy, and a riverside city's smoke drifts into the river. A Renewable subsidy cuts it, for a few coins a day.",
            tryThis: `Turn on the ${CITY_POLICIES["renewable-subsidy"].name} and watch your pollution number.`,
          }
        : {
            why: "Taxes pay for your city, but high taxes make people grumpy and low taxes bring in fewer coins. Every choice is a trade-off.",
            tryThis: `Try ${CITY_POLICIES["low-taxes"].name} for a while and watch happiness and coins.`,
          };
  return {
    id: "policies",
    icon: "📜",
    name: "City policies",
    title: "Your team can set its own rules",
    what: "In the City tab, your team can turn on policies like Fishing limits, Quiet nights or Low taxes. Anyone on your team can switch them, and every city can see what you chose.",
    ...pick,
    action: {
      kind: "tab",
      tab: "city",
      section: UNLOCK_SECTIONS.policies,
      label: "Open policies",
    },
  };
}

// Something a student might not expect: a building making less than the
// others of its kind, or a store too full to take more.
function breakdownCard(city: PrivateCity): UnlockCard | null {
  for (const building of city.buildings) {
    if (!building.running) continue;
    const effect = softCapEffect(city, building);
    const good = Object.keys(BUILDINGS[building.kind].output ?? {})[0] as
      Good | undefined;
    if (!effect || !good) continue;
    const def = BUILDINGS[building.kind];
    return {
      id: "breakdown",
      icon: "🔍",
      name: "Where it comes from",
      title: "Why does my new building make less?",
      what: `You have many ${def.plural}, so new ones make less (${effect.percent}%). Each new one also costs more.`,
      why: "Mixing kinds of buildings grows a city better than piling up one kind. Every number at the top of the screen is a button that shows where it comes from and where it goes.",
      tryThis: `Tap the ${GOOD_INFO[good].name} number to see each part.`,
      action: {
        kind: "stat",
        stat: good,
        label: `See where ${GOOD_INFO[good].name.toLowerCase()} comes from`,
      },
    };
  }
  const full = city.forecast.storageFull[0];
  if (!full) return null;
  const name = GOOD_INFO[full].name;
  return {
    id: "breakdown",
    icon: "🔍",
    name: "Where it comes from",
    title: `Your ${name.toLowerCase()} store is full`,
    what: `A city can keep ${STORAGE_CAP} of each good. Your ${name.toLowerCase()} is full, so new ${name.toLowerCase()} has nowhere to go.`,
    why: "Sell it at the Market, trade it to a city that needs it, or spend it on building. Every number at the top of the screen is a button that shows where it comes from.",
    tryThis: `Tap the ${name} number to see each part.`,
    action: {
      kind: "stat",
      stat: full,
      label: `See where ${name.toLowerCase()} comes from`,
    },
  };
}

function landCard(city: PrivateCity): UnlockCard | null {
  if (city.land < 1) return null;
  return {
    id: "land",
    icon: "🗺️",
    name: "Land",
    title: "More land is open!",
    what: "Some grey tiles inside your fence just opened, so your city has room to grow.",
    why: "More room lets you plan: homes near parks, farms together, mines far from homes. But more docks and camps by the river and woods take more from nature every city shares.",
    tryThis: "Build a Park near your houses on the new land.",
    action: {
      kind: "tab",
      tab: "build",
      section: UNLOCK_SECTIONS.land,
      label: "Open Build",
    },
  };
}

function researchCard(city: PrivateCity): UnlockCard | null {
  if (city.population < RESEARCH_MIN_PEOPLE) return null;
  const health = RESEARCH["public-health"];
  return {
    id: "research",
    icon: "🔬",
    name: "Research",
    title: "Research is open",
    what: `Your city has ${RESEARCH_MIN_PEOPLE} people, so it can study ideas in the Civic tab. Each idea costs coins and takes some days to learn.`,
    why: "Green growth keeps the river and woods cleaner but makes a bit less. Heavy industry makes more but pollutes more. Every city can see which way you go.",
    tryThis: `Start ${health.name}: ${health.cost} coins for happier people.`,
    action: {
      kind: "tab",
      tab: "civic",
      section: UNLOCK_SECTIONS.research,
      label: "Open Research",
    },
  };
}

function projectsCard(game: Projection, city: PrivateCity): UnlockCard | null {
  if (city.population < PROJECT_MIN_PEOPLE) return null;
  const map = getMap(game.mapId);
  const plant = game.projects.find((p) => p.id === "water-treatment");
  return {
    id: "projects",
    icon: "🏗️",
    name: "Civic projects",
    title: "Civic projects are open",
    what: `With ${PROJECT_MIN_PEOPLE} people, your city can pay into big builds a little at a time, in the Civic tab.`,
    why: "Shared projects help every city, whoever paid, and everyone sees who chipped in. Like the river, they work best when every city does its part.",
    tryThis:
      plant && !plant.done
        ? `Pay a few coins into the ${PROJECTS["water-treatment"].name}: it keeps ${map.commonsNames.river} cleaner for everyone.`
        : "Pay a few coins into a project.",
    action: {
      kind: "tab",
      tab: "civic",
      section: UNLOCK_SECTIONS.projects,
      label: "Open Civic projects",
    },
  };
}

// Every card this city has reached, in UNLOCK_ORDER.
export function unlockCards(game: Projection, city: PrivateCity): UnlockCard[] {
  const cards: Record<UnlockId, UnlockCard | null> = {
    moment: momentCard(game),
    zoning: zoningCard(city),
    policies: policiesCard(game, city),
    breakdown: breakdownCard(city),
    land: landCard(city),
    research: researchCard(city),
    projects: projectsCard(game, city),
  };
  return UNLOCK_ORDER.map((id) => cards[id]).filter(
    (card): card is UnlockCard => card !== null,
  );
}

// The card to show now: the first one reached and not seen yet. None
// outside play (lobby, pause, meeting, end).
//
// `showing` is the card on screen now: it stays until it is dismissed or no
// longer applies, so a card that arrives meanwhile (a moment) never swaps in
// under a student's finger.
export function nextUnlock(
  game: Projection,
  city: PrivateCity,
  seen: ReadonlySet<UnlockId>,
  showing: UnlockId | null = null,
): UnlockCard | null {
  if (game.phase !== "running") return null;
  const waiting = unlockCards(game, city).filter((card) => !seen.has(card.id));
  return waiting.find((card) => card.id === showing) ?? waiting[0] ?? null;
}
