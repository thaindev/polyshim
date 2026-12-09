import { describe, expect, it } from "vitest";
import { repairJson, unwrapStringified } from "./repair";

const fixed = (input: string) => {
  const r = repairJson(input);
  if (!r) throw new Error("nothing fixed");
  return r;
};
const parses = (text: string) => expect(() => JSON.parse(text)).not.toThrow();

describe("repairJson", () => {
  it("turns invisible characters between values into what they look like, and leaves strings alone", () => {
    const [ls, nbsp, zwsp] = [0x2028, 0xa0, 0x200b].map((c) => String.fromCharCode(c));
    const r = fixed(`{\n  "a": "x${ls}y",${ls}  "b":${nbsp}1,${ls}${zwsp}"c": 2\n}`);
    expect(r.text).toBe(`{\n  "a": "x${ls}y",\n  "b": 1,\n"c": 2\n}`);
    parses(r.text);
    expect(r.fixes).toEqual(["Changed 2 U+2028 line separators to line breaks", "Changed a U+00A0 non-breaking space to a space", "Removed a U+200B zero-width space"]);
  });

  it("fixes what JavaScript objects and config files have", () => {
    const r = fixed(`// settings
{
  name: 'Ann',      /* who */
  roles: ['admin', 'dev',],
  "say": 'it\\'s "ok"',
  big: 12345678901234567890,
  ratio: +1.5e3,
}`);
    parses(r.text);
    expect(JSON.parse(r.text)).toEqual({ name: "Ann", roles: ["admin", "dev"], say: `it's "ok"`, big: 12345678901234567890, ratio: 1.5e3 });
    // Numbers are copied as written: the formatter keeps every digit.
    expect(r.text).toContain("12345678901234567890");
    expect(r.fixes).toEqual([
      "Removed 2 comments",
      "Removed 2 trailing commas",
      "Changed 4 'single-quoted' strings to double quotes",
      "Put quotes around 4 keys",
    ]);
  });

  it("changes Python's True / False / None, adds missing commas, escapes raw line breaks", () => {
    const r = fixed(`{'ok': True, 'gone': None, 'off': False 'list': [1 2 3], "text": "line 1
line 2"}`);
    expect(JSON.parse(r.text)).toEqual({ ok: true, gone: null, off: false, list: [1, 2, 3], text: "line 1\nline 2" });
    expect(r.fixes).toEqual([
      "Changed 4 'single-quoted' strings to double quotes",
      "Changed 3 True / False / None / undefined to JSON",
      "Added 3 missing commas",
      "Escaped a line break inside a string",
    ]);
  });

  it("takes a value out of the JavaScript around it", () => {
    const r = fixed("export const config = { a: 1 };");
    expect(JSON.parse(r.text)).toEqual({ a: 1 });
    expect(r.fixes).toEqual(["Removed the JavaScript around the value (const … = …;)", "Put quotes around a key"]);
  });

  it("finds the JavaScript after leading comments, and doesn't build on words it can't read", () => {
    const r = fixed("// from config.js\nconst settings = {\n  name: 'Ann',\n  active: True,\n};");
    expect(JSON.parse(r.text)).toEqual({ name: "Ann", active: true });
    expect(r.fixes).toContain("Removed the JavaScript around the value (const … = …;)");
    expect(r.fixes).toContain("Removed a comment");
    expect(r.fixes.join()).not.toMatch(/array|missing comma/);
    expect(fixed("{a: 1} garbage {b: 2}").fixes.join()).not.toMatch(/array/);
  });

  it("puts NDJSON (one value per line) in an array", () => {
    const r = fixed('{"a":1}\n{"a":2}\n{"a":3}\n');
    expect(JSON.parse(r.text)).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(r.fixes).toEqual(["Put 3 JSON values (one per line) in an array"]);
  });

  it("leaves strings alone, and has nothing to fix in JSON", () => {
    expect(repairJson('{"url":"http://a.com/#x","c":"/* no */ // no, #no"}')).toBeNull();
    expect(repairJson("[1, 2]")).toBeNull();
    // What it can't fix stays, for the parser to point at.
    expect(fixed("{a: 1,}").text).toBe('{"a": 1}');
    expect(repairJson("{status: active}")?.text).toBe('{"status": active}');
  });
});

describe("unwrapStringified", () => {
  it("finds JSON inside a string, quoted or not", () => {
    expect(unwrapStringified('"{\\"user\\":\\"ann\\",\\"n\\":12345678901234567890}"')).toBe('{"user":"ann","n":12345678901234567890}');
    expect(unwrapStringified('{\\"user\\":\\"ann\\"}')).toBe('{"user":"ann"}');
    expect(unwrapStringified('[{\\"a\\":1}]')).toBe('[{"a":1}]');
    expect(unwrapStringified('"just text"')).toBeNull();
    expect(unwrapStringified('{"a":1}')).toBeNull();
    expect(unwrapStringified('"{broken')).toBeNull();
  });
});
