// Spots floods in the game's event feed for the map's rain (daylight.ts).
// Kept apart from the 3D code so the pages that pass it to the lazy map
// don't load three.js.

// Days after a flood during which a map that hasn't shown its rain still
// does. The feed keeps older floods, and a page often opens before its feed
// has arrived.
export const FLOOD_NEWS_TICKS = 5;

// The feed number (seq) of the latest flood in `feed`, or 0 when there is
// none or it is old news on day `tick`. A new flood's number is always
// higher, so the map rains when it goes up.
export function latestFlood(
  feed: readonly {
    seq: number;
    tick: number;
    type: string;
    payload?: unknown;
  }[],
  tick: number,
): number {
  for (let i = feed.length - 1; i >= 0; i--) {
    const event = feed[i]!;
    const payload = event.payload as { kind?: unknown } | undefined;
    if (event.type === "event.triggered" && payload?.kind === "flood")
      return tick - event.tick <= FLOOD_NEWS_TICKS ? event.seq : 0;
  }
  return 0;
}
