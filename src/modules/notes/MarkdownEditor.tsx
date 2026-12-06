// A Markdown note's editor: a document editor (TipTap, on ProseMirror, as Jira's and
// Confluence's are), not Markdown text with its marks hidden. What is written is a heading, a
// list, a code block; Markdown is only how the note is saved (so copying the note, or sending
// it to another tool, gives Markdown) and a way to type: "# " starts a heading, "- " a list,
// "[] " a task, "```" a code block, **bold**, `code`.

import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import {
  type Editor,
  EditorContent,
  NodeViewContent,
  type NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, ChevronDown, ChevronUp, Code, Info, Italic, List, ListChecks, ListOrdered, type LucideIcon, Quote, SquareCode, Strikethrough, X } from "lucide-react";
import { type KeyboardEvent, type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Typography } from "../../shared/ui/code/CodeEditor";
import { BLOCK_LANGUAGES, lowlight } from "./codeBlockLanguages";
import styles from "./MarkdownEditor.module.css";
import { findState, goTo, MarkdownFind, replaceAll, replaceCurrent, setQuery } from "./markdownFind";

/** A code block: its language (a menu) and a Copy button above the code. */
function CodeBlockView({ node, updateAttributes }: NodeViewProps) {
  const language: string = node.attrs.language ?? "";
  const [copied, setCopied] = useState(false);
  const known = BLOCK_LANGUAGES.some((l) => l.value === language);
  return (
    <NodeViewWrapper className={styles.codeBlock}>
      <div className={styles.codeHeader} contentEditable={false}>
        <span className={styles.selectField}>
          <select className={styles.select} aria-label="Code block language" value={language} onChange={(e) => updateAttributes({ language: e.target.value || null })}>
            {!known && <option value={language}>{language}</option>}
            {BLOCK_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
          <ChevronDown size={12} aria-hidden />
        </span>
        <button
          type="button"
          className={styles.codeCopy}
          title="Copy the code in this block"
          onClick={async () => {
            await navigator.clipboard.writeText(node.textContent);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <NodeViewContent<"code"> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}

const EXTENSIONS = [
  // Links aren't followed on click: the app's window would go to them.
  StarterKit.configure({ codeBlock: false, link: { openOnClick: false } }),
  // Tab / ⇧Tab indent in a code block (2 spaces, as in a Code note); elsewhere Tab is as before.
  CodeBlockLowlight.extend({ addNodeView: () => ReactNodeViewRenderer(CodeBlockView) }).configure({ lowlight, enableTabIndentation: true, tabSize: 2 }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Placeholder.configure({ placeholder: "Write here. Type # for a heading, - for a list, [] for a task, ``` for code" }),
  Markdown,
  MarkdownFind,
];

export interface MarkdownEditorHandle {
  focus(): void;
}

/** What the toolbar's buttons do, and their keys (TipTap's). */
const ACTIONS: { label: string; key: string; icon: LucideIcon; mark?: string; node?: string; run: (editor: Editor) => void }[] = [
  { label: "Bold", key: "⌘B", icon: Bold, mark: "bold", run: (e) => e.chain().focus().toggleBold().run() },
  { label: "Italic", key: "⌘I", icon: Italic, mark: "italic", run: (e) => e.chain().focus().toggleItalic().run() },
  { label: "Strikethrough", key: "⇧⌘S", icon: Strikethrough, mark: "strike", run: (e) => e.chain().focus().toggleStrike().run() },
  { label: "Code", key: "⌘E", icon: Code, mark: "code", run: (e) => e.chain().focus().toggleCode().run() },
  { label: "List", key: "⇧⌘8", icon: List, node: "bulletList", run: (e) => e.chain().focus().toggleBulletList().run() },
  { label: "Numbered list", key: "⇧⌘7", icon: ListOrdered, node: "orderedList", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { label: "Task", key: "⇧⌘9", icon: ListChecks, node: "taskList", run: (e) => e.chain().focus().toggleTaskList().run() },
  { label: "Code block", key: "⌥⌘C", icon: SquareCode, node: "codeBlock", run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { label: "Quote", key: "⇧⌘B", icon: Quote, node: "blockquote", run: (e) => e.chain().focus().toggleBlockquote().run() },
];

const BLOCK_STYLES = [
  { value: "0", label: "Normal text" },
  { value: "1", label: "Heading 1" },
  { value: "2", label: "Heading 2" },
  { value: "3", label: "Heading 3" },
];

function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      level: ([1, 2, 3] as const).find((level) => e.isActive("heading", { level })) ?? 0,
      active: ACTIONS.map((a) => e.isActive((a.mark ?? a.node)!)),
    }),
  });
  return (
    <div className={styles.toolbar} role="toolbar" aria-label="Formatting">
      <span className={`${styles.selectField} ${styles.blockStyle}`}>
        <select
          className={styles.select}
          aria-label="Text style"
          title="Normal text or a heading (⌥⌘0–3)"
          value={String(state.level)}
          onChange={(e) => {
            const level = Number(e.target.value) as 0 | 1 | 2 | 3;
            if (level) editor.chain().focus().setHeading({ level }).run();
            else editor.chain().focus().setParagraph().run();
          }}
        >
          {BLOCK_STYLES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <ChevronDown size={12} aria-hidden />
      </span>
      {ACTIONS.map((a, i) => (
        <span key={a.label} className={styles.group}>
          {(i === 4 || i === 7) && <span className={styles.divider} aria-hidden />}
          <button
            type="button"
            className={styles.button}
            aria-label={a.label}
            aria-pressed={state.active[i]}
            title={`${a.label} (${a.key})`}
            // Keeps the selection: the button works on it.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => a.run(editor)}
          >
            <a.icon size={14} aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}

/** Find and replace in the note (⌘F), above the text like the code editors' find. */
function FindBar(props: { editor: Editor; query: string; onQuery: (q: string) => void; onClose: () => void; input: Ref<HTMLInputElement> }) {
  const { editor } = props;
  const [replacement, setReplacement] = useState("");
  const { total, current } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const f = findState(e.state);
      return { total: f.matches.length, current: f.current };
    },
  });
  const go = (back: boolean) => goTo(editor.state, editor.view.dispatch, back);
  const onKey = (e: KeyboardEvent, enter: () => void) => {
    const key = e.key.toLowerCase();
    if (e.key === "Enter") enter();
    else if (e.key === "Escape") props.onClose();
    else if (e.metaKey && key === "g") go(e.shiftKey);
    // ⌘F again stays here (the notes' search would take it).
    else if (e.metaKey && key === "f") (e.target as HTMLInputElement).select();
    else return;
    e.preventDefault();
  };
  return (
    <div className={styles.findBar} role="search" aria-label="Find in the note">
      <input
        ref={props.input}
        className={styles.findInput}
        aria-label="Find"
        placeholder="Find"
        value={props.query}
        onChange={(e) => props.onQuery(e.target.value)}
        onKeyDown={(e) => onKey(e, () => go(e.shiftKey))}
      />
      <span className={styles.findCount} aria-live="polite">
        {props.query ? (total ? `${current + 1 || "–"} of ${total}` : "No results") : ""}
      </span>
      <button type="button" className={styles.button} aria-label="Previous match" title="Previous match (⇧↵, ⇧⌘G)" disabled={!total} onClick={() => go(true)}>
        <ChevronUp size={14} aria-hidden />
      </button>
      <button type="button" className={styles.button} aria-label="Next match" title="Next match (↵, ⌘G)" disabled={!total} onClick={() => go(false)}>
        <ChevronDown size={14} aria-hidden />
      </button>
      <input
        className={styles.findInput}
        aria-label="Replace"
        placeholder="Replace"
        value={replacement}
        onChange={(e) => setReplacement(e.target.value)}
        onKeyDown={(e) => onKey(e, () => replaceCurrent(editor.view, replacement))}
      />
      <button type="button" className={styles.findText} title="Replace this match (↵ in Replace)" disabled={!total} onClick={() => replaceCurrent(editor.view, replacement)}>
        Replace
      </button>
      <button type="button" className={styles.findText} aria-label="Replace all" title="Replace every match" disabled={!total} onClick={() => replaceAll(editor.state, editor.view.dispatch, replacement)}>
        All
      </button>
      <button type="button" className={styles.button} aria-label="Close find" title="Close (esc)" onClick={props.onClose}>
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

/** Without the newlines at the end: the empty paragraph kept after a last list or heading (to write on after it). */
const trimEnd = (text: string) => text.replace(/\n+$/, "");

export default function MarkdownEditor(props: {
  ref?: Ref<MarkdownEditorHandle>;
  label: string;
  value: string;
  onChange: (markdown: string) => void;
  typography: Typography;
  /** Marked in the text, as the notes list's search marks it in the code editors. */
  highlight?: string;
  /** Where "Back to …" takes a note whose text Markdown would write differently (e.g. "Code"). */
  back?: { label: string; go: () => void };
}) {
  const onChange = useRef(props.onChange);
  onChange.current = props.onChange;
  // The Markdown last given out: the same text coming back as `value` isn't loaded again.
  const emitted = useRef(props.value);
  const [find, setFind] = useState<string | null>(null);
  const edited = useRef(false);
  const [reformats, setReformats] = useState(false);
  const findInput = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    extensions: EXTENSIONS,
    content: props.value,
    contentType: "markdown",
    editorProps: {
      attributes: { "aria-label": props.label, spellcheck: "false" },
      handleKeyDown: (view, event) => {
        if (!event.metaKey || event.ctrlKey || event.altKey) return false;
        const key = event.key.toLowerCase();
        if (key === "f" && !event.shiftKey) {
          // The selection (one line of it) is what to find.
          const { from, to } = view.state.selection;
          const selected = view.state.doc.textBetween(from, to, "\n");
          setFind((open) => (selected && !selected.includes("\n") ? selected : (open ?? "")));
          requestAnimationFrame(() => findInput.current?.select());
          return true;
        }
        if (key === "g") return goTo(view.state, view.dispatch, event.shiftKey);
        return false;
      },
      // Copied text is Markdown, as the note is saved: pasted into Jira, GitHub or Slack it keeps
      // its form. Inside one code block it is the code alone.
      clipboardTextSerializer: (slice, view): string => {
        const plain = () => slice.content.textBetween(0, slice.content.size, "\n\n");
        const only = slice.content.childCount === 1 ? slice.content.firstChild : null;
        if (only?.type.spec.code) return only.textContent;
        const doc = view.state.schema.topNodeType.createAndFill(null, slice.content);
        const markdown: string | null | undefined = doc && editorRef.current?.markdown?.serialize(doc.toJSON());
        return markdown ? markdown.replace(/\n+$/, "") : plain();
      },
      // Plain text pasted in is read as Markdown (a pasted "# title" is a heading), but not in
      // a code block, nor what was copied from a note (ProseMirror's own HTML keeps its form).
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData("text/plain");
        const html = event.clipboardData?.getData("text/html") ?? "";
        if (!text || html.includes("data-pm-slice") || view.state.selection.$from.parent.type.spec.code) return false;
        editorRef.current?.commands.insertContent(text, { contentType: "markdown" });
        return true;
      },
    },
    onUpdate: ({ editor: e }) => {
      edited.current = true;
      setReformats(false);
      emitted.current = trimEnd(e.getMarkdown());
      onChange.current(emitted.current);
    },
  });
  const editorRef = useRef<Editor | null>(editor);
  editorRef.current = editor;

  // Text changed from outside (not by typing here): shown, without counting as an edit. Until it is
  // edited here, it is said when saving it would write it differently (a note switched from Text or
  // Code: * and _, HTML tags): it is still as it was, and can go back.
  useEffect(() => {
    if (!editor) return;
    if (props.value !== emitted.current) {
      emitted.current = props.value;
      edited.current = false;
      editor.commands.setContent(props.value, { contentType: "markdown", emitUpdate: false });
    }
    if (!edited.current) setReformats(trimEnd(editor.getMarkdown()) !== trimEnd(props.value));
  }, [editor, props.value]);

  // What is marked: the find bar's query while it is open, else the notes list's search.
  const marked = find ?? props.highlight ?? "";
  useEffect(() => {
    if (editor && findState(editor.state).query !== marked) editor.view.dispatch(setQuery(editor.state.tr, marked));
  }, [editor, marked]);

  useImperativeHandle(props.ref, () => ({ focus: () => editor?.commands.focus() }), [editor]);

  const { font, size, lineHeight } = props.typography;
  return (
    <div className={styles.editor}>
      {editor && <Toolbar editor={editor} />}
      {reformats && (
        <div className={styles.notice} role="status">
          <Info size={14} aria-hidden />
          <span>Editing saves this note as Markdown, which can change how parts of it are written (* and _, HTML tags).</span>
          {props.back && (
            <button type="button" className={styles.findText} onClick={props.back.go}>
              Back to {props.back.label}
            </button>
          )}
        </div>
      )}
      {editor && find !== null && (
        <FindBar
          editor={editor}
          input={findInput}
          query={find}
          onQuery={setFind}
          onClose={() => {
            setFind(null);
            editor.commands.focus();
          }}
        />
      )}
      <EditorContent
        editor={editor}
        className={styles.content}
        style={{ fontFamily: font === "mono" ? "var(--mono)" : "var(--font)", fontSize: `${size}px`, lineHeight }}
      />
    </div>
  );
}
