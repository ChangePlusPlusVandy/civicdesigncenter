import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Panel } from "../../ui";
import type { TeacherLive } from "./types";
import { useEventLog } from "./useEventLog";

type Props = { live: TeacherLive; gameId: number };

// REQ-048: what the server sent and logged, as it is. It holds every sealed bid,
// so it stays shut while bids are hidden (REQ-046).
export function DebugTab({
  hideBids,
  onHideBids,
  ...props
}: Props & { hideBids: boolean; onHideBids: (hide: boolean) => void }) {
  if (!hideBids) return <Raw {...props} />;
  return (
    <Panel title="Debug">
      <p className="mb-3 text-sm text-muted-foreground">
        The raw game data includes secret bids. Make sure students can't see
        this screen.
      </p>
      <Button variant="outline" onClick={() => onHideBids(false)}>
        Show raw data and bids
      </Button>
    </Panel>
  );
}

function Raw({ live, gameId }: Props) {
  const { state, room, version } = live;
  const { events, error, refresh, older, hasOlder, loadingOlder } = useEventLog(
    gameId,
    version,
  );
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <Panel title={`State, version ${version}`}>
        {Object.entries({ ...state, room }).map(([key, value]) => (
          <Item key={key} name={key} value={value} />
        ))}
      </Panel>
      <Panel
        title="Event log"
        aside={
          <Button variant="outline" onClick={() => void refresh()}>
            Refresh
          </Button>
        }
      >
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
        {events?.toReversed().map((e) => (
          <Item
            key={e.seq}
            name={`#${e.seq} ${e.type}`}
            note={
              e.outcome === "rejected" ? (
                <span className="text-destructive">{e.errorCode}</span>
              ) : null
            }
            value={e}
          />
        ))}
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
    </div>
  );
}

function Item({
  name,
  note,
  value,
}: {
  name: string;
  note?: ReactNode;
  value: unknown;
}) {
  // Short values need no opening.
  if (value === null || typeof value !== "object") {
    return (
      <p className="py-1 font-mono text-xs leading-5">
        {name}: {String(value)}
      </p>
    );
  }
  const size = Array.isArray(value) ? ` (${value.length})` : "";
  return (
    <details className="py-1 font-mono text-xs leading-5">
      <summary className="cursor-pointer">
        {name}
        {size} {note}
      </summary>
      <pre className="rounded-lg bg-secondary p-2 break-all whitespace-pre-wrap">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}
