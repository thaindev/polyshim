// UI form state and its pure transformations.

import type { Option } from "../../../shared/ui";
import type { JwtRequest, JwtResponse, SecretEncoding, SignRequest } from "./types";

export type JwtMode = "decode" | "encode";

export const MODES: readonly Option<JwtMode>[] = [
  { value: "decode", label: "Decode" },
  { value: "encode", label: "Encode" },
];

export interface JwtForm {
  mode: JwtMode;
  token: string;
  /** Verifies: HMAC secret, or a public key as PEM / certificate / JWK / JWKS. */
  key: string;
  /** For HMAC secrets, in both modes. */
  secretEncoding: SecretEncoding;
  /** Encode mode: JSON being edited. */
  header: string;
  payload: string;
  /** Signs: HMAC secret or PEM private key. */
  signingKey: string;
  /**
   * What the editor last loaded from, or handed to, the decoder. Switching
   * modes carries work across only when it changed since, so a round trip
   * without edits loses neither the pasted token nor the edited JSON.
   */
  synced: Synced | null;
}

interface Synced {
  token: string;
  header: string;
  payload: string;
  signingKey: string;
}

export const DEFAULT_FORM: JwtForm = {
  mode: "decode",
  token: "",
  key: "",
  secretEncoding: "utf8",
  header: "",
  payload: "",
  signingKey: "",
  synced: null,
};

export const DEFAULT_HEADER = '{\n  "alg": "HS256",\n  "typ": "JWT"\n}';

/** A starting payload: a subject, issued now, expiring in an hour. */
export function defaultPayload(nowMs: number): string {
  const iat = Math.floor(nowMs / 1000);
  return JSON.stringify({ sub: "user-123", iat, exp: iat + 3600 }, null, 2);
}

export const SECRET_ENCODINGS: readonly Option<SecretEncoding>[] = [
  { value: "utf8", label: "UTF-8" },
  { value: "base64", label: "Base64" },
  { value: "base64url", label: "Base64url" },
  { value: "hex", label: "Hex" },
];

/** Null when there is no token. A blank key only decodes. */
export function buildRequest(f: Pick<JwtForm, "token" | "key" | "secretEncoding">): JwtRequest | null {
  if (!f.token.trim()) return null;
  return { token: f.token, key: f.key.trim() ? { value: f.key, secretEncoding: f.secretEncoding } : null };
}

/** Null when not encoding, the JSON is empty, or a needed key is missing. */
export function buildSignRequest(f: Pick<JwtForm, "mode" | "header" | "payload" | "signingKey" | "secretEncoding">): SignRequest | null {
  if (f.mode !== "encode" || !f.header.trim() || !f.payload.trim()) return null;
  const hasKey = !!f.signingKey.trim();
  if (!hasKey && headerAlg(f.header)?.toLowerCase() !== "none") return null;
  return {
    header: f.header,
    payload: f.payload,
    key: hasKey ? { value: f.signingKey, secretEncoding: f.secretEncoding } : null,
  };
}

/** `alg` of header JSON text, or null when it is not readable yet (e.g. mid-edit). */
export function headerAlg(header: string): string | null {
  try {
    const parsed: unknown = JSON.parse(header);
    const alg = typeof parsed === "object" && parsed !== null ? (parsed as { alg?: unknown }).alg : undefined;
    return typeof alg === "string" ? alg : null;
  } catch {
    return null;
  }
}

/**
 * Switches to editing. A token pasted since the last switch is loaded into the
 * editor ("edit and re-sign"); otherwise the last edit is kept, or a template
 * starts it. An HMAC secret used to verify is reused to sign.
 */
export function toEncode(f: JwtForm, decoded: JwtResponse | null, nowMs: number): JwtForm {
  const newToken = decoded !== null && f.token !== f.synced?.token;
  const header = newToken ? decoded.header : f.header || DEFAULT_HEADER;
  const payload = newToken && decoded.payloadIsJson ? decoded.payload : f.payload || defaultPayload(nowMs);
  const signingKey = f.signingKey || (isHmac(headerAlg(header)) ? f.key : "");
  const synced = newToken ? { token: f.token, header, payload, signingKey } : f.synced;
  return { ...f, mode: "encode", header, payload, signingKey, synced };
}

/**
 * Switches back. When the header, payload or signing key changed since the
 * last switch, the newly signed token replaces the one being decoded and is
 * verified with the HMAC secret that signed it; otherwise the decoder is left
 * as it was (re-signing would replace a pasted token for nothing).
 */
export function toDecode(f: JwtForm, signed: string | null): JwtForm {
  const s = f.synced;
  const edited = !s || s.header !== f.header || s.payload !== f.payload || s.signingKey !== f.signingKey;
  if (!edited || signed === null) return { ...f, mode: "decode" };
  const key = isHmac(headerAlg(f.header)) ? f.signingKey : f.key;
  return {
    ...f,
    mode: "decode",
    token: signed,
    key,
    synced: { token: signed, header: f.header, payload: f.payload, signingKey: f.signingKey },
  };
}

/**
 * Sets top-level numeric claims and re-prints the payload with 2-space
 * indent. Null when the payload is not a JSON object, or has a number too long
 * for JS to keep exactly (it would be silently rounded).
 */
export function setClaims(payload: string, claims: Record<string, number>): string | null {
  if (/\d{16,}/.test(payload)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  return JSON.stringify({ ...parsed, ...claims }, null, 2);
}

/** One-click claim edits, relative to now (epoch seconds). */
export const QUICK_EDITS: readonly { label: string; title: string; claims: (now: number) => Record<string, number> }[] = [
  { label: "exp +1h", title: "Expire one hour from now", claims: (now) => ({ exp: now + 3600 }) },
  { label: "exp +1d", title: "Expire one day from now", claims: (now) => ({ exp: now + 86400 }) },
  { label: "iat now", title: "Issued now", claims: (now) => ({ iat: now }) },
];

export function signingKeyPlaceholder(alg: string | null): string {
  if (!alg) return "Shared secret, or private key (PEM)";
  if (alg.toLowerCase() === "none") return "No key: alg \"none\" makes an unsigned token";
  if (isHmac(alg)) return `Shared secret for ${alg}`;
  return `Private key for ${alg} (PEM: -----BEGIN PRIVATE KEY-----)`;
}

/** HS256/384/512 use a shared secret; everything else a public key. */
export function isHmac(alg: string | null | undefined): boolean {
  return !!alg && /^HS\d+$/.test(alg);
}

/** Warns when a UTF-8 secret has leading/trailing whitespace, which is used as part of the secret. */
export function secretWhitespaceHint(f: JwtForm): string | null {
  if (f.secretEncoding !== "utf8" || f.key === f.key.trim()) return null;
  return "The secret starts or ends with whitespace (a space or line break), which counts as part of it.";
}

export function keyPlaceholder(alg: string | null | undefined): string {
  if (!alg) return "Secret or public key (PEM, certificate, JWK or JWKS)";
  if (isHmac(alg)) return `Shared secret for ${alg}`;
  return `Public key for ${alg}: PEM, certificate, JWK or JWKS`;
}
