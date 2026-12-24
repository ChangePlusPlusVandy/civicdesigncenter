// The draft behind the customizer: a starting scenario plus the teacher's
// edits. Fields are named by keys such as "buildings.farm.upkeep.lumber":
// a scenario path that uses ids, not positions, for anything with an id, so a
// key stays right when buildings or cities are switched off.

import { ScenarioSchema, STAT_IDS, type Scenario } from "@cs/shared";
import { kindLook, resourceName } from "../../look";

export type Draft = {
  base: Scenario;
  // Every building and city of the base, edited; `off` and `cityCount` say
  // which of them the game uses. That way switching one back on keeps its
  // edits.
  edited: Scenario;
  off: string[];
  cityCount: number;
};

export type Problem = { key: string; message: string };

export const MIN_CITIES = 2;

export function startDraft(base: Scenario): Draft {
  return { base, edited: base, off: [], cityCount: base.cities.length };
}

// The scenario the draft stands for. Cities leave from the end of the list
// and the map keeps its size. The id stays: it names the base.
export function toScenario({ edited, off, cityCount }: Draft): Scenario {
  return {
    ...edited,
    buildings: edited.buildings.filter((b) => !off.includes(b.id)),
    cities: edited.cities.slice(0, cityCount),
  };
}

export function toggleBuilding(draft: Draft, id: string): Draft {
  const off = draft.off.includes(id)
    ? draft.off.filter((o) => o !== id)
    : [...draft.off, id];
  return { ...draft, off };
}

// --- Reading and writing by key

type Tree = Record<string, unknown>;
const isTree = (v: unknown): v is Tree => typeof v === "object" && v !== null;

const childKey = (node: unknown, step: string): string => {
  if (!Array.isArray(node)) return step;
  const i = node.findIndex((item) => isTree(item) && item.id === step);
  return i < 0 ? step : String(i);
};

export function getAt(root: unknown, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (node, step) =>
        isTree(node) ? (node as Tree)[childKey(node, step)] : undefined,
      root,
    );
}

// Lists of amounts leave out what is 0, as the built-in scenarios do.
const SPARSE = new Set(["upkeep", "output", "draws", "affects", "bonusOutput"]);

export function setAt<T>(root: T, key: string, value: unknown): T {
  return set(root, key.split("."), value) as T;
}

function set(node: unknown, steps: string[], value: unknown): unknown {
  const [step, ...rest] = steps;
  if (step === undefined) return value;
  const at = childKey(node, step);
  if (Array.isArray(node)) {
    return node.map((v, i) => (String(i) === at ? set(v, rest, value) : v));
  }
  const tree = isTree(node) ? node : {};
  if (value === 0 && rest.length === 1 && SPARSE.has(step)) {
    const { [rest[0]!]: _zero, ...others } = (tree[at] ?? {}) as Tree;
    return { ...tree, [at]: others };
  }
  return { ...tree, [at]: set(tree[at], rest, value) };
}

export const edit = (draft: Draft, key: string, value: unknown): Draft => ({
  ...draft,
  edited: setAt(draft.edited, key, value),
});

// Every value in a scenario by key.
function leaves(node: unknown, prefix = "", out = new Map<string, unknown>()) {
  if (!isTree(node)) return out.set(prefix, node);
  for (const [i, value] of Object.entries(node)) {
    const step =
      Array.isArray(node) && isTree(value) && typeof value.id === "string"
        ? value.id
        : i;
    leaves(value, prefix ? `${prefix}.${step}` : step, out);
  }
  return out;
}

// --- Sections

export const SECTIONS = ["basics", "buildings", "nature", "rules"] as const;
export type SectionId = (typeof SECTIONS)[number];

const SECTION_PARTS: Record<SectionId, (keyof Scenario)[]> = {
  basics: ["cities", "start", "auction"],
  buildings: ["buildings"],
  nature: ["features"],
  rules: ["stats"],
};

export function sectionOf(key: string): SectionId | null {
  const top = key.split(".")[0] as keyof Scenario;
  return SECTIONS.find((s) => SECTION_PARTS[s].includes(top)) ?? null;
}

// What differs from the base, as keys. An amount that is missing counts as 0.
export function changes(draft: Draft): string[] {
  const before = leaves(draft.base);
  const after = leaves(draft.edited);
  const keys = [...new Set([...before.keys(), ...after.keys()])].filter(
    (k) => (before.get(k) ?? 0) !== (after.get(k) ?? 0),
  );
  if (draft.cityCount !== draft.base.cities.length) keys.unshift("cities");
  return [...keys, ...draft.off.map((id) => `buildings.${id}`)];
}

export function resetSection(draft: Draft, section: SectionId): Draft {
  const edited = { ...draft.edited };
  for (const part of SECTION_PARTS[section]) {
    Object.assign(edited, { [part]: draft.base[part] });
  }
  return {
    base: draft.base,
    edited,
    off: section === "buildings" ? [] : draft.off,
    cityCount:
      section === "basics" ? draft.base.cities.length : draft.cityCount,
  };
}

// --- Limits and problems

export type Range = { min: number; max: number; step: number };
const whole = (min: number, max: number): Range => ({ min, max, step: 1 });

// The sensible range of every number a teacher can edit: never wider than the
// schema allows, so what passes here passes there.
const RANGES: [pattern: string, range: Range][] = [
  ["start.resources.*", whole(0, 999)],
  ["start.stats.*", whole(0, 999)],
  ["auction.lots.*", whole(1, 50)],
  ["auction.minBid", whole(1, 99)],
  ["auction.tieCost", whole(0, 99)],
  ["buildings.*.workers", whole(0, 99)],
  ["buildings.*.upkeep.*", whole(0, 99)],
  ["buildings.*.output.*", whole(-99, 99)],
  ["buildings.*.adjacency.draws.*", whole(0, 99)],
  ["buildings.*.adjacency.affects.*", whole(-99, 99)],
  ["buildings.*.adjacency.bonusOutput.*", whole(-99, 99)],
  ["features.*.stocks.*", whole(0, 9999)],
  ["features.*.regrowth.*.*", { min: 0, max: 10, step: 0.1 }],
  [
    "features.*.regrowth.*.penalties.*.perUnit",
    { min: 0, max: 10, step: 0.01 },
  ],
  ["features.*.regrowth.*.penalties.*.above", whole(0, 9999)],
  ["features.*.regrowth.*.penalties.*.divisor", whole(1, 9999)],
  ["features.*.regrowth.*.penalties.*.step", { min: 0, max: 10, step: 0.1 }],
  ["features.*.regrowth.*.penalties.*.below", whole(0, 9999)],
  ["stats.peoplePerFood", whole(1, 99)],
  ["stats.happiness.*", { min: 0, max: 100, step: 0.1 }],
  ["stats.population.*", { min: 0, max: 100, step: 0.1 }],
  ["stats.pollutionDecay", whole(0, 99)],
  ["stats.crowding.divisor", whole(1, 99)],
  ["stats.crowding.*", whole(0, 999)],
  ["stats.spread.toCityAbove", whole(0, 999)],
  ["stats.spread.*", whole(1, 99)],
];

const matches = (pattern: string, key: string) => {
  const want = pattern.split(".");
  const have = key.split(".");
  return (
    want.length === have.length &&
    want.every((step, i) => step === "*" || step === have[i])
  );
};

export function rangeOf(key: string): Range | null {
  return RANGES.find(([pattern]) => matches(pattern, key))?.[1] ?? null;
}

const NAMES = ["name", "cities.*.name", "buildings.*.name"];

// Turns an issue path into a field key. `path` may come from zod (a list) or
// from the server (a dotted string).
export function keyOfPath(
  scenario: Scenario,
  path: readonly PropertyKey[] | string,
): string {
  const steps = typeof path === "string" ? path.split(".") : path.map(String);
  let node: unknown = scenario;
  return steps
    .map((step) => {
      const inList = Array.isArray(node);
      node = isTree(node) ? node[step] : undefined;
      return inList && isTree(node) && typeof node.id === "string"
        ? node.id
        : step;
    })
    .join(".");
}

export function problemsOf(scenario: Scenario): Problem[] {
  const problems: Problem[] = [];
  for (const [key, value] of leaves(scenario)) {
    const range = rangeOf(key);
    if (range) {
      const { min, max, step } = range;
      const ok =
        typeof value === "number" &&
        value >= min &&
        value <= max &&
        (step !== 1 || Number.isInteger(value));
      if (!ok) {
        problems.push({
          key,
          message: `Enter a ${step === 1 ? "whole " : ""}number from ${min} to ${max}.`,
        });
      }
    } else if (
      NAMES.some((p) => matches(p, key)) &&
      String(value ?? "").trim() === ""
    ) {
      problems.push({ key, message: "Enter a name." });
    }
  }
  const { min, max } = scenario.auction.lots;
  if (min > max) {
    problems.push({
      key: "auction.lots.min",
      message: "The fewest can't be more than the most.",
    });
  }
  if (scenario.buildings.length === 0) {
    problems.push({
      key: "buildings",
      message: "Keep at least one building switched on.",
    });
  }

  const parsed = ScenarioSchema.safeParse(scenario);
  if (parsed.success) return problems;
  const known = new Set(problems.map((p) => p.key));
  for (const issue of parsed.error.issues) {
    const key = keyOfPath(scenario, issue.path);
    if (!known.has(key)) problems.push({ key, message: issue.message });
  }
  return problems;
}

// --- Words for a key

const WORDS: Record<string, string> = {
  name: "Name",
  "auction.lots.min": "Fewest buildings per round",
  "auction.lots.max": "Most buildings per round",
  "auction.minBid": "Lowest bid allowed",
  "auction.tieCost": "What a tie costs each city",
  "stats.peoplePerFood": "People fed by one food",
  "stats.happiness.riseAbove": "Happiness rises above this score",
  "stats.happiness.fallBelow": "Happiness falls below this score",
  "stats.population.riseAbove": "People move in above this score",
  "stats.population.fallBelow": "People leave below this score",
  "stats.pollutionDecay": "Pollution that clears by itself",
  "stats.crowding.above": "People before a city is crowded",
  "stats.crowding.from": "People who don't count as a crowd",
  "stats.crowding.divisor": "Extra people for one more pollution",
  "stats.spread.toFeatureDivisor": "City pollution for one more in the water",
  "stats.spread.toCityAbove": "Water pollution before it spreads",
  "stats.spread.toCityDivisor": "Water pollution for one more in a city",
};

const PARTS: Record<string, string> = {
  start: "At the start",
  workers: "people needed",
  upkeep: "uses",
  output: "makes",
  draws: "takes from nature",
  affects: "adds to nature",
  bonusOutput: "bonus",
  regrowth: "growth of",
  base: "each round",
  min: "slowest",
  perUnit: "drop for each unit",
  above: "nearby pollution before growth drops",
  divisor: "pollution for each drop",
  step: "size of each drop",
  below: "too low",
  color: "colour",
  name: "name",
};
const SILENT = new Set([
  "buildings",
  "cities",
  "features",
  "adjacency",
  "stocks",
  "stats",
  "resources",
  "penalties",
]);

// "Farm: uses lumber", for labels and the list of problems.
export function labelOf(scenario: Scenario, key: string): string {
  if (WORDS[key]) return WORDS[key];
  const steps = key.split(".");
  if (steps.length === 1) return PARTS[key] ?? key;
  const stock = new Set([
    ...scenario.resources.map((r) => r.id),
    ...scenario.natureResources.map((r) => r.id),
    ...STAT_IDS,
  ]);
  const [head, ...tail] = steps.flatMap((step, i) => {
    const owner = i === 1 ? getAt(scenario, `${steps[0]}.${step}.name`) : null;
    if (typeof owner === "string") return [owner || step];
    if (stock.has(step)) return [resourceName(scenario, step).toLowerCase()];
    if (SILENT.has(step) || /^\d+$/.test(step)) return [];
    return [PARTS[step] ?? step];
  });
  return tail.length ? `${head}: ${tail.join(" ")}` : (head ?? key);
}

// --- What a building's nature fields may hold (checkReferences in scenario.ts)

export function heldBy(scenario: Scenario, kind: string): string[] {
  return [
    ...new Set(
      scenario.features
        .filter((f) => f.kind === kind)
        .flatMap((f) => Object.keys(f.stocks)),
    ),
  ];
}

export const kindName = (kind: string) => kindLook(kind).name;

// --- Files and storage

// Opens a scenario as a draft. When it is one of the built-ins with parts
// changed or left out, the built-in stays the base, so what was left out can
// be switched back on and "Reset to original" means the real original.
export function openScenario(scenario: Scenario, builtIns: Scenario[]): Draft {
  const base = builtIns.find(
    (b) =>
      b.id === scenario.id &&
      same(b.map, scenario.map) &&
      same(ids(b.features), ids(scenario.features)) &&
      same(b.resources, scenario.resources) &&
      same(b.natureResources, scenario.natureResources) &&
      same(
        ids(b.cities).slice(0, scenario.cities.length),
        ids(scenario.cities),
      ),
  );
  const used = new Set(ids(scenario.buildings));
  if (
    !base ||
    scenario.cities.length < MIN_CITIES ||
    !same(
      ids(base.buildings).filter((id) => used.has(id)),
      ids(scenario.buildings),
    )
  ) {
    return startDraft(scenario);
  }
  return {
    base,
    edited: {
      ...scenario,
      buildings: base.buildings.map(
        (b) => scenario.buildings.find((s) => s.id === b.id) ?? b,
      ),
      cities: base.cities.map((c, i) => scenario.cities[i] ?? c),
    },
    off: ids(base.buildings).filter((id) => !used.has(id)),
    cityCount: scenario.cities.length,
  };
}

const ids = (list: { id: string }[]) => list.map((item) => item.id);

function same(a: unknown, b: unknown): boolean {
  const left = leaves(a);
  const right = leaves(b);
  return (
    left.size === right.size && [...left].every(([k, v]) => right.get(k) === v)
  );
}

export function readScenarioFile(
  text: string,
): { ok: true; scenario: Scenario } | { ok: false; problems: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, problems: ["It isn't a JSON file."] };
  }
  const parsed = ScenarioSchema.safeParse(raw);
  if (parsed.success) return { ok: true, scenario: parsed.data };
  return {
    ok: false,
    problems: parsed.error.issues.map((i) =>
      i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message,
    ),
  };
}

const STORAGE_KEY = "citysettlers:draft";

export function saveDraft(draft: Draft | null): void {
  try {
    if (draft) localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Blocked storage: the draft lives until a refresh.
  }
}

export function loadDraft(): Draft | null {
  try {
    return parseDraft(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

// Null for anything that is not a draft of this version of the schema. The
// edits may be invalid (a half-typed number), so only their shape is checked:
// the same fields as the base.
export function parseDraft(text: string | null): Draft | null {
  if (!text) return null;
  const raw = JSON.parse(text) as Draft;
  if (!ScenarioSchema.safeParse(raw.base).success) return null;
  if (!Array.isArray(raw.off) || !Number.isInteger(raw.cityCount)) return null;
  problemsOf(toScenario(raw)); // Throws when a part is missing.
  return raw;
}
