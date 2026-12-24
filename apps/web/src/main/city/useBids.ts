import { useCallback, useEffect, useRef, useState } from "react";
import type { TeamProjection } from "@cs/engine";
import type { Act } from "../useNotices";
import type { Live } from "../useRoom";
import { shownBid, type Draft } from "./bids";

const SEND_AFTER_MS = 300;

export type Bids = {
  bidOn: (lot: string) => number;
  setBid: (lot: string, amount: number) => void;
};

// The city's bids as this user sees them. Lives above the tabs, so switching
// tabs right after a tap still sends the bid.
export function useBids(live: Live<TeamProjection>, act: Act): Bids {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
    };
  }, []);

  const setBid = useCallback(
    (lot: string, amount: number) => {
      const draft: Draft = { amount, version: null };
      setDrafts((all) => ({ ...all, [lot]: draft }));
      clearTimeout(timers.current.get(lot));
      timers.current.set(
        lot,
        setTimeout(async () => {
          const reply = await act(
            amount === 0
              ? { type: "clearBid", payload: { lot } }
              : { type: "placeBid", payload: { lot, amount } },
          );
          setDrafts((all) => {
            // The user has tapped again since; that edit decides.
            if (all[lot] !== draft) return all;
            if (reply.ok) {
              return { ...all, [lot]: { amount, version: reply.version } };
            }
            const { [lot]: _refused, ...rest } = all;
            return rest;
          });
        }, SEND_AFTER_MS),
      );
    },
    [act],
  );

  return {
    bidOn: (lot) => shownBid(drafts[lot], live.state.bids[lot], live.version),
    setBid,
  };
}
