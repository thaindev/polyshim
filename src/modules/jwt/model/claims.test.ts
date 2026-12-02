import { describe, expect, it } from "vitest";
import { formatUtc, readClaims, relativeTime, tokenTiming } from "./claims";

const NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const sec = (offsetSeconds: number) => NOW / 1000 + offsetSeconds;

describe("readClaims", () => {
  it("lists registered claims in RFC order with dates as epoch seconds", () => {
    const payload = JSON.stringify({ name: "x", exp: 1_900_000_000, aud: ["a", "b"], iss: "https://id", iat: 1_800_000_000 });
    expect(readClaims(payload, true)).toEqual([
      { name: "iss", label: "Issuer", value: "https://id" },
      { name: "aud", label: "Audience", value: "a, b" },
      { name: "exp", label: "Expires", value: "1900000000", time: 1_900_000_000 },
      { name: "iat", label: "Issued at", value: "1800000000", time: 1_800_000_000 },
    ]);
  });

  it("keeps non-numeric dates as plain values", () => {
    expect(readClaims('{"exp":"tomorrow"}', true)).toEqual([{ name: "exp", label: "Expires", value: "tomorrow" }]);
  });

  it("does not treat an out-of-range number as a date", () => {
    // JSON.parse turns 1e999 into Infinity; formatting it as a relative time throws.
    expect(readClaims('{"exp":1e999}', true)).toEqual([{ name: "exp", label: "Expires", value: "Infinity" }]);
    expect(tokenTiming(readClaims('{"exp":1e999,"nbf":-1e999}', true), 0)).toBeNull();
  });

  it("is empty for text, arrays and invalid JSON", () => {
    expect(readClaims("hello", false)).toEqual([]);
    expect(readClaims("[1]", true)).toEqual([]);
    expect(readClaims("{", true)).toEqual([]);
  });
});

describe("tokenTiming", () => {
  const claims = (o: object) => readClaims(JSON.stringify(o), true);

  it("reports expiry relative to now", () => {
    expect(tokenTiming(claims({ exp: sec(3 * 3600) }), NOW)).toEqual({ tone: "ok", text: "Expires in 3 hours" });
    expect(tokenTiming(claims({ exp: sec(-2 * 86400) }), NOW)).toEqual({ tone: "error", text: "Expired 2 days ago" });
  });

  it("warns when the token is not valid yet", () => {
    expect(tokenTiming(claims({ nbf: sec(90), exp: sec(3600) }), NOW)).toEqual({ tone: "warn", text: "Not valid yet (in 2 minutes)" });
  });

  it("handles tokens without exp", () => {
    expect(tokenTiming(claims({ nbf: sec(-10) }), NOW)).toEqual({ tone: "ok", text: "No expiry" });
    expect(tokenTiming(claims({ sub: "x" }), NOW)).toBeNull();
  });
});

describe("formatUtc", () => {
  it("prints ISO 8601 in UTC without milliseconds", () => {
    expect(formatUtc(1_900_000_000)).toBe("2030-03-17T17:46:40Z");
    expect(formatUtc(1e20)).toBe("invalid date");
  });
});

describe("relativeTime", () => {
  it("picks a readable unit", () => {
    expect(relativeTime(sec(30), NOW)).toBe("in 30 seconds");
    expect(relativeTime(sec(-45 * 60), NOW)).toBe("45 minutes ago");
    expect(relativeTime(sec(400 * 86400), NOW)).toBe("next year");
    expect(relativeTime(sec(0), NOW)).toBe("now");
  });
});
