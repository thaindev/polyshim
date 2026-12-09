// An endpoint as a curl command, to edit and turn into code in the cURL tool: its required
// parameters (and those with an example) filled with example values, the auth it asks for as a
// placeholder, and an example body. Nothing is sent.

import type { CurlRequest, FormPart, Header } from "../../curl/model/parse";
import { generate } from "../../curl/model/codegen";
import { exampleOf } from "./schema";
import { type Api, isObject, type Operation } from "./spec";

/** Where a relative server ("/v1", or none) is put: the cURL tool needs a whole URL. */
export const PLACEHOLDER_HOST = "https://api.example.com";

export function curlOf(api: Api, op: Operation): string {
  const value = (example: unknown, schema: Parameters<typeof exampleOf>[1], name: string) => {
    const v = example ?? exampleOf(api.root, schema, name);
    return typeof v === "string" ? v : JSON.stringify(v);
  };
  const shown = op.params.filter((p) => p.required || p.example !== undefined);
  let path = op.path;
  for (const p of op.params.filter((x) => x.in === "path")) path = path.replaceAll(`{${p.name}}`, encodeURIComponent(value(p.example, p.schema, p.name)));
  const query = shown.filter((p) => p.in === "query").map((p) => [p.name, value(p.example, p.schema, p.name)]);
  const headers: Header[] = shown.filter((p) => p.in === "header").map((p) => ({ name: p.name, value: value(p.example, p.schema, p.name) }));
  const cookies = shown.filter((p) => p.in === "cookie").map((p) => `${p.name}=${value(p.example, p.schema, p.name)}`);

  let basicAuth: CurlRequest["basicAuth"] = null;
  const auth = op.auth;
  if (auth?.kind === "bearer") headers.push({ name: "Authorization", value: "Bearer <token>" });
  if (auth?.kind === "basic") basicAuth = { user: "<user>", password: "<password>" };
  if (auth?.kind === "apiKey" && auth.in === "header") headers.push({ name: auth.name, value: "<api-key>" });
  if (auth?.kind === "apiKey" && auth.in === "query") query.push([auth.name, "API_KEY"]);
  if (auth?.kind === "apiKey" && auth.in === "cookie") cookies.push(`${auth.name}=<api-key>`);
  if (cookies.length) headers.push({ name: "Cookie", value: cookies.join("; ") });

  let body: CurlRequest["body"] = null;
  if (op.body) {
    const example = op.body.example ?? exampleOf(api.root, op.body.schema);
    if (op.body.contentType === "multipart/form-data") {
      body = { kind: "multipart", parts: formParts(api, op) };
    } else {
      headers.push({ name: "Content-Type", value: op.body.contentType });
      const text =
        op.body.contentType === "application/x-www-form-urlencoded" && isObject(example)
          ? new URLSearchParams(Object.entries(example).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])).toString()
          : typeof example === "string"
            ? example
            : JSON.stringify(example, null, 2);
      body = { kind: "raw", text };
    }
  }

  const base = /^https?:\/\//i.test(api.server) ? api.server : `${PLACEHOLDER_HOST}${api.server}`;
  const search = query.length ? `?${new URLSearchParams(query).toString()}` : "";
  return generate(
    { method: op.method, url: `${base.replace(/\/$/, "")}${path}${search}`, headers, body, basicAuth, insecure: false, followRedirects: false, timeout: null, warnings: [] },
    "curl",
  );
}

/** A multipart body's fields: a file field (format binary) as a file to upload. */
function formParts(api: Api, op: Operation): FormPart[] {
  const schema = op.body?.schema;
  const properties = schema && isObject(schema.properties) ? Object.entries(schema.properties) : [];
  return properties.map(([name, raw]) => {
    const p = isObject(raw) ? raw : {};
    if (p.format === "binary" || (p.type === "array" && isObject(p.items) && p.items.format === "binary")) return { name, value: "./file", file: true };
    const v = exampleOf(api.root, p, name);
    return { name, value: typeof v === "string" ? v : JSON.stringify(v) };
  });
}
