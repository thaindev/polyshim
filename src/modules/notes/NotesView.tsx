import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  ClipboardPaste,
  Command,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
} from "lucide-react";
import { type KeyboardEvent, lazy, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { useIsActiveTool } from "../../shared/hooks/useIsActiveTool";
import { useNow } from "../../shared/hooks/useNow";
import { onBeforeQuit } from "../../shared/lib/beforeQuit";
import { sendToTool, useReceive } from "../../shared/lib/handoff";
import { toToolError } from "../../shared/lib/toolError";
import { Banner, Button, SearchField, Segmented, ToolHeader } from "../../shared/ui";
import { CopyButton, Pane } from "../../shared/ui/IoPanes";
import { CodeEditor, type CodeEditorHandle } from "../../shared/ui/code/CodeEditor";
import { StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { loadNotesFile, saveNotesFile, setAsideNotesFile } from "./api";
import { CommandPalette } from "./CommandPalette";
import { DEFAULT_TEXT_STYLE, loadTextStyle, saveTextStyle, type TextStyle, typographyFor, withSize } from "./model/textStyle";
import type { MarkdownEditorHandle } from "./MarkdownEditor";
import { QuickOpen } from "./QuickOpen";
import { TextSettings } from "./TextSettings";
import { META } from "./meta";
import type { NoteCommand } from "./model/commands";
import {
  EXPIRING_DAYS,
  KEEP_DAYS,
  CODE_LANGUAGES,
  type Note,
  type NoteLanguage,
  type NoteMode,
  languageForMode,
  modeOf,
  TARGET_LABEL,
  daysLeft,
  deserialize,
  editedAgo,
  inTrash,
  moveToTrash,
  restoreFromTrash,
  tidyAtStart,
  TRASH_DAYS,
  trashDaysLeft,
  keep,
  languageOf,
  lineCount,
  matchLine,
  newNote,
  readable,
  search,
  serialize,
  shownPreview,
  shownTitle,
  sorted,
  targetOf,
  titleOf,
} from "./model/notes";
import styles from "./Notes.module.css";

/** Why ⇧⌘P opened nothing, by the note's mode. */
const COMMANDS_HINT: Record<Exclude<NoteMode, "code">, string> = {
  text: "Commands (⇧⌘P) work on JSON: select the JSON in this note, or switch it to Code.",
  markdown: "Commands (⇧⌘P) work on JSON in a Text or Code note, not in a Markdown one.",
};

/** Whether long lines wrap in the note (for every note). */
const WRAP_KEY = "polyshim:notes:wrap";
/** Whether the list of notes shows beside the note. */
const LIST_KEY = "polyshim:notes:list";
/** Whether Markdown notes show as raw Markdown ("on") rather than as a document; off unless turned on. */
const RAW_KEY = "polyshim:notes:raw";
/** The old switch deleting every unpinned note `KEEP_DAYS` after its last edit ("on"): read once, into each note's own `expires`, then removed. */
const OLD_EXPIRE_KEY = "polyshim:notes:expire";

/** A switch remembered between launches: `fallback` until saved. */
function loadSwitch(key: string, fallback = true): boolean {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? fallback : saved !== "off";
  } catch {
    return fallback;
  }
}

function forgetSwitch(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to forget then.
  }
}

function saveSwitch(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
    // Remembering the choice is a convenience only.
  }
}

// The Markdown editor (TipTap) is loaded when a Markdown note is first opened.
const MarkdownEditor = lazy(() => import("./MarkdownEditor"));

/** A note's modes, in the bar under it. */
const MODES = [
  { value: "text", label: "Text" },
  { value: "markdown", label: "Markdown" },
  { value: "code", label: "Code" },
] as const satisfies readonly { value: NoteMode; label: string }[];

/** A Markdown note as a document (copying gives its text), or as written (copying gives Markdown). */
const MARKDOWN_VIEWS = [
  { value: "preview", label: "Preview" },
  { value: "raw", label: "Raw" },
] as const;

/** Saved this long after the last change, so typing doesn't write on every key. */
const SAVE_DELAY_MS = 300;

type Load = { state: "loading" } | { state: "ready"; notice?: string } | { state: "unreadable"; message: string };
type Save = "saved" | "saving" | { error: string };

export default function NotesView() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [save, setSave] = useState<Save>("saved");
  // What the start did: notes set to expire moved to the Trash, and notes deleted from it for good.
  const [tidied, setTidied] = useState({ expired: 0, purged: 0 });
  // The Trash shown in the list's place; and Empty Trash asked to be confirmed.
  const [trashOpen, setTrashOpen] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // The notes before the last delete, to undo it.
  // The notes before the last delete, to undo it, and the note deleted (opened again by Undo).
  const [undo, setUndo] = useState<{ notes: Note[]; message: string; id?: string } | null>(null);
  // Why a button or key did nothing (the clipboard, ⇧⌘P where it doesn't apply); gone with the next edit.
  const [hint, setHint] = useState<string | null>(null);
  const [wrap, setWrap] = useState(() => loadSwitch(WRAP_KEY));
  const [listShown, setListShown] = useState(() => loadSwitch(LIST_KEY));
  const [quickOpen, setQuickOpen] = useState(false);
  const [raw, setRaw] = useState(() => loadSwitch(RAW_KEY, false));
  const [textStyle, setTextStyle] = useState(loadTextStyle);
  const changeTextStyle = (style: TextStyle) => {
    setTextStyle(style);
    saveTextStyle(style);
  };
  /** The command palette, while open: whether text was selected when it opened. */
  const [palette, setPalette] = useState<{ selected: boolean } | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const editor = useRef<CodeEditorHandle>(null);
  const markdownEditor = useRef<MarkdownEditorHandle>(null);
  const layout = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const now = useNow(60_000);
  const active = useIsActiveTool();

  const selected = notes.find((n) => n.id === selectedId) ?? null;
  // Notes in the Trash are kept with the others (and saved), shown only in the Trash.
  const live = notes.filter((n) => !inTrash(n));
  const trashed = notes.filter(inTrash);
  const selectedInTrash = selected !== null && inTrash(selected);
  // The open note keeps its place in the list while it is edited (it would jump to the top on
  // every key); it moves up once left. Cleared to move it up now (the same text kept again).
  const held = useRef<{ id: string; at: number } | null>(null);
  if (selected && held.current?.id !== selected.id) held.current = { id: selected.id, at: selected.updated };
  const editedAt = (n: Note) => (n.id === held.current?.id ? held.current.at : n.updated);
  // The Trash: the latest deleted first.
  const shown = trashOpen ? search([...trashed].sort((a, b) => b.deleted! - a.deleted!), query) : search(sorted(live, editedAt), query);
  const listed = trashOpen ? trashed : live;
  const target = selected ? targetOf(selected.text) : null;

  // The editor starts afresh for each note opened, so ⌘Z can't undo into another note's text;
  // a note started by typing in the blank editor keeps it (and the cursor).
  const startedInEditor = useRef<string | null>(null);
  const editorKey = useRef({ id: selectedId, n: 0 });
  if (editorKey.current.id !== selectedId) {
    const same = editorKey.current.id === null && selectedId === startedInEditor.current;
    editorKey.current = { id: selectedId, n: editorKey.current.n + (same ? 0 : 1) };
  }
  const language: NoteLanguage = selected?.language ?? "text";
  const mode = modeOf(language);
  // Text pasted into the editor (not typed): an empty plain note it starts gets its mode guessed.
  const pasted = useRef(false);

  /** Puts the cursor in the note, once the editor for it is on screen. */
  const focusEditor = () => requestAnimationFrame(() => layout.current?.querySelector<HTMLElement>('[aria-label="Note text"]')?.focus());

  useEffect(() => {
    // Only the last load counts (effects run twice in development).
    let current = true;
    const fail = (message: string) => {
      takeIncoming([]);
      setLoad({ state: "unreadable", message });
    };
    (async () => {
      const saved = deserialize(await loadNotesFile());
      if (!current) return;
      if (saved) {
        // The old switch on: every unpinned note was to go; each now says so itself.
        const migrated = loadSwitch(OLD_EXPIRE_KEY, false);
        const base = migrated ? saved.map((n) => (n.pinned || n.expires ? n : { ...n, expires: true as const })) : saved;
        forgetSwitch(OLD_EXPIRE_KEY);
        const kept = tidyAtStart(base);
        const received = takeIncoming(kept.notes);
        setTidied({ expired: kept.expired, purged: kept.purged });
        setLoad({ state: "ready" });
        // What the start moved or deleted is saved so; received notes are new to the file.
        if (migrated || kept.expired || kept.purged || received) dirty.current = true;
        return;
      }
      // Kept aside rather than saved over, so a new file can start.
      const movedTo = await setAsideNotesFile().catch(() => null);
      if (!current) return;
      if (movedTo === null) return fail("The saved notes file can't be read.");
      if (takeIncoming([])) dirty.current = true;
      setLoad({ state: "ready", notice: `The saved notes file couldn't be read, so a new one was started. The old one is kept at ${movedTo}.` });
    })().catch((e) => current && fail(toToolError(e).message));
    return () => {
      current = false;
    };
  }, []);

  // Text saved from another tool (Save to Notes). It can arrive before the file is read: kept until then.
  const incoming = useRef<string[]>([]);
  /** Shows `base` plus what arrived while loading, opening the newest; how many arrived. */
  const takeIncoming = (base: Note[]) => {
    let list = base;
    let id = sorted(base.filter((n) => !inTrash(n)))[0]?.id ?? null;
    const texts = incoming.current.splice(0);
    for (const text of texts) ({ notes: list, id } = keep(list, text));
    setNotes(list);
    setSelectedId(id);
    return texts.length;
  };
  /** Adds `text` as a note (or moves the note that has it to the top) and opens it. */
  const keepText = (text: string) => {
    const kept = keep(withoutEmptySelected(), text);
    held.current = null;
    change(kept.notes);
    setSelectedId(kept.id);
    setQuery("");
    // Shown among the notes (taken out of the Trash, if it was there).
    setTrashOpen(false);
  };
  useReceive("notes", (text) => {
    if (load.state === "loading") incoming.current.push(text);
    else keepText(text);
  });
  // Text that came after the file was read but before that showed (`load` still "loading" here):
  // added now, to the notes read.
  useEffect(() => {
    if (load.state === "loading") return;
    const texts = incoming.current.splice(0);
    if (!texts.length) return;
    let list = notes;
    let id = selectedId;
    for (const text of texts) ({ notes: list, id } = keep(list, text));
    change(list);
    setSelectedId(id);
  }, [load.state]);

  // Saved a moment after each change, and before the app quits. An unreadable file is left
  // alone (nothing is saved over it). Writes go one after another, in order.
  const dirty = useRef(false);
  const latest = useRef({ notes, ready: load.state === "ready" });
  latest.current = { notes, ready: load.state === "ready" };
  const writing = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);
  const flush = () => {
    if (!dirty.current || !latest.current.ready) return writing.current;
    dirty.current = false;
    const data = serialize(latest.current.notes);
    pending.current++;
    writing.current = writing.current
      .then(() => saveNotesFile(data))
      .then(
        // "Saved" only once nothing is left to write.
        () => {
          if (--pending.current === 0 && !dirty.current) setSave("saved");
        },
        (e) => {
          pending.current--;
          setSave({ error: toToolError(e).message });
        },
      );
    return writing.current;
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    if (load.state !== "ready" || !dirty.current) return;
    const timer = setTimeout(() => flushRef.current(), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [notes, load.state]);
  useEffect(() => {
    const stop = onBeforeQuit(() => flushRef.current());
    return () => {
      stop();
      void flushRef.current();
    };
  }, []);

  /** Every change goes through here; a change after a delete makes that delete final. */
  const change = (next: Note[] | ((notes: Note[]) => Note[]), keepUndo = false) => {
    dirty.current = true;
    // Unsaved until the write ends: says "Saving…" from the first key, not only once the write starts.
    if (load.state === "ready") setSave("saving");
    setNotes(next);
    if (!keepUndo) setUndo(null);
  };

  /** Leaving a note with nothing in it drops it, so empty notes don't pile up. */
  const withoutEmptySelected = () => notes.filter((n) => n.id !== selectedId || n.text.trim() || n.title?.trim());

  const select = (id: string | null) => {
    setHint(null);
    if (id === selectedId) return;
    setCommandError(null);
    const rest = withoutEmptySelected();
    if (rest.length !== notes.length) change(rest);
    setSelectedId(id);
  };

  const onText = (text: string) => {
    setCommandError(null);
    setHint(null);
    const guess = pasted.current && text.trim() ? languageOf(text) : null;
    pasted.current = false;
    if (selected) {
      // Pasted into an empty plain note (a new one): its mode guessed, as Paste as note does.
      const language = guess && !selected.text.trim() && selected.language === "text" ? guess : selected.language;
      change(notes.map((n) => (n.id === selected.id ? { ...n, text, language, updated: Date.now() } : n)));
    } else if (text) {
      // Typing in the blank editor starts a plain note; pasting there, one in the mode guessed.
      const note = newNote(text, Date.now(), guess ?? "text");
      startedInEditor.current = note.id;
      change([...notes, note]);
      setSelectedId(note.id);
    }
  };

  /** Renaming; a name typed before any text starts the note. */
  const onTitle = (title: string) => {
    if (selected) {
      change(notes.map((n) => (n.id === selected.id ? { ...n, title, updated: Date.now() } : n)));
    } else if (title) {
      const note = { ...newNote(""), title };
      startedInEditor.current = note.id;
      change([...notes, note]);
      setSelectedId(note.id);
    }
  };

  /** Searching opens the first match when the open note isn't one. */
  const onQuery = (q: string) => {
    setQuery(q);
    const matches = search(sorted(notes, editedAt), q);
    if (matches.length && !matches.some((n) => n.id === selectedId)) select(matches[0].id);
  };

  /** Puts the keyboard on a note in the list, once it is rendered. */
  const focusItem = (id: string) => {
    const button = list.current?.querySelector<HTMLButtonElement>(`[data-id="${id}"]`);
    button?.focus();
    button?.scrollIntoView({ block: "nearest" });
  };

  /** Opens a note and puts the keyboard on it in the list. */
  const focusNote = (note: Note) => {
    select(note.id);
    focusItem(note.id);
  };

  // ↑ / ↓ go through the list (WebKit's Tab skips buttons); ↑ from the first goes back to search;
  // Enter writes in the note; ⌫ deletes it.
  const onListKey = (e: KeyboardEvent<HTMLElement>) => {
    if (!(e.target instanceof HTMLButtonElement)) return;
    const note = notes.find((n) => n.id === (e.target as HTMLButtonElement).dataset.id);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = shown.findIndex((n) => n.id === selectedId) + (e.key === "ArrowDown" ? 1 : -1);
      if (next < 0) searchBox.current?.focus();
      else if (shown[next]) focusNote(shown[next]);
    } else if (e.key === "Enter") {
      e.preventDefault();
      focusEditor();
    } else if ((e.key === "Backspace" || e.key === "Delete") && note) {
      e.preventDefault();
      const next = remove(note);
      // The list has changed by the next frame.
      requestAnimationFrame(() => (next ? focusItem(next) : searchBox.current ? searchBox.current.focus() : focusEditor()));
    }
  };

  // From search: ↓ into the list (at the open note), Enter writes in the open note.
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const note = shown.find((n) => n.id === selectedId) ?? shown[0];
      if (note) focusNote(note);
    } else if (e.key === "Enter") {
      e.preventDefault();
      focusEditor();
    }
  };

  const startNew = () => {
    setTrashOpen(false);
    select(null);
    setQuery("");
    focusEditor();
  };

  const pasteNew = async () => {
    let text: string | null = null;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // Not allowed here: ⌘V in the editor works.
    }
    if (!text?.trim()) {
      setHint(text === null ? "Couldn't read the clipboard: press ⌘V in the editor." : "The clipboard is empty.");
      return;
    }
    setHint(null);
    keepText(text);
  };

  const openPalette = () => setPalette({ selected: editor.current?.hasSelection() ?? false });

  /** Runs the command on the selection (or the whole note), then goes back to the note. */
  const runCommand = async (command: NoteCommand) => {
    setPalette(null);
    const target = editor.current;
    if (!target) return;
    const name = `${command.group}: ${command.title}`;
    // Another note opened meanwhile (its editor mounted afresh): nothing to say about this one there.
    const mount = editorKey.current.n;
    try {
      const result = await target.transform(command.run);
      if (editorKey.current.n !== mount) return;
      // After the edit, which cleared any message.
      if (result === "changed") setCommandError(`${name}: the note changed while it ran, so nothing was replaced.`);
      else setCommandError(null);
    } catch (e) {
      if (editorKey.current.n !== mount) return;
      setCommandError(`${name}: ${toToolError(e).message}`);
    }
    target.focus();
  };

  const setMarkdownView = (view: "preview" | "raw") => {
    setRaw(view === "raw");
    saveSwitch(RAW_KEY, view === "raw");
  };

  const toggleWrap = () => {
    setWrap(!wrap);
    saveSwitch(WRAP_KEY, !wrap);
  };


  const toggleList = () => {
    // The Trash is shown in the list: hidden with it.
    if (listShown && trashOpen) toggleTrash();
    setListShown(!listShown);
    saveSwitch(LIST_KEY, !listShown);
  };

  /** Opens the note picked in Quick Open, and goes on writing in it. */
  const openFromQuickOpen = (note: Note) => {
    setQuickOpen(false);
    select(note.id);
    focusEditor();
  };

  /**
   * Not an edit: the note keeps its place and its days. Applied to the notes as they are then,
   * so it can follow an edit made in the same moment.
   */
  const setLanguage = (note: Note, language: NoteLanguage) => change((all) => all.map((n) => (n.id === note.id ? { ...n, language } : n)));

  // The language a note had before it was switched to Markdown: "Back to …" in the Markdown editor goes there.
  const beforeMarkdown = useRef<{ id: string; language: NoteLanguage } | null>(null);
  const backFromMarkdown = (note: Note): NoteLanguage => (beforeMarkdown.current?.id === note.id ? beforeMarkdown.current.language : "text");

  /** Switches the open note's mode; in the blank editor, starts a note in it (to write Markdown from the first line). */
  const setMode = (next: NoteMode) => {
    if (selected) {
      if (next === "markdown") beforeMarkdown.current = { id: selected.id, language: selected.language };
      if (next !== modeOf(selected.language)) setLanguage(selected, languageForMode(next, selected.text));
    } else if (next !== "text") {
      const note = newNote("", Date.now(), languageForMode(next, ""));
      startedInEditor.current = note.id;
      change([...notes, note]);
      setSelectedId(note.id);
      focusEditor();
    }
  };


  /** A name emptied goes back to the first line, once left. */
  const onTitleBlur = () => {
    if (selected?.title !== undefined && !selected.title.trim()) {
      const { title: _, ...rest } = selected;
      change(notes.map((n) => (n.id === selected.id ? rest : n)));
    }
  };

  const togglePin = (note: Note) => change(notes.map((n) => (n.id === note.id ? { ...n, pinned: !n.pinned } : n)));

  /** Deleted `KEEP_DAYS` after its last edit, or kept: not an edit (`updated` stays). */
  const toggleExpires = (note: Note) =>
    change((all) =>
      all.map((n) => {
        if (n.id !== note.id) return n;
        const { expires, ...rest } = n;
        return expires ? rest : { ...rest, expires: true as const };
      }),
    );

  /** The note after `note` in the list (or before), to open once it has gone from the list. */
  const nextAfter = (note: Note) => {
    const order = shown.map((n) => n.id);
    const i = order.indexOf(note.id);
    return order[i + 1] ?? order[i - 1] ?? null;
  };

  /**
   * Deletes the note: into the Trash, or (in the Trash) for good; ⌘Z or Undo brings it back. Opens
   * the next one in the list; that one's id.
   */
  const remove = (note: Note) => {
    const next = nextAfter(note);
    change(inTrash(note) ? notes.filter((n) => n.id !== note.id) : moveToTrash(notes, note.id), true);
    setUndo({ notes, message: inTrash(note) ? "Deleted for good" : "Moved to the Trash", id: note.id });
    if (note.id === selectedId) setSelectedId(next);
    return next;
  };

  /** Back among the notes, as it was, and opened there. */
  const restoreNote = (note: Note) => {
    change(restoreFromTrash(notes, note.id));
    setTrashOpen(false);
    setConfirmEmpty(false);
    setQuery("");
    setSelectedId(note.id);
  };

  const emptyTrash = () => {
    change(live, true);
    setUndo({ notes, message: `Deleted ${trashed.length} note${trashed.length === 1 ? "" : "s"} for good` });
    setConfirmEmpty(false);
    setSelectedId(null);
  };

  // The Trash emptied (its last note restored or deleted): back to the notes, rather than an empty
  // list beside a blank note that would be written outside the Trash.
  useEffect(() => {
    if (!trashOpen || trashed.length) return;
    setTrashOpen(false);
    setConfirmEmpty(false);
    setQuery("");
    setSelectedId((id) => (live.some((n) => n.id === id) ? id : (sorted(live)[0]?.id ?? null)));
  }, [trashOpen, trashed.length]);

  /** Shows the Trash in the list's place, or the notes again; opens the first of them. */
  const toggleTrash = () => {
    const open = !trashOpen;
    setTrashOpen(open);
    setConfirmEmpty(false);
    setQuery("");
    const first = open ? [...trashed].sort((a, b) => b.deleted! - a.deleted!)[0] : sorted(live)[0];
    select(first?.id ?? null);
  };

  const restore = () => {
    if (!undo) return;
    change(undo.notes);
    if (undo.id) {
      setTrashOpen(inTrash(undo.notes.find((n) => n.id === undo.id)!));
      setSelectedId(undo.id);
    }
  };

  // ⌘N new note, ⇧⌘V paste as a note, ⇧⌘P the note's commands, ⌘P open a note, ⌘F search (Quick
  // Open with the list hidden), ⌘Z undo a delete (outside a text field, where ⌘Z undoes typing),
  // Notes' own keys. Only while Notes is the tool on screen.
  const onShortcut = useRef<(e: globalThis.KeyboardEvent) => void>(() => {});
  onShortcut.current = (e) => {
    // ⌘+ / ⌘− / ⌘0: the notes' text size.
    if (e.metaKey && !e.ctrlKey && !e.altKey && !e.defaultPrevented && !palette && !quickOpen && ["=", "+", "-", "0"].includes(e.key)) {
      e.preventDefault();
      const size = e.key === "0" ? DEFAULT_TEXT_STYLE.size : withSize(textStyle.size + (e.key === "-" ? -1 : 1));
      changeTextStyle({ ...textStyle, size });
      return;
    }
    // ⌥ changes the character too.
    if (e.altKey && e.metaKey && !e.ctrlKey && !e.shiftKey && e.code === "KeyB" && !e.defaultPrevented && !palette && !quickOpen) {
      e.preventDefault();
      toggleList();
      return;
    }
    // Taken already: ⌘F in the note finds in the note.
    if (e.defaultPrevented || !e.metaKey || e.ctrlKey || e.altKey || load.state === "loading" || palette || quickOpen) return;
    const key = e.key.toLowerCase();
    if (key === "n" && !e.shiftKey) startNew();
    // The commands are JSON's: in a Code note (as its Commands button), and on JSON selected in a Text note.
    else if (key === "p" && e.shiftKey) {
      // Where they don't apply, ⇧⌘P says how to get them (it isn't ⌘P's Quick Open).
      if (mode === "code" || (mode === "text" && editor.current?.hasSelection())) openPalette();
      else setHint(COMMANDS_HINT[mode]);
    } else if (key === "p" && live.length) setQuickOpen(true);
    else if (key === "v" && e.shiftKey) void pasteNew();
    else if (key === "f" && !e.shiftKey && listShown && searchBox.current) {
      searchBox.current.focus();
      searchBox.current.select();
    } else if (key === "f" && !e.shiftKey && !listShown && live.length) setQuickOpen(true);
    else if (key === "z" && !e.shiftKey && undo && !isTextField(document.activeElement)) restore();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    if (!active) return;
    const onKey = (e: globalThis.KeyboardEvent) => onShortcut.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  return (
    <>
      <ToolHeader
        title={META.title}
        description={META.description}
        actions={
          <>
            <Button onClick={pasteNew} title="Keep what's on the clipboard as a note (⇧⌘V)">
              <ClipboardPaste size={12} aria-hidden /> Paste as note
            </Button>
            <Button variant="primary" onClick={startNew} title="New note (⌘N)">
              <Plus size={12} aria-hidden /> New note
            </Button>
          </>
        }
      />
      <ToolBody>
        {load.state === "unreadable" && (
          <Banner tone="error">{load.message} Notes you write now are kept only until the app closes, so the file isn't overwritten.</Banner>
        )}
        {load.state === "ready" && load.notice && <Banner tone="warning">{load.notice}</Banner>}
        {hint && (
          <Banner tone="warning" onClose={() => setHint(null)}>
            {hint}
          </Banner>
        )}
        {commandError && <Banner tone="error">{commandError}</Banner>}
        <div className={styles.area}>
        <div
          ref={layout}
          className={[styles.layout, !listShown && styles.listHidden].filter(Boolean).join(" ")}
          onPasteCapture={(e) => {
            pasted.current = (e.target as HTMLElement).closest('[aria-label="Note text"]') !== null;
            // The paste's edit comes at once; a paste that changes nothing mustn't count for later typing.
            requestAnimationFrame(() => (pasted.current = false));
          }}
        >
          {listShown && (
          <Pane
            label="Notes"
            title={trashOpen ? `Trash · ${trashed.length}` : `${live.length} note${live.length === 1 ? "" : "s"}`}
            actions={
              <>
                {trashOpen && trashed.length > 0 && (
                  <button type="button" className={styles.emptyTrash} onClick={() => setConfirmEmpty(true)}>
                    Empty Trash
                  </button>
                )}
                {(trashOpen || trashed.length > 0) && (
                  <button
                    type="button"
                    className={styles.trashButton}
                    aria-label={trashOpen ? "Back to the notes" : `Trash, ${trashed.length} note${trashed.length === 1 ? "" : "s"}`}
                    aria-pressed={trashOpen}
                    title={trashOpen ? "Back to the notes" : `Trash: deleted notes, kept ${TRASH_DAYS} days`}
                    onClick={toggleTrash}
                  >
                    {/* Words, not a bin: the note's Delete is a bin, beside it. */}
                    {trashOpen ? <ArrowLeft size={14} aria-hidden /> : <>Trash <span className={styles.trashCount}>{trashed.length}</span></>}
                  </button>
                )}
                <button type="button" className={styles.iconButton} aria-label="Hide the notes list" title="Hide the notes list: ⌘P still opens a note (⌥⌘B)" onClick={toggleList}>
                  <PanelLeftClose size={14} aria-hidden />
                </button>
              </>
            }
          >
            {confirmEmpty && (
              <div className={styles.confirm} role="alertdialog" aria-label="Empty Trash">
                <span>
                  Delete {trashed.length} note{trashed.length === 1 ? "" : "s"} for good?
                </span>
                <button type="button" className={styles.danger} onClick={emptyTrash} autoFocus>
                  Delete
                </button>
                <button type="button" className={styles.link} onClick={() => setConfirmEmpty(false)}>
                  Cancel
                </button>
              </div>
            )}
            {listed.length > 0 && (
              <SearchField ref={searchBox} className={styles.search} label={trashOpen ? "Search the Trash" : "Search notes"} placeholder={trashOpen ? "Search the Trash" : "Search notes"} shortcut="⌘F" value={query} onValueChange={onQuery} onKeyDown={onSearchKey} />
            )}
            <ul ref={list} className={styles.list} aria-label="Saved notes" onKeyDown={onListKey}>
              {shown.map((n) => (
                <li key={n.id}>
                  <NoteItem note={n} now={now} query={query} current={n.id === selectedId} onOpen={() => select(n.id)} />
                </li>
              ))}
            </ul>
            {load.state !== "loading" && !trashOpen && live.length === 0 && <p className={styles.empty}>Nothing saved yet. Type or paste in the editor.</p>}
            {listed.length > 0 && shown.length === 0 && <p className={styles.empty}>No note has “{query.trim()}”.</p>}
          </Pane>
          )}


          <Pane
            label="Note"
            title={
              <>
                {/* The list hidden: how many notes, and the way back to it, before the title. */}
                {!listShown && (
                  <button
                    type="button"
                    className={styles.showList}
                    aria-label="Show the notes list"
                    title={`${live.length} note${live.length === 1 ? "" : "s"} · Show the list (⌥⌘B) · ⌘P opens a note`}
                    onClick={toggleList}
                  >
                    <PanelLeftOpen size={14} aria-hidden />
                    {live.length}
                  </button>
                )}
              <input
                className={styles.noteTitle}
                aria-label="Note title"
                title="Rename: the first line until you do"
                placeholder="Untitled"
                spellCheck={false}
                autoComplete="off"
                value={selected ? (selected.title ?? readable(titleOf(selected), language === "markdown")) : ""}
                onChange={(e) => onTitle(e.target.value)}
                onBlur={onTitleBlur}
                onKeyDown={(e) => {
                  // Enter: on to the text.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    focusEditor();
                  }
                }}
                disabled={load.state === "loading" || selectedInTrash}
              />
              </>
            }
            actions={
              selected &&
              (selectedInTrash ? (
                <>
                  <Button onClick={() => restoreNote(selected)} title="Back among the notes, as it was">
                    <RotateCcw size={12} aria-hidden /> Restore
                  </Button>
                  <Button className={styles.dangerButton} onClick={() => remove(selected)} title={`Delete for good now (⌫ in the list); otherwise in ${trashDaysLeft(selected, now)} day${trashDaysLeft(selected, now) === 1 ? "" : "s"}`}>
                    <Trash2 size={12} aria-hidden /> Delete forever
                  </Button>
                  <CopyButton text={selected.text} primary={false} />
                </>
              ) : (
                <>
                  {target && (
                    <Button onClick={() => sendToTool(target, selected.text)} title={`Open this in ${TARGET_LABEL[target]}`}>
                      <ArrowUpRight size={12} aria-hidden /> Open in {TARGET_LABEL[target]}
                    </Button>
                  )}
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={`Delete after ${KEEP_DAYS} days`}
                    aria-pressed={selected.expires === true}
                    title={
                      selected.expires
                        ? `Deleted in ${daysLeft(selected, now)} day${daysLeft(selected, now) === 1 ? "" : "s"} unless edited (each edit starts the ${KEEP_DAYS} days again), then kept ${TRASH_DAYS} days in the Trash. Click to keep it`
                        : `Move this note to the Trash ${KEEP_DAYS} days after its last edit, when Polyshim starts`
                    }
                    onClick={() => toggleExpires(selected)}
                  >
                    <Timer size={14} />
                  </button>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Pin"
                    aria-pressed={selected.pinned}
                    title={selected.pinned ? "Pinned: kept at the top. Click to unpin" : "Pin: keep at the top of the list"}
                    onClick={() => togglePin(selected)}
                  >
                    <Pin size={14} fill={selected.pinned ? "currentColor" : "none"} />
                  </button>
                  <button type="button" className={styles.iconButton} aria-label="Delete note" title="Delete note (⌫ in the list)" onClick={() => remove(selected)}>
                    <Trash2 size={14} />
                  </button>
                  {/* Not orange: New note is this screen's main button. */}
                  <CopyButton text={selected.text} primary={false} />
                </>
              ))
            }
          >
            {load.state !== "loading" &&
              (selectedInTrash ? (
                // Read only: restored first to be edited.
                <CodeEditor
                  key={editorKey.current.n}
                  label="Note text"
                  value={selected.text}
                  language={language === "markdown" ? "text" : language}
                  wrap={language === "markdown" || wrap}
                  typography={typographyFor(textStyle, language === "markdown" ? "text" : language)}
                />
              ) : language === "markdown" && !raw ? (
                <Suspense fallback={null}>
                  <MarkdownEditor
                    ref={markdownEditor}
                    key={editorKey.current.n}
                    label="Note text"
                    value={selected?.text ?? ""}
                    onChange={onText}
                    typography={typographyFor(textStyle, language)}
                    highlight={query}
                    back={
                      selected
                        ? {
                            label: modeOf(backFromMarkdown(selected)) === "code" ? "Code" : "Text",
                            go: () => setLanguage(selected, backFromMarkdown(selected)),
                          }
                        : undefined
                    }
                  />
                </Suspense>
              ) : (
                <CodeEditor
                  ref={editor}
                  key={editorKey.current.n}
                  label="Note text"
                  placeholder="Type or paste anything to keep it for later"
                  value={selected?.text ?? ""}
                  onChange={onText}
                  // Raw Markdown: its text as written, wrapped as a Markdown note always is.
                  language={language === "markdown" ? "text" : language}
                  highlight={query}
                  wrap={language === "markdown" || wrap}
                  codeEditing
                  typography={typographyFor(textStyle, language === "markdown" ? "text" : language)}
                />
              ))}
            {load.state !== "loading" && !selectedInTrash && (
              <div className={styles.noteBar}>
                <Segmented label="Mode" options={MODES} value={mode} onChange={setMode} />
                {mode === "markdown" && <Segmented label="Markdown view" options={MARKDOWN_VIEWS} value={raw ? "raw" : "preview"} onChange={setMarkdownView} />}
                {selected && mode === "code" && (
                  <span className={styles.languageField}>
                    <select
                      className={styles.language}
                      aria-label="Language"
                      title="The code's language, for its colors"
                      value={language}
                      onChange={(e) => setLanguage(selected, e.target.value as NoteLanguage)}
                    >
                      {CODE_LANGUAGES.map((l) => (
                        <option key={l.value} value={l.value}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={12} aria-hidden />
                  </span>
                )}
                {mode === "code" && <span className={styles.barDivider} aria-hidden />}
                {mode === "code" && (
                  <button type="button" className={styles.barButton} title="Format the JSON in the selection or the note (⇧⌘P)" onClick={openPalette}>
                    <Command size={12} aria-hidden /> Commands
                  </button>
                )}
                <span className={styles.barEnd}>
                  <TextSettings
                    style={textStyle}
                    onChange={changeTextStyle}
                    lineWrap={mode === "markdown" ? undefined : { on: wrap, set: (on) => on !== wrap && toggleWrap() }}
                  />
                </span>
              </div>
            )}
          </Pane>
        </div>
        </div>
      </ToolBody>
      {quickOpen && <QuickOpen notes={sorted(live, editedAt)} now={now} onOpen={openFromQuickOpen} onClose={() => setQuickOpen(false)} />}
      {palette && <CommandPalette selected={palette.selected} onRun={(c) => void runCommand(c)} onClose={() => setPalette(null)} />}
      <StatusBar>
        {undo && (
          <span className={styles.undo}>
            {undo.message}
            <button type="button" className={styles.link} onClick={restore} title="Undo (⌘Z)">
              Undo
            </button>
          </span>
        )}
        <StatusText tone={typeof save === "object" ? "error" : undefined}>
          {typeof save === "object" ? `Not saved: ${save.error}` : load.state === "ready" ? (save === "saving" ? "Saving…" : "Saved") : load.state === "loading" ? "Loading…" : "Not saved"}
        </StatusText>
        {tidied.expired > 0 && (
          <StatusText>
            Moved {tidied.expired} note{tidied.expired === 1 ? "" : "s"} not edited for {KEEP_DAYS} days to the Trash
          </StatusText>
        )}
        {tidied.purged > 0 && (
          <StatusText>
            Deleted {tidied.purged} note{tidied.purged === 1 ? "" : "s"} for good, {TRASH_DAYS} days in the Trash
          </StatusText>
        )}
        {selected && <StatusText>{sizeOf(selected.text)}</StatusText>}
      </StatusBar>
    </>
  );
}

function isTextField(el: Element | null): boolean {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type !== "checkbox" && el.type !== "radio") || (el instanceof HTMLElement && el.isContentEditable);
}

const count = (n: number, unit: string) => `${n.toLocaleString("en-US")} ${unit}${n === 1 ? "" : "s"}`;
/** "3 lines · 120 characters" */
const sizeOf = (text: string) => `${count(lineCount(text), "line")} · ${count(text.length, "character")}`;

function NoteItem({ note, now, query, current, onOpen }: { note: Note; now: number; query: string; current: boolean; onOpen: () => void }) {
  const title = memo(titles, note, shownTitle);
  // Searching: the line where the text is found, when the title doesn't show it.
  const preview = (query && matchLine(note, query)) || memo(previews, note, shownPreview);
  const markdown = note.language === "markdown";
  const left = inTrash(note) ? trashDaysLeft(note, now) : daysLeft(note, now);
  return (
    <button type="button" data-id={note.id} className={styles.item} aria-current={current || undefined} onClick={onOpen}>
      <span className={styles.itemTitle}>
        {note.pinned && <Pin size={10} fill="currentColor" className={styles.pinned} aria-label="Pinned" />}
        <span className={title ? undefined : styles.untitled}>{title ? <Marked text={title} query={query} /> : "Untitled"}</span>
      </span>
      {/* When it was edited, then the line after the title: notes with the same first line can be told apart. */}
      <span className={styles.itemLine}>
        <span className={styles.itemTime}>
          {editedAgo(note.updated, now)}
          {(note.expires || inTrash(note)) && (
            <span
              className={left <= EXPIRING_DAYS ? styles.expiring : undefined}
              title={inTrash(note) ? `Deleted for good in ${left} day${left === 1 ? "" : "s"}` : `Moved to the Trash in ${left} day${left === 1 ? "" : "s"} unless edited`}
            >
              {" "}
              · {left}d left
            </span>
          )}
        </span>
        {preview && (
          <span className={[styles.itemPreview, markdown && styles.prose].filter(Boolean).join(" ")}>
            <Marked text={preview} query={query} />
          </span>
        )}
      </span>
    </button>
  );
}

// A note's object only changes when it is edited: what is read from its text is worked out once per edit.
const titles = new WeakMap<Note, string>();
const previews = new WeakMap<Note, string>();


function memo<T>(cache: WeakMap<Note, T>, note: Note, read: (note: Note) => T): T {
  if (!cache.has(note)) cache.set(note, read(note));
  return cache.get(note) as T;
}

/** `text` with each occurrence of `query` (any case) marked. */
function Marked({ text, query }: { text: string; query: string }) {
  const q = query.trim().toLowerCase();
  if (!q) return text;
  const lower = text.toLowerCase();
  const parts: ReactNode[] = [];
  let at = 0;
  for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, at)) {
    parts.push(text.slice(at, i), <mark key={i} className={styles.mark}>{text.slice(i, i + q.length)}</mark>);
    at = i + q.length;
  }
  parts.push(text.slice(at));
  return parts;
}
