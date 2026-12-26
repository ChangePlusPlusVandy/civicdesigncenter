import type { ReactNode } from "react";
import type { CityState, TeamProjection } from "@cs/engine";
import { cn } from "@/lib/utils";
import { icon, num, resourceName } from "../look";
import { Change } from "../ui";
import type { Live } from "../useRoom";
import { shortBy } from "./rules";

// REQ-023: what the city has, and what next round would change.
export function StatusStrip({
  live: { scenario, state },
  city,
}: {
  live: Live<TeamProjection>;
  city: CityState;
}) {
  const { stats, resources } = city;
  const running = state.phase !== "lobby" && state.phase !== "ended";
  const next = (id: string, goodWhenUp = true) =>
    running && state.forecast[id] !== undefined ? (
      <>
        next round <Change value={state.forecast[id]} goodWhenUp={goodWhenUp} />
      </>
    ) : null;
  const cell = (id: string, value: number, note: ReactNode, warn = false) => (
    <Cell
      key={id}
      icon={icon(id)}
      name={resourceName(scenario, id)}
      value={value}
      note={note}
      warn={warn}
    />
  );
  // Columns follow the strip's own width, not the window's: the trading
  // view puts it in a narrower column than the city view does, and each
  // cell keeps room for "12,450" and its note at any window size (REQ-101).
  return (
    <div className="@container">
      <dl
        aria-label="City status"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border @min-[32rem]:grid-cols-4 @min-[64rem]:grid-cols-8"
      >
        {scenario.resources.map(({ id }) => {
          const amount = resources[id] ?? 0;
          const short = running ? shortBy(amount, state.forecast[id] ?? 0) : 0;
          return short > 0
            ? cell(id, amount, `short by ${num(short)} next round`, true)
            : cell(id, amount, next(id));
        })}
        {cell("population", stats.population, `${num(state.workers)} working`)}
        {cell("happiness", stats.happiness, null)}
        {cell("pollution", stats.pollution, next("pollution", false))}
        {cell("wealth", state.wealth, "all but food")}
      </dl>
    </div>
  );
}

function Cell({
  icon,
  name,
  value,
  note,
  warn,
}: {
  icon: string;
  name: string;
  value: number;
  note: ReactNode;
  warn: boolean;
}) {
  return (
    <div className={cn("px-3 py-1.5", warn ? "bg-warn-soft" : "bg-card")}>
      <dt className="text-sm text-muted-foreground">
        <span aria-hidden="true">{icon}</span> {name}
      </dt>
      <dd>
        <span className="text-xl leading-6 font-semibold tabular-nums">
          {num(value)}
        </span>
        <span
          className={cn(
            "block min-h-4 text-xs leading-4",
            warn
              ? "font-semibold text-accent-foreground"
              : "text-muted-foreground",
          )}
        >
          {warn ? <span aria-hidden="true">⚠ </span> : null}
          {note}
        </span>
      </dd>
    </div>
  );
}
