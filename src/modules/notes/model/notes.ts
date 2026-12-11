// notes: text kept for a while, then dropped unless pinned.

import { FETCH_START } from "../../curl/model/fetch";
import { parseCommand } from "../../curl/model/input";
import { POWERSHELL } from "../../curl/model/powershell";

export interface Note {
  id: string;
  text: string;
  created: number;
  updated: number;
  pinned: boolean;
  /** Set once the user renames the note; until then the title is the first line. */
  title?: string;
  /** How the note is written and shown (its mode, and a code note's language): picked by the user, guessed once when pasted text starts it. */
  language: NoteLanguage;
  /** Set (true) by the user on a note to move it to the Trash `KEEP_DAYS` after its last edit; notes are kept otherwise. */
  expires?: true;
  /** When it was moved to the Trash (deleted): restorable until `TRASH_DAYS` later, then deleted for good. */
  deleted?: number;
}

/** A note set to expire is moved to the Trash this long after its last edit. */
export const KEEP_DAYS = 7;
/** A note in the Trash is deleted for good this long after it was put there. */
export const TRASH_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;
const VERSION = 1;

export function newNote(text: string, now = Date.now(), language: NoteLanguage = "text"): Note {
  return { id: crypto.randomUUID(), text, created: now, updated: now, pinned: false, language };
}

/** Adds `text` as a new note; text already kept is moved to the top instead of kept twice. */
export function keep(notes: Note[], text: string, now = Date.now()): { notes: Note[]; id: string } {
  const same = notes.find((n) => n.text === text);
  // In the Trash too: taken out of it.
  if (same) return { notes: notes.map((n) => (n === same ? { ...withoutDeleted(n), updated: now } : n)), id: same.id };
  // Pasted or sent from a tool: its mode guessed, once.
  const note = newNote(text, now, languageOf(text));
  return { notes: [...notes, note], id: note.id };
}

/** The name given to the note, or else its first line (empty when that line is). */
export function titleOf(note: Pick<Note, "text" | "title">): string {
  return note.title ?? lineFrom(note.text, 0)?.line ?? "";
}

/** A line that says something has a letter or a digit: {, ], ---, |---|---| and blank lines don't. */
const SAYS = /[\p{L}\p{N}]/u;

/** The first line from `start` that says something, trimmed (and cut), and where the next line starts. Read line by line: a note can be megabytes. */
function lineFrom(text: string, start: number): { line: string; next: number } | null {
  while (start < text.length) {
    const end = text.indexOf("\n", start);
    const stop = end < 0 ? text.length : end;
    // Leading spaces count towards the cut: an indented line still shows.
    const line = text.slice(start, Math.min(stop, start + 4 * PREVIEW_MAX)).trim();
    if (SAYS.test(line)) return { line, next: stop + 1 };
    start = stop + 1;
  }
  return null;
}

/** Markdown's marks at a line's start: a heading's #, a task's - [ ], a list's -, a quote's >. */
const LINE_MARK = /^(?:#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|>\s*)/;
/** Markdown's marks around text: **bold**, __bold__, ~~struck~~, `code`. */
const INLINE_MARK = /(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1|`([^`\n]+)`/g;
/** A link's or an image's text: [text](url), ![alt](src). */
const LINK = /!?\[([^\]\n]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g;
/** What Markdown notes saved before wrote for &, < and >: read as the characters (in one pass, so &amp;lt; is "&lt;"). */
const ENTITY = /&(?:amp|lt|gt);/g;
const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">" };
/** A table's row, | a | b |, and the rule under its header, | --- | :-: |. */
const TABLE_ROW = /^\|.*\|$/;
const TABLE_RULE = /^\|[\s|:-]*-[\s|:-]*\|$/;

/** A Markdown note's line as it reads, without its marks; other notes' lines as written. */
export function readable(line: string, markdown: boolean): string {
  if (!markdown) return line;
  if (TABLE_RULE.test(line)) return "";
  const cells = TABLE_ROW.test(line)
    ? line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim().replaceAll("\\|", "|"))
        .join(" · ")
    : line.replace(LINE_MARK, "");
  return cells
    .replace(LINK, "$1")
    .replace(INLINE_MARK, (_, _mark, inner?: string, code?: string) => inner ?? code ?? "")
    .replace(ENTITY, (entity) => ENTITIES[entity]);
}

/** The title shown for the note: its name as given, or its first line as it reads. */
export function shownTitle(note: Pick<Note, "text" | "title" | "language">): string {
  return note.title ?? readable(titleOf(note), note.language === "markdown");
}

/** The preview shown for the note, as it reads. */
export function shownPreview(note: Pick<Note, "text" | "title" | "language">): string {
  return readable(previewOf(note), note.language === "markdown");
}

/** Longest preview kept: the list cuts it to its width anyway. */
const PREVIEW_MAX = 120;

/** The line shown under the title in the list: the next that says something, after the one the title shows. */
export function previewOf(note: Pick<Note, "text" | "title">): string {
  const start = note.title === undefined ? (lineFrom(note.text, 0)?.next ?? note.text.length) : 0;
  return lineFrom(note.text, start)?.line.slice(0, PREVIEW_MAX) ?? "";
}

/**
 * The line where `query` is first found (any case), cut around the match ("…" where cut);
 * empty when it isn't found, or when the title already shows it.
 */
export function matchLine(note: Pick<Note, "text" | "title">, query: string): string {
  const q = query.trim().toLowerCase();
  if (!q || titleOf(note).toLowerCase().includes(q)) return "";
  const { text } = note;
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return "";
  const lineStart = text.lastIndexOf("\n", i) + 1;
  const next = text.indexOf("\n", i);
  const lineEnd = next < 0 ? text.length : next;
  // Some words before the match, so it reads in context.
  const from = Math.max(lineStart, i - 30);
  const to = Math.min(lineEnd, from + PREVIEW_MAX);
  const line = text.slice(from, to);
  return `${from > lineStart ? "…" : ""}${from > lineStart ? line : line.trimStart()}${to < lineEnd ? "…" : ""}`.trimEnd();
}

/** Lines in the text (an empty text has one). */
export function lineCount(text: string): number {
  let lines = 1;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) lines++;
  return lines;
}

/** Shown as running out from this many days left. */
export const EXPIRING_DAYS = 2;

/** Days left before a note set to expire is deleted: 1 to `KEEP_DAYS` (the clock shown may lag a just-edited note). */
export function daysLeft(note: Note, now = Date.now()): number {
  return Math.min(KEEP_DAYS, Math.max(1, Math.ceil((note.updated + KEEP_DAYS * DAY - now) / DAY)));
}

export const inTrash = (note: Note): boolean => note.deleted !== undefined;

const withoutDeleted = ({ deleted: _, ...note }: Note): Note => note;

/** The note moved to the Trash, otherwise as it was (pinned, title, mode), to be restored so. */
export function moveToTrash(notes: Note[], id: string, now = Date.now()): Note[] {
  return notes.map((n) => (n.id === id ? { ...n, deleted: now } : n));
}

export function restoreFromTrash(notes: Note[], id: string): Note[] {
  return notes.map((n) => (n.id === id ? withoutDeleted(n) : n));
}

/** Days left before a note in the Trash is deleted for good: 1 to `TRASH_DAYS`. */
export function trashDaysLeft(note: Note, now = Date.now()): number {
  return Math.min(TRASH_DAYS, Math.max(1, Math.ceil((note.deleted! + TRASH_DAYS * DAY - now) / DAY)));
}

/**
 * At the start: deletes for good what has been in the Trash `TRASH_DAYS`, then moves the notes set
 * to expire and not edited for `KEEP_DAYS` to the Trash (no longer set to expire: restored, one is
 * an ordinary note).
 */
export function tidyAtStart(notes: Note[], now = Date.now()): { notes: Note[]; expired: number; purged: number } {
  const kept = notes.filter((n) => !inTrash(n) || now - n.deleted! < TRASH_DAYS * DAY);
  let expired = 0;
  const tidied = kept.map((n) => {
    if (!n.expires || inTrash(n) || now - n.updated < KEEP_DAYS * DAY) return n;
    expired++;
    const { expires: _, ...rest } = n;
    return { ...rest, deleted: now };
  });
  return { notes: tidied, expired, purged: notes.length - kept.length };
}

/** Pinned first, then the most recently edited; `editedAt` can hold a note in place while it is being edited. */
export function sorted(notes: Note[], editedAt: (note: Note) => number = (n) => n.updated): Note[] {
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned) || editedAt(b) - editedAt(a));
}

export function search(notes: Note[], query: string): Note[] {
  const q = query.trim().toLowerCase();
  return q ? notes.filter((n) => n.text.toLowerCase().includes(q) || n.title?.toLowerCase().includes(q)) : notes;
}

export function serialize(notes: Note[]): string {
  return JSON.stringify({ version: VERSION, notes });
}

/** The saved file's notes; [] before the first save; null when the file can't be read (it is then left as it is). */
export function deserialize(text: string): Note[] | null {
  if (!text.trim()) return [];
  try {
    const data = JSON.parse(text) as { notes?: unknown };
    if (!Array.isArray(data.notes)) return null;
    return data.notes.filter(
      (n): n is Note => typeof n?.id === "string" && typeof n.text === "string" && typeof n.updated === "number",
    ).map(({ title, language, expires, deleted, ...n }) => ({
      ...n,
      created: typeof n.created === "number" ? n.created : n.updated,
      pinned: n.pinned === true,
      ...(typeof title === "string" && { title }),
      ...(expires === true && { expires }),
      ...(typeof deleted === "number" && { deleted }),
      // Notes saved before modes (or with a language no longer offered): guessed once, then kept.
      language: isNoteLanguage(language) ? language : languageOf(n.text),
    }));
  } catch {
    return null;
  }
}

export type Target = "openapi" | "json" | "url" | "curl";

/**
 * A note is in one of three modes, picked by the user: plain text, Markdown (shown as a
 * document), or code in one of a few languages. Kept few on purpose: one is added for a known
 * need (say what it is for in the changelog), not because the editor could color it.
 */
export type NoteMode = "text" | "markdown" | "code";

/** The code languages: what Polyshim's tools read (the JSON tool, cURL from a shell, fetch or PowerShell). */
export const CODE_LANGUAGES = [
  { value: "javascript", label: "JS / TS" },
  { value: "json", label: "JSON" },
  { value: "shell", label: "Shell" },
  { value: "powershell", label: "PowerShell" },
] as const;

export type CodeLanguageId = (typeof CODE_LANGUAGES)[number]["value"];
export type NoteLanguage = "text" | "markdown" | CodeLanguageId;

export const modeOf = (language: NoteLanguage): NoteMode => (language === "text" || language === "markdown" ? language : "code");

const isCode = (value: unknown): value is CodeLanguageId => CODE_LANGUAGES.some((l) => l.value === value);

function isNoteLanguage(value: unknown): value is NoteLanguage {
  return value === "text" || value === "markdown" || isCode(value);
}

/** The language a note switched to `mode` gets: a code note keeps the language its text looks like, or JavaScript. */
export function languageForMode(mode: NoteMode, text: string): NoteLanguage {
  if (mode !== "code") return mode;
  const guess = languageOf(text);
  return isCode(guess) ? guess : "javascript";
}

/** The language the text looks like, for text pasted in: what Polyshim's tools read, and Markdown (a written note). */
export function languageOf(text: string): NoteLanguage {
  const t = text.trim();
  if (JSON_LIKE.test(t)) return "json";
  if (/^curl\s/.test(t)) return "shell";
  if (FETCH_START.test(t)) return "javascript";
  if (POWERSHELL.test(t)) return "powershell";
  // Looked for near the start only: a note can be megabytes.
  if (MARKDOWN.test(t.slice(0, 4000))) return "markdown";
  return "text";
}

/** A heading, a task, a code fence, or **bold** text: what the formatting bar writes. */
const MARKDOWN = /^#{1,6} \S|^\s*[-*] \[[ xX]\] |^```|\*\*[^*\n]+\*\*/m;

const JSON_LIKE = /^[[{][\s\S]*[\]}]$/;

export const TARGET_LABEL: Record<Target, string> = { openapi: "OpenAPI", json: "JSON", url: "URL Parser", curl: "cURL" };

/** An OpenAPI or Swagger spec: "openapi: 3…" / "swagger: 2.0" at its top level, in YAML or (near its start) in JSON. */
const OPENAPI_YAML = /(?:^|\n)(?:openapi|swagger)\s*:\s*["']?[23]\./;
const OPENAPI_JSON = /^\{[\s\S]{0,4000}?"(?:openapi|swagger)"\s*:\s*"[23]\./;

/** The tool that reads this text, if one does. */
export function targetOf(text: string): Target | null {
  const t = text.trim();
  if (!t) return null;
  // Before JSON: a spec in JSON is read better as its endpoints.
  if (OPENAPI_YAML.test(t) || OPENAPI_JSON.test(t)) return "openapi";
  if (JSON_LIKE.test(t)) return "json";
  if (/^<?["']?https?:\/\/\S+$/.test(t)) return "url";
  const command = /^curl\s/.test(t) || FETCH_START.test(t) || POWERSHELL.test(t);
  if (command && parseCommand(t)?.ok) return "curl";
  return null;
}

const DAY_MS = 86_400_000;
const SHORT_DATE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
const LONG_DATE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });

/** When a note was last edited, short: "just now", "5m", "2h", "3d", then the date ("Dec 2"; with its year when not this one). Never in the future: `now` may be older than an edit. */
export function editedAgo(updated: number, now: number): string {
  const ago = Math.max(0, now - updated);
  if (ago < 60_000) return "just now";
  if (ago < 3_600_000) return `${Math.floor(ago / 60_000)}m`;
  if (ago < DAY_MS) return `${Math.floor(ago / 3_600_000)}h`;
  if (ago < 7 * DAY_MS) return `${Math.floor(ago / DAY_MS)}d`;
  const date = new Date(updated);
  return (date.getFullYear() === new Date(now).getFullYear() ? SHORT_DATE : LONG_DATE).format(date);
}
