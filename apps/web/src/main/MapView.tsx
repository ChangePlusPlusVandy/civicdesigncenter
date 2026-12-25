// The world map as SVG, one unit per tile (RULE-030). The city view shows
// only the team's view rectangle (RULE-032); the projector and the teacher
// see all of it.

import { useId, useState, type ReactNode } from "react";
import { mapOf, neighbours, type BuildingState, type Cell } from "@cs/engine";
import type { Rect, Scenario } from "@cs/shared";
import { PUFF_COUNT, puffStyle, useLandingIds } from "./landing";
import { buildingName, cityOf, icon, kindLook } from "./look";
import { isArrow, tileInDirection } from "./tile-keys";

export type MapViewProps = {
  scenario: Scenario;
  buildings: BuildingState[];
  // The part to show; the whole map by default.
  view?: Rect;
  selected?: Cell | null;
  // Tiles to mark as possible targets.
  targets?: Cell[];
  // Makes these tiles buttons. `cellLabel` names each one for screen readers.
  isClickable?: (cell: Cell) => boolean;
  onCell?: (cell: Cell) => void;
  cellLabel?: (cell: Cell) => string;
  showCityNames?: boolean;
  className?: string;
  children?: ReactNode;
};

const same = (a: Cell | null | undefined, b: Cell) =>
  a?.x === b.x && a.y === b.y;

export function MapView({
  scenario,
  buildings,
  view,
  selected,
  targets = [],
  isClickable,
  onCell,
  cellLabel,
  showCityNames = false,
  className,
  children,
}: MapViewProps) {
  const clip = useId();
  const map = mapOf(scenario);
  const area = view ?? { x: 0, y: 0, width: map.width, height: map.height };
  const kindOf = new Map(scenario.features.map((f) => [f.id, f.kind]));
  const tiles = map.tiles.filter(
    (t) =>
      t.x >= area.x &&
      t.y >= area.y &&
      t.x < area.x + area.width &&
      t.y < area.y + area.height,
  );
  // One path per kind of nature and one for the grid: a shape per tile makes
  // the first draw about twice as slow.
  const nature = new Map<string, string>();
  for (const t of tiles) {
    const kind = t.featureId && kindOf.get(t.featureId);
    if (!kind) continue;
    // Overlaps its right and lower neighbour, so no seams show.
    const square = `M${t.x} ${t.y}h1.02v1.02h-1.02z`;
    nature.set(kind, (nature.get(kind) ?? "") + square);
  }
  let grid = "";
  for (let i = 0; i <= area.width; i++) {
    grid += `M${area.x + i} ${area.y}v${area.height}`;
  }
  for (let i = 0; i <= area.height; i++) {
    grid += `M${area.x} ${area.y + i}h${area.width}`;
  }
  const placed = buildings.filter(
    (b): b is BuildingState & { cell: Cell } => b.cell !== null,
  );
  // Buildings placed while the page is open land with a pop and a puff of
  // dust; those already there on the first draw just show (REQ-039).
  const landing = useLandingIds(placed.map((b) => b.id));
  const buttons = onCell
    ? tiles.filter((t) => !isClickable || isClickable(t))
    : [];
  // One Tab stop for the whole map; arrow keys move between the tiles.
  const [focused, setFocused] = useState<Cell | null>(null);
  const tabStop =
    buttons.find((t) => same(focused, t)) ??
    buttons.find((t) => same(selected, t)) ??
    buttons[0];

  return (
    <svg
      viewBox={`${area.x - 0.05} ${area.y - 0.05} ${area.width + 0.1} ${area.height + 0.1}`}
      className={className}
      role="group"
      aria-label="Map"
    >
      <rect
        x={area.x}
        y={area.y}
        width={area.width}
        height={area.height}
        fill="#e6eedd"
      />
      {[...nature].map(([kind, d]) => (
        <path key={kind} d={d} fill={kindLook(kind).color} />
      ))}
      {tiles.map((t) => {
        const kind = t.featureId && kindOf.get(t.featureId);
        // A sparse icon texture: every other tile, inside the feature.
        if (!kind || (t.x + t.y) % 2 || neighbours(map, t.x, t.y).length < 3) {
          return null;
        }
        return (
          <text
            key={`i${t.x},${t.y}`}
            x={t.x + 0.5}
            y={t.y + 0.5}
            fontSize={0.45}
            textAnchor="middle"
            dominantBaseline="central"
            opacity={0.75}
            aria-hidden="true"
          >
            {kindLook(kind).icon}
          </text>
        );
      })}
      {/* Without this, plots half in view would run on past its edge. */}
      <clipPath id={clip}>
        <rect
          x={area.x - 0.05}
          y={area.y - 0.05}
          width={area.width + 0.1}
          height={area.height + 0.1}
        />
      </clipPath>
      {scenario.cities.map((c) => (
        <g key={c.id} clipPath={`url(#${clip})`}>
          <rect
            x={c.plot.x}
            y={c.plot.y}
            width={c.plot.width}
            height={c.plot.height}
            fill={c.color}
            fillOpacity={0.12}
            stroke={c.color}
            strokeWidth={0.07}
            rx={0.12}
          />
        </g>
      ))}
      <path
        d={grid}
        fill="none"
        stroke="#16241b"
        strokeOpacity={0.15}
        strokeWidth={0.02}
      />
      {targets.map((c) => (
        <rect
          key={`t${c.x},${c.y}`}
          x={c.x + 0.08}
          y={c.y + 0.08}
          width={0.84}
          height={0.84}
          rx={0.14}
          fill="#2d6a47"
          fillOpacity={0.16}
          stroke="#2d6a47"
          strokeWidth={0.05}
          strokeDasharray="0.14 0.1"
        />
      ))}
      {placed.map((b) => (
        <g
          key={b.id}
          transform={`translate(${b.cell.x} ${b.cell.y})`}
          opacity={b.running ? 1 : 0.55}
        >
          <g className={landing.has(b.id) ? "animate-building-pop" : undefined}>
            <rect
              x={0.1}
              y={0.1}
              width={0.8}
              height={0.8}
              rx={0.16}
              fill="#fff"
              stroke={cityOf(scenario, b.city)?.color}
              strokeWidth={0.06}
              strokeDasharray={b.running ? undefined : "0.1 0.08"}
            />
            <text
              x={0.5}
              y={0.52}
              fontSize={0.48}
              textAnchor="middle"
              dominantBaseline="central"
              aria-hidden="true"
            >
              {icon(b.type)}
            </text>
            {b.running ? (
              <circle
                cx={0.84}
                cy={0.16}
                r={0.11}
                fill="#247b50"
                stroke="#fff"
                strokeWidth={0.04}
              />
            ) : null}
          </g>
        </g>
      ))}
      {/* Over every building, so the dust drifts across its neighbours. */}
      {placed
        .filter((b) => landing.has(b.id))
        .map((b) => (
          <DustPuff key={`d${b.id}`} cell={b.cell} />
        ))}
      {selected ? (
        <rect
          x={selected.x + 0.03}
          y={selected.y + 0.03}
          width={0.94}
          height={0.94}
          rx={0.18}
          fill="none"
          stroke="#16241b"
          strokeWidth={0.08}
        />
      ) : null}
      {showCityNames
        ? scenario.cities.map((c) => {
            const above = c.plot.y > 0.5;
            return (
              <text
                key={c.id}
                x={c.plot.x + c.plot.width / 2}
                y={above ? c.plot.y - 0.18 : c.plot.y + c.plot.height + 0.5}
                fontSize={0.46}
                fontWeight={700}
                textAnchor="middle"
                fill="#16241b"
                stroke="#fff"
                strokeWidth={0.12}
                paintOrder="stroke"
              >
                {c.name}
              </text>
            );
          })
        : null}
      {children}
      {onCell
        ? buttons.map((t) => {
            const cell = { x: t.x, y: t.y };
            const b = placed.find((p) => same(p.cell, cell));
            return (
              <rect
                key={`c${t.x},${t.y}`}
                x={t.x}
                y={t.y}
                width={1}
                height={1}
                fill="transparent"
                role="button"
                tabIndex={t === tabStop ? 0 : -1}
                data-cell={`${t.x},${t.y}`}
                onFocus={() => setFocused(cell)}
                aria-label={`Row ${t.y - area.y + 1}, column ${t.x - area.x + 1}: ${
                  cellLabel?.(cell) ??
                  (b
                    ? `${buildingName(scenario, b.type)}, ${b.running ? "on" : "off"}`
                    : "empty")
                }`}
                aria-pressed={same(selected, cell)}
                className="cursor-pointer outline-none hover:fill-black/5 focus-visible:stroke-ring focus-visible:[stroke-width:0.1]"
                onClick={() => onCell(cell)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onCell(cell);
                  } else if (isArrow(e.key)) {
                    e.preventDefault(); // no scrolling
                    const next = tileInDirection(buttons, cell, e.key);
                    e.currentTarget.ownerSVGElement
                      ?.querySelector<SVGElement>(
                        `[data-cell="${next?.x},${next?.y}"]`,
                      )
                      ?.focus();
                  }
                }}
              />
            );
          })
        : null}
    </svg>
  );
}

// Decorative only: hidden from screen readers and never focusable or
// clickable, so the tile buttons drawn above it keep working (tile-keys.ts).
function DustPuff({ cell }: { cell: Cell }) {
  return (
    <g
      transform={`translate(${cell.x + 0.5} ${cell.y + 0.5})`}
      aria-hidden="true"
      pointerEvents="none"
    >
      {Array.from({ length: PUFF_COUNT }, (_, i) => (
        <circle
          key={i}
          r={1}
          fill="#e9dcc3"
          opacity={0}
          className="animate-dust-puff"
          style={puffStyle(i)}
        />
      ))}
    </g>
  );
}
