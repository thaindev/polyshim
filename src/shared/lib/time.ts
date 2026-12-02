// Date/time helpers shared by tools that show times (JWT claims, time converter).

const UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
];
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "in 3 hours", "2 days ago", … for a time in epoch seconds. */
export function relativeTime(epochSeconds: number, nowMs: number): string {
  const diff = epochSeconds - nowMs / 1000;
  const [unit, size] = UNITS.find(([, s]) => Math.abs(diff) >= s) ?? UNITS[UNITS.length - 1];
  return relative.format(Math.round(diff / size), unit);
}

/** ISO 8601 in UTC, e.g. 2030-03-17T17:46:40Z; milliseconds only when not zero. */
export function isoUtc(ms: number): string {
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? "invalid date" : date.toISOString().replace(/\.000Z$/, "Z");
}
