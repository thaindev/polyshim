// Turns a parsed curl request into code for common HTTP clients. Strings are
// escaped per language; JSON bodies become native literals where the library
// takes them, otherwise they are sent exactly as written. The code does what
// curl does where the libraries differ: libraries follow redirects by default,
// curl only with -L, so without -L the code turns that off.

import type { Option } from "../../../shared/ui";
import { type CurlRequest, type FormPart, type Header, sent } from "./parse";

export type Target = "fetch" | "axios" | "python" | "csharp" | "go" | "powershell" | "curl";

export const TARGETS: readonly Option<Target>[] = [
  { value: "fetch", label: "fetch" },
  { value: "axios", label: "axios" },
  { value: "python", label: "Python" },
  { value: "csharp", label: "C#" },
  { value: "go", label: "Go" },
  { value: "powershell", label: "PowerShell" },
  { value: "curl", label: "curl" },
];

export function generate(r: CurlRequest, target: Target): string {
  return { fetch, axios, python, csharp, go, powershell, curl }[target](sent(r));
}

// ---- Shared -----------------------------------------------------------------

const quote = (s: string) => JSON.stringify(s); // valid string literal in JS, Python, C# and Go

/**
 * Headers for code: curl's own Accept-Encoding is left to the library, which
 * negotiates compression and decompresses (a hard-coded value can make it
 * return compressed bytes, e.g. Go, or ask for an encoding it can't decode).
 */
function codeHeaders(r: CurlRequest, opts: { basicAuth: boolean }): Header[] {
  // Rows still being typed in the form (no name yet) are not headers.
  const headers = r.headers.filter((h) => h.name && h.name.toLowerCase() !== "accept-encoding");
  if (opts.basicAuth && r.basicAuth) {
    headers.push({ name: "Authorization", value: `Basic ${base64(`${r.basicAuth.user}:${r.basicAuth.password}`)}` });
  }
  return headers;
}

function base64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

/** The body as JSON, when it is JSON and parsing loses nothing (no integers beyond 2^53). */
function jsonBody(r: CurlRequest): unknown {
  if (r.body?.kind !== "raw") return undefined;
  const text = r.body.text.trim();
  if (!/^[[{]/.test(text) || /\d{16}/.test(text)) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * A form body (x-www-form-urlencoded) as decoded fields, to write them one per
 * line instead of one encoded string. Null when it is not a form body, or when
 * decoding and re-encoding could change it (a malformed % escape).
 */
function formBody(r: CurlRequest): [string, string][] | null {
  if (r.body?.kind !== "raw" || !r.body.text) return null;
  const type = r.headers.find((h) => h.name.toLowerCase() === "content-type")?.value ?? "";
  if (!/x-www-form-urlencoded/i.test(type) || /%(?![0-9a-f]{2})/i.test(r.body.text)) return null;
  return [...new URLSearchParams(r.body.text)];
}

const uniqueKeys = (pairs: [string, string][]) => new Set(pairs.map(([k]) => k)).size === pairs.length;

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

const indent = (text: string, by: string) => text.replace(/\n/g, `\n${by}`);

/** A body sent without a Content-Type: the command emptied curl's own with -H "Content-Type:". */
const untyped = (r: CurlRequest) => r.body?.kind === "raw" && !r.headers.some((h) => h.name.toLowerCase() === "content-type");

/** --max-time in milliseconds. */
const ms = (seconds: number) => Math.round(seconds * 1000);

/** Comment for code that turns redirects off. */
const NO_FOLLOW = "curl without -L: redirects are not followed";

/**
 * Headers a browser won't let fetch or XMLHttpRequest set (it sends its own),
 * though Node sends them: https://fetch.spec.whatwg.org/#forbidden-request-header
 */
function browserOnlyHeaders(headers: Header[]): string[] {
  const forbidden = /^(accept-charset|access-control-request-.*|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|set-cookie|te|trailer|transfer-encoding|upgrade|user-agent|via|proxy-.*|sec-.*)$/i;
  return headers.filter((h) => forbidden.test(h.name)).map((h) => h.name);
}

const dropped = (r: CurlRequest) => (r.headers.some((h) => h.name.toLowerCase() === "accept-encoding") ? ["Accept-Encoding is left to the HTTP library, which decompresses responses."] : []);

// ---- JavaScript -------------------------------------------------------------

/** new URLSearchParams(…) for a form body: an object, or pairs when a name repeats. */
function jsFormFields(pairs: [string, string][], pad: string): string {
  const lines = uniqueKeys(pairs)
    ? [`new URLSearchParams({`, ...pairs.map(([k, v]) => `${pad}  ${quote(k)}: ${quote(v)},`), `${pad}})`]
    : [`new URLSearchParams([`, ...pairs.map(([k, v]) => `${pad}  [${quote(k)}, ${quote(v)}],`), `${pad}])`];
  return lines.join("\n");
}

function jsHeaders(headers: Header[], pad: string): string {
  return `{\n${headers.map((h) => `${pad}  ${quote(h.name)}: ${quote(h.value)},`).join("\n")}\n${pad}}`;
}

/** Statements building a FormData, for fetch and axios. */
function jsForm(parts: FormPart[]): string {
  const lines = ["const form = new FormData();"];
  for (const p of parts) {
    if (p.file) {
      lines.push(
        `// Browser: a File from an <input type="file">. Node: await fs.openAsBlob(${quote(p.value)}).`,
        `form.append(${quote(p.name)}, new Blob([/* contents of ${p.value} */]${p.type ? `, { type: ${quote(p.type)} }` : ""}), ${quote(fileName(p.value))});`,
      );
    } else lines.push(`form.append(${quote(p.name)}, ${quote(p.value)});`);
  }
  return `${lines.join("\n")}\n\n`;
}

function jsComments(r: CurlRequest, insecureNote: string | null, headers: Header[]): string {
  const blocked = browserOnlyHeaders(headers);
  const list = blocked.length > 3 ? `${blocked.slice(0, 3).join(", ")} and ${blocked.length - 3} more` : blocked.join(", ");
  const notes = [
    ...(r.insecure && insecureNote ? [insecureNote] : []),
    ...dropped(r),
    ...(blocked.length ? [`In a browser, ${list} can't be set (the browser sends its own); in Node they are sent.`] : []),
  ];
  return notes.map((n) => `// ${n}\n`).join("");
}

function fetch(r: CurlRequest): string {
  const json = jsonBody(r);
  const headers = codeHeaders(r, { basicAuth: true }).filter((h) => !(r.body?.kind === "multipart" && h.name.toLowerCase() === "content-type"));
  const props: string[] = [];
  if (r.method !== "GET") props.push(`method: ${quote(r.method)},`);
  if (headers.length) props.push(`headers: ${jsHeaders(headers, "  ")},`);
  const form = formBody(r);
  if (r.body?.kind === "multipart") props.push("body: form,");
  // A string body would get text/plain; a Blob without a type gets no Content-Type, like the command.
  else if (untyped(r)) props.push(`body: new Blob([${quote((r.body as { text: string }).text)}]), // no Content-Type, as in the command`);
  else if (json !== undefined) props.push(`body: JSON.stringify(${indent(JSON.stringify(json, null, 2), "  ")}),`);
  else if (form) props.push(`body: ${jsFormFields(form, "  ")},`);
  else if (r.body) props.push(`body: ${quote(r.body.text)},`);
  if (!r.followRedirects) props.push(`redirect: "manual", // ${NO_FOLLOW}`);
  if (r.timeout) props.push(`signal: AbortSignal.timeout(${ms(r.timeout)}), // --max-time ${r.timeout}`);
  return (
    jsComments(r, "-k (skip TLS checks) has no fetch option; for local testing in Node: NODE_TLS_REJECT_UNAUTHORIZED=0.", headers) +
    (r.body?.kind === "multipart" ? jsForm(r.body.parts) : "") +
    `const response = await fetch(${quote(r.url)}${props.length ? `, {\n${props.map((p) => `  ${p}`).join("\n")}\n}` : ""});\n` +
    "console.log(response.status, await response.text());\n"
  );
}

function axios(r: CurlRequest): string {
  const json = jsonBody(r);
  const headers = codeHeaders(r, { basicAuth: false }).filter((h) => !(r.body?.kind === "multipart" && h.name.toLowerCase() === "content-type"));
  const props = [`method: ${quote(r.method.toLowerCase())},`, `url: ${quote(r.url)},`];
  const headerLines = headers.map((h) => `    ${quote(h.name)}: ${quote(h.value)},`);
  // false stops axios adding its own Content-Type, as the command does.
  if (untyped(r)) headerLines.push('    "Content-Type": false, // none, as in the command');
  if (headerLines.length) props.push(`headers: {\n${headerLines.join("\n")}\n  },`);
  if (r.basicAuth) props.push(`auth: { username: ${quote(r.basicAuth.user)}, password: ${quote(r.basicAuth.password)} },`);
  const form = formBody(r);
  if (r.body?.kind === "multipart") props.push("data: form,");
  else if (json !== undefined) props.push(`data: ${indent(JSON.stringify(json, null, 2), "  ")},`);
  else if (form) props.push(`data: ${jsFormFields(form, "  ")},`);
  else if (r.body) props.push(`data: ${quote(r.body.text)},`);
  if (r.insecure) props.push("httpsAgent: new https.Agent({ rejectUnauthorized: false }), // -k: skips TLS checks (Node only)");
  if (!r.followRedirects) props.push(`maxRedirects: 0, // ${NO_FOLLOW} (Node only)`);
  if (r.timeout) props.push(`timeout: ${ms(r.timeout)}, // --max-time ${r.timeout}`);
  // Like curl, any status is a response (axios otherwise throws on 3xx, 4xx, 5xx).
  props.push("validateStatus: () => true,");
  return (
    'import axios from "axios";\n' +
    (r.insecure ? 'import https from "node:https";\n' : "") +
    "\n" +
    jsComments(r, null, headers) +
    (r.body?.kind === "multipart" ? jsForm(r.body.parts) : "") +
    `const response = await axios({\n${props.map((p) => `  ${p}`).join("\n")}\n});\n` +
    "console.log(response.status, response.data);\n"
  );
}

// ---- Python -----------------------------------------------------------------

/** A JSON value as a Python literal (None / True / False). */
function pyLiteral(value: unknown, pad: string): string {
  if (value === null) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "string") return quote(value);
  if (typeof value === "number") return String(value);
  const inner = pad + "    ";
  if (Array.isArray(value)) {
    return value.length ? `[\n${value.map((v) => `${inner}${pyLiteral(v, inner)},`).join("\n")}\n${pad}]` : "[]";
  }
  const entries = Object.entries(value as Record<string, unknown>);
  return entries.length ? `{\n${entries.map(([k, v]) => `${inner}${quote(k)}: ${pyLiteral(v, inner)},`).join("\n")}\n${pad}}` : "{}";
}

function python(r: CurlRequest): string {
  const json = jsonBody(r);
  const multipart = r.body?.kind === "multipart" ? r.body.parts : null;
  // requests encodes auth= as Latin-1; curl uses UTF-8. Non-ASCII credentials go in the header instead.
  const asciiAuth = !!r.basicAuth && /^[\x20-\x7e]*$/.test(`${r.basicAuth.user}:${r.basicAuth.password}`);
  const headers = codeHeaders(r, { basicAuth: !asciiAuth }).filter((h) => {
    const name = h.name.toLowerCase();
    // requests writes these itself for json= and files=.
    return !(name === "content-type" && (multipart || (json !== undefined && /json/i.test(h.value))));
  });
  const simple = ["get", "post", "put", "patch", "delete", "head", "options"].includes(r.method.toLowerCase());
  const args: string[] = simple ? [`${quote(r.url)},`] : [`${quote(r.method)},`, `${quote(r.url)},`];
  const arg = (code: string) => args.push(`${code},`);
  if (headers.length) arg(`headers=${pyLiteral(Object.fromEntries(headers.map((h) => [h.name, h.value])), "    ")}`);
  if (multipart) {
    const files = multipart.filter((p) => p.file || p.type);
    const fields = multipart.filter((p) => !p.file && !p.type);
    if (fields.length) arg(`data=${pyLiteral(Object.fromEntries(fields.map((p) => [p.name, p.value])), "    ")}`);
    if (files.length) {
      const entry = (p: FormPart) =>
        p.file
          ? `(${quote(fileName(p.value))}, open(${quote(p.value)}, "rb")${p.type ? `, ${quote(p.type)}` : ""})`
          : `(None, ${quote(p.value)}, ${quote(p.type!)})`;
      arg(`files={\n${files.map((p) => `        ${quote(p.name)}: ${entry(p)},`).join("\n")}\n    }`);
    }
  } else if (json !== undefined && !untyped(r)) arg(`json=${pyLiteral(json, "    ")}`);
  else if (formBody(r)) {
    // requests form-encodes a dict (or a list of pairs when a name repeats).
    const form = formBody(r)!;
    arg(
      uniqueKeys(form)
        ? `data=${pyLiteral(Object.fromEntries(form), "    ")}`
        : `data=[\n${form.map(([k, v]) => `        (${quote(k)}, ${quote(v)}),`).join("\n")}\n    ]`,
    );
  } else if (r.body?.kind === "raw") arg(`data=${quote(r.body.text)}`);
  if (r.basicAuth && asciiAuth) arg(`auth=(${quote(r.basicAuth.user)}, ${quote(r.basicAuth.password)})`);
  if (r.insecure) args.push("verify=False,  # -k: skips TLS checks");
  // requests follows redirects, except for requests.head.
  const followsByDefault = !(simple && r.method.toLowerCase() === "head");
  if (r.followRedirects !== followsByDefault) args.push(r.followRedirects ? "allow_redirects=True,  # -L" : `allow_redirects=False,  # ${NO_FOLLOW}`);
  if (r.timeout) args.push(`timeout=${r.timeout},  # --max-time`);
  const call = `requests.${simple ? r.method.toLowerCase() : "request"}(\n${args.map((a) => `    ${a}`).join("\n")}\n)`;
  return (
    "import requests\n\n" +
    dropped(r).map((n) => `# ${n}\n`).join("") +
    `response = ${call}\n` +
    "print(response.status_code, response.text)\n"
  );
}

// ---- C# ---------------------------------------------------------------------

function csharp(r: CurlRequest): string {
  const headers = codeHeaders(r, { basicAuth: true });
  const isContent = (h: Header) => h.name.toLowerCase().startsWith("content-");
  const lines: string[] = ["using System.Net.Http.Headers;", ""];
  for (const n of dropped(r)) lines.push(`// ${n}`);
  const handler: string[] = [];
  if (!r.followRedirects) handler.push(`AllowAutoRedirect = false, // ${NO_FOLLOW}`);
  if (r.insecure) handler.push("// -k: skips TLS checks (testing only).", "ServerCertificateCustomValidationCallback = HttpClientHandler.DangerousAcceptAnyServerCertificateValidator,");
  if (handler.length) {
    lines.push(`using var handler = new HttpClientHandler\n{\n${handler.map((h) => `    ${h}`).join("\n")}\n};`, "using var client = new HttpClient(handler);");
  } else lines.push("using var client = new HttpClient();");
  if (r.timeout) lines.push(`client.Timeout = TimeSpan.FromMilliseconds(${ms(r.timeout)}); // --max-time ${r.timeout}`);
  lines.push(`using var request = new HttpRequestMessage(new HttpMethod(${quote(r.method)}), ${quote(r.url)});`);
  for (const h of headers.filter((h) => !isContent(h))) lines.push(`request.Headers.TryAddWithoutValidation(${quote(h.name)}, ${quote(h.value)});`);

  if (r.body?.kind === "multipart") {
    lines.push("var form = new MultipartFormDataContent();");
    r.body.parts.forEach((p, i) => {
      if (p.file) {
        lines.push(`var file${i} = new StreamContent(File.OpenRead(${quote(p.value)}));`);
        if (p.type) lines.push(`file${i}.Headers.ContentType = MediaTypeHeaderValue.Parse(${quote(p.type)});`);
        lines.push(`form.Add(file${i}, ${quote(p.name)}, ${quote(fileName(p.value))});`);
      } else if (p.type) {
        lines.push(`var field${i} = new StringContent(${quote(p.value)});`, `field${i}.Headers.ContentType = MediaTypeHeaderValue.Parse(${quote(p.type)});`, `form.Add(field${i}, ${quote(p.name)});`);
      } else lines.push(`form.Add(new StringContent(${quote(p.value)}), ${quote(p.name)});`);
    });
    lines.push("request.Content = form;");
  } else if (r.body && formBody(r)) {
    const form = formBody(r)!;
    lines.push(
      uniqueKeys(form)
        ? `request.Content = new FormUrlEncodedContent(new Dictionary<string, string>\n{\n${form.map(([k, v]) => `    [${quote(k)}] = ${quote(v)},`).join("\n")}\n});`
        : `request.Content = new FormUrlEncodedContent(new[]\n{\n${form.map(([k, v]) => `    new KeyValuePair<string, string>(${quote(k)}, ${quote(v)}),`).join("\n")}\n});`,
    );
  } else if (r.body) {
    lines.push(`request.Content = new StringContent(${quote(r.body.text)});`);
    // Set as written: StringContent would otherwise send text/plain with a charset.
    const contentHeaders = headers.filter(isContent);
    if (!contentHeaders.some((h) => h.name.toLowerCase() === "content-type")) lines.push("request.Content.Headers.ContentType = null;");
    for (const h of contentHeaders) {
      lines.push(
        h.name.toLowerCase() === "content-type"
          ? `request.Content.Headers.ContentType = MediaTypeHeaderValue.Parse(${quote(h.value)});`
          : `request.Content.Headers.TryAddWithoutValidation(${quote(h.name)}, ${quote(h.value)});`,
      );
    }
  }
  lines.push(
    "",
    "using var response = await client.SendAsync(request);",
    'Console.WriteLine($"{(int)response.StatusCode} {await response.Content.ReadAsStringAsync()}");',
  );
  return `${lines.join("\n")}\n`;
}

// ---- Go ---------------------------------------------------------------------

/** A raw `…` string when possible (readable JSON), else an escaped one. */
const goString = (s: string) => (!s.includes("`") && !s.includes("\r") ? `\`${s}\`` : quote(s));

function go(r: CurlRequest): string {
  const headers = codeHeaders(r, { basicAuth: false });
  const imports = new Set(["fmt", "io", "net/http"]);
  const body: string[] = [];
  let reader = "nil";
  if (r.body?.kind === "multipart") {
    imports.add("bytes").add("mime/multipart");
    body.push("\tvar buf bytes.Buffer", "\tform := multipart.NewWriter(&buf)");
    for (const p of r.body.parts) {
      if (p.file) {
        imports.add("os");
        body.push(
          `\tf, err := os.Open(${quote(p.value)})`,
          "\tif err != nil {\n\t\tpanic(err)\n\t}",
          `\tpart, _ := form.CreateFormFile(${quote(p.name)}, ${quote(fileName(p.value))})${p.type ? ` // sent as application/octet-stream; use CreatePart for ${p.type}` : ""}`,
          "\tio.Copy(part, f)",
          "\tf.Close()",
        );
      } else body.push(`\tform.WriteField(${quote(p.name)}, ${quote(p.value)})`);
    }
    body.push("\tform.Close()");
    reader = "&buf";
  } else if (r.body && formBody(r)) {
    imports.add("strings").add("net/url");
    body.push("\t// Encode writes the fields sorted by name (the server reads the same fields).", "\tform := url.Values{}", ...formBody(r)!.map(([k, v]) => `\tform.Add(${quote(k)}, ${quote(v)})`));
    reader = "strings.NewReader(form.Encode())";
  } else if (r.body) {
    imports.add("strings");
    reader = `strings.NewReader(${goString(r.body.text)})`;
  }
  body.push(`\treq, err := http.NewRequest(${quote(r.method)}, ${quote(r.url)}, ${reader})`, "\tif err != nil {\n\t\tpanic(err)\n\t}");
  for (const h of headers) body.push(`\treq.Header.Add(${quote(h.name)}, ${quote(h.value)})`);
  if (r.body?.kind === "multipart") body.push('\treq.Header.Set("Content-Type", form.FormDataContentType())');
  if (r.basicAuth) body.push(`\treq.SetBasicAuth(${quote(r.basicAuth.user)}, ${quote(r.basicAuth.password)})`);

  const client: string[] = [];
  if (!r.followRedirects) client.push(`CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, // ${NO_FOLLOW}`);
  if (r.timeout) {
    imports.add("time");
    client.push(`Timeout: ${Number.isInteger(r.timeout) ? `${r.timeout} * time.Second` : `${ms(r.timeout)} * time.Millisecond`}, // --max-time`);
  }
  if (r.insecure) {
    imports.add("crypto/tls");
    client.push("Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}}, // -k: skips TLS checks");
  }
  body.push(
    "",
    client.length ? `\tclient := &http.Client{\n${client.map((c) => `\t\t${c}`).join("\n")}\n\t}` : "\tclient := http.DefaultClient",
    "\tresp, err := client.Do(req)",
    "\tif err != nil {\n\t\tpanic(err)\n\t}",
    "\tdefer resp.Body.Close()",
    "\tdata, _ := io.ReadAll(resp.Body)",
    "\tfmt.Println(resp.StatusCode, string(data))",
  );
  const sorted = [...imports].sort();
  return (
    "package main\n\nimport (\n" +
    sorted.map((i) => `\t${quote(i)}`).join("\n") +
    "\n)\n\n" +
    dropped(r).map((n) => `// ${n}\n`).join("") +
    `func main() {\n${body.join("\n")}\n}\n`
  );
}

// ---- PowerShell ---------------------------------------------------------------

/** A single-quoted PowerShell string: no escapes but doubled quotes (curly ones count as quotes too). */
const psQuote = (s: string) => `'${s.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;

/**
 * Invoke-WebRequest (PowerShell 7+) with its parameters splatted from a table,
 * one a line. Tables are [ordered]: a plain one would reorder headers and fields.
 */
function powershell(r: CurlRequest): string {
  const params: string[] = [`Uri = ${psQuote(r.url)}`, `Method = ${psQuote(r.method)}`];
  const multipart = r.body?.kind === "multipart" ? r.body.parts : null;
  const all = codeHeaders(r, { basicAuth: true });
  const type = all.find((h) => h.name.toLowerCase() === "content-type");
  const headers = all.filter((h) => h !== type);
  if (headers.length) {
    params.push(`Headers = [ordered]@{\n${headers.map((h) => `        ${psQuote(h.name)} = ${psQuote(h.value)}`).join("\n")}\n    }`);
    // Sent as written, as curl does (PowerShell otherwise checks values like User-Agent's).
    params.push("SkipHeaderValidation = $true");
  }
  const notes = dropped(r).map((n) => `# ${n}`);
  if (multipart) {
    const typed = multipart.some((p) => p.type);
    params.push(`Form = @{\n${multipart.map((p) => `        ${psQuote(p.name)} = ${p.file ? `Get-Item -Path ${psQuote(p.value)}` : psQuote(p.value)}`).join("\n")}\n    }`);
    if (typed) notes.push("# -Form sends each part with PowerShell's own type (;type= isn't carried over).");
  } else if (r.body?.kind === "raw") {
    if (type) params.push(`ContentType = ${psQuote(type.value)}`);
    else notes.push("# PowerShell sends Content-Type: application/x-www-form-urlencoded here; the command sends none.");
    const form = formBody(r);
    // A table is sent form-encoded, field by field.
    if (form && uniqueKeys(form)) params.push(`Body = [ordered]@{\n${form.map(([k, v]) => `        ${psQuote(k)} = ${psQuote(v)}`).join("\n")}\n    }`);
    else params.push(`Body = ${psQuote(r.body.text)}`);
  }
  if (!r.followRedirects) params.push(`MaximumRedirection = 0 # ${NO_FOLLOW}`);
  if (r.timeout) params.push(`TimeoutSec = ${Math.ceil(r.timeout)} # --max-time${Number.isInteger(r.timeout) ? "" : ` ${r.timeout}, in whole seconds`}`);
  if (r.insecure) params.push("SkipCertificateCheck = $true # -k: skips TLS checks");
  // Like curl, any status is a response (PowerShell otherwise throws on 4xx and 5xx).
  params.push("SkipHttpErrorCheck = $true");
  return (
    "# PowerShell 7+ (pwsh)\n" +
    notes.map((n) => `${n}\n`).join("") +
    `$params = @{\n${params.map((p) => `    ${p}`).join("\n")}\n}\n` +
    "$response = Invoke-WebRequest @params\n" +
    'Write-Output "$([int]$response.StatusCode) $($response.Content)"\n'
  );
}

// ---- curl (tidied) ----------------------------------------------------------

const shellQuote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/** The same request as a tidy curl command: one option per line, only what is needed. */
function curl(r: CurlRequest): string {
  const lines = [`curl${methodOption(r)} ${shellQuote(r.url)}`];
  for (const h of r.headers) {
    if (h.implied && h.name !== "Accept-Encoding") continue; // curl adds it again
    if (h.implied) lines.push("--compressed");
    else lines.push(`-H ${shellQuote(h.value ? `${h.name}: ${h.value}` : `${h.name};`)}`);
  }
  // -d without a Content-Type: the command emptied curl's own ("Content-Type:"), so it does again.
  if (r.body?.kind === "raw" && !r.headers.some((h) => h.name.toLowerCase() === "content-type")) lines.push("-H 'Content-Type:'");
  if (r.basicAuth) lines.push(`-u ${shellQuote(`${r.basicAuth.user}:${r.basicAuth.password}`)}`);
  if (r.body?.kind === "raw") lines.push(`${r.headers.some((h) => h.implied && h.value === "application/json") ? "--json" : "--data-raw"} ${shellQuote(r.body.text)}`);
  if (r.body?.kind === "multipart") {
    for (const p of r.body.parts) {
      const type = p.type ? `;type=${p.type}` : "";
      if (p.file) lines.push(`-F ${shellQuote(`${p.name}=@${p.value}${type}`)}`);
      else if (/^[@<]/.test(p.value) || type) lines.push(`${type ? "-F" : "--form-string"} ${shellQuote(`${p.name}=${p.value}${type}`)}`);
      else lines.push(`-F ${shellQuote(`${p.name}=${p.value}`)}`);
    }
  }
  if (r.insecure) lines.push("-k");
  if (r.followRedirects) lines.push("-L");
  if (r.timeout) lines.push(`--max-time ${r.timeout}`);
  return `${lines.join(" \\\n  ")}\n`;
}

/** -I for HEAD (-X HEAD makes curl wait for a body); -X only when curl would pick another method by itself. */
function methodOption(r: CurlRequest): string {
  if (r.method === "HEAD") return " -I";
  return r.method === (r.body ? "POST" : "GET") ? "" : ` -X ${r.method}`;
}
