import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { MAX_MATCHES } from "./model/regex";
import RegexView from "./RegexView";

const set = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("RegexView", () => {
  it("highlights every match and lists groups", async () => {
    render(<RegexView />);
    set("Test string text", "on 2026-12-01 and 2027-01-02");
    set("Pattern", String.raw`(?<year>\d{4})-(\d{2})`);
    const marks = await screen.findAllByTitle(/^Match \d/);
    expect(marks.map((m) => m.textContent)).toEqual(["2026-12", "2027-01"]);
    const list = within(screen.getByRole("region", { name: "Match list" }));
    expect(list.getAllByText("<year>")).toHaveLength(2);
    // The named group is also group $1, so its value shows twice.
    expect(list.getAllByText("2026")).toHaveLength(2);
    expect(list.getByText("3–10")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("2 matches");
  });

  it("colors each group the same in the highlight and in the list", async () => {
    render(<RegexView />);
    set("Test string text", "on 2026-12");
    set("Pattern", String.raw`(?<year>\d{4})-(\d{2})`);
    const year = await screen.findByTitle("$1 <year>");
    expect(year).toHaveTextContent("2026");
    expect(year).toHaveClass("g1");
    expect(screen.getByTitle("$2")).toHaveClass("g2");
    const list = within(screen.getByRole("region", { name: "Match list" }));
    expect(list.getByText("$1").parentElement).toHaveClass("g1");
    expect(list.getByText("<year>").parentElement).toHaveClass("g1");
    expect(list.getByText("$2").parentElement).toHaveClass("g2");
  });

  it("names nested groups outermost first", async () => {
    render(<RegexView />);
    set("Test string text", "12");
    set("Pattern", String.raw`((\d)\d)`);
    expect(await screen.findByTitle("$1 › $2")).toHaveTextContent("1");
    expect(screen.getByTitle("$1")).toHaveTextContent("2");
  });

  it("toggles flags, keeping their canonical order", async () => {
    render(<RegexView />);
    set("Test string text", "A a");
    set("Pattern", "a");
    expect(await screen.findAllByTitle(/^Match/)).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "i: ignore case" }));
    expect(screen.getByText("/gi")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTitle(/^Match/)).toHaveLength(2));
    await userEvent.click(screen.getByRole("button", { name: "g: global" }));
    expect(screen.getByText("/i")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTitle(/^Match/)).toHaveLength(1));
  });

  it("previews a replacement", async () => {
    render(<RegexView />);
    set("Test string text", "a@x b@y");
    set("Pattern", String.raw`(\w)@(\w)`);
    set("Replacement", "$2:$1");
    const replaced = await screen.findByRole("region", { name: "Replaced" });
    expect(within(replaced).getByText("x:a y:b")).toBeInTheDocument();
  });

  it("previews deleting the matches with an empty replacement", async () => {
    render(<RegexView />);
    set("Test string text", "a1b22c");
    set("Pattern", String.raw`\d+`);
    expect(screen.queryByRole("region", { name: "Replaced" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Preview" }));
    const replaced = await screen.findByRole("region", { name: "Replaced" });
    expect(within(replaced).getByText("abc")).toBeInTheDocument();
  });

  it("ends the replace preview when the replacement is cleared", async () => {
    render(<RegexView />);
    set("Test string text", "a1b22c");
    set("Pattern", String.raw`\d+`);
    set("Replacement", "#");
    expect(within(await screen.findByRole("region", { name: "Replaced" })).getByText("a#b#c")).toBeInTheDocument();
    set("Replacement", "");
    expect(screen.getByRole("checkbox", { name: "Preview" })).not.toBeChecked();
    await waitFor(() => expect(screen.queryByRole("region", { name: "Replaced" })).not.toBeInTheDocument());
  });

  it("says when only some matches are highlighted", async () => {
    render(<RegexView />);
    set("Test string text", "x".repeat(MAX_MATCHES + 5));
    set("Pattern", ".");
    expect(await screen.findByText(`Only the first ${MAX_MATCHES} matches are highlighted.`)).toBeInTheDocument();
  });

  it("fills in a common pattern", async () => {
    render(<RegexView />);
    await userEvent.selectOptions(screen.getByLabelText("Common patterns"), "IPv4");
    expect((screen.getByLabelText("Pattern") as HTMLInputElement).value).toContain("25[0-5]");
    expect(screen.getByText("/g")).toBeInTheDocument();
  });

  it("takes a pasted literal apart into pattern and flags", () => {
    render(<RegexView />);
    const input = screen.getByLabelText("Pattern") as HTMLInputElement;
    fireEvent.paste(input, { clipboardData: { getData: () => String.raw`/a\/b/mi` } });
    expect(input.value).toBe(String.raw`a\/b`);
    expect(screen.getByText("/im")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "g: global" })).toHaveAttribute("aria-pressed", "false");
  });

  it("pastes text that is not a literal as is", () => {
    render(<RegexView />);
    const input = screen.getByLabelText("Pattern");
    // Not prevented: the browser inserts the text as usual.
    expect(fireEvent.paste(input, { clipboardData: { getData: () => "/api/v1/" } })).toBe(true);
    expect(screen.getByText("/g")).toBeInTheDocument();
  });

  it("shows the pattern as code to copy", () => {
    render(<RegexView />);
    expect(screen.queryByLabelText("Literal")).not.toBeInTheDocument();
    set("Pattern", String.raw`\d+/x`);
    expect(screen.getByLabelText("Literal")).toHaveTextContent(String.raw`/\d+\/x/g`);
    expect(screen.getByLabelText("Constructor")).toHaveTextContent(String.raw`new RegExp("\\d+/x", "g")`);
    expect(screen.getByRole("button", { name: "Copy as literal" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy as new RegExp" })).toBeInTheDocument();
    set("Pattern", "(");
    expect(screen.getByText("Fix the pattern to copy it as code.")).toBeInTheDocument();
  });

  it("keeps highlights on the text they were found in while the new text is matched", async () => {
    render(<RegexView />);
    set("Test string text", "abc 2026");
    set("Pattern", String.raw`\d+`);
    expect((await screen.findAllByTitle(/^Match/)).map((m) => m.textContent)).toEqual(["2026"]);
    set("Test string text", "bc 2026");
    // Before the new run settles, the kept result must still highlight "2026", not text shifted by one.
    expect(screen.getAllByTitle(/^Match/).map((m) => m.textContent)).toEqual(["2026"]);
    await waitFor(() => expect(screen.getByLabelText("Highlighted text")).toHaveTextContent(/^bc 2026$/));
    expect(screen.getAllByTitle(/^Match/).map((m) => m.textContent)).toEqual(["2026"]);
  });

  it("says it is matching, not asking for a pattern, before the first result", async () => {
    render(<RegexView />);
    set("Pattern", "a");
    expect(screen.queryByText("Write a pattern to see matches.")).not.toBeInTheDocument();
    expect(screen.getAllByText("Matching…").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByText("Matching…")).not.toBeInTheDocument());
  });

  it("explains an invalid pattern", async () => {
    render(<RegexView />);
    set("Pattern", "a(\\d{4}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/Invalid regular expression/);
    // Where, too: the bracket never closed; and the field is marked.
    expect(screen.getByRole("alert")).toHaveTextContent("the ( at column 2 is never closed");
    expect(screen.getByLabelText("Pattern")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Invalid pattern");
  });
});
