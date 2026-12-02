// CSV (RFC 4180) reading and writing, with the shapes JSON users expect:
// a header row maps to an array of objects.

import { stringifyJson } from "./bigint";

export type Delimiter = "," | ";" | "\t";

/** Picks the delimiter that splits the first line into the most fields (outside quotes). */
export function detectDelimiter(text: string): Delimiter {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = ([",", ";", "\t"] as const).map((d) => [d, splitRecords(firstLine, d)[0]?.length ?? 0] as const);
  return counts.reduce((best, c) => (c[1] > best[1] ? c : best))[0];
}

/** Rows of fields; quoted fields may hold delimiters, quotes ("") and line breaks. */
export function splitRecords(text: string, delimiter: Delimiter): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (quoted) throw new SyntaxError("CSV: a quoted field is never closed");
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

/**
 * Header row + records -> array of objects. With `inferTypes`, plain decimals,
 * true/false and null become JSON values; values that only look numeric (007,
 * 1e5, 1.50, integers beyond 2^53) stay strings so ids and prices are not mangled.
 * No field is dropped: a repeated column name gets a suffix (id, id_2) and a
 * field beyond the header goes under its column number (_4).
 */
export function parseCsv(text: string, inferTypes: boolean): Record<string, unknown>[] {
  text = text.replace(/^\uFEFF/, ""); // byte order mark that Excel writes in UTF-8 CSV
  const [header, ...records] = splitRecords(text, detectDelimiter(text));
  if (!header) return [];
  const names = uniqueNames(header);
  return records.map((r) => {
    const row: Record<string, unknown> = {};
    for (let i = 0; i < Math.max(names.length, r.length); i++) {
      if (i >= names.length && !r[i]) continue; // a trailing delimiter, not data
      row[names[i] ?? `_${i + 1}`] = convertField(r[i] ?? "", inferTypes);
    }
    return row;
  });
}

/** Header names made unique: a, a, b -> a, a_2, b; an empty name becomes its column number. */
function uniqueNames(header: string[]): string[] {
  const seen = new Set<string>();
  return header.map((name, i) => {
    let unique = name || `_${i + 1}`;
    for (let n = 2; seen.has(unique); n++) unique = `${name || `_${i + 1}`}_${n}`;
    seen.add(unique);
    return unique;
  });
}

function convertField(field: string, inferTypes: boolean): unknown {
  if (!inferTypes) return field;
  // Only when the number prints back exactly as written: 1.50, -0 and long decimals stay text.
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(field) && Number.isSafeInteger(Math.trunc(Number(field))) && String(Number(field)) === field) {
    return Number(field);
  }
  if (field === "true" || field === "false") return field === "true";
  if (field === "null") return null;
  return field;
}

/**
 * Array of objects (or a single object) -> CSV. Nested objects become dotted
 * columns (address.city); arrays are written as JSON. Columns follow first appearance.
 */
export function toCsv(value: unknown, delimiter: Delimiter): string {
  const rows = Array.isArray(value) ? value : [value];
  if (!rows.every((r) => typeof r === "object" && r !== null && !Array.isArray(r))) {
    throw new TypeError("CSV needs an array of objects (or one object)");
  }
  const flat = rows.map((r) => flatten(r as Record<string, unknown>));
  const columns = [...new Set(flat.flatMap((r) => Object.keys(r)))];
  const line = (fields: string[]) => fields.map((f) => quote(f, delimiter)).join(delimiter);
  return [line(columns), ...flat.map((r) => line(columns.map((c) => (c in r ? r[c] : ""))))].join("\n");
}

function flatten(obj: Record<string, unknown>, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "object" && v !== null && !Array.isArray(v)) flatten(v as Record<string, unknown>, key, out);
    else out[key] = v === null || v === undefined ? "" : typeof v === "object" ? stringifyJson(v) : String(v);
  }
  return out;
}

function quote(field: string, delimiter: Delimiter): string {
  return field.includes(delimiter) || /["\r\n]/.test(field) || field !== field.trim() ? `"${field.replace(/"/g, '""')}"` : field;
}
