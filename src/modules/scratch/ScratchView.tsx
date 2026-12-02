import { ArrowUpRight, Braces, ClipboardPaste, FileText, Link, type LucideIcon, Pin, Plus, Terminal, Trash2 } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useIsActiveTool } from "../../shared/hooks/useIsActiveTool";
import { useNow } from "../../shared/hooks/useNow";
import { onBeforeQuit } from "../../shared/lib/beforeQuit";
import { sendToTool, useReceive } from "../../shared/lib/handoff";
import { relativeTime } from "../../shared/lib/time";
import { toToolError } from "../../shared/lib/toolError";
import { Banner, Button, SearchField, ToolHeader } from "../../shared/ui";
import { CopyButton, Pane } from "../../shared/ui/IoPanes";
import { CodeEditor } from "../../shared/ui/code/CodeEditor";
import { StatusBar, StatusText, ToolBody } from "../../shared/ui/layout";
import { loadNotesFile, saveNotesFile, setAsideNotesFile } from "./api";
import { META } from "./meta";
import {
  EXPIRING_DAYS,
  KEEP_DAYS,
  type Note,
  type NoteLanguage,
  TARGET_LABEL,
  type Target,
  daysLeft,
  deserialize,
  dropExpired,
  keep,
  languageOf,
  lineCount,
  matchLine,
  newNote,
  previewOf,
  search,
  serialize,
  sorted,
  targetOf,
  titleOf,
} from "./model/notes";
import styles from "./Scratch.module.css";

/** Saved this long after the last change, so typing doesn't write on every key. */
const SAVE_DELAY_MS = 300;

type Load = { state: "loading" } | { state: "ready"; notice?: string } | { state: "unreadable"; message: string };
type Save = "saved" | "saving" | { error: string };

export default function ScratchView() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [save, setSave] = useState<Save>("saved");
  const [expired, setExpired] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // The notes before the last delete, to undo it.
  const [undo, setUndo] = useState<{ notes: Note[]; message: string } | null>(null);
  const [pasteHint, setPasteHint] = useState<string | null>(null);
  const layout = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const now = useNow(60_000);
  const active = useIsActiveTool();

  const selected = notes.find((n) => n.id === selectedId) ?? null;
  // The open note keeps its place in the list while it is edited (it would jump to the top on
  // every key); it moves up once left. Cleared to move it up now (the same text kept again).
  const held = useRef<{ id: string; at: number } | null>(null);
  if (selected && held.current?.id !== selected.id) held.current = { id: selected.id, at: selected.updated };
  const editedAt = (n: Note) => (n.id === held.current?.id ? held.current.at : n.updated);
  const shown = search(sorted(notes, editedAt), query);
  const target = selected ? targetOf(selected.text) : null;

  // The editor starts afresh for each note opened, so ⌘Z can't undo into another note's text;
  // a note started by typing in the blank editor keeps it (and the cursor).
  const startedInEditor = useRef<string | null>(null);
  const editorKey = useRef({ id: selectedId, n: 0 });
  if (editorKey.current.id !== selectedId) {
    const same = editorKey.current.id === null && selectedId === startedInEditor.current;
    editorKey.current = { id: selectedId, n: editorKey.current.n + (same ? 0 : 1) };
  }
  /** Puts the cursor in the note, once the editor for it is on screen. */
  const focusEditor = () => requestAnimationFrame(() => layout.current?.querySelector<HTMLElement>('[aria-label="Note text"]')?.focus());
  const unpinned = notes.filter((n) => !n.pinned).length;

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
        const kept = dropExpired(saved);
        const received = takeIncoming(kept.notes);
        setExpired(kept.dropped);
        setLoad({ state: "ready" });
        // Expired notes are gone from the file too; received ones are new to it.
        if (kept.dropped || received) dirty.current = true;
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

  // Text saved from another tool (Save to Scratch). It can arrive before the file is read: kept until then.
  const incoming = useRef<string[]>([]);
  /** Shows `base` plus what arrived while loading, opening the newest; how many arrived. */
  const takeIncoming = (base: Note[]) => {
    let list = base;
    let id = sorted(base)[0]?.id ?? null;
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
  };
  useReceive("scratch", (text) => {
    if (load.state === "loading") incoming.current.push(text);
    else keepText(text);
  });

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
  const change = (next: Note[], keepUndo = false) => {
    dirty.current = true;
    // Unsaved until the write ends: says "Saving…" from the first key, not only once the write starts.
    if (load.state === "ready") setSave("saving");
    setNotes(next);
    if (!keepUndo) setUndo(null);
  };

  /** Leaving a note with nothing in it drops it, so empty notes don't pile up. */
  const withoutEmptySelected = () => notes.filter((n) => n.id !== selectedId || n.text.trim() || n.title?.trim());

  const select = (id: string | null) => {
    if (id === selectedId) return;
    const rest = withoutEmptySelected();
    if (rest.length !== notes.length) change(rest);
    setSelectedId(id);
  };

  const onText = (text: string) => {
    if (selected) {
      change(notes.map((n) => (n.id === selected.id ? { ...n, text, updated: Date.now() } : n)));
    } else if (text) {
      // Typing in the blank editor starts a note.
      const note = newNote(text);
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
      setPasteHint(text === null ? "Couldn't read the clipboard: press ⌘V in the editor." : "The clipboard is empty.");
      return;
    }
    setPasteHint(null);
    keepText(text);
  };

  const togglePin = (note: Note) => change(notes.map((n) => (n.id === note.id ? { ...n, pinned: !n.pinned } : n)));

  /** Deletes the note and opens the one after it in the list (or before); that one's id. */
  const remove = (note: Note) => {
    const order = shown.map((n) => n.id);
    const i = order.indexOf(note.id);
    const next = order[i + 1] ?? order[i - 1] ?? null;
    change(
      notes.filter((n) => n.id !== note.id),
      true,
    );
    setUndo({ notes, message: "Note deleted" });
    if (note.id === selectedId) setSelectedId(next);
    return next;
  };

  const removeUnpinned = () => {
    const kept = notes.filter((n) => n.pinned);
    change(kept, true);
    setUndo({ notes, message: `Deleted ${notes.length - kept.length} unpinned note${notes.length - kept.length === 1 ? "" : "s"}` });
    if (selected && !selected.pinned) setSelectedId(sorted(kept)[0]?.id ?? null);
  };

  const restore = () => {
    if (!undo) return;
    change(undo.notes);
    if (!selected) setSelectedId(sorted(undo.notes)[0]?.id ?? null);
  };

  // ⌘N new note, ⇧⌘V paste as a note, ⌘F search, ⌘Z undo a delete (outside a text field,
  // where ⌘Z undoes typing). Only while Scratch is the tool on screen.
  const onShortcut = useRef<(e: globalThis.KeyboardEvent) => void>(() => {});
  onShortcut.current = (e) => {
    // Taken already: ⌘F in the note finds in the note.
    if (e.defaultPrevented || !e.metaKey || e.ctrlKey || e.altKey || load.state === "loading") return;
    const key = e.key.toLowerCase();
    if (key === "n" && !e.shiftKey) startNew();
    else if (key === "v" && e.shiftKey) void pasteNew();
    else if (key === "f" && !e.shiftKey && searchBox.current) {
      searchBox.current.focus();
      searchBox.current.select();
    }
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
            <Button onClick={startNew} title="New note (⌘N)">
              <Plus size={12} aria-hidden /> New
            </Button>
            <Button variant="primary" onClick={pasteNew} title="Keep what's on the clipboard as a note (⇧⌘V)">
              <ClipboardPaste size={12} aria-hidden /> Paste as note
            </Button>
          </>
        }
      />
      <ToolBody>
        {load.state === "unreadable" && (
          <Banner tone="error">{load.message} Notes you write now are kept only until the app closes, so the file isn't overwritten.</Banner>
        )}
        {load.state === "ready" && load.notice && <Banner tone="warning">{load.notice}</Banner>}
        {pasteHint && <Banner tone="warning">{pasteHint}</Banner>}
        <div className={styles.area}>
        <div ref={layout} className={styles.layout}>
          <Pane
            label="Notes"
            title={`${notes.length} note${notes.length === 1 ? "" : "s"}`}
            actions={
              unpinned > 0 && (
                <Button onClick={removeUnpinned} title={`Delete the ${unpinned} unpinned note${unpinned === 1 ? "" : "s"}; pinned ones stay`}>
                  Clear unpinned
                </Button>
              )
            }
          >
            {notes.length > 0 && (
              <SearchField ref={searchBox} className={styles.search} label="Search notes" placeholder="Search notes" shortcut="⌘F" value={query} onValueChange={onQuery} onKeyDown={onSearchKey} />
            )}
            <ul ref={list} className={styles.list} aria-label="Saved notes" onKeyDown={onListKey}>
              {shown.map((n) => (
                <li key={n.id}>
                  <NoteItem note={n} now={now} query={query} current={n.id === selectedId} onOpen={() => select(n.id)} />
                </li>
              ))}
            </ul>
            {load.state !== "loading" && notes.length === 0 && <p className={styles.empty}>Nothing saved yet. Type or paste in the editor.</p>}
            {notes.length > 0 && shown.length === 0 && <p className={styles.empty}>No note has “{query.trim()}”.</p>}
          </Pane>

          <Pane
            label="Note"
            title={
              <input
                className={styles.noteTitle}
                aria-label="Note title"
                title="Rename: the first line until you do"
                placeholder="Untitled"
                spellCheck={false}
                autoComplete="off"
                value={selected ? titleOf(selected) : ""}
                onChange={(e) => onTitle(e.target.value)}
                onKeyDown={(e) => {
                  // Enter: on to the text.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    focusEditor();
                  }
                }}
                disabled={load.state === "loading"}
              />
            }
            actions={
              selected && (
                <>
                  {target && (
                    <Button onClick={() => sendToTool(target, selected.text)} title={`Open this in ${TARGET_LABEL[target]}`}>
                      <ArrowUpRight size={12} aria-hidden /> Open in {TARGET_LABEL[target]}
                    </Button>
                  )}
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Pin"
                    aria-pressed={selected.pinned}
                    title={selected.pinned ? `Pinned: kept until you delete it. Unpin to delete it ${KEEP_DAYS} days after the last edit` : "Pin: kept until you delete it"}
                    onClick={() => togglePin(selected)}
                  >
                    <Pin size={14} fill={selected.pinned ? "currentColor" : "none"} />
                  </button>
                  <button type="button" className={styles.iconButton} aria-label="Delete note" title="Delete note (⌫ in the list)" onClick={() => remove(selected)}>
                    <Trash2 size={14} />
                  </button>
                  {/* Not orange: Paste as note is this screen's main button. */}
                  <CopyButton text={selected.text} shortcut primary={false} />
                </>
              )
            }
          >
            {load.state !== "loading" && (
              <CodeEditor
                key={editorKey.current.n}
                label="Note text"
                placeholder="Type or paste anything to keep it for later"
                value={selected?.text ?? ""}
                onChange={onText}
                language={selected ? memo(languages, selected, (n) => languageOf(n.text)) : "text"}
                highlight={query}
              />
            )}
          </Pane>
        </div>
        </div>
      </ToolBody>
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
        {expired > 0 && <StatusText>Removed {expired} note{expired === 1 ? "" : "s"} not edited for {KEEP_DAYS} days</StatusText>}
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
  const title = titleOf(note);
  // Searching: the line where the text is found, when the title doesn't show it.
  const preview = (query && matchLine(note, query)) || memo(previews, note, previewOf);
  const left = daysLeft(note, now);
  return (
    <button type="button" data-id={note.id} className={styles.item} aria-current={current || undefined} onClick={onOpen}>
      <span className={styles.itemTitle}>
        <KindIcon note={note} />
        <span className={title ? undefined : styles.untitled}>{title ? <Marked text={title} query={query} /> : "Untitled"}</span>
      </span>
      {preview && (
        <span className={styles.itemPreview}>
          <Marked text={preview} query={query} />
        </span>
      )}
      <span className={styles.itemMeta}>
        {note.pinned && <Pin size={10} fill="currentColor" className={styles.pinned} aria-label="Pinned" />}
        {relativeTime(note.updated / 1000, now)}
        {!note.pinned && left <= EXPIRING_DAYS && (
          <span className={styles.expiring} title={`Deleted in ${left} day${left === 1 ? "" : "s"} unless edited or pinned`}>
            {" "}
            · {left}d left
          </span>
        )}
      </span>
    </button>
  );
}

// A note's object only changes when it is edited: what is read from its text is worked out once per edit.
const kinds = new WeakMap<Note, Target | null>();
const previews = new WeakMap<Note, string>();
const languages = new WeakMap<Note, NoteLanguage>();
function memo<T>(cache: WeakMap<Note, T>, note: Note, read: (note: Note) => T): T {
  if (!cache.has(note)) cache.set(note, read(note));
  return cache.get(note) as T;
}

// Same icons as the tools in the sidebar.
const KIND_ICON: Record<Target, LucideIcon> = { json: Braces, url: Link, curl: Terminal };

/** What the note is (JSON, URL, cURL or plain text), at a glance. */
function KindIcon({ note }: { note: Note }) {
  const kind = memo(kinds, note, (n) => targetOf(n.text));
  const Icon = kind ? KIND_ICON[kind] : FileText;
  return <Icon size={12} className={kind ? styles.kind : styles.plain} aria-label={kind ? TARGET_LABEL[kind] : "Text"} />;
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
