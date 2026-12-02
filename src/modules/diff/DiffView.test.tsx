import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { formatJson } from "../../shared/lib/json";
import DiffView from "./DiffView";

vi.mock("../../shared/lib/json", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../shared/lib/json")>()),
  formatJson: vi.fn(),
}));

const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const diffRows = () => screen.getAllByRole("row").map((r) => r.textContent);

describe("DiffView", () => {
  it("shows changed lines with line numbers and counts", async () => {
    render(<DiffView />);
    set("Original text", "a\nport = 80\nc");
    set("Changed text", "a\nport = 8080\nc\nd");
    await screen.findByRole("table", { name: "Unified diff" });
    expect(diffRows()).toEqual(["11 a", "2−port = 80", "2+port = 8080", "33 c", "4+d"]);
    expect(screen.getByText("8080").tagName).toBe("MARK");
    expect(screen.getByRole("status")).toHaveTextContent("2 lines added · 1 removed");
  });

  it("says when texts are identical, optionally ignoring whitespace and case", async () => {
    render(<DiffView />);
    set("Original text", "Hello  World");
    set("Changed text", "hello world");
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("checkbox", { name: "Ignore whitespace" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Ignore case" }));
    expect(await screen.findByText("Identical")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("No differences");
  });

  it("folds long unchanged runs and can show everything", async () => {
    const block = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    render(<DiffView />);
    set("Original text", `${block}\nold`);
    set("Changed text", `${block}\nnew`);
    expect(await screen.findByText("⋯ 27 unchanged lines")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show all lines" }));
    expect(screen.queryByText(/^⋯ \d+ unchanged/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide unchanged lines" })).toBeInTheDocument();
    expect(screen.getByText("line 0")).toBeInTheDocument();
  });

  it("switches to a side-by-side view", async () => {
    render(<DiffView />);
    set("Original text", "a\nb");
    set("Changed text", "a\nB\nC");
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("radio", { name: "Split" }));
    const table = screen.getByRole("table", { name: "Side-by-side diff" });
    expect(within(table).getAllByRole("row").map((r) => r.textContent)).toEqual(["1 a1 a", "2−b2+B", "3+C"]);
  });

  it("compares JSON by content, reporting which side is invalid", async () => {
    const format = vi.mocked(formatJson);
    format.mockImplementation(async ({ input }) => {
      if (input === "{bad") throw { code: "invalidJson", message: "line 1, column 2: key must be a string" };
      return { output: JSON.stringify(JSON.parse(input), Object.keys(JSON.parse(input)).sort(), 2) };
    });
    render(<DiffView />);
    set("Original text", '{"b":1,"a":2}');
    set("Changed text", '{"a":2,"b":1}');
    await userEvent.click(screen.getByRole("checkbox", { name: /As JSON/ }));
    expect(await screen.findByText("Identical")).toBeInTheDocument();
    expect(format).toHaveBeenCalledWith(expect.objectContaining({ sortKeys: true }));

    set("Changed text", "{bad");
    expect(await screen.findByRole("alert")).toHaveTextContent("Changed is not valid JSON: line 1, column 2");
  });

  it("says when only the final newline differs instead of claiming identical", async () => {
    render(<DiffView />);
    set("Original text", "a\nb\n");
    set("Changed text", "a\nb");
    expect(await screen.findByText("Only the original text ends with a newline.")).toBeInTheDocument();
    expect(screen.getByText("Same lines")).toBeInTheDocument();
    expect(screen.queryByText("Identical")).not.toBeInTheDocument();
  });

  it("swaps sides", async () => {
    render(<DiffView />);
    set("Original text", "left");
    set("Changed text", "right");
    await userEvent.click(screen.getByRole("button", { name: /Swap sides/ }));
    expect(screen.getByLabelText("Original text")).toHaveValue("right");
    await waitFor(() => expect(screen.getByLabelText("Changed text")).toHaveValue("left"));
  });
});
