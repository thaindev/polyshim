import { describe, expect, it } from "vitest";
import { buildUrl, isNestedUrl, parseUrl, partsOf, sameParams, withParts } from "./url";

const KEYCLOAK =
  "https://sso.example.com:8443/realms/main/protocol/openid-connect/auth?client_id=web&redirect_uri=https%3A%2F%2Fapp.example.com%2Fcb%3Fx%3D1&scope=openid+profile&state=a%20b#frag";

const parsed = (t: string) => {
  const r = parseUrl(t);
  if (!r?.ok) throw new Error("expected a URL");
  return r.url;
};

describe("parseUrl", () => {
  it("splits a URL into parts with decoded query values", () => {
    const u = parsed(KEYCLOAK);
    expect(u).toMatchObject({
      origin: "https://sso.example.com:8443",
      protocol: "https",
      hostname: "sso.example.com",
      port: "8443",
      segments: ["realms", "main", "protocol", "openid-connect", "auth"],
      hash: "frag",
      hashParams: null,
      assumedScheme: false,
    });
    expect(u.query).toEqual([
      { key: "client_id", value: "web" },
      { key: "redirect_uri", value: "https://app.example.com/cb?x=1" },
      { key: "scope", value: "openid profile" },
      { key: "state", value: "a b" },
    ]);
  });

  it("reads OAuth fragment parameters", () => {
    const u = parsed("https://app.example.com/cb#access_token=eyJ.a.b&token_type=Bearer&expires_in=300");
    expect(u.hashParams).toEqual([
      { key: "access_token", value: "eyJ.a.b" },
      { key: "token_type", value: "Bearer" },
      { key: "expires_in", value: "300" },
    ]);
  });

  it("decodes credentials and path segments, and assumes https without a scheme", () => {
    const u = parsed("user%40corp:p%20w@example.com/a%20b/c?q=1");
    expect(u).toMatchObject({ username: "user@corp", password: "p w", segments: ["a b", "c"], assumedScheme: true, protocol: "https" });
  });

  it("reads host:port without a scheme as a host, not a scheme", () => {
    expect(parsed("localhost:3000/api?x=1")).toMatchObject({ protocol: "https", hostname: "localhost", port: "3000", pathname: "/api", assumedScheme: true });
    expect(parsed("example.com:8080")).toMatchObject({ hostname: "example.com", port: "8080" });
    expect(parsed("mailto:a@b.com")).toMatchObject({ protocol: "mailto", assumedScheme: false });
  });

  it("treats a hash route as a fragment, not parameters", () => {
    const u = parsed("https://app.com/#/login?redirect=%2Fhome&x=1");
    expect(u.hashParams).toBeNull();
    expect(u.hash).toBe("/login?redirect=/home&x=1");
  });

  it("handles empty and invalid input", () => {
    expect(parseUrl("  ")).toBeNull();
    expect(parseUrl("http://exa mple.com")).toEqual({ ok: false, error: "Not a URL the parser understands." });
  });

  it("assumes https only for what starts like a host", () => {
    for (const host of ["example.com/path", "localhost", "192.168.1.1:8080/x", "[::1]:3000", "intranet:8080", "sub.例え.jp/a", "a@b.com"]) {
      expect(parseUrl(host)).toMatchObject({ ok: true, url: { assumedScheme: true } });
    }
    for (const text of ["ht!tp://bad url", "hello", "just some words", "/relative/path", "?q=1"]) {
      expect(parseUrl(text)).toMatchObject({ ok: false });
    }
  });
});

describe("buildUrl", () => {
  it("replaces the query and fragment params, dropping empty rows", () => {
    const href = "https://a.com/p?x=1#k=v";
    expect(buildUrl(href, [{ key: "y", value: "a b&c" }, { key: "", value: "" }], [{ key: "k", value: "w" }])).toBe(
      "https://a.com/p?y=a+b%26c#k=w",
    );
    expect(buildUrl(href, [], null)).toBe("https://a.com/p#k=v");
  });

  it("re-encodes only the edited parameter and leaves a hash route alone", () => {
    const href = "https://x.com/?flag&redirect_uri=https://y.com/cb&q=a%20b#/route?x=1";
    const u = parsed(href);
    const query = u.query.map((p) => (p.key === "flag" ? { ...p, key: "flag2" } : p));
    expect(buildUrl(u.href, query, u.hashParams)).toBe("https://x.com/?flag2=&redirect_uri=https://y.com/cb&q=a%20b#/route?x=1");
  });

  it("keeps duplicate keys in their order", () => {
    const u = parsed("https://x.com/?a=1&a=2&b=%41");
    expect(buildUrl(u.href, [...u.query, { key: "c", value: "3" }], null)).toBe("https://x.com/?a=1&a=2&b=%41&c=3");
  });
});

describe("helpers", () => {
  it("compares param lists and spots nested URLs", () => {
    expect(sameParams([{ key: "a", value: "1" }], [{ key: "a", value: "1" }])).toBe(true);
    expect(sameParams([{ key: "a", value: "1" }], [{ key: "a", value: "2" }])).toBe(false);
    expect(sameParams(null, null)).toBe(true);
    expect(sameParams([{ key: "a", value: "1" }, { key: "", value: "" }], [{ key: "a", value: "1" }])).toBe(true);
    expect(isNestedUrl("https://app.example.com/cb")).toBe(true);
    expect(isNestedUrl("openid profile")).toBe(false);
  });
});

describe("pasted text", () => {
  it("takes a URL out of quotes or angle brackets", () => {
    for (const t of [`"https://a.com/x?y=1"`, `'https://a.com/x?y=1'`, "`https://a.com/x?y=1`", "<https://a.com/x?y=1>", ` "https://a.com/x?y=1" \n`]) {
      expect(parsed(t)).toMatchObject({ hostname: "a.com", query: [{ key: "y", value: "1" }] });
    }
  });

  it("flags parameters with a broken % escape, keeping the others as they are", () => {
    const u = parsed("https://a.com/?q=%E0%A4%A&ok=%20&n=100%");
    expect(u.query).toEqual([
      { key: "q", value: "�%A", malformed: true },
      { key: "ok", value: " " },
      { key: "n", value: "100%", malformed: true },
    ]);
    expect(parsed("https://a.com/cb#a=%zz").hashParams).toEqual([{ key: "a", value: "%zz", malformed: true }]);
    // Unedited, they are written back as they came.
    expect(buildUrl(u.href, u.query, null)).toBe("https://a.com/?q=%E0%A4%A&ok=%20&n=100%");
  });
});

describe("editing the parts", () => {
  const base = "https://user:pw@api.example.com:8443/v1/a%20b/items?x=1#top";
  const start = () => partsOf(parsed(base));
  const edit = (patch: Partial<ReturnType<typeof start>>) => withParts(parsed(base).href, start(), { ...start(), ...patch });

  it("reads the parts as text to edit, the path decoded unless that would change it", () => {
    expect(start()).toEqual({ protocol: "https", username: "user", password: "pw", hostname: "api.example.com", port: "8443", path: "/v1/a b/items", fragment: "top" });
    expect(partsOf(parsed("https://a.com/a%2Fb/c")).path).toBe("/a%2Fb/c");
    expect(partsOf(parsed("https://a.com/100%25")).path).toBe("/100%25");
    expect(partsOf(parsed("https://a.com/cb#k=v")).fragment).toBe("");
  });

  it("changes only what was edited, keeping the rest as written", () => {
    expect(edit({ hostname: "staging.example.com", port: "" })).toEqual({ href: "https://user:pw@staging.example.com/v1/a%20b/items?x=1#top", errors: {} });
    expect(edit({ path: "/v2/a b/items/7" }).href).toBe("https://user:pw@api.example.com:8443/v2/a%20b/items/7?x=1#top");
    expect(edit({ fragment: "" }).href).toBe("https://user:pw@api.example.com:8443/v1/a%20b/items?x=1");
    expect(edit({ protocol: "http:" }).href).toBe("http://user:pw@api.example.com:8443/v1/a%20b/items?x=1#top");
    expect(edit({ username: "", password: "" }).href).toBe("https://api.example.com:8443/v1/a%20b/items?x=1#top");
    // An unedited %2F path stays as it was.
    const odd = parsed("https://a.com/a%2Fb");
    expect(withParts(odd.href, partsOf(odd), { ...partsOf(odd), hostname: "b.com" }).href).toBe("https://b.com/a%2Fb");
  });

  it("reports parts the URL can't take, leaving them as they were", () => {
    expect(edit({ hostname: "bad host" })).toEqual({ href: base, errors: { hostname: "Not a valid host name." } });
    expect(edit({ hostname: "a.com:99" }).errors).toEqual({ hostname: "Not a valid host name." });
    expect(edit({ port: "http" }).errors).toEqual({ port: "A port is a number from 0 to 65535 (empty for the default)." });
    expect(edit({ port: "70000" }).errors.port).toBeDefined();
    expect(edit({ protocol: "mailto" }).errors).toEqual({ protocol: "Can't switch this URL to mailto: (web and non-web schemes don't convert)." });
    expect(edit({ protocol: "ht tp" }).errors.protocol).toBeDefined();
    // Others still apply.
    expect(edit({ hostname: "bad host", port: "9000" }).href).toBe("https://user:pw@api.example.com:9000/v1/a%20b/items?x=1#top");
  });
});
