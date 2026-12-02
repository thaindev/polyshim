// Reads an Invoke-WebRequest call as a browser's DevTools copies it ("Copy as
// PowerShell" in Chrome, Edge and Firefox) into a request. Not PowerShell in
// general: the shape browsers write, with its session lines for the user
// agent and cookies.

import type { CurlRequest, Header, ParseResult } from "./parse";

/** Text that is a PowerShell request: what this reader takes. */
export const POWERSHELL = /\b(Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b|^\s*\$\w+\s*=\s*New-Object\s+Microsoft\.PowerShell\.Commands\.WebRequestSession/im;

/** A PowerShell string: '…' ('' for a quote) or "…" (` escapes, "" for a quote). */
const STRING = String.raw`'(?:[^']|'')*'|"(?:[^"\x60]|\x60[\s\S]|"")*"`;

/** Chrome lists these HTTP/2 pseudo-headers by name in its PowerShell copies; they aren't headers. */
const PSEUDO = new Set(["authority", "method", "path", "scheme"]);

export function parsePowerShell(text: string): ParseResult {
  const warnings: string[] = [];
  const headers: Header[] = [];
  const has = (name: string) => headers.some((h) => h.name.toLowerCase() === name.toLowerCase());

  // Session lines: $session.UserAgent = "…", $session.Cookies.Add((New-Object System.Net.Cookie("name", "value", …)))
  const agent = new RegExp(String.raw`\$\w+\.UserAgent\s*=\s*(${STRING})`, "i").exec(text);
  const cookies = [...text.matchAll(new RegExp(String.raw`System\.Net\.Cookie\(\s*(${STRING})\s*,\s*(${STRING})`, "gi"))].map((m) => `${unquote(m[1])}=${unquote(m[2])}`);

  const start = /\b(Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b/i.exec(text);
  if (!start) return { ok: false, error: "No Invoke-WebRequest in the PowerShell: paste the whole copy, including that line." };
  let words: Word[];
  try {
    words = tokenize(text.slice(start.index + start[0].length));
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }

  let url: string | null = null;
  let method: string | null = null;
  let contentType: string | null = null;
  let body: string | null = null;
  let userAgent = agent ? unquote(agent[1]) : null;
  let followRedirects = true;
  let insecure = false;
  let timeout: number | null = null;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.kind !== "param") {
      // A positional URL: Invoke-WebRequest "https://…"
      if (url === null && w.kind === "string") url = w.value;
      continue;
    }
    const next = () => words[++i];
    switch (w.value.toLowerCase()) {
      case "-uri":
        url = valueOf(next());
        break;
      case "-method":
        method = valueOf(next()).toUpperCase();
        break;
      case "-contenttype":
        contentType = valueOf(next());
        break;
      case "-useragent":
        userAgent = valueOf(next());
        break;
      case "-headers": {
        const table = next();
        if (table?.kind === "table") {
          for (const [name, value] of table.entries) if (!PSEUDO.has(name.toLowerCase())) headers.push({ name, value });
        } else if (table) warnings.push("-Headers isn't written as @{ … }, so it can't be read; it is left out.");
        break;
      }
      case "-body": {
        const value = next();
        if (value?.kind === "table") {
          // A table is sent as a form, like curl -d.
          body = value.entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
          contentType ??= "application/x-www-form-urlencoded";
        } else if (value?.kind === "string" || value?.kind === "word") body = value.value;
        else if (value?.kind === "expression") {
          // ([System.Text.Encoding]::UTF8.GetBytes("…")): Chrome's form for bodies with special characters.
          const inner = new RegExp(String.raw`GetBytes\(\s*(${STRING})\s*\)`, "i").exec(value.value);
          if (inner) body = unquote(inner[1]);
          else warnings.push("The body is an expression that can't be read; it is left out.");
        }
        break;
      }
      case "-maximumredirection":
        followRedirects = valueOf(next()) !== "0";
        break;
      case "-skipcertificatecheck":
        insecure = true;
        break;
      case "-timeoutsec": {
        const seconds = Number(valueOf(next()));
        if (seconds > 0) timeout = seconds;
        break;
      }
      case "-infile":
        warnings.push(`-InFile ${valueOf(next())} uploads a file; it is not included.`);
        break;
      case "-form":
        next();
        warnings.push("-Form (multipart) can't be read; it is left out. Copy as cURL keeps it.");
        break;
      case "-credential":
      case "-proxy":
      case "-certificate":
        warnings.push(`${w.value} ${valueOf(next())} is not carried over.`);
        break;
      case "-websession":
      case "-outfile":
      case "-sessionvariable":
        next();
        break;
      default:
        // Switches with no value (-UseBasicParsing, -SkipHttpErrorCheck …) and unknown ones.
        if (words[i + 1] && words[i + 1].kind !== "param" && !/^-(usebasicparsing|usedefaultcredentials|disablekeepalive|skiphttperrorcheck|passthru)$/i.test(w.value)) {
          warnings.push(`${w.value} is not read; it is ignored.`);
          i++;
        }
    }
  }

  if (url === null) return { ok: false, error: "No -Uri in the PowerShell command." };
  if (userAgent !== null && !has("user-agent")) headers.push({ name: "User-Agent", value: userAgent });
  if (cookies.length && !has("cookie")) headers.push({ name: "Cookie", value: cookies.join("; ") });
  // PowerShell sends a body without -ContentType as a form, as curl -d does.
  if (body !== null && !has("content-type")) headers.push({ name: "Content-Type", value: contentType ?? "application/x-www-form-urlencoded", ...(contentType ? {} : { implied: true }) });

  const request: CurlRequest = {
    method: method ?? "GET",
    url,
    headers,
    body: body === null ? null : { kind: "raw", text: body },
    basicAuth: null,
    insecure,
    followRedirects,
    timeout,
    warnings,
  };
  return { ok: true, request };
}

type Word =
  | { kind: "param" | "word" | "string"; value: string }
  | { kind: "table"; entries: [string, string][] }
  | { kind: "expression"; value: string };

const valueOf = (w: Word | undefined): string => (w && "value" in w ? w.value : "");

/** The string's value: '…' has only '' escapes; "…" has ` escapes and "". */
function unquote(literal: string): string {
  const inner = literal.slice(1, -1);
  if (literal[0] === "'") return inner.replace(/''/g, "'");
  const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", "0": "\0", a: "\x07", b: "\b", e: "\x1b", f: "\f", v: "\v" };
  return inner.replace(/""/g, '"').replace(/\x60(u\{([0-9a-fA-F]+)\}|[\s\S])/g, (_, c: string, hex?: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : (escapes[c] ?? c)));
}

/** The arguments after Invoke-WebRequest: -Params, strings, @{ tables }, ( expressions ), bare words. */
function tokenize(text: string): Word[] {
  const words: Word[] = [];
  let i = 0;
  const string = new RegExp(`^(?:${STRING})`);
  while (i < text.length) {
    const c = text[i];
    // A line ending in ` continues; any other new line ends the command.
    const continuation = /^\x60[ \t]*\r?\n/.exec(text.slice(i));
    if (continuation) {
      i += continuation[0].length;
    } else if (/\s/.test(c)) {
      if (c === "\n" && words.length) break;
      i++;
    } else if (c === ";" || c === "|") {
      break;
    } else if (c === "'" || c === '"') {
      const m = string.exec(text.slice(i));
      if (!m) throw new SyntaxError(c === "'" ? "A single quote (') is never closed." : 'A double quote (") is never closed.');
      words.push({ kind: "string", value: unquote(m[0]) });
      i += m[0].length;
    } else if (/^\[ordered\]\s*@\{/i.test(text.slice(i))) {
      // [ordered]@{ … }: the same table, kept in order.
      i = text.indexOf("@{", i);
    } else if (text.startsWith("@{", i)) {
      const end = closing(text, i + 1, "{", "}");
      words.push({ kind: "table", entries: tableEntries(text.slice(i + 2, end)) });
      i = end + 1;
    } else if (c === "(") {
      const end = closing(text, i, "(", ")");
      words.push({ kind: "expression", value: text.slice(i, end + 1) });
      i = end + 1;
    } else {
      const m = /^[^\s;|'"(]+/.exec(text.slice(i))!;
      words.push({ kind: /^-[A-Za-z]/.test(m[0]) ? "param" : "word", value: m[0] });
      i += m[0].length;
    }
  }
  return words;
}

/** Index of the bracket closing the one at `from`, skipping strings. */
function closing(text: string, from: number, open: string, close: string): number {
  let depth = 0;
  const string = new RegExp(`^(?:${STRING})`);
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"') {
      const m = string.exec(text.slice(i));
      if (!m) throw new SyntaxError(c === "'" ? "A single quote (') is never closed." : 'A double quote (") is never closed.');
      i += m[0].length - 1;
    } else if (c === open) depth++;
    else if (c === close && --depth === 0) return i;
  }
  throw new SyntaxError(`A ${open} is never closed with ${close}.`);
}

/** "name"="value" or name = 'value' entries, one a line or separated by ;. */
function tableEntries(body: string): [string, string][] {
  const entry = new RegExp(String.raw`(${STRING}|[\w-]+)\s*=\s*(${STRING}|[^\s;]+)`, "g");
  return [...body.matchAll(entry)].map((m) => [/^['"]/.test(m[1]) ? unquote(m[1]) : m[1], /^['"]/.test(m[2]) ? unquote(m[2]) : m[2]]);
}
