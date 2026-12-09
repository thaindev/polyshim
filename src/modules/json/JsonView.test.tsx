import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type JsonRequest, formatJson } from "../../shared/lib/json";
import { sendToTool } from "../../shared/lib/handoff";
import type { CodeEditorProps } from "../../shared/ui/code/CodeEditor";
import JsonView from "./JsonView";
import { LARGE_INPUT_CHARS } from "./model/form";

vi.mock("../../shared/lib/json", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../shared/lib/json")>()),
  formatJson: vi.fn(),
  buildJsonTree: (await import("../../test/fakeJsonTree")).fakeBuildJsonTree,
}));

// CodeMirror is covered by its own tests; a textarea keeps view tests simple.
vi.mock("../../shared/ui/code/CodeEditor", () => ({
  CodeEditor: (p: CodeEditorProps) => (
    <textarea
      aria-label={p.label}
      value={p.value}
      readOnly={!p.onChange}
      data-error-line={p.errorLine ?? ""}
      data-jump={p.jumpTo ? `${p.jumpTo.line}:${p.jumpTo.column}` : ""}
      onChange={(e) => p.onChange?.(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && e.metaKey && p.onModEnter?.()}
    />
  ),
}));

const format = vi.mocked(formatJson);
const lastRequest = (): JsonRequest => format.mock.calls.at(-1)![0];
/** Paste, like real users do with JSON (and `type` treats { and [ as key syntax). */
const paste = async (text: string) => {
  await userEvent.click(screen.getByLabelText("JSON input"));
  await userEvent.paste(text);
};

describe("JsonView", () => {
  beforeEach(() => {
    format.mockReset();
    format.mockResolvedValue({ output: '{\n  "a": 1\n}' });
  });

  it("beautifies with 2-space indent by default", async () => {
    render(<JsonView />);
    await paste('{"a":1}');

    await waitFor(() => expect(screen.getByLabelText("JSON output")).toHaveValue('{\n  "a": 1\n}'));
    expect(format).toHaveBeenCalledTimes(1);
    expect(lastRequest()).toEqual({ mode: "beautify", indent: "two", sortKeys: false, unescape: false, query: "", input: '{"a":1}' });
    expect(screen.getByRole("status")).toHaveTextContent("Valid JSON");
  });

  it("minify disables indent and sends the mode", async () => {
    render(<JsonView />);
    await userEvent.click(screen.getByRole("radio", { name: "Minify" }));
    expect(screen.getByLabelText("Indent")).toBeDisabled();
    await paste("[1, 2]");
    await waitFor(() => expect(lastRequest()).toMatchObject({ mode: "minify", input: "[1, 2]" }));
  });

  it("sends the chosen indent", async () => {
    render(<JsonView />);
    await userEvent.selectOptions(screen.getByLabelText("Indent"), "tab");
    await paste("[]");
    await waitFor(() => expect(lastRequest()).toMatchObject({ indent: "tab" }));
  });

  it("sends sort keys", async () => {
    render(<JsonView />);
    await userEvent.click(screen.getByLabelText(/Sort keys/));
    await paste('{"b":1,"a":2}');
    await waitFor(() => expect(lastRequest()).toMatchObject({ sortKeys: true }));
  });

  it("switches the result to a tree without formatting again", async () => {
    render(<JsonView />);
    await paste('{"a":1}');
    await waitFor(() => expect(screen.getByLabelText("JSON output")).toHaveValue('{\n  "a": 1\n}'));

    await userEvent.click(screen.getByRole("radio", { name: "Tree" }));
    expect((await screen.findAllByRole("treeitem")).map((r) => r.textContent)).toEqual(["{1}", '"a":1']);
    await new Promise((r) => setTimeout(r, 400));
    expect(format).toHaveBeenCalledTimes(1);
  });

  it("shows parse errors and marks the line in the input", async () => {
    format.mockRejectedValue({ code: "invalidJson", message: "line 3, column 1: trailing comma", line: 3, column: 1 });
    render(<JsonView />);
    await paste("{,}");

    expect(await screen.findByRole("alert")).toHaveTextContent("line 3, column 1");
    expect(screen.getByLabelText("JSON input")).toHaveAttribute("data-error-line", "3");
    expect(screen.getByRole("status")).toHaveTextContent("Invalid JSON");
  });

  describe("large input", () => {
    const big = `[${"1,".repeat(LARGE_INPUT_CHARS / 2)}1]`;
    const setInput = (value: string) => fireEvent.change(screen.getByLabelText("JSON input"), { target: { value } });

    it("waits for Format instead of formatting while typing", async () => {
      render(<JsonView />);
      setInput(big);
      await new Promise((r) => setTimeout(r, 400));
      expect(format).not.toHaveBeenCalled();
      expect(screen.getByRole("status")).toHaveTextContent("press Format");

      await userEvent.click(screen.getByRole("button", { name: "Format" }));
      await waitFor(() => expect(format).toHaveBeenCalledTimes(1));
      expect(lastRequest().input).toBe(big);
      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Valid JSON"));
      expect(screen.getByRole("button", { name: "Format" })).toBeDisabled();
    });

    it("formats with ⌘↵ and marks results outdated after edits", async () => {
      render(<JsonView />);
      setInput(big);
      fireEvent.keyDown(screen.getByLabelText("JSON input"), { key: "Enter", metaKey: true });
      await waitFor(() => expect(format).toHaveBeenCalledTimes(1));

      setInput(big + " ");
      expect(screen.getByRole("status")).toHaveTextContent("press Format");
      expect(screen.getByRole("button", { name: "Format" })).toBeEnabled();
    });
  });

  it("does nothing for blank input", async () => {
    render(<JsonView />);
    await paste("   ");
    await new Promise((r) => setTimeout(r, 400));
    expect(format).not.toHaveBeenCalled();
  });

  it("sends the unescape option", async () => {
    render(<JsonView />);
    await userEvent.click(screen.getByLabelText(/Show \\u escapes as characters/));
    await paste('["\\u00e9"]');
    await waitFor(() => expect(lastRequest()).toMatchObject({ unescape: true }));
  });

  it("shows where the error is, and jumps there", async () => {
    format.mockRejectedValue({ code: "invalidJson", message: "line 2, column 18: trailing comma", line: 2, column: 18 });
    render(<JsonView />);
    await paste('{\n  "roles": ["a",],\n}');
    const [line, caret] = (await screen.findByLabelText("Where the error is")).textContent!.split("\n");
    expect(line).toBe('2 │   "roles": ["a",],');
    // The caret sits under column 18, the ] after the comma.
    expect(caret.indexOf("^") - "2 │ ".length).toBe(17);
    await userEvent.click(screen.getByRole("button", { name: "Go to line 2, column 18" }));
    expect(screen.getByLabelText("JSON input")).toHaveAttribute("data-jump", "2:18");
  });

  it("names an invisible character where the error is, and Fix replaces it", async () => {
    const ls = String.fromCharCode(0x2028);
    format.mockRejectedValueOnce({ code: "invalidJson", message: "line 2, column 19: key must be a string", line: 2, column: 19 });
    render(<JsonView />);
    await paste(`{\n  "status": false,${ls}  "city": "Riyadh"\n}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("The character there is U+2028 (line separator, shown as •): it looks like a line break");
    expect(screen.getByLabelText("Where the error is")).toHaveTextContent('"status": false,• "city"');
    expect(screen.getByLabelText("What Fix changes")).toHaveTextContent("Changed a U+2028 line separator to a line break");
    await userEvent.click(screen.getByRole("button", { name: /Fix & format/ }));
    expect(screen.getByLabelText("JSON input")).toHaveValue('{\n  "status": false,\n  "city": "Riyadh"\n}');
  });

  it("fixes almost-JSON on request, says what changed, and reverts", async () => {
    format.mockRejectedValueOnce({ code: "invalidJson", message: "line 1, column 2: key must be a string", line: 1, column: 2 });
    render(<JsonView />);
    await paste("{name: 'Ann', // who\n tags: ['a',],}");
    const fixes = await screen.findByLabelText("What Fix changes");
    expect(fixes).toHaveTextContent("Removed a comment");
    expect(fixes).toHaveTextContent("Put quotes around 2 keys");
    await userEvent.click(screen.getByRole("button", { name: /Fix & format/ }));
    expect(screen.getByLabelText("JSON input")).toHaveValue('{"name": "Ann", \n "tags": ["a"]}');
    expect(screen.getByRole("note")).toHaveTextContent("Input changed: Removed a comment");
    await waitFor(() => expect(lastRequest().input).toBe('{"name": "Ann", \n "tags": ["a"]}'));

    await userEvent.click(screen.getByRole("button", { name: /Revert/ }));
    expect(screen.getByLabelText("JSON input")).toHaveValue("{name: 'Ann', // who\n tags: ['a',],}");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("unescapes JSON written inside a string", async () => {
    render(<JsonView />);
    await paste('"{\\"user\\":\\"ann\\"}"');
    const unescape = await screen.findByRole("button", { name: /Unescape & format/ });
    // One orange button: the offer, not Copy.
    expect(screen.getByRole("button", { name: "Copy" }).className).not.toMatch(/primary/);
    await userEvent.click(unescape);
    expect(screen.getByLabelText("JSON input")).toHaveValue('{"user":"ann"}');
    expect(screen.getByRole("note")).toHaveTextContent("Unescaped the JSON inside the string");
  });

  it("unescapes escaped JSON pasted without its quotes", async () => {
    format.mockRejectedValueOnce({ code: "invalidJson", message: "line 1, column 2: key must be a string", line: 1, column: 2 });
    render(<JsonView />);
    await paste('{\\"user\\":\\"ann\\"}');
    await userEvent.click(await screen.findByRole("button", { name: /Unescape JSON/ }));
    expect(screen.getByLabelText("JSON input")).toHaveValue('{"user":"ann"}');
  });

  it("queries part of the document, and says why a query finds nothing", async () => {
    render(<JsonView />);
    await paste('{"items":[{"sku":"A-1"}]}');
    fireEvent.change(screen.getByLabelText("Query"), { target: { value: " items[0].sku " } });
    await waitFor(() => expect(lastRequest()).toMatchObject({ query: "items[0].sku" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Showing items[0].sku"));

    format.mockRejectedValue({ code: "invalidJson", message: "nothing matches items[9]", line: 0, column: 0 });
    fireEvent.change(screen.getByLabelText("Query"), { target: { value: "items[9]" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("nothing matches items[9]");
    // The JSON is fine: nothing to fix or to jump to.
    expect(screen.queryByRole("button", { name: /Fix|Go to line/ })).not.toBeInTheDocument();
  });

  it("escapes, with indent off", async () => {
    render(<JsonView />);
    await userEvent.click(screen.getByRole("radio", { name: "Escape" }));
    expect(screen.getByLabelText("Indent")).toBeDisabled();
    await paste('{"a":1}');
    await waitFor(() => expect(lastRequest()).toMatchObject({ mode: "escape" }));
    expect(screen.getByRole("region", { name: "Output" })).toHaveTextContent("Escaped");
  });

  it("uses the result as the input, clearing the query, and can revert", async () => {
    render(<JsonView />);
    await paste('{"a":1}');
    await waitFor(() => expect(screen.getByLabelText("JSON output")).toHaveValue('{\n  "a": 1\n}'));
    fireEvent.change(screen.getByLabelText("Query"), { target: { value: "a" } });
    // Not while the result on screen is from before the query.
    expect(screen.getByRole("button", { name: "Use as input" })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Use as input" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Use as input" }));
    expect(screen.getByLabelText("JSON input")).toHaveValue('{\n  "a": 1\n}');
    expect(screen.getByLabelText("Query")).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: /Revert/ }));
    expect(screen.getByLabelText("JSON input")).toHaveValue('{"a":1}');
  });

  it("starts from an example or the clipboard", async () => {
    render(<JsonView />);
    await userEvent.click(screen.getByRole("button", { name: "NDJSON (one value per line)" }));
    expect((screen.getByLabelText("JSON input") as HTMLTextAreaElement).value).toMatch(/^\{"level":"info"/);
    await userEvent.click(screen.getByRole("button", { name: /Clear/ }));
    Object.defineProperty(navigator, "clipboard", { value: { readText: vi.fn().mockResolvedValue("[1]") }, configurable: true });
    await userEvent.click(screen.getByRole("button", { name: /Paste from clipboard/ }));
    expect(screen.getByLabelText("JSON input")).toHaveValue("[1]");
  });

  it("takes text opened from Notes, and can put back what was here", async () => {
    render(<JsonView />);
    await paste('{"mine":1}');
    act(() => sendToTool("json", '{"from":"notes"}'));
    expect(screen.getByLabelText("JSON input")).toHaveValue('{"from":"notes"}');
    expect(screen.getByRole("note")).toHaveTextContent("Opened from Notes");
    await userEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect(screen.getByLabelText("JSON input")).toHaveValue('{"mine":1}');
  });
});
