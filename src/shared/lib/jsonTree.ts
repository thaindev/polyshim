// JSON tree for display, built in Rust (`json_tree`, see
// src-tauri/src/modules/json/tree.rs for the binary layout; keep in sync).
// Nodes live in typed arrays and are referred to by id (document order, root
// 0), so a million-node document costs no per-node objects; text is sliced
// from one decoded string only for the rows being shown or searched.
// Lossless: numbers keep their original text and duplicate keys are kept.

/** No key / no text. */
const NONE = 0xffffffff;

const OBJECT = 0;
const ARRAY = 1;
const STRING = 2;
const NUMBER = 3;
const TRUE = 4;
const FALSE = 5;

export type NodeKind = "object" | "array" | "string" | "number" | "boolean" | "null";
const KIND_NAMES: readonly NodeKind[] = ["object", "array", "string", "number", "boolean", "boolean", "null"];

export interface JsonTreeData {
  /** Node count; ids are 0..size-1. */
  size: number;
  kind: Uint8Array;
  /** Id just past each node's subtree: a container's children are id+1, then end[child], … */
  end: Uint32Array;
  childCount: Uint32Array;
  /** UTF-16 offsets into `strings`; NONE for the root and array items. */
  keyStart: Uint32Array;
  keyEnd: Uint32Array;
  /** Scalar text (string contents decoded, numbers as written); NONE otherwise. */
  textStart: Uint32Array;
  textEnd: Uint32Array;
  strings: string;
}

/** Wraps the `json_tree` reply without copying the arrays. */
export function decodeJsonTree(buffer: ArrayBuffer): JsonTreeData {
  const [size, stringBytes] = new Uint32Array(buffer, 0, 2);
  let offset = 8;
  const u32 = () => {
    const array = new Uint32Array(buffer, offset, size);
    offset += size * 4;
    return array;
  };
  const [end, childCount, keyStart, keyEnd, textStart, textEnd] = [u32(), u32(), u32(), u32(), u32(), u32()];
  const kind = new Uint8Array(buffer, offset, size);
  offset += size;
  const strings = new TextDecoder().decode(new Uint8Array(buffer, offset, stringBytes));
  return { size, kind, end, childCount, keyStart, keyEnd, textStart, textEnd, strings };
}

export function isContainer(tree: JsonTreeData, id: number): boolean {
  return tree.kind[id] <= ARRAY;
}

export function kindOf(tree: JsonTreeData, id: number): NodeKind {
  return KIND_NAMES[tree.kind[id]];
}

/** Object member key; null for the root and array items. */
function keyText(tree: JsonTreeData, id: number): string | null {
  return tree.keyStart[id] === NONE ? null : tree.strings.slice(tree.keyStart[id], tree.keyEnd[id]);
}

/** Text shown for a value: strings quoted/escaped, containers as a size summary. */
export function valueText(tree: JsonTreeData, id: number): string {
  const text = () => tree.strings.slice(tree.textStart[id], tree.textEnd[id]);
  switch (tree.kind[id]) {
    case OBJECT:
      return `{${tree.childCount[id]}}`;
    case ARRAY:
      return `[${tree.childCount[id]}]`;
    case STRING:
      return JSON.stringify(text());
    case NUMBER:
      return text();
    case TRUE:
      return "true";
    case FALSE:
      return "false";
    default:
      return "null";
  }
}

/** Calls `fn` with each child's id and position. Keys are sliced separately, only where needed. */
function forEachChild(tree: JsonTreeData, id: number, fn: (child: number, index: number) => void): void {
  for (let child = id + 1, i = 0; child < tree.end[id]; child = tree.end[child], i++) fn(child, i);
}

/** Object key, or array index, of the child at `index` of `parent`. */
function childKey(tree: JsonTreeData, parent: number, child: number, index: number): string | number {
  return tree.kind[parent] === OBJECT ? keyText(tree, child)! : index;
}

/** Containers down to `depth` levels (root is level 0), for the initial view. */
export function expandedToDepth(tree: JsonTreeData, depth: number): Set<number> {
  const ids = new Set<number>();
  const walk = (id: number, level: number) => {
    if (!isContainer(tree, id) || level >= depth) return;
    ids.add(id);
    forEachChild(tree, id, (child) => walk(child, level + 1));
  };
  if (tree.size > 0) walk(0, 0);
  return ids;
}

export function allContainerIds(tree: JsonTreeData): Set<number> {
  const ids = new Set<number>();
  for (let id = 0; id < tree.size; id++) if (isContainer(tree, id)) ids.add(id);
  return ids;
}

// ---- Search ------------------------------------------------------------------

/** Lowercased key and scalar text per node id, so each query doesn't re-slice every node. */
interface SearchIndex {
  key: (string | null)[];
  value: (string | null)[];
}

const searchIndexes = new WeakMap<JsonTreeData, SearchIndex>();

/** Built on the first search of a document, then reused for every query. */
function searchIndex(tree: JsonTreeData): SearchIndex {
  let index = searchIndexes.get(tree);
  if (index) return index;
  index = { key: new Array(tree.size).fill(null), value: new Array(tree.size).fill(null) };
  const { key, value } = index;
  for (let id = 0; id < tree.size; id++) {
    if (isContainer(tree, id)) {
      forEachChild(tree, id, (child, i) => (key[child] = String(childKey(tree, id, child, i)).toLowerCase()));
    }
    else value[id] = valueText(tree, id).toLowerCase();
  }
  searchIndexes.set(tree, index);
  return index;
}

// ---- Rows --------------------------------------------------------------------

export interface TreeRow {
  id: number;
  container: boolean;
  depth: number;
  /** Object key, array index, or null for the root. */
  key: string | number | null;
  expanded: boolean;
  /** Matches the search query (key or value). */
  match: boolean;
  /** Index of the parent row in the same list; -1 for the root. */
  parent: number;
}

/**
 * Visible rows in display order. Without a query, follows `expanded`. With a
 * query (case-insensitive, on keys and scalar values), shows matches and their
 * ancestors, auto-expanding ancestors; a matching container's own children
 * follow `expanded` as usual.
 */
export function flattenTree(tree: JsonTreeData, expanded: ReadonlySet<number>, query = ""): TreeRow[] {
  if (tree.size === 0) return [];
  const q = query.toLowerCase();
  const search = q ? searchIndex(tree) : null;
  const selfMatch = (id: number) => !!search && (!!search.key[id]?.includes(q) || !!search.value[id]?.includes(q));

  // Ids of nodes that have a matching descendant.
  const hasMatchBelow = new Set<number>();
  if (q) {
    const scan = (id: number): boolean => {
      if (!isContainer(tree, id)) return false;
      let found = false;
      forEachChild(tree, id, (child) => {
        if (selfMatch(child) || scan(child)) found = true;
      });
      if (found) hasMatchBelow.add(id);
      return found;
    };
    scan(0);
  }

  const rows: TreeRow[] = [];
  /** `position` is the node's index among its siblings; -1 for the root. */
  const visit = (id: number, position: number, depth: number, filtered: boolean, parent: number) => {
    const match = selfMatch(id);
    if (filtered && !match && !hasMatchBelow.has(id)) return;
    const container = isContainer(tree, id);
    const below = hasMatchBelow.has(id);
    const isOpen = container && (below || expanded.has(id));
    const key = parent < 0 ? null : childKey(tree, rows[parent].id, id, position);
    const index = rows.push({ id, container, depth, key, expanded: isOpen, match, parent }) - 1;
    if (!isOpen) return;
    // Filter children only when this node is shown because of matches below it.
    const filterChildren = !!q && below;
    forEachChild(tree, id, (child, i) => visit(child, i, depth + 1, filterChildren, index));
  };
  visit(0, -1, 0, false, -1);
  return rows;
}

// ---- Paths -------------------------------------------------------------------

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * JavaScript accessor for a row, e.g. `data.items[0]["first name"]`, ready to
 * append to a variable. Empty for the root.
 */
export function rowPath(rows: readonly TreeRow[], index: number): string {
  const keys: (string | number)[] = [];
  for (let i = index; i >= 0 && rows[i].key !== null; i = rows[i].parent) keys.push(rows[i].key!);
  return keys.reverse().reduce<string>((path, key, i) => {
    if (typeof key === "number") return `${path}[${key}]`;
    if (IDENTIFIER.test(key)) return i === 0 ? key : `${path}.${key}`;
    return `${path}[${JSON.stringify(key)}]`;
  }, "");
}

// ---- Keyboard ----------------------------------------------------------------

export type TreeKeyAction =
  | { type: "move"; index: number }
  | { type: "expand"; id: number }
  | { type: "collapse"; id: number };

/**
 * WAI-ARIA tree pattern: ↑/↓ move, → expands or enters, ← collapses or goes to
 * the parent, Home/End jump, Enter/Space toggle. Null for unhandled keys or
 * when nothing would change.
 */
export function treeKeyAction(rows: readonly TreeRow[], index: number, key: string): TreeKeyAction | null {
  const row = rows[index];
  if (!row) return null;
  const move = (to: number): TreeKeyAction | null =>
    to >= 0 && to < rows.length && to !== index ? { type: "move", index: to } : null;

  switch (key) {
    case "ArrowDown":
      return move(index + 1);
    case "ArrowUp":
      return move(index - 1);
    case "Home":
      return move(0);
    case "End":
      return move(rows.length - 1);
    case "ArrowRight":
      if (!row.container) return null;
      if (!row.expanded) return { type: "expand", id: row.id };
      return rows[index + 1]?.parent === index ? move(index + 1) : null;
    case "ArrowLeft":
      if (row.container && row.expanded) return { type: "collapse", id: row.id };
      return move(row.parent);
    case "Enter":
    case " ":
      if (!row.container) return null;
      return { type: row.expanded ? "collapse" : "expand", id: row.id };
    default:
      return null;
  }
}
