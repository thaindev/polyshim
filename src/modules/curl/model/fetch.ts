// Reads a fetch call as a browser's DevTools copies it ("Copy as fetch",
// "Copy as fetch (Node.js)", Firefox's "Copy as Fetch") into a request.
// The options are JSON-like literals; code with expressions in it is refused.

import type { CurlRequest, Header, ParseResult } from "./parse";

/** A fetch call, maybe awaited: what this reader takes. */
export const FETCH_START = /^\s*(?:await\s+)?fetch\s*\(/;

export function parseFetch(text: string): ParseResult {
  const call = text.trim().replace(FETCH_START, "");
  const url = /^\s*("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\$]|\\.)*`)/.exec(call);
  if (!url) return { ok: false, error: "The fetch call should start with the URL in quotes: fetch(\"https://…\", {…})." };
  const href = readString(url[1]);
  const rest = call.slice(url[0].length).trim();
  let options: Record<string, unknown> = {};
  if (rest.startsWith(",")) {
    const literal = rest.slice(1).replace(/\)\s*;?\s*$/, "").trim();
    if (literal) {
      const parsed = readLiteral(literal);
      if (parsed === undefined || typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return { ok: false, error: "The fetch options aren't a plain { … } object (expressions like JSON.stringify(…) or variables can't be read): paste the call as DevTools copies it." };
      }
      options = parsed as Record<string, unknown>;
    }
  } else if (!/^\)\s*;?$/.test(rest)) {
    return { ok: false, error: "The fetch call isn't closed with )." };
  }

  const warnings: string[] = [];
  const headers: Header[] = Object.entries(isObject(options.headers) ? options.headers : {}).map(([name, value]) => ({ name, value: String(value) }));
  const has = (name: string) => headers.some((h) => h.name.toLowerCase() === name);

  let body: CurlRequest["body"] = null;
  if (typeof options.body === "string") body = { kind: "raw", text: options.body };
  else if (options.body != null) warnings.push("The body isn't a string, so it can't be read; it is left out.");
  // fetch sends a string body as text/plain unless told otherwise; curl would say form, so it is written out.
  if (body && !has("content-type")) headers.push({ name: "Content-Type", value: "text/plain;charset=UTF-8" });

  // A browser copy keeps the page it came from apart from the headers.
  if (typeof options.referrer === "string" && /^https?:/.test(options.referrer) && !has("referer")) headers.push({ name: "Referer", value: options.referrer });
  if (options.credentials === "include" && !has("cookie")) {
    warnings.push('Copied as browser fetch: it has no cookies (credentials: "include" sends the browser\'s own). Copy as cURL or as fetch (Node.js) to get them.');
  }

  const redirect = options.redirect ?? "follow";
  return {
    ok: true,
    request: {
      method: typeof options.method === "string" ? options.method.toUpperCase() : "GET",
      url: href,
      headers,
      body,
      basicAuth: null,
      insecure: false,
      // fetch follows redirects unless told not to.
      followRedirects: redirect === "follow",
      timeout: null,
      warnings,
    },
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A JS string literal's value: JSON for "…", the same escapes for '…' and `…`. */
function readString(literal: string): string {
  if (literal[0] === '"') return JSON.parse(literal) as string;
  // Re-quote as JSON: the literal's own quote needs no escape there, a double quote does.
  let json = '"';
  const inner = literal.slice(1, -1);
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === "\\") {
      const next = inner[++i] ?? "";
      json += next === literal[0] ? next : `\\${next}`;
    } else if (c === '"') json += '\\"';
    else if (c === "\n") json += "\\n";
    else json += c;
  }
  return JSON.parse(`${json}"`) as string;
}

/** The options object: JSON as DevTools writes it, or with unquoted keys and trailing commas. */
function readLiteral(literal: string): unknown {
  try {
    return JSON.parse(literal);
  } catch {
    try {
      return JSON.parse(relax(literal));
    } catch {
      return undefined;
    }
  }
}

/**
 * Hand-tidied JS as JSON: 'single' and `back` quoted strings, unquoted keys,
 * trailing commas. One pass, so text inside strings is never touched.
 */
function relax(literal: string): string {
  return literal.replace(
    /("(?:[^"\\]|\\.)*")|('(?:[^'\\]|\\.)*'|`(?:[^`\\$]|\\.)*`)|([{,]\s*)([A-Za-z_$][\w$]*)(\s*:)|,(\s*[}\]])/g,
    (match, double?: string, other?: string, before?: string, key?: string, colon?: string, close?: string) => {
      if (double) return double;
      if (other) return JSON.stringify(readString(other));
      if (key) return `${before}"${key}"${colon}`;
      return close ?? match;
    },
  );
}
