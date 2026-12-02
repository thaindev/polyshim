// Code that reads secrets (tokens, cookies, API keys) from environment
// variables instead of holding them, so it can be shared or committed.
// Secret values are swapped for markers before the code is written; the
// markers are then turned into each language's way of reading a variable.

import { type Target, generate } from "./codegen";
import type { CurlRequest, Header } from "./parse";

/** Header names that hold a secret besides Authorization and Cookie. */
const SECRET_NAME = /api[-_]?key|token|secret|password|passwd|session|signature|credential/i;

const START = "";
const END = "";
const marker = (name: string) => `${START}${name}${END}`;
const MARKER = new RegExp(`${START}(\\w+)${END}`, "g");

/** X-Api-Key → X_API_KEY */
const envName = (header: string) => header.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "SECRET";

/** The request with secrets replaced by markers, and the variables they need. */
export function hideSecrets(r: CurlRequest): { request: CurlRequest; vars: string[] } {
  const vars: string[] = [];
  const use = (name: string) => {
    let unique = name;
    for (let n = 2; vars.includes(unique); n++) unique = `${name}_${n}`;
    vars.push(unique);
    return marker(unique);
  };
  const headers = r.headers.map((h): Header => {
    if (h.implied || !h.value) return h;
    const name = h.name.toLowerCase();
    if (name === "authorization") {
      const scheme = /^(\S+)\s+\S/.exec(h.value)?.[1];
      if (!scheme) return { ...h, value: use("AUTHORIZATION") };
      const lower = scheme.toLowerCase();
      return { ...h, value: `${scheme} ${use(lower === "bearer" ? "TOKEN" : lower === "basic" ? "BASIC_AUTH" : `${envName(scheme)}_TOKEN`)}` };
    }
    if (name === "cookie") return { ...h, value: use("COOKIE") };
    if (SECRET_NAME.test(name)) return { ...h, value: use(envName(h.name)) };
    return h;
  });
  // -u becomes the header it sends: the base64 of user:password can't be worked out from a variable here.
  if (r.basicAuth) headers.push({ name: "Authorization", value: `Basic ${use("BASIC_AUTH")}` });
  return { request: { ...r, headers, basicAuth: null }, vars };
}

/** Code for the request with its secrets read from environment variables. */
export function generateHidden(r: CurlRequest, target: Target): string {
  const { request, vars } = hideSecrets(r);
  const code = generate(request, target);
  if (vars.length === 0) return code;
  const basic = vars.some((v) => v.startsWith("BASIC_AUTH")) ? " (BASIC_AUTH: base64 of user:password)" : "";
  const note = `Secrets come from environment variables: ${vars.join(", ")}${basic}.`;
  if (target === "curl") return `# ${note}\n${shellEnv(code)}`;
  // PowerShell's first line says which PowerShell; the note goes under it.
  if (target === "powershell") return code.replace(/^(.*\n)/, `$1# ${note}\n`).replace(/'((?:[^']|'')*)'/g, (literal, body: string) => joinEnv(literal, body, "'", (n) => `$env:${n}`));
  return `${target === "python" ? "#" : "//"} ${note}\n${withImports(literalEnv(code, target), target)}`;
}

const ENV: Record<Exclude<Target, "curl" | "powershell">, (name: string) => string> = {
  fetch: (n) => `process.env.${n}`,
  axios: (n) => `process.env.${n}`,
  python: (n) => `os.environ["${n}"]`,
  csharp: (n) => `Environment.GetEnvironmentVariable("${n}")`,
  go: (n) => `os.Getenv("${n}")`,
};

/** "Bearer <TOKEN>" in a double-quoted literal → "Bearer " + process.env.TOKEN (or the language's form). */
function literalEnv(code: string, target: Exclude<Target, "curl" | "powershell">): string {
  return code.replace(/"((?:[^"\\\n]|\\.)*)"/g, (literal, body: string) => joinEnv(literal, body, '"', ENV[target]));
}

/** A string literal holding markers as text + variable + text, joined with +. */
function joinEnv(literal: string, body: string, quote: string, env: (name: string) => string): string {
  if (!body.includes(START)) return literal;
  const parts = body.split(MARKER); // text, name, text, name, …, text
  return parts.flatMap((part, i) => (i % 2 ? [env(part)] : part ? [`${quote}${part}${quote}`] : [])).join(" + ");
}

/** 'Authorization: Bearer <TOKEN>' → 'Authorization: Bearer '"$TOKEN" */
function shellEnv(code: string): string {
  return code
    .replace(MARKER, (_, name: string) => `'"$${name}"'`)
    .replace(/''("\$\w+")/g, "$1")
    .replace(/("\$\w+")''/g, "$1");
}

/** Python needs `import os`; Go needs "os" in its import block. */
function withImports(code: string, target: Target): string {
  if (target === "python") return code.replace(/^import requests$/m, "import os\nimport requests");
  if (target === "go" && !code.includes('\t"os"\n')) {
    return code.replace(/import \(\n([\s\S]*?)\n\)/, (_, list: string) => `import (\n${[...list.split("\n"), '\t"os"'].sort().join("\n")}\n)`);
  }
  return code;
}
