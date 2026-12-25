import type { KeyboardEvent } from "react";

// Tab lists and radio groups are one Tab stop; arrow keys move the choice and
// Home and End jump to the ends (REQ-106; WAI-ARIA tabs and radio group).

// The index a key moves to, or null when the key does not move.
export function nextIndex(
  key: string,
  index: number,
  count: number,
): number | null {
  if (count === 0) return null;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (index + 1 + count) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return (Math.max(index, 0) - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

// For each tab's or radio's onKeyDown: picks the next item and focuses it.
export function moveChoice<T>(
  event: KeyboardEvent<HTMLElement>,
  items: readonly T[],
  current: T,
  select: (item: T) => void,
) {
  const next = nextIndex(event.key, items.indexOf(current), items.length);
  if (next === null) return;
  event.preventDefault();
  select(items[next]!);
  const role = event.currentTarget.getAttribute("role");
  event.currentTarget
    .closest('[role="tablist"], [role="radiogroup"]')
    ?.querySelectorAll<HTMLElement>(`[role="${role}"]`)
    [next]?.focus();
}
