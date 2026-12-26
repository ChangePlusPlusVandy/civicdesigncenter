import type { Projection, StoryView } from "@cs/idle";
import { cn } from "@/lib/utils";
import type { DebriefChapter } from "@/world/cinematic";
import { panel } from "./format";
import { DebriefSummary, ThenAndNow, WhoPaid } from "./Debrief";
import { commonsCaption, storySubtitle, woodsToShow } from "./story";
import type { DebriefState } from "./useDebrief";
import { ValleyChart } from "./ValleyChart";

function ChapterCard({
  chapter,
  className,
  children,
  title,
}: {
  chapter: DebriefChapter;
  className?: string;
  children: React.ReactNode;
  title: string;
}) {
  return (
    <section
      aria-labelledby={`debrief-${chapter}`}
      className={cn(
        panel,
        "animate-chapter-in pointer-events-none absolute z-20 p-[1.1em]",
        className,
      )}
    >
      <h2
        id={`debrief-${chapter}`}
        className="text-[1.6em] font-semibold leading-tight tracking-tight"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

// What the projector draws over the map for the debrief: one card per
// chapter while it plays, with a button to skip ahead, then the summary.
export function DebriefShow({
  game,
  story,
  debrief,
}: {
  game: Projection;
  story: StoryView;
  debrief: DebriefState;
}) {
  const { chapter } = debrief;
  const button =
    "pointer-events-auto rounded-[0.6em] border bg-card px-[0.9em] py-[0.4em] text-[0.85em] font-semibold hover:bg-secondary";
  if (chapter === "summary")
    return (
      <DebriefSummary
        game={game}
        story={story}
        actions={
          <button type="button" className={button} onClick={debrief.replay}>
            Play the story again
          </button>
        }
      />
    );
  const woods = woodsToShow(story);
  const caption =
    chapter === "river" || chapter === "woods"
      ? commonsCaption(game.mapId, story, chapter === "river" ? "river" : woods)
      : null;
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20"
      style={{ fontSize: "clamp(16px, 1.2vw, 26px)" }}
    >
      {chapter === "title" ? (
        <ChapterCard
          key={chapter}
          chapter={chapter}
          title="The story of our valley"
          className="inset-x-0 top-1/2 mx-auto w-fit max-w-[80%] -translate-y-1/2 px-[2em] py-[1.4em] text-center [&_h2]:text-[2.6em]"
        >
          <p className="mt-[0.4em] text-[1.3em] font-medium text-muted-foreground">
            {storySubtitle(game, story)}
          </p>
          <p className="mt-[0.6em] text-[1.25em]">
            What happened to the river and the woods we all shared?
          </p>
        </ChapterCard>
      ) : chapter === "chart" ? (
        <ChapterCard
          key={chapter}
          chapter={chapter}
          title="The river and woods over time"
          // Ends above the skip button in the corner.
          className="inset-x-[3%] bottom-[3.5em] flex h-[66%] flex-col"
        >
          <ValleyChart
            story={story}
            mapId={game.mapId}
            animate
            className="mt-[0.5em] min-h-0 flex-1"
          />
        </ChapterCard>
      ) : caption ? (
        <ChapterCard
          key={chapter}
          chapter={chapter}
          title={caption.name}
          className="bottom-[5%] left-[3%] max-w-[46%]"
        >
          <ul className="mt-[0.4em] space-y-[0.2em] text-[1.3em]">
            {caption.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </ChapterCard>
      ) : chapter === "paid" ? (
        <ChapterCard
          key={chapter}
          chapter={chapter}
          title="Who paid in"
          className="inset-x-0 bottom-[5%] mx-auto w-[min(44em,90%)] text-[1.15em]"
        >
          <p className="mb-[0.6em] text-muted-foreground">
            Class projects help every city, whoever pays.
          </p>
          <WhoPaid game={game} />
        </ChapterCard>
      ) : (
        <ChapterCard
          key={chapter}
          chapter={chapter}
          title="Then and now"
          className="inset-x-0 bottom-[5%] mx-auto w-[min(52em,92%)] text-[1.15em]"
        >
          <ThenAndNow story={story} className="mt-[0.6em]" />
        </ChapterCard>
      )}
      {/* Above every chapter card (z-20), so none ever covers it. */}
      <button
        type="button"
        className={cn(button, "absolute right-[1em] bottom-[1em] z-30")}
        onClick={debrief.skip}
      >
        Skip to the summary
      </button>
    </div>
  );
}
