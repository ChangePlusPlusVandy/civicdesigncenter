import { useEffect, useRef, useState } from "react";
import type { GameState } from "@cs/engine";
import {
  PHASE_CARD_MS,
  phaseCardText,
  phaseChanged,
  type PhaseCardText,
} from "./phaseCue";

// A title card when the phase changes, like a chapter heading (REQ-038). It
// never blocks the page (no pointer events), screen readers hear it once, and
// reduced motion shows it without movement.
export function PhaseCard({
  state,
}: {
  state: Pick<GameState, "phase" | "round" | "endReason">;
}) {
  const previous = useRef<GameState["phase"] | null>(null);
  const latest = useRef(state);
  latest.current = state;
  const [shown, setShown] = useState<(PhaseCardText & { key: string }) | null>(
    null,
  );

  useEffect(() => {
    const before = previous.current;
    previous.current = state.phase;
    if (!phaseChanged(before, state.phase)) return;
    const text = phaseCardText(latest.current);
    setShown({ ...text, key: `${latest.current.round}-${state.phase}` });
    const timer = window.setTimeout(() => setShown(null), PHASE_CARD_MS);
    return () => window.clearTimeout(timer);
  }, [state.phase]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-[60] grid place-items-center"
    >
      {shown ? (
        <div
          key={shown.key}
          className="animate-phase-card max-w-[min(36rem,90vw)] rounded-3xl border bg-card px-10 py-6 text-center shadow-[0_12px_40px_rgb(22_36_27/0.18)]"
        >
          <p className="text-sm font-semibold tracking-[0.3em] text-muted-foreground uppercase">
            {shown.eyebrow}
          </p>
          <p className="mt-1 text-5xl font-semibold tracking-tight">
            {shown.title}
          </p>
          <p className="mt-2 text-base text-muted-foreground">{shown.line}</p>
        </div>
      ) : null}
    </div>
  );
}
