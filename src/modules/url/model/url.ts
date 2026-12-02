// URL parsing and rebuilding on top of the platform's WHATWG URL parser.

export interface Param {
  key: string;
  value: string;
  /** Written with a broken % escape (e.g. "%E0%A"): the value shown isn't what was meant. */
  malformed?: boolean;
}

export interface ParsedUrl {
  href: string;
  origin: string;
  protocol: string;
  username: string;
  password: string;
  hostname: string;
  port: string;
  /** As written (percent-encoded). */
  pathname: string;
  /** Decoded path segments. */
  segments: string[];
  /** Decoded; `+` reads as a space, like servers do for query strings. */
  query: Param[];
  /** Without the `#`, decoded. */
  hash: string;
  /** When the fragment is `key=value&…` (OAuth implicit / hybrid flows). */
  hashParams: Param[] | null;
  /** "https://" was added because the input had no scheme. */
  assumedScheme: boolean;
}

export type ParseResult = { ok: true; url: ParsedUrl } | { ok: false; error: string };

/**
 * Without a scheme, text is read as a URL only when it starts like one:
 * [user@]host[:port], the host being a name with a dot, localhost, an IP, or
 * any name with a port. Anything else ("ht!tp://bad url", a sentence) isn't
 * turned into https://… just because https:// can be put in front of it.
 */
const BARE_HOST = /^([^\s/?#@]+@)?(localhost|\[[\da-f:.]+\]|[^\s/?#:@]+\.[^\s/?#:@]+|[^\s/?#:@.]+(?=:\d))(:\d+)?([/?#]|$)/i;

/** Null for empty input. */
export function parseUrl(text: string): ParseResult | null {
  const t = unwrap(text.trim());
  if (!t) return null;
  // "localhost:3000/api" is a host and port, not a "localhost:" scheme.
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(t) && !/^[^:/?#]+:\d+(?:[/?#]|$)/.test(t);
  if (!hasScheme && !BARE_HOST.test(t)) return { ok: false, error: NOT_A_URL };
  let url: URL;
  try {
    url = new URL(hasScheme ? t : `https://${t}`);
  } catch {
    return { ok: false, error: NOT_A_URL };
  }
  const hash = url.hash.slice(1);
  return {
    ok: true,
    url: {
      href: url.href,
      origin: url.origin === "null" ? "" : url.origin,
      protocol: url.protocol.replace(/:$/, ""),
      username: safeDecode(url.username),
      password: safeDecode(url.password),
      hostname: url.hostname,
      port: url.port,
      pathname: url.pathname,
      segments: url.pathname.split("/").filter(Boolean).map(safeDecode),
      query: entries(url.search.slice(1)),
      hash: safeDecode(hash),
      // Not a hash route like "#/login?next=/home", which is a path, not parameters.
      hashParams: /^[^=&/?]+=/.test(hash) ? entries(hash) : null,
      assumedScheme: !hasScheme,
    },
  };
}

/**
 * `href` with its query (and fragment params, when given) replaced. Empty rows
 * are dropped. Unchanged parameters keep their original text ("%20", a bare
 * "flag"); only new or edited ones are encoded.
 */
export function buildUrl(href: string, query: readonly Param[], hashParams: readonly Param[] | null): string {
  const url = new URL(href);
  url.search = encodeParams(query, url.search.slice(1));
  if (hashParams) url.hash = encodeParams(hashParams, url.hash.slice(1));
  return url.href;
}

/** Equal as far as the built URL goes: empty rows (just added, not filled in yet) are ignored. */
export function sameParams(a: readonly Param[] | null, b: readonly Param[] | null): boolean {
  if (!a || !b) return a === b;
  const [x, y] = [a.filter(filled), b.filter(filled)];
  return x.length === y.length && x.every((p, i) => p.key === y[i].key && p.value === y[i].value);
}

const filled = (p: Param) => !!(p.key || p.value);

/** Whether a parameter value is itself a URL worth parsing (e.g. redirect_uri). */
export function isNestedUrl(value: string): boolean {
  return /^[a-z][a-z\d+.-]*:\/\/\S+$/i.test(value);
}

/** Copied from JSON, code, Markdown or an email: "…", '…', `…` or <…> around the URL. */
const NOT_A_URL = "Not a URL the parser understands.";

function unwrap(text: string): string {
  const m = /^(["'`])([\s\S]*)\1$/.exec(text) ?? /^<([\s\S]*)>$/.exec(text);
  return m ? m[m.length - 1].trim() : text;
}

/** Decoded pairs of `k=v&…` text, each flagged when its % escapes are broken. */
function entries(text: string): Param[] {
  return text
    .split("&")
    .filter(Boolean)
    .map((raw) => {
      const [key, value] = [...new URLSearchParams(raw)][0] ?? [raw, ""];
      return /%(?![0-9a-f]{2})/i.test(raw) ? { key, value, malformed: true } : { key, value };
    });
}

/**
 * `k=v&…` text for `params`, reusing each unchanged pair's original text from
 * `original` (also used for form bodies by the cURL tool). Empty rows are dropped.
 */
export function encodeParams(params: readonly Param[], original: string): string {
  // Each original "k=v" with the pair it decodes to (decoded alone, exactly as URLSearchParams does).
  const unused = original
    .split("&")
    .filter(Boolean)
    .map((raw) => ({ raw, pair: [...new URLSearchParams(raw)][0] }));
  return params
    .filter(filled)
    .map((p) => {
      const i = unused.findIndex(({ pair }) => pair?.[0] === p.key && pair[1] === p.value);
      return i >= 0 ? unused.splice(i, 1)[0].raw : new URLSearchParams([[p.key, p.value]]).toString();
    })
    .join("&");
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// ---- Editing the parts ---------------------------------------------------------

/** The parts as they are edited: readable text, written back into the URL only when changed. */
export interface UrlParts {
  protocol: string;
  username: string;
  password: string;
  hostname: string;
  port: string;
  path: string;
  /** Empty when the fragment holds parameters (edited as those instead). */
  fragment: string;
}

export type PartErrors = Partial<Record<keyof UrlParts, string>>;

export function partsOf(url: ParsedUrl): UrlParts {
  // Decoded for reading, unless decoding would change it: %2F (a slash inside a segment) or %25.
  const decodedPath = !/%2f|%25/i.test(url.pathname) && safeDecode(url.pathname) !== url.pathname ? safeDecode(url.pathname) : url.pathname;
  return {
    protocol: url.protocol,
    username: url.username,
    password: url.password,
    hostname: url.hostname,
    port: url.port,
    path: decodedPath,
    fragment: url.hashParams ? "" : url.hash,
  };
}

/**
 * `href` with the parts that differ from `initial` set to `edited`. A part the
 * URL can't take (a host with a space, a port that isn't a number, http
 * turned into mailto) is left as it was and reported.
 */
export function withParts(href: string, initial: UrlParts, edited: UrlParts): { href: string; errors: PartErrors } {
  const url = new URL(href);
  const errors: PartErrors = {};
  const changed = (k: keyof UrlParts) => edited[k] !== initial[k];

  if (changed("protocol")) {
    const scheme = edited.protocol.trim().replace(/:\/*$/, "").toLowerCase();
    if (!/^[a-z][a-z\d+.-]*$/.test(scheme)) errors.protocol = "A scheme is letters (and digits, + . -), like https.";
    else {
      url.protocol = scheme;
      if (url.protocol !== `${scheme}:`) errors.protocol = `Can't switch this URL to ${scheme}: (web and non-web schemes don't convert).`;
    }
  }
  if (changed("hostname")) {
    const host = edited.hostname.trim();
    let normal: string | null = null;
    try {
      normal = host ? new URL(`http://${host}`).hostname : null;
    } catch {
      normal = null;
    }
    // Only a bare host: no port, path or credentials in it.
    if (normal === null || /[/:@?#\s]/.test(host.replace(/^\[.*\]$/, ""))) errors.hostname = "Not a valid host name.";
    else url.hostname = host;
  }
  if (changed("port")) {
    const port = edited.port.trim();
    if (port && (!/^\d+$/.test(port) || Number(port) > 65535)) errors.port = "A port is a number from 0 to 65535 (empty for the default).";
    else url.port = port;
  }
  if (changed("path")) url.pathname = edited.path;
  if (changed("fragment")) url.hash = edited.fragment;
  if (changed("username")) url.username = edited.username;
  if (changed("password")) url.password = edited.password;
  return { href: url.href, errors };
}

export function sameParts(a: UrlParts, b: UrlParts): boolean {
  return (Object.keys(a) as (keyof UrlParts)[]).every((k) => a[k] === b[k]);
}
