// Bid arithmetic for the auction (RULE-051). A bid of 0 means no bid.

import type { Lot } from "@cs/engine";

export type BidLimits = { min: number; max: number };

// A typed amount, brought to the nearest bid the server accepts.
export function clampBid(amount: number, { min, max }: BidLimits): number {
  if (!Number.isFinite(amount)) return 0;
  const bid = Math.min(Math.floor(amount), max);
  return bid < min ? 0 : bid;
}

export function stepBid(
  current: number,
  step: 1 | -1,
  limits: BidLimits,
): number {
  // The first tap goes straight to the lowest bid allowed.
  if (step === 1 && current < limits.min) return clampBid(limits.min, limits);
  return clampBid(current + step, limits);
}

// A bid on its way to the server. `version` is the state version that holds
// it, or null until the server has answered.
export type Draft = { amount: number; version: number | null };

// The server's value wins once it includes this user's last edit, so a
// teammate's later bid shows up here (ARCH-022).
export function shownBid(
  draft: Draft | undefined,
  server: number | undefined,
  liveVersion: number,
): number {
  const pending =
    draft && (draft.version === null || draft.version > liveVersion);
  return pending ? draft.amount : (server ?? 0);
}

export type OverCommit = { resource: string; total: number; held: number };

// Resources in which the bids add up to more than the city holds. Allowed, but
// stock is checked again per lot, so later bids may fail (RULE-054).
export function overCommitted(
  lots: Lot[],
  bidOn: (lot: string) => number,
  held: Record<string, number>,
): OverCommit[] {
  const totals = new Map<string, number>();
  for (const lot of lots) {
    totals.set(lot.resource, (totals.get(lot.resource) ?? 0) + bidOn(lot.id));
  }
  return [...totals]
    .map(([resource, total]) => ({
      resource,
      total,
      held: held[resource] ?? 0,
    }))
    .filter((r) => r.total > r.held);
}
