// Registered JWT claims (RFC 7519 §4.1), explained for display.

import { isoUtc, relativeTime } from "../../../shared/lib/time";

export interface Claim {
  name: string;
  label: string;
  /** Value as text; arrays joined with ", ". */
  value: string;
  /** Seconds since the epoch, for date claims with a numeric value. */
  time?: number;
}

const REGISTERED: readonly { name: string; label: string; date?: boolean }[] = [
  { name: "iss", label: "Issuer" },
  { name: "sub", label: "Subject" },
  { name: "aud", label: "Audience" },
  { name: "exp", label: "Expires", date: true },
  { name: "nbf", label: "Not before", date: true },
  { name: "iat", label: "Issued at", date: true },
  { name: "jti", label: "JWT ID" },
];

/** Registered claims present in the payload, in RFC order. Empty if the payload is not a JSON object. */
export function readClaims(payload: string, payloadIsJson: boolean): Claim[] {
  if (!payloadIsJson) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
  const obj = parsed as Record<string, unknown>;

  return REGISTERED.filter((c) => c.name in obj).map(({ name, label, date }) => {
    const raw = obj[name];
    const value = Array.isArray(raw)
      ? raw.map(String).join(", ")
      : typeof raw === "string" || typeof raw === "number"
        ? String(raw) // not JSON.stringify, which prints Infinity as "null"
        : JSON.stringify(raw);
    // 1e999 parses as Infinity, which no date or relative-time formatter accepts.
    return date && typeof raw === "number" && Number.isFinite(raw) ? { name, label, value, time: raw } : { name, label, value };
  });
}

export type TimingTone = "ok" | "warn" | "error";

/** Whether the token is usable right now, from `nbf` and `exp`. Null when it has neither. */
export function tokenTiming(claims: readonly Claim[], nowMs: number): { tone: TimingTone; text: string } | null {
  const time = (name: string) => claims.find((c) => c.name === name)?.time;
  const now = nowMs / 1000;
  const nbf = time("nbf");
  const exp = time("exp");
  if (nbf !== undefined && now < nbf) return { tone: "warn", text: `Not valid yet (${relativeTime(nbf, nowMs)})` };
  if (exp === undefined) return nbf === undefined ? null : { tone: "ok", text: "No expiry" };
  return now >= exp
    ? { tone: "error", text: `Expired ${relativeTime(exp, nowMs)}` }
    : { tone: "ok", text: `Expires ${relativeTime(exp, nowMs)}` };
}

export { relativeTime };

/** ISO 8601 in UTC, e.g. 2030-03-17T17:46:40Z. */
export function formatUtc(epochSeconds: number): string {
  return isoUtc(epochSeconds * 1000);
}

/** Local date and time for epoch seconds. */
export function formatDate(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
}
