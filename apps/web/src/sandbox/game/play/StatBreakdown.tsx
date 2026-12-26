import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { GOODS, GOOD_INFO, type Phase, type PrivateCity } from "@cs/idle";
import {
  breakdownFor,
  signed,
  type Breakdown,
  type BreakdownLine,
  type StatId,
} from "@/sandbox/game/breakdown";
import { COIN, happinessFace, panel } from "@/sandbox/game/format";
import { Stat } from "@/sandbox/game/ui";
import { cn } from "@/lib/utils";

// The city strip's stats. Each is a button that opens "where does it come
// from?": what adds to it and what takes from it each day, by source. Works
// with touch (no hover), closes on Escape or a tap outside, and fits beside
// the side panel on a 768 px wide iPad.
export function StatBar({
  city,
  phase,
  onShowCity,
  openRequest,
  children,
}: {
  city: PrivateCity;
  phase: Phase;
  // Opens one stat's panel from elsewhere (an unlock card); a new object
  // each time, so asking twice opens it twice.
  openRequest?: { stat: StatId } | null;
  // Opens the City tab, which lists happiness in full.
  onShowCity?: () => void;
  // Shown after the stats, in the same row (the homes/jobs hint).
  children?: ReactNode;
}) {
  const [open, setOpen] = useState<StatId | null>(null);
  const [request, setRequest] = useState(openRequest);
  if (openRequest !== request) {
    setRequest(openRequest);
    if (openRequest) setOpen(openRequest.stat);
  }
  const rootRef = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<StatId, HTMLButtonElement>());
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    const close = (returnFocus: boolean) => {
      if (returnFocus) buttons.current.get(open)?.focus();
      setOpen(null);
    };
    // Capture, so Escape closes this before it cancels anything on the map.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const stats: {
    id: StatId;
    icon: string;
    label: string;
    value: number;
    rate?: number;
    max?: number;
    tone?: "warn";
  }[] = [
    {
      id: "coins",
      icon: COIN,
      label: "Coins",
      value: city.coins,
      rate: city.income.coins,
    },
    ...GOODS.map((good) => ({
      id: good,
      icon: GOOD_INFO[good].icon,
      label: GOOD_INFO[good].name,
      value: city.goods[good],
      rate: city.income[good],
    })),
    {
      id: "people",
      icon: "👥",
      label: "People",
      value: city.population,
      max: city.housing,
    },
    {
      id: "happiness",
      icon: happinessFace(city.happiness),
      label: "Happy",
      value: city.happiness,
    },
    {
      id: "pollution",
      icon: "🏭",
      label: "Pollution",
      value: city.pollution,
      tone: city.pollution >= 8 ? "warn" : undefined,
    },
  ];
  return (
    <div ref={rootRef} className="relative">
      <div
        role="group"
        className="-mx-2 flex flex-wrap gap-x-1 gap-y-1"
        aria-label="Your city's stats"
      >
        {stats.map((stat) => (
          <button
            key={stat.id}
            ref={(node) => {
              if (node) buttons.current.set(stat.id, node);
              else buttons.current.delete(stat.id);
            }}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open === stat.id}
            aria-controls={open === stat.id ? popoverId : undefined}
            onClick={() =>
              setOpen((current) => (current === stat.id ? null : stat.id))
            }
            className={cn(
              "min-h-11 min-w-11 rounded-lg px-2 py-1 text-left hover:bg-secondary",
              open === stat.id && "bg-secondary ring-2 ring-primary/40",
            )}
          >
            {/* The name starts with the visible text (WCAG 2.5.3). */}
            <Stat
              icon={stat.icon}
              label={stat.label}
              value={stat.value}
              rate={stat.rate}
              max={stat.max}
              tone={stat.tone}
            />
            <span className="sr-only">. Where it comes from</span>
          </button>
        ))}
        {children}
      </div>
      {open ? (
        <BreakdownPopover
          id={popoverId}
          breakdown={breakdownFor(open, city, phase)}
          onClose={() => {
            buttons.current.get(open)?.focus();
            setOpen(null);
          }}
          onShowCity={
            open === "happiness" && onShowCity
              ? () => {
                  setOpen(null);
                  onShowCity();
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

// The open breakdown, under the city strip. A non-modal dialog: focus moves
// into it so screen readers read it, and the map stays usable.
export function BreakdownPopover({
  id,
  breakdown,
  onClose,
  onShowCity,
}: {
  id: string;
  breakdown: Breakdown;
  onClose: () => void;
  onShowCity?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = `${id}-title`;
  // Focus once per opened stat, not on every tick's update.
  useEffect(() => {
    ref.current?.focus();
  }, [breakdown.title]);

  return (
    <div
      ref={ref}
      id={id}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
      className={cn(
        panel,
        // Fits between the strip's left edge and the side panel, even on a
        // 768 px wide iPad.
        "absolute left-0 top-full z-30 mt-2 max-h-[min(28rem,60dvh)] w-[min(22rem,calc(100vw-19rem-3rem))] overflow-y-auto p-4 text-sm outline-none",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h2
          id={titleId}
          className="flex items-center gap-2 text-base font-semibold"
        >
          <span aria-hidden="true">{breakdown.icon}</span>
          {breakdown.title}: where it comes from
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="-m-2 grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
          aria-label="Close"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-1 text-muted-foreground">{breakdown.intro}</p>

      <LineList title="Adds" lines={breakdown.adds} perDay={breakdown.perDay} />
      <LineList
        title="Takes away"
        lines={breakdown.takes}
        perDay={breakdown.perDay}
      />
      <LineList title="Not working" lines={breakdown.idle} perDay={false} />

      {breakdown.net !== undefined ? (
        <p className="mt-3 flex items-baseline justify-between border-t pt-2 font-semibold">
          <span>Each day</span>
          <span
            className={cn(
              "tabular-nums",
              Math.round(breakdown.net * 100) > 0 &&
                (breakdown.title === "Pollution"
                  ? "text-destructive"
                  : "text-positive"),
              Math.round(breakdown.net * 100) < 0 &&
                (breakdown.title === "Pollution"
                  ? "text-positive"
                  : "text-destructive"),
            )}
          >
            {signed(breakdown.net)}
          </span>
        </p>
      ) : null}
      <p className="mt-2">{breakdown.summary}</p>
      {breakdown.notes.length ? (
        <ul className="mt-2 space-y-1 text-muted-foreground">
          {breakdown.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      {onShowCity ? (
        <button
          type="button"
          onClick={onShowCity}
          className="mt-3 min-h-11 w-full rounded-lg bg-secondary px-3 font-semibold hover:bg-secondary/70"
        >
          Open the City tab
        </button>
      ) : null}
    </div>
  );
}

function LineList({
  title,
  lines,
  perDay,
}: {
  title: string;
  lines: BreakdownLine[];
  perDay: boolean;
}) {
  if (!lines.length) return null;
  return (
    <section className="mt-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      <ul className="mt-1 space-y-1.5">
        {lines.map((line, i) => (
          <li key={i} className="flex items-start gap-2">
            <span aria-hidden="true" className="w-5 shrink-0 text-center">
              {line.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block">{line.text}</span>
              {line.notes.map((note) => (
                <span
                  key={note}
                  className="block text-xs text-muted-foreground"
                >
                  {note}
                </span>
              ))}
            </span>
            {line.amount !== undefined ? (
              <span className="shrink-0 font-semibold tabular-nums">
                {signed(line.amount)}
                {perDay ? <span className="sr-only"> a day</span> : null}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
