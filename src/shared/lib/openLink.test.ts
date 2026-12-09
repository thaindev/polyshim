import { beforeEach, describe, expect, it, vi } from "vitest";

const openUrl = vi.fn(async (_url: string) => undefined);
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: (url: string) => openUrl(url) }));
const { canOpen, openLink } = await import("./openLink");

describe("openLink", () => {
  beforeEach(() => openUrl.mockClear());

  it("opens web pages and mail", () => {
    expect(openLink(" https://example.com/a?b=1 ")).toBe(true);
    expect(openLink("http://localhost:3000")).toBe(true);
    expect(openLink("MAILTO:me@example.com")).toBe(true);
    expect(openUrl.mock.calls.map(([url]) => url)).toEqual(["https://example.com/a?b=1", "http://localhost:3000", "MAILTO:me@example.com"]);
  });

  it("opens nothing else: files, apps, scripts, or a link without an address", () => {
    for (const url of ["file:///etc/passwd", "/Applications/Calculator.app", "javascript:alert(1)", "vscode://file/x", "https://", "example.com", ""]) {
      expect(canOpen(url)).toBe(false);
      expect(openLink(url)).toBe(false);
    }
    expect(openUrl).not.toHaveBeenCalled();
  });
});
