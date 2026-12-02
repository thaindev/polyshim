import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

/*
 * The window starts hidden (tauri.conf.json `visible: false`) so users never see
 * it go white → dark content → dark title bar while the app boots with a theme
 * different from the OS. It is shown once the native theme is applied and the
 * first tool has rendered into the DOM; WebKit paints that content as soon as
 * the window appears. Rust shows it anyway after a few seconds as a safety net.
 *
 * Don't wait for requestAnimationFrame here: WebKit pauses it while the window
 * is hidden, so it would never fire (the window then only appeared via the
 * 3-second fallback).
 */

let markRendered: () => void = () => {};
const firstToolRendered = new Promise<void>((resolve) => (markRendered = resolve));

/** Called once the first tool view has committed to the DOM. */
export function notifyToolRendered(): void {
  markRendered();
}

export async function revealWindowWhenReady(
  themeApplied: Promise<void>,
  rendered: Promise<void> = firstToolRendered,
  show: () => Promise<void> = () => getCurrentWindow().show(),
): Promise<void> {
  if (!isTauri()) return;
  await Promise.all([themeApplied, rendered]);
  await show().catch((e) => console.warn("Failed to show window", e));
}
