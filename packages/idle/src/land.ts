// Land unlocking: a city starts with the land around its town hall and
// opens the rest of its fence in two fields, for free when it grows or
// earlier for coins. See docs/IDLE-PROTOTYPE.md §Land.

import type { CityId, GameMap } from "./map.ts";
import type { CityState, GameEvent, RuleError } from "./types.ts";

// The two outer fields, in the order they open: the people that open each
// for free, and its price before then.
export const LAND_FIELDS = [
  { people: 8, cost: 40 },
  { people: 14, cost: 120 },
] as const;

// Which part of the city's land a cell is: 0 for the home land (the hall
// and the cells around it), 1 or 2 for the outer fields. Field 1 is the row
// of cells two or more rows from the hall; field 2 is the rest.
export function fieldOf(
  map: GameMap,
  cityId: CityId,
  x: number,
  y: number,
): 0 | 1 | 2 {
  const { hall } = map.cityInfo(cityId);
  const dx = Math.abs(x - hall.x);
  const dy = Math.abs(y - hall.y);
  if (dx <= 1 && dy <= 1) return 0;
  return dy >= 2 ? 1 : 2;
}

// Every cell of one part of the city's land.
export function fieldTiles(
  map: GameMap,
  cityId: CityId,
  field: 0 | 1 | 2,
): { x: number; y: number }[] {
  return map
    .plotTiles(map.cityInfo(cityId))
    .filter((tile) => fieldOf(map, cityId, tile.x, tile.y) === field);
}

// A city's land as the rules see it. `land` is how many outer fields are
// open; games saved before land unlocking have none set and all land open.
export type LandCity = Pick<CityState, "id"> & { land?: number };

// How many outer fields the city has open.
export function fieldsOpen(city: LandCity): number {
  return city.land ?? LAND_FIELDS.length;
}

// Why this cell of the city's own land is still locked, or null if it's
// open.
export function landProblem(
  map: GameMap,
  city: LandCity,
  x: number,
  y: number,
): RuleError | null {
  const field = fieldOf(map, city.id, x, y);
  if (field <= fieldsOpen(city)) return null;
  const opens = LAND_FIELDS[field - 1];
  if (!opens) return null;
  return {
    code: "LAND_LOCKED",
    message:
      field === fieldsOpen(city) + 1
        ? `This land opens when your city has ${opens.people} people, or buy it now for ${opens.cost} coins.`
        : `This land opens when your city has ${opens.people} people. Open the nearer field first.`,
  };
}

// The next field the city can open, with its index (1 or 2), or null when
// all are open.
export function nextField(
  city: LandCity,
): { field: number; people: number; cost: number } | null {
  const open = fieldsOpen(city);
  const next = LAND_FIELDS[open];
  return next ? { field: open + 1, ...next } : null;
}

// Opens every field the city has grown into. Returns the city and an event
// per field opened.
export function growLand(city: CityState): {
  city: CityState;
  events: GameEvent[];
} {
  let land = fieldsOpen(city);
  const events: GameEvent[] = [];
  while (land < LAND_FIELDS.length) {
    const next = LAND_FIELDS[land];
    if (!next || city.population < next.people) break;
    land += 1;
    events.push({
      type: "land.unlocked",
      city: city.id,
      payload: { field: land, reason: "people", cost: 0 },
    });
  }
  return events.length ? { city: { ...city, land }, events } : { city, events };
}
