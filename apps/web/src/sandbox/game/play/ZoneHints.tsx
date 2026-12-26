// Where buildings sit: the demand chip in the HUD, the list of named
// neighbor and coverage effects, and the map's coverage rings and spots
// (IDLE-PROTOTYPE §Where you build).

import { useEffect } from "react";
import {
  COVERAGE,
  demand,
  effectSign,
  effectText,
  placementPreview,
  placementProblem,
  type BuildableKind,
  type GameMap,
  type PrivateCity,
  type Tile,
  type ZoneEffect,
} from "@cs/idle";
import { cn } from "@/lib/utils";
import { setZoneMarks, type ZoneMarks } from "@/world/CoverageRings";

// "Homes are full" / "4 people have no job", from people, homes and jobs.
export function DemandChip({ city }: { city: PrivateCity }) {
  const { needs, text } = demand(city);
  return (
    <span
      className={cn(
        "self-center rounded-full px-2 py-0.5 text-xs font-semibold",
        needs.length
          ? "bg-warn/15 text-foreground ring-1 ring-warn/40"
          : "bg-secondary text-muted-foreground",
      )}
    >
      {needs.includes("homes") ? "🏠 " : needs.includes("jobs") ? "🛠️ " : ""}
      {text}
    </span>
  );
}

export function ZoneEffects({ effects }: { effects: ZoneEffect[] }) {
  if (!effects.length) return null;
  return (
    <ul className="mt-2 space-y-1 text-sm">
      {effects.map((effect) => (
        <li
          key={effect.source}
          className={cn(
            "rounded-md px-3 py-1.5",
            effectSign(effect) > 0
              ? "bg-primary/10 text-primary"
              : "bg-warn/10 text-foreground",
          )}
        >
          {effectText(effect)}
        </li>
      ))}
    </ul>
  );
}

// The total a spot would add, for marking it good or bad.
export function previewTone(effects: ZoneEffect[]): "good" | "bad" | null {
  // Happiness points and percents differ, so whether each helps counts.
  const score = effects.reduce((sum, e) => sum + effectSign(e), 0);
  return score > 0 ? "good" : score < 0 ? "bad" : null;
}

// Keeps the 3D map's coverage rings and spots in step with what the student
// is doing: rings for the city's parks and good or bad spots while placing,
// and the ring of a selected park.
export function useZoneMarks({
  map,
  city,
  placing,
  hovered,
  selected,
}: {
  map: GameMap;
  city: PrivateCity;
  placing: BuildableKind | null;
  hovered: Tile | null;
  selected: Tile | null;
}) {
  useEffect(() => {
    const marks: ZoneMarks = { rings: [], spots: [] };
    const reach = COVERAGE.reach;
    const service = (kind: string) =>
      COVERAGE.by.includes(kind as BuildableKind);
    if (placing) {
      for (const b of city.buildings)
        if (service(b.kind)) marks.rings.push({ x: b.x, y: b.y, reach });
      for (const { x, y } of map.plotTiles(map.cityInfo(city.id))) {
        if (placementProblem(map, city, placing, x, y)) continue;
        const tone = previewTone(placementPreview(city, placing, x, y));
        if (tone) marks.spots.push({ x, y, tone });
      }
      if (
        service(placing) &&
        hovered &&
        !placementProblem(map, city, placing, hovered.x, hovered.y)
      )
        marks.rings.push({ x: hovered.x, y: hovered.y, reach });
    } else if (selected) {
      const b = city.buildings.find(
        (b) => b.x === selected.x && b.y === selected.y,
      );
      if (b && service(b.kind)) marks.rings.push({ x: b.x, y: b.y, reach });
    }
    setZoneMarks(marks);
  }, [map, city, placing, hovered, selected]);
  useEffect(() => () => setZoneMarks(null), []);
}

// One line for the placing hint: "+2 happy from Homes next to parks · …".
export function previewLine(
  city: PrivateCity,
  kind: BuildableKind,
  x: number,
  y: number,
): string {
  return placementPreview(city, kind, x, y).map(effectText).join(" · ");
}
