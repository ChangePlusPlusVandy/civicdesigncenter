import type { KeyboardEvent } from "react";

// Tab lists and radio groups are one Tab stop; arrow keys move the choice and
// Home and End jump to the ends (REQ-106; WAI-ARIA tabs and radio group).

// The index a key moves to, or null when the key does not move. Without
// `wrap`, the arrows stop at the ends instead of jumping to the other end.
export function nextIndex(
  key: string,
  index: number,
  count: number,
  wrap = true,
): number | null {
  if (count === 0) return null;
  const last = count - 1;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return wrap ? (index + 1 + count) % count : Math.min(index + 1, last);
    case "ArrowLeft":
    case "ArrowUp":
      return wrap
        ? (Math.max(index, 0) - 1 + count) % count
        : Math.max(index - 1, 0);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

// For each tab's or radio's onKeyDown: picks the next item and focuses it.
// The step starts from the focused item, so quick presses still move on
// while a choice the server confirms (such as game speed) is on its way.
// Nothing is selected when the key doesn't move, so the ends send nothing.
export function moveChoice<T>(
  event: KeyboardEvent<HTMLElement>,
  items: readonly T[],
  current: T,
  select: (item: T) => void,
  { wrap = true }: { wrap?: boolean } = {},
) {
  const role = event.currentTarget.getAttribute("role");
  const siblings = [
    ...(event.currentTarget
      .closest('[role="tablist"], [role="radiogroup"]')
      ?.querySelectorAll<HTMLElement>(`[role="${role}"]`) ?? []),
  ];
  const focused = siblings.indexOf(event.currentTarget);
  const index = focused >= 0 ? focused : items.indexOf(current);
  const next = nextIndex(event.key, index, items.length, wrap);
  if (next === null) return;
  event.preventDefault();
  if (next === index) return;
  select(items[next]!);
  siblings[next]?.focus();
}
