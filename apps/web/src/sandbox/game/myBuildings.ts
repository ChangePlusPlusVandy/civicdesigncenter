import type { KeyboardEvent } from "react";
import {
  BUILDINGS,
  type Building,
  type GameMap,
  type PrivateCity,
} from "@cs/idle";
import { nextIndex } from "@/lib/roving";

// The "Your buildings" list: the keyboard and screen-reader way to reach a
// building's details, next to tapping it on the 3D map (REQ-106, #159).

// Where focus goes back to when the details close: the row's building, or
// the row in the same place if the building was removed.
export interface ListSpot {
  id: string;
  index: number;
}

const STATE: Record<Building["status"], string> = {
  ok: "Working",
  stopped: "Stopped",
  "no-workers": "Needs workers",
  "commons-empty": "Nothing left nearby",
};

export interface BuildingRow {
  name: string;
  icon: string;
  // Null for the town hall, which has no levels.
  level: number | null;
  // Null for buildings without workers (houses, parks, the town hall),
  // which are always on.
  state: string | null;
  ok: boolean;
  // Counted from the plot's top-left corner, like the spot picker.
  place: string;
  label: string;
}

export function describeBuilding(
  map: GameMap,
  city: PrivateCity,
  building: Building,
): BuildingRow {
  const def = BUILDINGS[building.kind];
  const { plot } = map.cityInfo(city.id);
  const level = building.kind === "hall" ? null : building.level;
  const state = def.workers ? STATE[building.status] : null;
  const place = `Row ${building.y - plot.y + 1}, column ${building.x - plot.x + 1}`;
  return {
    name: def.name,
    icon: def.icon,
    level,
    state,
    ok: building.status === "ok",
    place,
    label: [
      def.name,
      level === null ? null : `level ${level}`,
      state?.toLowerCase(),
      place,
    ]
      .filter(Boolean)
      .join(", "),
  };
}

// The row to focus when the list comes back: the same building, else the
// row now in its place, else none (-1) when the list is empty.
export function returnIndex(
  buildings: readonly Pick<Building, "id">[],
  spot: ListSpot,
): number {
  const found = buildings.findIndex((b) => b.id === spot.id);
  if (found >= 0) return found;
  return Math.min(spot.index, buildings.length - 1);
}

// After a building is placed from the keyboard, its details open; when they
// close, focus goes to that building's row. With no building there any more
// (removed from the details), the index is -1 and focus goes to the list's
// heading instead (REQ-106).
export function spotAt(
  buildings: readonly Pick<Building, "id" | "x" | "y">[],
  at: { x: number; y: number },
): ListSpot {
  const index = buildings.findIndex((b) => b.x === at.x && b.y === at.y);
  return { id: buildings[index]?.id ?? "", index };
}

// For each row's onKeyDown: the arrow keys move to the next or previous
// row, stopping at the ends, and Home and End jump to them. The list is one
// Tab stop; the focused row's onFocus makes it the one Tab returns to.
export function moveRow(event: KeyboardEvent<HTMLElement>) {
  const rows = [
    ...(event.currentTarget
      .closest("ul")
      ?.querySelectorAll<HTMLElement>("[data-building-row]") ?? []),
  ];
  const index = rows.indexOf(event.currentTarget);
  const next = nextIndex(event.key, index, rows.length, false);
  if (next === null) return;
  event.preventDefault();
  if (next !== index) rows[next]?.focus();
}
