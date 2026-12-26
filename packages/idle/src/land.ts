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

// Which part of the city's land a cell is: 0 for the home land (the hall, the
// cells around it, and every cell beside the river or the woods, so all
// cities share nature from the first day), 1 or 2 for the outer fields.
// Field 1 is the cells two or more rows from the hall; field 2 is the rest.
// Where the river or woods take up all of field 2, the city has one field.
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
  if (map.neighbors(x, y).some((tile) => tile.commons)) return 0;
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

// How many outer fields the city has: a field with no cells doesn't count.
export function fieldCount(map: GameMap, cityId: CityId): number {
  return fieldTiles(map, cityId, 2).length ? 2 : 1;
}

// The next field the city can open, with its index (1 or 2), or null when
// all are open.
export function nextField(
  map: GameMap,
  city: LandCity,
): { field: number; people: number; cost: number } | null {
  const open = fieldsOpen(city);
  const next = LAND_FIELDS[open];
  if (!next || open >= fieldCount(map, city.id)) return null;
  return { field: open + 1, ...next };
}

// Opens every field the city has grown into. Returns the city and an event
// per field opened.
export function growLand(
  map: GameMap,
  city: CityState,
): {
  city: CityState;
  events: GameEvent[];
} {
  let land = fieldsOpen(city);
  const events: GameEvent[] = [];
  for (;;) {
    const next = nextField(map, { id: city.id, land });
    if (!next || city.population < next.people) break;
    land = next.field;
    events.push({
      type: "land.unlocked",
      city: city.id,
      payload: { field: land, reason: "people", cost: 0 },
    });
  }
  return events.length ? { city: { ...city, land }, events } : { city, events };
}
