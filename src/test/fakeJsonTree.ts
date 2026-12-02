// Test stand-in for the Rust `json_tree` command: produces the same binary
// layout (see src-tauri/src/modules/json/tree.rs) so tests also exercise
// decodeJsonTree. Built from JSON.parse, so unlike Rust it is not lossless
// (big numbers round, duplicate keys collapse); Rust tests cover that.

import { type JsonTreeData, decodeJsonTree } from "../shared/lib/jsonTree";

const NONE = 0xffffffff;
const KIND = { object: 0, array: 1, string: 2, number: 3, true: 4, false: 5, null: 6 };

export function encodeJsonTree(text: string): ArrayBuffer {
  const value: unknown = JSON.parse(text);
  const cols = { end: [] as number[], childCount: [] as number[], keyStart: [] as number[], keyEnd: [] as number[], textStart: [] as number[], textEnd: [] as number[], kind: [] as number[] };
  let strings = "";
  const pushText = (s: string): [number, number] => {
    const start = strings.length; // JS strings are UTF-16, like the Rust offsets
    strings += s;
    return [start, strings.length];
  };

  const node = (v: unknown, key: string | null) => {
    const id = cols.kind.length;
    const [ks, ke] = key === null ? [NONE, NONE] : pushText(key);
    let kind: number;
    let count = 0;
    let [ts, te] = [NONE, NONE];
    if (Array.isArray(v)) [kind, count] = [KIND.array, v.length];
    else if (v !== null && typeof v === "object") [kind, count] = [KIND.object, Object.keys(v).length];
    else if (typeof v === "string") [kind, [ts, te]] = [KIND.string, pushText(v)];
    else if (typeof v === "number") [kind, [ts, te]] = [KIND.number, pushText(String(v))];
    else kind = v === true ? KIND.true : v === false ? KIND.false : KIND.null;
    cols.kind.push(kind);
    cols.childCount.push(count);
    cols.keyStart.push(ks);
    cols.keyEnd.push(ke);
    cols.textStart.push(ts);
    cols.textEnd.push(te);
    cols.end.push(0);
    if (Array.isArray(v)) v.forEach((item) => node(item, null));
    else if (v !== null && typeof v === "object") Object.entries(v).forEach(([k, item]) => node(item, k));
    cols.end[id] = cols.kind.length;
  };
  node(value, null);

  const n = cols.kind.length;
  const blob = new TextEncoder().encode(strings);
  const buffer = new ArrayBuffer(8 + n * 25 + blob.length);
  new Uint32Array(buffer, 0, 2).set([n, blob.length]);
  [cols.end, cols.childCount, cols.keyStart, cols.keyEnd, cols.textStart, cols.textEnd].forEach((col, i) =>
    new Uint32Array(buffer, 8 + i * n * 4, n).set(col),
  );
  new Uint8Array(buffer, 8 + 24 * n, n).set(cols.kind);
  new Uint8Array(buffer, 8 + 25 * n).set(blob);
  return buffer;
}

/** Drop-in for `buildJsonTree` in tests; rejects on invalid JSON like the real command. */
export async function fakeBuildJsonTree(text: string): Promise<JsonTreeData> {
  return decodeJsonTree(encodeJsonTree(text));
}

/** Synchronous variant for pure model tests. */
export const treeOf = (text: string): JsonTreeData => decodeJsonTree(encodeJsonTree(text));
