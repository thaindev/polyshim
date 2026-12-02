// Line diff with word-level highlights inside changed lines, on top of jsdiff.

import { diffArrays, diffWordsWithSpace } from "diff";

export interface DiffOptions {
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
}

/** A piece of a changed line; `changed` pieces get a stronger highlight. */
export interface Part {
  text: string;
  changed: boolean;
}

export type Row =
  /** `oldText` only when it differs (ignored whitespace or case), so each side shows its own text. */
  | { kind: "same"; oldNo: number; newNo: number; text: string; oldText?: string }
  | { kind: "removed"; oldNo: number; text: string; parts?: Part[] }
  | { kind: "added"; newNo: number; text: string; parts?: Part[] }
  /** Unchanged lines folded away; `start` is the index of the first hidden row. */
  | { kind: "skip"; count: number; start: number };

export interface DiffResult {
  rows: Row[];
  added: number;
  removed: number;
  /** The diff gave up (huge, very different inputs); rows are empty. */
  tooBig: boolean;
  /**
   * Differences the line rows cannot show: line endings (CRLF / LF / CR) and a
   * final newline on one side only. Empty when ignoring whitespace.
   */
  notes: string[];
}

/** Gives up on the line diff after this long (it runs in a worker, so the app stays responsive). */
const TIMEOUT_MS = 5000;
/** Word highlights are skipped for lines longer than this (minified files). */
const MAX_WORD_DIFF_LINE = 2000;

export function diffText(a: string, b: string, o: DiffOptions): DiffResult {
  // Like `git diff -w`: ignoring whitespace means any amount, anywhere in the line.
  const normalize = (line: string) => {
    const s = o.ignoreWhitespace ? line.replace(/\s+/g, "") : line;
    return o.ignoreCase ? s.toLowerCase() : s;
  };
  const [oldAll, newAll] = [lines(a), lines(b)];
  // Normalized once per line, not on every comparison (the diff compares lines many times).
  const loose = o.ignoreWhitespace || o.ignoreCase;
  const changes = diffArrays(loose ? oldAll.map(normalize) : oldAll, loose ? newAll.map(normalize) : newAll, { timeout: TIMEOUT_MS });
  const notes = o.ignoreWhitespace ? [] : endingNotes(a, b);
  if (!changes) return { rows: [], added: 0, removed: 0, tooBig: true, notes };

  const rows: Row[] = [];
  let oldNo = 1;
  let newNo = 1;
  let added = 0;
  let removed = 0;
  // Changes hold normalized lines when loose; take the original text by position.
  const oldOf = (count: number) => oldAll.slice(oldNo - 1, oldNo - 1 + count);
  const newOf = (count: number) => newAll.slice(newNo - 1, newNo - 1 + count);
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    if (c.removed && changes[i + 1]?.added) {
      // A replaced block: pair lines up so each pair gets word highlights.
      const oldLines = oldOf(c.count);
      const newLines = newOf(changes[i + 1].count);
      const pairs = Math.min(oldLines.length, newLines.length);
      const words = oldLines.map((line, j) => (j < pairs ? wordParts(line, newLines[j], o) : undefined));
      oldLines.forEach((text, j) => rows.push({ kind: "removed", oldNo: oldNo++, text, parts: words[j]?.[0] }));
      newLines.forEach((text, j) => rows.push({ kind: "added", newNo: newNo++, text, parts: words[j]?.[1] }));
      removed += oldLines.length;
      added += newLines.length;
      i++;
    } else if (c.removed) {
      for (const text of oldOf(c.count)) rows.push({ kind: "removed", oldNo: oldNo++, text });
      removed += c.count;
    } else if (c.added) {
      for (const text of newOf(c.count)) rows.push({ kind: "added", newNo: newNo++, text });
      added += c.count;
    } else {
      const oldLines = oldOf(c.count);
      newOf(c.count).forEach((text, j) => {
        const oldText = oldLines[j];
        rows.push({ kind: "same", oldNo: oldNo++, newNo: newNo++, text, ...(oldText !== text && { oldText }) });
      });
    }
  }
  return { rows, added, removed, tooBig: false, notes };
}

/** Lines without terminators (CRLF, LF or a lone CR); a final line break does not add an empty line. */
function lines(value: string): string[] {
  if (value === "") return [];
  return value.replace(/(\r\n|\r|\n)$/, "").split(/\r\n|\r|\n/);
}

/** "CRLF", "LF", "CR", "mixed", or null without line breaks. */
function lineEnding(text: string): string | null {
  const kinds = new Set((text.match(/\r\n|\r|\n/g) ?? []).map((e) => (e === "\r\n" ? "CRLF" : e === "\r" ? "CR" : "LF")));
  return kinds.size === 0 ? null : kinds.size > 1 ? "mixed" : [...kinds][0];
}

function endingNotes(a: string, b: string): string[] {
  if (!a || !b) return [];
  const notes: string[] = [];
  const [ea, eb] = [lineEnding(a), lineEnding(b)];
  if (ea && eb && ea !== eb) notes.push(`Line endings differ: original ${ea}, changed ${eb}.`);
  const [fa, fb] = [/[\r\n]$/.test(a), /[\r\n]$/.test(b)];
  if (fa !== fb) notes.push(`Only the ${fa ? "original" : "changed"} text ends with a newline.`);
  return notes;
}

/** Old and new parts of a line pair, or undefined when not worth highlighting. */
function wordParts(oldLine: string, newLine: string, o: DiffOptions): [Part[], Part[]] | undefined {
  if (oldLine.length > MAX_WORD_DIFF_LINE || newLine.length > MAX_WORD_DIFF_LINE) return undefined;
  const changes = diffWordsWithSpace(oldLine, newLine, { ignoreCase: o.ignoreCase });
  const oldParts: Part[] = [];
  const newParts: Part[] = [];
  for (const c of changes) {
    if (!c.added) oldParts.push({ text: c.value, changed: !!c.removed });
    if (!c.removed) newParts.push({ text: c.value, changed: !!c.added });
  }
  return [oldParts, newParts];
}

/** Folds runs of unchanged lines, keeping `context` lines around each change. */
export function collapse(rows: readonly Row[], context = 3): Row[] {
  const out: Row[] = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].kind !== "same") {
      out.push(rows[i++]);
      continue;
    }
    let end = i;
    while (end < rows.length && rows[end].kind === "same") end++;
    const keepBefore = i === 0 ? 0 : context;
    const keepAfter = end === rows.length ? 0 : context;
    if (end - i > keepBefore + keepAfter + 1) {
      out.push(...rows.slice(i, i + keepBefore));
      out.push({ kind: "skip", count: end - i - keepBefore - keepAfter, start: i + keepBefore });
      out.push(...rows.slice(end - keepAfter, end));
    } else out.push(...rows.slice(i, end));
    i = end;
  }
  return out;
}

export interface SplitRow {
  left?: Row;
  right?: Row;
}

/** Side-by-side layout: removed lines on the left facing the lines that replaced them. */
export function toSplit(rows: readonly Row[]): SplitRow[] {
  const out: SplitRow[] = [];
  let i = 0;
  while (i < rows.length) {
    const r = rows[i];
    if (r.kind === "same" || r.kind === "skip") {
      out.push({ left: r, right: r });
      i++;
      continue;
    }
    const removed: Row[] = [];
    const added: Row[] = [];
    while (rows[i]?.kind === "removed") removed.push(rows[i++]);
    while (rows[i]?.kind === "added") added.push(rows[i++]);
    for (let j = 0; j < Math.max(removed.length, added.length); j++) out.push({ left: removed[j], right: added[j] });
  }
  return out;
}
