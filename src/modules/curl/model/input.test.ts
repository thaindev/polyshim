import { describe, expect, it } from "vitest";
import { toCurl } from "./edit";
import { formatOf, parseCommand } from "./input";
import type { CurlRequest } from "./parse";

const read = (text: string): CurlRequest => {
  const r = parseCommand(text);
  if (!r?.ok) throw new Error(r ? r.error : "empty");
  return r.request;
};

// As Chrome's DevTools writes them ("Copy as fetch", "Copy as fetch (Node.js)", "Copy as PowerShell").
const CHROME_FETCH = `fetch("https://api.example.com/v1/orders?status=open", {
  "headers": {
    "accept": "application/json, text/plain, */*",
    "authorization": "Bearer abc",
    "content-type": "application/json",
    "sec-ch-ua": "\\"Chromium\\";v=\\"131\\""
  },
  "referrer": "https://app.example.com/orders",
  "referrerPolicy": "strict-origin-when-cross-origin",
  "body": "{\\"item\\":\\"book\\",\\"qty\\":2}",
  "method": "POST",
  "mode": "cors",
  "credentials": "include"
});`;

const CHROME_NODE_FETCH = `fetch("https://api.example.com/v1/me", {
  "headers": {
    "accept": "*/*",
    "cookie": "sid=abc123; theme=dark",
    "Referer": "https://app.example.com/",
    "Referrer-Policy": "strict-origin-when-cross-origin"
  },
  "body": null,
  "method": "GET"
});`;

const FIREFOX_FETCH = `await fetch("https://api.example.com/login", {
    "credentials": "include",
    "headers": {
        "User-Agent": "Mozilla/5.0 (Macintosh; rv:133.0) Gecko/20100101 Firefox/133.0",
        "Accept": "*/*",
        "Content-Type": "application/x-www-form-urlencoded"
    },
    "referrer": "https://app.example.com/",
    "body": "user=ann&pass=p%26w",
    "method": "POST",
    "mode": "cors"
});`;

const CHROME_POWERSHELL = `$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$session.UserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"
$session.Cookies.Add((New-Object System.Net.Cookie("sid", "abc123", "/", "api.example.com")))
$session.Cookies.Add((New-Object System.Net.Cookie("theme", "dark", "/", "api.example.com")))
Invoke-WebRequest -UseBasicParsing -Uri "https://api.example.com/v1/orders?status=open" \`
-Method "POST" \`
-WebSession $session \`
-Headers @{
"authority"="api.example.com"
  "method"="POST"
  "path"="/v1/orders?status=open"
  "scheme"="https"
  "accept"="application/json, text/plain, */*"
  "authorization"="Bearer abc"
  "sec-ch-ua"="\`"Chromium\`";v=\`"131\`""
} \`
-ContentType "application/json" \`
-Body "{\`"item\`":\`"book\`",\`"note\`":\`"it's \`$5\`"}"`;

const FIREFOX_POWERSHELL = `$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
Invoke-WebRequest -UseBasicParsing -Uri 'https://api.example.com/search' \`
-Method GET \`
-WebSession $session \`
-UserAgent 'Mozilla/5.0 Firefox/133.0' \`
-Headers @{
  "Accept" = "*/*"
  'X-Quote' = 'it''s'
}`;

describe("reading other formats", () => {
  it("tells curl, fetch and PowerShell apart", () => {
    expect(formatOf("curl https://a.com")).toBe("curl");
    expect(formatOf("https://a.com")).toBe("curl");
    expect(formatOf(CHROME_FETCH)).toBe("fetch");
    expect(formatOf(FIREFOX_FETCH)).toBe("fetch");
    expect(formatOf(CHROME_POWERSHELL)).toBe("powershell");
    expect(formatOf("Invoke-RestMethod https://a.com")).toBe("powershell");
    expect(parseCommand("wget https://a.com")).toMatchObject({ ok: false, error: expect.stringContaining("paste a curl command, a fetch call or an Invoke-WebRequest") });
    expect(parseCommand("  ")).toBeNull();
  });

  it("reads Chrome's Copy as fetch, warning that it has no cookies", () => {
    const r = read(CHROME_FETCH);
    expect(r).toMatchObject({ method: "POST", url: "https://api.example.com/v1/orders?status=open", followRedirects: true, body: { kind: "raw", text: '{"item":"book","qty":2}' } });
    expect(r.headers).toEqual([
      { name: "accept", value: "application/json, text/plain, */*" },
      { name: "authorization", value: "Bearer abc" },
      { name: "content-type", value: "application/json" },
      { name: "sec-ch-ua", value: '"Chromium";v="131"' },
      { name: "Referer", value: "https://app.example.com/orders" },
    ]);
    expect(r.warnings).toEqual(['Copied as browser fetch: it has no cookies (credentials: "include" sends the browser\'s own). Copy as cURL or as fetch (Node.js) to get them.']);
  });

  it("reads Copy as fetch (Node.js) with its cookies, and Firefox's awaited fetch", () => {
    const node = read(CHROME_NODE_FETCH);
    expect(node).toMatchObject({ method: "GET", body: null, warnings: [] });
    expect(node.headers.find((h) => h.name === "cookie")?.value).toBe("sid=abc123; theme=dark");
    const ff = read(FIREFOX_FETCH);
    expect(ff).toMatchObject({ method: "POST", body: { kind: "raw", text: "user=ann&pass=p%26w" } });
    expect(ff.headers.map((h) => h.name)).toEqual(["User-Agent", "Accept", "Content-Type", "Referer"]);
  });

  it("reads hand-tidied fetch calls, and says what it can't", () => {
    const r = read(`fetch('https://a.com/x', { method: 'PUT', headers: { 'X-A': '1', }, body: "it's", redirect: "manual" })`);
    expect(r).toMatchObject({ method: "PUT", url: "https://a.com/x", followRedirects: false, body: { kind: "raw", text: "it's" } });
    // fetch sends a string as text/plain: written out, since curl would say form.
    expect(r.headers).toEqual([
      { name: "X-A", value: "1" },
      { name: "Content-Type", value: "text/plain;charset=UTF-8" },
    ]);
    expect(read("fetch(`https://a.com/t`)")).toMatchObject({ method: "GET", url: "https://a.com/t", headers: [] });
    expect(parseCommand('fetch("https://a.com", { body: JSON.stringify(data) })')).toMatchObject({ ok: false, error: expect.stringContaining("plain { … } object") });
    expect(parseCommand("fetch(url)")).toMatchObject({ ok: false, error: expect.stringContaining("URL in quotes") });
  });

  it("reads Chrome's Copy as PowerShell: session user agent and cookies, escapes, no pseudo-headers", () => {
    const r = read(CHROME_POWERSHELL);
    expect(r).toMatchObject({ method: "POST", url: "https://api.example.com/v1/orders?status=open", followRedirects: true, warnings: [] });
    expect(r.body).toEqual({ kind: "raw", text: '{"item":"book","note":"it\'s $5"}' });
    expect(r.headers).toEqual([
      { name: "accept", value: "application/json, text/plain, */*" },
      { name: "authorization", value: "Bearer abc" },
      { name: "sec-ch-ua", value: '"Chromium";v="131"' },
      { name: "User-Agent", value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36" },
      { name: "Cookie", value: "sid=abc123; theme=dark" },
      { name: "Content-Type", value: "application/json" },
    ]);
  });

  it("reads Firefox's PowerShell, single quotes and -UserAgent", () => {
    const r = read(FIREFOX_POWERSHELL);
    expect(r).toMatchObject({ method: "GET", url: "https://api.example.com/search", body: null });
    expect(r.headers).toEqual([
      { name: "Accept", value: "*/*" },
      { name: "X-Quote", value: "it's" },
      { name: "User-Agent", value: "Mozilla/5.0 Firefox/133.0" },
    ]);
  });

  it("reads PowerShell bodies given as bytes or as a table, and its options", () => {
    const bytes = read(`Invoke-WebRequest -Uri "https://a.com" -Method "POST" -ContentType "application/json" -Body ([System.Text.Encoding]::UTF8.GetBytes("{\`"name\`":\`"Ánn\`"}"))`);
    expect(bytes.body).toEqual({ kind: "raw", text: '{"name":"Ánn"}' });
    const table = read(`Invoke-WebRequest -Uri https://a.com/login -Method Post -Body @{ user = 'ann'; pass = 'p&w' } -MaximumRedirection 0 -SkipCertificateCheck -TimeoutSec 30`);
    expect(table).toMatchObject({ method: "POST", body: { kind: "raw", text: "user=ann&pass=p%26w" }, followRedirects: false, insecure: true, timeout: 30 });
    expect(table.headers).toEqual([{ name: "Content-Type", value: "application/x-www-form-urlencoded" }]);
    // No -ContentType: PowerShell sends a form, as curl -d does.
    expect(read(`Invoke-WebRequest -Uri https://a.com -Method POST -Body "a=1"`).headers).toEqual([{ name: "Content-Type", value: "application/x-www-form-urlencoded", implied: true }]);
    expect(read(`iwr "https://a.com/x"`)).toMatchObject({ method: "GET", url: "https://a.com/x" });
    expect(read(`Invoke-WebRequest -Uri https://a.com -InFile a.bin -Proxy http://p:3128`).warnings).toEqual(["-InFile a.bin uploads a file; it is not included.", "-Proxy http://p:3128 is not carried over."]);
    expect(parseCommand(`Invoke-WebRequest -Method GET`)).toMatchObject({ ok: false, error: "No -Uri in the PowerShell command." });
    expect(parseCommand(`Invoke-WebRequest -Uri "https://a.com`)).toMatchObject({ ok: false, error: 'A double quote (") is never closed.' });
  });

  it("writes what it read as a curl command that reads back the same", () => {
    for (const text of [CHROME_FETCH, CHROME_NODE_FETCH, FIREFOX_FETCH, CHROME_POWERSHELL, FIREFOX_POWERSHELL]) {
      const r = read(text);
      expect(read(toCurl(r))).toEqual({ ...r, warnings: [] });
    }
  });
});

describe("fetch strings", () => {
  it("reads single- and back-quoted strings with quotes and escapes in them", () => {
    const r = read(`fetch('https://a.com', { headers: { 'X-A': 'say ""hi"" it\\'s' }, body: \`a\\nb\` , method: 'POST' })`);
    expect(r.headers[0]).toEqual({ name: "X-A", value: 'say ""hi"" it\'s' });
    expect(r.body).toEqual({ kind: "raw", text: "a\nb" });
  });
});

describe("PowerShell tables", () => {
  it("reads [ordered] tables", () => {
    const r = read(`Invoke-WebRequest -Uri 'https://a.com' -Method 'POST' -Headers [ordered]@{ 'X-A' = '1' } -Body [ordered]@{ 'a' = '1'; 'b' = '2' }`);
    expect(r.headers.slice(0, 1)).toEqual([{ name: "X-A", value: "1" }]);
    expect(r.body).toEqual({ kind: "raw", text: "a=1&b=2" });
  });
});
