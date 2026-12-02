import { describe, expect, it } from "vitest";
import { detectFormat, stillEncoded } from "./detect";

describe("detectFormat", () => {
  it("tells the common encodings apart", () => {
    const cases: [string, string | null][] = [
      ["aGVsbG8gd29ybGQ=", "base64"],
      ["eyJ1c2VyIjoiYW5uIn0", "base64"],
      ["data:image/png;base64,iVBORw0KGgo=", "base64"],
      ["https%3A%2F%2Fa.com%2Fx%3Fq%3D1", "url"],
      ["xin%20ch%C3%A0o", "url"],
      ["48656c6c6f", "hex"],
      ["0x48 65 6c 6c 6f", "hex"],
      ["48:65:6c:6c:6f", "hex"],
      ["&lt;p&gt;caf&eacute;", "html"],
      ["&#x1F44B; hi", "html"],
      ['"line\\nnext"', "jsonString"],
      ["caf\\u00e9", "jsonString"],
      ["MZXW6YTBOI======", "base32"],
      ["01001000 01101001", "binary"],
      ["eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig", "jwt"],
      ["just some text", null],
      ["justsometext", null],
      ["aGVsbG8g\nd29ybGQ=", "base64"],
      ["", null],
      ["abc", null],
    ];
    for (const [text, format] of cases) expect(detectFormat(text), text).toBe(format);
  });
});

describe("stillEncoded", () => {
  it("spots a result that is encoded again, and leaves text alone", () => {
    expect(stillEncoded("https%3A%2F%2Fa.com")).toBe("url");
    expect(stillEncoded("a%20b")).toBe("url");
    expect(stillEncoded("&lt;b&gt;")).toBe("html");
    expect(stillEncoded("caf\\u00e9")).toBe("jsonString");
    expect(stillEncoded("aGVsbG8gd29ybGQ=")).toBe("base64");
    expect(stillEncoded("data:text/plain;base64,aGk=")).toBe("base64");
    for (const text of ["hello world", "Hello", "100%", "deadbeef", "SGVsbG8", "AbCdEfGhIjKl", '{"a":1}', "x".repeat(20)]) {
      expect(stillEncoded(text), text).toBeNull();
    }
  });
});
