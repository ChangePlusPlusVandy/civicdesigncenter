// Research: each city studies ideas over time, paid in coins. Two rival
// branches (Green growth and Heavy industry) trade output against
// pollution and the commons; a small Civic branch helps either way. See
// docs/IDLE-PROTOTYPE.md §Research.
//
// This file holds the numbers and the effects; it doesn't import economy.ts,
// so economy.ts can call the effects.

import { BUILDINGS, type BuildingKind } from "./content.ts";
import type { CityId } from "./map.ts";
import type { Modifier } from "./projects.ts";
import type { CityResearch, GameEvent, IdleState } from "./types.ts";

export type ResearchBranch = "green" | "industry" | "civic";

export type ResearchId =
  | "clean-kilns"
  | "careful-harvest"
  | "solar-power"
  | "steam-engines"
  | "big-nets"
  | "factories"
  | "public-health"
  | "night-school";

export interface ResearchDef {
  name: string;
  icon: string;
  branch: ResearchBranch;
  tier: number;
  // What it does, trade-off included, in plain words.
  effect: string;
  cost: number;
  // How long it takes, in ticks.
  ticks: number;
}

export const RESEARCH_BRANCHES: Record<
  ResearchBranch,
  { name: string; blurb: string }
> = {
  green: {
    name: "Green growth",
    blurb: "Cleaner and kinder to nature, but slower.",
  },
  industry: {
    name: "Heavy industry",
    blurb: "More stuff, faster, but more pollution and more taken from nature.",
  },
  civic: { name: "Civic", blurb: "Helps your people, whichever way you grow." },
};

// Every idea, in tree order.
export const RESEARCH: Record<ResearchId, ResearchDef> = {
  "clean-kilns": {
    name: "Clean Kilns",
    icon: "🧱",
    branch: "green",
    tier: 1,
    effect:
      "Clay pits and copper mines make 30% less pollution, but 10% less stuff.",
    cost: 60,
    ticks: 30,
  },
  "careful-harvest": {
    name: "Careful Harvest",
    icon: "🌱",
    branch: "green",
    tier: 2,
    effect:
      "Fishing docks, lumber camps and hunting lodges take 40% less from nature, but make 20% less.",
    cost: 150,
    ticks: 45,
  },
  "solar-power": {
    name: "Solar Power",
    icon: "☀️",
    branch: "green",
    tier: 3,
    effect:
      "Clay pits and copper mines make 40% less pollution, but every workplace makes 10% less stuff.",
    cost: 300,
    ticks: 60,
  },
  "steam-engines": {
    name: "Steam Engines",
    icon: "🚂",
    branch: "industry",
    tier: 1,
    effect: "Clay pits and copper mines make 25% more, and 25% more pollution.",
    cost: 60,
    ticks: 30,
  },
  "big-nets": {
    name: "Big Nets and Saws",
    icon: "🎣",
    branch: "industry",
    tier: 2,
    effect:
      "Fishing docks, lumber camps and hunting lodges make 30% more, and take 30% more from nature.",
    cost: 150,
    ticks: 45,
  },
  factories: {
    name: "Factories",
    icon: "🏭",
    branch: "industry",
    tier: 3,
    effect:
      "Every workplace makes 20% more, but clay pits and copper mines make 50% more pollution.",
    cost: 300,
    ticks: 60,
  },
  "public-health": {
    name: "Public Health",
    icon: "🩺",
    branch: "civic",
    tier: 1,
    effect: "+4 happiness in your city.",
    cost: 80,
    ticks: 30,
  },
  "night-school": {
    name: "Night School",
    icon: "🎓",
    branch: "civic",
    tier: 2,
    effect: "Every workplace in your city makes 5% more.",
    cost: 200,
    ticks: 45,
  },
};

export const RESEARCH_IDS = Object.keys(RESEARCH) as ResearchId[];

// A city may start research once it has this many people.
export const RESEARCH_MIN_PEOPLE = 8;
// From this tier on, Green growth and Heavy industry rule each other out.
export const COMMIT_TIER = 2;
// The Town Meeting rule that stops Heavy industry past this tier.
export const INDUSTRY_LIMIT_TIER = 1;

const EXTRACTORS: BuildingKind[] = [
  "fishing-dock",
  "lumber-camp",
  "hunting-lodge",
];
const KILNS: BuildingKind[] = ["clay-pit", "copper-mine"];

// What each idea changes, as shares (0.25 = +25%), for which buildings. Only
// clay pits and copper mines pollute, so `pollution` changes nothing else,
// and it leaves farm runoff into the river alone.
interface ResearchEffect {
  kinds: BuildingKind[] | "workplaces";
  output?: number;
  pollution?: number;
  takes?: number;
}
const EFFECTS: Partial<Record<ResearchId, ResearchEffect>> = {
  "clean-kilns": { kinds: KILNS, output: -0.1, pollution: -0.3 },
  "careful-harvest": { kinds: EXTRACTORS, output: -0.2, takes: -0.4 },
  "solar-power": { kinds: "workplaces", output: -0.1, pollution: -0.4 },
  "steam-engines": { kinds: KILNS, output: 0.25, pollution: 0.25 },
  "big-nets": { kinds: EXTRACTORS, output: 0.3, takes: 0.3 },
  factories: { kinds: "workplaces", output: 0.2, pollution: 0.5 },
  "night-school": { kinds: "workplaces", output: 0.05 },
};
// Public Health's happiness.
export const PUBLIC_HEALTH_HAPPINESS = 4;

const EMPTY: CityResearch = { done: [], current: null };

// A city's research so far. Older saves have none.
export function cityResearch(
  state: Pick<IdleState, "research">,
  cityId: CityId,
): CityResearch {
  return state.research?.[cityId] ?? EMPTY;
}

// The rival branch a city has committed to by reaching tier 2, or null.
export function committedBranch(
  research: CityResearch,
): "green" | "industry" | null {
  const ids = [
    ...research.done,
    ...(research.current ? [research.current.id] : []),
  ];
  for (const id of ids) {
    const def = RESEARCH[id];
    if (def.branch !== "civic" && def.tier >= COMMIT_TIER) return def.branch;
  }
  return null;
}

// The rival branch this idea would close for the city if studied now, or null
// if it closes none (civic, tier 1, or a branch already chosen).
export function closesBranch(
  research: CityResearch,
  id: ResearchId,
): "green" | "industry" | null {
  const { branch, tier } = RESEARCH[id];
  if (branch === "civic" || tier < COMMIT_TIER || committedBranch(research))
    return null;
  return branch === "green" ? "industry" : "green";
}

// Why the city can't start this idea now (not counting coins), or null if it
// can. Shared by the rules and the Civic tab.
export function researchProblem(
  state: Pick<IdleState, "research" | "policies">,
  city: { id: CityId; population: number },
  id: ResearchId,
): string | null {
  const def = RESEARCH[id];
  const research = cityResearch(state, city.id);
  if (research.done.includes(id)) return "Your city already knows this.";
  if (research.current)
    return `Your city is already studying ${RESEARCH[research.current.id].name}.`;
  if (city.population < RESEARCH_MIN_PEOPLE)
    return `Research opens when your city has ${RESEARCH_MIN_PEOPLE} people.`;
  const before = RESEARCH_IDS.find(
    (other) =>
      RESEARCH[other].branch === def.branch &&
      RESEARCH[other].tier === def.tier - 1,
  );
  if (before && !research.done.includes(before))
    return `Finish ${RESEARCH[before].name} first.`;
  const committed = committedBranch(research);
  if (
    def.branch !== "civic" &&
    def.tier >= COMMIT_TIER &&
    committed &&
    committed !== def.branch
  )
    return `Your city chose ${RESEARCH_BRANCHES[committed].name}.`;
  if (
    def.branch === "industry" &&
    def.tier > INDUSTRY_LIMIT_TIER &&
    state.policies.includes("industry-limits")
  )
    return "The Industry Limits rule stops this.";
  return null;
}

// Named changes from a city's research to one building's output, pollution
// or take from nature.
export function researchModifiers(
  state: Pick<IdleState, "research">,
  cityId: CityId | undefined,
  kind: BuildingKind,
  what: "output" | "pollution" | "takes",
): Modifier[] {
  if (!cityId || !BUILDINGS[kind].workers) return [];
  const modifiers: Modifier[] = [];
  for (const id of cityResearch(state, cityId).done) {
    const effect = EFFECTS[id];
    const amount = effect?.[what];
    if (!effect || !amount) continue;
    if (effect.kinds !== "workplaces" && !effect.kinds.includes(kind)) continue;
    modifiers.push({ source: RESEARCH[id].name, amount });
  }
  return modifiers;
}

// Happiness reasons from a city's research.
export function researchHappiness(
  state: Pick<IdleState, "research">,
  cityId: CityId,
): { label: string; value: number }[] {
  return cityResearch(state, cityId).done.includes("public-health")
    ? [
        {
          label: RESEARCH["public-health"].name,
          value: PUBLIC_HEALTH_HAPPINESS,
        },
      ]
    : [];
}

// Finishes every study whose time is up by `tick`. Returns the new research
// records and one event per idea learned.
export function finishResearch(
  state: Pick<IdleState, "research" | "cityIds">,
  tick: number,
): { research: IdleState["research"]; events: GameEvent[] } {
  let research = state.research ?? {};
  const events: GameEvent[] = [];
  for (const cityId of state.cityIds) {
    const record = research[cityId];
    if (!record?.current || record.current.doneTick > tick) continue;
    const id = record.current.id;
    research = {
      ...research,
      [cityId]: { done: [...record.done, id], current: null },
    };
    events.push({
      type: "research.completed",
      city: cityId,
      payload: { researchId: id },
    });
  }
  return { research, events };
}
