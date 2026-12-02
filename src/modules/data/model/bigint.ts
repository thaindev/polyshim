// Integers beyond 2^53 survive conversion as BigInt: JSON.parse would round
// 12345678901234567890 to 12345678901234567000.

/** Replaces BigInts that fit a JS number exactly with numbers, so only real big integers stay BigInt. */
export function shrinkSafeInts(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value;
  }
  if (Array.isArray(value)) return value.map(shrinkSafeInts);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shrinkSafeInts(v)]));
  }
  return value;
}

/** JSON.stringify that writes BigInts as plain integers (JSON.stringify throws on them). */
export function stringifyJson(value: unknown, indent?: number): string {
  // Each BigInt becomes a placeholder string, then the quoted placeholder is swapped for the digits.
  // JSON.stringify escapes the NUL characters, hence the escaped form in the pattern.
  const marks: string[] = [];
  const text = JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? `\u0000bigint:${marks.push(v.toString()) - 1}\u0000` : v), indent);
  return marks.length ? text.replace(/"\\u0000bigint:(\d+)\\u0000"/g, (_m, i: string) => marks[Number(i)]) : text;
}
