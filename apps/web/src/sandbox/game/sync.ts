import type { LoggedEvent, Projection } from "@cs/idle";

// Keeps the client's copy of the game in step with the server across
// reconnects and server restarts.

// The projection to show: the newer of the two, except that the first one
// on a new connection always wins. A server restored from its last save can
// be a version or two behind what this tab saw before it went down, and
// would otherwise be ignored until it caught up.
export function nextState(
  current: Projection | null,
  incoming: Projection,
  firstOnConnection: boolean,
): Projection {
  if (firstOnConnection || !current) return incoming;
  return current.version > incoming.version ? current : incoming;
}

// Adds a batch of rows to the feed, at most `max` kept. The recent rows the
// server sends on every connection overlap what the tab already has, so
// they replace everything from their first row on instead of repeating it;
// after a restart they also replace rows the server never saved.
export function addEvents(
  current: LoggedEvent[],
  rows: LoggedEvent[],
  backlog: boolean,
  max: number,
): LoggedEvent[] {
  const first = rows[0]?.seq;
  const kept =
    backlog && first !== undefined
      ? current.filter((row) => row.seq < first)
      : current;
  return [...kept, ...rows].slice(-max);
}
