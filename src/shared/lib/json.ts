// Client for the Rust JSON commands: `json_format` (used by the JSON tool and by
// any tool that pretty-prints JSON output; mirrors `src-tauri/src/modules/json/types.rs`)
// and `json_tree` (tree view data, see ./jsonTree).
//
// Uses raw IPC: the input goes as UTF-8 bytes with options in headers, and the
// result comes back as bytes. This avoids JSON-encoding (escaping and copying)
// multi-megabyte strings on both sides.

import { invoke } from "@tauri-apps/api/core";
import { type JsonTreeData, decodeJsonTree } from "./jsonTree";
import type { ToolError } from "./toolError";

/** escape: minified, then written as a JSON string literal. */
export type JsonMode = "beautify" | "minify" | "escape";
export type JsonIndent = "two" | "four" | "tab";

export interface JsonRequest {
  mode: JsonMode;
  indent: JsonIndent;
  /** Order object keys A→Z, recursively. */
  sortKeys: boolean;
  /** Write strings' \uXXXX escapes as the characters, for reading (off: exactly as written). */
  unescape?: boolean;
  /** Only the part at this path (items[0].sku, $.items[*].price); empty: all of it. */
  query?: string;
  input: string;
}

export interface JsonResponse {
  output: string;
}

/** Rejection shape of `json_format`; line/column are 1-based. */
export interface JsonError extends ToolError {
  line: number;
  column: number;
}

export async function formatJson(request: JsonRequest): Promise<JsonResponse> {
  const bytes = await invoke<ArrayBuffer>("json_format", new TextEncoder().encode(request.input), {
    headers: {
      "x-json-mode": request.mode,
      "x-json-indent": request.indent,
      "x-json-sort-keys": String(request.sortKeys),
      "x-json-unescape": String(!!request.unescape),
      // Headers are ASCII; keys in a query may not be.
      "x-json-query": encodeURIComponent(request.query ?? ""),
    },
  });
  return { output: new TextDecoder().decode(bytes) };
}

/** Parses JSON text into tree view data, off the UI thread. Rejects like `formatJson` on invalid JSON. */
export async function buildJsonTree(text: string): Promise<JsonTreeData> {
  const reply = await invoke<ArrayBuffer | Uint8Array>("json_tree", new TextEncoder().encode(text));
  // Typed-array views need an aligned ArrayBuffer of their own.
  const buffer = reply instanceof ArrayBuffer ? reply : reply.slice().buffer;
  return decodeJsonTree(buffer as ArrayBuffer);
}

export function isJsonError(e: ToolError): e is JsonError {
  return e.code === "invalidJson" && typeof (e as JsonError).line === "number";
}

/** Cheap pre-check before asking the backend: object or array text. */
export function looksLikeJson(text: string): boolean {
  const t = text.trim();
  return (t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"));
}
