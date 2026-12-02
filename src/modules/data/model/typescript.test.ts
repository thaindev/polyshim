import { describe, expect, it } from "vitest";
import { toTypeScript } from "./typescript";

describe("toTypeScript", () => {
  it("declares nested interfaces, parents first", () => {
    expect(toTypeScript({ id: 1, name: "x", address: { city: "y", zip: null }, "first-name": "z" })).toBe(
      [
        "export interface Root {",
        "  id: number;",
        "  name: string;",
        "  address: Address;",
        '  "first-name": string;',
        "}",
        "",
        "export interface Address {",
        "  city: string;",
        "  zip: null;",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("merges array elements: missing fields are optional, mixed values are unions", () => {
    const ts = toTypeScript({ items: [{ id: 1, tag: "a" }, { id: "2" }], empty: [], matrix: [[1, 2]], mixed: [1, "a"] });
    expect(ts).toContain("  items: Item[];");
    expect(ts).toContain("export interface Item {\n  id: string | number;\n  tag?: string;\n}");
    expect(ts).toContain("  empty: unknown[];");
    expect(ts).toContain("  matrix: number[][];");
    expect(ts).toContain("  mixed: (string | number)[];");
  });

  it("aliases a root array and names its items", () => {
    expect(toTypeScript([{ a: true }], "User")).toBe(
      "export type User = UserItem[];\n\nexport interface UserItem {\n  a: boolean;\n}\n",
    );
    expect(toTypeScript([{ a: 1 }])).toContain("export type Root = RootItem[];");
    expect(toTypeScript("x")).toBe("export type Root = string;\n");
  });

  it("keeps type names unique", () => {
    const ts = toTypeScript({ a: { data: { x: 1 } }, b: { data: { y: 1 } } });
    expect(ts).toContain("export interface Data {");
    expect(ts).toContain("export interface Data2 {");
  });
});
