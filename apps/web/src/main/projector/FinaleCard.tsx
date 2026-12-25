import { useEffect, useState } from "react";
import type { ProjectorProjection } from "@cs/engine";
import type { Scenario } from "@cs/shared";
import { cn } from "@/lib/utils";
import { icon } from "../look";
import { PHASE_CARD_MS } from "../phaseCue";
import { finaleReason, finaleTitle, finaleTotals, natureLeft } from "./finale";

// The closing card on the projector once the game has ended (REQ-038):
// whole-class totals, never a ranking. When the game ends while the page is
// open (`rise`), it rises in after the "The end" title card has gone; a
// projector opened after the end shows it at once, without movement. The
// motion is transform-only, so the text always has full contrast, and
// reduced motion shows it without movement. It stays until the page closes.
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
  if (!shown) return null;

  const reason = finaleReason(state.endReason);
  const nature = natureLeft(scenario, state.features);
  return (
    <section
      aria-labelledby="finale-title"
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-[1.5em] z-10 mx-auto w-fit max-w-[90%] rounded-3xl border bg-card px-[2.2em] py-[1.4em] text-center shadow-[0_12px_40px_rgb(22_36_27/0.2)]",
        rise && "animate-finale-in",
      )}
    >
      <p className="text-[0.9em] font-semibold tracking-[0.3em] text-muted-foreground uppercase">
        The end
      </p>
      <h2
        id="finale-title"
        className="mt-[0.2em] text-[2.4em] leading-[1.15] font-semibold tracking-tight"
      >
        {finaleTitle(state.round)}
      </h2>
      {reason ? <p className="mt-[0.3em] text-[1.1em]">{reason}</p> : null}
      <dl className="mt-[1em] grid grid-cols-2 gap-x-[2.4em] gap-y-[0.6em] text-left tabular-nums">
        {finaleTotals(state).map((total) => (
          <div key={total.label}>
            <dt className="text-muted-foreground">{total.label}</dt>
            <dd className="text-[1.5em] leading-[1.2] font-semibold">
              {total.value}
            </dd>
          </div>
        ))}
      </dl>
      {nature.length > 0 ? (
        <>
          <h3 className="mt-[1em] text-left text-muted-foreground">
            Left in nature, of the start
          </h3>
          <ul className="mt-[0.2em] flex flex-wrap gap-x-[1.4em] gap-y-[0.2em] text-left tabular-nums">
            {nature.map((n) => (
              <li key={n.id} className="whitespace-nowrap">
                <span aria-hidden="true">{icon(n.id)}</span> {n.name}{" "}
                <span className="text-[1.2em] font-semibold">{n.left}</span>{" "}
                <span className="text-muted-foreground">of {n.start}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
