import { describe, expect, it, vi } from "vitest";
import { THEME_KEY, applyTheme, loadTheme, saveTheme } from "./theme";

const storage = (value: string | null) => ({ getItem: vi.fn(() => value), setItem: vi.fn() });

describe("theme", () => {
  it("loads a saved preference and falls back to dark", () => {
    expect(loadTheme(storage("light"))).toBe("light");
    expect(loadTheme(storage("system"))).toBe("system");
    expect(loadTheme(storage("purple"))).toBe("dark");
    expect(loadTheme(storage(null))).toBe("dark");
    expect(
      loadTheme({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe("dark");
  });

  it("saves the preference", () => {
    const s = storage(null);
    saveTheme("light", s);
    expect(s.setItem).toHaveBeenCalledWith(THEME_KEY, "light");
  });

  it("sets data-theme and the native window theme", () => {
    const root = document.createElement("html");
    const setNative = vi.fn(() => Promise.resolve());

    applyTheme("dark", root, setNative);
    expect(root.dataset.theme).toBe("dark");
    expect(setNative).toHaveBeenLastCalledWith("dark");

    applyTheme("system", root, setNative);
    expect(root.dataset.theme).toBeUndefined();
    expect(setNative).toHaveBeenLastCalledWith(null);
  });

  it("does not throw when the native call fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    applyTheme("light", document.createElement("html"), () => Promise.reject(new Error("no window")));
    await Promise.resolve();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
