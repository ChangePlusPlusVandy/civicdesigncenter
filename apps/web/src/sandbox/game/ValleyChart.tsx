import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import type { StoryView } from "@cs/idle";
import { cn } from "@/lib/utils";
import {
  markerRows,
  seasonSpans,
  spreadLabels,
  storyMarkers,
  storySeries,
  type Marker,
} from "./story";

// Seconds the lines take to draw in when the chart is animated.
export const DRAW_SECONDS = 6;

const TONE_COLOR: Record<Marker["tone"], string> = {
  bad: "#b42318",
  good: "#2d6a47",
  info: "#56635a",
};
const TONE_MARK: Record<Marker["tone"], string> = {
  bad: "▼",
  good: "▲",
  info: "●",
};

// How wide a label draws in the page's font, so marker labels can be kept
// apart; a rough guess where the browser can't measure.
let measurer: CanvasRenderingContext2D | null | undefined;
function textWidth(text: string, size: number, weight: number): number {
  if (measurer === undefined)
    measurer =
      typeof document === "undefined" || /jsdom/i.test(navigator.userAgent)
        ? null
        : document.createElement("canvas").getContext("2d");
  if (!measurer) return text.length * size * 0.62;
  measurer.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`;
  return measurer.measureText(text).width;
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () =>
      setSize({ width: node.clientWidth, height: node.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

// The commons over the whole game: fish in the river, the woods and region
// health as shares of the most they can be, on one 0–100% axis, with the
// seasons as bands and the moments that mattered marked above (story.ts).
// Every line is named at its end, so colour is never the only cue, and a
// hidden table gives screen readers the same numbers. `animate` draws the
// lines in from the left, with each moment appearing as the lines reach it;
// without it (or with reduced motion) the chart is still.
export function ValleyChart({
  story,
  mapId,
  size = "large",
  animate = false,
  className,
}: {
  story: StoryView;
  mapId: string;
  size?: "large" | "compact";
  animate?: boolean;
  className?: string;
}) {
  const [box, { width, height }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const series = storySeries(story);
  const markers = storyMarkers(mapId, story, size === "large" ? 7 : 6);
  const seasons = seasonSpans(story);
  const first = story.points[0]?.tick ?? 0;
  const last = Math.max(story.points.at(-1)?.tick ?? 1, first + 1);

  const font =
    size === "large"
      ? Math.round(Math.min(Math.max(width / 44, 15), 26))
      : Math.round(Math.min(Math.max(width / 52, 12), 15));
  const endLabelW =
    Math.max(...series.map((s) => textWidth(`100% ${s.label}`, font, 700))) +
    font * 1.2;
  const rowH = font * 1.5;
  const rows = size === "large" ? 4 : 3;
  const left = font * 3;
  const right = endLabelW;
  const top = rows * rowH + font * 0.5;
  const bottom = font * 2.2;
  const plotW = Math.max(width - left - right, 10);
  const plotH = Math.max(height - top - bottom, 10);
  const x = (tick: number) => left + ((tick - first) / (last - first)) * plotW;
  const y = (value: number) => top + plotH - (value / 100) * plotH;

  const markerLabels = markers.map((m) => {
    const w = textWidth(`${TONE_MARK[m.tone]} ${m.label}`, font, 600);
    return {
      x: Math.max(Math.min(x(m.tick) - font * 0.4, width - w), 0),
      width: w,
    };
  });
  // The most telling moments get a place first; any that fit nowhere stay
  // off the chart (they are still in the hidden list).
  const byRank = markers
    .map((m, i) => i)
    .sort((a, b) => (markers[a]?.rank ?? 0) - (markers[b]?.rank ?? 0));
  const ranked = markerRows(
    byRank.map((i) => markerLabels[i]!),
    rows,
    font * 0.6,
  );
  const rowOf: number[] = [];
  byRank.forEach((i, k) => (rowOf[i] = ranked[k] ?? -1));

  const endYs = spreadLabels(
    series.map((s) => y(s.values.at(-1)?.value ?? 0)),
    font * 1.25,
    top,
    top + plotH,
  );

  const hoverPoint = hover === null ? null : story.points[hover];
  function onMove(event: PointerEvent<SVGSVGElement>) {
    if (event.pointerType === "touch") return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    if (px < left || px > left + plotW) return setHover(null);
    const tick = first + ((px - left) / plotW) * (last - first);
    let best = 0;
    story.points.forEach((p, i) => {
      if (
        Math.abs(p.tick - tick) <
        Math.abs((story.points[best]?.tick ?? 0) - tick)
      )
        best = i;
    });
    setHover(best);
  }

  const draw = animate ? `${DRAW_SECONDS}s` : "0s";
  const summary = series
    .map(
      (s) =>
        `${s.label} from ${s.values[0]?.value ?? 0}% to ${s.values.at(-1)?.value ?? 0}%`,
    )
    .join("; ");

  return (
    <figure className={cn("flex min-h-0 flex-col", className)}>
      <div ref={box} className="relative min-h-0 flex-1">
        {width > 0 && height > 0 ? (
          <svg
            width={width}
            height={height}
            className="absolute inset-0 overflow-visible"
            role="img"
            aria-label={`The river and woods over the game: ${summary}.`}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            style={{ fontSize: font }}
          >
            {/* Seasons as soft bands, named under the axis. */}
            {seasons.map((s, i) => (
              <g key={s.season}>
                {i % 2 === 1 ? (
                  <rect
                    x={x(s.from)}
                    y={top}
                    width={Math.max(x(s.to) - x(s.from), 0)}
                    height={plotH}
                    fill="#eef3ef"
                  />
                ) : null}
                {x(s.to) - x(s.from) > font * 3 ? (
                  <text
                    x={(x(s.from) + x(s.to)) / 2}
                    y={top + plotH + font * 1.5}
                    textAnchor="middle"
                    fill="#56635a"
                  >
                    {x(s.to) - x(s.from) > font * 6
                      ? `Season ${s.season}`
                      : `S${s.season}`}
                  </text>
                ) : null}
              </g>
            ))}
            {/* Recessive grid: 0, 50 and 100%. */}
            {[0, 50, 100].map((v) => (
              <g key={v}>
                <line
                  x1={left}
                  x2={left + plotW}
                  y1={y(v)}
                  y2={y(v)}
                  stroke={v === 0 ? "#9aa59d" : "#dde4df"}
                  strokeWidth={1}
                />
                <text
                  x={left - font * 0.4}
                  y={y(v) + font * 0.35}
                  textAnchor="end"
                  fill="#56635a"
                >
                  {v}%
                </text>
              </g>
            ))}
            {/* The moments that mattered. */}
            {markers.map((m, i) => {
              const row = rowOf[i] ?? -1;
              if (row < 0) return null;
              const label = markerLabels[i];
              const delay = animate
                ? `${((m.tick - first) / (last - first)) * DRAW_SECONDS}s`
                : "0s";
              return (
                <g
                  key={`${m.tick}-${m.label}`}
                  className={animate ? "animate-marker-in" : undefined}
                  style={{ animationDelay: delay }}
                >
                  <line
                    x1={x(m.tick)}
                    x2={x(m.tick)}
                    y1={row * rowH + rowH * 0.95}
                    y2={top + plotH}
                    stroke={TONE_COLOR[m.tone]}
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                  />
                  <text
                    x={label?.x ?? x(m.tick)}
                    y={row * rowH + font}
                    fill="#16241b"
                    fontWeight={600}
                  >
                    <tspan fill={TONE_COLOR[m.tone]} aria-hidden="true">
                      {TONE_MARK[m.tone]}{" "}
                    </tspan>
                    {m.label}
                  </text>
                </g>
              );
            })}
            {/* The lines, with a white ring so crossings stay readable. */}
            {series.map((s) => {
              const d = s.values
                .map(
                  (p, i) =>
                    `${i ? "L" : "M"}${x(p.tick).toFixed(1)},${y(p.value).toFixed(1)}`,
                )
                .join(" ");
              const stroke = size === "large" ? Math.max(font / 5, 3) : 2.5;
              return (
                <g key={s.key}>
                  <path
                    d={d}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth={stroke + 3}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    pathLength={1}
                    strokeDasharray="1 1"
                    className={animate ? "animate-line-draw" : undefined}
                    style={{ animationDuration: draw }}
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={stroke}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    pathLength={1}
                    strokeDasharray="1 1"
                    className={animate ? "animate-line-draw" : undefined}
                    style={{ animationDuration: draw }}
                  />
                </g>
              );
            })}
            {/* Each line named at its end, with where it finished. */}
            {series.map((s, i) => {
              const end = s.values.at(-1);
              if (!end) return null;
              return (
                <g
                  key={s.key}
                  className={animate ? "animate-marker-in" : undefined}
                  style={{ animationDelay: animate ? draw : "0s" }}
                >
                  <circle
                    cx={x(end.tick)}
                    cy={y(end.value)}
                    r={Math.max(font / 4, 4)}
                    fill={s.color}
                    stroke="#ffffff"
                    strokeWidth={2}
                  />
                  <text
                    x={x(end.tick) + font * 0.7}
                    y={(endYs[i] ?? 0) + font * 0.35}
                    fill="#16241b"
                  >
                    <tspan fontWeight={700}>{end.value}%</tspan> {s.label}
                  </text>
                </g>
              );
            })}
            {/* Hover: the values on the nearest day. */}
            {hoverPoint ? (
              <line
                x1={x(hoverPoint.tick)}
                x2={x(hoverPoint.tick)}
                y1={top}
                y2={top + plotH}
                stroke="#16241b"
                strokeWidth={1}
              />
            ) : null}
          </svg>
        ) : null}
        {hoverPoint && hover !== null ? (
          <div
            className="pointer-events-none absolute z-10 rounded-lg border bg-card px-3 py-2 text-sm shadow-md"
            style={{
              left: Math.min(x(hoverPoint.tick) + 12, width - 200),
              top: top,
            }}
          >
            <p className="font-semibold">
              Day {hoverPoint.tick} · Season {hoverPoint.season}
            </p>
            {series.map((s) => (
              <p key={s.key} className="flex items-center gap-2 tabular-nums">
                <span
                  className="size-2.5 rounded-full"
                  style={{ background: s.color }}
                  aria-hidden="true"
                />
                {s.label}: {s.values[hover]?.value ?? 0}%
              </p>
            ))}
          </div>
        ) : null}
      </div>
      <table className="sr-only">
        <caption>
          The river and woods at the start and end of each season
        </caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            {series.map((s) => (
              <th key={s.key} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {seasonEnds(story).map((i) => (
            <tr key={i}>
              <th scope="row">
                Day {story.points[i]?.tick}, season {story.points[i]?.season}
              </th>
              {series.map((s) => (
                <td key={s.key}>{s.values[i]?.value ?? 0}%</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="sr-only">
        {markers.map((m) => (
          <li key={`${m.tick}-${m.label}`}>
            Day {m.tick}, season {m.season}: {m.label}
          </li>
        ))}
      </ul>
    </figure>
  );
}

// The samples at the start, at each season's last sample, and at the end.
function seasonEnds(story: StoryView): number[] {
  const out: number[] = [];
  story.points.forEach((p, i) => {
    const next = story.points[i + 1];
    if (i === 0 || !next || next.season !== p.season) out.push(i);
  });
  return out;
}
