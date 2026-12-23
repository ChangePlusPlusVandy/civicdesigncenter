// Names, icons and plain words for what a scenario holds. A scenario can add
// its own resources and buildings, so every lookup has a fallback.

import type { BuildingDef, Scenario } from "@cs/shared";
import type { Phase, SkipReason } from "@cs/engine";

const ICONS: Record<string, string> = {
  // resources and nature stocks
  lumber: "🪵",
  clay: "🧱",
  copper: "🔶",
  food: "🍎",
  fish: "🐟",
  animals: "🦌",
  pollution: "🏭",
  population: "👥",
  happiness: "🙂",
  wealth: "💰",
  // buildings
  "clay-mine": "⛏️",
  "copper-mine": "⚒️",
  farm: "🌾",
  "fishing-camp": "🎣",
  "hunting-camp": "🏹",
  "lumber-camp": "🪓",
};

export const icon = (id: string): string => ICONS[id] ?? "🔹";

const STAT_NAMES: Record<string, string> = {
  population: "People",
  happiness: "Happiness",
  pollution: "Pollution",
  fish: "Fish",
  animals: "Animals",
  wealth: "Wealth",
};

const title = (id: string) =>
  id.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

export function resourceName(scenario: Scenario, id: string): string {
  return (
    scenario.resources.find((r) => r.id === id)?.name ??
    STAT_NAMES[id] ??
    title(id)
  );
}

export function cityOf(scenario: Scenario, id: string | null) {
  return scenario.cities.find((c) => c.id === id);
}

export function cityName(scenario: Scenario, id: string | null): string {
  return cityOf(scenario, id)?.name ?? id ?? "No team";
}

export function buildingOf(
  scenario: Scenario,
  type: string,
): BuildingDef | undefined {
  return scenario.buildings.find((b) => b.id === type);
}

export function buildingName(scenario: Scenario, type: string): string {
  return buildingOf(scenario, type)?.name ?? title(type);
}

export function featureName(scenario: Scenario, id: string): string {
  return scenario.features.find((f) => f.id === id)?.name ?? title(id);
}

const KINDS: Record<string, { name: string; color: string; icon: string }> = {
  woods: { name: "woods", color: "#a9cf9b", icon: "🌲" },
  water: { name: "water", color: "#a5d3e8", icon: "🌊" },
  "clay-deposit": { name: "clay", color: "#dcae8c", icon: "🟫" },
  "copper-deposit": { name: "copper", color: "#eab676", icon: "🟧" },
};

export const kindLook = (kind: string) =>
  KINDS[kind] ?? {
    name: title(kind).toLowerCase(),
    color: "#d5d2c4",
    icon: "◻️",
  };

export const PHASES: Record<
  Phase,
  { name: string; student: string; next: string }
> = {
  lobby: {
    name: "Lobby",
    student: "Wait here. Your teacher starts the game soon.",
    next: "Start the game",
  },
  auction: {
    name: "Auction",
    student:
      "Bid on buildings. The highest bid wins. Other teams can't see yours.",
    next: "Close bids",
  },
  build: {
    name: "Build",
    student: "Place your buildings, then switch on the ones you want to run.",
    next: "Run the round",
  },
  resolve: {
    name: "Results",
    student: "See what your buildings made and how nature changed.",
    next: "Start next round",
  },
  ended: {
    name: "Game over",
    student: "The game is over. Talk about what happened.",
    next: "",
  },
};

export const SKIP_REASONS: Record<SkipReason, string> = {
  no_workers: "not enough people to work there",
  upkeep: "not enough resources to run it",
  feature_depleted: "nature nearby has run out",
};

// Error codes (GAME-RULES RULE-006, ARCHITECTURE ARCH-016) in plain words.
const ERRORS: Record<string, string> = {
  OFFLINE: "You're offline. Wait until you're connected again.",
  TIMEOUT: "The server didn't answer. Check that it worked, then try again.",
  WRONG_PHASE: "You can't do that in this part of the round.",
  GAME_PAUSED: "The game is paused.",
  NOT_PAUSED: "The game isn't paused.",
  GAME_ENDED: "The game is over.",
  FORBIDDEN: "You're not allowed to do that.",
  INVALID: "That isn't a valid action.",
  INVALID_AMOUNT: "Pick a whole number of at least 1.",
  NOT_ENOUGH_RESOURCES: "You don't have enough of that.",
  NOT_ENOUGH_WORKERS:
    "Everyone is already working. Switch a building off first.",
  INVALID_CELL: "You can only build on your own land.",
  CELL_OCCUPIED: "There's already a building there.",
  NEEDS_FEATURE: "That building must touch the right kind of nature.",
  ALREADY_PLACED: "That building is already on the map.",
  UNKNOWN_LOT: "That building is no longer in the auction.",
  UNKNOWN_BUILDING: "That building is gone.",
  NAME_TAKEN: "Someone in this game already has that name.",
  INVALID_NAME: "That name can't be used. Pick another one.",
  UNKNOWN_PLAYER: "That player is no longer in the game.",
};

export const errorText = (code: string): string =>
  ERRORS[code] ?? "That didn't work. Try again.";

export const signed = (n: number): string =>
  n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0";
