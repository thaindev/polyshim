import { describe, expect, it } from "vitest";
import { collapse, diffText, toSplit } from "./diff";

const opts = { ignoreWhitespace: false, ignoreCase: false };

describe("diffText", () => {
  it("numbers lines on both sides and counts changes", () => {
    const r = diffText("a\nb\nc\n", "a\nB\nc\nd\n", opts);
    expect(r).toMatchObject({ added: 2, removed: 1, tooBig: false });
    expect(r.rows.map((row) => [row.kind, "text" in row ? row.text : ""])).toEqual([
      ["same", "a"],
      ["removed", "b"],
      ["added", "B"],
      ["same", "c"],
      ["added", "d"],
    ]);
    expect(r.rows[3]).toMatchObject({ oldNo: 3, newNo: 3 });
    expect(r.rows[4]).toMatchObject({ newNo: 4 });
  });

  it("highlights the changed words inside a replaced line", () => {
    const [removed, added] = diffText("const port = 80;", "const port = 8080;", opts).rows;
    expect(removed).toMatchObject({ kind: "removed", parts: [{ text: "const port = ", changed: false }, { text: "80", changed: true }, { text: ";", changed: false }] });
    expect(added).toMatchObject({ kind: "added", parts: [{ text: "const port = ", changed: false }, { text: "8080", changed: true }, { text: ";", changed: false }] });
  });

  it("can ignore whitespace and case", () => {
    expect(diffText("a  b\n", "a b\n", { ...opts, ignoreWhitespace: true })).toMatchObject({ added: 0, removed: 0 });
    expect(diffText("Hello\n", "hello\n", { ...opts, ignoreCase: true })).toMatchObject({ added: 0, removed: 0 });
    expect(diffText("Hello\n", "hello\n", opts)).toMatchObject({ added: 1, removed: 1 });
  });

  it("treats a missing final newline and CRLF line endings as plain lines", () => {
    expect(diffText("a\r\nb", "a\nb\n", { ...opts, ignoreWhitespace: true }).rows.every((r) => r.kind === "same")).toBe(true);
  });

  it("notes line ending and final newline differences the rows cannot show", () => {
    const r = diffText("a\r\nb\r\n", "a\nb", opts);
    expect(r).toMatchObject({ added: 0, removed: 0 });
    expect(r.notes).toEqual(["Line endings differ: original CRLF, changed LF.", "Only the original text ends with a newline."]);
    expect(diffText("a\nb\n", "a\nb\n", opts).notes).toEqual([]);
    expect(diffText("a\r\nb", "a\nb\n", { ...opts, ignoreWhitespace: true }).notes).toEqual([]);
  });

  it("splits lines on a lone CR (classic Mac endings)", () => {
    expect(diffText("a\rb", "a\nb", opts)).toMatchObject({ added: 0, removed: 0 });
  });

  it("keeps each side's own text for lines equal only when ignoring case", () => {
    const [row] = diffText("Hello\n", "hello\n", { ...opts, ignoreCase: true }).rows;
    expect(row).toEqual({ kind: "same", oldNo: 1, newNo: 1, text: "hello", oldText: "Hello" });
    const split = toSplit([row]);
    expect(split[0].left).toBe(row);
  });

  it("reports original text, not the normalized form, when ignoring whitespace", () => {
    const r = diffText("a  b\nx\n", "a b\ny\n", { ...opts, ignoreWhitespace: true });
    expect(r.rows.map((row) => ("text" in row ? row.text : ""))).toEqual(["a b", "x", "y"]);
    expect(r.rows[0]).toMatchObject({ oldText: "a  b" });
  });
});

describe("collapse", () => {
  const same = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`).join("\n");

  it("folds long unchanged runs, keeping context around changes", () => {
    const r = diffText(`${same(20)}\nold\n${same(20)}`, `${same(20)}\nnew\n${same(20)}`, opts);
    const folded = collapse(r.rows, 3);
    expect(folded.map((row) => row.kind)).toEqual([
      "skip", "same", "same", "same", "removed", "added", "same", "same", "same", "skip",
    ]);
    expect(folded[0]).toEqual({ kind: "skip", count: 17, start: 0 });
    expect(folded.at(-1)).toMatchObject({ kind: "skip", count: 17, start: 25 });
  });

  it("leaves short runs alone", () => {
    const r = diffText("a\nb\nc\nx", "a\nb\nc\ny", opts);
    expect(collapse(r.rows).some((row) => row.kind === "skip")).toBe(false);
  });
});

describe("toSplit", () => {
  it("faces removed lines with the lines that replaced them", () => {
    const split = toSplit(diffText("a\nb\nc\n", "a\nB\nC\nD\n", opts).rows);
    expect(split.map((s) => [s.left && "text" in s.left ? s.left.text : null, s.right && "text" in s.right ? s.right.text : null])).toEqual([
      ["a", "a"],
      ["b", "B"],
      ["c", "C"],
      [null, "D"],
    ]);
  });
});
