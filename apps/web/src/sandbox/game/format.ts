import {
  BUILDINGS,
  CITY_POLICIES,
  type Bundle,
  EVENTS,
  GOALS,
  GOOD_INFO,
  POLICIES,
  PROJECTS,
  MOMENTS,
  RESEARCH,
  type BuildingKind,
  type CityId,
  type CityPolicyId,
  type CommonsId,
  type GameMap,
  type EventKind,
  type GoalId,
  type Good,
  type LoggedEvent,
  type PolicyId,
  type ProjectId,
  type MomentKind,
  type ResearchId,
} from "@cs/idle";

const GROUPED = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const COMPACT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

// A whole count for a small box: "3,412" up to 9,999, then "12.3K" and
// "1.2M", so a rich city's coins still fit the city strip.
export function formatCount(value: number): string {
  const whole = Math.floor(value);
  return Math.abs(whole) < 10_000
    ? GROUPED.format(whole)
    : COMPACT.format(whole);
}

// Floating panels over the 3D world: opaque, with the one soft shadow that
// separates them from the map. Resting panels on a page use `surface`.
export const panel =
  "rounded-2xl border bg-card shadow-[0_2px_12px_rgb(22_36_27/0.08)]";
export const surface = "rounded-2xl border bg-card";

export const COIN = "🪙";

export function bundleIcon(key: string): string {
  return key === "coins" ? COIN : GOOD_INFO[key as Good].icon;
}

export function bundleName(key: string): string {
  return key === "coins" ? "Coins" : GOOD_INFO[key as Good].name;
}

// A reward or bundle as short text: "+10 🌾, +15 🪙".
export function bundleText(bundle: Bundle): string {
  return Object.entries(bundle)
    .filter(([, amount]) => amount)
    .map(
      ([key, amount]) => `+${Math.round(amount * 10) / 10} ${bundleIcon(key)}`,
    )
    .join(", ");
}

// A refusal is only bad news when the student has something to fix, not when
// a teammate already did what they asked.
export function refusalTone(code: string): Toast["tone"] {
  return code === "ALREADY_DONE" ? "info" : "bad";
}

export function happinessFace(value: number): string {
  if (value >= 75) return "😄";
  if (value >= 55) return "🙂";
  if (value >= 40) return "😐";
  if (value >= 25) return "🙁";
  return "😢";
}

export interface Toast {
  id: number;
  text: string;
  tone: "good" | "bad" | "info";
}

// Plain-language messages for the game events a student should notice.
export function describeEvent(
  event: LoggedEvent,
  map: GameMap,
): { text: string; tone: Toast["tone"] } | null {
  const payload = event.payload as Record<string, unknown>;
  switch (event.type) {
    case "goal.achieved": {
      const paid = payload.reward as Bundle | undefined;
      const full = GOALS[payload.goal as GoalId].reward;
      const lost =
        paid &&
        (Object.keys(full) as (keyof Bundle)[]).some(
          (key) => (paid[key] ?? 0) < (full[key] ?? 0),
        );
      const reward = paid
        ? ` Reward: ${bundleText(paid) || "nothing"}${lost ? " (your storage is full)" : ""}`
        : "";
      return {
        text: `🏆 Goal reached: ${GOALS[payload.goal as GoalId].name}!${reward}`,
        tone: "good",
      };
    }
    case "commons.collapsed":
      return {
        text: `⚠️ ${map.commonsNames[payload.commons as CommonsId]} is used up! Nothing can be taken until it grows back.`,
        tone: "bad",
      };
    case "commons.recovered":
      return {
        text: `🌱 ${map.commonsNames[payload.commons as CommonsId]} is growing back.`,
        tone: "good",
      };
    case "policy.passed":
      return {
        text: `📜 New rule passed: ${POLICIES[payload.policyId as PolicyId].name}`,
        tone: "info",
      };
    case "event.triggered": {
      const info = EVENTS[payload.kind as EventKind];
      return { text: `${info.name}! ${info.summary}`, tone: "info" };
    }
    case "meeting.started":
      return {
        text: "🏛️ Town Meeting! Talk with your team, then vote.",
        tone: "info",
      };
    case "game.started":
      return { text: "The game has started. Build your city!", tone: "good" };
    case "game.ended":
      return { text: "The game is over. Great work!", tone: "info" };
    case "land.unlocked":
      return {
        text: `🗺️ Field ${String(payload.field)} of your land is open. More room to build!`,
        tone: "good",
      };
    case "research.completed": {
      const idea = RESEARCH[payload.researchId as ResearchId];
      return {
        text: `${idea.icon} Your city learned ${idea.name}. ${idea.effect}`,
        tone: "good",
      };
    }
    case "project.completed": {
      const project = PROJECTS[payload.projectId as ProjectId];
      return {
        text: `${project.icon} The ${project.name} is built! ${project.effect}`,
        tone: "good",
      };
    }
    default:
      return null;
  }
}

function withArticle(kind: BuildingKind): string {
  const { name } = BUILDINGS[kind];
  if (kind === "house") return name; // "Houses" is already plural.
  return `${/^[AEIOU]/.test(name) ? "an" : "a"} ${name}`;
}

// What a teammate did, for the team feed: "built a Farm".
export function describeAction(
  event: LoggedEvent,
  map: GameMap,
): string | null {
  const payload = event.payload;
  const building = (kind: BuildingKind) => BUILDINGS[kind].name;
  switch (event.type) {
    case "building.built":
      return `built ${withArticle((payload.building as { kind: BuildingKind }).kind)}`;
    case "building.upgraded":
      return `upgraded ${building(payload.kind as BuildingKind)} to level ${String(payload.after)}`;
    case "building.upgraded_all":
      return `upgraded ${String(payload.count)} ${BUILDINGS[payload.kind as BuildingKind].plural}`;
    case "building.demolished":
      return `removed ${withArticle((payload.building as { kind: BuildingKind }).kind)}`;
    case "building.toggled":
      return payload.after ? "restarted a building" : "stopped a building";
    case "market.bought":
      return `bought ${String(payload.amount)} ${GOOD_INFO[payload.good as Good].name.toLowerCase()}`;
    case "market.sold":
      return `sold ${String(payload.amount)} ${GOOD_INFO[payload.good as Good].name.toLowerCase()}`;
    case "trade.proposed":
      return `offered a trade to ${map.cityInfo((payload.offer as { to: CityId }).to).name}`;
    case "trade.accepted":
      return `accepted a trade from ${map.cityInfo((payload.offer as { from: CityId }).from).name}`;
    case "trade.declined":
      return "said no to a trade";
    case "meeting.voted":
      return `voted ${payload.after ? "yes" : "no"} on ${POLICIES[payload.policyId as PolicyId].name}`;
    case "city.policy_changed":
      return `turned ${payload.after ? "on" : "off"} ${CITY_POLICIES[payload.policyId as CityPolicyId].name}`;
    case "reflection.submitted":
      return "shared a reflection";
    case "land.unlocked":
      return payload.reason === "bought"
        ? `opened field ${String(payload.field)} of your land`
        : null;
    case "moment.claimed":
      return MOMENTS[payload.kind as MomentKind].feed;
    case "research.started":
      return `started studying ${RESEARCH[payload.researchId as ResearchId].name}`;
    case "project.contributed": {
      const given = Object.entries(payload.given as Record<string, number>)
        .map(([key, amount]) => `${amount} ${bundleName(key).toLowerCase()}`)
        .join(" and ");
      return `gave ${given} to the ${PROJECTS[payload.projectId as ProjectId].name}`;
    }
    case "goal.achieved":
      return `reached a goal: ${GOALS[payload.goal as GoalId].name} 🏆`;
    default:
      return null;
  }
}
