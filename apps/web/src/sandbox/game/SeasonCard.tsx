import { useEffect, useRef } from "react";
import type { MeetingResult } from "@cs/idle";
import { TitleCard, type TitleCardText } from "@/components/TitleCard";
import { useTimed } from "@/lib/useTimed";
import { SEASON_CARD_MS, seasonLine, seasonStarted } from "./seasonCue";
import { play } from "@/lib/sound";

// A title card across the map when a new season starts.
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
  const [card, show] = useTimed<TitleCardText>(SEASON_CARD_MS);

  // New results alone start no card: the season has not gone up.
  useEffect(() => {
    const before = previous.current;
    previous.current = season;
    if (!seasonStarted(before, season)) return;
    show({
      eyebrow: "A new season",
      title: `Season ${season}`,
      line: seasonLine(results, season),
    });
    if (sound) play("season");
  }, [season, results, sound, show]);

  return <TitleCard text={card} />;
}
