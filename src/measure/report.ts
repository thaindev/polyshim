import { invoke } from "@tauri-apps/api/core";
import { MEASURE_MODE, marks, resourceTimeline } from "./marks";

/** Sends marks (and benchmark results in bench mode) to Rust, which prints them and quits. */
export async function report(): Promise<void> {
  const bench = MEASURE_MODE === "bench" ? await (await import("./bench")).runBench() : undefined;
  await invoke("measure_report", { report: { marks, resources: resourceTimeline(), bench } });
}
