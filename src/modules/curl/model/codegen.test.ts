import { describe, expect, it } from "vitest";
import { generate } from "./codegen";
import { type CurlRequest, parseCurl } from "./parse";

const req = (text: string): CurlRequest => {
  const r = parseCurl(text);
  if (!r?.ok) throw new Error(r ? r.error : "empty");
  return r.request;
};

const JSON_POST = `curl -X POST 'https://api.example.com/users?page=2' -H 'Authorization: Bearer abc' -H 'Content-Type: application/json' -d '{"name":"Ann","admin":false,"tags":[],"boss":null}'`;

describe("generate", () => {
  it("writes fetch with a JSON body as an object", () => {
    expect(generate(req(JSON_POST), "fetch")).toBe(`const response = await fetch("https://api.example.com/users?page=2", {
  method: "POST",
  headers: {
    "Authorization": "Bearer abc",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    "name": "Ann",
    "admin": false,
    "tags": [],
    "boss": null
  }),
  redirect: "manual", // curl without -L: redirects are not followed
});
console.log(response.status, await response.text());
`);
  });

  it("writes Python requests with json= and Python literals", () => {
    expect(generate(req(JSON_POST), "python")).toBe(`import requests

response = requests.post(
    "https://api.example.com/users?page=2",
    headers={
        "Authorization": "Bearer abc",
    },
    json={
        "name": "Ann",
        "admin": False,
        "tags": [],
        "boss": None,
    },
    allow_redirects=False,  # curl without -L: redirects are not followed
)
print(response.status_code, response.text)
`);
  });

  it("writes a tidy curl command that parses back to the same request", () => {
    const original = req(`curl -sS -X POST https://a.com/x -H 'X-A: it'"'"'s' -u u:p -k -L -d 'a=1'`);
    const tidy = generate(original, "curl");
    expect(tidy).toBe(`curl https://a.com/x \\
  -H 'X-A: it'\\''s' \\
  -u u:p \\
  --data-raw a=1 \\
  -k \\
  -L
`);
    expect(req(tidy)).toEqual(original);
    expect(generate(req("curl -I https://a.com"), "curl")).toBe("curl -I https://a.com\n");
  });

  it("keeps a body that JSON.parse would change as the exact text", () => {
    const big = req(`curl https://a.com --json '{"id":12345678901234567890}'`);
    expect(generate(big, "fetch")).toContain(`body: "{\\"id\\":12345678901234567890}",`);
    expect(generate(big, "python")).toContain(`data="{\\"id\\":12345678901234567890}",`);
  });

  it("sends basic auth the way each library does", () => {
    const r = req("curl -u user:pässword https://a.com");
    expect(generate(r, "fetch")).toContain(`"Authorization": "Basic ${btoa("user:pÃ¤ssword")}",`);
    expect(generate(r, "axios")).toContain(`auth: { username: "user", password: "pässword" },`);
    // requests would encode a non-ASCII auth= as Latin-1, unlike curl: the UTF-8 header is written instead.
    expect(generate(r, "python")).toContain(`"Authorization": "Basic ${btoa("user:p\u00c3\u00a4ssword")}",`);
    expect(generate(req("curl -u user:pass https://a.com"), "python")).toContain(`auth=("user", "pass"),`);
    expect(generate(r, "go")).toContain(`req.SetBasicAuth("user", "pässword")`);
    expect(generate(r, "csharp")).toContain(`request.Headers.TryAddWithoutValidation("Authorization", "Basic `);
  });

  it("carries -k over, or says where a library cannot", () => {
    const r = req("curl -k https://self-signed.local");
    expect(generate(r, "python")).toContain("verify=False,  # -k: skips TLS checks");
    expect(generate(r, "go")).toContain("InsecureSkipVerify: true");
    expect(generate(r, "csharp")).toContain("DangerousAcceptAnyServerCertificateValidator");
    expect(generate(r, "axios")).toContain('import https from "node:https";');
    expect(generate(r, "fetch")).toMatch(/^\/\/ -k \(skip TLS checks\) has no fetch option/);
  });

  it("builds multipart forms with files", () => {
    const r = req("curl https://a.com/upload -F name=Ann -F 'avatar=@/tmp/me.png;type=image/png'");
    expect(generate(r, "fetch")).toContain(`form.append("name", "Ann");`);
    expect(generate(r, "fetch")).toContain(`new Blob([/* contents of /tmp/me.png */], { type: "image/png" }), "me.png");`);
    expect(generate(r, "python")).toContain(`data={\n        "name": "Ann",\n    },`);
    expect(generate(r, "python")).toContain(`"avatar": ("me.png", open("/tmp/me.png", "rb"), "image/png"),`);
    expect(generate(r, "csharp")).toContain(`form.Add(file1, "avatar", "me.png");`);
    expect(generate(r, "go")).toContain(`form.CreateFormFile("avatar", "me.png")`);
    expect(generate(r, "curl")).toContain(`-F 'avatar=@/tmp/me.png;type=image/png'`);
  });

  it("leaves Accept-Encoding to the library and says so", () => {
    const r = req("curl https://a.com -H 'accept-encoding: gzip, br' -H 'x-a: 1'");
    for (const t of ["fetch", "python", "go", "csharp"] as const) {
      expect(generate(r, t)).not.toMatch(/"accept-encoding"/i);
      expect(generate(r, t)).toContain("Accept-Encoding is left to the HTTP library");
    }
    expect(generate(r, "curl")).toContain("-H 'accept-encoding: gzip, br'");
  });

  it("writes a form body as readable fields, not one encoded string", () => {
    const r = req("curl https://id.example.com/token -d 'grant_type=password&password=SP%400123&scope=openid%20email'");
    expect(generate(r, "fetch")).toContain(`  body: new URLSearchParams({
    "grant_type": "password",
    "password": "SP@0123",
    "scope": "openid email",
  }),`);
    expect(generate(r, "python")).toContain(`    data={
        "grant_type": "password",
        "password": "SP@0123",
        "scope": "openid email",
    },`);
    expect(generate(r, "csharp")).toContain(`request.Content = new FormUrlEncodedContent(new Dictionary<string, string>
{
    ["grant_type"] = "password",`);
    expect(generate(r, "go")).toContain(`\tform := url.Values{}\n\tform.Add("grant_type", "password")`);
    expect(generate(r, "go")).toContain(`strings.NewReader(form.Encode())`);
  });

  it("keeps repeated names, and leaves a malformed form body as written", () => {
    const repeated = req("curl https://a.com -d 'tag=a&tag=b'");
    expect(generate(repeated, "fetch")).toContain(`new URLSearchParams([\n    ["tag", "a"],\n    ["tag", "b"],\n  ])`);
    expect(generate(repeated, "python")).toContain(`data=[\n        ("tag", "a"),\n        ("tag", "b"),\n    ],`);
    expect(generate(repeated, "csharp")).toContain(`new KeyValuePair<string, string>("tag", "b"),`);
    expect(generate(req("curl https://a.com -d 'q=100%zz'"), "fetch")).toContain(`body: "q=100%zz",`);
  });

  it("uses the generic call for unusual methods", () => {
    const r = req("curl -X PURGE https://a.com/cache");
    expect(generate(r, "python")).toContain(`requests.request(\n    "PURGE",\n    "https://a.com/cache",\n    allow_redirects=False,`);
    expect(generate(r, "go")).toContain(`http.NewRequest("PURGE", "https://a.com/cache", nil)`);
  });

  it("doesn't follow redirects without -L, as curl doesn't", () => {
    const r = req("curl https://a.com");
    expect(generate(r, "fetch")).toContain('redirect: "manual"');
    expect(generate(r, "axios")).toContain("maxRedirects: 0,");
    expect(generate(r, "python")).toContain("allow_redirects=False,");
    expect(generate(r, "csharp")).toContain("AllowAutoRedirect = false,");
    expect(generate(r, "go")).toContain("return http.ErrUseLastResponse");
    const follow = req("curl -L https://a.com");
    for (const t of ["fetch", "axios", "python", "csharp", "go"] as const) expect(generate(follow, t)).not.toMatch(/redirect/i);
    // requests.head is the one call that doesn't follow by default.
    expect(generate(req("curl -I https://a.com"), "python")).not.toContain("allow_redirects");
    expect(generate(req("curl -I -L https://a.com"), "python")).toContain("allow_redirects=True,");
  });

  it("carries --max-time over as each library's timeout", () => {
    const r = req("curl -L -m 2.5 https://a.com");
    expect(r.timeout).toBe(2.5);
    expect(generate(r, "fetch")).toContain("signal: AbortSignal.timeout(2500),");
    expect(generate(r, "axios")).toContain("timeout: 2500,");
    expect(generate(r, "python")).toContain("timeout=2.5,");
    expect(generate(r, "csharp")).toContain("client.Timeout = TimeSpan.FromMilliseconds(2500);");
    expect(generate(r, "go")).toContain("Timeout: 2500 * time.Millisecond,");
    expect(generate(req("curl -L --max-time 30 https://a.com"), "go")).toContain("Timeout: 30 * time.Second,");
    expect(req(generate(r, "curl")).timeout).toBe(2.5);
    expect(req("curl --max-time soon https://a.com").warnings).toEqual(["--max-time soon is not a number of seconds; it is ignored."]);
  });

  it("says which headers a browser won't send from fetch or axios", () => {
    const r = req("curl -L https://a.com -H 'Cookie: s=1' -H 'User-Agent: x' -H 'X-A: 1'");
    expect(generate(r, "fetch")).toContain("// In a browser, Cookie, User-Agent can't be set (the browser sends its own); in Node they are sent.");
    expect(generate(r, "axios")).toContain("// In a browser, Cookie, User-Agent can't be set");
    expect(generate(req("curl -L https://a.com -H 'X-A: 1'"), "fetch")).not.toContain("In a browser");
  });

  it("sends a text body as written in every language", () => {
    const r = req("curl -L https://a.com/x -H 'Content-Type: application/xml' -H 'Content-Language: en' -d '<a>`hi`</a>'");
    expect(generate(r, "fetch")).toContain('body: "<a>`hi`</a>",');
    expect(generate(r, "axios")).toContain('data: "<a>`hi`</a>",');
    expect(generate(r, "python")).toContain('data="<a>`hi`</a>",');
    const cs = generate(r, "csharp");
    expect(cs).toContain('request.Content = new StringContent("<a>`hi`</a>");');
    expect(cs).toContain('request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse("application/xml");');
    expect(cs).toContain('request.Content.Headers.TryAddWithoutValidation("Content-Language", "en");');
    // A backquote can't go in a Go raw string: an escaped one instead.
    expect(generate(r, "go")).toContain('strings.NewReader("<a>`hi`</a>")');
    expect(generate(req("curl -L https://a.com -H 'Content-Type: text/plain' -d 'plain text'"), "go")).toContain("strings.NewReader(`plain text`)");
    // -H "Content-Type:" empties curl's own: no Content-Type is sent, and the code sends none.
    const none = req("curl -L https://a.com -H 'Content-Type:' -d 'x'");
    expect(none.headers).toEqual([]);
    expect(generate(none, "csharp")).toContain("request.Content.Headers.ContentType = null;");
    expect(generate(none, "curl")).toContain("-H 'Content-Type:'");
    expect(req(generate(none, "curl"))).toEqual(none);
    expect(generate(none, "fetch")).toContain('body: new Blob(["x"]), // no Content-Type, as in the command');
    expect(generate(none, "axios")).toContain('headers: {\n    "Content-Type": false, // none, as in the command\n  },');
    expect(generate(req("curl -L https://a.com -H 'Content-Type:' -d '{\"a\":1}'"), "python")).toContain(`data="{\\"a\\":1}",`);
  });

  it("keeps text that only looks like JSON", () => {
    const r = req("curl -L https://a.com -H 'Content-Type: application/json' -d '{not json'");
    expect(generate(r, "fetch")).toContain('body: "{not json",');
    expect(generate(r, "python")).toContain('data="{not json",');
  });

  it("writes every JSON value as a Python literal", () => {
    const code = generate(req(`curl -L https://a.com --json '{"t":true,"n":1.5,"list":[1,[2]],"empty":{},"o":{"k":null}}'`), "python");
    expect(code).toContain(`json={
        "t": True,
        "n": 1.5,
        "list": [
            1,
            [
                2,
            ],
        ],
        "empty": {},
        "o": {
            "k": None,
        },
    },`);
  });

  it("builds multipart bodies in axios, Python, C# and Go, typed parts included", () => {
    const r = req("curl -L https://a.com/up -F name=Ann -F 'meta={};type=application/json' -F 'doc=@/tmp/a b.pdf;type=application/pdf'");
    const axios = generate(r, "axios");
    expect(axios).toContain('form.append("doc", new Blob([/* contents of /tmp/a b.pdf */], { type: "application/pdf" }), "a b.pdf");');
    expect(axios).toContain("data: form,");
    const py = generate(r, "python");
    expect(py).toContain('"meta": (None, "{}", "application/json"),');
    expect(py).toContain('"doc": ("a b.pdf", open("/tmp/a b.pdf", "rb"), "application/pdf"),');
    expect(py).toContain('data={\n        "name": "Ann",\n    },');
    const cs = generate(r, "csharp");
    expect(cs).toContain('field1.Headers.ContentType = MediaTypeHeaderValue.Parse("application/json");');
    expect(cs).toContain('file2.Headers.ContentType = MediaTypeHeaderValue.Parse("application/pdf");');
    expect(generate(r, "go")).toContain('part, _ := form.CreateFormFile("doc", "a b.pdf") // sent as application/octet-stream; use CreatePart for application/pdf');
  });

  it("writes curl's own options back: --compressed, --json, --form-string", () => {
    const code = generate(req("curl --compressed https://a.com --json '{}' "), "curl");
    expect(code).toContain("--compressed");
    expect(code).toContain("--json '{}'");
    expect(generate(req("curl https://a.com --form-string 'at=@not-a-file'"), "curl")).toContain("--form-string at=@not-a-file");
  });

  it("writes PowerShell 7 with its parameters splatted, in order, curl's way", () => {
    expect(generate(req(`curl https://a.com/x -H 'Authorization: Bearer t' -H 'Content-Type: application/json' -d '{"note":"it'"'"'s"}' -m 2.5`), "powershell")).toBe(`# PowerShell 7+ (pwsh)
$params = @{
    Uri = 'https://a.com/x'
    Method = 'POST'
    Headers = [ordered]@{
        'Authorization' = 'Bearer t'
    }
    SkipHeaderValidation = $true
    ContentType = 'application/json'
    Body = '{"note":"it''s"}'
    MaximumRedirection = 0 # curl without -L: redirects are not followed
    TimeoutSec = 3 # --max-time 2.5, in whole seconds
    SkipHttpErrorCheck = $true
}
$response = Invoke-WebRequest @params
Write-Output "$([int]$response.StatusCode) $($response.Content)"
`);
    const form = generate(req("curl -L -k https://a.com/login -d grant_type=password -d 'user=ann b'"), "powershell");
    expect(form).toContain("Body = [ordered]@{\n        'grant_type' = 'password'\n        'user' = 'ann b'\n    }");
    expect(form).toContain("SkipCertificateCheck = $true");
    expect(form).not.toContain("MaximumRedirection");
    // Repeated names can't be a table: the encoded text instead.
    expect(generate(req("curl -L https://a.com -d tag=a -d tag=b"), "powershell")).toContain("Body = 'tag=a&tag=b'");
    // Curly quotes are quotes to PowerShell too, so they are doubled.
    expect(generate(req("curl -L 'https://a.com' -H 'X-Q: it\u2019s'"), "powershell")).toContain("'X-Q' = 'it\u2019\u2019s'");
    const multipart = generate(req("curl -L https://a.com/up -F name=Ann -F 'doc=@/tmp/a.pdf;type=application/pdf'"), "powershell");
    expect(multipart).toContain("Form = @{\n        'name' = 'Ann'\n        'doc' = Get-Item -Path '/tmp/a.pdf'\n    }");
    expect(multipart).toContain("# -Form sends each part with PowerShell's own type");
    expect(multipart).not.toContain("ContentType");
  });
});
