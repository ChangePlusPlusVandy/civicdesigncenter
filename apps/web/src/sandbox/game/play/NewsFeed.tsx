import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Pause, Play } from "lucide-react";
import type { CityId, NewsItem, PublicCity } from "@cs/idle";
import { panel } from "@/sandbox/game/format";
import { cn } from "@/lib/utils";
import { usePrefersReducedMotion } from "@/world/scene";
import {
  ANNOUNCE_EVERY_MS,
  TICKER_STEP_MS,
  TICKER_STORIES,
  newestFirst,
  newsIcon,
  nextAnnouncement,
  withoutToasts,
} from "../news";

function spoken(item: NewsItem): string {
  return `Town Crier: ${item.headline}. ${item.why}`;
}

// The live region: polite, and no more than one story per
// ANNOUNCE_EVERY_MS.
function useAnnouncer(news: readonly NewsItem[]): string {
  const [text, setText] = useState("");
  const announced = useRef<string | null>(news.at(-1)?.id ?? null);
  const lastAt = useRef(0);
  const [wake, setWake] = useState(0);

  useEffect(() => {
    const next = nextAnnouncement(news, announced.current);
    if (!next) return;
    const wait = lastAt.current + ANNOUNCE_EVERY_MS - Date.now();
    if (wait > 0) {
      const timer = window.setTimeout(() => setWake((n) => n + 1), wait);
      return () => window.clearTimeout(timer);
    }
    announced.current = next.id;
    lastAt.current = Date.now();
    setText(spoken(next));
  }, [news, wake]);

  return text;
}

function CityDot({ item, cities }: { item: NewsItem; cities: PublicCity[] }) {
  const color = cities.find((c) => c.id === item.city)?.color;
  if (!color) return null;
  return (
    <span
      className="mt-[0.45em] size-2.5 shrink-0 rounded-full"
      style={{ background: color }}
      aria-hidden="true"
    />
  );
}

function Story({
  item,
  cities,
  large,
}: {
  item: NewsItem;
  cities: PublicCity[];
  large?: boolean;
}) {
  return (
    <div className="flex gap-2">
      <span aria-hidden="true" className={large ? "text-2xl" : "text-base"}>
        {newsIcon(item)}
      </span>
      <div className="min-w-0">
        <p
          className={cn(
            "flex gap-1.5 font-semibold",
            large ? "text-2xl leading-8" : "text-sm leading-5",
          )}
        >
          <CityDot item={item} cities={cities} />
          <span>{item.headline}</span>
        </p>
        <p
          className={cn(
            "text-muted-foreground",
            large ? "text-lg leading-7" : "text-xs leading-4",
          )}
        >
          {item.why}
        </p>
        {item.quote ? (
          <p
            className={cn(
              "italic text-muted-foreground",
              large ? "text-lg leading-7" : "text-xs leading-4",
            )}
          >
            {item.quote}
          </p>
        ) : null}
      </div>
    </div>
  );
}

// The Town Crier: the region's news, written by the game from what every
// city can see (news.ts). "compact" is a one-line strip for a student's
// map that opens into the latest stories; "projector" is a large ticker
// that steps through the newest stories, with a pause button. With reduced
// motion, neither moves: the projector shows a still list.
export function NewsFeed({
  news,
  cities,
  variant,
  myCityId,
  className,
}: {
  news: readonly NewsItem[];
  cities: PublicCity[];
  variant: "compact" | "projector";
  // A student's city. Their screen shows toasts, so stories with one aren't
  // read out again.
  myCityId?: CityId;
  className?: string;
}) {
  const reduced = usePrefersReducedMotion();
  const aloud = useMemo(
    () => (myCityId ? withoutToasts(news, myCityId) : news),
    [news, myCityId],
  );
  const announcement = useAnnouncer(aloud);
  const live = (
    <output className="sr-only" aria-live="polite">
      {announcement}
    </output>
  );
  if (!news.length) return live;
  return variant === "compact" ? (
    <CompactFeed news={news} cities={cities} className={className}>
      {live}
    </CompactFeed>
  ) : (
    <ProjectorFeed
      news={news}
      cities={cities}
      reduced={reduced}
      className={className}
    >
      {live}
    </ProjectorFeed>
  );
}

function CompactFeed({
  news,
  cities,
  className,
  children,
}: {
  news: readonly NewsItem[];
  cities: PublicCity[];
  className?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const latest = news.at(-1) as NewsItem;
  return (
    <section
      aria-label="Town Crier news"
      className={cn(panel, "max-w-xl overflow-hidden", className)}
    >
      {children}
      {open ? (
        <ol
          id="town-crier-list"
          className="max-h-64 space-y-3 overflow-y-auto border-b p-3"
        >
          {newestFirst(news, 6).map((item) => (
            <li key={item.id}>
              <Story item={item} cities={cities} />
            </li>
          ))}
        </ol>
      ) : null}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="town-crier-list"
        className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-secondary"
      >
        <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          📰 Town Crier
        </span>
        <span
          key={latest.id}
          className="animate-toast-in min-w-0 flex-1 truncate text-sm font-semibold"
        >
          {latest.headline}
        </span>
        {open ? (
          <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronUp className="size-4 shrink-0" aria-hidden="true" />
        )}
        <span className="sr-only">
          {open ? "Hide recent news" : "Show recent news"}
        </span>
      </button>
    </section>
  );
}

function ProjectorFeed({
  news,
  cities,
  reduced,
  className,
  children,
}: {
  news: readonly NewsItem[];
  cities: PublicCity[];
  reduced: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const stories = newestFirst(news, TICKER_STORIES);
  const [paused, setPaused] = useState(false);
  const newestId = stories[0]?.id;
  // Where the ticker is, and the newest story when it got there: a new
  // story jumps the ticker back to the front.
  const [at, setAt] = useState({ newestId, index: 0 });
  const index = at.newestId === newestId ? at.index : 0;
  useEffect(() => {
    if (reduced || paused || stories.length < 2) return;
    const timer = window.setInterval(
      () =>
        setAt((current) => ({
          newestId,
          index:
            ((current.newestId === newestId ? current.index : 0) + 1) %
            stories.length,
        })),
      TICKER_STEP_MS,
    );
    return () => window.clearInterval(timer);
  }, [reduced, paused, stories.length, newestId]);

  const heading = (
    <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
      📰 Town Crier
    </h2>
  );

  if (reduced) {
    return (
      <section
        aria-label="Town Crier news"
        className={cn(panel, "space-y-3 px-5 py-4", className)}
      >
        {children}
        {heading}
        <ol className="space-y-3">
          {stories.slice(0, 3).map((item) => (
            // Only the newest where three would cover the map.
            <li
              key={item.id}
              className="not-first:hidden landscape:@2xl:not-first:block"
            >
              <Story item={item} cities={cities} large />
            </li>
          ))}
        </ol>
      </section>
    );
  }

  const current = stories[Math.min(index, stories.length - 1)] as NewsItem;
  return (
    <section
      aria-label="Town Crier news"
      className={cn(panel, "px-5 py-4", className)}
    >
      {children}
      <div className="mb-2 flex items-center gap-3">
        {heading}
        <span className="text-sm tabular-nums text-muted-foreground">
          Day {current.tick}
          {stories.length > 1 ? ` · ${index + 1} of ${stories.length}` : ""}
        </span>
        {stories.length > 1 ? (
          <button
            type="button"
            onClick={() => setPaused(!paused)}
            className="ml-auto rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
            aria-label={paused ? "Play the news" : "Pause the news"}
            aria-pressed={paused}
          >
            {paused ? (
              <Play className="size-4" aria-hidden="true" />
            ) : (
              <Pause className="size-4" aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>
      <div key={current.id} className="animate-toast-in">
        <Story item={current} cities={cities} large />
      </div>
    </section>
  );
}
