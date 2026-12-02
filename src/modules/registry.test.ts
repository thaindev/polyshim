import { Hash } from "lucide-react";
import { describe, expect, it } from "vitest";
import { GROUPS, MODULES, groupModules } from "./registry";
import type { ToolModule } from "./types";

const mod = (id: string, group: ToolModule["group"], extra: Partial<ToolModule> = {}): ToolModule => ({
  id,
  title: id,
  description: "",
  group,
  icon: Hash,
  ...extra,
});

describe("registry", () => {
  it("has unique ids and only known groups", () => {
    const ids = MODULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groupIds = GROUPS.map((g) => g.id);
    for (const m of MODULES) expect(groupIds).toContain(m.group);
  });

  it("groups modules in sidebar order and drops empty groups", () => {
    const grouped = groupModules([mod("b", "format"), mod("a", "crypto")]);
    expect(grouped.map((g) => g.group.id)).toEqual(["crypto", "format"]);
  });

  it("filters by title, description and keywords, case-insensitively", () => {
    const modules = [
      mod("Encryption", "crypto", { keywords: ["AES"] }),
      mod("Base64", "encoding", { description: "Encode binary" }),
    ];
    expect(groupModules(modules, "aes")[0].modules.map((m) => m.id)).toEqual(["Encryption"]);
    expect(groupModules(modules, "BINARY")[0].modules.map((m) => m.id)).toEqual(["Base64"]);
    expect(groupModules(modules, "nothing")).toEqual([]);
  });
});
