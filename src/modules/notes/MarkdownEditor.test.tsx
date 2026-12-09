import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/react";
import MarkdownEditor from "./MarkdownEditor";

const openUrl = vi.hoisted(() => vi.fn(async (_url: string) => undefined));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));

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

  it("copies the text without Markdown's marks, and the code alone from inside a code block", async () => {
    const { doc } = open();
    await waitFor(() => expect(doc().querySelector("h1")).toBeInTheDocument());
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    const copied = (from: number, to: number) => {
      const { state } = editor.view;
      const slice = state.doc.slice(from, to, true);
      return editor.view.someProp("clipboardTextSerializer", (f) => f(slice, editor.view));
    };
    const { doc: pm } = editor.state;
    expect(copied(0, pm.content.size)).toBe('Deploy\nrun the job\nrotate it\n{"a": 1}');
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

  it("writes &, < and > as they are, but where Markdown would read them as HTML or an entity", async () => {
    const md = "## A & B: 1 < 2 > 0\n\nAT&T, `a &amp; b`, &amp;lt; and &lt;b&gt;\n\n| x & y |\n| --- |\n| <tag> |";
    const { doc } = open(md);
    await waitFor(() => expect(doc().querySelector("table")).toBeInTheDocument());
    expect(doc().querySelector("h2")).toHaveTextContent("A & B: 1 < 2 > 0");
    // "&amp;lt;" is the text "&lt;"; "&lt;b&gt;" the text "<b>".
    expect(doc().querySelector("p")).toHaveTextContent("AT&T, a &amp; b, &lt; and <b>");
    const written = (doc() as HTMLElement & { editor: Editor }).editor.getMarkdown();
    expect(written).toContain("## A & B: 1 < 2 > 0");
    expect(written).toContain("AT&T, `a &amp; b`, &amp;lt; and &lt;b>");
    expect(written).toContain("| x & y |\n| --- |\n| &lt;tag> |");
  });

  it("says nothing for a note Markdown writes as it is", async () => {
    const { doc } = open();
    await waitFor(() => expect(doc().querySelector("h1")).toBeInTheDocument());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  const TABLE = "| # | Screen | Waits on |\n| --- | --- | :---: |\n| 1 | Try Service | **BE** |\n| 2 | Detail | `FE` |";

  it("shows a table, and writes it back as the same Markdown", async () => {
    const { doc } = open(`Intro\n\n${TABLE}\n\nAfter`);
    await waitFor(() => expect(doc().querySelector("table")).toBeInTheDocument());
    expect([...doc().querySelectorAll("th")].map((c) => c.textContent)).toEqual(["#", "Screen", "Waits on"]);
    expect(doc().querySelectorAll("tr")).toHaveLength(3);
    expect(doc().querySelector("td strong")).toHaveTextContent("BE");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    expect(editor.getMarkdown()).toContain("| 1 | Try Service | **BE** |");
    expect(editor.getMarkdown()).toBe(`Intro\n\n${TABLE}\n\nAfter`);
  });

  it("copies a table's text: one cell's as it reads, across cells split by tabs and lines", async () => {
    const { doc } = open(TABLE);
    await waitFor(() => expect(doc().querySelector("table")).toBeInTheDocument());
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    // As copying slices a selection: with the nodes it is in.
    const copied = (from: number, to: number) => {
      const slice = editor.state.doc.slice(from, to, true);
      return editor.view.someProp("clipboardTextSerializer", (f) => f(slice, editor.view));
    };
    const at = (text: string) => {
      let pos = -1;
      editor.state.doc.descendants((n, p) => {
        if (pos < 0 && n.isText && n.text?.includes(text)) pos = p + n.text.indexOf(text);
      });
      return pos;
    };
    const from = at("Try Service");
    expect(copied(from, from + "Try Service".length)).toBe("Try Service");
    expect(copied(at("BE"), at("BE") + 2)).toBe("BE");
    // From one cell into the next row's: the cells between, as a spreadsheet takes them.
    expect(copied(from, at("Detail") + 6)).toBe("Try Service\tBE\n2\tDetail");
    expect(copied(0, editor.state.doc.content.size)).toBe("#\tScreen\tWaits on\n1\tTry Service\tBE\n2\tDetail\tFE");
  });

  it("takes lines pasted in as a paragraph each, so a quote put on one takes that line", async () => {
    const { doc, onChange } = open("start");
    await waitFor(() => expect(doc()).toHaveTextContent("start"));
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    act(() => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });
    const data = { getData: (type: string) => (type === "text/plain" ? "\n#: 1\n     Đang trùng: x\n     Ở đâu: y" : "") };
    fireEvent.paste(doc(), { clipboardData: data });
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("start\n\n#: 1\n\nĐang trùng: x\n\nỞ đâu: y"));
    act(() => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 3);
    });
    fireEvent.click(screen.getByRole("button", { name: "Quote" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("start\n\n#: 1\n\nĐang trùng: x\n\n> Ở đâu: y"));
  });

  it("reads a long paragraph quickly (a big JSON switched to Markdown), the same as a short one", async () => {
    const { doc } = open("x");
    await waitFor(() => expect(doc()).toHaveTextContent("x"));
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    // Marks, entities and HTML read as before.
    expect(editor.markdown!.parse('a **b** `c` &amp; d_e <b>f</b> "g" <u>h</u> www.example.com me@example.com')).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "a " },
            { type: "text", text: "b", marks: [{ type: "bold" }] },
            { type: "text", text: " " },
            { type: "text", text: "c", marks: [{ type: "code" }] },
            { type: "text", text: ' & d_e ' },
            { type: "text", text: "f", marks: [{ type: "bold" }] },
            { type: "text", text: ' "g" ' },
            { type: "text", text: "h", marks: [{ type: "underline" }] },
            { type: "text", text: " " },
            { type: "text", text: "www.example.com", marks: [{ type: "link", attrs: expect.objectContaining({ href: "http://www.example.com" }) }] },
            { type: "text", text: " " },
            { type: "text", text: "me@example.com", marks: [{ type: "link", attrs: expect.objectContaining({ href: "mailto:me@example.com" }) }] },
          ],
        },
      ],
    });
    // ~500 KB in one paragraph, read by marked in tens of thousands of pieces (it took seconds).
    const big = Array.from({ length: 10000 }, (_, i) => `  "key_${i}": "value <${i}> & *more*",`).join("\n");
    const start = performance.now();
    const read = editor.markdown!.parse(big);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(read.content).toHaveLength(1);
  });

  it("keeps a table pasted in as Markdown", async () => {
    const { doc, onChange } = open("x");
    await waitFor(() => expect(doc()).toHaveTextContent("x"));
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    act(() => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });
    const data = { getData: (type: string) => (type === "text/plain" ? `## Review\n\n${TABLE}` : "") };
    fireEvent.paste(doc(), { clipboardData: data });
    await waitFor(() => expect(doc().querySelector("table")).toBeInTheDocument());
    expect(onChange.mock.lastCall?.[0]).toContain("| 2 | Detail | `FE` |");
  });

  it("inserts a table from the toolbar, and adds and deletes rows and columns in it", async () => {
    const { doc, onChange } = open("");
    await waitFor(() => expect(doc()).toBeInTheDocument());
    const table = () => screen.getByRole("button", { name: "Table" });
    fireEvent.click(table());
    await waitFor(() => expect(doc().querySelectorAll("tr")).toHaveLength(3));
    expect(doc().querySelectorAll("th")).toHaveLength(3);
    // In a table, the button opens its menu (and inserts no other table); an item closes it.
    const menu = (item: string) => {
      fireEvent.click(table());
      fireEvent.click(screen.getByRole("button", { name: item }));
      expect(screen.queryByRole("group", { name: "Table" })).not.toBeInTheDocument();
    };
    menu("Add row below");
    expect(doc().querySelectorAll("tr")).toHaveLength(4);
    expect(doc().querySelectorAll("table")).toHaveLength(1);
    menu("Add column after");
    expect(doc().querySelectorAll("th")).toHaveLength(4);
    menu("Delete column");
    expect(doc().querySelectorAll("th")).toHaveLength(3);
    menu("Delete row");
    expect(doc().querySelectorAll("tr")).toHaveLength(3);
    await waitFor(() => expect(onChange.mock.lastCall?.[0]).toMatch(/^\|.*\|\n\| -/));
    // Esc closes the menu.
    fireEvent.click(table());
    expect(screen.getByRole("group", { name: "Table" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Table" })).not.toBeInTheDocument();
    menu("Delete table");
    expect(doc().querySelector("table")).not.toBeInTheDocument();
    expect(table()).toHaveAttribute("aria-pressed", "false");
  });

  it("shows an image, and writes it back as Markdown", async () => {
    const md = "See ![diagram](https://example.com/a.png) here";
    const { doc } = open(md);
    await waitFor(() => expect(doc().querySelector("img")).toHaveAttribute("src", "https://example.com/a.png"));
    expect(doc().querySelector("img")).toHaveAttribute("alt", "diagram");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect((doc() as HTMLElement & { editor: Editor }).editor.getMarkdown()).toBe(md);
  });

  it("puts a horizontal rule in from the toolbar", async () => {
    const { doc, onChange } = open("above");
    await waitFor(() => expect(doc()).toHaveTextContent("above"));
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    act(() => {
      editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    });
    fireEvent.click(screen.getByRole("button", { name: "Horizontal rule" }));
    await waitFor(() => expect(onChange.mock.lastCall?.[0]).toMatch(/^above\n\n---/));
  });

  it("links the selected text from the Link button, edits the link, and removes it", async () => {
    const { doc, onChange } = open("read the docs");
    await waitFor(() => expect(doc()).toHaveTextContent("read the docs"));
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    act(() => {
      editor.commands.setTextSelection({ from: 10, to: 14 });
    });
    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    const url = await screen.findByRole("textbox", { name: "Link address" });
    fireEvent.change(url, { target: { value: "https://example.com" } });
    fireEvent.keyDown(url, { key: "Enter" });
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("read the [docs](https://example.com)"));
    expect(screen.queryByRole("textbox", { name: "Link address" })).not.toBeInTheDocument();
    // Inside the link, the button opens it with its address, to change or remove.
    act(() => {
      editor.commands.setTextSelection(12);
    });
    expect(screen.getByRole("button", { name: "Link" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    expect(await screen.findByRole("textbox", { name: "Link address" })).toHaveValue("https://example.com");
    fireEvent.click(screen.getByRole("button", { name: "Remove link" }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("read the docs"));
  });

  it("opens a link's address in the browser from the link bar, only a web or mail address", async () => {
    const { doc } = open("read the [docs](https://example.com/docs)");
    await waitFor(() => expect(doc()).toHaveTextContent("read the docs"));
    const editor = (doc() as HTMLElement & { editor: Editor }).editor;
    act(() => {
      editor.commands.setTextSelection(12);
    });
    fireEvent.click(screen.getByRole("button", { name: "Link" }));
    const url = await screen.findByRole("textbox", { name: "Link address" });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(openUrl).toHaveBeenLastCalledWith("https://example.com/docs");
    // Not an address to open: no button.
    fireEvent.change(url, { target: { value: "file:///etc/hosts" } });
    expect(screen.queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
    expect(openUrl).toHaveBeenCalledTimes(1);
  });
});
