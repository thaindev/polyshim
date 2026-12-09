import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Annotation, Compartment, EditorSelection, EditorState, type Extension, Prec, RangeSet } from "@codemirror/state";
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  type DecorationSet,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  MatchDecorator,
  placeholder as placeholderExt,
  rectangularSelection,
  type ViewUpdate,
  ViewPlugin,
} from "@codemirror/view";
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { flushSync } from "react-dom";
import { type CodeLanguage, loadLanguage } from "./languages";
import { createSearchPanel } from "./SearchPanel";
import { editorTheme, highlightStyle } from "./theme";
import styles from "./code.module.css";

export interface Typography {
  font: "mono" | "sans";
  size: number;
  lineHeight: number;
}

/** What a tool can do to an editable editor's text from outside it (e.g. a command). */
export interface CodeEditorHandle {
  /** Whether some text is selected (not only cursors). */
  hasSelection(): boolean;
  /**
   * Replaces each selected range (or the whole document, when nothing is selected) with what
   * `edit` gives for its text, as one undo step. "changed": the text changed (or the editor
   * went away) while `edit` ran, so nothing was replaced. Rejects with what `edit` rejected
   * with, replacing nothing.
   */
  transform(edit: (text: string) => string | Promise<string>): Promise<"done" | "changed">;
  focus(): void;
}

export interface CodeEditorProps {
  ref?: Ref<CodeEditorHandle>;
  value: string;
  /** Omit for a read-only viewer (still selectable and copyable). */
  onChange?: (value: string) => void;
  /** JSON is built in; code languages are highlighted once their mode has loaded. Can change while mounted. */
  language?: "json" | "text" | CodeLanguage;
  /** Accessible name of the editable area. */
  label: string;
  placeholder?: string;
  /** 1-based line to mark as an error. */
  errorLine?: number | null;
  /** Moves the cursor there (1-based) and scrolls to it, each time `seq` changes. */
  jumpTo?: { line: number; column: number; seq: number } | null;
  /** ⌘↵ / Ctrl+Enter inside the editor. */
  onModEnter?: () => void;
  /** Line numbers and fold markers; off for short snippets. Default true. */
  gutters?: boolean;
  /** Wrap long lines (default true); off, they scroll sideways. Can change while mounted. */
  wrap?: boolean;
  /**
   * Editing as in a code editor: several cursors (⌥-click, ⇧⌥-drag for a column, ⌘D),
   * Tab indents (Esc then Tab leaves the editor), brackets and quotes close themselves,
   * the selection's other occurrences are marked. Read at mount; only when editable.
   */
  codeEditing?: boolean;
  /** The text's font, size (px) and line height; the theme's when omitted. Can change while mounted. */
  typography?: Typography;
  /** Marks every occurrence of this text, ignoring case (e.g. what a list was searched for). */
  highlight?: string;
}

/** Marks transactions that come from the `value` prop, so they are not echoed to `onChange`. */
const external = Annotation.define<boolean>();

/**
 * Above this many characters, edits reach `onChange` after a pause in typing:
 * building the string is O(n) (~14 ms at 15 MB), too slow for every keystroke.
 * Matches the JSON tool's large-input threshold.
 */
export const LARGE_DOC_CHARS = 1_000_000;
export const LARGE_DOC_CHANGE_DEBOUNCE_MS = 150;

/**
 * CodeMirror 6 wrapper: virtualized (only visible lines hit the DOM), so it
 * stays fast on multi-megabyte documents. ⌘F opens find (and replace when
 * editable). Configuration is fixed at mount; `value` and `errorLine` update
 * live. Large documents report edits debounced, flushed on ⌘↵ and on blur.
 */
export function CodeEditor(props: CodeEditorProps) {
  const { value, onChange, language = "json", label, placeholder, errorLine } = props;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onModEnterRef = useRef(props.onModEnter);
  onModEnterRef.current = props.onModEnter;
  /** Text the document currently holds, to skip re-reading a large doc on every render. */
  const docText = useRef(value);
  const errorCompartment = useRef(new Compartment());
  const languageCompartment = useRef(new Compartment());
  const highlightCompartment = useRef(new Compartment());
  const wrapCompartment = useRef(new Compartment());
  const typographyCompartment = useRef(new Compartment());
  /** The language the editor is set up with; a changed `language` prop is applied below. */
  const appliedLanguage = useRef<string>(language);
  /** Pending debounced `onChange` for large documents. */
  const pendingChange = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingChange = () => {
    if (pendingChange.current !== null) clearTimeout(pendingChange.current);
    pendingChange.current = null;
  };

  /** Reports the current document now. */
  const emitChange = () => {
    cancelPendingChange();
    const v = view.current;
    if (!v) return;
    docText.current = v.state.doc.toString();
    onChangeRef.current?.(docText.current);
  };

  /** Reports a debounced edit now, if one is waiting. */
  const flushChange = () => {
    if (pendingChange.current !== null) emitChange();
  };

  useEffect(() => {
    const editable = onChangeRef.current !== undefined;
    const codeEditing = editable && props.codeEditing === true;
    const extensions: Extension[] = [
      props.gutters === false ? [] : [lineNumbers(), foldGutter(), highlightActiveLineGutter()],
      bracketMatching(),
      // Characters that look like a line break, a space or nothing (U+2028, U+00A0, U+200B …) show
      // as a dot, their code in its tooltip: pasted from a web page or a chat, they break JSON unseen.
      highlightSpecialChars({ addSpecialChars: /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/ }),
      syntaxHighlighting(highlightStyle),
      editorTheme,
      wrapCompartment.current.of(props.wrap === false ? [] : EditorView.lineWrapping),
      // Over the editor's own theme (same selectors), which comes first otherwise.
      Prec.highest(typographyCompartment.current.of(typographyTheme(props.typography))),
      EditorView.contentAttributes.of({ "aria-label": label }),
      // ⌘F / ⌘G / ⇧⌘G; the panel hides Replace when the editor is read-only.
      search({ top: true, createPanel: createSearchPanel }),
      codeEditing
        ? [
            EditorState.allowMultipleSelections.of(true),
            drawSelection(),
            // As in VS Code on macOS: ⌥-click adds a cursor (⌘-click too, CodeMirror's own), ⇧⌥-drag selects a column.
            EditorView.clickAddsSelectionRange.of((e) => (e.altKey && !e.shiftKey) || e.metaKey),
            rectangularSelection({ eventFilter: (e) => e.altKey && e.shiftKey && e.button === 0 }),
            highlightSelectionMatches(),
            closeBrackets(),
            indentOnInput(),
            keymap.of([...closeBracketsKeymap, indentWithTab]),
          ]
        : [],
      keymap.of([...defaultKeymap, ...foldKeymap, ...searchKeymap, ...(editable ? historyKeymap : [])]),
      languageCompartment.current.of(language === "json" ? json() : []),
      placeholder ? placeholderExt(placeholder) : [],
      errorCompartment.current.of([]),
      highlightCompartment.current.of([]),
      Prec.highest(
        keymap.of([
          {
            key: "Mod-Enter",
            run: () => {
              if (!onModEnterRef.current) return false;
              // Commit a debounced edit and re-render first, so the handler sees the latest text.
              flushSync(flushChange);
              onModEnterRef.current();
              return true;
            },
          },
        ]),
      ),
      editable
        ? [
            history(),
            highlightActiveLine(),
            EditorView.updateListener.of((u) => {
              if (!u.docChanged || u.transactions.some((t) => t.annotation(external))) return;
              if (u.state.doc.length > LARGE_DOC_CHARS) {
                cancelPendingChange();
                pendingChange.current = setTimeout(emitChange, LARGE_DOC_CHANGE_DEBOUNCE_MS);
              } else {
                emitChange();
              }
            }),
            EditorView.domEventHandlers({ blur: () => flushChange() }),
          ]
        : EditorState.readOnly.of(true),
    ];

    view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({ doc: value, extensions }),
    });
    // Code languages load below.
    appliedLanguage.current = language === "json" ? "json" : "text";
    return () => {
      cancelPendingChange();
      view.current?.destroy();
      view.current = null;
    };
    // Configuration is intentionally mount-only; value/errorLine sync below.
  }, []);

  useEffect(() => {
    if (language === appliedLanguage.current) return;
    let disposed = false;
    const apply = (ext: Extension) => {
      appliedLanguage.current = language;
      view.current?.dispatch({ effects: languageCompartment.current.reconfigure(ext) });
    };
    if (language === "json") apply(json());
    else if (language === "text") apply([]);
    else void loadLanguage(language).then((ext) => !disposed && apply(ext));
    return () => {
      disposed = true;
    };
  }, [language]);

  useEffect(() => {
    view.current?.dispatch({ effects: wrapCompartment.current.reconfigure(props.wrap === false ? [] : EditorView.lineWrapping) });
  }, [props.wrap]);

  const { font, size, lineHeight } = props.typography ?? {};
  useEffect(() => {
    view.current?.dispatch({ effects: typographyCompartment.current.reconfigure(typographyTheme(props.typography)) });
  }, [font, size, lineHeight]);

  useEffect(() => {
    view.current?.dispatch({ effects: highlightCompartment.current.reconfigure(matchHighlighter(props.highlight)) });
  }, [props.highlight]);

  useEffect(() => {
    const v = view.current;
    // Usually `value` is the string we just reported via onChange: same reference, O(1) compare.
    if (!v || value === docText.current) return;
    // The new value replaces the document, including any edit still waiting to be reported.
    cancelPendingChange();
    docText.current = value;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value }, annotations: external.of(true) });
  }, [value]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ effects: errorCompartment.current.reconfigure(errorLineDecoration(v.state, errorLine)) });
  }, [errorLine, value]);

  useImperativeHandle(
    props.ref,
    () => ({
      hasSelection: () => view.current?.state.selection.ranges.some((r) => !r.empty) ?? false,
      focus: () => view.current?.focus(),
      async transform(edit) {
        const v = view.current;
        if (!v) return "changed";
        const { state } = v;
        const ranges = state.selection.ranges.some((r) => !r.empty) ? state.selection.ranges.filter((r) => !r.empty) : [{ from: 0, to: state.doc.length }];
        // One after another: a command may call the backend.
        const texts: string[] = [];
        for (const range of ranges) texts.push(await edit(state.sliceDoc(range.from, range.to)));
        if (view.current !== v || v.state.doc !== state.doc) return "changed";
        const changes = ranges.map((range, i) => ({ from: range.from, to: range.to, insert: texts[i] }));
        // Replaced text stays selected, so the next command works on it; a whole document
        // replaced keeps the cursor where it was.
        const all = ranges.length === 1 && ranges[0].from === 0 && ranges[0].to === state.doc.length && state.selection.main.empty;
        const mapped = state.changes(changes);
        v.dispatch({
          changes: mapped,
          selection: all
            ? EditorSelection.cursor(Math.min(state.selection.main.head, mapped.newLength))
            : EditorSelection.create(
                ranges.map((range, i) => {
                  const start = mapped.mapPos(range.from, -1);
                  return EditorSelection.range(start, start + texts[i].length);
                }),
                ranges.length === state.selection.ranges.length ? state.selection.mainIndex : 0,
              ),
          scrollIntoView: true,
          userEvent: "input.command",
        });
        return "done";
      },
    }),
    [],
  );

  const jumpSeq = props.jumpTo?.seq;
  useEffect(() => {
    const v = view.current;
    const to = props.jumpTo;
    if (!v || !to) return;
    const line = v.state.doc.line(Math.min(Math.max(to.line, 1), v.state.doc.lines));
    const pos = Math.min(line.from + Math.max(to.column - 1, 0), line.to);
    v.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    v.focus();
    // Only a new jump moves the cursor, not every render.
  }, [jumpSeq]);

  return <div ref={host} className={styles.editor} />;
}

function typographyTheme(t: Typography | undefined): Extension {
  if (!t) return [];
  return EditorView.theme({
    "&": { fontSize: `${t.size}px` },
    ".cm-scroller": { fontFamily: t.font === "mono" ? "var(--mono)" : "var(--font)", lineHeight: String(t.lineHeight) },
  });
}

function errorLineDecoration(state: EditorState, line: number | null | undefined): Extension {
  if (!line || line < 1 || line > state.doc.lines) return [];
  const from = state.doc.line(line).from;
  const deco = Decoration.line({ class: "cm-errorLine" }).range(from);
  return EditorView.decorations.of(RangeSet.of([deco]));
}

/** Marks `text` wherever it is (any case); only the lines on screen are searched. */
function matchHighlighter(text: string | undefined): Extension {
  const q = text?.trim();
  if (!q) return [];
  const matcher = new MatchDecorator({
    regexp: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
    decoration: Decoration.mark({ class: "cm-searchMatch" }),
  });
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = matcher.createDeco(view);
      }
      update(u: ViewUpdate) {
        this.decorations = matcher.updateDeco(u, this.decorations);
      }
    },
    { decorations: (p) => p.decorations },
  );
}
