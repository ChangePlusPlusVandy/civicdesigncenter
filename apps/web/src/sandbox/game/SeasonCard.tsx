import { useEffect, useRef, useState } from "react";
import type { MeetingResult } from "@cs/idle";
import { SEASON_CARD_MS, seasonLine, seasonStarted } from "./seasonCue";
import { play } from "./sound";

// A title card across the map when a new season starts, like a chapter
// heading in a film. It never blocks the map (no pointer events), screen
// readers hear it once, and reduced motion shows it without movement.
export function SeasonCard({
  season,
  results,
  sound = false,
}: {
  season: number;
  results: readonly MeetingResult[];
  // Play the season's sting (the projector does; 30 student devices don't).
  sound?: boolean;
}) {
  const previous = useRef<number | null>(null);
  // Read when the season changes; new results alone start no card.
  const latest = useRef(results);
  latest.current = results;
  const [shown, setShown] = useState<{ season: number; line: string } | null>(
    null,
  );

  useEffect(() => {
    const before = previous.current;
    previous.current = season;
    if (!seasonStarted(before, season)) return;
    setShown({ season, line: seasonLine(latest.current, season) });
    if (sound) play("season");
    const timer = window.setTimeout(() => setShown(null), SEASON_CARD_MS);
    return () => window.clearTimeout(timer);
  }, [season, sound]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-[60] grid place-items-center"
    >
      {shown ? (
        <div
          key={shown.season}
          className="animate-season-card rounded-3xl border bg-card px-10 py-6 text-center shadow-[0_12px_40px_rgb(22_36_27/0.18)]"
        >
          <p className="text-sm font-semibold tracking-[0.3em] text-muted-foreground uppercase">
            A new season
          </p>
          <p className="mt-1 text-5xl font-semibold tracking-tight">
            Season {shown.season}
          </p>
          <p className="mt-2 text-base text-muted-foreground">{shown.line}</p>
        </div>
      ) : null}
    </div>
  );
}
