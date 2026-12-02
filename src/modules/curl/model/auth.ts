// The request's authentication, read from and written to the Authorization
// header or -u. The Auth tab edits it; the header also stays in Headers.

import { type CurlRequest, sent } from "./parse";

export type Auth =
  | { type: "none" }
  | { type: "bearer"; token: string }
  | { type: "basic"; user: string; password: string }
  /** Another scheme (Token …, Digest …, an API key): edited as the raw header value. */
  | { type: "custom"; value: string };

export type AuthType = Auth["type"];

const isAuthorization = (name: string) => name.toLowerCase() === "authorization";

export function authOf(r: CurlRequest): Auth {
  // A written Authorization header wins over -u, as in curl.
  const header = sent(r).headers.find((h) => !h.implied && isAuthorization(h.name));
  if (header) {
    const bearer = /^bearer(?:\s+(.*))?$/i.exec(header.value);
    if (bearer) return { type: "bearer", token: bearer[1] ?? "" };
    const basic = /^basic\s+(\S+)$/i.exec(header.value);
    const decoded = basic && decodeBasic(basic[1]);
    if (decoded) return { type: "basic", ...decoded };
    return { type: "custom", value: header.value };
  }
  if (r.basicAuth) return { type: "basic", ...r.basicAuth };
  return { type: "none" };
}

/** Bearer and custom go in the Authorization header (keeping its place); basic uses -u. */
export function withAuth(r: CurlRequest, auth: Auth): CurlRequest {
  const value = auth.type === "bearer" ? `Bearer ${auth.token}`.trim() : auth.type === "custom" ? auth.value : null;
  const without = r.headers.filter((h) => !isAuthorization(h.name));
  if (value === null) {
    const basicAuth = auth.type === "basic" ? { user: auth.user, password: auth.password } : null;
    return { ...r, headers: without, basicAuth };
  }
  const at = r.headers.findIndex((h) => isAuthorization(h.name));
  const header = { name: at >= 0 ? r.headers[at].name : "Authorization", value };
  const headers = at >= 0 ? r.headers.map((h, i) => (i === at ? header : h)).filter((h, i) => i === at || !isAuthorization(h.name)) : [...without, header];
  return { ...r, headers, basicAuth: null };
}

/** A new, empty auth of the given type; the current one when the type is unchanged. */
export function switchAuth(r: CurlRequest, type: Exclude<AuthType, "custom">): CurlRequest {
  const current = authOf(r);
  if (current.type === type) return r;
  if (type === "bearer") return withAuth(r, { type, token: "" });
  if (type === "basic") return withAuth(r, { type, user: "", password: "" });
  return withAuth(r, { type: "none" });
}

/** "user:password" from a Basic credential, or null when it isn't valid UTF-8 base64 with a colon. */
function decodeBasic(b64: string): { user: string; password: string } | null {
  try {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const colon = text.indexOf(":");
    return colon < 0 ? null : { user: text.slice(0, colon), password: text.slice(colon + 1) };
  } catch {
    return null;
  }
}
