// Every number in the game lives here so it can be tuned in one place.
// One tick is one production step; the server runs a tick every 2 seconds at
// speed ×1, so a 5-minute season is about 150 ticks.

import type { TileKind } from "./map.ts";

// The goods cities make, store and trade. Coins are separate.
export type Good = "food" | "wood" | "clay" | "copper";

// Every good, in display order.
export const GOODS: readonly Good[] = ["food", "wood", "clay", "copper"];

// How each good is named and what it's for, shown to students.
export const GOOD_INFO: Record<
  Good,
  { name: string; icon: string; use: string }
> = {
  food: {
    name: "Food",
    icon: "🌾",
    use: "Feeds your people so the city can grow.",
  },
  wood: { name: "Wood", icon: "🪵", use: "Used to build almost everything." },
  clay: {
    name: "Clay",
    icon: "🧱",
    use: "Makes bricks for homes and upgrades.",
  },
  copper: {
    name: "Copper",
    icon: "🔶",
    use: "Needed to upgrade buildings to level 2 and 3.",
  },
};

// Coins plus goods. Used for prices, payments and trade offers.
export type Bundle = Partial<Record<Good | "coins", number>>;

// Every kind of building, including the town hall each city starts with.
export type BuildingKind =
  | "hall"
  | "house"
  | "park"
  | "farm"
  | "fishing-dock"
  | "lumber-camp"
  | "hunting-lodge"
  | "clay-pit"
  | "copper-mine";

// The buildings students can place: everything but the town hall.
export type BuildableKind = Exclude<BuildingKind, "hall">;

// One building kind's rules: cost, workers, output, pollution and where it may
// go.
export interface BuildingDef {
  name: string;
  // Lower case, for sentences like "you have many farms".
  plural: string;
  icon: string;
  blurb: string;
  cost: Bundle;
  // Needs one of these tiles right next to it.
  needs?: TileKind;
  // Per tick, at level 1. Workers come from the city's population.
  workers: number;
  output?: Partial<Record<Good, number>>;
  pollution?: number;
  // Taken from the river or woods next to it each tick.
  takes?: { stock: "fish" | "wood" | "animals"; amount: number };
  // Extra output when this tile kind is next door.
  bonus?: {
    near: TileKind;
    output: Partial<Record<Good, number>>;
    pollution?: number;
    riverPollution?: number;
    text: string;
  };
  housing?: number;
  happiness?: number;
  // Pollution a park cleans up each tick.
  cleans?: number;
}

// The rules for every building kind.
export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  hall: {
    name: "Town Hall",
    plural: "town halls",
    icon: "🏛️",
    blurb:
      "The heart of your city. Gives homes for 6 people; its garden grows a little food and its woodlot a little wood.",
    cost: {},
    workers: 0,
    // The town garden: enough to feed the first few people while students
    // learn, never enough to grow on. The woodlot keeps a city without woods
    // building slowly; growing fast still takes trade or the market.
    output: { food: 0.5, wood: 0.2 },
    housing: 6,
  },
  house: {
    name: "Houses",
    plural: "houses",
    icon: "🏠",
    blurb: "Homes for 5 more people. More people means more workers and taxes.",
    cost: { wood: 10, clay: 6 },
    workers: 0,
    housing: 5,
  },
  park: {
    name: "Park",
    plural: "parks",
    icon: "🌳",
    blurb: "Makes people happier and cleans up a little pollution.",
    cost: { coins: 30, wood: 6 },
    workers: 0,
    happiness: 8,
    cleans: 0.2,
  },
  farm: {
    name: "Farm",
    plural: "farms",
    icon: "🌾",
    blurb: "Grows food.",
    cost: { coins: 20, wood: 5 },
    workers: 1,
    output: { food: 1 },
    bonus: {
      near: "water",
      output: { food: 0.5 },
      riverPollution: 0.05,
      text: "Next to the river: +50% food, but runoff pollutes the river.",
    },
  },
  "fishing-dock": {
    name: "Fishing Dock",
    plural: "fishing docks",
    icon: "🐟",
    blurb: "Catches fish from the river. Too many docks will empty it!",
    cost: { coins: 25, wood: 8 },
    needs: "water",
    workers: 1,
    output: { food: 1.5 },
    takes: { stock: "fish", amount: 1 },
  },
  "lumber-camp": {
    name: "Lumber Camp",
    plural: "lumber camps",
    icon: "🪓",
    blurb: "Cuts wood from the woods next to it. Forests grow back slowly.",
    cost: { coins: 15 },
    needs: "woods",
    workers: 1,
    output: { wood: 1 },
    takes: { stock: "wood", amount: 1 },
  },
  "hunting-lodge": {
    name: "Hunting Lodge",
    plural: "hunting lodges",
    icon: "🦌",
    blurb: "Hunts animals in the woods next to it.",
    cost: { coins: 15, wood: 4 },
    needs: "woods",
    workers: 1,
    output: { food: 1 },
    takes: { stock: "animals", amount: 0.5 },
  },
  "clay-pit": {
    name: "Clay Pit",
    plural: "clay pits",
    icon: "🧱",
    blurb: "Digs clay. Makes some pollution.",
    cost: { coins: 20, wood: 6 },
    workers: 1,
    output: { clay: 0.8 },
    pollution: 0.3,
    bonus: {
      near: "clay",
      output: { clay: 0.4 },
      pollution: -0.1,
      text: "Next to a clay deposit: more clay and less pollution.",
    },
  },
  "copper-mine": {
    name: "Copper Mine",
    plural: "copper mines",
    icon: "⛏️",
    blurb: "Mines copper for upgrades. Makes a lot of pollution.",
    cost: { coins: 40, wood: 10, clay: 8 },
    workers: 1,
    output: { copper: 0.4 },
    pollution: 0.6,
    bonus: {
      near: "copper",
      output: { copper: 0.3 },
      pollution: -0.2,
      text: "Next to a copper deposit: more copper and less pollution.",
    },
  },
};

// The build menu, in order.
export const BUILDABLE: readonly BuildableKind[] = [
  "farm",
  "fishing-dock",
  "lumber-camp",
  "hunting-lodge",
  "clay-pit",
  "copper-mine",
  "house",
  "park",
];

// Buildings go from level 1 to 3. The tables below give each level's
// multipliers and upgrade costs.
export const MAX_LEVEL = 3;
// Index by level - 1.
export const LEVEL_OUTPUT = [1, 2, 3];
export const LEVEL_POLLUTION = [1, 1.6, 2.2];
export const LEVEL_HOUSING = [1, 1.8, 2.8];
export const LEVEL_HAPPINESS = [1, 1.5, 2];
export const UPGRADE_COST_FACTOR = [0, 1.5, 2.5];
export const UPGRADE_COPPER = [0, 2, 8];

// Rising cost: every building of a kind a city already has makes the next
// one of that kind cost this many times more (each amount rounded up). The
// first farm costs the list price, the second ×1.15, the third ×1.32.
export const COST_GROWTH = 1.15;

// Diminishing returns: a city's 4th, 5th and 6th working building of one
// kind make 85% of the usual goods, and the 7th and later 70%, so mixing
// kinds pays better than spamming one. Counted in build order among the
// buildings of that kind that are switched on.
export const SOFT_CAP: readonly { from: number; factor: number }[] = [
  { from: 4, factor: 0.85 },
  { from: 7, factor: 0.7 },
];

// Adjacency: buildings right next to each other (the four sides, as LC2
// counts neighbors) help or hurt each other. Each rule changes the building
// of `kinds` once per neighbor of `near`, counting at most `max` neighbors.
// Happiness is in points for the city; output and pollution in percent for
// that building.
export interface AdjacencyRule {
  kinds: readonly BuildingKind[];
  near: readonly BuildingKind[];
  stat: "happiness" | "output" | "pollution";
  amount: number;
  max: number;
  // Shown to students: "+2 happy from Park next door".
  source: string;
}

export const ADJACENCY: readonly AdjacencyRule[] = [
  {
    kinds: ["house"],
    near: ["park"],
    stat: "happiness",
    amount: 2,
    max: 2,
    source: "Park next door",
  },
  {
    kinds: ["house"],
    near: ["clay-pit", "copper-mine"],
    stat: "happiness",
    amount: -3,
    max: 2,
    source: "Noisy pit or mine next door",
  },
  {
    kinds: ["farm"],
    near: ["farm"],
    stat: "output",
    amount: 10,
    max: 2,
    source: "Farm next door shares tools",
  },
  {
    kinds: ["clay-pit", "copper-mine"],
    near: ["clay-pit", "copper-mine"],
    stat: "pollution",
    amount: -10,
    max: 2,
    source: "Industry next door shares a road",
  },
];
// The most a city's happiness can rise or fall from homes' neighbors, each
// way.
export const ADJACENCY_HAPPINESS_CAP = 10;

// Coverage: a park looks after the homes within `reach` steps of it
// (counting steps along rows and columns, so reach 2 is a diamond). Each
// house with no park in reach costs the city `happiness` points, down to
// `cap`. Fewer happy people pay less tax, so uncovered homes pay less.
export const COVERAGE = {
  by: ["park"] as readonly BuildingKind[],
  reach: 2,
  happiness: -2,
  cap: -10,
};

// Demand: "N people have no job" shows when this many people or more have no job
// (the same line as the "People need jobs" happiness reason).
export const JOBLESS_LIMIT = 4;
// "People need jobs" costs `base` happiness at JOBLESS_LIMIT people without a
// job, and `perExtra` more for each one past it, down to `cap`.
export const JOBLESS_PENALTY = { base: 5, perExtra: 1, cap: 10 };

// What every city starts the game with.
export const START = {
  coins: 60,
  goods: { food: 20, wood: 20, clay: 10, copper: 0 } satisfies Record<
    Good,
    number
  >,
  population: 4,
  happiness: 60,
};

// The most of any one good a city can hold.
export const STORAGE_CAP = 150;
// Food each person eats per tick.
export const FOOD_PER_PERSON = 0.1;
// Coins each person pays per tick, scaled by happiness.
export const TAX_PER_PERSON = 0.25;
// Growth progress per tick when people are fed, housed and happy enough.
export const GROWTH_RATE = 0.05;
// Growth lost per tick while people go hungry.
export const STARVE_RATE = 0.1;
// People only move in when happiness is at least this.
export const GROWTH_MIN_HAPPINESS = 40;
// How quickly happiness moves toward its target each tick.
export const HAPPINESS_EASE = 0.1;
// Share of a city's pollution that clears each tick.
export const POLLUTION_DECAY = 0.05;
// Share of a riverside city's pollution that drifts into the river each tick.
export const RIVER_DRIFT = 0.02;
// Share of the river's pollution that clears each tick. Doubled by River
// Protection.
export const RIVER_DECAY = 0.03;

// The stocks a commons holds (fish, or wood and animals), each with its
// starting amount, cap and regrowth rate.
export interface CommonsDef {
  stocks: Record<string, { start: number; cap: number; regrowth: number }>;
}

// Regrowth is logistic: fastest when half full, zero when empty or full.
// Pollution slows it. The most a commons can give forever is
// regrowth × cap / 4 per tick (2.5 fish, or 3 wood per forest).
export const COMMONS: Record<"river" | "westWoods" | "eastWoods", CommonsDef> =
  {
    river: { stocks: { fish: { start: 150, cap: 200, regrowth: 0.05 } } },
    westWoods: {
      stocks: {
        wood: { start: 250, cap: 300, regrowth: 0.04 },
        animals: { start: 50, cap: 60, regrowth: 0.05 },
      },
    },
    eastWoods: {
      stocks: {
        wood: { start: 250, cap: 300, regrowth: 0.04 },
        animals: { start: 50, cap: 60, regrowth: 0.05 },
      },
    },
  };

// Below this share of its cap, a stock has collapsed: nothing can be taken
// until it recovers past RECOVERED.
export const COLLAPSED = 0.05;
export const RECOVERED = 0.2;

// The class market: base prices, the stock it aims for, the fee between buying
// and selling, the largest order, and the coin step prices are rounded to
// (buys up, sales down; never under 1 coin).
export const MARKET = {
  base: { food: 2, wood: 2, clay: 3, copper: 8 } satisfies Record<Good, number>,
  target: 100,
  fee: 0.1,
  maxPerOrder: 20,
  priceStep: 0.5,
  // Share of the gap to `target` the market stock closes each tick.
  restock: 0.01,
};

// Limits on trade offers between cities.
// expiresAfterTicks: how long an open offer lasts at ×1; it lasts that many
// times the game's speed in ticks, so the same 3 minutes at any speed.
// keepClosedPerCity: closed offers the game keeps for each city's Trade
// tab; older ones are only in the research log.
export const TRADE = {
  maxOpenPerCity: 5,
  expiresAfterTicks: 90,
  keepClosedPerCity: 4,
};

// The policies a Town Meeting can vote on.
export type PolicyId =
  | "river-protection"
  | "clean-air"
  | "forest-reserve"
  | "park-fund"
  | "free-trade"
  | "industry-limits";

// Each policy's name and what it changes, shown when voting.
export const POLICIES: Record<PolicyId, { name: string; summary: string }> = {
  "river-protection": {
    name: "River Protection",
    summary:
      "Fishing docks catch half as much, and the river cleans itself twice as fast.",
  },
  "clean-air": {
    name: "Clean Air Act",
    summary: "Mines and clay pits make half the pollution, but 25% less stuff.",
  },
  "forest-reserve": {
    name: "Forest Reserve",
    summary:
      "Lumber camps and hunting lodges take half as much, and the woods grow back twice as fast.",
  },
  "park-fund": {
    name: "Shared Park Fund",
    summary:
      "Every city pays 20 coins once, and every city gets +10 happiness.",
  },
  "free-trade": {
    name: "Free Trade",
    summary: "The market stops charging a fee on buying and selling.",
  },
  "industry-limits": {
    name: "Industry Limits",
    summary:
      "No city may start Heavy industry research past tier 1. What's already learned stays.",
  },
};

// Events the teacher can set off.
export type EventKind = "drought" | "festival" | "flood";

// What each event does and how many ticks it lasts.
export const EVENTS: Record<
  EventKind,
  { name: string; summary: string; ticks: number }
> = {
  drought: {
    name: "Drought",
    summary: "Farms grow half as much food for a while.",
    ticks: 45,
  },
  festival: {
    name: "Festival",
    summary: "Every city is +15 happier for a while.",
    ticks: 45,
  },
  flood: {
    name: "Flood",
    summary:
      "The flood washes the river clean, but riverside cities lose 10 food.",
    ticks: 1,
  },
};

// Achievements a city can unlock.
export type GoalId =
  | "first-farm"
  | "ten-people"
  | "twenty-people"
  | "first-park"
  | "level-three"
  | "first-trade"
  | "happy-city"
  | "clean-city";

// Each goal's name, a hint for reaching it, and the one-off reward the city
// gets the moment it reaches it (added like any income, up to storage).
export const GOALS: Record<
  GoalId,
  { name: string; hint: string; reward: Bundle }
> = {
  "first-farm": {
    name: "First Harvest",
    hint: "Build a farm.",
    reward: { food: 10 },
  },
  "ten-people": {
    name: "Growing Town",
    hint: "Reach 10 people.",
    reward: { wood: 15, clay: 10, copper: 3 },
  },
  "twenty-people": {
    name: "Bustling City",
    hint: "Reach 20 people.",
    reward: { copper: 5 },
  },
  "first-park": {
    name: "Green Space",
    hint: "Build a park.",
    reward: { coins: 15 },
  },
  "level-three": {
    name: "Master Builder",
    hint: "Upgrade a building to level 3.",
    reward: { coins: 40 },
  },
  "first-trade": {
    name: "Deal Maker",
    hint: "Complete a trade with another city.",
    reward: { coins: 20 },
  },
  "happy-city": {
    name: "Joyful City",
    hint: "Reach 80 happiness.",
    reward: { coins: 30 },
  },
  "clean-city": {
    name: "Clean Machine",
    hint: "Have 6+ buildings with pollution under 5.",
    reward: { copper: 3 },
  },
};

// City and region trends for the charts: a sample every few ticks, the
// most recent ones kept.
export const HISTORY_EVERY = 5;
export const HISTORY_LENGTH = 60;

// Longest reflection a student can write, in characters.
export const REFLECTION_MAX_LENGTH = 400;
// Most reflections a game keeps; the oldest go first.
export const MAX_REFLECTIONS = 500;

// Asked on the season report. Rotates by season.
export const REFLECTION_PROMPTS = [
  "What changed in the river and woods this season? Why do you think it happened?",
  "Did your city's choices help or hurt the other cities? How?",
  "If you could make one rule for every city, what would it be, and why?",
  "What would you tell a new city to do first, and why?",
];

// Game speeds the teacher can pick.
export const SPEEDS = [1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];
// Milliseconds per tick at speed ×1.
export const TICK_MS = 2000;
