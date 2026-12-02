// Parses a timestamp or date and formats it every common way. Pure; dates use
// the platform's Intl data, so no backend call is needed.

import type { Option } from "../../../shared/ui";
import { isoUtc, relativeTime } from "../../../shared/lib/time";

/**
 * "1 day, 11 hours ago", "in 3 minutes, 20 seconds": two units under a week, where
 * "yesterday" or "in 2 days" would be off by up to a day; beyond, the plain wording.
 */
export function preciseRelative(ms: number, nowMs: number): string {
  const diff = Math.round((ms - nowMs) / 1000);
  const abs = Math.abs(diff);
  if (abs < 1 || abs >= 7 * 86400) return relativeTime(ms / 1000, nowMs);
  const units: [string, number][] = [["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];
  const count = (n: number, name: string) => `${n} ${name}${n === 1 ? "" : "s"}`;
  // The largest unit, then the next one down when it isn't 0.
  const i = units.findIndex(([, size]) => abs >= size);
  const [name, size] = units[i];
  const next = units[i + 1];
  const rest = next ? Math.floor((abs % size) / next[1]) : 0;
  const text = count(Math.floor(abs / size), name) + (rest ? `, ${count(rest, next[0])}` : "");
  return diff < 0 ? `${text} ago` : `in ${text}`;
}

export type Unit = "auto" | "s" | "ms" | "us" | "ns";

export const UNITS: readonly Option<Unit>[] = [
  { value: "auto", label: "Auto" },
  { value: "s", label: "Seconds" },
  { value: "ms", label: "Milliseconds" },
  { value: "us", label: "Microseconds" },
  { value: "ns", label: "Nanoseconds" },
];

const UNIT_NAMES: Record<Exclude<Unit, "auto">, string> = {
  s: "seconds",
  ms: "milliseconds",
  us: "microseconds",
  ns: "nanoseconds",
};
const TO_MS: Record<Exclude<Unit, "auto">, number> = { s: 1000, ms: 1, us: 1e-3, ns: 1e-6 };

/** JS dates span ±100,000,000 days around 1970. */
const MAX_MS = 8.64e15;

export type Parsed = { ok: true; ms: number; source: string } | { ok: false; error: string };

/**
 * Reads Unix timestamps (unit detected from the digit count unless given),
 * date strings (ISO 8601, "2026-12-01 10:36:20", RFC 2822, …) and "now".
 * Null for empty input.
 */
export function parseInput(text: string, unit: Unit, nowMs: number): Parsed | null {
  const t = text.trim();
  if (!t) return null;
  if (/^now$/i.test(t)) return { ok: true, ms: nowMs, source: "Now" };

  let ms: number;
  let source: string;
  if (/^[+-]?\d+(\.\d+)?$/.test(t)) {
    const u = unit === "auto" ? detectUnit(t) : unit;
    ms = Number(t) * TO_MS[u];
    source = `Unix ${UNIT_NAMES[u]}${unit === "auto" ? " (detected from length)" : ""}`;
  } else {
    const dateTime = parseDateTime(t);
    ms = dateTime?.ms ?? Date.parse(t);
    source = dateTime?.source ?? describeDate(t);
  }

  if (Number.isNaN(ms)) {
    return { ok: false, error: "Not a timestamp or date I can read. Try 1796096180, 2026-12-01T10:36:20Z or now." };
  }
  if (Math.abs(ms) > MAX_MS) return { ok: false, error: "Out of range: dates go up to the year 275760." };
  return { ok: true, ms, source };
}

/** Digits before the decimal point: up to 11 is seconds (until year 5138), then ms, µs, ns. */
function detectUnit(t: string): Exclude<Unit, "auto"> {
  const digits = t.replace(/^[+-]/, "").split(".")[0].replace(/^0+(?=\d)/, "").length;
  if (digits <= 11) return "s";
  if (digits <= 14) return "ms";
  if (digits <= 17) return "us";
  return "ns";
}

/**
 * "YYYY-MM-DD hh:mm[:ss[.fff]]" with "T" or spaces between, an optional zone
 * (Z, UTC, GMT, ±hh, ±hhmm, ±hh:mm, GMT+hhmm) and an RFC 9557 "[Area/City]"
 * suffix after an offset. This is the ISO / SQL / log family, read by hand:
 * WebKit's Date.parse (what the app runs on) rejects most of these variants,
 * and V8 (what the tests run on) accepts them, so relying on it would hide the
 * difference. Fractions use "." or "," (Python logging, log4j). Undefined when
 * the text is not in this family; NaN for an impossible date such as Feb 30.
 */
function parseDateTime(t: string): { ms: number; source: string } | undefined {
  const m = t
    .replace(/(?<=\d|Z)\[[\w/+-]+\]$/i, "")
    .match(
      /^(\d{4})-(\d{2})-(\d{2})(?:T|\s+)(\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?\s*(Z|(?:UTC|GMT)?\s*([+-])(\d{2}):?(\d{2})?|UTC|GMT)?$/i,
    );
  if (!m) return undefined;
  const [, y, mo, d, h, mi, s = "0", frac = "", zone, sign, oh, om = "0"] = m;
  const [year, month, day, hour, minute, second] = [y, mo, d, h, mi, s].map(Number);
  const milli = Number(frac.padEnd(3, "0").slice(0, 3));
  // setFullYear, not Date.UTC / new Date(y, …), which read years 0-99 as 1900-1999.
  const date = new Date(0);
  if (zone) {
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, milli);
  } else {
    date.setFullYear(year, month - 1, day);
    date.setHours(hour, minute, second, milli);
  }
  // Dates roll over (Feb 30 -> Mar 2); one that does not exist is an error.
  const [gotMonth, gotDay] = zone ? [date.getUTCMonth(), date.getUTCDate()] : [date.getMonth(), date.getDate()];
  if (gotMonth !== month - 1 || gotDay !== day || hour > 23 || minute > 59 || second > 59) return { ms: NaN, source: "" };
  if (!zone) return { ms: date.getTime(), source: "Date in local time" };
  const offsetMin = sign ? (sign === "-" ? -1 : 1) * (Number(oh) * 60 + Number(om)) : 0;
  return { ms: date.getTime() - offsetMin * 60_000, source: "Date with time zone" };
}

/** How a date string is interpreted: its own offset, UTC, or this computer's time zone. */
function describeDate(t: string): string {
  // Date.toString() ends with a zone name in parentheses after its offset.
  if (/(Z|[+-]\d{2}:?\d{2}|\b(GMT|UTC))\s*(\([^)]*\))?\s*$/i.test(t)) return "Date with time zone";
  // Per ECMAScript, a date-only ISO string is UTC but a date-time without offset is local.
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return "Date (midnight UTC)";
  return "Date in local time";
}

export interface Row {
  label: string;
  value: string;
}

/** A moment as read on a clock in one time zone. */
export interface ZoneTime {
  /** IANA name, e.g. Asia/Ho_Chi_Minh. */
  zone: string;
  local: boolean;
  /** 24-hour clock, e.g. 10:36:20. */
  time: string;
  /** e.g. Tuesday, December 1, 2026. */
  date: string;
  /** e.g. GMT+7. */
  offset: string;
  /** One line, for copying: Tue, Dec 1, 2026, 10:36:20 GMT+7. */
  full: string;
}

export interface Conversion {
  /** Local time first, then the extra zone if any. */
  zones: ZoneTime[];
  relative: string;
  future: boolean;
  formats: Row[];
  unix: Row[];
}

/** Every representation of `ms`; `extraZone` adds a second clock (e.g. a server's zone). */
export function convert(ms: number, nowMs: number, localZone: string, extraZone: string): Conversion {
  const zones = [zoneTime(ms, localZone, true)];
  if (extraZone && extraZone !== localZone) zones.push(zoneTime(ms, extraZone, false));
  return {
    zones,
    relative: preciseRelative(ms, nowMs),
    future: ms > nowMs,
    formats: [
      { label: "ISO 8601 (UTC)", value: isoUtc(ms) },
      { label: "ISO 8601 (local)", value: isoWithOffset(ms) },
      { label: "RFC 2822 / HTTP", value: new Date(ms).toUTCString() },
      { label: "SQL / logs (UTC)", value: isoUtc(ms).replace("T", " ").replace("Z", "") },
    ],
    unix: [
      { label: "Seconds", value: trimNumber(ms / 1000) },
      { label: "Milliseconds", value: trimNumber(ms) },
    ],
  };
}

export function zoneTime(ms: number, zone: string, local: boolean): ZoneTime {
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { timeZone: zone, ...options }).format(ms);
  const offset =
    new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(ms)
      .find((p) => p.type === "timeZoneName")?.value ?? "";
  return {
    zone,
    local,
    time: part({ hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
    date: part({ weekday: "long", year: "numeric", month: "long", day: "numeric" }),
    offset,
    full: formatInZone(ms, zone),
  };
}

/** e.g. "Tue, Dec 1, 2026, 10:36:20 GMT+7". */
export function formatInZone(ms: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
    timeZone,
  }).format(ms);
}

/** ISO 8601 in this computer's time zone, e.g. 2026-12-01T10:36:20+07:00. */
export function isoWithOffset(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, "0");
  const offset = -d.getTimezoneOffset();
  const fraction = d.getMilliseconds() ? `.${pad(d.getMilliseconds(), 3)}` : "";
  const sign = offset >= 0 ? "+" : "-";
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${fraction}` +
    `${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`
  );
}

/** Up to 3 decimals, without trailing zeros. */
function trimNumber(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

/** IANA zones this platform knows, for the extra time zone picker. */
/**
 * Current IANA names for zones WebKit on macOS still lists under their old one
 * (its time zone data predates the renames). Both are understood when typed;
 * the current one is shown.
 */
const RENAMED: Record<string, string> = {
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Godthab": "America/Nuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};

/** The zone's current name: "Asia/Saigon" → "Asia/Ho_Chi_Minh". */
export function currentZoneName(zone: string): string {
  return RENAMED[zone] ?? zone;
}

/** Every way of writing each zone (lower case, "_" as space) → the name Intl takes. */
export function zoneLookup(zones: readonly string[]): Map<string, string> {
  const key = (z: string) => z.replaceAll("_", " ").toLowerCase();
  const map = new Map(zones.map((z) => [key(z), z]));
  for (const [old, current] of Object.entries(RENAMED)) {
    const usable = map.get(key(old)) ?? map.get(key(current));
    if (usable) {
      map.set(key(old), usable);
      map.set(key(current), usable);
    }
  }
  return map;
}

export function timeZones(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["UTC", "Europe/London", "Europe/Berlin", "Asia/Riyadh", "Asia/Ho_Chi_Minh", "Asia/Tokyo", "America/New_York", "America/Los_Angeles"];
  }
}
