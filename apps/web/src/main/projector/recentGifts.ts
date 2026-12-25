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
