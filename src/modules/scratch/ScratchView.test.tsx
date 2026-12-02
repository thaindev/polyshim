import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CodeEditorProps } from "../../shared/ui/code/CodeEditor";
import { runBeforeQuit } from "../../shared/lib/beforeQuit";
import { onSendToTool, sendToTool } from "../../shared/lib/handoff";
import ScratchView from "./ScratchView";
import { loadNotesFile, saveNotesFile, setAsideNotesFile } from "./api";
import { type Note, serialize } from "./model/notes";

// CodeMirror is tested on its own; here a textarea stands in, showing what it was given.
vi.mock("../../shared/ui/code/CodeEditor", () => ({
  CodeEditor: (p: CodeEditorProps) => (
    <textarea aria-label={p.label} data-language={p.language} data-highlight={p.highlight} value={p.value} onChange={(e) => p.onChange?.(e.target.value)} />
  ),
}));
vi.mock("./api", () => ({ loadNotesFile: vi.fn(), saveNotesFile: vi.fn(), setAsideNotesFile: vi.fn() }));

const load = vi.mocked(loadNotesFile);
const save = vi.mocked(saveNotesFile);
const setAside = vi.mocked(setAsideNotesFile);
const DAY = 24 * 60 * 60 * 1000;
const note = (id: string, text: string, patch: Partial<Note> = {}): Note => ({ id, text, created: Date.now(), updated: Date.now(), pinned: false, ...patch });
/** The notes in the last save. */
const lastSaved = (): Note[] => JSON.parse(save.mock.calls.at(-1)![0]).notes;
const titles = () => within(screen.getByRole("list", { name: "Saved notes" })).queryAllByRole("button").map((b) => b.querySelector("span")!.textContent);
const editor = () => screen.getByLabelText("Note text") as HTMLTextAreaElement;

async function open(notes: Note[] = []) {
  load.mockResolvedValue(notes.length ? serialize(notes) : "");
  render(<ScratchView />);
  await screen.findByLabelText("Note text");
}

describe("ScratchView", () => {
  beforeEach(() => {
    load.mockReset();
    save.mockReset();
    save.mockResolvedValue();
    setAside.mockReset();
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

  it("drops expired notes when loading and says so", async () => {
    await open([note("a", "old", { updated: Date.now() - 8 * DAY }), note("b", "fresh")]);
    expect(titles()).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("Removed 1 note not edited for 7 days");
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(lastSaved().map((n) => n.id)).toEqual(["b"]);
  });

  it("pins a note", async () => {
    await open([note("a", "x")]);
    await userEvent.click(screen.getByRole("button", { name: "Pin" }));
    await waitFor(() => expect(lastSaved()[0].pinned).toBe(true));
    expect(screen.getByRole("button", { name: "Pin" })).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByRole("list", { name: "Saved notes" })).getByLabelText("Pinned")).toBeInTheDocument();
  });

  it("deletes a note, and undoes it", async () => {
    await open([note("a", "first", { updated: 2 + Date.now() }), note("b", "second")]);
    await userEvent.click(screen.getByRole("button", { name: "Delete note" }));
    expect(titles()).toHaveLength(1);
    expect(editor().value).toBe("second");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(titles()).toHaveLength(2);
    await waitFor(() => expect(lastSaved()).toHaveLength(2));
  });

  it("deletes every unpinned note at once", async () => {
    await open([note("a", "one"), note("b", "two"), note("c", "pinned", { pinned: true })]);
    await userEvent.click(screen.getByRole("button", { name: "Clear unpinned" }));
    expect(screen.getByText("Deleted 2 unpinned notes")).toBeInTheDocument();
    await waitFor(() => expect(lastSaved().map((n) => n.id)).toEqual(["c"]));
  });

  it("drops an empty note when leaving it", async () => {
    await open([note("a", "keep")]);
    await userEvent.click(screen.getByRole("button", { name: "New" }));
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
    render(<ScratchView />);
    expect(await screen.findByText(/old one is kept at \/data\/notes-unreadable-1\.json/)).toBeInTheDocument();
    fireEvent.change(editor(), { target: { value: "x" } });
    await waitFor(() => expect(lastSaved()).toMatchObject([{ text: "x" }]));
  });

  it("doesn't save over a file it can't read nor set aside", async () => {
    load.mockResolvedValue("{broken");
    setAside.mockRejectedValue({ code: "storage", message: "notes: denied" });
    render(<ScratchView />);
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
    render(<ScratchView />);
    act(() => sendToTool("scratch", "early", { open: false }));
    await act(async () => finish(serialize([note("a", "old", { updated: Date.now() - 1000 })])));
    expect(editor().value).toBe("early");
    act(() => sendToTool("scratch", "later", { open: false }));
    act(() => sendToTool("scratch", "early", { open: false }));
    expect(titles()).toEqual(["early", "later", "old"]);
    await waitFor(() => expect(lastSaved().map((n) => n.text).sort()).toEqual(["early", "later", "old"]));
  });

  it("shows what each note is", async () => {
    await open([note("a", '{"a":1}'), note("b", "https://a.com/x"), note("c", "curl https://a.com"), note("d", "text")]);
    const list = screen.getByRole("list", { name: "Saved notes" });
    for (const kind of ["JSON", "URL Parser", "cURL", "Text"]) expect(within(list).getByLabelText(kind)).toBeInTheDocument();
  });

  it("names a note after its first line, and renames it", async () => {
    await open([note("a", '{\n  "a": 1\n}'), note("b", "\nno first line", { updated: Date.now() - 1000 })]);
    const title = screen.getByLabelText("Note title") as HTMLInputElement;
    expect(title.value).toBe("{");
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
    await userEvent.click(screen.getByRole("button", { name: /^Textsecond/ }));
    fireEvent.change(editor(), { target: { value: "second, edited" } });
    expect(titles()).toEqual(["first", "second, edited"]);
    await userEvent.click(screen.getByRole("button", { name: /^Textfirst/ }));
    expect(titles()).toEqual(["second, edited", "first"]);
  });

  it("shows the line after the title, and when a note is about to go", async () => {
    await open([note("a", "title\n\n  body line", { updated: Date.now() - 6 * DAY }), note("b", "text", { title: "Named" })]);
    const list = screen.getByRole("list", { name: "Saved notes" });
    expect(within(list).getByText("body line")).toBeInTheDocument();
    expect(within(list).getByText("text")).toBeInTheDocument();
    expect(within(list).getAllByText(/d left/)).toHaveLength(1);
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

  it("colors the note by what it is", async () => {
    await open([note("a", "plain")]);
    expect(editor()).toHaveAttribute("data-language", "text");
    fireEvent.change(editor(), { target: { value: '{"a": 1}' } });
    expect(editor()).toHaveAttribute("data-language", "json");
    fireEvent.change(editor(), { target: { value: "curl https://a.com" } });
    expect(editor()).toHaveAttribute("data-language", "shell");
  });

  it("starts the editor afresh for each note, but not for one typed into the blank editor", async () => {
    await open([note("a", "first", { updated: Date.now() + 1 }), note("b", "second")]);
    const first = editor();
    await userEvent.click(screen.getByRole("button", { name: /^Textsecond/ }));
    expect(editor()).not.toBe(first);
    await userEvent.click(screen.getByRole("button", { name: "New" }));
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
