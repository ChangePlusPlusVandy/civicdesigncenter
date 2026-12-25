import { useEffect, useRef, useState } from "react";
import type { Building, GameMap, PrivateCity, Tile } from "@cs/idle";
import { cn } from "@/lib/utils";
import {
  describeBuilding,
  moveRow,
  returnIndex,
  type ListSpot,
} from "../myBuildings";

// One row per building on the city's land. A row opens the same details as
// tapping the building on the map (upgrade, start or stop, remove), so a
// keyboard or screen-reader player can reach them (REQ-106, #159).
export function MyBuildings({
  map,
  city,
  returnTo,
  onReturned,
  onOpen,
  onPreview,
}: {
  map: GameMap;
  city: PrivateCity;
  // The row that opened the details, to focus again now they're closed.
  returnTo: ListSpot | null;
  onReturned: () => void;
  onOpen: (building: Building, index: number) => void;
  // Outlines a row's building on the map while the row has focus.
  onPreview?: (tile: Tile | null) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [active, setActive] = useState(0);
  const buildings = city.buildings;
  const tabStop = Math.min(active, buildings.length - 1);

  // The details replace the panels, so this list mounts again when they
  // close. Put focus back on the row that opened them, unless the player
  // has already moved focus somewhere else.
  const mount = useRef({ returnTo, onReturned, buildings });
  useEffect(() => {
    const { returnTo, onReturned, buildings } = mount.current;
    if (!returnTo) return;
    onReturned();
    const focused = document.activeElement;
    if (focused && focused !== document.body) return;
    const index = returnIndex(buildings, returnTo);
    const rows = listRef.current?.querySelectorAll<HTMLElement>(
      "[data-building-row]",
    );
    if (index >= 0) setActive(index);
    (rows?.[index] ?? headingRef.current)?.focus();
  }, []);

  // The details open in place of this list, so clear the outline when it
  // goes; the details' pin marks the building instead.
  const preview = useRef(onPreview);
  useEffect(() => {
    preview.current = onPreview;
  }, [onPreview]);
  useEffect(() => () => preview.current?.(null), []);

  return (
    <section className="mt-4 border-t pt-3" aria-labelledby="my-buildings">
      <h3
        id="my-buildings"
        ref={headingRef}
        tabIndex={-1}
        className="px-1 text-sm font-semibold outline-none"
      >
        Your buildings
      </h3>
      <p className="px-1 text-xs text-muted-foreground">
        Pick one to upgrade, stop or remove it. Arrow keys move through the
        list.
      </p>
      {buildings.length === 0 ? (
        <p className="mt-2 px-1 text-sm text-muted-foreground">
          Nothing built yet.
        </p>
      ) : (
        <ul
          ref={listRef}
          className="-mx-1 mt-1.5"
          aria-labelledby="my-buildings"
        >
          {buildings.map((building, index) => {
            const row = describeBuilding(map, city, building);
            return (
              <li key={building.id}>
                <button
                  type="button"
                  data-building-row=""
                  tabIndex={index === tabStop ? 0 : -1}
                  aria-label={row.label}
                  onClick={() => onOpen(building, index)}
                  onKeyDown={moveRow}
                  onFocus={() => {
                    setActive(index);
                    onPreview?.(map.tileAt(building.x, building.y) ?? null);
                  }}
                  onBlur={() => onPreview?.(null)}
                  className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-lg leading-none"
                    aria-hidden="true"
                  >
                    {row.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-semibold">
                        {row.name}
                      </span>
                      {row.level === null ? null : (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          Level {row.level}
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {row.state ? (
                        <span
                          className={cn(
                            "font-semibold",
                            row.ok ? "text-primary" : "text-destructive",
                          )}
                        >
                          {row.state}
                        </span>
                      ) : null}
                      {row.state ? " · " : null}
                      {row.place}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
