import { EditorView } from "@codemirror/view";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatJson } from "../lib/json";
import { OutputPane } from "./OutputPane";

vi.mock("../lib/json", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/json")>()),
  formatJson: vi.fn(),
  buildJsonTree: (await import("../../test/fakeJsonTree")).fakeBuildJsonTree,
}));

const format = vi.mocked(formatJson);
const prettyDoc = () => EditorView.findFromDOM(screen.getByLabelText("Output text"))?.state.doc.toString();

describe("OutputPane", () => {
  beforeEach(() => {
    format.mockReset();
    format.mockResolvedValue({ output: '{\n  "a": 1\n}' });
  });

  it("shows plain text as-is without a view toggle", () => {
    render(<OutputPane title="Plaintext" text="hello" />);
    expect(screen.getByLabelText("Output text")).toHaveValue("hello");
    expect(screen.queryByRole("radiogroup", { name: "Output view" })).not.toBeInTheDocument();
    expect(format).not.toHaveBeenCalled();
  });

  it("beautifies JSON by default and can switch to raw", async () => {
    render(<OutputPane title="Plaintext" text='{"a":1}' />);
    await waitFor(() => expect(prettyDoc()).toBe('{\n  "a": 1\n}'));
    expect(format).toHaveBeenCalledWith({ mode: "beautify", indent: "two", sortKeys: false, input: '{"a":1}' });

    await userEvent.click(screen.getByRole("radio", { name: "Raw" }));
    expect(screen.getByLabelText("Output text")).toHaveValue('{"a":1}');
  });

  it("offers a tree view", async () => {
    render(<OutputPane title="Plaintext" text='{"a":1}' />);
    await userEvent.click(await screen.findByRole("radio", { name: "Tree" }));
    expect(screen.getByRole("tree")).toBeInTheDocument();
    expect((await screen.findAllByRole("treeitem")).map((r) => r.textContent)).toEqual(["{1}", '"a":1']);
  });

  it("falls back to raw text when the JSON is invalid", async () => {
    format.mockRejectedValue({ code: "invalidJson", message: "line 1", line: 1, column: 2 });
    render(<OutputPane title="Plaintext" text="{oops}" />);
    await waitFor(() => expect(format).toHaveBeenCalled());
    expect(screen.getByLabelText("Output text")).toHaveValue("{oops}");
    expect(screen.queryByRole("radiogroup", { name: "Output view" })).not.toBeInTheDocument();
  });

  it("shows errors instead of text", () => {
    render(<OutputPane title="Plaintext" text="" error="bad padding" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Bad padding"); // capitalized for display
  });
});
