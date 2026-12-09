// A schema of an OpenAPI document as TypeScript, and an example value it describes. A schema
// referenced by name (#/components/schemas/Pet, #/definitions/Pet) is its own type, written
// after the one asked for, so recursive schemas end.

import { isObject, pointer, type Schema } from "./spec";

/** `schema` as `type <name> = …` (an interface for an object), then the named types it uses. */
export function typeScriptOf(root: unknown, schema: Schema, name: string): string {
  const named = new Map<string, string>(); // ref -> type name
  const queue: string[] = [];
  const out: string[] = [];
  const nameOf = (ref: string) => {
    let n = named.get(ref);
    if (!n) {
      n = uniqueName(identifier(ref.split("/").at(-1) ?? "Type"), new Set(named.values()));
      named.set(ref, n);
      queue.push(ref);
    }
    return n;
  };
  const writer = new Writer(root, nameOf);
  out.push(declaration(identifier(name), writer.type(schema, ""), schema));
  for (let i = 0; i < queue.length; i++) {
    const target = pointer(root, queue[i]);
    out.push(declaration(named.get(queue[i])!, isObject(target) ? writer.type(target, "") : "unknown", isObject(target) ? target : {}));
  }
  return out.join("\n\n");
}

/** A type for a parameter's schema, on one line ("string", "number[]", "\"a\" | \"b\""). */
export function shortType(root: unknown, schema: Schema | undefined): string {
  if (!schema) return "string";
  return new Writer(root, (ref) => identifier(ref.split("/").at(-1) ?? "Type")).type(schema, "").replace(/\s*\n\s*/g, " ");
}

function declaration(name: string, type: string, schema: Schema): string {
  const comment = docComment(schema, "");
  return type.startsWith("{") ? `${comment}interface ${name} ${type}` : `${comment}type ${name} = ${type};`;
}

class Writer {
  constructor(
    private root: unknown,
    private nameOf: (ref: string) => string,
  ) {}

  /** The type of `s`, its object literals' lines indented from `indent`. */
  type(s: Schema, indent: string, depth = 0): string {
    if (depth > 30) return "unknown";
    if (typeof s.$ref === "string") {
      if (/^#\/(components\/schemas|definitions)\//.test(s.$ref)) return this.nameOf(s.$ref);
      const target = pointer(this.root, s.$ref);
      return isObject(target) ? this.type(target, indent, depth + 1) : "unknown";
    }
    const nullable = s.nullable === true;
    const t = this.bare(s, indent, depth);
    return nullable && t !== "unknown" ? `${wrap(t)} | null` : t;
  }

  private bare(s: Schema, indent: string, depth: number): string {
    const sub = (x: unknown) => (isObject(x) ? this.type(x, indent, depth + 1) : "unknown");
    if (Array.isArray(s.allOf)) return join(s.allOf.map(sub), " & ");
    if (Array.isArray(s.oneOf)) return join(s.oneOf.map(sub), " | ");
    if (Array.isArray(s.anyOf)) return join(s.anyOf.map(sub), " | ");
    if (s.const !== undefined) return JSON.stringify(s.const);
    if (Array.isArray(s.enum)) return s.enum.map((v) => JSON.stringify(v)).join(" | ") || "never";
    // OpenAPI 3.1: type: ["string", "null"].
    if (Array.isArray(s.type)) return s.type.map((t) => this.bare({ ...s, type: t }, indent, depth)).join(" | ");
    switch (s.type) {
      case "string":
        return "string";
      case "integer":
      case "number":
        return "number";
      case "boolean":
        return "boolean";
      case "null":
        return "null";
      case "array":
        return `${wrap(isObject(s.items) ? this.type(s.items, indent, depth + 1) : "unknown")}[]`;
    }
    if (s.type === "object" || isObject(s.properties) || s.additionalProperties !== undefined) return this.object(s, indent, depth);
    return "unknown";
  }

  private object(s: Schema, indent: string, depth: number): string {
    const properties = isObject(s.properties) ? Object.entries(s.properties) : [];
    const required = new Set(Array.isArray(s.required) ? s.required.map(String) : []);
    const extra = s.additionalProperties;
    const extraType = extra === true || (isObject(extra) && !Object.keys(extra).length) ? "unknown" : isObject(extra) ? this.type(extra, indent + "  ", depth + 1) : null;
    if (!properties.length) return `Record<string, ${extraType ?? "unknown"}>`;
    const inner = indent + "  ";
    const lines = properties.map(([key, value]) => {
      const p = isObject(value) ? value : {};
      return `${docComment(p, inner)}${inner}${propertyName(key)}${required.has(key) ? "" : "?"}: ${this.type(p, inner, depth + 1)};`;
    });
    if (extraType) lines.push(`${inner}[key: string]: ${extraType};`);
    return `{\n${lines.join("\n")}\n${indent}}`;
  }
}

function docComment(s: Schema, indent: string): string {
  const parts = [typeof s.description === "string" ? s.description.replace(/\s+/g, " ").trim().replace(/\*\//g, "* /") : "", s.deprecated === true ? "@deprecated" : ""].filter(Boolean);
  return parts.length ? `${indent}/** ${parts.join(" ")} */\n` : "";
}

const join = (types: string[], by: string) => (types.length ? types.map(wrap).join(by) : "unknown");
/** Parenthesized where `[]`, `|` or `&` would bind to only a part of it. */
const wrap = (t: string) => (/^[\w.]+(\[\])*$|^"[^"]*"$|^\{[\s\S]*\}$|^Record<[\s\S]*>$/.test(t) ? t : `(${t})`);
const propertyName = (key: string) => (/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key));

function identifier(name: string): string {
  const id = decodeURIComponent(name).replace(/[^\w$]+(.)?/g, (_, c: string | undefined) => (c ? c.toUpperCase() : ""));
  return /^[A-Za-z_$]/.test(id) ? id : `_${id}`;
}

function uniqueName(name: string, taken: Set<string>): string {
  let n = name;
  for (let i = 2; taken.has(n); i++) n = `${name}${i}`;
  return n;
}

// ---- Examples ---------------------------------------------------------------

const FORMATS: Record<string, unknown> = {
  "date-time": "2024-01-01T00:00:00Z",
  date: "2024-01-01",
  time: "00:00:00",
  email: "user@example.com",
  uuid: "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  uri: "https://example.com",
  url: "https://example.com",
  hostname: "example.com",
  ipv4: "192.0.2.1",
  ipv6: "2001:db8::1",
  binary: "",
  byte: "",
};

/** A value `schema` describes: its own example or default where it has one, else made up from its type. */
export function exampleOf(root: unknown, schema: Schema | undefined, fallback = "string"): unknown {
  return schema ? example(root, schema, fallback, new Set(), 0) : fallback;
}

function example(root: unknown, s: Schema, fallback: string, refs: Set<string>, depth: number): unknown {
  if (depth > 12) return null;
  if (typeof s.$ref === "string") {
    // A schema inside itself: left out, or the example would never end.
    if (refs.has(s.$ref)) return null;
    const target = pointer(root, s.$ref);
    return isObject(target) ? example(root, target, fallback, new Set([...refs, s.$ref]), depth + 1) : null;
  }
  if (s.example !== undefined) return s.example;
  if (Array.isArray(s.examples) && s.examples.length) return s.examples[0];
  if (s.default !== undefined) return s.default;
  if (s.const !== undefined) return s.const;
  if (Array.isArray(s.enum) && s.enum.length) return s.enum[0];
  const sub = (x: unknown) => (isObject(x) ? example(root, x, fallback, refs, depth + 1) : null);
  if (Array.isArray(s.allOf)) {
    const parts = s.allOf.map(sub);
    return parts.every(isObject) ? Object.assign({}, ...parts) : (parts.at(-1) ?? null);
  }
  const first = (Array.isArray(s.oneOf) && s.oneOf[0]) || (Array.isArray(s.anyOf) && s.anyOf[0]);
  if (first) return sub(first);
  const type = Array.isArray(s.type) ? s.type.find((t) => t !== "null") : s.type;
  switch (type) {
    case "string":
      return typeof s.format === "string" && s.format in FORMATS ? FORMATS[s.format] : fallback;
    case "integer":
    case "number":
      return typeof s.minimum === "number" ? s.minimum : 0;
    case "boolean":
      return true;
    case "null":
      return null;
    case "array":
      return isObject(s.items) ? [example(root, s.items, fallback, refs, depth + 1)] : [];
  }
  if (isObject(s.properties)) return Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, sub(v)]));
  return type === "object" ? {} : null;
}
