// UI form state and its pure transformations.

import type { Option } from "../../../shared/ui";
import { bytesToBase64 } from "../api";
import type { HashRequest, TextEncoding } from "./types";

export type Source = "text" | "file";
export type OutputFormat = "hex" | "HEX" | "base64";

export const SOURCES: readonly Option<Source>[] = [
  { value: "text", label: "Text" },
  { value: "file", label: "File" },
];

export const TEXT_ENCODINGS: readonly Option<TextEncoding>[] = [
  { value: "utf8", label: "UTF-8" },
  { value: "hex", label: "Hex" },
  { value: "base64", label: "Base64" },
  { value: "base64url", label: "Base64url" },
];

export const OUTPUT_FORMATS: readonly Option<OutputFormat>[] = [
  { value: "hex", label: "hex" },
  { value: "HEX", label: "HEX" },
  { value: "base64", label: "Base64" },
];

export interface HashForm {
  source: Source;
  text: string;
  encoding: TextEncoding;
  /** Read piece by piece while hashing, never kept in memory whole. */
  file: File | null;
  key: string;
  keyEncoding: TextEncoding;
  output: OutputFormat;
  compare: string;
}

export const DEFAULT_FORM: HashForm = {
  source: "text",
  text: "",
  encoding: "utf8",
  file: null,
  key: "",
  keyEncoding: "utf8",
  output: "hex",
  compare: "",
};

/** Null when there is nothing to hash. Empty text is not hashed (its digests are rarely wanted). */
export function buildRequest(
  f: Pick<HashForm, "source" | "text" | "encoding" | "file" | "key" | "keyEncoding">,
): HashRequest | null {
  const key = f.key ? { text: f.key, encoding: f.keyEncoding } : null;
  if (f.source === "file") return f.file ? { source: "file", name: f.file.name, file: f.file, key } : null;
  return f.text ? { source: "text", text: f.text, encoding: f.encoding, key } : null;
}

export function formatDigest(hex: string, format: OutputFormat): string {
  if (format === "HEX") return hex.toUpperCase();
  if (format === "hex") return hex;
  return bytesToBase64(Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16)));
}

/**
 * Whether a pasted hash equals this digest, in any common spelling: hex (any
 * case, with spaces or colons), base64 or base64url (padding optional), alone
 * or in a checksum line as tools print them (see `hashIn`).
 */
export function matchesDigest(pasted: string, hex: string): boolean {
  return hashIn(pasted).some((p) => sameDigest(p, hex));
}

/**
 * The pasted text, and the hash in it when it is a checksum line:
 * `SHA256 (file) = <hash>` (shasum, openssl), `<hash>  file` (sha256sum),
 * `sha256:<hash>` (Docker, npm).
 */
export function hashIn(pasted: string): string[] {
  const p = pasted.trim();
  if (!p) return [];
  const found = [p];
  const bsd = p.match(/=\s*(\S+)$/);
  if (bsd) found.push(bsd[1]);
  const gnu = p.match(/^(\S+)\s+\*?\S/);
  if (gnu) found.push(gnu[1]);
  const named = p.match(/^[a-z][\w-]*:(\S+)$/i);
  if (named) found.push(named[1]);
  return found;
}

function sameDigest(p: string, hex: string): boolean {
  const asHex = p.replace(/[\s:]/g, "").toLowerCase();
  if (asHex === hex) return true;
  const b64 = formatDigest(hex, "base64").replace(/=+$/, "");
  const normalized = p.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
  return normalized === b64;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
