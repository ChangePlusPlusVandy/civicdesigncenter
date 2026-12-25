// Where buildings sit in a city: adjacency (neighbors help or hurt each
// other), coverage (homes need a park within reach) and demand (homes versus
// jobs). Every effect is a named contribution so the game can show it.
// Only a city's own buildings count; plots never touch.

import {
  ADJACENCY,
  ADJACENCY_HAPPINESS_CAP,
  COVERAGE,
  JOBLESS_LIMIT,
  type AdjacencyRule,
  type BuildingKind,
} from "./content.ts";
import type { Building, CityState } from "./types.ts";

type Spot = Pick<Building, "kind" | "x" | "y">;
type Buildings = Pick<CityState, "buildings">;

// One named reason a building or a city does better or worse. Happiness is
// in points; output and pollution in percent.
export interface ZoneEffect {
  source: string;
  stat: AdjacencyRule["stat"];
  amount: number;
}

// Steps between two cells along rows and columns.
export function steps(
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

// What a building of `kind` at (x, y) gets from its neighbors, one effect per
// rule that applies. `others` are the city's other buildings.
export function adjacencyEffects(
  others: readonly Spot[],
  spot: Spot,
): ZoneEffect[] {
  const effects: ZoneEffect[] = [];
  for (const rule of ADJACENCY) {
    if (!rule.kinds.includes(spot.kind)) continue;
    const count = others.filter(
      (other) =>
        other !== spot &&
        rule.near.includes(other.kind) &&
        steps(other, spot) === 1,
    ).length;
    const counted = Math.min(count, rule.max);
    if (counted) {
      effects.push({
        source: counted > 1 ? `${rule.source} (×${counted})` : rule.source,
        stat: rule.stat,
        amount: rule.amount * counted,
      });
    }
  }
  return effects;
}

// The adjacency effects on one of the city's buildings.
export function buildingAdjacency(
  city: Buildings,
  building: Spot,
): ZoneEffect[] {
  return adjacencyEffects(city.buildings, building);
}

// True if a park (or another COVERAGE building) is within reach of (x, y).
export function isCovered(city: Buildings, x: number, y: number): boolean {
  return city.buildings.some(
    (b) => COVERAGE.by.includes(b.kind) && steps(b, { x, y }) <= COVERAGE.reach,
  );
}

// The cells a coverage building at (x, y) reaches, for the map's rings.
export function coverageCells(
  x: number,
  y: number,
): { x: number; y: number }[] {
  const cells: { x: number; y: number }[] = [];
  for (let dy = -COVERAGE.reach; dy <= COVERAGE.reach; dy++) {
    for (let dx = -COVERAGE.reach; dx <= COVERAGE.reach; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= COVERAGE.reach)
        cells.push({ x: x + dx, y: y + dy });
    }
  }
  return cells;
}

// The coverage effect on a house: a penalty when no park is in reach, or
// null when it is covered or isn't a home that needs one.
export function coverageEffect(
  city: Buildings,
  building: Spot,
): ZoneEffect | null {
  if (building.kind !== "house") return null;
  if (isCovered(city, building.x, building.y)) return null;
  return {
    source: `No park within ${COVERAGE.reach} steps`,
    stat: "happiness",
    amount: COVERAGE.happiness,
  };
}

// The city-wide happiness reasons from where homes sit, each capped.
export function zoningHappiness(
  city: Buildings,
): { label: string; value: number }[] {
  let good = 0;
  let bad = 0;
  let uncovered = 0;
  for (const building of city.buildings) {
    for (const effect of buildingAdjacency(city, building)) {
      if (effect.stat !== "happiness") continue;
      if (effect.amount > 0) good += effect.amount;
      else bad += effect.amount;
    }
    if (coverageEffect(city, building)) uncovered += 1;
  }
  const factors: { label: string; value: number }[] = [];
  if (good)
    factors.push({
      label: "Homes next to parks",
      value: Math.min(good, ADJACENCY_HAPPINESS_CAP),
    });
  if (bad)
    factors.push({
      label: "Homes next to pits and mines",
      value: Math.max(bad, -ADJACENCY_HAPPINESS_CAP),
    });
  if (uncovered)
    factors.push({
      label: "Homes with no park nearby",
      value: Math.max(uncovered * COVERAGE.happiness, COVERAGE.cap),
    });
  return factors;
}

// What placing a building of `kind` at (x, y) would change: its own
// effects, the effects it would give the neighbors, and for a park the
// homes it would newly cover. For the live preview while placing.
export function placementPreview(
  city: Buildings,
  kind: BuildingKind,
  x: number,
  y: number,
): ZoneEffect[] {
  const spot: Spot = { kind, x, y };
  const effects = adjacencyEffects(city.buildings, spot);
  // What the neighbors would get, as each of them would explain it.
  const given = new Map<AdjacencyRule, number>();
  for (const neighbor of city.buildings) {
    if (steps(neighbor, spot) !== 1) continue;
    for (const rule of ADJACENCY) {
      if (!rule.kinds.includes(neighbor.kind) || !rule.near.includes(kind))
        continue;
      const already = city.buildings.filter(
        (other) =>
          other !== neighbor &&
          rule.near.includes(other.kind) &&
          steps(other, neighbor) === 1,
      ).length;
      if (already < rule.max) given.set(rule, (given.get(rule) ?? 0) + 1);
    }
  }
  for (const [rule, count] of given) {
    effects.push({
      source: count > 1 ? `${rule.source} (×${count})` : rule.source,
      stat: rule.stat,
      amount: rule.amount * count,
    });
  }
  if (kind === "house" && !isCovered(city, x, y)) {
    effects.push({
      source: `No park within ${COVERAGE.reach} steps`,
      stat: "happiness",
      amount: COVERAGE.happiness,
    });
  }
  if (COVERAGE.by.includes(kind)) {
    const newlyCovered = city.buildings.filter(
      (b) =>
        b.kind === "house" &&
        !isCovered(city, b.x, b.y) &&
        steps(b, spot) <= COVERAGE.reach,
    ).length;
    if (newlyCovered) {
      effects.push({
        source: `Reaches ${newlyCovered} home${newlyCovered > 1 ? "s" : ""} with no park`,
        stat: "happiness",
        amount: -COVERAGE.happiness * newlyCovered,
      });
    }
  }
  return effects;
}

// An effect as a short phrase: "+2 happy from Park next door",
// "+10% food from Farm next door shares tools", "−10% pollution …".
export function effectText(effect: ZoneEffect): string {
  const sign = effect.amount > 0 ? "+" : "−";
  const size = Math.abs(effect.amount);
  const what =
    effect.stat === "happiness"
      ? `${sign}${size} happy`
      : effect.stat === "output"
        ? `${sign}${size}% goods`
        : `${sign}${size}% pollution`;
  return effect.source ? `${what} from ${effect.source}` : what;
}

// Whether a city needs homes, jobs or people, in plain words, from its
// people, homes and worker places (demand).
export interface Demand {
  needs: ("homes" | "jobs" | "people")[];
  text: string;
}

export function demand(numbers: {
  population: number;
  housing: number;
  jobs: number;
}): Demand {
  const { population, housing, jobs } = numbers;
  const needs: Demand["needs"] = [];
  if (population >= housing) needs.push("homes");
  if (population - jobs >= JOBLESS_LIMIT) needs.push("jobs");
  if (jobs > population) needs.push("people");
  // The cause with its number, so two needs at once never read as a
  // contradiction ("Homes are full · 4 people have no job").
  const jobless = Math.round(population - jobs);
  const unfilled = Math.round(jobs - population);
  const words: Record<Demand["needs"][number], string> = {
    homes: "Homes are full",
    jobs: `${jobless} people have no job`,
    people:
      unfilled === 1
        ? "1 job has no worker"
        : `${unfilled} jobs have no worker`,
  };
  return {
    needs,
    text: needs.length
      ? needs.map((need) => words[need]).join(" · ")
      : "Homes and jobs are balanced",
  };
}
