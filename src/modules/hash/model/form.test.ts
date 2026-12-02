import { describe, expect, it } from "vitest";
import { DEFAULT_FORM, buildRequest, formatBytes, formatDigest, matchesDigest } from "./form";

const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
const ABC_SHA256_B64 = "ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=";

describe("buildRequest", () => {
  it("needs text or a file, and adds the HMAC key when given", () => {
    expect(buildRequest(DEFAULT_FORM)).toBeNull();
    expect(buildRequest({ ...DEFAULT_FORM, text: "abc", encoding: "hex" })).toEqual({
      source: "text",
      text: "abc",
      encoding: "hex",
      key: null,
    });
    const file = new File([new Uint8Array([1])], "a.bin");
    expect(buildRequest({ ...DEFAULT_FORM, source: "file", text: "ignored", file, key: "k" })).toEqual({
      source: "file",
      name: "a.bin",
      file,
      key: { text: "k", encoding: "utf8" },
    });
    expect(buildRequest({ ...DEFAULT_FORM, source: "file", text: "abc" })).toBeNull();
  });
});

describe("digest formats", () => {
  it("prints hex, HEX or base64", () => {
    expect(formatDigest(ABC_SHA256, "HEX")).toBe(ABC_SHA256.toUpperCase());
    expect(formatDigest(ABC_SHA256, "base64")).toBe(ABC_SHA256_B64);
  });

  it("matches a pasted hash in any common spelling", () => {
    expect(matchesDigest(` ${ABC_SHA256.toUpperCase()} `, ABC_SHA256)).toBe(true);
    expect(matchesDigest(ABC_SHA256.match(/../g)!.join(":"), ABC_SHA256)).toBe(true);
    expect(matchesDigest(ABC_SHA256_B64, ABC_SHA256)).toBe(true);
    expect(matchesDigest("ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0", ABC_SHA256)).toBe(true);
    expect(matchesDigest(ABC_SHA256.slice(0, -1), ABC_SHA256)).toBe(false);
    expect(matchesDigest("  ", ABC_SHA256)).toBe(false);
  });

  it("finds the hash in a checksum line as tools print it", () => {
    expect(matchesDigest(`SHA256 (abc.txt) = ${ABC_SHA256}`, ABC_SHA256)).toBe(true); // shasum --tag, openssl dgst
    expect(matchesDigest(`${ABC_SHA256}  abc.txt`, ABC_SHA256)).toBe(true); // sha256sum
    expect(matchesDigest(`${ABC_SHA256} *abc.txt`, ABC_SHA256)).toBe(true); // sha256sum -b
    expect(matchesDigest(`sha256:${ABC_SHA256}`, ABC_SHA256)).toBe(true); // Docker
    expect(matchesDigest(`SHA256 (abc.txt) = ${ABC_SHA256.slice(0, -1)}0`, ABC_SHA256)).toBe(false);
  });

  it("formats sizes", () => {
    expect([3, 2048, 5 * 1024 * 1024].map(formatBytes)).toEqual(["3 B", "2.0 KB", "5.0 MB"]);
  });
});
