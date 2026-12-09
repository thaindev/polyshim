// Reads an OpenAPI 3.x or Swagger 2.0 document (JSON or YAML) into the endpoints it describes,
// the same shape for both versions. Only the document itself is read: a `$ref` to another file
// is not followed (nothing is fetched), and is said in `warnings`.

export type Schema = Record<string, unknown>;

export interface Param {
  name: string;
  in: "path" | "query" | "header" | "cookie";
  required: boolean;
  description?: string;
  schema?: Schema;
  example?: unknown;
}

export interface Body {
  contentType: string;
  required: boolean;
  description?: string;
  schema?: Schema;
  example?: unknown;
}

export interface Response {
  status: string;
  description: string;
  contentType?: string;
  schema?: Schema;
  example?: unknown;
}

/** What a request sends to be let in: the first of what the endpoint accepts. */
export type Auth = { kind: "bearer" } | { kind: "basic" } | { kind: "apiKey"; name: string; in: "header" | "query" | "cookie" };

export interface Operation {
  /** "GET /pets/{id}": unique in a document. */
  key: string;
  method: string;
  path: string;
  tag: string;
  summary?: string;
  description?: string;
  operationId?: string;
  deprecated: boolean;
  params: Param[];
  body: Body | null;
  responses: Response[];
  auth: Auth | null;
}

export interface Api {
  version: string;
  title: string;
  apiVersion: string;
  /** Where the paths start: absolute, relative ("/v1") or "". */
  server: string;
  operations: Operation[];
  /** The tags in the document's order, then as first used. */
  tags: string[];
  /** The whole document: what `$ref`s point into. */
  root: unknown;
  warnings: string[];
}

const METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];

const loadYaml = () => import("yaml");

/** `text` read as JSON or YAML, then as OpenAPI. Throws with what is wrong. */
export async function parseSpec(text: string): Promise<Api> {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    const { parse } = await loadYaml();
    try {
      doc = parse(text, { merge: true });
    } catch (e) {
      throw new SyntaxError(`Not JSON or YAML: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  return readSpec(doc);
}

export function readSpec(doc: unknown): Api {
  if (!isObject(doc) || (typeof doc.openapi !== "string" && doc.swagger !== "2.0")) {
    throw new SyntaxError('Not an OpenAPI document: it has no "openapi: 3.x" or "swagger: 2.0" at the top');
  }
  const swagger = doc.swagger === "2.0";
  const warnings = new Set<string>();
  const deref = derefer(doc, warnings);
  const info = isObject(doc.info) ? doc.info : {};
  const tags = (Array.isArray(doc.tags) ? doc.tags : []).map((t) => (isObject(t) ? String(t.name ?? "") : "")).filter(Boolean);
  const operations: Operation[] = [];
  const paths = isObject(doc.paths) ? doc.paths : {};
  for (const [path, rawItem] of Object.entries(paths)) {
    const item = deref(rawItem);
    if (!isObject(item)) continue;
    for (const method of METHODS) {
      const op = deref(item[method]);
      if (!isObject(op)) continue;
      const params = mergeParams(listOf(item.parameters).map(deref), listOf(op.parameters).map(deref));
      const read = swagger ? readSwaggerOperation(doc, op, params) : readOperation(op, params, deref);
      const tag = typeof listOf(op.tags)[0] === "string" ? (listOf(op.tags)[0] as string) : "default";
      if (!tags.includes(tag)) tags.push(tag);
      operations.push({
        key: `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase(),
        path,
        tag,
        summary: text(op.summary),
        description: text(op.description),
        operationId: text(op.operationId),
        deprecated: op.deprecated === true,
        ...read,
        auth: authOf(doc, op, swagger),
      });
    }
  }
  return {
    version: swagger ? "2.0" : String(doc.openapi),
    title: text(info.title) ?? "Untitled API",
    apiVersion: text(info.version) ?? "",
    server: swagger ? swaggerServer(doc) : serverOf(doc),
    operations,
    tags: tags.filter((t) => operations.some((o) => o.tag === t)),
    root: doc,
    warnings: [...warnings],
  };
}

// ---- OpenAPI 3 --------------------------------------------------------------

function readOperation(op: Record<string, unknown>, params: Record<string, unknown>[], deref: Deref): Pick<Operation, "params" | "body" | "responses"> {
  const body = deref(op.requestBody);
  const media = isObject(body) ? mediaOf(body.content) : null;
  return {
    params: params.map((p) => ({
      name: String(p.name ?? ""),
      in: placeOf(p.in),
      required: p.required === true || p.in === "path",
      description: text(p.description),
      schema: schemaOf(p.schema),
      example: p.example ?? firstExample(p.examples, deref),
    })),
    body:
      isObject(body) && media
        ? { contentType: media.type, required: body.required === true, description: text(body.description), schema: schemaOf(media.value.schema), example: exampleOfMedia(media.value, deref) }
        : null,
    responses: Object.entries(isObject(op.responses) ? op.responses : {}).map(([status, raw]) => {
      const response = deref(raw);
      const r = isObject(response) ? response : {};
      const m = mediaOf(r.content);
      return { status, description: text(r.description) ?? "", contentType: m?.type, schema: m ? schemaOf(m.value.schema) : undefined, example: m ? exampleOfMedia(m.value, deref) : undefined };
    }),
  };
}

/** The content's JSON entry if it has one, else its first. */
function mediaOf(content: unknown): { type: string; value: Record<string, unknown> } | null {
  if (!isObject(content)) return null;
  const types = Object.keys(content);
  const type = types.find((t) => /^application\/(.+\+)?json\b/.test(t)) ?? types[0];
  return type && isObject(content[type]) ? { type, value: content[type] as Record<string, unknown> } : null;
}

function exampleOfMedia(media: Record<string, unknown>, deref: Deref): unknown {
  return media.example ?? firstExample(media.examples, deref);
}

function firstExample(examples: unknown, deref: Deref): unknown {
  if (!isObject(examples)) return undefined;
  const first = deref(Object.values(examples)[0]);
  return isObject(first) ? first.value : undefined;
}

function serverOf(doc: Record<string, unknown>): string {
  const server = listOf(doc.servers)[0];
  if (!isObject(server) || typeof server.url !== "string") return "";
  const variables = isObject(server.variables) ? server.variables : {};
  return server.url.replace(/\{([^}]+)\}/g, (all, name: string) => {
    const v = variables[name];
    return isObject(v) && v.default !== undefined ? String(v.default) : all;
  });
}

// ---- Swagger 2 --------------------------------------------------------------

function readSwaggerOperation(doc: Record<string, unknown>, op: Record<string, unknown>, params: Record<string, unknown>[]): Pick<Operation, "params" | "body" | "responses"> {
  const consumes = listOf(op.consumes ?? doc.consumes).map(String);
  const produces = listOf(op.produces ?? doc.produces).map(String);
  const bodyParam = params.find((p) => p.in === "body");
  const form = params.filter((p) => p.in === "formData");
  let body: Body | null = null;
  if (bodyParam) {
    body = { contentType: consumes[0] ?? "application/json", required: bodyParam.required === true, description: text(bodyParam.description), schema: schemaOf(bodyParam.schema) };
  } else if (form.length) {
    const multipart = form.some((p) => p.type === "file") || consumes.includes("multipart/form-data");
    body = {
      contentType: multipart ? "multipart/form-data" : "application/x-www-form-urlencoded",
      required: form.some((p) => p.required === true),
      schema: {
        type: "object",
        properties: Object.fromEntries(form.map((p) => [String(p.name), p.type === "file" ? { type: "string", format: "binary" } : swaggerParamSchema(p)])),
        required: form.filter((p) => p.required === true).map((p) => String(p.name)),
      },
    };
  }
  return {
    params: params
      .filter((p) => p.in !== "body" && p.in !== "formData")
      .map((p) => ({ name: String(p.name ?? ""), in: placeOf(p.in), required: p.required === true || p.in === "path", description: text(p.description), schema: swaggerParamSchema(p), example: p["x-example"] })),
    body,
    responses: Object.entries(isObject(op.responses) ? op.responses : {}).map(([status, raw]) => {
      const r = isObject(raw) ? raw : {};
      const schema = schemaOf(r.schema);
      const examples = isObject(r.examples) ? r.examples : {};
      return { status, description: text(r.description) ?? "", contentType: schema ? (produces[0] ?? "application/json") : undefined, schema, example: Object.values(examples)[0] };
    }),
  };
}

/** A Swagger 2 parameter keeps its schema's fields on itself. */
function swaggerParamSchema(p: Record<string, unknown>): Schema {
  const { type, format, items, enum: values, default: fallback } = p;
  return Object.fromEntries(Object.entries({ type, format, items, enum: values, default: fallback }).filter(([, v]) => v !== undefined));
}

function swaggerServer(doc: Record<string, unknown>): string {
  const basePath = typeof doc.basePath === "string" && doc.basePath !== "/" ? doc.basePath : "";
  if (typeof doc.host !== "string") return basePath;
  const scheme = listOf(doc.schemes).includes("https") || !listOf(doc.schemes).length ? "https" : String(listOf(doc.schemes)[0]);
  return `${scheme}://${doc.host}${basePath}`;
}

// ---- Both -------------------------------------------------------------------

/** An operation's parameters over its path's: the same name and place is the operation's. */
function mergeParams(fromPath: unknown[], fromOperation: unknown[]): Record<string, unknown>[] {
  const all = [...fromPath, ...fromOperation].filter(isObject);
  const byKey = new Map(all.map((p) => [`${p.in}:${p.name}`, p]));
  return [...byKey.values()];
}

function authOf(doc: Record<string, unknown>, op: Record<string, unknown>, swagger: boolean): Auth | null {
  const required = listOf(op.security ?? doc.security);
  const schemes = swagger ? doc.securityDefinitions : isObject(doc.components) ? doc.components.securitySchemes : undefined;
  if (!isObject(schemes)) return null;
  for (const requirement of required) {
    if (!isObject(requirement)) continue;
    for (const name of Object.keys(requirement)) {
      const s = schemes[name];
      if (!isObject(s)) continue;
      if (s.type === "apiKey" && typeof s.name === "string") return { kind: "apiKey", name: s.name, in: s.in === "query" || s.in === "cookie" ? s.in : "header" };
      if (s.type === "basic" || (s.type === "http" && String(s.scheme).toLowerCase() === "basic")) return { kind: "basic" };
      if (s.type === "http" || s.type === "oauth2" || s.type === "openIdConnect") return { kind: "bearer" };
    }
  }
  return null;
}

type Deref = (value: unknown) => unknown;

/** Follows `$ref`s inside the document (a chain of them too); one to another file stays, said in `warnings`. */
function derefer(root: unknown, warnings: Set<string>): Deref {
  return (value) => {
    const seen = new Set<string>();
    let v = value;
    while (isObject(v) && typeof v.$ref === "string") {
      const ref = v.$ref;
      if (seen.has(ref)) return undefined;
      seen.add(ref);
      if (!ref.startsWith("#")) {
        warnings.add(`References to other files aren't followed (${ref})`);
        return undefined;
      }
      v = pointer(root, ref);
    }
    return v;
  };
}

/** What a local `$ref` ("#/components/schemas/Pet") points to, or undefined. */
export function pointer(root: unknown, ref: string): unknown {
  if (!ref.startsWith("#")) return undefined;
  let v = root;
  for (const part of ref.slice(1).split("/").filter(Boolean)) {
    if (!isObject(v) && !Array.isArray(v)) return undefined;
    v = (v as Record<string, unknown>)[decodeURIComponent(part).replace(/~1/g, "/").replace(/~0/g, "~")];
  }
  return v;
}

function placeOf(value: unknown): Param["in"] {
  return value === "query" || value === "header" || value === "cookie" ? value : "path";
}

function schemaOf(value: unknown): Schema | undefined {
  return isObject(value) ? value : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
