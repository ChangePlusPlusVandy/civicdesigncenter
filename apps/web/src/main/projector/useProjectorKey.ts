import { useState } from "react";

// The key arrives in the URL fragment, which never reaches a server or its
// logs. It moves to localStorage and leaves the address bar, so the class
// can't read it off the screen; a refresh finds the stored one (REQ-035).
export function takeProjectorKey(code: string): string | null {
  const storageKey = `citysettlers:projector:${code}`;
  const { hash, pathname, search } = window.location;
  const fromHash = new URLSearchParams(hash.slice(1)).get("key");
  if (fromHash) {
    try {
      localStorage.setItem(storageKey, fromHash);
    } catch {
      // Blocked storage: works until a refresh.
    }
    window.history.replaceState(window.history.state, "", pathname + search);
    return fromHash;
  }
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function useProjectorKey(code: string): string | null {
  const [key] = useState(() => takeProjectorKey(code));
  return key;
}
