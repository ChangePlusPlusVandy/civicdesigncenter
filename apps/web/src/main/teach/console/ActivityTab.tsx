import { useState } from "react";
import type { GameEventRow } from "@cs/shared";
import { Button } from "@/components/ui/button";
import { Panel, Select } from "../../ui";
import { describeEvent, reasonOf, type LogContext } from "./log";
import type { TeacherLive } from "./types";
import { useEventLog } from "./useEventLog";

const FILTERS = {
  all: { name: "Everything", keep: () => true },
  player: {
    name: "Students",
    keep: (e: GameEventRow) => e.actorType === "player",
  },
  teacher: {
    name: "Teacher",
    keep: (e: GameEventRow) => e.actorType === "teacher",
  },
  system: {
    name: "Results",
    keep: (e: GameEventRow) => e.actorType === "system",
  },
  rejected: {
    name: "Didn't work",
    keep: (e: GameEventRow) => e.outcome === "rejected",
  },
};
type Filter = keyof typeof FILTERS;

const time = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });

export function ActivityTab({
  live,
  gameId,
  hideBids,
}: {
  live: TeacherLive;
  gameId: number;
  hideBids: boolean;
}) {
  const { scenario, state, room, version } = live;
  const { events, error, refresh, older, hasOlder, loadingOlder } = useEventLog(
    gameId,
    version,
  );
  const [filter, setFilter] = useState<Filter>("all");

  const types = new Map<string, string>();
  for (const { payload: p } of events ?? []) {
    const id = p.lot ?? p.building;
    if (typeof id === "string" && typeof p.buildingType === "string") {
      types.set(id, p.buildingType);
    }
  }
  for (const b of state.buildings) types.set(b.id, b.type);
  for (const l of state.lots) types.set(l.id, l.buildingType);
  const names = new Map(room.players.map((p) => [p.participantId, p.username]));
  const context: LogContext = {
    scenario,
    playerName: (id) => names.get(id) ?? null,
    typeOf: (id) => types.get(id),
    hideBids,
  };

  // The per-round copy for the export says nothing the other rows don't.
  const shown = (events ?? [])
    .filter((e) => e.type !== "round.snapshot" && FILTERS[filter].keep(e))
    .reverse();
  return (
    <Panel
      title="Activity"
      aside={
        <span className="flex gap-2">
          <Select
            aria-label="Show"
            value={filter}
            onChange={(e) => setFilter(e.target.value as Filter)}
          >
            {Object.entries(FILTERS).map(([id, f]) => (
              <option key={id} value={id}>
                {f.name}
              </option>
            ))}
          </Select>
          {/* A rejected attempt changes nothing, so it brings no new version. */}
          <Button variant="outline" onClick={() => void refresh()}>
            Refresh
          </Button>
        </span>
      }
    >
      {error ? (
        <p role="alert" className="mb-2 text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {shown.length === 0 ? (
        <p className="py-3 text-sm text-muted-foreground">
          {events ? "Nothing here yet." : error ? "" : "Loading…"}
        </p>
      ) : (
        <ol className="divide-y text-sm">
          {shown.map((e) => (
            <li key={e.seq} className="flex gap-3 py-2 leading-5">
              <time
                dateTime={e.at}
                className="w-22 shrink-0 text-muted-foreground tabular-nums"
              >
                {time.format(new Date(e.at))}
              </time>
              <span className="min-w-0">
                {describeEvent(e, context)}
                {e.outcome === "rejected" ? (
                  <span className="text-destructive">
                    {" "}
                    · didn't work: {reasonOf(e.errorCode)}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      )}
      {hasOlder ? (
        <Button
          variant="outline"
          className="mt-3"
          disabled={loadingOlder}
          onClick={() => void older()}
        >
          {loadingOlder ? "Loading…" : "Show older"}
        </Button>
      ) : null}
    </Panel>
  );
}
