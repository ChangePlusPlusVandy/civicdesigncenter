// Spots floods in the game's event feed for the map's rain (daylight.ts).
// Kept apart from the 3D code so the pages that pass it to the lazy map
// don't load three.js.

// The feed number (seq) of the latest flood in `feed`, or 0 for none. It
// only goes up, so the map rains when it does.
export function latestFlood(
  feed: readonly { seq: number; type: string; payload?: unknown }[],
): number {
  for (let i = feed.length - 1; i >= 0; i--) {
    const event = feed[i]!;
    const payload = event.payload as { kind?: unknown } | undefined;
    if (event.type === "event.triggered" && payload?.kind === "flood")
      return event.seq;
  }
  return 0;
}
