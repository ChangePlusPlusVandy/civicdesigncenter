import type { Gift } from "@cs/engine";

// The gift list only grows, so everything past `seen` is new (REQ-025).
export const newGifts = (gifts: Gift[], seen: number, city: string): Gift[] =>
  gifts.slice(seen).filter((g) => g.to === city);

// The notice's groups, one per giving city, in the order they first gave.
// Gifts only join the end of a group, so text already shown never changes and
// screen readers hear only what is new (REQ-025).
export function giftsBySender(
  gifts: Gift[],
): { from: string; gifts: Gift[] }[] {
  const senders = new Map<string, Gift[]>();
  for (const gift of gifts) {
    const list = senders.get(gift.from);
    if (list) list.push(gift);
    else senders.set(gift.from, [gift]);
  }
  return [...senders].map(([from, list]) => ({ from, gifts: list }));
}

// Newest round first, and the newest gift first within a round (REQ-026).
export function giftsByRound(
  gifts: Gift[],
): { round: number; gifts: Gift[] }[] {
  const rounds = new Map<number, Gift[]>();
  for (const gift of [...gifts].reverse()) {
    const list = rounds.get(gift.round);
    if (list) list.push(gift);
    else rounds.set(gift.round, [gift]);
  }
  return [...rounds].map(([round, list]) => ({ round, gifts: list }));
}

// The city a gift goes to. The picked city can drop out of the list when
// the teacher moves the player to it mid-game; fall back to the first
// option, the one the select shows (REQ-025).
export const giftTarget = (others: { id: string }[], picked: string): string =>
  others.some((c) => c.id === picked) ? picked : (others[0]?.id ?? "");

// A scenario may have a single city (ScenarioSchema allows it). Then there is
// nobody to give to, and sending would only be rejected as UNKNOWN_CITY.
export const noGiftTarget = (others: { id: string }[]): string | null =>
  others.length === 0 ? "There's no other city to give to." : null;
