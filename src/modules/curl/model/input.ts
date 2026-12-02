// What can be pasted: a curl command (or a bare URL), a fetch call, or an
// Invoke-WebRequest, as a browser's DevTools copies each. All read into the
// same request; the form and the code don't care which it came from.

import { FETCH_START, parseFetch } from "./fetch";
import { type ParseResult, parseCurl } from "./parse";
import { POWERSHELL, parsePowerShell } from "./powershell";

export type InputFormat = "curl" | "fetch" | "powershell";

export const FORMAT_LABEL: Record<InputFormat, string> = { curl: "curl", fetch: "fetch", powershell: "PowerShell" };

export function formatOf(text: string): InputFormat {
  if (FETCH_START.test(text)) return "fetch";
  if (POWERSHELL.test(text)) return "powershell";
  return "curl";
}

/** Reads any supported command; null when empty. */
export function parseCommand(text: string): (ParseResult & { format: InputFormat }) | null {
  if (!text.trim()) return null;
  const format = formatOf(text);
  if (format === "fetch") return { ...parseFetch(text), format };
  if (format === "powershell") return { ...parsePowerShell(text), format };
  const parsed = parseCurl(text);
  if (parsed && !parsed.ok && parsed.error.startsWith("Not a curl command")) {
    return { ok: false, error: "Not a command this reads: paste a curl command, a fetch call or an Invoke-WebRequest (Copy as cURL / fetch / PowerShell in DevTools), or just a URL.", format };
  }
  return parsed && { ...parsed, format };
}
