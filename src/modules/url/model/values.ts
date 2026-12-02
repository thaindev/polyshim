// What a parameter value holds, when it is more than text: a JWT, a time, a
// duration, JSON, or base64 of readable text. Shown decoded under the value,
// since OAuth and SSO URLs carry their state this way.

import { isoUtc, relativeTime } from "../../../shared/lib/time";

export type ValueHint =
  | { kind: "jwt"; header: string; payload: string; expires?: string }
  | { kind: "time"; text: string }
  | { kind: "duration"; text: string }
  | { kind: "json"; text: string }
  | { kind: "base64"; text: string; json: boolean };

/** Keys whose number is a length of time, not a moment: expires_in=300. */
const DURATION_KEY = /(^|_)(expires_in|max_age|ttl|timeout|lifetime)$|^(expires_in|max_age|ttl)$/i;
/** Epoch seconds between 2000 and 2100: wider would take ids for times. */
const SECONDS = [946_684_800, 4_102_444_800] as const;

export function describeValue(key: string, value: string, nowMs: number): ValueHint | null {
  const v = value.trim();
  if (!v) return null;

  const jwt = decodeJwt(v);
  if (jwt) return jwt;

  if (/^\d+$/.test(v)) {
    const n = Number(v);
    if (DURATION_KEY.test(key) && n > 0) return { kind: "duration", text: duration(n) };
    // A leading zero is a code or a phone number, not a time.
    const seconds = v.startsWith("0") ? NaN : v.length === 10 ? n : v.length === 13 ? n / 1000 : NaN;
    if (seconds >= SECONDS[0] && seconds <= SECONDS[1]) return { kind: "time", text: `${isoUtc(seconds * 1000)} · ${relativeTime(seconds, nowMs)}` };
    return null;
  }

  if (/^[[{]/.test(v)) {
    const json = prettyJson(v);
    if (json) return { kind: "json", text: json };
  }

  const text = decodeBase64Text(v);
  if (text !== null) {
    const json = prettyJson(text);
    return { kind: "base64", text: json ?? text, json: json !== null };
  }
  return null;
}

function decodeJwt(token: string): ValueHint | null {
  const m = /^([\w-]+)\.([\w-]+)\.([\w-]*)$/.exec(token);
  if (!m || !m[1].startsWith("eyJ")) return null;
  const header = prettyJson(decodeBase64Text(m[1], 2) ?? "");
  const payload = prettyJson(decodeBase64Text(m[2], 2) ?? "");
  if (!header || !payload) return null;
  const exp = (JSON.parse(payload) as { exp?: unknown }).exp;
  return { kind: "jwt", header, payload, ...(typeof exp === "number" && { expires: isoUtc(exp * 1000) }) };
}

function prettyJson(text: string): string | null {
  if (!/^\s*[[{]/.test(text)) return null;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

/**
 * Base64 (or base64url) of readable UTF-8 text; null for anything else, so
 * ordinary words and random tokens aren't "decoded" into noise.
 */
function decodeBase64Text(value: string, minLength = 12): string | null {
  if (value.length < minLength || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) return null;
  // Plain words and hex ids are valid base64 too: real base64 of text mixes cases or digits in.
  if (minLength > 2 && (/^[a-z]+$/i.test(value) || /^[0-9a-f]+$/i.test(value))) return null;
  try {
    const b64 = value.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    const bytes = Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    // Readable: printable characters, tabs and new lines only.
    return /^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f�]+$/.test(text) ? text : null;
  } catch {
    return null;
  }
}

/** 300 → "5 minutes"; 90 → "1 minute 30 seconds". */
function duration(seconds: number): string {
  const parts: string[] = [];
  for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]] as const) {
    const n = Math.floor(seconds / size);
    if (n) parts.push(`${n} ${unit}${n === 1 ? "" : "s"}`);
    seconds -= n * size;
    if (parts.length === 2) break;
  }
  return parts.join(" ");
}
