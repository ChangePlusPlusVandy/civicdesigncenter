import { useEffect, useState } from "react";
import type { PublicCity } from "@cs/idle";
import { usePrefersReducedMotion } from "@/world/scene";
import { TOUR_DWELL_MS, tourIndex } from "./tour";

// The city the projector's camera is visiting, or null for the whole map:
// only while the game runs, with more than one city, and not for viewers who
// asked for reduced motion (the tour is all camera movement).
export function useTour(
  cities: readonly PublicCity[],
  running: boolean,
): PublicCity | null {
  const reduced = usePrefersReducedMotion();
  const touring = running && !reduced && cities.length > 1;
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!touring) return;
    const start = Date.now();
    setElapsed(0);
    const timer = window.setInterval(
      () => setElapsed(Date.now() - start),
      TOUR_DWELL_MS / 4,
    );
    return () => window.clearInterval(timer);
  }, [touring]);

  if (!touring) return null;
  return cities[tourIndex(elapsed, cities.length)] ?? null;
}
