import type { EndReason, PublicRound } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import {
  buildingName,
  featureName,
  kindLook,
  num,
  resourceName,
} from "../look";

// The class debrief (REQ-071, REQ-072): how nature changed over the rounds,
// what happened in each round, and questions for the class drawn from it.
// It works from public data only (the projector's projection, REQ-032), and,
// as there is no win state (REQUIREMENTS §1), it never names or ranks a city.

// One nature stock, summed over every feature that holds it.
export type Series = {
  id: string;
  name: string;
  // Where it is: "the Lake", or "West Woods and East Woods".
  place: string;
  // The same for a chart label: "Lake", or "2 woods".
  short: string;
  // Harvestable resources; pollution is not one (RULE-090).
  harvest: boolean;
  // At the start, then at the end of each round.
  values: number[];
  // Where it ran out, and in which round: each feature that held it, when it
  // first reached 0. `where` is null when only one feature held it, and
  // `at` is the round's place in `values`.
  gone: { round: number; at: number; where: string | null }[];
  // What each kind of building took from it (or, for pollution, added),
  // most first.
  by: { buildingType: string; name: string; amount: number }[];
};

// What happened in one round, beside the chart.
export type RoundNote = {
  round: number;
  // Buildings placed in the round, less any removed.
  built: number;
  gifts: number;
  ranOut: string[];
};

export type Debrief = {
  rounds: number[];
  series: Series[];
  notes: RoundNote[];
  prompts: string[];
};

type Input = {
  scenario: Scenario;
  rounds: readonly PublicRound[];
  gifts: readonly { round: number }[];
  endReason: EndReason | null;
};

export function debriefOf(input: Input): Debrief {
  const series = natureSeries(input.scenario, input.rounds);
  return {
    rounds: input.rounds.map((r) => r.round),
    series,
    notes: roundNotes(input.rounds, input.gifts, series),
    prompts: prompts(input, series),
  };
}

export function natureSeries(
  scenario: Scenario,
  rounds: readonly PublicRound[],
): Series[] {
  const harvestable = new Set(
    [...scenario.resources, ...scenario.natureResources].map((r) => r.id),
  );
  const ids: string[] = [];
  for (const f of scenario.features) {
    for (const id of Object.keys(f.stocks)) if (!ids.includes(id)) ids.push(id);
  }
  // Harvestable stocks first, in the scenario's order; pollution last.
  ids.sort((a, b) => Number(harvestable.has(b)) - Number(harvestable.has(a)));
  return ids.map((id) => {
    const holders = scenario.features.filter((f) => id in f.stocks);
    const sum = (stocks: (f: string) => number | undefined) =>
      holders.reduce((n, f) => n + (stocks(f.id) ?? 0), 0);
    const values = [
      sum((f) => holders.find((h) => h.id === f)?.stocks[id]),
      ...rounds.map((r) => sum((f) => r.features[f]?.[id])),
    ];
    const harvest = harvestable.has(id);
    const gone = holders.flatMap((f) => {
      if (!harvestable.has(id) || !(f.stocks[id]! > 0)) return [];
      const i = rounds.findIndex((r) => (r.features[f.id]?.[id] ?? 0) === 0);
      return i < 0
        ? []
        : [
            {
              round: rounds[i]!.round,
              at: i + 1,
              where: holders.length > 1 ? f.name : null,
            },
          ];
    });
    const by = new Map<string, number>();
    for (const r of rounds) {
      for (const use of r.uses) {
        const change = use.change[id] ?? 0;
        // Taken from a resource; added to pollution.
        const amount = harvest ? -change : change;
        if (amount > 0) {
          by.set(use.buildingType, (by.get(use.buildingType) ?? 0) + amount);
        }
      }
    }
    return {
      id,
      name: resourceName(scenario, id),
      place: placeOf(
        scenario,
        holders.map((h) => h.id),
      ),
      short: shortPlace(holders),
      harvest,
      values,
      gone: gone.sort((a, b) => a.at - b.at),
      by: [...by]
        .map(([buildingType, amount]) => ({
          buildingType,
          name: buildingName(scenario, buildingType),
          amount,
        }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

function placeOf(scenario: Scenario, features: string[]): string {
  const names = features.map((f) => featureName(scenario, f));
  if (names.length === 1) return `the ${names[0]}`;
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} places`;
}

function shortPlace(holders: Scenario["features"]): string {
  if (holders.length === 1) return holders[0]!.name;
  const kinds = new Set(holders.map((h) => h.kind));
  return kinds.size === 1
    ? `${holders.length} ${kindLook(holders[0]!.kind).name}`
    : `${holders.length} places`;
}

function roundNotes(
  rounds: readonly PublicRound[],
  gifts: readonly { round: number }[],
  series: Series[],
): RoundNote[] {
  return rounds.map((r, i) => ({
    round: r.round,
    built: r.buildings - (i === 0 ? 0 : rounds[i - 1]!.buildings),
    gifts: gifts.filter((g) => g.round === r.round).length,
    ranOut: series.flatMap((s) =>
      s.gone
        .filter((g) => g.round === r.round)
        .map((g) => (g.where ? `${s.name} in ${g.where}` : s.name)),
    ),
  }));
}

// "Fishing Camps", for a building that ran more than once.
export const plural = (name: string) =>
  name.endsWith("s") ? name : `${name}s`;

// Up to four questions, each starting from something that happened.
export function prompts(input: Input, series: Series[]): string[] {
  const { scenario, rounds, gifts, endReason } = input;
  const last = rounds.at(-1);
  if (!last) {
    return [
      "No round finished, so nature did not change. What would your city build first next time?",
      "Which parts of nature would your city need, and who else needs them too?",
    ];
  }
  const out: string[] = [];
  const harvest = series.filter((s) => s.harvest && s.values[0]! > 0);
  const share = (s: Series) => s.values.at(-1)! / s.values[0]!;

  // The resource that lost the most, against its start.
  const fell = harvest
    // A fall of under a tenth is not much to talk about.
    .filter((s) => share(s) <= 0.9)
    .sort((a, b) => share(a) - share(b))[0];
  if (fell) {
    const end = fell.values.at(-1)!;
    // The round it got there, not the last round, when it stayed there.
    const at = fell.values.findIndex((v, i) => i > 0 && v === end);
    out.push(
      `${fell.name} in ${fell.place} dropped from ${num(fell.values[0]!)} to ${num(end)} by round ${rounds[at - 1]!.round}. Which buildings used it most?`,
    );
  }

  if (endReason === "resources_exhausted") {
    out.push(
      `Nature had nothing left by round ${last.round}. What could the class have done to make it last longer?`,
    );
  } else {
    // Another resource than the one above.
    const first = harvest
      .filter((s) => s !== fell)
      .flatMap((s) => s.gone.map((g) => ({ ...g, name: s.name })))
      .sort((a, b) => a.at - b.at)[0];
    if (first) {
      out.push(
        `${first.name}${first.where ? ` in ${first.where}` : ""} ran out in round ${first.round}. What did the cities that needed it do next?`,
      );
    }
  }

  const water = series.find((s) => !s.harvest && Math.max(...s.values) > 0);
  const cityPollution = (r: PublicRound | null) =>
    r
      ? Object.values(r.cities).reduce((n, c) => n + c.stats.pollution, 0)
      : scenario.start.stats.pollution * Object.keys(last.cities).length;
  if (water) {
    const peak = Math.max(...water.values);
    const top = water.by[0];
    out.push(
      `${water.name} in ${water.place} rose to ${num(peak)}.${top ? ` ${plural(top.name)} added ${num(top.amount)}.` : ""} How does it get back into the cities?`,
    );
  } else if (cityPollution(last) > cityPollution(null)) {
    out.push(
      `Pollution in all cities went from ${num(cityPollution(null))} to ${num(cityPollution(last))}. Where did it come from?`,
    );
  }

  const recovered = harvest.find((s) => {
    const low = Math.min(...s.values);
    const at = s.values.indexOf(low);
    return at > 0 && at < s.values.length - 1 && s.values.at(-1)! > low;
  });
  if (recovered) {
    const low = Math.min(...recovered.values);
    const at = recovered.values.indexOf(low);
    out.push(
      `${recovered.name} in ${recovered.place} grew back from ${num(low)} to ${num(recovered.values.at(-1)!)} after round ${rounds[at - 1]!.round}. What let it recover?`,
    );
  }

  out.push(
    gifts.length > 0
      ? `The cities gave each other ${num(gifts.length)} ${gifts.length === 1 ? "gift" : "gifts"}. Did sharing mean anyone had to take less from nature?`
      : "No city gave a gift. Could sharing have let the class take less from nature?",
  );

  const people = (r: PublicRound) =>
    Object.values(r.cities).reduce((n, c) => n + c.stats.population, 0);
  const startPeople =
    scenario.start.stats.population * Object.keys(last.cities).length;
  if (people(last) !== startPeople) {
    out.push(
      people(last) > startPeople
        ? `The cities grew from ${num(startPeople)} to ${num(people(last))} people. What did more people need from nature?`
        : `The cities went from ${num(startPeople)} to ${num(people(last))} people. What made people leave?`,
    );
  }
  return out.slice(0, 4);
}
