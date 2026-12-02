import { describe, expect, it } from "vitest";
import {
  bodyType,
  cookieHeader,
  cookiePairs,
  editableHeaders,
  formFields,
  fromBulk,
  isBrowserHeader,
  keepDisabled,
  queryOf,
  removeBrowserHeaders,
  toBulk,
  toCurl,
  withBodyText,
  withBodyType,
  withFormFields,
  withHeaders,
  withQuery,
} from "./edit";
import { type CurlRequest, parseCurl } from "./parse";

const req = (text: string): CurlRequest => {
  const r = parseCurl(text);
  if (!r?.ok) throw new Error(r ? r.error : "empty");
  return r.request;
};

/** Every edit must survive the trip through the command box. */
const roundTrips = (r: CurlRequest) => expect(req(toCurl(r))).toEqual(r);

const CHROME = `curl 'https://api.example.com/v1/me?x=1' \\
  -H 'accept: application/json' \\
  -H 'accept-language: en-US,en;q=0.9' \\
  -H 'authorization: Bearer t' \\
  -H 'cookie: sid=1' \\
  -H 'origin: https://app.example.com' \\
  -H 'priority: u=1, i' \\
  -H 'sec-ch-ua: "Chromium";v="131"' \\
  -H 'sec-ch-ua-mobile: ?0' \\
  -H 'sec-fetch-mode: cors' \\
  -H 'user-agent: Mozilla/5.0' \\
  --data-raw '{"a":1}'`;

describe("editing a request", () => {
  it("removes the headers a browser adds, keeping auth, cookies and content headers", () => {
    expect(["sec-ch-ua", "Sec-Fetch-Site", "User-Agent", "priority", "origin"].every(isBrowserHeader)).toBe(true);
    expect(["Authorization", "Cookie", "Accept", "Content-Type", "X-Api-Key"].some(isBrowserHeader)).toBe(false);
    const cleaned = removeBrowserHeaders(req(CHROME));
    expect(cleaned.headers.map((h) => h.name)).toEqual(["accept", "authorization", "cookie", "Content-Type"]);
    roundTrips(cleaned);
  });

  it("edits written headers and leaves curl's own alone unless replaced", () => {
    const r = req("curl https://a.com -H 'X-A: 1' -d a=1");
    expect(editableHeaders(r)).toEqual([{ name: "X-A", value: "1" }]);
    const edited = withHeaders(r, [{ name: "X-A", value: "2" }, { name: "X-New", value: "v" }]);
    expect(edited.headers).toEqual([
      { name: "X-A", value: "2" },
      { name: "X-New", value: "v" },
      { name: "Content-Type", value: "application/x-www-form-urlencoded", implied: true },
    ]);
    roundTrips(edited);
    const json = withHeaders(r, [{ name: "Content-Type", value: "application/json" }]);
    expect(json.headers).toEqual([{ name: "Content-Type", value: "application/json" }]);
    roundTrips(json);
  });

  it("keeps a header row being typed (no name yet) through the command box", () => {
    roundTrips(withHeaders(req("curl https://a.com"), [{ name: "", value: "" }]));
  });

  it("edits query parameters, keeping the others' encoding", () => {
    const r = req("curl 'https://a.com/s?q=a%20b&page=1'");
    expect(queryOf(r)).toEqual([
      { key: "q", value: "a b" },
      { key: "page", value: "1" },
    ]);
    const edited = withQuery(r, [{ key: "q", value: "a b" }, { key: "page", value: "2" }]);
    expect(edited.url).toBe("https://a.com/s?q=a%20b&page=2");
    roundTrips(edited);
    // A row just added (still empty) is kept, so the form can show it.
    const adding = withQuery(r, [...queryOf(r), { key: "", value: "" }]);
    expect(queryOf(adding)).toHaveLength(3);
    roundTrips(adding);
  });

  it("adds and removes a body like curl would see it", () => {
    const get = req("curl https://a.com");
    const posted = withBodyText(get, "x=1");
    expect(posted).toMatchObject({ body: { kind: "raw", text: "x=1" }, headers: [{ name: "Content-Type", implied: true }] });
    expect(req(toCurl(posted)).method).toBe("POST");
    const cleared = withBodyText(req("curl https://a.com --json '{}'"), "");
    expect(cleared).toMatchObject({ body: null, headers: [] });
  });

  it("round-trips method, auth and option edits", () => {
    const r = req(CHROME);
    roundTrips({ ...r, method: "PUT" });
    roundTrips({ ...r, method: "GET", body: null, headers: editableHeaders(r) });
    roundTrips({ ...r, basicAuth: { user: "a b", password: "p'w" }, headers: r.headers.filter((h) => h.name !== "authorization") });
    roundTrips({ ...r, insecure: true, followRedirects: true });
    // Kept as typed, and flagged: curl refuses a URL with a space.
    const spaced = { ...r, url: "https://other.example.com/path with space" };
    expect(req(toCurl(spaced))).toEqual({ ...spaced, warnings: [expect.stringContaining("The URL has spaces")] });
  });
});

describe("body types", () => {
  const TOKEN = `curl https://id.example.com/connect/token -H 'Content-Type: application/x-www-form-urlencoded' --data-raw 'grant_type=password&username=u1&password=SP%400123&scope=openid%20email+profile'`;

  it("tells the body type from Content-Type", () => {
    expect(bodyType(req("curl https://a.com"))).toBe("none");
    expect(bodyType(req("curl https://a.com -d a=1"))).toBe("form");
    expect(bodyType(req("curl https://a.com --json '{}'"))).toBe("json");
    expect(bodyType(req("curl https://a.com -H 'Content-Type: application/xml' -d '<a/>'"))).toBe("text");
    expect(bodyType(req("curl https://a.com -F a=1"))).toBe("multipart");
  });

  it("splits a form body into decoded fields and edits one without re-encoding the rest", () => {
    const r = req(TOKEN);
    expect(formFields(r)).toEqual([
      { key: "grant_type", value: "password" },
      { key: "username", value: "u1" },
      { key: "password", value: "SP@0123" },
      { key: "scope", value: "openid email profile" },
    ]);
    const edited = withFormFields(r, formFields(r).map((f) => (f.key === "username" ? { ...f, value: "ann b" } : f)));
    expect(edited.body).toEqual({ kind: "raw", text: "grant_type=password&username=ann+b&password=SP%400123&scope=openid%20email+profile" });
    roundTrips(edited);
    const adding = withFormFields(r, [...formFields(r), { key: "", value: "" }]);
    expect(formFields(adding)).toHaveLength(5);
    roundTrips(adding);
  });

  it("switches type, converting form ↔ flat JSON and setting Content-Type", () => {
    const json = withBodyType(req(TOKEN), "json");
    expect(json.headers).toEqual([{ name: "Content-Type", value: "application/json" }]);
    expect(JSON.parse((json.body as { text: string }).text)).toEqual({ grant_type: "password", username: "u1", password: "SP@0123", scope: "openid email profile" });
    roundTrips(json);
    const back = withBodyType(json, "form");
    expect(formFields(back)).toEqual(formFields(req(TOKEN)));
    expect(back.headers).toEqual([{ name: "Content-Type", value: "application/x-www-form-urlencoded", implied: true }]);
    roundTrips(back);
  });

  it("keeps the text when it can't convert, and None removes the body and its header", () => {
    const nested = req(`curl https://a.com --json '{"a":{"b":1}}'`);
    expect(withBodyType(nested, "form").body).toEqual({ kind: "raw", text: '{"a":{"b":1}}' });
    const none = withBodyType(nested, "none");
    expect(none).toMatchObject({ body: null, headers: [] });
    roundTrips({ ...none, method: "GET" });
  });

  it("starts an empty body of the chosen type on a GET, making it a POST", () => {
    const form = withBodyType(req("curl https://a.com"), "form");
    expect(form).toMatchObject({ method: "POST", body: { kind: "raw", text: "" } });
    expect(bodyType(form)).toBe("form");
    roundTrips(form);
    expect(withBodyType(req("curl https://a.com"), "json").body).toEqual({ kind: "raw", text: "{}" });
  });
});

describe("headers switched off", () => {
  const r = req("curl https://a.com -H 'X-A: 1' -H 'Content-Type: application/json' -d '{}'");
  const off = withHeaders(r, editableHeaders(r).map((h) => (h.name === "X-A" ? { ...h, disabled: true } : h)));

  it("stay in the form but are not sent", () => {
    expect(editableHeaders(off)).toHaveLength(2);
    expect(toCurl(off)).toBe("curl https://a.com \\\n  -H 'Content-Type: application/json' \\\n  --data-raw '{}'");
  });

  it("don't count as the body's Content-Type, so curl's own comes back", () => {
    const ctOff = withHeaders(r, editableHeaders(r).map((h) => (h.name === "Content-Type" ? { ...h, disabled: true } : h)));
    expect(bodyType(ctOff)).toBe("form");
    expect(ctOff.headers.at(-1)).toEqual({ name: "Content-Type", value: "application/x-www-form-urlencoded", implied: true });
  });

  it("are put back near where they were when the command is edited by hand", () => {
    const typed = req(`${toCurl(off)} -H 'X-B: 2'`);
    expect(keepDisabled(off, typed).headers.map((h) => [h.name, !!h.disabled])).toEqual([
      ["X-A", true],
      ["Content-Type", false],
      ["X-B", false],
    ]);
    // Typed back into the command: sent, and not kept twice.
    expect(keepDisabled(off, req(`${toCurl(off)} -H 'X-A: 1'`)).headers.filter((h) => h.name === "X-A")).toEqual([{ name: "X-A", value: "1" }]);
  });
});

describe("bulk edit", () => {
  it("writes rows as name: value lines, # for ones switched off, and reads them back", () => {
    const rows = [
      { name: "Accept", value: "application/json" },
      { name: "X-Off", value: "1", disabled: true },
      { name: "X-Url", value: "https://a.com:8080/x" },
    ];
    expect(toBulk(rows)).toBe("Accept: application/json\n# X-Off: 1\nX-Url: https://a.com:8080/x");
    expect(fromBulk(toBulk(rows))).toEqual(rows);
  });

  it("reads headers pasted from DevTools, skipping blank lines and pseudo-headers", () => {
    expect(fromBulk("accept: */*\n\n  cookie:s=1  \nx-empty\n:authority: a.com")).toEqual([
      { name: "accept", value: "*/*" },
      { name: "cookie", value: "s=1" },
      { name: "x-empty", value: "" },
    ]);
  });
});

describe("cookies", () => {
  it("splits a Cookie header into rows and joins them back as written", () => {
    const header = "sid=abc%3D; theme=dark;_ga=GA1.1.2=3; flag";
    expect(cookiePairs(header)).toEqual([
      { key: "sid", value: "abc%3D" },
      { key: "theme", value: "dark" },
      { key: "_ga", value: "GA1.1.2=3" },
      { key: "flag", value: "" },
    ]);
    expect(cookieHeader(cookiePairs("sid=1; theme=dark"))).toBe("sid=1; theme=dark");
    const adding = cookieHeader([...cookiePairs("sid=1"), { key: "", value: "" }]);
    expect(adding).toBe("sid=1; =");
    expect(cookiePairs(adding)).toHaveLength(2);
  });
});
