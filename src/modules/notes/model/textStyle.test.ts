import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_TEXT_STYLE, loadTextStyle, saveTextStyle, typographyFor, withSize } from "./textStyle";

describe("text style", () => {
  beforeEach(() => localStorage.clear());

  it("is remembered, and anything unknown in what was saved falls back", () => {
    expect(loadTextStyle()).toEqual(DEFAULT_TEXT_STYLE);
    saveTextStyle({ font: "sans", size: 16, spacing: "relaxed" });
    expect(loadTextStyle()).toEqual({ font: "sans", size: 16, spacing: "relaxed" });
    localStorage.setItem("polyshim:notes:text", JSON.stringify({ font: "comic", size: 99, spacing: 3 }));
    expect(loadTextStyle()).toEqual({ font: "auto", size: 24, spacing: "compact" });
    localStorage.setItem("polyshim:notes:text", "{broken");
    expect(loadTextStyle()).toEqual(DEFAULT_TEXT_STYLE);
  });

  it("keeps sizes in range", () => {
    expect(withSize(2)).toBe(10);
    expect(withSize(13.4)).toBe(13);
  });

  it("writes Markdown in a proportional font unless a font is picked, a step larger and more spaced", () => {
    expect(typographyFor(DEFAULT_TEXT_STYLE, "markdown")).toEqual({ font: "sans", size: 15, lineHeight: 1.65 });
    expect(typographyFor(DEFAULT_TEXT_STYLE, "json")).toEqual({ font: "mono", size: 12, lineHeight: 1.5 });
    expect(typographyFor({ font: "mono", size: 14, spacing: "relaxed" }, "markdown")).toEqual({ font: "mono", size: 17, lineHeight: 1.9 });
  });
});
