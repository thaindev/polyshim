import { describe, expect, it } from "vitest";
import { type ConvertRequest, convert, looksLike } from "./convert";

const req = (patch: Partial<ConvertRequest>): ConvertRequest => ({
  input: "",
  from: "json",
  to: "yaml",
  inferTypes: true,
  delimiter: ",",
  rootName: "Root",
  ...patch,
});

describe("convert", () => {
  it("converts JSON to YAML and back, keeping key order", async () => {
    const yaml = await convert(req({ input: '{"b":1,"a":[true,null],"s":"x: y"}' }));
    expect(yaml).toBe('b: 1\na:\n  - true\n  - null\ns: "x: y"\n');
    expect(await convert(req({ input: yaml, from: "yaml", to: "json" }))).toBe('{\n  "b": 1,\n  "a": [\n    true,\n    null\n  ],\n  "s": "x: y"\n}');
  });

  it("goes CSV -> JSON -> CSV", async () => {
    const json = await convert(req({ input: "id;name\n1;Ann", from: "csv", to: "json" }));
    expect(JSON.parse(json)).toEqual([{ id: 1, name: "Ann" }]);
    expect(await convert(req({ input: json, to: "csv", delimiter: "\t" }))).toBe("id\tname\n1\tAnn");
  });

  it("generates TypeScript from YAML", async () => {
    expect(await convert(req({ input: "name: x\nport: 80\n", from: "yaml", to: "typescript", rootName: "Config" }))).toBe(
      "export interface Config {\n  name: string;\n  port: number;\n}\n",
    );
  });

  it("reads several YAML documents as an array", async () => {
    const yaml = "---\nkind: Service\n---\nkind: Deployment\n---\n";
    expect(JSON.parse(await convert(req({ input: yaml, from: "yaml", to: "json" })))).toEqual([{ kind: "Service" }, { kind: "Deployment" }]);
  });

  it("resolves YAML merge keys", async () => {
    const yaml = "base: &base\n  image: node\n  retries: 1\njob:\n  <<: *base\n  retries: 3\n";
    expect(JSON.parse(await convert(req({ input: yaml, from: "yaml", to: "json" })))).toEqual({
      base: { image: "node", retries: 1 },
      job: { image: "node", retries: 3 },
    });
  });

  it("keeps integers beyond 2^53 exact in every output", async () => {
    const input = '{"id":12345678901234567890,"n":-98765432109876543210,"small":42,"list":[12345678901234567891],"x":1.5}';
    expect(await convert(req({ input, to: "json" }))).toBe(
      '{\n  "id": 12345678901234567890,\n  "n": -98765432109876543210,\n  "small": 42,\n  "list": [\n    12345678901234567891\n  ],\n  "x": 1.5\n}',
    );
    expect(await convert(req({ input }))).toContain("id: 12345678901234567890");
    expect(await convert(req({ input: `[${input}]`, to: "csv" }))).toBe("id,n,small,list,x\n12345678901234567890,-98765432109876543210,42,[12345678901234567891],1.5");
    expect(await convert(req({ input, to: "typescript" }))).toContain("id: number;");
    expect(await convert(req({ input: "id: 12345678901234567890\n", from: "yaml", to: "json" }))).toBe('{\n  "id": 12345678901234567890\n}');
  });

  it("names the format in parse errors", async () => {
    await expect(convert(req({ input: "{" }))).rejects.toThrow(/^JSON: /);
    await expect(convert(req({ input: "a: [1", from: "yaml", to: "json" }))).rejects.toThrow(/^YAML: /);
    await expect(convert(req({ input: "[1]", to: "csv" }))).rejects.toThrow("array of objects");
  });
});

describe("looksLike", () => {
  it.each([
    ['{"a": 1}', "json"],
    ["[1, 2]", "json"],
    ["name: polyshim\ntags:\n  - a", "yaml"],
    ["- a\n- b", "yaml"],
    ["id,name\n1,Ann\n2,Bob", "csv"],
    ["id;name\n1;Ann", "csv"],
    ["just words", null],
    ["", null],
  ])("%j is %s", (text, expected) => {
    expect(looksLike(text)).toBe(expected);
  });

  it("doesn't take YAML with commas in its values for CSV", () => {
    expect(looksLike("title: a, b\nnote: c, d")).toBe("yaml");
  });
});
