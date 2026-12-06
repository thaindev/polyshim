import { describe, expect, it } from "vitest";
import { BLOCK_LANGUAGES, lowlight } from "./codeBlockLanguages";

describe("code block languages", () => {
  it("colors every language the menu offers", () => {
    for (const { value } of BLOCK_LANGUAGES.filter((l) => l.value)) expect(lowlight.registered(value), value).toBe(true);
  });

  it("knows the short names written after ```", () => {
    for (const alias of ["js", "ts", "sh", "zsh", "ps1", "html", "yml", "docker", "patch", "py", "cs", "rs", "kt"]) {
      expect(lowlight.registered(alias), alias).toBe(true);
    }
  });

  it("loads only those", () => {
    expect(lowlight.listLanguages()).toHaveLength(BLOCK_LANGUAGES.length - 1);
  });
});
