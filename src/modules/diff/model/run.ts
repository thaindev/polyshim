// Runs a comparison: optionally normalizes JSON first (Rust formatter, keys sorted).

import { formatJson } from "../../../shared/lib/json";
import { type DiffOptions, type DiffResult, diffText } from "./diff";

export interface DiffRequest extends DiffOptions {
  original: string;
  changed: string;
  /** Format both sides and sort keys first, so only content differences remain. */
  json: boolean;
}

export async function runDiff(r: DiffRequest): Promise<DiffResult> {
  const [a, b] = r.json ? await Promise.all([normalizeJson(r.original, "Original"), normalizeJson(r.changed, "Changed")]) : [r.original, r.changed];
  const options = { ignoreWhitespace: r.ignoreWhitespace, ignoreCase: r.ignoreCase };
  // Workers are unavailable in tests; there the diff runs inline.
  return typeof Worker === "undefined" ? diffText(a, b, options) : inWorker(a, b, options);
}

let worker: Worker | null = null;

/** One worker, reused; useAutoRun keeps at most one diff in flight. */
function inWorker(a: string, b: string, options: DiffOptions): Promise<DiffResult> {
  worker ??= new Worker(new URL("./diff.worker.ts", import.meta.url), { type: "module" });
  const w = worker;
  return new Promise((resolve, reject) => {
    w.onmessage = (e: MessageEvent<{ ok: true; result: DiffResult } | { ok: false; message: string }>) =>
      e.data.ok ? resolve(e.data.result) : reject({ code: "internal", message: e.data.message });
    w.onerror = (e) => {
      // A crashed worker (e.g. out of memory) is replaced on the next run.
      worker = null;
      reject({ code: "internal", message: `The comparison failed: ${e.message || "worker error"}` });
    };
    w.postMessage({ a, b, options });
  });
}

async function normalizeJson(text: string, side: string): Promise<string> {
  if (!text.trim()) return "";
  try {
    return (await formatJson({ mode: "beautify", indent: "two", sortKeys: true, input: text })).output;
  } catch (e) {
    const message = typeof e === "object" && e && "message" in e ? String(e.message) : String(e);
    throw { code: "invalidJson", message: `${side} is not valid JSON: ${message}` };
  }
}
