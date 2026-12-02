// Converts between JSON, YAML and CSV, and from any of them to TypeScript.

import type { Option } from "../../../shared/ui";
import { type Delimiter, detectDelimiter, parseCsv, splitRecords, toCsv } from "./csv";
import { toTypeScript } from "./typescript";
import { shrinkSafeInts, stringifyJson } from "./bigint";

export type InputFormat = "json" | "yaml" | "csv";
export type OutputFormat = InputFormat | "typescript";

export const INPUT_FORMATS: readonly Option<InputFormat>[] = [
  { value: "json", label: "JSON" },
  { value: "yaml", label: "YAML" },
  { value: "csv", label: "CSV" },
];

export const OUTPUT_FORMATS: readonly Option<OutputFormat>[] = [...INPUT_FORMATS, { value: "typescript", label: "TypeScript" }];

export const DELIMITERS: readonly Option<Delimiter>[] = [
  { value: ",", label: "Comma" },
  { value: ";", label: "Semicolon" },
  { value: "\t", label: "Tab" },
];

export interface ConvertRequest {
  input: string;
  from: InputFormat;
  to: OutputFormat;
  /** CSV input: turn numbers, booleans and null into JSON values. */
  inferTypes: boolean;
  /** CSV output. */
  delimiter: Delimiter;
  /** TypeScript output: name of the top-level type. */
  rootName: string;
}

/**
 * The format `input` plainly is, for suggesting another when it doesn't read as the
 * one picked: JSON starts with { or [, CSV has the same number of fields on every
 * line (two at least), YAML has "key: value" or "- item" lines. Null when unsure.
 */
export function looksLike(input: string): InputFormat | null {
  const t = input.trim();
  if (!t) return null;
  if (/^[[{]/.test(t)) return "json";
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length >= 2) {
    try {
      const rows = splitRecords(t, detectDelimiter(t));
      if (rows[0].length >= 2 && rows.every((r) => r.length === rows[0].length) && !/^[\w"'-][^,;\t]*:\s/.test(lines[0])) return "csv";
    } catch {
      // An unclosed quote: not CSV.
    }
  }
  if (lines.some((l) => /^\s*(- |[\w"'.-][^:]*:(\s|$))/.test(l))) return "yaml";
  return null;
}

/** The YAML library loads on first use, so the tool opens instantly. */
const loadYaml = () => import("yaml");

export async function convert(r: ConvertRequest): Promise<string> {
  const value = await parse(r.input, r.from, r.inferTypes);
  switch (r.to) {
    case "json":
      return stringifyJson(value, 2);
    case "yaml":
      return (await loadYaml()).stringify(value, { lineWidth: 0 });
    case "csv":
      return toCsv(value, r.delimiter);
    case "typescript":
      return toTypeScript(value, r.rootName.trim() || "Root");
  }
}

async function parse(input: string, from: InputFormat, inferTypes: boolean): Promise<unknown> {
  if (from === "csv") return parseCsv(input, inferTypes);
  if (from === "json") {
    let value: unknown;
    try {
      value = JSON.parse(input); // fast, and its error messages are about JSON
    } catch (e) {
      // WebKit says "JSON Parse error: …" already.
      const message = (e as Error).message;
      throw new SyntaxError(/^JSON/i.test(message) ? message : `JSON: ${message}`);
    }
    // JSON.parse rounds integers beyond 2^53; re-read those inputs keeping them exact (JSON is YAML).
    return /\d{16}/.test(input) ? (await parseYaml(input).catch(() => value)) : value;
  }
  return parseYaml(input);
}

/**
 * Several "---" documents (Kubernetes manifests) become an array; merge keys
 * ("<<: *base", docker-compose / GitLab CI) are resolved.
 */
async function parseYaml(input: string): Promise<unknown> {
  const { parseAllDocuments } = await loadYaml();
  const parsed = parseAllDocuments(input, { merge: true, intAsBigInt: true });
  const docs = Array.isArray(parsed) ? parsed : [];
  for (const doc of docs) {
    if (doc.errors.length > 0) throw new SyntaxError(`YAML: ${doc.errors[0].message.split("\n")[0]}`);
  }
  // A leading or trailing "---" adds an empty document; it is not data.
  // An explicit `null` or `~` document has text and stays.
  const empty = (doc: (typeof docs)[number]) => !doc.contents || doc.contents.range?.[0] === doc.contents.range?.[1];
  const values = docs.filter((doc) => docs.length === 1 || !empty(doc)).map((doc) => shrinkSafeInts(doc.toJS()));
  return values.length === 1 ? values[0] : values.length === 0 ? null : values;
}
