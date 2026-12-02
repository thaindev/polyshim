// The output is asked of Rust in hex and shown in the chosen encoding here, so
// switching encodings re-encodes the same bytes instead of encrypting again
// (which would pick a new random IV / salt and give a different ciphertext).

import type { Encoding } from "./types";

/** What the backend is always asked for. */
export const WIRE_ENCODING: Encoding = "hex";

/** The output bytes (`hex`) in `encoding`, or why they can't be shown in it. */
export function encodeOutput(hex: string, encoding: Encoding): { text: string } | { error: string } {
  const bytes = fromHex(hex);
  switch (encoding) {
    case "hex":
      return { text: hex };
    case "base64":
      return { text: toBase64(bytes) };
    case "base64url":
      // Unpadded, like the backend's.
      return { text: toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") };
    case "utf8":
      try {
        return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
      } catch {
        return { error: "The result isn't valid UTF-8 text: choose hex or base64 output." };
      }
  }
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // In chunks: spreading a large array into fromCharCode overflows the stack.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
