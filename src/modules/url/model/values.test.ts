import { describe, expect, it } from "vitest";
import { describeValue } from "./values";

const NOW = Date.UTC(2026, 11, 1, 10, 0, 0);
const hint = (value: string, key = "x") => describeValue(key, value, NOW);
// {"alg":"HS256","typ":"JWT"} . {"sub":"1234","exp":1796299200}
const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0IiwiZXhwIjoxNzk2Mjk5MjAwfQ.c2ln";

describe("describeValue", () => {
  it("decodes a JWT, with its expiry", () => {
    expect(hint(JWT)).toEqual({
      kind: "jwt",
      header: '{\n  "alg": "HS256",\n  "typ": "JWT"\n}',
      payload: '{\n  "sub": "1234",\n  "exp": 1796299200\n}',
      expires: "2026-12-03T12:00:00Z",
    });
  });

  it("reads epoch seconds and milliseconds as times, and *_in numbers as durations", () => {
    expect(hint("1796299200")).toEqual({ kind: "time", text: "2026-12-03T12:00:00Z · in 2 days" });
    expect(hint("1764583200000")).toEqual({ kind: "time", text: "2025-12-01T10:00:00Z · last year" });
    expect(hint("300", "expires_in")).toEqual({ kind: "duration", text: "5 minutes" });
    expect(hint("5400", "max_age")).toEqual({ kind: "duration", text: "1 hour 30 minutes" });
    // Not times: small numbers, long ids, years out of range.
    for (const v of ["300", "100004830977145", "0987654321", "9999999999"]) expect(hint(v)).toBeNull();
  });

  it("pretty-prints JSON, and base64 of text or JSON", () => {
    expect(hint('{"a":1,"b":[true]}')).toEqual({ kind: "json", text: '{\n  "a": 1,\n  "b": [\n    true\n  ]\n}' });
    // base64url of {"returnTo":"/home","nonce":"n1"}
    expect(hint("eyJyZXR1cm5UbyI6Ii9ob21lIiwibm9uY2UiOiJuMSJ9")).toEqual({ kind: "base64", text: '{\n  "returnTo": "/home",\n  "nonce": "n1"\n}', json: true });
    expect(hint("aGVsbG8gd29ybGQgZnJvbSBhbm4=")).toEqual({ kind: "base64", text: "hello world from ann", json: false });
  });

  it("leaves ordinary values alone", () => {
    for (const v of ["web", "openid profile", "client_credentials", "SplxlOBeZQQYbYS6WxSbIA", "deadbeefdeadbeefdeadbeef", "authorizationcode", "https://a.com/cb", "", "{broken"]) {
      expect(hint(v)).toBeNull();
    }
  });
});
