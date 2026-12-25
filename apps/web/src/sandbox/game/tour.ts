import type { PublicCity } from "@cs/idle";

// The projector's tour: while the game runs, the camera visits each city in
// turn so the class sees everyone's town, not just the overview.
export const TOUR_DWELL_MS = 12_000;

// The city on screen after `elapsedMs` of touring `count` cities.
export function tourIndex(
  elapsedMs: number,
  count: number,
  dwellMs = TOUR_DWELL_MS,
): number {
  if (count <= 0) return -1;
  return Math.floor(Math.max(elapsedMs, 0) / dwellMs) % count;
}

// The caption under the tour: the city's name, then plain facts the whole
// class may see (the projector gets public information only, REQ-108).
export function tourCaption(city: PublicCity): string {
  const people =
    city.population === 1 ? "1 person" : `${city.population} people`;
  return `${city.name} · ${people} · happiness ${Math.round(city.happiness)}`;
}
