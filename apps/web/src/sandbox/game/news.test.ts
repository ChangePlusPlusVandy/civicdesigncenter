import { describe, expect, it } from "vitest";
import type { NewsItem } from "@cs/idle";
import { newestFirst, newsIcon, nextAnnouncement } from "./news";

function story(id: string, extra: Partial<NewsItem> = {}): NewsItem {
  return {
    id,
    tick: 1,
    season: 1,
    topic: "goal",
    tone: "good",
    key: id,
    headline: `Story ${id}`,
    why: "Because.",
    ...extra,
  };
}

describe("the Town Crier feed", () => {
  it("lists the newest stories first, up to the limit", () => {
    const news = ["a", "b", "c", "d"].map((id) => story(id));
    expect(newestFirst(news, 3).map((n) => n.id)).toEqual(["d", "c", "b"]);
  });

  it("announces only the newest story it hasn't read out yet", () => {
    const news = [story("a"), story("b"), story("c")];
    // Several stories arrived while waiting: only the newest is read.
    expect(nextAnnouncement(news, "a")?.id).toBe("c");
    expect(nextAnnouncement(news, "c")).toBeNull();
    expect(nextAnnouncement([], null)).toBeNull();
  });

  it("shows fish for river stories about nature", () => {
    expect(newsIcon(story("a", { topic: "nature", commons: "river" }))).toBe(
      "🐟",
    );
    expect(
      newsIcon(story("b", { topic: "nature", commons: "westWoods" })),
    ).toBe("🌲");
  });
});
