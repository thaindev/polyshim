import { describe, expect, it } from "vitest";
import { MAX_MATCHES, PRESETS, execute, groupNumbers, groupParts, parseLiteral, segments, toCode, toggleFlag, unclosed } from "./regex";

const run = (pattern: string, flags: string, text: string, replacement: string | null = null) =>
  execute({ pattern, flags, text, replacement });

describe("execute", () => {
  it("finds every match with numbered and named groups", () => {
    const r = run(String.raw`(?<key>\w+)=(\d+)?`, "g", "a=1 b= c=3");
    expect(r.matches.map((m) => [m.text, m.index, m.end])).toEqual([["a=1", 0, 3], ["b=", 4, 6], ["c=3", 7, 10]]);
    expect(r.matches[1].groups).toEqual([
      { name: "1", number: 1, value: "b", start: 4, end: 5 },
      { name: "2", number: 2, value: undefined, start: undefined, end: undefined },
      { name: "key", number: 1, value: "b", start: 4, end: 5 },
    ]);
    expect(r.truncated).toBe(false);
  });

  it("stops at the first match without g", () => {
    expect(run(String.raw`\d`, "", "1 2 3").matches).toHaveLength(1);
  });

  it("steps over empty matches instead of looping forever", () => {
    expect(run("x*", "g", "axb").matches.map((m) => [m.index, m.text])).toEqual([[0, ""], [1, "x"], [2, ""], [3, ""]]);
    expect(run("", "gu", "😀a").matches.map((m) => m.index)).toEqual([0, 2, 3]);
    expect(run("", "gv", "😀a").matches.map((m) => m.index)).toEqual([0, 2, 3]);
  });

  it("caps the number of listed matches", () => {
    const r = run(".", "g", "x".repeat(MAX_MATCHES + 5));
    expect(r.matches).toHaveLength(MAX_MATCHES);
    expect(r.truncated).toBe(true);
  });

  it("previews replacements like String.prototype.replace", () => {
    expect(run(String.raw`(\w+)@(\w+)`, "g", "a@x b@y", "$2:$1").replaced).toBe("x:a y:b");
    expect(run(String.raw`(?<n>\d)`, "", "1 2", "[$<n>]").replaced).toBe("[1] 2");
  });

  it("throws on invalid patterns and flags", () => {
    expect(() => run("(", "g", "")).toThrow(SyntaxError);
    expect(() => run("a", "gg", "")).toThrow(SyntaxError);
  });
});

describe("segments", () => {
  it("splits text into plain and matched pieces", () => {
    const { matches } = run("b+", "g", "abbcb");
    expect(segments("abbcb", matches)).toEqual([{ text: "a" }, { text: "bb", match: 0 }, { text: "c" }, { text: "b", match: 1 }]);
  });
});

describe("presets", () => {
  const find = (name: string, text: string) => {
    const p = PRESETS.find((x) => x.name === name)!;
    return run(p.pattern, p.flags, text).matches.map((m) => m.text);
  };

  it("match what their names say", () => {
    expect(find("Email", "mail a.b+c@ex-ample.co.uk now")).toEqual(["a.b+c@ex-ample.co.uk"]);
    expect(find("IPv4", "10.0.0.255 and 256.1.1.1")).toEqual(["10.0.0.255"]);
    expect(find("UUID", "id 01A22FAC-BF9B-7000-8000-000000000000.")).toEqual(["01A22FAC-BF9B-7000-8000-000000000000"]);
    expect(find("JWT", "Bearer eyJhbGc.eyJzdWI.sig_-1")).toEqual(["eyJhbGc.eyJzdWI.sig_-1"]);
    expect(find("Hex color", "#fff #12ab9F #12345")).toEqual(["#fff", "#12ab9F"]);
  });
});

describe("toggleFlag", () => {
  it("keeps the canonical order", () => {
    expect(toggleFlag("gy", "d")).toBe("dgy");
    expect(toggleFlag("gi", "g")).toBe("i");
  });

  it("lets u and v exclude each other", () => {
    expect(toggleFlag("gu", "v")).toBe("gv");
    expect(toggleFlag("gv", "u")).toBe("gu");
  });
});

describe("parseLiteral", () => {
  it("splits a literal into pattern and canonical flags", () => {
    expect(parseLiteral(String.raw` /a\/b/ig `)).toEqual({ pattern: String.raw`a\/b`, flags: "gi" });
    expect(parseLiteral("/[/]+/")).toEqual({ pattern: "[/]+", flags: "" });
    expect(parseLiteral(String.raw`/[\]/]/g`)).toEqual({ pattern: String.raw`[\]/]`, flags: "g" });
  });

  it("leaves text that is not a literal alone", () => {
    for (const text of ["abc", "/abc", "//", "/api/v1/", "/usr/local/bin", "/a/x", "/a/gg", "/a/uv", "/a\n/b/"]) {
      expect(parseLiteral(text), text).toBeNull();
    }
  });
});

describe("toCode", () => {
  it("writes the regex as a literal and as a constructor call", () => {
    expect(toCode(String.raw`a/b\d"`, "gi")).toEqual({
      literal: String.raw`/a\/b\d"/gi`,
      constructor: String.raw`new RegExp("a/b\\d\"", "gi")`,
    });
    expect(toCode("x", "")?.constructor).toBe('new RegExp("x")');
  });

  it("round-trips through parseLiteral and eval", () => {
    const code = toCode(String.raw`(?<y>\d{4})/[/]`, "gu")!;
    // A slash inside a class needs no escape in a literal; .source leaves it.
    expect(parseLiteral(code.literal)).toEqual({ pattern: String.raw`(?<y>\d{4})\/[/]`, flags: "gu" });
    for (const src of [code.literal, code.constructor]) {
      const re = (0, eval)(src) as RegExp;
      expect(re.exec("on 2026/[x] 2027//")?.[0]).toBe("2027//");
    }
  });

  it("is null for an invalid pattern", () => {
    expect(toCode("(", "g")).toBeNull();
  });
});

describe("groupNumbers", () => {
  it("numbers named groups among all capturing groups", () => {
    const names = groupNumbers(String.raw`(a)(?:b)(?<x>c)(?=d)(?<=e)(?<!f)[(](?<y>\()`);
    expect(Object.fromEntries(names)).toEqual({ x: [2], y: [3] });
  });

  it("lists a name repeated across alternatives", () => {
    expect(groupNumbers("(?<d>a)|(b)|(?<d>c)").get("d")).toEqual([1, 3]);
  });
});

describe("groupParts", () => {
  const parts = (pattern: string, flags: string, text: string, i = 0) => {
    const m = execute({ pattern, flags, text, replacement: null }).matches[i];
    return groupParts(text, m).map((p) => [p.text, p.groups]);
  };

  it("splits a match at its groups", () => {
    expect(parts(String.raw`(?<y>\d{4})-(\d{2})!`, "", "on 2026-12!")).toEqual([
      ["2026", [1]],
      ["-", []],
      ["12", [2]],
      ["!", []],
    ]);
  });

  it("lists nested groups outermost first", () => {
    expect(parts(String.raw`((\d)(\d))x`, "", "12x")).toEqual([
      ["1", [1, 2]],
      ["2", [1, 3]],
      ["x", []],
    ]);
    // Same span: the later "(" is the inner one.
    expect(parts("((a))", "", "a")).toEqual([["a", [1, 2]]]);
  });

  it("cuts groups in lookarounds to the match and skips groups that did not take part", () => {
    expect(parts("a(?=(bc))", "", "abc")).toEqual([["a", []]]);
    expect(parts("(?<=(x))a", "", "xa")).toEqual([["a", []]]);
    expect(parts("(a)|(b)", "", "b")).toEqual([["b", [2]]]);
  });

  it("uses UTF-16 positions like the text itself", () => {
    expect(parts("(😀)(a)", "u", "x😀a")).toEqual([
      ["😀", [1]],
      ["a", [2]],
    ]);
  });

  it("colors a repeated group by its last capture", () => {
    expect(parts("(a)+", "", "aaa")).toEqual([
      ["aa", []],
      ["a", [1]],
    ]);
  });
});

describe("unclosed", () => {
  it("points at the bracket that's never closed", () => {
    expect(unclosed("(\\d{4}")).toEqual({ column: 1, char: "(" });
    expect(unclosed("a(b)(c")).toEqual({ column: 5, char: "(" });
    expect(unclosed("[a-z")).toEqual({ column: 1, char: "[" });
    expect(unclosed("x{2,")).toEqual({ column: 2, char: "{" });
    expect(unclosed("\\(a")).toBeNull();
    expect(unclosed("[(]")).toBeNull();
    expect(unclosed("(a)[b]{2}")).toBeNull();
  });
});
