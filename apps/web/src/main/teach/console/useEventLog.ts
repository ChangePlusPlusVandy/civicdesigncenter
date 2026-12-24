import { useCallback, useEffect, useRef, useState } from "react";
import type { GameEventRow } from "@cs/shared";
import { getEvents } from "../../api";
import { mergeEvents, olderThan, PAGE } from "./log";

// The game's event log, oldest first. It follows the game: a new `version`
// loads what came after the newest event held.
export function useEventLog(gameId: number, version: number) {
  const [events, setEvents] = useState<GameEventRow[] | null>(null);
  const [error, setError] = useState("");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const last = useRef<number | undefined>(undefined);

  // The first call gets the newest page, later ones what came after it.
  const refresh = useCallback(async () => {
    try {
      let page: GameEventRow[];
      do {
        page = (await getEvents(gameId, last.current)).events;
        const newest = page.at(-1)?.seq;
        const more = last.current !== undefined && page.length === PAGE;
        if (newest !== undefined) last.current = newest;
        const got = page;
        setEvents((held) => mergeEvents(held ?? [], got));
        if (!more) break;
      } while (page.length > 0);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [gameId]);

  // Soon after a change, once for a burst of them.
  useEffect(() => {
    const timer = setTimeout(
      () => void refresh(),
      last.current === undefined ? 0 : 500,
    );
    return () => clearTimeout(timer);
  }, [refresh, version]);

  const first = events?.[0]?.seq;
  async function older() {
    if (first === undefined) return;
    setLoadingOlder(true);
    try {
      const page = await getEvents(gameId, olderThan(first));
      setEvents((held) => mergeEvents(page.events, held ?? []));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
    setLoadingOlder(false);
  }

  return {
    events,
    error,
    refresh,
    older,
    hasOlder: first !== undefined && first > 1,
    loadingOlder,
  };
}
