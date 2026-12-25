import type { NewsItem } from "@cs/idle";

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
