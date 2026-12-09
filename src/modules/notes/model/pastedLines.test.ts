import { describe, expect, it } from "vitest";
import type { JSONContent } from "@tiptap/react";
import { linesAsParagraphs } from "./pastedLines";

const text = (t: string, marks?: JSONContent["marks"]): JSONContent => (marks ? { type: "text", text: t, marks } : { type: "text", text: t });
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });

describe("lines pasted into a Markdown note", () => {
  it("are a paragraph each", () => {
    expect(linesAsParagraphs(doc(p(text("one\ntwo\nthree"))))).toEqual(doc(p(text("one")), p(text("two")), p(text("three"))));
  });

  it("keep their marks, one across lines on each part", () => {
    const bold = [{ type: "bold" }];
    expect(linesAsParagraphs(doc(p(text("a "), text("b\nc", bold), text(" d"))))).toEqual(doc(p(text("a "), text("b", bold)), p(text("c", bold), text(" d"))));
  });

  it("lose the indent of the lines after the first, which Markdown would read as code", () => {
    expect(linesAsParagraphs(doc(p(text("  #: 1\n     Đang trùng: x\n\t\tỞ đâu: y"))))).toEqual(doc(p(text("  #: 1")), p(text("Đang trùng: x")), p(text("Ở đâu: y"))));
  });

  it("drop lines with nothing but spaces", () => {
    expect(linesAsParagraphs(doc(p(text("one\n   \ntwo"))))).toEqual(doc(p(text("one")), p(text("two"))));
  });

  it("are split in lists and quotes too; a hard break (Markdown's two spaces) stays", () => {
    const hardBreak = { type: "hardBreak" };
    const item = (...content: JSONContent[]): JSONContent => ({ type: "listItem", content });
    const pasted = doc({ type: "bulletList", content: [item(p(text("item\nmore")))] }, { type: "blockquote", content: [p(text("a"), hardBreak, text("b"))] });
    expect(linesAsParagraphs(pasted)).toEqual(
      doc({ type: "bulletList", content: [item(p(text("item")), p(text("more")))] }, { type: "blockquote", content: [p(text("a"), hardBreak, text("b"))] }),
    );
  });

  it("leave what has one line as it is", () => {
    const one = doc({ type: "heading", attrs: { level: 1 }, content: [text("Title")] }, p(text("one line")), { type: "codeBlock", content: [text("a\nb")] });
    expect(linesAsParagraphs(one)).toEqual(one);
  });
});
