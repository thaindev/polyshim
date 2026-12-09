import type { Option } from "../../../shared/ui";
import type { JsonIndent, JsonMode, JsonRequest } from "../../../shared/lib/json";
import { INVISIBLE } from "./invisible";

export interface JsonForm {
  mode: JsonMode;
  indent: JsonIndent;
  sortKeys: boolean;
  /** Show \uXXXX escapes in strings as the characters. */
  unescape: boolean;
  /** A path to show only part of the document; empty for all of it. */
  query: string;
  input: string;
}

/** 2-space beautify: the default of JSON.stringify(v, null, 2), Prettier and most APIs. */
export const DEFAULT_FORM: JsonForm = { mode: "beautify", indent: "two", sortKeys: false, unescape: false, query: "", input: "" };

export const MODES: readonly Option<JsonMode>[] = [
  { value: "beautify", label: "Beautify" },
  { value: "minify", label: "Minify" },
  { value: "escape", label: "Escape" },
];

/** Result display; view state, not part of the form, so switching never re-formats. */
export type ResultView = "text" | "tree";

export const VIEWS: readonly Option<ResultView>[] = [
  { value: "text", label: "Text" },
  { value: "tree", label: "Tree" },
];

export const INDENTS: readonly Option<JsonIndent>[] = [
  { value: "two", label: "2 spaces" },
  { value: "four", label: "4 spaces" },
  { value: "tab", label: "Tab" },
];

/**
 * Above this many characters (~1 MB) formatting runs on demand (button / ⌘↵)
 * instead of after every pause in typing.
 */
export const LARGE_INPUT_CHARS = 1_000_000;

export function isLargeInput(input: string): boolean {
  return input.length > LARGE_INPUT_CHARS;
}

/** Whether two requests would produce the same output. */
export function sameRequest(a: JsonRequest | null, b: JsonRequest | null): boolean {
  if (!a || !b) return a === b;
  return a.mode === b.mode && a.indent === b.indent && a.sortKeys === b.sortKeys && a.unescape === b.unescape && a.query === b.query && a.input === b.input;
}

/** Null when there is nothing to format. */
export function buildRequest(f: JsonForm): JsonRequest | null {
  return f.input.trim() ? { mode: f.mode, indent: f.indent, sortKeys: f.sortKeys, unescape: f.unescape, query: f.query.trim(), input: f.input } : null;
}

/** Human-readable UTF-8 size, e.g. "12.4 KB". */
export function formatSize(text: string): string {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * The line with a parse error, cut around the column on long lines, and where its caret goes
 * (0-based); `char` is the character at the column. Invisible characters show as •, as in the editor.
 */
export function errorContext(input: string, line: number, column: number): { text: string; caret: number; char: string | undefined } | null {
  if (line < 1) return null;
  let start = 0;
  for (let n = 1; n < line; n++) {
    const next = input.indexOf("\n", start);
    if (next < 0) return null;
    start = next + 1;
  }
  const end = input.indexOf("\n", start);
  const raw = input.slice(start, end < 0 ? undefined : end).replace(/\r$/, "");
  const at = Math.min(Math.max(column - 1, 0), raw.length);
  const full = raw.replace(/\t/g, " ").replace(new RegExp(INVISIBLE, "g"), "•");
  // Minified JSON is one long line: show 40 characters either side.
  const from = Math.max(0, at - 40);
  const to = Math.min(full.length, at + 40);
  const text = (from > 0 ? "…" : "") + full.slice(from, to) + (to < full.length ? "…" : "");
  return { text, caret: at - from + (from > 0 ? 1 : 0), char: raw[at] };
}
