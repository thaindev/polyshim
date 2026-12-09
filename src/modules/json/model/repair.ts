// Turning almost-JSON into JSON: what is copied from code, logs and config
// (comments, trailing commas, 'single quotes', unquoted keys, Python's
// True/None …). Text-level, token by token, so strings and numbers are copied
// exactly: the formatter then keeps every digit as usual.

import { type Invisible, invisible } from "./invisible";

export interface Repair {
  text: string;
  /** What was changed, for the user to see. */
  fixes: string[];
}

type Count = "comments" | "trailingCommas" | "singleQuotes" | "keys" | "literals" | "missingCommas" | "lineBreaks" | "assignment";

const LITERALS: Record<string, string> = { True: "true", False: "false", None: "null", undefined: "null", NaN: "null", Infinity: "null" };

/** The repaired text and what was fixed; null when there is nothing this can fix. */
export function repairJson(input: string): Repair | null {
  const counts: Record<Count, number> = { comments: 0, trailingCommas: 0, singleQuotes: 0, keys: 0, literals: 0, missingCommas: 0, lineBreaks: 0, assignment: 0 };
  /** Invisible characters between values (U+2028 …), by code. */
  const invisibles = new Map<string, Invisible & { count: number }>();
  let src = input.replace(/^﻿/, "");

  // Comments before the value go first, so what follows them can be looked at.
  const leading = /^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*))+\s*/.exec(src);
  if (leading) {
    counts.comments += leading[0].match(/\/\/|\/\*|#/g)?.length ?? 0;
    src = src.slice(leading[0].length);
  }
  // Copied from JS: `const data = { … };`, `export default [ … ]`.
  const assignment = /^\s*(?:export\s+(?:default\s+)?)?(?:(?:const|let|var)\s+[\w$]+\s*=\s*)?(?=[[{])/.exec(src);
  if (assignment && assignment[0].trim()) {
    src = src.slice(assignment[0].length).replace(/;\s*$/, "");
    counts.assignment++;
  }

  let out = "";
  const stack: ("{" | "[")[] = [];
  /** After a value (or a key) ended: a new value here lacks a comma. */
  let ended = false;
  let expectKey = false;
  let topValues = 0;
  let i = 0;

  const startValue = () => {
    if (ended) {
      if (stack.length === 0) topValues++;
      out += ",";
      counts.missingCommas++;
    }
    if (stack.length === 0 && topValues === 0) topValues = 1;
  };

  while (i < src.length) {
    const c = src[i];
    const rest = src.slice(i);
    const odd = invisible(c);
    if (odd) {
      // Outside strings only: inside one, JSON takes them as they are.
      out += odd.replacement;
      const seen = invisibles.get(odd.code);
      if (seen) seen.count++;
      else invisibles.set(odd.code, { ...odd, count: 1 });
      i++;
    } else if (/\s/.test(c)) {
      out += c;
      i++;
    } else if (rest.startsWith("//") || c === "#") {
      const end = src.indexOf("\n", i);
      i = end < 0 ? src.length : end;
      counts.comments++;
    } else if (rest.startsWith("/*")) {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? src.length : end + 2;
      counts.comments++;
    } else if (c === '"' || c === "'" || c === "`") {
      startValue();
      const [literal, length, breaks] = readString(src, i);
      if (c !== '"') counts.singleQuotes++;
      counts.lineBreaks += breaks;
      out += literal;
      i += length;
      // A string is a key when one is expected and a colon follows.
      ended = true;
    } else if (c === "{" || c === "[") {
      startValue();
      stack.push(c);
      out += c;
      ended = false;
      expectKey = c === "{";
      i++;
    } else if (c === "}" || c === "]") {
      stack.pop();
      out += c;
      ended = true;
      i++;
    } else if (c === ",") {
      // Before a closing bracket (or another comma), it is one too many.
      const next = /^,\s*(?:(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)\s*)*([\]},]|$)/.exec(rest);
      if (next) counts.trailingCommas++;
      else out += c;
      ended = false;
      expectKey = stack.at(-1) === "{";
      i++;
    } else if (c === ":") {
      out += c;
      ended = false;
      expectKey = false;
      i++;
    } else {
      const word = /^[A-Za-z_$][\w$]*/.exec(rest)?.[0];
      const number = /^[+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)/.exec(rest)?.[0];
      if (word) {
        const isKey = expectKey && /^\s*:/.test(src.slice(i + word.length));
        const known = isKey || word in LITERALS || ["true", "false", "null"].includes(word);
        // A word this can't read (`const`, a bare value) is left for the parser to point at, not built on.
        if (known) startValue();
        if (isKey) {
          out += JSON.stringify(word);
          counts.keys++;
        } else if (word in LITERALS) {
          out += LITERALS[word];
          counts.literals++;
        } else out += word;
        i += word.length;
        ended = known;
      } else if (number) {
        startValue();
        out += number.replace(/^\+/, "");
        i += number.length;
        ended = true;
      } else {
        out += c;
        i++;
      }
    }
  }

  const fixes: string[] = [];
  const n = (k: Count, one: string, many: string) => counts[k] && fixes.push(counts[k] === 1 ? one : many.replace("#", String(counts[k])));
  // Several values one after another (NDJSON, one per line): an array of them.
  if (topValues > 1) {
    out = `[${out.trim()}]`;
    counts.missingCommas -= topValues - 1;
    fixes.push(`Put ${topValues} JSON values (one per line) in an array`);
  }
  n("assignment", "Removed the JavaScript around the value (const … = …;)", "");
  n("comments", "Removed a comment", "Removed # comments");
  n("trailingCommas", "Removed a trailing comma", "Removed # trailing commas");
  n("singleQuotes", "Changed a 'single-quoted' string to double quotes", "Changed # 'single-quoted' strings to double quotes");
  n("keys", "Put quotes around a key", "Put quotes around # keys");
  n("literals", "Changed True / False / None / undefined to JSON", "Changed # True / False / None / undefined to JSON");
  n("missingCommas", "Added a missing comma", "Added # missing commas");
  for (const { code, name, replacement, count } of invisibles.values()) {
    const what = count === 1 ? `a ${code} ${name}` : `${count} ${code} ${name}s`;
    const to = { "\n": count === 1 ? "a line break" : "line breaks", " ": count === 1 ? "a space" : "spaces", "": "" }[replacement];
    fixes.push(to ? `Changed ${what} to ${to}` : `Removed ${what}`);
  }
  n("lineBreaks", "Escaped a line break inside a string", "Escaped # line breaks inside strings");
  return fixes.length ? { text: out, fixes } : null;
}

/** A string literal at `start` as a JSON string: its text, the length read, and raw line breaks escaped. */
function readString(src: string, start: number): [string, number, number] {
  const quote = src[start];
  let out = '"';
  let breaks = 0;
  let i = start + 1;
  while (i < src.length && src[i] !== quote) {
    const c = src[i];
    if (c === "\\") {
      const next = src[i + 1] ?? "";
      // \' is only an escape in '…'; in JSON it is just '.
      out += next === quote && quote !== '"' ? next : `\\${next}`;
      i += 2;
      continue;
    }
    if (c === '"') out += '\\"';
    else if (c === "\n") {
      out += "\\n";
      breaks++;
    } else if (c === "\r") out += "\\r";
    else if (c === "\t") out += "\\t";
    else out += c;
    i++;
  }
  return [`${out}"`, i + 1 - start, breaks];
}

/**
 * JSON written inside a string ("{\"a\":1}" from a log), or escaped JSON
 * copied without its quotes ({\"a\":1}): the JSON text; null otherwise.
 */
export function unwrapStringified(input: string): string | null {
  const t = input.trim();
  let inner: unknown = null;
  try {
    if (/^"[\s\S]*"$/.test(t)) inner = JSON.parse(t);
    else if (/^[[{][\s[{]*\\"/.test(t)) inner = JSON.parse(`"${t}"`);
  } catch {
    return null;
  }
  return typeof inner === "string" && /^\s*[[{]/.test(inner) ? inner : null;
}
