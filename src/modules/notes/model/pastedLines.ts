// Text pasted into a Markdown note, read as Markdown: lines one under another would be one
// paragraph (Markdown joins them), shown as lines but a block for Quote, Code block or a list.
// Each line is made a paragraph of its own instead, as Google Docs, Notion or Confluence take
// pasted lines: a block put on a line then takes that line.

import type { JSONContent } from "@tiptap/react";

/** `node` (a document Markdown was read into) with every paragraph's lines a paragraph each. */
export function linesAsParagraphs(node: JSONContent): JSONContent {
  if (!node.content) return node;
  return { ...node, content: node.content.flatMap((child) => (child.type === "paragraph" ? paragraphsOf(child) : [linesAsParagraphs(child)])) };
}

function paragraphsOf(paragraph: JSONContent): JSONContent[] {
  const lines: JSONContent[][] = [[]];
  for (const child of paragraph.content ?? []) {
    if (child.type !== "text" || !child.text?.includes("\n")) {
      lines.at(-1)!.push(child);
      continue;
    }
    // A mark across lines (bold over two) stays on each part.
    child.text.split("\n").forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) lines.at(-1)!.push({ ...child, text: part });
    });
  }
  if (lines.length === 1) return [paragraph];
  return lines
    .map((line, i) => (i === 0 ? line : withoutIndent(line)))
    .filter((line) => line.length > 0)
    .map((content) => ({ ...paragraph, content }));
}

/**
 * A line's indent goes: starting a paragraph, 4 spaces would be read as code when the note is
 * opened again (Markdown's indented code block). Before, it was inside a paragraph, where it isn't.
 */
function withoutIndent(line: JSONContent[]): JSONContent[] {
  const [first, ...rest] = line;
  if (first?.type !== "text") return line;
  const text = first.text!.replace(/^[ \t]+/, "");
  return text ? [{ ...first, text }, ...rest] : rest;
}
