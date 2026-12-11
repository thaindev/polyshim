import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CodeEditorProps } from "../../shared/ui/code/CodeEditor";
import { runBeforeQuit } from "../../shared/lib/beforeQuit";
import { onSendToTool, sendToTool } from "../../shared/lib/handoff";
import NotesView from "./NotesView";
import { formatJson } from "../../shared/lib/json";
import { loadNotesFile, saveNotesFile, setAsideNotesFile } from "./api";
import { type Note, serialize } from "./model/notes";

// CodeMirror is tested on its own; here a textarea stands in, showing what it was given.
// Its commands work on the whole text (nothing is ever selected).
vi.mock("../../shared/ui/code/CodeEditor", async () => {
  const { useImperativeHandle, useRef } = await import("react");
  return {
    CodeEditor: (p: CodeEditorProps) => {
      const el = useRef<HTMLTextAreaElement>(null);
      useImperativeHandle(p.ref, () => ({
        hasSelection: () => false,
        focus: () => el.current?.focus(),
        async transform(edit: (text: string) => string | Promise<string>) {
          p.onChange?.(await edit(el.current!.value));
          return "done" as const;
        },
      }));
      return (
        <textarea ref={el} aria-label={p.label} data-language={p.language} data-highlight={p.highlight} data-wrap={String(p.wrap)} data-typography={JSON.stringify(p.typography)} value={p.value} readOnly={!p.onChange} onChange={(e) => p.onChange?.(e.target.value)} />
      );
    },
  };
});

// The Markdown note's document editor (TipTap) is tested on its own (MarkdownEditor.test.tsx).
vi.mock("./MarkdownEditor", () => ({
  default: (p: { label: string; value: string; onChange: (text: string) => void; typography: unknown }) => (
    <textarea aria-label={p.label} data-language="markdown" data-typography={JSON.stringify(p.typography)} value={p.value} onChange={(e) => p.onChange(e.target.value)} />
  ),
}));

vi.mock("../../shared/lib/json", () => ({ formatJson: vi.fn() }));
vi.mock("./api", () => ({ loadNotesFile: vi.fn(), saveNotesFile: vi.fn(), setAsideNotesFile: vi.fn() }));

const load = vi.mocked(loadNotesFile);
const save = vi.mocked(saveNotesFile);
const setAside = vi.mocked(setAsideNotesFile);
const DAY = 24 * 60 * 60 * 1000;
/** Without a `language`, as saved before modes: loading guesses it. */
const note = (id: string, text: string, patch: Partial<Note> = {}): Note => ({ id, text, created: Date.now(), updated: Date.now(), pinned: false, ...patch }) as Note;
/** The notes in the last save. */
const lastSaved = (): Note[] => JSON.parse(save.mock.calls.at(-1)![0]).notes;
const titles = () => within(screen.getByRole("list", { name: "Saved notes" })).queryAllByRole("button").map((b) => b.querySelector("span")!.textContent);
const editor = () => screen.getByLabelText("Note text") as HTMLTextAreaElement;

async function open(notes: Note[] = []) {
  load.mockResolvedValue(notes.length ? serialize(notes) : "");
  render(<NotesView />);
  await screen.findByLabelText("Note text");
}

describe("NotesView", () => {
  beforeEach(() => {
    load.mockReset();
    save.mockReset();
    save.mockResolvedValue();
    setAside.mockReset();
    // Markdown notes open as a document unless a test switches them to raw.
    localStorage.removeItem("polyshim:notes:raw");
  });

  it("starts a note from typing and saves it", async () => {
    await open();
    expect(screen.getByText(/Nothing saved yet/)).toBeInTheDocument();
    fireEvent.change(editor(), { target: { value: "token abc\nsecond line" } });
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(lastSaved()).toMatchObject([{ text: "token abc\nsecond line", pinned: false }]);
    expect(titles()).toEqual(["token abc"]);
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
  });

  it("opens the latest note, lists pinned first, and switches between notes", async () => {
    await open([note("a", "older", { updated: Date.now() - 2 * DAY }), note("b", "newer"), note("c", "kept", { pinned: true, updated: 0 })]);
    expect(editor().value).toBe("kept");
    expect(titles()).toEqual(["kept", "newer", "older"]);
    await userEvent.click(screen.getByRole("button", { name: /older/ }));
    expect(editor().value).toBe("older");
  });

  it("keeps every note unless it is set to be deleted after 7 days, from its own button", async () => {
    await open([note("a", "old", { updated: Date.now() - 8 * DAY }), note("b", "fresh", { updated: Date.now() + 1 })]);
    expect(titles()).toEqual(["fresh", "old"]);
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    const expires = screen.getByRole("button", { name: "Delete after 7 days" });
    expect(expires).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText(/d left/)).not.toBeInTheDocument();
    await userEvent.click(expires);
    expect(expires).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(lastSaved().find((n) => n.id === "b")).toMatchObject({ expires: true }));
    // Not an edit: the note keeps its time. The list says how long it has.
    expect(lastSaved().find((n) => n.id === "b")!.updated).toBeGreaterThan(Date.now() - DAY);
    expect(within(screen.getByRole("list", { name: "Saved notes" })).getByText(/7d left/)).toBeInTheDocument();
    // Not at once: when the app next starts.
    expect(titles()).toHaveLength(2);
    await userEvent.click(expires);
    await waitFor(() => expect(lastSaved().find((n) => n.id === "b")).not.toHaveProperty("expires"));
  });

  it("moves the notes set to expire and not edited for 7 days to the Trash when loading, and says so", async () => {
    await open([note("a", "old", { updated: Date.now() - 8 * DAY, expires: true }), note("b", "old, kept", { updated: Date.now() - 8 * DAY }), note("c", "fresh", { expires: true })]);
    expect(titles()).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent("Moved 1 note not edited for 7 days to the Trash");
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(lastSaved().find((n) => n.id === "a")!.deleted).toBeTypeOf("number");
  });

  it("deletes for good, when loading, the notes 7 days in the Trash", async () => {
    await open([note("a", "gone", { deleted: Date.now() - 7 * DAY }), note("b", "stays", { deleted: Date.now() - DAY }), note("c", "live")]);
    expect(screen.getByRole("status")).toHaveTextContent("Deleted 1 note for good, 7 days in the Trash");
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(lastSaved().map((n) => n.id).sort()).toEqual(["b", "c"]);
    expect(screen.getByRole("button", { name: "Trash, 1 note" })).toBeInTheDocument();
  });

  it("turns the old switch for every unpinned note into each one's own, once", async () => {
    localStorage.setItem("polyshim:notes:expire", "on");
    await open([note("a", "one"), note("b", "pinned", { pinned: true })]);
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(lastSaved().find((n) => n.id === "a")).toMatchObject({ expires: true });
    expect(lastSaved().find((n) => n.id === "b")).not.toHaveProperty("expires");
    expect(localStorage.getItem("polyshim:notes:expire")).toBeNull();
  });

  it("pins a note", async () => {
    await open([note("a", "x")]);
    await userEvent.click(screen.getByRole("button", { name: "Pin" }));
    await waitFor(() => expect(lastSaved()[0].pinned).toBe(true));
    expect(screen.getByRole("button", { name: "Pin" })).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByRole("list", { name: "Saved notes" })).getByLabelText("Pinned")).toBeInTheDocument();
  });

  it("moves a deleted note to the Trash, and undoes it", async () => {
    await open([note("a", "first", { updated: 2 + Date.now() }), note("b", "second")]);
    expect(screen.queryByRole("button", { name: /^Trash/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Delete note" }));
    expect(titles()).toHaveLength(1);
    expect(editor().value).toBe("second");
    expect(screen.getByRole("status")).toHaveTextContent("Moved to the Trash");
    // Still in the file, marked deleted.
    await waitFor(() => expect(lastSaved().find((n) => n.id === "a")!.deleted).toBeTypeOf("number"));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(titles()).toHaveLength(2);
    expect(editor().value).toBe("first");
    await waitFor(() => expect(lastSaved().find((n) => n.id === "a")).not.toHaveProperty("deleted"));
  });

  it("shows the Trash, read only, and restores a note from it as it was", async () => {
    await open([note("a", "gone", { deleted: Date.now() - DAY, pinned: true }), note("b", "live")]);
    await userEvent.click(screen.getByRole("button", { name: "Trash, 1 note" }));
    expect(titles()).toEqual(["gone"]);
    expect(editor().value).toBe("gone");
    expect(editor()).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Note title")).toBeDisabled();
    expect(screen.getByRole("button", { name: /gone/ })).toHaveTextContent("6d left");
    expect(screen.queryByRole("radiogroup", { name: "Mode" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    // Back among the notes, on the note restored.
    expect(titles()).toEqual(["gone", "live"]);
    expect(editor().value).toBe("gone");
    expect(editor()).not.toHaveAttribute("readonly");
    // Nothing left in it: its button goes.
    await waitFor(() => expect(lastSaved().find((n) => n.id === "a")).toEqual(expect.not.objectContaining({ deleted: expect.anything() })));
    expect(lastSaved().find((n) => n.id === "a")!.pinned).toBe(true);
    expect(screen.queryByRole("button", { name: /^Trash/ })).toBeNull();
  });

  it("deletes a note for good from the Trash (undoable), and empties it once confirmed", async () => {
    await open([note("a", "one", { deleted: Date.now() - DAY }), note("b", "two", { deleted: Date.now() - 2 * DAY }), note("c", "live")]);
    await userEvent.click(screen.getByRole("button", { name: "Trash, 2 notes" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete forever" }));
    expect(titles()).toEqual(["two"]);
    expect(screen.getByRole("status")).toHaveTextContent("Deleted for good");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(titles()).toEqual(["one", "two"]);
    await userEvent.click(screen.getByRole("button", { name: "Empty Trash" }));
    // Nothing goes before it is confirmed.
    expect(titles()).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Empty Trash" }));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Delete 2 notes for good?");
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    // Emptied: back to the notes, not a blank page in the Trash.
    expect(titles()).toEqual(["live"]);
    expect(editor().value).toBe("live");
    await waitFor(() => expect(lastSaved().map((n) => n.id)).toEqual(["c"]));
  });

  it("takes text saved again from another tool out of the Trash", async () => {
    await open([note("a", "spec", { deleted: Date.now() - DAY }), note("b", "live")]);
    act(() => sendToTool("notes", "spec"));
    await waitFor(() => expect(editor().value).toBe("spec"));
    expect(titles()).toEqual(["spec", "live"]);
    expect(screen.queryByRole("button", { name: /^Trash/ })).toBeNull();
  });

  it("shows when a note was edited, never in the future", async () => {
    await open([note("a", "just edited", { updated: Date.now() + 30_000 }), note("b", "older", { updated: Date.now() - 2 * DAY })]);
    const list = screen.getByRole("list", { name: "Saved notes" });
    expect(within(list).getByRole("button", { name: /just edited/ })).toHaveTextContent("just now");
    expect(within(list).getByRole("button", { name: /older/ })).toHaveTextContent("2d");
  });

  it("drops an empty note when leaving it", async () => {
    await open([note("a", "keep")]);
    await userEvent.click(screen.getByRole("button", { name: "New note" }));
    fireEvent.change(editor(), { target: { value: "x" } });
    fireEvent.change(editor(), { target: { value: "" } });
    expect(titles()).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: /keep/ }));
    expect(titles()).toHaveLength(1);
  });

  it("searches notes, opening the first match when the open note isn't one", async () => {
    await open([note("a", "Bearer xyz"), note("b", "hello", { updated: Date.now() + 1 })]);
    expect(editor().value).toBe("hello");
    await userEvent.type(screen.getByLabelText("Search notes"), "XYZ");
    expect(titles()).toHaveLength(1);
    expect(editor().value).toBe("Bearer xyz");
    await userEvent.type(screen.getByLabelText("Search notes"), "nope");
    expect(screen.getByText(/No note has/)).toBeInTheDocument();
  });

  it("pastes the clipboard as a new note", async () => {
    await open();
    const user = userEvent.setup();
    await navigator.clipboard.writeText("from clipboard");
    await user.click(screen.getByRole("button", { name: "Paste as note" }));
    // Reading the clipboard is async.
    await waitFor(() => expect(editor().value).toBe("from clipboard"));
  });

  it("sends a note to the tool that reads it", async () => {
    await open([note("a", '{"a": 1}')]);
    const sent = vi.fn();
    const stop = onSendToTool(sent);
    await userEvent.click(screen.getByRole("button", { name: "Open in JSON" }));
    expect(sent).toHaveBeenCalledWith("json", true);
    stop();
  });

  it("sets a file it can't read aside and starts a new one", async () => {
    load.mockResolvedValue("{broken");
    setAside.mockResolvedValue("/data/notes-unreadable-1.json");
    render(<NotesView />);
    expect(await screen.findByText(/old one is kept at \/data\/notes-unreadable-1\.json/)).toBeInTheDocument();
    fireEvent.change(editor(), { target: { value: "x" } });
    await waitFor(() => expect(lastSaved()).toMatchObject([{ text: "x" }]));
  });

  it("doesn't save over a file it can't read nor set aside", async () => {
    load.mockResolvedValue("{broken");
    setAside.mockRejectedValue({ code: "storage", message: "notes: denied" });
    render(<NotesView />);
    expect(await screen.findByText(/can't be read/)).toBeInTheDocument();
    fireEvent.change(editor(), { target: { value: "x" } });
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(save).not.toHaveBeenCalled();
  });

  it("shows a failed save", async () => {
    await open();
    save.mockRejectedValue({ code: "storage", message: "notes: disk full" });
    fireEvent.change(editor(), { target: { value: "x" } });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Not saved: notes: disk full"));
  });

  it("goes through the notes with the keyboard", async () => {
    await open([note("a", "first", { updated: Date.now() + 2 }), note("b", "second", { updated: Date.now() + 1 }), note("c", "third")]);
    const search = screen.getByLabelText("Search notes");
    search.focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toHaveTextContent(/^first/);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(editor().value).toBe("third");
    await userEvent.keyboard("{ArrowDown}");
    expect(editor().value).toBe("third");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(document.activeElement).toBe(editor()));
    screen.getByRole("button", { name: /first/ }).focus();
    await userEvent.click(screen.getByRole("button", { name: /first/ }));
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(search);
  });

  it("keeps text saved from another tool, also while still loading", async () => {
    let finish: (text: string) => void = () => {};
    load.mockReturnValue(new Promise((r) => (finish = r)));
    render(<NotesView />);
    act(() => sendToTool("notes", "early", { open: false }));
    await act(async () => finish(serialize([note("a", "old", { updated: Date.now() - 1000 })])));
    expect(editor().value).toBe("early");
    act(() => sendToTool("notes", "later", { open: false }));
    act(() => sendToTool("notes", "early", { open: false }));
    expect(titles()).toEqual(["early", "later", "old"]);
    await waitFor(() => expect(lastSaved().map((n) => n.text).sort()).toEqual(["early", "later", "old"]));
  });

  it("keeps text that arrives after the file is read but before that shows", async () => {
    const file = Promise.resolve(serialize([note("a", "old", { updated: Date.now() - 1000 })]));
    load.mockReturnValue(file);
    render(<NotesView />);
    // Runs after the view's own `await` on the file (registered first), before React shows it.
    await act(async () => {
      await file.then(() => sendToTool("notes", "between", { open: false }));
    });
    expect(titles()).toEqual(["between", "old"]);
    await waitFor(() => expect(lastSaved().map((n) => n.text).sort()).toEqual(["between", "old"]));
  });

  it("names a note after its first line that says something, and renames it", async () => {
    await open([note("a", '{\n  "a": 1\n}'), note("b", "\n{\n}", { updated: Date.now() - 1000 })]);
    const title = screen.getByLabelText("Note title") as HTMLInputElement;
    expect(title.value).toBe('"a": 1');
    fireEvent.change(title, { target: { value: "Gateway config" } });
    expect(titles()[0]).toBe("Gateway config");
    // The name stays when the text changes.
    fireEvent.change(editor(), { target: { value: "[1]" } });
    expect(title.value).toBe("Gateway config");
    await waitFor(() => expect(lastSaved().find((n) => n.id === "a")!.title).toBe("Gateway config"));
    await userEvent.click(screen.getByRole("button", { name: /Untitled/ }));
    expect(title.value).toBe("");
    expect(titles()[1]).toBe("Untitled");
  });

  it("starts a note from a name typed first", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Note title"), { target: { value: "Later" } });
    expect(titles()).toEqual(["Later"]);
    expect(editor().value).toBe("");
  });

  it("keeps the note being edited in its place, and moves it up once left", async () => {
    await open([note("a", "first", { updated: Date.now() - 1000 }), note("b", "second", { updated: Date.now() - 2000 })]);
    await userEvent.click(screen.getByRole("button", { name: /^second/ }));
    fireEvent.change(editor(), { target: { value: "second, edited" } });
    expect(titles()).toEqual(["first", "second, edited"]);
    await userEvent.click(screen.getByRole("button", { name: /^first/ }));
    expect(titles()).toEqual(["second, edited", "first"]);
  });

  it("shows the line after the title, and when a note is about to go", async () => {
    await open([note("a", "title\n\n  body line", { updated: Date.now() - 6 * DAY, expires: true }), note("b", "text", { title: "Named" })]);
    const list = screen.getByRole("list", { name: "Saved notes" });
    expect(within(list).getByText("body line")).toBeInTheDocument();
    expect(within(list).getByText("text")).toBeInTheDocument();
    expect(within(list).getByText(/1d left/)).toBeInTheDocument();
    expect(within(list).getAllByText(/d left/)).toHaveLength(1);
  });

  it("shows a Markdown note's title and preview as they read", async () => {
    await open([note("a", "# Deploy\n- [ ] run **the** job")]);
    const list = screen.getByRole("list", { name: "Saved notes" });
    expect(within(list).getByText("Deploy")).toBeInTheDocument();
    expect(within(list).getByText("run the job")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Note title" })).toHaveValue("Deploy");
  });

  it("goes back to the first line as the title once a name is emptied and left", async () => {
    await open([note("a", "first line", { title: "Named" })]);
    const title = screen.getByRole("textbox", { name: "Note title" });
    await userEvent.clear(title);
    // Still empty while being typed.
    expect(title).toHaveValue("");
    fireEvent.blur(title);
    expect(title).toHaveValue("first line");
    await waitFor(() => expect(lastSaved()[0]).not.toHaveProperty("title"));
  });

  it("shows the size of the open note", async () => {
    await open([note("a", "one\ntwo")]);
    expect(screen.getByText("2 lines · 7 characters")).toBeInTheDocument();
  });

  it("saves what is left before the app quits", async () => {
    await open();
    fireEvent.change(editor(), { target: { value: "last words" } });
    expect(save).not.toHaveBeenCalled();
    await act(() => runBeforeQuit());
    expect(lastSaved()).toMatchObject([{ text: "last words" }]);
  });

  it("says Saved only once every write has ended", async () => {
    await open();
    let finish: () => void = () => {};
    save.mockReturnValueOnce(new Promise((r) => (finish = r)));
    fireEvent.change(editor(), { target: { value: "a" } });
    await act(() => {
      void runBeforeQuit();
    });
    fireEvent.change(editor(), { target: { value: "ab" } });
    await act(() => {
      void runBeforeQuit();
    });
    await act(async () => finish());
    expect(save).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved"));
    expect(lastSaved()).toMatchObject([{ text: "ab" }]);
  });

  it("deletes the focused note with ⌫ in the list, and ⌘Z brings it back", async () => {
    await open([note("a", "first", { updated: Date.now() + 1 }), note("b", "second")]);
    screen.getByRole("button", { name: /first/ }).focus();
    await userEvent.keyboard("{Backspace}");
    expect(titles()).toEqual(["second"]);
    expect(editor().value).toBe("second");
    await waitFor(() => expect(document.activeElement).toHaveTextContent(/^second/));
    await userEvent.keyboard("{Meta>}z{/Meta}");
    expect(titles()).toEqual(["first", "second"]);
  });

  it("has shortcuts for a new note, pasting and searching", async () => {
    await open([note("a", "kept")]);
    const user = userEvent.setup();
    await user.keyboard("{Meta>}f{/Meta}");
    expect(document.activeElement).toBe(screen.getByLabelText("Search notes"));
    await user.keyboard("{Meta>}n{/Meta}");
    await waitFor(() => expect(document.activeElement).toBe(editor()));
    expect(editor().value).toBe("");
    await navigator.clipboard.writeText("pasted");
    await user.keyboard("{Meta>}{Shift>}v{/Shift}{/Meta}");
    await waitFor(() => expect(editor().value).toBe("pasted"));
    expect(titles()).toEqual(["pasted", "kept"]);
  });

  it("keeps a note in its mode: nothing changes it while typing", async () => {
    await open([note("a", "plain", { language: "text" })]);
    fireEvent.change(editor(), { target: { value: "plain **now bold** {}" } });
    expect(editor()).toHaveAttribute("data-language", "text");
    expect(screen.getByRole("radio", { name: "Text" })).toHaveAttribute("aria-checked", "true");
  });

  it("starts a typed note as plain text, and a pasted one in the mode its text looks like", async () => {
    await open();
    fireEvent.change(editor(), { target: { value: "{" } });
    expect(editor()).toHaveAttribute("data-language", "text");
    fireEvent.click(screen.getByRole("button", { name: "New note" }));
    await waitFor(() => expect(editor().value).toBe(""));
    fireEvent.paste(editor());
    fireEvent.change(editor(), { target: { value: '{"a": 1}' } });
    expect(editor()).toHaveAttribute("data-language", "json");
    expect(screen.getByRole("radio", { name: "Code" })).toHaveAttribute("aria-checked", "true");
  });

  it("guesses no mode for typing that follows a paste that changed nothing", async () => {
    await open([note("a", "x")]);
    fireEvent.click(screen.getByRole("button", { name: "New note" }));
    await waitFor(() => expect(editor().value).toBe(""));
    fireEvent.paste(editor());
    await new Promise((r) => requestAnimationFrame(r));
    fireEvent.change(editor(), { target: { value: "# todo" } });
    expect(editor()).toHaveAttribute("data-language", "text");
  });

  it("opens the JSON commands (⇧⌘P) in a Text note only on a selection", async () => {
    await open([note("a", "plain words")]);
    fireEvent.keyDown(window, { key: "P", metaKey: true, shiftKey: true });
    expect(screen.queryByRole("dialog", { name: "Note commands" })).not.toBeInTheDocument();
    // Nor is it ⌘P. It says how to get them, until the next edit.
    expect(screen.queryByRole("dialog", { name: "Open a note" })).not.toBeInTheDocument();
    expect(screen.getByText("Commands (⇧⌘P) work on JSON: select the JSON in this note, or switch it to Code.")).toBeInTheDocument();
    fireEvent.change(editor(), { target: { value: "plain words!" } });
    expect(screen.queryByText(/^Commands \(⇧⌘P\)/)).toBeNull();
    // Or until closed.
    fireEvent.keyDown(window, { key: "P", metaKey: true, shiftKey: true });
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/^Commands \(⇧⌘P\)/)).toBeNull();
  });

  it("switches a note between Text, Markdown and Code (in a language), without it counting as an edit", async () => {
    const updated = Date.now() - DAY;
    await open([note("a", '{"a": 1}', { updated, language: "text" })]);
    expect(screen.queryByRole("combobox", { name: "Language" })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Code" }));
    // The language the text looks like.
    expect(editor()).toHaveAttribute("data-language", "json");
    const menu = screen.getByRole("combobox", { name: "Language" });
    expect(within(menu).getAllByRole("option").map((o) => o.textContent)).toEqual(["JS / TS", "JSON", "Shell", "PowerShell"]);
    await userEvent.selectOptions(menu, "shell");
    expect(editor()).toHaveAttribute("data-language", "shell");
    await userEvent.click(screen.getByRole("radio", { name: "Markdown" }));
    expect(await screen.findByLabelText("Note text")).toHaveAttribute("data-language", "markdown");
    await waitFor(() => expect(lastSaved()[0]).toMatchObject({ language: "markdown", updated }));
  });

  it("wraps long lines or not, from the text settings, and remembers it", async () => {
    localStorage.removeItem("polyshim:notes:wrap");
    await open([note("a", "x")]);
    await userEvent.click(screen.getByRole("button", { name: "Text settings" }));
    const lines = screen.getByRole("radiogroup", { name: "Line wrap" });
    expect(within(lines).getByRole("radio", { name: "On" })).toHaveAttribute("aria-checked", "true");
    expect(editor()).toHaveAttribute("data-wrap", "true");
    await userEvent.click(within(lines).getByRole("radio", { name: "Off" }));
    expect(editor()).toHaveAttribute("data-wrap", "false");
    expect(localStorage.getItem("polyshim:notes:wrap")).toBe("off");
  });

  it("has no line wrap in a Markdown note: it always wraps, as a document", async () => {
    await open([note("a", "# Title", { language: "markdown" })]);
    await userEvent.click(screen.getByRole("button", { name: "Text settings" }));
    expect(screen.getByRole("radiogroup", { name: "Font" })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Line wrap" })).not.toBeInTheDocument();
  });

  it("formats the note's JSON from ⇧⌘P", async () => {
    vi.mocked(formatJson).mockResolvedValue({ output: '{\n  "a": 1\n}' });
    await open([note("a", '{"a":1}')]);
    fireEvent.keyDown(window, { key: "P", metaKey: true, shiftKey: true });
    const palette = screen.getByRole("dialog", { name: "Note commands" });
    expect(within(palette).getByText("On the whole note")).toBeInTheDocument();
    await userEvent.type(within(palette).getByRole("combobox", { name: "Command" }), "format");
    expect(within(palette).getAllByRole("option").map((o) => o.textContent)).toEqual(["JSONFormat", "JSONFormat with keys sorted A→Z"]);
    await userEvent.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(editor().value).toBe('{\n  "a": 1\n}'));
    await waitFor(() => expect(lastSaved()[0].text).toBe('{\n  "a": 1\n}'));
  });

  it("says why a command failed, from the Commands button, and leaves the note as it was", async () => {
    vi.mocked(formatJson).mockRejectedValue({ code: "invalidJson", message: "expected value at line 1 column 2" });
    await open([note("a", "{x", { language: "json" })]);
    await userEvent.click(screen.getByRole("button", { name: "Commands" }));
    await userEvent.type(screen.getByRole("combobox", { name: "Command" }), "minify{Enter}");
    expect(await screen.findByText("JSON: Minify: expected value at line 1 column 2")).toBeInTheDocument();
    expect(editor().value).toBe("{x");
    // Gone once the note is edited.
    fireEvent.change(editor(), { target: { value: "{}" } });
    expect(screen.queryByText(/^JSON: /)).toBeNull();
  });

  it("says nothing on another note about a command that ended after it was opened", async () => {
    let fail: (e: unknown) => void = () => {};
    vi.mocked(formatJson).mockReturnValue(new Promise((_, reject) => (fail = reject)));
    await open([note("a", "{x", { language: "json" }), note("b", "other", { updated: Date.now() - 1000 })]);
    await userEvent.click(screen.getByRole("button", { name: "Commands" }));
    await userEvent.type(screen.getByRole("combobox", { name: "Command" }), "minify{Enter}");
    await userEvent.click(screen.getByRole("button", { name: /^other/ }));
    await act(async () => fail({ code: "invalidJson", message: "expected value" }));
    expect(screen.queryByText(/^JSON: /)).toBeNull();
  });

  it("hides the notes list with ⌥⌘B or its button, leaving a button with the count in the note's head, and remembers it", async () => {
    localStorage.removeItem("polyshim:notes:list");
    await open([note("a", "x"), note("b", "y")]);
    // The button is the list's own, not the tool header's.
    const listPane = screen.getByRole("region", { name: "Notes" });
    await userEvent.click(within(listPane).getByRole("button", { name: "Hide the notes list" }));
    expect(screen.queryByRole("list", { name: "Saved notes" })).toBeNull();
    expect(editor().value).toBe("x");
    expect(localStorage.getItem("polyshim:notes:list")).toBe("off");
    // What stays, in the note's head: how many notes, and the way back to the list.
    expect(screen.queryByRole("region", { name: "Notes" })).toBeNull();
    const show = within(screen.getByRole("region", { name: "Note" })).getByRole("button", { name: "Show the notes list" });
    expect(show).toHaveTextContent("2");
    expect(show).toHaveAttribute("title", expect.stringContaining("2 notes"));
    await userEvent.click(show);
    expect(screen.getByRole("list", { name: "Saved notes" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show the notes list" })).toBeNull();
    expect(localStorage.getItem("polyshim:notes:list")).toBe("on");
    fireEvent.keyDown(window, { key: "∫", code: "KeyB", altKey: true, metaKey: true });
    expect(screen.getByRole("button", { name: "Show the notes list" })).toBeInTheDocument();
    localStorage.removeItem("polyshim:notes:list");
  });

  it("opens a note found with ⌘P, by its title or text", async () => {
    await open([note("a", "deploy steps\nrun the job", { updated: Date.now() + 1 }), note("b", "token\nexpires at noon", { pinned: true })]);
    fireEvent.keyDown(window, { key: "p", metaKey: true });
    const quick = screen.getByRole("dialog", { name: "Open a note" });
    // Pinned first, as in the list.
    expect(within(quick).getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringMatching(/^tokenexpires at noon/), expect.stringMatching(/^deploy stepsrun the job/)]);
    await userEvent.type(within(quick).getByRole("combobox", { name: "Note" }), "job");
    expect(within(quick).getByRole("option")).toHaveTextContent("run the job");
    await userEvent.keyboard("{Enter}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(editor().value).toBe("deploy steps\nrun the job");
  });

  it("opens Quick Open with ⌘F while the list is hidden", async () => {
    localStorage.setItem("polyshim:notes:list", "off");
    await open([note("a", "x")]);
    fireEvent.keyDown(window, { key: "f", metaKey: true });
    expect(screen.getByRole("dialog", { name: "Open a note" })).toBeInTheDocument();
    localStorage.removeItem("polyshim:notes:list");
  });

  it("has commands only in Code", async () => {
    await open([note("a", "x", { language: "text" })]);
    expect(screen.queryByRole("button", { name: "Commands" })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Code" }));
    expect(screen.getByRole("button", { name: "Commands" })).toBeInTheDocument();
  });

  it("writes a Markdown note in the document editor, the same note text", async () => {
    await open([note("a", "# Title", { language: "markdown" })]);
    expect(editor()).toHaveAttribute("data-language", "markdown");
    fireEvent.change(editor(), { target: { value: "# Title\n\nmore" } });
    await waitFor(() => expect(lastSaved()[0]).toMatchObject({ text: "# Title\n\nmore", language: "markdown" }));
  });

  it("shows a Markdown note as raw Markdown from the View switch, the same note, and remembers it", async () => {
    await open([note("a", "# Title", { language: "markdown" }), note("b", "plain")]);
    const view = () => screen.queryByRole("radiogroup", { name: "Markdown view" });
    expect(view()).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Preview" })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("radio", { name: "Raw" }));
    // The text as written, in the code editor, wrapped, in a fixed-width font.
    expect(editor()).toHaveAttribute("data-language", "text");
    expect(editor()).toHaveAttribute("data-wrap", "true");
    expect(editor()).toHaveValue("# Title");
    expect(JSON.parse(editor().getAttribute("data-typography")!).font).toBe("mono");
    fireEvent.change(editor(), { target: { value: "# Title\n\n**more**" } });
    await waitFor(() => expect(lastSaved()[0]).toMatchObject({ text: "# Title\n\n**more**", language: "markdown" }));
    expect(localStorage.getItem("polyshim:notes:raw")).toBe("on");
    // Only Markdown notes have it.
    await userEvent.click(screen.getByText("plain"));
    expect(view()).not.toBeInTheDocument();
  });

  it("changes the notes' text from the Text button and ⌘+ / ⌘− / ⌘0, and remembers it", async () => {
    localStorage.removeItem("polyshim:notes:text");
    await open([note("a", "# Title")]);
    const typography = () => JSON.parse(editor().dataset.typography!);
    // Markdown: a proportional font, until one is picked, a step larger than the size set (12).
    expect(typography()).toEqual({ font: "sans", size: 15, lineHeight: 1.65 });
    await userEvent.click(screen.getByRole("button", { name: "Text settings" }));
    const panel = screen.getByRole("group", { name: "Text settings" });
    await userEvent.click(within(panel).getByRole("radio", { name: "Mono" }));
    await userEvent.click(within(panel).getByRole("button", { name: "Larger" }));
    await userEvent.click(within(panel).getByRole("radio", { name: "Relaxed" }));
    expect(typography()).toEqual({ font: "mono", size: 16, lineHeight: 1.9 });
    fireEvent.keyDown(window, { key: "=", metaKey: true });
    expect(typography().size).toBe(17);
    fireEvent.keyDown(window, { key: "0", metaKey: true });
    expect(typography().size).toBe(15);
    expect(JSON.parse(localStorage.getItem("polyshim:notes:text")!)).toEqual({ font: "mono", size: 12, spacing: "relaxed" });
    // Closed by a click elsewhere.
    await userEvent.click(editor());
    expect(screen.queryByRole("group", { name: "Text settings" })).toBeNull();
    localStorage.removeItem("polyshim:notes:text");
  });

  it("starts the editor afresh for each note, but not for one typed into the blank editor", async () => {
    await open([note("a", "first", { updated: Date.now() + 1 }), note("b", "second")]);
    const first = editor();
    await userEvent.click(screen.getByRole("button", { name: /^second/ }));
    expect(editor()).not.toBe(first);
    await userEvent.click(screen.getByRole("button", { name: "New note" }));
    const blank = editor();
    fireEvent.change(blank, { target: { value: "x" } });
    expect(editor()).toBe(blank);
  });

  it("marks what was searched for, in the list and in the note", async () => {
    await open([note("a", "title\nsome line\n  the token is HERE abc"), note("b", "token in title", { updated: Date.now() + 1 })]);
    await userEvent.type(screen.getByLabelText("Search notes"), "here");
    const list = screen.getByRole("list", { name: "Saved notes" });
    expect([...list.querySelectorAll("mark")].map((m) => m.textContent)).toEqual(["HERE"]);
    expect(within(list).getByText(/the token is/)).toBeInTheDocument();
    expect(editor()).toHaveAttribute("data-highlight", "here");
  });
});
