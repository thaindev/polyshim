// Name / value lists as text, one "name: value" a line: bulk edit of headers
// (cURL) and query parameters (URL parser), and pasting them from DevTools.

export interface Row {
  name: string;
  value: string;
  disabled?: boolean;
}

/** Rows as text, one "name: value" a line; "# " starts a row switched off (as in Hoppscotch). */
export function toBulk(rows: Row[]): string {
  return rows.map((r) => `${r.disabled ? "# " : ""}${r.name}: ${r.value}`).join("\n");
}

/**
 * Reads `toBulk` text (or headers pasted from DevTools); blank lines are
 * skipped, and so are HTTP/2 pseudo-headers (":authority", ":path"…) that
 * DevTools lists but that are not headers.
 */
export function fromBulk(text: string): Row[] {
  return text.split("\n").flatMap((line) => {
    const off = /^\s*#/.test(line);
    const body = off ? line.replace(/^\s*#\s*/, "") : line;
    if (!body.trim() || body.trimStart().startsWith(":")) return [];
    const colon = body.indexOf(":");
    const name = (colon < 0 ? body : body.slice(0, colon)).trim();
    const value = colon < 0 ? "" : body.slice(colon + 1).trim();
    return [{ name, value, ...(off && { disabled: true }) }];
  });
}
