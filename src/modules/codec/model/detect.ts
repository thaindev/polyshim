// Telling which encoding a pasted value is in, for "Auto" decoding, and
// whether a decoded result is still encoded (encoded twice), to offer decoding
// it again.

import type { FormatId } from "./types";

export type Detected = FormatId | "jwt";

/** The most likely encoding of `text`; null when it doesn't look encoded. */
export function detectFormat(text: string): Detected | null {
  const t = text.trim();
  if (!t) return null;
  if (/^data:[^,]*;base64,/i.test(t)) return "base64";
  if (/^eyJ[\w-]+\.eyJ[\w-]+\.[\w-]*$/.test(t)) return "jwt";

  const compact = t.replace(/\s+/g, "");
  if (/^[01]+$/.test(compact) && compact.length >= 8 && compact.length % 8 === 0) return "binary";
  if (/&(#\d+|#x[0-9a-f]+|[a-z][a-z\d]{1,31});/i.test(t)) return "html";
  if (/%[0-9a-f]{2}/i.test(t)) return "url";
  if (/^".*"$/s.test(t) || /\\(u[0-9a-f]{4}|[nrt"\\/])/i.test(t)) return "jsonString";

  // Hex before Base64: "48656c6c6f" is valid in both, and hex is what it almost always is.
  const hex = t.replace(/^0x/i, "").replace(/[\s:,-]+/g, "");
  if (/^[0-9a-f]+$/i.test(hex) && hex.length >= 2 && hex.length % 2 === 0) return "hex";
  // Base32 is upper case and digits 2-7; Base64 of text mixes in lower case.
  if (/^[A-Z2-7]+=*$/.test(compact) && compact.length >= 8 && /[2-7]/.test(compact)) return "base32";
  // Base64 wraps across lines but has no spaces within one, and isn't a lone lower-case word.
  const unwrapped = t.replace(/\s*\n\s*/g, "");
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(unwrapped) && unwrapped.length >= 4 && unwrapped.length % 4 !== 1 && !/^[a-z]+$/.test(unwrapped)) return "base64";
  return null;
}

/**
 * The encoding a decoded result is still in, if it clearly is: what "decode
 * again" would undo. Stricter than detectFormat, so ordinary text is left alone.
 */
export function stillEncoded(text: string): FormatId | null {
  const t = text.trim();
  if (!t || t.length > 1_000_000) return null;
  if (/^data:[^,]*;base64,/i.test(t)) return "base64";
  if (/%[0-9a-f]{2}/i.test(t) && decodes(() => decodeURIComponent(t.replace(/\+/g, " ")))) return "url";
  if (/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/i.test(t)) return "html";
  if (/\\u[0-9a-f]{4}/i.test(t)) return "jsonString";
  if (isBase64Text(t)) return "base64";
  return null;
}

const decodes = (f: () => string) => {
  try {
    return f() !== "";
  } catch {
    return false;
  }
};

/** Base64 (standard or URL-safe) of readable UTF-8: not just a word that happens to fit the alphabet. */
function isBase64Text(t: string): boolean {
  if (t.length < 8 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(t) || t.length % 4 === 1) return false;
  if (!/[a-z]/.test(t) || !/[A-Z0-9]/.test(t) || /^[a-z]+$/i.test(t)) return false;
  try {
    const b64 = t.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    const bytes = Uint8Array.from(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return /^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+$/.test(decoded);
  } catch {
    return false;
  }
}
