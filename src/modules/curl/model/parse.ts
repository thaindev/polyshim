// Reads a curl command (bash, zsh or Windows cmd quoting, e.g. from a browser's
// "Copy as cURL") into a request. Pure text processing: nothing is sent.

export interface Header {
  name: string;
  value: string;
  /** Not written in the command; curl adds it (Content-Type for -d, User-Agent for -A …). */
  implied?: boolean;
  /** Switched off in the form: kept there, but not sent (not in the command or the code). */
  disabled?: boolean;
}

export interface FormPart {
  name: string;
  /** Text value, or for a file part the file's path. */
  value: string;
  /** `name=@path`: upload the file at `value`. */
  file?: boolean;
  /** `;type=` */
  type?: string;
}

export type Body =
  /** Sent as written (-d / --data-raw / --data-binary / --json / --data-urlencode, joined with &). */
  | { kind: "raw"; text: string }
  /** multipart/form-data (-F / --form-string). */
  | { kind: "multipart"; parts: FormPart[] };

export interface CurlRequest {
  method: string;
  /** With a scheme: curl assumes http:// without one, and so does this. */
  url: string;
  headers: Header[];
  body: Body | null;
  basicAuth: { user: string; password: string } | null;
  /** -k: TLS certificates are not checked. */
  insecure: boolean;
  /** -L: redirects are followed. */
  followRedirects: boolean;
  /** -m / --max-time, in seconds: the whole request gives up after this long. */
  timeout: number | null;
  /** Things the request leaves out: unknown options, data read from files, proxies … */
  warnings: string[];
}

/** The request as sent: headers switched off in the form left out. */
export function sent(r: CurlRequest): CurlRequest {
  return r.headers.some((h) => h.disabled) ? { ...r, headers: r.headers.filter((h) => !h.disabled) } : r;
}

export type ParseResult = { ok: true; request: CurlRequest } | { ok: false; error: string };

// ---- Words ------------------------------------------------------------------

/**
 * Splits a command line into words like a shell would. Windows cmd syntax (^
 * escapes and line continuations, as in Chrome's "Copy as cURL (cmd)") is
 * detected; otherwise POSIX rules apply: '…', "…", $'…', backslash escapes
 * and line continuations.
 */
export function splitWords(text: string): string[] {
  return /\^\r?\n|\^"/.test(text) ? splitCmd(text) : splitPosix(text);
}

function splitPosix(text: string): string[] {
  const words: string[] = [];
  let word = "";
  let inWord = false;
  let i = 0;
  const end = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  while (i < text.length) {
    const c = text[i];
    if (c === "\\") {
      const next = text[i + 1];
      if (next === "\n") i += 2; // line continuation
      else if (next === "\r" && text[i + 2] === "\n") i += 3;
      else if (next === undefined) i++;
      else {
        word += next;
        inWord = true;
        i += 2;
      }
    } else if (c === "'") {
      const close = text.indexOf("'", i + 1);
      if (close < 0) throw new SyntaxError("A single quote (') is never closed.");
      word += text.slice(i + 1, close);
      inWord = true;
      i = close + 1;
    } else if (c === "$" && text[i + 1] === "'") {
      const [value, next] = ansiC(text, i + 2);
      word += value;
      inWord = true;
      i = next;
    } else if (c === '"') {
      i++;
      inWord = true;
      for (;;) {
        if (i >= text.length) throw new SyntaxError('A double quote (") is never closed.');
        const d = text[i];
        if (d === '"') {
          i++;
          break;
        }
        // In double quotes a backslash only escapes $ ` " \ and a newline.
        if (d === "\\" && '$`"\\\n'.includes(text[i + 1])) {
          if (text[i + 1] !== "\n") word += text[i + 1];
          i += 2;
        } else {
          word += d;
          i++;
        }
      }
    } else if (/\s/.test(c)) {
      end();
      i++;
    } else {
      word += c;
      inWord = true;
      i++;
    }
  }
  end();
  return words;
}

/** $'…' (ANSI-C quoting, used by browsers for bodies with special characters); starts after the opening quote. */
function ansiC(text: string, start: number): [string, number] {
  const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', a: "\x07", b: "\b", e: "\x1b", f: "\f", v: "\v", "?": "?" };
  let out = "";
  let i = start;
  for (;;) {
    if (i >= text.length) throw new SyntaxError("A $'…' quote is never closed.");
    const c = text[i];
    if (c === "'") return [out, i + 1];
    if (c !== "\\") {
      out += c;
      i++;
      continue;
    }
    const e = text[i + 1];
    const hex = (len: number) => {
      const m = new RegExp(`^[0-9a-fA-F]{1,${len}}`).exec(text.slice(i + 2));
      return m ? m[0] : "";
    };
    if (e in simple) {
      out += simple[e];
      i += 2;
    } else if (e === "x" && hex(2)) {
      const h = hex(2);
      out += String.fromCharCode(parseInt(h, 16));
      i += 2 + h.length;
    } else if ((e === "u" || e === "U") && hex(e === "u" ? 4 : 8)) {
      const h = hex(e === "u" ? 4 : 8);
      out += String.fromCodePoint(parseInt(h, 16));
      i += 2 + h.length;
    } else if (/[0-7]/.test(e)) {
      const oct = /^[0-7]{1,3}/.exec(text.slice(i + 1))![0];
      out += String.fromCharCode(parseInt(oct, 8));
      i += 1 + oct.length;
    } else {
      out += `\\${e ?? ""}`;
      i += 2;
    }
  }
}

/**
 * cmd.exe, as written by Chrome's "Copy as cURL (cmd)": ^ escapes every special
 * character (^" included, so cmd itself quotes nothing) and ^ + newline continues
 * the line. With the carets gone, the program splits arguments the Windows way:
 * "…" groups and \" is a literal quote.
 */
function splitCmd(text: string): string[] {
  const plain = text.replace(/\^\r?\n/g, "").replace(/\^(.)/g, "$1");
  const words: string[] = [];
  let word = "";
  let inWord = false;
  let quoted = false;
  for (let i = 0; i < plain.length; i++) {
    const c = plain[i];
    if (c === "\\" && plain[i + 1] === '"') {
      word += '"';
      inWord = true;
      i++;
    } else if (c === '"') {
      quoted = !quoted;
      inWord = true;
    } else if (!quoted && /\s/.test(c)) {
      if (inWord) words.push(word);
      word = "";
      inWord = false;
    } else {
      word += c;
      inWord = true;
    }
  }
  if (quoted) throw new SyntaxError('A double quote (") is never closed.');
  if (inWord) words.push(word);
  return words;
}

// ---- Options ----------------------------------------------------------------

type Handler = (r: Draft, value: string) => void;

interface Draft {
  method: string | null;
  url: string | null;
  headers: Header[];
  data: string[];
  parts: FormPart[];
  basicAuth: CurlRequest["basicAuth"];
  insecure: boolean;
  followRedirects: boolean;
  timeout: number | null;
  head: boolean;
  get: boolean;
  json: boolean;
  /** Headers set by options (-A, -e, -b …) or added by curl: a -H with the same name replaces them. */
  replaceable: Set<Header>;
  /** Lower-case names emptied with -H "Name:": curl then sends none of its own either. */
  removed: Set<string>;
  warnings: string[];
}

const fileData = (r: Draft, option: string, value: string) =>
  r.warnings.push(`${option} ${value} reads the body from a file; it is shown as the file name only.`);

/** Options that take a value, by long name; short aliases below. */
const WITH_VALUE: Record<string, Handler> = {
  "--request": (r, v) => (r.method = v.toUpperCase()),
  "--max-time": (r, v) => {
    const seconds = Number(v);
    if (Number.isFinite(seconds) && seconds > 0) r.timeout = seconds;
    else r.warnings.push(`--max-time ${v} is not a number of seconds; it is ignored.`);
  },
  "--header": (r, v) => addHeader(r, v),
  "--data": (r, v) => {
    if (v.startsWith("@")) fileData(r, "-d", v);
    r.data.push(v);
  },
  "--data-ascii": (r, v) => WITH_VALUE["--data"](r, v),
  "--data-binary": (r, v) => {
    if (v.startsWith("@")) fileData(r, "--data-binary", v);
    r.data.push(v);
  },
  "--data-raw": (r, v) => r.data.push(v),
  "--data-urlencode": (r, v) => r.data.push(urlencodeData(r, v)),
  "--json": (r, v) => {
    if (v.startsWith("@")) fileData(r, "--json", v);
    r.data.push(v);
    r.json = true;
  },
  "--form": (r, v) => r.parts.push(formPart(r, v, false)),
  "--form-string": (r, v) => r.parts.push(formPart(r, v, true)),
  "--user": (r, v) => {
    const colon = v.indexOf(":");
    if (colon < 0) r.warnings.push("-u has no password; curl would ask for one. An empty password is used.");
    r.basicAuth = colon < 0 ? { user: v, password: "" } : { user: v.slice(0, colon), password: v.slice(colon + 1) };
  },
  "--user-agent": (r, v) => setDefaultHeader(r, "User-Agent", v),
  "--referer": (r, v) => setDefaultHeader(r, "Referer", v),
  "--cookie": (r, v) => {
    if (v.includes("=")) setDefaultHeader(r, "Cookie", v);
    else r.warnings.push(`-b ${v} reads cookies from a file; they are not included.`);
  },
  "--url": (r, v) => (r.url ??= v),
  "--oauth2-bearer": (r, v) => setDefaultHeader(r, "Authorization", `Bearer ${v}`),
  // Not part of the request itself: noted, not carried over.
  "--proxy": (r, v) => r.warnings.push(`Proxy ${v} is not carried over.`),
  "--cert": (r) => r.warnings.push("The client certificate (--cert) is not carried over."),
  "--key": (r) => r.warnings.push("The client key (--key) is not carried over."),
  "--cacert": (r) => r.warnings.push("The CA certificate (--cacert) is not carried over."),
  "--resolve": (r, v) => r.warnings.push(`--resolve ${v} is not carried over.`),
  "--connect-to": (r, v) => r.warnings.push(`--connect-to ${v} is not carried over.`),
  "--unix-socket": (r, v) => r.warnings.push(`The Unix socket ${v} is not carried over.`),
  "--upload-file": (r, v) => {
    r.warnings.push(`-T ${v} uploads a file; it is not included.`);
    r.method ??= "PUT";
  },
  // Output, timing and retry options: they don't change the request.
  ...Object.fromEntries(
    ["--output", "--write-out", "--connect-timeout", "--retry", "--retry-delay", "--retry-max-time", "--limit-rate", "--trace", "--trace-ascii", "--stderr", "--dump-header", "--cookie-jar", "--max-redirs", "--expect100-timeout", "--keepalive-time"].map(
      (o) => [o, () => {}],
    ),
  ),
};

const FLAGS: Record<string, (r: Draft) => void> = {
  "--insecure": (r) => (r.insecure = true),
  "--location": (r) => (r.followRedirects = true),
  "--location-trusted": (r) => (r.followRedirects = true),
  "--head": (r) => (r.head = true),
  "--get": (r) => (r.get = true),
  "--compressed": (r) => setDefaultHeader(r, "Accept-Encoding", "deflate, gzip, br, zstd", true),
  ...Object.fromEntries(
    ["--silent", "--show-error", "--verbose", "--include", "--fail", "--fail-with-body", "--no-buffer", "--globoff", "--http1.0", "--http1.1", "--http2", "--http2-prior-knowledge", "--http3", "--ipv4", "--ipv6", "--remote-name", "--remote-header-name", "--progress-bar", "--no-progress-meter", "--path-as-is", "--tlsv1.2", "--tlsv1.3", "--disable", "--no-keepalive", "--tcp-nodelay", "--raw"].map(
      (o) => [o, () => {}],
    ),
  ),
};

const SHORT: Record<string, string> = {
  X: "--request", H: "--header", d: "--data", F: "--form", u: "--user", A: "--user-agent", e: "--referer", b: "--cookie",
  x: "--proxy", E: "--cert", T: "--upload-file", o: "--output", w: "--write-out", m: "--max-time", D: "--dump-header", c: "--cookie-jar",
  k: "--insecure", L: "--location", I: "--head", G: "--get", s: "--silent", S: "--show-error", v: "--verbose", i: "--include",
  f: "--fail", N: "--no-buffer", g: "--globoff", "0": "--http1.0", "4": "--ipv4", "6": "--ipv6", O: "--remote-name", J: "--remote-header-name", "#": "--progress-bar", q: "--disable",
};

export function parseCurl(text: string): ParseResult | null {
  if (!text.trim()) return null;
  let words: string[];
  try {
    words = splitWords(text.trim());
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  if (words[0] === "$") words.shift(); // a copied shell prompt
  // A bare URL is read as a plain GET of it.
  if (words.length === 1 && /^(https?:\/\/|localhost\b|[\w-]+(\.[\w-]+)+(:\d+)?(\/|$))/i.test(words[0])) words.unshift("curl");
  if (!/^curl(\.exe)?$/i.test(words[0] ?? "")) return { ok: false, error: "Not a curl command: it should start with curl (or be just a URL)." };

  const r: Draft = {
    method: null, url: null, headers: [], data: [], parts: [], basicAuth: null,
    insecure: false, followRedirects: false, timeout: null, head: false, get: false, json: false, replaceable: new Set(), removed: new Set(), warnings: [],
  };
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    const next = () => {
      if (i + 1 >= words.length) throw new SyntaxError(`${w} needs a value.`);
      return words[++i];
    };
    try {
      if (w === "--") {
        r.url ??= words[i + 1] ?? null;
        break;
      } else if (w.startsWith("--")) {
        if (w in WITH_VALUE) WITH_VALUE[w](r, next());
        else if (w in FLAGS) FLAGS[w](r);
        else r.warnings.push(`Unknown option ${w} is ignored.`);
      } else if (w.startsWith("-") && w.length > 1) {
        // Short options can be combined (-sSL) and take their value attached (-XPOST) or as the next word.
        for (let j = 1; j < w.length; j++) {
          const long = SHORT[w[j]];
          if (!long) {
            r.warnings.push(`Unknown option -${w[j]} is ignored.`);
          } else if (long in WITH_VALUE) {
            const rest = w.slice(j + 1);
            WITH_VALUE[long](r, rest || next());
            break;
          } else FLAGS[long](r);
        }
      } else if (r.url === null) r.url = w;
      else r.warnings.push(`Extra URL ${w} is ignored; only the first one is used.`);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
  if (!r.url) return { ok: false, error: "The command has no URL." };
  return { ok: true, request: finish(r) };
}

function finish(r: Draft): CurlRequest {
  let url = /^[a-z][a-z\d+.-]*:\/\//i.test(r.url!) ? r.url! : `http://${r.url}`;
  let body: Body | null = null;
  const data = r.data.join("&");

  if (r.parts.length > 0) {
    body = { kind: "multipart", parts: r.parts };
    if (r.data.length > 0) r.warnings.push("Both -d and -F are given; curl refuses that. The form is used.");
  } else if (r.data.length > 0 && r.get) {
    // -G: the data goes into the query string.
    url += (url.includes("?") ? "&" : "?") + data;
  } else if (r.data.length > 0) {
    body = { kind: "raw", text: data };
    if (r.json) {
      setDefaultHeader(r, "Content-Type", "application/json", true);
      setDefaultHeader(r, "Accept", "application/json", true);
    } else setDefaultHeader(r, "Content-Type", "application/x-www-form-urlencoded", true);
  }

  // curl sends a custom Authorization header instead of the one -u would make.
  if (r.basicAuth && r.headers.some((h) => h.name.toLowerCase() === "authorization")) {
    r.warnings.push("-u is ignored: the Authorization header given with -H replaces it, as in curl.");
    r.basicAuth = null;
  }
  const method = r.method ?? (r.head ? "HEAD" : body ? "POST" : "GET");
  if (r.method === "GET" && body) r.warnings.push("A GET request with a body: many servers and libraries ignore or reject it.");
  // A URL never has spaces: a quote in the wrong place took the next words into it.
  if (/\s/.test(url)) r.warnings.unshift(`The URL has spaces in it ("${url}"), which curl refuses: a quote in the wrong place, or a space to write as %20.`);
  return { method, url, headers: r.headers, body, basicAuth: r.basicAuth, insecure: r.insecure, followRedirects: r.followRedirects, timeout: r.timeout, warnings: r.warnings };
}

/** -H "Name: value"; "Name;" sends an empty header; "Name:" removes one (nothing to add). */
function addHeader(r: Draft, raw: string) {
  const colon = raw.indexOf(":");
  if (colon < 0) {
    if (raw.endsWith(";")) r.headers.push({ name: raw.slice(0, -1).trim(), value: "" });
    else r.warnings.push(`Header "${raw}" has no colon and is ignored.`);
    return;
  }
  const name = raw.slice(0, colon).trim();
  const value = raw.slice(colon + 1).trim();
  if (!value) {
    r.headers = r.headers.filter((h) => h.name.toLowerCase() !== name.toLowerCase());
    r.removed.add(name.toLowerCase());
    return;
  }
  // -H replaces a header set by an option or added by curl (e.g. -A then -H User-Agent).
  r.headers = r.headers.filter((h) => !(r.replaceable.has(h) && h.name.toLowerCase() === name.toLowerCase()));
  r.headers.push({ name, value });
}

/** Adds a header unless the command sets it with -H. */
function setDefaultHeader(r: Draft, name: string, value: string, implied = false) {
  if (r.removed.has(name.toLowerCase()) || r.headers.some((h) => h.name.toLowerCase() === name.toLowerCase())) return;
  const header: Header = implied ? { name, value, implied } : { name, value };
  r.replaceable.add(header);
  r.headers.push(header);
}

/** --data-urlencode: content | =content | name=content | @file | name@file. */
function urlencodeData(r: Draft, v: string): string {
  const eq = v.indexOf("=");
  const at = v.indexOf("@");
  if (at >= 0 && (eq < 0 || at < eq)) {
    fileData(r, "--data-urlencode", v);
    return v;
  }
  if (eq < 0) return encodeURIComponent(v);
  const name = v.slice(0, eq);
  return (name ? `${name}=` : "") + encodeURIComponent(v.slice(eq + 1));
}

/** -F name=value | name=@file | name=<file, with optional ;type=… ; --form-string takes the value literally. */
function formPart(r: Draft, v: string, literal: boolean): FormPart {
  const eq = v.indexOf("=");
  if (eq < 0) {
    r.warnings.push(`Form field "${v}" has no =; it is sent empty.`);
    return { name: v, value: "" };
  }
  const name = v.slice(0, eq);
  let value = v.slice(eq + 1);
  if (literal) return { name, value };
  let type: string | undefined;
  const typed = /;type=([^;]+)$/.exec(value);
  if (typed) {
    type = typed[1];
    value = value.slice(0, typed.index);
  }
  if (value.startsWith("@")) return { name, value: value.slice(1), file: true, ...(type && { type }) };
  if (value.startsWith("<")) {
    r.warnings.push(`Form field ${name} reads its value from ${value.slice(1)}; it is shown as the file name only.`);
    return { name, value: value.slice(1), ...(type && { type }) };
  }
  return { name, value, ...(type && { type }) };
}
