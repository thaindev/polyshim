// Contract with the Rust command `hash_run` (raw IPC, see src-tauri/src/modules/hash/types.rs).

export type TextEncoding = "utf8" | "hex" | "base64" | "base64url";

export type HashRequest =
  | { source: "text"; text: string; encoding: TextEncoding; key: HmacKey | null }
  /** The file is read piece by piece while hashing, never whole. */
  | { source: "file"; name: string; file: File; key: HmacKey | null };

export interface HmacKey {
  text: string;
  encoding: TextEncoding;
}

export interface HashResponse {
  bytes: number;
  hmac: boolean;
  /** Lowercase hex per algorithm, in a fixed order (MD5 … SHA3-512). */
  digests: { algorithm: string; hex: string }[];
}
