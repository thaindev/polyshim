import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/react";
import MarkdownEditor from "./MarkdownEditor";

const TYPOGRAPHY = { font: "sans", size: 12, lineHeight: 1.5 } as const;
const NOTE = '# Deploy\n\nrun **the** job\n\n- [ ] rotate it\n\n```json\n{"a": 1}\n```';

function open(value = NOTE, onChange = vi.fn()) {
  const view = render(<MarkdownEditor label="Note text" value={value} onChange={onChange} typography={TYPOGRAPHY} />);
  return { ...view, onChange, doc: () => screen.getByLabelText("Note text") };
}

describe("MarkdownEditor", () => {
  it("shows the Markdown as a document: a heading, bold, a task, a code block with its language", async () => {
    const { doc } = open();
    await waitFor(() => expect(doc().querySelector("h1")).toHaveTextContent("Deploy"));
    expect(doc().querySelector("strong")).toHaveTextContent("the");
    expect(doc().querySelector('ul[data-type="taskList"] input[type="checkbox"]')).not.toBeChecked();
    expect(screen.getByRole("combobox", { name: "Code block language" })).toHaveValue("json");
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
    // Nothing of Markdown's marks is on screen.
    expect(doc().querySelector("h1")?.textContent).toBe("Deploy");
    expect(doc().querySelector("p")?.textContent).toBe("run the job");
    expect(doc().querySelector("pre")?.textContent).toBe('{"a": 1}');
  });

  it("gives out Markdown when changed from the toolbar, and nothing when only opened", async () => {
    const { doc, onChange } = open("first line");
    await waitFor(() => expect(doc()).toHaveTextContent("first line"));
    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      fireEvent.focus(doc());
    });
    fireEvent.click(screen.getByRole("button", { name: "Task" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("- [ ] first line"));
    expect(screen.getByRole("button", { name: "Task" })).toHaveAttribute("aria-pressed", "true");
  });

  it("turns a paragraph into a heading from the text style menu", async () => {
    const { onChange } = open("Title");
    fireEvent.change(screen.getByRole("combobox", { name: "Text style" }), { target: { value: "2" } });
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("## Title"));
  });

  it("shows text changed from outside, without giving it out again", async () => {
    const { doc, onChange, rerender } = open("one");
    rerender(<MarkdownEditor label="Note text" value="## two" onChange={onChange} typography={TYPOGRAPHY} />);
    await waitFor(() => expect(doc().querySelector("h2")).toHaveTextContent("two"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("finds in the note with ⌘F, goes through the matches, and replaces them", async () => {
    const { doc, onChange } = open("deploy the job\n\nthen deploy **again**");
    await waitFor(() => expect(doc()).toHaveTextContent("deploy the job"));
    fireEvent.keyDown(doc(), { key: "f", metaKey: true });
    const find = await screen.findByRole("textbox", { name: "Find" });
    fireEvent.change(find, { target: { value: "DEPLOY" } });
    expect(doc().querySelectorAll(".find-match")).toHaveLength(2);
    expect(screen.getByText("– of 2")).toBeInTheDocument();
    fireEvent.keyDown(find, { key: "Enter" });
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(doc().querySelector(".find-current")).toHaveTextContent("deploy");
    fireEvent.keyDown(find, { key: "Enter" });
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Replace" }), { target: { value: "ship" } });
    fireEvent.click(screen.getByRole("button", { name: "Replace all" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("ship the job\n\nthen ship **again**"));
    expect(screen.getByText("No results")).toBeInTheDocument();
    // Esc closes it; nothing is marked then.
    fireEvent.keyDown(find, { key: "Escape" });
    expect(screen.queryByRole("search")).not.toBeInTheDocument();
    expect(doc().querySelectorAll(".find-match")).toHaveLength(0);
  });

  it("marks what the notes list searches for", async () => {
    render(<MarkdownEditor label="Note text" value="a token and a TOKEN" onChange={vi.fn()} typography={TYPOGRAPHY} highlight="token" />);
    await waitFor(() => expect(screen.getByLabelText("Note text").querySelectorAll(".find-match")).toHaveLength(2));
  });

  it("copies Markdown, and the code alone from inside a code block", async () => {
    const { doc } = open();
    await waitFor(() => expect(doc().querySelector("h1")).toBeInTheDocument());
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    const copied = (from: number, to: number) => {
      const { state } = editor.view;
      const slice = state.doc.slice(from, to);
      return editor.view.someProp("clipboardTextSerializer", (f) => f(slice, editor.view));
    };
    const { doc: pm } = editor.state;
    expect(copied(0, pm.content.size)).toBe(NOTE);
    // Inside the code block (its text starts one after the block).
    let codeAt = 0;
    pm.descendants((n, pos) => {
      if (n.type.name === "codeBlock") codeAt = pos + 1;
    });
    expect(copied(codeAt, codeAt + 4)).toBe('{"a"');
  });

  it("says before the first edit when Markdown would write the note differently, and can go back", async () => {
    const go = vi.fn();
    const onChange = vi.fn();
    render(<MarkdownEditor label="Note text" value={"* item with _emphasis_ and <b>html</b>"} onChange={onChange} typography={TYPOGRAPHY} back={{ label: "Code", go }} />);
    expect(await screen.findByRole("status")).toHaveTextContent("Editing saves this note as Markdown");
    fireEvent.click(screen.getByRole("button", { name: "Back to Code" }));
    expect(go).toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    // Once edited, it is Markdown: nothing more to say.
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("says nothing for a note Markdown writes as it is", async () => {
    const { doc } = open();
    await waitFor(() => expect(doc().querySelector("h1")).toBeInTheDocument());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
