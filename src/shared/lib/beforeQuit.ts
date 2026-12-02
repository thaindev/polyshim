// Work that must finish before the app quits (Scratch saving its last keys).
// Rust asks with `app:before-quit` and waits for `app_quit` (see src-tauri/src/quit.rs).

import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

const tasks = new Set<() => Promise<unknown>>();

/** `task` runs when the app is about to quit; the app waits for it (a short while at most). */
export function onBeforeQuit(task: () => Promise<unknown>): () => void {
  tasks.add(task);
  return () => tasks.delete(task);
}

/** Runs every task; a failing one doesn't stop the others. */
export async function runBeforeQuit(): Promise<void> {
  await Promise.allSettled([...tasks].map((task) => task()));
}

export function installQuitHandler(): void {
  if (!isTauri()) return;
  void listen("app:before-quit", async () => {
    await runBeforeQuit();
    await invoke("app_quit");
  });
}
