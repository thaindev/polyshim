// Edits made in the request form. The form owns the request while it is being
// edited; the command box shows it as a tidy curl command (see `toCurl`).

import { buildUrl, encodeParams, parseUrl } from "../../url/model/url";
import { generate } from "./codegen";
import { type CurlRequest, type Header, sent } from "./parse";

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;

/** The request as a tidy curl command (one option per line), for the command box. */
export function toCurl(r: CurlRequest): string {
  return generate(r, "curl").trimEnd();
}

/**
 * Headers a browser adds on its own ("Copy as cURL" includes them all) that an
 * API almost never needs. Cookie, Authorization, Accept and Content-Type stay.
 */
export function isBrowserHeader(name: string): boolean {
  const n = name.toLowerCase();
  return (
    /^sec-(ch-|fetch-|gpc)/.test(n) ||
    ["user-agent", "accept-language", "priority", "referer", "origin", "dnt", "upgrade-insecure-requests", "pragma", "cache-control", "connection"].includes(n)
  );
}

export function removeBrowserHeaders(r: CurlRequest): CurlRequest {
  return { ...r, headers: r.headers.filter((h) => h.implied || !isBrowserHeader(h.name)) };
}

/** Headers the user wrote; curl's own (implied) ones are shown but not edited. */
export function editableHeaders(r: CurlRequest): Header[] {
  return r.headers.filter((h) => !h.implied);
}

/** Replaces the written headers, keeping curl's own unless a written header (switched on) of the same name replaces it. */
export function withHeaders(r: CurlRequest, written: Header[]): CurlRequest {
  const names = new Set(written.filter((h) => !h.disabled).map((h) => h.name.toLowerCase()));
  const implied = r.headers.filter((h) => h.implied && !names.has(h.name.toLowerCase()));
  const headers = [...written, ...implied];
  // Content-Type switched off or removed in the form: curl sends -d data as a form, and says so.
  // (A command that empties it with -H "Content-Type:" has none to begin with, and keeps none.)
  const isType = (h: Header) => !h.disabled && h.name.toLowerCase() === "content-type";
  if (r.body?.kind === "raw" && r.headers.some(isType) && !headers.some(isType)) {
    headers.push({ name: "Content-Type", value: "application/x-www-form-urlencoded", implied: true });
  }
  return { ...r, headers };
}

/**
 * The command can't hold headers switched off in the form, so when it is
 * edited by hand they are put back from the form, near where they were
 * (unless the command now sends the same header itself).
 */
export function keepDisabled(prev: CurlRequest, next: CurlRequest): CurlRequest {
  const off = prev.headers.flatMap((h, i) => (h.disabled ? [{ h, i }] : []));
  if (off.length === 0) return next;
  const headers = [...next.headers];
  for (const { h, i } of off) {
    if (headers.some((x) => !x.disabled && x.name.toLowerCase() === h.name.toLowerCase() && x.value === h.value)) continue;
    headers.splice(Math.min(i, headers.length), 0, h);
  }
  return { ...next, headers };
}

export function queryOf(r: CurlRequest): { key: string; value: string }[] {
  const parsed = parseUrl(r.url);
  return parsed?.ok ? parsed.url.query : [];
}

/**
 * New query parameters; unchanged ones keep their original encoding. A row
 * still empty (just added) stays in the URL as "=" so the form keeps showing it.
 */
export function withQuery(r: CurlRequest, query: { key: string; value: string }[]): CurlRequest {
  const parsed = parseUrl(r.url);
  if (!parsed?.ok) return r;
  const filled = query.filter((p) => p.key || p.value);
  const url = new URL(buildUrl(parsed.url.href, filled, null));
  const empty = query.length - filled.length;
  if (empty > 0) url.search = [url.search.slice(1), ...Array<string>(empty).fill("=")].filter(Boolean).join("&");
  return { ...r, url: url.href };
}

/** Sets the body text; an empty one removes the body. A body added to a GET makes it a POST, as curl -d would. */
export function withBodyText(r: CurlRequest, text: string): CurlRequest {
  if (!text) {
    const headers = r.headers.filter((h) => !(h.implied && /^content-type$|^accept$/i.test(h.name)));
    return { ...r, body: null, headers };
  }
  const added = !r.body;
  const headers =
    added && !r.headers.some((h) => h.name.toLowerCase() === "content-type")
      ? [...r.headers, { name: "Content-Type", value: "application/x-www-form-urlencoded", implied: true }]
      : r.headers;
  return { ...r, method: added && r.method === "GET" ? "POST" : r.method, body: { kind: "raw", text }, headers };
}

// ---- Body types ---------------------------------------------------------------

export type BodyType = "none" | "form" | "json" | "text" | "multipart";

export const BODY_TYPES: readonly { value: Exclude<BodyType, "multipart">; label: string }[] = [
  { value: "none", label: "None" },
  { value: "form", label: "Form" },
  { value: "json", label: "JSON" },
  { value: "text", label: "Text" },
];

const CONTENT_TYPES: Record<"form" | "json" | "text", string> = {
  form: "application/x-www-form-urlencoded",
  json: "application/json",
  text: "text/plain",
};

const contentType = (r: CurlRequest) => sent(r).headers.find((h) => h.name.toLowerCase() === "content-type")?.value ?? "";

/** What the body is, by its Content-Type: that is what the server goes by. */
export function bodyType(r: CurlRequest): BodyType {
  if (!r.body) return "none";
  if (r.body.kind === "multipart") return "multipart";
  const ct = contentType(r);
  if (/x-www-form-urlencoded/i.test(ct)) return "form";
  if (/json/i.test(ct)) return "json";
  return "text";
}

/** A form body's fields, decoded (%40 → @, + → space). */
export function formFields(r: CurlRequest): { key: string; value: string }[] {
  if (r.body?.kind !== "raw" || !r.body.text) return [];
  return [...new URLSearchParams(r.body.text)].map(([key, value]) => ({ key, value }));
}

/**
 * New form fields; unchanged ones keep their original encoding. A row still
 * empty (just added) stays as "=" so the form keeps showing it.
 */
export function withFormFields(r: CurlRequest, fields: { key: string; value: string }[]): CurlRequest {
  const original = r.body?.kind === "raw" ? r.body.text : "";
  const empty = fields.filter((f) => !f.key && !f.value).length;
  const text = [encodeParams(fields, original), ...Array<string>(empty).fill("=")].filter(Boolean).join("&");
  return { ...r, body: { kind: "raw", text } };
}

/**
 * Switches the body type: Content-Type is set to match and the body converted
 * where it can be (form fields ↔ a flat JSON object); otherwise the text is
 * kept. None removes the body and its Content-Type.
 */
export function withBodyType(r: CurlRequest, type: Exclude<BodyType, "multipart">): CurlRequest {
  const others = r.headers.filter((h) => !/^content-type$/i.test(h.name) && !(h.implied && /^accept$/i.test(h.name)));
  if (type === "none") return { ...r, body: null, headers: others };
  const from = bodyType(r);
  const text = r.body?.kind === "raw" ? r.body.text : "";
  let next = text;
  if (from === "form" && type === "json") {
    next = JSON.stringify(Object.fromEntries(formFields(r).map((f) => [f.key, f.value])), null, 2);
  } else if (from === "json" && type === "form") {
    const flat = flatJsonObject(text);
    if (flat) next = new URLSearchParams(flat).toString();
  } else if (!text && type === "json") next = "{}";
  // Form is what curl -d sends by default, so its header stays implied.
  const header: Header = type === "form" ? { name: "Content-Type", value: CONTENT_TYPES.form, implied: true } : { name: "Content-Type", value: CONTENT_TYPES[type] };
  return { ...r, method: r.method === "GET" ? "POST" : r.method, body: { kind: "raw", text: next }, headers: [...others, header] };
}

/** A JSON object whose values are all strings, numbers, booleans or null, as text pairs; null otherwise. */
function flatJsonObject(text: string): [string, string][] | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.some(([, v]) => typeof v === "object" && v !== null)) return null;
    return entries.map(([k, v]) => [k, v === null ? "" : String(v)]);
  } catch {
    return null;
  }
}

// ---- Bulk edit ----------------------------------------------------------------

// Shared with the URL parser's parameters.
export { type Row, fromBulk, toBulk } from "../../../shared/lib/bulk";

// ---- Cookies ------------------------------------------------------------------

/** "a=1; b=2" as name / value rows; values are kept as written (not decoded). */
export function cookiePairs(header: string): { key: string; value: string }[] {
  return header.split(";").flatMap((part) => {
    const item = part.trim();
    if (!item) return [];
    const eq = item.indexOf("=");
    return [eq < 0 ? { key: item, value: "" } : { key: item.slice(0, eq), value: item.slice(eq + 1) }];
  });
}

/** Rows back to a Cookie header; a row still empty (just added) stays as "=" so it shows. */
export function cookieHeader(pairs: { key: string; value: string }[]): string {
  return pairs.map((p) => `${p.key}=${p.value}`).join("; ");
}
