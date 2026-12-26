// Which unlock cards this student has already seen, kept on the device per
// game and player like the tutorial's step, so each card shows once.

import { useCallback, useMemo, useState } from "react";
import type { PrivateCity, Projection } from "@cs/idle";
import { UNLOCK_ORDER, nextUnlock, type UnlockId } from "./unlocks";

export const unlockKey = (code: string, playerId: string | undefined) =>
  `citysettlers:unlocks:${code}:${playerId ?? "anon"}`;

export function loadSeen(key: string): Set<UnlockId> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return new Set(
      Array.isArray(saved)
        ? UNLOCK_ORDER.filter((id) => saved.includes(id))
        : [],
    );
  } catch {
    return new Set();
  }
}

function saveSeen(key: string, seen: ReadonlySet<UnlockId>) {
  try {
    localStorage.setItem(key, JSON.stringify([...seen]));
  } catch {
    // Storage blocked: a card may show again after a refresh.
  }
}

// The card to show now, or null while `paused` (the first-day tutorial is
// on screen) or when there is none. `dismiss` marks a card seen.
export function useUnlocks({
  code,
  state,
  city,
  paused,
}: {
  code: string;
  state: Projection;
  city: PrivateCity;
  paused: boolean;
}) {
  const key = unlockKey(code, state.me?.playerId);
  const [seen, setSeen] = useState(() => loadSeen(key));
  // The card on screen, kept until dismissed or no longer true.
  const [showing, setShowing] = useState<UnlockId | null>(null);
  const card = useMemo(
    () => (paused ? null : nextUnlock(state, city, seen, showing)),
    [paused, state, city, seen, showing],
  );
  const shown = card?.id ?? null;
  if (shown !== showing) setShowing(shown);
  const dismiss = useCallback(
    (id: UnlockId) => {
      setSeen((current) => {
        const next = new Set(current).add(id);
        saveSeen(key, next);
        return next;
      });
    },
    [key],
  );
  return { card, dismiss };
}
