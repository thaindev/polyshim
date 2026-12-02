// Known data formats. Picking one fixes the cipher settings so the user only
// enters the key; "custom" exposes every setting.

import type { EncryptionForm } from "./form";

export type FormatId = "cryptojs" | "node-gcm" | "custom";

export interface Format {
  id: FormatId;
  label: string;
  /** Fields this format fixes. Empty for custom. */
  settings: Partial<EncryptionForm>;
  /** What the format means, shown under "Details". */
  details: string[];
}

export const FORMATS: readonly Format[] = [
  {
    id: "cryptojs",
    label: "CryptoJS / OpenSSL (passphrase)",
    settings: { algorithm: "aes-256", aesMode: "cbc", keySource: "passphrase", kdf: "openssl" },
    details: [
      "CryptoJS.AES.encrypt(text, passphrase) · openssl enc -aes-256-cbc -md md5",
      "AES-256-CBC, PKCS7 padding",
      "Key and IV derived from the passphrase: EVP_BytesToKey (MD5, 1 round)",
      'Data: "Salted__" | salt (8 bytes) | ciphertext, usually base64',
    ],
  },
  {
    id: "node-gcm",
    label: "Node.js crypto · AES-256-GCM",
    settings: { algorithm: "aes-256", aesMode: "gcm", keySource: "raw", ivPrepended: true },
    details: [
      'crypto.createCipheriv("aes-256-gcm", key, iv)',
      "Raw 32-byte key, 16-byte auth tag",
      "Data: iv (12 bytes) | ciphertext | tag (16 bytes)",
    ],
  },
  { id: "custom", label: "Custom", settings: {}, details: [] },
];

export function formatById(id: FormatId): Format {
  return FORMATS.find((f) => f.id === id)!;
}

/**
 * Switches format. Picking a known format applies its settings; picking
 * "custom" keeps the current values as the starting point.
 */
export function selectFormat(f: EncryptionForm, id: FormatId): EncryptionForm {
  return { ...f, ...formatById(id).settings, format: id };
}

/**
 * When decrypting, data that is plainly CryptoJS / OpenSSL ("Salted__" first, as base64
 * or hex) while the form reads it some other way: the form that reads it, and in what.
 */
export function suggestFormat(f: EncryptionForm): { encoding: "base64" | "hex"; next: EncryptionForm } | null {
  if (f.direction !== "decrypt") return null;
  const data = f.input.replace(/\s+/g, "");
  const encoding = data.startsWith("U2FsdGVkX1") ? "base64" : /^53616c7465645f5f/i.test(data) ? "hex" : null;
  if (!encoding) return null;
  const readsIt = f.keySource === "passphrase" && f.kdf === "openssl" && f.inputEncoding === encoding;
  return readsIt ? null : { encoding, next: { ...selectFormat(f, "cryptojs"), inputEncoding: encoding } };
}
