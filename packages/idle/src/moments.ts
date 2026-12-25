// Small moments a student can tap on their own city's map, such as a trade
// cart passing by, for a little bonus. Never needed and never shown to other
// cities or the projector. The schedule follows the tick, so it's the same
// on every device and replays exactly. See docs/IDLE-PROTOTYPE.md §Moments.

import type { Bundle } from "./content.ts";
import { fieldOf, fieldsOpen } from "./land.ts";
import { CITY_IDS, getMap, type CityId } from "./map.ts";
import type { CityState, IdleState } from "./types.ts";

export type MomentKind = "trade-cart" | "harvest-help";

export const MOMENTS: Record<
  MomentKind,
  {
    icon: string;
    text: string;
    action: string;
    // For the team feed: "Ana waved in a trade cart".
    feed: string;
    reward: Bundle;
  }
> = {
  "trade-cart": {
    icon: "🛒",
    text: "A trade cart is passing by.",
    action: "Wave it in",
    feed: "waved in a trade cart",
    reward: { coins: 10 },
  },
  "harvest-help": {
    icon: "🧺",
    text: "Neighbors offer to help with the harvest.",
    action: "Say yes",
    feed: "said yes to harvest helpers",
    reward: { food: 6 },
  },
};

// A moment comes every this many ticks (3 minutes at ×1)...
export const MOMENT_EVERY = 90;
// ...and stays this long (40 seconds at ×1).
export const MOMENT_TICKS = 20;
// The first moment comes no sooner than this, so the first minutes are
// for learning.
export const MOMENT_FIRST = 30;

export interface Moment {
  kind: MomentKind;
  // Identifies the moment: the tick it appeared.
  startTick: number;
  // The last tick it can be tapped on.
  lastTick: number;
  // Where it shows, on the city's open land.
  x: number;
  y: number;
}

// The moment showing for this city at the current tick, or null. Cities'
// moments are spread apart, so they don't all come at once.
export function momentFor(
  state: Pick<IdleState, "mapId" | "tick" | "moments">,
  city: Pick<CityState, "id"> & { land?: number },
): Moment | null {
  const slot = Math.max(CITY_IDS.indexOf(city.id), 0);
  const offset = MOMENT_FIRST + ((slot * 37) % MOMENT_EVERY);
  if (state.tick < offset) return null;
  const round = Math.floor((state.tick - offset) / MOMENT_EVERY);
  const startTick = offset + round * MOMENT_EVERY;
  if (state.tick - startTick >= MOMENT_TICKS) return null;
  if (state.moments?.[city.id] === startTick) return null;
  const map = getMap(state.mapId);
  const tiles = map
    .plotTiles(map.cityInfo(city.id))
    .filter((t) => fieldOf(map, city.id, t.x, t.y) <= fieldsOpen(city));
  const tile = tiles[(round * 7 + slot * 3) % tiles.length] ?? tiles[0];
  return {
    kind: round % 2 === 0 ? "trade-cart" : "harvest-help",
    startTick,
    lastTick: startTick + MOMENT_TICKS - 1,
    x: tile?.x ?? 0,
    y: tile?.y ?? 0,
  };
}

// The tick a city last tapped a moment on, if any.
export type MomentsClaimed = Partial<Record<CityId, number>>;
