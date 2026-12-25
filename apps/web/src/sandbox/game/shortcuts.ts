// The play screen's keyboard shortcuts: Q and E turn the map, Escape
// cancels placing or closes the tile details.
export type MapShortcut = "turn-left" | "turn-right" | "cancel";

interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
}

const TYPING_TAGS = new Set(["INPUT", "SELECT", "TEXTAREA"]);

// The shortcut a key press means, or null. Keys typed into a field (the
// reflection box, a trade amount) and browser shortcuts like Ctrl+E are
// left alone.
export function mapShortcut(event: KeyLike): MapShortcut | null {
  const target = event.target as {
    tagName?: string;
    isContentEditable?: boolean;
  } | null;
  if (
    target &&
    (TYPING_TAGS.has(target.tagName ?? "") || target.isContentEditable)
  )
    return null;
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === "Escape") return "cancel";
  if (event.key === "q" || event.key === "Q") return "turn-left";
  if (event.key === "e" || event.key === "E") return "turn-right";
  return null;
}
