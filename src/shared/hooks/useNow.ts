import { useEffect, useState } from "react";
import { useIsActiveTool } from "./useIsActiveTool";

/** Current time in ms, refreshed every `intervalMs` while the tool is visible (paused when hidden). */
export function useNow(intervalMs: number): number {
  const active = useIsActiveTool();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [active, intervalMs]);
  return now;
}
