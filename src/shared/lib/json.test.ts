import { invoke } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";
import { encodeJsonTree } from "../../test/fakeJsonTree";
import { buildJsonTree, formatJson, isJsonError, looksLikeJson } from "./json";
import { valueText } from "./jsonTree";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("formatJson", () => {
  it("sends raw UTF-8 with options as headers and decodes the raw reply", async () => {
    vi.mocked(invoke).mockResolvedValue(new TextEncoder().encode('{\n  "é": 1\n}').buffer);

    const res = await formatJson({ mode: "beautify", indent: "four", sortKeys: true, input: '{"é":1}' });

    expect(res).toEqual({ output: '{\n  "é": 1\n}' });
    const [command, body, options] = vi.mocked(invoke).mock.calls[0];
    expect(command).toBe("json_format");
    expect(new TextDecoder().decode(body as Uint8Array)).toBe('{"é":1}');
    expect(options).toEqual({ headers: { "x-json-mode": "beautify", "x-json-indent": "four", "x-json-sort-keys": "true", "x-json-unescape": "false", "x-json-query": "" } });
  });
});

describe("buildJsonTree", () => {
  it("sends raw UTF-8 and decodes the binary reply", async () => {
    vi.mocked(invoke).mockResolvedValue(encodeJsonTree('{"é":[1]}'));

    const tree = await buildJsonTree('{"é":[1]}');

    expect(tree.size).toBe(3);
    expect(valueText(tree, 1)).toBe("[1]");
    const [command, body] = vi.mocked(invoke).mock.calls.at(-1)!;
    expect(command).toBe("json_tree");
    expect(new TextDecoder().decode(body as Uint8Array)).toBe('{"é":[1]}');
  });

  it("accepts a reply that is a view into a larger buffer", async () => {
    const bytes = new Uint8Array(encodeJsonTree("[true]"));
    const padded = new Uint8Array(bytes.length + 3);
    padded.set(bytes, 3);
    vi.mocked(invoke).mockResolvedValue(padded.subarray(3));

    const tree = await buildJsonTree("[true]");
    expect(valueText(tree, 1)).toBe("true");
  });
});

describe("helpers", () => {
  it("looksLikeJson accepts objects and arrays only", () => {
    expect(looksLikeJson(' {"a":1} ')).toBe(true);
    expect(looksLikeJson("[1]")).toBe(true);
    expect(looksLikeJson("hello")).toBe(false);
    expect(looksLikeJson("42")).toBe(false);
  });

  it("isJsonError needs the invalidJson code and a line", () => {
    expect(isJsonError({ code: "invalidJson", message: "x", line: 2, column: 1 } as never)).toBe(true);
    expect(isJsonError({ code: "internal", message: "x" })).toBe(false);
  });
});
