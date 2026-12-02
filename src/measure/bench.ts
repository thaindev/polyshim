// Large-JSON benchmark inside the real WebView: IPC + Rust formatting, editor
// render and tree render, for inputs shaped like a paginated address API.

import { createElement, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { formatJson } from "../shared/lib/json";
import { CodeEditor } from "../shared/ui/code/CodeEditor";
import { JsonTree } from "../shared/ui/tree/JsonTree";
import { afterPaint } from "./marks";

const SIZES_MB = [1, 10, 50];
const RUNS = 3;

export interface BenchRow {
  sizeMb: number;
  inputBytes: number;
  outputBytes: number;
  /** invoke → result, includes IPC both ways and Rust validate + format. */
  formatMs: number;
  sortKeysMs: number;
  editorRenderMs: number;
  treeRenderMs: number;
}

export async function runBench(): Promise<BenchRow[]> {
  const rows: BenchRow[] = [];
  for (const sizeMb of SIZES_MB) {
    const input = makeJson(sizeMb * 1024 * 1024);
    let output = "";
    const formatMs = await median(async () => {
      output = (await formatJson({ mode: "beautify", indent: "two", sortKeys: false, input })).output;
    });
    const sortKeysMs = await median(() => formatJson({ mode: "beautify", indent: "two", sortKeys: true, input }));
    const editorRenderMs = await median(() => renderTime(createElement(CodeEditor, { label: "bench", value: output })));
    const treeRenderMs = await median(() => renderTime(createElement(JsonTree, { text: output })));
    rows.push({
      sizeMb,
      inputBytes: new TextEncoder().encode(input).length,
      outputBytes: new TextEncoder().encode(output).length,
      formatMs,
      sortKeysMs,
      editorRenderMs,
      treeRenderMs,
    });
  }
  return rows;
}

async function median(fn: () => Promise<unknown>): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    await fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return Math.round(times[Math.floor(RUNS / 2)]);
}

/** Mounts `element` off-screen and resolves once it has painted. */
async function renderTime(element: ReactElement): Promise<void> {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:800px;height:600px;display:flex;flex-direction:column";
  document.body.append(host);
  const root = createRoot(host);
  flushSync(() => root.render(element));
  await new Promise<void>((resolve) => afterPaint(resolve));
  root.unmount();
  host.remove();
}

/** Minified JSON of roughly `targetBytes`, with Latin and Arabic text, numbers, nulls and nesting. */
function makeJson(targetBytes: number): string {
  const item = (i: number) => ({
    id: `RLFC${3870 + i}-G-${String(i % 1000).padStart(3, "0")}`,
    component: i % 5 ? "unit" : "address",
    building_number: 3870 + i,
    postal_code: 14713,
    street: { en: "Abdul Aziz Bin Askar", ar: "عبدالعزيز بن عسكر" },
    district: { en: "Al Shifa Dist.", ar: "حي الشفا" },
    city: { en: "RIYADH", ar: "الرياض" },
    address_update_id: null,
    unit_type: i % 3,
    geo: { lat: 24.5 + i / 1e6, lng: 46.6 + i / 1e6 },
  });
  const sample = JSON.stringify(item(0)).length + 1;
  const count = Math.max(1, Math.round((targetBytes - 100) / sample));
  const items = Array.from({ length: count }, (_, i) => item(i));
  return JSON.stringify({ data: { limit: count, offset: 0, total_item: count, items } });
}
