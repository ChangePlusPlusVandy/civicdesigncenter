import { createContext, useContext } from "react";

// The surrounding StaticBatch's "look again" function.
export const BatchContext = createContext<() => void>(() => {});

// Asks the surrounding batch to look again on the next frame, for children
// whose `live` flag changed without a React render (StaticBatch.tsx).
export function useBatchRefresh(): () => void {
  return useContext(BatchContext);
}
