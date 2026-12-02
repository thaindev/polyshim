import { describe, expect, it } from "vitest";
import { authOf, switchAuth, withAuth } from "./auth";
import { toCurl } from "./edit";
import { type CurlRequest, parseCurl } from "./parse";

const req = (text: string): CurlRequest => {
  const r = parseCurl(text);
  if (!r?.ok) throw new Error(r ? r.error : "empty");
  return r.request;
};
const roundTrips = (r: CurlRequest) => expect(req(toCurl(r))).toEqual(r);

describe("auth", () => {
  it("reads bearer, basic (-u or header) and other schemes", () => {
    expect(authOf(req("curl https://a.com"))).toEqual({ type: "none" });
    expect(authOf(req("curl https://a.com -H 'Authorization: Bearer abc'"))).toEqual({ type: "bearer", token: "abc" });
    expect(authOf(req("curl https://a.com -u ann:p:w"))).toEqual({ type: "basic", user: "ann", password: "p:w" });
    // "ann:Ánn" in UTF-8, base64.
    expect(authOf(req("curl https://a.com -H 'authorization: Basic YW5uOsOBbm4='"))).toEqual({ type: "basic", user: "ann", password: "Ánn" });
    expect(authOf(req("curl https://a.com -H 'Authorization: Token xyz'"))).toEqual({ type: "custom", value: "Token xyz" });
    expect(authOf(req("curl https://a.com -H 'Authorization: Basic !!'"))).toEqual({ type: "custom", value: "Basic !!" });
  });

  it("edits the token in place, keeping the header's name and position", () => {
    const r = req("curl https://a.com -H 'X-A: 1' -H 'authorization: Bearer old' -H 'X-B: 2'");
    const edited = withAuth(r, { type: "bearer", token: "new" });
    expect(edited.headers).toEqual([
      { name: "X-A", value: "1" },
      { name: "authorization", value: "Bearer new" },
      { name: "X-B", value: "2" },
    ]);
    roundTrips(edited);
  });

  it("switches type: basic uses -u, none removes both, an empty bearer survives the command box", () => {
    const r = req("curl https://a.com -H 'Authorization: Bearer t'");
    const basic = switchAuth(r, "basic");
    expect(basic).toMatchObject({ headers: [], basicAuth: { user: "", password: "" } });
    roundTrips(withAuth(basic, { type: "basic", user: "ann", password: "pw" }));

    const bearer = switchAuth(basic, "bearer");
    expect(bearer).toMatchObject({ headers: [{ name: "Authorization", value: "Bearer" }], basicAuth: null });
    expect(authOf(bearer)).toEqual({ type: "bearer", token: "" });
    roundTrips(bearer);

    expect(switchAuth(bearer, "none")).toMatchObject({ headers: [], basicAuth: null });
    expect(switchAuth(r, "bearer")).toBe(r);
  });
});
