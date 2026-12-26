import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { icon, num, signed } from "../look";
import { plural, type Debrief, type Series } from "./debrief";

// How nature changed over the rounds (REQ-071): one row per nature stock, all
// on the same rounds, so what happened in a round lines up under every row.
// Each row has its own scale, as the stocks differ in size, and is labelled
// directly with its name, where it is, and its value at the end, so the chart
// needs no legend. A row whose stock ran out is marked where it did. Sized in
// em, so it follows the text size of the screen it is on. Screen readers get
// the same numbers as a table.
//
// `reveal` wipes each row in from the left, one after another, after
// `after` ms: transform and clip only, so the text keeps full contrast, and
// reduced motion shows it at once (index.css).
export function NatureChart({
  debrief,
  reveal,
  after = 0,
}: {
  debrief: Debrief;
  reveal: boolean;
  after?: number;
}) {
  const { series, notes, rounds } = debrief;
  const count = rounds.length + 1;
  const animate = (row: number) =>
    reveal
      ? {
          className: "animate-row-reveal",
          style: { "--row": row, "--after": `${after}ms` } as CSSProperties,
        }
      : { className: "", style: undefined };
  return (
    <figure className="flex min-h-0 flex-col">
      <figcaption className="sr-only">
        Nature at the start and at the end of each round
      </figcaption>
      <div
        aria-hidden="true"
        className="grid min-h-0 flex-1 grid-cols-[minmax(7em,auto)_minmax(0,1fr)_auto] gap-x-[0.9em] @max-[40em]:grid-cols-[auto_minmax(0,1fr)_auto]"
        style={{
          gridTemplateRows: `repeat(${series.length}, minmax(2.6em, 1fr)) auto auto auto`,
        }}
      >
        {series.map((s, i) => (
          <Row key={s.id} series={s} count={count} {...animate(i)} />
        ))}
        <NoteLabel text="Round" />
        <Ticks
          count={count}
          labels={["Start", ...rounds.map(String)]}
          className="pt-[0.2em] text-[0.8em] text-muted-foreground"
        />
        <span />
        <NoteLabel text="🏗️ New buildings" />
        <Ticks
          count={count}
          labels={["", ...notes.map((n) => (n.built ? signed(n.built) : "–"))]}
          className="font-semibold"
        />
        <span />
        <NoteLabel text="🎁 Gifts" />
        <Ticks
          count={count}
          labels={["", ...notes.map((n) => (n.gifts ? num(n.gifts) : "–"))]}
          className="font-semibold"
        />
        <span />
      </div>
      <table className="sr-only">
        <thead>
          <tr>
            <th>Nature</th>
            <th>Start</th>
            {rounds.map((r) => (
              <th key={r}>Round {r}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {series.map((s) => (
            <tr key={s.id}>
              <th>
                {s.name} in {s.place}
              </th>
              {s.values.map((v, i) => (
                <td key={i}>{num(v)}</td>
              ))}
            </tr>
          ))}
          <tr>
            <th>New buildings</th>
            <td>–</td>
            {notes.map((n) => (
              <td key={n.round}>{signed(n.built)}</td>
            ))}
          </tr>
          <tr>
            <th>Gifts</th>
            <td>–</td>
            {notes.map((n) => (
              <td key={n.round}>{num(n.gifts)}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </figure>
  );
}

// Where point `i` of `count` sits across the chart, in percent. The ends keep
// a margin, so the first and last dots are not cut off.
const xOf = (i: number, count: number) =>
  count < 2 ? 50 : 5 + (i / (count - 1)) * 90;

function Row({
  series: s,
  count,
  className,
  style,
}: {
  series: Series;
  count: number;
  className: string;
  style: CSSProperties | undefined;
}) {
  const top = Math.max(...s.values);
  // From 8% to 92% of the row, so the line never touches its edges.
  const yOf = (v: number) => (top === 0 ? 92 : 92 - (v / top) * 84);
  const points = s.values.map((v, i) => [xOf(i, count), yOf(v)] as const);
  const line = points.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join("");
  const area = `${line}L${points.at(-1)![0]},100L${points[0]![0]},100Z`;
  const color = s.harvest ? "var(--primary)" : "var(--accent-foreground)";
  const most = s.by[0];
  const out = ranOut(s);
  const end = s.values.at(-1)!;
  return (
    <>
      <div className="flex min-w-0 flex-col justify-center border-t py-[0.2em] leading-[1.2]">
        <span className="font-semibold whitespace-nowrap">
          {icon(s.id)} {s.name}
        </span>
        {/* A narrow screen keeps the chart's width; the table and the
            questions still say where. */}
        <span className="text-[0.8em] text-muted-foreground @max-[40em]:hidden">
          {s.short}
          {most
            ? ` · ${plural(most.name)} ${s.harvest ? "took" : "added"} ${num(most.amount)}`
            : ""}
        </span>
      </div>
      <div
        className={cn("relative min-h-0 border-t", className)}
        style={{ ...style, color }}
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          {points.map(([x], i) => (
            <line
              key={i}
              x1={x}
              x2={x}
              y1={0}
              y2={100}
              stroke="var(--border)"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={area} fill="currentColor" fillOpacity={0.14} />
          <path
            d={line}
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {points.map(([x, y], i) => (
          <span
            key={i}
            className="absolute size-[0.6em] -translate-1/2 rounded-full bg-current ring-2 ring-card"
            style={{ left: `${x}%`, top: `${y}%` }}
          />
        ))}
        {out ? (
          <RanOut
            x={points[out.at]![0]}
            y={points[out.at]![1]}
            text={out.text}
            where={out.where}
          />
        ) : null}
      </div>
      <p className="flex flex-col items-end justify-center border-t leading-[1.15] tabular-nums">
        <span className="text-[1.5em] font-semibold">{num(end)}</span>
        <span className="text-[0.8em] whitespace-nowrap text-muted-foreground">
          {s.harvest ? `of ${num(s.values[0]!)}` : `from ${num(s.values[0]!)}`}
        </span>
      </p>
    </>
  );
}

// One "ran out" mark per row, so marks never pile up: where the stock ran
// out everywhere, or else where the first feature ran out of it. The
// questions and the table say the rest.
function ranOut(
  s: Series,
): { at: number; text: string; where?: string | null } | null {
  // Pollution is not a resource (RULE-090).
  if (!s.harvest || s.values[0] === 0) return null;
  const all = s.values.findIndex((v, i) => i > 0 && v === 0);
  if (all > 0) {
    return { at: all, text: s.gone.length > 1 ? "All ran out" : "Ran out" };
  }
  const first = s.gone[0];
  return first
    ? { at: first.at, text: "Part ran out", where: first.where }
    : null;
}

// The mark sits beside its point, above it, or below it near the row's top,
// on whichever side has room.
function RanOut({
  x,
  y,
  text,
  where,
}: {
  x: number;
  y: number;
  text: string;
  where?: string | null | undefined;
}) {
  return (
    <span
      className={cn(
        "absolute rounded-md bg-card px-[0.3em] text-[0.8em] leading-[1.3] font-semibold whitespace-nowrap text-foreground shadow-sm ring-1 ring-current",
        x > 45 ? "-translate-x-[calc(100%+0.5em)]" : "translate-x-[0.5em]",
        y < 45 ? "translate-y-[0.3em]" : "-translate-y-[calc(100%+0.3em)]",
      )}
      style={{ left: `${x}%`, top: `${y}%` }}
    >
      {where ? (
        // "West Woods ran out", or on a narrow screen "Part ran out".
        <>
          <span className="@max-[40em]:hidden">{where} ran out</span>
          <span className="hidden @max-[40em]:inline">{text}</span>
        </>
      ) : (
        text
      )}
    </span>
  );
}

function NoteLabel({ text }: { text: string }) {
  return (
    <span className="pt-[0.2em] text-[0.8em] whitespace-nowrap text-muted-foreground">
      {text}
    </span>
  );
}

// Labels centred on each point's position.
function Ticks({
  count,
  labels,
  className,
}: {
  count: number;
  labels: string[];
  className?: string;
}) {
  return (
    <div className={cn("relative h-[1.5em] tabular-nums", className)}>
      {labels.map((label, i) => (
        <span
          key={i}
          className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
          style={{ left: `${xOf(i, count)}%` }}
        >
          {label}
        </span>
      ))}
    </div>
  );
}
