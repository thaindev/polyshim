import { Check, ChevronDown, ChevronRight, Link2 } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildJsonTree } from "../../lib/json";
import {
  type JsonTreeData,
  type TreeRow,
  allContainerIds,
  expandedToDepth,
  flattenTree,
  kindOf,
  rowPath,
  treeKeyAction,
  valueText,
} from "../../lib/jsonTree";
import { lastResult, useAutoRun } from "../../hooks/useAutoRun";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { Button, SearchField } from "..";
import styles from "./tree.module.css";

const ROW_HEIGHT = 22;
/** Rows rendered above/below the viewport to avoid blank flashes while scrolling. */
const OVERSCAN = 20;
/** Used until the real height is measured (and in environments without layout). */
const FALLBACK_HEIGHT = 600;
const DEFAULT_DEPTH = 2;
const COPIED_FEEDBACK_MS = 1200;
/** Filtering a large tree takes tens of ms, so wait for a pause in typing. */
const SEARCH_DEBOUNCE_MS = 150;

/**
 * Collapsible, searchable tree of a JSON document. The tree is built in Rust
 * (off the UI thread) and only rows in view are rendered, so large documents
 * stay responsive. Keyboard: arrows, Home/End, Enter/Space (WAI-ARIA tree
 * pattern), and ⌘C copies the active row's path.
 */
export function JsonTree({ text }: { text: string }) {
  // While a new document builds, the previous tree stays on screen.
  const state = useAutoRun(text.trim() ? text : null, buildJsonTree, 0);
  const tree = lastResult(state);

  // Expanded containers belong to one document; a new one starts at the default depth.
  const [expandedState, setExpandedState] = useState<{ tree: JsonTreeData | null; ids: Set<number> }>({
    tree: null,
    ids: new Set(),
  });
  let expanded = expandedState.ids;
  if (tree && expandedState.tree !== tree) {
    expanded = expandedToDepth(tree, DEFAULT_DEPTH);
    setExpandedState({ tree, ids: expanded });
  }
  const setExpanded = (update: (prev: Set<number>) => Set<number>) =>
    setExpandedState((s) => ({ tree: s.tree, ids: update(s.ids) }));

  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS);
  const rows = useMemo(
    () => (tree ? flattenTree(tree, expanded, debouncedQuery) : []),
    [tree, expanded, debouncedQuery],
  );

  /** Opens/closes a container; toggles when `open` is omitted. */
  const setOpen = (id: number, open?: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      const shouldOpen = open ?? !next.has(id);
      if (shouldOpen) next.add(id);
      else next.delete(id);
      return next;
    });

  if (state.status === "error" || state.status === "idle") return <p className={styles.empty}>Not valid JSON</p>;
  if (!tree) return <p className={styles.empty}>Building tree…</p>;

  return (
    <div className={styles.tree}>
      <div className={styles.toolbar}>
        <SearchField
          className={styles.search}
          label="Search tree"
          placeholder="Search keys and values"
          value={query}
          onValueChange={setQuery}
        />
        <Button onClick={() => setExpanded(() => allContainerIds(tree))}>Expand all</Button>
        <Button onClick={() => setExpanded(() => new Set())}>Collapse all</Button>
      </div>
      <VirtualRows tree={tree} rows={rows} setOpen={setOpen} />
    </div>
  );
}

function VirtualRows({
  tree,
  rows,
  setOpen,
}: {
  tree: JsonTreeData;
  rows: TreeRow[];
  setOpen: (id: number, open?: boolean) => void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(FALLBACK_HEIGHT);
  const rowIdPrefix = useId();

  // Active row by node id, so it survives expand/collapse and filtering.
  const [activeId, setActiveId] = useState<number | null>(null);
  // Memoized: scrolling re-renders on every frame, and rows can number in the hundreds of thousands.
  const activeIndex = useMemo(() => Math.max(0, rows.findIndex((r) => r.id === activeId)), [rows, activeId]);

  const [copiedId, setCopiedId] = useState<number | null>(null);
  const copyPath = async (index: number) => {
    await navigator.clipboard.writeText(rowPath(rows, index));
    const id = rows[index].id;
    setCopiedId(id);
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), COPIED_FEEDBACK_MS);
  };

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight || FALLBACK_HEIGHT));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scrollToRow = (index: number) => {
    const el = viewport.current;
    if (!el) return;
    const top = index * ROW_HEIGHT;
    const next = top < el.scrollTop ? top : top + ROW_HEIGHT > el.scrollTop + height ? top + ROW_HEIGHT - height : null;
    if (next !== null) {
      el.scrollTop = next;
      setScrollTop(next);
    }
  };

  const activate = (index: number) => {
    setActiveId(rows[index].id);
    scrollToRow(index);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (rows.length === 0) return;
    const copyShortcut = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c";
    if (copyShortcut) {
      // Let normal copy win when the user selected text in a value.
      if (window.getSelection()?.toString()) return;
      e.preventDefault();
      void copyPath(activeIndex);
      return;
    }
    const action = treeKeyAction(rows, activeIndex, e.key);
    if (!action) return;
    e.preventDefault();
    if (action.type === "move") activate(action.index);
    else setOpen(action.id, action.type === "expand");
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW_HEIGHT) + OVERSCAN);
  const rowDomId = (row: TreeRow) => `${rowIdPrefix}-${row.id}`;

  return (
    <div
      ref={viewport}
      className={styles.viewport}
      role="tree"
      aria-label="JSON tree"
      tabIndex={0}
      aria-activedescendant={rows.length ? rowDomId(rows[activeIndex]) : undefined}
      onKeyDown={onKeyDown}
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
    >
      <div style={{ height: rows.length * ROW_HEIGHT, position: "relative" }}>
        {rows.slice(first, last).map((row, i) => {
          const index = first + i;
          return (
            <Row
              key={row.id}
              id={rowDomId(row)}
              tree={tree}
              row={row}
              path={rowPath(rows, index)}
              top={index * ROW_HEIGHT}
              active={index === activeIndex}
              copied={copiedId === row.id}
              onSelect={() => {
                setActiveId(row.id);
                viewport.current?.focus({ preventScroll: true });
              }}
              onToggle={() => setOpen(row.id)}
              onCopyPath={() => void copyPath(index)}
            />
          );
        })}
      </div>
    </div>
  );
}

function Row(props: {
  id: string;
  tree: JsonTreeData;
  row: TreeRow;
  path: string;
  top: number;
  active: boolean;
  copied: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onCopyPath: () => void;
}) {
  const { tree, row, path } = props;
  const container = row.container;
  return (
    // Keyboard is handled by the tree (aria-activedescendant); clicks just pick the row.
    <div
      id={props.id}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-expanded={container ? row.expanded : undefined}
      aria-selected={props.active}
      title={path || undefined}
      className={`${styles.row} ${props.active ? styles.active : ""}`}
      style={{ top: props.top, height: ROW_HEIGHT, "--depth": row.depth } as CSSProperties}
      onClick={props.onSelect}
    >
      {container ? (
        <button
          type="button"
          tabIndex={-1}
          className={styles.caret}
          aria-label={row.expanded ? "Collapse" : "Expand"}
          onClick={props.onToggle}
        >
          {row.expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
      ) : (
        <span className={styles.caret} />
      )}
      {row.key !== null && (
        <>
          <span className={typeof row.key === "number" ? styles.index : styles.key}>
            {typeof row.key === "number" ? row.key : JSON.stringify(row.key)}
          </span>
          <span className={styles.colon}>:</span>
        </>
      )}
      <span className={`${styles.value} ${styles[kindOf(tree, row.id)]} ${row.match ? styles.match : ""}`}>
        {valueText(tree, row.id)}
      </span>
      {path && (
        <button
          type="button"
          tabIndex={-1}
          className={`${styles.copyPath} ${props.copied ? styles.copied : ""}`}
          aria-label={`Copy path ${path}`}
          title={props.copied ? "Copied" : `Copy path: ${path} (⌘C)`}
          onClick={props.onCopyPath}
        >
          {props.copied ? <Check size={12} /> : <Link2 size={12} />}
        </button>
      )}
    </div>
  );
}
