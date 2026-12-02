// Static option lists and cipher metadata used to drive the form.

import type { Option } from "../../../shared/ui";
import type { AesKeySize, AesMode, Encoding, HashAlg } from "./types";

export type AlgorithmId = "aes-128" | "aes-192" | "aes-256" | "chacha20-poly1305" | "xchacha20-poly1305";
export type KdfType = "pbkdf2" | "scrypt" | "argon2id" | "openssl";

export const ALGORITHMS: readonly Option<AlgorithmId>[] = [
  { value: "aes-128", label: "AES-128" },
  { value: "aes-192", label: "AES-192" },
  { value: "aes-256", label: "AES-256" },
  { value: "chacha20-poly1305", label: "ChaCha20-Poly1305" },
  { value: "xchacha20-poly1305", label: "XChaCha20-Poly1305" },
];

export const AES_MODES: readonly Option<AesMode>[] = [
  { value: "gcm", label: "GCM" },
  { value: "cbc", label: "CBC" },
  { value: "ctr", label: "CTR" },
  { value: "ecb", label: "ECB" },
];

export const KDFS: readonly Option<KdfType>[] = [
  { value: "pbkdf2", label: "PBKDF2" },
  { value: "scrypt", label: "scrypt" },
  { value: "argon2id", label: "Argon2id" },
  { value: "openssl", label: "OpenSSL / CryptoJS (EVP_BytesToKey)" },
];

export const HASHES: readonly Option<HashAlg>[] = [
  { value: "sha256", label: "SHA-256" },
  { value: "sha512", label: "SHA-512" },
];

export const BINARY_ENCODINGS: readonly Option<Encoding>[] = [
  { value: "hex", label: "hex" },
  { value: "base64", label: "base64" },
  { value: "base64url", label: "base64url" },
];

export const ALL_ENCODINGS: readonly Option<Encoding>[] = [{ value: "utf8", label: "utf8" }, ...BINARY_ENCODINGS];

export function isAes(id: AlgorithmId): id is "aes-128" | "aes-192" | "aes-256" {
  return id.startsWith("aes-");
}

export function aesKeySize(id: "aes-128" | "aes-192" | "aes-256"): AesKeySize {
  return Number(id.slice(4)) as AesKeySize;
}

export interface CipherInfo {
  keyBytes: number;
  /** 0 when the cipher takes no IV (ECB). */
  ivBytes: number;
  aead: boolean;
  padded: boolean;
  /** One-line summary for the status bar. */
  summary: string;
}

export function cipherInfo(algorithm: AlgorithmId, mode: AesMode): CipherInfo {
  if (!isAes(algorithm)) {
    const x = algorithm === "xchacha20-poly1305";
    return {
      keyBytes: 32,
      ivBytes: x ? 24 : 12,
      aead: true,
      padded: false,
      summary: `${x ? "XChaCha20" : "ChaCha20"}-Poly1305 · 16B tag appended`,
    };
  }
  const keyBytes = aesKeySize(algorithm) / 8;
  const ivBytes = { gcm: 12, cbc: 16, ctr: 16, ecb: 0 }[mode];
  const aead = mode === "gcm";
  const padded = mode === "cbc" || mode === "ecb";
  const name = `AES-${aesKeySize(algorithm)}-${mode.toUpperCase()}`;
  return {
    keyBytes,
    ivBytes,
    aead,
    padded,
    summary: [name, padded && "PKCS7", aead && "16B tag appended"].filter(Boolean).join(" · "),
  };
}
