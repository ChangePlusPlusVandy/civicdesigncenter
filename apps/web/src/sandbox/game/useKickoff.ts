import { useEffect, useState } from "react";
import type { Phase } from "@cs/idle";
import { play } from "@/lib/sound";
import { KICKOFF_MS, kickedOff } from "./lobby";

// True for KICKOFF_MS after the game began while this page watched the
// lobby: the camera glides onto the map and plays the season beat, a title
// card shows with the season's sting, and the tour waits. Opening the page
// on a game already running starts no kickoff. `phase` is undefined until
// the first projection arrives.
export function useKickoff(phase: Phase | undefined): boolean {
  const [previous, setPrevious] = useState<Phase | null>(null);
  const [on, setOn] = useState(false);
  // Worked out while rendering, not in an effect, so the render that first
  // sees the game running already holds the tour back.
  if (phase !== undefined && phase !== previous) {
    setPrevious(phase);
    if (kickedOff(previous, phase)) setOn(true);
  }

  useEffect(() => {
    if (!on) return;
    play("season");
    const timer = window.setTimeout(() => setOn(false), KICKOFF_MS);
    return () => window.clearTimeout(timer);
  }, [on]);

  return on;
}
