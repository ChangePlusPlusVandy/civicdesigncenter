import { useCallback, useEffect, useRef, useState } from "react";

// A value that goes back to null `ms` after it was last shown. Showing null
// hides it at once.
export function useTimed<T>(ms: number): [T | null, (value: T | null) => void] {
  const [value, setValue] = useState<T | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback(
    (next: T | null) => {
      window.clearTimeout(timer.current);
      setValue(next);
      if (next !== null) {
        timer.current = window.setTimeout(() => setValue(null), ms);
      }
    },
    [ms],
  );
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [value, show];
}
