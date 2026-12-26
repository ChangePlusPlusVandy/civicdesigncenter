import type { CityId, NewsItem } from "@cs/idle";

// Timing and helpers for the Town Crier feed (play/NewsFeed.tsx).

// Screen readers hear at most one story this often; if several arrive in
// between, they hear the newest.
export const ANNOUNCE_EVERY_MS = 15_000;
// The projector's ticker shows each of the newest stories for this long.
export const TICKER_STEP_MS = 8_000;
export const TICKER_STORIES = 5;

const ICONS: Record<NewsItem["topic"], string> = {
  game: "🏘️",
  meeting: "🏛️",
  event: "🌦️",
  nature: "🌲",
  river: "💧",
  pollution: "🏭",
  mood: "😟",
  goal: "🏆",
  build: "🔨",
  rest: "🌱",
  trade: "🤝",
  project: "🏗️",
  research: "🔬",
  policy: "📜",
};

export function newsIcon(item: NewsItem): string {
  if (item.topic === "nature" && item.commons === "river") return "🐟";
  return ICONS[item.topic];
}

// The newest stories first.
export function newestFirst(news: readonly NewsItem[], limit: number) {
  return news.slice(-limit).reverse();
}

// Stories about these come with a toast on a student's screen
// (describeEvent), which a screen reader already reads out.
const TOASTED = [
  "game-started",
  "event:",
  "passed:",
  "collapsed:",
  "recovered:",
];

// The stories the live region may read out on this student's screen: those
// without a toast. A goal or a city's own project has one only in that city.
export function withoutToasts(
  news: readonly NewsItem[],
  myCity: CityId,
): NewsItem[] {
  return news.filter(
    (item) =>
      !TOASTED.some((start) => item.key.startsWith(start)) &&
      !(item.topic === "goal" && item.city === myCity) &&
      !(item.topic === "project" && (!item.city || item.city === myCity)),
  );
}

// What the live region should say next: the newest story not yet
// announced, or null. Stories that were already there when the page opened
// count as announced, so reconnecting doesn't read out the backlog.
export function nextAnnouncement(
  news: readonly NewsItem[],
  lastAnnouncedId: string | null,
): NewsItem | null {
  const newest = news.at(-1);
  if (!newest || newest.id === lastAnnouncedId) return null;
  return newest;
}
