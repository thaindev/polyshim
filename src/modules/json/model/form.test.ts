import { describe, expect, it } from "vitest";
import { DEFAULT_FORM, LARGE_INPUT_CHARS, buildRequest, errorContext, formatSize, isLargeInput, sameRequest } from "./form";

describe("buildRequest", () => {
  it("is null for blank input", () => {
    expect(buildRequest({ ...DEFAULT_FORM, input: "  \n" })).toBeNull();
  });

  it("defaults to 2-space beautify", () => {
    expect(buildRequest({ ...DEFAULT_FORM, input: "{}" })).toEqual({ mode: "beautify", indent: "two", sortKeys: false, unescape: false, query: "", input: "{}" });
  });
});

describe("formatSize", () => {
  it.each([
    ["", "0 B"],
    ["abc", "3 B"],
    ["é", "2 B"],
    ["x".repeat(1536), "1.5 KB"],
    ["x".repeat(3 * 1024 * 1024), "3.0 MB"],
  ])("%#", (text, expected) => {
    expect(formatSize(text)).toBe(expected);
  });
});

describe("large input", () => {
  it("switches to on-demand formatting above the limit", () => {
    expect(isLargeInput("x".repeat(LARGE_INPUT_CHARS))).toBe(false);
    expect(isLargeInput("x".repeat(LARGE_INPUT_CHARS + 1))).toBe(true);
  });

  it("compares requests by every field", () => {
    const a = buildRequest({ ...DEFAULT_FORM, input: "{}" });
    expect(sameRequest(a, { ...a! })).toBe(true);
    expect(sameRequest(a, { ...a!, sortKeys: true })).toBe(false);
    expect(sameRequest(a, { ...a!, input: "[]" })).toBe(false);
    expect(sameRequest(null, null)).toBe(true);
    expect(sameRequest(a, null)).toBe(false);
  });
});

describe("errorContext", () => {
  it("shows the line with the error and where it is", () => {
    expect(errorContext('{\n  "a": 1,\n}', 3, 1)).toEqual({ text: "}", caret: 0, char: "}" });
    expect(errorContext('{\n  "roles": ["a",],\n}', 2, 18)).toEqual({ text: '  "roles": ["a",],', caret: 17, char: "," });
  });

  it("shows invisible characters as •, and gives the one at the column", () => {
    const ls = String.fromCharCode(0x2028);
    expect(errorContext(`{\n  "a": 1,${ls}  "b": 2\n}`, 2, 10)).toEqual({ text: '  "a": 1,•  "b": 2', caret: 9, char: ls });
  });

  it("cuts long lines around the column", () => {
    const line = `[${"1,".repeat(100)}x]`;
    const ctx = errorContext(line, 1, 202)!;
    expect(ctx.text.startsWith("…")).toBe(true);
    expect(ctx.text[ctx.caret]).toBe("x");
    expect(errorContext("{}", 5, 1)).toBeNull();
  });
});
