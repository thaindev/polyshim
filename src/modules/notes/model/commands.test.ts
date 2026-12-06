import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatJson } from "../../../shared/lib/json";
import { COMMANDS, findCommands } from "./commands";

vi.mock("../../../shared/lib/json", () => ({ formatJson: vi.fn() }));

const run = (id: string, text = "") => COMMANDS.find((c) => c.id === id)!.run(text);

describe("note commands", () => {
  beforeEach(() => vi.resetAllMocks());

  it("have unique ids", () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length);
  });

  it("format JSON as the JSON tool does", async () => {
    vi.mocked(formatJson).mockResolvedValue({ output: '{\n  "a": 1\n}' });
    await expect(run("json.sortKeys", '{"a":1}')).resolves.toBe('{\n  "a": 1\n}');
    expect(formatJson).toHaveBeenCalledWith({ mode: "beautify", indent: "two", sortKeys: true, input: '{"a":1}' });
    await run("json.minify", "{}");
    expect(formatJson).toHaveBeenLastCalledWith({ mode: "minify", indent: "two", sortKeys: false, input: "{}" });
  });

  it("pass on why the JSON can't be read", async () => {
    vi.mocked(formatJson).mockRejectedValue({ code: "invalidJson", message: "expected value at line 1 column 2" });
    await expect(run("json.format", "{x")).rejects.toMatchObject({ message: "expected value at line 1 column 2" });
  });
});

describe("findCommands", () => {
  it("finds commands having every word, in their group or title", () => {
    expect(findCommands("").length).toBe(COMMANDS.length);
    expect(findCommands("json min").map((c) => c.id)).toEqual(["json.minify"]);
    expect(findCommands("SORT").map((c) => c.id)).toEqual(["json.sortKeys"]);
    expect(findCommands("base64")).toEqual([]);
  });
});
