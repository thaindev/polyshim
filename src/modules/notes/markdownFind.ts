// Find (and replace) in a Markdown note's editor: a ProseMirror plugin that marks every match of
// a query (any case) and which one is current. The find bar and the notes list's search set the
// query; the bar moves between matches and replaces them.

import { Extension } from "@tiptap/react";
import type { Node as PMNode } from "@tiptap/pm/model";
import { type EditorState, Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface Match {
  from: number;
  to: number;
}

interface FindState {
  query: string;
  matches: Match[];
  /** Index of the current match, or -1 when none is (only highlighted, as for the list's search). */
  current: number;
  decorations: DecorationSet;
}

export const findKey = new PluginKey<FindState>("markdownFind");

/** Every match of `query` (any case) in the document's text, block by block (a match doesn't cross blocks). */
export function findMatches(doc: PMNode, query: string): Match[] {
  const q = query.toLowerCase();
  if (!q) return [];
  const matches: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // One character per position: text as it is, any other inline node (a line break) as one that can't match.
    let text = "";
    node.forEach((child) => {
      text += child.isText ? child.text : "￼".repeat(child.nodeSize);
    });
    const lower = text.toLowerCase();
    for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, i + q.length)) {
      matches.push({ from: pos + 1 + i, to: pos + 1 + i + q.length });
    }
    return false;
  });
  return matches;
}

function build(doc: PMNode, query: string, current: number): FindState {
  const matches = findMatches(doc, query);
  const at = current >= matches.length ? matches.length - 1 : current;
  const decorations = DecorationSet.create(
    doc,
    matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === at ? "find-match find-current" : "find-match" })),
  );
  return { query, matches, current: at, decorations };
}

type Meta = { query: string } | { current: number };

export const MarkdownFind = Extension.create({
  name: "markdownFind",
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: (_, state) => build(state.doc, "", -1),
          apply(tr, value) {
            const meta = tr.getMeta(findKey) as Meta | undefined;
            if (meta && "query" in meta) return build(tr.doc, meta.query, -1);
            if (meta && "current" in meta) return build(tr.doc, value.query, meta.current);
            return tr.docChanged ? build(tr.doc, value.query, value.current) : value;
          },
        },
        props: {
          decorations: (state) => findKey.getState(state)?.decorations,
        },
      }),
    ];
  },
});

export function findState(state: EditorState): FindState {
  return findKey.getState(state)!;
}

/** Marks every match of `query`, none current. */
export function setQuery(tr: Transaction, query: string): Transaction {
  return tr.setMeta(findKey, { query } satisfies Meta);
}

/** Makes the next (or previous) match from the cursor current, selected and on screen. False when there is none. */
export function goTo(state: EditorState, dispatch: (tr: Transaction) => void, back: boolean): boolean {
  const { matches, current } = findState(state);
  if (!matches.length) return false;
  let i: number;
  if (current >= 0) i = (current + (back ? -1 : 1) + matches.length) % matches.length;
  else {
    const at = state.selection.from;
    const after = matches.findIndex((m) => m.from >= at);
    // Back: the last one before the cursor; on: the first one at or after it. Past either end, round.
    if (back) i = (after < 0 ? matches.length : after) - 1;
    else i = after;
    if (i < 0) i = back ? matches.length - 1 : 0;
  }
  const m = matches[i];
  dispatch(
    state.tr
      .setSelection(TextSelection.create(state.doc, m.from, m.to))
      .setMeta(findKey, { current: i } satisfies Meta)
      .scrollIntoView(),
  );
  return true;
}

/** Replaces the current match (with none current, goes to the first one first), then goes to the next one after it. */
export function replaceCurrent(view: { state: EditorState; dispatch: (tr: Transaction) => void }, replacement: string): void {
  const { matches, current } = findState(view.state);
  if (current < 0) {
    goTo(view.state, view.dispatch, false);
    return;
  }
  const m = matches[current];
  // None current: the next is found from the cursor, after what was just written (which may itself match).
  view.dispatch(view.state.tr.insertText(replacement, m.from, m.to).setMeta(findKey, { current: -1 } satisfies Meta));
  goTo(view.state, view.dispatch, false);
}

/** Replaces every match: one step for ⌘Z. */
export function replaceAll(state: EditorState, dispatch: (tr: Transaction) => void, replacement: string): number {
  const { matches } = findState(state);
  if (!matches.length) return 0;
  const tr = state.tr;
  for (const m of [...matches].reverse()) tr.insertText(replacement, m.from, m.to);
  dispatch(tr);
  return matches.length;
}
