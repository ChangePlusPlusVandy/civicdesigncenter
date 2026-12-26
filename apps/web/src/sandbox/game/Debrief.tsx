import type { Projection, StoryView } from "@cs/idle";
import { cn } from "@/lib/utils";
import {
  payments,
  storySubtitle,
  thenAndNow,
  type Change,
  type Payment,
} from "./story";
import { ValleyChart } from "./ValleyChart";

// The debrief's parts (the story of our valley, IDLE-PROTOTYPE): the same on
// the projector's summary and the teacher's Debrief panel, so the class and
// the teacher talk about the same picture. Public facts only.

const card = "rounded-[1em] border bg-card";

function arrow(change: Change): { mark: string; word: string; tone: string } {
  const diff = change.after - change.before;
  if (!diff) return { mark: "=", word: "no change", tone: "text-foreground" };
  const better = change.upIsGood === null ? null : diff > 0 === change.upIsGood;
  return {
    mark: diff > 0 ? "▲" : "▼",
    word: diff > 0 ? "up" : "down",
    tone:
      better === null
        ? "text-foreground"
        : better
          ? "text-[#2d6a47]"
          : "text-[#b42318]",
  };
}

// The valley at the start against the end, one tile per number.
export function ThenAndNow({
  story,
  className,
}: {
  story: StoryView;
  className?: string;
}) {
  const rows = thenAndNow(story);
  return (
    <dl
      className={cn(
        "grid grid-cols-[repeat(auto-fit,minmax(6.5em,1fr))] gap-[0.6em]",
        className,
      )}
    >
      {rows.map((row) => {
        const a = arrow(row);
        return (
          <div
            key={row.label}
            className="rounded-[0.75em] bg-secondary px-[0.8em] py-[0.55em]"
          >
            <dt className="text-[0.85em] font-medium text-muted-foreground">
              {row.label}
            </dt>
            {/* "before →" and "after ▲" each stay whole, and the second
                wraps under the first in a narrow tile instead of running
                under the next one. */}
            <dd className="flex flex-wrap items-baseline gap-x-[0.35em] font-semibold tabular-nums">
              <span className="whitespace-nowrap text-muted-foreground">
                <span className="text-[1.05em]">{row.before}</span>{" "}
                <span aria-hidden="true">→</span>
              </span>
              <span className="whitespace-nowrap">
                <span className="text-[1.45em]">{row.after}</span>{" "}
                <span className={cn("text-[0.9em]", a.tone)}>
                  <span aria-hidden="true">{a.mark}</span>
                  <span className="sr-only">{a.word}</span>
                </span>
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function PaymentRow({ payment }: { payment: Payment }) {
  return (
    <li>
      <p className="flex items-baseline justify-between gap-[0.5em] font-semibold">
        <span>
          <span aria-hidden="true" className="mr-[0.3em]">
            {payment.icon}
          </span>
          {payment.name}
        </span>
        <span className="text-[0.85em] font-medium text-muted-foreground">
          {payment.done
            ? "Built"
            : `${Math.round(payment.progress * 100)}% paid, not finished`}
        </span>
      </p>
      {/* One bar split by who paid, a thin gap between cities. */}
      <div
        className="mt-[0.35em] flex h-[0.9em] gap-[2px] overflow-hidden rounded-full bg-secondary"
        aria-hidden="true"
      >
        {payment.shares.map((s) => (
          <span
            key={s.city.id}
            className="h-full first:rounded-l-full last:rounded-r-full"
            style={{
              width: `${s.share * payment.progress * 100}%`,
              background: s.city.color,
            }}
          />
        ))}
      </div>
      <ul className="mt-[0.35em] flex flex-wrap gap-x-[1em] gap-y-[0.15em] text-[0.9em]">
        {payment.shares.map((s) => (
          <li key={s.city.id} className="flex items-center gap-[0.35em]">
            <span
              className="size-[0.7em] rounded-full"
              style={{ background: s.city.color }}
              aria-hidden="true"
            />
            {s.city.name}{" "}
            <span className="font-semibold tabular-nums">
              {Math.round(s.share * 100)}%
            </span>
          </li>
        ))}
      </ul>
      {payment.none.length ? (
        <p className="mt-[0.15em] text-[0.9em] text-muted-foreground">
          Paid nothing: {payment.none.map((c) => c.name).join(", ")}
        </p>
      ) : null}
    </li>
  );
}

// Each shared project's builders: who paid what share (public, like every
// project's progress).
export function WhoPaid({
  game,
  className,
}: {
  game: Projection;
  className?: string;
}) {
  const rows = payments(game.projects, game.cities);
  return rows.length ? (
    <ul className={cn("space-y-[0.8em]", className)}>
      {rows.map((p) => (
        <PaymentRow key={p.id} payment={p} />
      ))}
    </ul>
  ) : (
    <p className={cn("text-muted-foreground", className)}>
      No city paid into a class project.
    </p>
  );
}

// The questions for the class, built from what happened (story.ts).
export function Prompts({
  story,
  className,
}: {
  story: StoryView;
  className?: string;
}) {
  return (
    <ol className={cn("space-y-[0.7em]", className)}>
      {story.prompts.map((prompt, i) => (
        <li key={prompt} className="flex gap-[0.6em]">
          <span
            className="grid size-[1.6em] shrink-0 place-items-center rounded-full bg-primary text-[0.85em] font-semibold text-primary-foreground"
            aria-hidden="true"
          >
            {i + 1}
          </span>
          <span>{prompt}</span>
        </li>
      ))}
    </ol>
  );
}

// The projector's summary, held after the debrief plays: the chart, then and
// now, the questions and who paid in, all on one screen and sized from the
// screen's width so the back row can read it.
export function DebriefSummary({
  game,
  story,
  actions,
}: {
  game: Projection;
  story: StoryView;
  actions?: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby="debrief-title"
      className="absolute inset-0 z-20 grid grid-rows-[auto_minmax(0,1fr)] gap-[0.8em] overflow-hidden bg-background p-[1em] text-foreground portrait:block portrait:space-y-[0.8em] portrait:overflow-y-auto"
      style={{ fontSize: "clamp(16px, 1.2vw, 26px)" }}
    >
      <header className="flex flex-wrap items-baseline gap-x-[1em] gap-y-[0.2em]">
        <h2
          id="debrief-title"
          className="text-[2em] font-semibold leading-tight tracking-tight"
        >
          The story of our valley
        </h2>
        <p className="text-[1.1em] font-medium text-muted-foreground">
          {storySubtitle(game, story)}
        </p>
        {actions ? (
          <div className="ml-auto flex gap-[0.5em]">{actions}</div>
        ) : null}
      </header>
      <div className="grid min-h-0 grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-[0.8em] portrait:flex portrait:flex-col">
        <div
          className={cn(
            card,
            "flex min-h-0 flex-col gap-[0.6em] p-[0.9em] portrait:shrink-0",
          )}
        >
          <h3 className="text-[1.15em] font-semibold">
            The river and woods over time
          </h3>
          <ValleyChart
            story={story}
            mapId={game.mapId}
            className="min-h-0 flex-1 portrait:min-h-[22em]"
          />
          <ThenAndNow story={story} />
        </div>
        <div className="flex min-h-0 flex-col gap-[0.8em] portrait:shrink-0">
          <div
            className={cn(
              card,
              "min-h-0 flex-1 overflow-hidden p-[0.9em] portrait:shrink-0",
            )}
          >
            <h3 className="mb-[0.5em] text-[1.15em] font-semibold">
              Talk about it
            </h3>
            <Prompts story={story} className="text-[1.2em] leading-snug" />
          </div>
          <div className={cn(card, "p-[0.9em]")}>
            <h3 className="mb-[0.5em] text-[1.15em] font-semibold">
              Who paid in
            </h3>
            <WhoPaid game={game} />
          </div>
        </div>
      </div>
    </section>
  );
}
