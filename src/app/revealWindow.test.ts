import { isTauri } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";
import { revealWindowWhenReady } from "./revealWindow";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: vi.fn(() => true) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: vi.fn() }));

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("revealWindowWhenReady", () => {
  it("shows the window once the theme is applied and the first tool rendered, in any order", async () => {
    const show = vi.fn(() => Promise.resolve());
    const theme = deferred();
    const rendered = deferred();
    const done = revealWindowWhenReady(theme.promise, rendered.promise, show);

    rendered.resolve();
    await flush();
    expect(show).not.toHaveBeenCalled(); // theme still pending

    theme.resolve();
    await done;
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("does not depend on animation frames (paused while the window is hidden)", async () => {
    const raf = vi.spyOn(window, "requestAnimationFrame");
    const show = vi.fn(() => Promise.resolve());
    await revealWindowWhenReady(Promise.resolve(), Promise.resolve(), show);
    expect(show).toHaveBeenCalled();
    expect(raf).not.toHaveBeenCalled();
    raf.mockRestore();
  });

  it("does nothing outside Tauri", async () => {
    vi.mocked(isTauri).mockReturnValueOnce(false);
    const show = vi.fn(() => Promise.resolve());
    await revealWindowWhenReady(Promise.resolve(), Promise.resolve(), show);
    expect(show).not.toHaveBeenCalled();
  });
});
