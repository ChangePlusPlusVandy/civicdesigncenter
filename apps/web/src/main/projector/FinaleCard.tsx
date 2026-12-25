import { useEffect, useState } from "react";
import type { ProjectorProjection } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { cn } from "@/lib/utils";
import { icon, num } from "../look";
import { PHASE_CARD_MS } from "../phaseCue";
import { finaleReason, finaleTitle, finaleTotals, natureLeft } from "./finale";

// The closing card on the projector once the game has ended (REQ-038):
// whole-class totals, never a ranking. It takes the place of the auction
// results and the nature box, above the gift list, so it covers nothing:
// the cities, the map and who gave to whom stay in view. When the game ends
// while the page is open (`rise`), its place is kept empty while the "The
// end" title card shows, then it rises in; a projector opened after the end
// shows it at once, without movement. The motion is transform-only, so the
// text always has full contrast, and reduced motion shows it without
// movement. It stays until the page closes.
export function FinaleCard({
  scenario,
  state,
  rise = false,
}: {
  scenario: Scenario;
  state: ProjectorProjection;
  rise?: boolean;
}) {
  const [shown, setShown] = useState(!rise);
  useEffect(() => {
    if (shown) return;
    const timer = window.setTimeout(() => setShown(true), PHASE_CARD_MS);
    return () => window.clearTimeout(timer);
  }, [shown]);

  const reason = finaleReason(state.endReason);
  const nature = natureLeft(scenario, state.features);
  return (
    <section
      aria-labelledby="finale-title"
      className={cn(
        "@container shrink-0 rounded-2xl border-2 border-primary/50 bg-card px-[1.2em] py-[0.7em] shadow-[0_12px_40px_rgb(22_36_27/0.2)]",
        // Hidden, not removed, so the gift list does not jump when it rises.
        !shown && "invisible",
        shown && rise && "animate-finale-in",
      )}
    >
      <p className="text-[0.9em] font-semibold tracking-[0.3em] text-muted-foreground uppercase">
        The end
      </p>
      <h2
        id="finale-title"
        className="text-[2em] leading-[1.15] font-semibold tracking-tight"
      >
        {finaleTitle(state.round)}
      </h2>
      {reason ? <p className="mt-[0.2em] text-[1.1em]">{reason}</p> : null}
      <dl className="mt-[0.6em] grid grid-cols-2 gap-x-[1.6em] gap-y-[0.4em] tabular-nums @min-[34em]:grid-cols-4">
        {finaleTotals(state).map((total) => (
          <div key={total.label}>
            <dt className="leading-[1.25] text-muted-foreground">
              {total.label}
            </dt>
            <dd className="text-[1.5em] leading-[1.2] font-semibold">
              {total.value}
            </dd>
          </div>
        ))}
      </dl>
      {nature.length > 0 ? (
        <>
          <h3 className="mt-[0.6em] text-muted-foreground">
            Left in nature, of the start
          </h3>
          <ul className="flex flex-wrap gap-x-[1.4em] tabular-nums">
            {nature.map((n) => (
              <li key={n.id} className="whitespace-nowrap">
                <span aria-hidden="true">{icon(n.id)}</span> {n.name}{" "}
                <span className="text-[1.2em] font-semibold">
                  {num(n.left)}
                </span>{" "}
                <span className="text-muted-foreground">of {num(n.start)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
