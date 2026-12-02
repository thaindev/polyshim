import { StringStream } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { jwtMode } from "./jwtMode";

/** [text, token type] for each piece of `lines`, state carried across lines. */
function tokens(...lines: string[]): [string, string | null][] {
  const state = jwtMode.startState!(2);
  const out: [string, string | null][] = [];
  for (const line of lines) {
    const stream = new StringStream(line, 2, 2);
    while (!stream.eol()) {
      const type = jwtMode.token(stream, state);
      out.push([stream.current(), type]);
      stream.start = stream.pos;
    }
  }
  return out.filter(([text]) => text.trim());
}

describe("jwtMode", () => {
  it("colors header, payload and signature apart", () => {
    expect(tokens("eyJhbGci.eyJzdWIi.c2ln")).toEqual([
      ["eyJhbGci", "string"],
      [".", "punctuation"],
      ["eyJzdWIi", "keyword"],
      [".", "punctuation"],
      ["c2ln", "propertyName"],
    ]);
  });

  it("dims a Bearer prefix and quotes, and follows a token wrapped over lines", () => {
    expect(tokens('Authorization: "Bearer eyJh', 'bGci.eyJz.c2ln"')).toEqual([
      ['Authorization: "Bearer', "comment"],
      ["eyJh", "string"],
      ["bGci", "string"],
      [".", "punctuation"],
      ["eyJz", "keyword"],
      [".", "punctuation"],
      ["c2ln", "propertyName"],
      ['"', "comment"],
    ]);
  });

  it("leaves the extra parts of a JWE plain", () => {
    expect(tokens("a.b.c.d").at(-1)).toEqual(["d", null]);
  });
});
