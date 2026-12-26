// "Where does it come from?": turns the server's forecast of the next day
// (PrivateCity.forecast, worked out by the same code as the tick) into short
// lines a 10–14 year old can read. Every number here comes from the
// forecast; this file only groups and words it.

import {
  BUILDINGS,
  CITY_POLICIES,
  EVENTS,
  FOOD_PER_PERSON,
  GOALS,
  GOOD_INFO,
  GROWTH_MIN_HAPPINESS,
  GROWTH_RATE,
  POLICIES,
  POLLUTION_DECAY,
  PROJECTS,
  STARVE_RATE,
  STORAGE_CAP,
  TAX_PER_PERSON,
  type BuildingGroupLedger,
  type BuildingKind,
  type GroupEffect,
  type Good,
  type Phase,
  type PrivateCity,
} from "@cs/idle";
import { COIN, happinessFace } from "./format";

// The stats in the city strip, in order.
export type StatId = "coins" | Good | "people" | "happiness" | "pollution";

export interface BreakdownLine {
  icon: string;
  text: string;
  // Per day. Missing for lines that are only a reason.
  amount?: number;
  // Why, in the rules' own words: a bonus, a passed rule, an event.
  notes: string[];
}

export interface Breakdown {
  title: string;
  icon: string;
  // What the stat is for.
  intro: string;
  adds: BreakdownLine[];
  takes: BreakdownLine[];
  // Buildings that would add to it but aren't working, and why.
  idle: BreakdownLine[];
  notes: string[];
  // The change per day, when the stat has one.
  net?: number;
  // "Next day" when it holds a one-time goal reward.
  netLabel: "Each day" | "Next day";
  // Whether line amounts are per day (happiness reasons are points).
  perDay: boolean;
  // A short sentence that sums it up.
  summary: string;
}

// "+1.5", "−0.4", "0": up to two decimals, with a real minus sign.
export function signed(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded)}`;
}

function plural(kind: BuildingKind, count: number): string {
  const name = BUILDINGS[kind].name;
  if (kind === "hall") return "Town Hall garden";
  if (count === 1 || name.endsWith("s")) return `${count} ${name}`;
  return `${count} ${name}s`;
}

// The reasons a group's numbers are what they are, from the rules' text.
function groupNotes(
  group: BuildingGroupLedger,
  what: "goods" | "pollution" = "goods",
): string[] {
  const notes: string[] = [];
  const bonus = BUILDINGS[group.kind].bonus;
  if (group.bonus && bonus) notes.push(bonus.text);
  if (group.upgraded) {
    const [one, many] =
      what === "goods"
        ? ["makes more", "make more"]
        : ["pollutes more", "pollute more"];
    notes.push(
      group.count === 1
        ? `Upgraded, so it ${one}.`
        : `${group.upgraded} upgraded, so they ${many}.`,
    );
  }
  for (const modifier of group.modifiers) {
    notes.push(
      modifier === "drought"
        ? `${EVENTS.drought.name}: ${EVENTS.drought.summary}`
        : `${POLICIES[modifier].name}: ${POLICIES[modifier].summary}`,
    );
  }
  // Everything else with a name: too many of one kind, neighbors, the
  // city's policies, a Library, research.
  const effects = what === "goods" ? group.effects : group.pollutionEffects;
  for (const effect of effects) notes.push(effectNote(effect, group.count));
  if (what === "goods") {
    for (const effect of group.takeEffects)
      notes.push(
        `Takes ${effect.percent < 0 ? "less" : "more"} from nature: ${effectNote(effect, group.count)}`,
      );
  }
  return notes;
}

// "Library: +10%", with how many of the group it touches when not all.
function effectNote(effect: GroupEffect, count: number): string {
  const some = effect.count < count ? ` (${effect.count} of ${count})` : "";
  return `${effect.source}: ${signed(effect.percent)}%${some}`;
}

// What goals reached today paid in this stat, as a line.
function rewardLine(
  city: PrivateCity,
  key: Good | "coins",
): BreakdownLine | null {
  const { goals, paid } = city.forecast.rewards;
  const amount = paid[key];
  if (!amount) return null;
  return {
    icon: "🏆",
    // Only the goals whose reward has some of this stat.
    text: `Goal reward: ${goals
      .filter((goal) => GOALS[goal].reward[key])
      .map((goal) => GOALS[goal].name)
      .join(", ")}`,
    amount,
    notes: ["Paid once, the moment the goal is reached."],
  };
}

const IDLE_REASON: Record<
  Exclude<BuildingGroupLedger["status"], "ok">,
  string
> = {
  stopped: "Paused. Tap it on the map to start it again.",
  "no-workers": "Not enough people to work there.",
  "commons-empty": "Nothing left to take nearby until nature grows back.",
};

function idleReason(group: BuildingGroupLedger): string {
  if (group.status === "commons-empty") {
    const stock = BUILDINGS[group.kind].takes?.stock;
    if (stock === "fish") return "Not enough fish left in the river.";
    if (stock === "wood") return "Not enough trees left in the woods.";
    if (stock === "animals") return "Not enough animals left in the woods.";
  }
  return group.status === "ok" ? "" : IDLE_REASON[group.status];
}

// True if this kind of building can make the good at all.
function makes(kind: BuildingKind, good: Good): boolean {
  const def = BUILDINGS[kind];
  return Boolean(def.output?.[good] || def.bonus?.output[good]);
}

function pausedNote(phase: Phase): string | null {
  if (phase === "lobby")
    return "The game hasn't started yet. These are the numbers for each day once it does.";
  if (phase === "running") return null;
  if (phase === "ended") return "The game is over, so nothing changes now.";
  if (phase === "meeting")
    return "It's a Town Meeting, so nothing changes until the game goes on.";
  return "The game is paused, so nothing changes until it starts again.";
}

function rateSummary(name: string, net: number, once: boolean): string {
  if (once)
    return `${name} changes by ${signed(net)} the next day, with a one-time goal reward.`;
  const rounded = Math.round(net * 100) / 100;
  if (rounded > 0) return `${name} goes up by ${rounded} a day.`;
  if (rounded < 0) return `${name} goes down by ${-rounded} a day.`;
  return `${name} stays the same each day.`;
}

function goodBreakdown(city: PrivateCity, good: Good): Breakdown {
  const ledger = city.forecast;
  const info = GOOD_INFO[good];
  const adds: BreakdownLine[] = [];
  const idle: BreakdownLine[] = [];
  for (const group of ledger.buildings) {
    if (!makes(group.kind, good)) continue;
    const made = group.made[good] ?? 0;
    if (group.status === "ok") {
      adds.push({
        icon: BUILDINGS[group.kind].icon,
        text: plural(group.kind, group.count),
        amount: made,
        notes: groupNotes(group),
      });
    } else {
      idle.push({
        icon: BUILDINGS[group.kind].icon,
        text: `${plural(group.kind, group.count)} not working`,
        notes: [idleReason(group)],
      });
    }
  }

  const hasMakers = adds.length + idle.length > 0;
  const reward = rewardLine(city, good);
  if (reward) adds.push(reward);
  const takes: BreakdownLine[] = [];
  const missing = good === "food" ? ledger.food.wanted - ledger.food.eaten : 0;
  const notes: string[] = [];
  if (good === "food") {
    const { people, wanted, eaten } = ledger.food;
    takes.push({
      icon: "👥",
      text: `Eaten by ${people} ${people === 1 ? "person" : "people"}`,
      amount: -eaten,
      notes: [
        eaten < wanted
          ? `They need ${wanted} but there isn't enough. Hungry people leave!`
          : `Each person eats ${FOOD_PER_PERSON} a day.`,
      ],
    });
  } else {
    notes.push(
      good === "copper"
        ? "Nothing uses copper up by itself. You spend it to upgrade buildings."
        : `Nothing uses ${info.name.toLowerCase()} up by itself. You spend it when you build.`,
    );
  }
  if (!hasMakers) {
    notes.unshift(`None of your buildings make ${info.name.toLowerCase()}.`);
  }
  if (ledger.storageFull.includes(good)) {
    notes.push(
      `Your storage is full (${STORAGE_CAP} max), so some new ${info.name.toLowerCase()} is lost. Use, sell or trade some.`,
    );
  }
  return {
    title: info.name,
    icon: info.icon,
    intro: info.use,
    adds,
    takes,
    idle,
    notes,
    net: ledger.net[good],
    netLabel: reward ? "Next day" : "Each day",
    perDay: true,
    summary:
      missing > 0
        ? `There isn't enough food: people go without ${Math.round(missing * 100) / 100} a day.`
        : rateSummary(info.name, ledger.net[good], reward !== null),
  };
}

function coinsBreakdown(city: PrivateCity): Breakdown {
  const { people, happiness, coins, rate, upkeep } = city.forecast.taxes;
  const taxNotes = [
    `Each person pays up to ${TAX_PER_PERSON} a day. Happier people pay more: right now they're ${Math.round(happiness)}% happy.`,
  ];
  if (rate !== 1) {
    const policy =
      rate < 1 ? CITY_POLICIES["low-taxes"] : CITY_POLICIES["high-taxes"];
    taxNotes.push(
      `${policy.name}: taxes bring in ${signed(Math.round((rate - 1) * 100))}%.`,
    );
  }
  const adds: BreakdownLine[] = [
    {
      icon: "👥",
      text: `Taxes from ${people} ${people === 1 ? "person" : "people"}`,
      amount: coins,
      notes: taxNotes,
    },
  ];
  const reward = rewardLine(city, "coins");
  if (reward) adds.push(reward);
  return {
    title: "Coins",
    icon: COIN,
    intro: "Money for building, upgrading and the market.",
    adds,
    // What the city's own policies cost each day (City tab).
    takes: upkeep.map((part) => ({
      icon: "📜",
      text: part.source,
      amount: part.amount,
      notes: ["One of your city's policies. Turn it off in the City tab."],
    })),
    idle: [],
    notes: [
      "You spend coins when you build or upgrade, buy land, study research and pay into civic projects, and get or spend them at the market and in trades.",
    ],
    net: city.forecast.net.coins,
    netLabel: reward ? "Next day" : "Each day",
    perDay: true,
    summary: rateSummary("Coins", city.forecast.net.coins, reward !== null),
  };
}

// "in about 3 days": until growth, now `distance` away from ±1, gets there at
// `step` per day.
function inDays(distance: number, step: number): string {
  const days = Math.max(
    Math.ceil(Math.round((distance / step) * 1000) / 1000),
    1,
  );
  return `in about ${days} ${days === 1 ? "day" : "days"}`;
}

function peopleBreakdown(city: PrivateCity): Breakdown {
  const p = city.forecast.people;
  const happiness = Math.round(city.forecast.happiness.before);
  let summary: string;
  const notes: string[] = [];
  if (p.trend === "growing") {
    summary = `There's room and people are happy enough, so someone new moves in about every ${Math.round(1 / GROWTH_RATE)} days.`;
    notes.push(`Next new person ${inDays(1 - p.growthBefore, GROWTH_RATE)}.`);
  } else if (p.trend === "hungry") {
    summary = "There isn't enough food, so people will start to leave.";
    if (p.before > 1)
      notes.push(
        `Someone leaves ${inDays(p.growthBefore + 1, STARVE_RATE)} unless they get food.`,
      );
  } else if (p.trend === "unhappy") {
    summary = "Happiness is below 20, so people are moving away.";
    if (p.before > 1)
      notes.push(`Someone leaves ${inDays(p.growthBefore + 1, GROWTH_RATE)}.`);
  } else if (p.before >= p.housing) {
    summary = "Every home is full. Build Houses so more people can move in.";
  } else {
    summary = `People only move in when happiness is ${GROWTH_MIN_HAPPINESS} or more. Right now it's ${happiness}.`;
  }
  if (city.jobs > p.after) {
    notes.push(
      `Your buildings need ${city.jobs} workers but you have ${p.after} people, so some can't run.`,
    );
  }
  return {
    title: "People",
    icon: "👥",
    intro:
      "People work in your buildings and pay taxes. They need food, homes and a reason to be happy.",
    adds: [
      {
        icon: "🏠",
        text: `Homes for ${p.housing}`,
        notes: [`${p.after} live here now.`],
      },
    ],
    takes: [],
    idle: [],
    notes,
    netLabel: "Each day",
    perDay: false,
    summary,
  };
}

function happinessBreakdown(city: PrivateCity): Breakdown {
  const h = city.forecast.happiness;
  const line = (label: string, value: number): BreakdownLine => ({
    icon: value >= 0 ? "🙂" : "🙁",
    text: label === "Base" ? "Starting point" : label,
    amount: value,
    notes: [],
  });
  const target = Math.round(h.target);
  const now = Math.round(h.before);
  return {
    title: "Happiness",
    icon: happinessFace(h.before),
    intro: `Happy people pay more taxes, and new people only move in when happiness is ${GROWTH_MIN_HAPPINESS} or more.`,
    adds: h.factors
      .filter((f) => f.value > 0)
      .map((f) => line(f.label, f.value)),
    takes: h.factors
      .filter((f) => f.value < 0)
      .map((f) => line(f.label, f.value)),
    idle: [],
    notes: [
      "Happiness moves a little each day toward the total of these reasons (0 to 100).",
    ],
    net: h.after - h.before,
    netLabel: "Each day",
    perDay: false,
    summary:
      target === now
        ? `Happiness is ${now} and staying there.`
        : `Happiness is ${now} and heading ${target > now ? "up" : "down"} to ${target}.`,
  };
}

function pollutionBreakdown(city: PrivateCity): Breakdown {
  const ledger = city.forecast;
  const p = ledger.pollution;
  const adds = ledger.buildings
    .filter((group) => group.status === "ok" && group.pollution > 0)
    .map((group) => ({
      icon: BUILDINGS[group.kind].icon,
      text: plural(group.kind, group.count),
      amount: group.pollution,
      notes: groupNotes(group, "pollution"),
    }));
  const takes: BreakdownLine[] = [];
  if (p.fades > 0) {
    takes.push({
      icon: "🌬️",
      text: "Clears by itself",
      amount: -p.fades,
      notes: [
        `${Math.round(p.fadeRate * 100)}% of it blows away each day.`,
        ...(p.fadeRate > POLLUTION_DECAY
          ? [
              `${PROJECTS["transit-line"].name}: up from ${POLLUTION_DECAY * 100}%, because fewer people drive.`,
            ]
          : []),
      ],
    });
  }
  const parks = city.buildings.filter((b) => b.kind === "park").length;
  if (parks) {
    takes.push({
      icon: BUILDINGS.park.icon,
      text: `Cleaned by ${plural("park", parks)}`,
      amount: -p.parks,
      notes: [],
    });
  }
  const notes = [
    "Each point of pollution takes 1 away from happiness (up to 40), and it slows how fast the river and woods grow back.",
  ];
  const runoff = ledger.buildings.filter((g) => g.riverPollution > 0);
  if (runoff.length && p.runoffReaches === 0) {
    notes.push(
      `${PROJECTS["water-treatment"].name}: runoff from your buildings by the river no longer reaches it.`,
    );
  }
  for (const group of p.runoffReaches === 0 ? [] : runoff) {
    notes.push(
      `${plural(group.kind, group.count)} by the river also ${group.count === 1 ? "washes" : "wash"} ${Math.round(group.riverPollution * 100) / 100} pollution a day into the river.`,
    );
  }
  const net = p.after - p.before;
  return {
    title: "Pollution",
    icon: "🏭",
    intro: "Dirty air from mines, clay pits and other buildings.",
    adds,
    takes,
    idle: [],
    notes,
    net,
    netLabel: "Each day",
    perDay: true,
    summary:
      Math.round(net * 100) === 0
        ? "Pollution stays the same each day."
        : net > 0
          ? `Pollution goes up by ${Math.round(net * 100) / 100} a day.`
          : `Pollution goes down by ${Math.round(-net * 100) / 100} a day.`,
  };
}

// The breakdown of one stat in the city strip.
export function breakdownFor(
  stat: StatId,
  city: PrivateCity,
  phase: Phase,
): Breakdown {
  const breakdown =
    stat === "coins"
      ? coinsBreakdown(city)
      : stat === "people"
        ? peopleBreakdown(city)
        : stat === "happiness"
          ? happinessBreakdown(city)
          : stat === "pollution"
            ? pollutionBreakdown(city)
            : goodBreakdown(city, stat);
  const paused = pausedNote(phase);
  if (paused) breakdown.notes.unshift(paused);
  return breakdown;
}
