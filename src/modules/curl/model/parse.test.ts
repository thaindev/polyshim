import { describe, expect, it } from "vitest";
import { type CurlRequest, parseCurl, splitWords } from "./parse";

const parsed = (text: string): CurlRequest => {
  const r = parseCurl(text);
  if (!r?.ok) throw new Error(r ? r.error : "empty");
  return r.request;
};

describe("splitWords", () => {
  it("follows POSIX quoting and line continuations", () => {
    expect(splitWords(`curl 'a b' "c \\"d\\" \\$e" f\\ g \\\n  -H x`)).toEqual(["curl", "a b", 'c "d" $e', "f g", "-H", "x"]);
    expect(splitWords(`curl "it's" 'say "hi"'`)).toEqual(["curl", "it's", 'say "hi"']);
  });

  it("reads $'…' strings as browsers write them for special characters", () => {
    expect(splitWords(`curl --data-raw $'{"a":"line\\nnext","q":"it\\'s","u":"\\u00e9"}'`)).toEqual([
      "curl",
      "--data-raw",
      '{"a":"line\nnext","q":"it\'s","u":"é"}',
    ]);
  });

  it("reads Chrome's Windows cmd format", () => {
    const cmd = 'curl ^"https://api.example.com/x?a=1^&b=2^" ^\r\n  -H ^"accept: */*^" ^\r\n  --data-raw ^"^{^\\^"name^\\^":^\\^"Ann^\\^"^}^"';
    expect(splitWords(cmd)).toEqual(["curl", "https://api.example.com/x?a=1&b=2", "-H", "accept: */*", "--data-raw", '{"name":"Ann"}']);
  });

  it("reports unclosed quotes", () => {
    expect(parseCurl("curl 'https://a.com")).toEqual({ ok: false, error: "A single quote (') is never closed." });
    expect(parseCurl('curl "https://a.com')).toMatchObject({ ok: false, error: expect.stringMatching(/double quote/) });
  });
});

describe("parseCurl", () => {
  it("is null for empty input and refuses other commands", () => {
    expect(parseCurl("  ")).toBeNull();
    expect(parseCurl("wget https://a.com")).toEqual({ ok: false, error: "Not a curl command: it should start with curl (or be just a URL)." });
    expect(parseCurl("curl -s")).toEqual({ ok: false, error: "The command has no URL." });
    expect(parseCurl("curl https://a.com -H")).toEqual({ ok: false, error: "-H needs a value." });
  });

  it("reads a typical JSON POST", () => {
    expect(
      parsed(`curl -X POST 'https://api.example.com/users?page=2' \\
        -H 'Authorization: Bearer abc' \\
        -H 'Content-Type: application/json' \\
        -d '{"name":"Ann"}'`),
    ).toEqual({
      method: "POST",
      url: "https://api.example.com/users?page=2",
      headers: [
        { name: "Authorization", value: "Bearer abc" },
        { name: "Content-Type", value: "application/json" },
      ],
      body: { kind: "raw", text: '{"name":"Ann"}' },
      basicAuth: null,
      insecure: false,
      followRedirects: false,
      timeout: null,
      warnings: [],
    });
  });

  it("infers the method like curl does", () => {
    expect(parsed("curl https://a.com").method).toBe("GET");
    expect(parsed("curl https://a.com -d x=1").method).toBe("POST");
    expect(parsed("curl -I https://a.com").method).toBe("HEAD");
    expect(parsed("curl -XDELETE https://a.com").method).toBe("DELETE");
    expect(parsed("curl --request patch https://a.com -d x").method).toBe("PATCH");
  });

  it("adds the headers curl would add, unless the command sets them", () => {
    expect(parsed("curl https://a.com -d a=1 -d b=2")).toMatchObject({
      body: { kind: "raw", text: "a=1&b=2" },
      headers: [{ name: "Content-Type", value: "application/x-www-form-urlencoded", implied: true }],
    });
    expect(parsed("curl https://a.com --json '{\"a\":1}'").headers).toEqual([
      { name: "Content-Type", value: "application/json", implied: true },
      { name: "Accept", value: "application/json", implied: true },
    ]);
    expect(parsed("curl https://a.com -H 'content-type: text/plain' -d hi").headers).toEqual([{ name: "content-type", value: "text/plain" }]);
    expect(parsed("curl -A ua -H 'User-Agent: mine' https://a.com").headers).toEqual([{ name: "User-Agent", value: "mine" }]);
  });

  it("handles combined short options, -u, -k, -L, -b, -e and --compressed", () => {
    const r = parsed("curl -sSLk -u admin:p:w -b 'sid=1; a=2' -e https://ref --compressed https://a.com");
    expect(r).toMatchObject({ followRedirects: true, insecure: true, basicAuth: { user: "admin", password: "p:w" }, warnings: [] });
    expect(r.headers.map((h) => h.name)).toEqual(["Cookie", "Referer", "Accept-Encoding"]);
  });

  it("moves data into the query string with -G", () => {
    expect(parsed("curl -G https://a.com/s?x=1 -d q=a --data-urlencode 'name=b c'")).toMatchObject({
      method: "GET",
      url: "https://a.com/s?x=1&q=a&name=b%20c",
      body: null,
    });
  });

  it("reads multipart forms with files and types", () => {
    expect(parsed("curl https://a.com -F name=Ann -F 'file=@./a b.png;type=image/png' --form-string 'raw=@not-a-file'").body).toEqual({
      kind: "multipart",
      parts: [
        { name: "name", value: "Ann" },
        { name: "file", value: "./a b.png", file: true, type: "image/png" },
        { name: "raw", value: "@not-a-file" },
      ],
    });
  });

  it("lets an Authorization header override -u, as curl does", () => {
    const r = parsed("curl -u admin:secret -H 'Authorization: Bearer t' https://a.com");
    expect(r.basicAuth).toBeNull();
    expect(r.headers).toEqual([{ name: "Authorization", value: "Bearer t" }]);
    expect(r.warnings).toEqual(["-u is ignored: the Authorization header given with -H replaces it, as in curl."]);
  });

  it("removes and empties headers the curl way", () => {
    expect(parsed("curl https://a.com -H 'X-A: 1' -H 'X-A:' -H 'X-Empty;'").headers).toEqual([{ name: "X-Empty", value: "" }]);
  });

  it("reads a bare URL as a GET", () => {
    expect(parsed("https://api.example.com/health")).toMatchObject({ method: "GET", url: "https://api.example.com/health" });
    expect(parsed("localhost:3000/api").url).toBe("http://localhost:3000/api");
    expect(parseCurl("hello")).toMatchObject({ ok: false });
  });

  it("assumes http:// without a scheme, and accepts a pasted prompt", () => {
    expect(parsed("$ curl localhost:3000/api").url).toBe("http://localhost:3000/api");
  });

  it("warns about what it leaves out instead of dropping it silently", () => {
    expect(parsed("curl -x http://proxy:8080 --frobnicate -d @body.json https://a.com https://b.com").warnings).toEqual([
      "Proxy http://proxy:8080 is not carried over.",
      "Unknown option --frobnicate is ignored.",
      "-d @body.json reads the body from a file; it is shown as the file name only.",
      "Extra URL https://b.com is ignored; only the first one is used.",
    ]);
    expect(parsed("curl -o out.json -w '%{http_code}' -m 5 https://a.com").warnings).toEqual([]);
  });

  it("reads a Chrome 'Copy as cURL (bash)' command", () => {
    const chrome = `curl 'https://api.example.com/graphql' \\
  -H 'accept: */*' \\
  -H 'content-type: application/json' \\
  -b 'session=abc' \\
  --data-raw $'{"query":"{ me { name } }","variables":{"note":"it\\'s"}}'`;
    const r = parsed(chrome);
    expect(r.method).toBe("POST");
    expect(r.headers.map((h) => h.name)).toEqual(["accept", "content-type", "Cookie"]);
    expect(JSON.parse((r.body as { text: string }).text)).toEqual({ query: "{ me { name } }", variables: { note: "it's" } });
  });
});

describe("less common input", () => {
  it("reads every $'…' escape, CRLF line endings, and reports unclosed quotes", () => {
    expect(splitWords(String.raw`curl $'\x41é\U0001F600\101\q'`)).toEqual(["curl", "Aé😀A\\q"]);
    expect(splitWords("curl a \\\r\n  -k")).toEqual(["curl", "a", "-k"]);
    expect(() => splitWords("curl $'abc")).toThrow("A $'…' quote is never closed.");
    expect(() => splitWords('curl "abc')).toThrow('A double quote (") is never closed.');
  });

  it("refuses commands that aren't curl, and reads the URL after --", () => {
    expect(parseCurl("wget https://a.com")).toEqual({ ok: false, error: "Not a curl command: it should start with curl (or be just a URL)." });
    expect(parsed("curl -k -- https://a.com/x").url).toBe("https://a.com/x");
    expect(parsed("curl --url https://a.com/u").url).toBe("https://a.com/u");
    expect(parsed("curl -Z https://a.com").warnings).toEqual(["Unknown option -Z is ignored."]);
  });

  it("says what it reads from files instead of sending", () => {
    expect(parsed("curl https://a.com --data-binary @body.bin").warnings).toEqual(["--data-binary @body.bin reads the body from a file; it is shown as the file name only."]);
    expect(parsed("curl https://a.com --json @body.json").warnings).toEqual(["--json @body.json reads the body from a file; it is shown as the file name only."]);
    expect(parsed("curl https://a.com -b cookies.txt").warnings).toEqual(["-b cookies.txt reads cookies from a file; they are not included."]);
    const upload = parsed("curl -T report.pdf https://a.com/files");
    expect(upload.method).toBe("PUT");
    expect(upload.warnings).toEqual(["-T report.pdf uploads a file; it is not included."]);
    expect(parsed("curl https://a.com -F 'note=<notes.txt'").warnings).toEqual(["Form field note reads its value from notes.txt; it is shown as the file name only."]);
    expect(parsed("curl https://a.com -F flag").warnings).toEqual(['Form field "flag" has no =; it is sent empty.']);
  });

  it("notes connection options it doesn't carry over", () => {
    const r = parsed("curl https://a.com --cert c.pem --key k.pem --cacert ca.pem --resolve a.com:443:1.2.3.4 --connect-to a.com:443:b.com:443 --unix-socket /tmp/s");
    expect(r.warnings).toEqual([
      "The client certificate (--cert) is not carried over.",
      "The client key (--key) is not carried over.",
      "The CA certificate (--cacert) is not carried over.",
      "--resolve a.com:443:1.2.3.4 is not carried over.",
      "--connect-to a.com:443:b.com:443 is not carried over.",
      "The Unix socket /tmp/s is not carried over.",
    ]);
  });

  it("reads -u without a password, --oauth2-bearer, --location-trusted and --data-ascii", () => {
    const user = parsed("curl -u ann https://a.com");
    expect(user.basicAuth).toEqual({ user: "ann", password: "" });
    expect(user.warnings).toEqual(["-u has no password; curl would ask for one. An empty password is used."]);
    const r = parsed("curl https://a.com --oauth2-bearer tok --location-trusted --data-ascii x=1");
    expect(r.headers).toContainEqual({ name: "Authorization", value: "Bearer tok" });
    expect(r.followRedirects).toBe(true);
    expect(r.body).toEqual({ kind: "raw", text: "x=1" });
  });

  it("encodes --data-urlencode in each of its forms", () => {
    const body = (arg: string) => (parsed(`curl https://a.com --data-urlencode '${arg}'`).body as { text: string }).text;
    expect(body("a b&c")).toBe("a%20b%26c");
    expect(body("=a b")).toBe("a%20b");
    expect(body("q=a b")).toBe("q=a%20b");
    expect(parsed("curl https://a.com --data-urlencode q@query.txt").warnings).toEqual(["--data-urlencode q@query.txt reads the body from a file; it is shown as the file name only."]);
  });

  it("warns about -d with -F, a GET with a body, and a header without a colon; -G appends to an existing query", () => {
    expect(parsed("curl https://a.com -d a=1 -F b=2").warnings).toEqual(["Both -d and -F are given; curl refuses that. The form is used."]);
    expect(parsed("curl -X GET https://a.com -d a=1").warnings).toEqual(["A GET request with a body: many servers and libraries ignore or reject it."]);
    expect(parsed("curl https://a.com -H 'X-Broken'").warnings).toEqual(['Header "X-Broken" has no colon and is ignored.']);
    expect(parsed("curl -G 'https://a.com/s?x=1' -d q=2").url).toBe("https://a.com/s?x=1&q=2");
  });
});

describe("a URL with spaces", () => {
  it("is read but flagged: a quote is likely in the wrong place", () => {
    const r = parseCurl("curl 'https://api.example.com -H 'x: 1");
    expect(r).toMatchObject({ ok: true, request: { url: "https://api.example.com -H x:" } });
    expect(r?.ok && r.request.warnings[0]).toMatch(/^The URL has spaces/);
    expect(parseCurl("curl https://api.example.com/a%20b")).toMatchObject({ ok: true, request: { warnings: [] } });
  });
});
