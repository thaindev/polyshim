// A JWT sent as a bearer token, decoded for display.

import { type CurlRequest, sent } from "./parse";

/** Header and payload of a JWT sent as `Authorization: Bearer …`, pretty-printed; null otherwise. */
export function bearerJwt(r: CurlRequest): { header: string; payload: string } | null {
  const auth = sent(r).headers.find((h) => h.name.toLowerCase() === "authorization")?.value ?? "";
  const m = /^Bearer\s+([\w-]+)\.([\w-]+)\.[\w-]*$/i.exec(auth.trim());
  if (!m) return null;
  const header = decodeJsonPart(m[1]);
  const payload = decodeJsonPart(m[2]);
  return header && payload ? { header, payload } : null;
}

function decodeJsonPart(part: string): string | null {
  try {
    const bytes = Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    return JSON.stringify(JSON.parse(new TextDecoder().decode(bytes)), null, 2);
  } catch {
    return null;
  }
}
