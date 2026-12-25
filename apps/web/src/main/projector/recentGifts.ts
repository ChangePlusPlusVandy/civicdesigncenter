import type { ProjectorProjection } from "@cs/engine";

type PublicGift = ProjectorProjection["gifts"][number];

// Newest first. The list only grows, so a gift's index names it.
export function recentGifts(
  gifts: PublicGift[],
  most: number,
): (PublicGift & { id: number })[] {
  return gifts
    .map((g, id) => ({ ...g, id }))
    .slice(-most)
    .reverse();
}

// The rows that came after the page opened, when `seen` gifts were already
// there, mapped to their place among the new rows. Only these wipe in; a
// projector opened mid-game shows the list as it is (REQ-032).
export function newGiftRows(
  rows: { id: number }[],
  seen: number,
): Map<number, number> {
  return new Map(
    rows.filter((r) => r.id >= seen).map((r, place) => [r.id, place]),
  );
}
