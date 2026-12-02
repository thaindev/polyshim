import { EditorView } from "@codemirror/view";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodeEditor, LARGE_DOC_CHANGE_DEBOUNCE_MS, LARGE_DOC_CHARS } from "./CodeEditor";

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
});
