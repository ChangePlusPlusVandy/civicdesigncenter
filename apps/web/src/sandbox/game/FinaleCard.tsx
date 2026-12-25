import { useEffect } from "react";
import type { Leaderboard, PublicCity } from "@cs/idle";
import { play } from "@/lib/sound";
import { finaleLines, finaleTitle } from "./finale";

// The closing card on the projector when the game ends, over the region as
// the camera pulls back: how long the class played and who led each board.
// It stays until the page closes; reduced motion shows it without movement.
export function FinaleCard({
  season,
  boards,
  cities,
  fanfare = false,
}: {
  season: number;
  boards: readonly Leaderboard[];
  cities: readonly PublicCity[];
  // Play the closing fanfare: only when the game ended while the page was
  // open, not every time a finished game's projector is reopened.
  fanfare?: boolean;
}) {
  const lines = finaleLines(boards, cities);
  useEffect(() => {
    if (fanfare) play("finale");
  }, [fanfare]);
  return (
    <section
      aria-labelledby="finale-title"
      className="animate-finale-in pointer-events-none absolute inset-x-0 bottom-8 mx-auto w-fit max-w-[90%] rounded-3xl border bg-card px-10 py-7 text-center shadow-[0_12px_40px_rgb(22_36_27/0.2)]"
    >
      <p className="text-sm font-semibold tracking-[0.3em] text-muted-foreground uppercase">
        The end
      </p>
      <h2
        id="finale-title"
        className="mt-1 text-4xl font-semibold tracking-tight"
      >
        {finaleTitle(season)}
      </h2>
      <dl className="mt-5 grid grid-cols-2 gap-x-10 gap-y-3 text-left">
        {lines.map((line) => (
          <div key={line.title}>
            <dt className="text-sm text-muted-foreground">{line.title}</dt>
            <dd className="flex flex-wrap items-center gap-x-3 text-xl font-semibold">
              {line.winners.map((city) => (
                <span key={city.id} className="flex items-center gap-2">
                  <span
                    className="size-3 rounded-full"
                    style={{ background: city.color }}
                    aria-hidden="true"
                  />
                  {city.name}
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
