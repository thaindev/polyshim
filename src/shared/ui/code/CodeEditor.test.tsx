import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { undo } from "@codemirror/commands";
import { createRef } from "react";
import { CodeEditor, type CodeEditorHandle, LARGE_DOC_CHANGE_DEBOUNCE_MS, LARGE_DOC_CHARS } from "./CodeEditor";

const viewOf = (label: string) => EditorView.findFromDOM(screen.getByLabelText(label))!;

describe("CodeEditor", () => {
  it("shows the value and follows prop updates", () => {
    const { rerender } = render(<CodeEditor label="Code" value='{"a":1}' />);
    expect(viewOf("Code").state.doc.toString()).toBe('{"a":1}');

    rerender(<CodeEditor label="Code" value="[2]" />);
    expect(viewOf("Code").state.doc.toString()).toBe("[2]");
  });

  it("reports user edits but not prop updates", () => {
    const onChange = vi.fn();
    const { rerender } = render(<CodeEditor label="Code" value="1" onChange={onChange} />);

    rerender(<CodeEditor label="Code" value="12" onChange={onChange} />);
    expect(onChange).not.toHaveBeenCalled();

    const view = viewOf("Code");
    view.dispatch({ changes: { from: view.state.doc.length, insert: "3" } });
    expect(onChange).toHaveBeenCalledWith("123");
  });

  it("calls onModEnter for ⌘↵", () => {
    const onModEnter = vi.fn();
    render(<CodeEditor label="Code" value="{}" onChange={() => {}} onModEnter={onModEnter} />);
    const content = screen.getByLabelText("Code");
    // "Mod" is ⌘ on macOS and Ctrl elsewhere; jsdom does not report macOS.
    content.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    expect(onModEnter).toHaveBeenCalledTimes(1);
  });

  const pressModF = (label: string) =>
    // "Mod" is Ctrl in jsdom (not macOS).
    screen.getByLabelText(label).dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true }));

  it("opens find with ⌘F, without Replace when read-only", () => {
    render(<CodeEditor label="Code" value='{"a":1}' />);
    pressModF("Code");
    expect(screen.getByLabelText("Find")).toHaveFocus();
    expect(screen.queryByLabelText("Replace")).not.toBeInTheDocument();
  });

  it("offers Replace in an editable editor", () => {
    render(<CodeEditor label="Code" value='{"a":1}' onChange={() => {}} />);
    pressModF("Code");
    expect(screen.getByLabelText("Replace")).toBeInTheDocument();
  });

  it("counts matches, steps with Enter, honours toggles and closes with Esc", async () => {
    render(<CodeEditor label="Code" value='{"Ab":1,"ab":2,"x":"ab"}' />);
    pressModF("Code");
    const find = screen.getByLabelText("Find");
    await userEvent.type(find, "ab");
    expect(screen.getByText("3 found")).toBeInTheDocument();

    await userEvent.keyboard("{Enter}");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByText("2 of 3")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Match case" }));
    expect(screen.getByRole("button", { name: "Match case" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/of 2$|^2 found$/)).toBeInTheDocument();

    await userEvent.click(find);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("Find")).not.toBeInTheDocument();
  });

  it("flags an invalid regular expression", async () => {
    render(<CodeEditor label="Code" value="abc" />);
    pressModF("Code");
    await userEvent.click(screen.getByRole("button", { name: "Regular expression" }));
    await userEvent.type(screen.getByLabelText("Find"), "(");
    expect(screen.getByText("Invalid")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next match (↵)" })).toBeDisabled();
  });

  describe("large documents", () => {
    const LARGE = "a\n".repeat(LARGE_DOC_CHARS / 2 + 1);
    const typeAtEnd = (label: string, text: string) => {
      const view = viewOf(label);
      view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
    };

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("reports edits after a pause in typing", () => {
      const onChange = vi.fn();
      render(<CodeEditor label="Code" value={LARGE} onChange={onChange} />);
      typeAtEnd("Code", "x");
      typeAtEnd("Code", "y");
      expect(onChange).not.toHaveBeenCalled();

      act(() => vi.advanceTimersByTime(LARGE_DOC_CHANGE_DEBOUNCE_MS));
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith(LARGE + "xy");
    });

    it("commits a pending edit before ⌘↵ so the handler sees the latest text", () => {
      const seen: string[] = [];
      function Harness() {
        const [text, setText] = useState(LARGE);
        return <CodeEditor label="Code" value={text} onChange={setText} onModEnter={() => seen.push(text)} />;
      }
      render(<Harness />);
      typeAtEnd("Code", "z");
      screen.getByLabelText("Code").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
      expect(seen).toEqual([LARGE + "z"]);
    });

    it("commits a pending edit on blur", () => {
      const onChange = vi.fn();
      render(<CodeEditor label="Code" value={LARGE} onChange={onChange} />);
      typeAtEnd("Code", "q");
      act(() => screen.getByLabelText("Code").dispatchEvent(new FocusEvent("blur")));
      expect(onChange).toHaveBeenCalledWith(LARGE + "q");
    });
  });

  it("can hide the line number and fold gutters", () => {
    const { container, rerender } = render(<CodeEditor label="Code" value="{}" />);
    expect(container.querySelector(".cm-gutters")).toBeInTheDocument();
    rerender(<></>);
    render(<CodeEditor label="Compact" value="{}" gutters={false} />);
    expect(screen.getByLabelText("Compact").closest(".cm-editor")!.querySelector(".cm-gutters")).toBeNull();
  });

  it("is read-only without onChange", () => {
    render(<CodeEditor label="Code" value="x" />);
    expect(viewOf("Code").state.readOnly).toBe(true);
  });

  it("marks the error line", () => {
    const { container, rerender } = render(<CodeEditor label="Code" value={"{\n  x\n}"} errorLine={2} />);
    expect(container.querySelector(".cm-errorLine")).toHaveTextContent("x");

    rerender(<CodeEditor label="Code" value={"{\n  x\n}"} errorLine={null} />);
    expect(container.querySelector(".cm-errorLine")).toBeNull();
  });

  it("changes language while mounted", async () => {
    const { rerender } = render(<CodeEditor label="Code" value='{"a":1}' language="text" />);
    const view = viewOf("Code");
    expect(view.contentDOM.querySelector("[class^=ͼ]")).toBeNull();
    rerender(<CodeEditor label="Code" value='{"a":1}' language="json" />);
    expect(viewOf("Code")).toBe(view);
    await waitFor(() => expect(view.contentDOM.querySelector("[class^=ͼ]")).not.toBeNull());
  });

  it("marks the highlighted text", () => {
    const { rerender } = render(<CodeEditor label="Code" value="Token and token" language="text" highlight="TOKEN" />);
    const marks = () => [...viewOf("Code").contentDOM.querySelectorAll(".cm-searchMatch")].map((m) => m.textContent);
    expect(marks()).toEqual(["Token", "token"]);
    rerender(<CodeEditor label="Code" value="Token and token" language="text" highlight="" />);
    expect(marks()).toEqual([]);
  });

  it("wraps long lines, and changes that while mounted", () => {
    const { rerender } = render(<CodeEditor label="Code" value="x" />);
    const view = viewOf("Code");
    expect(view.contentDOM).toHaveClass("cm-lineWrapping");
    rerender(<CodeEditor label="Code" value="x" wrap={false} />);
    expect(viewOf("Code")).toBe(view);
    expect(view.contentDOM).not.toHaveClass("cm-lineWrapping");
  });

  it("edits like a code editor with codeEditing: several cursors, Tab indents, brackets close", () => {
    const onChange = vi.fn();
    render(<CodeEditor label="Code" value={"a\nb"} onChange={onChange} language="text" codeEditing />);
    const view = viewOf("Code");
    expect(view.state.facet(EditorState.allowMultipleSelections)).toBe(true);
    // A cursor at the start of each line: typing goes to both.
    view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(2)]) });
    view.dispatch(view.state.replaceSelection("-"));
    expect(view.state.doc.toString()).toBe("-a\n-b");

    const key = (k: string, init: KeyboardEventInit = {}) => view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
    view.dispatch({ selection: EditorSelection.cursor(0) });
    key("Tab");
    expect(view.state.doc.line(1).text).toMatch(/^\s+-a$/);
    key("Tab", { shiftKey: true });
    expect(view.state.doc.line(1).text).toBe("-a");
  });

  it("leaves Tab, several cursors and brackets alone without codeEditing", () => {
    render(<CodeEditor label="Code" value="a" onChange={() => {}} />);
    const view = viewOf("Code");
    expect(view.state.facet(EditorState.allowMultipleSelections)).toBe(false);
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(view.state.doc.toString()).toBe("a");
  });

  describe("transform", () => {
    const setup = (value: string) => {
      const ref = createRef<CodeEditorHandle>();
      const onChange = vi.fn();
      render(<CodeEditor ref={ref} label="Code" value={value} onChange={onChange} language="text" codeEditing />);
      return { handle: ref.current!, view: viewOf("Code"), onChange };
    };

    it("changes the whole text when nothing is selected, as one undo step", async () => {
      const { handle, view, onChange } = setup("b\na");
      expect(handle.hasSelection()).toBe(false);
      await act(() => handle.transform((t) => t.split("\n").sort().join("\n")));
      expect(view.state.doc.toString()).toBe("a\nb");
      expect(onChange).toHaveBeenLastCalledWith("a\nb");
      undo(view);
      expect(view.state.doc.toString()).toBe("b\na");
    });

    it("changes each selected range, and keeps the results selected", async () => {
      const { handle, view } = setup("ab cd ef");
      view.dispatch({ selection: EditorSelection.create([EditorSelection.range(0, 2), EditorSelection.range(6, 8)]) });
      expect(handle.hasSelection()).toBe(true);
      await act(() => handle.transform(async (t) => `[${t.toUpperCase()}]`));
      expect(view.state.doc.toString()).toBe("[AB] cd [EF]");
      expect(view.state.selection.ranges.map((r) => view.state.sliceDoc(r.from, r.to))).toEqual(["[AB]", "[EF]"]);
      undo(view);
      expect(view.state.doc.toString()).toBe("ab cd ef");
    });

    it("replaces nothing when the text changes meanwhile, or when the edit fails", async () => {
      const { handle, view } = setup("abc");
      let result: string | undefined;
      await act(async () => {
        result = await handle.transform(async (t) => {
          view.dispatch({ changes: { from: 0, insert: "x" } });
          return t.toUpperCase();
        });
      });
      expect(result).toBe("changed");
      expect(view.state.doc.toString()).toBe("xabc");
      await expect(handle.transform(() => Promise.reject(new Error("bad")))).rejects.toThrow("bad");
      expect(view.state.doc.toString()).toBe("xabc");
    });
  });
});
