import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Debrief } from "./debrief";
import { NatureChart } from "./NatureChart";

// The class debrief (REQ-071, REQ-072): the nature chart and questions drawn
// from what happened, for the projector and the teacher console alike. Sized
// in em from the screen's text size. With `reveal`, the panel rises in, the
// chart's rows wipe in one by one and then each question, after `after` ms;
// transform and clip only, never a fade, and reduced motion shows it at once.
export function DebriefPanel({
  debrief,
  reveal = false,
  after = 0,
  action,
  className,
}: {
  debrief: Debrief;
  reveal?: boolean;
  after?: number;
  // The console's "Show on projector" control.
  action?: ReactNode;
  className?: string;
}) {
  const rows = debrief.series.length;
  return (
    <section
      aria-labelledby="debrief-title"
      className={cn(
        "@container flex min-h-0 flex-col rounded-2xl border-2 border-primary/50 bg-card px-[1.2em] py-[0.7em]",
        reveal && "animate-finale-in",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-[1em] gap-y-[0.4em]">
        <div>
          <p className="text-[0.9em] font-medium text-muted-foreground">
            Debrief
          </p>
          <h2
            id="debrief-title"
            className="text-[1.6em] leading-[1.15] font-semibold tracking-tight"
          >
            How nature changed
          </h2>
        </div>
        {action}
      </div>
      {debrief.rounds.length === 0 ? (
        <p className="mt-[0.6em] text-[1.1em]">
          No round finished, so nature did not change.
        </p>
      ) : null}
      <div className="mt-[0.6em] grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-[1.4em] @max-[52em]:grid-cols-1">
        {debrief.rounds.length > 0 ? (
          <NatureChart debrief={debrief} reveal={reveal} after={after} />
        ) : null}
        <section aria-labelledby="debrief-prompts" className="min-h-0">
          <h3
            id="debrief-prompts"
            className="text-[1.1em] font-semibold tracking-tight"
          >
            Talk about it
          </h3>
          <ol className="mt-[0.3em] flex flex-col gap-[0.6em]">
            {debrief.prompts.map((prompt, i) => (
              <li
                key={prompt}
                className={cn(
                  "flex gap-[0.6em] rounded-xl bg-secondary px-[0.7em] py-[0.45em] text-[1.1em] leading-[1.3]",
                  reveal && "animate-row-reveal",
                )}
                style={
                  reveal
                    ? ({
                        "--row": rows + i,
                        "--after": `${after}ms`,
                      } as CSSProperties)
                    : undefined
                }
              >
                <span
                  aria-hidden="true"
                  className="font-semibold text-primary tabular-nums"
                >
                  {i + 1}
                </span>
                <span>{prompt}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </section>
  );
}
