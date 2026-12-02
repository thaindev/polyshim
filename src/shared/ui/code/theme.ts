import { HighlightStyle } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

/** Colors come from CSS tokens in global.css, so light/dark switch without reconfiguring. */
export const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--text)",
    backgroundColor: "transparent",
    fontSize: "var(--fs-sm)",
  },
  "&.cm-focused": { outline: "none" },
  // The pane border shows focus (io.module.css); skip the global ring.
  ".cm-content:focus-visible": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "1.5" },
  ".cm-content": { padding: "8px 0", caretColor: "var(--text)" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--muted)", border: "none" },
  ".cm-activeLine": { backgroundColor: "var(--code-active-line)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--text)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--accent-soft) !important",
  },
  ".cm-matchingBracket": { backgroundColor: "var(--accent-soft)", outline: "none" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--hover)", border: "none", color: "var(--muted)" },
  ".cm-placeholder": { color: "var(--muted)" },
  ".cm-errorLine": { backgroundColor: "var(--err-bg)" },

  // Find panel (⌘F): the panel itself is SearchPanel.tsx; this is its container and the matches.
  ".cm-panels": { backgroundColor: "transparent", color: "var(--text)" },
  ".cm-panels-top": { borderBottom: "none" },
  ".cm-searchMatch": { backgroundColor: "var(--warn-bg)", borderRadius: "2px" },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "var(--accent-soft)",
    outline: "1px solid var(--accent)",
  },
});

export const highlightStyle = HighlightStyle.define([
  { tag: t.propertyName, color: "var(--code-key)" },
  { tag: t.string, color: "var(--code-string)" },
  { tag: t.number, color: "var(--code-number)" },
  { tag: [t.bool, t.null], color: "var(--code-keyword)" },
  // Generated code (cURL tool): keywords and types stand out, comments recede.
  { tag: [t.keyword, t.atom, t.operatorKeyword, t.modifier, t.controlKeyword], color: "var(--code-keyword)" },
  { tag: [t.typeName, t.className, t.standard(t.variableName)], color: "var(--code-key)" },
  { tag: t.comment, color: "var(--muted)", fontStyle: "italic" },
  { tag: [t.brace, t.squareBracket, t.separator, t.punctuation], color: "var(--muted)" },
]);
