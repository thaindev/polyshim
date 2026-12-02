// Startup marks for measurement builds (see scripts/measure.mjs).
// Imported first in main.tsx so `jsStart` is taken before React loads.
// In normal builds MEASURE_MODE is undefined and callers' code is dropped.

export type MeasureMode = "startup" | "bench";

export const MEASURE_MODE = import.meta.env.VITE_POLYSHIM_MEASURE as MeasureMode | undefined;

/** Wall-clock ms (Date.now) so they compare with Rust and the runner's clock. */
export const marks: Record<string, number> = { jsStart: Date.now() };

export function mark(name: string): void {
  marks[name] ??= Date.now();
}

export interface ResourceTiming {
  name: string;
  start: number;
  end: number;
}

/** JS/CSS files the page loaded, with wall-clock start/end, to spot load waterfalls. */
export function resourceTimeline(): ResourceTiming[] {
  return performance
    .getEntriesByType("resource")
    .filter((e) => /\.(js|css)(\?|$)/.test(e.name))
    .map((e) => {
      const r = e as PerformanceResourceTiming;
      return {
        name: r.name.split("/").pop() ?? r.name,
        start: performance.timeOrigin + r.startTime,
        end: performance.timeOrigin + r.responseEnd,
      };
    });
}

/** Runs after the next frame has been painted. */
export function afterPaint(callback: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(callback));
}
