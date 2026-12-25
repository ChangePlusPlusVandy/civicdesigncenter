import { useEffect, useRef, useState } from "react";
import type { PolicyId } from "@cs/idle";
import { SEASON_CARD_MS, ballotLine, meetingOpened } from "./seasonCue";
import { play } from "./sound";

// On the projector, a title card when the teacher opens a Town Meeting: the
// moment the class stops building and talks. Same look and timing as the
// season card; it never blocks the page, and screen readers hear it once.
export function MeetingCard({
  ballot,
}: {
  ballot: readonly PolicyId[] | null;
}) {
  const wasOpen = useRef<boolean | null>(null);
  const latest = useRef(ballot);
  latest.current = ballot;
  const isOpen = ballot !== null;
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    const before = wasOpen.current;
    wasOpen.current = isOpen;
    if (!meetingOpened(before, isOpen)) return;
    setLine(ballotLine(latest.current ?? []));
    play("meeting");
    const timer = window.setTimeout(() => setLine(null), SEASON_CARD_MS);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-[60] grid place-items-center"
    >
      {line !== null ? (
        <div className="animate-season-card rounded-3xl border bg-card px-10 py-6 text-center shadow-[0_12px_40px_rgb(22_36_27/0.18)]">
          <p className="text-sm font-semibold tracking-[0.3em] text-muted-foreground uppercase">
            🏛️ Town Meeting
          </p>
          <p className="mt-1 text-5xl font-semibold tracking-tight">
            Time to vote
          </p>
          {line ? (
            <p className="mt-2 text-base text-muted-foreground">{line}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
