// "What should I do next?" Reads the student's city and the shared nature
// and suggests the most useful next step, in plain words.

import {
  BUILDINGS,
  CITY_POLICIES,
  CITY_POLICY_NUMBERS,
  COMMONS,
  PROJECTS,
  RESEARCH,
  RESEARCH_IDS,
  RESEARCH_MIN_PEOPLE,
  buildCost,
  PROJECT_MIN_PEOPLE,
  canAfford,
  coverageEffect,
  coveredBy,
  getMap,
  nextField,
  placementProblem,
  researchProblem,
  type BuildableKind,
  type CityPolicyId,
  type CommonsView,
  type GameMap,
  type PrivateCity,
  type Projection,
  type ResearchId,
} from "@cs/idle";
import { researchFor } from "./research";

export type AdvisorTab = "build" | "market" | "trade" | "civic" | "city";

export interface Tip {
  id: string;
  // Warnings are problems happening now; ideas are what to try next.
  tone: "warn" | "idea";
  icon: string;
  text: string;
  action?: { label: string; build?: BuildableKind; tab?: AdvisorTab };
}

function has(city: PrivateCity, kind: BuildableKind): boolean {
  return city.buildings.some((b) => b.kind === kind);
}

function canPlaceSomewhere(
  map: GameMap,
  city: PrivateCity,
  kind: BuildableKind,
): boolean {
  return map.plotTiles(map.cityInfo(city.id)).some(
    ({ x, y }) =>
      placementProblem(
        map,
        {
          ...city,
          coins: Infinity,
          goods: { food: 1e9, wood: 1e9, clay: 1e9, copper: 1e9 },
        },
        kind,
        x,
        y,
      ) === null,
  );
}

function build(kind: BuildableKind): Tip["action"] {
  const { name, plural } = BUILDINGS[kind];
  // "Build Houses", not "Build a Houses": a name that is already plural
  // takes no "a".
  const label =
    name.toLowerCase() === plural ? `Build ${name}` : `Build a ${name}`;
  return { label, build: kind };
}

// Below this share of its cap a stock is "running low": past half full it
// regrows more slowly every day (IDLE-PROTOTYPE §The commons).
export const LOW_STOCK = 0.4;
// River pollution at which the advisor mentions the Water Treatment Plant:
// enough to slow the fish growing back.
export const DIRTY_RIVER = 8;

// The share of its cap the commons' lowest stock holds (fish for the river;
// wood or animals for a woods).
function stockShare(commons: CommonsView): number {
  return Math.min(
    ...Object.entries(COMMONS[commons.id].stocks).map(
      ([stock, def]) => (commons.stocks[stock] ?? 0) / def.cap,
    ),
  );
}

// A city policy the city could turn on and that would do something now.
function policyHelps(
  game: Projection,
  city: PrivateCity,
  id: CityPolicyId,
): boolean {
  return !city.policies.includes(id) && !coveredBy(game, id);
}

// A research idea the city could start now and pay for.
function canStudy(game: Projection, city: PrivateCity, id: ResearchId) {
  const mine = researchFor(game.research, city.id);
  const state = {
    policies: game.policies,
    research: { [city.id]: { done: mine.done, current: mine.current } },
  };
  return (
    researchProblem(state, city, id) === null && city.coins >= RESEARCH[id].cost
  );
}

// The Water Treatment Plant, if it's still to build and the city may pay in.
function plantToBuild(game: Projection, city: PrivateCity): boolean {
  return (
    city.population >= PROJECT_MIN_PEOPLE &&
    game.projects.some((p) => p.id === "water-treatment" && !p.done)
  );
}

export function advise(game: Projection, city: PrivateCity): Tip[] {
  const map = getMap(game.mapId);
  const tips: Tip[] = [];
  const bordersWoods =
    map.citiesBordering("westWoods").includes(city.id) ||
    map.citiesBordering("eastWoods").includes(city.id);
  const borderingCollapsed = game.commons.filter(
    (c) => c.collapsed && map.citiesBordering(c.id).includes(city.id),
  );
  const daysOfFood =
    city.income.food < 0 ? city.goods.food / -city.income.food : Infinity;

  // Problems first.
  if (city.goods.food < 1 || daysOfFood < 15) {
    tips.push({
      id: "hungry",
      tone: "warn",
      icon: "🌾",
      text:
        city.goods.food < 1
          ? "Your people are hungry! They'll start leaving."
          : "Food is running low.",
      action: canAfford(city, buildCost(city, "farm"))
        ? build("farm")
        : { label: "Buy food at the Market", tab: "market" },
    });
  }
  for (const commons of borderingCollapsed) {
    tips.push({
      id: `collapsed-${commons.id}`,
      tone: "warn",
      icon: commons.id === "river" ? "🐟" : "🌲",
      text: `${commons.name} is used up. Stop the buildings that take from it so it can grow back.`,
      action: { label: "See nature health", tab: "city" },
    });
  }
  const river = game.commons.find((c) => c.id === "river");
  const plant = PROJECTS["water-treatment"].name;
  const running = (...kinds: string[]) =>
    city.buildings.some((b) => b.running && kinds.includes(b.kind));
  if (
    river &&
    !river.collapsed &&
    map.citiesBordering("river").includes(city.id) &&
    running("fishing-dock") &&
    stockShare(river) < LOW_STOCK
  ) {
    const limits = policyHelps(game, city, "fishing-limits");
    const clean = river.pollution >= DIRTY_RIVER && plantToBuild(game, city);
    tips.push({
      id: "river-low",
      tone: "warn",
      icon: "🐟",
      text: limits
        ? `${river.name} is running low on fish. Try ${CITY_POLICIES["fishing-limits"].name}${clean ? `, or pay into the ${plant} so the water gets clean` : ""}.`
        : clean
          ? `${river.name} is running low on fish, and dirty water slows them growing back. Pay into the ${plant}.`
          : `${river.name} is running low on fish. Stop a fishing dock for a while so they can grow back.`,
      action: limits
        ? { label: `Try ${CITY_POLICIES["fishing-limits"].name}`, tab: "city" }
        : clean
          ? { label: "Open Civic projects", tab: "civic" }
          : { label: "See your buildings", tab: "build" },
    });
  }
  for (const woods of game.commons) {
    if (
      woods.id === "river" ||
      woods.collapsed ||
      !map.citiesBordering(woods.id).includes(city.id) ||
      !running("lumber-camp", "hunting-lodge") ||
      stockShare(woods) >= LOW_STOCK
    )
      continue;
    const study = canStudy(game, city, "careful-harvest");
    tips.push({
      id: `low-${woods.id}`,
      tone: "warn",
      icon: "🌲",
      text: study
        ? `${woods.name} is running low. Study ${RESEARCH["careful-harvest"].name} so your camps take less, or stop one for a while.`
        : `${woods.name} is running low. Stop a lumber camp or hunting lodge for a while so it can grow back.`,
      action: study
        ? { label: "Open Research", tab: "civic" }
        : { label: "See your buildings", tab: "build" },
    });
  }
  if (city.buildings.some((b) => b.running && b.status === "no-workers")) {
    tips.push({
      id: "workers",
      tone: "warn",
      icon: "👷",
      text: "Some buildings have no workers. More people means more workers: you need food and homes.",
      action:
        city.population >= city.housing
          ? build("house")
          : { label: "Why aren't people moving in?", tab: "city" },
    });
  }
  if (city.population >= city.housing) {
    tips.push({
      id: "homes",
      tone: "warn",
      icon: "🏠",
      text: "Every home is full, so nobody new can move in.",
      action: canAfford(city, buildCost(city, "house"))
        ? build("house")
        : { label: "Get wood and clay for houses", tab: "market" },
    });
  }
  if (city.pollution >= 8) {
    const mines = running("clay-pit", "copper-mine");
    const subsidy = mines && policyHelps(game, city, "renewable-subsidy");
    const kilns = mines && canStudy(game, city, "clean-kilns");
    tips.push({
      id: "pollution",
      tone: "warn",
      icon: "🏭",
      text: `Pollution is making people unhappy and dirtying the nature you share.${
        subsidy
          ? ` A ${CITY_POLICIES["renewable-subsidy"].name} cuts smoke from pits and mines.`
          : kilns
            ? ` ${RESEARCH["clean-kilns"].name} research cuts smoke from pits and mines.`
            : ""
      }`,
      action: subsidy
        ? {
            label: `Try the ${CITY_POLICIES["renewable-subsidy"].name}`,
            tab: "city",
          }
        : kilns
          ? { label: "Open Research", tab: "civic" }
          : build("park"),
    });
  }
  if (city.happiness < 40) {
    const highTaxes = city.policies.includes("high-taxes");
    tips.push({
      id: "unhappy",
      tone: "warn",
      icon: "😐",
      text: highTaxes
        ? `People only move in when happiness is 40 or more. High taxes take ${-CITY_POLICY_NUMBERS.highTaxHappiness} of it.`
        : "People only move in when happiness is 40 or more.",
      action: highTaxes
        ? { label: "See your policies", tab: "city" }
        : { label: "See why", tab: "city" },
    });
  }

  // Then ideas, roughly in the order a new city needs them.
  if (!has(city, "farm") && !has(city, "fishing-dock")) {
    tips.push({
      id: "first-food",
      tone: "idea",
      icon: "🌾",
      text: "Start with food: a Farm feeds your people so the city can grow.",
      action: build("farm"),
    });
  }
  if (!has(city, "lumber-camp")) {
    tips.push(
      bordersWoods && canPlaceSomewhere(map, city, "lumber-camp")
        ? {
            id: "wood",
            tone: "idea",
            icon: "🪓",
            text: "Almost everything needs wood. Build a Lumber Camp next to the woods.",
            action: build("lumber-camp"),
          }
        : {
            id: "wood-trade",
            tone: "idea",
            icon: "🪵",
            text: "Your city has no woods. Buy wood at the Market, or trade with a city that has some.",
            action: { label: "Open the Market", tab: "market" },
          },
    );
  }
  if (!has(city, "clay-pit")) {
    tips.push({
      id: "clay",
      tone: "idea",
      icon: "🧱",
      text: "Houses need clay. A Clay Pit next to a clay deposit makes extra.",
      action: build("clay-pit"),
    });
  }
  if (!has(city, "house") && city.population >= city.housing - 2) {
    tips.push({
      id: "first-house",
      tone: "idea",
      icon: "🏠",
      text: "Build Houses so more people can move in. More people means more taxes.",
      action: build("house"),
    });
  }
  if (!has(city, "park")) {
    tips.push({
      id: "park",
      tone: "idea",
      icon: "🌳",
      text: "Parks make people happier, and happy people pay more taxes.",
      action: build("park"),
    });
  }
  const uncovered = city.buildings.filter((b) =>
    coverageEffect(city, b),
  ).length;
  if (has(city, "park") && uncovered) {
    tips.push({
      id: "uncovered-homes",
      tone: "idea",
      icon: "🌳",
      text: `${uncovered === 1 ? "One of your houses has" : `${uncovered} of your houses have`} no park within 2 steps, so people there are less happy. Build a Park near them.`,
      action: build("park"),
    });
  }
  if (
    city.happinessFactors.some(
      (f) => f.label === "Homes next to pits and mines",
    )
  ) {
    tips.push({
      id: "homes-by-mines",
      tone: "idea",
      icon: "🔇",
      text: "Homes next to a clay pit or copper mine are unhappy. Next time, build pits and mines away from homes.",
    });
  }
  const mine = researchFor(game.research, city.id);
  if (
    city.population >= RESEARCH_MIN_PEOPLE &&
    !mine.current &&
    RESEARCH_IDS.some((id) => canStudy(game, city, id))
  ) {
    tips.push({
      id: "research",
      tone: "idea",
      icon: "🔬",
      text: mine.done.length
        ? "Nobody in your city is studying right now. Pick the next idea."
        : "Research is open! Green growth is kinder to the river and woods; Heavy industry makes more but pollutes more.",
      action: { label: "Open Research", tab: "civic" },
    });
  }
  const field = nextField(city);
  if (
    field &&
    city.coins >= field.cost &&
    !canPlaceSomewhere(map, city, "house") &&
    !canPlaceSomewhere(map, city, "farm")
  ) {
    tips.push({
      id: "land",
      tone: "idea",
      icon: "🗺️",
      text: `Your open land is full. Open field ${field.field} now for ${field.cost} coins, or wait until your city has ${field.people} people.`,
      action: { label: "Open more land", tab: "build" },
    });
  }
  if (city.goods.copper < 3 && city.buildings.length >= 5) {
    tips.push({
      id: "copper",
      tone: "idea",
      icon: "🔶",
      text: "Upgrades need copper. Mine it, buy it, or trade for it.",
      action: { label: "Open the Market", tab: "market" },
    });
  }
  if (city.tradesCompleted === 0 && city.buildings.length >= 4) {
    tips.push({
      id: "trade",
      tone: "idea",
      icon: "🤝",
      text: "Talk to another city and trade what you have extra of.",
      action: { label: "Make an offer", tab: "trade" },
    });
  }
  if (
    river &&
    river.pollution >= DIRTY_RIVER &&
    map.citiesBordering("river").includes(city.id) &&
    plantToBuild(game, city)
  ) {
    tips.push({
      id: "river-dirty",
      tone: "idea",
      icon: "💧",
      text: `${river.name} is getting dirty, which slows the fish growing back. The ${plant} cleans it for every city.`,
      action: { label: "Open Civic projects", tab: "civic" },
    });
  }
  if (
    city.population >= PROJECT_MIN_PEOPLE &&
    city.coins >= 150 &&
    game.projects.some((p) => !p.done && (p.owner ?? city.id) === city.id)
  ) {
    tips.push({
      id: "civic",
      tone: "idea",
      icon: "🏗️",
      text: "Spare coins? Pay into a civic project. The shared ones help every city.",
      action: { label: "Open Civic projects", tab: "civic" },
    });
  }
  tips.push({
    id: "upgrade",
    tone: "idea",
    icon: "⭐",
    text: "Tap one of your buildings to upgrade it. Bigger buildings make more.",
  });
  return tips;
}
