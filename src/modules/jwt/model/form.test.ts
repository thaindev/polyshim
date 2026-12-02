import { describe, expect, it } from "vitest";
import {
  DEFAULT_FORM,
  DEFAULT_HEADER,
  buildRequest,
  buildSignRequest,
  headerAlg,
  isHmac,
  keyPlaceholder,
  secretWhitespaceHint,
  setClaims,
  signingKeyPlaceholder,
  toDecode,
  toEncode,
} from "./form";
import type { JwtResponse } from "./types";

describe("buildRequest", () => {
  it("needs a token and sends the key only when given", () => {
    expect(buildRequest({ ...DEFAULT_FORM, token: "  " })).toBeNull();
    expect(buildRequest({ ...DEFAULT_FORM, token: "a.b.c", key: " " })).toEqual({ token: "a.b.c", key: null });
    expect(buildRequest({ token: "a.b.c", key: "s ", secretEncoding: "base64" })).toEqual({
      token: "a.b.c",
      key: { value: "s ", secretEncoding: "base64" },
    });
  });
});

describe("secretWhitespaceHint", () => {
  it("flags leading or trailing whitespace in UTF-8 secrets only", () => {
    expect(secretWhitespaceHint({ ...DEFAULT_FORM, key: "secret\n" })).toMatch(/whitespace/);
    expect(secretWhitespaceHint({ ...DEFAULT_FORM, key: " secret" })).toMatch(/whitespace/);
    expect(secretWhitespaceHint({ ...DEFAULT_FORM, key: "sec ret" })).toBeNull();
    expect(secretWhitespaceHint({ ...DEFAULT_FORM, key: "c2Vj\n", secretEncoding: "base64" })).toBeNull();
  });
});

describe("algorithm helpers", () => {
  it("tells HMAC from public-key algorithms", () => {
    expect(["HS256", "HS512"].map(isHmac)).toEqual([true, true]);
    expect(["RS256", "ES256", "EdDSA", "none", null].map(isHmac)).toEqual([false, false, false, false, false]);
    expect(keyPlaceholder("HS256")).toBe("Shared secret for HS256");
    expect(keyPlaceholder("RS256")).toMatch(/^Public key for RS256/);
  });
});

describe("encode helpers", () => {
  const encoding = { ...DEFAULT_FORM, mode: "encode" as const, header: DEFAULT_HEADER, payload: "{}" };

  it("builds a sign request only with JSON and a key (none needs no key)", () => {
    expect(buildSignRequest({ ...encoding, mode: "decode", signingKey: "k" })).toBeNull();
    expect(buildSignRequest({ ...encoding, signingKey: "" })).toBeNull();
    expect(buildSignRequest({ ...encoding, payload: " ", signingKey: "k" })).toBeNull();
    expect(buildSignRequest({ ...encoding, signingKey: "k" })).toEqual({
      header: DEFAULT_HEADER,
      payload: "{}",
      key: { value: "k", secretEncoding: "utf8" },
    });
    expect(buildSignRequest({ ...encoding, header: '{"alg":"none"}' })).toEqual({ header: '{"alg":"none"}', payload: "{}", key: null });
  });

  it("reads alg from header text, tolerating half-typed JSON", () => {
    expect(headerAlg(DEFAULT_HEADER)).toBe("HS256");
    expect(headerAlg('{"alg":')).toBeNull();
    expect(headerAlg('{"alg":5}')).toBeNull();
  });

  const decoded: JwtResponse = {
    header: '{\n  "alg": "HS384"\n}',
    payload: '{\n  "sub": "1"\n}',
    payloadIsJson: true,
    alg: "HS384",
    signature: { status: "valid", message: null },
  };

  it("starts editing from the decoded token and reuses an HMAC secret", () => {
    const next = toEncode({ ...DEFAULT_FORM, key: "s" }, decoded, 0);
    expect(next).toMatchObject({ mode: "encode", header: decoded.header, payload: decoded.payload, signingKey: "s" });
    const rsa = toEncode({ ...DEFAULT_FORM, key: "-----BEGIN PUBLIC KEY-----" }, { ...decoded, header: '{"alg":"RS256"}' }, 0);
    expect(rsa.signingKey).toBe("");
  });

  it("starts from a template without a decoded token", () => {
    const next = toEncode(DEFAULT_FORM, null, 1_000_000);
    expect(next.header).toBe(DEFAULT_HEADER);
    expect(JSON.parse(next.payload)).toEqual({ sub: "user-123", iat: 1000, exp: 4600 });
  });

  it("keeps the pasted token and the edits on a round trip without changes", () => {
    const pasted = { ...DEFAULT_FORM, token: "pasted.token.sig", key: "s" };
    const editing = toEncode(pasted, decoded, 0);
    const back = toDecode(editing, "resigned.token.sig");
    expect(back).toMatchObject({ mode: "decode", token: "pasted.token.sig", key: "s" });

    const edited = toEncode(back, decoded, 0);
    const changed = toDecode({ ...edited, payload: '{"sub":"2"}' }, "new.token.sig");
    expect(changed.token).toBe("new.token.sig");
    // The editor produced this token, so going back keeps the edit as typed.
    expect(toEncode(changed, { ...decoded, payload: '{"sub":"2"} reformatted' }, 0).payload).toBe('{"sub":"2"}');
  });

  it("loads a token pasted since the last switch, replacing earlier edits", () => {
    const first = toEncode({ ...DEFAULT_FORM, token: "one" }, decoded, 0);
    const back = toDecode({ ...first, payload: "{}" }, null); // signing failed: decoder untouched
    expect(back.token).toBe("one");
    const other = { ...decoded, payload: '{"sub":"other"}' };
    expect(toEncode({ ...back, token: "two" }, other, 0).payload).toBe('{"sub":"other"}');
  });

  it("verifies a re-signed token with the secret that signed it", () => {
    const editing = toEncode({ ...DEFAULT_FORM, token: "t", key: "s1" }, decoded, 0);
    expect(editing.signingKey).toBe("s1");
    const back = toDecode({ ...editing, signingKey: "s2" }, "resigned");
    expect(back).toMatchObject({ token: "resigned", key: "s2" });
  });

  it("hands the signed token back with the HMAC secret", () => {
    const back = toDecode({ ...encoding, signingKey: "s" }, "x.y.z");
    expect(back).toMatchObject({ mode: "decode", token: "x.y.z", key: "s" });
    expect(toDecode({ ...encoding, token: "old" }, null).token).toBe("old");
  });

  it("sets claims, refusing payloads it would change by accident", () => {
    expect(setClaims('{"a":1,"exp":2}', { exp: 9, iat: 5 })).toBe('{\n  "a": 1,\n  "exp": 9,\n  "iat": 5\n}');
    expect(setClaims('{"id":12345678901234567890}', { exp: 1 })).toBeNull();
    expect(setClaims("[1]", { exp: 1 })).toBeNull();
    expect(setClaims("{", { exp: 1 })).toBeNull();
  });

  it("describes the signing key to paste", () => {
    expect(signingKeyPlaceholder("HS256")).toBe("Shared secret for HS256");
    expect(signingKeyPlaceholder("ES256")).toMatch(/^Private key for ES256/);
    expect(signingKeyPlaceholder("none")).toMatch(/unsigned/);
  });
});
