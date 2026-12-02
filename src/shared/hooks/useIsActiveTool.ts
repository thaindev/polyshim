import { createContext, useContext } from "react";

/**
 * Whether the tool rendering this hook is the visible one. Inactive tools stay
 * mounted (to keep their data) but hidden; tools that run timers, polling or
 * other background work should pause while this is false.
 */
export const ActiveToolContext = createContext(true);

export function useIsActiveTool(): boolean {
  return useContext(ActiveToolContext);
}
