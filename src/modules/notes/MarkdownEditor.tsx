// A Markdown note's editor: a document editor (TipTap, on ProseMirror, as Jira's and
// Confluence's are), not Markdown text with its marks hidden. What is written is a heading, a
// list, a code block; Markdown is only how the note is saved (so copying the note, or sending
// it to another tool, gives Markdown) and a way to type: "# " starts a heading, "- " a list,
// "[] " a task, "```" a code block, **bold**, `code`. Tables, images and links are GFM's.

import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import Image from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { renderTableToMarkdown, Table as TableNode, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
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
import type { Fragment } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import {
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Bold,
  ChevronDown,
  ChevronUp,
  Code,
  Columns3,
  Info,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  type LucideIcon,
  Minus,
  Quote,
  Rows3,
  SquareCode,
  Strikethrough,
  Table,
  Trash2,
  X,
} from "lucide-react";
import { type KeyboardEvent, type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { canOpen, openLink } from "../../shared/lib/openLink";
import type { Typography } from "../../shared/ui/code/CodeEditor";
import { BLOCK_LANGUAGES, lowlight } from "./codeBlockLanguages";
import styles from "./MarkdownEditor.module.css";
import { findState, goTo, MarkdownFind, replaceAll, replaceCurrent, setQuery } from "./markdownFind";
import { linesAsParagraphs } from "./model/pastedLines";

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

/**
 * marked reads a paragraph's text with rules that match at its start (`^…`), tried at every piece.
 * WebKit's regex engine, when one fails, also tries every later position: each try reads the rest
 * of the text, quadratic, and a 240 KB JSON switched to Markdown froze the app. Sticky (`y`), from
 * position 0, a rule matches what `^` says and stops there. marked is one, shared by every editor.
 */
class AtStart extends RegExp {
  exec(text: string) {
    this.lastIndex = 0;
    return super.exec(text);
  }
}
const anchored = new WeakSet<object>();
function anchorInlineRules(editor: Editor) {
  type Marked = { Lexer: { rules: { inline: Record<string, Record<string, unknown>> } } };
  const marked = (editor.markdown as unknown as { markedInstance: Marked }).markedInstance;
  if (anchored.has(marked)) return;
  anchored.add(marked);
  for (const rules of Object.values(marked.Lexer.rules.inline))
    for (const [name, rule] of Object.entries(rules))
      if (rule instanceof RegExp && !(rule instanceof AtStart) && rule.source.startsWith("^") && !/[gmy]/.test(rule.flags))
        rules[name] = new AtStart(rule.source, rule.flags + "y");
}

/**
 * TipTap writes every &, < and > in text as &amp;, &lt;, &gt;, so a saved "A & B" reads "A &amp; B"
 * in Text mode and in the list. Only what Markdown would read otherwise is written so: & before an
 * entity's name (&amp;lt;), < before a tag (&lt;b>), > starting a text (a quote). Code is as written.
 * The manager's encoding is private: replaced on this editor's instance.
 */
function writeCharactersAsThey(editor: Editor) {
  const manager = editor.markdown as unknown as {
    codeTypes: Set<string>;
    escapeMarkdownSyntax(text: string): string;
    encodeTextForMarkdown(text: string, node: { marks?: (string | { type: string })[] }, parent?: { type?: string }): string;
  };
  manager.encodeTextForMarkdown = (text, node, parent) => {
    const code = (parent?.type && manager.codeTypes.has(parent.type)) || (node.marks ?? []).some((m) => manager.codeTypes.has(typeof m === "string" ? m : m.type));
    if (code) return text;
    const encoded = text
      .replace(/&(?=[A-Za-z][A-Za-z0-9]*;|#\d+;|#[xX][0-9A-Fa-f]+;)/g, "&amp;")
      .replace(/<(?=[A-Za-z/!?])/g, "&lt;")
      .replace(/^>/, "&gt;");
    return manager.escapeMarkdownSyntax(encoded);
  };
}

const EXTENSIONS = [
  // Links aren't followed on click: the app's window would go to them.
  StarterKit.configure({ codeBlock: false, link: { openOnClick: false }, underline: false }),
  // Its Markdown tokenizer looked for <u> by lowercasing the rest of the text at every piece marked
  // reads: quadratic, a 240 KB JSON switched to Markdown froze the app. marked's text already stops
  // at every <, where the tokenizer is tried, so it needs no look-ahead.
  Underline.extend({
    markdownTokenizer: { ...Underline.config.markdownTokenizer!, start: () => -1 },
  }),
  // Tab / ⇧Tab indent in a code block (2 spaces, as in a Code note); elsewhere Tab is as before.
  CodeBlockLowlight.extend({ addNodeView: () => ReactNodeViewRenderer(CodeBlockView) }).configure({ lowlight, enableTabIndentation: true, tabSize: 2 }),
  TaskList,
  TaskItem.configure({ nested: true }),
  // Tab goes to the next cell (a new row after the last). Markdown has no merged cells.
  TableNode.extend({
    // Written as GitHub and Jira write a table: cells not padded to the column's width (TipTap's
    // are), so a table pasted in is saved as it came.
    renderMarkdown: (node, h) =>
      renderTableToMarkdown(node, h)
        .replace(/^\n+|\n+$/g, "")
        .replace(/ {2,}\|/g, " |")
        .replace(/-{4,}/g, "---"),
  }),
  TableRow,
  TableHeader,
  TableCell,
  // In a line of text, as Markdown's ![alt](src) is. Shown from https (the window's CSP).
  Image.configure({ inline: true }),
  Placeholder.configure({ placeholder: "Write here. Type # for a heading, - for a list, [] for a task, ``` for code" }),
  Markdown.extend({
    onBeforeCreate(event) {
      this.parent?.(event);
      writeCharactersAsThey(this.editor);
      anchorInlineRules(this.editor);
    },
  }),
  MarkdownFind,
];

export interface MarkdownEditorHandle {
  focus(): void;
}

/** What the toolbar's buttons do, and their keys (TipTap's). Link opens the link bar; Table, in a table, its menu. */
const ACTIONS: { label: string; key?: string; icon: LucideIcon; mark?: string; node?: string; run: (editor: Editor, openLink: () => void) => void }[] = [
  { label: "Bold", key: "⌘B", icon: Bold, mark: "bold", run: (e) => e.chain().focus().toggleBold().run() },
  { label: "Italic", key: "⌘I", icon: Italic, mark: "italic", run: (e) => e.chain().focus().toggleItalic().run() },
  { label: "Strikethrough", key: "⇧⌘S", icon: Strikethrough, mark: "strike", run: (e) => e.chain().focus().toggleStrike().run() },
  { label: "Code", key: "⌘E", icon: Code, mark: "code", run: (e) => e.chain().focus().toggleCode().run() },
  { label: "List", key: "⇧⌘8", icon: List, node: "bulletList", run: (e) => e.chain().focus().toggleBulletList().run() },
  { label: "Numbered list", key: "⇧⌘7", icon: ListOrdered, node: "orderedList", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { label: "Task", key: "⇧⌘9", icon: ListChecks, node: "taskList", run: (e) => e.chain().focus().toggleTaskList().run() },
  { label: "Code block", key: "⌥⌘C", icon: SquareCode, node: "codeBlock", run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { label: "Quote", key: "⇧⌘B", icon: Quote, node: "blockquote", run: (e) => e.chain().focus().toggleBlockquote().run() },
  { label: "Link", icon: Link, mark: "link", run: (_, openLink) => openLink() },
  { label: "Table", icon: Table, node: "table", run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { label: "Horizontal rule", icon: Minus, run: (e) => e.chain().focus().setHorizontalRule().run() },
];

/** The Table button's menu, in a table. Its first row stays the header: Markdown's tables have one. */
const TABLE_ACTIONS: { label: string; icon: LucideIcon; run: (editor: Editor) => void }[] = [
  { label: "Add row above", icon: BetweenHorizontalStart, run: (e) => e.chain().focus().addRowBefore().run() },
  { label: "Add row below", icon: BetweenHorizontalEnd, run: (e) => e.chain().focus().addRowAfter().run() },
  { label: "Add column before", icon: BetweenVerticalStart, run: (e) => e.chain().focus().addColumnBefore().run() },
  { label: "Add column after", icon: BetweenVerticalEnd, run: (e) => e.chain().focus().addColumnAfter().run() },
  { label: "Delete row", icon: Rows3, run: (e) => e.chain().focus().deleteRow().run() },
  { label: "Delete column", icon: Columns3, run: (e) => e.chain().focus().deleteColumn().run() },
  { label: "Delete table", icon: Trash2, run: (e) => e.chain().focus().deleteTable().run() },
];

const BLOCK_STYLES = [
  { value: "0", label: "Normal text" },
  { value: "1", label: "Heading 1" },
  { value: "2", label: "Heading 2" },
  { value: "3", label: "Heading 3" },
];

/** Inside a table, the Table button opens what is done to it (a menu, so the toolbar keeps its size). */
function TableMenu({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  // Closes on a click elsewhere (not the Table button: it closes it itself) or Esc.
  useEffect(() => {
    const onDown = (e: MouseEvent) => !root.current?.parentElement?.contains(e.target as Node) && onClose();
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div ref={root} className={styles.menu} role="group" aria-label="Table">
      {TABLE_ACTIONS.map((a, i) => (
        <span key={a.label} className={styles.menuGroup}>
          {(i === 2 || i === 4) && <span className={styles.menuDivider} aria-hidden />}
          <button
            type="button"
            className={styles.menuItem}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onClose();
              a.run(editor);
            }}
          >
            <a.icon size={14} aria-hidden />
            {a.label}
          </button>
        </span>
      ))}
    </div>
  );
}

function Toolbar({ editor, openLink }: { editor: Editor; openLink: () => void }) {
  const [tableMenu, setTableMenu] = useState(false);
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      level: ([1, 2, 3] as const).find((level) => e.isActive("heading", { level })) ?? 0,
      active: ACTIONS.map((a) => (a.mark ?? a.node ? e.isActive((a.mark ?? a.node)!) : false)),
      inTable: e.isActive("table"),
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
          {(i === 4 || i === 7 || i === 9) && <span className={styles.divider} aria-hidden />}
          {a.node === "table" && state.inTable ? (
            <span className={styles.menuAnchor}>
              <button
                type="button"
                className={styles.button}
                aria-label="Table"
                aria-pressed
                aria-expanded={tableMenu}
                title="Rows, columns, delete the table"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setTableMenu(!tableMenu)}
              >
                <a.icon size={14} aria-hidden />
                <ChevronDown size={10} aria-hidden />
              </button>
              {tableMenu && <TableMenu editor={editor} onClose={() => setTableMenu(false)} />}
            </span>
          ) : (
            <button
              type="button"
              className={styles.button}
              aria-label={a.label}
              aria-pressed={a.mark || a.node ? state.active[i] : undefined}
              title={a.key ? `${a.label} (${a.key})` : a.label}
              // Keeps the selection: the button works on it.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => a.run(editor, openLink)}
            >
              <a.icon size={14} aria-hidden />
            </button>
          )}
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

/** The selected text's link: its address, written or changed here; empty removes it. */
function LinkBar(props: { editor: Editor; href: string; onClose: () => void }) {
  const { editor } = props;
  const [href, setHref] = useState(props.href);
  const apply = () => {
    const url = href.trim();
    const chain = editor.chain().focus().extendMarkRange("link");
    if (!url) chain.unsetLink().run();
    // Nothing selected, and not in a link: the address is the text.
    else if (editor.state.selection.empty && !editor.isActive("link")) chain.insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] }).run();
    else chain.setLink({ href: url }).run();
    props.onClose();
  };
  return (
    <div className={styles.findBar} role="group" aria-label="Link">
      <input
        autoFocus
        className={`${styles.findInput} ${styles.linkInput}`}
        aria-label="Link address"
        placeholder="https://"
        value={href}
        onChange={(e) => setHref(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") apply();
          else if (e.key === "Escape") props.onClose();
          else return;
          e.preventDefault();
        }}
      />
      <button type="button" className={styles.findText} title="Link the selection (↵)" onClick={apply}>
        Apply
      </button>
      {canOpen(href) && (
        <button type="button" className={styles.findText} title="Open in your browser (or ⌘-click the link)" onClick={() => openLink(href)}>
          Open
        </button>
      )}
      {props.href && (
        <button
          type="button"
          className={styles.findText}
          aria-label="Remove link"
          title="Remove the link, keeping its text"
          onClick={() => {
            editor.chain().focus().extendMarkRange("link").unsetLink().run();
            props.onClose();
          }}
        >
          Remove
        </button>
      )}
      <button type="button" className={styles.button} aria-label="Close link" title="Close (esc)" onClick={props.onClose}>
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

/**
 * What is copied from the document: its text, without Markdown's marks (the note's Raw view, or
 * its Copy button, gives Markdown). A block a line; a table's cells split by tabs (a spreadsheet
 * takes them as cells), its rows by lines; an image is its alt text.
 */
function plainText(content: Fragment): string {
  if (content.firstChild?.isInline) return content.textBetween(0, content.size, "\n", (leaf) => (leaf.type.name === "hardBreak" ? "\n" : (leaf.attrs.alt ?? "")));
  const lines: string[] = [];
  content.forEach((node) => {
    if (node.type.name === "table") {
      node.forEach((row) => {
        const cells: string[] = [];
        row.forEach((cell) => cells.push(plainText(cell.content).replace(/\s*\n\s*/g, " ")));
        lines.push(cells.join("\t"));
      });
    } else if (node.isTextblock) lines.push(plainText(node.content));
    else if (!node.isLeaf) lines.push(plainText(node.content));
  });
  return lines.join("\n");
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
  // The link bar's address while it is open.
  const [link, setLink] = useState<string | null>(null);
  // ⌘ held: links show the hand, as ⌘-click opens them (a plain click is for editing).
  const [metaHeld, setMetaHeld] = useState(false);
  useEffect(() => {
    const follow = (e: { metaKey: boolean }) => setMetaHeld(e.metaKey);
    const release = () => setMetaHeld(false);
    window.addEventListener("keydown", follow);
    window.addEventListener("keyup", follow);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", follow);
      window.removeEventListener("keyup", follow);
      window.removeEventListener("blur", release);
    };
  }, []);
  const edited = useRef(false);
  const [reformats, setReformats] = useState(false);
  const findInput = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    extensions: EXTENSIONS,
    content: props.value,
    contentType: "markdown",
    editorProps: {
      attributes: { "aria-label": props.label, spellcheck: "false" },
      // ⌘-click opens a link in the default browser; a plain click puts the cursor in it, to edit.
      handleClick: (_view, _pos, event) => {
        if (!event.metaKey) return false;
        const link = (event.target as HTMLElement).closest("a[href]");
        if (!link || !openLink(link.getAttribute("href")!)) return false;
        event.preventDefault();
        return true;
      },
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
      // Copied text is the text as read (Raw view copies Markdown). Rich apps get ProseMirror's HTML too.
      clipboardTextSerializer: (slice) => trimEnd(plainText(slice.content)),
      // Plain text pasted in is read as Markdown (a pasted "# title" is a heading), a line a
      // paragraph (`linesAsParagraphs`); not in a code block, nor what was copied from a note
      // (ProseMirror's own HTML keeps its form).
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData("text/plain");
        const html = event.clipboardData?.getData("text/html") ?? "";
        const editor = editorRef.current;
        if (!text || !editor?.markdown || html.includes("data-pm-slice") || view.state.selection.$from.parent.type.spec.code) return false;
        editor.commands.insertContent(linesAsParagraphs(editor.markdown.parse(text)));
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
      {editor && <Toolbar editor={editor} openLink={() => setLink(editor.getAttributes("link").href ?? "")} />}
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
      {editor && link !== null && (
        <LinkBar
          editor={editor}
          href={link}
          onClose={() => {
            setLink(null);
            editor.commands.focus();
          }}
        />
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
        data-meta-held={metaHeld || undefined}
        // ⌘ pressed while the window was elsewhere: known at the next move.
        onMouseMove={(e) => setMetaHeld(e.metaKey)}
        style={{ fontFamily: font === "mono" ? "var(--mono)" : "var(--font)", fontSize: `${size}px`, lineHeight }}
      />
    </div>
  );
}
