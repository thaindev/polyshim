// Runs a JavaScript regular expression over text: matches with their groups,
// and an optional replace preview. Pure, so it can run in a worker.

/** In the order RegExp.prototype.flags lists them. */
export const FLAGS = [
  { flag: "d", name: "has indices", hint: "Record each group's start and end (.indices); no visible change here" },
  { flag: "g", name: "global", hint: "Find every match, not just the first" },
  { flag: "i", name: "ignore case", hint: "Case-insensitive" },
  { flag: "m", name: "multiline", hint: "^ and $ match at line breaks" },
  { flag: "s", name: "dot all", hint: ". also matches line breaks" },
  { flag: "u", name: "unicode", hint: "Unicode code points and \\p{…} classes" },
  { flag: "v", name: "unicode sets", hint: "Like u, plus class set operations such as [\\p{L}--[a-z]]; replaces u" },
  { flag: "y", name: "sticky", hint: "Match only from where the last match ended" },
] as const;

/** Turns `flag` on or off, keeping the canonical order; u and v exclude each other. */
export function toggleFlag(flags: string, flag: string): string {
  const on = new Set(flags);
  if (on.has(flag)) on.delete(flag);
  else {
    on.add(flag);
    if (flag === "u") on.delete("v");
    if (flag === "v") on.delete("u");
  }
  return FLAGS.map((f) => f.flag).filter((f) => on.has(f)).join("");
}

/**
 * Splits a pasted literal like `/a\/b/gi` into pattern and flags. Null when the
 * text is not one: no closing slash, an unescaped slash in the body (a path such
 * as `/api/v1/`), or unknown, repeated or conflicting flags.
 */
export function parseLiteral(text: string): { pattern: string; flags: string } | null {
  const s = text.trim();
  if (!s.startsWith("/") || s.includes("\n")) return null;
  let inClass = false;
  for (let i = 1; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") i++;
    else if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) {
      const pattern = s.slice(1, i);
      const flags = s.slice(i + 1);
      const known: string[] = FLAGS.map((f) => f.flag);
      const valid =
        pattern !== "" &&
        [...flags].every((f) => known.includes(f)) &&
        new Set(flags).size === flags.length &&
        !(flags.includes("u") && flags.includes("v"));
      return valid ? { pattern, flags: known.filter((f) => flags.includes(f)).join("") } : null;
    }
  }
  return null;
}

/** The regex as JavaScript source, both ways; null for an invalid pattern. */
export function toCode(pattern: string, flags: string): { literal: string; constructor: string } | null {
  let source: string;
  try {
    // .source escapes what a literal needs escaped (slashes, line breaks).
    source = new RegExp(pattern, flags).source;
  } catch {
    return null;
  }
  return {
    literal: `/${source}/${flags}`,
    constructor: `new RegExp(${JSON.stringify(pattern)}${flags ? `, ${JSON.stringify(flags)}` : ""})`,
  };
}

export interface RegexRequest {
  pattern: string;
  flags: string;
  text: string;
  /** Null: no replace preview. */
  replacement: string | null;
}

export interface Group {
  /** "1", "2", … or the group's name. */
  name: string;
  /** The group's number; a named group has one too (its "(" counts like any other). */
  number: number;
  /** Undefined when the group did not take part in the match. */
  value: string | undefined;
  /** Where the group matched, undefined with `value`; a group in a lookaround can lie outside the match. */
  start: number | undefined;
  end: number | undefined;
}

export interface Match {
  index: number;
  end: number;
  text: string;
  groups: Group[];
}

export interface RegexResult {
  matches: Match[];
  /** More matches exist than are listed. */
  truncated: boolean;
  replaced: string | null;
}

export const MAX_MATCHES = 1000;

/** Throws SyntaxError for an invalid pattern or flags. */
export function execute(r: RegexRequest): RegexResult {
  // d gives the groups' positions (m.indices) without changing what matches.
  const re = new RegExp(r.pattern, r.flags.includes("d") ? r.flags : r.flags + "d");
  const names = groupNumbers(r.pattern);
  const toMatch = (m: RegExpExecArray) => matchOf(m, names);
  const matches: Match[] = [];
  let truncated = false;
  if (re.global || re.sticky) {
    for (let m = re.exec(r.text); m; m = re.exec(r.text)) {
      if (matches.length === MAX_MATCHES) {
        truncated = true;
        break;
      }
      matches.push(toMatch(m));
      // An empty match would repeat forever; step past it (by code point with u or v).
      if (m[0] === "") re.lastIndex += (re.unicode || re.flags.includes("v")) && (r.text.codePointAt(m.index) ?? 0) > 0xffff ? 2 : 1;
      if (re.sticky && !re.global) break;
    }
  } else {
    const m = re.exec(r.text);
    if (m) matches.push(toMatch(m));
  }
  const replaced = r.replacement === null ? null : r.text.replace(new RegExp(r.pattern, r.flags), r.replacement);
  return { matches, truncated, replaced };
}

function matchOf(m: RegExpExecArray, names: Map<string, number[]>): Match {
  const groups: Group[] = m.slice(1).map((value, i) => {
    const at = m.indices?.[i + 1];
    return { name: String(i + 1), number: i + 1, value, start: at?.[0], end: at?.[1] };
  });
  for (const [name, value] of Object.entries(m.groups ?? {})) {
    // A name used in several alternatives belongs to the group that took part.
    const numbers = names.get(name) ?? [];
    const number = numbers.find((n) => m[n] !== undefined) ?? numbers[0] ?? 0;
    const numbered = groups[number - 1];
    groups.push({ name, number, value, start: numbered?.start, end: numbered?.end });
  }
  return { index: m.index, end: m.index + m[0].length, text: m[0], groups };
}

/**
 * The first "(", "[" or "{" (of a quantifier) never closed: its 1-based column and
 * the character, for pointing at it in an error. Null when every one is closed.
 */
export function unclosed(pattern: string): { column: number; char: string } | null {
  const open: number[] = [];
  let classAt = -1;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") i++;
    else if (classAt >= 0) {
      if (c === "]") classAt = -1;
    } else if (c === "[") classAt = i;
    else if (c === "(") open.push(i);
    else if (c === ")") open.pop();
    // A quantifier started ("a{2" or "a{2,") but never closed.
    else if (c === "{" && /^\{\d+,?\d*$/.test(pattern.slice(i))) return { column: i + 1, char: "{" };
  }
  const at = classAt >= 0 ? Math.min(classAt, open[0] ?? Infinity) : open[0];
  return at === undefined ? null : { column: at + 1, char: pattern[at] };
}

/**
 * Numbers of the named groups, counting every capturing "(" in order. A name
 * can repeat across alternatives, hence a list. Class contents and escapes are
 * skipped; nested classes (v flag) are only followed one level deep.
 */
export function groupNumbers(pattern: string): Map<string, number[]> {
  const names = new Map<string, number[]>();
  let count = 0;
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") i++;
    else if (inClass) inClass = c !== "]";
    else if (c === "[") inClass = true;
    else if (c === "(" && pattern[i + 1] !== "?") count++;
    else if (c === "(" && pattern[i + 2] === "<" && pattern[i + 3] !== "=" && pattern[i + 3] !== "!") {
      count++;
      const name = pattern.slice(i + 3, pattern.indexOf(">", i + 3));
      names.set(name, [...(names.get(name) ?? []), count]);
    }
  }
  return names;
}

/**
 * A match split where its groups start and end, for coloring groups. Each piece
 * lists the numbered groups over it, outermost first, so the last one is the
 * innermost. Parts of groups outside the match (lookarounds) are cut off.
 */
export function groupParts(text: string, m: Match): { text: string; groups: number[] }[] {
  const inside = m.groups
    .filter((g) => g.name === String(g.number) && g.start !== undefined && g.end !== undefined)
    .map((g) => ({ number: g.number, start: Math.max(g.start!, m.index), end: Math.min(g.end!, m.end) }))
    .filter((g) => g.end > g.start);
  const cuts = [...new Set([m.index, m.end, ...inside.flatMap((g) => [g.start, g.end])])].sort((a, b) => a - b);
  const parts: { text: string; groups: number[] }[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]];
    const over = inside
      .filter((g) => g.start <= from && g.end >= to)
      // Outer groups start earlier or span more; for equal spans the later "(" is inside.
      .sort((a, b) => a.start - b.start || b.end - a.end || a.number - b.number)
      .map((g) => g.number);
    parts.push({ text: text.slice(from, to), groups: over });
  }
  return parts;
}

/** Text split into plain and matched pieces, for highlighting. */
export function segments(text: string, matches: readonly Match[]): { text: string; match?: number }[] {
  const out: { text: string; match?: number }[] = [];
  let pos = 0;
  matches.forEach((m, i) => {
    if (m.index > pos) out.push({ text: text.slice(pos, m.index) });
    out.push({ text: text.slice(m.index, m.end), match: i });
    pos = Math.max(pos, m.end);
  });
  if (pos < text.length) out.push({ text: text.slice(pos) });
  return out;
}

export const PRESETS = [
  { name: "Email", pattern: String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`, flags: "gi" },
  { name: "URL", pattern: String.raw`https?:\/\/[^\s"'<>]+`, flags: "gi" },
  { name: "UUID", pattern: String.raw`\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`, flags: "gi" },
  { name: "IPv4", pattern: String.raw`\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b`, flags: "g" },
  { name: "ISO date", pattern: String.raw`\b(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})(?:T(?<time>\d{2}:\d{2}(?::\d{2})?))?`, flags: "g" },
  { name: "JWT", pattern: String.raw`\beyJ[\w-]*\.[\w-]*\.[\w-]*`, flags: "g" },
  { name: "Hex color", pattern: String.raw`#(?:[0-9a-f]{6}|[0-9a-f]{3})\b`, flags: "gi" },
] as const;
