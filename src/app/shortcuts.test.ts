import { describe, expect, it } from "vitest";
import { MODULES } from "../modules/registry";
import { TOOL_SHORTCUTS, shortcutsFor } from "./shortcuts";

const titles = (sections: { title: string }[]) => sections.map((s) => s.title);

describe("shortcuts", () => {
  it("names tools that exist", () => {
    for (const id of Object.keys(TOOL_SHORTCUTS)) expect(MODULES.map((m) => m.id)).toContain(id);
  });

  it("shows the open tool's own, the parts it uses, then everywhere; other tools folded", () => {
    const curl = shortcutsFor("curl");
    expect(titles(curl.sections)).toEqual(["cURL", "Code editor", "Everywhere"]);
    expect(curl.sections[0].current).toBe(true);
    expect(titles(curl.others)).toEqual(["Scratch", "JSON"]);
  });

  it("shows only what applies to a tool without shortcuts of its own", () => {
    expect(titles(shortcutsFor("codec").sections)).toEqual(["Code editor", "JSON tree view", "Everywhere"]);
    expect(titles(shortcutsFor("hash").sections)).toEqual(["Everywhere"]);
    expect(titles(shortcutsFor("hash").others)).toEqual(["Scratch", "JSON", "cURL"]);
  });
});
