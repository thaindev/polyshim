import { describe, expect, it } from "vitest";
import { bearerJwt } from "./details";
import { parseCurl } from "./parse";

const req = (text: string) => {
  const r = parseCurl(text);
  if (!r?.ok) throw new Error("bad");
  return r.request;
};

describe("details", () => {
  it("decodes a bearer JWT and ignores other authorization", () => {
    const token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhbm4iLCJuYW1lIjoiw4FubiJ9.sig";
    expect(bearerJwt(req(`curl https://a.com -H 'Authorization: Bearer ${token}'`))).toEqual({
      header: '{\n  "alg": "HS256"\n}',
      payload: '{\n  "sub": "ann",\n  "name": "Ánn"\n}',
    });
    expect(bearerJwt(req("curl https://a.com -H 'Authorization: Bearer opaque-token'"))).toBeNull();
    expect(bearerJwt(req("curl -u a:b https://a.com"))).toBeNull();
  });
});
