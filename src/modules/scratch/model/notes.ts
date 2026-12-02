// Scratch notes: text kept for a while, then dropped unless pinned.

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
}

/** Unpinned notes are deleted this long after their last edit. */
export const KEEP_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;
const VERSION = 1;

export function newNote(text: string, now = Date.now()): Note {
  return { id: crypto.randomUUID(), text, created: now, updated: now, pinned: false };
}

/** Adds `text` as a new note; text already kept is moved to the top instead of kept twice. */
export function keep(notes: Note[], text: string, now = Date.now()): { notes: Note[]; id: string } {
  const same = notes.find((n) => n.text === text);
  if (same) return { notes: notes.map((n) => (n === same ? { ...n, updated: now } : n)), id: same.id };
  const note = newNote(text, now);
  return { notes: [...notes, note], id: note.id };
}

/** The name given to the note, or else its first line (empty when that line is). */
export function titleOf(note: Pick<Note, "text" | "title">): string {
  return note.title ?? note.text.split("\n", 1)[0].trim();
}

/** Longest preview kept: the list cuts it to its width anyway. */
const PREVIEW_MAX = 120;

/** The line shown under the title in the list: the first non-blank line the title doesn't already show. */
export function previewOf(note: Pick<Note, "text" | "title">): string {
  const { text } = note;
  // Read line by line, not split: a note can be megabytes.
  let start = note.title === undefined ? text.indexOf("\n") + 1 : 0;
  if (note.title === undefined && start === 0) return "";
  while (start < text.length) {
    const end = text.indexOf("\n", start);
    // Leading spaces count towards the cut: an indented line still shows.
    const line = text.slice(start, Math.min(end < 0 ? text.length : end, start + 4 * PREVIEW_MAX)).trim();
    if (line) return line.slice(0, PREVIEW_MAX);
    if (end < 0) break;
    start = end + 1;
  }
  return "";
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

/** Days left before an unpinned note is deleted: 1 to `KEEP_DAYS` (the clock shown may lag a just-edited note). */
export function daysLeft(note: Note, now = Date.now()): number {
  return Math.min(KEEP_DAYS, Math.max(1, Math.ceil((note.updated + KEEP_DAYS * DAY - now) / DAY)));
}

/** Drops unpinned notes not edited for `KEEP_DAYS`. */
export function dropExpired(notes: Note[], now = Date.now()): { notes: Note[]; dropped: number } {
  const kept = notes.filter((n) => n.pinned || now - n.updated < KEEP_DAYS * DAY);
  return { notes: kept, dropped: notes.length - kept.length };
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
    ).map(({ title, ...n }) => ({
      ...n,
      created: typeof n.created === "number" ? n.created : n.updated,
      pinned: n.pinned === true,
      ...(typeof title === "string" && { title }),
    }));
  } catch {
    return null;
  }
}

export type Target = "json" | "url" | "curl";

/** How the note's text is colored in the editor. */
export type NoteLanguage = "json" | "shell" | "javascript" | "powershell" | "text";

export function languageOf(text: string): NoteLanguage {
  const t = text.trim();
  if (JSON_LIKE.test(t)) return "json";
  if (/^curl\s/.test(t)) return "shell";
  if (FETCH_START.test(t)) return "javascript";
  if (POWERSHELL.test(t)) return "powershell";
  return "text";
}

const JSON_LIKE = /^[[{][\s\S]*[\]}]$/;

export const TARGET_LABEL: Record<Target, string> = { json: "JSON", url: "URL Parser", curl: "cURL" };

/** The tool that reads this text, if one does. */
export function targetOf(text: string): Target | null {
  const t = text.trim();
  if (!t) return null;
  if (JSON_LIKE.test(t)) return "json";
  if (/^<?["']?https?:\/\/\S+$/.test(t)) return "url";
  const command = /^curl\s/.test(t) || FETCH_START.test(t) || POWERSHELL.test(t);
  if (command && parseCommand(t)?.ok) return "curl";
  return null;
}
