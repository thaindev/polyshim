import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type ThemePreference = "system" | "light" | "dark";

export const THEME_KEY = "polyshim:theme";
/** Used until the user picks one (and when the saved value is unreadable). */
export const DEFAULT_THEME: ThemePreference = "dark";
const PREFERENCES: readonly ThemePreference[] = ["system", "light", "dark"];

export function loadTheme(storage: Pick<Storage, "getItem"> = localStorage): ThemePreference {
  try {
    const saved = storage.getItem(THEME_KEY);
    return PREFERENCES.find((p) => p === saved) ?? DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveTheme(pref: ThemePreference, storage: Pick<Storage, "setItem"> = localStorage): void {
  try {
    storage.setItem(THEME_KEY, pref);
  } catch {
    // Persistence is a convenience only.
  }
}

/** Sets the native window appearance (title bar, traffic lights). `null` follows the OS. */
export type NativeThemeSetter = (theme: "light" | "dark" | null) => Promise<void>;

const tauriSetTheme: NativeThemeSetter = (theme) =>
  isTauri() ? getCurrentWindow().setTheme(theme) : Promise.resolve();

/**
 * Applies a preference. CSS reads `data-theme`; without it, tokens follow the
 * OS through `color-scheme` + `light-dark()`, so "system" needs no JS listener.
 * Resolves once the native window theme is applied (never rejects).
 */
export function applyTheme(
  pref: ThemePreference,
  root: HTMLElement = document.documentElement,
  setNative: NativeThemeSetter = tauriSetTheme,
): Promise<void> {
  if (pref === "system") delete root.dataset.theme;
  else root.dataset.theme = pref;
  return setNative(pref === "system" ? null : pref).catch((e) => console.warn("Failed to set window theme", e));
}
